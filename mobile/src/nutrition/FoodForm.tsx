/**
 * Screen 2 of Add food: the manual form.
 *
 * Protein first, then carbs and fat. "Total" is what was eaten; "From label · per 100" is a
 * packaged food's label, scaled by the amount eaten. Calories are worked out from the macros
 * (4/4/9, marked as an estimate) until the user types their own figure, which is then kept
 * as typed. A typed figure far from the macros, or one that looks like kilojoules, gets a soft
 * hint and is never blocked. Everything the rules decide is in foodMath.ts; this file only shows it.
 */

import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import type { FoodUnit, Meal } from "../api/food";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { light, lightMacro } from "../lightTheme";
import { formatAmount } from "./dietJournal";
import {
  AMOUNT_CHIPS,
  MEALS,
  withName,
  type FoodFormState,
  type FormProblem,
  type ResolvedForm,
} from "./foodMath";

const PROBLEM_TEXT: Record<FormProblem, MessageKey> = {
  invalid_number: "diet.invalidNumber",
  amount_needed: "diet.needsAmount",
  saturated_over_fat: "diet.satOverFat",
  sugar_over_carbs: "diet.sugarOverCarbs",
  calories_needed: "diet.needsCalories",
  name_too_long: "diet.nameTooLong",
};

export function MealChoices({ meal, select }: { meal: Meal; select: (meal: Meal) => void }) {
  const { t } = useI18n();
  return (
    <View style={s.meals}>
      {MEALS.map((key) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(`diet.${key}`)}
          accessibilityState={{ selected: key === meal }}
          key={key}
          onPress={() => select(key)}
          style={[s.meal, key === meal && s.chosen]}
        >
          <Text style={[s.mealText, key === meal && s.chosenText]}>{t(`diet.${key}`)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

type TextField =
  | "protein"
  | "carbs"
  | "fat"
  | "calories"
  | "amount"
  | "fiber_g"
  | "sugar_g"
  | "saturated_fat_g"
  | "salt_g";

type Props = {
  form: FoodFormState;
  resolved: ResolvedForm;
  onChange: (next: FoodFormState) => void;
  details: boolean;
  onToggleDetails: () => void;
};

export function FoodForm({ form, resolved, onChange, details, onToggleDetails }: Props) {
  const { t, language } = useI18n();
  const per100 = form.mode === "per100";
  const set = (patch: Partial<FoodFormState>) => onChange({ ...form, ...patch });
  const hasName = form.name.trim() !== "";

  const field = (key: TextField, label: string, plain = false) => (
    <TextInput
      accessibilityLabel={label}
      value={form[key]}
      onChangeText={(value) => set({ [key]: value } as Partial<FoodFormState>)}
      keyboardType="decimal-pad"
      placeholder="—"
      placeholderTextColor={light.textSecondary}
      maxLength={12}
      selectTextOnFocus
      style={plain ? s.plainNumber : s.number}
    />
  );

  const visibleProblems = resolved.problems.filter((p) => p !== "calories_needed" && p !== "amount_needed");
  // "Needs calories" and "needs amount" are prompts, not errors: shown quietly, and only once
  // the user has started, so an empty form is not shouting at them.
  const started = [form.protein, form.carbs, form.fat, form.calories, form.amount].some((v) => v.trim() !== "");
  const prompts = started
    ? resolved.problems.filter((p) => p === "calories_needed" || p === "amount_needed")
    : [];
  const shownCalories = per100 ? resolved.reference.calories : resolved.totals.calories;

  return (
    <View style={s.body}>
      <View style={s.panel}>
        <Text style={s.muted}>{t("diet.foodName")}</Text>
        <TextInput
          accessibilityLabel={t("diet.foodName")}
          value={form.name}
          onChangeText={(name) => onChange(withName(form, name))}
          placeholder={t("diet.foodExample")}
          placeholderTextColor={light.textSecondary}
          maxLength={80}
          style={s.name}
          returnKeyType="done"
        />
      </View>

      <View style={s.segment}>
        <Option text={t("diet.byTotal")} active={!per100} onPress={() => set({ mode: "total" })} />
        <Option
          text={t("diet.byLabel")}
          active={per100}
          onPress={() => set({ mode: "per100", unit: form.unit === "ml" ? "ml" : "g" })}
        />
      </View>
      {per100 ? (
        <View style={s.segment}>
          <Option text="100 g" active={form.unit === "g"} onPress={() => set({ unit: "g" })} />
          <Option text="100 ml" active={form.unit === "ml"} onPress={() => set({ unit: "ml" })} />
        </View>
      ) : null}

      <View style={s.stack}>
        <Text style={s.muted}>
          {per100 ? t("diet.valuesFor", { unit: form.unit }) : t("diet.totalMacros")}
        </Text>
        <View style={s.row}>
          {(["protein", "carbs", "fat"] as const).map((key) => (
            <View key={key} style={s.macro}>
              <View style={s.macroTitle}>
                <View style={[s.dot, { backgroundColor: lightMacro[key] }]} />
                <Text style={s.macroLabel}>{t(`diet.${key}`)}</Text>
              </View>
              <View style={s.baseline}>
                {field(key, t(`diet.${key}`))}
                <Text style={s.muted}>g</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      <View style={s.panel}>
        <View style={s.between}>
          <Text style={s.muted}>{t("diet.calories")}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(form.manualCalories ? "diet.auto" : "diet.override")}
            onPress={() =>
              set({
                manualCalories: !form.manualCalories,
                // Typing over the estimate starts from the estimate, not from a blank.
                calories:
                  !form.manualCalories && form.calories.trim() === "" && resolved.reference.calories !== null
                    ? String(resolved.reference.calories).replace(".", language === "tr" ? "," : ".")
                    : form.calories,
              })
            }
            hitSlop={6}
          >
            <Text style={s.link}>{t(form.manualCalories ? "diet.auto" : "diet.override")}</Text>
          </Pressable>
        </View>
        <View style={s.baseline}>
          {form.manualCalories ? (
            field("calories", `${t("diet.calories")} (kcal)`)
          ) : (
            <Text accessibilityLabel={`${t("diet.calories")} ${formatAmount(shownCalories)}`} style={s.energy}>
              {formatAmount(shownCalories)}
            </Text>
          )}
          <Text style={s.muted}>kcal{per100 ? ` / 100 ${form.unit}` : ""}</Text>
          {!form.manualCalories && resolved.kcalSource === "computed" ? (
            <Text style={s.calc}>{t("diet.estimate")}</Text>
          ) : null}
        </View>
        {resolved.hint === "kilojoules" ? (
          <Text accessibilityRole="alert" style={s.hint}>
            {t("diet.hintKj")}
          </Text>
        ) : resolved.hint === "differs" ? (
          <Text accessibilityRole="alert" style={s.hint}>
            {t("diet.warn", { kcal: formatAmount(resolved.estimate) })}
          </Text>
        ) : null}
      </View>

      {per100 ? (
        <View style={s.panel}>
          <View style={s.row}>
            <Text style={s.label}>{t("diet.amount")}</Text>
            {field("amount", t("diet.amountA11y", { unit: form.unit }), true)}
            <Text style={s.muted}>{form.unit}</Text>
          </View>
          <View style={s.chips}>
            {AMOUNT_CHIPS.map((chip) => (
              <Pressable
                key={chip}
                accessibilityRole="button"
                accessibilityLabel={`${chip} ${form.unit}`}
                accessibilityState={{ selected: form.amount.trim() === String(chip) }}
                onPress={() => set({ amount: String(chip) })}
                style={[s.chip, form.amount.trim() === String(chip) && s.chosen]}
              >
                <Text style={[s.mealText, form.amount.trim() === String(chip) && s.chosenText]}>{chip}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("diet.extras")}
          accessibilityState={{ expanded: details }}
          onPress={onToggleDetails}
          style={s.disclosure}
        >
          <Ionicons name={details ? "remove" : "add"} color={light.textSecondary} size={18} />
          <Text style={s.label}>{t("diet.extras")}</Text>
        </Pressable>
        {details ? (
          <View style={s.panel}>
            {!per100 ? (
              <>
                <View style={s.row}>
                  <Text style={s.label}>{t("diet.amount")}</Text>
                  {field("amount", t("diet.amountA11y", { unit: form.unit }), true)}
                </View>
                <View style={s.segment}>
                  {(["g", "ml", "serving"] as FoodUnit[]).map((unit) => (
                    <Option
                      key={unit}
                      text={unit === "serving" ? t("diet.serving") : unit}
                      active={form.unit === unit}
                      onPress={() => set({ unit })}
                    />
                  ))}
                </View>
              </>
            ) : null}
            {(
              [
                ["fiber_g", "diet.fiber"],
                ["sugar_g", "diet.sugar"],
                ["saturated_fat_g", "diet.saturated"],
                ["salt_g", "diet.salt"],
              ] as const
            ).map(([key, label]) => (
              <View key={key} style={s.row}>
                <Text style={s.label}>{t(label)}</Text>
                {field(key, t(label), true)}
                <Text style={s.muted}>g</Text>
              </View>
            ))}
          </View>
        ) : null}

        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={t("diet.saveTemplate")}
          accessibilityState={{ checked: form.saveFood && hasName, disabled: !hasName }}
          disabled={!hasName}
          onPress={() => set({ saveFood: !form.saveFood })}
          style={[s.between, !hasName && s.dim]}
        >
          <Text style={s.label}>{t("diet.saveTemplate")}</Text>
          <Ionicons
            name={form.saveFood && hasName ? "checkbox" : "square-outline"}
            color={form.saveFood && hasName ? light.positive : light.textSecondary}
            size={24}
          />
        </Pressable>
        {!hasName ? <Text style={s.muted}>{t("diet.needsName")}</Text> : null}
      </View>

      {visibleProblems.map((problem) => (
        <Text key={problem} accessibilityRole="alert" style={s.error}>
          {t(PROBLEM_TEXT[problem])}
        </Text>
      ))}
      {prompts.map((problem) => (
        <Text key={problem} style={s.muted}>
          {t(PROBLEM_TEXT[problem])}
        </Text>
      ))}
    </View>
  );
}

function Option({ text, active, onPress }: { text: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[s.option, active && s.active]}
    >
      <Text style={[s.optionText, active && s.strong]}>{text}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  body: { gap: 13 },
  stack: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  baseline: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  panel: { paddingHorizontal: 15, paddingVertical: 10, backgroundColor: light.surface, borderRadius: 17, gap: 4 },
  name: { color: light.text, fontSize: 17, minHeight: 42 },
  meals: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  meal: {
    paddingHorizontal: 9,
    borderRadius: 24,
    minHeight: 44,
    justifyContent: "center",
    backgroundColor: light.surface,
    borderWidth: 1,
    borderColor: light.separator,
  },
  chip: {
    paddingHorizontal: 14,
    borderRadius: 24,
    minHeight: 44,
    minWidth: 52,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: light.background,
    borderWidth: 1,
    borderColor: light.separator,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  mealText: { color: light.text, fontSize: 14, fontWeight: "500" },
  chosen: { backgroundColor: light.positive, borderColor: light.positive },
  chosenText: { color: light.onPrimary, fontWeight: "600" },
  segment: { flexDirection: "row", borderRadius: 16, padding: 4, backgroundColor: light.separator },
  option: { flex: 1, padding: 6, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  active: { backgroundColor: light.surface },
  optionText: { fontWeight: "500", color: light.textSecondary, fontSize: 14, textAlign: "center" },
  strong: { fontWeight: "600", color: light.text },
  macro: { flex: 1, minWidth: 83, borderRadius: 16, backgroundColor: light.surface, padding: 10 },
  macroTitle: { flexDirection: "row", gap: 5, alignItems: "center" },
  macroLabel: { color: light.text, fontWeight: "600", fontSize: 14, flexShrink: 1 },
  dot: { height: 7, width: 7, borderRadius: 4 },
  muted: { fontSize: 14, color: light.textSecondary, flexShrink: 1 },
  label: { fontSize: 15, color: light.text, fontWeight: "500", flexShrink: 1 },
  number: {
    fontSize: 21,
    fontWeight: "600",
    color: light.text,
    minHeight: 44,
    flex: 1,
    minWidth: 40,
    paddingVertical: 0,
    fontVariant: ["tabular-nums"],
  },
  plainNumber: {
    fontSize: 18,
    fontWeight: "600",
    color: light.text,
    minHeight: 44,
    flex: 1,
    minWidth: 60,
    paddingVertical: 0,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  between: { flexDirection: "row", alignItems: "center", minHeight: 44, justifyContent: "space-between" },
  energy: { color: light.text, fontSize: 26, fontWeight: "700" },
  link: { color: light.positive, fontSize: 15, fontWeight: "600", paddingVertical: 8 },
  calc: { marginLeft: "auto", fontSize: 12, color: light.textSecondary, flexShrink: 1 },
  hint: { color: light.textSecondary, fontSize: 13, lineHeight: 18 },
  error: { color: light.danger, fontSize: 14 },
  disclosure: { flexDirection: "row", minHeight: 44, alignItems: "center", gap: 6 },
  dim: { opacity: 0.45 },
});
