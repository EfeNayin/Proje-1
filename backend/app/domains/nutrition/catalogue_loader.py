"""Deterministic, repeatable loading of the shared reference catalogue from a committed file.

Nothing here contacts USDA or any other service: the data is the CSV in app/data/catalogue
(see SOURCE.md there for its origin, licence and how to update it). The Alembic migration that
creates the catalogue reads the same file; this module is the same load, callable again later:

    python -m app.domains.nutrition.catalogue_loader [--file PATH]

Loading is an upsert on (provider, provider_record_id): a row that already matches the file is
not written at all, a row that differs is brought up to date, a missing row is inserted. It only
ever touches `catalog_foods`: saved foods and logged meals hold their own copies of what they
need (nutrients and a provenance snapshot), so updating the catalogue never rewrites them.
"""

import argparse
import asyncio
import csv
import logging
import uuid
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Connection

logger = logging.getLogger(__name__)

DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "catalogue"
DEFAULT_FILE = DATA_DIR / "usda-sr-legacy-2018-04-basic-foods.csv"

# Fixed forever: the catalogue id of a record is uuid5(NAMESPACE, "<provider>:<record id>").
NAMESPACE = uuid.UUID("5b0a6f1e-7d7c-4c52-9d49-6b1f3a0c9e21")
LICENSES = {"usda_fdc": "CC0 1.0 Universal"}

NUMERIC_COLUMNS = ("ref_amount", "calories", "protein_g", "carbs_g", "fat_g", "fiber_g")
# Atwater general factors on the figures the source publishes; a diagnostic only.
ATWATER_TOLERANCE = 0.10

UPSERT = text(
    """
    INSERT INTO catalog_foods (
        id, provider, provider_record_id, ndb_number, dataset, dataset_release, published_on,
        verified_on, source_url, source_license, name_tr, name_en, category, category_tr,
        preparation, ref_amount, ref_unit, carb_basis, calories, protein_g, carbs_g, fat_g,
        fiber_g, note
    ) VALUES (
        :id, :provider, :provider_record_id, :ndb_number, :dataset, :dataset_release,
        :published_on, :verified_on, :source_url, :source_license, :name_tr, :name_en,
        :category, :category_tr, :preparation, :ref_amount, :ref_unit, :carb_basis, :calories,
        :protein_g, :carbs_g, :fat_g, :fiber_g, :note
    )
    ON CONFLICT (provider, provider_record_id) DO UPDATE SET
        ndb_number = EXCLUDED.ndb_number, dataset = EXCLUDED.dataset,
        dataset_release = EXCLUDED.dataset_release, published_on = EXCLUDED.published_on,
        verified_on = EXCLUDED.verified_on, source_url = EXCLUDED.source_url,
        source_license = EXCLUDED.source_license, name_tr = EXCLUDED.name_tr,
        name_en = EXCLUDED.name_en, category = EXCLUDED.category,
        category_tr = EXCLUDED.category_tr, preparation = EXCLUDED.preparation,
        ref_amount = EXCLUDED.ref_amount, ref_unit = EXCLUDED.ref_unit,
        carb_basis = EXCLUDED.carb_basis, calories = EXCLUDED.calories,
        protein_g = EXCLUDED.protein_g, carbs_g = EXCLUDED.carbs_g, fat_g = EXCLUDED.fat_g,
        fiber_g = EXCLUDED.fiber_g, note = EXCLUDED.note
    WHERE (
        catalog_foods.ndb_number, catalog_foods.dataset, catalog_foods.dataset_release,
        catalog_foods.published_on, catalog_foods.verified_on, catalog_foods.source_url,
        catalog_foods.source_license, catalog_foods.name_tr, catalog_foods.name_en,
        catalog_foods.category, catalog_foods.category_tr, catalog_foods.preparation,
        catalog_foods.ref_amount, catalog_foods.ref_unit, catalog_foods.carb_basis,
        catalog_foods.calories, catalog_foods.protein_g, catalog_foods.carbs_g,
        catalog_foods.fat_g, catalog_foods.fiber_g, catalog_foods.note
    ) IS DISTINCT FROM (
        EXCLUDED.ndb_number, EXCLUDED.dataset, EXCLUDED.dataset_release,
        EXCLUDED.published_on, EXCLUDED.verified_on, EXCLUDED.source_url,
        EXCLUDED.source_license, EXCLUDED.name_tr, EXCLUDED.name_en, EXCLUDED.category,
        EXCLUDED.category_tr, EXCLUDED.preparation, EXCLUDED.ref_amount, EXCLUDED.ref_unit,
        EXCLUDED.carb_basis, EXCLUDED.calories, EXCLUDED.protein_g, EXCLUDED.carbs_g,
        EXCLUDED.fat_g, EXCLUDED.fiber_g, EXCLUDED.note
    )
    RETURNING (xmax = 0) AS inserted
    """
)


@dataclass(frozen=True)
class LoadResult:
    inserted: int
    updated: int
    unchanged: int


def catalogue_id(provider: str, provider_record_id: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE, f"{provider}:{provider_record_id}")


def _number(raw: str) -> Decimal | None:
    """A CSV cell as a Decimal; an empty cell is NULL (unknown), "0" and "0.0" are zero."""
    cell = raw.strip()
    return None if cell == "" else Decimal(cell)


def read_records(path: Path = DEFAULT_FILE) -> list[dict[str, Any]]:
    """The rows of a catalogue file as typed values, with the catalogue id added."""
    with path.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    records: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for row in rows:
        provider = row["provider"].strip()
        record_id = row["provider_record_id"].strip()
        if provider not in LICENSES:
            raise ValueError(f"unknown provider {provider!r}; add its licence to LICENSES")
        if (provider, record_id) in seen:
            raise ValueError(f"duplicate record {provider}:{record_id}")
        seen.add((provider, record_id))
        record: dict[str, Any] = {
            "id": catalogue_id(provider, record_id),
            "provider": provider,
            "provider_record_id": record_id,
            "ndb_number": row["ndb_number"].strip() or None,
            "dataset": row["dataset"],
            "dataset_release": row["dataset_release"],
            "published_on": (
                date.fromisoformat(row["published_on"]) if row["published_on"] else None
            ),
            "verified_on": date.fromisoformat(row["verified_on"]),
            "source_url": row["source_url"],
            "source_license": LICENSES[provider],
            "name_tr": row["name_tr"],
            "name_en": row["name_en"],
            "category": row["category"],
            "category_tr": row["category_tr"],
            "preparation": row["preparation"],
            "ref_unit": row["ref_unit"],
            "carb_basis": row["carb_basis"],
            "note": row["mapping_note"].strip() or None,
        }
        for column in NUMERIC_COLUMNS:
            record[column] = _number(row[column])
        records.append(record)
    return records


def load_catalogue(connection: Connection, records: list[dict[str, Any]]) -> LoadResult:
    """Upsert the records. Safe to run any number of times; never touches personal data."""
    inserted = updated = 0
    for record in records:
        row = connection.execute(UPSERT, record).first()
        if row is None:
            continue
        if row.inserted:
            inserted += 1
        else:
            updated += 1
    return LoadResult(inserted, updated, len(records) - inserted - updated)


def atwater_warnings(records: list[dict[str, Any]]) -> list[str]:
    """Records whose published energy differs from 4/4/9 by more than 10 %. Diagnostic only.

    The USDA figure is what is stored and shown whatever this says: SR Legacy energy uses
    food-specific factors, so low-energy, fibre-rich foods routinely differ from 4/4/9.
    """
    warnings: list[str] = []
    for record in records:
        parts = [record[c] for c in ("calories", "protein_g", "carbs_g", "fat_g")]
        if any(p is None for p in parts) or not parts[0]:
            continue
        kcal, protein, carbs, fat = (float(p) for p in parts)
        estimate = 4 * protein + 4 * carbs + 9 * fat
        if abs(estimate - kcal) / kcal > ATWATER_TOLERANCE:
            warnings.append(
                f"{record['provider']}:{record['provider_record_id']} {record['name_tr']}: "
                f"source {kcal:g} kcal, 4/4/9 gives {estimate:.1f}"
            )
    return warnings


async def _run(path: Path) -> LoadResult:
    from app.core.database import engine  # imported late: the migration never needs the app

    records = read_records(path)
    for warning in atwater_warnings(records):
        logger.warning("energy differs from 4/4/9 (kept as published): %s", warning)
    async with engine.begin() as connection:
        return await connection.run_sync(load_catalogue, records)


def main() -> None:
    parser = argparse.ArgumentParser(description="Load the shared food catalogue from its file.")
    parser.add_argument("--file", type=Path, default=DEFAULT_FILE)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = asyncio.run(_run(args.file))
    print(f"inserted {result.inserted}, updated {result.updated}, unchanged {result.unchanged}")


if __name__ == "__main__":
    main()
