/**
 * The food log as the screens see it: server data, one account at a time.
 *
 * The server is the source of truth. This store holds the days that were read, runs the
 * writes, and re-reads the days a write touched, so what is on screen is what the server has,
 * never a guess. Two rules shape it:
 *
 *  - One write at a time. A second tap while one is in flight is refused (`busy`), so a
 *    double tap can never log a food twice; a retry after a failure reuses the same request id,
 *    which the server answers with the original entry instead of a duplicate.
 *  - A failed write changes nothing on screen. The error comes back to the caller, which keeps
 *    the user's draft so nothing typed is lost.
 *
 * Only the newest read of a day may set it (a slow earlier answer is dropped), and `dispose`
 * makes everything still in flight obsolete when the account changes.
 */

import type {
  EntryPatch,
  FoodApi,
  FoodDay,
  FoodEntry,
  Meal,
  NewEntry,
} from "../api/food";
import type { CalendarDate } from "./dietWeek";

export type DayStatus = "loading" | "ready" | "failed";
export type DayState = { status: DayStatus; day: FoodDay | null; error: string | null };
export type FoodStoreState = { days: Readonly<Record<CalendarDate, DayState>>; saving: boolean };

export type Failure = { ok: false; error: string; status: number | null; busy?: boolean };
export type Success<T> = { ok: true; value: T };
export type Result<T> = Success<T> | Failure;

type Api = Pick<
  FoodApi,
  | "fetchDay"
  | "createEntry"
  | "updateEntry"
  | "deleteEntry"
  | "restoreEntry"
  | "copyEntry"
  | "repeatMeal"
>;

const EMPTY_DAY: DayState = { status: "loading", day: null, error: null };

/** The caller-facing form of any thrown error; an ApiError carries the HTTP `status`. */
export function failure(error: unknown): Failure {
  const status = (error as { status?: unknown } | null)?.status;
  return {
    ok: false,
    error: error instanceof Error && error.message ? error.message : "Something went wrong.",
    status: typeof status === "number" ? status : null,
  };
}

export function createFoodStore(api: Api, newId: () => string) {
  let state: FoodStoreState = { days: {}, saving: false };
  let disposed = false;
  const generation: Record<string, number> = {};
  const listeners = new Set<() => void>();
  const publish = (next: FoodStoreState) => {
    if (disposed) return;
    state = next;
    listeners.forEach((listener) => listener());
  };
  const setDay = (date: CalendarDate, day: DayState) =>
    publish({ ...state, days: { ...state.days, [date]: day } });

  async function loadDay(date: CalendarDate): Promise<void> {
    const request = (generation[date] = (generation[date] ?? 0) + 1);
    const previous = state.days[date] ?? EMPTY_DAY;
    // A reload keeps what is on screen; only the first read shows a spinner.
    setDay(date, { ...previous, status: previous.day ? "ready" : "loading", error: null });
    try {
      const day = await api.fetchDay(date);
      if (disposed || request !== generation[date]) return;
      setDay(date, { status: "ready", day, error: null });
    } catch (error) {
      if (disposed || request !== generation[date]) return;
      const { error: message } = failure(error);
      // A failed reload never turns a day that was read into an empty one.
      setDay(date, { status: state.days[date]?.day ? "ready" : "failed", day: state.days[date]?.day ?? null, error: message });
    }
  }

  /** Runs one write; refuses while another is running; re-reads the days it touched. */
  async function write<T>(touched: (value: T) => CalendarDate[], action: () => Promise<T>): Promise<Result<T>> {
    if (state.saving || disposed) {
      return { ok: false, error: "Another change is still being saved.", status: null, busy: true };
    }
    publish({ ...state, saving: true });
    try {
      const value = await action();
      if (disposed) return { ok: true, value };
      publish({ ...state, saving: false });
      await Promise.all([...new Set(touched(value))].map(loadDay));
      return { ok: true, value };
    } catch (error) {
      publish({ ...state, saving: false });
      return failure(error);
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Account change or sign-out: nothing still in flight may touch the screen again. */
    dispose() {
      disposed = true;
      listeners.clear();
    },
    loadDay,
    newRequestId: newId,

    add: (body: NewEntry) =>
      write<FoodEntry>((entry) => [entry.log_date], () => api.createEntry(body)),

    /** `from` is the day the entry was on before the edit, in case the edit moves it. */
    update: (entry: FoodEntry, patch: EntryPatch) =>
      write<FoodEntry>(
        (updated) => [entry.log_date, updated.log_date],
        () => api.updateEntry(entry.id, patch),
      ),

    remove: (entry: FoodEntry) =>
      write<void>(
        () => [entry.log_date],
        () => api.deleteEntry(entry.id),
      ),

    /** Undo of `remove`. Only the id goes up: the values and source are the server's own. */
    restore: (entry: FoodEntry, requestId: string = newId()) =>
      write<FoodEntry>(
        (restored) => [restored.log_date],
        () => api.restoreEntry(entry.id, { request_id: requestId }),
      ),

    copy: (entry: FoodEntry, targetDate: CalendarDate, requestId: string = newId()) =>
      write<FoodEntry>(
        (copy) => [copy.log_date],
        () => api.copyEntry(entry.id, { request_id: requestId, target_date: targetDate }),
      ),

    /** Puts a whole meal of one day onto another, in one all-or-nothing request. */
    repeat: (
      source: { date: CalendarDate; meal: Meal },
      target: { date: CalendarDate; meal?: Meal },
      requestId: string = newId(),
    ) =>
      write<FoodEntry[]>(
        () => [target.date],
        () =>
          api.repeatMeal({
            request_id: requestId,
            source_date: source.date,
            source_meal: source.meal,
            target_date: target.date,
            target_meal: target.meal,
          }),
      ),
  };
}

export type FoodStore = ReturnType<typeof createFoodStore>;

/** One store per signed-in account; switching accounts disposes the previous one. */
export function createFoodStoreRegistry(make: () => FoodStore) {
  let current: { owner: string | null; store: FoodStore } | null = null;
  return {
    reset() {
      current?.store.dispose();
      current = null;
    },
    forOwner(owner: string | null): FoodStore {
      if (!current || current.owner !== owner) {
        current?.store.dispose();
        current = { owner, store: make() };
      }
      return current.store;
    },
  };
}
