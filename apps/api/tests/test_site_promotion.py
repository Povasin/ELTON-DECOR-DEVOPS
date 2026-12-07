from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, select
from test_catalog_workflow import database_url as catalog_database_url
from test_owner_auth import ORIGIN, seed_session
from test_owner_auth import client as owner_client

from src.models import Product, PromotionExpense

client = owner_client
database_url = catalog_database_url


def test_promotion_expense_is_persisted_shared_and_retried_safely(client, monkeypatch):
    path = "/api/admin/site/promotion-expenses"
    period = {"from": "2026-03-05", "to": "2026-03-05"}
    headers = {"Origin": ORIGIN, "X-CSRF-Token": "csrf-test"}
    payload = {
        "description": "Продвижение витрины",
        "amount_kopecks": 1001,
        "idempotency_key": str(UUID(int=100, version=4)),
    }

    assert client.get(path, params=period).status_code == 401
    assert client.post(path, json=payload, headers=headers).status_code == 401
    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))
    assert (
        client.post(path, json=payload, headers={"Origin": ORIGIN}).status_code == 403
    )
    cross_origin = client.post(
        path, json=payload, headers={**headers, "Origin": "https://other.example.test"}
    )
    assert cross_origin.status_code == 403
    assert client.get(path, params={**period, "before_id": 0}).status_code == 422
    assert (
        client.get(path, params={"from": "2026-03-06", "to": "2026-03-05"}).status_code
        == 422
    )
    for invalid in (
        {**payload, "description": "   "},
        {**payload, "amount_kopecks": 0},
        {**payload, "idempotency_key": "unknown"},
        {**payload, "created_at": "2026-03-04"},
    ):
        assert client.post(path, json=invalid, headers=headers).status_code == 422

    older_time = datetime(2026, 3, 4, 20, 59, 59, tzinfo=UTC)
    month_time = datetime(2026, 3, 4, 21, 0, tzinfo=UTC)

    class FixtureClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return month_time.astimezone(tz) if tz else month_time.replace(tzinfo=None)

    monkeypatch.setattr("src.admin_site_promotion.datetime", FixtureClock)
    with client.app.state.sessions.begin() as session:
        for offer, title in (
            ("c-frame", "Рама"),
            ("a-vase", "Ваза"),
            ("b-box", "Коробка"),
        ):
            session.add(
                Product(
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
            )
        session.add_all(
            PromotionExpense(
                description=f"Предыдущий расход {index}",
                amount_kopecks=1,
                idempotency_key=UUID(int=index, version=4),
                created_at=older_time,
            )
            for index in range(1, 51)
        )

    response = client.post(
        path,
        json={**payload, "description": " " + payload["description"] + " "},
        headers=headers,
    )
    assert response.status_code == 201
    saved = response.json()
    assert set(saved) == {"id", "description", "amount_kopecks", "created_at"}
    assert saved["description"] == payload["description"]
    assert saved["amount_kopecks"] == 1001
    assert datetime.fromisoformat(saved["created_at"]) == month_time

    response = client.post(path, json=payload, headers=headers)
    assert response.status_code == 201
    assert response.json() == saved
    changed = client.post(
        path, json={**payload, "amount_kopecks": 2000}, headers=headers
    )
    assert changed.status_code == 409
    with client.app.state.sessions() as session:
        assert session.scalar(select(func.count()).select_from(PromotionExpense)) == 51
        stored = session.get(PromotionExpense, saved["id"])
        assert stored is not None
        assert (stored.description, stored.amount_kopecks, stored.created_at) == (
            payload["description"],
            1001,
            month_time,
        )

    response = client.get(path, params=period)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    report = response.json()
    assert report["total_kopecks"] == 1001
    assert report["products"] == [
        {"offer_id": "a-vase", "title": "Ваза", "images": [], "promotion_kopecks": 334},
        {
            "offer_id": "b-box",
            "title": "Коробка",
            "images": [],
            "promotion_kopecks": 334,
        },
        {
            "offer_id": "c-frame",
            "title": "Рама",
            "images": [],
            "promotion_kopecks": 333,
        },
    ]
    assert len(report["history"]) == 50
    assert report["history"][0] == saved
    assert report["next_before_id"] == report["history"][-1]["id"]
    response = client.get(
        path, params={**period, "before_id": report["next_before_id"]}
    )
    assert response.status_code == 200
    second_page = response.json()
    assert second_page["total_kopecks"] == report["total_kopecks"]
    assert second_page["products"] == report["products"]
    assert second_page["next_before_id"] is None
    assert second_page["history"][0]["id"] < report["next_before_id"]
    all_history = report["history"] + second_page["history"]
    assert len(all_history) == 51
    assert [row["id"] for row in all_history] == sorted(
        {row["id"] for row in all_history}, reverse=True
    )

    prior = client.get(path, params={"from": "2026-03-04", "to": "2026-03-04"})
    assert prior.status_code == 200
    assert prior.json()["total_kopecks"] == 50
    assert prior.json()["history"] == report["history"]
