"""Add optional pricing and product specifications."""

import sqlalchemy as sa
from alembic import op

revision = "0002_product_specifications"
down_revision = "0001_products"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "products", sa.Column("old_price_kopecks", sa.BigInteger, nullable=True)
    )
    op.add_column("products", sa.Column("volume_ml", sa.Integer, nullable=True))
    op.add_column(
        "products",
        sa.Column(
            "specifications", sa.JSON, nullable=False, server_default=sa.text("'{}'")
        ),
    )
    op.create_check_constraint(
        "products_old_price_kopecks_check",
        "products",
        "old_price_kopecks BETWEEN price_kopecks AND 9999999999",
    )
    op.create_check_constraint(
        "products_volume_ml_check",
        "products",
        "volume_ml BETWEEN 10 AND 100000 AND mod(volume_ml, 10) = 0",
    )


def downgrade() -> None:
    op.drop_constraint("products_volume_ml_check", "products", type_="check")
    op.drop_constraint("products_old_price_kopecks_check", "products", type_="check")
    op.drop_column("products", "specifications")
    op.drop_column("products", "volume_ml")
    op.drop_column("products", "old_price_kopecks")
