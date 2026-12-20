"""Food import receipts: a device-journal transfer must not bring back what was deleted.

b5e1d0c7a942 deduplicated a retried transfer by looking for the entry itself. Deleting an
imported entry removed that evidence, so a retry of an interrupted transfer created it
again. The receipt table remembers every transferred source_ref per account, independent
of the entry, and keeps the values the phone sent so they stay recoverable.

* No foreign key from receipts to food_log_entries (same reasoning as
  food_log_requests.entry_ids); the user_id foreign key cascades with the account.
* Entries that were already imported under b5e1d0c7a942 get a receipt built from their
  current values, so the guarantee also covers transfers that started before this revision.
* Additive only; downgrade drops the table.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "c7d2a9f4e1b6"
down_revision: str | None = "b5e1d0c7a942"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "food_import_receipts",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("source_ref", sa.Text(), nullable=False),
        sa.Column("entry_id", sa.UUID(), nullable=True),
        sa.Column("adjusted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("conflicted", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("original", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "source_ref"),
    )
    # Transfers that ran before this revision: receipt from what the entry holds now.
    op.execute(
        """
        INSERT INTO food_import_receipts (user_id, source_ref, entry_id, original)
        SELECT user_id, source_ref, id,
               jsonb_build_object(
                   'source_ref', source_ref, 'log_date', log_date, 'meal', meal, 'name', name,
                   'amount', amount, 'unit', unit, 'kcal_source', kcal_source,
                   'calories', calories, 'protein_g', protein_g, 'carbs_g', carbs_g,
                   'fat_g', fat_g, 'fiber_g', fiber_g, 'sugar_g', sugar_g,
                   'saturated_fat_g', saturated_fat_g, 'salt_g', salt_g
               )
        FROM food_log_entries
        WHERE source_ref IS NOT NULL
        """
    )


def downgrade() -> None:
    op.drop_table("food_import_receipts")
