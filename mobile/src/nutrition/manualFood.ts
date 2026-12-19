import { parsePortion, type DietEntry, type Nutrients } from "./dietJournal";

export type FoodDraft = {
  name: string;
  unit: "serving" | "g" | "ml";
  portion: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
};

export const blankFood: FoodDraft = {
  name: "", unit: "serving", portion: "1", calories: "", protein: "", carbs: "", fat: "",
};

function amount(raw: string, max: number) {
  if (!/^\d+([.,]\d{1,2})?$/.test(raw.trim())) return null;
  const n = Number(raw.trim().replace(",", "."));
  return n <= max ? n : null;
}

export type ManualFood = Pick<DietEntry, "source" | "name" | "unit" | "basePortion" | "portion" | "base">;

export function parseFood(draft: FoodDraft): ManualFood | null {
  const total = draft.unit === "serving";
  const portion = parsePortion(draft.portion);
  const calories = amount(draft.calories, total ? 100_000 : 2_000);
  const name = draft.name.trim();
  if (calories === null || portion === null || name.length > 80 || /[\r\n]/.test(name)) return null;
  const base: Nutrients = { calories, protein: null, carbs: null, fat: null };
  for (const key of ["protein", "carbs", "fat"] as const) {
    if (draft[key].trim() === "") continue;
    const n = amount(draft[key], total ? 10_000 : draft.unit === "g" ? 100 : 200);
    if (n === null) return null;
    base[key] = n;
  }
  return { name, unit: draft.unit, base, portion, basePortion: total ? 1 : 100, source: "manual" };
}

// A recent portion is a starting point for a new record, never a reference to the old one.
export function draftFromEntry(entry: DietEntry): FoodDraft {
  const text = (n: number | null) => n === null ? "" : String(n);
  return {
    name: entry.name, unit: entry.unit === "g" || entry.unit === "ml" ? entry.unit : "serving",
    portion: text(entry.portion), calories: text(entry.base.calories),
    protein: text(entry.base.protein), carbs: text(entry.base.carbs), fat: text(entry.base.fat),
  };
}

export function recentFoods(entries: readonly DietEntry[]) {
  const seen = new Set<string>();
  const recent: DietEntry[] = [];
  for (let i = entries.length - 1; i >= 0 && recent.length < 8; i--) {
    const entry = entries[i];
    if (!entry.name) continue;
    const key = JSON.stringify([entry.name, entry.unit, entry.base]);
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(entry);
  }
  return recent;
}
