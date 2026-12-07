"""Store manually recorded site promotion expenses."""

import sqlalchemy as sa
from alembic import op

revision = "0009_site_promotion_expenses"
down_revision = "0008_storefront_impressions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "site_promotion_expenses",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("description", sa.String(250), nullable=False),
        sa.Column("amount_kopecks", sa.BigInteger(), nullable=False),
        sa.Column("idempotency_key", sa.Uuid(), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "amount_kopecks BETWEEN 1 AND 9999999999",
            name="site_promotion_expenses_amount_check",
        ),
        sa.CheckConstraint(
            "description = btrim(description) AND description <> ''",
            name="site_promotion_expenses_description_check",
        ),
    )
    op.create_index(
        "ix_site_promotion_expenses_created_at",
        "site_promotion_expenses",
        ["created_at"],
    )


def downgrade() -> None:
    op.drop_table("site_promotion_expenses")
