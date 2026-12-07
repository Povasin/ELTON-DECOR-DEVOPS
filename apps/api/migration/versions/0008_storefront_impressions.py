"""Count one catalogue impression per product and visit."""

import sqlalchemy as sa
from alembic import op

revision = "0008_storefront_impressions"
down_revision = "0007_storefront_funnel"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint(
        "storefront_actions_kind_check", "storefront_actions", type_="check"
    )
    op.create_check_constraint(
        "storefront_actions_kind_check",
        "storefront_actions",
        "kind IN ('product_impression', 'product_viewed', 'cart_added')",
    )
    op.create_index(
        "ux_storefront_actions_impression",
        "storefront_actions",
        ["visit_id", "offer_id"],
        unique=True,
        postgresql_where=sa.text("kind = 'product_impression'"),
    )


def downgrade() -> None:
    op.drop_constraint(
        "storefront_actions_kind_check", "storefront_actions", type_="check"
    )
    op.drop_index("ux_storefront_actions_impression", table_name="storefront_actions")
    # Revision 0007 has no impression event. Remove only that new kind,
    # retaining the visits and their existing view and cart actions.
    op.execute("DELETE FROM storefront_actions WHERE kind = 'product_impression'")
    op.create_check_constraint(
        "storefront_actions_kind_check",
        "storefront_actions",
        "kind IN ('product_viewed', 'cart_added')",
    )
