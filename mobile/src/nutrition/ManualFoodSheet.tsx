import { Ionicons } from "@expo/vector-icons";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useI18n } from "../i18n";
import { light, lightMacro } from "../lightTheme";
import type { DietGoals } from "./dietGoals";
import { displayEntry, entryNutrients, formatAmount, type DietEntry } from "./dietJournal";
import type { DietJournal } from "./dietJournalStore";
import { calendarDateIn, formatLong } from "./dietWeek";
import { blankFood, draftFromEntry, parseFood, recentFoods, type FoodDraft } from "./manualFood";

const macros = ["protein", "carbs", "fat"] as const;

type Props = {
  date: string;
  timeZone: string | null;
  journal: DietJournal;
  goals: DietGoals | null;
  onClose: () => void;
};

export function ManualFoodSheet({ date, timeZone, journal, goals, onClose }: Props) {
  const i18n = useI18n();
  const { t } = i18n;
  const [total, setTotal] = useState(blankFood);
  const [label, setLabel] = useState<FoodDraft>({ ...blankFood, unit: "g", portion: "" });
  const [fromLabel, setFromLabel] = useState(false);
  const [reusedServing, setReusedServing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const draft = fromLabel ? label : total;
  const update = (change: Partial<FoodDraft>) => {
    setFailed(false);
    if (change.name !== undefined) {
      setTotal({ ...total, name: change.name });
      setLabel({ ...label, name: change.name });
    } else {
      (fromLabel ? setLabel : setTotal)({ ...draft, ...change });
    }
  };
  const food = parseFood(draft);
  const values = food && entryNutrients(food);
  const recent = recentFoods(journal.getSnapshot().entries);
  const showPortion = fromLabel || reusedServing;
  const incomplete = !draft.calories.trim() || !draft.portion.trim();
  const submitText = saving ? t("diet.saving") : t("diet.addToJournal") +
    (values ? " · " + formatAmount(values.calories) + " kcal" : "");

  function reuse(entry: DietEntry) {
    scroll.current?.scrollTo({ y: 0, animated: true });
    const next = draftFromEntry(entry);
    const byLabel = next.unit !== "serving";
    setFromLabel(byLabel);
    if (!byLabel) setReusedServing(true);
    (byLabel ? setLabel : setTotal)(next);
    setFailed(false);
  }

  async function save() {
    if (!food || locked.current) return;
    locked.current = true;
    setSaving(true);
    setFailed(false);
    try {
      const now = new Date();
      const today = calendarDateIn(now, timeZone);
      const time = date === today ? new Intl.DateTimeFormat("en-GB", {
        timeZone: verifyZone(timeZone), hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).format(now) : null;
      const ok = await journal.add({ ...food, id: randomUUID(), date, time }, today === date ? goals : null);
      if (ok) {
        onClose();
        return;
      }
    } catch {
      // Retain the draft so the user can retry without retyping.
    }
    setFailed(true);
    setSaving(false);
    locked.current = false;
  }

  function choice(text: string, selected: boolean, press: () => void) {
    return (
      <Pressable
        accessibilityLabel={text} accessibilityRole="button" accessibilityState={{ selected }}
        disabled={saving} onPress={press} style={[styles.choice, selected && styles.active]}
      >
        <Text style={[styles.choiceText, selected && styles.activeText]}>{text}</Text>
      </Pressable>
    );
  }

  function input(key: keyof FoodDraft, title: string, placeholder: string, color?: string) {
    const numeric = key !== "name";
    const value = numeric && i18n.language === "tr" ? draft[key].replace(".", ",") : draft[key];
    return (
      <View style={styles.row}>
        {color && <View style={[styles.dot, { backgroundColor: color }]} />}
        <Text style={styles.label}>{title}</Text>
        <TextInput
          accessibilityLabel={title} value={value} editable={!saving}
          onChangeText={(text) => update({ [key]: text })}
          placeholder={placeholder} placeholderTextColor={light.textSecondary}
          keyboardType={numeric ? "decimal-pad" : "default"} selectTextOnFocus={numeric}
          maxLength={numeric ? undefined : 80} style={[styles.input, !numeric && styles.name]}
        />
      </View>
    );
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!saving) onClose(); }}>
      <SafeAreaView style={styles.screen} edges={Platform.OS === "ios" ? ["bottom", "left", "right"] : undefined}>
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.header}>
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>{t("diet.addFood")}</Text>
              <Text style={styles.caption}>{formatLong(date, i18n)}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={t("common.close")} disabled={saving}
              onPress={onClose} style={styles.close}>
              <Ionicons name="close" size={22} color={light.text} />
            </Pressable>
          </View>
          <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.body}>
            <View style={styles.segment}>
              {choice(t("diet.byTotal"), !fromLabel, () => { setFromLabel(false); setFailed(false); })}
              {choice(t("diet.byLabel"), fromLabel, () => { setFromLabel(true); setFailed(false); })}
            </View>
            <View style={styles.card}>{input("name", t("diet.foodName"), t("diet.foodExample"))}</View>
            {fromLabel && (
              <View style={styles.segment}>
                {choice("100 g", draft.unit === "g", () => update({ unit: "g" }))}
                {choice("100 ml", draft.unit === "ml", () => update({ unit: "ml" }))}
              </View>
            )}
            {showPortion && <Text style={styles.section}>{fromLabel
              ? t("diet.valuesFor", { unit: draft.unit })
              : t("diet.perServing")}</Text>}
            <View style={styles.card}>
              {input("calories", t("diet.calories") + " (kcal)", "—")}
              <Text style={styles.subheading}>{t("diet.macrosHint")}</Text>
              {macros.map((key) => <View key={key}>{input(key, t(`diet.${key}`), "—", lightMacro[key])}</View>)}
            </View>
            {showPortion && (
              <View style={styles.card}>
                {input("portion", fromLabel ? t("diet.consumed", { unit: draft.unit }) : t("diet.servings"), "—")}
                {values && (
                  <View style={styles.preview}>
                    {macros.map((key) => (
                      <View key={key} style={styles.previewItem}>
                        <Text style={styles.caption}>{t(`diet.${key}`)}</Text>
                        <Text style={styles.section}>{values[key] === null ? "—" : formatAmount(values[key]) + " g"}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
            {recent.length > 0 && (
              <>
                <Text style={styles.section}>{t("diet.recent")}</Text>
                <View style={styles.card}>
                  {recent.map((entry) => (
                    <Pressable key={entry.id} accessibilityRole="button" disabled={saving}
                      onPress={() => reuse(entry)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                      <View style={styles.heading}>
                        <Text style={styles.label}>{entry.name}</Text>
                        <Text style={styles.caption}>{displayEntry({ ...entry, time: null }, i18n).detail}</Text>
                      </View>
                      <Text style={styles.label}>{formatAmount(entryNutrients(entry).calories)} kcal</Text>
                      <Ionicons name="arrow-up-outline" size={16} color={light.textSecondary} />
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
          <View style={styles.footer}>
            {failed || (!food && !incomplete) ? (
              <Text accessibilityRole="alert" style={styles.error}>{t(failed ? "diet.saveFailed" : "diet.invalidFood")}</Text>
            ) : <Text style={styles.caption}>{t("diet.local")}</Text>}
            <Pressable accessibilityLabel={submitText} accessibilityRole="button" disabled={!food || saving}
              onPress={save} style={({ pressed }) => [styles.submit, (!food || saving || pressed) && styles.dim]}>
              <Text style={styles.submitText}>{submitText}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function verifyZone(zone: string | null) {
  if (!zone) return undefined;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: light.background },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 18, gap: 12 },
  heading: { flex: 1, gap: 3 },
  title: { color: light.text, fontSize: 25, fontWeight: "700" },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: light.surface, borderRadius: 22 },
  caption: { fontSize: 13, color: light.textSecondary },
  body: { gap: 14, paddingHorizontal: 16, paddingBottom: 24 },
  card: { backgroundColor: light.surface, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4 },
  segment: { flexDirection: "row", padding: 4, borderRadius: 16, backgroundColor: light.separator },
  choice: { flex: 1, minHeight: 44, justifyContent: "center", padding: 6, borderRadius: 13 },
  active: { backgroundColor: light.surface },
  choiceText: { color: light.textSecondary, fontSize: 14, fontWeight: "600", textAlign: "center" },
  activeText: { color: light.text },
  section: { color: light.text, fontSize: 16, fontWeight: "600", marginLeft: 3 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", minHeight: 52, columnGap: 8, paddingVertical: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { color: light.text, fontSize: 15, fontWeight: "500", flexShrink: 1 },
  input: { flex: 1, minWidth: 80, minHeight: 44, textAlign: "right", color: light.text, fontSize: 17, fontWeight: "600" },
  name: { minWidth: 110, fontWeight: "400" },
  subheading: { color: light.textSecondary, fontSize: 13, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: light.separator },
  preview: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 10 },
  previewItem: { flexGrow: 1, alignItems: "center", gap: 4 },
  pressed: { backgroundColor: light.pressed },
  footer: { gap: 9, paddingHorizontal: 16, paddingVertical: 10, alignItems: "center" },
  error: { color: light.danger, fontSize: 14 },
  submit: { alignSelf: "stretch", backgroundColor: light.primary, minHeight: 52, borderRadius: 18, justifyContent: "center", alignItems: "center", padding: 10 },
  dim: { opacity: 0.5 },
  submitText: { color: light.onPrimary, fontSize: 16, fontWeight: "600" },
});
