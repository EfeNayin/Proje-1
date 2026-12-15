/** Nutrition goal endpoints: read, auto-calculate, and manual override. */

import type { ActivityLevel, NutritionGoalKind } from "./auth";
import { apiRequest } from "./client";

export type { ActivityLevel, NutritionGoalKind };

export type NutritionGoals = {
  activity_level: ActivityLevel | null;
  nutrition_goal: NutritionGoalKind | null;
  calorie_goal: number | null;
  protein_goal_g: number | null;
  carb_goal_g: number | null;
  fat_goal_g: number | null;
  /** Empty once every input the formula needs (weight, height, date of
   * birth, gender, activity level, goal) is on file. Does not mean the
   * goals themselves are set — the user may just not have generated or
   * entered any yet. */
  missing_for_calculation: string[];
};

export type NutritionGoalsManualUpdate = Partial<{
  calorie_goal: number | null;
  protein_goal_g: number | null;
  carb_goal_g: number | null;
  fat_goal_g: number | null;
}>;

export function fetchNutritionGoals(): Promise<NutritionGoals> {
  return apiRequest<NutritionGoals>("/nutrition/goals");
}

/** Calculates goals from the Mifflin-St Jeor formula and saves them,
 * overwriting any previous value including a manual override. */
export function generateNutritionGoals(): Promise<NutritionGoals> {
  return apiRequest<NutritionGoals>("/nutrition/goals/generate", { method: "POST" });
}

export function updateNutritionGoals(
  changes: NutritionGoalsManualUpdate,
): Promise<NutritionGoals> {
  return apiRequest<NutritionGoals>("/nutrition/goals", { method: "PATCH", body: changes });
}

export type MaintenanceStatus = "ok" | "needs_input" | "adult_only" | "not_supported";

/** Read-only preview: nothing is stored and no goal is required. */
export type TargetPreview = {
  calorie_goal: number;
  protein_goal_g: number;
  carb_goal_g: number;
  fat_goal_g: number;
};

export type MaintenanceEstimate = {
  goal_previews?: Record<NutritionGoalKind, TargetPreview>;
  status: MaintenanceStatus;
  missing: string[];
  maintenance_kcal: number | null;
  suggested_activity_level: ActivityLevel | null;
  activity_level: ActivityLevel | null;
};

export type MaintenanceEstimateRequest = Partial<{
  sex: "male" | "female";
  date_of_birth: string;
  age_years: number;
  height_cm: number;
  weight_kg: number;
  pregnant_or_breastfeeding: boolean;
  daily_movement: "seated" | "standing_walking" | "mostly_active" | "physically_demanding";
  sessions_per_week: number;
  session_minutes: number;
  activity_level: ActivityLevel;
}>;

export function estimateMaintenance(
  request: MaintenanceEstimateRequest,
  includePreviews = false,
): Promise<MaintenanceEstimate> {
  const query = includePreviews ? "?include_goal_previews=true" : "";
  return apiRequest<MaintenanceEstimate>("/nutrition/maintenance-estimate" + query, {
    method: "POST",
    body: request,
  });
}

export type ApplyEstimateRequest = {
  sex: "male" | "female";
  date_of_birth: string;
  height_cm: number;
  weight_kg: number;
  pregnant_or_breastfeeding?: boolean;
  activity_level: ActivityLevel;
  nutrition_goal?: "cut" | "maintain" | "bulk";
  body_fat_pct?: number;
};

/** The explicit confirmation: the server validates, recalculates and saves profile, weigh-in,
 * goal, activity level and every target in one transaction (all or nothing). */
export function applyEstimateGoal(request: ApplyEstimateRequest): Promise<NutritionGoals> {
  return apiRequest<NutritionGoals>("/nutrition/goals/apply-estimate", {
    method: "POST",
    body: request,
  });
}
