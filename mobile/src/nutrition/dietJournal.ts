/**
 * The arithmetic behind the Diet meal journal and the History > Diet day cards.
 *
 * An entry keeps the SOURCE nutrition values for a base portion (what the provider reported,
 * kcal included). Changing the portion scales every value by the same ratio; calories are
 * never re-derived from the macros. A day's totals are always summed from the entries, never
 * stored, so editing or deleting one record can only move them one way.
 *
 * Left / Eaten: Eaten is the day's consumption of a nutrient, Left is that nutrient's target
 * minus the consumption (negative when the target is exceeded; the arithmetic stays honest).
 * Without a target there is nothing to subtract from, so Left is unknown (null), never zero.
 */

import type { Translator } from "../i18n/core";
import type { DietGoals } from "./dietGoals";
import type { CalendarDate } from "./dietWeek";

export type Nutrients = { calories: number; protein: number | null; carbs: number | null; fat: number | null };
export type NutrientKey = keyof Nutrients;
export const NUTRIENT_KEYS: readonly NutrientKey[] = ["calories", "protein", "carbs", "fat"];

export type SummaryMode = "left" | "eaten";

export const meals = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = typeof meals[number];
export const extras = ["fiber", "sugar", "saturated", "salt"] as const;
export type Extras = Partial<Record<typeof extras[number], number>>;

export function mealAt(time: string): Meal {
  const hour = Number(time.slice(0, 2));
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 22) return "dinner";
  return "snack";
}

export type DietEntry = {
  meal?: Meal;
  extras?: Extras;
  estimated?: boolean;
  id: string;
  /** The user's calendar day (YYYY-MM-DD) the food belongs to. */
  date: CalendarDate;
  name: string;
  /** "08:30" or null when no time was recorded. */
  time: string | null;
  /** What `basePortion` and `portion` count, e.g. "g" or "serving". */
  unit: string;
  /** The portion the source values in `base` are for. Always > 0. */
  basePortion: number;
  /** The portion the user ate. Always > 0. */
  portion: number;
  base: Nutrients;
  source: "manual";
};

export const MAX_PORTION = 100_000;

/** The nutrients of one entry at its current portion (source values scaled by the ratio). */
export function entryNutrients(entry: Pick<DietEntry, "portion" | "basePortion" | "base">): Nutrients {
  const ratio = entry.portion / entry.basePortion;
  return {
    calories: entry.base.calories * ratio,
    protein: entry.base.protein === null ? null : entry.base.protein * ratio,
    carbs: entry.base.carbs === null ? null : entry.base.carbs * ratio,
    fat: entry.base.fat === null ? null : entry.base.fat * ratio,
  };
}

export function dayTotals(entries: readonly DietEntry[]): Nutrients {
  const totals: Nutrients = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const entry of entries) {
    const nutrients = entryNutrients(entry);
    totals.calories += nutrients.calories;
    // A single unknown makes only that macro's daily total incomplete.
    for (const key of ["protein", "carbs", "fat"] as const) {
      const value = nutrients[key];
      const sum = totals[key];
      totals[key] = sum === null || value === null ? null : sum + value;
    }
  }
  return totals;
}

/** A typed portion ("1.5", "1,5", "150") as a number, or null if it is not a positive, finite amount. */
export function parsePortion(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+([.,]\d{1,2})?$/.test(trimmed)) return null;
  const value = Number(trimmed.replace(",", "."));
  return Number.isFinite(value) && value > 0 && value <= MAX_PORTION ? value : null;
}

/** The value one of the four summary numbers shows, or null when it cannot be computed. */
export function summaryValue(
  mode: SummaryMode,
  key: NutrientKey,
  targets: DietGoals | null,
  totals: Nutrients,
): number | null {
  const consumed = totals[key];
  if (mode === "eaten" || consumed === null) return consumed;
  const target = targets?.[key] ?? null;
  return target === null ? null : target - consumed;
}

/** Whole units; a real minus sign for a negative; an em dash for an unknown value. */
export function formatAmount(value: number | null): string {
  if (value === null) return "—";
  const rounded = Math.round(value);
  return rounded < 0 ? `−${Math.abs(rounded)}` : String(rounded);
}

/** "150", "1.5" — a portion without trailing noise. */
export function formatPortion(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function entriesOn(entries: readonly DietEntry[], date: CalendarDate): DietEntry[] {
  return entries.filter((entry) => entry.date === date);
}

export function displayEntry(entry: DietEntry, i18n: Translator) {
  const name = entry.name || i18n.t("diet.manual");
  const unit = entry.unit === "serving" ? i18n.t("diet.serving") : entry.unit;
  const number = formatPortion(entry.portion);
  const portion = (i18n.language === "tr" ? number.replace(".", ",") : number) + " " + unit;
  return { name, unit, detail: entry.time === null ? portion : portion + " · " + entry.time };
}

export function macroText(values: Nutrients, i18n: Translator) {
  return i18n.t("diet.macroDetail", {
    protein: formatAmount(values.protein), carbs: formatAmount(values.carbs), fat: formatAmount(values.fat),
  });
}

export function mealGroups(entries: readonly DietEntry[]) {
  return [...meals, undefined].map(meal => ({
    meal, rows: entries.filter(entry => entry.meal === meal),
  })).filter(group => group.rows.length > 0);
}
