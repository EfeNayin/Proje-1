/**
 * Add food: the hub, then the manual form or the portion of a basic food, as one sheet.
 *
 * Every way of adding a food ends in the same place: one request to the server, then a notice
 * with Undo. A retry of the SAME submission (same form, same day, same meal) reuses its request
 * id and its time, so a first attempt that actually reached the server but whose answer was
 * lost comes back as the original entry instead of a second one. Nothing the user typed is
 * thrown away when a request fails.
 */

import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { CatalogFood, FoodDay, FoodEntry, Meal, NewEntry, RecentFood, UserFood } from "../api/food";
import { useI18n } from "../i18n";
import { light } from "../lightTheme";
import { CatalogPortion } from "./CatalogPortion";
import {
  entryFromCatalogue,
  resolvePortion,
  seedOverride,
  type CatalogField,
  type Override,
} from "./catalogue";
import { clockTime, totalsToNutrients } from "./dietDisplay";
import type { DietGoals } from "./dietGoals";
import { formatAmount, type Nutrients } from "./dietJournal";
import { addDays, formatMealContext } from "./dietWeek";
import { FoodForm, MealChoices } from "./FoodForm";
import { FoodHub, type RepeatOffer } from "./FoodHub";
import type { FoodNotice } from "./foodNotice";
import {
  blankForm,
  buildNewEntry,
  defaultMeal,
  entryFromFood,
  entryFromRecent,
  formFromFood,
  formFromRecent,
  goalImpact,
  quickAmount,
  resolveForm,
  type FoodFormState,
} from "./foodMath";
import type { FoodStore } from "./foodStore";

type Props = {
  date: string;
  today: string;
  timeZone: string | null;
  store: FoodStore;
  /** The day being added to, as the server has it (for the totals and the repeat offer). */
  day: FoodDay | null;
  /** The previous day, for "repeat the same meal". */
  previousDay: FoodDay | null;
  goals: DietGoals | null;
  onClose: () => void;
  onAdded: (notice: FoodNotice) => void;
};

function initialMeal(timeZone: string | null): Meal {
  const clock = clockTime(new Date().toISOString(), timeZone);
  if (!clock) return defaultMeal(new Date().getHours(), new Date().getMinutes());
  const [hour, minute] = clock.split(":").map(Number);
  return defaultMeal(hour, minute);
}

export function AddFoodSheet({
  date,
  today,
  timeZone,
  store,
  day,
  previousDay,
  goals,
  onClose,
  onAdded,
}: Props) {
  const i18n = useI18n();
  const { t, language } = i18n;
  const [page, setPage] = useState<"hub" | "form" | "portion">("hub");
  const [catalogFood, setCatalogFood] = useState<CatalogFood | null>(null);
  const [portionAmount, setPortionAmount] = useState("");
  const [override, setOverride] = useState<Override | null>(null);
  const [meal, setMeal] = useState<Meal>(() => initialMeal(timeZone));
  const [choosing, setChoosing] = useState(false);
  const [form, setForm] = useState<FoodFormState>(() => blankForm(meal));
  const [details, setDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const attempt = useRef<{ key: string; id: string; now: Date } | null>(null);
  const locked = useRef(false);

  const hub = page === "hub";
  const resolved = resolveForm(form);
  const portion = page === "portion" && catalogFood ? resolvePortion(catalogFood, portionAmount, override) : null;
  // A day that could not be read is unknown, not empty: the footer then says "Incomplete".
  const eaten: Nutrients = day
    ? totalsToNutrients(day.totals)
    : { calories: null, protein: null, carbs: null, fat: null };

  /** The id and the time for this submission; unchanged for an identical retry. */
  const attemptFor = (key: string) => {
    if (attempt.current?.key !== key) {
      attempt.current = { key, id: store.newRequestId(), now: new Date() };
    }
    return attempt.current;
  };

  async function send(key: string, build: (id: string, now: Date) => NewEntry, label: string) {
    if (locked.current) return;
    locked.current = true;
    setWorking(true);
    setError(null);
    const { id, now } = attemptFor(key);
    const result = await store.add(build(id, now));
    locked.current = false;
    setWorking(false);
    if (!result.ok) {
      setError(result.busy ? t("diet.saving") : result.error);
      return;
    }
    attempt.current = null;
    const entry: FoodEntry = result.value;
    onAdded({
      id: entry.id,
      message: label,
      highlight: entry.id,
      undo: async () => (await store.remove(entry)).ok,
    });
  }

  const mealName = t(`diet.${meal}`);
  const context = (id: string, now: Date) => ({ requestId: id, date, today, now });

  const submitForm = () => {
    if (!resolved.canSubmit) return;
    void send(
      `form:${JSON.stringify([form, date, meal])}`,
      (id, now) => buildNewEntry({ ...form, meal }, resolved, context(id, now)),
      t("diet.added", { meal: mealName }),
    );
  };
  const submitPortion = () => {
    if (!catalogFood || !portion || !portion.canSubmit) return;
    // Every detail that changes the request is part of the key: a retry of the very same
    // submission reuses its request id, a different amount or edit gets a new one.
    void send(
      `catalogue:${JSON.stringify([catalogFood.id, portion.amount, portion.edited ? portion.values : null, date, meal])}`,
      (id, now) => entryFromCatalogue(catalogFood, portion, meal, context(id, now)),
      t("diet.added", { meal: mealName }),
    );
  };
  const openCatalogue = (food: CatalogFood) => {
    Keyboard.dismiss();
    setCatalogFood(food);
    setPortionAmount(String(food.ref_amount));
    setOverride(null);
    setError(null);
    setPage("portion");
  };
  const addFood = (food: UserFood) =>
    send(
      `food:${food.id}:${quickAmount(food)}:${date}:${meal}`,
      (id, now) => entryFromFood(food, quickAmount(food), meal, context(id, now)),
      t("diet.added", { meal: mealName }),
    );
  const addRecent = (recent: RecentFood) =>
    send(
      `recent:${recent.user_food_id ?? recent.name}:${recent.amount}:${recent.calories}:${date}:${meal}`,
      (id, now) => entryFromRecent(recent, meal, context(id, now)),
      t("diet.added", { meal: mealName }),
    );

  const group = previousDay?.meals.find((g) => g.meal === meal) ?? null;
  const repeat: RepeatOffer | null =
    group && group.entries.length > 0
      ? {
          meal: mealName,
          count: group.entries.length,
          calories: group.totals.calories,
          protein: group.totals.protein_g,
        }
      : null;

  async function repeatMeal() {
    if (locked.current || !group) return;
    locked.current = true;
    setWorking(true);
    setError(null);
    const { id } = attemptFor(`repeat:${date}:${meal}`);
    const result = await store.repeat(
      { date: addDays(date, -1), meal },
      { date, meal },
      id,
    );
    locked.current = false;
    setWorking(false);
    if (!result.ok) {
      setError(result.busy ? t("diet.saving") : result.error);
      return;
    }
    attempt.current = null;
    const created = result.value;
    onAdded({
      id: created[0]?.id ?? id,
      message: t("diet.repeated", { count: created.length, meal: mealName }),
      highlight: created[0]?.id,
      // Taking a repeat back removes every food it added, one after another.
      undo: async () => {
        for (const entry of created) {
          const removed = await store.remove(entry);
          if (!removed.ok && removed.status !== 404) return false;
        }
        return true;
      },
    });
  }

  function back() {
    if (locked.current) return;
    if (hub) onClose();
    else {
      Keyboard.dismiss();
      setError(null);
      setPage("hub");
    }
  }

  const openForm = (next: FoodFormState) => {
    Keyboard.dismiss();
    setForm(next);
    setDetails(next.fiber_g !== "" || next.sugar_g !== "" || next.saturated_fat_g !== "" || next.salt_g !== "");
    setError(null);
    setPage("form");
  };

  const kcal = portion ? portion.values.calories : resolved.totals.calories;
  const canSubmit = portion ? portion.canSubmit : resolved.canSubmit;
  const adding = portion
    ? portion.amount === null
      ? { calories: 0, protein_g: 0 }
      : { calories: portion.values.calories, protein_g: portion.values.protein_g }
    : resolved.totals;
  const button = working
    ? t("diet.saving")
    : kcal !== null && kcal > 0
      ? t("diet.addTo", { meal: mealName, kcal: formatAmount(kcal) })
      : t("diet.addToEmpty", { meal: mealName });

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={back}>
      <SafeAreaView style={s.screen} edges={Platform.OS === "ios" ? ["bottom", "left", "right"] : undefined}>
        <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={s.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(hub ? "common.close" : "diet.back")}
              onPress={back}
              disabled={working}
              style={s.side}
            >
              <Ionicons name={hub ? "close" : "chevron-back"} size={24} color={light.text} />
              {!hub ? <Text style={s.back}>{t("diet.back")}</Text> : null}
            </Pressable>
            <View style={s.titleBlock}>
              <Text accessibilityRole="header" style={s.title}>
                {t(hub ? "diet.addFood" : portion ? "catalogue.portionTitle" : "diet.manualTitle")}
              </Text>
              <Text style={s.caption}>{formatMealContext(date, today, i18n)}</Text>
            </View>
            <View style={s.side}>
              {hub ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("diet.chooseMeal")}
                  accessibilityState={{ expanded: choosing }}
                  onPress={() => setChoosing(!choosing)}
                  style={s.meal}
                >
                  <Text style={s.back}>{mealName}</Text>
                  <Ionicons name="chevron-down" size={13} color={light.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <ScrollView
            key={page}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={false}
            contentContainerStyle={s.body}
            pointerEvents={working ? "none" : "auto"}
          >
            {choosing || !hub ? (
              <MealChoices
                meal={meal}
                select={(key) => {
                  setMeal(key);
                  setChoosing(false);
                }}
              />
            ) : null}
            {hub ? (
              <FoodHub
                busy={working}
                repeat={repeat}
                onManual={() => openForm(blankForm(meal))}
                onRepeat={() => void repeatMeal()}
                onOpenFood={(food) => openForm(formFromFood(food, meal, language))}
                onOpenRecent={(recent) => openForm(formFromRecent(recent, meal, language))}
                onOpenCatalogue={openCatalogue}
                onAddFood={(food) => void addFood(food)}
                onAddRecent={(recent) => void addRecent(recent)}
              />
            ) : portion && catalogFood ? (
              <CatalogPortion
                food={catalogFood}
                amountText={portionAmount}
                portion={portion}
                override={override}
                onAmountChange={(text) => {
                  setError(null);
                  setPortionAmount(text);
                  // New amount, new scaling: the user's own figures belonged to the old one.
                  setOverride(null);
                }}
                onEdit={() => setOverride(seedOverride(portion.values, language))}
                onReset={() => setOverride(null)}
                onOverrideChange={(field: CatalogField, text: string) => {
                  setError(null);
                  setOverride({ ...(override ?? seedOverride(portion.values, language)), [field]: text });
                }}
              />
            ) : (
              <FoodForm
                form={form}
                resolved={resolved}
                onChange={(next) => {
                  setError(null);
                  setForm(next);
                }}
                details={details}
                onToggleDetails={() => setDetails(!details)}
              />
            )}
          </ScrollView>

          {error || !hub ? (
            <View style={s.footer}>
              {error ? (
                <Text accessibilityRole="alert" style={s.error}>
                  {error} {t("diet.saveFailed")}
                </Text>
              ) : null}
              {!hub ? (
                <>
                  <GoalImpact eaten={eaten} adding={adding} goals={goals} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={button}
                    disabled={!canSubmit || working}
                    onPress={portion ? submitPortion : submitForm}
                    style={({ pressed }) => [
                      s.submit,
                      (!canSubmit || working || pressed) && s.dim,
                    ]}
                  >
                    <Text style={s.submitText}>{button}</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

/** Protein and calories against the day's goals: "96 → 138 / 180 g" with a bar. */
function GoalImpact({
  eaten,
  adding,
  goals,
}: {
  eaten: Nutrients;
  adding: { calories: number | null; protein_g: number | null };
  goals: DietGoals | null;
}) {
  const { t } = useI18n();
  const rows = [
    { key: "protein" as const, name: t("diet.protein"), unit: "g", adding: adding.protein_g, color: light.positive },
    { key: "calories" as const, name: t("diet.calories"), unit: "kcal", adding: adding.calories, color: light.primary },
  ];
  return (
    <View style={s.stack}>
      {rows.map((row) => {
        const impact = goalImpact(eaten[row.key], row.adding, goals?.[row.key] ?? null);
        const before = formatAmount(impact.before);
        const after = formatAmount(impact.after);
        const label =
          impact.goal === null
            ? t("diet.impactNoGoal", { name: row.name, after, unit: row.unit })
            : t("diet.impactA11y", { name: row.name, before, after, goal: formatAmount(impact.goal), unit: row.unit });
        return (
          <View key={row.key} accessible accessibilityLabel={label}>
            <View style={s.stat}>
              <Text style={s.muted}>{row.name}</Text>
              <Text style={s.figure}>
                {impact.after === null
                  ? t("diet.incomplete")
                  : `${before} → ${after}${impact.goal !== null ? ` / ${formatAmount(impact.goal)}` : ""} ${row.unit}`}
              </Text>
            </View>
            {impact.goal !== null && impact.after !== null ? (
              <View style={s.track}>
                <View style={{ width: `${Math.round(impact.fraction * 100)}%`, height: 6, borderRadius: 4, backgroundColor: row.color }} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: light.background },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  side: { width: "25%", minHeight: 44, alignItems: "center", flexDirection: "row" },
  titleBlock: { flex: 1, alignItems: "center", gap: 3 },
  title: { fontSize: 18, fontWeight: "700", textAlign: "center", color: light.text },
  caption: { fontSize: 12, textAlign: "center", color: light.textSecondary },
  back: { fontSize: 14, fontWeight: "500", color: light.text, flexShrink: 1 },
  meal: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: light.surface,
    borderRadius: 14,
    marginLeft: "auto",
    minHeight: 44,
  },
  body: { gap: 14, paddingHorizontal: 16, paddingBottom: 32 },
  footer: {
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    backgroundColor: light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: light.separator,
  },
  submit: {
    backgroundColor: light.primary,
    borderRadius: 17,
    padding: 12,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  submitText: { color: light.onPrimary, fontSize: 16, fontWeight: "600", textAlign: "center" },
  dim: { opacity: 0.48 },
  error: { color: light.danger, fontSize: 14 },
  stack: { gap: 8 },
  stat: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 4 },
  muted: { fontSize: 14, color: light.textSecondary, flexShrink: 1 },
  figure: { fontSize: 14, fontWeight: "600", color: light.text, fontVariant: ["tabular-nums"] },
  track: { marginTop: 4, backgroundColor: light.separator, height: 6, borderRadius: 4, overflow: "hidden" },
});
