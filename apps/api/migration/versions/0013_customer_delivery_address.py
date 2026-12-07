"""Allow customers to keep a delivery address on their profile."""

import sqlalchemy as sa
from alembic import op

revision = "0013_customer_delivery_address"
down_revision = "0012_customer_profile_photo"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("customer_accounts", sa.Column("delivery_address", sa.String(300)))


def downgrade() -> None:
    op.drop_column("customer_accounts", "delivery_address")
