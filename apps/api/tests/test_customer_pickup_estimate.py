from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update
from test_customer_auth import (
    ORIGIN,
    PHONE,
    checkout,
    seed_account,
    start_email,
    verify_email,
)
from test_customer_auth import (
    auth as customer_auth_fixture,
)
from test_customer_auth import (
    database_url as catalog_database_url,
)

from src.models import CustomerAccount, Product
from src.ozon import DELIVERY_CHECK, DELIVERY_CHECKOUT, OzonUnavailable

auth = customer_auth_fixture
database_url = catalog_database_url
ENDPOINT = "/api/customer/checkout/pickup-estimates"
SAVED_POINT = {
    "id": "817001",
    "address": "Ярославль, дом 10",
    "latitude": 57.6261,
    "longitude": 39.8845,
}
VASE = {"offer_id": "test-vase", "quantity": 2}
FLOWERS = {"offer_id": "test-flowers", "quantity": 1}
VASE_SKU = 731234501
PROVIDER_PHONE = PHONE.removeprefix("+")


def setup_customer(auth, *, phone=PHONE, point=SAVED_POINT):
    seed_account(auth, phone=phone)
    ticket = start_email(auth, mode="login")
    assert verify_email(auth, ticket["challenge_id"]).status_code == 200
    with auth.client.app.state.sessions.begin() as session:
        session.execute(update(CustomerAccount).values(pickup_point=point))
        for line, sku in ((VASE, str(VASE_SKU)), (FLOWERS, None)):
            session.add(
                Product(
                    offer_id=line["offer_id"],
                    sku=sku,
                    title=line["offer_id"],
                    description="",
                    category="Вазы",
                    color="",
                    size="",
                    material="",
                    price_kopecks=100_000,
                    images=[],
                    videos=[],
                    stock_fbo=5,
                )
            )


def estimate(auth, *, mode="order", lines=(VASE, FLOWERS), **fields):
    return checkout(
        auth, "/pickup-estimates", {"mode": mode, "lines": list(lines), **fields}
    )


def from_day(day, hour=22):
    today = datetime.now(UTC).replace(hour=hour, minute=0, second=0, microsecond=0)
    return today + timedelta(days=day)


def split(*, items, from_times, reason="UNSPECIFIED", timezone_offset=180):
    slots = [
        {
            "client_date_range": {
                "from": date.isoformat(),
                "to": (date + timedelta(hours=5)).isoformat(),
            }
        }
        for date in from_times
    ]
    return {
        "delivery_schema": "FBO",
        "unavailable_reason": reason,
        "items": list(items),
        "delivery_method": {
            "delivery_type": "PVZ",
            "unavailable_reason": "UNSPECIFIED",
            "delivery_time_zone_offset": timezone_offset,
            "timeslots": slots,
        },
    }


@pytest.mark.parametrize(
    ("phone", "expected"), [(None, "phone_required"), (PHONE, "pickup_required")]
)
def test_missing_prerequisites_never_call_seller(auth, monkeypatch, phone, expected):
    def unexpected_request(*_args, **_kwargs):
        pytest.fail(
            "The request without confirmed delivery prerequisites reached Seller API"
        )

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", unexpected_request)
    assert estimate(auth).status_code == 401
    setup_customer(auth, phone=phone, point=None)
    response = estimate(auth)
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"status": expected, "delivery_date": None, "items": []}
    if phone is None:
        response = estimate(auth, pickup_point_id=SAVED_POINT["id"])
        assert response.json()["status"] == "phone_required"


def test_wrong_origin_and_invalid_lines_never_call_seller(auth, monkeypatch):
    setup_customer(auth)

    def unexpected_request(*_args, **_kwargs):
        pytest.fail("The invalid estimate reached Seller API")

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", unexpected_request)
    payload = {"mode": "order", "lines": [VASE]}
    response = auth.client.post(
        ENDPOINT, json=payload, headers={"Origin": "https://other.example.test"}
    )
    assert response.status_code == 403
    assert response.headers["cache-control"] == "no-store"
    for fields in (
        {"lines": [{"offer_id": "unknown", "quantity": 1}]},
        {"lines": [VASE, VASE]},
        {"lines": [{**VASE, "quantity": 0}]},
        {"lines": [{**VASE, "quantity": 1001}]},
        {"lines": [{**VASE, "quantity": "2"}]},
        {"lines": [{**VASE, "quantity": True}]},
        {"pickup_point_id": "0817001"},
        {"pickup_point_id": "9223372036854775808"},
        {"phone": "+79000000105"},
    ):
        response = auth.client.post(
            ENDPOINT, json={**payload, **fields}, headers={"Origin": ORIGIN}
        )
        assert response.status_code == 422, (fields, response.text)


def test_saved_contact_is_used_for_pickup_estimate_without_sms(auth, monkeypatch):
    setup_customer(auth, phone=None)
    contact_phone = "+79000000107"
    saved = auth.client.put(
        "/api/customer/profile/details",
        json={"name": "Анна", "contact_phone": "8 (900) 000-01-07"},
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["phone"] is None
    assert saved.json()["contact_phone"] == contact_phone
    assert not auth.texts

    calls = []
    expected_start = from_day(2)

    def seller_response(path, payload, **_kwargs):
        calls.append(path)
        if path == DELIVERY_CHECK:
            assert payload == {"client_phone": contact_phone.removeprefix("+")}
            return {"is_possible": True}
        assert path == DELIVERY_CHECKOUT
        assert payload["buyer_phone"] == contact_phone.removeprefix("+")
        return {"splits": [split(items=[VASE, FLOWERS], from_times=[expected_start])]}

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", seller_response)
    result = estimate(auth)
    assert result.status_code == 200, result.text
    assert result.json() == {
        "status": "ok",
        "delivery_date": (expected_start + timedelta(hours=3)).date().isoformat(),
        "items": [],
    }
    assert calls == [DELIVERY_CHECK, DELIVERY_CHECKOUT]
    assert not auth.texts


def test_order_uses_confirmed_phone_and_explicit_pickup_and_waits_for_all_splits(
    auth, monkeypatch
):
    setup_customer(auth)
    vase_part = {"sku": VASE_SKU, "quantity": 1}
    earliest_vase = from_day(2)
    latest_required = from_day(5)
    calls = []

    def seller_response(path, payload, **_kwargs):
        calls.append((path, payload))
        if path == DELIVERY_CHECK:
            assert payload == {"client_phone": PROVIDER_PHONE}
            return {"is_possible": True}
        assert path == DELIVERY_CHECKOUT
        assert payload["buyer_phone"] == PROVIDER_PHONE
        assert payload["delivery_schema"] == "FBO"
        assert payload["delivery_type"] == {"pick_up": {"map_point_id": 817002}}
        assert sorted(payload["items"], key=lambda item: item["offer_id"]) == [
            FLOWERS,
            VASE,
        ]
        return {
            "splits": [
                split(items=[vase_part], from_times=[from_day(9), earliest_vase]),
                split(
                    items=[vase_part, FLOWERS],
                    from_times=[from_day(11), latest_required],
                    timezone_offset="180",
                ),
            ]
        }

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", seller_response)
    response = estimate(auth, pickup_point_id="817002")
    expected_date = (latest_required + timedelta(hours=3)).date().isoformat()
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "status": "ok",
        "delivery_date": expected_date,
        "items": [],
    }
    assert [path for path, _ in calls] == [DELIVERY_CHECK, DELIVERY_CHECKOUT]


@pytest.mark.parametrize(
    "slot_case",
    [
        "null-client-window",
        "missing-client-window",
        "buyer-window",
        "invalid-logistics",
    ],
)
def test_pickup_uses_earliest_valid_logistics_end_only_without_buyer_window(
    auth, monkeypatch, slot_case
):
    setup_customer(auth)
    earliest_end = from_day(4)
    buyer_start = from_day(7)
    invalid_slot = {
        "logistic_date_range": {
            "from": from_day(5).isoformat(),
            "to": from_day(1).isoformat(),
        },
    }

    def window(start, end):
        return {"from": start.isoformat(), "to": end.isoformat()}

    earliest_slot = {"logistic_date_range": window(from_day(3, 10), earliest_end)}
    if slot_case != "missing-client-window":
        earliest_slot["client_date_range"] = None
    slots = [
        {"logistic_date_range": window(from_day(2, 10), from_day(6))},
        earliest_slot,
        invalid_slot,
    ]
    if slot_case == "buyer-window":
        slots.append(
            {
                "client_date_range": window(
                    buyer_start, buyer_start + timedelta(hours=5)
                ),
                "logistic_date_range": window(from_day(2, 10), from_day(2)),
            }
        )
    if slot_case == "invalid-logistics":
        slots = [
            invalid_slot,
            {"logistic_date_range": {"from": from_day(2).isoformat()}},
        ]

    def seller_response(path, _payload, **_kwargs):
        if path == DELIVERY_CHECK:
            return {"is_possible": True}
        assert path == DELIVERY_CHECKOUT
        parcel = split(items=[{"sku": VASE_SKU, "quantity": 2}, FLOWERS], from_times=[])
        parcel["delivery_method"]["timeslots"] = slots
        return {"splits": [parcel]}

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", seller_response)
    response = estimate(auth)
    assert response.status_code == 200, response.text
    if slot_case == "invalid-logistics":
        assert response.json() == {
            "status": "unavailable",
            "delivery_date": None,
            "items": [],
        }
    else:
        chosen_timestamp = buyer_start if slot_case == "buyer-window" else earliest_end
        assert response.json() == {
            "status": "ok",
            "delivery_date": (chosen_timestamp + timedelta(hours=3)).date().isoformat(),
            "items": [],
        }


@pytest.mark.parametrize("failure", ["no-stock", "transport", "all-transport"])
def test_individual_quotes_do_not_borrow_date_from_available_product(
    auth, monkeypatch, failure
):
    setup_customer(auth)
    expected_start = from_day(3)

    def seller_response(path, payload, **_kwargs):
        if path == DELIVERY_CHECK:
            assert payload == {"client_phone": PROVIDER_PHONE}
            return {"is_possible": True}
        assert path == DELIVERY_CHECKOUT
        assert payload["delivery_type"] == {
            "pick_up": {"map_point_id": int(SAVED_POINT["id"])}
        }
        assert len(payload["items"]) == 1
        line = payload["items"][0]
        if failure == "all-transport":
            raise OzonUnavailable("private provider failure detail")
        if line["offer_id"] == VASE["offer_id"]:
            return {"splits": [split(items=[line], from_times=[expected_start])]}
        assert line == FLOWERS
        if failure == "transport":
            raise OzonUnavailable("private provider failure detail")
        return {"splits": [split(items=[line], from_times=[], reason="NO_STOCK")]}

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", seller_response)
    response = estimate(auth, mode="individual")
    if failure == "all-transport":
        assert response.status_code == 503
        assert "private provider failure detail" not in response.text
        return
    assert response.status_code == 200, response.text
    assert response.json() == {
        "status": "ok",
        "delivery_date": None,
        "items": [
            {
                "offer_id": VASE["offer_id"],
                "delivery_date": (expected_start + timedelta(hours=3))
                .date()
                .isoformat(),
            },
            {"offer_id": FLOWERS["offer_id"], "delivery_date": None},
        ],
    }


@pytest.mark.parametrize(
    ("failure", "status"),
    [
        ("phone_not_eligible", 200),
        ("missing_line", 200),
        ("partial_quantity", 200),
        ("no_client_slot", 200),
        ("malformed_response", 503),
        ("upstream_error", 503),
    ],
)
def test_order_does_not_estimate_incomplete_delivery(
    auth, monkeypatch, failure, status
):
    setup_customer(auth)

    def seller_response(path, _payload, **_kwargs):
        if path == DELIVERY_CHECK:
            return {"is_possible": failure != "phone_not_eligible"}
        assert path == DELIVERY_CHECKOUT and failure != "phone_not_eligible"
        if failure == "upstream_error":
            raise OzonUnavailable("private provider failure detail")
        if failure == "malformed_response":
            return {"splits": None}
        lines = [{**VASE, "sku": VASE_SKU}, FLOWERS]
        if failure == "missing_line":
            lines.pop()
        if failure == "partial_quantity":
            lines[0]["quantity"] = 1
        times = [] if failure == "no_client_slot" else [from_day(2)]
        return {"splits": [split(items=lines, from_times=times)]}

    monkeypatch.setattr(auth.client.app.state.ozon, "_read_json", seller_response)
    response = estimate(auth)
    assert response.status_code == status, response.text
    assert response.headers["cache-control"] == "no-store"
    if status == 200:
        assert response.json() == {
            "status": "unavailable",
            "delivery_date": None,
            "items": [],
        }
    else:
        assert "private provider failure detail" not in response.text
