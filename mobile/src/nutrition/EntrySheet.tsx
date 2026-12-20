/**
 * Edit one logged food: name, meal, macros and calories, plus Copy to next day and Delete.
 *
 * Only what the user changed is sent. Calories follow the macros (as an estimate) until the
 * user types their own figure, which is then kept as typed. An older entry with zero calories
 * can still be opened, renamed and moved; it just cannot be saved again with nothing in it.
 * Every outcome reports back with a way to take it back.
 */

import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import type { FoodEntry } from "../api/food";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { light, lightMacro } from "../lightTheme";
import { entryTitle } from "./dietDisplay";
import { formatAmount } from "./dietJournal";
import { addDays, formatMealContext } from "./dietWeek";
import { MealChoices } from "./FoodForm";
import type { FoodNotice } from "./foodNotice";
import {
  draftFromEntry,
  patchBackTo,
  recreateEntry,
  resolveEntryEdit,
  type EntryDraft,
  type FormProblem,
} from "./foodMath";
import type { FoodStore } from "./foodStore";

const PROBLEM_TEXT: Record<FormProblem, MessageKey> = {
  invalid_number: "diet.invalidNumber",
  amount_needed: "diet.needsAmount",
  saturated_over_fat: "diet.satOverFat",
  sugar_over_carbs: "diet.sugarOverCarbs",
  calories_needed: "diet.needsCalories",
  name_too_long: "diet.nameTooLong",
};

type Props = {
  entry: FoodEntry;
  today: string;
  store: FoodStore;
  onClose: () => void;
  onChanged: (notice: FoodNotice) => void;
};

export function EntrySheet({ entry, today, store, onClose, onChanged }: Props) {
  const i18n = useI18n();
  const { t, language } = i18n;
  const [draft, setDraft] = useState<EntryDraft>(() => draftFromEntry(entry, language));
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const locked = useRef(false);
  const copyId = useRef<string | null>(null);

  const edit = resolveEntryEdit(entry, draft);
  const set = (patch: Partial<EntryDraft>) => {
    setError(null);
    setDraft({ ...draft, ...patch });
  };

  /** One action at a time; a failure keeps the sheet open with the draft intact. */
  async function run<T>(action: () => Promise<{ ok: true; value: T } | { ok: false; error: string; status: number | null; busy?: boolean }>, done: (value: T) => FoodNotice) {
    if (locked.current) return;
    locked.current = true;
    setWorking(true);
    setError(null);
    const result = await action();
    locked.current = false;
    setWorking(false);
    if (!result.ok) {
      setError(result.status === 404 ? t("diet.alreadyDeleted") : result.busy ? t("diet.saving") : result.error);
      return;
    }
    onChanged(done(result.value));
  }

  const save = () =>
    edit.canSave &&
    run(
      () => store.update(entry, edit.patch),
      (updated) => ({
        id: `${updated.id}:edit:${updated.created_at}:${Date.now()}`,
        message: t("diet.edited"),
        highlight: updated.id,
        undo: async () => (await store.update(updated, patchBackTo(entry))).ok,
      }),
    );

  const copy = () => {
    copyId.current ??= store.newRequestId();
    const target = addDays(entry.log_date, 1);
    return run(
      () => store.copy(entry, target, copyId.current as string),
      (created) => {
        copyId.current = null;
        return {
          id: created.id,
          message: t("diet.copied"),
          undo: async () => (await store.remove(created)).ok,
        };
      },
    );
  };

  const remove = () =>
    run(
      () => store.remove(entry),
      () => ({
        id: `${entry.id}:deleted`,
        message: t("diet.deleted"),
        // Putting it back is a new request: the old one is remembered as deleted by the server.
        undo: async () => (await store.add(recreateEntry(entry, store.newRequestId()))).ok,
      }),
    );

  const number = (key: "protein" | "carbs" | "fat" | "calories", label: string) => (
    <TextInput
      accessibilityLabel={label}
      value={draft[key]}
      onChangeText={(value) => set({ [key]: value } as Partial<EntryDraft>)}
      keyboardType="decimal-pad"
      placeholder="—"
      placeholderTextColor={light.textSecondary}
      maxLength={12}
      selectTextOnFocus
      style={s.number}
    />
  );

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => !working && onClose()}>
      <SafeAreaView style={s.screen} edges={Platform.OS === "ios" ? ["bottom", "left", "right"] : undefined}>
        <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={s.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.close")}
              disabled={working}
              onPress={onClose}
              style={s.side}
            >
              <Ionicons name="close" size={24} color={light.text} />
            </Pressable>
            <View style={s.titleBlock}>
              <Text accessibilityRole="header" style={s.title}>
                {t("diet.editFood")}
              </Text>
              <Text style={s.caption}>{formatMealContext(entry.log_date, today, i18n)}</Text>
            </View>
            <View style={s.side} />
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={s.body}
            pointerEvents={working ? "none" : "auto"}
          >
            <View style={s.panel}>
              <Text style={s.muted}>{t("diet.foodName")}</Text>
              <TextInput
                accessibilityLabel={t("diet.foodName")}
                value={draft.name}
                onChangeText={(name) => set({ name })}
                placeholder={entryTitle({ name: null }, i18n)}
                placeholderTextColor={light.textSecondary}
                maxLength={80}
                style={s.name}
              />
            </View>
            <MealChoices meal={draft.meal} select={(meal) => set({ meal })} />
            <View style={s.row}>
              {(["protein", "carbs", "fat"] as const).map((key) => (
                <View key={key} style={s.macro}>
                  <View style={s.macroTitle}>
                    <View style={[s.dot, { backgroundColor: lightMacro[key] }]} />
                    <Text style={s.macroLabel}>{t(`diet.${key}`)}</Text>
                  </View>
                  {number(key, t(`diet.${key}`))}
                </View>
              ))}
            </View>
            <View style={s.panel}>
              <View style={s.between}>
                <Text style={s.muted}>{t(draft.manualCalories ? "diet.calories" : "diet.estimate")}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(draft.manualCalories ? "diet.auto" : "diet.override")}
                  onPress={() =>
                    set({
                      manualCalories: !draft.manualCalories,
                      calories:
                        !draft.manualCalories && edit.calories !== null
                          ? String(edit.calories).replace(".", language === "tr" ? "," : ".")
                          : draft.calories,
                    })
                  }
                  hitSlop={6}
                >
                  <Text style={s.link}>{t(draft.manualCalories ? "diet.auto" : "diet.override")}</Text>
                </Pressable>
              </View>
              <View style={s.baseline}>
                {draft.manualCalories ? (
                  number("calories", `${t("diet.calories")} (kcal)`)
                ) : (
                  <Text style={s.energy}>{formatAmount(edit.calories)}</Text>
                )}
                <Text style={s.muted}>kcal</Text>
              </View>
            </View>

            {edit.problems.map((problem) => (
              <Text key={problem} accessibilityRole="alert" style={s.error}>
                {t(PROBLEM_TEXT[problem])}
              </Text>
            ))}

            <View style={s.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("diet.copy")}
                disabled={working}
                onPress={() => void copy()}
                style={s.action}
              >
                <Ionicons name="copy-outline" size={17} color={light.text} />
                <Text style={s.label}>{t("diet.copy")}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("diet.delete")}
                disabled={working}
                onPress={() => void remove()}
                style={s.action}
              >
                <Ionicons name="trash-outline" size={17} color={light.danger} />
                <Text style={s.delete}>{t("diet.delete")}</Text>
              </Pressable>
            </View>
          </ScrollView>

          <View style={s.footer}>
            {error ? (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("diet.saveFood")}
              disabled={!edit.canSave || working}
              onPress={() => void save()}
              style={({ pressed }) => [s.submit, (!edit.canSave || working || pressed) && s.dim]}
            >
              <Text style={s.submitText}>{working ? t("diet.saving") : t("diet.saveFood")}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: light.background },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 12, gap: 4 },
  side: { width: "25%", minHeight: 44, alignItems: "flex-start", justifyContent: "center" },
  titleBlock: { flex: 1, alignItems: "center", gap: 3 },
  title: { fontSize: 18, fontWeight: "700", textAlign: "center", color: light.text },
  caption: { fontSize: 12, textAlign: "center", color: light.textSecondary },
  body: { gap: 14, paddingHorizontal: 16, paddingBottom: 32 },
  panel: { paddingHorizontal: 15, paddingVertical: 10, backgroundColor: light.surface, borderRadius: 17, gap: 4 },
  name: { color: light.text, fontSize: 17, minHeight: 42 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  macro: { flex: 1, minWidth: 83, borderRadius: 16, backgroundColor: light.surface, padding: 10 },
  macroTitle: { flexDirection: "row", gap: 5, alignItems: "center" },
  macroLabel: { color: light.text, fontWeight: "600", fontSize: 14, flexShrink: 1 },
  dot: { height: 7, width: 7, borderRadius: 4 },
  number: { fontSize: 20, fontWeight: "600", color: light.text, minHeight: 44, paddingVertical: 0, fontVariant: ["tabular-nums"] },
  between: { flexDirection: "row", alignItems: "center", minHeight: 40, justifyContent: "space-between" },
  baseline: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44 },
  energy: { color: light.text, fontSize: 26, fontWeight: "700" },
  muted: { fontSize: 14, color: light.textSecondary, flexShrink: 1 },
  label: { fontSize: 15, color: light.text, fontWeight: "500", flexShrink: 1 },
  link: { color: light.positive, fontSize: 15, fontWeight: "600", paddingVertical: 8 },
  error: { color: light.danger, fontSize: 14 },
  action: {
    minHeight: 48,
    flex: 1,
    flexDirection: "row",
    gap: 7,
    borderRadius: 15,
    padding: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: light.surface,
  },
  delete: { color: light.danger, fontSize: 15, fontWeight: "600" },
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
  submitText: { color: light.onPrimary, fontSize: 16, fontWeight: "600" },
  dim: { opacity: 0.48 },
});
