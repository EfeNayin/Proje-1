import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useI18n } from "../i18n";
import { light, lightMacro } from "../lightTheme";
import type { DietGoals } from "./dietGoals";
import { extras, formatAmount, macroText, meals, type Meal, type Nutrients } from "./dietJournal";
import { macroCalories, type FoodDraft } from "./manualFood";

export function MealChoices({ meal, select }: { meal: Meal; select: (meal: Meal) => void }) {
  const { t } = useI18n();
  return (
    <View style={s.meals}>
      {meals.map(key => (
        <Pressable accessibilityRole="button" accessibilityLabel={t(`diet.${key}`)}
          accessibilityState={{ selected: key === meal }} key={key} onPress={() => select(key)}
          style={[s.meal, key === meal && s.chosen]}>
          <Text style={[s.mealText, key === meal && s.chosenText]}>{t(`diet.${key}`)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

type FormProps = {
  draft: FoodDraft;
  change: (patch: Partial<FoodDraft>) => void;
  labelMode: (label: boolean) => void;
  auto: boolean;
  setAuto: (value: boolean) => void;
  details: boolean;
  setDetails: (value: boolean) => void;
  saveFood: boolean;
  setSaveFood: (value: boolean) => void;
  quick: boolean;
  edit: boolean;
  servings: boolean;
  values: Nutrients | null;
  copy: () => void;
  remove: () => void;
  meal: Meal;
  select: (meal: Meal) => void;
};

export function FoodForm({
  draft, change, labelMode, auto, setAuto, details, setDetails, saveFood, setSaveFood,
  quick, edit, servings, values, copy, remove, meal, select,
}: FormProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const label = draft.unit !== "serving";
  const estimated = macroCalories(draft);
  const typed = Number(draft.calories.replace(",", "."));
  const mismatch = !auto && values && estimated !== null &&
    Math.abs(typed - estimated) > Math.max(12, typed * 0.15);
  function number(key: keyof FoodDraft, title: string) {
    const raw = draft[key] ?? "";
    return <TextInput accessibilityLabel={title} value={i18n.language === "tr" ? raw.replace(".", ",") : raw}
      onChangeText={value => change({ [key]: value })} keyboardType="decimal-pad"
      placeholder="—" placeholderTextColor={light.textSecondary} maxLength={12}
      selectTextOnFocus style={[s.number, edit && key !== "portion" && s.editNumber]} />;
  }
  function option(text: string, active: boolean, onPress: () => void) {
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={text} accessibilityState={{ selected: active }}
        onPress={onPress} style={[s.option, active && s.active]}>
        <Text style={[s.optionText, active && s.strong]}>{text}</Text>
      </Pressable>
    );
  }
  const amountLabel = label ? t("diet.consumed", { unit: draft.unit }) : t("diet.servings");
  const toggle = auto ? t("diet.override") : t("diet.auto");
  const calorieControl = !label && (
    <Pressable accessibilityRole="button" accessibilityLabel={toggle} onPress={() => setAuto(!auto)} hitSlop={6}>
      <Text style={s.link}>{toggle}</Text>
    </Pressable>
  );
  const calorieValue = auto ? <Text style={edit ? s.editNumber : s.energy}>{formatAmount(estimated)}</Text>
    : number("calories", t("diet.calories") + " (kcal)");
  const warning = mismatch && <Text style={s.muted}>{t("diet.warn", { kcal: formatAmount(estimated) })}</Text>;
  const initials = { protein: "P", carbs: i18n.language === "tr" ? "K" : "C", fat: i18n.language === "tr" ? "Y" : "F" };
  return (
    <View style={s.body}>
      {!quick && (
        <View style={s.panel}>
          <Text style={s.muted}>{t("diet.foodName")}</Text>
          <TextInput accessibilityLabel={t("diet.foodName")} value={draft.name} onChangeText={name => change({ name })}
            placeholder={t("diet.foodExample")} placeholderTextColor={light.textSecondary}
            maxLength={80} style={s.name} returnKeyType="done" />
        </View>
      )}
      <MealChoices meal={meal} select={select} />
      {!quick && !edit && (
        <View style={s.segment}>
          {option(t("diet.byTotal"), !label, () => labelMode(false))}
          {option(t("diet.byLabel"), label, () => labelMode(true))}
        </View>
      )}
      {label && !edit && (
        <View style={s.segment}>
          {option("100 g", draft.unit === "g", () => change({ unit: "g" }))}
          {option("100 ml", draft.unit === "ml", () => change({ unit: "ml" }))}
        </View>
      )}
      <View style={s.stack}>
        <Text style={s.muted}>{label ? t("diet.valuesFor", { unit: draft.unit }) :
          servings ? t("diet.perServing") : t("diet.totalMacros")}</Text>
        <View style={s.row}>
          {(["protein", "carbs", "fat"] as const).map(key => (
            <View key={key} style={[s.macro, edit && s.editTile]}>
              <View style={s.macroTitle}>
                <View style={[s.dot, { backgroundColor: lightMacro[key] }]} />
                <Text style={s.macroLabel}>{edit ? initials[key] : key === "carbs" ? t("diet.macroShort") : t(`diet.${key}`)}</Text>
              </View>
              <View style={s.baseline}>
                {number(key, t(`diet.${key}`))}
                {!edit && <Text style={s.muted}>g</Text>}
              </View>
            </View>
          ))}
          {edit && (
            <View style={[s.macro, s.editTile]}>
              <Text style={s.macroLabel}>kcal</Text>
              <View style={s.baseline}>{calorieValue}</View>
            </View>
          )}
        </View>
      </View>
      {edit ? (
        <View>
          {!label && <View style={s.between}>
            <Text style={s.muted}>{t(auto ? "diet.estimate" : "diet.override")}</Text>
            {calorieControl}
          </View>}
          {warning}
        </View>
      ) : (
        <View style={s.panel}>
          <View style={s.between}>
            <Text style={s.muted}>{t("diet.calories")}</Text>
            {calorieControl}
          </View>
          <View style={s.baseline}>
            {calorieValue}
            <Text style={s.muted}>kcal</Text>
            {auto && <Text style={s.calc}>{t("diet.estimate")}</Text>}
          </View>
          {warning}
        </View>
      )}
      {(label || servings) && (
        <View style={s.panel}>
          <View style={s.row}>
            <Text style={s.label}>{amountLabel}</Text>
            {number("portion", amountLabel)}
          </View>
          {values && <Text style={s.muted}>{t("diet.consumedPreview", { macros: macroText(values, i18n) })}</Text>}
        </View>
      )}
      {edit && (
        <View style={s.row}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("diet.copy")} onPress={copy}
            disabled={!values} style={[s.action, !values && s.dim]}>
            <Ionicons name="copy-outline" size={17} color={light.text} />
            <Text style={s.label}>{t("diet.copy")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t("diet.delete")} onPress={remove} style={s.action}>
            <Ionicons name="trash-outline" size={17} color={light.danger} />
            <Text style={s.delete}>{t("diet.delete")}</Text>
          </Pressable>
        </View>
      )}
      {!quick && (
        <View>
          <Pressable accessibilityRole="button" accessibilityLabel={t("diet.extras")}
            accessibilityState={{ expanded: details }} onPress={() => setDetails(!details)} style={s.disclosure}>
            <Ionicons name={details ? "remove" : "add"} color={light.textSecondary} size={18} />
            <Text style={s.label}>{t("diet.extras")}</Text>
          </Pressable>
          {details && (
            <View style={s.panel}>
              {extras.map(key => (
                <View key={key} style={s.row}>
                  <Text style={s.label}>{t(`diet.${key}`)}</Text>
                  {number(key, t(`diet.${key}`))}
                  <Text style={s.muted}>g</Text>
                </View>
              ))}
            </View>
          )}
          <Pressable accessibilityRole="checkbox" accessibilityLabel={t("diet.saveTemplate")}
            accessibilityState={{ checked: saveFood }} onPress={() => setSaveFood(!saveFood)} style={s.between}>
            <Text style={s.label}>{t("diet.saveTemplate")}</Text>
            <Ionicons name={saveFood ? "checkbox" : "square-outline"} color={saveFood ? light.positive : light.textSecondary} size={24} />
          </Pressable>
          {saveFood && !draft.name.trim() && <Text style={s.muted}>{t("diet.needsName")}</Text>}
        </View>
      )}
    </View>
  );
}

export function TargetPreview({ goals, totals }: { goals: DietGoals | null; totals: Nutrients }) {
  const { t } = useI18n();
  return (
    <View style={s.stack}>
      {(["protein", "calories"] as const).map(key => {
        const value = totals[key];
        const goal = goals?.[key] ?? null;
        const percent = goal && value !== null ? Math.min(100, 100 * value / goal) : 0;
        const unit = key === "protein" ? "g" : "kcal";
        return (
          <View key={key} accessible>
            <View style={s.stat}>
              <Text style={s.muted}>{t(`diet.${key}`)}</Text>
              <Text style={s.figure}>
                {value === null ? t("diet.incomplete") : formatAmount(value)}
                {goal !== null ? " / " + formatAmount(goal) + " " + unit : value === null ? "" : " " + unit}
              </Text>
            </View>
            {!!goal && value !== null && (
              <View style={s.track}>
                <View style={{ width: `${percent}%`, height: 6, borderRadius: 4,
                  backgroundColor: key === "protein" ? light.positive : light.primary }} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  body: { gap: 13 },
  stack: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  baseline: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  panel: { paddingHorizontal: 15, paddingVertical: 10, backgroundColor: light.surface, borderRadius: 17 },
  name: { color: light.text, fontSize: 17, minHeight: 42 },
  meals: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  meal: { paddingHorizontal: 9, borderRadius: 24, minHeight: 44, justifyContent: "center", backgroundColor: light.surface, borderWidth: 1, borderColor: light.separator },
  mealText: { color: light.text, fontSize: 14, fontWeight: "500" },
  chosen: { backgroundColor: light.positive, borderColor: light.positive },
  chosenText: { color: light.onPrimary, fontWeight: "600" },
  segment: { flexDirection: "row", borderRadius: 16, padding: 4, backgroundColor: light.separator },
  option: { flex: 1, padding: 6, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  active: { backgroundColor: light.surface },
  optionText: { fontWeight: "500", color: light.textSecondary, fontSize: 14, textAlign: "center" },
  strong: { fontWeight: "600", color: light.text },
  macro: { flex: 1, minWidth: 83, borderRadius: 16, backgroundColor: light.surface, padding: 10 },
  editTile: { minWidth: 63, padding: 7 },
  editNumber: { fontSize: 18, color: light.text, fontWeight: "600", flexShrink: 1 },
  macroTitle: { flexDirection: "row", gap: 5, alignItems: "center" },
  macroLabel: { color: light.text, fontWeight: "600", fontSize: 14, flexShrink: 1 },
  dot: { height: 7, width: 7, borderRadius: 4 },
  muted: { fontSize: 14, color: light.textSecondary, flexShrink: 1 },
  label: { fontSize: 15, color: light.text, fontWeight: "500", flexShrink: 1 },
  number: { fontSize: 21, fontWeight: "600", color: light.text, minHeight: 44, flex: 1, minWidth: 40, paddingVertical: 0, fontVariant: ["tabular-nums"] },
  between: { flexDirection: "row", alignItems: "center", minHeight: 40, justifyContent: "space-between" },
  energy: { color: light.text, fontSize: 26, fontWeight: "700" },
  link: { color: light.positive, fontSize: 15, fontWeight: "600", paddingVertical: 8 },
  calc: { marginLeft: "auto", fontSize: 12, color: light.textSecondary, flexShrink: 1 },
  action: { minHeight: 48, flex: 1, flexDirection: "row", gap: 7, borderRadius: 15, padding: 9, alignItems: "center", justifyContent: "center", backgroundColor: light.surface },
  delete: { color: light.danger, fontSize: 15, fontWeight: "600" },
  dim: { opacity: 0.45 },
  disclosure: { flexDirection: "row", minHeight: 44, alignItems: "center", gap: 6 },
  stat: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 4 },
  figure: { fontSize: 14, fontWeight: "600", color: light.text, fontVariant: ["tabular-nums"] },
  track: { marginTop: 4, backgroundColor: light.separator, height: 6, borderRadius: 4, overflow: "hidden" },
});
