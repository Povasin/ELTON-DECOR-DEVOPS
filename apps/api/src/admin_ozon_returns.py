from datetime import date, datetime, time
from decimal import ROUND_HALF_UP, Decimal, DecimalException
from time import monotonic
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field

from .admin_auth import require_admin
from .admin_overview import (
    ADMIN_REPORT_ERRORS,
    MOSCOW,
    REQUEST_SECONDS,
    _report_dates,
    _utc_stamp,
)
from .ozon import OzonClient, OzonNotConfigured, OzonUnavailable

router = APIRouter()
OperationKind = Literal["return", "cancellation"]
OPERATION_KINDS: dict[str, OperationKind] = {
    "ClientReturn": "return",
    "Cancellation": "cancellation",
    "PartialReturn": "cancellation",
}


class OzonReturn(BaseModel):
    id: str
    kind: OperationKind
    date: date
    order_number: str | None
    posting_number: str | None
    product_name: str | None
    sku: str | None
    reason: str | None
    quantity: int | None = Field(ge=1)
    amount_kopecks: int | None = Field(
        description="Стоимость единиц в возврате или отмене по данным Ozon в копейках, если цена передана в рублях"
    )
    status: str | None = Field(description="Отображаемое название статуса Ozon")


class OzonReturnsReport(BaseModel):
    status: Literal["ok", "not_configured", "unavailable"]
    rows: list[OzonReturn]


def _positive_id(value: Any) -> int | None:
    if (
        type(value) is str
        and value.isascii()
        and value.isdecimal()
        and len(value) <= 20
    ):
        value = int(value)
    return value if type(value) is int and value > 0 else None


def _text(value: Any) -> str | None:
    return (value.strip() or None) if isinstance(value, str) else None


def _identifier(value: Any) -> str | None:
    return str(value) if type(value) is int and value > 0 else _text(value)


def _return_date(record: dict[str, Any]) -> date | None:
    logistic = record.get("logistic")
    if not isinstance(logistic, dict):
        raise OzonUnavailable
    value = logistic.get("return_date")
    if value is None:
        return None
    if not isinstance(value, str):
        raise OzonUnavailable
    try:
        moment = datetime.fromisoformat(value)
        if moment.tzinfo is None:
            raise OzonUnavailable
        return moment.astimezone(MOSCOW).date()
    except (ValueError, OverflowError):
        raise OzonUnavailable from None


def _value_in_kopecks(price: Any, quantity: int | None) -> int | None:
    if (
        quantity is None
        or not isinstance(price, dict)
        or price.get("currency_code") != "RUB"
    ):
        return None
    value = price.get("price")
    if type(value) not in (int, float, str):
        return None
    try:
        amount = Decimal(str(value))
        if not amount.is_finite() or amount < 0:
            return None
        return int(
            (amount * quantity * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        )
    except DecimalException:
        return None


def _return_row(
    record: dict[str, Any], return_id: int, kind: OperationKind, day: date
) -> OzonReturn:
    product = record.get("product")
    if not isinstance(product, dict):
        product = {}
    quantity = product.get("quantity")
    if type(quantity) is not int or quantity < 1:
        quantity = None
    visual = record.get("visual")
    status = visual.get("status") if isinstance(visual, dict) else None
    return OzonReturn(
        id=str(return_id),
        kind=kind,
        date=day,
        order_number=_identifier(record.get("order_number")),
        posting_number=_identifier(record.get("posting_number")),
        product_name=_text(product.get("name")),
        sku=_identifier(product.get("sku")),
        reason=_text(record.get("return_reason_name")),
        quantity=quantity,
        amount_kopecks=_value_in_kopecks(product.get("price"), quantity),
        status=_text(status.get("display_name")) if isinstance(status, dict) else None,
    )


def _load_returns(
    ozon: OzonClient, start: date, end: date, deadline: float
) -> list[OzonReturn]:
    since, until = _utc_stamp(start, time.min), _utc_stamp(end, time.max)
    rows: dict[int, OzonReturn] = {}
    superseded: set[tuple[OperationKind, int]] = set()
    cursor = 0
    seen_cursors: set[int] = set()
    for _ in range(25):
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise OzonUnavailable
        page = ozon.read_return_page(since, until, cursor, timeout=min(8, remaining))
        if not isinstance(page, dict):
            raise OzonUnavailable
        records, has_next = page.get("returns"), page.get("has_next")
        if not isinstance(records, list) or type(has_next) is not bool:
            raise OzonUnavailable
        for record in records:
            if not isinstance(record, dict) or not isinstance(record.get("type"), str):
                raise OzonUnavailable
            kind = OPERATION_KINDS.get(record["type"])
            if kind is None:
                continue
            return_id = _positive_id(record.get("id"))
            if return_id is None:
                raise OzonUnavailable
            day = _return_date(record)
            if day is None:
                continue
            predecessor = _positive_id(record.get("source_id"))
            if predecessor is not None and predecessor != return_id:
                superseded.add((kind, predecessor))
            if start <= day <= end and return_id not in rows:
                rows[return_id] = _return_row(record, return_id, kind, day)
        if not has_next:
            sorted_ids = sorted(
                (
                    identifier
                    for identifier, row in rows.items()
                    if (row.kind, identifier) not in superseded
                ),
                key=lambda identifier: (rows[identifier].date, identifier),
                reverse=True,
            )
            return [rows[identifier] for identifier in sorted_ids]
        next_cursor = _positive_id(records[-1].get("id")) if records else None
        if next_cursor is None or next_cursor in seen_cursors:
            raise OzonUnavailable
        seen_cursors.add(next_cursor)
        cursor = next_cursor
    raise OzonUnavailable


def read_ozon_returns(
    ozon: OzonClient, start: date, end: date, deadline: float
) -> OzonReturnsReport:
    if not ozon.configured:
        return OzonReturnsReport(status="not_configured", rows=[])
    try:
        rows = _load_returns(ozon, start, end, deadline)
    except OzonNotConfigured:
        return OzonReturnsReport(status="not_configured", rows=[])
    except OzonUnavailable:
        return OzonReturnsReport(status="unavailable", rows=[])
    return OzonReturnsReport(status="ok", rows=rows)


@router.get(
    "/api/admin/ozon/returns",
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS,
)
def admin_ozon_returns(
    request: Request,
    response: Response,
    period: Annotated[tuple[date, date], Depends(_report_dates)],
) -> OzonReturnsReport:
    response.headers["Cache-Control"] = "no-store"
    return read_ozon_returns(
        request.app.state.ozon, *period, deadline=monotonic() + REQUEST_SECONDS
    )
