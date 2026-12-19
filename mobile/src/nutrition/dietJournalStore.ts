import type { DietGoals } from "./dietGoals";
import { parsePortion, type DietEntry } from "./dietJournal";
import type { CalendarDate } from "./dietWeek";

export type DietJournalState = {
  entries: readonly DietEntry[];
  targetSnapshots: Readonly<Record<CalendarDate, DietGoals>>;
};

export interface JournalStorage {
  read(): Promise<DietJournalState | null>;
  write(next: DietJournalState): Promise<void>;
}

const EMPTY: DietJournalState = { entries: [], targetSnapshots: {} };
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
        publish({ ...(data ?? EMPTY), status: "ready", saving: false });
      } catch {
        publish({ ...state, status: "failed" });
      }
    },
    hydrate(next: Partial<DietJournalState>) {
      if (storage) throw new Error("Cannot replace a persistent journal");
      publish({ ...state, entries: next.entries ?? [], targetSnapshots: next.targetSnapshots ?? {} });
    },
    async add(entry: DietEntry, goals: DietGoals | null) {
      if (state.entries.some((row) => row.id === entry.id)) return false;
      const targetSnapshots = goals && !state.targetSnapshots[entry.date]
        ? { ...state.targetSnapshots, [entry.date]: { ...goals } }
        : state.targetSnapshots;
      return commit({ entries: [...state.entries, entry], targetSnapshots });
    },
    async updatePortion(id: string, portionText: string) {
      const portion = parsePortion(portionText);
      if (portion === null || !state.entries.some((entry) => entry.id === id)) return false;
      return commit({
        targetSnapshots: state.targetSnapshots,
        entries: state.entries.map((entry) => (entry.id === id ? { ...entry, portion } : entry)),
      });
    },
    async remove(id: string) {
      const row = state.entries.find((entry) => entry.id === id);
      if (!row) return false;
      const entries = state.entries.filter((entry) => entry.id !== id);
      const targetSnapshots = { ...state.targetSnapshots };
      if (!entries.some((entry) => entry.date === row.date)) delete targetSnapshots[row.date];
      return commit({ entries, targetSnapshots });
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
