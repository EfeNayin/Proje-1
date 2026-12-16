/**
 * Profile's Language / Dil sheet (Türkçe, English). If a choice
 * cannot be saved, the sheet stays open and says so.
 */

import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { languageStore, useI18n, useLanguageState, type Language } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { light } from "../lightTheme";

const MIN_TOUCH = 44;
const OPTIONS = ["tr", "en"] as const;
const NAME: Record<Language, MessageKey> = { tr: "language.turkish", en: "language.english" };

export function LanguageSetting({
  renderRow,
}: {
  renderRow: (row: { label: string; hint: string; onPress: () => void }) => ReactNode;
}) {
  const { t } = useI18n();
  const state = useLanguageState();
  const [open, setOpen] = useState(false);

  const current = t(NAME[state.language]);

  const choose = (preference: Language) => {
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
                const checked = state.language === option;
                return (
                  <Pressable
                    key={option}
                    testID={`language-option-${option}`}
                    accessibilityRole="radio"
                    accessibilityLabel={t(NAME[option])}
                    accessibilityState={{ checked }}
                    onPress={() => choose(option)}
                    style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                  >
                    <Text style={styles.optionLabel}>{t(NAME[option])}</Text>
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
  optionLabel: { flex: 1, color: light.text, fontSize: 16, lineHeight: 22 },
  pressed: { opacity: 0.6 },
  error: { color: light.danger, fontSize: 14, lineHeight: 20, marginTop: 8 },
  cancel: { minHeight: MIN_TOUCH, alignItems: "center", justifyContent: "center", marginTop: 12 },
  cancelText: { color: light.text, fontSize: 16, fontWeight: "600" },
});
