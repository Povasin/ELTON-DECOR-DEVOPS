from collections import Counter, OrderedDict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from re import fullmatch
from threading import Lock
from time import monotonic
from typing import Any, Literal

import httpx2

from .settings import Settings

PERFORMANCE_HOST = "https://api-performance.ozon.ru"
CAMPAIGNS = "/api/client/campaign"
CAMPAIGN_EXPENSE = "/api/client/statistics/expense/json"
CPC_SKU_STATS = "/api/client/statistics/products/sku"
PAGE_SIZE = 100
CACHE_SECONDS = 300
MOSCOW = timezone(timedelta(hours=3))


class PerformanceUnavailable(Exception):
    pass


@dataclass(frozen=True)
class CampaignSpend:
    kind: Literal["cpc", "cpo"]
    amount_kopecks: int
    skus: tuple[str, ...] = ()
    exact_sku: bool = False


@dataclass(frozen=True)
class PerformanceSpend:
    campaigns: tuple[CampaignSpend, ...]
    daily_expenses: dict[date, Counter[str]] | None = None


def _number_id(value: Any) -> str:
    identifier = str(value) if type(value) in (str, int) else ""
    if not identifier.isascii() or not identifier.isdecimal():
        raise PerformanceUnavailable
    return identifier


def _kopecks(value: Any) -> int:
    if not isinstance(value, str):
        raise PerformanceUnavailable
    try:
        amount = Decimal(value.replace(",", ".")) * 100
        if (
            not amount.is_finite()
            or amount != amount.to_integral_value()
            or abs(amount) > 10**15
        ):
            raise PerformanceUnavailable
        return int(amount)
    except InvalidOperation:
        raise PerformanceUnavailable from None


def _rows(payload: dict[str, Any], key: str) -> list[dict[str, Any]]:
    rows = payload.get(key)
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise PerformanceUnavailable
    return rows


class OzonPerformanceClient:
    """Reads expense and product data from Ozon Performance."""

    def __init__(self, settings: Settings):
        self._client_id = settings.ozon_performance_client_id.get_secret_value()
        self._secret = settings.ozon_performance_client_secret.get_secret_value()
        self._http = httpx2.Client(
            base_url=PERFORMANCE_HOST, follow_redirects=False, trust_env=False
        )
        self._token = ""
        self._token_until = 0.0
        self._lock = Lock()
        self._spend: OrderedDict[tuple[date, date], tuple[float, PerformanceSpend]] = (
            OrderedDict()
        )

    def close(self) -> None:
        self._http.close()

    @staticmethod
    def _timeout(deadline: float) -> float:
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise PerformanceUnavailable
        return min(remaining, 6)

    @staticmethod
    def _response(response: httpx2.Response) -> dict[str, Any]:
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise PerformanceUnavailable
        return data

    def _authorization(self, deadline: float) -> dict[str, str]:
        if monotonic() >= self._token_until:
            try:
                data = self._response(
                    self._http.post(
                        "/api/client/token",
                        json={
                            "client_id": self._client_id,
                            "client_secret": self._secret,
                            "grant_type": "client_credentials",
                        },
                        timeout=self._timeout(deadline),
                    )
                )
            except (httpx2.HTTPError, ValueError):
                raise PerformanceUnavailable from None
            token, expires = data.get("access_token"), data.get("expires_in")
            if (
                not isinstance(token, str)
                or not token
                or type(expires) is not int
                or expires <= 0
            ):
                raise PerformanceUnavailable
            self._token = token
            self._token_until = monotonic() + max(0, expires - 30)
        return {"Authorization": f"Bearer {self._token}"}

    def _read(
        self,
        path: str,
        deadline: float,
        *,
        params: dict[str, str | int] | None = None,
        query: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if query is not None:
            if path != CPC_SKU_STATS:
                raise PerformanceUnavailable
        elif path not in (CAMPAIGNS, CAMPAIGN_EXPENSE) and not fullmatch(
            r"/api/client/campaign/[0-9]+/v2/products", path
        ):
            raise PerformanceUnavailable
        headers = self._authorization(deadline)
        try:
            timeout = self._timeout(deadline)
            response = (
                self._http.post(path, headers=headers, json=query, timeout=timeout)
                if query is not None
                else self._http.get(
                    path, headers=headers, params=params, timeout=timeout
                )
            )
            return self._response(response)
        except httpx2.HTTPStatusError as error:
            if error.response.status_code == 401:
                self._token_until = 0.0
            raise PerformanceUnavailable from None
        except (httpx2.HTTPError, ValueError):
            raise PerformanceUnavailable from None

    def _campaign_index(
        self, ids: set[str], deadline: float
    ) -> dict[str, dict[str, Any]]:
        campaigns = self._read(CAMPAIGNS, deadline)
        index = {_number_id(row.get("id")): row for row in _rows(campaigns, "list")}
        for page in range(2, 12):
            if ids <= index.keys():
                break
            total = campaigns.get("total")
            if total is None or len(index) >= int(_number_id(total)):
                break
            campaigns = self._read(
                CAMPAIGNS, deadline, params={"page": page, "pageSize": PAGE_SIZE}
            )
            index.update(
                {_number_id(row.get("id")): row for row in _rows(campaigns, "list")}
            )
        if not ids <= index.keys():
            raise PerformanceUnavailable
        return index

    def _current_skus(self, campaign: str, deadline: float) -> tuple[str, ...]:
        seen: set[str] = set()
        try:
            for page in range(1, 12):
                paging = {"page": page, "pageSize": PAGE_SIZE}
                data = self._read(
                    f"{CAMPAIGNS}/{campaign}/v2/products", deadline, params=paging
                )
                rows = _rows(data, "products")
                for row in rows:
                    sku = _number_id(row.get("sku"))
                    if sku in seen:
                        raise PerformanceUnavailable
                    seen.add(sku)
                total = data.get("total")
                if total is not None and len(seen) == int(_number_id(total)):
                    return tuple(sorted(seen))
                if total is None and len(rows) < PAGE_SIZE:
                    return tuple(sorted(seen))
                if not rows:
                    break
        except PerformanceUnavailable:
            pass
        return ()

    def _exact_cpc(
        self,
        start: date,
        end: date,
        amounts: dict[str, int],
        deadline: float,
    ) -> dict[str, dict[str, int]]:
        today = datetime.now(MOSCOW).date()
        if not amounts or not today - timedelta(days=1) <= start <= end <= today:
            return {}
        try:
            data = self._read(
                CPC_SKU_STATS,
                deadline,
                query={
                    "campaignIds": sorted(amounts),
                    "dateFrom": start.isoformat(),
                    "dateTo": end.isoformat(),
                },
            )
            exact: dict[str, Counter[str]] = {}
            seen = set()
            for row in _rows(data, "rows"):
                campaign = _number_id(row.get("campaignId"))
                sku = _number_id(row.get("sku"))
                day = row.get("date")
                if (
                    campaign not in amounts
                    or not isinstance(day, str)
                    or not start.isoformat() <= day <= end.isoformat()
                    or (campaign, sku, day) in seen
                ):
                    raise PerformanceUnavailable
                seen.add((campaign, sku, day))
                exact.setdefault(campaign, Counter())[sku] += _kopecks(
                    row.get("expense")
                )
            return {
                campaign: dict(products)
                for campaign, products in exact.items()
                if sum(products.values()) == amounts[campaign]
            }
        except PerformanceUnavailable:
            return {}

    def _load_spend(self, start: date, end: date, deadline: float) -> PerformanceSpend:
        dates = {"dateFrom": start.isoformat(), "dateTo": end.isoformat()}
        response = self._read(CAMPAIGN_EXPENSE, deadline, params=dates)
        amounts: Counter[str] = Counter()
        amounts_by_day: dict[str, dict[date, int]] = {}
        for row in _rows(response, "rows"):
            day = row.get("date")
            if (
                not isinstance(day, str)
                or not dates["dateFrom"] <= day <= dates["dateTo"]
            ):
                raise PerformanceUnavailable
            campaign = _number_id(row.get("id"))
            try:
                booked_on = date.fromisoformat(day)
            except ValueError:
                raise PerformanceUnavailable from None
            campaign_days = amounts_by_day.setdefault(campaign, {})
            if booked_on in campaign_days:
                raise PerformanceUnavailable
            amount = _kopecks(row.get("moneySpent"))
            campaign_days[booked_on] = amount
            amounts[campaign] += amount
        if not amounts:
            return PerformanceSpend((), {})
        campaigns = self._campaign_index(set(amounts), deadline)
        cpc: dict[str, int] = {}
        results: list[CampaignSpend] = []
        daily_expenses: dict[date, Counter[str]] = {}
        for campaign, amount in amounts.items():
            payment = campaigns[campaign].get("PaymentType")
            kind = campaigns[campaign].get("advObjectType")
            if not isinstance(payment, str) or not isinstance(kind, str):
                raise PerformanceUnavailable
            if kind == "SKU" and payment == "CPC":
                cpc[campaign] = amount
            elif kind in ("SEARCH_PROMO", "ALL_SKU_PROMO") and payment == "CPO":
                results.append(CampaignSpend("cpo", amount))
            else:
                continue
            for booked_on, value in amounts_by_day[campaign].items():
                daily_expenses.setdefault(booked_on, Counter())[payment.lower()] += (
                    value
                )
        exact = self._exact_cpc(start, end, cpc, deadline)
        for campaign, amount in cpc.items():
            if campaign in exact:
                results.extend(
                    CampaignSpend("cpc", value, (sku,), exact_sku=True)
                    for sku, value in exact[campaign].items()
                )
            else:
                skus = self._current_skus(campaign, deadline)
                results.append(CampaignSpend("cpc", amount, skus))
        return PerformanceSpend(tuple(results), daily_expenses)

    def read_spend(
        self, start: date, end: date, deadline: float
    ) -> PerformanceSpend | None:
        if (
            not self._client_id
            or not self._secret
            or not self._lock.acquire(timeout=max(0, deadline - monotonic()))
        ):
            return None
        try:
            window = (start, end)
            cached = self._spend.get(window)
            if cached and monotonic() - cached[0] < CACHE_SECONDS:
                self._spend.move_to_end(window)
                return cached[1]
            try:
                result = self._load_spend(start, end, deadline)
            except PerformanceUnavailable:
                return None
            self._spend[window] = (monotonic(), result)
            self._spend.move_to_end(window)
            if len(self._spend) > 16:
                self._spend.popitem(last=False)
            return result
        finally:
            self._lock.release()
