"""Food logging: saved foods, the daily log, request receipts and day goals.

Autogenerate drafted the tables, constraints and the trigram index; reviewed by
hand and completed with what it cannot see: the set_updated_at() triggers (the
function itself comes from the baseline migration).

Design notes that are not obvious from the DDL:

* food_log_requests.entry_ids has NO foreign key on purpose. A retried request
  must still find its receipt after the entries were deleted (Undo), so it can
  answer "that was deleted" instead of creating the food again.
* food_log_entries.log_date is the stored diary day; eaten_at is optional.
  Nothing derives one from the other after the write.
* The partial unique index on (user_id, source_ref) makes the one-time transfer
  of an older device journal safe to run twice.
* kcal_source distinguishes the 4/4/9 estimate ('computed') from calories the
  user or a label supplied ('manual'); NULL when calories are unknown.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b5e1d0c7a942"
down_revision: str | None = "f4a8c21d7b93"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "food_day_goals",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("log_date", sa.Date(), nullable=False),
        sa.Column("calorie_goal", sa.Integer(), nullable=True),
        sa.Column("protein_goal_g", sa.SmallInteger(), nullable=True),
        sa.Column("carb_goal_g", sa.SmallInteger(), nullable=True),
        sa.Column("fat_goal_g", sa.SmallInteger(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "log_date"),
    )
    op.create_table(
        "food_log_requests",
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("request_id", sa.UUID(), nullable=False),
        sa.Column("request_hash", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("entry_ids", sa.ARRAY(sa.UUID()), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind IN ('create', 'copy', 'repeat')", name="food_log_requests_kind_check"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "request_id"),
    )
    op.create_table(
        "user_foods",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("brand", sa.Text(), nullable=True),
        sa.Column("ref_amount", sa.Numeric(precision=9, scale=2), nullable=False),
        sa.Column("ref_unit", sa.Text(), nullable=False),
        sa.Column("calories", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("protein_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("carbs_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("fat_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("fiber_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("sugar_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("saturated_fat_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("salt_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("kcal_source", sa.Text(), nullable=True),
        sa.Column("is_favorite", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("last_amount", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("content_key", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kcal_source IS NULL OR kcal_source IN ('computed', 'manual')",
            name="user_foods_kcal_source_check",
        ),
        sa.CheckConstraint("ref_unit IN ('g', 'ml', 'serving')", name="user_foods_ref_unit_check"),
        sa.CheckConstraint("calories BETWEEN 0 AND 100000", name="user_foods_calories_check"),
        sa.CheckConstraint("carbs_g BETWEEN 0 AND 10000", name="user_foods_carbs_g_check"),
        sa.CheckConstraint("char_length(name) BETWEEN 1 AND 80", name="user_foods_name_check"),
        sa.CheckConstraint("fat_g BETWEEN 0 AND 10000", name="user_foods_fat_g_check"),
        sa.CheckConstraint("fiber_g BETWEEN 0 AND 10000", name="user_foods_fiber_g_check"),
        sa.CheckConstraint(
            "last_amount IS NULL OR (last_amount > 0 AND last_amount <= 100000)",
            name="user_foods_last_amount_check",
        ),
        sa.CheckConstraint("protein_g BETWEEN 0 AND 10000", name="user_foods_protein_g_check"),
        sa.CheckConstraint(
            "ref_amount > 0 AND ref_amount <= 100000", name="user_foods_ref_amount_check"
        ),
        sa.CheckConstraint("salt_g BETWEEN 0 AND 10000", name="user_foods_salt_g_check"),
        sa.CheckConstraint(
            "saturated_fat_g BETWEEN 0 AND 10000", name="user_foods_saturated_fat_g_check"
        ),
        sa.CheckConstraint(
            "saturated_fat_g IS NULL OR fat_g IS NULL OR saturated_fat_g <= fat_g",
            name="user_foods_saturated_within_fat_check",
        ),
        sa.CheckConstraint("sugar_g BETWEEN 0 AND 10000", name="user_foods_sugar_g_check"),
        sa.CheckConstraint(
            "sugar_g IS NULL OR carbs_g IS NULL OR sugar_g <= carbs_g",
            name="user_foods_sugar_within_carbs_check",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "content_key", name="uq_user_foods_user_content"),
    )
    # Written as SQL: autogenerate cannot express the trigram operator class on an
    # expression. Same expression as idx_exercises_name, so the "%term%" search
    # can use it.
    op.execute(
        "CREATE INDEX idx_user_foods_name ON user_foods "
        "USING gin (lower(immutable_unaccent(name)) gin_trgm_ops)"
    )
    op.create_index("idx_user_foods_user", "user_foods", ["user_id"], unique=False)
    op.create_table(
        "food_log_entries",
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("user_food_id", sa.UUID(), nullable=True),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("meal", sa.Text(), nullable=True),
        sa.Column("log_date", sa.Date(), nullable=False),
        sa.Column("eaten_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("amount", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("unit", sa.Text(), nullable=True),
        sa.Column("calories", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("protein_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("carbs_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("fat_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("fiber_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("sugar_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("saturated_fat_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("salt_g", sa.Numeric(precision=9, scale=2), nullable=True),
        sa.Column("kcal_source", sa.Text(), nullable=True),
        sa.Column("source_ref", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kcal_source IS NULL OR kcal_source IN ('computed', 'manual')",
            name="food_log_entries_kcal_source_check",
        ),
        sa.CheckConstraint(
            "meal IS NULL OR meal IN ('breakfast', 'lunch', 'dinner', 'snack')",
            name="food_log_entries_meal_check",
        ),
        sa.CheckConstraint(
            "unit IS NULL OR unit IN ('g', 'ml', 'serving')", name="food_log_entries_unit_check"
        ),
        sa.CheckConstraint(
            "(amount IS NULL) = (unit IS NULL)", name="food_log_entries_amount_unit_pair_check"
        ),
        sa.CheckConstraint(
            "amount IS NULL OR (amount > 0 AND amount <= 100000)",
            name="food_log_entries_amount_check",
        ),
        sa.CheckConstraint("calories BETWEEN 0 AND 100000", name="food_log_entries_calories_check"),
        sa.CheckConstraint("carbs_g BETWEEN 0 AND 10000", name="food_log_entries_carbs_g_check"),
        sa.CheckConstraint("fat_g BETWEEN 0 AND 10000", name="food_log_entries_fat_g_check"),
        sa.CheckConstraint("fiber_g BETWEEN 0 AND 10000", name="food_log_entries_fiber_g_check"),
        sa.CheckConstraint(
            "name IS NULL OR char_length(name) BETWEEN 1 AND 80", name="food_log_entries_name_check"
        ),
        sa.CheckConstraint(
            "protein_g BETWEEN 0 AND 10000", name="food_log_entries_protein_g_check"
        ),
        sa.CheckConstraint("salt_g BETWEEN 0 AND 10000", name="food_log_entries_salt_g_check"),
        sa.CheckConstraint(
            "saturated_fat_g BETWEEN 0 AND 10000", name="food_log_entries_saturated_fat_g_check"
        ),
        sa.CheckConstraint(
            "saturated_fat_g IS NULL OR fat_g IS NULL OR saturated_fat_g <= fat_g",
            name="food_log_entries_saturated_within_fat_check",
        ),
        sa.CheckConstraint("sugar_g BETWEEN 0 AND 10000", name="food_log_entries_sugar_g_check"),
        sa.CheckConstraint(
            "sugar_g IS NULL OR carbs_g IS NULL OR sugar_g <= carbs_g",
            name="food_log_entries_sugar_within_carbs_check",
        ),
        sa.ForeignKeyConstraint(["user_food_id"], ["user_foods.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_food_log_user_date", "food_log_entries", ["user_id", "log_date"], unique=False
    )
    op.create_index("idx_food_log_user_food", "food_log_entries", ["user_food_id"], unique=False)
    op.create_index(
        "uq_food_log_user_source_ref",
        "food_log_entries",
        ["user_id", "source_ref"],
        unique=True,
        postgresql_where=sa.text("source_ref IS NOT NULL"),
    )
    for table in ("user_foods", "food_log_entries"):
        op.execute(
            f"""
            CREATE TRIGGER {table}_set_updated_at
                BEFORE UPDATE ON {table}
                FOR EACH ROW EXECUTE FUNCTION set_updated_at()
            """
        )


def downgrade() -> None:
    op.drop_index(
        "uq_food_log_user_source_ref",
        table_name="food_log_entries",
        postgresql_where=sa.text("source_ref IS NOT NULL"),
    )
    op.drop_index("idx_food_log_user_food", table_name="food_log_entries")
    op.drop_index("idx_food_log_user_date", table_name="food_log_entries")
    op.drop_table("food_log_entries")
    op.drop_index("idx_user_foods_user", table_name="user_foods")
    op.execute("DROP INDEX idx_user_foods_name")
    op.drop_table("user_foods")
    op.drop_table("food_log_requests")
    op.drop_table("food_day_goals")
