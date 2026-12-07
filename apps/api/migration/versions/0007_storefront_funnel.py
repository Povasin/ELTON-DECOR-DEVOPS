"""Store first-party storefront visits and funnel actions."""

import sqlalchemy as sa
from alembic import op

revision = "0007_storefront_funnel"
down_revision = "0006_owner_session_idle"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "storefront_visits",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_storefront_visits_started_at", "storefront_visits", ["started_at"]
    )
    op.create_table(
        "storefront_actions",
        sa.Column("event_id", sa.Uuid(), primary_key=True),
        sa.Column(
            "visit_id",
            sa.Uuid(),
            sa.ForeignKey("storefront_visits.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("offer_id", sa.String(255), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "kind IN ('product_viewed', 'cart_added')",
            name="storefront_actions_kind_check",
        ),
    )
    op.create_index(
        "ix_storefront_actions_visit_occurred",
        "storefront_actions",
        ["visit_id", "occurred_at"],
    )


def downgrade() -> None:
    op.drop_table("storefront_actions")
    op.drop_table("storefront_visits")
