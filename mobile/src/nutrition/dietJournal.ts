/**
 * Shared bits of the Diet summary, and the shape of the OLDER on-device journal.
 *
 * Left / Eaten: Eaten is the day's consumption of a nutrient, Left is that nutrient's target
 * minus the consumption (negative when the target is exceeded; the arithmetic stays honest).
 * Without a target there is nothing to subtract from, so Left is unknown (null), never zero.
 *
 * `DietEntry` and `entryNutrients` describe what the previous, device-only journal stored
 * (src/nutrition/dietJournalStorage.ts). Nothing writes that format any more; it is read once,
 * by src/nutrition/deviceTransfer.ts, to move an account's entries to the server.
 */

import type { DietGoals } from "./dietGoals";
import type { CalendarDate } from "./dietWeek";

/** The four numbers of the summary card. Unknown is null; it is never shown or summed as 0. */
export type Nutrients = {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
};
export type NutrientKey = keyof Nutrients;
export const NUTRIENT_KEYS: readonly NutrientKey[] = ["calories", "protein", "carbs", "fat"];

export type SummaryMode = "left" | "eaten";

export const meals = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = typeof meals[number];
export const extras = ["fiber", "sugar", "saturated", "salt"] as const;
export type Extras = Partial<Record<typeof extras[number], number>>;

/** What the old device journal stored per entry: calories were always known there. */
export type LegacyNutrients = { calories: number; protein: number | null; carbs: number | null; fat: number | null };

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
  base: LegacyNutrients;
  source: "manual";
};

/** The nutrients of one old entry at its current portion (source values scaled by the ratio). */
export function entryNutrients(entry: Pick<DietEntry, "portion" | "basePortion" | "base">): LegacyNutrients {
  const ratio = entry.portion / entry.basePortion;
  return {
    calories: entry.base.calories * ratio,
    protein: entry.base.protein === null ? null : entry.base.protein * ratio,
    carbs: entry.base.carbs === null ? null : entry.base.carbs * ratio,
    fat: entry.base.fat === null ? null : entry.base.fat * ratio,
  };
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
