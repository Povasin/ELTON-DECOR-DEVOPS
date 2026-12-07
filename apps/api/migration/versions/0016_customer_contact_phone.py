"""Store the contact phone separately from the verified phone."""

import sqlalchemy as sa
from alembic import op

revision = "0016_customer_contact_phone"
down_revision = "0015_ozon_delivery_oauth"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("customer_accounts", sa.Column("contact_phone", sa.String(12)))


def downgrade() -> None:
    op.drop_column("customer_accounts", "contact_phone")
