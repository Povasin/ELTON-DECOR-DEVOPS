"""Store customer accounts, confirmation attempts, and sessions."""

import sqlalchemy as sa
from alembic import op

revision = "0010_customer_auth"
down_revision = "0009_site_promotion_expenses"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "customer_accounts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("email", sa.String(254), nullable=False, unique=True),
        sa.Column("phone", sa.String(12), nullable=False, unique=True),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "customer_auth_flows",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("stage", sa.String(8), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("name", sa.String(100)),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("phone", sa.String(12)),
        sa.Column("challenge_id", sa.String(43)),
        sa.Column("code_hash", sa.String(64)),
        sa.Column("code_expires_at", sa.DateTime(timezone=True)),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "stage IN ('login', 'register', 'phone')", name="customer_flow_stage"
        ),
        sa.CheckConstraint("attempts BETWEEN 0 AND 5", name="customer_flow_attempts"),
    )
    op.create_index(
        "ix_customer_auth_flows_expires_at", "customer_auth_flows", ["expires_at"]
    )
    op.create_table(
        "customer_sessions",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column(
            "account_id",
            sa.Uuid(),
            sa.ForeignKey("customer_accounts.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_customer_sessions_account_id", "customer_sessions", ["account_id"]
    )
    op.create_index(
        "ix_customer_sessions_expires_at", "customer_sessions", ["expires_at"]
    )
    op.create_table(
        "customer_rate_limits",
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_customer_rate_limits_expires_at", "customer_rate_limits", ["expires_at"]
    )


def downgrade() -> None:
    op.drop_table("customer_rate_limits")
    op.drop_table("customer_sessions")
    op.drop_table("customer_auth_flows")
    op.drop_table("customer_accounts")
