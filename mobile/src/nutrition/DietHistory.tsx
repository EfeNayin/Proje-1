/**
 * History > Diet: one summary card and the food list per day, newest day first.
 *
 * A day's Left numbers use the target that was recorded FOR THAT DAY; a day without one
 * shows Left as unknown (an em dash) instead of borrowing today's target. The Left / Eaten
 * choice is shared by the cards on this screen and moves all four numbers together.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthContext";
import { useI18n } from "../i18n";
import { light } from "../lightTheme";
import { DietSummaryCard } from "./DietSummaryCard";
import {
  dayTotals,
  entryNutrients,
  formatAmount,
  displayEntry,
  macroText,
  type DietEntry,
  type SummaryMode,
} from "./dietJournal";
import { dietJournalFor } from "./dietJournalSession";
import { calendarDateIn, formatMealContext, type CalendarDate } from "./dietWeek";

function groupByDay(entries: readonly DietEntry[]): { date: CalendarDate; entries: DietEntry[] }[] {
  const days = new Map<CalendarDate, DietEntry[]>();
  for (const entry of entries) days.set(entry.date, [...(days.get(entry.date) ?? []), entry]);
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, list]) => ({ date, entries: list }));
}

export function DietHistory() {
  const i18n = useI18n();
  const { t } = i18n;
  const { user } = useAuth();
  const journal = dietJournalFor(user?.id ?? null);
  useEffect(() => { void journal.load(); }, [journal]);
  const { entries, targetSnapshots, status } = useSyncExternalStore(journal.subscribe, journal.getSnapshot);
  const [mode, setMode] = useState<SummaryMode>("left");
  const today = calendarDateIn(new Date(), user?.timezone ?? null);
  const days = groupByDay(entries);

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      {status === "failed" ? (
        <Pressable accessibilityRole="button" style={styles.empty} onPress={() => void journal.load()}>
          <Text style={styles.emptyText}>{t("diet.journalFailed")} {t("common.tryAgain")}</Text>
        </Pressable>
      ) : status !== "ready" ? (
        <ActivityIndicator style={styles.empty} color={light.textSecondary} />
      ) : days.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{t("diet.historyEmptyTitle")}</Text>
          <Text style={styles.emptyText}>
            {t("diet.historyEmptyText")}
          </Text>
        </View>
      ) : (
        days.map((day) => (
          <View key={day.date} style={styles.day}>
            <Text accessibilityRole="header" style={styles.dayHeader}>
              {formatMealContext(day.date, today, i18n)}
            </Text>
            <DietSummaryCard
              targets={targetSnapshots[day.date] ?? null}
              totals={dayTotals(day.entries)}
              mode={mode}
              onToggle={() => setMode((previous) => (previous === "left" ? "eaten" : "left"))}
            />
            <View style={styles.foods}>
              {day.entries.map((entry, index) => {
                const { name, detail: portion } = displayEntry(entry, i18n);
                const detail = entry.meal
                  ? [t(`diet.${entry.meal}`), portion, macroText(entryNutrients(entry), i18n)].join(" · ")
                  : portion;
                const kcal = formatAmount(entryNutrients(entry).calories);
                return (
                  <View
                    key={entry.id}
                    accessible
                    accessibilityLabel={t("diet.entryA11y", { name, detail, kcal })}
                    style={[styles.food, index > 0 && styles.foodDivider]}
                  >
                    <View style={styles.foodMain}>
                      <Text style={styles.foodName}>{name}</Text>
                      <Text style={styles.caption}>{detail}</Text>
                    </View>
                    <Text style={styles.foodKcal}>{kcal} kcal</Text>
                  </View>
                );
              })}
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 120 },
  day: { rowGap: 8, marginTop: 18 },
  dayHeader: { color: light.textSecondary, fontSize: 13, fontWeight: "600", marginLeft: 4 },
  caption: { color: light.textSecondary, fontSize: 13, flexShrink: 1 },
  foods: { backgroundColor: light.surface, borderRadius: 12, overflow: "hidden" },
  food: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    columnGap: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  foodDivider: { borderTopColor: light.separator, borderTopWidth: StyleSheet.hairlineWidth },
  foodMain: { flex: 1, rowGap: 2 },
  foodName: { color: light.text, fontSize: 16, fontWeight: "600" },
  foodKcal: { color: light.text, fontSize: 15, fontWeight: "600" },
  empty: { alignItems: "center", gap: 4, paddingVertical: 32, paddingHorizontal: 16 },
  emptyTitle: { color: light.text, fontSize: 17, fontWeight: "600", textAlign: "center" },
  emptyText: { color: light.textSecondary, fontSize: 14, textAlign: "center" },
});
