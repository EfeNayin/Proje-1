"""Shared read-only food catalogue, loaded with the first 50 USDA SR Legacy records.

* `catalog_foods`: generic reference foods from a provider's dataset (here USDA FoodData
  Central, SR Legacy 2018-04). Separate from `user_foods`, which stay account-owned. Source
  id uniqueness, valid amounts, unit / basis / preparation vocabularies and nutrient bounds
  are enforced by the database. NULL is "the source gives no value"; a published 0 stays 0.
  Calories are the provider's figure, never re-derived from the macros.
* `user_foods` and `food_log_entries` get `catalog_food_id` (informational, ON DELETE SET NULL)
  and `source` (JSONB): a frozen snapshot of provenance and the reference values, so a later
  catalogue update cannot change a saved food or a logged meal. Both are NULL for everything
  that exists today and for anything the user types in; no existing row is rewritten.
* The data comes from the committed file app/data/catalogue/usda-sr-legacy-2018-04-basic-foods.csv
  (read by path, like the baseline migration reads db/schema_v1.sql). Nothing contacts USDA.
  A dataset update is a NEW migration plus a new file; this one is not edited afterwards.
  Re-running the insert is harmless (ON CONFLICT DO NOTHING on the provider record).
* downgrade() drops the catalogue and the two provenance columns (their snapshots are lost).
"""

import csv
import uuid
from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from pathlib import Path

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "a4c7e91d3b58"
down_revision: str | None = "c7d2a9f4e1b6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DATA_FILE = (
    Path(__file__).resolve().parents[2]
    / "app"
    / "data"
    / "catalogue"
    / "usda-sr-legacy-2018-04-basic-foods.csv"
)
# uuid5 namespace of catalogue ids; the same constant as in the loader module, fixed forever.
NAMESPACE = uuid.UUID("5b0a6f1e-7d7c-4c52-9d49-6b1f3a0c9e21")
LICENSE = {"usda_fdc": "CC0 1.0 Universal"}
NUMBERS = ("ref_amount", "calories", "protein_g", "carbs_g", "fat_g", "fiber_g")

UNITS = ("g", "ml")
BASES = ("total", "available")
PREPARATIONS = ("raw", "dry", "cooked", "canned", "as_sold")
CATEGORIES = ("protein", "dairy", "grains", "legumes", "vegetables", "fruit", "nuts_oils")
NUTRIENT_BOUNDS = (
    ("calories", 100000),
    ("protein_g", 10000),
    ("carbs_g", 10000),
    ("fat_g", 10000),
    ("fiber_g", 10000),
)


def _records() -> list[dict[str, object]]:
    with DATA_FILE.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    out: list[dict[str, object]] = []
    for row in rows:
        record: dict[str, object] = {
            "id": uuid.uuid5(NAMESPACE, f"{row['provider']}:{row['provider_record_id']}"),
            "provider": row["provider"],
            "provider_record_id": row["provider_record_id"],
            "ndb_number": row["ndb_number"] or None,
            "dataset": row["dataset"],
            "dataset_release": row["dataset_release"],
            "published_on": (
                date.fromisoformat(row["published_on"]) if row["published_on"] else None
            ),
            "verified_on": date.fromisoformat(row["verified_on"]),
            "source_url": row["source_url"],
            "source_license": LICENSE[row["provider"]],
            "name_tr": row["name_tr"],
            "name_en": row["name_en"],
            "category": row["category"],
            "category_tr": row["category_tr"],
            "preparation": row["preparation"],
            "ref_unit": row["ref_unit"],
            "carb_basis": row["carb_basis"],
            "note": row["mapping_note"] or None,
        }
        for column in NUMBERS:
            record[column] = Decimal(row[column]) if row[column].strip() else None
        out.append(record)
    return out


def upgrade() -> None:
    qty = sa.Numeric(9, 2)
    catalog_qty = sa.Numeric(9, 3)
    op.create_table(
        "catalog_foods",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("provider", sa.Text(), nullable=False),
        sa.Column("provider_record_id", sa.Text(), nullable=False),
        sa.Column("ndb_number", sa.Text(), nullable=True),
        sa.Column("dataset", sa.Text(), nullable=False),
        sa.Column("dataset_release", sa.Text(), nullable=False),
        sa.Column("published_on", sa.Date(), nullable=True),
        sa.Column("verified_on", sa.Date(), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=False),
        sa.Column("source_license", sa.Text(), nullable=False),
        sa.Column("name_tr", sa.Text(), nullable=False),
        sa.Column("name_en", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("category_tr", sa.Text(), nullable=False),
        sa.Column("preparation", sa.Text(), nullable=False),
        sa.Column("ref_amount", qty, nullable=False),
        sa.Column("ref_unit", sa.Text(), nullable=False),
        sa.Column("carb_basis", sa.Text(), nullable=False),
        sa.Column("calories", catalog_qty, nullable=True),
        sa.Column("protein_g", catalog_qty, nullable=True),
        sa.Column("carbs_g", catalog_qty, nullable=True),
        sa.Column("fat_g", catalog_qty, nullable=True),
        sa.Column("fiber_g", catalog_qty, nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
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
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "provider", "provider_record_id", name="uq_catalog_foods_provider_record"
        ),
        sa.CheckConstraint(
            "ref_amount > 0 AND ref_amount <= 100000", name="catalog_foods_ref_amount_check"
        ),
        sa.CheckConstraint(f"ref_unit IN {UNITS!r}", name="catalog_foods_ref_unit_check"),
        sa.CheckConstraint(f"carb_basis IN {BASES!r}", name="catalog_foods_carb_basis_check"),
        sa.CheckConstraint(
            f"preparation IN {PREPARATIONS!r}", name="catalog_foods_preparation_check"
        ),
        sa.CheckConstraint(f"category IN {CATEGORIES!r}", name="catalog_foods_category_check"),
        sa.CheckConstraint(
            "char_length(name_tr) BETWEEN 1 AND 80", name="catalog_foods_name_tr_check"
        ),
        sa.CheckConstraint("char_length(name_en) >= 1", name="catalog_foods_name_en_check"),
        *(
            sa.CheckConstraint(
                f"{column} IS NULL OR {column} BETWEEN 0 AND {bound}",
                name=f"catalog_foods_{column}_check",
            )
            for column, bound in NUTRIENT_BOUNDS
        ),
        sa.CheckConstraint(
            "carb_basis <> 'total' OR fiber_g IS NULL OR carbs_g IS NULL OR fiber_g <= carbs_g",
            name="catalog_foods_fibre_within_total_carbs_check",
        ),
    )
    # Written as SQL: autogenerate cannot express the trigram operator class on an expression.
    # Same expression as idx_user_foods_name and the catalogue search.
    for column in ("name_tr", "name_en"):
        op.execute(
            f"CREATE INDEX idx_catalog_foods_{column} ON catalog_foods "
            f"USING gin (lower(immutable_unaccent({column})) gin_trgm_ops)"
        )
    op.execute(
        """
        CREATE TRIGGER catalog_foods_set_updated_at
            BEFORE UPDATE ON catalog_foods
            FOR EACH ROW EXECUTE FUNCTION set_updated_at()
        """
    )

    for table in ("user_foods", "food_log_entries"):
        op.add_column(table, sa.Column("catalog_food_id", sa.UUID(), nullable=True))
        op.add_column(
            table, sa.Column("source", postgresql.JSONB(astext_type=sa.Text()), nullable=True)
        )
        op.create_foreign_key(
            f"{table}_catalog_food_id_fkey",
            table,
            "catalog_foods",
            ["catalog_food_id"],
            ["id"],
            ondelete="SET NULL",
        )
    op.create_index("idx_user_foods_catalog", "user_foods", ["catalog_food_id"], unique=False)
    op.create_index(
        "idx_food_log_catalog", "food_log_entries", ["catalog_food_id"], unique=False
    )

    connection = op.get_bind()
    insert = sa.text(
        """
        INSERT INTO catalog_foods (
            id, provider, provider_record_id, ndb_number, dataset, dataset_release,
            published_on, verified_on, source_url, source_license, name_tr, name_en, category,
            category_tr, preparation, ref_amount, ref_unit, carb_basis, calories, protein_g,
            carbs_g, fat_g, fiber_g, note
        ) VALUES (
            :id, :provider, :provider_record_id, :ndb_number, :dataset, :dataset_release,
            :published_on, :verified_on, :source_url, :source_license, :name_tr, :name_en,
            :category, :category_tr, :preparation, :ref_amount, :ref_unit, :carb_basis,
            :calories, :protein_g, :carbs_g, :fat_g, :fiber_g, :note
        )
        ON CONFLICT (provider, provider_record_id) DO NOTHING
        """
    )
    for record in _records():
        connection.execute(insert, record)


def downgrade() -> None:
    op.drop_index("idx_food_log_catalog", table_name="food_log_entries")
    op.drop_index("idx_user_foods_catalog", table_name="user_foods")
    for table in ("food_log_entries", "user_foods"):
        op.drop_constraint(f"{table}_catalog_food_id_fkey", table, type_="foreignkey")
        op.drop_column(table, "source")
        op.drop_column(table, "catalog_food_id")
    op.execute("DROP TRIGGER IF EXISTS catalog_foods_set_updated_at ON catalog_foods")
    op.drop_index("idx_catalog_foods_name_en", table_name="catalog_foods")
    op.drop_index("idx_catalog_foods_name_tr", table_name="catalog_foods")
    op.drop_table("catalog_foods")
