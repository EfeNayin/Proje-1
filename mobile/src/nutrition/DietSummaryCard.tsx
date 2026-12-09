/**
 * The single white calorie/macro summary used by Diet and History > Diet.
 *
 * Without consumption data (`totals` null) it is a plain card of daily TARGETS: nothing is
 * left or eaten, so nothing can be toggled. With consumption data the WHOLE card is one
 * button: a single press anywhere on it (or one VoiceOver / keyboard activation) flips
 * calories, protein, carbs and fat together between Left and Eaten. There is exactly one
 * Pressable and no nested one, so one touch can only ever produce one change.
 *
 * The daily target never changes meaning: it is always shown as the target, and Left is that
 * target minus what was eaten (src/nutrition/dietJournal.ts). Which mode is showing is the
 * caller's state; it is not stored anywhere.
 */

import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { light, lightMacro } from "../lightTheme";
import type { DietGoals } from "./dietGoals";
import {
  formatAmount,
  summaryValue,
  type NutrientKey,
  type Nutrients,
  type SummaryMode,
} from "./dietJournal";

// From this system text scale up, three macro columns no longer fit side by side.
const STACK_MACROS_FROM_SCALE = 1.5;

const MACROS: readonly { key: Exclude<NutrientKey, "calories">; label: string; color: string }[] = [
  { key: "protein", label: "Protein", color: lightMacro.protein },
  { key: "carbs", label: "Carbs", color: lightMacro.carbs },
  { key: "fat", label: "Fat", color: lightMacro.fat },
];

const MODE_LABEL: Record<SummaryMode, string> = { left: "Left", eaten: "Eaten" };

function spokenAmount(value: number | null, unit: string): string {
  if (value === null) return "not set";
  const rounded = Math.round(value);
  return `${rounded < 0 ? "minus " : ""}${Math.abs(rounded)} ${unit}`;
}

export function DietSummaryCard({
  targets,
  totals,
  mode,
  onToggle,
  pending = null,
}: {
  targets: DietGoals | null;
  /** The day's consumption, or null when there is none to show (a targets-only card). */
  totals: Nutrients | null;
  mode: SummaryMode;
  onToggle: () => void;
  /** Why the targets are not on screen yet ("loading" / "unavailable"), spoken instead of a value. */
  pending?: string | null;
}) {
  const { fontScale } = useWindowDimensions();
  const stack = fontScale >= STACK_MACROS_FROM_SCALE;
  const interactive = totals !== null;

  const valueOf = (key: NutrientKey): number | null =>
    totals === null ? (targets?.[key] ?? null) : summaryValue(mode, key, targets, totals);
  // Left / Eaten only exists with consumption data; "Daily target" is stated once, top right.
  const caption = interactive ? MODE_LABEL[mode] : null;
  const calories = valueOf("calories");
  const targetCalories = targets?.calories ?? null;
  const progress =
    totals !== null && targetCalories !== null && targetCalories > 0
      ? Math.min(1, Math.max(0, totals.calories / targetCalories))
      : null;

  const body = (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>Calories</Text>
        <View style={styles.targetBlock}>
          <Text style={styles.caption}>Daily target</Text>
          {interactive ? (
            <Text style={styles.targetValue}>
              {targetCalories === null ? "Not set" : `${formatAmount(targetCalories)} kcal`}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.bigRow}>
        <Text style={[styles.big, calories === null && styles.missing]}>{formatAmount(calories)}</Text>
        {calories !== null ? <Text style={styles.unit}>kcal</Text> : null}
        {caption !== null ? <Text style={styles.caption}>{caption}</Text> : null}
      </View>
      {progress !== null ? (
        <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      ) : null}
      <View style={[styles.macros, stack && styles.macrosStacked]}>
        {MACROS.map(({ key, label, color }) => {
          const value = valueOf(key);
          return (
            <View key={key} style={[styles.macro, stack && styles.macroStacked]}>
              <View style={styles.macroHead}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={styles.macroLabel}>{label}</Text>
              </View>
              <Text style={[styles.macroValue, value === null && styles.missing]}>
                {formatAmount(value)}
                {value !== null ? <Text style={styles.macroUnit}> g</Text> : null}
              </Text>
              {caption !== null ? <Text style={styles.caption}>{caption}</Text> : null}
            </View>
          );
        })}
      </View>
    </>
  );

  if (!interactive) {
    const spoken = (key: NutrientKey, unit: string) => pending ?? spokenAmount(valueOf(key), unit);
    return (
      <View
        accessible
        accessibilityLabel={`Calories. Daily target: ${spoken("calories", "kilocalories")}. Protein ${spoken("protein", "grams")}. Carbs ${spoken("carbs", "grams")}. Fat ${spoken("fat", "grams")}.`}
        style={styles.card}
      >
        {body}
      </View>
    );
  }

  const word = MODE_LABEL[mode].toLowerCase();
  const next = mode === "left" ? "eaten" : "left";
  const target = pending ?? spokenAmount(targetCalories, "kilocalories");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Calories ${word}: ${spokenAmount(valueOf("calories"), "kilocalories")}. Protein ${word}: ${spokenAmount(valueOf("protein"), "grams")}. Carbs ${word}: ${spokenAmount(valueOf("carbs"), "grams")}. Fat ${word}: ${spokenAmount(valueOf("fat"), "grams")}. Daily target: ${target}.`}
      accessibilityHint={`Switches calories, protein, carbs and fat to ${next}`}
      onPress={onToggle}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: light.surface, borderRadius: 28, padding: 20, rowGap: 8 },
  cardPressed: { backgroundColor: light.pressed },
  header: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: 12, rowGap: 2 },
  targetBlock: { marginLeft: "auto", alignItems: "flex-end", flexShrink: 1 },
  targetValue: { color: light.text, fontSize: 14, fontWeight: "600", textAlign: "right" },
  title: { color: light.text, fontSize: 20, fontWeight: "700" },
  bigRow: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 6 },
  big: { color: light.text, fontSize: 40, fontWeight: "700" },
  unit: { color: light.textSecondary, fontSize: 16, fontWeight: "600" },
  caption: { color: light.textSecondary, fontSize: 13, fontWeight: "500" },
  missing: { color: light.textSecondary },
  track: { height: 8, borderRadius: 4, backgroundColor: light.separator, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: light.primary },
  macros: { flexDirection: "row", columnGap: 12, marginTop: 4 },
  macrosStacked: { flexDirection: "column", rowGap: 10 },
  macro: { flex: 1, rowGap: 2 },
  macroStacked: { flex: 0 },
  macroHead: { flexDirection: "row", alignItems: "center", columnGap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  macroLabel: { color: light.textSecondary, fontSize: 13, fontWeight: "500", flexShrink: 1 },
  macroValue: { color: light.text, fontSize: 22, fontWeight: "700" },
  macroUnit: { color: light.textSecondary, fontSize: 14, fontWeight: "600" },
});
