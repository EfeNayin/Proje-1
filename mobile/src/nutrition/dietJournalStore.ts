/**
 * Holds the day-by-day food records the Diet screen and History > Diet both read, so that a
 * portion change or a deletion shows up in both from the one source.
 *
 * It is in-memory and starts EMPTY: the app has no food-logging backend, so nothing writes
 * records into it yet (`hydrate` is the seam for a future loader). There is one store per
 * signed-in account and only the newest account's is kept, so another account never sees the
 * previous one's records.
 */

import type { DietGoals } from "./dietGoals";
import { parsePortion, type DietEntry } from "./dietJournal";
import type { CalendarDate } from "./dietWeek";

export type DietJournalState = {
  entries: readonly DietEntry[];
  /** The targets that applied on a day, only where one was recorded. */
  targetSnapshots: Readonly<Record<CalendarDate, DietGoals>>;
};

const EMPTY: DietJournalState = { entries: [], targetSnapshots: {} };

export function createDietJournal() {
  let state: DietJournalState = EMPTY;
  const listeners = new Set<() => void>();
  const publish = (next: DietJournalState) => {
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
    /** Replaces everything with what a loader (or a test) provides. */
    hydrate(next: Partial<DietJournalState>) {
      publish({ entries: next.entries ?? [], targetSnapshots: next.targetSnapshots ?? {} });
    },
    /**
     * Sets one record's portion. The text must be a positive amount; otherwise nothing changes
     * and false is returned.
     */
    updatePortion(id: string, portionText: string): boolean {
      const portion = parsePortion(portionText);
      if (portion === null || !state.entries.some((entry) => entry.id === id)) return false;
      publish({
        ...state,
        entries: state.entries.map((entry) => (entry.id === id ? { ...entry, portion } : entry)),
      });
      return true;
    },
    /** Removes only that record. */
    remove(id: string) {
      if (!state.entries.some((entry) => entry.id === id)) return;
      publish({ ...state, entries: state.entries.filter((entry) => entry.id !== id) });
    },
  };
}

export type DietJournal = ReturnType<typeof createDietJournal>;

let current: { owner: string; journal: DietJournal } | null = null;

/** The journal of this account; asking for another account starts it afresh and drops the old one. */
export function dietJournalFor(owner: string | null): DietJournal {
  const key = owner ?? "";
  if (current === null || current.owner !== key) current = { owner: key, journal: createDietJournal() };
  return current.journal;
}
