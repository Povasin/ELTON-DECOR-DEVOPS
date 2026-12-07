"""Store the selected Ozon pickup point in customer profiles."""

import sqlalchemy as sa
from alembic import op

revision = "0014_customer_pickup_point"
down_revision = "0013_customer_delivery_address"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "customer_accounts", sa.Column("pickup_point", sa.JSON(none_as_null=True))
    )


def downgrade() -> None:
    op.drop_column("customer_accounts", "pickup_point")
