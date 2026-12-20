import { Platform } from "react-native";
import { createJournalRegistry } from "./dietJournalStore";
import { deleteDeviceJournal, deviceJournal } from "./dietJournalStorage";

// Like authentication, the development browser preview is memory-only.
const registry = createJournalRegistry(Platform.OS === "web" ? undefined : deviceJournal);
export const dietJournalFor = registry.forOwner;
export const resetJournalSession = registry.reset;
export async function forgetJournal(owner: string) {
  if (Platform.OS !== "web") await deleteDeviceJournal(owner);
}
