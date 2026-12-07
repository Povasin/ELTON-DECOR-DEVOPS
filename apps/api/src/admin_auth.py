import base64
import hashlib
import json
import logging
import secrets
import smtplib
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
from hmac import compare_digest
from urllib.parse import urlsplit

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, or_, select, text
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers.exceptions import (
    InvalidAuthenticationResponse,
    InvalidRegistrationResponse,
)
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    UserVerificationRequirement,
)

from .models import (
    OwnerAccount,
    OwnerAudit,
    OwnerChallenge,
    OwnerCredential,
    OwnerRateLimit,
    OwnerSession,
)

router = APIRouter(prefix="/api/admin/auth")
COOKIE = "__Host-elton-admin"
PREAUTH = "__Host-elton-preauth"
SESSION_IDLE_TIMEOUT = timedelta(minutes=15)
SESSION_MAX_AGE = timedelta(hours=8)
passwords = PasswordHasher()
DUMMY_HASH = passwords.hash("dummy-password-never-valid")
logger = logging.getLogger(__name__)


def send_login_notice(recipient: str, sender: str, relay: str, port: int) -> None:
    if not sender:
        logger.warning("Owner login notification is not configured")
        return
    try:
        message = EmailMessage()
        message["From"] = sender
        message["To"] = recipient
        message["Subject"] = "ELTON & DECOR - new administrator sign-in"
        message.set_content(
            "An administrator signed in to ELTON & DECOR. If this was not you, revoke sessions and credentials from the server console."
        )
        with smtplib.SMTP(relay, port, timeout=8) as client:
            client.send_message(message)
    except (OSError, smtplib.SMTPException, ValueError):
        logger.warning("Owner login notification could not be sent")


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode()


def unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def origin(request: Request) -> str:
    value = request.app.state.settings.admin_origin
    parsed = urlsplit(value)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.path
        or parsed.query
        or parsed.fragment
        or parsed.username
        or parsed.password
    ):
        raise HTTPException(503, "Доступ администратора не настроен")
    return value


def check_origin(request: Request) -> None:
    if request.headers.get("origin") != origin(request):
        raise HTTPException(403, "Запрос отклонён")


def rate(session, key: str, now: datetime, limit: int = 10) -> None:
    session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226100})
    row = session.get(OwnerRateLimit, digest(key))
    if row is None:
        session.add(
            OwnerRateLimit(
                key=digest(key), attempts=1, expires_at=now + timedelta(minutes=10)
            )
        )
    elif row.expires_at <= now:
        row.attempts = 1
        row.expires_at = now + timedelta(minutes=10)
    else:
        row.attempts += 1
        if row.attempts > limit:
            session.commit()
            raise HTTPException(429, "Слишком много попыток")
    session.commit()


def cleanup_expired(sessions) -> None:
    now = datetime.now(UTC)
    with sessions.begin() as session:
        session.execute(
            delete(OwnerSession).where(
                or_(
                    OwnerSession.expires_at <= now,
                    OwnerSession.last_activity_at <= now - SESSION_IDLE_TIMEOUT,
                )
            )
        )
        for model in (OwnerChallenge, OwnerRateLimit):
            session.execute(delete(model).where(model.expires_at <= now))


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


def current_session(request: Request) -> str:
    admin_origin = origin(request)
    request_origin = request.headers.get("origin", admin_origin)
    fetch_site = request.headers.get("sec-fetch-site")
    token = request.cookies.get(COOKIE, "")
    if not token:
        raise HTTPException(401, "Требуется доступ администратора")

    with request.app.state.sessions.begin() as session:
        row = session.get(OwnerSession, digest(token), with_for_update=True)
        now = datetime.now(UTC)
        if (
            row is None
            or row.expires_at <= now
            or row.last_activity_at <= now - SESSION_IDLE_TIMEOUT
        ):
            raise HTTPException(401, "Требуется доступ администратора")
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            check_origin(request)
            if not compare_digest(
                request.headers.get("x-csrf-token", "").encode("utf-8"),
                row.csrf_hash.encode("ascii"),
            ):
                raise HTTPException(403, "Запрос отклонён")
        # Cross-origin browser requests must not keep the session alive.
        if request_origin == admin_origin and fetch_site not in {
            "same-site",
            "cross-site",
        }:
            row.last_activity_at = max(row.last_activity_at, now)
        return row.csrf_hash


def require_admin(request: Request) -> None:
    current_session(request)


@router.post("/login")
def login(data: Login, request: Request, response: Response):
    check_origin(request)
    now = datetime.now(UTC)
    with request.app.state.sessions() as session:
        rate(session, "login:global", now, 1000)
        rate(session, "login:ip:" + request.headers.get("x-real-ip", "unknown"), now)
        owner = session.scalar(select(OwnerAccount).limit(1))
        password_hash = owner.password_hash if owner else DUMMY_HASH
        email = owner.email if owner else ""
        session.rollback()
        # Shared PostgreSQL advisory slots cap Argon2 memory across API workers.
        # The separate transaction is released even when verification fails.
        with request.app.state.engine.begin() as slot_connection:
            acquired = False
            for slot in (313226110, 313226111):
                if slot_connection.scalar(
                    text("SELECT pg_try_advisory_xact_lock(:slot)"), {"slot": slot}
                ):
                    acquired = True
                    break
            if not acquired:
                raise HTTPException(429, "Попробуйте войти позже")
            try:
                valid = passwords.verify(password_hash, data.password)
            except VerificationError:
                valid = False
        session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226101})
        now = datetime.now(UTC)
        owner = session.get(OwnerAccount, 1, populate_existing=True)
        if not owner or owner.password_hash != password_hash or owner.email != email:
            valid = False
        if (
            not owner
            or not valid
            or not compare_digest(
                owner.email.casefold().encode("utf-8"),
                data.email.strip().casefold().encode("utf-8"),
            )
        ):
            session.add(OwnerAudit(event="login_failed", occurred_at=now))
            session.commit()
            raise HTTPException(401, "Неверные данные")
        credentials = session.scalars(select(OwnerCredential)).all()
        if not credentials:
            session.add(OwnerAudit(event="login_failed", occurred_at=now))
            session.commit()
            raise HTTPException(401, "Неверные данные")
        rp = urlsplit(origin(request)).hostname
        options = generate_authentication_options(
            rp_id=rp,
            allow_credentials=[
                PublicKeyCredentialDescriptor(id=unb64(item.credential_id))
                for item in credentials
            ],
            user_verification=UserVerificationRequirement.REQUIRED,
        )
        token = secrets.token_urlsafe(32)
        session.add(
            OwnerChallenge(
                token_hash=digest(token),
                kind="login",
                challenge=b64(options.challenge),
                expires_at=now + timedelta(minutes=2),
            )
        )
        session.commit()
    response.set_cookie(
        PREAUTH,
        token,
        max_age=120,
        secure=True,
        httponly=True,
        samesite="strict",
        path="/",
    )
    response.headers["Cache-Control"] = "no-store"
    return {"publicKey": json.loads(options_to_json(options))}


@router.post("/verify")
def verify(
    credential: dict,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
):
    check_origin(request)
    now = datetime.now(UTC)
    token = request.cookies.get(PREAUTH, "")
    with request.app.state.sessions() as session:
        rate(session, "verify:global", now, 1000)
        rate(session, "verify:ip:" + request.headers.get("x-real-ip", "unknown"), now)
        session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226101})
        now = datetime.now(UTC)
        challenge = (
            session.scalar(
                select(OwnerChallenge)
                .where(OwnerChallenge.token_hash == digest(token))
                .with_for_update()
            )
            if token
            else None
        )
        if not challenge or challenge.kind != "login" or challenge.expires_at <= now:
            raise HTTPException(401, "Попробуйте войти снова")
        challenge_value = challenge.challenge
        session.delete(challenge)
        key = session.scalar(
            select(OwnerCredential)
            .where(OwnerCredential.credential_id == credential.get("id", ""))
            .with_for_update()
        )
        if not key:
            session.commit()
            raise HTTPException(401, "Не удалось подтвердить вход")
        try:
            verified = verify_authentication_response(
                credential=credential,
                expected_challenge=unb64(challenge_value),
                expected_rp_id=urlsplit(origin(request)).hostname,
                expected_origin=origin(request),
                credential_public_key=unb64(key.public_key),
                credential_current_sign_count=key.sign_count,
                require_user_verification=True,
            )
        except (InvalidAuthenticationResponse, ValueError, TypeError, KeyError):
            session.commit()
            raise HTTPException(401, "Не удалось подтвердить вход") from None
        key.sign_count = verified.new_sign_count
        owner = session.get(OwnerAccount, 1)
        if not owner:
            raise HTTPException(401, "Invalid login")
        recipient = owner.email
        session.add(OwnerAudit(event="login_succeeded", occurred_at=now))
        session_token = secrets.token_urlsafe(32)
        csrf_token = secrets.token_urlsafe(32)
        session.add(
            OwnerSession(
                token_hash=digest(session_token),
                csrf_hash=csrf_token,
                expires_at=now + SESSION_MAX_AGE,
                last_activity_at=now,
            )
        )
        session.commit()
    response.delete_cookie(
        PREAUTH, path="/", secure=True, httponly=True, samesite="strict"
    )
    response.set_cookie(
        COOKIE,
        session_token,
        max_age=int(SESSION_MAX_AGE.total_seconds()),
        secure=True,
        httponly=True,
        samesite="strict",
        path="/",
    )
    response.headers["Cache-Control"] = "no-store"
    settings = request.app.state.settings
    background_tasks.add_task(
        send_login_notice,
        recipient,
        settings.admin_alert_sender,
        settings.admin_alert_relay,
        settings.admin_alert_port,
    )
    return {"csrf_token": csrf_token}


@router.get("/session")
def read_session(request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"csrf_token": current_session(request)}


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response):
    require_admin(request)
    with request.app.state.sessions() as session:
        session.add(OwnerAudit(event="logout", occurred_at=datetime.now(UTC)))
        session.execute(
            delete(OwnerSession).where(
                OwnerSession.token_hash == digest(request.cookies[COOKIE])
            )
        )
        session.commit()
    response.delete_cookie(
        COOKIE, path="/", secure=True, httponly=True, samesite="strict"
    )
    response.headers["Cache-Control"] = "no-store"


class BootstrapToken(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=30, max_length=100)


@router.post("/enrollment/options")
def enrollment_options(data: BootstrapToken, request: Request, response: Response):
    check_origin(request)
    now = datetime.now(UTC)
    with request.app.state.sessions() as session:
        rate(session, "enroll:global", now, 1000)
        rate(session, "enroll:ip:" + request.headers.get("x-real-ip", "unknown"), now)
        session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226101})
        now = datetime.now(UTC)
        grant = session.scalar(
            select(OwnerChallenge)
            .where(OwnerChallenge.token_hash == digest(data.token))
            .with_for_update()
        )
        if not grant or grant.kind != "bootstrap" or grant.expires_at <= now:
            raise HTTPException(401, "Registration expired")
        owner = session.get(OwnerAccount, 1)
        if not owner:
            raise HTTPException(401, "Registration expired")
        session.delete(grant)
        credentials = session.scalars(select(OwnerCredential)).all()
        options = generate_registration_options(
            rp_id=urlsplit(origin(request)).hostname,
            rp_name="ELTON & DECOR",
            user_name=owner.email,
            user_id=b"owner-1",
            authenticator_selection=AuthenticatorSelectionCriteria(
                user_verification=UserVerificationRequirement.REQUIRED
            ),
            exclude_credentials=[
                PublicKeyCredentialDescriptor(id=unb64(key.credential_id))
                for key in credentials
            ],
        )
        token = secrets.token_urlsafe(32)
        session.add(
            OwnerChallenge(
                token_hash=digest(token),
                kind="enrollment",
                challenge=b64(options.challenge),
                expires_at=now + timedelta(minutes=2),
            )
        )
        session.commit()
    response.set_cookie(
        PREAUTH,
        token,
        max_age=120,
        secure=True,
        httponly=True,
        samesite="strict",
        path="/",
    )
    response.headers["Cache-Control"] = "no-store"
    return {"publicKey": json.loads(options_to_json(options))}


@router.post("/enrollment/verify")
def enrollment_verify(credential: dict, request: Request, response: Response):
    check_origin(request)
    now = datetime.now(UTC)
    token = request.cookies.get(PREAUTH, "")
    with request.app.state.sessions() as session:
        rate(session, "enroll-verify:global", now, 1000)
        rate(
            session,
            "enroll-verify:ip:" + request.headers.get("x-real-ip", "unknown"),
            now,
        )
        session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226101})
        now = datetime.now(UTC)
        grant = (
            session.scalar(
                select(OwnerChallenge)
                .where(OwnerChallenge.token_hash == digest(token))
                .with_for_update()
            )
            if token
            else None
        )
        if not grant or grant.kind != "enrollment" or grant.expires_at <= now:
            raise HTTPException(401, "Registration expired")
        challenge = grant.challenge
        session.delete(grant)
        try:
            verified = verify_registration_response(
                credential=credential,
                expected_challenge=unb64(challenge),
                expected_rp_id=urlsplit(origin(request)).hostname,
                expected_origin=origin(request),
                require_user_verification=True,
            )
        except (InvalidRegistrationResponse, ValueError, TypeError, KeyError):
            session.commit()
            raise HTTPException(401, "Registration failed") from None
        session.add(OwnerAudit(event="credential_registered", occurred_at=now))
        session.add(
            OwnerCredential(
                credential_id=b64(verified.credential_id),
                public_key=b64(verified.credential_public_key),
                sign_count=verified.sign_count,
            )
        )
        session.commit()
    response.delete_cookie(
        PREAUTH, path="/", secure=True, httponly=True, samesite="strict"
    )
    response.headers["Cache-Control"] = "no-store"
    return {"registered": True}
