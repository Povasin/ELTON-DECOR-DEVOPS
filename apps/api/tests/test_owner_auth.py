from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from threading import Event
from types import SimpleNamespace

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, text
from test_catalog_workflow import APP_PATH
from test_catalog_workflow import database_url as catalog_database_url

pytest_plugins = []
database_url = catalog_database_url

from src import admin_auth
from src.admin_auth import b64, digest, passwords
from src.admin_overview import OverviewService
from src.main import create_app
from src.models import (
    OwnerAccount,
    OwnerAudit,
    OwnerChallenge,
    OwnerCredential,
    OwnerRateLimit,
    OwnerSession,
)
from src.ozon import OzonClient, OzonUnavailable, ProductReference
from src.ozon_performance import CampaignSpend, PerformanceSpend
from src.settings import Settings

ORIGIN = "https://admin.elton-decor.ru"


@pytest.fixture
def client(database_url):
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            admin_origin=ORIGIN,
            stock_refresh_seconds=0,
            OZON_CLIENT_ID="",
            OZON_API_KEY="",
        )
    )
    with app.state.sessions.begin() as session:
        session.add(
            OwnerAccount(
                id=1,
                email="owner@example.test",
                password_hash=passwords.hash("correct horse battery staple"),
            )
        )
    with TestClient(app, base_url=ORIGIN) as result:
        yield result


def grant(client, token):
    with client.app.state.sessions.begin() as session:
        session.add(
            OwnerChallenge(
                token_hash=digest(token),
                kind="bootstrap",
                challenge="",
                expires_at=datetime.now(UTC) + timedelta(minutes=5),
            )
        )


def seed_session(client, *, last_activity_at, expires_at):
    token = "s" * 43
    token_hash = digest(token)
    with client.app.state.sessions.begin() as session:
        session.add(
            OwnerSession(
                token_hash=token_hash,
                csrf_hash="csrf-test",
                expires_at=expires_at,
                last_activity_at=last_activity_at,
            )
        )
    client.cookies.set(
        admin_auth.COOKIE, token, domain="admin.elton-decor.ru", path="/"
    )
    return token_hash


def test_overview_requires_session_and_reports_unconfigured_sources(client):
    path = "/api/admin/overview"
    period = {"from": "2026-03-05", "to": "2026-03-05"}
    assert client.get(path, params=period).status_code == 401

    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))

    response = client.get(path, params=period)
    assert response.status_code == 200
    result = response.json()
    assert {key: result[key] for key in period} == period
    assert result["site"]["status"] == "unavailable"
    assert result["ozon"]["status"] == "not_configured"
    assert result["ozon"]["fetched_at"] is None
    assert result["ozon"]["current"]["revenue_kopecks"] is None
    assert result["ozon"]["previous"]["orders"] is None
    assert result["recent_orders"] == []
    assert result["locality"] is None

    for query in (
        {"from": "2026-03-06", "to": "2026-03-05"},
        {"from": "2026-01-01", "to": "2026-05-01"},
    ):
        assert client.get(path, params=query).status_code == 422


def test_ozon_analytics_requires_session_and_preserves_unavailable_values(client):
    path = "/api/admin/ozon/analytics"
    period = {"from": "2026-03-05", "to": "2026-03-08"}
    assert client.get(path, params=period).status_code == 401

    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))
    for query in (
        {"from": "2026-03-09", "to": "2026-03-08"},
        {"from": "2026-01-01", "to": "2026-05-01"},
        {"from": "2026-03-05"},
    ):
        assert client.get(path, params=query).status_code == 422

    response = client.get(path, params=period)
    assert response.status_code == 200
    unknown_totals = {
        "revenue_kopecks": None,
        "profit_kopecks": None,
        "cost_kopecks": None,
    }
    assert response.json() == {
        **period,
        "status": "not_configured",
        "current": unknown_totals,
        "previous": unknown_totals,
        "financial_breakdown": None,
        "funnel": {
            "impressions": None,
            "views": None,
            "cart": None,
            "ordered": None,
            "delivered": None,
        },
        "products": [],
    }


def test_ozon_catalog_joins_current_data_and_period_metrics(client, monkeypatch):
    path = "/api/admin/ozon/catalog"
    period = {"from": "2026-03-05", "to": "2026-03-08"}
    assert client.get(path, params=period).status_code == 401

    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))
    for query in (
        {"from": "2026-03-09", "to": "2026-03-08"},
        {"from": "2026-01-01", "to": "2026-05-01"},
        {"to": "2026-03-08"},
    ):
        assert client.get(path, params=query).status_code == 422
    unconfigured = client.get(path, params=period)
    assert unconfigured.status_code == 200
    assert unconfigured.json() == {
        "status": "not_configured",
        "snapshot_at": None,
        "rows": [],
    }

    first_sku, second_sku, alias = "731234501", "731234502", "731234511"

    def posting(order_id, number, sku, at="2026-03-06T12:00:00Z"):
        return {
            "order_id": order_id,
            "order_number": str(order_id),
            "posting_number": number,
            "created_at": at,
            "status": "delivered",
            "products": [{"sku": sku, "quantity": 3}],
        }

    stock_failure = False

    def read_source(endpoint, payload, *, timeout):
        assert timeout > 0
        if endpoint == "/v3/product/list":
            return {
                "result": {
                    "items": [
                        {"product_id": 45},
                        {"product_id": 11},
                        {"product_id": 99, "archived": True},
                    ]
                }
            }
        if endpoint == "/v3/product/info/list":
            assert payload == {"product_id": [11, 45]}
            return {
                "items": [
                    {
                        "id": 45,
                        "sku": second_sku,
                        "offer_id": "painting",
                        "name": "Картина",
                    },
                    {
                        "id": 11,
                        "sku": first_sku,
                        "offer_id": "vase",
                        "name": "Ваза",
                        "primary_image": ["https://cdn.example.test/vase.webp"],
                        "sources": [{"sku": int(alias)}],
                    },
                ]
            }
        if endpoint == "/v5/product/info/prices":
            assert payload["filter"]["offer_id"] == ["painting", "vase"]
            return {
                "items": [
                    {
                        "offer_id": "vase",
                        "price": {
                            "price": "499.95",
                            "net_price": "125.00",
                            "currency_code": "RUB",
                        },
                    },
                    {
                        "offer_id": "painting",
                        "price": {"price": "784.20", "currency_code": "KZT"},
                    },
                ],
                "cursor": "",
            }
        if endpoint == "/v4/product/info/stocks":
            assert payload["filter"]["offer_id"] == ["painting", "vase"]
            if stock_failure:
                raise OzonUnavailable
            return {
                "items": [
                    {
                        "offer_id": "vase",
                        "stocks": [
                            {"type": "fbo", "present": 4, "reserved": 4},
                            {"type": "fbs", "present": 99, "reserved": 0},
                        ],
                    },
                    {
                        "offer_id": "painting",
                        "stocks": [{"type": "fbs", "present": 50, "reserved": 0}],
                    },
                ],
                "cursor": "",
            }
        if endpoint == "/v1/analytics/data":
            assert (payload["date_from"], payload["date_to"]) == (
                period["from"],
                period["to"],
            )
            assert payload["dimension"] == ["sku"]
            measurements = {
                second_sku: {"hits_tocart": 0, "ordered_units": 15},
                alias: {
                    "hits_view": 50,
                    "hits_view_pdp": 0,
                    "hits_tocart": 2,
                    "ordered_units": 99,
                },
            }
            return {
                "result": {
                    "data": [
                        {
                            "dimensions": [{"id": sku}],
                            "metrics": [values.get(key) for key in payload["metrics"]],
                        }
                        for sku, values in measurements.items()
                    ]
                }
            }
        if endpoint in {"/v3/posting/fbo/list", "/v4/posting/fbs/list"}:
            assert payload["filter"] == {
                "since": "2026-03-04T21:00:00.000Z",
                "to": "2026-03-08T20:59:59.999Z",
            }
            rows = (
                [
                    posting(10, "10-1", first_sku),
                    posting(11, "11-1", first_sku, "2026-03-08T21:00:00Z"),
                ]
                if endpoint == "/v3/posting/fbo/list"
                else [posting(10, "10-2", alias)]
            )
            return {"postings": rows, "has_next": False, "cursor": ""}
        raise AssertionError(f"Unexpected Seller API request: {endpoint}")

    ozon = OzonClient(
        Settings(
            _env_file=None, ozon_client_id="catalog-test", ozon_api_key="catalog-test"
        )
    )
    monkeypatch.setattr(ozon, "_read_json", read_source)
    monkeypatch.setattr(client.app.state, "ozon", ozon)
    monkeypatch.setattr(client.app.state, "overview", OverviewService(ozon))

    started = datetime.now(UTC)
    response = client.get(path, params=period)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    report = response.json()
    assert set(report) == {"status", "snapshot_at", "rows"}
    assert report["status"] == "partial"
    assert started <= datetime.fromisoformat(report["snapshot_at"]) <= datetime.now(UTC)
    assert report["rows"] == [
        {
            "sku": first_sku,
            "offer_id": "vase",
            "title": "Ваза",
            "image_url": "https://cdn.example.test/vase.webp",
            "price_kopecks": 49_995,
            "stock_fbo": 0,
            "impressions": 50,
            "views": 0,
            "cart": 2,
            "ordered": 1,
        },
        {
            "sku": second_sku,
            "offer_id": "painting",
            "title": "Картина",
            "image_url": None,
            "price_kopecks": None,
            "stock_fbo": None,
            "impressions": None,
            "views": None,
            "cart": 0,
            "ordered": 0,
        },
    ]

    stock_failure = True
    response = client.get(path, params=period)
    assert response.status_code == 200
    partial = response.json()
    assert partial["status"] == "partial"
    assert partial["snapshot_at"] is not None
    assert partial["rows"] == [
        {**report["rows"][0], "stock_fbo": None},
        report["rows"][1],
    ]


def test_ozon_returns_paginates_operations_and_reports_source_failure(
    client, monkeypatch
):
    path = "/api/admin/ozon/returns"
    period = {"from": "2026-03-05", "to": "2026-03-05"}
    assert client.get(path, params=period).status_code == 401

    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))
    for query in (
        {"from": "2026-03-06", "to": "2026-03-05"},
        {"from": "2026-01-01", "to": "2026-05-01"},
        {"from": "2026-03-05"},
    ):
        assert client.get(path, params=query).status_code == 422
    unconfigured = client.get(path, params=period)
    assert unconfigured.status_code == 200
    assert unconfigured.json() == {"status": "not_configured", "rows": []}

    def returned_item(return_id, returned, *, currency="RUB", kind="ClientReturn"):
        return {
            "id": return_id,
            "type": kind,
            "order_number": "demo-order",
            "posting_number": f"demo-order-{return_id}",
            "return_reason_name": "Повреждение товара",
            "product": {
                "name": "Тестовая ваза",
                "sku": 731234501,
                "quantity": 2,
                "price": {"price": "499.95", "currency_code": currency},
            },
            "logistic": {"return_date": returned},
            "visual": {"status": {"display_name": "Возврат получен"}},
        }

    cursors = []
    fail_second_page = False

    def read_page(start, end, cursor, *, timeout):
        assert (start, end) == (
            "2026-03-04T21:00:00.000Z",
            "2026-03-05T20:59:59.999Z",
        )
        assert timeout > 0
        cursors.append(cursor)
        if cursor == 0:
            return {
                "returns": [
                    returned_item(101, "2026-03-04T21:00:00Z"),
                    returned_item(102, "2026-03-05T10:00:00Z", kind="Cancellation"),
                ],
                "has_next": True,
            }
        assert cursor == 102
        if fail_second_page:
            raise OzonUnavailable
        return {
            "returns": [
                returned_item(103, "2026-03-05T12:00:00Z", currency="KZT"),
                returned_item(104, "2026-03-05T21:00:00Z"),
                returned_item(105, "2026-03-05T13:00:00Z", kind="PartialReturn"),
            ],
            "has_next": False,
        }

    monkeypatch.setattr(
        client.app.state,
        "ozon",
        SimpleNamespace(configured=True, read_return_page=read_page),
    )
    response = client.get(path, params=period)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert cursors == [0, 102]
    row = {
        "date": "2026-03-05",
        "order_number": "demo-order",
        "product_name": "Тестовая ваза",
        "sku": "731234501",
        "reason": "Повреждение товара",
        "quantity": 2,
        "status": "Возврат получен",
    }
    assert response.json() == {
        "status": "ok",
        "rows": [
            {
                **row,
                "id": "105",
                "kind": "cancellation",
                "posting_number": "demo-order-105",
                "amount_kopecks": 99_990,
            },
            {
                **row,
                "id": "103",
                "kind": "return",
                "posting_number": "demo-order-103",
                "amount_kopecks": None,
            },
            {
                **row,
                "id": "102",
                "kind": "cancellation",
                "posting_number": "demo-order-102",
                "amount_kopecks": 99_990,
            },
            {
                **row,
                "id": "101",
                "kind": "return",
                "posting_number": "demo-order-101",
                "amount_kopecks": 99_990,
            },
        ],
    }

    fail_second_page = True
    response = client.get(path, params=period)
    assert response.status_code == 200
    assert response.json() == {"status": "unavailable", "rows": []}
    assert cursors == [0, 102, 0, 102]


@pytest.mark.parametrize("image", ["https://cdn.example.test/vase.png", None])
def test_overview_compares_complete_windows_and_groups_ozon_postings(client, image):
    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))
    finance_days = []

    def sale(accrual_id, amount, unit_number):
        return {
            "accrual_id": accrual_id,
            "accrued_category": "POSTING",
            "total_amount": {"amount": amount, "currency": "RUB"},
            "unit_number": unit_number,
            "posting": {
                "products": [
                    {
                        "sku": 101,
                        "quantity": 1,
                        "commission": {
                            "sale_amount": {"amount": amount, "currency": "RUB"},
                            "commission": {"amount": "0", "currency": "RUB"},
                        },
                        "delivery": {
                            "total_accrued": {"amount": "0", "currency": "RUB"}
                        },
                    }
                ]
            },
        }

    def read_accruals(day, cursor, *, timeout):
        finance_days.append((day, cursor))
        return {
            "accruals": (
                [
                    sale(1, "1200.00", "one-1"),
                    sale(2, "-200.00", "one-2"),
                    sale(3, "700.00", "external-1"),
                ]
                if day == "2026-03-05"
                else [sale(4, "500.00", "old-1")]
            ),
            "last_id": "",
        }

    moscow = "Москва, МО и Дальние регионы"

    def posting(
        order_id,
        number,
        *,
        city="Москва",
        origin=moscow,
        destination=moscow,
        external=False,
        price="600",
        status="delivered",
    ):
        return {
            "order_id": order_id,
            "order_number": number.split("-")[0],
            "posting_number": number,
            "external_order": {"is_external": external},
            "status": status,
            "created_at": "2026-03-05T12:00:00Z",
            "analytics_data": {"city": city},
            "financial_data": {"cluster_from": origin, "cluster_to": destination},
            "products": [
                {
                    "sku": 101,
                    "offer_id": "demo-101",
                    "name": "Тестовая ваза",
                    "price": {"amount": price, "currency": "RUB"},
                    "quantity": 1,
                }
            ],
        }

    def read_postings(start, end, cursor, *, fbo, timeout):
        if not start.startswith("2026-03-04T21:00"):
            rows = []
        elif fbo:
            rows = [
                posting(10, "one-1", city="Москва", origin=moscow, destination=moscow),
                posting(
                    10,
                    "one-2",
                    city="Химки",
                    origin="Казань",
                    destination=moscow.lower(),
                ),
                posting(
                    20,
                    "external-1",
                    city="Казань",
                    origin="Казань",
                    destination="Казань",
                    external=True,
                    status="cancelled",
                ),
                posting(30, "cancelled-1", status="cancelled"),
            ]
        else:
            rows = [
                posting(
                    10,
                    "one-1",
                    city="Самара",
                    origin="Самара",
                    destination="Самара",
                    price="0",
                ),
                posting(10, "one-3", status="cancelled", price="0"),
                posting(30, "cancelled-2", status="cancelled"),
            ]
        return {
            "has_next": False,
            "cursor": "",
            "postings": rows,
        }

    def returned_item(return_id, kind, day, quantity):
        return {
            "id": return_id,
            "posting_number": f"previous-sale-{return_id}",
            "type": kind,
            "logistic": {"return_date": day},
            "product": {"sku": 101, "quantity": quantity},
        }

    def read_returns(start, end, cursor, *, timeout):
        if not start.startswith("2026-03-03T21:00"):
            return {"returns": [], "has_next": False}
        if cursor == 0:
            return {
                "returns": [
                    returned_item(1, "ClientReturn", "2026-03-04T21:30:00Z", 2),
                    returned_item(2, "Cancellation", "2026-03-05T12:00:00Z", 9),
                ],
                "has_next": True,
            }
        assert cursor == 2
        return {
            "returns": [
                returned_item(3, "ClientReturn", "2026-03-05T18:00:00Z", 1),
                returned_item(4, "ClientReturn", "2026-03-05T21:00:00Z", 8),
            ],
            "has_next": False,
        }

    def read_products(skus, *, timeout):
        assert skus == ["101"]
        if image is None:
            raise OzonUnavailable
        return {"101": ProductReference(offer_id="demo-101", image_url=image)}

    mock = SimpleNamespace(
        configured=True,
        read_accrual_page=read_accruals,
        read_posting_page=read_postings,
        read_return_page=read_returns,
        read_product_catalog=read_products,
        read_cost_page=lambda offer_ids, cursor, *, timeout: {
            "items": [],
            "cursor": "",
        },
    )
    client.app.state.overview = OverviewService(mock)
    path = "/api/admin/overview"
    dates = {"from": "2026-03-05", "to": "2026-03-05"}
    response = client.get(path, params=dates)
    assert response.status_code == 200
    result = response.json()
    assert result["ozon"]["status"] == "partial"
    assert result["ozon"]["current"]["revenue_kopecks"] == 120_000
    assert result["ozon"]["current"]["orders"] == 2
    assert result["ozon"]["current"]["cancelled_orders"] == 1
    assert result["ozon"]["current"]["delivered_units"] == 2
    assert result["ozon"]["current"]["returned_units"] == 3
    assert result["ozon"]["current"]["profit_kopecks"] is None
    assert result["ozon"]["previous"]["revenue_kopecks"] == 50_000
    assert result["ozon"]["previous"]["orders"] == 0
    assert result["ozon"]["previous"]["cancelled_orders"] == 0
    assert result["ozon"]["previous"]["delivered_units"] == 0
    assert result["ozon"]["previous"]["returned_units"] == 0
    assert result["locality"] == [{"cluster": moscow, "local": 1, "total": 2}]
    assert [row["id"] for row in result["recent_orders"]] == ["one", "cancelled"]
    assert result["recent_orders"][0]["amount_kopecks"] == 120_000
    assert result["leaders"] == [
        {
            "offer_id": "demo-101",
            "sku": "101",
            "title": "Тестовая ваза",
            "units": 1,
            "revenue_kopecks": 120_000,
            "image_url": image,
        }
    ]
    refreshed = client.get(path, params=dates).json()
    initial_freshness = datetime.fromisoformat(result["ozon"].pop("fetched_at"))
    refreshed_freshness = datetime.fromisoformat(refreshed["ozon"].pop("fetched_at"))
    assert refreshed_freshness >= initial_freshness
    assert refreshed == result
    assert finance_days == [("2026-03-05", ""), ("2026-03-04", "")]


@pytest.mark.parametrize(
    ("net_price", "cost", "profit", "unprofitable"),
    [
        ("380.00", 108_700, -18_700, 0),
        ("1000.00", 232_700, -142_700, 1),
        ("0.00", None, None, None),
        (None, None, None, None),
    ],
)
def test_overview_reconciles_ozon_accruals_with_cost_and_profit_trend(
    client, net_price, cost, profit, unprofitable
):
    now = datetime.now(UTC)
    seed_session(client, last_activity_at=now, expires_at=now + timedelta(hours=1))

    def money(amount):
        return {"amount": amount, "currency": "RUB"}

    def sale(accrual_id, total, gross, commission, delivery, quantity):
        return {
            "accrual_id": accrual_id,
            "accrued_category": "POSTING",
            "total_amount": money(total),
            "unit_number": "demo-posting-1",
            "posting": {
                "products": [
                    {
                        "sku": 101,
                        "quantity": quantity,
                        "commission": {
                            "sale_amount": money(gross),
                            "commission": money(commission),
                        },
                        "delivery": {"total_accrued": money(delivery)},
                    }
                ],
            },
        }

    def non_item_fee(accrual_id, amount, type_id):
        return {
            "accrual_id": accrual_id,
            "accrued_category": "NON_ITEM",
            "total_amount": money(amount),
            "non_item_fee": {"type_id": type_id, "accrued": money(amount)},
        }

    def read_accruals(day, cursor, *, timeout):
        if day != "2026-03-05":
            return {"accruals": [], "last_id": ""}
        return {
            "accruals": [
                sale(1, "698", "1000", "-250", "-50", 2),
                sale(2, "-75", "-100", "25", "0", 1),
                {
                    "accrual_id": 3,
                    "accrued_category": "ITEM",
                    "total_amount": money("-20"),
                    "unit_number": "demo-posting-1",
                    "item_fees": {
                        "fees": [
                            {
                                "sku": 101,
                                "fees": [{"type_id": 1, "accrued": money("-20")}],
                            }
                        ]
                    },
                },
                non_item_fee(4, "-30", 41),
                non_item_fee(5, "-60", 46),
            ],
            "last_id": "",
        }

    def read_postings(start, end, cursor, *, fbo, timeout):
        rows = [
            {
                "order_id": 10,
                "order_number": "demo-order",
                "posting_number": "demo-posting-1",
                "status": "delivered",
                "created_at": "2026-03-05T12:00:00Z",
                "financial_data": {
                    "cluster_from": "Казань",
                    "cluster_to": "Москва, МО и Дальние регионы",
                },
                "products": [
                    {
                        "sku": 101,
                        "offer_id": "demo-101",
                        "name": "Тестовая ваза",
                        "price": money("500"),
                        "quantity": 2,
                    }
                ],
            }
        ]
        return {
            "has_next": False,
            "cursor": "",
            "postings": rows if fbo and start.startswith("2026-03-04T21:00") else [],
        }

    def read_costs(offer_ids, cursor, *, timeout):
        assert offer_ids == ["demo-101"]
        return {
            "cursor": "",
            "items": [
                {
                    "offer_id": "demo-101",
                    "price": {"net_price": net_price, "currency_code": "RUB"},
                }
            ]
            if net_price is not None
            else [],
        }

    def read_returns(start, end, cursor, *, timeout):
        return {
            "returns": [
                {
                    "id": 10,
                    "posting_number": "demo-posting-1",
                    "type": "ClientReturn",
                    "logistic": {"return_date": "2026-03-05T16:00:00Z"},
                    "product": {"sku": 101, "quantity": 1},
                }
            ]
            if start.startswith("2026-03-03T21:00")
            else [],
            "has_next": False,
        }

    def read_analytics(start, end, metrics, offset, *, timeout):
        assert (start, end, offset) == ("2026-03-05", "2026-03-05", 0)
        return {
            "result": {
                "totals": [5],
                "data": [
                    {"dimensions": [{"id": "101", "name": "Ваза"}], "metrics": [5]}
                ],
            }
        }

    client.app.state.overview = OverviewService(
        SimpleNamespace(
            configured=True,
            read_accrual_page=read_accruals,
            read_posting_page=read_postings,
            read_return_page=read_returns,
            read_product_catalog=lambda skus, *, timeout: {},
            read_catalog_roster=lambda deadline: {
                "101": ProductReference("demo-101", None, model_id="1")
            },
            read_cost_page=read_costs,
            read_analytics_page=read_analytics,
        ),
        SimpleNamespace(
            read_spend=lambda start, end, deadline: (
                PerformanceSpend(
                    (
                        CampaignSpend("cpc", 3_000, ("101",)),
                        CampaignSpend("cpo", 2_000),
                    ),
                    {start: Counter(cpc=3_000, cpo=2_000)},
                )
                if start == date(2026, 3, 5)
                else PerformanceSpend((), {})
            )
        ),
    )
    response = client.get(
        "/api/admin/overview", params={"from": "2026-03-05", "to": "2026-03-05"}
    )
    assert response.status_code == 200
    result = response.json()
    assert result["site"]["current"]["orders"] is None
    assert result["ozon"]["current"]["revenue_kopecks"] == 100_000
    expected_cost = cost + 8_000 if cost is not None else None
    expected_profit = profit - 8_000 if profit is not None else None
    assert result["ozon"]["current"]["cost_kopecks"] == expected_cost
    assert result["ozon"]["current"]["profit_kopecks"] == expected_profit
    assert result["ozon"]["financial_breakdown"] == {
        "returns_kopecks": -10_000,
        "goods_cost_kopecks": cost - 32_700 if cost is not None else None,
        "commission_kopecks": 22_500,
        "logistics_kopecks": 5_000,
        "acquiring_kopecks": 2_000,
        "promotion_kopecks": 5_000,
        "other_kopecks": 200,
        "cpc_kopecks": 3_000,
        "cpo_kopecks": 2_000,
        "fbo_kopecks": 6_000,
    }
    assert result["ozon"]["current"]["unprofitable_products"] == unprofitable
    assert result["ozon"]["current"]["delivered_units"] == 2
    assert result["ozon"]["current"]["returned_units"] == 1
    assert result["ozon"]["previous"]["profit_kopecks"] == 0
    assert result["locality"] == [
        {"cluster": "Москва, МО и Дальние регионы", "local": 0, "total": 2}
    ]
    assert result["profit_trend"] == [
        {
            "from": "2026-03-05",
            "to": "2026-03-05",
            "site_kopecks": None,
            "ozon_kopecks": expected_profit,
        }
    ]

    analytics = client.get(
        "/api/admin/ozon/analytics",
        params={"from": "2026-03-05", "to": "2026-03-05"},
    )
    assert analytics.status_code == 200
    assert analytics.headers["cache-control"] == "no-store"
    expected_funnel = {
        "impressions": None,
        "views": None,
        "cart": None,
        "ordered": 5,
        "delivered": 2,
    }
    report = analytics.json()
    assert report["status"] == "partial"
    assert report["current"] == {
        "revenue_kopecks": 100_000,
        "profit_kopecks": expected_profit,
        "cost_kopecks": expected_cost,
    }
    assert report["previous"] == {
        "revenue_kopecks": 0,
        "profit_kopecks": 0,
        "cost_kopecks": 0,
    }
    assert report["funnel"] == expected_funnel
    assert report["financial_breakdown"] == result["ozon"]["financial_breakdown"]
    assert report["products"] == [
        {
            "sku": "101",
            "offer_id": "demo-101",
            "title": "Тестовая ваза",
            "image_url": None,
            "current": {
                "revenue_kopecks": 100_000,
                "profit_kopecks": profit - 7_800 if profit is not None else None,
                "cost_kopecks": cost + 7_800 if cost is not None else None,
            },
            "previous": {"revenue_kopecks": 0, "profit_kopecks": 0, "cost_kopecks": 0},
            "funnel": expected_funnel,
            "economics": {
                "units": 2,
                "goods_cost_kopecks": cost - 32_700 if cost is not None else None,
                "commission_kopecks": 24_500,
                "logistics_kopecks": 5_000,
                "return_cost_kopecks": 0,
                "cpc_kopecks": 3_000,
                "cpo_kopecks": 2_000,
                "fbo_kopecks": 6_000,
            },
        }
    ]


def test_bootstrap_one_use_and_login_logout(client, monkeypatch):
    token = "x" * 43
    grant(client, token)
    options = client.post(
        "/api/admin/auth/enrollment/options",
        json={"token": token},
        headers={"Origin": ORIGIN},
    )
    assert options.status_code == 200
    assert options.json()["publicKey"]["rp"]["id"] == "admin.elton-decor.ru"
    assert (
        client.post(
            "/api/admin/auth/enrollment/options",
            json={"token": token},
            headers={"Origin": ORIGIN},
        ).status_code
        == 401
    )
    observed = {}

    def registration(**kwargs):
        observed.update(kwargs)
        return SimpleNamespace(
            credential_id=b"test-key",
            credential_public_key=b"test-public",
            sign_count=1,
        )

    monkeypatch.setattr(admin_auth, "verify_registration_response", registration)
    assert (
        client.post(
            "/api/admin/auth/enrollment/verify", json={}, headers={"Origin": ORIGIN}
        ).status_code
        == 200
    )
    assert (
        observed["expected_origin"] == ORIGIN and observed["require_user_verification"]
    )
    assert (
        client.post(
            "/api/admin/auth/enrollment/verify", json={}, headers={"Origin": ORIGIN}
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/admin/auth/login",
            json={"email": "owner@example.test", "password": "wrong"},
            headers={"Origin": ORIGIN},
        ).status_code
        == 401
    )
    login = client.post(
        "/api/admin/auth/login",
        json={
            "email": "owner@example.test",
            "password": "correct horse battery staple",
        },
        headers={"Origin": ORIGIN},
    )
    assert login.status_code == 200
    assert login.json()["publicKey"]["allowCredentials"][0]["id"] == b64(b"test-key")

    def assertion(**kwargs):
        assert (
            kwargs["require_user_verification"] and kwargs["expected_origin"] == ORIGIN
        )
        return SimpleNamespace(new_sign_count=2)

    monkeypatch.setattr(admin_auth, "verify_authentication_response", assertion)
    verified = client.post(
        "/api/admin/auth/verify",
        json={"id": b64(b"test-key")},
        headers={"Origin": ORIGIN},
    )
    assert verified.status_code == 200
    csrf = verified.json()["csrf_token"]
    with client.app.state.sessions() as session:
        token = client.cookies.get(admin_auth.COOKIE)
        row = session.get(OwnerSession, digest(token))
        assert row.expires_at - row.last_activity_at == timedelta(hours=8)
    assert client.get("/api/admin/auth/session").json()["csrf_token"] == csrf
    assert (
        client.post(
            "/api/admin/auth/logout",
            headers={"Origin": "https://attacker.example", "X-CSRF-Token": csrf},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/admin/auth/logout",
            headers={"Origin": ORIGIN, "X-CSRF-Token": "invalid"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/admin/auth/logout", headers={"Origin": ORIGIN, "X-CSRF-Token": csrf}
        ).status_code
        == 204
    )
    assert client.cookies.get(admin_auth.COOKIE) is None
    client.cookies.set(
        admin_auth.COOKIE, token, domain="admin.elton-decor.ru", path="/"
    )
    assert client.get("/api/admin/auth/session").status_code == 401
    with client.app.state.sessions() as session:
        events = session.query(OwnerAudit.event).all()
        assert {event for (event,) in events} >= {
            "login_failed",
            "login_succeeded",
            "credential_registered",
            "logout",
        }


def test_wrong_origin_rejected_before_password(client):
    response = client.post(
        "/api/admin/auth/login",
        json={"email": "owner@example.test", "password": "anything"},
        headers={"Origin": "https://attacker.example"},
    )
    assert response.status_code == 403


def test_old_bearer_key_is_rejected(client):
    response = client.get(
        "/api/admin/ozon/product?offer_id=100",
        headers={"Authorization": "Bearer old-key"},
    )
    assert response.status_code == 401


def test_revoke_serializes_with_login_verification(client, monkeypatch):
    started = Event()
    proceed = Event()
    revoked = Event()
    token = "c" * 43
    with client.app.state.sessions.begin() as session:
        session.add(
            OwnerCredential(
                credential_id=b64(b"key"), public_key=b64(b"public"), sign_count=0
            )
        )
        session.add(
            OwnerChallenge(
                token_hash=digest(token),
                kind="login",
                challenge=b64(b"challenge"),
                expires_at=datetime.now(UTC) + timedelta(minutes=2),
            )
        )
    client.cookies.set(
        admin_auth.PREAUTH, token, domain="admin.elton-decor.ru", path="/"
    )

    def assertion(**kwargs):
        started.set()
        assert proceed.wait(5)
        return SimpleNamespace(new_sign_count=1)

    monkeypatch.setattr(admin_auth, "verify_authentication_response", assertion)

    def verify():
        return client.post(
            "/api/admin/auth/verify",
            json={"id": b64(b"key")},
            headers={"Origin": ORIGIN},
        )

    def revoke():
        with client.app.state.sessions.begin() as session:
            session.execute(
                text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226101}
            )
            session.execute(delete(OwnerCredential))
            session.execute(delete(OwnerChallenge))
            session.execute(delete(OwnerSession))
        revoked.set()

    with ThreadPoolExecutor(max_workers=2) as pool:
        login = pool.submit(verify)
        assert started.wait(5)
        removal = pool.submit(revoke)
        assert not revoked.wait(0.2)
        proceed.set()
        assert login.result(timeout=5).status_code == 200
        removal.result(timeout=5)
    assert client.get("/api/admin/auth/session").status_code == 401


def test_product_api_rejects_unauthenticated_cross_origin_and_unknown_fields(client):
    path = "/api/admin/products?offer_id=demo"
    headers = {"Origin": ORIGIN, "X-CSRF-Token": "csrf-test"}
    assert client.patch(path, json={}, headers=headers).status_code == 401
    now = datetime.now(UTC)
    last_activity_at = now - timedelta(minutes=5)
    token_hash = seed_session(
        client, last_activity_at=last_activity_at, expires_at=now + timedelta(hours=1)
    )
    assert client.patch(path, json={}, headers={"Origin": ORIGIN}).status_code == 403
    assert (
        client.patch(
            path,
            json={},
            headers={"Origin": "https://bad.example", "X-CSRF-Token": "csrf-test"},
        ).status_code
        == 403
    )
    with client.app.state.sessions() as session:
        assert (
            session.get(OwnerSession, token_hash).last_activity_at == last_activity_at
        )
    payload = {
        "offer_id": "demo",
        "title": "Demo",
        "price_kopecks": 100,
        "stock_fbo": 999999,
    }
    assert client.patch(path, json=payload, headers=headers).status_code == 422
    assert (
        client.post(
            "/api/admin/media",
            headers={"Origin": "https://bad.example", "X-CSRF-Token": "csrf-test"},
            files={"file": ("x.txt", b"abc", "text/plain")},
        ).status_code
        == 403
    )


def test_active_session_refreshes_idle_timeout_without_extending_absolute_expiry(
    client,
):
    now = datetime.now(UTC)
    expires_at = now + timedelta(hours=1)
    token_hash = seed_session(
        client, last_activity_at=now - timedelta(minutes=14), expires_at=expires_at
    )

    response = client.get("/api/admin/auth/session")

    assert response.status_code == 200
    assert response.json()["csrf_token"] == "csrf-test"
    with client.app.state.sessions() as session:
        row = session.get(OwnerSession, token_hash)
        assert row.last_activity_at >= now
        assert row.expires_at == expires_at


def test_cross_origin_session_lookup_does_not_refresh_idle_timeout(client):
    now = datetime.now(UTC)
    last_activity_at = now - timedelta(minutes=5)
    token_hash = seed_session(
        client, last_activity_at=last_activity_at, expires_at=now + timedelta(hours=1)
    )

    client.get("/api/admin/auth/session", headers={"Origin": "https://bad.example"})
    client.get("/api/admin/auth/session", headers={"Sec-Fetch-Site": "same-site"})

    with client.app.state.sessions() as session:
        assert (
            session.get(OwnerSession, token_hash).last_activity_at == last_activity_at
        )


@pytest.mark.parametrize("absolute_expired", [False, True], ids=["idle", "absolute"])
def test_expired_session_cannot_be_refreshed(client, absolute_expired):
    now = datetime.now(UTC)
    token_hash = seed_session(
        client,
        last_activity_at=now - timedelta(minutes=1 if absolute_expired else 15),
        expires_at=now + timedelta(minutes=-1 if absolute_expired else 60),
    )

    assert client.get("/api/admin/auth/session").status_code == 401
    assert (
        client.patch(
            "/api/admin/products?offer_id=demo",
            json={},
            headers={"Origin": ORIGIN, "X-CSRF-Token": "csrf-test"},
        ).status_code
        == 401
    )
    admin_auth.cleanup_expired(client.app.state.sessions)
    with client.app.state.sessions() as session:
        assert session.get(OwnerSession, token_hash) is None


def test_session_activity_migration_preserves_existing_session(database_url):
    engine = create_engine(database_url)
    config = Config(str(APP_PATH / "alembic.ini"))
    config.set_main_option("script_location", str(APP_PATH / "migration"))
    issued_at = datetime.now(UTC)
    expires_at = issued_at + timedelta(hours=8)
    token_hash = digest("legacy-session")
    try:
        with engine.begin() as connection:
            config.attributes["connection"] = connection
            command.downgrade(config, "0005_owner_auth")
            connection.execute(
                text(
                    "INSERT INTO owner_sessions (token_hash, csrf_hash, expires_at) "
                    "VALUES (:token_hash, :csrf_hash, :expires_at)"
                ),
                {
                    "token_hash": token_hash,
                    "csrf_hash": "legacy-csrf",
                    "expires_at": expires_at,
                },
            )
            command.upgrade(config, "head")
            row = connection.execute(
                text("SELECT * FROM owner_sessions WHERE token_hash = :token_hash"),
                {"token_hash": token_hash},
            ).one()
            assert row.expires_at == expires_at
            assert row.last_activity_at == issued_at
            assert row.csrf_hash == "legacy-csrf"
    finally:
        engine.dispose()


def test_login_notification_uses_configured_relay_without_secrets(monkeypatch):
    sent = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            sent.update(host=host, port=port, timeout=timeout)

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def send_message(self, message):
            sent["recipient"] = str(message["To"])
            sent["sender"] = str(message["From"])
            sent["body"] = message.get_content()

    monkeypatch.setattr(admin_auth.smtplib, "SMTP", FakeSMTP)
    admin_auth.send_login_notice(
        "owner@example.test", "alerts@example.test", "relay.example.test", 25
    )
    assert sent["recipient"] == "owner@example.test"
    assert sent["sender"] == "alerts@example.test"
    assert sent["host"] == "relay.example.test"
    assert "password" not in sent["body"].lower()


def test_password_change_during_verification_invalidates_pending_login(
    client, monkeypatch
):
    entered = Event()
    proceed = Event()
    original_verify = admin_auth.passwords.verify

    def delayed_verify(*args):
        valid = original_verify(*args)
        entered.set()
        assert proceed.wait(5)
        return valid

    monkeypatch.setattr(admin_auth, "passwords", SimpleNamespace(verify=delayed_verify))
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(
            client.post,
            "/api/admin/auth/login",
            json={
                "email": "owner@example.test",
                "password": "correct horse battery staple",
            },
            headers={"Origin": ORIGIN},
        )
        assert entered.wait(5)
        with client.app.state.sessions.begin() as session:
            session.execute(
                text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226101}
            )
            owner = session.get(OwnerAccount, 1)
            owner.password_hash = passwords.hash("different horse battery staple")
        proceed.set()
        assert pending.result(timeout=5).status_code == 401
    with client.app.state.sessions() as session:
        assert session.query(OwnerChallenge).count() == 0


def test_argon2_slots_limit_work_across_database_connections(client):
    engine = client.app.state.engine
    with engine.begin() as first, engine.begin() as second:
        assert first.scalar(
            text("SELECT pg_try_advisory_xact_lock(:slot)"), {"slot": 313226110}
        )
        assert second.scalar(
            text("SELECT pg_try_advisory_xact_lock(:slot)"), {"slot": 313226111}
        )
        result = client.post(
            "/api/admin/auth/login",
            json={
                "email": "owner@example.test",
                "password": "correct horse battery staple",
            },
            headers={"Origin": ORIGIN},
        )
        assert result.status_code == 429
    result = client.post(
        "/api/admin/auth/login",
        json={"email": "owner@example.test", "password": "wrong"},
        headers={"Origin": ORIGIN},
    )
    assert result.status_code == 401


def test_cleanup_removes_only_expired_auth_state(client):
    now = datetime.now(UTC)
    with client.app.state.sessions.begin() as session:
        for suffix, expires in (
            ("old", now - timedelta(seconds=1)),
            ("fresh", now + timedelta(hours=1)),
        ):
            session.add(
                OwnerChallenge(
                    token_hash=digest("challenge-" + suffix),
                    kind="login",
                    challenge="value",
                    expires_at=expires,
                )
            )
            session.add(
                OwnerSession(
                    token_hash=digest("session-" + suffix),
                    csrf_hash="csrf",
                    expires_at=expires,
                    last_activity_at=now - timedelta(minutes=1),
                )
            )
            session.add(
                OwnerRateLimit(
                    key=digest("rate-" + suffix), attempts=1, expires_at=expires
                )
            )
    admin_auth.cleanup_expired(client.app.state.sessions)
    with client.app.state.sessions() as session:
        for model, prefix in (
            (OwnerChallenge, "challenge-"),
            (OwnerSession, "session-"),
            (OwnerRateLimit, "rate-"),
        ):
            assert session.get(model, digest(prefix + "old")) is None
            assert session.get(model, digest(prefix + "fresh")) is not None
