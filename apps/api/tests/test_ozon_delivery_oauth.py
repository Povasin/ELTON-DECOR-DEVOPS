import base64
import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Event
from types import SimpleNamespace
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx2
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from test_catalog_workflow import database_url as catalog_database_url

from src import ozon_delivery_oauth
from src.main import create_app
from src.models import OzonDeliveryGrant
from src.settings import Settings

database_url = catalog_database_url
ORIGIN = "https://shop.example.test"
CALLBACK = "/api/ozon/delivery/oauth/callback"
AUTHORIZATION_URL = "https://seller.ozon.ru/app/appstore/oauth/authorize"
ISSUER_URL = "https://xapi.ozon.ru/oauth/token"
SCOPE = "seller-api.ozon-logistics"
CLIENT_ID = "oauth-qa-client"
CLIENT_SECRET = "only-for-local-seller-oauth-tests"
SELLER_ID = "122333"
AUTH_CODE = "fixture-only-authorization-code"
REFRESH = "fixture-only-initial-refresh-token"


@pytest.fixture
def oauth(database_url, monkeypatch):
    clock = SimpleNamespace(now=datetime(2026, 12, 4, 12, 30, tzinfo=UTC))
    monkeypatch.setattr(ozon_delivery_oauth, "utc_now", lambda: clock.now)
    key = Fernet.generate_key()
    settings = Settings(
        _env_file=None,
        database_url=database_url,
        customer_origin=ORIGIN,
        ozon_client_id=SELLER_ID,
        ozon_api_key="test-key-for-legacy-read-only-routes",
        ozon_delivery_oauth_client_id=CLIENT_ID,
        ozon_delivery_oauth_client_secret=CLIENT_SECRET,
        ozon_delivery_oauth_redirect_uri=ORIGIN + CALLBACK,
        ozon_delivery_oauth_encryption_key=key.decode("ascii"),
        stock_refresh_seconds=0,
    )
    with TestClient(
        create_app(settings), base_url=ORIGIN, follow_redirects=False
    ) as client:
        yield SimpleNamespace(
            client=client,
            settings=settings,
            clock=clock,
            key=key,
            service=client.app.state.ozon_delivery_oauth,
        )


def compact_token(claims):
    def part(data):
        return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")

    return ".".join(
        (part({"alg": "RS256", "typ": "JWT"}), part(claims), "dGVzdC1zaWduYXR1cmU")
    )


def token_response(oauth, *, duration=600, refresh=REFRESH, **overrides):
    claims = {
        "sub": SELLER_ID,
        "aud": CLIENT_ID,
        "scope": [SCOPE],
        "exp": int((oauth.clock.now + timedelta(seconds=duration)).timestamp()),
        **overrides,
    }
    return {
        "access_token": compact_token(claims),
        "token_type": "Bearer",
        "expires_in": duration,
        **({"refresh_token": refresh} if refresh is not None else {}),
    }


def start(oauth):
    return parse_qs(urlsplit(oauth.service.start()).query)["state"][0]


def callback(oauth, state, **params):
    response = oauth.client.get(CALLBACK, params={"state": state, **params})
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert AUTH_CODE not in response.text
    return response


def grant(oauth):
    with oauth.client.app.state.sessions() as session:
        return session.get(OzonDeliveryGrant, 1)


@pytest.mark.parametrize(
    "response_format",
    ["json", "json-with-jwt-exp", "form", "form-with-unix-expiry"],
)
def test_authorization_and_callback_store_only_encrypted_tokens(
    oauth, monkeypatch, caplog, response_format
):
    form_response = response_format.startswith("form")
    refresh = REFRESH + "+/=" if form_response else REFRESH
    duration = 713
    response = token_response(oauth, duration=duration, refresh=refresh)
    expected_expiry = oauth.clock.now + timedelta(seconds=duration)
    if response_format != "json":
        del response["expires_in"]
    if form_response:
        response.update({"scope": SCOPE, "token_type": "bearer"})
    if response_format == "form-with-unix-expiry":
        expected_expiry -= timedelta(seconds=3)
        response["expires_in"] = str(int(expected_expiry.timestamp()))
    requests = []

    def issuer(request):
        requests.append(request)
        assert request.method == "POST"
        assert str(request.url) == ISSUER_URL
        assert request.headers["Content-Type"].startswith(
            "application/x-www-form-urlencoded"
        )
        fields = {
            key: value[0] for key, value in parse_qs(request.content.decode()).items()
        }
        assert fields == {
            "grant_type": "authorization_code",
            "client_id": CLIENT_ID,
            "client_secret": CLIENT_SECRET,
            "redirect_uri": ORIGIN + CALLBACK,
            "code": AUTH_CODE,
        }
        if form_response:
            return httpx2.Response(
                200,
                content=urlencode(response),
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
        return httpx2.Response(200, json=response)

    caplog.set_level(logging.INFO, "httpx2")
    authorize = urlsplit(oauth.service.start())
    assert authorize.geturl().partition("?")[0] == AUTHORIZATION_URL
    query = parse_qs(authorize.query)
    assert query["client_id"] == [CLIENT_ID]
    assert query["response_type"] == ["code"]
    assert query["redirect_uri"] == [ORIGIN + CALLBACK]
    assert query["scope"] == [SCOPE]
    state = query["state"][0]
    assert re.fullmatch(r"[A-Za-z0-9_-]{43}", state)
    assert CLIENT_SECRET not in authorize.query
    assert "client_secret" not in query
    pending = grant(oauth)
    assert pending.state_expires_at > oauth.clock.now
    assert pending.state_digest and state not in str(pending.state_digest)

    with httpx2.Client(transport=httpx2.MockTransport(issuer)) as transport:
        monkeypatch.setattr(oauth.service, "_http", transport)
        result = callback(oauth, state, code=AUTH_CODE)
    assert result.status_code == 303
    assert result.headers["location"] == "/catalog"
    assert "set-cookie" not in result.headers
    assert response["access_token"] not in result.text
    assert refresh not in result.text

    saved = grant(oauth)
    assert str(saved.seller_id) == SELLER_ID
    assert saved.state_consumed_at == oauth.clock.now
    assert saved.access_expires_at == expected_expiry
    cipher = Fernet(oauth.key)
    assert response["access_token"] not in str(saved.encrypted_access_token)
    assert refresh not in str(saved.encrypted_refresh_token)
    assert (
        cipher.decrypt(saved.encrypted_access_token).decode()
        == response["access_token"]
    )
    assert cipher.decrypt(saved.encrypted_refresh_token).decode() == refresh
    assert oauth.service.access_token() == response["access_token"]
    assert callback(oauth, state, code=AUTH_CODE).status_code == 400
    assert len(requests) == 1
    for secret in (state, AUTH_CODE, CLIENT_SECRET, refresh, response["access_token"]):
        assert secret not in caplog.text


@pytest.mark.parametrize(
    "invalid_response",
    ["missing-jwt-exp", "expired-jwt", "expired-unix-expiry", "duplicate-access-token"],
)
def test_invalid_form_response_cannot_install_grant(
    oauth, monkeypatch, invalid_response
):
    claims = {"sub": SELLER_ID, "aud": CLIENT_ID, "scope": [SCOPE]}
    if invalid_response == "expired-jwt":
        claims["exp"] = int(oauth.clock.now.timestamp()) - 1
    elif invalid_response != "missing-jwt-exp":
        claims["exp"] = int(oauth.clock.now.timestamp()) + 600
    access_token = compact_token(claims)
    fields = [
        ("access_token", access_token),
        ("refresh_token", REFRESH),
        ("scope", SCOPE),
        ("token_type", "bearer"),
    ]
    if invalid_response == "duplicate-access-token":
        fields.append(("access_token", access_token))
    if invalid_response == "expired-unix-expiry":
        fields.append(("expires_in", str(int(oauth.clock.now.timestamp()) - 1)))

    def issuer(request):
        assert str(request.url) == ISSUER_URL
        return httpx2.Response(
            200,
            content=urlencode(fields),
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    with httpx2.Client(transport=httpx2.MockTransport(issuer)) as transport:
        monkeypatch.setattr(oauth.service, "_http", transport)
        result = callback(oauth, start(oauth), code=AUTH_CODE)
    assert result.status_code == 503
    assert access_token not in result.text
    assert REFRESH not in result.text
    saved = grant(oauth)
    assert saved.encrypted_access_token is None
    assert saved.encrypted_refresh_token is None


def test_disabled_callback_returns_no_store_503(database_url):
    settings = Settings(
        _env_file=None,
        database_url=database_url,
        ozon_delivery_oauth_client_id="",
        ozon_delivery_oauth_client_secret="",
        ozon_delivery_oauth_redirect_uri="",
        ozon_delivery_oauth_encryption_key="",
        stock_refresh_seconds=0,
    )
    with TestClient(create_app(settings), base_url=ORIGIN) as client:
        response = callback(SimpleNamespace(client=client), "x" * 43, code=AUTH_CODE)
    assert response.status_code == 503


def test_issuer_failure_returns_generic_503_and_cannot_reuse_state(oauth, monkeypatch):
    def unavailable(_fields):
        raise ozon_delivery_oauth.OzonDeliveryOAuthUnavailable(
            "fixture-private-issuer-detail",
        )

    monkeypatch.setattr(oauth.service, "_token_request", unavailable)
    state = start(oauth)
    response = callback(oauth, state, code=AUTH_CODE)
    assert response.status_code == 503
    assert "fixture-private-issuer-detail" not in response.text
    assert grant(oauth).encrypted_access_token is None
    assert callback(oauth, state, code=AUTH_CODE).status_code == 400


def test_callback_query_is_redacted_from_access_log(oauth):
    args = (
        "127.0.0.1:53430",
        "GET",
        f"{CALLBACK}?code={AUTH_CODE}&state=private-state",
        "1.1",
        303,
    )
    record = logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 1, "%s %s %s %s %s", args, None
    )
    for access_filter in logging.getLogger("uvicorn.access").filters:
        assert access_filter.filter(record)
    assert record.args[2] == CALLBACK


def test_wrong_expired_and_cancelled_states_do_not_contact_issuer(oauth, monkeypatch):
    def unexpected_issuer(_fields):
        pytest.fail(
            "The callback used the issuer with a bad, expired, or cancelled state"
        )

    monkeypatch.setattr(oauth.service, "_token_request", unexpected_issuer)
    state = start(oauth)
    assert callback(oauth, "x" * 43, code=AUTH_CODE).status_code == 400
    assert (
        callback(oauth, state, code=AUTH_CODE, error="access_denied").status_code == 400
    )
    assert callback(oauth, state, error="access_denied").status_code == 400
    assert callback(oauth, state, code=AUTH_CODE).status_code == 400
    state = start(oauth)
    oauth.clock.now = grant(oauth).state_expires_at + timedelta(seconds=1)
    assert callback(oauth, state, code=AUTH_CODE).status_code == 400
    saved = grant(oauth)
    assert saved.encrypted_access_token is None
    assert saved.encrypted_refresh_token is None


@pytest.mark.parametrize(
    "claim",
    [{"sub": "999999"}, {"scope": ["unrelated"]}, {"aud": "other-app"}],
    ids=["different-seller", "missing-scope", "different-audience"],
)
def test_wrong_seller_or_scope_cannot_install_delivery_grant(oauth, monkeypatch, claim):
    monkeypatch.setattr(
        oauth.service, "_token_request", lambda _data: token_response(oauth, **claim)
    )
    state = start(oauth)
    assert callback(oauth, state, code=AUTH_CODE).status_code == 403
    saved = grant(oauth)
    assert saved.encrypted_access_token is None
    assert saved.encrypted_refresh_token is None
    assert callback(oauth, state, code=AUTH_CODE).status_code == 400


def test_refresh_rotates_credentials_once_across_service_instances(oauth, monkeypatch):
    initial = token_response(oauth)
    rotated_refresh = "fixture-only-rotated-refresh-token"
    calls = []
    refresh_entered = Event()
    another_running = Event()
    release_refresh = Event()

    def issuer(fields):
        if fields["grant_type"] == "authorization_code":
            return initial
        assert fields["grant_type"] == "refresh_token"
        assert fields["refresh_token"] == REFRESH
        calls.append(fields)
        refresh_entered.set()
        assert release_refresh.wait(5)
        return rotated

    monkeypatch.setattr(oauth.service, "_token_request", issuer)
    assert callback(oauth, start(oauth), code=AUTH_CODE).status_code == 303
    oauth.clock.now = grant(oauth).access_expires_at + timedelta(seconds=1)
    rotated = token_response(oauth, refresh=rotated_refresh)

    with TestClient(create_app(oauth.settings), base_url=ORIGIN) as other:
        second_service = other.app.state.ozon_delivery_oauth
        monkeypatch.setattr(second_service, "_token_request", issuer)

        def renew_elsewhere():
            another_running.set()
            return second_service.access_token(rejected_token=initial["access_token"])

        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(oauth.service.access_token)
            try:
                assert refresh_entered.wait(5)
                second = pool.submit(renew_elsewhere)
                assert another_running.wait(5)
            finally:
                release_refresh.set()
            assert first.result(timeout=5) == rotated["access_token"]
            assert second.result(timeout=5) == rotated["access_token"]
    assert len(calls) == 1
    saved = grant(oauth)
    cipher = Fernet(oauth.key)
    assert cipher.decrypt(saved.encrypted_refresh_token).decode() == rotated_refresh
    assert (
        cipher.decrypt(saved.encrypted_access_token).decode() == rotated["access_token"]
    )
