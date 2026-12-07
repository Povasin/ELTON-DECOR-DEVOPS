"""Store the current profile photo separately from customer accounts."""

import sqlalchemy as sa
from alembic import op

revision = "0012_customer_profile_photo"
down_revision = "0011_customer_checkout_phone"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "customer_profile_photos",
        sa.Column(
            "account_id",
            sa.Uuid(),
            sa.ForeignKey("customer_accounts.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("version", sa.Uuid(), nullable=False),
        sa.Column("jpeg", sa.LargeBinary(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("customer_profile_photos")
