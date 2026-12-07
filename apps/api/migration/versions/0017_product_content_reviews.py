"""Store product content blocks and public review snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0017_product_content_reviews"
down_revision = "0016_customer_contact_phone"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "products",
        sa.Column(
            "content_blocks", sa.JSON(), nullable=False, server_default=sa.text("'[]'")
        ),
    )
    op.create_table(
        "product_review_snapshots",
        sa.Column("sku", sa.String(20), primary_key=True),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("product_review_snapshots")
    op.drop_column("products", "content_blocks")
