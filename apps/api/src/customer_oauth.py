import base64
import binascii
import hashlib
import hmac
import logging
import re
import secrets
from typing import Literal
from unicodedata import category
from urllib.parse import urlencode
from uuid import uuid4

import httpx2
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import Field, ValidationError
from sqlalchemy import select, text

from .customer_auth import (
    PENDING_COOKIE,
    PREFIX,
    SESSION_AGE,
    SESSION_COOKIE,
    TOKEN_PATTERN,
    AuthInput,
    AuthRoute,
    _check_origin,
    _clear_cookie,
    _hmac,
    _ip,
    _issue_session,
    _origin,
    _rate,
    _secret,
    _set_cookie,
    utc_now,
)
from .customer_oauth_settings import (
    OAuthProvider,
    clear_oauth_cookie,
    enabled_providers,
    oauth_cookie_name,
)
from .models import CustomerAccount, CustomerSocialIdentity
from .settings import Settings

OAUTH_PREFIX = PREFIX + "/oauth"
ATTEMPT_AGE = 600
ReturnPath = Literal["/account", "/checkout"]
PROVIDER_ORIGINS = {"yandex": "https://oauth.yandex.ru", "vk": "https://id.vk.ru"}
router = APIRouter(prefix=OAUTH_PREFIX, route_class=AuthRoute)


class OAuthLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if not isinstance(args, tuple) or len(args) != 5:
            return True
        if record.name == "uvicorn.access":
            path = args[2]
            if isinstance(path, str) and path.startswith(OAUTH_PREFIX + "/"):
                record.args = (*args[:2], path.partition("?")[0], *args[3:])
        elif record.name == "httpx2":
            url = str(args[1]).partition("?")[0]
            if url == PROVIDER_ORIGINS["vk"] + "/oauth2/auth":
                record.args = (args[0], url, *args[2:])
        return True


oauth_log_filter = OAuthLogFilter()


class OAuthStart(AuthInput):
    return_to: ReturnPath = "/account"


class OAuthStarted(AuthInput):
    authorization_url: str


class OAuthAttempt(OAuthStart):
    provider: OAuthProvider
    state: str = Field(pattern=TOKEN_PATTERN)
    verifier: str = Field(pattern=TOKEN_PATTERN, repr=False)
    expires_at: int


class ProviderError(Exception):
    pass


def _client_id(provider: OAuthProvider, settings: Settings) -> str:
    return (
        settings.customer_yandex_client_id
        if provider == "yandex"
        else settings.customer_vk_client_id
    )


def _redirect_uri(origin: str, provider: OAuthProvider) -> str:
    return f"{origin}{OAUTH_PREFIX}/{provider}/callback"


def _seal_attempt(attempt: OAuthAttempt, key: bytes) -> str:
    data = base64.urlsafe_b64encode(attempt.model_dump_json().encode()).decode()
    return f"{data}.{_hmac(key, 'oauth-attempt', data)}"


def _open_attempt(request: Request, key: bytes, secure: bool) -> OAuthAttempt | None:
    value = request.cookies.get(oauth_cookie_name(secure), "")
    if len(value) > 1024:
        return None
    data, _, signature = value.partition(".")
    if not re.fullmatch(r"[0-9a-f]{64}", signature) or not hmac.compare_digest(
        signature, _hmac(key, "oauth-attempt", data)
    ):
        return None
    try:
        attempt = OAuthAttempt.model_validate_json(base64.urlsafe_b64decode(data))
    except (binascii.Error, ValueError, ValidationError):
        return None
    return attempt if attempt.expires_at > utc_now().timestamp() else None


def _redirect(path: str) -> RedirectResponse:
    return RedirectResponse(
        path, status_code=303, headers={"Referrer-Policy": "no-referrer"}
    )


def _login_error(
    error: Literal["failed", "unavailable"], return_to: ReturnPath = "/account"
) -> RedirectResponse:
    suffix = "&next=checkout" if return_to == "/checkout" else ""
    return _redirect(f"/login?oauth_error={error}{suffix}")


def _json_object(response: httpx2.Response) -> dict:
    response.raise_for_status()
    value = response.json()
    if not isinstance(value, dict):
        raise ProviderError
    return value


def _subject(value: object) -> str:
    if isinstance(value, int) and not isinstance(value, bool):
        value = str(value)
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,62}", value):
        raise ProviderError
    return value


def _display_name(*values: object) -> str:
    combined = " ".join(value for value in values if isinstance(value, str))
    name = "".join(char for char in combined if not category(char).startswith("C"))
    return name.strip()[:100] or "Покупатель"


def _provider_user(
    attempt: OAuthAttempt, settings: Settings, origin: str, code: str, device_id: str
) -> tuple[str, str]:
    provider = attempt.provider
    base = PROVIDER_ORIGINS[provider]
    client_id = _client_id(provider, settings)
    form = {
        "grant_type": "authorization_code",
        "client_id": client_id,
        "code_verifier": attempt.verifier,
        "redirect_uri": _redirect_uri(origin, provider),
    }
    with httpx2.Client(timeout=5.0, follow_redirects=False) as client:
        if provider == "yandex":
            form["code"] = code
            form["client_secret"] = (
                settings.customer_yandex_client_secret.get_secret_value()
            )
            token = _json_object(client.post(f"{base}/token", data=form))
        else:
            form.update(state=attempt.state, device_id=device_id)
            token = _json_object(
                client.post(f"{base}/oauth2/auth", params=form, data={"code": code})
            )
            if token.get("state") != attempt.state:
                raise ProviderError
        access_token = token.get("access_token")
        if not isinstance(access_token, str) or not re.fullmatch(
            r"[!-~]{1,4096}", access_token
        ):
            raise ProviderError
        if provider == "yandex":
            profile = _json_object(
                client.get(
                    "https://login.yandex.ru/info",
                    params={"format": "json"},
                    headers={"Authorization": f"OAuth {access_token}"},
                )
            )
            if profile.get("client_id") != client_id:
                raise ProviderError
            return _subject(profile.get("id")), _display_name(profile.get("real_name"))
        profile = _json_object(
            client.post(
                f"{base}/oauth2/user_info",
                params={"client_id": client_id},
                data={"access_token": access_token},
            )
        ).get("user")
        if not isinstance(profile, dict):
            raise ProviderError
        subject = _subject(profile.get("user_id"))
        if subject != _subject(token.get("user_id")):
            raise ProviderError
        return subject, _display_name(
            profile.get("first_name"), profile.get("last_name")
        )


@router.post("/{provider}/start")
def start_oauth(
    provider: OAuthProvider,
    data: OAuthStart,
    request: Request,
    response: Response,
) -> OAuthStarted:
    settings = request.app.state.settings
    secure = _check_origin(request, settings)
    origin, _ = _origin(settings)
    key = _secret(settings)
    if provider not in enabled_providers(settings):
        raise HTTPException(503, "Этот способ входа пока не настроен")
    now = utc_now()
    with request.app.state.sessions.begin() as session:
        _rate(
            session,
            key,
            now,
            ("oauth-start:global", 300, 60),
            (f"oauth-start:ip:{_ip(request, settings)}", 20, 600),
        )
    attempt = OAuthAttempt(
        provider=provider,
        return_to=data.return_to,
        state=secrets.token_urlsafe(32),
        verifier=secrets.token_urlsafe(32),
        expires_at=int(now.timestamp()) + ATTEMPT_AGE,
    )
    digest = hashlib.sha256(attempt.verifier.encode()).digest()
    challenge = base64.urlsafe_b64encode(digest).decode().rstrip("=")
    params = {
        "client_id": _client_id(provider, settings),
        "response_type": "code",
        "redirect_uri": _redirect_uri(origin, provider),
        "state": attempt.state,
        "code_challenge": challenge,
        "code_challenge_method": "S256" if provider == "yandex" else "s256",
    }
    if provider == "yandex":
        params["scope"] = "login:info"
    response.set_cookie(
        oauth_cookie_name(secure),
        _seal_attempt(attempt, key),
        max_age=ATTEMPT_AGE,
        secure=secure,
        httponly=True,
        samesite="lax",
        path="/",
    )
    return OAuthStarted(
        authorization_url=f"{PROVIDER_ORIGINS[provider]}/authorize?{urlencode(params)}"
    )


@router.get("/{provider}/callback", status_code=303, response_class=RedirectResponse)
def oauth_callback(
    provider: OAuthProvider,
    request: Request,
    state: str = "",
    code: str = "",
    device_id: str = "",
    error: str | None = None,
) -> RedirectResponse:
    settings = request.app.state.settings
    origin, secure = _origin(settings)
    key = _secret(settings)
    attempt = _open_attempt(request, key, secure)
    if (
        not attempt
        or attempt.provider != provider
        or len(request.query_params.getlist("state")) != 1
        or not re.fullmatch(TOKEN_PATTERN, state)
        or not hmac.compare_digest(state, attempt.state)
    ):
        return _login_error("failed")
    response = _login_error("failed", attempt.return_to)
    clear_oauth_cookie(response, secure)
    if provider not in enabled_providers(settings):
        response = _login_error("unavailable", attempt.return_to)
        clear_oauth_cookie(response, secure)
        return response
    if (
        not 0 < len(code) <= 2048
        or len(device_id) > 256
        or (provider == "vk" and not device_id)
        or error is not None
        or any(
            len(request.query_params.getlist(key)) > 1 for key in ("code", "device_id")
        )
    ):
        return response
    sessions = request.app.state.sessions
    try:
        with sessions.begin() as session:
            _rate(session, key, utc_now(), (f"oauth-attempt:{state}", 1, ATTEMPT_AGE))
    except HTTPException as failure:
        if failure.status_code != 429:
            raise
        return response
    try:
        subject, name = _provider_user(attempt, settings, origin, code, device_id)
    except (httpx2.HTTPError, ValueError, ProviderError):
        return response
    now = utc_now()
    # Serialize account creation for one external identity. Contact fields from these
    # profile APIs carry no documented proof that the shop can use to confirm them.
    lock = int.from_bytes(
        hashlib.sha256(f"oauth:{provider}:{subject}".encode()).digest()[:8],
        byteorder="big",
        signed=True,
    )
    with sessions.begin() as session:
        session.execute(text("SELECT pg_advisory_xact_lock(:lock)"), {"lock": lock})
        account = session.scalar(
            select(CustomerAccount)
            .join(CustomerSocialIdentity)
            .where(
                CustomerSocialIdentity.provider == provider,
                CustomerSocialIdentity.subject == subject,
            )
        )
        if account is None:
            account = CustomerAccount(id=uuid4(), name=name, created_at=now)
            session.add(account)
            session.flush()
            session.add(
                CustomerSocialIdentity(
                    provider=provider, subject=subject, account_id=account.id
                )
            )
        token = _issue_session(session, request, secure, account, now)
    response = _redirect(attempt.return_to)
    clear_oauth_cookie(response, secure)
    _clear_cookie(response, PENDING_COOKIE, secure)
    _set_cookie(response, SESSION_COOKIE, secure, token, SESSION_AGE)
    return response
