import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { fetchNutritionGoals } from "../../../src/api/nutrition";
import { useAuth } from "../../../src/auth/AuthContext";
import { useI18n } from "../../../src/i18n";
import { light } from "../../../src/lightTheme";
import { TabTopBar } from "../../../src/navigation/TabTopBar";
import { DietSummaryCard } from "../../../src/nutrition/DietSummaryCard";
import {
  createDietGoalsLoader,
  hasAnyGoal,
  type DietGoals,
} from "../../../src/nutrition/dietGoals";
import {
  dayTotals,
  displayEntry,
  entriesOn,
  entryNutrients,
  formatAmount,
  formatPortion,
  parsePortion,
  type DietEntry,
  type SummaryMode,
} from "../../../src/nutrition/dietJournal";
import { dietJournalFor } from "../../../src/nutrition/dietJournalSession";
import { ManualFoodSheet } from "../../../src/nutrition/ManualFoodSheet";
import {
  calendarDateIn,
  formatLong,
  weekContaining,
  type CalendarDate,
} from "../../../src/nutrition/dietWeek";

const MIN_TOUCH = 44;
const MINUTE_MS = 60_000;

export default function DietScreen() {
  const i18n = useI18n();
  const { t } = i18n;
  const router = useRouter();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const timeZone = user?.timezone ?? null;

  // One loader per signed-in account, so another account never sees (or receives a late
  // answer for) the previous one's goals.
  const { loader } = useMemo(
    () => ({ owner: userId, loader: createDietGoalsLoader(fetchNutritionGoals) }),
    [userId],
  );
  const { goals, loading, error } = useSyncExternalStore(loader.subscribe, loader.getSnapshot);
  const journal = dietJournalFor(userId);
  const { entries, status, saving, targetSnapshots } = useSyncExternalStore(journal.subscribe, journal.getSnapshot);
  useEffect(() => { void journal.load(); }, [journal]);
  const [adding, setAdding] = useState<{ owner: string; date: CalendarDate } | null>(null);
  const [saveError, setSaveError] = useState(false);

  const [now, setNow] = useState(() => new Date());
  const today = calendarDateIn(now, timeZone);
  const week = weekContaining(today, i18n);
  const [picked, setPicked] = useState<CalendarDate | null>(null);
  // A day picked in a week that has since ended (the app stayed open past Sunday) is dropped.
  const selected = picked !== null && week.some((day) => day.date === picked) ? picked : today;

  // Left is the default. One value for all four numbers; not remembered anywhere.
  const [mode, setMode] = useState<SummaryMode>("left");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [draftInvalid, setDraftInvalid] = useState(false);

  const navigatingRef = useRef(false);

  // The signed-in account's zone, read by the clock checks below without restarting them.
  const timeZoneRef = useRef(timeZone);
  useEffect(() => {
    timeZoneRef.current = timeZone;
  }, [timeZone]);

  // While focused: re-read the day (midnight may have passed) and the goals (an edit made on
  // the Nutrition Goals screen shows up on return). The day is re-checked at every minute
  // boundary and whenever the app returns to the foreground, because Diet can stay focused
  // across midnight or in the background without any tab switch. `now` only changes when the
  // calendar day (in the account's zone) really did, so a quiet minute re-renders nothing and
  // a deliberately picked day is kept.
  useFocusEffect(
    useCallback(() => {
      navigatingRef.current = false;
      const syncDay = () =>
        setNow((previous) => {
          const next = new Date();
          return calendarDateIn(next, timeZoneRef.current) ===
            calendarDateIn(previous, timeZoneRef.current)
            ? previous
            : next;
        });
      syncDay();
      void loader.load();

      let timer: ReturnType<typeof setTimeout> | null = null;
      const scheduleNextMinute = () => {
        timer = setTimeout(() => {
          syncDay();
          scheduleNextMinute();
        }, MINUTE_MS - (Date.now() % MINUTE_MS) + 50);
      };
      scheduleNextMinute();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") syncDay();
      });

      return () => {
        if (timer !== null) clearTimeout(timer);
        subscription.remove();
        loader.invalidate();
      };
    }, [loader]),
  );

  const openGoals = () => {
    if (navigatingRef.current) return;
    navigatingRef.current = true;
    router.push("/profile/nutrition-goals");
  };

  // Why a value is not on screen yet (it is a dash either way, but it is spoken differently).
  const pending =
    goals === null ? t(error ? "diet.pendingUnavailable" : "diet.pendingLoading") : null;
  const goalsAction = goals !== null && !hasAnyGoal(goals) ? t("diet.setGoals") : t("diet.targets");

  const dayEntries = entriesOn(entries, selected);
  const editing = dayEntries.find((entry) => entry.id === editingId) ?? null;

  const openEntry = (entry: DietEntry) => {
    if (editing?.id === entry.id) {
      setEditingId(null);
      return;
    }
    setSaveError(false);
    setEditingId(entry.id);
    setDraft(formatPortion(entry.portion));
    setDraftInvalid(false);
  };
  const changeEntry = async (remove: boolean) => {
    if (editing === null || journal.getSnapshot().saving) return;
    if (!remove && parsePortion(draft) === null) {
      setDraftInvalid(true);
      return;
    }
    setSaveError(false);
    const ok = remove ? await journal.remove(editing.id) : await journal.updatePortion(editing.id, draft);
    if (ok) setEditingId(null);
    else setSaveError(true);
  };
  const addFood = () => {
    if (!userId || status !== "ready" || saving) return;
    setEditingId(null);
    setAdding({ owner: userId, date: selected });
  };

  return (
    <View style={styles.screen}>
      <TabTopBar
        title={t("tabs.diet")}
        trailing={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={goalsAction}
            accessibilityHint={t("diet.goalsHint")}
            onPress={openGoals}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
          >
            <Text style={styles.actionText}>{goalsAction}</Text>
            <Ionicons name="chevron-forward" size={16} color={light.text} />
          </Pressable>
        }
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        <WeekSelector days={week} selected={selected} onSelect={(date) => { setEditingId(null); setPicked(date); }} />

        <GoalsStatus
          loading={loading}
          error={error}
          goals={goals}
          onRetry={() => void loader.load()}
        />

        <DietSummaryCard
          targets={selected === today ? goals : targetSnapshots[selected] ?? goals}
          totals={dayEntries.length > 0 ? dayTotals(dayEntries) : null}
          mode={mode}
          onToggle={() => setMode((previous) => (previous === "left" ? "eaten" : "left"))}
          pending={pending}
        />

        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {t("diet.mealJournal")}
        </Text>
        <View
          accessibilityLabel={t("diet.mealJournalA11y", { date: formatLong(selected, i18n) })}
          style={styles.journal}
        >
          {status === "failed" ? (
            <Pressable accessibilityRole="button" onPress={() => void journal.load()} style={styles.retry}>
              <Text style={styles.statusError}>{t("diet.journalFailed")} {t("common.tryAgain")}</Text>
            </Pressable>
          ) : status !== "ready" ? (
            <ActivityIndicator color={light.textSecondary} style={styles.retry} />
          ) : dayEntries.length === 0 ? (
            <Text style={styles.journalEmpty}>{t("diet.journalEmpty")}</Text>
          ) : (
            dayEntries.map((entry, index) => (
              <View key={entry.id} style={index > 0 && styles.entryDivider}>
                <JournalEntry
                  entry={entry}
                  open={editing?.id === entry.id}
                  onPress={() => openEntry(entry)}
                />
                {editing?.id === entry.id ? (
                  <PortionEditor
                    entry={entry}
                    draft={draft}
                    invalid={draftInvalid}
                    onChange={(text) => {
                      setDraft(text);
                      setDraftInvalid(false);
                    }}
                    saving={saving}
                    saveError={saveError}
                    onSave={() => changeEntry(false)}
                    onDelete={() => changeEntry(true)}
                    onClose={() => setEditingId(null)}
                  />
                ) : null}
              </View>
            ))
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("diet.addFood")}
          disabled={status !== "ready" || !userId || saving}
          onPress={addFood}
          style={({ pressed }) => [styles.addFood, pressed && styles.addFoodPressed]}
        >
          <Ionicons name="add" size={20} color={light.onPrimary} />
          <Text style={styles.addFoodText}>{t("diet.addFood")}</Text>
        </Pressable>
      </ScrollView>
      {adding && adding.owner === userId ? (
        <ManualFoodSheet
          date={adding.date}
          timeZone={timeZone}
          journal={journal}
          goals={error ? null : goals}
          onClose={() => setAdding(null)}
        />
      ) : null}
    </View>
  );
}

function WeekSelector({
  days,
  selected,
  onSelect,
}: {
  days: ReturnType<typeof weekContaining>;
  selected: CalendarDate;
  onSelect: (date: CalendarDate) => void;
}) {
  const { t } = useI18n();
  return (
    <View style={styles.week}>
      {days.map((day) => {
        const isSelected = day.date === selected;
        return (
          <Pressable
            key={day.date}
            accessibilityRole="button"
            accessibilityLabel={day.isToday ? t("diet.dayToday", { label: day.longLabel }) : day.longLabel}
            accessibilityState={{ selected: isSelected }}
            onPress={() => onSelect(day.date)}
            style={({ pressed }) => [
              styles.day,
              isSelected && styles.daySelected,
              pressed && !isSelected && styles.dayPressed,
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              style={[
                styles.weekday,
                day.isToday && styles.weekdayToday,
                isSelected && styles.weekdaySelected,
              ]}
            >
              {day.weekday}
            </Text>
            <View style={styles.dayCircle}>
              <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={styles.dayNumber}>
                {day.dayOfMonth}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function GoalsStatus({
  loading,
  error,
  goals,
  onRetry,
}: {
  loading: boolean;
  error: string | null;
  goals: DietGoals | null;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  if (error) {
    return (
      <View style={styles.statusRow}>
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.statusError}>
          {goals === null
            ? t("diet.goalsLoadError", { error })
            : t("diet.goalsStale", { error })}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("diet.retryGoals")}
          onPress={onRetry}
          style={({ pressed }) => [styles.retry, pressed && styles.actionPressed]}
        >
          <Text style={styles.actionText}>{t("common.tryAgain")}</Text>
        </Pressable>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={styles.statusRow}>
        <ActivityIndicator color={light.textSecondary} accessibilityLabel={t("diet.loadingGoals")} />
        <Text style={styles.caption}>{t("diet.loadingGoalsCaption")}</Text>
      </View>
    );
  }
  return hasAnyGoal(goals) ? null : <Text style={styles.caption}>{t("diet.noGoals")}</Text>;
}

/** One food: its name, portion and time, and its OWN kcal (never the day's remainder). */
function JournalEntry({
  entry,
  open,
  onPress,
}: {
  entry: DietEntry;
  open: boolean;
  onPress: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { name, detail } = displayEntry(entry, i18n);
  const kcal = formatAmount(entryNutrients(entry).calories);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("diet.entryA11y", { name, detail, kcal })}
      accessibilityHint={t("diet.entryHint")}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={({ pressed }) => [styles.entry, pressed && styles.actionPressed]}
    >
      <View style={styles.entryMain}>
        <Text style={styles.entryName}>{name}</Text>
        <Text style={styles.caption}>{detail}</Text>
      </View>
      <Text style={styles.entryKcal}>{kcal} kcal</Text>
    </Pressable>
  );
}

function PortionEditor({
  entry,
  draft,
  invalid,
  saving,
  saveError,
  onChange,
  onSave,
  onDelete,
  onClose,
}: {
  entry: DietEntry;
  draft: string;
  invalid: boolean;
  saving: boolean;
  saveError: boolean;
  onChange: (text: string) => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { unit } = displayEntry(entry, i18n);
  return (
    <View style={styles.editor}>
      <Text style={styles.editorLabel}>{t("diet.portionLabel", { unit })}</Text>
      <TextInput
        accessibilityLabel={t("diet.portionA11y", { unit })}
        editable={!saving}
        value={draft}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        selectTextOnFocus
        style={[styles.input, invalid && styles.inputInvalid]}
      />
      {invalid ? (
        <Text accessibilityRole="alert" style={styles.statusError}>
          {t("diet.portionInvalid")}
        </Text>
      ) : null}
      {saveError && <Text accessibilityRole="alert" style={styles.statusError}>{t("diet.saveFailed")}</Text>}
      <View style={styles.editorActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("diet.savePortion")}
          disabled={saving}
          onPress={onSave}
          style={({ pressed }) => [styles.save, pressed && styles.addFoodPressed]}
        >
          <Text style={styles.saveText}>{t("diet.savePortion")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("diet.delete")}
          disabled={saving}
          onPress={onDelete}
          style={({ pressed }) => [styles.secondary, pressed && styles.actionPressed]}
        >
          <Text style={styles.deleteText}>{t("diet.delete")}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          disabled={saving}
          onPress={onClose}
          style={({ pressed }) => [styles.secondary, pressed && styles.actionPressed]}
        >
          <Text style={styles.actionText}>{t("common.close")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: light.background },
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120, rowGap: 12 },

  // Week selector: seven equal columns, slightly wider than the page padding so each stays a 44 pt target.
  // The selected day is a black vertical capsule holding the white weekday and a white date circle.
  week: { flexDirection: "row", marginHorizontal: -10, marginBottom: 4 },
  day: {
    flex: 1,
    minHeight: 76,
    paddingVertical: 8,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    rowGap: 6,
  },
  daySelected: { backgroundColor: light.primary },
  dayPressed: { backgroundColor: light.pressed },
  weekday: { color: light.textSecondary, fontSize: 12, fontWeight: "500" },
  weekdayToday: { color: light.text, fontWeight: "700" },
  weekdaySelected: { color: light.onPrimary },
  dayCircle: {
    minWidth: 32,
    minHeight: 32,
    borderRadius: 16,
    backgroundColor: light.surface,
    borderWidth: 1,
    borderColor: light.separator,
    alignItems: "center",
    justifyContent: "center",
  },
  dayNumber: { color: light.text, fontSize: 15, fontWeight: "600" },

  sectionTitle: { flexShrink: 1, color: light.text, fontSize: 20, fontWeight: "700", marginTop: 8 },
  action: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    columnGap: 4,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  actionPressed: { backgroundColor: light.pressed },
  actionText: { color: light.text, fontSize: 15, fontWeight: "600" },
  caption: { color: light.textSecondary, fontSize: 13, flexShrink: 1 },
  statusRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 12, rowGap: 4 },
  statusError: { color: light.danger, fontSize: 13, flexShrink: 1 },
  retry: { minHeight: MIN_TOUCH, justifyContent: "center", paddingHorizontal: 12, borderRadius: 12 },

  // The journal: an empty white area that foods pile up in as a flat list.
  journal: { backgroundColor: light.surface, borderRadius: 28, minHeight: 140, overflow: "hidden" },
  journalEmpty: { color: light.textSecondary, fontSize: 14, padding: 20 },
  entryDivider: { borderTopColor: light.separator, borderTopWidth: StyleSheet.hairlineWidth },
  entry: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    columnGap: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  entryMain: { flex: 1, rowGap: 2 },
  entryName: { color: light.text, fontSize: 16, fontWeight: "600" },
  entryKcal: { color: light.text, fontSize: 15, fontWeight: "600" },
  editor: { paddingHorizontal: 20, paddingBottom: 16, rowGap: 8 },
  editorLabel: { color: light.textSecondary, fontSize: 13, fontWeight: "500" },
  input: {
    minHeight: MIN_TOUCH,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: light.separator,
    backgroundColor: light.background,
    paddingHorizontal: 12,
    color: light.text,
    fontSize: 16,
  },
  inputInvalid: { borderColor: light.danger },
  editorActions: { flexDirection: "row", flexWrap: "wrap", columnGap: 8, rowGap: 8 },
  save: {
    minHeight: MIN_TOUCH,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: light.primary,
  },
  saveText: { color: light.onPrimary, fontSize: 15, fontWeight: "600" },
  secondary: { minHeight: MIN_TOUCH, justifyContent: "center", paddingHorizontal: 12, borderRadius: 12 },
  deleteText: { color: light.danger, fontSize: 15, fontWeight: "600" },

  addFood: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    columnGap: 8,
    borderRadius: 18,
    backgroundColor: light.primary,
  },
  addFoodPressed: { backgroundColor: light.primaryPressed },
  addFoodText: { color: light.onPrimary, fontSize: 16, fontWeight: "600" },
});
