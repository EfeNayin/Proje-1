/**
 * Language selection and translation, free of React and native modules so it
 * can be tested directly.
 *
 * - The device default: Turkish when the first preferred locale is `tr` or
 *   `tr-*`, English otherwise (missing/unsupported included).
 * - A manual choice ("tr" / "en") overrides it and is persisted under its own
 *   key; "device" removes the key and returns to the device default.
 * - Presentation only: machine dates (YYYY-MM-DD), week boundaries, units and
 *   parsing never depend on the chosen language.
 */

import { en, tr, uiTurkish, type MessageKey, type Messages } from "./messages";

export type Language = "en" | "tr";
export type LanguagePreference = Language | "device";

/** Device/app UI setting, deliberately separate from session and other preference keys. */
export const LANGUAGE_STORAGE_KEY = "bodytrack.ui_language";

type LocaleLike = { languageTag?: string | null; languageCode?: string | null };

export function deviceLanguageFrom(locales: readonly LocaleLike[] | null | undefined): Language {
  const first = locales?.[0];
  const tag = (first?.languageTag || first?.languageCode || "").trim().toLowerCase().replace(/_/g, "-");
  return tag === "tr" || tag.startsWith("tr-") ? "tr" : "en";
}

/** A stored value, or null (no manual choice) for anything missing or unrecognised. */
export function parseStoredPreference(raw: unknown): Language | null {
  return raw === "en" || raw === "tr" ? raw : null;
}

// ---- translation

type Params = Record<string, string | number>;
type PluralBase<K> = K extends `${infer Base}_other` ? Base : never;
export type PluralKey = PluralBase<MessageKey>;

const MESSAGES: Record<Language, Messages> = { en, tr };

export type Translator = {
  language: Language;
  /** BCP 47 tag for Intl presentation (dates and times only). */
  locale: "en-US" | "tr-TR";
  ui: (text: string, ...values: (string | number | null | undefined)[]) => string;
  t: (key: MessageKey, params?: Params) => string;
  /** `{count}` is filled in; English uses `_one` for exactly 1, Turkish always `_other`. */
  plural: (key: PluralKey, count: number, params?: Params) => string;
  /** UI name of a muscle code; an unknown code falls back to a readable form of itself. */
  muscle: (code: string) => string;
  /** UI name of an equipment code; unknown codes are capitalised as before. */
  equipment: (code: string) => string;
  weekday: (mondayIndex: number, form: "short" | "long") => string;
  /** "1 minute 30 seconds" for screen readers. */
  spokenDuration: (totalSeconds: number) => string;
  month: (monthIndex: number, form: "short" | "long") => string;
};

const WEEKDAYS: Record<Language, readonly string[]> = {
  en: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
  tr: ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"],
};
const WEEKDAYS_SHORT: Record<Language, readonly string[]> = {
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  tr: ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"],
};
const MONTHS: Record<Language, readonly string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  tr: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"],
};
const MONTHS_SHORT: Record<Language, readonly string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  tr: ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"],
};

export function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  );
}

function readable(code: string): string {
  return code
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function createTranslator(language: Language): Translator {
  const messages = MESSAGES[language];
  const lookup = (key: string): string | undefined =>
    (messages as Record<string, string>)[key] ?? (en as Record<string, string>)[key];
  const t = (key: MessageKey, params?: Params) => interpolate(lookup(key) ?? key, params);
  const plural = (key: PluralKey, count: number, params?: Params) => {
    const form = language === "en" && count === 1 ? "one" : "other";
    return t(`${key}_${form}` as MessageKey, { count, ...params });
  };
  return {
    language,
    locale: language === "tr" ? "tr-TR" : "en-US",
    t,
    ui(text, ...values) {
      const phrase = language === "tr" && Object.prototype.hasOwnProperty.call(uiTurkish, text)
        ? uiTurkish[text]
        : text;
      if (!values.length) return phrase;
      return phrase.replace(/\{(\d+)\}/g, (match, index: string) =>
        Number(index) < values.length ? String(values[Number(index)] ?? "") : match,
      );
    },
    plural,
    muscle: (code) => lookup(`muscle.${code}`) ?? readable(code),
    equipment: (code) => lookup(`equipment.${code}`) ?? code.charAt(0).toUpperCase() + code.slice(1),
    spokenDuration: (totalSeconds) => {
      const seconds = Math.max(0, Math.floor(totalSeconds));
      const minutes = Math.floor(seconds / 60);
      const rest = seconds % 60;
      const parts: string[] = [];
      if (minutes > 0) parts.push(plural("duration.minutes", minutes));
      if (rest > 0 || minutes === 0) parts.push(plural("duration.seconds", rest));
      return parts.join(" ");
    },
    weekday: (index, form) => (form === "short" ? WEEKDAYS_SHORT : WEEKDAYS)[language][index] ?? "",
    month: (index, form) => (form === "short" ? MONTHS_SHORT : MONTHS)[language][index] ?? "",
  };
}

const TRANSLATORS: Record<Language, Translator> = { en: createTranslator("en"), tr: createTranslator("tr") };

/** Stable per language, so it is safe in memo/effect dependencies. */
export function translatorFor(language: Language): Translator {
  return TRANSLATORS[language];
}

/** The default for helpers called without a translator: today's English output. */
export const EN = TRANSLATORS.en;

// ---- the persisted preference

export type PreferenceStorage = {
  read: () => Promise<string | null>;
  write: (value: Language) => Promise<void>;
  remove: () => Promise<void>;
};

export type LanguageState = {
  preference: LanguagePreference;
  deviceLanguage: Language;
  language: Language;
  /** The stored preference has been read (or the read failed / was superseded). */
  hydrated: boolean;
  /** The latest choice could not be persisted; it still applies in memory. */
  saveFailed: boolean;
};

export type LanguageStore = {
  getSnapshot: () => LanguageState;
  subscribe: (listener: () => void) => () => void;
  hydrate: () => Promise<void>;
  /** Applies immediately; resolves true once persisted, false if the write failed or a newer choice superseded it. */
  setPreference: (preference: LanguagePreference) => Promise<boolean>;
  setDeviceLanguage: (language: Language) => void;
};

export function createLanguageStore(storage: PreferenceStorage, deviceLanguage: Language): LanguageStore {
  let state: LanguageState = {
    preference: "device",
    deviceLanguage,
    language: deviceLanguage,
    hydrated: false,
    saveFailed: false,
  };
  const listeners = new Set<() => void>();
  let chosen = false;
  let version = 0;
  let writes: Promise<unknown> = Promise.resolve();
  let hydration: Promise<void> | null = null;

  const publish = (changes: Partial<LanguageState>) => {
    const next = { ...state, ...changes };
    next.language = next.preference === "device" ? next.deviceLanguage : next.preference;
    state = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hydrate() {
      hydration ??= storage
        .read()
        .then(
          (raw) => parseStoredPreference(raw),
          () => null,
        )
        .then((stored) => {
          // A choice made while the read was pending is newer than anything stored.
          if (chosen) return publish({ hydrated: true });
          publish({ preference: stored ?? "device", hydrated: true });
        });
      return hydration;
    },
    setPreference(preference) {
      chosen = true;
      const mine = ++version;
      publish({ preference, saveFailed: false });
      // Writes run one after another in call order, so the last choice is the last write.
      const write = writes.then(() => (preference === "device" ? storage.remove() : storage.write(preference)));
      writes = write.catch(() => undefined);
      return write.then(
        () => mine === version,
        () => {
          if (mine === version) publish({ saveFailed: true });
          return false;
        },
      );
    },
    setDeviceLanguage(language) {
      if (language !== state.deviceLanguage) publish({ deviceLanguage: language });
    },
  };
}
