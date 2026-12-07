from collections import defaultdict
from datetime import UTC, date, datetime
from functools import partial
from itertools import batched
from time import monotonic
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from .admin_auth import require_admin
from .admin_overview import (
    ADMIN_REPORT_ERRORS,
    REQUEST_SECONDS,
    OverviewService,
    _money,
    _pages,
    _report_dates,
)
from .ozon import OzonClient, OzonUnavailable, ProductReference
from .ozon_funnel import read_funnel

router = APIRouter()


class OzonCatalogRow(BaseModel):
    sku: str
    offer_id: str
    title: str
    image_url: str | None
    price_kopecks: int | None = Field(
        ge=0,
        description="Текущая цена продавца Ozon в копейках, если она передана в рублях",
    )
    stock_fbo: int | None = Field(
        ge=0, description="Доступные единицы FBO за вычетом резерва"
    )
    impressions: int | None = Field(ge=0)
    views: int | None = Field(ge=0)
    cart: int | None = Field(ge=0)
    ordered: int | None = Field(
        ge=0, description="Уникальные заказы с товаром за выбранный период"
    )


class OzonCatalogReport(BaseModel):
    status: Literal["ready", "partial", "not_configured", "unavailable"]
    snapshot_at: datetime | None = Field(
        description="Время получения текущих цен или остатков, если хотя бы одно из этих значений доступно"
    )
    rows: list[OzonCatalogRow]


def _price_in_kopecks(price: Any) -> int | None:
    if not isinstance(price, dict) or price.get("currency_code") != "RUB":
        return None
    try:
        amount = _money(price.get("price"))
    except OzonUnavailable:
        return None
    return amount if amount >= 0 else None


def _read_prices(
    ozon: OzonClient, offers: list[str], deadline: float
) -> tuple[dict[str, int], datetime | None]:
    prices: dict[str, int] = {}
    received_at = None
    for batch in batched(offers, 1000):
        if monotonic() >= deadline:
            break
        pending = set(batch)
        read = partial(ozon.read_cost_page, list(batch))
        try:
            for items in _pages(read, "items", "cursor", deadline):
                for item in items:
                    offer = item.get("offer_id")
                    if not isinstance(offer, str) or offer not in pending:
                        continue
                    pending.remove(offer)
                    amount = _price_in_kopecks(item.get("price"))
                    if amount is not None:
                        prices[offer] = amount
                        received_at = datetime.now(UTC)
                if not pending or not items:
                    break
        except OzonUnavailable:
            continue
    return prices, received_at


def _read_stocks(
    ozon: OzonClient, offers: list[str], deadline: float
) -> tuple[dict[str, int], datetime | None]:
    stocks: dict[str, int] = {}
    received_at = None
    for batch in batched(offers, 100):
        if monotonic() >= deadline:
            break
        try:
            available = ozon.read_stocks(list(batch), deadline=deadline)
        except OzonUnavailable:
            continue
        received = {
            offer: value
            for offer, value in available.items()
            if offer in batch and type(value) is int and value >= 0
        }
        if received:
            stocks.update(received)
            received_at = datetime.now(UTC)
    return stocks, received_at


def _canonical_skus(roster: dict[str, ProductReference]) -> dict[str, str]:
    aliases: dict[str, set[str]] = defaultdict(set)
    for sku, product in roster.items():
        for alias in product.aliases:
            if alias not in roster:
                aliases[alias].add(sku)
    return {sku: sku for sku in roster} | {
        alias: next(iter(matches))
        for alias, matches in aliases.items()
        if len(matches) == 1
    }


def _funnel_metric(rows: list[dict[str, int | None]], metric: str) -> int | None:
    values = [row.get(metric) for row in rows]
    return (
        sum(value for value in values if value is not None)
        if values and None not in values
        else None
    )


def read_ozon_catalog(
    ozon: OzonClient,
    overview: OverviewService,
    start: date,
    end: date,
    deadline: float,
) -> OzonCatalogReport:
    if not ozon.configured:
        return OzonCatalogReport(status="not_configured", snapshot_at=None, rows=[])
    try:
        roster = ozon.read_catalog_roster(deadline)
    except OzonUnavailable:
        return OzonCatalogReport(status="unavailable", snapshot_at=None, rows=[])
    if not roster:
        return OzonCatalogReport(status="ready", snapshot_at=None, rows=[])

    offers = sorted({product.offer_id for product in roster.values()})
    prices, prices_at = _read_prices(ozon, offers, min(deadline, monotonic() + 8))
    stocks, stocks_at = _read_stocks(ozon, offers, min(deadline, monotonic() + 8))
    snapshot_at = max(
        (value for value in (prices_at, stocks_at) if value is not None), default=None
    )
    canonical = _canonical_skus(roster)
    funnel = read_funnel(ozon, start, end, min(deadline, monotonic() + 5))
    metrics_by_sku: dict[str, list[dict[str, int | None]]] = defaultdict(list)
    for sku, metrics in funnel.by_sku.items():
        if sku in canonical:
            metrics_by_sku[canonical[sku]].append(metrics)
    ordered = overview.catalog_order_counts(start, end, deadline, canonical)
    rows = []
    for sku, product in roster.items():
        rows.append(
            OzonCatalogRow(
                sku=sku,
                offer_id=product.offer_id,
                title=product.title or product.offer_id,
                image_url=product.image_url,
                price_kopecks=prices.get(product.offer_id),
                stock_fbo=stocks.get(product.offer_id),
                impressions=_funnel_metric(metrics_by_sku[sku], "impressions"),
                views=_funnel_metric(metrics_by_sku[sku], "views"),
                cart=_funnel_metric(metrics_by_sku[sku], "cart"),
                ordered=ordered.get(sku, 0) if ordered is not None else None,
            )
        )
    ready = all(
        None not in (
            row.price_kopecks,
            row.stock_fbo,
            row.impressions,
            row.views,
            row.cart,
            row.ordered,
        )
        for row in rows
    )
    rows.sort(key=lambda row: (row.title.casefold(), row.sku))
    return OzonCatalogReport(
        status="ready" if ready else "partial", snapshot_at=snapshot_at, rows=rows
    )


@router.get(
    "/api/admin/ozon/catalog",
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS,
)
def admin_ozon_catalog(
    request: Request,
    response: Response,
    period: Annotated[tuple[date, date], Depends(_report_dates)],
) -> OzonCatalogReport:
    response.headers["Cache-Control"] = "no-store"
    return read_ozon_catalog(
        request.app.state.ozon,
        request.app.state.overview,
        *period,
        deadline=monotonic() + REQUEST_SECONDS,
    )
