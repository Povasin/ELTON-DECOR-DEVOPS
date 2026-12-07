from datetime import UTC, datetime, timedelta
from itertools import count
from uuid import UUID

from sqlalchemy import text
from test_catalog_workflow import database_url as catalog_database_url
from test_owner_auth import client as owner_client
from test_owner_auth import seed_session

from src.models import Product

client = owner_client
database_url = catalog_database_url


def test_site_funnel_validates_events_and_counts_actions_and_visits(
    client, monkeypatch
):
    report_path = "/api/admin/site/funnel"
    product_stats_path = "/api/admin/site/product-stats"
    event_path = "https://elton-decor.ru/api/analytics/events"
    same_origin = {"Origin": "https://elton-decor.ru", "Sec-Fetch-Site": "same-origin"}
    period = {"from": "2026-03-05", "to": "2026-03-05"}
    alpha, beta = "funnel-vase", "funnel-frame"

    def product(offer, title):
        return Product(
            offer_id=offer,
            title=title,
            description="Тестовый товар",
            category="Декор",
            color="Белый",
            size="Малый",
            material="Керамика",
            price_kopecks=100_000,
            images=[],
            videos=[],
        )

    with client.app.state.sessions.begin() as session:
        session.add_all([product(alpha, "Ваза"), product(beta, "Рама")])

    assert client.get(report_path, params=period).status_code == 401
    assert client.get(product_stats_path, params=period).status_code == 401
    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))
    for query in (
        {"from": "2026-03-06", "to": "2026-03-05"},
        {"from": "2026-01-01", "to": "2026-05-01"},
        {**period, "offer_id": "unknown-offer"},
    ):
        assert client.get(report_path, params=query).status_code == 422

    moment = datetime(2026, 3, 4, 20, 59, 59, tzinfo=UTC)

    class FixtureClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return moment.astimezone(tz) if tz else moment.replace(tzinfo=None)

    monkeypatch.setattr("src.site_analytics.datetime", FixtureClock)
    event_numbers = count(100)

    def identifier(value):
        return str(UUID(int=value, version=4))

    def event(visit, kind, offer=None):
        message = {
            "event_id": identifier(next(event_numbers)),
            "visit_id": identifier(visit),
            "kind": kind,
        }
        if offer is not None:
            message["offer_id"] = offer
        return message

    def publish(payload, headers=same_origin):
        return client.post(event_path, json=payload, headers=headers)

    cross_origin = publish(
        event(91, "visit_started"),
        {
            "Origin": "https://other.example.test",
            "X-Forwarded-Host": "other.example.test",
        },
    )
    assert cross_origin.status_code == 403
    cross_scheme = publish(
        event(91, "visit_started"), {"Origin": "http://elton-decor.ru"}
    )
    assert cross_scheme.status_code == 403
    cross_site = publish(
        event(91, "visit_started"),
        {**same_origin, "Sec-Fetch-Site": "cross-site"},
    )
    assert cross_site.status_code == 403
    oversized = publish({**event(91, "visit_started"), "extra": "x" * 4096})
    assert oversized.status_code == 413
    for invalid in (
        {**event(91, "visit_started"), "event_id": "not-a-uuid"},
        {**event(91, "visit_started"), "visit_id": "not-a-uuid"},
        {**event(91, "visit_started"), "quantity": 3},
        event(91, "checkout_started"),
        event(91, "visit_started", alpha),
        event(91, "product_impression"),
        event(91, "product_impression", "unknown-offer"),
        event(91, "product_viewed"),
        event(91, "cart_added", "unknown-offer"),
    ):
        assert publish(invalid).status_code == 422

    assert publish(event(90, "visit_started")).status_code == 204
    moment = datetime(2026, 3, 4, 21, 0, tzinfo=UTC)
    assert publish(event(90, "product_impression", alpha)).status_code == 204
    assert publish(event(90, "product_viewed", alpha)).status_code == 204
    for visit in (1, 2, 4, 5):
        assert publish(event(visit, "visit_started")).status_code == 204

    impression = event(1, "product_impression", alpha)
    assert publish(impression).status_code == 204
    assert publish(impression).status_code == 204
    assert publish(event(1, "product_impression", alpha)).status_code == 204

    view = event(1, "product_viewed", alpha)
    assert publish(view).status_code == 204
    assert publish(view).status_code == 204
    assert publish({**view, "visit_id": identifier(92)}).status_code == 204
    for visit, kind, offer in (
        (1, "product_impression", beta),
        (2, "product_impression", alpha),
        (3, "product_impression", beta),
        (4, "product_impression", alpha),
        (1, "product_viewed", alpha),
        (1, "product_viewed", beta),
        (1, "cart_added", alpha),
        (1, "cart_added", alpha),
        (2, "product_viewed", alpha),
        (3, "cart_added", alpha),
        (3, "product_viewed", beta),
    ):
        assert publish(event(visit, kind, offer)).status_code == 204
    assert publish(event(3, "visit_started")).status_code == 204

    moment = datetime(2026, 3, 5, 21, 0, tzinfo=UTC)
    assert publish(event(1, "visit_started")).status_code == 204
    assert publish(event(2, "product_impression", beta)).status_code == 204
    assert publish(event(93, "visit_started")).status_code == 204
    assert publish(event(93, "product_viewed", alpha)).status_code == 204

    with client.app.state.sessions() as session:
        assert session.scalar(text("SELECT count(*) FROM storefront_visits")) == 7
        assert session.scalar(text("SELECT count(*) FROM storefront_actions")) == 17

    unknown_stages = [
        {"key": key, "count": None, "visit_share": None, "conversion": None}
        for key in ("checkout", "paid", "received")
    ]
    response = client.get(report_path, params=period)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    report = response.json()
    assert {row["offer_id"]: row["title"] for row in report["products"]} == {
        alpha: "Ваза",
        beta: "Рама",
    }
    assert report["stages"] == [
        {"key": "visits", "count": 5, "visit_share": 100, "conversion": 100},
        {"key": "impressions", "count": 5, "visit_share": 80, "conversion": 80},
        {"key": "views", "count": 4, "visit_share": 60, "conversion": 60},
        {"key": "cart", "count": 3, "visit_share": 40, "conversion": 40},
        *unknown_stages,
    ]

    response = client.get(report_path, params={**period, "offer_id": alpha})
    assert response.status_code == 200
    assert response.json()["stages"] == [
        {"key": "visits", "count": 5, "visit_share": 100, "conversion": 100},
        {"key": "impressions", "count": 3, "visit_share": 60, "conversion": 60},
        {"key": "views", "count": 2, "visit_share": 40, "conversion": 40},
        {"key": "cart", "count": 3, "visit_share": 40, "conversion": 50},
        *unknown_stages,
    ]

    empty_period = {"from": "2026-03-03", "to": "2026-03-03", "offer_id": alpha}
    response = client.get(report_path, params=empty_period)
    assert response.status_code == 200
    assert response.json()["stages"][1] == {
        "key": "impressions",
        "count": 0,
        "visit_share": None,
        "conversion": None,
    }

    response = client.get(product_stats_path, params=period)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["rows"] == [
        {"offer_id": beta, "impressions": 2, "views": 2, "cart": 0, "orders": None},
        {"offer_id": alpha, "impressions": 3, "views": 2, "cart": 3, "orders": None},
    ]
    assert client.get(
        product_stats_path, params={"from": "2026-03-03", "to": "2026-03-03"}
    ).json() == {"rows": []}
