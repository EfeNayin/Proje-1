/**
 * Moving the older, device-only diet journal into the signed-in account.
 *
 * Before the food log lived on the server, entries and saved foods were kept in an encrypted
 * file on the phone (src/nutrition/dietJournalStorage.ts). This reads that file for the
 * CURRENT account only and sends it to POST /nutrition/import in chunks.
 *
 * The rules that make it safe to run more than once, or half-way, or on the wrong phone:
 *
 *  - Nothing local is deleted until the server has confirmed every chunk (`persisted: true`).
 *    A network error, a refusal, a sign-out or a new sign-in part-way leaves the file exactly as
 *    it was, and the next run starts over. Sending a chunk again is harmless: every entry
 *    carries a stable `source_ref` ("device:<id>"), and the server answers "unchanged" for one it
 *    already has.
 *  - If the server already holds an entry under the same reference with DIFFERENT content
 *    (the user edited it after an earlier, interrupted transfer), the server's version stays and
 *    the entry is counted as `conflicting`; it is never overwritten from the phone.
 *  - Values are sent as they were recorded: source calories are kept (scaled to the portion
 *    eaten, never re-derived from macros), a macro that was never entered stays unknown, and an
 *    old zero-calorie entry is sent as it is. `estimated` entries are marked as estimates.
 *  - No consumption time is invented: the recorded "HH:MM" is passed on, and an entry without
 *    one has none.
 */

import type { ImportEntry, ImportRequest, ImportResult, UserFoodInput } from "../api/food";
import type { DietEntry } from "./dietJournal";
import { entryNutrients } from "./dietJournal";
import type { DietJournalState } from "./dietJournalStore";

export const ENTRIES_PER_CHUNK = 300;
export const FOODS_PER_CHUNK = 500;
export const GOALS_PER_CHUNK = 400;

const UNITS = new Set(["g", "ml", "serving"]);
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const scaled = (value: number | undefined, ratio: number): number | null =>
  value === undefined || value === null ? null : round2(value * ratio);

type Unit = "g" | "ml" | "serving";
const unitOf = (unit: string): Unit | null => (UNITS.has(unit) ? (unit as Unit) : null);

/** Old extras (fiber, sugar, saturated, salt) → the server's names, scaled by `ratio`. */
function extrasOf(entry: DietEntry, ratio: number) {
  return {
    fiber_g: scaled(entry.extras?.fiber, ratio),
    sugar_g: scaled(entry.extras?.sugar, ratio),
    saturated_fat_g: scaled(entry.extras?.saturated, ratio),
    salt_g: scaled(entry.extras?.salt, ratio),
  };
}

export function toImportEntry(entry: DietEntry): ImportEntry {
  const eaten = entryNutrients(entry);
  const unit = unitOf(entry.unit);
  return {
    source_ref: `device:${entry.id}`,
    log_date: entry.date,
    time: entry.time,
    meal: entry.meal ?? null,
    name: entry.name.trim() === "" ? null : entry.name,
    amount: unit ? round2(entry.portion) : null,
    unit,
    calories: round2(eaten.calories),
    protein_g: eaten.protein === null ? null : round2(eaten.protein),
    carbs_g: eaten.carbs === null ? null : round2(eaten.carbs),
    fat_g: eaten.fat === null ? null : round2(eaten.fat),
    ...extrasOf(entry, entry.portion / entry.basePortion),
    kcal_source: entry.estimated ? "computed" : "manual",
  };
}

/** A saved food: its source values for its own base portion, as written. */
export function toImportFood(food: DietEntry, favorite: boolean): UserFoodInput {
  const unit = unitOf(food.unit) ?? "serving";
  return {
    name: food.name,
    ref_amount: unitOf(food.unit) ? food.basePortion : 1,
    ref_unit: unit,
    calories: round2(food.base.calories),
    protein_g: food.base.protein === null ? null : round2(food.base.protein),
    carbs_g: food.base.carbs === null ? null : round2(food.base.carbs),
    fat_g: food.base.fat === null ? null : round2(food.base.fat),
    ...extrasOf(food, 1),
    kcal_source: food.estimated ? "computed" : "manual",
    is_favorite: favorite,
  };
}

const chunked = <T>(items: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

const empty = (): ImportRequest => ({ foods: [], entries: [], day_goals: [] });

/** The request chunks for a whole journal: saved foods, then day goals, then entries by day. */
export function planTransfer(state: DietJournalState): ImportRequest[] {
  const foods = state.library
    .filter((item) => item.food.name.trim() !== "" && (item.saved || item.favorite))
    .map((item) => toImportFood(item.food, item.favorite));
  const goals = Object.entries(state.targetSnapshots).map(([log_date, goal]) => ({
    log_date,
    calorie_goal: goal.calories,
    protein_goal_g: goal.protein,
    carb_goal_g: goal.carbs,
    fat_goal_g: goal.fat,
  }));
  const entries = [...state.entries]
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1))
    .map(toImportEntry);
  return [
    ...chunked(foods, FOODS_PER_CHUNK).map((chunk) => ({ ...empty(), foods: chunk })),
    ...chunked(goals, GOALS_PER_CHUNK).map((chunk) => ({ ...empty(), day_goals: chunk })),
    ...chunked(entries, ENTRIES_PER_CHUNK).map((chunk) => ({ ...empty(), entries: chunk })),
  ];
}

export type TransferTotals = {
  entriesCreated: number;
  entriesUnchanged: number;
  entriesConflicting: number;
  entriesAdjusted: number;
  foodsCreated: number;
  foodsMatched: number;
};

const NO_TRANSFER: TransferTotals = {
  entriesCreated: 0,
  entriesUnchanged: 0,
  entriesConflicting: 0,
  entriesAdjusted: 0,
  foodsCreated: 0,
  foodsMatched: 0,
};

export type TransferOutcome =
  /** Nothing was stored on this phone for this account. */
  | { status: "none" }
  /** Everything is on the server and the local copy was deleted. */
  | { status: "done"; totals: TransferTotals; localDeleted: boolean }
  /** Something went wrong; the local copy is untouched and a retry is safe. */
  | { status: "failed"; error: string }
  /** The account changed while it ran; the local copy is untouched. */
  | { status: "cancelled" };

export type TransferDeps = {
  /** The device journal of the account this run is for. */
  read: () => Promise<DietJournalState | null>;
  send: (chunk: ImportRequest) => Promise<ImportResult>;
  /** Deletes the local copy. Called only after every chunk was confirmed. */
  removeLocal: () => Promise<void>;
  /** False once the signed-in account is no longer the one this run started for. */
  isCurrent: () => boolean;
};

export async function transferDeviceJournal(deps: TransferDeps): Promise<TransferOutcome> {
  let state: DietJournalState | null;
  try {
    state = await deps.read();
  } catch (error) {
    return { status: "failed", error: messageOf(error) };
  }
  if (state === null) return { status: "none" };

  const totals: TransferTotals = {
    entriesCreated: 0,
    entriesUnchanged: 0,
    entriesConflicting: 0,
    entriesAdjusted: 0,
    foodsCreated: 0,
    foodsMatched: 0,
  };
  for (const chunk of planTransfer(state)) {
    if (!deps.isCurrent()) return { status: "cancelled" };
    let result: ImportResult;
    try {
      result = await deps.send(chunk);
    } catch (error) {
      return deps.isCurrent() ? { status: "failed", error: messageOf(error) } : { status: "cancelled" };
    }
    if (!result || result.persisted !== true) {
      return { status: "failed", error: "The server did not confirm the transfer." };
    }
    totals.entriesCreated += result.entries_created;
    totals.entriesUnchanged += result.entries_unchanged;
    totals.entriesConflicting += result.entries_conflicting.length;
    totals.entriesAdjusted += result.entries_adjusted;
    totals.foodsCreated += result.foods_created;
    totals.foodsMatched += result.foods_matched;
  }

  if (!deps.isCurrent()) return { status: "cancelled" };
  try {
    await deps.removeLocal();
  } catch {
    // Everything is on the server; a leftover local file only means the next run finds
    // everything "unchanged" and tries to delete it again.
    return { status: "done", totals, localDeleted: false };
  }
  return { status: "done", totals, localDeleted: true };
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong.";
}

// ───────────────────────── one run per account at a time ─────────────────────────

export type TransferState =
  | { phase: "idle" }
  | { phase: "running" }
  | { phase: "done"; totals: TransferTotals }
  | { phase: "failed"; error: string };

/**
 * Observable, single-flight wrapper for the current account. `start` is safe to call from every
 * focus: while a run is in flight it returns that run, and after a success it does nothing.
 */
export function createTransferRunner(makeDeps: (owner: string) => TransferDeps) {
  let state: TransferState = { phase: "idle" };
  let owner: string | null = null;
  let inflight: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: TransferState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Sign-out / account switch: forget the result; whatever is in flight will report "cancelled". */
    reset() {
      owner = null;
      inflight = null;
      publish({ phase: "idle" });
    },
    start(forOwner: string): Promise<void> {
      if (owner !== forOwner) {
        owner = forOwner;
        inflight = null;
        publish({ phase: "idle" });
      }
      if (inflight) return inflight;
      if (state.phase === "done") return Promise.resolve();
      const run = (async () => {
        publish({ phase: "running" });
        const deps = makeDeps(forOwner);
        const outcome = await transferDeviceJournal({ ...deps, isCurrent: () => owner === forOwner && deps.isCurrent() });
        if (owner !== forOwner) return;
        if (outcome.status === "done") publish({ phase: "done", totals: outcome.totals });
        else if (outcome.status === "none") publish({ phase: "done", totals: NO_TRANSFER });
        else if (outcome.status === "failed") publish({ phase: "failed", error: outcome.error });
        else publish({ phase: "idle" });
      })().finally(() => {
        if (owner === forOwner) inflight = null;
      });
      inflight = run;
      return run;
    },
  };
}
