"""Add variant groups and companion products."""

import sqlalchemy as sa
from alembic import op

revision = "0003_product_relationships"
down_revision = "0002_product_specifications"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "products", sa.Column("variant_root_offer_id", sa.String(255), nullable=True)
    )
    op.add_column(
        "products", sa.Column("bundle_offer_id", sa.String(255), nullable=True)
    )
    op.add_column(
        "products",
        sa.Column(
            "bundle_images", sa.JSON, nullable=False, server_default=sa.text("'[]'")
        ),
    )
    op.create_foreign_key(
        "products_variant_root_fk",
        "products",
        "products",
        ["variant_root_offer_id"],
        ["offer_id"],
    )
    op.create_foreign_key(
        "products_bundle_offer_fk",
        "products",
        "products",
        ["bundle_offer_id"],
        ["offer_id"],
    )
    op.create_check_constraint(
        "products_variant_distinct_check",
        "products",
        "variant_root_offer_id <> offer_id",
    )
    op.create_check_constraint(
        "products_bundle_distinct_check", "products", "bundle_offer_id <> offer_id"
    )
    op.create_index(
        "ix_products_variant_root_offer_id", "products", ["variant_root_offer_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_products_variant_root_offer_id", table_name="products")
    op.drop_constraint("products_bundle_distinct_check", "products", type_="check")
    op.drop_constraint("products_variant_distinct_check", "products", type_="check")
    op.drop_constraint("products_bundle_offer_fk", "products", type_="foreignkey")
    op.drop_constraint("products_variant_root_fk", "products", type_="foreignkey")
    op.drop_column("products", "bundle_images")
    op.drop_column("products", "bundle_offer_id")
    op.drop_column("products", "variant_root_offer_id")
