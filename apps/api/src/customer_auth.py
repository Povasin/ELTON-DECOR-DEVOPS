import hashlib
import hmac
import re
import secrets
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address
from math import ceil
from typing import Annotated, Literal
from unicodedata import category
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    SecretStr,
    field_validator,
    model_validator,
)
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from .customer_delivery import (
    CODE_LIFETIME_MINUTES,
    CodeDeliveryUnavailable,
    send_email_code,
    send_phone_code,
)
from .customer_oauth_settings import clear_oauth_cookie, enabled_providers
from .models import (
    CustomerAccount,
    CustomerAuthFlow,
    CustomerCheckoutPhone,
    CustomerProfilePhoto,
    CustomerRateLimit,
    CustomerSession,
)
from .schemas import PICKUP_ADDRESS_MAX_LENGTH, PickupPoint
from .settings import Settings

PREFIX = "/api/customer/auth"
CHECKOUT_PHONE_PREFIX = "/api/customer/checkout/phone"
PROFILE_PHOTO_PATH = "/api/customer/profile/photo"
SESSION_COOKIE = "elton-customer"
PENDING_COOKIE = "elton-customer-pending"
CODE_AGE = CODE_LIFETIME_MINUTES * 60
SESSION_AGE = 30 * 24 * 3600
RESEND_AFTER = 60
MAX_CODE_ATTEMPTS = 5
RATE_LOCK = 313226120
NO_STORE = {"Cache-Control": "no-store"}
CUSTOMER_ORIGIN_PARAMETER = {
    "name": "Origin",
    "in": "header",
    "required": True,
    "schema": {"type": "string"},
}
TOKEN_PATTERN = r"^[A-Za-z0-9_-]{43}$"
CUSTOMER_PHONE_PATTERN = r"^\+79[0-9]{9}$"
EMAIL_ATOM = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
DOMAIN_LABEL = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
EMAIL_PATTERN = re.compile(
    rf"{EMAIL_ATOM}(?:\.{EMAIL_ATOM})*@{DOMAIN_LABEL}(?:\.{DOMAIN_LABEL})+"
)
passwords = PasswordHasher()
DUMMY_HASH = passwords.hash("customer-account-does-not-exist")


class AuthRoute(APIRoute):
    def get_route_handler(self):
        run = super().get_route_handler()

        async def handler(request: Request) -> Response:
            try:
                response = await run(request)
            except RequestValidationError as error:
                # The default 422 response can repeat plaintext passwords and codes.
                fields = [
                    {
                        "loc": ["body", location],
                        "msg": "Проверьте значение поля",
                        "type": "value_error",
                    }
                    for location in dict.fromkeys(
                        field["loc"][1] if len(field["loc"]) > 1 else "body"
                        for field in error.errors()
                    )
                    if location
                    in {
                        "mode",
                        "email",
                        "name",
                        "password",
                        "code",
                        "challenge_id",
                        "phone",
                        "contact_phone",
                        "delivery_address",
                        "pickup_point_id",
                    }
                ]
                response = JSONResponse(
                    {"detail": fields or "Проверьте данные формы"}, status_code=422
                )
            except HTTPException as error:
                error.headers = {**(error.headers or {}), **NO_STORE}
                raise
            response.headers.update(NO_STORE)
            return response

        return handler


router = APIRouter(prefix=PREFIX, route_class=AuthRoute)
checkout_phone_router = APIRouter(prefix=CHECKOUT_PHONE_PREFIX, route_class=AuthRoute)


class AuthInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


def normalize_customer_name(value: str) -> str:
    value = value.strip()
    if not value or any(category(character).startswith("C") for character in value):
        raise ValueError("Укажите имя")
    return value


def normalize_customer_phone(value: str) -> str:
    value = re.sub(r"[ ()-]", "", value)
    match = re.fullmatch(r"(?:\+?7|8)?(9[0-9]{9})", value)
    if not match:
        raise ValueError("Укажите российский мобильный номер")
    return "+7" + match[1]


CustomerPhoneInput = Annotated[
    str, Field(min_length=10, max_length=32), AfterValidator(normalize_customer_phone)
]
CustomerPhoneNumber = Annotated[str, Field(pattern=CUSTOMER_PHONE_PATTERN)]


class EmailStart(AuthInput):
    mode: Literal["register", "login"]
    email: str = Field(min_length=3, max_length=254)
    password: SecretStr = Field(min_length=1, max_length=128)
    name: str | None = Field(default=None, max_length=100)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(value) or len(value.partition("@")[0]) > 64:
            raise ValueError("Укажите email")
        return value

    @field_validator("name")
    @classmethod
    def valid_name(cls, value: str | None) -> str | None:
        return normalize_customer_name(value) if value is not None else None

    @model_validator(mode="after")
    def registration_fields(self):
        if self.mode == "register" and (
            not self.name or len(self.password.get_secret_value()) < 12
        ):
            raise ValueError("Для регистрации нужны имя и пароль от 12 символов")
        return self


class VerifyCode(AuthInput):
    challenge_id: str = Field(pattern=TOKEN_PATTERN)
    code: SecretStr = Field(min_length=6, max_length=6)

    @field_validator("code")
    @classmethod
    def valid_code(cls, value: SecretStr) -> SecretStr:
        if not re.fullmatch(r"[0-9]{6}", value.get_secret_value()):
            raise ValueError("Введите шесть цифр")
        return value


class PhoneStart(AuthInput):
    phone: CustomerPhoneInput


class CustomerView(BaseModel):
    name: str
    email: str | None
    phone: CustomerPhoneNumber | None
    contact_phone: CustomerPhoneNumber | None
    avatar_url: str | None
    delivery_address: str | None = Field(max_length=PICKUP_ADDRESS_MAX_LENGTH)
    pickup_point: PickupPoint | None


class CustomerState(BaseModel):
    customer: CustomerView | None
    oauth_providers: list[Literal["yandex", "vk"]]


class Challenge(BaseModel):
    challenge_id: str
    retry_after: int


class EmailVerified(BaseModel):
    phone_required: Literal[False]


class PhoneVerified(BaseModel):
    customer: CustomerView


def customer_view(account: CustomerAccount, photo_version: UUID | None) -> CustomerView:
    pickup_point = (
        PickupPoint.model_validate(account.pickup_point)
        if account.pickup_point is not None
        else None
    )
    return CustomerView(
        name=account.name,
        email=account.email,
        phone=account.phone,
        contact_phone=account.effective_contact_phone,
        avatar_url=f"{PROFILE_PHOTO_PATH}/{photo_version}" if photo_version else None,
        delivery_address=pickup_point.address
        if pickup_point
        else account.delivery_address,
        pickup_point=pickup_point,
    )


def utc_now() -> datetime:
    return datetime.now(UTC)


def _secret(settings: Settings) -> bytes:
    key = settings.customer_auth_secret.get_secret_value().encode()
    if len(key) < 32:
        raise HTTPException(503, "Вход покупателей пока не настроен")
    return key


def _hmac(key: bytes, purpose: str, data: str) -> str:
    return hmac.digest(key, f"{purpose}\0{data}".encode(), "sha256").hex()


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _origin(settings: Settings) -> tuple[str, bool]:
    value = settings.customer_origin
    try:
        parsed = urlsplit(value)
        hostname = parsed.hostname or ""
        if parsed.port is not None and not 0 < parsed.port <= 65535:
            raise ValueError
    except ValueError:
        raise HTTPException(503, "Вход покупателей пока не настроен") from None
    secure = parsed.scheme == "https"
    local_http = (
        settings.customer_allow_insecure_localhost
        and parsed.scheme == "http"
        and (
            hostname in {"localhost", "127.0.0.1", "::1"}
            or hostname.endswith(".localhost")
        )
    )
    if (
        not hostname
        or not (secure or local_http)
        or parsed.username is not None
        or parsed.password is not None
        or value != f"{parsed.scheme}://{parsed.netloc}"
    ):
        raise HTTPException(503, "Вход покупателей пока не настроен")
    return value, secure


def _check_origin(request: Request, settings: Settings) -> bool:
    origin, secure = _origin(settings)
    if request.headers.getlist("origin") != [origin]:
        raise HTTPException(403, "Запрос отклонён")
    return secure


def _cookie_name(base: str, secure: bool) -> str:
    return ("__Host-" if secure else "") + base


def _cookie_token(request: Request, base: str, secure: bool) -> str:
    token = request.cookies.get(_cookie_name(base, secure), "")
    return token if re.fullmatch(TOKEN_PATTERN, token) else ""


def _set_cookie(
    response: Response, base: str, secure: bool, token: str, ttl: int
) -> None:
    response.set_cookie(
        _cookie_name(base, secure),
        token,
        max_age=ttl,
        secure=secure,
        httponly=True,
        samesite="strict",
        path="/",
    )


def _clear_cookie(response: Response, base: str, secure: bool) -> None:
    response.delete_cookie(
        _cookie_name(base, secure),
        secure=secure,
        httponly=True,
        samesite="strict",
        path="/",
    )


def _ip(request: Request, settings: Settings) -> str:
    value = (
        request.headers.get("x-real-ip", "") if settings.customer_trust_proxy else ""
    )
    try:
        return str(ip_address(value or (request.client.host if request.client else "")))
    except ValueError:
        return "unknown"


def _limited(seconds: int) -> HTTPException:
    return HTTPException(
        429, "Слишком много попыток. Попробуйте позже", {"Retry-After": str(seconds)}
    )


def _rate(
    session: Session, key: bytes, now: datetime, *limits: tuple[str, int, int]
) -> None:
    # One short lock serializes updates to shared budgets and their first inserts across workers.
    session.execute(text("SELECT pg_advisory_xact_lock(:lock)"), {"lock": RATE_LOCK})
    for label, budget, window in limits:
        identifier = _hmac(key, "rate", label)
        row = session.get(CustomerRateLimit, identifier, with_for_update=True)
        if row is None:
            session.add(
                CustomerRateLimit(
                    key=identifier,
                    attempts=1,
                    expires_at=now + timedelta(seconds=window),
                )
            )
        elif row.expires_at <= now:
            row.attempts = 1
            row.expires_at = now + timedelta(seconds=window)
        elif row.attempts >= budget:
            raise _limited(max(1, ceil((row.expires_at - now).total_seconds())))
        else:
            row.attempts += 1


def _password_for(
    request: Request, data: EmailStart, account: CustomerAccount | None
) -> str:
    # Share the lock slots with owner auth to cap aggregate Argon2 memory on the VDS.
    with request.app.state.engine.begin() as connection:
        for slot in (313226110, 313226111):
            if connection.scalar(
                text("SELECT pg_try_advisory_xact_lock(:slot)"), {"slot": slot}
            ):
                break
        else:
            raise _limited(5)
        password = data.password.get_secret_value()
        if data.mode == "register":
            return passwords.hash(password)
        password_hash = (account.password_hash if account else None) or DUMMY_HASH
        try:
            valid = passwords.verify(password_hash, password)
        except (InvalidHashError, VerificationError):
            valid = False
        if not account or not account.password_hash or not valid:
            raise HTTPException(401, "Неверная почта или пароль")
        return password_hash


def _email_flow(session: Session, token: str, now: datetime) -> CustomerAuthFlow:
    row = (
        session.get(CustomerAuthFlow, _token_hash(token), with_for_update=True)
        if token
        else None
    )
    if row is None or row.expires_at <= now:
        raise HTTPException(401, "Подтверждение истекло. Начните заново")
    return row


def _new_challenge(purpose: str, key: bytes) -> tuple[Challenge, str, str]:
    identifier = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1_000_000):06}"
    digest = _hmac(key, "otp", f"{purpose}\0{identifier}\0{code}")
    return Challenge(challenge_id=identifier, retry_after=RESEND_AFTER), code, digest


def _clear_challenge(flow: CustomerAuthFlow) -> None:
    flow.challenge_id = None
    flow.code_hash = None
    flow.code_expires_at = None


def _check_code(
    flow: CustomerAuthFlow, key: bytes, data: VerifyCode, now: datetime
) -> bool:
    if (
        flow.challenge_id != data.challenge_id
        or flow.code_expires_at is None
        or flow.code_expires_at <= now
        or flow.code_hash is None
    ):
        return False
    expected = _hmac(
        key, "otp", f"{flow.stage}\0{data.challenge_id}\0{data.code.get_secret_value()}"
    )
    if hmac.compare_digest(expected, flow.code_hash):
        _clear_challenge(flow)
        return True
    flow.attempts += 1
    if flow.attempts >= MAX_CODE_ATTEMPTS:
        _clear_challenge(flow)
    return False


def _limit_verification(
    request: Request, settings: Settings, key: bytes, token: str, now: datetime
) -> None:
    if not token:
        raise HTTPException(401, "Подтверждение истекло. Начните заново")
    with request.app.state.sessions.begin() as session:
        _rate(
            session,
            key,
            now,
            ("verify:global", 600, 60),
            (f"verify:ip:{_ip(request, settings)}", 40, 60),
            (f"verify:flow:{token}", 20, 60),
        )


def _issue_session(
    session: Session,
    request: Request,
    secure: bool,
    account: CustomerAccount,
    now: datetime,
) -> str:
    previous = _cookie_token(request, SESSION_COOKIE, secure)
    if previous:
        session.execute(
            delete(CustomerSession).where(
                CustomerSession.token_hash == _token_hash(previous)
            )
        )
    token = secrets.token_urlsafe(32)
    session.add(
        CustomerSession(
            token_hash=_token_hash(token),
            account_id=account.id,
            expires_at=now + timedelta(seconds=SESSION_AGE),
        )
    )
    return token


def cleanup_customer_auth(sessions: sessionmaker[Session]) -> None:
    now = utc_now()
    # Do not keep a session row locked while waiting for a registration flow.
    for model in (
        CustomerSession,
        CustomerAuthFlow,
        CustomerCheckoutPhone,
        CustomerRateLimit,
    ):
        with sessions.begin() as session:
            if model is CustomerRateLimit:
                session.execute(
                    text("SELECT pg_advisory_xact_lock(:lock)"), {"lock": RATE_LOCK}
                )
            session.execute(delete(model).where(model.expires_at <= now))


@router.get("/session")
def read_session(request: Request) -> CustomerState:
    settings = request.app.state.settings
    origin, secure = _origin(settings)
    providers = enabled_providers(settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    if not token or request.headers.get("origin", origin) != origin:
        return CustomerState(customer=None, oauth_providers=providers)
    with request.app.state.sessions() as session:
        profile = session.execute(
            select(CustomerAccount, CustomerProfilePhoto.version)
            .join(CustomerSession, CustomerSession.account_id == CustomerAccount.id)
            .outerjoin(
                CustomerProfilePhoto,
                CustomerProfilePhoto.account_id == CustomerAccount.id,
            )
            .where(
                CustomerSession.token_hash == _token_hash(token),
                CustomerSession.expires_at > utc_now(),
            )
        ).one_or_none()
        return CustomerState(
            customer=customer_view(*profile) if profile else None,
            oauth_providers=providers,
        )


@router.post("/email/start", status_code=202)
def email_start(data: EmailStart, request: Request, response: Response) -> Challenge:
    settings = request.app.state.settings
    secure = _check_origin(request, settings)
    key = _secret(settings)
    ip = _ip(request, settings)
    now = utc_now()
    sessions = request.app.state.sessions
    with sessions.begin() as session:
        _rate(
            session,
            key,
            now,
            ("email-auth:global", 120, 60),
            (f"email-auth:ip:{ip}", 20, 600),
            (f"email-auth:{data.mode}:address:{data.email}", 12, 600),
        )
        account = (
            session.scalar(
                select(CustomerAccount).where(CustomerAccount.email == data.email)
            )
            if data.mode == "login"
            else None
        )
    password_hash = _password_for(request, data, account)
    now = utc_now()
    token = secrets.token_urlsafe(32)
    expires_at = now + timedelta(seconds=CODE_AGE)
    challenge, code, digest = _new_challenge(data.mode, key)
    flow = CustomerAuthFlow(
        token_hash=_token_hash(token),
        stage=data.mode,
        email=data.email,
        name=data.name if data.mode == "register" else None,
        password_hash=password_hash,
        challenge_id=challenge.challenge_id,
        code_hash=digest,
        code_expires_at=expires_at,
        attempts=0,
        expires_at=expires_at,
    )
    with sessions.begin() as session:
        _rate(
            session,
            key,
            now,
            ("email-send:global", 200, 3600),
            (f"email-send:ip:{ip}", 12, 600),
            (f"email-send:{data.mode}:cooldown:{data.email}", 1, RESEND_AFTER),
            (f"email-send:{data.mode}:address:{data.email}", 5, 3600),
        )
        session.add(flow)
    try:
        send_email_code(settings, data.email, code)
    except CodeDeliveryUnavailable:
        with sessions.begin() as session:
            session.execute(
                delete(CustomerAuthFlow).where(
                    CustomerAuthFlow.token_hash == flow.token_hash
                )
            )
        raise HTTPException(503, "Не удалось отправить письмо с кодом") from None
    previous = _cookie_token(request, PENDING_COOKIE, secure)
    if previous:
        with sessions.begin() as session:
            session.execute(
                delete(CustomerAuthFlow).where(
                    CustomerAuthFlow.token_hash == _token_hash(previous)
                )
            )
    _set_cookie(response, PENDING_COOKIE, secure, token, CODE_AGE)
    return challenge


@router.post("/email/verify")
def email_verify(
    data: VerifyCode, request: Request, response: Response
) -> EmailVerified:
    settings = request.app.state.settings
    secure = _check_origin(request, settings)
    key = _secret(settings)
    token = _cookie_token(request, PENDING_COOKIE, secure)
    now = utc_now()
    _limit_verification(request, settings, key, token, now)
    failure = None
    with request.app.state.sessions.begin() as session:
        row = _email_flow(session, token, now)
        if not _check_code(row, key, data, now):
            failure = HTTPException(401, "Неверный или просроченный код")
        else:
            if row.stage == "login":
                account = session.scalar(
                    select(CustomerAccount).where(CustomerAccount.email == row.email)
                )
                if (
                    not account
                    or not account.password_hash
                    or not hmac.compare_digest(account.password_hash, row.password_hash)
                ):
                    failure = HTTPException(
                        401, "Подтверждение истекло. Начните заново"
                    )
            else:
                account = session.scalar(
                    insert(CustomerAccount)
                    .values(
                        id=uuid4(),
                        email=row.email,
                        name=row.name,
                        password_hash=row.password_hash,
                        created_at=now,
                    )
                    .on_conflict_do_nothing(index_elements=[CustomerAccount.email])
                    .returning(CustomerAccount)
                )
                if account is None:
                    failure = HTTPException(
                        409, "На эту почту уже зарегистрирован аккаунт. Войдите"
                    )
            if failure is None:
                session_token = _issue_session(session, request, secure, account, now)
            session.delete(row)
    if failure:
        raise failure
    _clear_cookie(response, PENDING_COOKIE, secure)
    _set_cookie(response, SESSION_COOKIE, secure, session_token, SESSION_AGE)
    return EmailVerified(phone_required=False)


def require_customer_session(
    session: Session, token: str, *, lock: bool = False
) -> CustomerSession:
    row = (
        session.get(CustomerSession, _token_hash(token), with_for_update=lock)
        if token
        else None
    )
    if row is None or row.expires_at <= utc_now():
        raise HTTPException(401, "Войдите в личный кабинет")
    return row


def invalidate_checkout_phone_challenges(session: Session, account_id: UUID) -> None:
    session.execute(
        delete(CustomerCheckoutPhone).where(
            CustomerCheckoutPhone.session_hash.in_(
                select(CustomerSession.token_hash).where(
                    CustomerSession.account_id == account_id
                )
            )
        )
    )


def limit_contact_phone_change(
    session: Session, settings: Settings, account_id: UUID
) -> None:
    _rate(
        session,
        _secret(settings),
        utc_now(),
        (f"profile-contact-phone:{account_id}", 10, 3600),
    )


@checkout_phone_router.post("/start", status_code=202)
def phone_start(data: PhoneStart, request: Request) -> Challenge:
    settings = request.app.state.settings
    secure = _check_origin(request, settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    if not token:
        raise HTTPException(401, "Войдите в личный кабинет")
    key = _secret(settings)
    now = utc_now()
    sessions = request.app.state.sessions
    with sessions.begin() as session:
        auth = require_customer_session(session, token, lock=True)
        # Serialize checkout challenges with phone edits across all of the customer's sessions.
        account = session.get_one(
            CustomerAccount, auth.account_id, with_for_update=True
        )
        if account.phone == data.phone:
            raise HTTPException(409, "Этот номер уже подтверждён")
        _rate(
            session,
            key,
            now,
            ("sms:global", settings.customer_sms_daily_limit, 86400),
            (f"sms:ip:{_ip(request, settings)}", 8, 3600),
            (f"sms:account:cooldown:{auth.account_id}", 1, RESEND_AFTER),
            (f"sms:account:{auth.account_id}", 4, 3600),
            (f"sms:phone:cooldown:{data.phone}", 1, RESEND_AFTER),
            (f"sms:phone:{data.phone}", 4, 3600),
        )
        challenge, code, digest = _new_challenge("checkout-phone", key)
        values = {
            "phone": data.phone,
            "challenge_id": challenge.challenge_id,
            "code_hash": digest,
            "attempts": 0,
            "expires_at": min(now + timedelta(seconds=CODE_AGE), auth.expires_at),
        }
        session.execute(
            insert(CustomerCheckoutPhone)
            .values(session_hash=auth.token_hash, **values)
            .on_conflict_do_update(
                index_elements=[CustomerCheckoutPhone.session_hash], set_=values
            )
        )
    try:
        send_phone_code(settings, data.phone, code)
    except CodeDeliveryUnavailable:
        with sessions.begin() as session:
            session.execute(
                delete(CustomerCheckoutPhone).where(
                    CustomerCheckoutPhone.session_hash == _token_hash(token),
                    CustomerCheckoutPhone.challenge_id == challenge.challenge_id,
                )
            )
        raise HTTPException(503, "Не удалось отправить СМС с кодом") from None
    return challenge


@checkout_phone_router.post("/verify")
def phone_verify(data: VerifyCode, request: Request) -> PhoneVerified:
    settings = request.app.state.settings
    secure = _check_origin(request, settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    if not token:
        raise HTTPException(401, "Войдите в личный кабинет")
    key = _secret(settings)
    now = utc_now()
    _limit_verification(request, settings, key, token, now)
    failure = None
    with request.app.state.sessions.begin() as session:
        auth = require_customer_session(session, token, lock=True)
        account = session.get_one(
            CustomerAccount, auth.account_id, with_for_update=True
        )
        row = session.get(CustomerCheckoutPhone, auth.token_hash, with_for_update=True)
        if (
            row is None
            or row.challenge_id != data.challenge_id
            or row.expires_at <= now
        ):
            raise HTTPException(401, "Неверный или просроченный код")
        expected = _hmac(
            key,
            "otp",
            f"checkout-phone\0{data.challenge_id}\0{data.code.get_secret_value()}",
        )
        if not hmac.compare_digest(row.code_hash, expected):
            row.attempts += 1
            if row.attempts >= MAX_CODE_ATTEMPTS:
                session.delete(row)
            failure = HTTPException(401, "Неверный или просроченный код")
        else:
            phone = row.phone
            session.delete(row)
            try:
                # Consume the valid code even if a different account owns this number.
                with session.begin_nested():
                    account.phone = phone
                    account.contact_phone = phone
                    session.flush()
            except IntegrityError as error:
                if (
                    getattr(getattr(error.orig, "diag", None), "constraint_name", None)
                    != "customer_accounts_phone_key"
                ):
                    raise
                failure = HTTPException(
                    409, "Номер уже используется. Укажите другой номер"
                )
            else:
                invalidate_checkout_phone_challenges(session, auth.account_id)
                version = session.scalar(
                    select(CustomerProfilePhoto.version).where(
                        CustomerProfilePhoto.account_id == account.id
                    )
                )
                customer = customer_view(account, version)
    if failure:
        raise failure
    return PhoneVerified(customer=customer)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response) -> None:
    secure = _check_origin(request, request.app.state.settings)
    with request.app.state.sessions.begin() as session:
        for base, model in (
            (SESSION_COOKIE, CustomerSession),
            (PENDING_COOKIE, CustomerAuthFlow),
        ):
            token = _cookie_token(request, base, secure)
            if token:
                session.execute(
                    delete(model).where(model.token_hash == _token_hash(token))
                )
            _clear_cookie(response, base, secure)
    clear_oauth_cookie(response, secure)
