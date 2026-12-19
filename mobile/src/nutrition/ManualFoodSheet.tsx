import { Ionicons } from "@expo/vector-icons";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import {
  Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useI18n } from "../i18n";
import { light } from "../lightTheme";
import type { DietGoals } from "./dietGoals";
import { dayTotals, entriesOn, entryNutrients, formatAmount, mealAt, type DietEntry, type Meal } from "./dietJournal";
import type { DietJournal } from "./dietJournalStore";
import { addDays, calendarDateIn, formatMealContext } from "./dietWeek";
import { FoodForm, MealChoices, TargetPreview } from "./FoodForm";
import { FoodHub } from "./FoodHub";
import { blankFood, draftFromEntry, macroCalories, previewFood, type FoodDraft } from "./manualFood";

export type JournalNotice = {
  message: string;
  undo: () => Promise<boolean>;
  highlight?: string;
};

type Props = {
  date: string;
  timeZone: string | null;
  journal: DietJournal;
  goals: DietGoals | null;
  editing?: DietEntry;
  onClose: () => void;
  onSaved: (notice: JournalNotice) => void;
};

function clock(now: Date, zone: string | null) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: zone ?? undefined, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(now);
  } catch {
    return String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  }
}

function drafts(entry?: DietEntry) {
  const value = entry ? draftFromEntry(entry) : null;
  const label: FoodDraft = { ...blankFood, unit: "g", portion: "", name: entry?.name ?? "" };
  const total: FoodDraft = { ...blankFood, name: entry?.name ?? "" };
  const byLabel = !!value && value.unit !== "serving";
  return {
    byLabel, label: byLabel ? value : label, total: !byLabel && value ? value : total,
    automatic: !entry || byLabel || !!entry.estimated,
    servings: !!entry && !byLabel,
  };
}

export function ManualFoodSheet({ date, timeZone, journal, goals, editing, onClose, onSaved }: Props) {
  const i18n = useI18n();
  const { t } = i18n;
  const [page, setPage] = useState<"hub" | "manual" | "quick">(editing ? "manual" : "hub");
  const [meal, setMeal] = useState<Meal>(() => editing?.meal ?? mealAt(editing?.time ?? clock(new Date(), timeZone)));
  const [choosing, setChoosing] = useState(false);
  const [form, setForm] = useState(() => drafts(editing));
  const [details, setDetails] = useState(!!editing?.extras);
  const [saveFood, setSaveFood] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  const hub = page === "hub";
  const quick = page === "quick";
  const data = journal.getSnapshot();
  const today = calendarDateIn(new Date(), timeZone);
  const draft = form.byLabel ? form.label : form.total;
  const auto = !form.byLabel && form.automatic;
  const food = previewFood(draft, auto);
  const values = food && entryNutrients(food);
  const canSave = !!food && (!saveFood || !!food.name);
  const incomplete = !draft.portion.trim() || (auto
    ? [draft.protein, draft.carbs, draft.fat].some(value => !value.trim())
    : !draft.calories.trim());
  const title = t(hub ? "diet.addFood" : editing ? "diet.editFood" : quick ? "diet.quick" : "diet.manualTitle");
  const button = saving ? t("diet.saving") : !food && auto ? t("diet.enter") :
    t(editing ? "diet.saveFood" : "diet.addToJournal") + (values ? " · " + formatAmount(values.calories) + " kcal" : "");
  const rows = entriesOn(data.entries, date);
  const projected = food
    ? dayTotals([...rows.filter(row => row.id !== editing?.id), { ...food, date, time: null, id: "preview" }])
    : dayTotals(rows);

  function open(entry?: DietEntry, fast = false) {
    Keyboard.dismiss();
    setForm(drafts(entry));
    setDetails(!!entry?.extras);
    setChoosing(false);
    setSaveFood(false);
    setFailed(false);
    setPage(fast ? "quick" : "manual");
  }

  function back() {
    if (locked.current) return;
    if (hub || editing) onClose();
    else {
      Keyboard.dismiss();
      setFailed(false);
      setPage("hub");
    }
  }

  function change(patch: Partial<FoodDraft>) {
    setFailed(false);
    const next = { ...draft, ...patch };
    const key = form.byLabel ? "label" : "total";
    setForm({ ...form, [key]: next });
  }

  async function perform(action: () => Promise<boolean>, message?: string, highlight?: string) {
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    setFailed(false);
    try {
      if (message) {
        const undo = await journal.reversible(action);
        if (undo) {
          onSaved({ message, undo, highlight });
          return;
        }
        setFailed(true);
      } else if (!await action()) setFailed(true);
    } catch {
      setFailed(true);
    }
    locked.current = false;
    setSaving(false);
  }

  function log(sources: readonly DietEntry[], mode: "add" | "edit" | "copy", save = false) {
    const now = new Date();
    const target = mode === "copy" ? addDays(date, 1) : date;
    const isToday = target === calendarDateIn(now, timeZone);
    const entries = sources.map(source => ({
      ...source, meal, date: target, id: mode === "edit" ? source.id : randomUUID(),
      time: mode === "edit" ? source.time : isToday && mode !== "copy" ? clock(now, timeZone) : null,
    }));
    const message = mode === "copy" ? t("diet.copied") : mode === "edit" ? t("diet.edited")
      : t("diet.added", { meal: t(`diet.${meal}`) });
    return perform(() => journal.log(entries, isToday ? goals : null, mode === "edit", save),
      message, mode === "copy" ? undefined : entries[0].id);
  }

  function submit(copy = false) {
    if (!food || (!copy && !canSave) || locked.current) return;
    const row = { ...food, date, id: editing?.id ?? "", time: editing?.time ?? null };
    return log([row], copy ? "copy" : editing ? "edit" : "add", !copy && saveFood);
  }

  const close = hub || !!editing;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={back}>
      <SafeAreaView style={s.screen} edges={Platform.OS === "ios" ? ["bottom", "left", "right"] : undefined}>
        <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={s.header}>
            <Pressable accessibilityRole="button" accessibilityLabel={t(close ? "common.close" : "diet.back")}
              onPress={back} disabled={saving} style={s.side}>
              <Ionicons name={close ? "close" : "chevron-back"} size={24} color={light.text} />
              {!close && <Text style={s.back}>{t("diet.back")}</Text>}
            </Pressable>
            <View style={s.titleBlock}>
              <Text accessibilityRole="header" style={s.title}>{title}</Text>
              <Text style={s.caption}>{formatMealContext(date, today, i18n)}</Text>
            </View>
            <View style={s.side}>
              {hub && (
                <Pressable accessibilityRole="button" accessibilityLabel={t("diet.chooseMeal")}
                  accessibilityState={{ expanded: choosing }} onPress={() => setChoosing(!choosing)} style={s.meal}>
                  <Text style={s.back}>{t(`diet.${meal}`)}</Text>
                  <Ionicons name="chevron-down" size={13} color={light.textSecondary} />
                </Pressable>
              )}
            </View>
          </View>
          <ScrollView key={page} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets={false} contentContainerStyle={s.body} pointerEvents={saving ? "none" : "auto"}>
            {hub && choosing && <MealChoices meal={meal} select={key => { setMeal(key); setChoosing(false); }} />}
            {hub ? (
              <FoodHub data={data} date={date} meal={meal} busy={saving} open={open}
                add={items => log(items, "add")}
                change={(entry, flags) => perform(() => journal.setLibrary(entry, flags))} />
            ) : (
              <FoodForm draft={draft} change={change} meal={meal} select={setMeal}
                labelMode={byLabel => {
                  setForm({ ...form, byLabel, label: { ...form.label, name: draft.name }, total: { ...form.total, name: draft.name } });
                  setFailed(false);
                }}
                auto={auto} setAuto={automatic => setForm({
                  ...form, automatic,
                  total: { ...form.total, calories: form.total.calories || String(macroCalories(form.total) ?? "") },
                })}
                details={details} setDetails={setDetails} saveFood={saveFood} setSaveFood={setSaveFood}
                quick={quick} edit={!!editing} servings={!form.byLabel && form.servings}
                values={values} copy={() => submit(true)}
                remove={() => editing && perform(() => journal.remove(editing.id), t("diet.deleted"))} />
            )}
          </ScrollView>
          {(failed || !hub) && (
            <View style={s.footer}>
              {(failed || (!hub && !food && !incomplete)) && (
                <Text accessibilityRole="alert" style={s.error}>{t(failed ? "diet.saveFailed" : "diet.invalidFood")}</Text>
              )}
              {!hub && (
                <>
                  <TargetPreview goals={date === today ? goals : data.targetSnapshots[date] ?? goals} totals={projected} />
                  {auto && incomplete && <Text style={s.caption}>{t("diet.needsMacro")}</Text>}
                  <Pressable accessibilityRole="button" accessibilityLabel={button} disabled={!canSave || saving}
                    onPress={() => submit()} style={({ pressed }) => [s.submit, (!canSave || saving || pressed) && s.dim]}>
                    <Text style={s.submitText}>{button}</Text>
                  </Pressable>
                </>
              )}
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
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
  meal: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, backgroundColor: light.surface, borderRadius: 14, marginLeft: "auto", minHeight: 44 },
  body: { gap: 14, paddingHorizontal: 16, paddingBottom: 32 },
  footer: { gap: 10, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: light.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: light.separator },
  submit: { backgroundColor: light.primary, borderRadius: 17, padding: 12, minHeight: 52, alignItems: "center", justifyContent: "center" },
  submitText: { color: light.onPrimary, fontSize: 16, fontWeight: "600", textAlign: "center" },
  dim: { opacity: 0.48 },
  error: { color: light.danger, fontSize: 14 },
});
