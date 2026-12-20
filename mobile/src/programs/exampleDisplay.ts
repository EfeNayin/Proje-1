/**
 * Wording for the example-program cards and preview, kept out of the components so it
 * can be tested and read in one place. Only formatting lives here; the content itself
 * (days, targets, sources) comes from the server.
 */

import type { Translator } from "../i18n/core";
import type { ExampleDay, ExampleExercise, ExampleSummary } from "../api/examplePrograms";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "3 sessions per week" */
export function frequencyLabel(example: Pick<ExampleSummary, "sessions_per_week">): string {
  return `${plural(example.sessions_per_week, "session", "sessions")} per week`;
}

/** The card's second line: level and weekly frequency are always both visible. */
export function cardMeta(example: ExampleSummary, i18n?: Translator): string {
  if (i18n?.language === "tr") return i18n.ui("{0} · {1} sessions per week", i18n.ui(example.level), example.sessions_per_week);
  return `${example.level} · ${frequencyLabel(example)}`;
}

/**
 * A card's program name for display only. A narrow card has to wrap "Push/Pull/Legs", and with no
 * space in it a text engine may break inside a word ("Push/Pull/Leg" + "s"). A zero-width space
 * after each slash offers a break there instead; it is invisible and changes nothing when the name
 * fits. The accessibility label and the data keep the plain name.
 */
export function cardTitle(example: Pick<ExampleSummary, "name">): string {
  return example.name.replace(/\//g, "/​");
}

/** What a screen reader hears for a card: the same two things the card shows, name and level. */
export function cardAccessibilityLabel(example: Pick<ExampleSummary, "name" | "level">): string {
  return `${example.name}, ${example.level}`;
}

/** "3 × 6–10" (a fixed count when min equals max). */
export function repsLabel(exercise: Pick<ExampleExercise, "target_reps_min" | "target_reps_max">): string {
  const { target_reps_min: min, target_reps_max: max } = exercise;
  return min === max ? `${min}` : `${min}–${max}`;
}

/** "3 sets × 6–10 reps · RIR 2" */
export function targetLabel(exercise: ExampleExercise, i18n?: Translator): string {
  if (i18n?.language === "tr") return i18n.ui("{0} sets × {1} reps · RIR {2}", exercise.target_sets, repsLabel(exercise), exercise.target_rir);
  const sets = plural(exercise.target_sets, "set", "sets");
  return `${sets} × ${repsLabel(exercise)} reps · RIR ${exercise.target_rir}`;
}

export function targetAccessibilityLabel(exercise: ExampleExercise, i18n?: Translator): string {
  if (i18n?.language === "tr") return i18n.ui("{0}, {1} sets, {2} reps, reps in reserve {3}", exercise.exercise_name, exercise.target_sets, repsLabel(exercise), exercise.target_rir);
  const sets = plural(exercise.target_sets, "set", "sets");
  return (
    `${exercise.exercise_name}, ${sets}, ${repsLabel(exercise)} reps, ` +
    `reps in reserve ${exercise.target_rir}`
  );
}

/** "7 exercises · 21 sets" for a day header. */
export function dayTotals(day: ExampleDay, i18n?: Translator): string {
  const sets = day.exercises.reduce((sum, exercise) => sum + exercise.target_sets, 0);
  if (i18n?.language === "tr") return i18n.ui("{0} exercises · {1} sets", day.exercises.length, sets);
  return `${plural(day.exercises.length, "exercise", "exercises")} · ${plural(sets, "set", "sets")}`;
}

/** The approximate weekly total, always worded as approximate. */
export function weeklySetsLabel(example: Pick<ExampleSummary, "weekly_working_sets">, i18n?: Translator): string {
  if (i18n?.language === "tr") return i18n.ui("About {0} working sets per week", example.weekly_working_sets);
  return `About ${example.weekly_working_sets} working sets per week`;
}

/** Only PubMed record links are opened from the app, whatever the server sends. */
export function isSourceUrl(url: string): boolean {
  return /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/?$/.test(url);
}
