"""Store selected Wildberries reviews separately from Ozon snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0019_wildberries_reviews"
down_revision = "0018_product_cover_image"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "wildberries_review_snapshots",
        sa.Column("sku", sa.String(20), primary_key=True),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("wildberries_review_snapshots")
