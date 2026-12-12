/** Small pieces shared by the three maintenance-estimate screens (IronHero light theme). */

import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { light } from "../lightTheme";

export const MIN_TOUCH = 44;

export type MaintenanceOrigin = "welcome" | "targets";

/** Where Skip (or finishing without a goal) goes: back to where the flow was opened from. */
export function leaveHref(origin: string | undefined): "/" | "/profile/nutrition-goals" {
  return origin === "targets" ? "/profile/nutrition-goals" : "/";
}

export function Choice({
  label,
  selected,
  onPress,
  wide,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  wide?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      style={[parts.option, wide && parts.optionWide, selected && parts.optionSelected]}
      onPress={onPress}
    >
      <Text style={[parts.optionText, selected && parts.optionTextSelected]}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  invalid,
  error,
  placeholder,
  editable = true,
  width,
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  invalid?: boolean;
  error?: string;
  placeholder?: string;
  editable?: boolean;
  width?: number;
}) {
  return (
    <View style={width ? { width } : parts.fieldFill}>
      <Text style={parts.fieldLabel}>{label}</Text>
      <TextInput
        style={[parts.input, invalid && parts.inputInvalid, !editable && parts.inputOff]}
        value={value}
        editable={editable}
        onChangeText={onChangeText}
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={light.textSecondary}
      />
      {invalid && error ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={parts.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={parts.heading}>
      {children}
    </Text>
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      style={({ pressed }) => [parts.primary, pressed && parts.primaryPressed, disabled && parts.disabled]}
      onPress={onPress}
    >
      <Text style={parts.primaryText}>{label}</Text>
    </Pressable>
  );
}

export function TextButton({ label, onPress, muted }: { label: string; onPress: () => void; muted?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={parts.textButton}
      onPress={onPress}
    >
      <Text style={[parts.textButtonText, muted && parts.muted]}>{label}</Text>
    </Pressable>
  );
}

export const parts = StyleSheet.create({
  root: { flex: 1, backgroundColor: light.background },
  content: { paddingHorizontal: 20, paddingTop: 16 },
  step: { color: light.textSecondary, fontSize: 13, fontWeight: "600" },
  title: { color: light.text, fontSize: 24, fontWeight: "700", marginTop: 4 },
  note: { color: light.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 6 },
  heading: { color: light.text, fontSize: 17, fontWeight: "700", marginTop: 20, marginBottom: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    minHeight: MIN_TOUCH,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: light.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  optionWide: { alignSelf: "stretch", alignItems: "flex-start", paddingHorizontal: 16 },
  optionSelected: { backgroundColor: light.primary },
  optionText: { color: light.text, fontSize: 16, fontWeight: "600" },
  optionTextSelected: { color: light.onPrimary },
  stack: { rowGap: 8 },
  fieldFill: { flexGrow: 1, flexBasis: 90 },
  fieldLabel: { color: light.textSecondary, fontSize: 13, marginBottom: 4 },
  input: {
    minHeight: MIN_TOUCH,
    backgroundColor: light.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    color: light.text,
    fontSize: 17,
  },
  inputInvalid: { borderWidth: 1, borderColor: light.danger },
  inputOff: { opacity: 0.5 },
  error: { color: light.danger, fontSize: 13, lineHeight: 18, marginTop: 4 },
  primary: {
    minHeight: 52,
    backgroundColor: light.primary,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    marginTop: 24,
  },
  primaryPressed: { backgroundColor: light.primaryPressed },
  primaryText: { color: light.onPrimary, fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.5 },
  textButton: { minHeight: MIN_TOUCH, alignSelf: "center", justifyContent: "center", paddingHorizontal: 16, marginTop: 8 },
  textButtonText: { color: light.text, fontSize: 15, fontWeight: "600" },
  muted: { color: light.textSecondary, fontSize: 16 },
  card: { backgroundColor: light.surface, borderRadius: 14, padding: 16, rowGap: 6, marginTop: 16 },
  bigNumber: { color: light.text, fontSize: 34, fontWeight: "700" },
  label: { color: light.textSecondary, fontSize: 13, fontWeight: "600" },
  info: { color: light.text, fontSize: 15, lineHeight: 21 },
});
