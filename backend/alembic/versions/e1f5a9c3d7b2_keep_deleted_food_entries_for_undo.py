"""Keep deleted food log entries so Undo can restore them exactly.

* `food_deleted_entries`: the columns of a deleted entry (values and the frozen provenance),
  owned by the account and removed with it.
* `food_log_requests.kind` also allows 'restore', so a late retry of an Undo cannot bring back
  an entry that was deleted again.
* downgrade() drops the table and the restore receipts; nothing else is touched.

Revision ID: e1f5a9c3d7b2
Revises: a4c7e91d3b58
Create Date: 2026-12-30
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "e1f5a9c3d7b2"
down_revision: str | None = "a4c7e91d3b58"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CHECK = "food_log_requests_kind_check"


def upgrade() -> None:
    op.create_table(
        "food_deleted_entries",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("entry_id", sa.UUID(), nullable=False),
        sa.Column("entry", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "deleted_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "entry_id"),
    )
    op.drop_constraint(_CHECK, "food_log_requests", type_="check")
    op.create_check_constraint(
        _CHECK, "food_log_requests", "kind IN ('create', 'copy', 'repeat', 'restore')"
    )


def downgrade() -> None:
    op.execute("DELETE FROM food_log_requests WHERE kind = 'restore'")
    op.drop_constraint(_CHECK, "food_log_requests", type_="check")
    op.create_check_constraint(_CHECK, "food_log_requests", "kind IN ('create', 'copy', 'repeat')")
    op.drop_table("food_deleted_entries")
