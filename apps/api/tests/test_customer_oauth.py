import base64
import hashlib
import logging
from urllib.parse import parse_qs, urlsplit

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_catalog_workflow import database_url as catalog_database_url

from src import customer_oauth
from src.main import create_app
from src.models import CustomerAccount, CustomerSocialIdentity
from src.settings import Settings

database_url = catalog_database_url
ORIGIN = "https://shop.example.test"
PREFIX = "/api/customer/auth"
ATTEMPT_COOKIE = "__Host-elton-customer-oauth"


@pytest.fixture
def oauth(database_url):
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            customer_origin=ORIGIN,
            customer_auth_secret="only-for-local-tests-not-for-production",
            customer_yandex_client_id="test-yandex-app",
            customer_yandex_client_secret="test-secret",
            customer_vk_client_id="1234",
            stock_refresh_seconds=0,
        )
    )
    with TestClient(
        app, base_url=ORIGIN, headers={"Origin": ORIGIN}, follow_redirects=False
    ) as client:
        yield client


def start(oauth, provider, target="/account"):
    response = oauth.post(
        f"{PREFIX}/oauth/{provider}/start", json={"return_to": target}
    )
    assert response.status_code == 200, response.text
    cookie = response.headers["set-cookie"].lower()
    assert cookie.startswith(ATTEMPT_COOKIE.lower() + "=")
    assert all(value in cookie for value in ("samesite=lax", "httponly", "secure"))
    return urlsplit(response.json()["authorization_url"])


@pytest.mark.parametrize("provider", ["yandex", "vk"])
def test_oauth_registration_login_and_contact_verification(
    oauth, monkeypatch, provider
):
    calls = []
    real_client = httpx2.Client

    def exchange(request):
        calls.append(request.url.path)
        if request.url.path in {"/token", "/oauth2/auth"}:
            form = parse_qs(request.url.query.decode()) | parse_qs(
                request.content.decode()
            )
            assert form["code"] == ["test-authorization-code"]
            assert form["redirect_uri"] == [
                f"{ORIGIN}{PREFIX}/oauth/{provider}/callback"
            ]
            digest = hashlib.sha256(form["code_verifier"][0].encode()).digest()
            assert (
                base64.urlsafe_b64encode(digest).decode().rstrip("=")
                == authorization["code_challenge"][0]
            )
            if provider == "vk":
                assert request.content == b"code=test-authorization-code"
                assert form["device_id"] == ["test-device"]
                return httpx2.Response(
                    200,
                    json={
                        "access_token": "test-token",
                        "state": authorization["state"][0],
                        "user_id": 4321,
                    },
                )
            assert form["client_secret"] == ["test-secret"]
            return httpx2.Response(200, json={"access_token": "test-token"})
        if request.url.path == "/info":
            assert request.headers["authorization"] == "OAuth test-token"
            return httpx2.Response(
                200,
                json={
                    "id": "4321",
                    "client_id": "test-yandex-app",
                    "real_name": "Анна",
                    "default_phone": {"number": "+79000000101"},
                },
            )
        assert request.url.path == "/oauth2/user_info"
        assert request.content == b"access_token=test-token"
        return httpx2.Response(
            200,
            json={
                "user": {
                    "user_id": "4321",
                    "first_name": "Анна",
                    "phone": "+79000000101",
                    "email": "anna@example.test",
                }
            },
        )

    monkeypatch.setattr(
        customer_oauth.httpx2,
        "Client",
        lambda **kw: real_client(
            transport=httpx2.MockTransport(exchange),
            **kw,
        ),
    )
    availability = oauth.get(f"{PREFIX}/session").json()
    assert availability == {"customer": None, "oauth_providers": ["yandex", "vk"]}
    for target in ("/account", "/checkout"):
        url = start(oauth, provider, target)
        assert url.netloc == {"yandex": "oauth.yandex.ru", "vk": "id.vk.ru"}[provider]
        authorization = parse_qs(url.query)
        assert authorization["code_challenge_method"] == [
            "S256" if provider == "yandex" else "s256"
        ]
        response = oauth.get(
            f"{PREFIX}/oauth/{provider}/callback",
            params={
                "code": "test-authorization-code",
                "state": authorization["state"][0],
                "device_id": "test-device",
            },
        )
        assert response.status_code == 303
        assert response.headers["location"] == target
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["referrer-policy"] == "no-referrer"
        assert oauth.get(f"{PREFIX}/session").json()["customer"] == {
            "name": "Анна",
            "email": None,
            "phone": None,
            "contact_phone": None,
            "avatar_url": None,
            "delivery_address": None,
            "pickup_point": None,
        }
        assert oauth.post(f"{PREFIX}/logout").status_code == 204
    with oauth.app.state.sessions() as database:
        assert database.scalar(select(func.count()).select_from(CustomerAccount)) == 1
        identity = database.scalar(select(CustomerSocialIdentity))
        assert (identity.provider, identity.subject) == (provider, "4321")
    assert len(calls) == 4


def test_oauth_rejects_mismatched_origin_state_provider_and_replay(oauth, monkeypatch):
    calls = []

    def user(*_):
        calls.append(True)
        return "98765", "Покупатель"

    monkeypatch.setattr(customer_oauth, "_provider_user", user)
    assert (
        oauth.post(
            f"{PREFIX}/oauth/yandex/start",
            json={},
            headers={"Origin": "https://other.example.test"},
        ).status_code
        == 403
    )
    assert (
        oauth.post(
            f"{PREFIX}/oauth/yandex/start",
            json={"return_to": "https://other.example.test"},
        ).status_code
        == 422
    )
    state = parse_qs(start(oauth, "yandex").query)["state"][0]
    cookie = oauth.cookies.get(ATTEMPT_COOKIE)
    callback = f"{PREFIX}/oauth/yandex/callback"
    for path, params in (
        (callback, {"state": "incorrect", "code": "code"}),
        (
            f"{PREFIX}/oauth/vk/callback",
            {"state": state, "code": "code", "device_id": "device"},
        ),
    ):
        assert (
            oauth.get(path, params=params).headers["location"]
            == "/login?oauth_error=failed"
        )
    assert calls == []
    assert (
        oauth.get(callback, params={"state": state, "code": "code"}).headers["location"]
        == "/account"
    )
    assert (
        oauth.get(
            callback,
            params={"state": state, "code": "code"},
            headers={"Cookie": f"{ATTEMPT_COOKIE}={cookie}"},
        ).headers["location"]
        == "/login?oauth_error=failed"
    )
    assert calls == [True]


def test_oauth_callback_access_log_omits_query():
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        "",
        1,
        "%s %s %s %s %s",
        (
            "localhost",
            "GET",
            f"{PREFIX}/oauth/vk/callback?code=secret-code",
            "1.1",
            303,
        ),
        None,
    )
    assert customer_oauth.oauth_log_filter.filter(record)
    assert "secret-code" not in record.getMessage()
    request = logging.LogRecord(
        "httpx2",
        logging.INFO,
        "",
        1,
        "%s %s %s %s %s",
        (
            "POST",
            "https://id.vk.ru/oauth2/auth?code_verifier=secret-verifier",
            "1.1",
            200,
            "OK",
        ),
        None,
    )
    assert customer_oauth.oauth_log_filter.filter(request)
    assert "secret-verifier" not in request.getMessage()
