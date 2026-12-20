import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import type { DietJournalState, JournalStorage } from "./dietJournalStore";

// A logout followed immediately by another login must wait for the previous
// disk operation, even when a fresh journal instance is created.
let pending: Promise<void> = Promise.resolve();
function serial<T>(action: () => Promise<T>) {
  const result = pending.then(action);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

function location(owner: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(owner)) throw new Error("Invalid journal owner");
  const name = "diet.v1." + owner;
  return { name, dir: new Directory(Paths.document, name) };
}

function snapshots(dir: Directory) {
  if (!dir.exists) return [];
  return dir.list()
    .filter((f): f is File => f instanceof File && /^\d+\.sealed$/.test(f.name))
    .sort((a, b) => parseInt(b.name, 10) - parseInt(a.name, 10));
}

async function readFile(file: File, key: AESEncryptionKey): Promise<DietJournalState> {
  const bytes = await aesDecryptAsync(AESSealedData.fromCombined(await file.bytes()), key);
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(data.entries) || !data.targetSnapshots) throw new Error("Invalid journal");
  return data;
}

export function deviceJournal(owner: string): JournalStorage {
  let revision = 0;
  return {
    read: () => serial(async () => {
      const { name, dir } = location(owner);
      const [file] = snapshots(dir);
      if (!file) return null;
      const encoded = await SecureStore.getItemAsync(name);
      if (!encoded) throw new Error("Journal locked");
      const data = await readFile(file, await AESEncryptionKey.import(encoded, "base64"));
      revision = parseInt(file.name, 10);
      return data;
    }),
    write: (next) => serial(async () => {
      const { name, dir } = location(owner);
      const previous = snapshots(dir);
      if ((previous.length ? parseInt(previous[0].name, 10) : 0) !== revision) {
        throw new Error("Stale journal");
      }
      const encoded = await SecureStore.getItemAsync(name);
      if (!encoded && previous.length) throw new Error("Journal locked");
      const key = encoded ? await AESEncryptionKey.import(encoded, "base64") : await AESEncryptionKey.generate();
      if (!encoded) {
        await SecureStore.setItemAsync(name, await key.encoded("base64"), {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
      }
      const data = await aesEncryptAsync(new TextEncoder().encode(JSON.stringify(next)), key);
      if (!dir.exists) dir.create();
      // A partial write is never the active snapshot. Verify it before the same-directory rename.
      const temp = new File(dir, "pending");
      temp.create({ overwrite: true });
      temp.write(await data.combined());
      await readFile(temp, key);
      temp.move(new File(dir, String(revision + 1) + ".sealed"));
      revision++;
      for (const file of previous) {
        try { file.delete(); } catch { /* Retry cleanup after the next commit. */ }
      }
    }),
  };
}

export function deleteDeviceJournal(owner: string) {
  return serial(async () => {
    const { name, dir } = location(owner);
    try {
      await SecureStore.deleteItemAsync(name);
    } finally {
      if (dir.exists) dir.delete();
    }
  });
}
