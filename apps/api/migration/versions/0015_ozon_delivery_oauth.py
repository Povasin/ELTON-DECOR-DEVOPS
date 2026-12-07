"""Store the owner-authorized Ozon Delivery grant and one-time state."""

import sqlalchemy as sa
from alembic import op

revision = "0015_ozon_delivery_oauth"
down_revision = "0014_customer_pickup_point"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ozon_delivery_grants",
        sa.Column("id", sa.Integer(), autoincrement=False, primary_key=True),
        sa.Column("state_digest", sa.String(64)),
        sa.Column("state_expires_at", sa.DateTime(timezone=True)),
        sa.Column("state_consumed_at", sa.DateTime(timezone=True)),
        sa.Column("oauth_client_id", sa.String(200)),
        sa.Column("seller_id", sa.String(19)),
        sa.Column("encrypted_access_token", sa.LargeBinary()),
        sa.Column("encrypted_refresh_token", sa.LargeBinary()),
        sa.Column("access_expires_at", sa.DateTime(timezone=True)),
        sa.Column("refresh_retry_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("id = 1", name="ozon_delivery_grants_single_seller"),
    )


def downgrade() -> None:
    op.drop_table("ozon_delivery_grants")
