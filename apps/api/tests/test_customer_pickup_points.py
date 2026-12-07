import logging

import pytest
from test_customer_auth import (
    auth as customer_auth_fixture,
)
from test_customer_auth import (
    database_url as catalog_database_url,
)
from test_customer_auth import (
    seed_account,
    start_email,
    verify_email,
)

from src import customer_pickup
from src.ozon import OzonNotConfigured, OzonUnavailable

auth = customer_auth_fixture
database_url = catalog_database_url
PICKUP_PATH = "/api/customer/checkout/pickup-points"
LIST = "/v1/delivery/point/list"
INFO = "/v1/delivery/point/info"
YAROSLAVL = {"lat": 57.6261, "lon": 39.8845, "radius_km": 10}


def sign_in(auth):
    seed_account(auth)
    ticket = start_email(auth, mode="login")
    assert verify_email(auth, ticket["challenge_id"]).status_code == 200


def coordinates(point_id, latitude, longitude):
    return {"map_point_id": point_id, "coordinate": {"lat": latitude, "long": longitude}}


def point(point_id, address, latitude, longitude, *, enabled=True, delivery_type=1002):
    return {
        "enabled": enabled,
        "delivery_method": {
            "map_point_id": point_id,
            "address": address,
            "coordinates": {"lat": latitude, "long": longitude},
            "delivery_type": {"id": delivery_type, "name": "Способ получения"},
        },
    }


def test_pickup_route_returns_nearby_enabled_points_in_distance_order(auth, monkeypatch):
    sign_in(auth)
    calls = []

    def ozon_response(path, payload, *, timeout):
        assert 0 < timeout <= 20
        calls.append((path, payload))
        if path == LIST:
            assert payload == {}
            return {"points": [
                coordinates(120, 57.631, 39.890),
                coordinates(123, 57.6261, 39.8845),
                coordinates(124, 57.6200, 39.8900),
                coordinates(126, 57.6150, 39.8900),
                coordinates(125, 55.7558, 37.6176),
            ]}
        assert path == INFO
        assert set(payload["map_point_ids"]) == {"120", "123", "124", "126"}
        assert len(payload["map_point_ids"]) == 4
        return {"points": [
            point(120, "Ярославль, улица Свободы, 15", 57.631, 39.890),
            point(124, "Временно закрыт", 57.6200, 39.8900, enabled=False),
            point(126, "Не пункт выдачи", 57.6150, 39.8900, delivery_type=1001),
            point(123, "Ярославль, улица Кирова, 10", 57.6261, 39.8845),
        ]}

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", ozon_response)
    response = auth.client.get(PICKUP_PATH, params=YAROSLAVL)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    expected = {"points": [
        {"id": "123", "address": "Ярославль, улица Кирова, 10", "latitude": 57.6261, "longitude": 39.8845},
        {"id": "120", "address": "Ярославль, улица Свободы, 15", "latitude": 57.631, "longitude": 39.890},
    ]}
    assert response.json() == expected
    assert [path for path, _ in calls] == [LIST, INFO]
    cached = auth.client.get(PICKUP_PATH, params=YAROSLAVL)
    assert cached.status_code == 200
    assert cached.json() == expected
    assert [path for path, _ in calls] == [LIST, INFO]


def test_pickup_bounds_upstream_batch_and_rechecks_expired_details(auth, monkeypatch):
    sign_in(auth)
    elapsed = 600.0
    calls = []

    def ozon_response(path, payload, **_kwargs):
        calls.append(path)
        if path == LIST:
            return {"points": [
                coordinates(point_id, 57.6261 + point_id / 10_000, 39.8845)
                for point_id in range(1, 131)
            ]}
        assert path == INFO
        assert payload["map_point_ids"] == [str(point_id) for point_id in range(1, 101)]
        return {"points": [
            point(
                point_id,
                f"Ярославль, дом {point_id}",
                57.6261 + point_id / 10_000,
                39.8845,
                enabled=point_id != 1 or calls.count(INFO) == 1,
            )
            for point_id in range(1, 101)
        ]}

    monkeypatch.setattr(customer_pickup, "monotonic", lambda: elapsed)
    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", ozon_response)
    first = auth.client.get(PICKUP_PATH, params=YAROSLAVL)
    assert first.status_code == 200, first.text
    assert [entry["id"] for entry in first.json()["points"]] == [
        str(point_id) for point_id in range(1, 51)
    ]

    elapsed += customer_pickup.DETAIL_TTL + 1
    refreshed = auth.client.get(PICKUP_PATH, params=YAROSLAVL)
    assert refreshed.status_code == 200, refreshed.text
    assert [entry["id"] for entry in refreshed.json()["points"]] == [
        str(point_id) for point_id in range(2, 52)
    ]
    assert calls == [LIST, INFO, INFO]


def test_pickup_requires_session_and_rejects_bad_conditions_without_calling_ozon(auth, monkeypatch):
    def unexpected_request(*_args, **_kwargs):
        pytest.fail("The invalid or unauthenticated request reached Seller API")

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", unexpected_request)
    unauthenticated = auth.client.get(PICKUP_PATH, params=YAROSLAVL)
    assert unauthenticated.status_code == 401
    assert unauthenticated.headers["cache-control"] == "no-store"
    sign_in(auth)
    for fields in (
        {"lat": 85.01},
        {"lon": -180.01},
        {"lat": "NaN"},
        {"lon": "Infinity"},
        {"radius_km": 0.49},
        {"radius_km": 35.01},
    ):
        response = auth.client.get(PICKUP_PATH, params={**YAROSLAVL, **fields})
        assert response.status_code == 422, (fields, response.text)
        assert response.headers["cache-control"] == "no-store"
    assert auth.client.get(PICKUP_PATH, params={"lat": 57.62}).status_code == 422


@pytest.mark.parametrize("error_class", [OzonNotConfigured, OzonUnavailable])
def test_seller_outage_returns_generic_503_without_endpoint_details(auth, monkeypatch, error_class):
    sign_in(auth)

    def unavailable(path, payload, **_kwargs):
        assert path == LIST and payload == {}
        raise error_class("private upstream failure detail")

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", unavailable)
    response = auth.client.get(PICKUP_PATH, params=YAROSLAVL)
    assert response.status_code == 503
    assert response.headers["cache-control"] == "no-store"
    assert "private upstream failure detail" not in response.text
    assert "пункт" in response.json()["detail"].lower()


def test_pickup_access_log_omits_map_coordinates():
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        "",
        1,
        "%s %s %s %s %d",
        ("localhost", "GET", f"{PICKUP_PATH}?lat=57.626&lon=39.885&radius_km=10", "1.1", 200),
        None,
    )
    assert customer_pickup.pickup_query_log_filter.filter(record)
    assert record.getMessage() == f"localhost GET {PICKUP_PATH} 1.1 200"
