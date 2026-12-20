/**
 * The shared basic-food catalogue on the phone: scaling a reference amount, resolving what the
 * portion screen shows and the request it sends.
 *
 * The server owns the numbers. The phone only previews them, with the same rounding the server
 * uses (exact decimal arithmetic, half up, two places), so a preview and the saved entry agree.
 * An entry is created from the catalogue food's id and the amount alone; nutrient values are
 * sent only when the user typed their own, which makes the entry an edited one on the server
 * while the provider's original values stay in its source snapshot.
 */

import type { CatalogFood, CatalogPreparation, Meal, NewEntry } from "../api/food";
import { MAX_AMOUNT, formatInput, numberOrNull, parseDecimal, type SubmitContext } from "./foodMath";

export const CATALOG_FIELDS = ["calories", "protein_g", "carbs_g", "fat_g", "fiber_g"] as const;
export type CatalogField = (typeof CATALOG_FIELDS)[number];
export type CatalogValues = Record<CatalogField, number | null>;

/**
 * value × amount ÷ reference, rounded half up to two places, in integers so there is no float
 * drift ("0.1125" must give 0.11, "0.005" must give 0.01). Inputs carry at most 3 decimals for
 * the value and 2 for amount and reference, as the catalogue and the amount field guarantee.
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

export function scaledValues(food: CatalogFood, amount: number): CatalogValues {
  const values = {} as CatalogValues;
  for (const field of CATALOG_FIELDS) values[field] = scaleHalfUp(food[field], amount, food.ref_amount);
  return values;
}

export const preparationKey = (preparation: CatalogPreparation) => `catalogue.prep.${preparation}` as const;

export type PortionProblem = "amount" | "value";

export type Portion = {
  /** The typed amount in the reference unit; null while blank or invalid. */
  amount: number | null;
  /** What will be logged: the scaled catalogue figures, or the user's own when edited. */
  values: CatalogValues;
  /** True when the user's figures differ from the catalogue's scaled ones. */
  edited: boolean;
  problem: PortionProblem | null;
  canSubmit: boolean;
};

const BLANK: CatalogValues = { calories: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null };

/** The text fields of the "edit values" panel, seeded from the scaled figures. */
export type Override = Record<CatalogField, string>;

export function seedOverride(values: CatalogValues, language: "en" | "tr"): Override {
  const text = {} as Override;
  for (const field of CATALOG_FIELDS) text[field] = formatInput(values[field], language);
  return text;
}

/**
 * What the portion screen shows for the typed amount. A positive amount (comma or dot decimal,
 * up to two decimals) is required. `override` is the user's own figures, if they opened the edit
 * panel; a blank field there means "unknown", an invalid one blocks submitting.
 */
export function resolvePortion(food: CatalogFood, amountText: string, override: Override | null): Portion {
  const parsed = parseDecimal(amountText, MAX_AMOUNT);
  if (parsed.state !== "ok" || parsed.value <= 0) {
    return { amount: null, values: BLANK, edited: false, problem: "amount", canSubmit: false };
  }
  const amount = parsed.value;
  const scaled = scaledValues(food, amount);
  if (override === null) return { amount, values: scaled, edited: false, problem: null, canSubmit: true };

  const values = {} as CatalogValues;
  for (const field of CATALOG_FIELDS) {
    const text = override[field];
    if (text.trim() !== "" && parseDecimal(text, field === "calories" ? 100_000 : 10_000).state !== "ok") {
      return { amount, values: scaled, edited: false, problem: "value", canSubmit: false };
    }
    values[field] = numberOrNull(text, field === "calories" ? 100_000 : 10_000);
  }
  const edited = CATALOG_FIELDS.some((field) => values[field] !== scaled[field]);
  const usable = (values.calories ?? 0) > 0 || (values.protein_g ?? 0) > 0 || (values.carbs_g ?? 0) > 0 || (values.fat_g ?? 0) > 0;
  return { amount, values, edited, problem: usable ? null : "value", canSubmit: usable };
}

/**
 * The create request for a portion. The nutrient fields are left out unless the figures were
 * edited, so the server applies its own scaling of the catalogue values; an edit sends the five
 * figures and marks the calories as typed.
 */
export function entryFromCatalogue(
  food: CatalogFood,
  portion: Portion,
  meal: Meal,
  ctx: SubmitContext,
): NewEntry {
  if (portion.amount === null) throw new Error("A catalogue entry needs a valid amount");
  const body: NewEntry = {
    request_id: ctx.requestId,
    meal,
    log_date: ctx.date,
    catalog_food_id: food.id,
    amount: portion.amount,
    unit: food.ref_unit,
  };
  if (portion.edited) {
    Object.assign(body, portion.values);
    body.kcal_source = portion.values.calories === null ? null : "manual";
  }
  if (ctx.date === ctx.today) body.eaten_at = ctx.now.toISOString();
  return body;
}

/** "Raw · 120 kcal / 100 g" style summary for a result row (language-neutral parts only). */
export function referenceText(food: CatalogFood): string {
  return `${food.ref_amount} ${food.ref_unit}`;
}

/** The provider's page for the record, shown as text (never fetched by the app). */
export function sourceLine(food: Pick<CatalogFood, "dataset" | "dataset_release" | "provider_record_id">): string {
  return `USDA FoodData Central · ${food.dataset} ${food.dataset_release} · FDC ${food.provider_record_id}`;
}
