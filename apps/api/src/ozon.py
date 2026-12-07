from collections import OrderedDict
from dataclasses import dataclass
from itertools import batched
from threading import Lock
from time import monotonic
from typing import Any

import httpx2

from .ozon_delivery_oauth import (
    OzonDeliveryOAuth,
    OzonDeliveryOAuthNotConfigured,
    OzonDeliveryOAuthUnavailable,
)
from .schemas import OzonProduct, is_https_media_url
from .settings import Settings

PRODUCT_INFO = "/v3/product/info/list"
PRODUCT_LIST = "/v3/product/list"
PRODUCT_DESCRIPTION = "/v1/product/info/description"
PRODUCT_STOCKS = "/v4/product/info/stocks"
PRODUCT_PRICES = "/v5/product/info/prices"
PRODUCT_REVIEWS = "/v2/review/list"
FINANCE_ACCRUALS = "/v1/finance/accrual/by-day"
FBO_POSTINGS = "/v3/posting/fbo/list"
FBS_POSTINGS = "/v4/posting/fbs/list"
MARKETPLACE_RETURNS = "/v1/returns/list"
SKU_ANALYTICS = "/v1/analytics/data"
DELIVERY_POINT_LIST = "/v1/delivery/point/list"
DELIVERY_POINT_INFO = "/v1/delivery/point/info"
DELIVERY_CHECK = "/v1/delivery/check"
DELIVERY_CHECKOUT = "/v2/delivery/checkout"
ANALYTICS_LIMIT = 1000
ANALYTICS_CACHE_SECONDS = 600
ANALYTICS_INTERVAL_SECONDS = 60
OZON_HOST = "https://api-seller.ozon.ru"


class OzonNotConfigured(Exception):
    pass


class OzonUnavailable(Exception):
    pass


class OzonAnalyticsRestricted(OzonUnavailable):
    pass


class OzonReviewsRestricted(OzonUnavailable):
    pass


class OzonNotFound(Exception):
    pass


@dataclass(frozen=True)
class ProductReference:
    offer_id: str
    image_url: str | None
    title: str = ""
    model_id: str | None = None
    aliases: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class DeliveryQuoteLine:
    offer_id: str
    quantity: int
    sku: int | None


class OzonClient:
    """Seller API methods limited to documented read-only operations."""

    def __init__(
        self, settings: Settings, *, delivery_oauth: OzonDeliveryOAuth | None = None
    ):
        self._client_id = settings.ozon_client_id.get_secret_value()
        self._api_key = settings.ozon_api_key.get_secret_value()
        self._delivery_oauth = delivery_oauth
        self._http: httpx2.Client | None = None
        self._http_lock = Lock()
        self._analytics_lock = Lock()
        self._analytics_next_request = 0.0
        self._analytics_pages: OrderedDict[
            tuple[str, str, tuple[str, ...], int], tuple[float, dict[str, Any]]
        ] = OrderedDict()
        self._analytics_restricted: OrderedDict[tuple[str, str], float] = OrderedDict()

    def _transport(self) -> httpx2.Client:
        with self._http_lock:
            if self._http is None:
                self._http = httpx2.Client(follow_redirects=False, trust_env=False)
            return self._http

    def close(self) -> None:
        with self._http_lock:
            if self._http is not None:
                self._http.close()
                self._http = None

    @property
    def configured(self) -> bool:
        return bool(self._client_id and self._api_key)

    def _post_with_delivery_oauth(
        self,
        oauth: OzonDeliveryOAuth,
        path: str,
        payload: dict[str, Any],
        timeout: float,
    ) -> httpx2.Response:
        token = oauth.access_token()
        url = OZON_HOST + path
        transport = self._transport()
        response = transport.post(
            url,
            headers={"Authorization": f"Bearer {token}"},
            json=payload,
            timeout=timeout,
        )
        if response.status_code != 401:
            return response
        replacement = oauth.access_token(rejected_token=token)
        if replacement == token:
            return response
        return transport.post(
            url,
            headers={"Authorization": f"Bearer {replacement}"},
            json=payload,
            timeout=timeout,
        )

    def _read_json(
        self, path: str, payload: dict[str, Any], *, timeout: float = 8
    ) -> dict[str, Any]:
        if path not in (
            PRODUCT_INFO,
            PRODUCT_LIST,
            PRODUCT_DESCRIPTION,
            PRODUCT_STOCKS,
            PRODUCT_PRICES,
            PRODUCT_REVIEWS,
            FINANCE_ACCRUALS,
            FBO_POSTINGS,
            FBS_POSTINGS,
            MARKETPLACE_RETURNS,
            SKU_ANALYTICS,
            DELIVERY_POINT_LIST,
            DELIVERY_POINT_INFO,
            DELIVERY_CHECK,
            DELIVERY_CHECKOUT,
        ):
            raise OzonUnavailable
        oauth = (
            self._delivery_oauth
            if path in (DELIVERY_CHECK, DELIVERY_CHECKOUT)
            else None
        )
        if oauth is None and not self.configured:
            raise OzonNotConfigured
        try:
            if oauth is not None:
                response = self._post_with_delivery_oauth(oauth, path, payload, timeout)
            else:
                response = self._transport().post(
                    OZON_HOST + path,
                    headers={"Client-Id": self._client_id, "Api-Key": self._api_key},
                    json=payload,
                    timeout=timeout,
                )
            response.raise_for_status()
            body = response.json()
        except OzonDeliveryOAuthNotConfigured:
            raise OzonNotConfigured from None
        except httpx2.HTTPStatusError as error:
            if path == SKU_ANALYTICS and error.response.status_code == 403:
                raise OzonAnalyticsRestricted from None
            if path == PRODUCT_REVIEWS and error.response.status_code == 403:
                raise OzonReviewsRestricted from None
            raise OzonUnavailable from None
        except (httpx2.HTTPError, OzonDeliveryOAuthUnavailable, ValueError):
            raise OzonUnavailable from None
        if not isinstance(body, dict):
            raise OzonUnavailable
        return body

    def load_product(self, offer_id: str) -> OzonProduct:
        return self._load_product("offer_id", offer_id)

    def read_review_page(self, skus: list[str], cursor: str) -> dict[str, Any]:
        return self._read_json(
            PRODUCT_REVIEWS,
            {
                "filters": {"skus": skus, "status": "ALL"},
                "last_id": cursor,
                "limit": 100,
                "sort_dir": "DESC",
            },
        )

    def read_delivery_point_coordinates(self) -> list[Any]:
        points = self._read_json(DELIVERY_POINT_LIST, {}, timeout=12).get("points")
        if not isinstance(points, list):
            raise OzonUnavailable
        return points

    def read_delivery_point_details(self, map_point_ids: list[str]) -> list[Any]:
        if not 1 <= len(map_point_ids) <= 100 or not all(
            isinstance(point_id, str)
            and 1 <= len(point_id) <= 20
            and point_id.isascii()
            and point_id.isdecimal()
            and point_id[0] != "0"
            for point_id in map_point_ids
        ):
            raise OzonUnavailable
        if len(set(map_point_ids)) != len(map_point_ids):
            raise OzonUnavailable
        points = self._read_json(
            DELIVERY_POINT_INFO, {"map_point_ids": map_point_ids}, timeout=6
        ).get("points")
        if not isinstance(points, list):
            raise OzonUnavailable
        return points

    def read_delivery_possible(self, phone: str) -> bool:
        possible = self._read_json(
            DELIVERY_CHECK, {"client_phone": phone}, timeout=5
        ).get("is_possible")
        if not isinstance(possible, bool):
            raise OzonUnavailable
        return possible

    def read_pickup_estimate(
        self, phone: str, point_id: int, lines: tuple[DeliveryQuoteLine, ...]
    ) -> list[Any]:
        # Checkout accepts exactly one product identifier. The SKU is used only
        # to match the response to the requested line.
        items = [
            {"offer_id": line.offer_id, "quantity": line.quantity} for line in lines
        ]
        splits = self._read_json(
            DELIVERY_CHECKOUT,
            {
                "buyer_phone": phone,
                "delivery_schema": "FBO",
                "delivery_type": {"pick_up": {"map_point_id": point_id}},
                "items": items,
            },
            timeout=6,
        ).get("splits")
        if not isinstance(splits, list):
            raise OzonUnavailable
        return splits

    def read_accrual_page(
        self, day: str, cursor: str, *, timeout: float
    ) -> dict[str, Any]:
        return self._read_json(
            FINANCE_ACCRUALS, {"date": day, "last_id": cursor}, timeout=timeout
        )

    def read_cost_page(
        self, offer_ids: list[str], cursor: str, *, timeout: float
    ) -> dict[str, Any]:
        if not 1 <= len(offer_ids) <= 1000:
            raise OzonUnavailable
        return self._read_json(
            PRODUCT_PRICES,
            {
                "filter": {"offer_id": offer_ids, "visibility": "ALL"},
                "cursor": cursor,
                "limit": len(offer_ids),
            },
            timeout=timeout,
        )

    def read_product_catalog(
        self, skus: list[str], *, timeout: float
    ) -> dict[str, ProductReference]:
        if not 1 <= len(skus) <= 1000:
            raise OzonUnavailable
        items = self._read_json(PRODUCT_INFO, {"sku": skus}, timeout=timeout).get(
            "items"
        )
        if not isinstance(items, list):
            raise OzonUnavailable
        pending = set(skus)
        products: dict[str, ProductReference] = {}
        ambiguous: set[str] = set()
        for item in items:
            if not isinstance(item, dict):
                raise OzonUnavailable
            offer_id = item.get("offer_id")
            if not isinstance(offer_id, str) or not offer_id.strip():
                continue
            sources = item.get("sources")
            identifiers = {str(item.get("sku"))}
            if isinstance(sources, list):
                identifiers.update(
                    str(source.get("sku"))
                    for source in sources
                    if isinstance(source, dict)
                )
            urls = _media_urls(item.get("primary_image"), item.get("images"))
            product = ProductReference(offer_id, urls[0] if urls else None)
            for sku in pending.intersection(identifiers):
                previous = products.get(sku)
                if previous is not None and previous.offer_id != offer_id:
                    ambiguous.add(sku)
                if previous is None or previous.image_url is None:
                    products[sku] = product
        return {
            sku: product for sku, product in products.items() if sku not in ambiguous
        }

    def read_catalog_roster(self, deadline: float) -> dict[str, ProductReference]:
        def timeout() -> float:
            remaining = deadline - monotonic()
            if remaining <= 0:
                raise OzonUnavailable
            return min(2, remaining)

        product_ids: set[int] = set()
        seen_cursors: set[str] = set()
        cursor = ""
        while True:
            result = self._read_json(
                PRODUCT_LIST,
                {"filter": {"visibility": "ALL"}, "last_id": cursor, "limit": 1000},
                timeout=timeout(),
            ).get("result")
            if not isinstance(result, dict) or not isinstance(
                items := result.get("items"), list
            ):
                raise OzonUnavailable
            for item in items:
                if (
                    not isinstance(item, dict)
                    or type(item.get("product_id")) is not int
                ):
                    raise OzonUnavailable
                if item.get("archived") is not True:
                    product_ids.add(item["product_id"])
            cursor = result.get("last_id") or ""
            if len(items) < 1000:
                break
            if not isinstance(cursor, str) or not cursor or cursor in seen_cursors:
                raise OzonUnavailable
            seen_cursors.add(cursor)

        roster: dict[str, ProductReference] = {}
        for batch in batched(sorted(product_ids), 1000):
            items = self._read_json(
                PRODUCT_INFO, {"product_id": list(batch)}, timeout=timeout()
            ).get("items")
            if not isinstance(items, list) or not all(
                isinstance(item, dict) for item in items
            ):
                raise OzonUnavailable
            if len(items) != len(batch) or {item.get("id") for item in items} != set(
                batch
            ):
                raise OzonUnavailable
            for item in items:
                sku = _product_sku(item)
                offer = _text(item.get("offer_id"), 255)
                if not sku or not offer or sku in roster:
                    raise OzonUnavailable
                model = item.get("model_info")
                model_id = model.get("model_id") if isinstance(model, dict) else None
                sources = item.get("sources")
                aliases = (
                    tuple(
                        str(source["sku"])
                        for source in sources
                        if isinstance(source, dict) and str(source.get("sku")).isdigit()
                    )
                    if isinstance(sources, list)
                    else ()
                )
                urls = _media_urls(item.get("primary_image"), item.get("images"))
                roster[sku] = ProductReference(
                    offer,
                    urls[0] if urls else None,
                    _text(item.get("name"), 500),
                    str(model_id) if type(model_id) is int and model_id > 0 else None,
                    aliases,
                )
        return roster

    def read_posting_page(
        self, start: str, end: str, cursor: str, *, fbo: bool, timeout: float
    ) -> dict[str, Any]:
        return self._read_json(
            FBO_POSTINGS if fbo else FBS_POSTINGS,
            {
                "filter": {"since": start, "to": end},
                "cursor": cursor,
                "limit": 100,
                "sort_dir": "desc",
                "with": {
                    "analytics_data": False,
                    "financial_data": fbo,
                    "legal_info": False,
                },
            },
            timeout=timeout,
        )

    def read_return_page(
        self, start: str, end: str, cursor: int, *, timeout: float
    ) -> dict[str, Any]:
        return self._read_json(
            MARKETPLACE_RETURNS,
            {
                "filter": {
                    "logistic_return_date": {"time_from": start, "time_to": end}
                },
                "last_id": cursor,
                "limit": 500,
            },
            timeout=timeout,
        )

    def read_analytics_page(
        self,
        start: str,
        end: str,
        metrics: tuple[str, ...],
        offset: int,
        *,
        timeout: float,
    ) -> dict[str, Any]:
        window = (start, end)
        key = (start, end, metrics, offset)
        advanced = metrics != ("ordered_units",)
        now = monotonic()
        with self._analytics_lock:
            cached = self._analytics_pages.get(key)
            if cached and now - cached[0] < ANALYTICS_CACHE_SECONDS:
                self._analytics_pages.move_to_end(key)
                return cached[1]
            blocked_since = self._analytics_restricted.get(window)
            if (
                advanced
                and blocked_since is not None
                and now - blocked_since < ANALYTICS_CACHE_SECONDS
            ):
                raise OzonAnalyticsRestricted
            # Seller API permits one analytics request per minute. A later
            # report can continue pagination from the pages already cached.
            if now < self._analytics_next_request:
                raise OzonUnavailable
            self._analytics_next_request = now + ANALYTICS_INTERVAL_SECONDS
        try:
            page = self._read_json(
                SKU_ANALYTICS,
                {
                    "date_from": start,
                    "date_to": end,
                    "dimension": ["sku"],
                    "metrics": list(metrics),
                    "offset": offset,
                    "limit": ANALYTICS_LIMIT,
                    "sort": [{"key": "ordered_units", "order": "DESC"}],
                },
                timeout=timeout,
            )
        except OzonAnalyticsRestricted:
            if advanced:
                with self._analytics_lock:
                    self._analytics_restricted[window] = monotonic()
                    self._analytics_restricted.move_to_end(window)
                    if len(self._analytics_restricted) > 16:
                        self._analytics_restricted.popitem(last=False)
            raise
        with self._analytics_lock:
            self._analytics_pages[key] = (monotonic(), page)
            self._analytics_pages.move_to_end(key)
            if len(self._analytics_pages) > 32:
                self._analytics_pages.popitem(last=False)
        return page

    def load_product_by_sku(self, sku: str) -> OzonProduct:
        return self._load_product("sku", sku)

    def _load_product(self, field: str, identifier: str) -> OzonProduct:
        body = self._read_json(PRODUCT_INFO, {field: [identifier]})
        items = body.get("items")
        if not isinstance(items, list):
            raise OzonUnavailable
        item = next(
            (
                row
                for row in items
                if isinstance(row, dict) and _matches_product(row, field, identifier)
            ),
            None,
        )
        if item is None:
            raise OzonNotFound
        offer_id = item.get("offer_id")
        if not isinstance(offer_id, str) or not offer_id.strip():
            raise OzonUnavailable

        description = self._read_json(PRODUCT_DESCRIPTION, {"offer_id": offer_id}).get(
            "result"
        )
        if not isinstance(description, dict) or description.get("offer_id") != offer_id:
            raise OzonUnavailable
        description_text = description.get("description")
        return OzonProduct(
            offer_id=offer_id,
            sku=_product_sku(item),
            title=_text(item.get("name"), 255),
            description=_text(description_text, 20_000),
            images=_media_urls(item.get("primary_image"), item.get("images")),
            videos=_media_urls(item.get("videos")),
            stock_fbo=self.read_stocks([offer_id])[offer_id],
        )

    def read_stocks(
        self, offer_ids: list[str], *, deadline: float | None = None
    ) -> dict[str, int | None]:
        stocks: dict[str, int | None] = dict.fromkeys(offer_ids)
        pending = set(offer_ids)
        cursor = ""
        seen_cursors = set()
        while pending:
            remaining = 8 if deadline is None else deadline - monotonic()
            if remaining <= 0:
                break
            body = self._read_json(
                PRODUCT_STOCKS,
                {
                    "filter": {"offer_id": offer_ids, "visibility": "ALL"},
                    "limit": 100,
                    "cursor": cursor,
                },
                timeout=min(8, remaining),
            )
            items = body.get("items")
            if not isinstance(items, list):
                raise OzonUnavailable
            for row in items:
                offer_id = row.get("offer_id") if isinstance(row, dict) else None
                if isinstance(offer_id, str) and offer_id in pending:
                    stocks[offer_id] = _available_fbo(row.get("stocks"))
                    pending.remove(offer_id)
            cursor = body.get("cursor")
            if (
                not isinstance(cursor, str)
                or not cursor
                or cursor in seen_cursors
                or not items
            ):
                break
            seen_cursors.add(cursor)
            if len(seen_cursors) >= 5:
                break
        return stocks


def _matches_product(row: dict[str, Any], field: str, identifier: str) -> bool:
    if str(row.get(field)) == identifier:
        return True
    if field != "sku":
        return False
    sources = row.get("sources")
    return isinstance(sources, list) and any(
        isinstance(source, dict) and str(source.get("sku")) == identifier
        for source in sources
    )


def _product_sku(row: dict[str, Any]) -> str | None:
    candidates = [row.get("sku")]
    sources = row.get("sources")
    if isinstance(sources, list):
        candidates.extend(
            source.get("sku") for source in sources if isinstance(source, dict)
        )
    for candidate in candidates:
        if isinstance(candidate, int) and not isinstance(candidate, bool):
            candidate = str(candidate)
        if isinstance(candidate, str) and candidate.isdigit() and len(candidate) <= 20:
            return candidate
    return None


def _text(value: Any, limit: int) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _media_urls(*groups: Any) -> list[str]:
    urls = []
    for group in groups:
        if not isinstance(group, list):
            group = [group]
        for url in group:
            if isinstance(url, str) and len(url) <= 2048 and is_https_media_url(url):
                urls.append(url)
    return list(dict.fromkeys(urls))[:20]


def _available_fbo(stocks: Any) -> int | None:
    if not isinstance(stocks, list):
        return None
    fbo = [
        stock
        for stock in stocks
        if isinstance(stock, dict) and stock.get("type") == "fbo"
    ]
    if not fbo:
        return None
    available = 0
    for stock in fbo:
        present, reserved = stock.get("present"), stock.get("reserved")
        if (
            type(present) is not int
            or type(reserved) is not int
            or min(present, reserved) < 0
        ):
            return None
        available += max(0, present - reserved)
    return available
