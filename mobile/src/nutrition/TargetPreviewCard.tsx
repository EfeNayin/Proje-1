import { Pressable, StyleSheet, Text, View } from "react-native";

import type { MaintenanceEstimate, TargetPreview } from "../api/nutrition";
import { useI18n } from "../i18n";
import { light, lightMacro } from "../lightTheme";
import { ACTIVITY_CATEGORIES } from "./maintenance";
import type { ActivityCategory, GoalKind } from "./maintenance";
import { Heading, PrimaryButton, TextButton, parts } from "./MaintenanceParts";

const goals: readonly GoalKind[] = ["cut", "maintain", "bulk"];
export type PreviewSet = Record<GoalKind, TargetPreview>;
export function hasPreviews(value: MaintenanceEstimate["goal_previews"]): value is PreviewSet {
  return !!value && goals.every(key => {
    const entry = value[key];
    return entry && [entry.calorie_goal, entry.protein_goal_g, entry.carb_goal_g, entry.fat_goal_g]
      .every(n => Number.isInteger(n) && n >= 0) && entry.calorie_goal > 0;
  });
}

function Option({ label, hint, selected, onPress }: {
  label: string; hint?: string; selected: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ checked: selected }} onPress={onPress}
      style={[s.option, selected && s.checked]}>
      <View style={s.fill}>
        <Text style={s.label}>{label}</Text>
        {hint && <Text style={s.hint}>{hint}</Text>}
      </View>
      <View style={[s.circle, selected && s.checked]}>{selected && <View style={s.check} />}</View>
    </Pressable>
  );
}

function Macro({ label, grams, color }: { label: string; grams: number; color: string }) {
  return (
    <View accessible style={s.fill}>
      <View style={s.inline}>
        <View style={[s.dot, { backgroundColor: color }]} />
        <Text style={s.macroText}>{label}</Text>
      </View>
      <Text style={s.grams}>{grams} g</Text>
    </View>
  );
}

type Props = {
  maintenance: number;
  previews: PreviewSet;
  level: ActivityCategory;
  goal: GoalKind | null;
  hasTargets: boolean | null;
  panel: "details" | "activity" | null;
  setPanel: (panel: Props["panel"]) => void;
  selectLevel: (level: ActivityCategory | null) => void;
  selectGoal: (goal: GoalKind | null) => void;
  confirm: () => void;
  leave: () => void;
  busy: boolean;
  error: boolean;
};

export function TargetPreviewCard({
  maintenance, previews, level, goal, hasTargets, panel, setPanel, selectLevel,
  selectGoal, confirm, leave, busy, error,
}: Props) {
  const { t, locale } = useI18n();
  const values = previews[goal ?? "maintain"];
  const kcal = goal ? values.calorie_goal : maintenance;
  const format = (n: number) => n.toLocaleString(locale);
  const editing = panel === "activity";
  const detailed = panel === "details";
  return (
    <View>
      <View style={s.card}>
        <View accessible accessibilityLiveRegion="polite">
          <Text style={s.secondary}>{goal
            ? t("maintenance.targetCaption", { goal: t(`maintenance.goal.${goal}`) })
            : t("maintenance.estimateLabel")}</Text>
          <View style={s.kcalRow}>
            <Text style={s.kcal}>{format(Math.round(kcal / 50) * 50)}</Text>
            <Text style={s.unit}>{t("maintenance.dailyUnit")}</Text>
          </View>
          {(goal || maintenance === values.calorie_goal) && (
            <View style={s.macros}>
              <Macro label={t("diet.protein")} grams={values.protein_goal_g} color={lightMacro.protein} />
              <Macro label={t("maintenance.shortCarbs")} grams={values.carb_goal_g} color={lightMacro.carbs} />
              <Macro label={t("diet.fat")} grams={values.fat_goal_g} color={lightMacro.fat} />
            </View>
          )}
          {!goal && maintenance === values.calorie_goal && (
            <Text style={parts.note}>{t("maintenance.sampleMacros")}</Text>
          )}
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: detailed }}
          accessibilityLabel={t("maintenance.details")} style={s.details}
          onPress={() => setPanel(detailed ? null : "details")}>
          <Text style={s.hint}>{t("maintenance.details")} {detailed ? "−" : "+"}</Text>
        </Pressable>
        {detailed && (
          <View>
            <Text style={s.secondary}>{t("maintenance.rawMaintenance", { kcal: format(maintenance) })}</Text>
            {goal && <Text style={s.secondary}>{t("maintenance.rawGoal", { kcal: format(kcal) })}</Text>}
            <Text style={parts.note}>{t("maintenance.rounding")}</Text>
          </View>
        )}
      </View>

      <View pointerEvents={busy ? "none" : "auto"} accessibilityElementsHidden={busy}>
        <View style={s.level}>
          <Text style={[s.secondary, s.fill]}>{t("maintenance.levelTitle")} · <Text style={s.label}>
            {t(`maintenance.level.${level}`)}
          </Text></Text>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: editing }}
            accessibilityLabel={t(editing ? "common.close" : "maintenance.editLevel")}
            onPress={() => setPanel(editing ? null : "activity")} style={s.details}>
            <Text style={s.label}>{t(editing ? "common.close" : "maintenance.editLevel")}</Text>
          </Pressable>
        </View>
        {editing && (
          <View style={parts.stack}>
            <View accessibilityRole="radiogroup" style={parts.stack}>
              {ACTIVITY_CATEGORIES.map(key => (
                <Option key={key} selected={level === key} label={t(`maintenance.level.${key}`)}
                  hint={t(`maintenance.hint.${key}`)}
                  onPress={() => level === key ? setPanel(null) : selectLevel(key)} />
              ))}
            </View>
            <TextButton label={t("maintenance.resetLevel")} onPress={() => selectLevel(null)} />
          </View>
        )}

        <Heading>{t("maintenance.choose")}</Heading>
        <View accessibilityRole="radiogroup" style={parts.stack}>
          {goals.map(key => (
            <Option key={key} label={t(`maintenance.goal.${key}`)} selected={goal === key}
              onPress={() => selectGoal(goal === key ? null : key)} />
          ))}
        </View>
        {!goal && (
          <Text style={parts.note}>{t(hasTargets ? "maintenance.setupFinishNote" : "maintenance.noGoal")}</Text>
        )}
        {goal && hasTargets !== false && (
          <Text style={parts.note}>{t(hasTargets ? "maintenance.goalOverwrite" : "maintenance.unknownTargets")}</Text>
        )}
      </View>
      {error && <Text accessibilityRole="alert" style={parts.error}>{t("maintenance.saveFailed")}</Text>}
      <PrimaryButton disabled={busy} label={t(goal ? "maintenance.startGoal" : "maintenance.continueMaintenance")}
        onPress={confirm} />
      {!busy && <TextButton muted label={t("maintenance.skip")} onPress={leave} />}
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  card: { backgroundColor: light.surface, borderRadius: 22, padding: 18, paddingBottom: 8, marginTop: 16 },
  secondary: { color: light.textSecondary, fontSize: 15 },
  kcalRow: { flexDirection: "row", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginTop: 4 },
  kcal: { fontSize: 45, fontWeight: "700", color: light.text, letterSpacing: -1.5, fontVariant: ["tabular-nums"] },
  unit: { fontSize: 17, color: light.textSecondary, fontWeight: "600" },
  macros: { flexDirection: "row", gap: 6, borderTopColor: light.separator, borderTopWidth: 1, paddingTop: 14, marginTop: 16 },
  inline: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  macroText: { color: light.textSecondary, fontSize: 13, flexShrink: 1 },
  grams: { fontSize: 19, fontWeight: "700", color: light.text, marginTop: 3 },
  details: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  level: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10, paddingHorizontal: 3 },
  label: { color: light.text, fontSize: 16, fontWeight: "600" },
  hint: { color: light.textSecondary, fontSize: 14, marginTop: 3 },
  option: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, borderWidth: 2,
    borderColor: light.surface, backgroundColor: light.surface, borderRadius: 16, padding: 13 },
  circle: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: light.separator,
    justifyContent: "center", alignItems: "center" },
  checked: { borderColor: light.primary },
  check: { width: 10, height: 10, borderRadius: 5, backgroundColor: light.primary },
});
