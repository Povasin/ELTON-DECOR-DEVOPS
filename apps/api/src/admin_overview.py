from collections import Counter, OrderedDict
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from functools import partial
from itertools import batched
from re import fullmatch
from threading import Lock
from time import monotonic
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from .admin_auth import require_admin
from .admin_overview_locality import classify_posting_locality, cluster_key
from .ozon import OzonClient, OzonUnavailable, ProductReference
from .ozon_economics import (
    AllocatedExpenses,
    ItemAccruals,
    OverviewFinancialBreakdown,
    OzonAnalyticsProduct,
    OzonAnalyticsReport,
    OzonAnalyticsTotals,
    OzonFinancialBreakdown,
    OzonFunnelMetrics,
    OzonProductEconomics,
    item_accruals,
    item_counts,
)
from .ozon_funnel import read_funnel
from .ozon_performance import OzonPerformanceClient, PerformanceSpend

MOSCOW = timezone(timedelta(hours=3))
FIRST_FINANCE_DAY = date(2022, 1, 1)
MAX_PERIOD_DAYS = 92
CACHE_SECONDS = 600
REQUEST_SECONDS = 30
DATE_PATTERN = r"^\d{4}-\d{2}-\d{2}$"
# Finance accrual types documented by the Seller API dictionary for direct
# marketplace services. Shared inventory expenses are outside this calculation.
ITEM_ORDER_COSTS = {1, 38, 39, 71, 137}
ITEM_PROMOTION_COSTS = {95}
CHANNEL_PROMOTION_COSTS: dict[int, Literal["cpc", "cpo"]] = {41: "cpc", 54: "cpo"}
FBO_INVENTORY_COSTS = {46, 58}
RETURN_SERVICE_IDS = {45, 53, 59, 71, 136, 137}
router = APIRouter()


class OverviewModel(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class OverviewMetrics(OverviewModel):
    revenue_kopecks: int | None = None
    profit_kopecks: int | None = None
    cost_kopecks: int | None = None
    orders: int | None = None
    cancelled_orders: int | None = Field(
        default=None,
        description="Число полностью отменённых заказов, оформленных за период.",
    )
    delivered_units: int | None = None
    returned_units: int | None = None
    average_delivery_days: float | None = None
    late_delivery_percent: float | None = None
    unprofitable_products: int | None = None
    pending_returns: int | None = None


class OverviewChannel(OverviewModel):
    status: Literal["ready", "partial", "not_configured", "unavailable"]
    current: OverviewMetrics = Field(default_factory=OverviewMetrics)
    previous: OverviewMetrics = Field(default_factory=OverviewMetrics)
    fetched_at: datetime | None = None
    financial_breakdown: OzonFinancialBreakdown | OverviewFinancialBreakdown | None = (
        None
    )


class OverviewLeader(OverviewModel):
    offer_id: str
    sku: str | None = None
    title: str
    units: int | None = None
    revenue_kopecks: int | None = None
    image_url: str | None = None


class OverviewOrder(OverviewModel):
    id: str
    channel: Literal["site", "ozon"]
    date: datetime
    status: str
    amount_kopecks: int | None = None


class OverviewTrendPoint(OverviewModel):
    from_: date = Field(serialization_alias="from")
    to: date
    site_kopecks: int | None
    ozon_kopecks: int | None


class OverviewCluster(OverviewModel):
    cluster: str = Field(description="Название кластера назначения в Seller API")
    local: int = Field(ge=0)
    total: int = Field(ge=0)


class OverviewResponse(OverviewModel):
    from_: date = Field(serialization_alias="from")
    to: date
    site: OverviewChannel
    ozon: OverviewChannel
    leaders: list[OverviewLeader] = Field(default_factory=list)
    recent_orders: list[OverviewOrder] = Field(default_factory=list)
    profit_trend: list[OverviewTrendPoint] = Field(default_factory=list)
    locality: list[OverviewCluster] | None = Field(
        default=None,
        description="Доставленные товары FBO с известными кластерами маршрута, по кластеру назначения Ozon.",
    )


@dataclass(frozen=True)
class Accruals:
    revenue_kopecks: int
    by_sku: dict[str, int]
    units_by_sku: dict[str, int | None]
    days: dict[date, "FinanceDay"]


@dataclass(frozen=True)
class SaleAccrual:
    unit_number: str
    sku: str
    revenue_kopecks: int
    units: int | None


@dataclass(frozen=True)
class SellerAdjustment:
    unit_number: str
    amount_kopecks: int | None
    kind: Literal[
        "commission", "logistics", "acquiring", "promotion", "other", "cpc", "cpo"
    ] = "other"


@dataclass(frozen=True)
class ProductCharge:
    unit_number: str
    sku: str
    amount_kopecks: int | None
    kind: Literal["logistics", "acquiring", "commission", "other", "cpc"] = "logistics"
    return_amount_kopecks: int | None = 0


@dataclass(frozen=True)
class ReturnEvent:
    day: date
    posting_number: str
    sku: str
    units: int | None


@dataclass(frozen=True)
class FinanceDay:
    sales: tuple[SaleAccrual, ...]
    adjustments: tuple[SellerAdjustment, ...]
    product_charges: tuple[ProductCharge, ...]
    fbo_adjustments: tuple[SellerAdjustment, ...] = ()


@dataclass(frozen=True)
class Postings:
    orders: dict[str, OverviewOrder]
    products: dict[str, tuple[str, str]]
    external_numbers: set[str]
    complete: bool
    locality: list[OverviewCluster] | None = None
    delivered_postings: dict[str, int | None] = field(default_factory=dict)
    order_numbers: dict[str, str] = field(default_factory=dict)
    order_statuses: dict[str, set[str]] = field(default_factory=dict)
    item_quantities: dict[tuple[str, str], tuple[int | None, bool]] = field(
        default_factory=dict
    )
    item_order_ids: dict[str, str] = field(default_factory=dict)
    order_items_complete: bool = True

    @property
    def cancelled_orders(self) -> int | None:
        if not self.complete:
            return None
        cancelled = 0
        for statuses in self.order_statuses.values():
            if statuses == {"cancelled"}:
                cancelled += 1
            elif "" in statuses and statuses <= {"", "cancelled"}:
                return None
        return cancelled

    @property
    def delivered_units(self) -> int | None:
        quantities = self.delivered_postings.values()
        if self.complete and None not in quantities:
            return sum(quantity for quantity in quantities if quantity is not None)
        return None


@dataclass(frozen=True)
class ItemCosts:
    prices: dict[str, int]
    offers: dict[str, str]
    leader_catalog: dict[str, ProductReference] | None


def _money(amount: Any) -> int:
    if not isinstance(amount, (int, float, str)) or isinstance(amount, bool):
        raise OzonUnavailable
    try:
        value = Decimal(str(amount))
        if not value.is_finite() or not -(10**13) <= value <= 10**13:
            raise OzonUnavailable
        return int((value * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    except InvalidOperation:
        raise OzonUnavailable from None


def _identifier(value: Any) -> str:
    return str(value)[:255] if type(value) in (str, int) else ""


def _rubles(value: Any) -> int | None:
    if not isinstance(value, dict) or value.get("currency") not in {"RUB", "RUR"}:
        return None
    try:
        return _money(value.get("amount"))
    except OzonUnavailable:
        return None


def _direct_seller_fees(
    record: dict[str, Any],
    unit_number: str,
    product_charges: list[ProductCharge],
    fbo_adjustments: list[SellerAdjustment],
) -> Iterator[SellerAdjustment]:
    category = record.get("accrued_category")
    if category == "ITEM":
        item_fees = record.get("item_fees")
        for item in item_fees.get("fees") or [] if isinstance(item_fees, dict) else ():
            for fee in item.get("fees") or [] if isinstance(item, dict) else ():
                if not isinstance(fee, dict):
                    continue
                type_id = fee.get("type_id")
                if type_id in FBO_INVENTORY_COSTS:
                    fbo_adjustments.append(
                        SellerAdjustment(unit_number, _rubles(fee.get("accrued")))
                    )
                if type_id == 41:
                    product_charges.append(
                        ProductCharge(
                            unit_number,
                            _identifier(item.get("sku")),
                            _rubles(fee.get("accrued")),
                            "cpc",
                        )
                    )
                if type_id in CHANNEL_PROMOTION_COSTS:
                    yield SellerAdjustment(
                        unit_number,
                        _rubles(fee.get("accrued")),
                        CHANNEL_PROMOTION_COSTS[type_id],
                    )
                if type_id in (ITEM_ORDER_COSTS | ITEM_PROMOTION_COSTS):
                    amount = _rubles(fee.get("accrued"))
                    if type_id == 1:
                        product_charges.append(
                            ProductCharge(
                                unit_number,
                                _identifier(item.get("sku")),
                                amount,
                                "acquiring",
                            )
                        )
                        yield SellerAdjustment(unit_number, amount, "acquiring")
                    elif type_id in ITEM_PROMOTION_COSTS:
                        yield SellerAdjustment(unit_number, amount, "promotion")
                    else:
                        product_charges.append(
                            ProductCharge(
                                unit_number,
                                _identifier(item.get("sku")),
                                amount,
                                "other",
                                amount if type_id in RETURN_SERVICE_IDS else 0,
                            )
                        )
                        yield SellerAdjustment(unit_number, amount)
    elif category == "NON_ITEM":
        fee = record.get("non_item_fee")
        if not isinstance(fee, dict):
            return
        if fee.get("type_id") in FBO_INVENTORY_COSTS:
            fbo_adjustments.append(
                SellerAdjustment(unit_number, _rubles(fee.get("accrued")))
            )
        if (type_id := fee.get("type_id")) in CHANNEL_PROMOTION_COSTS:
            yield SellerAdjustment(
                unit_number,
                _rubles(fee.get("accrued")),
                CHANNEL_PROMOTION_COSTS[type_id],
            )


def _goods_cost(
    sales: tuple[SaleAccrual, ...], sku_costs: dict[str, int]
) -> int | None:
    total = 0
    for sale in sales:
        if sale.revenue_kopecks <= 0:
            # Returning money does not establish that the product is resellable.
            continue
        price = sku_costs.get(sale.sku)
        if sale.units is None or price is None:
            return None
        total += sale.units * price
    return total


def _expense_totals(period: Accruals) -> dict[str, int | None]:
    expenses: Counter[str] = Counter()
    unconfirmed: set[str] = set()
    for day in period.days.values():
        for adjustment in day.adjustments:
            if adjustment.amount_kopecks is None:
                unconfirmed.add(adjustment.kind)
            else:
                expenses[adjustment.kind] -= adjustment.amount_kopecks
    return {**expenses, **dict.fromkeys(unconfirmed)}


def _sum_known(amounts: list[int | None]) -> int | None:
    if None in amounts:
        return None
    return sum(amount for amount in amounts if amount is not None)


def _financial_breakdown(
    period: Accruals,
    sku_costs: dict[str, int],
    *,
    expenses: dict[str, int | None] | None = None,
) -> OverviewFinancialBreakdown:
    if expenses is None:
        expenses = _expense_totals(period)
    refunds = 0
    goods_cost = 0
    goods_confirmed = True
    for day in period.days.values():
        refunds += sum(min(0, sale.revenue_kopecks) for sale in day.sales)
        cost = _goods_cost(day.sales, sku_costs)
        if cost is None:
            goods_confirmed = False
        else:
            goods_cost += cost
    return OverviewFinancialBreakdown(
        returns_kopecks=refunds,
        goods_cost_kopecks=goods_cost if goods_confirmed else None,
        commission_kopecks=expenses.get("commission") or 0,
        logistics_kopecks=expenses.get("logistics") or 0,
        acquiring_kopecks=expenses.get("acquiring", 0),
        promotion_kopecks=_sum_known(
            [expenses.get(kind, 0) for kind in ("promotion", "cpc", "cpo")]
        ),
        other_kopecks=expenses.get("other", 0),
    )


def _analytics_finances(
    period: Accruals,
    sku_costs: dict[str, int],
    spend: PerformanceSpend | None,
    summary: OverviewMetrics | OzonAnalyticsTotals,
) -> OzonFinancialBreakdown:
    expenses = _expense_totals(period)
    if spend is not None:
        # Performance and the Seller ledger can contain the same advertising charge.
        for kind in ("cpc", "cpo"):
            expenses[kind] = sum(
                campaign.amount_kopecks
                for campaign in spend.campaigns
                if campaign.kind == kind
            )
    fbo_amount = _sum_known(
        [
            None if fee.amount_kopecks is None else -fee.amount_kopecks
            for day in period.days.values()
            for fee in day.fbo_adjustments
        ]
    )
    breakdown = _financial_breakdown(period, sku_costs, expenses=expenses)
    summary.revenue_kopecks = period.revenue_kopecks
    summary.cost_kopecks = _sum_known(
        [
            breakdown.goods_cost_kopecks,
            breakdown.commission_kopecks,
            breakdown.logistics_kopecks,
            breakdown.acquiring_kopecks,
            breakdown.promotion_kopecks,
            breakdown.other_kopecks,
            fbo_amount,
        ]
    )
    if summary.cost_kopecks is not None:
        summary.profit_kopecks = (
            period.revenue_kopecks + breakdown.returns_kopecks - summary.cost_kopecks
        )
    return OzonFinancialBreakdown(
        **breakdown.model_dump(),
        cpc_kopecks=expenses.get("cpc", 0),
        cpo_kopecks=expenses.get("cpo", 0),
        fbo_kopecks=fbo_amount,
    )


def _daily_profit(
    period: Accruals | None, sku_costs: dict[str, int], spend: PerformanceSpend | None
) -> dict[date, int | None]:
    if period is None:
        return {}
    daily_ads = spend.daily_expenses if spend is not None else None
    results: dict[date, int | None] = {}
    for day, entries in period.days.items():
        cogs = _goods_cost(entries.sales, sku_costs)
        adjustments = [
            entry.amount_kopecks
            for entry in entries.adjustments
            if daily_ads is None or entry.kind not in ("cpc", "cpo")
        ] + [entry.amount_kopecks for entry in entries.fbo_adjustments]
        net_adjustment = _sum_known(adjustments)
        if cogs is None or net_adjustment is None:
            results[day] = None
            continue
        revenue = sum(sale.revenue_kopecks for sale in entries.sales)
        promotion = sum(daily_ads.get(day, {}).values()) if daily_ads is not None else 0
        results[day] = revenue - cogs + net_adjustment - promotion
    return results


def _profit_trend(days: dict[date, int | None]) -> list[OverviewTrendPoint]:
    points = []
    interval = max(1, (len(days) + 15) // 16)
    for bucket in batched(days.items(), interval):
        known = [value for _, value in bucket if value is not None]
        points.append(
            OverviewTrendPoint(
                from_=bucket[0][0],
                to=bucket[-1][0],
                site_kopecks=None,
                ozon_kopecks=(sum(known) if len(known) == len(bucket) else None),
            )
        )
    return points


def _order_number(posting: str, known: dict[str, str]) -> str:
    if number := known.get(posting):
        return number
    # Ozon books some acquiring charges against the parent order identifier.
    match = fullmatch(r"(\d+-\d{4})-\d+", posting)
    return match[1] if match else ""


def _unprofitable_products(
    target: Accruals | None,
    periods: tuple[Accruals | None, ...],
    costs: ItemCosts,
    order_numbers: dict[str, str],
    returns: tuple[ReturnEvent, ...] | None,
) -> int | None:
    if target is None:
        return None
    sales = [
        sale
        for daily in target.days.values()
        for sale in daily.sales
        if sale.revenue_kopecks > 0
    ]
    if not sales:
        return 0
    if returns is None:
        return None

    gross: Counter[tuple[str, str]] = Counter()
    units: Counter[tuple[str, str]] = Counter()
    for sale in sales:
        if not sale.unit_number or sale.units is None or sale.sku not in costs.prices:
            return None
        key = (sale.unit_number, sale.sku)
        gross[key] += sale.revenue_kopecks
        units[key] += sale.units

    refunds: Counter[tuple[str, str]] = Counter()
    refunded_units: Counter[tuple[str, str]] = Counter()
    deliveries: dict[tuple[str, str], list[int | None]] = {}
    acquiring: dict[tuple[str, str], list[int | None]] = {}
    cohorts: dict[tuple[str, str], set[tuple[str, str]]] = {}
    for period in periods:
        if period is None:
            continue
        for day in period.days.values():
            for sale in day.sales:
                key = (sale.unit_number, sale.sku)
                order_number = _order_number(sale.unit_number, order_numbers)
                if sale.revenue_kopecks > 0 and order_number:
                    cohorts.setdefault((order_number, sale.sku), set()).add(key)
                if sale.revenue_kopecks < 0 and key in gross:
                    if sale.units is None:
                        return None
                    refunds[key] += sale.revenue_kopecks
                    refunded_units[key] += sale.units
            for charge in day.product_charges:
                if charge.kind not in {"acquiring", "logistics"}:
                    continue
                line = (charge.unit_number, charge.sku)
                destination = acquiring if charge.kind == "acquiring" else deliveries
                destination.setdefault(line, []).append(charge.amount_kopecks)

    physical_returns: Counter[tuple[str, str]] = Counter()
    posting_numbers = {posting for posting, _sku in gross}
    for event in returns:
        if not event.posting_number or (
            event.posting_number in posting_numbers and not event.sku
        ):
            return None
        key = (event.posting_number, event.sku)
        if key in gross:
            if event.units is None:
                return None
            physical_returns[key] += event.units

    lower_profit: Counter[str] = Counter()
    possible_cogs_recovery: Counter[str] = Counter()
    applied_order_charges: set[tuple[str, str]] = set()
    for key, amount in gross.items():
        posting, sku = key
        order_key = (_order_number(posting, order_numbers), sku)
        order_fees = (
            acquiring.get(order_key, ()) if order_key[0] and order_key != key else ()
        )
        if order_fees and (cohorts.get(order_key, set()) - gross.keys()):
            # The order-level fee covers more than one sale period.
            return None
        acquiring_fees = list(acquiring.get(key, ()))
        if order_fees and order_key not in applied_order_charges:
            acquiring_fees.extend(order_fees)
            applied_order_charges.add(order_key)
        delivery_fees = deliveries.get(key, ())
        if (
            (not acquiring_fees and not order_fees)
            or not delivery_fees
            or None in acquiring_fees
            or None in delivery_fees
            or not physical_returns[key] <= refunded_units[key] <= units[key]
        ):
            return None
        offer = costs.offers[sku]
        cost = costs.prices[sku]
        lower_profit[offer] += (
            amount
            + refunds[key]
            + sum(value for value in acquiring_fees if value is not None)
            + sum(value for value in delivery_fees if value is not None)
            - units[key] * cost
        )
        # A return can only reduce COGS after its condition is verified.
        # Where this could change the sign, the number of unprofitable offers is unknown.
        possible_cogs_recovery[offer] += refunded_units[key] * cost
    if any(
        profit < 0 <= profit + possible_cogs_recovery[offer]
        for offer, profit in lower_profit.items()
    ):
        return None
    return sum(profit < 0 for profit in lower_profit.values())


def _posting_price(products: Any) -> int | None:
    if not isinstance(products, list) or not products:
        return None
    total = 0
    for product in products:
        if not isinstance(product, dict):
            return None
        price = product.get("price")
        quantity = product.get("quantity")
        if (
            not isinstance(price, dict)
            or price.get("currency") not in {"RUB", "RUR"}
            or type(quantity) is not int
            or quantity < 1
        ):
            return None
        try:
            total += _money(price.get("amount")) * quantity
        except OzonUnavailable:
            return None
    return total


def _quantity(value: Any) -> int | None:
    return value if type(value) is int and value > 0 else None


def _delivered_quantity(products: Any) -> int | None:
    if not isinstance(products, list) or not products:
        return None
    units = 0
    for product in products:
        quantity = (
            _quantity(product.get("quantity")) if isinstance(product, dict) else None
        )
        if quantity is None:
            return None
        units += quantity
    return units


def _returned_quantity(
    events: tuple[ReturnEvent, ...] | None, start: date, end: date
) -> int | None:
    if events is None:
        return None
    counts = [event.units for event in events if start <= event.day <= end]
    return (
        None if None in counts else sum(count for count in counts if count is not None)
    )


def _merge_order(previous: OverviewOrder | None, order: OverviewOrder) -> OverviewOrder:
    if previous is None:
        return order
    amounts = (previous.amount_kopecks, order.amount_kopecks)
    if amounts[0] is None or amounts[1] is None:
        amount = None
    else:
        amount = amounts[0] + amounts[1]
    latest = previous if previous.date > order.date else order
    return latest.model_copy(update={"amount_kopecks": amount})


def _utc_stamp(day: date, clock: time) -> str:
    return (
        datetime.combine(day, clock, MOSCOW)
        .astimezone(UTC)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _pages(
    read: Callable[..., dict[str, Any]],
    collection: str,
    cursor_field: str,
    deadline: float,
) -> Iterator[list[dict[str, Any]]]:
    cursor = ""
    seen_cursors: set[str] = set()
    for _ in range(25):
        remaining = deadline - monotonic()
        if remaining <= 0:
            raise OzonUnavailable
        page = read(cursor, timeout=min(8, remaining))
        records = page.get(collection)
        if not isinstance(records, list) or not all(
            isinstance(record, dict) for record in records
        ):
            raise OzonUnavailable
        yield records
        cursor = page.get(cursor_field, "")
        if page.get("has_next") is False or (
            not cursor and page.get("has_next") is not True
        ):
            return
        if not isinstance(cursor, str) or not cursor or cursor in seen_cursors:
            raise OzonUnavailable
        seen_cursors.add(cursor)
    raise OzonUnavailable


class OverviewService:
    def __init__(
        self, ozon: OzonClient, performance: OzonPerformanceClient | None = None
    ):
        self._ozon = ozon
        self._performance = performance
        self._lock = Lock()
        self._finance: OrderedDict[date, tuple[float, FinanceDay]] = OrderedDict()
        self._postings: OrderedDict[tuple[date, date, bool], tuple[float, Postings]] = (
            OrderedDict()
        )
        self._fetched_at: datetime | None = None

    def _accrual_day(self, day: date, deadline: float) -> FinanceDay:
        stored = self._finance.get(day)
        if stored is not None and monotonic() - stored[0] < CACHE_SECONDS:
            self._finance.move_to_end(day)
            return stored[1]
        sales: list[SaleAccrual] = []
        adjustments: list[SellerAdjustment] = []
        product_charges: list[ProductCharge] = []
        fbo_adjustments: list[SellerAdjustment] = []
        seen: set[int] = set()
        read = partial(self._ozon.read_accrual_page, day.isoformat())
        for records in _pages(read, "accruals", "last_id", deadline):
            for record in records:
                record_id = record.get("accrual_id")
                if isinstance(record_id, int):
                    if record_id in seen:
                        continue
                    seen.add(record_id)
                unit_number = _identifier(record.get("unit_number"))
                posting = record.get("posting")
                if posting is None:
                    adjustments.extend(
                        _direct_seller_fees(
                            record, unit_number, product_charges, fbo_adjustments
                        )
                    )
                    continue
                if not isinstance(posting, dict) or not isinstance(
                    products := posting.get("products"), list
                ):
                    raise OzonUnavailable
                posting_revenue = 0
                commission_total = delivery_total = 0
                posting_fees_complete = True
                for product in products:
                    if not isinstance(product, dict):
                        raise OzonUnavailable
                    commission = product.get("commission")
                    delivery = product.get("delivery")
                    commission_fee = (
                        _rubles(commission.get("commission"))
                        if isinstance(commission, dict)
                        else None
                    )
                    delivery_fee = (
                        _rubles(delivery.get("total_accrued"))
                        if isinstance(delivery, dict)
                        else None
                    )
                    sku = _identifier(product.get("sku"))
                    if commission_fee is not None:
                        product_charges.append(
                            ProductCharge(
                                unit_number, sku, commission_fee, "commission"
                            )
                        )
                    if isinstance(delivery, dict):
                        services = delivery.get("services")
                        return_fees = (
                            [
                                _rubles(service.get("accrued"))
                                for service in services
                                if isinstance(service, dict)
                                and service.get("type_id") in RETURN_SERVICE_IDS
                            ]
                            if isinstance(services, list)
                            else []
                        )
                        product_charges.append(
                            ProductCharge(
                                unit_number,
                                sku,
                                delivery_fee,
                                return_amount_kopecks=(
                                    None
                                    if None in return_fees
                                    else sum(
                                        fee for fee in return_fees if fee is not None
                                    )
                                ),
                            )
                        )
                    posting_fees_complete &= (
                        commission_fee is not None and delivery_fee is not None
                    )
                    commission_total += commission_fee or 0
                    delivery_total += delivery_fee or 0
                    sale = (
                        commission.get("sale_amount")
                        if isinstance(commission, dict)
                        else None
                    )
                    if sale is None:
                        continue
                    if not isinstance(sale, dict) or sale.get("currency") not in {
                        "RUB",
                        "RUR",
                    }:
                        raise OzonUnavailable
                    value = _money(sale.get("amount"))
                    if value == 0:
                        continue
                    posting_revenue += value
                    raw_quantity = product.get("quantity")
                    units = (
                        _quantity(raw_quantity if value > 0 else abs(raw_quantity))
                        if type(raw_quantity) is int
                        else None
                    )
                    sales.append(
                        SaleAccrual(
                            unit_number,
                            sku,
                            value,
                            units,
                        )
                    )
                total = _rubles(record.get("total_amount"))
                if commission_total:
                    adjustments.append(
                        SellerAdjustment(unit_number, commission_total, "commission")
                    )
                if delivery_total:
                    adjustments.append(
                        SellerAdjustment(unit_number, delivery_total, "logistics")
                    )
                if total is not None:
                    other = total - posting_revenue - commission_total - delivery_total
                    if other:
                        adjustments.append(SellerAdjustment(unit_number, other))
                elif not posting_fees_complete:
                    adjustments.append(SellerAdjustment(unit_number, None))
        result = FinanceDay(
            tuple(sales),
            tuple(adjustments),
            tuple(product_charges),
            tuple(fbo_adjustments),
        )
        self._finance[day] = (monotonic(), result)
        self._finance.move_to_end(day)
        if len(self._finance) > 400:
            self._finance.popitem(last=False)
        self._fetched_at = datetime.now(UTC)
        return result

    def _finance_period(
        self, start: date, end: date, deadline: float, external_numbers: set[str]
    ) -> Accruals | None:
        if start < FIRST_FINANCE_DAY:
            return None
        totals: Counter[str] = Counter()
        units: dict[str, int | None] = {}
        days: dict[date, FinanceDay] = {}
        revenue = 0
        for offset in range((end - start).days + 1):
            day = start + timedelta(days=offset)
            try:
                daily = self._accrual_day(day, deadline)
            except OzonUnavailable:
                return None
            sales = tuple(
                line for line in daily.sales if line.unit_number not in external_numbers
            )
            adjustments = tuple(
                line
                for line in daily.adjustments
                if line.unit_number not in external_numbers
            )
            days[day] = FinanceDay(
                sales,
                adjustments,
                tuple(
                    line
                    for line in daily.product_charges
                    if line.unit_number not in external_numbers
                ),
                tuple(
                    line
                    for line in daily.fbo_adjustments
                    if line.unit_number not in external_numbers
                ),
            )
            for sale in sales:
                if sale.revenue_kopecks <= 0:
                    continue
                revenue += sale.revenue_kopecks
                if sku := sale.sku:
                    totals[sku] += sale.revenue_kopecks
                    previous_units = units.get(sku, 0)
                    units[sku] = (
                        None
                        if sale.units is None or previous_units is None
                        else previous_units + sale.units
                    )
        return Accruals(revenue, dict(totals), units, days)

    def _current_costs(
        self,
        periods: tuple[Accruals | None, ...],
        products: dict[str, tuple[str, str]],
        leader_skus: set[str],
        deadline: float,
    ) -> ItemCosts:
        skus = {
            entry.sku
            for period in periods
            if period is not None
            for day in period.days.values()
            for entry in day.sales
            if entry.sku and entry.revenue_kopecks > 0
        }
        offers = {
            sku: products[sku][0]
            for sku in skus
            if sku in products and products[sku][0]
        }
        unknown_offers = skus - offers.keys()
        catalog_skus = (
            sorted(leader_skus) + sorted(unknown_offers - leader_skus)
            if unknown_offers
            else []
        )
        leader_catalog: dict[str, ProductReference] = {}
        for batch in batched(catalog_skus, 1000):
            remaining = deadline - monotonic()
            if remaining <= 0:
                break
            try:
                catalog = self._ozon.read_product_catalog(
                    list(batch), timeout=min(8, remaining)
                )
            except OzonUnavailable:
                break
            for sku, product in catalog.items():
                offers.setdefault(sku, product.offer_id)
                if sku in leader_skus:
                    leader_catalog[sku] = product
        costs: dict[str, int] = {}
        for batch in batched(sorted(set(offers.values())), 1000):
            pending = set(batch)
            read = partial(self._ozon.read_cost_page, list(batch))
            try:
                for items in _pages(read, "items", "cursor", deadline):
                    for item in items:
                        offer_id = item.get("offer_id")
                        if not isinstance(offer_id, str) or offer_id not in pending:
                            continue
                        pending.remove(offer_id)
                        price = item.get("price")
                        if (
                            not isinstance(price, dict)
                            or price.get("currency_code") != "RUB"
                        ):
                            continue
                        try:
                            amount = _money(price.get("net_price"))
                        except OzonUnavailable:
                            continue
                        if amount > 0:
                            costs[offer_id] = amount
                    if not pending or not items:
                        break
            except OzonUnavailable:
                break
        return ItemCosts(
            {sku: costs[offer] for sku, offer in offers.items() if offer in costs},
            offers,
            leader_catalog if unknown_offers else None,
        )

    def _leader_images(
        self, skus: list[str], costs: ItemCosts, deadline: float
    ) -> dict[str, str]:
        catalog = costs.leader_catalog
        if catalog is None:
            remaining = deadline - monotonic()
            if not skus or remaining <= 0:
                return {}
            try:
                catalog = self._ozon.read_product_catalog(
                    skus, timeout=min(2, remaining)
                )
            except OzonUnavailable:
                return {}
        return {
            sku: product.image_url
            for sku, product in catalog.items()
            if product.image_url and costs.offers.get(sku) == product.offer_id
        }

    def _shipment_period(
        self, start: date, end: date, fbo: bool, deadline: float
    ) -> Postings:
        key = (start, end, fbo)
        stored = self._postings.get(key)
        if stored is not None and monotonic() - stored[0] < CACHE_SECONDS:
            self._postings.move_to_end(key)
            return stored[1]
        orders: dict[str, OverviewOrder] = {}
        products: dict[str, tuple[str, str]] = {}
        external_numbers: set[str] = set()
        seen_postings: set[str] = set()
        delivered_postings: dict[str, int | None] = {}
        order_numbers: dict[str, str] = {}
        order_statuses: dict[str, set[str]] = {}
        item_quantities: dict[tuple[str, str], tuple[int | None, bool]] = {}
        cluster_names: dict[str, str] = {}
        item_order_ids: dict[str, str] = {}
        order_items_complete = True
        local_units: Counter[str] = Counter()
        route_units: Counter[str] = Counter()
        complete = True
        since, until = _utc_stamp(start, time.min), _utc_stamp(end, time.max)

        def read(cursor: str, *, timeout: float) -> dict[str, Any]:
            nonlocal order_items_complete
            page = self._ozon.read_posting_page(
                since, until, cursor, fbo=fbo, timeout=timeout
            )
            if type(page.get("has_next")) is not bool:
                order_items_complete = False
            return page

        for records in _pages(read, "postings", "cursor", deadline):
            for record in records:
                order_id = _identifier(record.get("order_id"))
                number = _identifier(record.get("order_number"))
                posting_number = _identifier(record.get("posting_number"))
                external = record.get("external_order")
                if isinstance(external, dict) and external.get("is_external") is True:
                    external_numbers.update(filter(None, (number, posting_number)))
                    continue
                if posting_number:
                    if posting_number in seen_postings:
                        previous_order_id = item_order_ids.get(posting_number)
                        if (
                            previous_order_id is not None
                            and previous_order_id != order_id
                        ):
                            order_items_complete = False
                        continue
                    seen_postings.add(posting_number)
                day = record.get("created_at") or record.get("in_process_at")
                try:
                    timestamp = (
                        datetime.fromisoformat(day) if isinstance(day, str) else None
                    )
                except ValueError:
                    timestamp = None
                if timestamp is None or timestamp.tzinfo is None or not order_id:
                    complete = False
                    continue
                if not start <= timestamp.astimezone(MOSCOW).date() <= end:
                    continue
                if fbo and (locality := classify_posting_locality(record)) is not None:
                    cluster, is_local, units = locality
                    normalized = cluster_key(cluster)
                    cluster_names.setdefault(normalized, cluster)
                    route_units[normalized] += units
                    if is_local:
                        local_units[normalized] += units
                items = record.get("products")
                item_posting = posting_number or f"order:{order_id}"
                item_order_ids[item_posting] = order_id
                if not isinstance(items, list) or not items:
                    order_items_complete = False
                status = _identifier(record.get("status"))
                order_statuses.setdefault(order_id, set()).add(status)
                if posting_number and number:
                    order_numbers[posting_number] = number
                if status == "delivered":
                    delivered_postings[posting_number] = (
                        _delivered_quantity(items) if posting_number else None
                    )
                orders[order_id] = _merge_order(
                    orders.get(order_id),
                    OverviewOrder(
                        id=number or order_id,
                        channel="ozon",
                        date=timestamp,
                        status=status,
                        amount_kopecks=_posting_price(items),
                    ),
                )
                for product in items if isinstance(items, list) else ():
                    if isinstance(product, dict) and (
                        sku := _identifier(product.get("sku"))
                    ):
                        products[sku] = (
                            _identifier(product.get("offer_id")),
                            _identifier(product.get("name")) or f"SKU {sku}",
                        )
                        key = (item_posting, sku)
                        previous, _delivered = item_quantities.get(key, (0, False))
                        quantity = _quantity(product.get("quantity"))
                        item_quantities[key] = (
                            None
                            if previous is None or quantity is None
                            else previous + quantity,
                            status == "delivered",
                        )
                    else:
                        order_items_complete = False
        clusters = (
            [
                OverviewCluster(
                    cluster=cluster_names[normalized],
                    local=local_units[normalized],
                    total=units,
                )
                for normalized, units in sorted(route_units.items())
            ]
            if fbo and complete
            else None
        )
        result = Postings(
            orders,
            products,
            external_numbers,
            complete,
            clusters,
            delivered_postings,
            order_numbers,
            order_statuses,
            item_quantities,
            item_order_ids,
            order_items_complete,
        )
        self._postings[key] = (monotonic(), result)
        self._postings.move_to_end(key)
        if len(self._postings) > 32:
            self._postings.popitem(last=False)
        self._fetched_at = datetime.now(UTC)
        return result

    def _orders_period(
        self, start: date, end: date, deadline: float
    ) -> tuple[int | None, Postings]:
        orders: dict[str, OverviewOrder] = {}
        products: dict[str, tuple[str, str]] = {}
        external_numbers: set[str] = set()
        delivered_postings: dict[str, int | None] = {}
        order_numbers: dict[str, str] = {}
        order_statuses: dict[str, set[str]] = {}
        item_quantities: dict[tuple[str, str], tuple[int | None, bool]] = {}
        item_order_ids: dict[str, str] = {}
        complete = True
        order_items_complete = True
        locality: list[OverviewCluster] | None = None
        for fbo in (True, False):
            try:
                postings = self._shipment_period(start, end, fbo, deadline)
            except OzonUnavailable:
                complete = False
                continue
            complete = complete and postings.complete
            order_items_complete = (
                order_items_complete and postings.order_items_complete
            )
            if fbo:
                locality = postings.locality
            for order_id, order in postings.orders.items():
                orders[order_id] = _merge_order(orders.get(order_id), order)
            products.update(postings.products)
            external_numbers.update(postings.external_numbers)
            order_numbers.update(postings.order_numbers)
            for posting, order_id in postings.item_order_ids.items():
                if item_order_ids.setdefault(posting, order_id) != order_id:
                    order_items_complete = False
            for key, quantity in postings.item_quantities.items():
                if key in item_quantities and item_quantities[key] != quantity:
                    item_quantities[key] = (
                        None,
                        item_quantities[key][1] or quantity[1],
                    )
                else:
                    item_quantities[key] = quantity
            for order_id, statuses in postings.order_statuses.items():
                order_statuses.setdefault(order_id, set()).update(statuses)
            for number, quantity in postings.delivered_postings.items():
                if (
                    number in delivered_postings
                    and delivered_postings[number] != quantity
                ):
                    delivered_postings[number] = None
                else:
                    delivered_postings[number] = quantity
        for number in external_numbers:
            delivered_postings.pop(number, None)
        return len(orders) if complete else None, Postings(
            orders,
            products,
            external_numbers,
            complete,
            locality,
            delivered_postings,
            order_numbers,
            order_statuses,
            {
                key: value
                for key, value in item_quantities.items()
                if key[0] not in external_numbers
            },
            item_order_ids,
            order_items_complete,
        )

    def catalog_order_counts(
        self, start: date, end: date, deadline: float, canonical_skus: dict[str, str]
    ) -> dict[str, int] | None:
        remaining = deadline - monotonic()
        if remaining <= 0 or not self._lock.acquire(timeout=remaining):
            return None
        try:
            _, postings = self._orders_period(start, end, deadline)
            if not postings.complete or not postings.order_items_complete:
                return None
            orders_by_sku: dict[str, set[str]] = {}
            for posting, sku in postings.item_quantities:
                canonical = canonical_skus.get(sku)
                if (
                    canonical is None
                    or postings.order_numbers.get(posting) in postings.external_numbers
                ):
                    continue
                order_id = postings.item_order_ids.get(posting)
                if order_id is None:
                    return None
                orders_by_sku.setdefault(canonical, set()).add(order_id)
            return {sku: len(orders) for sku, orders in orders_by_sku.items()}
        finally:
            self._lock.release()

    def _return_events(
        self, start: date, end: date, deadline: float, external_numbers: set[str]
    ) -> tuple[ReturnEvent, ...] | None:
        if start < FIRST_FINANCE_DAY:
            return None
        read = partial(
            self._ozon.read_return_page,
            _utc_stamp(start, time.min),
            _utc_stamp(end, time.max),
        )
        events: dict[int, ReturnEvent] = {}
        superseded: set[int] = set()
        cursor = 0
        seen_cursors: set[int] = set()
        for _ in range(25):
            remaining = deadline - monotonic()
            if remaining <= 0:
                return None
            try:
                page = read(cursor, timeout=min(8, remaining))
            except OzonUnavailable:
                return None
            rows = page.get("returns")
            has_next = page.get("has_next")
            if not isinstance(rows, list) or type(has_next) is not bool:
                return None
            for record in rows:
                if not isinstance(record, dict):
                    return None
                posting = _identifier(record.get("posting_number"))
                if (
                    record.get("type") != "ClientReturn"
                    or posting in external_numbers
                    or _identifier(record.get("order_number")) in external_numbers
                ):
                    continue
                record_id = _quantity(record.get("id"))
                if record_id is None:
                    return None
                if source := _quantity(record.get("source_id")):
                    superseded.add(source)
                logistic = record.get("logistic")
                returned = (
                    logistic.get("return_date") if isinstance(logistic, dict) else None
                )
                if not returned:
                    continue
                try:
                    moment = datetime.fromisoformat(returned)
                except (TypeError, ValueError):
                    return None
                if moment.tzinfo is None:
                    return None
                day = moment.astimezone(MOSCOW).date()
                if not start <= day <= end:
                    continue
                product = record.get("product")
                if not isinstance(product, dict):
                    return None
                events[record_id] = ReturnEvent(
                    day,
                    posting,
                    _identifier(product.get("sku")),
                    _quantity(product.get("quantity")),
                )
            if not has_next:
                self._fetched_at = datetime.now(UTC)
                return tuple(
                    event for key, event in events.items() if key not in superseded
                )
            next_cursor = _quantity(rows[-1].get("id")) if rows else None
            if next_cursor is None or next_cursor in seen_cursors:
                return None
            seen_cursors.add(next_cursor)
            cursor = next_cursor
        return None

    def _advertising_spend(
        self, start: date, end: date, deadline: float
    ) -> PerformanceSpend | None:
        if self._performance is None:
            return None
        return self._performance.read_spend(start, end, deadline)

    def ozon_analytics(self, start: date, end: date) -> OzonAnalyticsReport:
        report = OzonAnalyticsReport(from_=start, to=end)
        if not self._ozon.configured:
            report.status = "not_configured"
            return report
        deadline = monotonic() + REQUEST_SECONDS
        if not self._lock.acquire(timeout=REQUEST_SECONDS):
            return report
        try:
            previous_end = start - timedelta(days=1)
            previous_start = start - (end - previous_end)
            _, postings = self._orders_period(start, end, deadline)
            _, previous_postings = self._orders_period(
                previous_start, previous_end, deadline
            )
            external = postings.external_numbers | previous_postings.external_numbers
            current = self._finance_period(start, end, deadline, external)
            previous = self._finance_period(
                previous_start, previous_end, deadline, external
            )
            products = previous_postings.products | postings.products
            costs = self._current_costs((current, previous), products, set(), deadline)
            try:
                roster = self._ozon.read_catalog_roster(deadline)
            except OzonUnavailable:
                roster = {}

            def finances(
                period: Accruals | None,
                summary: OzonAnalyticsTotals,
                first: date,
                last: date,
            ) -> tuple[OzonFinancialBreakdown | None, AllocatedExpenses | None]:
                if period is None:
                    return None, None
                spend = self._advertising_spend(first, last, deadline)
                breakdown = _analytics_finances(period, costs.prices, spend, summary)
                return breakdown, AllocatedExpenses.for_period(breakdown, spend, roster)

            report.financial_breakdown, current_expenses = finances(
                current, report.current, start, end
            )
            _, previous_expenses = finances(
                previous, report.previous, previous_start, previous_end
            )

            analytics = read_funnel(self._ozon, start, end, deadline)
            counts = item_counts(postings)
            report.funnel = OzonFunnelMetrics(**analytics.totals)
            if report.funnel.ordered is None and postings.complete:
                ordered = [quantity for quantity, _ in counts.values()]
                if None not in ordered:
                    report.funnel.ordered = sum(
                        value for value in ordered if value is not None
                    )
            if report.funnel.delivered is None:
                report.funnel.delivered = postings.delivered_units

            items, previous_items = item_accruals(current), item_accruals(previous)
            skus = (
                set(products)
                | set(items)
                | set(previous_items)
                | set(analytics.by_sku)
                | set(roster)
                | (
                    current_expenses.cpc.keys()
                    if current_expenses is not None
                    else set()
                )
                | (
                    previous_expenses.cpc.keys()
                    if previous_expenses is not None
                    else set()
                )
            )
            catalog = dict(roster)
            missing = skus - set(catalog)
            remaining = deadline - monotonic()
            if missing and remaining > 0:
                try:
                    catalog.update(
                        self._ozon.read_product_catalog(
                            sorted(missing)[:1000], timeout=min(2, remaining)
                        )
                    )
                except OzonUnavailable:
                    pass
            for sku in sorted(skus):
                sku_cost = costs.prices.get(sku)
                current_item, details = (
                    items.get(sku, ItemAccruals()).metrics(
                        sku_cost, sku, current_expenses
                    )
                    if current_expenses is not None
                    else (OzonAnalyticsTotals(), OzonProductEconomics())
                )
                previous_item = (
                    previous_items.get(sku, ItemAccruals()).metrics(
                        sku_cost, sku, previous_expenses
                    )[0]
                    if previous_expenses is not None
                    else OzonAnalyticsTotals()
                )
                funnel = OzonFunnelMetrics(**analytics.by_sku.get(sku, {}))
                ordered, delivered = counts.get(
                    sku, (0, 0) if postings.complete else (None, None)
                )
                if funnel.ordered is None:
                    funnel.ordered = ordered
                if funnel.delivered is None:
                    funnel.delivered = delivered
                card = catalog.get(sku)
                fallback_title = analytics.titles.get(sku) or (
                    card.title if card else ""
                )
                offer, title = products.get(sku, ("", fallback_title or f"SKU {sku}"))
                offer_id = (
                    offer or costs.offers.get(sku) or (card.offer_id if card else None)
                )
                report.products.append(
                    OzonAnalyticsProduct(
                        sku=sku,
                        offer_id=offer_id,
                        title=title,
                        image_url=card.image_url
                        if card and offer_id == card.offer_id
                        else None,
                        current=current_item,
                        previous=previous_item,
                        funnel=funnel,
                        economics=details,
                    )
                )
            report.products.sort(
                key=lambda product: (
                    -(product.current.revenue_kopecks or 0),
                    product.title.casefold(),
                )
            )
            if (
                current is not None
                or report.products
                or any(
                    value is not None for value in report.funnel.model_dump().values()
                )
            ):
                report.status = (
                    "ready"
                    if report.current.profit_kopecks is not None
                    and all(
                        value is not None
                        for value in report.funnel.model_dump().values()
                    )
                    else "partial"
                )
            return report
        finally:
            self._lock.release()

    def report(self, start: date, end: date) -> OverviewResponse:
        report = OverviewResponse(
            from_=start,
            to=end,
            site=OverviewChannel(status="unavailable"),
            ozon=OverviewChannel(status="unavailable", fetched_at=self._fetched_at),
        )
        if not self._ozon.configured:
            report.ozon.status = "not_configured"
            return report
        deadline = monotonic() + REQUEST_SECONDS
        if not self._lock.acquire(timeout=REQUEST_SECONDS):
            return report
        try:
            length = (end - start).days + 1
            previous_start = start - timedelta(days=length)
            previous_end = start - timedelta(days=1)
            orders, postings = self._orders_period(start, end, deadline)
            previous_orders, previous_postings = self._orders_period(
                previous_start, previous_end, deadline
            )
            external = postings.external_numbers | previous_postings.external_numbers
            current = self._finance_period(start, end, deadline, external)
            previous = self._finance_period(
                previous_start, previous_end, deadline, external
            )
            leaders = (
                sorted(current.by_sku.items(), key=lambda item: -item[1])[:4]
                if current is not None
                else []
            )
            prices = self._current_costs(
                (current, previous),
                previous_postings.products | postings.products,
                {sku for sku, _amount in leaders},
                deadline,
            )
            spend = None
            if current is not None:
                spend = self._advertising_spend(start, end, deadline)
                report.ozon.financial_breakdown = _analytics_finances(
                    current, prices.prices, spend, report.ozon.current
                )
            if previous is not None:
                _analytics_finances(
                    previous,
                    prices.prices,
                    self._advertising_spend(previous_start, previous_end, deadline),
                    report.ozon.previous,
                )
            report.profit_trend = _profit_trend(
                _daily_profit(current, prices.prices, spend)
            )
            returns = self._return_events(
                previous_start, datetime.now(MOSCOW).date(), deadline, external
            )
            period_returns = returns
            if returns is None and end < datetime.now(MOSCOW).date():
                period_returns = self._return_events(
                    previous_start, end, deadline, external
                )
            order_numbers = previous_postings.order_numbers | postings.order_numbers
            report.ozon.current.orders = orders
            report.ozon.previous.orders = previous_orders
            report.ozon.current.cancelled_orders = postings.cancelled_orders
            report.ozon.previous.cancelled_orders = previous_postings.cancelled_orders
            report.ozon.current.delivered_units = postings.delivered_units
            report.ozon.previous.delivered_units = previous_postings.delivered_units
            report.ozon.current.returned_units = _returned_quantity(
                period_returns, start, end
            )
            report.ozon.previous.returned_units = _returned_quantity(
                period_returns, previous_start, previous_end
            )
            report.ozon.current.unprofitable_products = _unprofitable_products(
                current, (current, previous), prices, order_numbers, returns
            )
            report.ozon.previous.unprofitable_products = _unprofitable_products(
                previous, (current, previous), prices, order_numbers, returns
            )
            report.locality = postings.locality
            report.recent_orders = sorted(
                postings.orders.values(), key=lambda order: order.date, reverse=True
            )[:4]
            if current is not None:
                images = self._leader_images(
                    [sku for sku, _amount in leaders], prices, deadline
                )
                for sku, amount in leaders:
                    offer_id, title = postings.products.get(sku, (sku, f"SKU {sku}"))
                    report.leaders.append(
                        OverviewLeader(
                            offer_id=offer_id or sku,
                            sku=sku,
                            title=title,
                            units=current.units_by_sku[sku],
                            revenue_kopecks=amount,
                            image_url=images.get(sku),
                        )
                    )
            if (
                any(
                    value is not None
                    for value in (
                        orders,
                        previous_orders,
                        current,
                        previous,
                        period_returns,
                    )
                )
                or postings.orders
            ):
                report.ozon.status = "partial"
            report.ozon.fetched_at = self._fetched_at
            return report
        finally:
            self._lock.release()


def _report_dates(
    from_: Annotated[
        str,
        Query(alias="from", pattern=DATE_PATTERN, json_schema_extra={"format": "date"}),
    ],
    to: Annotated[
        str, Query(pattern=DATE_PATTERN, json_schema_extra={"format": "date"})
    ],
) -> tuple[date, date]:
    try:
        start, end = date.fromisoformat(from_), date.fromisoformat(to)
    except ValueError:
        raise HTTPException(422, "Проверьте даты отчёта") from None
    if not (
        FIRST_FINANCE_DAY <= start <= end <= datetime.now(MOSCOW).date()
        and (end - start).days < MAX_PERIOD_DAYS
    ):
        raise HTTPException(422, "Укажите прошедший период до 92 дней")
    return start, end


ADMIN_REPORT_ERRORS = {
    401: {"description": "Требуется доступ администратора"},
    503: {"description": "Доступ администратора не настроен"},
}


@router.get(
    "/api/admin/overview",
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS,
)
def admin_overview(
    request: Request,
    response: Response,
    period: Annotated[tuple[date, date], Depends(_report_dates)],
) -> OverviewResponse:
    response.headers["Cache-Control"] = "no-store"
    return request.app.state.overview.report(*period)


@router.get(
    "/api/admin/ozon/analytics",
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS,
)
def admin_ozon_analytics(
    request: Request,
    response: Response,
    period: Annotated[tuple[date, date], Depends(_report_dates)],
) -> OzonAnalyticsReport:
    response.headers["Cache-Control"] = "no-store"
    return request.app.state.overview.ozon_analytics(*period)
