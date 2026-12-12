/**
 * The optional first-entry step, opened once by the auth redirect right after an account
 * is created (see src/auth/newAccountSignal.ts, consumed here as the screen opens).
 *
 * Three ways in and a visible skip; nothing is created or saved here. Program opens the
 * program finder. Log a workout and Skip return to the Workout tab as it normally opens
 * (no workout is started). Nutrition opens the optional maintenance-calorie estimate (two
 * skippable steps, nothing saved unless confirmed); back returns here. The Workout tab sits
 * underneath (the stack's anchor), so the back arrow and swipe also leave to it.
 */

import { Stack, useRouter } from "expo-router";
import { useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../../src/auth/AuthContext";
import { newAccountSignal } from "../../src/auth/newAccountSignal";
import { useI18n } from "../../src/i18n";
import { light } from "../../src/lightTheme";

const MIN_TOUCH = 44;

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const { user } = useAuth();
  const userId = user?.id;

  // Shown once: a later redirect for this account goes straight to the Workout tab.
  useEffect(() => {
    newAccountSignal.take(userId);
  }, [userId]);

  const toWorkout = () => router.dismissTo("/");

  const choices = [
    { key: "program", label: t("welcome.findProgram"), onPress: () => router.push("/program-finder") },
    { key: "workout", label: t("welcome.logWorkout"), onPress: toWorkout },
    { key: "nutrition", label: t("welcome.nutrition"), onPress: () => router.push({ pathname: "/maintenance-body", params: { origin: "welcome" } }) },
  ];

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
    >
      <Stack.Screen options={{ title: t("welcome.screenTitle") }} />
      <Text accessibilityRole="header" style={styles.title}>
        {t("welcome.title")}
      </Text>
      {choices.map((choice) => (
        <Pressable
          key={choice.key}
          accessibilityRole="button"
          accessibilityLabel={choice.label}
          style={({ pressed }) => [styles.choice, pressed && styles.choicePressed]}
          onPress={choice.onPress}
        >
          <Text style={styles.choiceText}>{choice.label}</Text>
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("welcome.skip")}
        style={styles.skip}
        onPress={toWorkout}
      >
        <Text style={styles.skipText}>{t("welcome.skip")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: light.background },
  content: { paddingHorizontal: 20, paddingTop: 24, rowGap: 12 },
  title: { color: light.text, fontSize: 26, fontWeight: "700", marginBottom: 8 },
  choice: {
    minHeight: 56,
    justifyContent: "center",
    backgroundColor: light.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  choicePressed: { backgroundColor: light.pressed },
  choiceText: { color: light.text, fontSize: 17, fontWeight: "600" },
  skip: { minHeight: MIN_TOUCH, alignSelf: "center", justifyContent: "center", paddingHorizontal: 16, marginTop: 4 },
  skipText: { color: light.textSecondary, fontSize: 16, fontWeight: "600" },
});
