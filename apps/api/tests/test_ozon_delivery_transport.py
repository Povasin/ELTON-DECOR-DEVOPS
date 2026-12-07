import json

import httpx2
import pytest

from src.ozon import (
    DELIVERY_CHECK,
    DELIVERY_CHECKOUT,
    DELIVERY_POINT_INFO,
    DELIVERY_POINT_LIST,
    OZON_HOST,
    PRODUCT_INFO,
    DeliveryQuoteLine,
    OzonClient,
    OzonNotConfigured,
    OzonUnavailable,
)
from src.ozon_delivery_oauth import (
    OzonDeliveryOAuthNotConfigured,
    OzonDeliveryOAuthUnavailable,
)
from src.settings import Settings

SELLER_ID = "122333"
SELLER_KEY = "local-readonly-seller-key"
PHONE = "79000000042"
OLD_TOKEN = "synthetic.jwt.old"
NEW_TOKEN = "synthetic.jwt.new"


class IssuedTokens:
    def __init__(self, *, refreshed=NEW_TOKEN, error=None):
        self._refreshed = refreshed
        self._error = error
        self.calls = []

    def access_token(self, rejected_token=None):
        self.calls.append(rejected_token)
        if self._error is not None:
            raise self._error
        return OLD_TOKEN if rejected_token is None else self._refreshed


def settings():
    return Settings(
        _env_file=None,
        ozon_client_id=SELLER_ID,
        ozon_api_key=SELLER_KEY,
        stock_refresh_seconds=0,
    )


def test_authorization_mode_is_limited_to_delivery_quotes(monkeypatch):
    issuer = IssuedTokens()
    client = OzonClient(settings(), delivery_oauth=issuer)
    seen = []

    def respond(request):
        path = request.url.path
        seen.append(path)
        assert request.method == "POST"
        assert str(request.url) == OZON_HOST + path
        if path in {DELIVERY_CHECK, DELIVERY_CHECKOUT}:
            assert request.headers.get("authorization") == f"Bearer {OLD_TOKEN}"
            assert "client-id" not in request.headers
            assert "api-key" not in request.headers
            if path == DELIVERY_CHECKOUT:
                assert json.loads(request.content) == {
                    "buyer_phone": PHONE,
                    "delivery_schema": "FBO",
                    "delivery_type": {"pick_up": {"map_point_id": 817001}},
                    "items": [{"offer_id": "test-vase", "quantity": 1}],
                }
            return httpx2.Response(200, json={"is_possible": True, "splits": []})
        assert path in {DELIVERY_POINT_LIST, DELIVERY_POINT_INFO, PRODUCT_INFO}
        assert "authorization" not in request.headers
        assert request.headers.get("client-id") == SELLER_ID
        assert request.headers.get("api-key") == SELLER_KEY
        return httpx2.Response(200, json={"points": [], "items": []})

    with httpx2.Client(transport=httpx2.MockTransport(respond)) as transport:
        monkeypatch.setattr(client, "_transport", lambda: transport)
        assert client.read_delivery_possible(PHONE)
        assert (
            client.read_pickup_estimate(
                PHONE, 817001, (DeliveryQuoteLine("test-vase", 1, 123),)
            )
            == []
        )
        assert client.read_delivery_point_coordinates() == []
        assert client.read_delivery_point_details(["817001"]) == []
        assert client.read_product_catalog(["123"], timeout=2) == {}
    assert seen == [
        DELIVERY_CHECK,
        DELIVERY_CHECKOUT,
        DELIVERY_POINT_LIST,
        DELIVERY_POINT_INFO,
        PRODUCT_INFO,
    ]
    assert issuer.calls == [None, None]


def test_legacy_seller_delivery_connection_uses_key_without_oauth(monkeypatch):
    client = OzonClient(settings())

    def respond(request):
        assert str(request.url) == OZON_HOST + DELIVERY_CHECK
        assert request.headers.get("client-id") == SELLER_ID
        assert request.headers.get("api-key") == SELLER_KEY
        assert "authorization" not in request.headers
        return httpx2.Response(200, json={"is_possible": True})

    with httpx2.Client(transport=httpx2.MockTransport(respond)) as transport:
        monkeypatch.setattr(client, "_transport", lambda: transport)
        assert client.read_delivery_possible(PHONE)


@pytest.mark.parametrize(
    ("statuses", "refreshed", "success", "expected_tokens"),
    [
        ([401, 200], NEW_TOKEN, True, [OLD_TOKEN, NEW_TOKEN]),
        ([401, 401], NEW_TOKEN, False, [OLD_TOKEN, NEW_TOKEN]),
        ([401], OLD_TOKEN, False, [OLD_TOKEN]),
        ([403], NEW_TOKEN, False, [OLD_TOKEN]),
    ],
)
def test_bearer_only_retries_one_401_with_a_changed_token(
    monkeypatch, statuses, refreshed, success, expected_tokens
):
    issuer = IssuedTokens(refreshed=refreshed)
    client = OzonClient(settings(), delivery_oauth=issuer)
    observed = []
    responses = iter(statuses)

    def respond(request):
        assert str(request.url) == OZON_HOST + DELIVERY_CHECK
        observed.append(request.headers["authorization"].removeprefix("Bearer "))
        assert "api-key" not in request.headers
        return httpx2.Response(next(responses), json={"is_possible": True})

    with httpx2.Client(transport=httpx2.MockTransport(respond)) as transport:
        monkeypatch.setattr(client, "_transport", lambda: transport)
        if success:
            assert client.read_delivery_possible(PHONE)
        else:
            with pytest.raises(OzonUnavailable):
                client.read_delivery_possible(PHONE)
    assert observed == expected_tokens
    expected_calls = [None, OLD_TOKEN] if statuses[0] == 401 else [None]
    assert issuer.calls == expected_calls


@pytest.mark.parametrize(
    ("provider_error", "seller_error"),
    [
        (OzonDeliveryOAuthNotConfigured, OzonNotConfigured),
        (OzonDeliveryOAuthUnavailable, OzonUnavailable),
    ],
)
def test_unavailable_token_provider_never_uses_legacy_credentials_for_quotes(
    monkeypatch, provider_error, seller_error
):
    client = OzonClient(settings(), delivery_oauth=IssuedTokens(error=provider_error()))

    def unexpected_http():
        pytest.fail("The delivery quote called Seller API without a usable OAuth grant")

    monkeypatch.setattr(client, "_transport", unexpected_http)
    with pytest.raises(seller_error):
        client.read_delivery_possible(PHONE)
