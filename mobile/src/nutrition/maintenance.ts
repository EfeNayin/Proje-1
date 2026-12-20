/**
 * First-entry maintenance-calorie estimate: the in-memory draft, input parsing and the
 * explicit, minimal writes (screens: app/(app)/maintenance-*.tsx).
 *
 * The estimate itself is the server's read-only POST /nutrition/maintenance-estimate; nothing
 * typed here is stored anywhere until the person confirms a save. The draft lives in memory,
 * is owned by one account (another account always starts empty) and is dropped on sign-out
 * and account change. Eligibility and raw activity answers never leave this device except as
 * the request body of that stateless call.
 */

import type { Experience } from "../programs/recommendation";
import { formatWeightValue, parseWeightInput } from "../units/weight";
import type { WeightUnit } from "../units/weight";

export type Sex = "male" | "female";
export type Movement = "seated" | "standing_walking" | "mostly_active" | "physically_demanding";
export type ActivityCategory = "sedentary" | "light" | "moderate" | "active" | "very_active";
export type GoalKind = "cut" | "maintain" | "bulk";

export const MOVEMENTS: readonly Movement[] = [
  "seated",
  "standing_walking",
  "mostly_active",
  "physically_demanding",
];
export const ACTIVITY_CATEGORIES: readonly ActivityCategory[] = [
  "sedentary",
  "light",
  "moderate",
  "active",
  "very_active",
];
export const MAX_SESSIONS_PER_WEEK = 7;
export const SESSION_MINUTE_OPTIONS: readonly number[] = [30, 45, 60, 90, 120];

// Same ranges as the profile and weigh-in endpoints.
const HEIGHT_MIN_CM = 50;
const HEIGHT_MAX_CM = 300;
const WEIGHT_MIN_KG = 20;
const WEIGHT_MAX_KG = 400;
const BODY_FAT_MIN = 1;
const BODY_FAT_MAX = 70;

export type Draft = {
  sex: Sex | null;
  /** Only asked of women; never sent anywhere but the estimate call. */
  pregnancy: "yes" | "no" | null;
  day: string;
  month: string;
  year: string;
  heightText: string;
  /** In the person's weight unit. */
  weightText: string;
  bodyFatText: string;
  movement: Movement | null;
  sessions: number | null;
  minutes: number | null;
  /** Only informs the program finder; never part of the estimate. */
  experience: Experience | null;
  noLifting?: boolean;
  /** The person's correction of the suggested category. */
  activityOverride: ActivityCategory | null;
  prefilled: boolean;
};

export function emptyDraft(): Draft {
  return {
    sex: null,
    pregnancy: null,
    day: "",
    month: "",
    year: "",
    heightText: "",
    weightText: "",
    bodyFatText: "",
    movement: null,
    sessions: null,
    minutes: null,
    experience: null,
    activityOverride: null,
    prefilled: false,
  };
}

/** One draft, owned by one account: reading or writing as anyone else starts it over. */
export function createMaintenanceDraftStore() {
  let owner: string | null = null;
  let draft = emptyDraft();
  let invite = false;
  const own = (userId: string) => {
    if (owner !== userId) {
      owner = userId;
      invite = false;
      draft = emptyDraft();
    }
  };
  return {
    get(userId: string | null | undefined): Draft {
      if (userId == null) return emptyDraft();
      own(userId);
      return draft;
    },
    update(userId: string | null | undefined, patch: Partial<Draft>): void {
      if (userId == null) return;
      own(userId);
      draft = { ...draft, ...patch };
    },
    finishSetup(userId: string): boolean {
      if (owner !== userId) return false;
      draft = { ...emptyDraft(), experience: draft.experience };
      invite = true;
      return true;
    },
    takeProgramInvite(): boolean {
      const pending = invite;
      invite = false;
      return pending;
    },
    reset(): void {
      invite = false;
      owner = null;
      draft = emptyDraft();
    },
  };
}

export const maintenanceDraft = createMaintenanceDraftStore();

// ── parsing ────────────────────────────────────────────────────────────

export type Parsed<T> = { kind: "empty" } | { kind: "invalid" } | { kind: "ok"; value: T };

const EMPTY = { kind: "empty" } as const;
const INVALID = { kind: "invalid" } as const;

function parseNumber(text: string, min: number, max: number): Parsed<number> {
  if (text.trim() === "") return EMPTY;
  const value = Number(text.trim().replace(",", "."));
  if (!Number.isFinite(value) || value < min || value > max) return INVALID;
  return { kind: "ok", value: Math.round(value * 10) / 10 };
}

export function parseHeightCm(text: string): Parsed<number> {
  return parseNumber(text, HEIGHT_MIN_CM, HEIGHT_MAX_CM);
}

export function parseBodyFat(text: string): Parsed<number> {
  return parseNumber(text, BODY_FAT_MIN, BODY_FAT_MAX);
}

/** Weight typed in the person's unit -> kg, one decimal (what the API accepts). */
export function parseWeightKg(text: string, unit: WeightUnit): Parsed<number> {
  if (text.trim() === "") return EMPTY;
  const kg = parseWeightInput(text.trim(), unit);
  if (kg === null || kg < WEIGHT_MIN_KG || kg > WEIGHT_MAX_KG) return INVALID;
  return { kind: "ok", value: Math.round(kg * 10) / 10 };
}

export function parseDob(day: string, month: string, year: string): Parsed<string> {
  if (day.trim() === "" && month.trim() === "" && year.trim() === "") return EMPTY;
  const parts = [day, month, year].map((part) => part.trim());
  if (!parts.every((part) => /^\d+$/.test(part)) || parts[2].length !== 4) return INVALID;
  const [d, m, y] = parts.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return INVALID;
  }
  if (date.getTime() > Date.now()) return INVALID;
  const pad = (n: number) => String(n).padStart(2, "0");
  return { kind: "ok", value: `${y}-${pad(m)}-${pad(d)}` };
}

export type BodyField = "dob" | "height" | "weight" | "bodyFat";

/** Typed-but-wrong fields. Blank is allowed here: the estimate then names what is missing. */
export function invalidBodyFields(draft: Draft, unit: WeightUnit): BodyField[] {
  const fields: BodyField[] = [];
  if (parseDob(draft.day, draft.month, draft.year).kind === "invalid") fields.push("dob");
  if (parseHeightCm(draft.heightText).kind === "invalid") fields.push("height");
  if (parseWeightKg(draft.weightText, unit).kind === "invalid") fields.push("weight");
  if (parseBodyFat(draft.bodyFatText).kind === "invalid") fields.push("bodyFat");
  return fields;
}

// ── prefill from what the account already has ─────────────────────────

type ProfileLike = {
  gender: string | null;
  date_of_birth: string | null;
  height_cm: string | null;
};

const trimNumber = (text: string) => String(Number(text));

/** Fills blanks once from the saved profile and the latest weight; typed values stay. */
export function prefillPatch(
  draft: Draft,
  profile: ProfileLike,
  latestWeightKg: number | null,
  unit: WeightUnit,
): Partial<Draft> {
  if (draft.prefilled) return {};
  const patch: Partial<Draft> = { prefilled: true };
  if (draft.sex === null && (profile.gender === "male" || profile.gender === "female")) {
    patch.sex = profile.gender;
  }
  const dob = profile.date_of_birth?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (dob && draft.year === "" && draft.month === "" && draft.day === "") {
    patch.year = dob[1];
    patch.month = String(Number(dob[2]));
    patch.day = String(Number(dob[3]));
  }
  if (draft.heightText === "" && profile.height_cm !== null) {
    patch.heightText = trimNumber(profile.height_cm);
  }
  if (draft.weightText === "" && latestWeightKg !== null) {
    patch.weightText = formatWeightValue(latestWeightKg, unit);
  }
  return patch;
}

// ── the estimate request ─────────────────────────────────────────────

export type EstimateRequest = {
  sex?: Sex;
  date_of_birth?: string;
  height_cm?: number;
  weight_kg?: number;
  pregnant_or_breastfeeding?: boolean;
  daily_movement?: Movement;
  sessions_per_week?: number;
  session_minutes?: number;
  activity_level?: ActivityCategory;
};

/** Only what was actually given and valid. Body fat is deliberately not part of this. */
export function buildEstimateRequest(draft: Draft, unit: WeightUnit): EstimateRequest {
  const request: EstimateRequest = {};
  if (draft.sex) request.sex = draft.sex;
  const dob = parseDob(draft.day, draft.month, draft.year);
  if (dob.kind === "ok") request.date_of_birth = dob.value;
  const height = parseHeightCm(draft.heightText);
  if (height.kind === "ok") request.height_cm = height.value;
  const weight = parseWeightKg(draft.weightText, unit);
  if (weight.kind === "ok") request.weight_kg = weight.value;
  if (draft.sex === "female" && draft.pregnancy !== null) {
    request.pregnant_or_breastfeeding = draft.pregnancy === "yes";
  }
  if (draft.movement) request.daily_movement = draft.movement;
  if (draft.sessions !== null) {
    request.sessions_per_week = draft.sessions;
    if (draft.sessions > 0 && draft.minutes !== null) request.session_minutes = draft.minutes;
  }
  if (draft.activityOverride) request.activity_level = draft.activityOverride;
  return request;
}

/** Server `missing` keys -> the message key of what to say. */
export const MISSING_MESSAGE_KEY: Record<string, string> = {
  sex: "maintenance.missing.sex",
  pregnant_or_breastfeeding: "maintenance.missing.pregnancy",
  date_of_birth: "maintenance.missing.dob",
  height: "maintenance.missing.height",
  weight: "maintenance.missing.weight",
  activity: "maintenance.missing.activity",
};

// ── explicit, minimal writes ─────────────────────────────────────────

export type LatestMeasurement = {
  measured_on: string;
  weight_kg: string;
  body_fat_pct: string | null;
  notes: string | null;
} | null;

export type WritePlan = {
  userPatch: { gender?: Sex; height_cm?: number; date_of_birth?: string };
  weigh: { weight_kg: number; body_fat_pct: number | null; notes: string | null } | null;
};

/** Today's date in the account's own time zone, as YYYY-MM-DD. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * Only values that differ from what is saved. A weigh-in is written only when the weight (or a
 * newly given body fat) differs from the latest one; the write is the same-day upsert, and a
 * same-day entry keeps its own body fat and notes unless a new body fat was typed.
 */
export function planProfileWrites(args: {
  draft: Draft;
  unit: WeightUnit;
  profile: ProfileLike;
  latest: LatestMeasurement;
  today: string;
}): WritePlan {
  const { draft, unit, profile, latest, today } = args;
  const userPatch: WritePlan["userPatch"] = {};
  if (draft.sex !== null && profile.gender !== draft.sex) userPatch.gender = draft.sex;
  const height = parseHeightCm(draft.heightText);
  if (height.kind === "ok" && Number(profile.height_cm) !== height.value) {
    userPatch.height_cm = height.value;
  }
  const dob = parseDob(draft.day, draft.month, draft.year);
  if (dob.kind === "ok" && profile.date_of_birth?.slice(0, 10) !== dob.value) {
    userPatch.date_of_birth = dob.value;
  }

  let weigh: WritePlan["weigh"] = null;
  const weight = parseWeightKg(draft.weightText, unit);
  if (weight.kind === "ok") {
    const bodyFat = parseBodyFat(draft.bodyFatText);
    const newFat = bodyFat.kind === "ok" ? bodyFat.value : null;
    const sameDay = latest !== null && latest.measured_on === today;
    const latestFat = latest?.body_fat_pct != null ? Number(latest.body_fat_pct) : null;
    const sameWeight = latest !== null && Math.abs(Number(latest.weight_kg) - weight.value) < 0.05;
    if (!(sameWeight && (newFat === null || newFat === latestFat))) {
      weigh = {
        weight_kg: weight.value,
        body_fat_pct: newFat ?? (sameDay ? latestFat : null),
        notes: sameDay ? (latest?.notes ?? null) : null,
      };
    }
  }
  return { userPatch, weigh };
}

export function hasWrites(plan: WritePlan): boolean {
  return plan.weigh !== null || Object.keys(plan.userPatch).length > 0;
}

export type WriteDeps = {
  updateMe: (changes: Record<string, unknown>) => Promise<unknown>;
  upsertMeasurement: (payload: {
    weight_kg: number;
    body_fat_pct: number | null;
    notes: string | null;
  }) => Promise<unknown>;
};

/** Save the confirmed values: weigh-in first, then the profile. Throws before touching goals. */
export async function commitWrites(
  plan: WritePlan,
  extra: { activity_level?: ActivityCategory; nutrition_goal?: GoalKind },
  deps: WriteDeps,
): Promise<void> {
  if (plan.weigh) await deps.upsertMeasurement(plan.weigh);
  const changes = { ...plan.userPatch, ...extra };
  if (Object.keys(changes).length > 0) await deps.updateMe(changes);
}

export type ApplyRequest = {
  sex: Sex;
  date_of_birth: string;
  height_cm: number;
  weight_kg: number;
  pregnant_or_breastfeeding?: boolean;
  activity_level: ActivityCategory;
  /** Omitted = first-entry finish without a goal: goal and targets stay as they are. */
  nutrition_goal?: GoalKind;
  body_fat_pct?: number;
};

/**
 * The body of the single confirmation call (POST /nutrition/goals/apply-estimate): the
 * confirmed inputs, the category the person saw and the goal they picked (none for a first-entry
 * finish without a goal; then only profile, category and weigh-in are saved). The server validates,
 * recalculates and writes profile, weigh-in, goal and targets in one transaction, so nothing
 * is sequenced here and there is nothing to undo on failure. Null when an input is missing or
 * invalid (the result screen only offers a goal once an estimate exists, so that is not
 * expected). Raw activity answers are not sent: the category is enough.
 */
export function buildApplyRequest(
  draft: Draft,
  unit: WeightUnit,
  choice: { activity_level: ActivityCategory; nutrition_goal?: GoalKind },
): ApplyRequest | null {
  const dob = parseDob(draft.day, draft.month, draft.year);
  const height = parseHeightCm(draft.heightText);
  const weight = parseWeightKg(draft.weightText, unit);
  if (draft.sex === null || dob.kind !== "ok" || height.kind !== "ok" || weight.kind !== "ok") {
    return null;
  }
  const request: ApplyRequest = {
    sex: draft.sex,
    date_of_birth: dob.value,
    height_cm: height.value,
    weight_kg: weight.value,
    ...choice,
  };
  if (draft.sex === "female") {
    if (draft.pregnancy === null) return null;
    request.pregnant_or_breastfeeding = draft.pregnancy === "yes";
  }
  const bodyFat = parseBodyFat(draft.bodyFatText);
  if (bodyFat.kind === "ok") request.body_fat_pct = bodyFat.value;
  return request;
}
