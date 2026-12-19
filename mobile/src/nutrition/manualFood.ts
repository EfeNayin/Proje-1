import { extras, parsePortion, type Extras, type DietEntry, type Nutrients } from "./dietJournal";

export type FoodDraft = Partial<Record<keyof Extras, string>> & {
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

export type ManualFood = Pick<DietEntry, "source" | "name" | "unit" | "basePortion" | "portion" | "base" | "extras" | "estimated">;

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
  const detail: Extras = {};
  for (const key of extras) {
    const raw = draft[key]?.trim();
    if (!raw) continue;
    const n = amount(raw, total ? 10_000 : draft.unit === "g" ? 100 : 200);
    if (n === null) return null;
    detail[key] = n;
  }
  return { name, unit: draft.unit, ...(Object.keys(detail).length ? { extras: detail } : {}), base, portion, basePortion: total ? 1 : 100, source: "manual" };
}

// A recent portion is a starting point for a new record, never a reference to the old one.
export function draftFromEntry(entry: DietEntry): FoodDraft {
  const text = (n: number | null) => n === null ? "" : String(n);
  return {
    ...Object.fromEntries(Object.entries(entry.extras ?? {}).map(([k, v]) => [k, String(v)])),
    name: entry.name, unit: entry.unit === "g" || entry.unit === "ml" ? entry.unit : "serving",
    portion: text(entry.portion), calories: text(entry.base.calories),
    protein: text(entry.base.protein), carbs: text(entry.base.carbs), fat: text(entry.base.fat),
  };
}

export function recentFoods(entries: readonly DietEntry[], limit = 8) {
  const seen = new Set<string>();
  const recent: DietEntry[] = [];
  for (let i = entries.length - 1; i >= 0 && recent.length < limit; i--) {
    const entry = entries[i];
    if (!entry.name) continue;
    const key = foodKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(entry);
  }
  return recent;
}

export function foodKey(entry: DietEntry) {
  return JSON.stringify([entry.name, entry.unit, entry.basePortion, entry.base, entry.extras ?? null, !!entry.estimated]);
}

export function searchKey(name: string) {
  return name.trim().toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// A manual estimate is opt-in on existing entries and never replaces label kcal.
export function macroCalories(draft: FoodDraft) {
  const p = amount(draft.protein, 10_000);
  const c = amount(draft.carbs, 10_000);
  const f = amount(draft.fat, 10_000);
  if (p === null || c === null || f === null) return null;
  return Math.round((4 * (p + c) + 9 * f) * 100) / 100;
}

export function previewFood(draft: FoodDraft, auto: boolean) {
  if (!auto || draft.unit !== "serving") return parseFood(draft);
  const kcal = macroCalories(draft);
  if (kcal === null) return null;
  const food = parseFood({ ...draft, calories: String(kcal) });
  return food && { ...food, estimated: true };
}
