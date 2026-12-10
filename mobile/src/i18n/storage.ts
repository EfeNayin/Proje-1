/**
 * Where the UI language choice is kept. Only LANGUAGE_STORAGE_KEY is touched.
 *
 * Native: expo-secure-store (as the other per-device preferences). Web: the
 * dev-only SecureStore stand-in is in-memory on purpose (auth tokens), so this
 * harmless UI setting alone may use localStorage, guarded for SSR and for
 * browsers that block storage. Signing out does not clear this key.
 */

import { LANGUAGE_STORAGE_KEY, type Language, type PreferenceStorage } from "./core";

type SecureStoreLike = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

export function secureStoreStorage(store: SecureStoreLike): PreferenceStorage {
  return {
    read: () => store.getItemAsync(LANGUAGE_STORAGE_KEY),
    write: (value: Language) => store.setItemAsync(LANGUAGE_STORAGE_KEY, value),
    remove: () => store.deleteItemAsync(LANGUAGE_STORAGE_KEY),
  };
}

type WebStorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** `getStorage` may return null (SSR) or throw (blocked storage); both are handled. */
export function webStorage(getStorage: () => WebStorageLike | null | undefined): PreferenceStorage {
  const withStorage = <T,>(action: (storage: WebStorageLike) => T): Promise<T> =>
    new Promise<T>((resolve) => {
      const storage = getStorage();
      if (!storage) throw new Error("Web storage is unavailable");
      resolve(action(storage));
    });
  return {
    read: () => withStorage((storage) => storage.getItem(LANGUAGE_STORAGE_KEY)),
    write: (value) => withStorage((storage) => storage.setItem(LANGUAGE_STORAGE_KEY, value)),
    remove: () => withStorage((storage) => storage.removeItem(LANGUAGE_STORAGE_KEY)),
  };
}

export function browserLocalStorage(): WebStorageLike | null {
  return typeof window === "undefined" ? null : window.localStorage;
}
