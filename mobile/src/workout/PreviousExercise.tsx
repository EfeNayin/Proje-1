import { useI18n } from "../i18n";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { getPreviousExerciseSession, type LoggedSet, type PreviousExerciseSession } from "../api/workouts";
import { light } from "../lightTheme";
import { formatWeight, type WeightUnit } from "../units/weight";
import { ExerciseHistory } from "./ExerciseHistory";
import { compareSessionWeights, formatRecordedWeightChange } from "./sessionComparison";

type Result = { status: "loading" } | { status: "error" } |
  { status: "ready"; session: PreviousExerciseSession | null };

/** Mounted with a workout/date/exercise key so a new reference resets the view. */
export function PreviousExercise({ workoutId, exerciseId, exerciseName, unit, currentSets }: {
  workoutId: string; exerciseId: string; exerciseName: string; unit: WeightUnit; currentSets: LoggedSet[];
}) {
  const { ui, locale } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result>({ status: "loading" });

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    getPreviousExerciseSession(workoutId, exerciseId).then(
      session => { if (active) setResult({ status: "ready", session }); },
      () => { if (active) setResult({ status: "error" }); },
    );
    return () => { active = false; };
  }, [expanded, attempt, workoutId, exerciseId]);

  const session = result.status === "ready" ? result.session : null;
  const comparisons = session ? compareSessionWeights(exerciseId, currentSets, session.sets) : [];
  return (
    <View style={styles.container}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
        onPress={() => { setResult({ status: "loading" }); setExpanded(value => !value); }}
        style={styles.toggle}>
        <Text style={styles.link}>{expanded ? ui("Hide previous session") : ui("Previous session")}</Text>
      </Pressable>
      {expanded ? (
        <View style={styles.panel}>
          {result.status === "loading" ? <ActivityIndicator color={light.textSecondary} /> : null}
          {result.status === "error" ? (
            <View>
              <Text style={styles.detail}>{ui("Could not load previous sets.")}</Text>
              <Pressable accessibilityRole="button" style={styles.button}
                onPress={() => { setResult({ status: "loading" }); setAttempt(value => value + 1); }}>
                <Text style={styles.link}>{ui("Try again")}</Text>
              </Pressable>
            </View>
          ) : null}
          {result.status === "ready" ? (
            <ExerciseHistory key={`${workoutId}:${exerciseId}`} workoutId={workoutId}
              exerciseId={exerciseId} exerciseName={exerciseName} unit={unit} />
          ) : null}
          {result.status === "ready" && !session ? (
            <Text style={styles.detail}>{ui("No earlier closed session with working sets for this exercise.")}</Text>
          ) : null}
          {session ? (
            <View style={styles.content}>
              <Text style={styles.title}>{session.title || ui("Workout")}</Text>
              <Text style={styles.detail}>{new Date(session.performed_at).toLocaleString(locale)}</Text>
              {session.finished_automatically !== false ? (
                <Text style={styles.detail}>{session.finished_automatically === true
                  ? ui("Automatically closed session") : ui("Session closure method not recorded")}</Text>
              ) : null}
              <Text style={styles.detail}>{ui("Previous working sets. Warm-ups and zero-rep entries excluded.")}</Text>
              {session.sets.map(set => (
                <Text key={set.id} style={styles.detail}>
                  {set.set_number}. {formatWeight(Number(set.weight_kg), unit)} × {set.reps}
                  {set.rir === null ? ui(" · RIR not recorded") : ` · RIR ${set.rir}`}
                </Text>
              ))}
              <Text style={styles.detail}>{ui("Reference only: reps and effort may differ from this session.")}</Text>
              <Text style={styles.title}>{ui("Recorded weight comparison")}</Text>
              <Text style={styles.detail}>{ui("Same reps and recorded RIR. Maximum recorded weight in each group; set counts may differ.")}</Text>
              {comparisons.length === 0 ? (
                <Text style={styles.detail}>{ui("No matching working sets yet. Both sessions need sets with the same reps and recorded RIR.")}</Text>
              ) : comparisons.map(row => (
                <View key={`${row.reps}:${row.rir}`} style={styles.content}>
                  <Text style={styles.title}>{row.reps} {ui("reps · RIR")} {row.rir}</Text>
                  <Text style={styles.detail}>{ui("Previous:")} {formatWeight(row.previousWeightKg, unit)} ({row.previousSetCount} {row.previousSetCount === 1 ? "set" : ui("sets")})
                  </Text>
                  <Text style={styles.detail}>{ui("This session:")} {formatWeight(row.currentWeightKg, unit)} ({row.currentSetCount} {row.currentSetCount === 1 ? "set" : ui("sets")})
                  </Text>
                  <Text style={styles.detail}>{formatRecordedWeightChange(row.deltaKg, unit)}</Text>
                </View>
              ))}
              <Text style={styles.detail}>{ui("Missing RIR is excluded. Body weight is not added to recorded loads. This comparison alone does not establish strength progress.")}</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: 4 },
  button: { paddingVertical: 8, minHeight: 44, justifyContent: "center" },
  // The control that opens the summary: a grey pill so it reads as a button.
  toggle: {
    alignSelf: "flex-start",
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 14,
    marginVertical: 4,
    borderRadius: 20,
    backgroundColor: light.background,
  },
  link: { color: light.text, fontSize: 15, fontWeight: "600" },
  panel: { gap: 4, backgroundColor: light.background, borderRadius: 10, padding: 12, marginBottom: 4 },
  content: { gap: 4 },
  title: { color: light.text, fontSize: 14, fontWeight: "600" },
  detail: { color: light.textSecondary, fontSize: 13, lineHeight: 18 },
});
