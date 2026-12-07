"""Store the optional product cover separately from gallery images."""

import sqlalchemy as sa
from alembic import op

revision = "0018_product_cover_image"
down_revision = "0017_product_content_reviews"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("cover_image", sa.String(2048), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "cover_image")
