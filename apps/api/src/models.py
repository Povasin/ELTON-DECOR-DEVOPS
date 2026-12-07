from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class OzonDeliveryGrant(Base):
    __tablename__ = "ozon_delivery_grants"
    __table_args__ = (
        CheckConstraint("id = 1", name="ozon_delivery_grants_single_seller"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    state_digest: Mapped[str | None] = mapped_column(String(64))
    state_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    state_consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    oauth_client_id: Mapped[str | None] = mapped_column(String(200))
    seller_id: Mapped[str | None] = mapped_column(String(19))
    encrypted_access_token: Mapped[bytes | None] = mapped_column(LargeBinary)
    encrypted_refresh_token: Mapped[bytes | None] = mapped_column(LargeBinary)
    access_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    refresh_retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint(
            "price_kopecks BETWEEN 1 AND 9999999999",
            name="products_price_kopecks_check",
        ),
        CheckConstraint("stock_fbo >= 0", name="products_stock_fbo_check"),
        CheckConstraint(
            "old_price_kopecks BETWEEN price_kopecks AND 9999999999",
            name="products_old_price_kopecks_check",
        ),
        CheckConstraint(
            "volume_ml BETWEEN 10 AND 100000 AND mod(volume_ml, 10) = 0",
            name="products_volume_ml_check",
        ),
        CheckConstraint(
            "variant_root_offer_id <> offer_id", name="products_variant_distinct_check"
        ),
        CheckConstraint(
            "bundle_offer_id <> offer_id", name="products_bundle_distinct_check"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    offer_id: Mapped[str] = mapped_column(String(255), unique=True)
    sku: Mapped[str | None] = mapped_column(String(20))
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(String(120))
    color: Mapped[str] = mapped_column(String(120))
    size: Mapped[str] = mapped_column(String(120))
    material: Mapped[str] = mapped_column(String(120))
    price_kopecks: Mapped[int] = mapped_column(BigInteger)
    old_price_kopecks: Mapped[int | None] = mapped_column(BigInteger)
    volume_ml: Mapped[int | None] = mapped_column(Integer)
    specifications: Mapped[dict[str, str | int | None]] = mapped_column(
        JSON, server_default=text("'{}'")
    )
    cover_image: Mapped[str | None] = mapped_column(String(2048))
    images: Mapped[list[str]] = mapped_column(JSON)
    videos: Mapped[list[str]] = mapped_column(JSON)
    content_blocks: Mapped[list[dict[str, str | list[str]]]] = mapped_column(
        JSON, server_default=text("'[]'")
    )
    stock_fbo: Mapped[int | None] = mapped_column(Integer)
    stock_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    variant_root_offer_id: Mapped[str | None] = mapped_column(
        String(255),
        ForeignKey("products.offer_id", name="products_variant_root_fk"),
        index=True,
    )
    bundle_offer_id: Mapped[str | None] = mapped_column(
        String(255), ForeignKey("products.offer_id", name="products_bundle_offer_fk")
    )
    bundle_images: Mapped[list[str]] = mapped_column(JSON, server_default=text("'[]'"))

    @property
    def bundle(self) -> dict[str, str | list[str]] | None:
        if self.bundle_offer_id is None:
            return None
        return {"offer_id": self.bundle_offer_id, "images": self.bundle_images}


class ProductReviewSnapshot(Base):
    __tablename__ = "product_review_snapshots"

    sku: Mapped[str] = mapped_column(String(20), primary_key=True)
    payload: Mapped[dict[str, object]] = mapped_column(JSONB)


class WildberriesReviewSnapshot(Base):
    __tablename__ = "wildberries_review_snapshots"

    sku: Mapped[str] = mapped_column(String(20), primary_key=True)
    payload: Mapped[list[dict[str, object]]] = mapped_column(JSONB)


class OwnerAccount(Base):
    __tablename__ = "owner_accounts"
    __table_args__ = (CheckConstraint("id = 1", name="owner_accounts_single_owner"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(Text)


class OwnerChallenge(Base):
    __tablename__ = "owner_challenges"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(20))
    challenge: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class OwnerSession(Base):
    __tablename__ = "owner_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    csrf_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_activity_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class OwnerRateLimit(Base):
    __tablename__ = "owner_rate_limits"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    attempts: Mapped[int] = mapped_column(Integer)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class OwnerCredential(Base):
    __tablename__ = "owner_credentials"
    credential_id: Mapped[str] = mapped_column(Text, primary_key=True)
    public_key: Mapped[str] = mapped_column(Text)
    sign_count: Mapped[int] = mapped_column(BigInteger, default=0)


class OwnerAudit(Base):
    __tablename__ = "owner_audit"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    event: Mapped[str] = mapped_column(String(32))
    subject: Mapped[str | None] = mapped_column(String(255), nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class CustomerAccount(Base):
    __tablename__ = "customer_accounts"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    phone: Mapped[str | None] = mapped_column(String(12), unique=True)
    contact_phone: Mapped[str | None] = mapped_column(String(12))
    delivery_address: Mapped[str | None] = mapped_column(String(300))
    pickup_point: Mapped[dict[str, str | float] | None] = mapped_column(
        JSON(none_as_null=True)
    )
    password_hash: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    @property
    def effective_contact_phone(self) -> str | None:
        return self.contact_phone or self.phone


class CustomerProfilePhoto(Base):
    __tablename__ = "customer_profile_photos"

    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("customer_accounts.id", ondelete="CASCADE"), primary_key=True
    )
    version: Mapped[UUID] = mapped_column(Uuid)
    jpeg: Mapped[bytes] = mapped_column(LargeBinary)


class CustomerSocialIdentity(Base):
    __tablename__ = "customer_social_identities"
    __table_args__ = (
        UniqueConstraint(
            "account_id", "provider", name="customer_social_account_provider"
        ),
    )

    provider: Mapped[str] = mapped_column(String(32), primary_key=True)
    subject: Mapped[str] = mapped_column(String(255), primary_key=True)
    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("customer_accounts.id", ondelete="CASCADE")
    )


class CustomerAuthFlow(Base):
    __tablename__ = "customer_auth_flows"
    __table_args__ = (
        CheckConstraint("stage IN ('login', 'register')", name="customer_flow_stage"),
        CheckConstraint("attempts BETWEEN 0 AND 5", name="customer_flow_attempts"),
    )

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    stage: Mapped[str] = mapped_column(String(8))
    email: Mapped[str] = mapped_column(String(254))
    name: Mapped[str | None] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(Text)
    challenge_id: Mapped[str | None] = mapped_column(String(43))
    code_hash: Mapped[str | None] = mapped_column(String(64))
    code_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class CustomerSession(Base):
    __tablename__ = "customer_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    account_id: Mapped[UUID] = mapped_column(
        ForeignKey("customer_accounts.id", ondelete="CASCADE"), index=True
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class CustomerCheckoutPhone(Base):
    __tablename__ = "customer_checkout_phones"
    __table_args__ = (
        CheckConstraint(
            "attempts BETWEEN 0 AND 5", name="customer_checkout_phone_attempts"
        ),
    )

    session_hash: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("customer_sessions.token_hash", ondelete="CASCADE"),
        primary_key=True,
    )
    phone: Mapped[str] = mapped_column(String(12))
    challenge_id: Mapped[str] = mapped_column(String(43))
    code_hash: Mapped[str] = mapped_column(String(64))
    attempts: Mapped[int] = mapped_column(Integer)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class CustomerRateLimit(Base):
    __tablename__ = "customer_rate_limits"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    attempts: Mapped[int] = mapped_column(Integer)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class StorefrontVisit(Base):
    __tablename__ = "storefront_visits"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class StorefrontAction(Base):
    __tablename__ = "storefront_actions"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('product_impression', 'product_viewed', 'cart_added')",
            name="storefront_actions_kind_check",
        ),
        Index("ix_storefront_actions_visit_occurred", "visit_id", "occurred_at"),
        Index(
            "ux_storefront_actions_impression",
            "visit_id",
            "offer_id",
            unique=True,
            postgresql_where=text("kind = 'product_impression'"),
        ),
    )

    event_id: Mapped[UUID] = mapped_column(Uuid, primary_key=True)
    visit_id: Mapped[UUID] = mapped_column(
        ForeignKey("storefront_visits.id", ondelete="CASCADE")
    )
    kind: Mapped[str] = mapped_column(String(20))
    offer_id: Mapped[str] = mapped_column(String(255))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PromotionExpense(Base):
    __tablename__ = "site_promotion_expenses"
    __table_args__ = (
        CheckConstraint(
            "amount_kopecks BETWEEN 1 AND 9999999999",
            name="site_promotion_expenses_amount_check",
        ),
        CheckConstraint(
            "description = btrim(description) AND description <> ''",
            name="site_promotion_expenses_description_check",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    description: Mapped[str] = mapped_column(String(250))
    amount_kopecks: Mapped[int] = mapped_column(BigInteger)
    idempotency_key: Mapped[UUID] = mapped_column(Uuid, unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
