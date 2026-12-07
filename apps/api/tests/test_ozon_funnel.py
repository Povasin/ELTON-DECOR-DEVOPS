from datetime import date
from time import monotonic
from types import SimpleNamespace

import pytest

from src.ozon import OzonAnalyticsRestricted, OzonUnavailable
from src.ozon_funnel import read_funnel

START = date(2026, 3, 5)
END = date(2026, 3, 8)
FULL_METRICS = (
    "hits_view",
    "hits_view_pdp",
    "hits_tocart",
    "ordered_units",
    "delivered_units",
)
BASIC_METRICS = ("ordered_units",)
UNKNOWN = dict.fromkeys(("impressions", "views", "cart", "ordered", "delivered"))


def analytics_response(totals, measurements):
    return {
        "result": {
            "totals": totals,
            "data": [
                {"dimensions": [{"id": sku, "name": title}], "metrics": values}
                for sku, title, values in measurements
            ],
        }
    }


@pytest.mark.parametrize("restricted", [False, True])
def test_basic_funnel_preserves_ordered_units_and_unknown_premium_metrics(restricted):
    requests = []

    def read(start, end, metrics, offset, *, timeout):
        requests.append(metrics)
        assert (start, end, offset) == ("2026-03-05", "2026-03-08", 0)
        assert timeout > 0
        if restricted and metrics == FULL_METRICS:
            raise OzonAnalyticsRestricted
        return analytics_response(
            [3],
            [
                (731234501, "Ваза", [3]),
                ("731234502", "Картина", [0]),
            ],
        )

    ozon = SimpleNamespace(configured=True, read_analytics_page=read)
    report = read_funnel(ozon, START, END, monotonic() + 10)
    assert requests == ([FULL_METRICS, BASIC_METRICS] if restricted else [FULL_METRICS])
    assert report.totals == {**UNKNOWN, "ordered": 3}
    assert report.by_sku == {
        "731234501": {**UNKNOWN, "ordered": 3},
        "731234502": {**UNKNOWN, "ordered": 0},
    }
    assert report.titles == {"731234501": "Ваза", "731234502": "Картина"}


def test_full_funnel_aligns_columns_and_keeps_confirmed_zero():
    def read(start, end, metrics, offset, *, timeout):
        assert metrics == FULL_METRICS
        return analytics_response(
            [125, 48, 0, 3, 2],
            [(731234501, "Ваза", [125, 48, 0.0, 3, 2])],
        )

    ozon = SimpleNamespace(configured=True, read_analytics_page=read)
    report = read_funnel(ozon, START, END, monotonic() + 10)
    expected = {
        "impressions": 125,
        "views": 48,
        "cart": 0,
        "ordered": 3,
        "delivered": 2,
    }
    assert report.totals == expected
    assert report.by_sku == {"731234501": expected}


def test_funnel_leaves_metrics_unknown_after_an_upstream_failure():
    def read(start, end, metrics, offset, *, timeout):
        raise OzonUnavailable

    ozon = SimpleNamespace(configured=True, read_analytics_page=read)
    report = read_funnel(ozon, START, END, monotonic() + 10)
    assert report.totals == UNKNOWN
    assert report.by_sku == {}
    assert report.titles == {}
