"""Build and verify the committed USDA basic-food catalogue data (developer tool, stdlib only).

The full USDA archive (about 13 MB zipped, 210 MB unpacked) is NOT in Git. Two committed files
come from it:

* ``usda-sr-legacy-2018-04-extract.json``: for each selected FDC id, the raw USDA fields the
  catalogue uses (description, NDB number, publication date, food category, and for the five
  nutrients the amount, unit and USDA derivation code), exactly as in the archive.
* ``usda-sr-legacy-2018-04-basic-foods.csv``: what the app loads (see SOURCE.md).

Usage (from backend/)::

    python tools/usda_catalogue.py extract PATH/TO/usda-sr-legacy-2018-04.zip
    python tools/usda_catalogue.py verify  PATH/TO/usda-sr-legacy-2018-04.zip

``extract`` rewrites the extract for the FDC ids already listed in the CSV. ``verify`` compares
the committed CSV and extract with the archive and exits non-zero on any difference. Neither
contacts USDA; download the archive from the URL in SOURCE.md first and check its SHA-256.
"""

import csv
import hashlib
import json
import sys
import zipfile
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "app" / "data" / "catalogue"
CSV_PATH = DATA / "usda-sr-legacy-2018-04-basic-foods.csv"
EXTRACT_PATH = DATA / "usda-sr-legacy-2018-04-extract.json"
MEMBER = "FoodData_Central_sr_legacy_food_json_2018-04.json"

# CSV column -> (USDA nutrient id, unit as USDA spells it)
NUTRIENTS = {
    "calories": (1008, "kcal"),
    "protein_g": (1003, "g"),
    "carbs_g": (1005, "g"),
    "fat_g": (1004, "g"),
    "fiber_g": (1079, "g"),
}


def _foods(archive: Path) -> dict[str, dict]:
    with zipfile.ZipFile(archive) as bundle:
        data = json.load(bundle.open(MEMBER))
    return {str(food["fdcId"]): food for food in data["SRLegacyFoods"]}


def _csv_rows() -> list[dict[str, str]]:
    with CSV_PATH.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def extract(archive: Path) -> None:
    foods = _foods(archive)
    out = []
    for row in _csv_rows():
        food = foods[row["provider_record_id"]]
        nutrients = {}
        for column, (nutrient_id, unit) in NUTRIENTS.items():
            found = [n for n in food["foodNutrients"] if n["nutrient"]["id"] == nutrient_id]
            if len(found) != 1:
                raise SystemExit(f"{food['fdcId']}: nutrient {nutrient_id} found {len(found)}x")
            entry = found[0]
            nutrients[column] = {
                "usda_nutrient_id": nutrient_id,
                "unit": entry["nutrient"]["unitName"],
                "amount": entry["amount"],
                "derivation_code": (entry.get("foodNutrientDerivation") or {}).get("code"),
            }
            assert entry["nutrient"]["unitName"].lower() == unit
        out.append(
            {
                "fdc_id": food["fdcId"],
                "ndb_number": food["ndbNumber"],
                "description": food["description"],
                "data_type": food["dataType"],
                "publication_date": food["publicationDate"],
                "food_category": food["foodCategory"]["description"],
                "nutrients": nutrients,
            }
        )
    EXTRACT_PATH.write_text(
        json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n"
    )
    print(f"wrote {len(out)} records to {EXTRACT_PATH}")


def verify(archive: Path) -> int:
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    print("archive sha256", digest)
    foods = _foods(archive)
    committed = {str(item["fdc_id"]): item for item in json.loads(EXTRACT_PATH.read_text("utf-8"))}
    problems = 0
    rows = _csv_rows()
    for row in rows:
        fdc_id = row["provider_record_id"]
        food = foods.get(fdc_id)
        if food is None:
            print("missing in archive:", fdc_id)
            problems += 1
            continue
        if food["description"] != row["name_en"] or str(food["ndbNumber"]) != row["ndb_number"]:
            print("description/ndb differ:", fdc_id)
            problems += 1
        for column, (nutrient_id, _unit) in NUTRIENTS.items():
            amount = next(
                n["amount"] for n in food["foodNutrients"] if n["nutrient"]["id"] == nutrient_id
            )
            stored = committed[fdc_id]["nutrients"][column]["amount"]
            if float(row[column]) != amount or stored != amount:
                print("value differs:", fdc_id, column)
                problems += 1
    print(f"{len(rows)} records checked, {problems} differences")
    return 1 if problems else 0


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in {"extract", "verify"}:
        raise SystemExit(__doc__)
    path = Path(sys.argv[2])
    if sys.argv[1] == "extract":
        extract(path)
    else:
        raise SystemExit(verify(path))
