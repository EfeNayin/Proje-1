import { Platform } from "react-native";

import { deleteDeviceJournal } from "./dietJournalStorage";

/** Erases an account's older on-device journal; used when the account itself is deleted. */
export async function forgetJournal(owner: string) {
  if (Platform.OS !== "web") await deleteDeviceJournal(owner);
}
