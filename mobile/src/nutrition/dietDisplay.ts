/**
 * How a server food-log day and its entries are shown on the Diet and History screens.
 * Pure text and number shaping, no React: what each helper returns for unknown values (an em
 * dash, never 0) is pinned by tests/diet-display.test.cjs.
 */

import type { DayGoals, DayTotals, FoodEntry } from "../api/food";
import type { Translator } from "../i18n/core";
import type { DietGoals } from "./dietGoals";
import { formatAmount, type Nutrients } from "./dietJournal";
import { hasDifferences, type TransferState, type TransferTotals } from "./deviceTransfer";

/** The four numbers the summary card shows; unknown stays null. */
export function totalsToNutrients(totals: DayTotals): Nutrients {
  return {
    calories: totals.calories,
    protein: totals.protein_g,
    carbs: totals.carbs_g,
    fat: totals.fat_g,
  };
}

/** The day's goals, or null when the server has none for it. */
export function goalsOf(goals: DayGoals): DietGoals | null {
  if (goals.source === "none") return null;
  return {
    calories: goals.calorie_goal,
    protein: goals.protein_goal_g,
    carbs: goals.carb_goal_g,
    fat: goals.fat_goal_g,
  };
}

/** "08:30" in the account's timezone, or null when no time was recorded. */
export function clockTime(eatenAt: string | null, timeZone: string | null): string | null {
  if (!eatenAt) return null;
  const instant = new Date(eatenAt);
  if (Number.isNaN(instant.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: timeZone ?? undefined,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(instant);
  } catch {
    return null;
  }
}

/** "150 g", "2 servings"; empty when no amount was recorded. */
export function amountText(entry: Pick<FoodEntry, "amount" | "unit">, i18n: Translator): string {
  if (entry.amount === null || entry.unit === null) return "";
  const number = String(Math.round(entry.amount * 100) / 100);
  const shown = i18n.language === "tr" ? number.replace(".", ",") : number;
  return `${shown} ${entry.unit === "serving" ? i18n.t("diet.serving") : entry.unit}`;
}

/** "30P  50C  —F": unknown macros are dashes. */
export function macroLine(entry: Pick<FoodEntry, "protein_g" | "carbs_g" | "fat_g">, i18n: Translator): string {
  return i18n.t("diet.macroDetail", {
    protein: formatAmount(entry.protein_g),
    carbs: formatAmount(entry.carbs_g),
    fat: formatAmount(entry.fat_g),
  });
}

/** The second line of an entry: amount · time · macros. */
export function entryDetail(entry: FoodEntry, i18n: Translator, timeZone: string | null): string {
  return [amountText(entry, i18n), clockTime(entry.eaten_at, timeZone), macroLine(entry, i18n)]
    .filter((part): part is string => !!part)
    .join(" · ");
}

export const entryTitle = (entry: Pick<FoodEntry, "name">, i18n: Translator): string =>
  entry.name?.trim() ? entry.name : i18n.t("diet.manual");

/** The banner for the device-journal transfer, or null when there is nothing to say. */
export function transferNotice(
  state: TransferState,
  i18n: Translator,
): { text: string; retry: boolean; busy: boolean; discard: boolean } | null {
  if (state.phase === "running") return { text: i18n.t("diet.transferRunning"), retry: false, busy: true, discard: false };
  if (state.phase === "failed") return { text: i18n.t("diet.transferFailed"), retry: true, busy: false, discard: false };
  if (state.phase !== "done") return null;
  const totals: TransferTotals = state.totals;
  const moved = totals.entriesCreated + totals.foodsCreated;
  const lines: string[] = [];
  if (totals.entriesCreated > 0) lines.push(i18n.t("diet.transferDone", { count: totals.entriesCreated }));
  if (totals.entriesConflicting > 0) lines.push(i18n.t("diet.transferConflicts", { count: totals.entriesConflicting }));
  if (totals.entriesAdjusted > 0) lines.push(i18n.t("diet.transferAdjusted", { count: totals.entriesAdjusted }));
  // Entries that differ keep the phone copy until the user deletes it; say so, and afterwards
  // say where the original values are.
  if (hasDifferences(totals)) lines.push(i18n.t(state.localKept ? "diet.transferKept" : "diet.transferDiscarded"));
  if (moved === 0 && lines.length === 0) return null;
  return { text: lines.join(" "), retry: false, busy: false, discard: state.localKept };
}
