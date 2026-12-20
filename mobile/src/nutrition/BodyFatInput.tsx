import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useI18n } from "../i18n";
import { light } from "../lightTheme";

// Visual shortcuts, not a measurement. Show the exact value that would be saved,
// allow any valid percentage and never infer a percentage from a blank answer.
const options = [
  { percent: "8", image: require("../../assets/composition/torso-0.png") },
  { percent: "12", image: require("../../assets/composition/torso-1.png") },
  { percent: "16", image: require("../../assets/composition/torso-2.png") },
  { percent: "20", image: require("../../assets/composition/torso-3.png") },
  { percent: "24", image: require("../../assets/composition/torso-4.png") },
  { percent: "28", image: require("../../assets/composition/torso-5.png") },
  { percent: "32", image: require("../../assets/composition/torso-6.png") },
  { percent: "36", image: require("../../assets/composition/torso-7.png") },
  { percent: "40", image: require("../../assets/composition/torso-8.png") },
];

export function BodyFatInput({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const { t } = useI18n();
  return (
    <View>
      <Text style={{ color: light.textSecondary, fontSize: 15, marginBottom: 14 }}>
        {t("maintenance.fatHint")}
      </Text>
      <View style={s.grid} accessibilityRole="radiogroup">
        {options.map(({ percent, image }) => {
          const selected = percent === value;
          return (
            <Pressable key={percent} accessibilityRole="radio" accessibilityLabel={percent + "%"}
              accessibilityState={{ checked: selected }} style={[s.tile, selected && s.active]}
              onPress={() => onChange(selected ? "" : percent)}>
              <Image source={image} resizeMode="contain" style={s.image} accessible={false} />
              <Text style={s.percent}>{percent}%</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={s.controls}>
        <TextInput style={s.input} placeholder={t("maintenance.fatExact")} accessibilityLabel={t("maintenance.fatExact")}
          placeholderTextColor={light.textSecondary} value={value} onChangeText={onChange}
          selectTextOnFocus keyboardType="decimal-pad" />
        <Pressable accessibilityRole="button" accessibilityLabel={t("maintenance.bodyFatUnknown")}
          onPress={() => onChange("")} style={s.unknown}>
          <Text style={s.percent}>{t("maintenance.bodyFatUnknown")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 11 },
  tile: { width: "31%", borderRadius: 16, backgroundColor: light.surface, borderWidth: 2,
    borderColor: light.separator, alignItems: "center", paddingVertical: 8 },
  active: { borderColor: light.text },
  image: { width: "85%", aspectRatio: 1.25, height: undefined, maxHeight: 85 },
  percent: { fontSize: 15, color: light.text, fontWeight: "600" },
  controls: { flexDirection: "row", alignItems: "center", marginTop: 16, gap: 8 },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 12, borderRadius: 12, backgroundColor: light.surface,
    color: light.text, fontSize: 16 },
  unknown: { minHeight: 48, justifyContent: "center", paddingHorizontal: 10 },
});
