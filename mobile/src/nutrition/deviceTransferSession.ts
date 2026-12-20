import { Platform } from "react-native";

import { foodApi } from "../api/food";
import { createTransferRunner } from "./deviceTransfer";
import { deleteDeviceJournal, deviceJournal } from "./dietJournalStorage";

// The development browser preview never had a device journal (it was memory-only), so there
// is nothing there to move.
export const deviceTransfer = createTransferRunner((owner) => {
  const storage = Platform.OS === "web" ? null : deviceJournal(owner);
  return {
    read: async () => (storage ? storage.read() : null),
    send: foodApi.importChunk,
    removeLocal: () => deleteDeviceJournal(owner),
    isCurrent: () => true,
  };
});
