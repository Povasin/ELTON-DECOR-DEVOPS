from collections import Counter
from dataclasses import dataclass, field
from datetime import date
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, ConfigDict, Field

if TYPE_CHECKING:
    from .admin_overview import Accruals, Postings
    from .ozon import ProductReference
    from .ozon_performance import PerformanceSpend


class AnalyticsModel(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class OzonAnalyticsTotals(AnalyticsModel):
    revenue_kopecks: int | None = None
    profit_kopecks: int | None = None
    cost_kopecks: int | None = None


class OzonFunnelMetrics(AnalyticsModel):
    impressions: int | None = None
    views: int | None = None
    cart: int | None = None
    ordered: int | None = None
    delivered: int | None = None


class OzonProductEconomics(AnalyticsModel):
    units: int | None = None
    goods_cost_kopecks: int | None = None
    commission_kopecks: int | None = None
    logistics_kopecks: int | None = None
    return_cost_kopecks: int | None = None
    cpc_kopecks: int | None = None
    cpo_kopecks: int | None = None
    fbo_kopecks: int | None = None


class OzonAnalyticsProduct(AnalyticsModel):
    sku: str
    offer_id: str | None
    title: str
    image_url: str | None
    current: OzonAnalyticsTotals
    previous: OzonAnalyticsTotals
    funnel: OzonFunnelMetrics
    economics: OzonProductEconomics


class OverviewFinancialBreakdown(AnalyticsModel):
    returns_kopecks: int
    goods_cost_kopecks: int | None
    commission_kopecks: int
    logistics_kopecks: int
    acquiring_kopecks: int | None
    promotion_kopecks: int | None
    other_kopecks: int | None


class OzonFinancialBreakdown(OverviewFinancialBreakdown):
    cpc_kopecks: int | None
    cpo_kopecks: int | None
    fbo_kopecks: int | None


class OzonAnalyticsReport(AnalyticsModel):
    from_: date = Field(serialization_alias="from")
    to: date
    status: Literal["ready", "partial", "not_configured", "unavailable"] = "unavailable"
    current: OzonAnalyticsTotals = Field(default_factory=OzonAnalyticsTotals)
    previous: OzonAnalyticsTotals = Field(default_factory=OzonAnalyticsTotals)
    funnel: OzonFunnelMetrics = Field(default_factory=OzonFunnelMetrics)
    financial_breakdown: OzonFinancialBreakdown | None = None
    products: list[OzonAnalyticsProduct] = Field(default_factory=list)


def split_evenly(total: int, skus: set[str]) -> dict[str, int]:
    if not skus:
        return {}
    share, remainder = divmod(abs(total), len(skus))
    sign = -1 if total < 0 else 1
    return {
        sku: sign * (share + (index < remainder))
        for index, sku in enumerate(sorted(skus))
    }


def allocate_cpc(
    spend: "PerformanceSpend", roster: dict[str, "ProductReference"]
) -> tuple[dict[str, int], bool]:
    models: dict[str, set[str]] = {}
    sku_models: dict[str, set[str]] = {}
    for sku, card in roster.items():
        if card.model_id is None:
            continue
        models.setdefault(card.model_id, set()).add(sku)
        for alias in (sku, *card.aliases):
            sku_models.setdefault(alias, set()).add(card.model_id)
    cpc: Counter[str] = Counter()
    complete = True
    for campaign in spend.campaigns:
        if campaign.kind != "cpc" or not campaign.amount_kopecks:
            continue
        model_ids = [sku_models.get(sku, set()) for sku in campaign.skus]
        model_id = set().union(*model_ids)
        if len(model_id) == 1 and all(model_ids):
            targets = models[next(iter(model_id))]
        elif campaign.exact_sku and len(campaign.skus) == 1 and not roster:
            targets = {campaign.skus[0]}
        else:
            complete = False
            continue
        cpc.update(split_evenly(campaign.amount_kopecks, targets))
    return dict(cpc), complete


@dataclass(frozen=True)
class AllocatedExpenses:
    cpc: dict[str, int]
    cpc_complete: bool
    cpo: dict[str, int] | None
    fbo: dict[str, int] | None

    @classmethod
    def for_period(
        cls,
        breakdown: OzonFinancialBreakdown,
        spend: "PerformanceSpend | None",
        roster: dict[str, "ProductReference"],
    ) -> "AllocatedExpenses":
        cpc, complete = (
            allocate_cpc(spend, roster)
            if spend is not None
            else ({}, breakdown.cpc_kopecks == 0)
        )

        def shared(total: int | None) -> dict[str, int] | None:
            if total == 0:
                return {}
            return (
                split_evenly(total, set(roster))
                if total is not None and roster
                else None
            )

        return cls(
            cpc, complete, shared(breakdown.cpo_kopecks), shared(breakdown.fbo_kopecks)
        )


def item_counts(postings: "Postings") -> dict[str, tuple[int | None, int | None]]:
    ordered: Counter[str] = Counter()
    delivered: Counter[str] = Counter()
    unknown_ordered: set[str] = set()
    unknown_delivered: set[str] = set()
    for (_posting, sku), (quantity, received) in postings.item_quantities.items():
        if quantity is None:
            unknown_ordered.add(sku)
            if received:
                unknown_delivered.add(sku)
        else:
            ordered[sku] += quantity
            if received:
                delivered[sku] += quantity
    return {
        sku: (
            None if not postings.complete or sku in unknown_ordered else ordered[sku],
            None
            if not postings.complete or sku in unknown_delivered
            else delivered[sku],
        )
        for sku in set(ordered) | unknown_ordered
    }


@dataclass
class ItemAccruals:
    gross: int = 0
    net: int = 0
    sold: int = 0
    sold_known: bool = True
    expenses: Counter[str] = field(default_factory=Counter)
    unknown: set[str] = field(default_factory=set)

    def expense(self, key: str, *, optional: bool = False) -> int | None:
        if key in self.unknown or (optional and key not in self.expenses):
            return None
        return self.expenses[key]

    def metrics(
        self,
        unit_cost: int | None,
        sku: str,
        expenses: AllocatedExpenses,
    ) -> tuple[OzonAnalyticsTotals, OzonProductEconomics]:
        cpc = expenses.cpc.get(
            sku, 0 if expenses.cpc_complete else self.expense("cpc", optional=True)
        )
        cpo = expenses.cpo.get(sku, 0) if expenses.cpo is not None else None
        fbo = expenses.fbo.get(sku, 0) if expenses.fbo is not None else None
        if not self.sold_known or (self.sold and unit_cost is None):
            goods = None
        else:
            goods = self.sold * (unit_cost or 0)
        commissions = [
            self.expense(kind) for kind in ("commission", "acquiring", "other")
        ]
        commission = (
            None
            if None in commissions
            else sum(value for value in commissions if value is not None)
        )
        logistics = self.expense("logistics")
        costs = (
            None
            if not expenses.cpc_complete
            or goods is None
            or commission is None
            or logistics is None
            or cpc is None
            or cpo is None
            or fbo is None
            else goods + commission + logistics + cpc + cpo + fbo
        )
        return OzonAnalyticsTotals(
            revenue_kopecks=self.gross,
            profit_kopecks=None if costs is None else self.net - costs,
            cost_kopecks=costs,
        ), OzonProductEconomics(
            units=self.sold if self.sold_known else None,
            goods_cost_kopecks=goods,
            commission_kopecks=commission,
            logistics_kopecks=logistics,
            return_cost_kopecks=self.expense("returns"),
            cpc_kopecks=cpc,
            cpo_kopecks=cpo,
            fbo_kopecks=fbo,
        )


def item_accruals(period: "Accruals | None") -> dict[str, ItemAccruals]:
    result: dict[str, ItemAccruals] = {}
    if period is None:
        return result
    for day in period.days.values():
        for sale in day.sales:
            if not sale.sku:
                continue
            item = result.setdefault(sale.sku, ItemAccruals())
            item.net += sale.revenue_kopecks
            if sale.revenue_kopecks > 0:
                item.gross += sale.revenue_kopecks
                item.sold_known &= sale.units is not None
                item.sold += sale.units or 0
        for charge in day.product_charges:
            if not charge.sku:
                continue
            item = result.setdefault(charge.sku, ItemAccruals())
            if charge.amount_kopecks is None:
                item.unknown.add(charge.kind)
            else:
                item.expenses[charge.kind] -= charge.amount_kopecks
            if charge.return_amount_kopecks is None:
                item.unknown.add("returns")
            else:
                item.expenses["returns"] -= charge.return_amount_kopecks
    return result
