"""Issue a one-use key registration grant from server console."""

import getpass
import secrets
from datetime import UTC, datetime, timedelta

from sqlalchemy import create_engine, delete, text
from sqlalchemy.orm import Session

from .admin_auth import digest, passwords
from .models import (
    OwnerAccount,
    OwnerAudit,
    OwnerChallenge,
    OwnerCredential,
    OwnerRateLimit,
    OwnerSession,
)
from .settings import Settings


def main():
    action = input("Action [enroll/password/revoke]: ").strip().casefold()
    if action not in {"enroll", "password", "revoke"}:
        raise SystemExit("Unknown action")
    email = input("Owner email: ").strip().casefold()
    if not email or len(email) > 254 or "@" not in email:
        raise SystemExit("Invalid email")
    engine = create_engine(Settings().sqlalchemy_url, hide_parameters=True)
    with Session(engine) as session:
        session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 313226101})
        owner = session.get(OwnerAccount, 1)
        if owner is None:
            first = getpass.getpass("New password: ")
            second = getpass.getpass("Repeat password: ")
            if first != second or len(first) < 15 or len(first) > 1024:
                raise SystemExit(
                    "Passwords must match and contain at least 15 characters"
                )
            owner = OwnerAccount(id=1, email=email, password_hash=passwords.hash(first))
            session.add(owner)
        elif owner.email.casefold() != email:
            raise SystemExit("Email does not match the owner account")
        if action == "password":
            first = getpass.getpass("New password: ")
            second = getpass.getpass("Repeat password: ")
            if first != second or not 15 <= len(first) <= 1024:
                raise SystemExit(
                    "Passwords must match and contain at least 15 characters"
                )
            owner.password_hash = passwords.hash(first)
            session.execute(delete(OwnerSession))
            session.execute(delete(OwnerChallenge))
            session.execute(delete(OwnerRateLimit))
            session.add(
                OwnerAudit(
                    event="password_changed"
                    if action == "password"
                    else "credentials_revoked",
                    occurred_at=datetime.now(UTC),
                )
            )
            session.commit()
            print("Password changed and sessions revoked")
            return
        if action == "revoke":
            if (
                input("Type REVOKE to remove all keys and revoke sessions: ")
                != "REVOKE"
            ):
                raise SystemExit("Cancelled")
            session.execute(delete(OwnerCredential))
            session.execute(delete(OwnerSession))
            session.execute(delete(OwnerChallenge))
            session.execute(delete(OwnerRateLimit))
            session.add(
                OwnerAudit(
                    event="password_changed"
                    if action == "password"
                    else "credentials_revoked",
                    occurred_at=datetime.now(UTC),
                )
            )
            session.commit()
            print("All keys and sessions revoked. Run enroll to register a new key.")
            return
        token = secrets.token_urlsafe(32)
        session.add(
            OwnerChallenge(
                token_hash=digest(token),
                kind="bootstrap",
                challenge="",
                expires_at=datetime.now(UTC) + timedelta(minutes=5),
            )
        )
        session.commit()
    print("One-time key registration code, valid for 5 minutes:", token)


if __name__ == "__main__":
    main()
