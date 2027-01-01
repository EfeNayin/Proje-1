"""The shared reference catalogue: scaling a reference amount and freezing its provenance.

Pure functions, no database access. The catalogue stores nutrients for a reference amount
(100 g for every USDA record). A food logged from it gets figures scaled in Decimal and
rounded half-up to two places, and a `source` snapshot that carries everything needed to say
where the numbers came from, including the reference values themselves, so a later catalogue
update (or the row disappearing) cannot change what a past meal says.

Provider and capture method are different things. `provider` is who published the numbers
("usda_fdc"); `capture` is how the figure reached this account ("catalogue" for a search of the
shared catalogue). A future barcode or AI route will be a new capture value, not a new provider.
"""

from collections.abc import Mapping
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app.models.nutrition import CatalogFood

TWO_PLACES = Decimal("0.01")
# What the catalogue carries; the other three nutrient fields of an entry stay unknown (NULL).
CATALOG_FIELDS = ("calories", "protein_g", "carbs_g", "fat_g", "fiber_g")
ALL_FIELDS = (
    "calories",
    "protein_g",
    "carbs_g",
    "fat_g",
    "fiber_g",
    "sugar_g",
    "saturated_fat_g",
    "salt_g",
)
CAPTURE = "catalogue"
# The source's own calories are never an estimate: the same rule as a figure read off a label.
SOURCE_KCAL = "manual"


def _decimal(value: Any) -> Decimal | None:
    return None if value is None else Decimal(str(value))


def scale_nutrients(
    reference: Mapping[str, Any], ref_amount: Decimal, amount: Decimal
) -> dict[str, Decimal | None]:
    """The eight nutrient fields for `amount`, from values given for `ref_amount`.

    Unknown stays unknown: a reference field that is None is None here, a zero stays 0.
    """
    ratio = amount / ref_amount
    scaled: dict[str, Decimal | None] = {}
    for field in ALL_FIELDS:
        value = _decimal(reference.get(field))
        scaled[field] = (
            None if value is None else (value * ratio).quantize(TWO_PLACES, ROUND_HALF_UP)
        )
    return scaled


def build_source(food: CatalogFood) -> dict[str, Any]:
    """The immutable provenance snapshot stored with an entry or a saved food."""
    reference = {field: getattr(food, field) for field in CATALOG_FIELDS}
    return {
        "provider": food.provider,
        "provider_record_id": food.provider_record_id,
        "dataset": food.dataset,
        "dataset_release": food.dataset_release,
        "published_on": food.published_on.isoformat() if food.published_on else None,
        "verified_on": food.verified_on.isoformat(),
        "source_url": food.source_url,
        "license": food.source_license,
        "description": food.name_en,
        "name_tr": food.name_tr,
        "preparation": food.preparation,
        "category": food.category,
        "capture": CAPTURE,
        "reference": {
            "amount": float(food.ref_amount),
            "unit": food.ref_unit,
            "carb_basis": food.carb_basis,
            "nutrients": {f: None if v is None else float(v) for f, v in reference.items()},
        },
        "edited": False,
    }


def differs_from_source(
    source: Mapping[str, Any],
    amount: Decimal | None,
    unit: str | None,
    values: Mapping[str, Any],
) -> bool:
    """Whether `values` (eaten at `amount` `unit`) are not what the frozen reference gives.

    Compared after the same rounding the original figures went through, over all eight
    fields: a nutrient the source does not carry (sugar, salt, …) that the user filled in
    counts as a change.
    """
    reference = source["reference"]
    if amount is None or unit != reference["unit"]:
        return True
    expected = scale_nutrients(reference["nutrients"], Decimal(str(reference["amount"])), amount)
    for field in ALL_FIELDS:
        got = _decimal(values.get(field))
        got = None if got is None else got.quantize(TWO_PLACES, ROUND_HALF_UP)
        if got != expected[field]:
            return True
    return False


def with_edited_flag(
    source: Mapping[str, Any],
    amount: Decimal | None,
    unit: str | None,
    values: Mapping[str, Any],
) -> dict[str, Any]:
    """A copy of the snapshot whose `edited` says whether the figures were changed."""
    return {**source, "edited": differs_from_source(source, amount, unit, values)}
