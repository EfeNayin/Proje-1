/**
 * Food log endpoints: the daily log, saved foods, and the one-time transfer of the older
 * on-device journal. The server owns the data; see backend/app/domains/nutrition/food_service.py.
 *
 * Numbers are plain JSON numbers with at most two decimals. A nutrient that is `null` is
 * UNKNOWN, which is not the same as 0; nothing in the app may turn one into the other.
 */

import { apiRequest } from "./client";

export type Meal = "breakfast" | "lunch" | "dinner" | "snack";
export type FoodUnit = "g" | "ml" | "serving";
export type KcalSource = "computed" | "manual";

export type NutrientField =
  | "calories"
  | "protein_g"
  | "carbs_g"
  | "fat_g"
  | "fiber_g"
  | "sugar_g"
  | "saturated_fat_g"
  | "salt_g";
export type NutrientValues = Record<NutrientField, number | null>;

export type CatalogPreparation = "raw" | "dry" | "cooked" | "canned" | "as_sold";
export type CatalogCategory =
  | "protein"
  | "dairy"
  | "grains"
  | "legumes"
  | "vegetables"
  | "fruit"
  | "nuts_oils";

/**
 * Where a catalogue-derived food's numbers came from, copied when it was saved or logged.
 * `provider` (who published the figures) is not `capture` (how they reached this account).
 * `edited` is true once the stored figures differ from `reference` scaled to the amount; the
 * reference always keeps the provider's own values.
 */
export type FoodSource = {
  provider: string;
  provider_record_id: string;
  dataset: string;
  dataset_release: string;
  published_on: string | null;
  verified_on: string;
  source_url: string;
  license: string;
  /** The provider's own (English) description. */
  description: string;
  name_tr: string;
  preparation: CatalogPreparation;
  category: CatalogCategory;
  capture: string;
  reference: {
    amount: number;
    unit: FoodUnit;
    carb_basis: "total" | "available";
    nutrients: Record<string, number | null>;
  };
  edited: boolean;
};

/** A generic reference food of the shared, read-only catalogue; figures are per ref_amount. */
export type CatalogFood = {
  id: string;
  provider: string;
  provider_record_id: string;
  dataset: string;
  dataset_release: string;
  published_on: string | null;
  verified_on: string;
  source_url: string;
  source_license: string;
  name_tr: string;
  name_en: string;
  category: CatalogCategory;
  category_tr: string;
  preparation: CatalogPreparation;
  ref_amount: number;
  ref_unit: "g" | "ml";
  carb_basis: "total" | "available";
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  note: string | null;
};

export type FoodEntry = NutrientValues & {
  id: string;
  /** Null only for entries that came from an older device journal without a meal. */
  meal: Meal | null;
  /** The diary day, "YYYY-MM-DD", in the user's calendar. Authoritative for grouping. */
  log_date: string;
  /** When it was eaten, if that was known; null for backfilled, copied and repeated entries. */
  eaten_at: string | null;
  name: string | null;
  amount: number | null;
  unit: FoodUnit | null;
  kcal_source: KcalSource | null;
  user_food_id: string | null;
  created_at: string;
  /** Set when the food came from the shared catalogue. */
  catalog_food_id?: string | null;
  source?: FoodSource | null;
};

export type DayTotals = {
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
};

export type DayGoals = {
  calorie_goal: number | null;
  protein_goal_g: number | null;
  carb_goal_g: number | null;
  fat_goal_g: number | null;
  /** snapshot: frozen on the day itself. current: today's goals. none: no goals. */
  source: "snapshot" | "current" | "none";
};

export type MealGroup = { meal: Meal | null; totals: DayTotals; entries: FoodEntry[] };

export type FoodDay = {
  date: string;
  entry_count: number;
  totals: DayTotals;
  goals: DayGoals;
  meals: MealGroup[];
};

export type FoodHistory = { days: FoodDay[]; next_before: string | null };

export type UserFood = NutrientValues & {
  id: string;
  name: string;
  brand: string | null;
  ref_amount: number;
  ref_unit: FoodUnit;
  kcal_source: KcalSource | null;
  is_favorite: boolean;
  last_amount: number | null;
  created_at: string;
  catalog_food_id?: string | null;
  source?: FoodSource | null;
};

export type UserFoodInput = Partial<NutrientValues> & {
  name: string;
  brand?: string | null;
  ref_amount: number;
  ref_unit: FoodUnit;
  kcal_source?: KcalSource | null;
  is_favorite?: boolean;
};

export type RecentFood = NutrientValues & {
  user_food_id: string | null;
  name: string;
  amount: number | null;
  unit: FoodUnit | null;
  kcal_source: KcalSource | null;
  is_favorite: boolean;
  last_logged_on: string;
  catalog_food_id?: string | null;
  /** The entry of the last use, when it carries a source (see NewEntry.origin_entry_id). */
  origin_entry_id?: string | null;
};

export type NewEntry = Partial<NutrientValues> & {
  /** Makes the request safe to retry; keep it until the request is known to have succeeded. */
  request_id: string;
  meal: Meal;
  /** At least one of log_date / eaten_at. Send eaten_at only for food eaten about now. */
  log_date?: string;
  eaten_at?: string;
  name?: string | null;
  amount?: number | null;
  unit?: FoodUnit | null;
  kcal_source?: KcalSource | null;
  user_food_id?: string | null;
  save_food?: UserFoodInput | null;
  /**
   * A food of the shared catalogue, in its reference unit. With no nutrient fields the server
   * scales the catalogue's own figures; with them they are the user's edit and the entry is
   * marked edited. Never sent together with user_food_id. With save_food it only says where
   * the saved figures started.
   */
  catalog_food_id?: string | null;
  /**
   * With save_food only: the saved food or log entry this one was built from. The server
   * copies its source; at most one of these and catalog_food_id.
   */
  origin_food_id?: string | null;
  origin_entry_id?: string | null;
};

export type EntryPatch = Partial<NutrientValues> & {
  meal?: Meal;
  log_date?: string;
  name?: string | null;
  amount?: number | null;
  unit?: FoodUnit | null;
  kcal_source?: KcalSource | null;
};

export type ImportEntry = Partial<NutrientValues> & {
  source_ref: string;
  log_date: string;
  time?: string | null;
  meal?: Meal | null;
  name?: string | null;
  amount?: number | null;
  unit?: FoodUnit | null;
  kcal_source?: KcalSource | null;
};

export type ImportRequest = {
  foods: UserFoodInput[];
  entries: ImportEntry[];
  day_goals: {
    log_date: string;
    calorie_goal: number | null;
    protein_goal_g: number | null;
    carb_goal_g: number | null;
    fat_goal_g: number | null;
  }[];
};

export type ImportResult = {
  persisted: boolean;
  entries_created: number;
  entries_unchanged: number;
  /** Transferred before and deleted from the account since: not created again. */
  entries_deleted: number;
  entries_conflicting: string[];
  entries_adjusted: number;
  foods_created: number;
  foods_matched: number;
  day_goals_created: number;
  day_goals_kept: number;
};

const q = (params: Record<string, string | number | boolean | null | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
  return parts.length ? `?${parts.join("&")}` : "";
};

export const foodApi = {
  fetchDay: (date: string) => apiRequest<FoodDay>(`/nutrition/log${q({ date })}`),
  fetchHistory: (before?: string | null) =>
    apiRequest<FoodHistory>(`/nutrition/log/history${q({ before })}`),
  createEntry: (body: NewEntry) =>
    apiRequest<FoodEntry>("/nutrition/log", { method: "POST", body }),
  updateEntry: (id: string, patch: EntryPatch) =>
    apiRequest<FoodEntry>(`/nutrition/log/${id}`, { method: "PATCH", body: patch }),
  deleteEntry: (id: string) =>
    apiRequest<void>(`/nutrition/log/${id}`, { method: "DELETE" }),
  /** Undo of a delete: the server puts the entry back as it was, under the same id. */
  restoreEntry: (id: string, body: { request_id: string }) =>
    apiRequest<FoodEntry>(`/nutrition/log/${id}/restore`, { method: "POST", body }),
  copyEntry: (id: string, body: { request_id: string; target_date: string; meal?: Meal }) =>
    apiRequest<FoodEntry>(`/nutrition/log/${id}/copy`, { method: "POST", body }),
  repeatMeal: (body: {
    request_id: string;
    source_date: string;
    source_meal: Meal;
    target_date: string;
    target_meal?: Meal;
  }) => apiRequest<FoodEntry[]>("/nutrition/log/repeat", { method: "POST", body }),

  listFoods: (params: { q?: string; favorite?: boolean; limit?: number; offset?: number } = {}) =>
    apiRequest<UserFood[]>(`/nutrition/foods${q(params)}`),
  recentFoods: () => apiRequest<RecentFood[]>("/nutrition/foods/recent"),
  createFood: (body: UserFoodInput) =>
    apiRequest<UserFood>("/nutrition/foods", { method: "POST", body }),
  updateFood: (id: string, patch: Partial<UserFoodInput>) =>
    apiRequest<UserFood>(`/nutrition/foods/${id}`, { method: "PATCH", body: patch }),
  deleteFood: (id: string) =>
    apiRequest<void>(`/nutrition/foods/${id}`, { method: "DELETE" }),

  /** Read-only: the same rows for every account. Matching ignores case, accents and Turkish ı/İ. */
  searchCatalogue: (
    params: { q?: string; category?: CatalogCategory; limit?: number; offset?: number } = {},
  ) => apiRequest<CatalogFood[]>(`/nutrition/catalogue${q(params)}`),
  /** Copies a catalogue food into My foods (optionally starred); the copy is the user's own. */
  saveCatalogueFood: (id: string, isFavorite: boolean) =>
    apiRequest<UserFood>(`/nutrition/catalogue/${id}/save`, {
      method: "POST",
      body: { is_favorite: isFavorite },
    }),

  importChunk: (body: ImportRequest) =>
    apiRequest<ImportResult>("/nutrition/import", { method: "POST", body }),
};

export type FoodApi = typeof foodApi;
