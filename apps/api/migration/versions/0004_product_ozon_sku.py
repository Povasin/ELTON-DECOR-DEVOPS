"""Persist Ozon SKU separately from the seller offer id."""

import sqlalchemy as sa
from alembic import op

revision = "0004_product_ozon_sku"
down_revision = "0003_product_relationships"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("sku", sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "sku")
