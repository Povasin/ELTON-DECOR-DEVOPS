import base64
import binascii
import json
import logging
import re
import secrets
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx2
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from .models import OzonDeliveryGrant
from .settings import Settings

CALLBACK_PATH = "/api/ozon/delivery/oauth/callback"
AUTHORIZATION_URL = "https://seller.ozon.ru/app/appstore/oauth/authorize"
TOKEN_URL = "https://xapi.ozon.ru/oauth/token"
SCOPE = "seller-api.ozon-logistics"
STATE_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
CALLBACK_HEADERS = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
GRANT_ID = 1
router = APIRouter()
logger = logging.getLogger(__name__)


class OzonDeliveryOAuthNotConfigured(Exception):
    pass


class OzonDeliveryOAuthUnavailable(Exception):
    pass


class InvalidAuthorizationState(Exception):
    pass


class InvalidGrantPermissions(Exception):
    pass


class CallbackQueryLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if not isinstance(args, tuple) or len(args) != 5:
            return True
        if record.name == "uvicorn.access":
            target = args[2]
            if isinstance(target, str) and target.partition("?")[0] == CALLBACK_PATH:
                record.args = (*args[:2], CALLBACK_PATH, *args[3:])
        elif record.name == "httpx2":
            url = str(args[1]).partition("?")[0]
            if url.endswith(CALLBACK_PATH):
                record.args = (args[0], url, *args[2:])
        return True


callback_query_log_filter = CallbackQueryLogFilter()


def utc_now() -> datetime:
    return datetime.now(UTC)


class OzonDeliveryOAuth:
    def __init__(self, settings: Settings, sessions: sessionmaker[Session]):
        self._sessions = sessions
        self._client_id = settings.ozon_delivery_oauth_client_id.strip()
        self._client_secret = (
            settings.ozon_delivery_oauth_client_secret.get_secret_value()
        )
        self._redirect_uri = settings.ozon_delivery_oauth_redirect_uri
        self._seller_id = settings.ozon_client_id.get_secret_value()
        self._http = httpx2.Client(follow_redirects=False, trust_env=False, timeout=8)
        self._cipher = None
        self._redirect_host = ""
        key = settings.ozon_delivery_oauth_encryption_key.get_secret_value()
        try:
            redirect = urlsplit(self._redirect_uri)
            origin = urlsplit(settings.customer_origin)
            if (
                redirect.scheme == origin.scheme == "https"
                and redirect.hostname
                and redirect.netloc == origin.netloc
                and not redirect.username
                and redirect.path == CALLBACK_PATH
                and not redirect.query
                and not redirect.fragment
                and self._redirect_uri == f"https://{redirect.netloc}{CALLBACK_PATH}"
                and key
            ):
                self._cipher = Fernet(key.encode("ascii"))
                self._redirect_host = redirect.netloc
        except ValueError:
            pass

    @property
    def configured(self) -> bool:
        return (
            0 < len(self._client_id) <= 200
            and bool(self._client_secret)
            and re.fullmatch(r"[1-9][0-9]{0,18}", self._seller_id) is not None
            and self._cipher is not None
        )

    def _require_configuration(self) -> Fernet:
        if not self.configured or self._cipher is None:
            raise OzonDeliveryOAuthNotConfigured
        return self._cipher

    def close(self) -> None:
        self._http.close()

    def start(self) -> str:
        self._require_configuration()
        state = secrets.token_urlsafe(32)
        pending = {
            "state_digest": sha256(state.encode("ascii")).hexdigest(),
            "state_expires_at": utc_now() + timedelta(minutes=15),
            "state_consumed_at": None,
        }
        with self._sessions.begin() as session:
            session.execute(
                insert(OzonDeliveryGrant)
                .values(id=GRANT_ID, **pending)
                .on_conflict_do_update(
                    index_elements=[OzonDeliveryGrant.id], set_=pending
                )
            )
        return (
            AUTHORIZATION_URL
            + "?"
            + urlencode(
                {
                    "response_type": "code",
                    "access_type": "offline",
                    "prompt": "select_company",
                    "client_id": self._client_id,
                    "redirect_uri": self._redirect_uri,
                    "scope": SCOPE,
                    "state": state,
                }
            )
        )

    def _belongs_to_application(self, grant: OzonDeliveryGrant) -> bool:
        return (
            grant.oauth_client_id == self._client_id
            and grant.seller_id == self._seller_id
        )

    def connected(self) -> bool:
        if not self.configured:
            return False
        with self._sessions() as session:
            grant = session.get(OzonDeliveryGrant, GRANT_ID)
            if grant is None or not self._belongs_to_application(grant):
                return False
            try:
                return bool(
                    grant.encrypted_refresh_token
                    and self._require_configuration().decrypt(
                        grant.encrypted_refresh_token
                    )
                )
            except InvalidToken:
                return False

    def _consume_state(self, digest: str) -> None:
        with self._sessions.begin() as session:
            grant = session.get(OzonDeliveryGrant, GRANT_ID, with_for_update=True)
            now = utc_now()
            if (
                grant is None
                or not grant.state_digest
                or not secrets.compare_digest(grant.state_digest, digest)
                or not grant.state_expires_at
                or grant.state_expires_at <= now
                or grant.state_consumed_at is not None
            ):
                raise InvalidAuthorizationState
            grant.state_consumed_at = now

    def finish(
        self, host: str, state: str, code: str | None, *, cancelled: bool
    ) -> None:
        cipher = self._require_configuration()
        if host != self._redirect_host or not STATE_PATTERN.fullmatch(state):
            raise InvalidAuthorizationState
        digest = sha256(state.encode("ascii")).hexdigest()
        self._consume_state(digest)
        if cancelled or not code:
            raise InvalidAuthorizationState
        data = self._token_request(
            {
                "grant_type": "authorization_code",
                "redirect_uri": self._redirect_uri,
                "code": code,
            }
        )
        access, refresh, expiry = self._validated_tokens(data)
        with self._sessions.begin() as session:
            grant = session.get(OzonDeliveryGrant, GRANT_ID, with_for_update=True)
            if grant is None or grant.state_digest != digest:
                raise InvalidAuthorizationState
            grant.oauth_client_id = self._client_id
            grant.seller_id = self._seller_id
            grant.encrypted_access_token = cipher.encrypt(access.encode("ascii"))
            grant.encrypted_refresh_token = cipher.encrypt(refresh.encode("utf-8"))
            grant.access_expires_at = expiry
            grant.refresh_retry_at = None

    def _token_request(self, data: dict[str, str]) -> dict:
        try:
            response = self._http.post(
                TOKEN_URL,
                data={
                    "client_id": self._client_id,
                    "client_secret": self._client_secret,
                    **data,
                },
            )
            response.raise_for_status()
        except httpx2.HTTPStatusError as failure:
            logger.warning(
                "Ozon Delivery OAuth token endpoint returned HTTP %s",
                failure.response.status_code,
            )
            raise OzonDeliveryOAuthUnavailable from None
        except httpx2.HTTPError as failure:
            logger.warning(
                "Ozon Delivery OAuth transport failed (%s)", type(failure).__name__
            )
            raise OzonDeliveryOAuthUnavailable from None
        try:
            body = response.json()
        except ValueError:
            try:
                # Ozon also returns key/value pairs for a successful token exchange.
                fields = parse_qs(
                    response.text,
                    keep_blank_values=True,
                    strict_parsing=True,
                    max_num_fields=16,
                )
            except ValueError:
                logger.warning(
                    "Ozon Delivery OAuth token response could not be decoded"
                )
                raise OzonDeliveryOAuthUnavailable from None
            if not fields or any(len(values) != 1 for values in fields.values()):
                raise OzonDeliveryOAuthUnavailable
            body = {key: values[0] for key, values in fields.items()}
        if not isinstance(body, dict):
            raise OzonDeliveryOAuthUnavailable
        return body

    def _validated_tokens(self, data: dict) -> tuple[str, str, datetime]:
        access = data.get("access_token")
        refresh = data.get("refresh_token")
        token_type = data.get("token_type")
        if (
            not isinstance(access, str)
            or not re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", access, re.ASCII)
            or not isinstance(refresh, str)
            or not refresh
            or not isinstance(token_type, str)
            or token_type.lower() != "bearer"
        ):
            logger.warning(
                "Ozon Delivery OAuth token response is missing credentials or token type"
            )
            raise OzonDeliveryOAuthUnavailable
        # Ozon returned this JWT directly over HTTPS from the fixed token endpoint.
        payload = access.split(".")[1]
        try:
            claims = json.loads(
                base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
            )
        except (ValueError, binascii.Error):
            raise OzonDeliveryOAuthUnavailable from None
        if not isinstance(claims, dict) or type(claims.get("exp")) is not int:
            raise OzonDeliveryOAuthUnavailable
        scopes = claims.get("scope")
        if (
            claims.get("sub") != self._seller_id
            or claims.get("aud") != self._client_id
            or scopes != [SCOPE]
        ):
            raise InvalidGrantPermissions
        now = utc_now().timestamp()
        max_lifetime = 86_400
        expires_at = min(claims["exp"], now + max_lifetime)
        if "expires_in" in data:
            expires_in = data["expires_in"]
            if isinstance(expires_in, str) and re.fullmatch(r"[0-9]{1,12}", expires_in):
                expires_in = int(expires_in)
            if type(expires_in) is not int or expires_in <= 0:
                raise OzonDeliveryOAuthUnavailable
            # Seller OAuth can return an absolute Unix timestamp under expires_in.
            reported_expiry = (
                now + expires_in if expires_in <= max_lifetime else expires_in
            )
            expires_at = min(expires_at, reported_expiry)
        if expires_at <= now:
            raise OzonDeliveryOAuthUnavailable
        return access, refresh, datetime.fromtimestamp(expires_at, UTC)

    def access_token(self, rejected_token: str | None = None) -> str:
        cipher = self._require_configuration()
        try:
            with self._sessions() as session:
                grant = session.get(OzonDeliveryGrant, GRANT_ID)
                token = self._usable_access_token(grant, cipher, rejected_token)
            if token is not None:
                return token
            return self._refresh(cipher, rejected_token)
        except (InvalidToken, InvalidGrantPermissions, SQLAlchemyError):
            raise OzonDeliveryOAuthUnavailable from None

    def _usable_access_token(
        self,
        grant: OzonDeliveryGrant | None,
        cipher: Fernet,
        rejected_token: str | None,
    ) -> str | None:
        if grant is None or not self._belongs_to_application(grant):
            raise OzonDeliveryOAuthUnavailable
        if (
            grant.encrypted_access_token
            and grant.access_expires_at
            and grant.access_expires_at > utc_now() + timedelta(seconds=30)
        ):
            token = cipher.decrypt(grant.encrypted_access_token).decode("ascii")
            if token != rejected_token:
                return token
        return None

    def _refresh(self, cipher: Fernet, rejected_token: str | None) -> str:
        with self._sessions.begin() as session:
            grant = session.get(OzonDeliveryGrant, GRANT_ID, with_for_update=True)
            token = self._usable_access_token(grant, cipher, rejected_token)
            if token is not None:
                return token
            if (
                grant is None
                or not grant.encrypted_refresh_token
                or (grant.refresh_retry_at and grant.refresh_retry_at > utc_now())
            ):
                raise OzonDeliveryOAuthUnavailable
            refresh = cipher.decrypt(grant.encrypted_refresh_token).decode("utf-8")
            try:
                data = self._token_request(
                    {"grant_type": "refresh_token", "refresh_token": refresh}
                )
                access, new_refresh, expiry = self._validated_tokens(data)
            except (OzonDeliveryOAuthUnavailable, InvalidGrantPermissions):
                grant.refresh_retry_at = utc_now() + timedelta(seconds=30)
            else:
                grant.encrypted_access_token = cipher.encrypt(access.encode("ascii"))
                grant.encrypted_refresh_token = cipher.encrypt(
                    new_refresh.encode("utf-8")
                )
                grant.access_expires_at = expiry
                grant.refresh_retry_at = None
                return access
        raise OzonDeliveryOAuthUnavailable


@router.get(
    CALLBACK_PATH,
    operation_id="completeOzonDeliveryOAuth",
    status_code=303,
    response_class=RedirectResponse,
    openapi_extra={
        "parameters": [
            {
                "name": "state",
                "in": "query",
                "required": True,
                "schema": {"type": "string", "pattern": "^[A-Za-z0-9_-]{43}$"},
            },
            {
                "name": "code",
                "in": "query",
                "schema": {"type": "string", "minLength": 1, "maxLength": 2048},
            },
            {
                "name": "error",
                "in": "query",
                "schema": {"type": "string", "minLength": 1, "maxLength": 128},
            },
        ]
    },
    responses={
        303: {
            "description": "Authorization complete",
            "headers": {
                "Location": {"schema": {"type": "string", "const": "/catalog"}},
                "Cache-Control": {"schema": {"type": "string", "const": "no-store"}},
                "Referrer-Policy": {
                    "schema": {"type": "string", "const": "no-referrer"}
                },
            },
        },
        400: {"description": "Invalid or cancelled authorization"},
        403: {"description": "Unexpected seller, application or permissions"},
        503: {"description": "Ozon Delivery OAuth unavailable"},
    },
)
def delivery_oauth_callback(request: Request) -> Response:
    service: OzonDeliveryOAuth = request.app.state.ozon_delivery_oauth
    query = request.query_params
    state, code, error = query.get("state", ""), query.get("code"), query.get("error")
    try:
        if any(len(query.getlist(name)) > 1 for name in ("state", "code", "error")):
            raise InvalidAuthorizationState
        if (code is not None and not 1 <= len(code) <= 2048) or (
            error is not None and not 1 <= len(error) <= 128
        ):
            raise InvalidAuthorizationState
        service.finish(request.url.netloc, state, code, cancelled=error is not None)
    except InvalidAuthorizationState:
        status, message = (
            400,
            "Ссылка авторизации Ozon недействительна или доступ отменён",
        )
    except InvalidGrantPermissions:
        status, message = (
            403,
            "Токен Ozon выдан для другого магазина, приложения или набора прав",
        )
    except (
        OzonDeliveryOAuthNotConfigured,
        OzonDeliveryOAuthUnavailable,
        SQLAlchemyError,
    ):
        status, message = 503, "Авторизация Ozon Доставки недоступна"
    else:
        return RedirectResponse("/catalog", status_code=303, headers=CALLBACK_HEADERS)
    return JSONResponse(
        {"detail": message}, status_code=status, headers=CALLBACK_HEADERS
    )
