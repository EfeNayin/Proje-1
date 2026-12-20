import type { DietGoals } from "./dietGoals";
import { parsePortion, type DietEntry } from "./dietJournal";
import type { CalendarDate } from "./dietWeek";
import { foodKey } from "./manualFood";

export type LibraryFood = { food: DietEntry; saved: boolean; favorite: boolean };
export type DietJournalState = {
  library: readonly LibraryFood[];
  entries: readonly DietEntry[];
  targetSnapshots: Readonly<Record<CalendarDate, DietGoals>>;
};

export interface JournalStorage {
  read(): Promise<DietJournalState | null>;
  write(next: DietJournalState): Promise<void>;
}

const EMPTY: DietJournalState = { library: [], entries: [], targetSnapshots: {} };
type Status = "idle" | "loading" | "ready" | "failed";

export function createDietJournal(storage?: JournalStorage) {
  let state: DietJournalState & { status: Status; saving: boolean } = {
    ...EMPTY, status: storage ? "idle" : "ready", saving: false,
  };
  const listeners = new Set<() => void>();
  const publish = (next: typeof state) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  // Only publish new food data after the durable write succeeds. On failure the
  // previous snapshot stays visible and the caller retains the user's draft.
  async function commit(next: DietJournalState) {
    if (state.saving || state.status !== "ready") return false;
    if (storage) {
      publish({ ...state, saving: true });
      try {
        await storage.write(next);
      } catch {
        publish({ ...state, saving: false });
        return false;
      }
    }
    publish({ ...next, status: "ready", saving: false });
    return true;
  }

  function libraryWith(food: DietEntry, change: Partial<Pick<LibraryFood, "saved" | "favorite">>) {
    const key = foodKey(food);
    const previous = state.library.find(item => foodKey(item.food) === key);
    const others = state.library.filter(item => foodKey(item.food) !== key);
    const item = { saved: false, favorite: false, ...previous, food, ...change };
    return item.saved || item.favorite ? [item, ...others] : others;
  }

  function snapshot(): DietJournalState {
    return { entries: state.entries, targetSnapshots: state.targetSnapshots, library: state.library };
  }

  // Batch inserts (repeat a meal), replacement and a saved-food copy share one disk commit.
  async function log(rows: readonly DietEntry[], goals: DietGoals | null, edit = false, save = false) {
    if (!rows.length || (edit && rows.length !== 1)) return false;
    const first = rows[0];
    if (rows.some(row => row.date !== first.date) || new Set(rows.map(row => row.id)).size !== rows.length) return false;
    const ids = new Set(state.entries.map(row => row.id));
    if (edit ? !state.entries.some(row => row.id === first.id && row.date === first.date)
             : rows.some(row => ids.has(row.id))) return false;
    const targetSnapshots = goals && !state.targetSnapshots[first.date]
      ? { ...state.targetSnapshots, [first.date]: { ...goals } } : state.targetSnapshots;
    return commit({
      entries: edit ? state.entries.map(row => row.id === first.id ? first : row) : [...state.entries, ...rows],
      targetSnapshots,
      library: save && first.name ? libraryWith(first, { saved: true }) : state.library,
    });
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async load() {
      if (!storage || state.status === "ready" || state.status === "loading") return;
      publish({ ...state, status: "loading" });
      try {
        const data = await storage.read();
        publish({ ...EMPTY, ...data, status: "ready", saving: false });
      } catch {
        publish({ ...state, status: "failed" });
      }
    },
    hydrate(next: Partial<DietJournalState>) {
      if (storage) throw new Error("Cannot replace a persistent journal");
      publish({ ...state, library: next.library ?? [], entries: next.entries ?? [], targetSnapshots: next.targetSnapshots ?? {} });
    },
    add: (entry: DietEntry, goals: DietGoals | null) => log([entry], goals),
    log,
    setLibrary(food: DietEntry, flags: Partial<Pick<LibraryFood, "saved" | "favorite">>) {
      if (!food.name) return Promise.resolve(false);
      return commit({ ...snapshot(), library: libraryWith(food, flags) });
    },
    // An old toast cannot roll back later changes or another session.
    async reversible(action: () => Promise<boolean>) {
      if (state.saving || state.status !== "ready") return null;
      const before = snapshot();
      if (!await action()) return null;
      const expected = state;
      return async () => state === expected && commit(before);
    },
    async updatePortion(id: string, portionText: string) {
      const portion = parsePortion(portionText);
      if (portion === null || !state.entries.some((entry) => entry.id === id)) return false;
      return commit({
        library: state.library, targetSnapshots: state.targetSnapshots,
        entries: state.entries.map((entry) => (entry.id === id ? { ...entry, portion } : entry)),
      });
    },
    async remove(id: string) {
      const row = state.entries.find((entry) => entry.id === id);
      if (!row) return false;
      const entries = state.entries.filter((entry) => entry.id !== id);
      const targetSnapshots = { ...state.targetSnapshots };
      if (!entries.some((entry) => entry.date === row.date)) delete targetSnapshots[row.date];
      return commit({ entries, targetSnapshots, library: state.library });
    },
  };
}

export type DietJournal = ReturnType<typeof createDietJournal>;

export function createJournalRegistry(storageFor?: (owner: string) => JournalStorage) {
  let current: { owner: string | null; journal: DietJournal } | null = null;
  return {
    reset() { current = null; },
    forOwner(owner: string | null) {
      if (!current || current.owner !== owner) {
        current = { owner, journal: createDietJournal(owner ? storageFor?.(owner) : undefined) };
      }
      return current.journal;
    },
  };
}
