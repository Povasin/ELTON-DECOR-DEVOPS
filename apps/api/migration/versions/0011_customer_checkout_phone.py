"""Allow checkout phone confirmation and external customer identities."""

import sqlalchemy as sa
from alembic import op

revision = "0011_customer_checkout_phone"
down_revision = "0010_customer_auth"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for column in ("email", "password_hash", "phone"):
        op.alter_column("customer_accounts", column, nullable=True)

    # Drafts made with the old flow have not created an account yet.
    op.execute("DELETE FROM customer_auth_flows WHERE stage = 'phone'")
    op.drop_constraint("customer_flow_stage", "customer_auth_flows", type_="check")
    op.create_check_constraint(
        "customer_flow_stage", "customer_auth_flows", "stage IN ('login', 'register')"
    )
    op.drop_column("customer_auth_flows", "phone")

    op.create_table(
        "customer_social_identities",
        sa.Column("provider", sa.String(32), primary_key=True),
        sa.Column("subject", sa.String(255), primary_key=True),
        sa.Column(
            "account_id",
            sa.Uuid(),
            sa.ForeignKey("customer_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "account_id", "provider", name="customer_social_account_provider"
        ),
    )
    op.create_table(
        "customer_checkout_phones",
        sa.Column(
            "session_hash",
            sa.String(64),
            sa.ForeignKey("customer_sessions.token_hash", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("phone", sa.String(12), nullable=False),
        sa.Column("challenge_id", sa.String(43), nullable=False),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "attempts BETWEEN 0 AND 5", name="customer_checkout_phone_attempts"
        ),
    )
    op.create_index(
        "ix_customer_checkout_phones_expires_at",
        "customer_checkout_phones",
        ["expires_at"],
    )


def downgrade() -> None:
    if op.get_bind().scalar(
        sa.text("""
        SELECT EXISTS (SELECT 1 FROM customer_social_identities)
            OR EXISTS (
                SELECT 1 FROM customer_accounts
                WHERE email IS NULL OR password_hash IS NULL OR phone IS NULL
            )
    """)
    ):
        raise RuntimeError("Cannot downgrade while new customer sign-in data exists")

    op.drop_table("customer_checkout_phones")
    op.drop_table("customer_social_identities")
    op.add_column("customer_auth_flows", sa.Column("phone", sa.String(12)))
    op.drop_constraint("customer_flow_stage", "customer_auth_flows", type_="check")
    op.create_check_constraint(
        "customer_flow_stage",
        "customer_auth_flows",
        "stage IN ('login', 'register', 'phone')",
    )
    for column in ("email", "password_hash", "phone"):
        op.alter_column("customer_accounts", column, nullable=False)
