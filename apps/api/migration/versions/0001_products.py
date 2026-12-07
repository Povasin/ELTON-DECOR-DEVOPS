"""Create published-product catalog."""

import sqlalchemy as sa
from alembic import op

revision = "0001_products"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "products",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("offer_id", sa.String(255), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=False),
        sa.Column("category", sa.String(120), nullable=False),
        sa.Column("color", sa.String(120), nullable=False),
        sa.Column("size", sa.String(120), nullable=False),
        sa.Column("material", sa.String(120), nullable=False),
        sa.Column("price_kopecks", sa.BigInteger, nullable=False),
        sa.Column("images", sa.JSON, nullable=False),
        sa.Column("videos", sa.JSON, nullable=False),
        sa.Column("stock_fbo", sa.Integer, nullable=True),
        sa.Column("stock_checked_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("offer_id", name="products_offer_id_key"),
        sa.CheckConstraint(
            "price_kopecks BETWEEN 1 AND 9999999999",
            name="products_price_kopecks_check",
        ),
        sa.CheckConstraint("stock_fbo >= 0", name="products_stock_fbo_check"),
    )


def downgrade() -> None:
    op.drop_table("products")
