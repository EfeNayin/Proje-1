/**
 * Program finder: lifting experience and training days per week on one screen, and at most
 * one example program suggested inline once both are chosen (src/programs/recommendation.ts).
 *
 * Reached from the Workout tab's Example programs section, or from the one-time invite
 * Workout shows after the first-entry maintenance setup is finished. Read
 * only: the suggestion opens the existing preview on a deliberate tap, and copying stays
 * that screen's explicit action. The catalogue being unavailable (retry) is kept apart
 * from no plan fitting the choice (browse); Skip always returns to the Workout tab.
 */

import { Stack, useRouter } from "expo-router";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import * as exampleApi from "../../src/api/examplePrograms";
import type { ExampleLevel } from "../../src/api/examplePrograms";
import { useAuth } from "../../src/auth/AuthContext";
import { useI18n } from "../../src/i18n";
import { light } from "../../src/lightTheme";
import { maintenanceDraft } from "../../src/nutrition/maintenance";
import { createExampleLibrary } from "../../src/programs/exampleLibrary";
import { EXPERIENCES, MAX_DAYS, MIN_DAYS, recommendExample } from "../../src/programs/recommendation";
import type { Experience } from "../../src/programs/recommendation";

const MIN_TOUCH = 44;
const LEVEL_OF: Record<Experience, ExampleLevel> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
};
const DAYS = Array.from({ length: MAX_DAYS - MIN_DAYS + 1 }, (_, i) => MIN_DAYS + i);

export default function ProgramFinderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, plural } = useI18n();
  const { user } = useAuth();
  // Experience given in the maintenance setup is offered here; days are always asked fresh.
  const [experience, setExperience] = useState<Experience | null>(
    () => maintenanceDraft.get(user?.id).experience,
  );
  const [days, setDays] = useState<number | null>(null);

  const [library] = useState(() => createExampleLibrary({ listExamples: exampleApi.listExamplePrograms }));
  const { examples, unavailable, loading } = useSyncExternalStore(
    library.subscribe,
    library.getSnapshot,
    library.getSnapshot,
  );
  useEffect(() => {
    void library.refresh();
    return () => library.cancel();
  }, [library]);

  const toWorkout = () => router.dismissTo("/");
  const chosen = experience !== null && days !== null;
  const suggestion = chosen && examples ? recommendExample(examples, experience, days) : null;

  let result: ReactNode = null;
  if (!chosen) {
    result = <Text style={styles.note}>{t("finder.chooseBoth")}</Text>;
  } else if (examples === null && unavailable) {
    result = (
      <View>
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          {t("workout.examplesUnavailable")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("workout.retryExamples")}
          disabled={loading}
          style={styles.textButton}
          onPress={() => void library.refresh()}
        >
          {loading ? (
            <ActivityIndicator color={light.text} size="small" />
          ) : (
            <Text style={styles.textButtonText}>{t("common.tryAgain")}</Text>
          )}
        </Pressable>
      </View>
    );
  } else if (examples === null) {
    result = <ActivityIndicator color={light.textSecondary} accessibilityLabel={t("workout.loadingExamples")} />;
  } else if (suggestion) {
    const level = t(`level.${suggestion.level}`);
    const frequency = plural("finder.sessions", suggestion.sessions_per_week);
    result = (
      <View>
        <Text style={styles.label}>{t("finder.suggestion")}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${suggestion.name}, ${level}, ${frequency}`}
          accessibilityHint={t("workout.exampleHint")}
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}
          onPress={() => router.push({ pathname: "/example-program/[id]", params: { id: suggestion.id } })}
        >
          <Text style={styles.meta}>
            {level} · {frequency}
          </Text>
          <Text style={styles.cardTitle}>{suggestion.name}</Text>
        </Pressable>
      </View>
    );
  } else {
    result = (
      <View>
        <Text accessibilityLiveRegion="polite" style={styles.note}>
          {plural("finder.noFit", days)}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("finder.browse")}
          style={styles.textButton}
          onPress={toWorkout}
        >
          <Text style={styles.textButtonText}>{t("finder.browse")}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
    >
      <Stack.Screen options={{ title: t("finder.title") }} />

      <Text accessibilityRole="header" style={styles.label}>
        {t("finder.experience")}
      </Text>
      <View accessibilityRole="radiogroup" style={styles.row}>
        {EXPERIENCES.map((value) => {
          const selected = experience === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={t(`level.${LEVEL_OF[value]}`)}
              accessibilityState={{ checked: selected }}
              style={[styles.option, styles.optionWide, selected && styles.optionSelected]}
              onPress={() => setExperience(value)}
            >
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>
                {t(`level.${LEVEL_OF[value]}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text accessibilityRole="header" style={styles.label}>
        {t("finder.daysQuestion")}
      </Text>
      <View accessibilityRole="radiogroup" style={styles.row}>
        {DAYS.map((value) => {
          const selected = days === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={plural("finder.days", value)}
              accessibilityState={{ checked: selected }}
              style={[styles.option, styles.optionDay, selected && styles.optionSelected]}
              onPress={() => setDays(value)}
            >
              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{value}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.result}>{result}</View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("welcome.skip")}
        style={[styles.textButton, styles.skip]}
        onPress={toWorkout}
      >
        <Text style={styles.skipText}>{t("welcome.skip")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: light.background },
  content: { paddingHorizontal: 20, paddingTop: 16 },
  label: { color: light.text, fontSize: 17, fontWeight: "700", marginTop: 16, marginBottom: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: light.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  optionWide: { flexGrow: 1, flexBasis: 96 },
  optionDay: { minWidth: MIN_TOUCH },
  optionSelected: { backgroundColor: light.primary },
  optionText: { color: light.text, fontSize: 16, fontWeight: "600" },
  optionTextSelected: { color: light.onPrimary },
  result: { marginTop: 24, minHeight: 72 },
  note: { color: light.textSecondary, fontSize: 15, lineHeight: 21 },
  error: { color: light.danger, fontSize: 15, fontWeight: "500", lineHeight: 21 },
  card: { backgroundColor: light.surface, borderRadius: 12, padding: 16, rowGap: 4 },
  pressed: { backgroundColor: light.pressed },
  meta: { color: light.textSecondary, fontSize: 13, fontWeight: "600" },
  cardTitle: { color: light.text, fontSize: 18, fontWeight: "700" },
  textButton: { minHeight: MIN_TOUCH, alignSelf: "flex-start", justifyContent: "center", paddingRight: 12 },
  textButtonText: { color: light.text, fontSize: 15, fontWeight: "600" },
  skip: { alignSelf: "center", marginTop: 16, paddingHorizontal: 16 },
  skipText: { color: light.textSecondary, fontSize: 16, fontWeight: "600" },
});
