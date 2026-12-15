/**
 * Maintenance estimate result: "Tahmini koruma kalorisi" as a read-only preview.
 *
 * The number comes from the server's stateless estimate; showing it saves nothing. Saving the
 * typed profile values and picking a cut/maintain/bulk goal are separate, explicit taps that go
 * through the existing profile endpoints (details) and one atomic server confirmation (goal).
 * Opened as first entry (origin "setup"), the finish button saves the profile fields and the
 * confirmed category (plus the goal when one was picked) in that same confirmation and then
 * opens the app; a failed save keeps the person here. Incomplete, under-age or
 * pregnancy/breastfeeding answers get a clear skip or manual path instead of a number.
 */

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { updateMe } from "../../src/api/auth";
import type { UserUpdateInput } from "../../src/api/auth";
import { fetchBodySummary, listMeasurements, upsertMeasurement } from "../../src/api/body";
import { applyEstimateGoal, estimateMaintenance, fetchNutritionGoals } from "../../src/api/nutrition";
import type { MaintenanceEstimate } from "../../src/api/nutrition";
import { useAuth } from "../../src/auth/AuthContext";
import { useI18n } from "../../src/i18n";
import { light } from "../../src/lightTheme";
import {
  Choice,
  Heading,
  PrimaryButton,
  TextButton,
  leaveHref,
  parts,
} from "../../src/nutrition/MaintenanceParts";
import {
  ACTIVITY_CATEGORIES,
  MISSING_MESSAGE_KEY,
  buildApplyRequest,
  buildEstimateRequest,
  commitWrites,
  hasWrites,
  maintenanceDraft,
  planProfileWrites,
  todayIn,
} from "../../src/nutrition/maintenance";
import { TargetPreviewCard, hasPreviews } from "../../src/nutrition/TargetPreviewCard";
import type { GoalKind, WritePlan } from "../../src/nutrition/maintenance";
import { formatWeightValue } from "../../src/units/weight";
import type { WeightUnit } from "../../src/units/weight";

const GOALS: readonly GoalKind[] = ["cut", "maintain", "bulk"];

type Phase = "loading" | "failed" | "done";

export default function MaintenanceResultScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const { user, refreshProfile } = useAuth();
  const { origin } = useLocalSearchParams<{ origin?: string }>();
  const isSetup = origin === "setup";
  const saving = useRef(false);
  const [panel, setPanel] = useState<"details" | "activity" | null>(null);
  const userId = user?.id;
  const unit: WeightUnit = user?.weight_unit === "lb" ? "lb" : "kg";

  const [phase, setPhase] = useState<Phase>("loading");
  const [response, setResponse] = useState<{
    owner: string;
    unit: WeightUnit;
    estimate: MaintenanceEstimate;
  } | null>(null);
  const estimate = response && response.owner === userId && response.unit === unit ? response.estimate : null;
  const [reloadKey, setReloadKey] = useState(0);
  const [hasTargets, setHasTargets] = useState<boolean | null>(null);
  const [pendingGoal, setPendingGoal] = useState<GoalKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const reload = () => {
    setPhase("loading");
    setReloadKey((key) => key + 1);
  };

  useEffect(() => {
    let cancelled = false;
    if (!userId) return;
    const request = buildEstimateRequest(maintenanceDraft.get(userId), unit);
    estimateMaintenance(request, isSetup)
      .then((next) => {
        if (cancelled) return;
        if (next.status === "ok" && next.goal_previews !== undefined &&
            (!hasPreviews(next.goal_previews) || !next.activity_level)) {
          setPhase("failed");
          return;
        }
        setResponse({ owner: userId, unit, estimate: next });
        setPhase("done");
      })
      .catch(() => {
        if (!cancelled) setPhase("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [userId, unit, reloadKey, isSetup]);

  // Whether a goal pick would replace saved targets (unknown counts as yes).
  useEffect(() => {
    let cancelled = false;
    fetchNutritionGoals()
      .then((goals) => {
        if (!cancelled) setHasTargets([
          goals.nutrition_goal, goals.calorie_goal, goals.protein_goal_g, goals.carb_goal_g, goals.fat_goal_g,
        ].some(value => value != null));
      })
      .catch(() => !cancelled && setHasTargets(null));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!user) return null;
  const profile = user;

  const leave = () => router.dismissTo(leaveHref(origin));
  const manual = () => router.dismissTo("/profile/nutrition-goals");

  const buildPlan = async (): Promise<WritePlan> => {
    const latest = (await listMeasurements(1)).items[0] ?? null;
    return planProfileWrites({
      draft: maintenanceDraft.get(profile.id),
      unit,
      profile,
      latest,
      today: todayIn(profile.timezone),
    });
  };
  const deps = {
    updateMe: (changes: Record<string, unknown>) => updateMe(changes as UserUpdateInput),
    upsertMeasurement,
  };

  const correctLevel = (level: (typeof ACTIVITY_CATEGORIES)[number] | null) => {
    setPanel(null);
    setSaveError(false);
    maintenanceDraft.update(profile.id, { activityOverride: level });
    setNotice(null);
    reload();
  };

  // The latest saved weight replaces the typed one, then the same server estimate is rerun.
  const recalculate = async () => {
    setNotice(null);
    try {
      const summary = await fetchBodySummary();
      if (summary.current_weight_kg !== null) {
        maintenanceDraft.update(profile.id, {
          weightText: formatWeightValue(Number(summary.current_weight_kg), unit),
        });
      }
      reload();
    } catch {
      setPhase("failed");
    }
  };

  const saveInfo = async () => {
    setBusy(true);
    setSaveError(false);
    try {
      const plan = await buildPlan();
      if (!hasWrites(plan)) {
        setNotice(t("maintenance.nothingToSave"));
        return;
      }
      await commitWrites(plan, {}, deps);
      await refreshProfile();
      setNotice(t("maintenance.saved"));
    } catch {
      setSaveError(true);
    } finally {
      setBusy(false);
    }
  };

  // The one explicit confirmation. With a goal (from either origin) goal and targets are set;
  // without one (first entry only) the targets are left as they were.
  const confirm = async (goal: GoalKind | null) => {
    const level = estimate?.activity_level;
    if (!level || busy || saving.current || phase !== "done" || estimate?.status !== "ok") return;
    saving.current = true;
    setBusy(true);
    setSaveError(false);
    try {
      const request = buildApplyRequest(maintenanceDraft.get(profile.id), unit, {
        activity_level: level,
        ...(goal !== null ? { nutrition_goal: goal } : {}),
      });
      if (request === null) {
        saving.current = false;
        setBusy(false);
        setSaveError(true);
        return;
      }
      // One server call: validated, recalculated and written atomically, or not at all.
      await applyEstimateGoal(request);
    } catch {
      saving.current = false;
      setSaveError(true);
      setBusy(false);
      return;
    }
    // Saved. A failed profile refresh must not keep the person in the setup.
    try {
      await refreshProfile();
    } catch {
      // The next profile load picks the saved values up.
    }
    if (isSetup) {
      if (!maintenanceDraft.finishSetup(profile.id)) return;
      router.dismissTo("/");
    } else router.dismissTo({ pathname: "/profile/nutrition-goals", params: { refreshed: String(Date.now()) } });
  };

  let body;
  if (phase === "loading") {
    body = <ActivityIndicator color={light.textSecondary} accessibilityLabel={t("maintenance.loading")} style={{ marginTop: 32 }} />;
  } else if (phase === "failed" || estimate === null) {
    body = (
      <View>
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={parts.info}>
          {t("maintenance.failed")}
        </Text>
        <PrimaryButton label={t("common.tryAgain")} onPress={() => reload()} />
        <TextButton muted label={t("maintenance.skip")} onPress={leave} />
      </View>
    );
  } else if (estimate.status === "needs_input") {
    body = (
      <View>
        <Text style={parts.info}>{t("maintenance.needsInput")}</Text>
        {estimate.missing.map((key) => (
          <Text key={key} style={parts.info}>
            {`• ${t((MISSING_MESSAGE_KEY[key] ?? "maintenance.missing.activity") as Parameters<typeof t>[0])}`}
          </Text>
        ))}
        <PrimaryButton label={t("maintenance.back")} onPress={() => router.back()} />
        <TextButton label={t("maintenance.manual")} onPress={manual} />
        <TextButton muted label={t("maintenance.skip")} onPress={leave} />
      </View>
    );
  } else if (estimate.status !== "ok" || estimate.maintenance_kcal === null) {
    body = (
      <View>
        <Text accessibilityRole="alert" style={parts.info}>
          {t(estimate.status === "adult_only" ? "maintenance.adultOnly" : "maintenance.notSupported")}
        </Text>
        <PrimaryButton label={t("maintenance.manual")} onPress={manual} />
        <TextButton muted label={t("maintenance.skip")} onPress={leave} />
      </View>
    );
  } else if (isSetup && estimate.activity_level && hasPreviews(estimate.goal_previews)) {
    body = (
      <TargetPreviewCard
        maintenance={estimate.maintenance_kcal}
        previews={estimate.goal_previews}
        level={estimate.activity_level}
        goal={pendingGoal}
        hasTargets={hasTargets}
        panel={panel}
        setPanel={setPanel}
        selectLevel={correctLevel}
        selectGoal={goal => { setSaveError(false); setPendingGoal(goal); }}
        confirm={() => void confirm(pendingGoal)}
        busy={busy}
        error={saveError}
        leave={leave}
      />
    );
  } else {
    body = (
      <View>
        <View style={parts.card}>
          <Text style={parts.label}>{t("maintenance.estimateLabel")}</Text>
          <Text accessibilityRole="header" style={parts.bigNumber}>
            {t("maintenance.kcalPerDay", { kcal: estimate.maintenance_kcal })}
          </Text>
          <Text style={parts.note}>{t("maintenance.startingEstimate")}</Text>
          {!isSetup && <Text style={parts.info}>{t("maintenance.nextAction")}</Text>}
        </View>

        <Heading>{t("maintenance.activityUsed")}</Heading>
        <View accessibilityRole="radiogroup" style={parts.row}>
          {ACTIVITY_CATEGORIES.map((level) => (
            <Choice
              key={level}
              label={t(`maintenance.level.${level}`)}
              selected={estimate.activity_level === level}
              onPress={() => correctLevel(level)}
            />
          ))}
        </View>
        {!isSetup && (
          <>
            <Text style={parts.note}>{t("maintenance.activitySuggested")}</Text>

            <TextButton label={t("maintenance.recalculate")} onPress={() => void recalculate()} />
            <TextButton label={t("maintenance.saveInfo")} onPress={() => void saveInfo()} />
          </>
        )}

        <Heading>{t("maintenance.goalTitle")}</Heading>
        <View accessibilityRole="radiogroup" style={parts.row}>
          {GOALS.map((goal) => (
            <Choice
              key={goal}
              label={t(`maintenance.goal.${goal}`)}
              selected={pendingGoal === goal}
              onPress={() => setPendingGoal(pendingGoal === goal ? null : goal)}
            />
          ))}
        </View>
        {pendingGoal !== null ? (
          <View>
            {hasTargets !== false ? <Text style={parts.note}>{t("maintenance.goalOverwrite")}</Text> : null}
            <PrimaryButton
              disabled={busy}
              label={t("maintenance.goalConfirm", { goal: t(`maintenance.goal.${pendingGoal}`) })}
              onPress={() => void confirm(pendingGoal)}
            />
          </View>
        ) : null}

        {notice ? (
          <Text accessibilityLiveRegion="polite" style={parts.note}>
            {notice}
          </Text>
        ) : null}
        {saveError ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={parts.error}>
            {t("maintenance.saveFailed")}
          </Text>
        ) : null}

        {isSetup && pendingGoal === null ? (
          <View>
            <Text style={parts.note}>{t(hasTargets ? "maintenance.setupFinishNote" : "maintenance.noGoal")}</Text>
            <PrimaryButton disabled={busy} label={t("maintenance.setupFinish")} onPress={() => void confirm(null)} />
            <TextButton muted label={t("maintenance.skip")} onPress={leave} />
          </View>
        ) : isSetup ? (
          <TextButton muted label={t("maintenance.skip")} onPress={leave} />
        ) : (
          <TextButton muted label={t("maintenance.finish")} onPress={leave} />
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={parts.root}
      contentContainerStyle={[parts.content, { paddingBottom: insets.bottom + 24 }]}
    >
      <Stack.Screen options={{ title: t("maintenance.screenTitle") }} />
      <Text accessibilityRole="header" style={parts.title}>
        {t(isSetup && phase === "done" && estimate?.goal_previews ? "maintenance.dailyTitle" : "maintenance.resultTitle")}
      </Text>
      {body}
    </ScrollView>
  );
}
