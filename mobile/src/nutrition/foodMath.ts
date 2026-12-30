/**
 * The arithmetic and rules behind the Add food form, free of React so it can be tested directly.
 *
 * Three rules run through all of it:
 *  - Empty is UNKNOWN (null), never 0. A blank macro stays blank in what is stored; it only
 *    counts as 0 inside the calorie ESTIMATE, which is why that estimate is marked "computed".
 *  - Calories come from the macros (4/4/9, the same arithmetic as the nutrition goals
 *    screen) unless the user types their own figure, which is then kept as typed ("manual").
 *  - Every number is rounded to two decimals the way the server stores it, so what the form
 *    previews is what comes back.
 */

import type {
  EntryPatch,
  FoodEntry,
  FoodUnit,
  KcalSource,
  Meal,
  NewEntry,
  NutrientField,
  NutrientValues,
  RecentFood,
  UserFood,
  UserFoodInput,
} from "../api/food";

/** Every nutrient a log entry or saved food carries, in display order. */
export const NUTRIENT_FIELDS: readonly NutrientField[] = [
  "calories",
  "protein_g",
  "carbs_g",
  "fat_g",
  "fiber_g",
  "sugar_g",
  "saturated_fat_g",
  "salt_g",
];

export const MAX_MACRO = 10_000;
export const MAX_CALORIES = 100_000;
export const MAX_AMOUNT = 100_000;
export const AMOUNT_CHIPS = [50, 100, 150, 200, 250] as const;

export const MEALS: readonly Meal[] = ["breakfast", "lunch", "dinner", "snack"];
export const DETAIL_FIELDS = ["fiber_g", "sugar_g", "saturated_fat_g", "salt_g"] as const;
export type DetailField = (typeof DETAIL_FIELDS)[number];
export const MACRO_FIELDS = ["protein_g", "carbs_g", "fat_g"] as const;
export type MacroField = (typeof MACRO_FIELDS)[number];

// ───────────────────────── numbers ─────────────────────────

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export type Parsed = { state: "empty" } | { state: "invalid" } | { state: "ok"; value: number };

/**
 * A typed number. Accepts a comma as the decimal separator ("12,5" → 12.5) and a leading one
 * (",5"). Anything else (letters, a minus sign, two separators, more than `max`) is invalid;
 * blank is "empty", which is different from 0.
 */
export function parseDecimal(text: string, max: number = MAX_MACRO): Parsed {
  const trimmed = text.trim();
  if (trimmed === "") return { state: "empty" };
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(trimmed)) return { state: "invalid" };
  const value = round2(Number(trimmed.replace(",", ".")));
  return Number.isFinite(value) && value <= max ? { state: "ok", value } : { state: "invalid" };
}

/** A parsed value or null; blank and invalid both read as "no number". */
export function numberOrNull(text: string, max: number = MAX_MACRO): number | null {
  const parsed = parseDecimal(text, max);
  return parsed.state === "ok" ? parsed.value : null;
}

/** "12.5" for English, "12,5" for Turkish; nothing for null. */
export function formatInput(value: number | null, language: "en" | "tr"): string {
  if (value === null) return "";
  const text = String(round2(value));
  return language === "tr" ? text.replace(".", ",") : text;
}

// ───────────────────────── calories ─────────────────────────

/** 4 kcal per gram of protein and carbohydrate, 9 per gram of fat. Unknown counts as 0 here only. */
export function kcalFromMacros(protein: number | null, carbs: number | null, fat: number | null): number {
  return round2(4 * ((protein ?? 0) + (carbs ?? 0)) + 9 * (fat ?? 0));
}

export type CalorieHint = "none" | "differs" | "kilojoules";

/**
 * Compares a calorie figure the user typed with what the macros give. Soft and advisory:
 * it never blocks anything.
 *  - "kilojoules": typed is about 3.5 to 4.8 times the macro estimate. Labels print kJ and
 *    kcal side by side; 4.184 kJ per kcal is the usual slip.
 *  - "differs": typed is more than 15% away from the estimate.
 * With no macros to compare against (an estimate of 0) there is nothing to say.
 */
export function calorieHint(typed: number | null, estimate: number): CalorieHint {
  if (typed === null || estimate <= 0) return "none";
  const ratio = typed / estimate;
  if (ratio >= 3.5 && ratio <= 4.8) return "kilojoules";
  return Math.abs(typed - estimate) / estimate > 0.15 ? "differs" : "none";
}

/** Per-100 values for the amount eaten: 75.6 for 36 g × 21 per 100 g. */
export function scalePer100(valuePer100: number | null, amount: number | null): number | null {
  if (valuePer100 === null || amount === null) return null;
  return round2((valuePer100 * amount) / 100);
}

/** A saved food's value for the amount eaten (ratio against its reference amount). */
export function scaleByRatio(value: number | null, amount: number, reference: number): number | null {
  return value === null ? null : round2((value * amount) / reference);
}

/**
 * value × amount ÷ reference, rounded half up to two places, in integers so there is no float
 * drift ("0.1125" must give 0.11, "0.005" must give 0.01). This is the server's rounding, which
 * it compares against to tell whether a basic food's figures were edited. Inputs carry at most
 * 3 decimals for the value and 2 for amount and reference.
 */
export function scaleHalfUp(value: number | null, amount: number, reference: number): number | null {
  if (value === null) return null;
  const valueMilli = Math.round(value * 1000);
  const amountCents = Math.round(amount * 100);
  const referenceCents = Math.round(reference * 100);
  const numerator = valueMilli * amountCents;
  const denominator = 10 * referenceCents; // result in hundredths
  const hundredths = Math.floor((2 * numerator + denominator) / (2 * denominator));
  return hundredths / 100;
}

/** 04:00 to 10:59 breakfast, 11:00 to 15:59 lunch, 16:00 to 21:59 dinner, otherwise snack. */
export function defaultMeal(hour: number, minute: number = 0): Meal {
  const minutes = hour * 60 + minute;
  if (minutes >= 4 * 60 && minutes < 11 * 60) return "breakfast";
  if (minutes >= 11 * 60 && minutes < 16 * 60) return "lunch";
  if (minutes >= 16 * 60 && minutes < 22 * 60) return "dinner";
  return "snack";
}

// ───────────────────────── the form ─────────────────────────

export type FormMode = "total" | "per100";

export type FoodFormState = {
  name: string;
  meal: Meal;
  mode: FormMode;
  protein: string;
  carbs: string;
  fat: string;
  /** Calories: the typed figure when `manualCalories`, otherwise ignored. */
  calories: string;
  manualCalories: boolean;
  /** per100: the amount eaten (required). total: optional. */
  amount: string;
  unit: FoodUnit;
  fiber_g: string;
  sugar_g: string;
  saturated_fat_g: string;
  salt_g: string;
  saveFood: boolean;
  /** Set when the form was opened from a food of the basic-food catalogue. */
  basic?: BasicFoodLink;
};

/** Which catalogue-derived food a form stands for, so the entry keeps its source. */
export type BasicFoodLink = { userFoodId: string | null; catalogFoodId: string | null; unit: FoodUnit };

/**
 * The catalogue id to send with a re-logged entry, or nothing. The server takes it only with an
 * amount in grams or millilitres and without a saved food's id (that one carries its own source).
 */
function catalogueLink(
  catalogFoodId: string | null | undefined,
  userFoodId: string | null,
  amount: number | null,
  unit: FoodUnit | null,
): Pick<NewEntry, "catalog_food_id"> {
  if (!catalogFoodId || userFoodId || amount === null || (unit !== "g" && unit !== "ml")) return {};
  return { catalog_food_id: catalogFoodId };
}

export function blankForm(meal: Meal): FoodFormState {
  return {
    name: "",
    meal,
    mode: "total",
    protein: "",
    carbs: "",
    fat: "",
    calories: "",
    manualCalories: false,
    amount: "",
    unit: "g",
    fiber_g: "",
    sugar_g: "",
    saturated_fat_g: "",
    salt_g: "",
    saveFood: false,
  };
}

/** Typing a name switches "Save to My foods" on; clearing it switches it off. */
export function withName(form: FoodFormState, name: string): FoodFormState {
  const hadName = form.name.trim() !== "";
  const hasName = name.trim() !== "";
  if (hasName === hadName) return { ...form, name };
  return { ...form, name, saveFood: hasName };
}

export type FormProblem =
  | "invalid_number"
  | "amount_needed"
  | "saturated_over_fat"
  | "sugar_over_carbs"
  | "calories_needed"
  | "name_too_long";

export type ResolvedForm = {
  /** Totals for what was eaten (what the entry stores). */
  totals: NutrientValues;
  /** The same figures per 100 g / 100 ml (per100 mode) or per the reference amount, for saving the food. */
  reference: NutrientValues;
  /** Amount and unit, when known. */
  amount: number | null;
  unit: FoodUnit | null;
  /** 'computed' for the 4/4/9 estimate, 'manual' for a typed figure, null when unknown. */
  kcalSource: KcalSource | null;
  /** The estimate from the macros, whether or not the user overrode it. */
  estimate: number;
  /** A typed figure that disagrees with the macros, if any. */
  hint: CalorieHint;
  problems: FormProblem[];
  /** The submit button's rule: calories above zero and nothing wrong. */
  canSubmit: boolean;
};

const EMPTY_VALUES: NutrientValues = {
  calories: null,
  protein_g: null,
  carbs_g: null,
  fat_g: null,
  fiber_g: null,
  sugar_g: null,
  saturated_fat_g: null,
  salt_g: null,
};

function fieldText(form: FoodFormState, field: NutrientField): string {
  switch (field) {
    case "protein_g":
      return form.protein;
    case "carbs_g":
      return form.carbs;
    case "fat_g":
      return form.fat;
    case "calories":
      return form.calories;
    default:
      return form[field];
  }
}

/** Everything the form currently means, or why it cannot be submitted yet. */
export function resolveForm(form: FoodFormState): ResolvedForm {
  const problems: FormProblem[] = [];
  const per100 = form.mode === "per100";

  const parsed: Partial<Record<NutrientField, number | null>> = {};
  for (const field of NUTRIENT_FIELDS) {
    if (field === "calories" && !form.manualCalories) continue;
    const text = fieldText(form, field);
    const result = parseDecimal(text, field === "calories" ? MAX_CALORIES : MAX_MACRO);
    if (result.state === "invalid") problems.push("invalid_number");
    parsed[field] = result.state === "ok" ? result.value : null;
  }
  const amountParsed = parseDecimal(form.amount, MAX_AMOUNT);
  if (amountParsed.state === "invalid" || (amountParsed.state === "ok" && amountParsed.value <= 0)) {
    problems.push("invalid_number");
  }
  const amount = amountParsed.state === "ok" && amountParsed.value > 0 ? amountParsed.value : null;
  if (per100 && amount === null && amountParsed.state !== "invalid") problems.push("amount_needed");
  if (form.name.trim().length > 80) problems.push("name_too_long");

  // Totals for what was eaten. In per-100 mode the label figures are scaled by the amount.
  const scale = form.basic
    ? (value: number | null, eaten: number | null) =>
        eaten === null ? null : scaleHalfUp(value, eaten, 100)
    : scalePer100;
  const totals: NutrientValues = { ...EMPTY_VALUES };
  const reference: NutrientValues = { ...EMPTY_VALUES };
  for (const field of NUTRIENT_FIELDS) {
    if (field === "calories") continue;
    const value = parsed[field] ?? null;
    reference[field] = value;
    totals[field] = per100 ? scale(value, amount) : value;
  }
  const estimateReference = kcalFromMacros(reference.protein_g, reference.carbs_g, reference.fat_g);
  const estimate = kcalFromMacros(totals.protein_g, totals.carbs_g, totals.fat_g);
  const anyMacro = MACRO_FIELDS.some((field) => totals[field] !== null);

  let kcalSource: KcalSource | null = null;
  let hint: CalorieHint = "none";
  if (form.manualCalories) {
    const typed = parsed.calories ?? null;
    reference.calories = typed;
    totals.calories = per100 ? scale(typed, amount) : typed;
    kcalSource = typed === null ? null : "manual";
    hint = calorieHint(typed, per100 ? estimateReference : estimate);
  } else if (anyMacro) {
    reference.calories = estimateReference;
    totals.calories = estimate;
    kcalSource = "computed";
  }

  if (totals.saturated_fat_g !== null && totals.fat_g !== null && totals.saturated_fat_g > totals.fat_g) {
    problems.push("saturated_over_fat");
  }
  if (totals.sugar_g !== null && totals.carbs_g !== null && totals.sugar_g > totals.carbs_g) {
    problems.push("sugar_over_carbs");
  }
  if (totals.calories !== null && totals.calories > MAX_CALORIES) problems.push("invalid_number");
  if (!(totals.calories !== null && totals.calories > 0)) problems.push("calories_needed");

  const unit: FoodUnit | null = per100 ? (form.unit === "ml" ? "ml" : "g") : amount !== null ? form.unit : null;
  return {
    totals,
    reference,
    amount,
    unit: amount === null ? null : unit,
    kcalSource,
    estimate,
    hint,
    problems,
    canSubmit: problems.length === 0,
  };
}

/** The food to save when "Save to My foods" is on: label values per 100, or this entry as one portion. */
export function foodToSave(form: FoodFormState, resolved: ResolvedForm): UserFoodInput | null {
  const name = form.name.trim();
  if (!form.saveFood || name === "") return null;
  const per100 = form.mode === "per100";
  const unit = (per100 ? resolved.unit : resolved.unit) ?? "serving";
  // total mode: the saved food is "what I ate this time", for the amount if there was one.
  const refAmount = per100 ? 100 : (resolved.amount ?? 1);
  const values = per100 ? resolved.reference : resolved.totals;
  return {
    name,
    ref_amount: refAmount,
    ref_unit: per100 ? (resolved.unit ?? "g") : unit,
    ...values,
    kcal_source: resolved.kcalSource,
  };
}

export type SubmitContext = {
  requestId: string;
  /** The diary day being filed under, "YYYY-MM-DD". */
  date: string;
  /** Today in the account's timezone. */
  today: string;
  now: Date;
};

/**
 * The create request for the form. eaten_at is sent only for food eaten about now (the day
 * being today); a backfilled or future day sends the day alone, so no time is invented.
 */
export function buildNewEntry(form: FoodFormState, resolved: ResolvedForm, ctx: SubmitContext): NewEntry {
  const name = form.name.trim();
  const body: NewEntry = {
    request_id: ctx.requestId,
    meal: form.meal,
    log_date: ctx.date,
    ...resolved.totals,
    kcal_source: resolved.kcalSource,
    name: name === "" ? null : name,
    amount: resolved.amount,
    unit: resolved.unit,
  };
  if (ctx.date === ctx.today) body.eaten_at = ctx.now.toISOString();
  const food = foodToSave(form, resolved);
  if (food) body.save_food = food;
  const basic = form.basic;
  if (basic && !food && resolved.unit === basic.unit) {
    if (basic.userFoodId) body.user_food_id = basic.userFoodId;
    else Object.assign(body, catalogueLink(basic.catalogFoodId, null, resolved.amount, resolved.unit));
  }
  return body;
}

// ───────────────────────── foods, recents, entries ─────────────────────────

/** The amount a one-tap add uses: what was eaten last time, else the food's reference amount. */
export function quickAmount(food: Pick<UserFood, "last_amount" | "ref_amount">): number {
  return food.last_amount ?? food.ref_amount;
}

/** A saved food scaled to an amount (default: its last-used one) as a ready-to-send entry. */
export function entryFromFood(
  food: UserFood,
  amount: number,
  meal: Meal,
  ctx: SubmitContext,
): NewEntry {
  const values = {} as NutrientValues;
  const scale = food.source ? scaleHalfUp : scaleByRatio;
  for (const field of NUTRIENT_FIELDS) {
    values[field] = scale(food[field], amount, food.ref_amount);
  }
  const body: NewEntry = {
    request_id: ctx.requestId,
    meal,
    log_date: ctx.date,
    ...values,
    kcal_source: food.kcal_source,
    name: food.name,
    amount,
    unit: food.ref_unit,
    user_food_id: food.id,
  };
  if (ctx.date === ctx.today) body.eaten_at = ctx.now.toISOString();
  return body;
}

/** A recently logged food again, with the amount and numbers of its last use. */
export function entryFromRecent(recent: RecentFood, meal: Meal, ctx: SubmitContext): NewEntry {
  const values = {} as NutrientValues;
  for (const field of NUTRIENT_FIELDS) values[field] = recent[field];
  const body: NewEntry = {
    request_id: ctx.requestId,
    meal,
    log_date: ctx.date,
    ...values,
    kcal_source: recent.kcal_source,
    name: recent.name,
    amount: recent.amount,
    unit: recent.unit,
    user_food_id: recent.user_food_id,
    ...catalogueLink(recent.catalog_food_id, recent.user_food_id, recent.amount, recent.unit),
  };
  if (ctx.date === ctx.today) body.eaten_at = ctx.now.toISOString();
  return body;
}

/** The request that puts a deleted entry back (what Undo of a delete sends). */
export function recreateEntry(entry: FoodEntry, requestId: string): NewEntry {
  const values = {} as NutrientValues;
  for (const field of NUTRIENT_FIELDS) values[field] = entry[field];
  const body: NewEntry = {
    request_id: requestId,
    meal: entry.meal ?? "snack",
    log_date: entry.log_date,
    ...values,
    kcal_source: entry.kcal_source,
    name: entry.name,
    amount: entry.amount,
    unit: entry.unit,
    user_food_id: entry.user_food_id,
    ...catalogueLink(entry.catalog_food_id, entry.user_food_id, entry.amount, entry.unit),
  };
  if (entry.eaten_at) body.eaten_at = entry.eaten_at;
  return body;
}

/** The patch that returns an entry to how it was before an edit (what Undo of an edit sends). */
export function patchBackTo(entry: FoodEntry): EntryPatch {
  const patch: EntryPatch = {
    name: entry.name,
    amount: entry.amount,
    unit: entry.unit,
    kcal_source: entry.kcal_source,
    log_date: entry.log_date,
  };
  if (entry.meal) patch.meal = entry.meal;
  for (const field of NUTRIENT_FIELDS) patch[field] = entry[field];
  return patch;
}

// ───────────────────────── editing a logged entry ─────────────────────────

export type EntryDraft = {
  name: string;
  meal: Meal;
  protein: string;
  carbs: string;
  fat: string;
  calories: string;
  manualCalories: boolean;
};

export function draftFromEntry(entry: FoodEntry, language: "en" | "tr"): EntryDraft {
  return {
    name: entry.name ?? "",
    meal: entry.meal ?? "snack",
    protein: formatInput(entry.protein_g, language),
    carbs: formatInput(entry.carbs_g, language),
    fat: formatInput(entry.fat_g, language),
    calories: formatInput(entry.calories, language),
    // An estimate keeps following the macros while the user edits them; a figure that came
    // from a label or from the user stays as typed until they change it.
    manualCalories: entry.kcal_source !== "computed",
  };
}

export type EntryEdit = { patch: EntryPatch; calories: number | null; problems: FormProblem[]; canSave: boolean };

/**
 * What saving the edit sheet sends. Only what the user changed is in the patch. Editing a
 * macro of an estimated entry re-estimates the calories (still "computed"); a typed calorie
 * figure is sent as typed ("manual"). Macros that were unknown and left blank stay unknown.
 */
export function resolveEntryEdit(entry: FoodEntry, draft: EntryDraft): EntryEdit {
  const problems: FormProblem[] = [];
  const read = (text: string, max: number) => {
    const parsed = parseDecimal(text, max);
    if (parsed.state === "invalid") problems.push("invalid_number");
    return parsed.state === "ok" ? parsed.value : null;
  };
  const protein = read(draft.protein, MAX_MACRO);
  const carbs = read(draft.carbs, MAX_MACRO);
  const fat = read(draft.fat, MAX_MACRO);
  const typed = read(draft.calories, MAX_CALORIES);

  const patch: EntryPatch = {};
  const name = draft.name.trim();
  if (name.length > 80) problems.push("name_too_long");
  if ((entry.name ?? "") !== name) patch.name = name === "" ? null : name;
  if (entry.meal !== draft.meal) patch.meal = draft.meal;

  const macrosChanged =
    protein !== entry.protein_g || carbs !== entry.carbs_g || fat !== entry.fat_g;
  if (protein !== entry.protein_g) patch.protein_g = protein;
  if (carbs !== entry.carbs_g) patch.carbs_g = carbs;
  if (fat !== entry.fat_g) patch.fat_g = fat;

  let calories: number | null = entry.calories;
  if (!draft.manualCalories) {
    const anyMacro = protein !== null || carbs !== null || fat !== null;
    const estimate = anyMacro ? kcalFromMacros(protein, carbs, fat) : null;
    calories = estimate;
    if (estimate !== entry.calories || entry.kcal_source !== "computed" || macrosChanged) {
      patch.calories = estimate;
      patch.kcal_source = estimate === null ? null : "computed";
    }
  } else {
    calories = typed;
    if (typed !== entry.calories || (typed !== null && entry.kcal_source !== "manual")) {
      patch.calories = typed;
      patch.kcal_source = typed === null ? null : "manual";
    }
  }
  const touchedNutrients =
    "calories" in patch || "protein_g" in patch || "carbs_g" in patch || "fat_g" in patch;
  const nextFat = "fat_g" in patch ? patch.fat_g ?? null : entry.fat_g;
  const nextCarbs = "carbs_g" in patch ? patch.carbs_g ?? null : entry.carbs_g;
  if (entry.saturated_fat_g !== null && nextFat !== null && entry.saturated_fat_g > nextFat) {
    problems.push("saturated_over_fat");
  }
  if (entry.sugar_g !== null && nextCarbs !== null && entry.sugar_g > nextCarbs) {
    problems.push("sugar_over_carbs");
  }
  // The "calories above zero or a macro" rule applies to what the user submits as nutrients;
  // renaming or moving an older zero-calorie entry is still fine.
  if (touchedNutrients && !((calories !== null && calories > 0) || protein !== null || carbs !== null || fat !== null)) {
    problems.push("calories_needed");
  }
  return {
    patch,
    calories,
    problems,
    canSave: problems.length === 0 && Object.keys(patch).length > 0,
  };
}

// ───────────────────────── goals impact ─────────────────────────

export type Impact = { before: number | null; after: number | null; goal: number | null; fraction: number };

/**
 * "96 → 138 / 180 g": what was already eaten, with this entry added, against the goal.
 * `before` is null when the day has an entry that leaves this nutrient unknown (the total is
 * incomplete); the bar is then empty rather than a guess.
 */
export function goalImpact(eaten: number | null, adding: number | null, goal: number | null): Impact {
  const after = eaten === null || adding === null ? null : round2(eaten + adding);
  const fraction = goal && after !== null ? Math.max(0, Math.min(1, after / goal)) : 0;
  return { before: eaten, after, goal, fraction };
}

// ───────────────────────── prefilled forms ─────────────────────────

const inputOf = (value: number | null, language: "en" | "tr") => formatInput(value, language);

/**
 * A saved food as a form, so the amount can be changed before logging. A food measured in g or
 * ml opens "From label · per 100" with its numbers per 100 and the last-used amount; a serving
 * food opens "Total" with the numbers for that many servings. Calories typed by the user (or
 * read from a label) stay as typed; an estimate keeps following the macros.
 */
export function formFromFood(food: UserFood, meal: Meal, language: "en" | "tr"): FoodFormState {
  const amount = quickAmount(food);
  const base = blankForm(meal);
  const manual = food.kcal_source === "manual";
  if (food.source) base.basic = { userFoodId: food.id, catalogFoodId: null, unit: food.ref_unit };
  if (food.ref_unit === "serving") {
    const total = (value: number | null) => scaleByRatio(value, amount, food.ref_amount);
    return {
      ...base,
      name: food.name,
      mode: "total",
      unit: "serving",
      amount: inputOf(amount, language),
      protein: inputOf(total(food.protein_g), language),
      carbs: inputOf(total(food.carbs_g), language),
      fat: inputOf(total(food.fat_g), language),
      calories: inputOf(total(food.calories), language),
      manualCalories: manual,
      fiber_g: inputOf(total(food.fiber_g), language),
      sugar_g: inputOf(total(food.sugar_g), language),
      saturated_fat_g: inputOf(total(food.saturated_fat_g), language),
      salt_g: inputOf(total(food.salt_g), language),
    };
  }
  const per100 = (value: number | null) => scaleByRatio(value, 100, food.ref_amount);
  return {
    ...base,
    name: food.name,
    mode: "per100",
    unit: food.ref_unit,
    amount: inputOf(amount, language),
    protein: inputOf(per100(food.protein_g), language),
    carbs: inputOf(per100(food.carbs_g), language),
    fat: inputOf(per100(food.fat_g), language),
    calories: inputOf(per100(food.calories), language),
    manualCalories: manual,
    fiber_g: inputOf(per100(food.fiber_g), language),
    sugar_g: inputOf(per100(food.sugar_g), language),
    saturated_fat_g: inputOf(per100(food.saturated_fat_g), language),
    salt_g: inputOf(per100(food.salt_g), language),
  };
}

/** A recently logged food as a form: the numbers and amount of its last use, as totals. */
export function formFromRecent(recent: RecentFood, meal: Meal, language: "en" | "tr"): FoodFormState {
  const link = recent.catalog_food_id && recent.unit
    ? { userFoodId: recent.user_food_id, catalogFoodId: recent.catalog_food_id, unit: recent.unit }
    : undefined;
  return {
    ...blankForm(meal),
    ...(link ? { basic: link } : {}),
    name: recent.name,
    mode: "total",
    unit: recent.unit ?? "g",
    amount: inputOf(recent.amount, language),
    protein: inputOf(recent.protein_g, language),
    carbs: inputOf(recent.carbs_g, language),
    fat: inputOf(recent.fat_g, language),
    calories: inputOf(recent.calories, language),
    manualCalories: recent.kcal_source !== "computed",
    fiber_g: inputOf(recent.fiber_g, language),
    sugar_g: inputOf(recent.sugar_g, language),
    saturated_fat_g: inputOf(recent.saturated_fat_g, language),
    salt_g: inputOf(recent.salt_g, language),
  };
}
