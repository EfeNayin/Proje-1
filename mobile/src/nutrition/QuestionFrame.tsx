import { Ionicons } from "@expo/vector-icons";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, type ComponentProps, type ReactNode } from "react";
import {
  BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useI18n } from "../i18n";
import { light } from "../lightTheme";
import { PrimaryButton } from "./MaintenanceParts";

interface FrameProps {
  section: string;
  title: string;
  progress: number;
  back: () => void;
  skip: () => void;
  next: () => void;
  disabled: boolean;
  children: ReactNode;
}

export function QuestionFrame({ section, title, progress, back, skip, next, disabled, children }: FrameProps) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { back(); return true; });
    return () => sub.remove();
  }, [back]));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.page}>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <View style={{ paddingTop: insets.top, flex: 1, paddingBottom: Math.max(12, insets.bottom) }}>
        <View style={s.header}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("maintenance.previous")}
            style={s.back} onPress={back}>
            <Ionicons name="chevron-back" size={25} color={light.text} />
          </Pressable>
          <Text style={s.section}>{section}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t("maintenance.skip")}
            style={s.skip} onPress={skip}>
            <Text style={s.skipText}>{t("maintenance.skip")}</Text>
          </Pressable>
        </View>
        <View style={s.track} accessibilityRole="progressbar" accessibilityLabel={section}
          accessibilityValue={{ min: 0, now: Math.round(progress * 100), max: 100 }}>
          <View style={[s.fill, { width: `${progress * 100}%` }]} />
        </View>
        <ScrollView key={title} style={{ flex: 1 }} contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={s.title}>{title}</Text>
          {children}
        </ScrollView>
        <PrimaryButton label={t("maintenance.continue")} disabled={disabled} onPress={next} />
      </View>
    </KeyboardAvoidingView>
  );
}

interface AnswerProps {
  label: string;
  hint?: string;
  icon: ComponentProps<typeof Ionicons>["name"];
  selected: boolean;
  onPress: () => void;
}

export function Answer({ label, hint, icon, selected, onPress }: AnswerProps) {
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ checked: selected }} onPress={onPress}
      style={({ pressed }) => [s.choice, selected && s.active, pressed && { backgroundColor: light.pressed }]}>
      <Ionicons name={icon} size={27} color={light.text} />
      <View style={{ flex: 1 }}>
        <Text style={s.label}>{label}</Text>
        {hint ? <Text style={s.hint}>{hint}</Text> : null}
      </View>
      <View style={[s.circle, selected && s.active]}>{selected && <View style={s.dot} />}</View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: light.background, paddingHorizontal: 18 },
  header: { minHeight: 54, flexDirection: "row", alignItems: "center" },
  back: { flex: 1, minWidth: 44, minHeight: 44, justifyContent: "center", alignItems: "flex-start" },
  skip: { flex: 1, minHeight: 44, justifyContent: "center", alignItems: "flex-end" },
  skipText: { color: light.textSecondary, fontSize: 13, fontWeight: "500", textAlign: "right" },
  section: { maxWidth: "45%", color: light.text, fontWeight: "600", fontSize: 17, textAlign: "center" },
  track: { height: 4, backgroundColor: "#DDDDE2", borderRadius: 4, overflow: "hidden" },
  fill: { height: 4, backgroundColor: light.primary },
  content: { flexGrow: 1, paddingTop: 29, paddingBottom: 18 },
  title: { fontSize: 28, color: light.text, fontWeight: "700", letterSpacing: -0.65, marginBottom: 26 },
  choice: { minHeight: 86, marginBottom: 13, borderRadius: 17, borderWidth: 2, borderColor: light.separator,
    backgroundColor: light.surface, paddingHorizontal: 18, paddingVertical: 16,
    flexDirection: "row", alignItems: "center", gap: 15 },
  active: { borderColor: light.primary },
  label: { color: light.primary, fontSize: 18, fontWeight: "600" },
  hint: { color: light.textSecondary, fontSize: 14, marginTop: 5 },
  circle: { height: 23, width: 23, borderRadius: 12, borderWidth: 2, borderColor: "#9B9BA2",
    alignItems: "center", justifyContent: "center" },
  dot: { height: 13, width: 13, borderRadius: 7, backgroundColor: light.text },
});
