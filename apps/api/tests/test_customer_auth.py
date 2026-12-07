from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from test_catalog_workflow import APP_PATH
from test_catalog_workflow import database_url as catalog_database_url

from src import customer_auth, customer_delivery
from src.main import create_app
from src.models import CustomerAccount
from src.settings import Settings

database_url = catalog_database_url
ORIGIN = "https://shop.example.test"
PREFIX = "/api/customer/auth"
CHECKOUT = "/api/customer/checkout"
EMAIL = "customer@example.test"
PHONE = "+79000000101"
PASSWORD = "a local test password"
CUSTOMER = {"name": "Анна", "email": EMAIL, "phone": PHONE}
PROFILE = {
    **CUSTOMER,
    "contact_phone": PHONE,
    "avatar_url": None,
    "delivery_address": None,
    "pickup_point": None,
}


@pytest.fixture
def auth(database_url, monkeypatch):
    emails, texts = [], []
    clock = SimpleNamespace(now=datetime.now(UTC))

    def email_code(_settings, address, code):
        emails.append((address, code))

    def phone_code(_settings, number, code):
        texts.append((number, code))

    monkeypatch.setattr(customer_auth, "send_email_code", email_code)
    monkeypatch.setattr(customer_auth, "send_phone_code", phone_code)
    monkeypatch.setattr(customer_auth, "utc_now", lambda: clock.now)
    app = create_app(
        Settings(
            _env_file=None,
            database_url=database_url,
            customer_origin=ORIGIN,
            customer_auth_secret="local-test-secret-only-for-pytest-customer-auth",
            stock_refresh_seconds=0,
        )
    )
    with TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN}) as client:
        yield SimpleNamespace(client=client, emails=emails, texts=texts, clock=clock)


def post(auth, route, payload):
    return auth.client.post(PREFIX + route, json=payload)


def checkout(auth, route, payload):
    return auth.client.post(CHECKOUT + route, json=payload)


def start_email(auth, mode="register", **fields):
    form = {"mode": mode, "email": EMAIL, "password": PASSWORD}
    if mode == "register":
        form["name"] = CUSTOMER["name"]
    response = post(auth, "/email/start", {**form, **fields})
    assert response.status_code == 202, response.text
    result = response.json()
    assert result.keys() == {"challenge_id", "retry_after"}
    assert result["retry_after"] > 0
    return result


def verify_email(auth, challenge_id, code=None):
    return post(
        auth,
        "/email/verify",
        {
            "challenge_id": challenge_id,
            "code": auth.emails[-1][1] if code is None else code,
        },
    )


def session(auth):
    response = auth.client.get(PREFIX + "/session")
    assert response.status_code == 200
    assert "no-store" in response.headers["cache-control"].lower()
    result = response.json()
    assert result["oauth_providers"] == []
    return result["customer"]


def wrong_code(code):
    return "000000" if code != "000000" else "111111"


def seed_account(auth, *, email=EMAIL, phone=PHONE):
    with auth.client.app.state.sessions.begin() as session:
        session.add(
            CustomerAccount(
                id=uuid4(),
                email=email,
                phone=phone,
                name=CUSTOMER["name"],
                password_hash=customer_auth.passwords.hash(PASSWORD),
                created_at=auth.clock.now,
            )
        )


def assert_private_cookie(response, name):
    cookie = next(
        value
        for value in response.headers.get_list("set-cookie")
        if value.startswith(name + "=")
    )
    attributes = [attribute.strip().lower() for attribute in cookie.split(";")[1:]]
    for requirement in ("secure", "httponly", "samesite=strict", "path=/"):
        assert requirement in attributes
    assert all(not attribute.startswith("domain=") for attribute in attributes)


def test_registration_and_login_confirm_only_email_before_opening_account(auth):
    assert session(auth) is None
    premature = checkout(auth, "/phone/start", {"phone": PHONE})
    assert premature.status_code == 401
    email_ticket = start_email(auth, email="Customer@example.test")
    assert auth.emails[-1][0] == EMAIL
    email_id = email_ticket["challenge_id"]
    assert (
        verify_email(auth, email_id, wrong_code(auth.emails[-1][1])).status_code == 401
    )
    email_verified = verify_email(auth, email_id)
    assert email_verified.status_code == 200, email_verified.text
    assert email_verified.json() == {"phone_required": False}
    assert_private_cookie(email_verified, "__Host-elton-customer")
    assert session(auth) == {**PROFILE, "phone": None, "contact_phone": None}
    assert verify_email(auth, email_id).status_code == 401
    assert not auth.texts
    assert auth.client.get("/api/admin/auth/session").status_code == 401
    logout = post(auth, "/logout", None)
    assert logout.status_code == 204
    assert session(auth) is None

    auth.clock.now += timedelta(seconds=email_ticket["retry_after"] + 1)
    login_ticket = start_email(auth, mode="login")
    assert session(auth) is None
    login_verified = verify_email(auth, login_ticket["challenge_id"])
    assert login_verified.status_code == 200, login_verified.text
    assert login_verified.json() == {"phone_required": False}
    assert_private_cookie(login_verified, "__Host-elton-customer")
    assert not auth.texts
    assert session(auth) == {**PROFILE, "phone": None, "contact_phone": None}


def test_checkout_saves_only_sms_verified_phone_and_reuses_confirmed_phone(auth):
    signup = start_email(auth)
    assert verify_email(auth, signup["challenge_id"]).status_code == 200
    pending = checkout(auth, "/phone/start", {"phone": "+7 (900) 000-01-01"})
    assert pending.status_code == 202, pending.text
    assert len(auth.texts) == 1
    assert auth.texts[-1][0] == PHONE
    assert session(auth) == {**PROFILE, "phone": None, "contact_phone": None}
    challenge_id = pending.json()["challenge_id"]
    invalid = {"challenge_id": challenge_id, "code": wrong_code(auth.texts[-1][1])}
    assert checkout(auth, "/phone/verify", invalid).status_code == 401
    assert session(auth) == {**PROFILE, "phone": None, "contact_phone": None}
    valid = {"challenge_id": challenge_id, "code": auth.texts[-1][1]}
    response = checkout(auth, "/phone/verify", valid)
    assert response.status_code == 200, response.text
    assert response.json() == {"customer": PROFILE}
    assert session(auth) == PROFILE
    assert checkout(auth, "/phone/verify", valid).status_code == 401

    auth.clock.now += timedelta(seconds=pending.json()["retry_after"] + 1)
    identical = checkout(auth, "/phone/start", {"phone": "+7 (900) 000-01-01"})
    assert identical.status_code == 409
    assert len(auth.texts) == 1
    changed = "+79000000104"
    second = checkout(auth, "/phone/start", {"phone": changed})
    assert second.status_code == 202, second.text
    assert session(auth) == PROFILE
    assert auth.texts[-1][0] == changed
    valid = {"challenge_id": second.json()["challenge_id"], "code": auth.texts[-1][1]}
    assert checkout(auth, "/phone/verify", valid).json() == {
        "customer": {**PROFILE, "phone": changed, "contact_phone": changed}
    }


def test_checkout_code_cannot_be_confirmed_after_logout_and_sign_in(auth):
    seed_account(auth, phone=None)
    login = start_email(auth, mode="login")
    assert verify_email(auth, login["challenge_id"]).status_code == 200
    pending = checkout(auth, "/phone/start", {"phone": PHONE})
    assert pending.status_code == 202, pending.text
    confirmation = {
        "challenge_id": pending.json()["challenge_id"],
        "code": auth.texts[-1][1],
    }
    assert post(auth, "/logout", None).status_code == 204
    assert checkout(auth, "/phone/verify", confirmation).status_code == 401

    auth.clock.now += timedelta(seconds=login["retry_after"] + 1)
    login = start_email(auth, mode="login")
    assert verify_email(auth, login["challenge_id"]).status_code == 200
    assert checkout(auth, "/phone/verify", confirmation).status_code == 401
    assert session(auth) == {**PROFILE, "phone": None, "contact_phone": None}


def test_email_resend_cooldown_and_expiration(auth):
    ticket = start_email(auth)
    repeated = post(
        auth,
        "/email/start",
        {
            "mode": "register",
            "name": CUSTOMER["name"],
            "email": EMAIL,
            "password": PASSWORD,
        },
    )
    assert repeated.status_code == 429
    assert int(repeated.headers["Retry-After"]) > 0
    assert len(auth.emails) == 1
    auth.clock.now += timedelta(hours=1)
    assert verify_email(auth, ticket["challenge_id"]).status_code == 401
    assert session(auth) is None


def test_email_attempt_limit_invalidates_the_challenge(auth):
    ticket = start_email(auth)
    challenge_id = ticket["challenge_id"]
    sent_code = auth.emails[-1][1]
    for _ in range(5):
        assert verify_email(auth, challenge_id, wrong_code(sent_code)).status_code in (
            401,
            429,
        )
    assert verify_email(auth, challenge_id, sent_code).status_code in (401, 429)
    assert session(auth) is None


def test_mutations_require_the_configured_origin(auth):
    payload = {
        "mode": "register",
        "name": CUSTOMER["name"],
        "email": EMAIL,
        "password": PASSWORD,
    }
    response = auth.client.post(
        PREFIX + "/email/start",
        json=payload,
        headers={"Origin": "https://other.example.test"},
    )
    assert response.status_code == 403
    rejected_checkout = auth.client.post(
        CHECKOUT + "/phone/start",
        json={"phone": PHONE},
        headers={"Origin": "https://other.example.test"},
    )
    assert rejected_checkout.status_code == 403
    assert not auth.emails
    assert not auth.texts


def test_invalid_requests_do_not_echo_passwords_or_codes(auth):
    invalid_password = "short!9"
    response = post(
        auth,
        "/email/start",
        {
            "mode": "register",
            "name": CUSTOMER["name"],
            "email": EMAIL,
            "password": invalid_password,
        },
    )
    assert response.status_code == 422
    assert invalid_password not in response.text

    invalid_code = "bad9a1"
    response = post(
        auth,
        "/email/verify",
        {
            "challenge_id": "a" * 43,
            "code": invalid_code,
        },
    )
    assert response.status_code == 422
    assert invalid_code not in response.text
    assert not auth.emails


def test_wrong_login_credentials_do_not_send_codes(auth):
    response = post(
        auth,
        "/email/start",
        {
            "mode": "login",
            "email": EMAIL,
            "password": PASSWORD,
        },
    )
    assert response.status_code == 401
    assert not auth.emails
    assert session(auth) is None


def test_registration_cooldown_does_not_block_sign_in(auth):
    seed_account(auth)
    start_email(auth)
    login_ticket = start_email(auth, mode="login")
    assert len(auth.emails) == 2
    verified = verify_email(auth, login_ticket["challenge_id"])
    assert verified.status_code == 200
    assert verified.json() == {"phone_required": False}
    assert session(auth) == PROFILE


def test_already_verified_phone_cannot_be_attached_to_a_second_account(auth):
    seed_account(auth, email="established@example.test")
    email_ticket = start_email(auth)
    assert verify_email(auth, email_ticket["challenge_id"]).status_code == 200

    phone_start = checkout(auth, "/phone/start", {"phone": PHONE})
    assert phone_start.status_code == 202
    denied = checkout(
        auth,
        "/phone/verify",
        {
            "challenge_id": phone_start.json()["challenge_id"],
            "code": auth.texts[-1][1],
        },
    )
    assert denied.status_code == 409
    assert session(auth) == {**PROFILE, "phone": None, "contact_phone": None}

    auth.clock.now += timedelta(seconds=phone_start.json()["retry_after"] + 1)
    other_phone = "+79000000103"
    second_phone = checkout(auth, "/phone/start", {"phone": other_phone})
    assert second_phone.status_code == 202
    verified = checkout(
        auth,
        "/phone/verify",
        {
            "challenge_id": second_phone.json()["challenge_id"],
            "code": auth.texts[-1][1],
        },
    )
    assert verified.status_code == 200
    assert session(auth) == {**PROFILE, "phone": other_phone, "contact_phone": other_phone}


def test_migration_preserves_existing_customers_and_their_confirmed_phone(database_url):
    engine = create_engine(database_url, hide_parameters=True)
    config = Config(str(APP_PATH / "alembic.ini"))
    config.set_main_option("script_location", str(APP_PATH / "migration"))
    try:
        with engine.begin() as connection:
            config.attributes["connection"] = connection
            command.downgrade(config, "0010_customer_auth")
            account_id = uuid4()
            connection.execute(
                text("""
                    INSERT INTO customer_accounts (id, name, email, phone, password_hash, created_at)
                    VALUES (:id, :name, :email, :phone, :password_hash, now())
                """),
                {
                    "id": account_id,
                    **CUSTOMER,
                    "password_hash": customer_auth.passwords.hash(PASSWORD),
                },
            )
            command.upgrade(config, "head")
            account = (
                connection.execute(
                    text(
                        "SELECT name, email, phone FROM customer_accounts WHERE id = :id"
                    ),
                    {"id": account_id},
                )
                .mappings()
                .one()
            )
            assert dict(account) == CUSTOMER
    finally:
        engine.dispose()


def test_email_delivery_uses_netangels_and_the_store_sender(monkeypatch):
    class Relay:
        def __init__(self, host, port, *, timeout):
            assert (host, port) == ("skvmrelay.netangels.ru", 25)
            assert timeout > 0

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def send_message(self, message):
            assert message["From"].addresses[0].addr_spec == "login@elton-decor.ru"
            assert message["To"].addresses[0].addr_spec == EMAIL
            assert "082931" in message.get_content()
            sent.append(message)

    sent = []
    monkeypatch.setattr(customer_delivery.smtplib, "SMTP", Relay)
    customer_delivery.send_email_code(Settings(_env_file=None), EMAIL, "082931")
    assert len(sent) == 1


def test_email_delivery_authenticates_to_netangels_over_tls(monkeypatch, tmp_path):
    password_file = tmp_path / "smtp-password"
    password_file.write_text("local test secret", encoding="utf-8")
    events = []

    class SubmissionServer:
        def __init__(self, host, port, *, timeout):
            assert (host, port) == ("mail.netangels.ru", 587)
            assert timeout > 0

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def starttls(self, *, context):
            assert context.check_hostname
            events.append("tls")

        def login(self, username, password):
            assert username == "login@elton-decor.ru"
            assert password == "local test secret"
            events.append("login")

        def send_message(self, message):
            assert message["From"].addresses[0].addr_spec == "login@elton-decor.ru"
            assert message["To"].addresses[0].addr_spec == "buyer@example.org"
            events.append("send")

    monkeypatch.setattr(customer_delivery.smtplib, "SMTP", SubmissionServer)
    settings = Settings(
        _env_file=None,
        customer_email_relay="mail.netangels.ru",
        customer_email_port=587,
        customer_email_starttls=True,
        customer_email_password_file=password_file,
    )
    customer_delivery.send_email_code(settings, "buyer@example.org", "082931")
    assert events == ["tls", "login", "send"]


@pytest.mark.parametrize(
    "relay,starttls", [("mail.netangels.ru", False), ("other.example.org", True)]
)
def test_email_never_sends_credentials_over_plaintext_or_to_another_relay(
    monkeypatch,
    relay,
    starttls,
):
    def deny_connection(*_, **__):
        pytest.fail("SMTP must not be contacted with these settings")

    monkeypatch.setattr(customer_delivery.smtplib, "SMTP", deny_connection)
    settings = Settings(
        _env_file=None,
        customer_email_relay=relay,
        customer_email_starttls=starttls,
        customer_email_password="local test secret",
    )
    with pytest.raises(customer_delivery.CodeDeliveryUnavailable):
        customer_delivery.send_email_code(settings, EMAIL, "082931")


@pytest.mark.parametrize("status,error", [(0, 0), (-2, 212)])
def test_sms_delivery_requires_provider_acceptance(monkeypatch, status, error):
    class SmsGateway:
        def __init__(self, **options):
            assert options["timeout"] > 0
            assert options["follow_redirects"] is False

        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def post(self, url, *, json):
            assert url == "https://smspilot.ru/api2.php"
            assert json["apikey"] == "local-sms-test-key"
            assert json["ttl"] == 5
            assert json["send"] == [
                {"to": PHONE[1:], "text": "Код подтверждения: 709133"}
            ]
            body = {
                "send": [
                    {
                        "to": PHONE[1:],
                        "status": status,
                        "error": error,
                        "server_id": "10005",
                    }
                ]
            }
            return SimpleNamespace(raise_for_status=lambda: None, json=lambda: body)

    monkeypatch.setattr(customer_delivery.httpx2, "Client", SmsGateway)
    settings = Settings(_env_file=None, customer_smspilot_api_key="local-sms-test-key")
    if status < 0:
        with pytest.raises(customer_delivery.CodeDeliveryUnavailable):
            customer_delivery.send_phone_code(settings, PHONE, "709133")
    else:
        customer_delivery.send_phone_code(settings, PHONE, "709133")
