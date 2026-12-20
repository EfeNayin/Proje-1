import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { FoodEntry } from "../../../src/api/food";
import { fetchNutritionGoals } from "../../../src/api/nutrition";
import { useAuth } from "../../../src/auth/AuthContext";
import { Toast } from "../../../src/components/Toast";
import { useI18n } from "../../../src/i18n";
import { light } from "../../../src/lightTheme";
import { TabTopBar } from "../../../src/navigation/TabTopBar";
import { AddFoodSheet } from "../../../src/nutrition/AddFoodSheet";
import { deviceTransfer } from "../../../src/nutrition/deviceTransferSession";
import {
  entryDetail,
  entryTitle,
  goalsOf,
  totalsToNutrients,
  transferNotice,
} from "../../../src/nutrition/dietDisplay";
import { DietSummaryCard } from "../../../src/nutrition/DietSummaryCard";
import {
  createDietGoalsLoader,
  hasAnyGoal,
  type DietGoals,
} from "../../../src/nutrition/dietGoals";
import { formatAmount, type SummaryMode } from "../../../src/nutrition/dietJournal";
import {
  addDays,
  calendarDateIn,
  formatLong,
  formatMealContext,
  weekContaining,
  type CalendarDate,
} from "../../../src/nutrition/dietWeek";
import { EntrySheet } from "../../../src/nutrition/EntrySheet";
import type { FoodNotice } from "../../../src/nutrition/foodNotice";
import { foodStoreFor } from "../../../src/nutrition/foodSession";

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

  // The food log lives on the server; one store per account holds what was read.
  const store = foodStoreFor(userId);
  const { days, saving } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const transfer = useSyncExternalStore(deviceTransfer.subscribe, deviceTransfer.getSnapshot);

  const [adding, setAdding] = useState<{ owner: string; date: CalendarDate } | null>(null);
  const [editing, setEditing] = useState<{ owner: string; entry: FoodEntry } | null>(null);
  const [notice, setNotice] = useState<(FoodNotice & { owner: string }) | null>(null);
  const [transferDismissed, setTransferDismissed] = useState(false);

  const [now, setNow] = useState(() => new Date());
  const today = calendarDateIn(now, timeZone);
  // A picked day remembers the day it was picked on. Previous / next day can walk to any date,
  // and that stays for the rest of that day; once the calendar day rolls over, a pick that is
  // not in the new week (the app stayed open past Sunday) is dropped and today is selected.
  const [picked, setPicked] = useState<{ date: CalendarDate; madeOn: CalendarDate } | null>(null);
  const pick = (date: CalendarDate) => setPicked({ date, madeOn: today });
  const thisWeek = weekContaining(today, i18n);
  const selected =
    picked !== null && (picked.madeOn === today || thisWeek.some((entry) => entry.date === picked.date))
      ? picked.date
      : today;
  const week = weekContaining(today, i18n, selected);

  const dayState = days[selected];
  const day = dayState?.day ?? null;

  // Left is the default. One value for all four numbers; not remembered anywhere.
  const [mode, setMode] = useState<SummaryMode>("left");
  const navigatingRef = useRef(false);

  // The signed-in account's zone, read by the clock checks below without restarting them.
  const timeZoneRef = useRef(timeZone);
  useEffect(() => {
    timeZoneRef.current = timeZone;
  }, [timeZone]);

  // Move the older on-device journal into the account, once per sign-in; then re-read the day.
  useEffect(() => {
    if (userId) void deviceTransfer.start(userId);
  }, [userId]);
  useEffect(() => {
    if (transfer.phase === "done") void store.loadDay(selected);
    // The day is re-read once when the transfer finishes; moving between days loads them below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transfer.phase, store]);

  useEffect(() => {
    if (userId) void store.loadDay(selected);
  }, [store, selected, userId]);

  // While focused: re-read the day (midnight may have passed), the goals (an edit made on the
  // Nutrition Goals screen shows up on return) and the selected day (another device may have
  // logged something). The day is re-checked at every minute boundary and whenever the app
  // returns to the foreground, because Diet can stay focused across midnight or in the
  // background without any tab switch. `now` only changes when the calendar day (in the
  // account's zone) really did, so a quiet minute re-renders nothing and a picked day is kept.
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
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
      if (userId) void store.loadDay(selectedRef.current);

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
    }, [loader, store, userId]),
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

  // A day recorded with its own goals keeps them; otherwise the saved goals apply.
  const dayGoals: DietGoals | null =
    day && day.goals.source === "snapshot" ? goalsOf(day.goals) : goals;
  const entryCount = day?.entry_count ?? 0;
  const ready = userId !== null && dayState?.status === "ready";

  const openAdd = () => {
    if (!userId || !ready || saving) return;
    setNotice(null);
    void store.loadDay(addDays(selected, -1));
    setAdding({ owner: userId, date: selected });
  };
  const openEntry = (entry: FoodEntry) => {
    if (!userId || saving) return;
    setNotice(null);
    setEditing({ owner: userId, entry });
  };
  const shown = transferNotice(transfer, i18n);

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
        {shown && !(transferDismissed && !shown.busy && !shown.retry) ? (
          <View style={styles.transfer}>
            {shown.busy ? <ActivityIndicator color={light.textSecondary} /> : null}
            <Text accessibilityLiveRegion="polite" style={styles.transferText}>
              {shown.text}
            </Text>
            {shown.retry && userId ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void deviceTransfer.start(userId)}
                style={styles.retry}
              >
                <Text style={styles.actionText}>{t("common.tryAgain")}</Text>
              </Pressable>
            ) : null}
            {shown.discard && userId ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void deviceTransfer.discardLocal(userId).then((deleted) => {
                    if (!deleted) Alert.alert(t("diet.transferDiscardFailed"));
                  });
                }}
                style={styles.retry}
              >
                <Text style={styles.actionText}>{t("diet.transferDiscard")}</Text>
              </Pressable>
            ) : null}
            {!shown.busy && !shown.retry ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("diet.dismiss")}
                onPress={() => setTransferDismissed(true)}
                style={styles.retry}
              >
                <Ionicons name="close" size={18} color={light.text} />
              </Pressable>
            ) : null}
          </View>
        ) : null}

        <DayHeader
          date={selected}
          today={today}
          onPrevious={() => pick(addDays(selected, -1))}
          onNext={() => pick(addDays(selected, 1))}
        />
        <WeekSelector days={week} selected={selected} onSelect={pick} />

        <GoalsStatus
          loading={loading}
          error={error}
          goals={goals}
          onRetry={() => void loader.load()}
        />

        <DietSummaryCard
          targets={dayGoals}
          totals={day && entryCount > 0 ? totalsToNutrients(day.totals) : null}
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
          {dayState?.status === "failed" ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void store.loadDay(selected)}
              style={styles.retry}
            >
              <Text style={styles.statusError}>
                {t("diet.dayLoadFailed")} {t("common.tryAgain")}
              </Text>
            </Pressable>
          ) : !dayState || (dayState.status === "loading" && !day) ? (
            <ActivityIndicator color={light.textSecondary} style={styles.retry} />
          ) : !day || entryCount === 0 ? (
            <Text style={styles.journalEmpty}>{t("diet.journalEmpty")}</Text>
          ) : (
            day.meals.map((group) => (
              <View key={group.meal ?? "unassigned"}>
                {group.meal ? (
                  <View style={styles.group}>
                    <Text style={styles.groupName}>{t(`diet.${group.meal}`)}</Text>
                    <Text style={styles.caption}>
                      {formatAmount(group.totals.calories)} kcal · {formatAmount(group.totals.protein_g)}P
                    </Text>
                  </View>
                ) : null}
                {group.entries.map((entry, index) => (
                  <View
                    key={entry.id}
                    style={[
                      index > 0 && styles.entryDivider,
                      notice?.owner === userId && notice?.highlight === entry.id && styles.highlight,
                    ]}
                  >
                    <JournalEntry entry={entry} timeZone={timeZone} onPress={() => openEntry(entry)} />
                  </View>
                ))}
              </View>
            ))
          )}
        </View>
        {dayState?.error && day ? (
          <Text accessibilityRole="alert" style={styles.statusError}>
            {t("diet.dayLoadFailed")} {dayState.error}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("diet.addFood")}
          disabled={!ready || saving}
          onPress={openAdd}
          style={({ pressed }) => [styles.addFood, pressed && styles.addFoodPressed, (!ready || saving) && styles.addFoodOff]}
        >
          <Ionicons name="add" size={20} color={light.onPrimary} />
          <Text style={styles.addFoodText}>{t("diet.addFood")}</Text>
        </Pressable>
      </ScrollView>

      {notice && notice.owner === userId ? (
        <Toast
          id={notice.id}
          message={notice.message}
          actionLabel={t("diet.undo")}
          onAction={async () => {
            const ok = await notice.undo();
            if (!ok) Alert.alert(t("diet.undoFailed"));
            return ok;
          }}
          onDismiss={() => setNotice(null)}
        />
      ) : null}

      {adding && adding.owner === userId ? (
        <AddFoodSheet
          date={adding.date}
          today={today}
          timeZone={timeZone}
          store={store}
          day={days[adding.date]?.day ?? null}
          previousDay={days[addDays(adding.date, -1)]?.day ?? null}
          goals={error ? null : goals}
          onClose={() => setAdding(null)}
          onAdded={(result) => {
            setAdding(null);
            setNotice({ ...result, owner: adding.owner });
          }}
        />
      ) : null}
      {editing && editing.owner === userId ? (
        <EntrySheet
          entry={editing.entry}
          today={today}
          store={store}
          onClose={() => setEditing(null)}
          onChanged={(result) => {
            setEditing(null);
            setNotice({ ...result, owner: editing.owner });
          }}
        />
      ) : null}
    </View>
  );
}

/** "Today · Mon, Dec 20" with previous / next day buttons either side. */
function DayHeader({
  date,
  today,
  onPrevious,
  onNext,
}: {
  date: CalendarDate;
  today: CalendarDate;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  return (
    <View style={styles.dayHeader}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("diet.dayPrev")}
        onPress={onPrevious}
        style={styles.step}
      >
        <Ionicons name="chevron-back" size={22} color={light.text} />
      </Pressable>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.dayTitle}>
        {formatMealContext(date, today, i18n)}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("diet.dayNext")}
        onPress={onNext}
        style={styles.step}
      >
        <Ionicons name="chevron-forward" size={22} color={light.text} />
      </Pressable>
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

/** One food: its name, amount, time and macros, and its OWN kcal (never the day's remainder). */
function JournalEntry({
  entry,
  timeZone,
  onPress,
}: {
  entry: FoodEntry;
  timeZone: string | null;
  onPress: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const name = entryTitle(entry, i18n);
  const kcal = formatAmount(entry.calories);
  const subtitle = entryDetail(entry, i18n, timeZone);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("diet.entryA11y", { name, detail: subtitle, kcal })}
      accessibilityHint={t("diet.entryHint")}
      onPress={onPress}
      style={({ pressed }) => [styles.entry, pressed && styles.actionPressed]}
    >
      <View style={styles.entryMain}>
        <View style={styles.nameRow}>
          <Text style={styles.entryName}>{name}</Text>
          {entry.kcal_source === "computed" ? <Text style={styles.badge}>{t("diet.estimatedTag")}</Text> : null}
        </View>
        <Text style={styles.caption}>{subtitle}</Text>
      </View>
      <Text style={styles.entryKcal}>{kcal} kcal</Text>
    </Pressable>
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

  // Only populated meals have a header. Older, unassigned rows remain editable.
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
  entryName: { flexShrink: 1, color: light.text, fontSize: 16, fontWeight: "600" },
  entryKcal: { color: light.text, fontSize: 15, fontWeight: "600" },
  group: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: 6, alignItems: "center",
    paddingHorizontal: 20, paddingTop: 16, paddingBottom: 6 },
  groupName: { color: light.textSecondary, fontWeight: "600", fontSize: 14 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  badge: { fontSize: 11, color: light.textSecondary, borderRadius: 6, overflow: "hidden", backgroundColor: light.background, paddingHorizontal: 6, paddingVertical: 2 },
  highlight: { backgroundColor: light.foodHighlight },
  dayHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  dayTitle: { flex: 1, textAlign: "center", color: light.text, fontSize: 16, fontWeight: "700" },
  step: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  transfer: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 10,
    backgroundColor: light.surface,
    borderRadius: 18,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
  },
  transferText: { flex: 1, color: light.text, fontSize: 14 },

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
  addFoodOff: { opacity: 0.5 },
  addFoodText: { color: light.onPrimary, fontSize: 16, fontWeight: "600" },
});
