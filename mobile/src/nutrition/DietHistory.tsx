/**
 * History > Diet: one summary card and the food list per day, newest day first, straight from
 * the server (GET /nutrition/log/history), a page of days at a time.
 *
 * A day's Left numbers use the goals that were recorded FOR THAT DAY; a day without any shows
 * Left as unknown (an em dash) instead of borrowing today's goals. The Left / Eaten choice is
 * shared by the cards on this screen and moves all four numbers together.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { foodApi, type FoodDay } from "../api/food";
import { useAuth } from "../auth/AuthContext";
import { useI18n } from "../i18n";
import { light } from "../lightTheme";
import { DietSummaryCard } from "./DietSummaryCard";
import { entryDetail, entryTitle, goalsOf, totalsToNutrients } from "./dietDisplay";
import { formatAmount, type SummaryMode } from "./dietJournal";
import { calendarDateIn, formatMealContext } from "./dietWeek";

type History = {
  days: FoodDay[];
  nextBefore: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
};

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Something went wrong.";

export function DietHistory() {
  const i18n = useI18n();
  const { t } = i18n;
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const timeZone = user?.timezone ?? null;
  const [history, setHistory] = useState<History>({
    days: [],
    nextBefore: null,
    loading: true,
    loadingMore: false,
    error: null,
  });
  const [mode, setMode] = useState<SummaryMode>("left");
  const generation = useRef(0);

  const loadFirst = useCallback(async () => {
    const request = ++generation.current;
    setHistory((previous) => ({ ...previous, loading: previous.days.length === 0, error: null }));
    try {
      const page = await foodApi.fetchHistory();
      if (request !== generation.current) return;
      setHistory({ days: page.days, nextBefore: page.next_before, loading: false, loadingMore: false, error: null });
    } catch (error) {
      if (request !== generation.current) return;
      setHistory((previous) => ({ ...previous, loading: false, error: messageOf(error) }));
    }
  }, []);

  const loadMore = async () => {
    if (history.nextBefore === null || history.loadingMore) return;
    const request = generation.current;
    setHistory((previous) => ({ ...previous, loadingMore: true, error: null }));
    try {
      const page = await foodApi.fetchHistory(history.nextBefore);
      if (request !== generation.current) return;
      setHistory((previous) => ({
        ...previous,
        days: [...previous.days, ...page.days],
        nextBefore: page.next_before,
        loadingMore: false,
      }));
    } catch (error) {
      if (request !== generation.current) return;
      setHistory((previous) => ({ ...previous, loadingMore: false, error: messageOf(error) }));
    }
  };

  // One account at a time: an answer for the previous account is dropped.
  useEffect(() => {
    if (userId) void loadFirst();
    return () => {
      generation.current += 1;
    };
  }, [userId, loadFirst]);

  const today = calendarDateIn(new Date(), timeZone);
  const { days, loading, error } = history;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      {loading ? (
        <ActivityIndicator style={styles.empty} color={light.textSecondary} />
      ) : days.length === 0 && error ? (
        <Pressable accessibilityRole="button" style={styles.empty} onPress={() => void loadFirst()}>
          <Text style={styles.emptyText}>
            {t("diet.journalFailed")} {t("common.tryAgain")}
          </Text>
        </Pressable>
      ) : days.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{t("diet.historyEmptyTitle")}</Text>
          <Text style={styles.emptyText}>{t("diet.historyEmptyText")}</Text>
        </View>
      ) : (
        <>
          {days.map((day) => (
            <View key={day.date} style={styles.day}>
              <Text accessibilityRole="header" style={styles.dayHeader}>
                {formatMealContext(day.date, today, i18n)}
              </Text>
              <DietSummaryCard
                targets={goalsOf(day.goals)}
                totals={totalsToNutrients(day.totals)}
                mode={mode}
                onToggle={() => setMode((previous) => (previous === "left" ? "eaten" : "left"))}
              />
              <View style={styles.foods}>
                {day.meals.flatMap((group) => group.entries).map((entry, index) => {
                  const name = entryTitle(entry, i18n);
                  const detail = [entry.meal ? t(`diet.${entry.meal}`) : null, entryDetail(entry, i18n, timeZone)]
                    .filter(Boolean)
                    .join(" · ");
                  const kcal = formatAmount(entry.calories);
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
          ))}
          {error ? (
            <Text accessibilityRole="alert" style={styles.emptyText}>
              {error}
            </Text>
          ) : null}
          {history.nextBefore !== null ? (
            <Pressable
              accessibilityRole="button"
              disabled={history.loadingMore}
              onPress={() => void loadMore()}
              style={styles.more}
            >
              {history.loadingMore ? (
                <ActivityIndicator color={light.textSecondary} />
              ) : (
                <Text style={styles.moreText}>{t("diet.moreDays")}</Text>
              )}
            </Pressable>
          ) : null}
        </>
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
  more: { minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 16 },
  moreText: { color: light.positive, fontSize: 15, fontWeight: "600" },
  empty: { alignItems: "center", gap: 4, paddingVertical: 32, paddingHorizontal: 16 },
  emptyTitle: { color: light.text, fontSize: 17, fontWeight: "600", textAlign: "center" },
  emptyText: { color: light.textSecondary, fontSize: 14, textAlign: "center" },
});
