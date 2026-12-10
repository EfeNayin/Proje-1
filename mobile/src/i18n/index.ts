/**
 * The app's language, bound to React. One store for the whole app: changing the
 * language re-renders subscribers in place (no remount), so drafts, timers,
 * selected days and navigation state survive a switch.
 */

import * as Localization from "expo-localization";
import * as SecureStore from "expo-secure-store";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Platform } from "react-native";

import {
  createLanguageStore,
  deviceLanguageFrom,
  translatorFor,
  type LanguageState,
  type Translator,
} from "./core";
import { browserLocalStorage, secureStoreStorage, webStorage } from "./storage";

export type { Language, LanguagePreference, Translator } from "./core";

function initialDeviceLanguage() {
  try {
    return deviceLanguageFrom(Localization.getLocales());
  } catch {
    return deviceLanguageFrom(null);
  }
}

export const languageStore = createLanguageStore(
  Platform.OS === "web" ? webStorage(browserLocalStorage) : secureStoreStorage(SecureStore),
  initialDeviceLanguage(),
);

export function useLanguageState(): LanguageState {
  return useSyncExternalStore(languageStore.subscribe, languageStore.getSnapshot, languageStore.getSnapshot);
}

export function useI18n(): Translator {
  return translatorFor(useLanguageState().language);
}

/** Reads the saved choice once and follows device-language changes. Renders its children unchanged. */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const locales = Localization.useLocales();
  useEffect(() => {
    void languageStore.hydrate();
  }, []);
  useEffect(() => {
    languageStore.setDeviceLanguage(deviceLanguageFrom(locales));
  }, [locales]);
  return children;
}
