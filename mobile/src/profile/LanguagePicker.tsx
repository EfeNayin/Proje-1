import { Pressable, StyleSheet, Text, View } from "react-native";

import { languageStore, useI18n, useLanguageState } from "../i18n";
import { light } from "../lightTheme";

export function LanguageSetting() {
  const { t, language } = useI18n();
  const { saveFailed } = useLanguageState();

  return (
    <View style={styles.row}>
      <Text style={styles.label}>{t("language.title")}</Text>
      <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={t("language.title")}>
        {(["tr", "en"] as const).map(value => {
          const selected = language === value;
          const label = t(value === "tr" ? "language.turkish" : "language.english");
          return (
            <Pressable key={value} testID={`language-option-${value}`} accessibilityRole="radio"
              accessibilityLabel={label} accessibilityState={{ checked: selected }}
              style={[styles.option, selected && styles.selected]}
              onPress={() => void languageStore.setPreference(value)}>
              <Text style={[styles.text, selected && styles.activeText]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {saveFailed && <Text accessibilityRole="alert" style={styles.error}>{t("language.saveFailed")}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, paddingVertical: 10 },
  label: { fontSize: 16, color: light.text },
  options: { flexDirection: "row", padding: 3, borderRadius: 14, backgroundColor: light.background },
  option: { minWidth: 82, minHeight: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 10, borderRadius: 11 },
  selected: { backgroundColor: light.primary },
  text: { fontWeight: "600", color: light.text, fontSize: 15 },
  activeText: { color: light.onPrimary },
  error: { color: light.danger, fontSize: 14, flexBasis: "100%" },
});
