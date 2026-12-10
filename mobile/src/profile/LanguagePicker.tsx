/**
 * Profile's Language / Dil setting: a menu row (drawn by the caller, so it
 * matches the other rows) and a small sheet with Türkçe, English and Device
 * language. A choice applies at once, in place: nothing remounts, so drafts,
 * timers and navigation state are untouched. If it cannot be saved on the
 * device the sheet stays open and says so rather than pretending it was saved.
 */

import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { languageStore, useI18n, useLanguageState, type LanguagePreference } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { light } from "../lightTheme";

const MIN_TOUCH = 44;
const OPTIONS: { value: LanguagePreference; label: MessageKey }[] = [
  { value: "tr", label: "language.turkish" },
  { value: "en", label: "language.english" },
  { value: "device", label: "language.device" },
];
const NAME: Record<"tr" | "en", MessageKey> = { tr: "language.turkish", en: "language.english" };

export function LanguageSetting({
  renderRow,
}: {
  renderRow: (row: { label: string; hint: string; onPress: () => void }) => ReactNode;
}) {
  const { t } = useI18n();
  const state = useLanguageState();
  const [open, setOpen] = useState(false);

  const current =
    state.preference === "device"
      ? `${t("language.device")} · ${t(NAME[state.language])}`
      : t(NAME[state.preference]);

  const choose = (preference: LanguagePreference) => {
    void languageStore.setPreference(preference).then((saved) => {
      // Close only when this choice is the one on the device; a failed save keeps the sheet
      // open with the notice, and a superseded one leaves the newer choice to decide.
      if (saved) setOpen(false);
    });
  };

  return (
    <>
      {renderRow({ label: t("language.title"), hint: current, onPress: () => setOpen(true) })}
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable accessible={false} style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable
            accessible={false}
            accessibilityViewIsModal
            onAccessibilityEscape={() => setOpen(false)}
            style={styles.sheet}
            onPress={() => {}}
          >
            <Text accessibilityRole="header" style={styles.title}>
              {t("language.title")}
            </Text>
            <View accessibilityRole="radiogroup">
              {OPTIONS.map((option) => {
                const checked = state.preference === option.value;
                const detail =
                  option.value === "device"
                    ? t("language.deviceDetail", { language: t(NAME[state.deviceLanguage]) })
                    : null;
                return (
                  <Pressable
                    key={option.value}
                    testID={`language-option-${option.value}`}
                    accessibilityRole="radio"
                    accessibilityLabel={detail ? `${t(option.label)}, ${detail}` : t(option.label)}
                    accessibilityState={{ checked }}
                    onPress={() => choose(option.value)}
                    style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                  >
                    <View style={styles.optionText}>
                      <Text style={styles.optionLabel}>{t(option.label)}</Text>
                      {detail ? <Text style={styles.optionDetail}>{detail}</Text> : null}
                    </View>
                    {checked ? <Ionicons name="checkmark" size={22} color={light.text} /> : null}
                  </Pressable>
                );
              })}
            </View>
            {state.saveFailed ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {t("language.saveFailed")}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("common.cancel")}
              onPress={() => setOpen(false)}
              style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
            >
              <Text style={styles.cancelText}>{t("common.cancel")}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    backgroundColor: light.background,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
  title: { color: light.text, fontSize: 20, fontWeight: "700", marginBottom: 8 },
  option: {
    minHeight: MIN_TOUCH,
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    columnGap: 12,
  },
  optionText: { flex: 1 },
  optionLabel: { color: light.text, fontSize: 16, lineHeight: 22 },
  optionDetail: { color: light.textSecondary, fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.6 },
  error: { color: light.danger, fontSize: 14, lineHeight: 20, marginTop: 8 },
  cancel: { minHeight: MIN_TOUCH, alignItems: "center", justifyContent: "center", marginTop: 12 },
  cancelText: { color: light.text, fontSize: 16, fontWeight: "600" },
});
