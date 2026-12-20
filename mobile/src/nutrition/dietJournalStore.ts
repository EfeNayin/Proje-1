/**
 * The shape of the OLDER on-device diet journal (an AES-encrypted file per account).
 *
 * Nothing writes it any more: the food log lives on the server (src/nutrition/foodStore.ts).
 * These types remain so the file can still be read once and moved into the account by
 * src/nutrition/deviceTransfer.ts, and removed when an account is deleted.
 */

import type { DietGoals } from "./dietGoals";
import type { DietEntry } from "./dietJournal";
import type { CalendarDate } from "./dietWeek";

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
