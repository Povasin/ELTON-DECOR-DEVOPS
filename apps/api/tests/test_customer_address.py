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

from src.customer_address import (
    PHOTON_URL,
    AddressSuggestionsUnavailable,
    address_query_log_filter,
)

auth = customer_auth_fixture
database_url = catalog_database_url
ADDRESS_PATH = "/api/customer/checkout/address-suggestions"
QUERY = "Ярославль, улица Ушинского"


def sign_in(auth):
    seed_account(auth)
    ticket = start_email(auth, mode="login")
    assert verify_email(auth, ticket["challenge_id"]).status_code == 200


def house(house_number):
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [39.886, 57.626]},
        "properties": {
            "osm_key": "place",
            "osm_value": "house",
            "countrycode": "RU",
            "city": "Ярославль",
            "street": "улица Ушинского",
            "housenumber": house_number,
        },
    }


def test_suggestions_return_distinct_full_addresses_limited_to_five(auth, monkeypatch):
    sign_in(auth)
    requests = []
    another_country = house("5")
    another_country["properties"]["countrycode"] = "BY"

    def fetch(query):
        requests.append(query)
        return {
            "features": [
                another_country,
                house("6"),
                house("6"),
                {"properties": None},
                *[house(str(number)) for number in range(7, 13)],
            ],
        }

    monkeypatch.setattr(auth.client.app.state.address_suggestions, "_fetch", fetch)
    response = auth.client.get(ADDRESS_PATH, params={"q": QUERY})
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "suggestions": [f"{QUERY}, {number}" for number in range(6, 11)],
    }
    assert requests == [QUERY]


def test_address_suggestions_validate_session_and_query_before_provider(auth, monkeypatch):
    def unexpected_query(_query):
        pytest.fail("The invalid or unauthenticated request reached the address provider")

    monkeypatch.setattr(auth.client.app.state.address_suggestions, "_fetch", unexpected_query)
    guest = auth.client.get(ADDRESS_PATH, params={"q": QUERY})
    assert guest.status_code == 401
    assert guest.headers["cache-control"] == "no-store"

    sign_in(auth)
    for params in ({}, {"q": "Яр"}, {"q": "   "}, {"q": "Я" * 161}):
        response = auth.client.get(ADDRESS_PATH, params=params)
        assert response.status_code == 422, (params, response.text)
        assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("malformed", [True, False], ids=["invalid-shape", "provider-outage"])
def test_provider_failure_returns_generic_503_without_caching(auth, monkeypatch, malformed):
    sign_in(auth)

    def fetch(_query):
        if malformed:
            return {"features": "private provider failure detail"}
        raise AddressSuggestionsUnavailable("private provider failure detail")

    monkeypatch.setattr(auth.client.app.state.address_suggestions, "_fetch", fetch)
    response = auth.client.get(ADDRESS_PATH, params={"q": QUERY})
    assert response.status_code == 503
    assert response.headers["cache-control"] == "no-store"
    assert "private provider failure detail" not in response.text
    assert "подсказ" in response.json()["detail"].lower()


@pytest.mark.parametrize(
    ("logger", "arguments", "target"),
    [
        ("uvicorn.access", ("localhost", "GET", f"{ADDRESS_PATH}?q=private", "1.1", 200), ADDRESS_PATH),
        ("httpx2", ("GET", f"{PHOTON_URL}?q=private", "1.1", 200, "OK"), PHOTON_URL),
    ],
)
def test_search_query_not_logged_by_api_or_provider_client(logger, arguments, target):
    record = logging.LogRecord(logger, logging.INFO, "", 1, "%s %s %s %s %s", arguments, None)
    assert address_query_log_filter.filter(record)
    assert target in record.getMessage()
    assert "private" not in record.getMessage()
