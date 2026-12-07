"""Track the last authorized use of an owner session."""

import sqlalchemy as sa
from alembic import op

revision = "0006_owner_session_idle"
down_revision = "0005_owner_auth"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "owner_sessions",
        sa.Column("last_activity_at", sa.DateTime(timezone=True), nullable=True),
    )
    # Existing sessions only record their eight-hour absolute expiry.
    op.execute(
        "UPDATE owner_sessions SET last_activity_at = expires_at - INTERVAL '8 hours'"
    )
    op.alter_column("owner_sessions", "last_activity_at", nullable=False)


def downgrade() -> None:
    op.drop_column("owner_sessions", "last_activity_at")
