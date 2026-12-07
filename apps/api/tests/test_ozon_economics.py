from datetime import date

from src.admin_overview import (
    Accruals,
    FinanceDay,
    SaleAccrual,
    SellerAdjustment,
    _analytics_finances,
)
from src.ozon import ProductReference
from src.ozon_economics import (
    AllocatedExpenses,
    OzonAnalyticsTotals,
    allocate_cpc,
    item_accruals,
    split_evenly,
)
from src.ozon_performance import CampaignSpend, PerformanceSpend


def test_cpc_splits_only_when_all_reported_skus_share_a_model():
    roster = {
        "10": ProductReference("first", None, model_id="1", aliases=("100",)),
        "20": ProductReference("second", None, model_id="1"),
        "30": ProductReference("third", None, model_id="2"),
    }
    spend = PerformanceSpend(
        (
            CampaignSpend("cpc", 101, ("100", "20")),
            CampaignSpend("cpc", 20, ("10",)),
            CampaignSpend("cpc", 80, ("10", "30")),
            CampaignSpend("cpo", 42),
        )
    )

    cpc, complete = allocate_cpc(spend, roster)

    assert cpc == {"10": 61, "20": 60}
    assert not complete


def test_channel_and_sku_profit_include_cpc_cpo_and_fbo_once():
    day = FinanceDay(
        (SaleAccrual("sale", "10", 2_000, 2), SaleAccrual("refund", "10", -500, 1)),
        (SellerAdjustment("", -150, "cpc"), SellerAdjustment("", -100, "cpo")),
        (),
        (SellerAdjustment("", -121),),
    )
    period = Accruals(2_000, {"10": 2_000}, {"10": 2}, {date(2026, 12, 3): day})
    spend = PerformanceSpend(
        (CampaignSpend("cpc", 150, ("10",)), CampaignSpend("cpo", 201))
    )
    roster = {
        "10": ProductReference("first", None, model_id="1"),
        "20": ProductReference("second", None, model_id="2"),
    }

    channel = OzonAnalyticsTotals()
    breakdown = _analytics_finances(period, {"10": 200}, spend, channel)
    allocation = AllocatedExpenses.for_period(breakdown, spend, roster)
    product, expenses = item_accruals(period)["10"].metrics(200, "10", allocation)

    assert (channel.revenue_kopecks, channel.cost_kopecks, channel.profit_kopecks) == (
        2_000,
        872,
        628,
    )
    assert breakdown.promotion_kopecks == 351
    assert allocation.cpo == {"10": 101, "20": 100}
    assert allocation.fbo == {"10": 61, "20": 60}
    assert (expenses.units, product.cost_kopecks, product.profit_kopecks) == (
        2,
        712,
        788,
    )


def test_even_split_preserves_negative_adjustments_to_the_kopeck():
    assert split_evenly(-101, {"20", "30", "10"}) == {"10": -34, "20": -34, "30": -33}
