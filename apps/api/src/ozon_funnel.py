from dataclasses import dataclass
from datetime import date
from time import monotonic
from typing import Any

from .ozon import ANALYTICS_LIMIT, OzonAnalyticsRestricted, OzonClient, OzonUnavailable

METRICS = {
    "hits_view": "impressions",
    "hits_view_pdp": "views",
    "hits_tocart": "cart",
    "ordered_units": "ordered",
    "delivered_units": "delivered",
}
BASIC_METRICS = ("ordered_units",)
MAX_PAGES = 25


@dataclass(frozen=True)
class FunnelSnapshot:
    totals: dict[str, int | None]
    by_sku: dict[str, dict[str, int | None]]
    titles: dict[str, str]


def _count(value: Any) -> int | None:
    if type(value) is int and value >= 0:
        return value
    if type(value) is float and value >= 0 and value.is_integer():
        return int(value)
    return None


def _counts(raw: Any, columns: tuple[str, ...]) -> dict[str, int | None]:
    result: dict[str, int | None] = dict.fromkeys(METRICS.values())
    if isinstance(raw, list) and len(raw) == len(columns):
        result.update(
            (METRICS[metric], _count(value))
            for metric, value in zip(columns, raw, strict=True)
        )
    return result


def _columns(
    requested: tuple[str, ...], totals: Any, data: list[Any]
) -> tuple[str, ...]:
    # Seller API may silently return just the one available requested metric
    # for basic accounts. Require every non-empty vector to agree on that width.
    vectors = [totals, *(row.get("metrics") for row in data if isinstance(row, dict))]
    widths = {len(vector) for vector in vectors if isinstance(vector, list) and vector}
    return BASIC_METRICS if widths == {1} else requested


def read_funnel(
    ozon: OzonClient, start: date, end: date, deadline: float
) -> FunnelSnapshot:
    totals = _counts(None, ())
    by_sku: dict[str, dict[str, int | None]] = {}
    titles: dict[str, str] = {}
    snapshot = FunnelSnapshot(totals, by_sku, titles)
    if not ozon.configured:
        return snapshot

    requested = tuple(METRICS)
    since, until = start.isoformat(), end.isoformat()
    complete = False
    valid_rows = True
    first_columns: tuple[str, ...] | None = None
    for offset in range(0, MAX_PAGES * ANALYTICS_LIMIT, ANALYTICS_LIMIT):
        remaining = deadline - monotonic()
        if remaining <= 0:
            break
        try:
            try:
                page = ozon.read_analytics_page(
                    since, until, requested, offset, timeout=min(5, remaining)
                )
            except OzonAnalyticsRestricted:
                if offset or requested == BASIC_METRICS:
                    break
                requested = BASIC_METRICS
                remaining = deadline - monotonic()
                if remaining <= 0:
                    break
                page = ozon.read_analytics_page(
                    since, until, requested, offset, timeout=min(5, remaining)
                )
        except OzonUnavailable:
            break
        result = page.get("result")
        if not isinstance(result, dict) or not isinstance(
            data := result.get("data"), list
        ):
            break
        columns = _columns(requested, result.get("totals"), data)
        if first_columns is None:
            first_columns = columns
            requested = columns
            totals.update(_counts(result.get("totals"), columns))
        elif columns != first_columns:
            break
        for row in data:
            dimensions = row.get("dimensions") if isinstance(row, dict) else None
            if (
                not isinstance(dimensions, list)
                or len(dimensions) != 1
                or not isinstance(dimension := dimensions[0], dict)
            ):
                valid_rows = False
                continue
            raw_id = dimension.get("id")
            sku = str(raw_id) if type(raw_id) in (int, str) else ""
            if not sku.isascii() or not sku.isdecimal() or sku in by_sku:
                valid_rows = False
                continue
            by_sku[sku] = _counts(row.get("metrics"), columns)
            name = dimension.get("name")
            if isinstance(name, str) and name.strip():
                titles[sku] = name.strip()[:255]
        if len(data) < ANALYTICS_LIMIT:
            complete = True
            break
    if complete and valid_rows and by_sku:
        for key, total in totals.items():
            if total is not None:
                continue
            counts = [metrics[key] for metrics in by_sku.values()]
            if None not in counts:
                totals[key] = sum(count for count in counts if count is not None)
    return snapshot
