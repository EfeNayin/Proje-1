/**
 * How the exercise detail screen words an exercise and its muscles.
 *
 * Two independent facts about each muscle come from the catalogue (see CLAUDE.md,
 * "Hipertrofi modeli"):
 *  - role: primary or secondary. Only primary muscles count towards the weekly
 *    set totals; the screen says so rather than leaving it implied.
 *  - effectiveness (1-5): an editorial judgement of how good the movement is for
 *    THAT muscle. It is not a measurement, so it is worded as a rating and never
 *    as a percentage.
 */

import { EN, type Translator } from "../i18n/core";
import type { ExerciseDetail, MuscleInvolvement } from "../api/exercises";
import { formatMuscleName } from "../volume/volumePresentation";

export type MuscleLine = {
  /** Readable muscle name, e.g. "Front Delts". */
  name: string;
  effectiveness: number;
  /** "Effectiveness 4 of 5". */
  effectivenessLabel: string;
  accessibilityLabel: string;
};

export type ExerciseView = {
  title: string;
  /** "Barbell · Compound", skipping the parts that are unknown. */
  summary: string;
  primary: MuscleLine[];
  secondary: MuscleLine[];
};

function line(muscle: MuscleInvolvement, i18n: Translator): MuscleLine {
  const name = i18n.language === "tr" ? i18n.muscle(muscle.name) : formatMuscleName(muscle.name);
  const effectivenessLabel = i18n.ui("Effectiveness {0} of 5", muscle.effectiveness);
  return {
    name,
    effectiveness: muscle.effectiveness,
    effectivenessLabel,
    accessibilityLabel: `${name}, ${effectivenessLabel}`,
  };
}

/** Best-fit first, then by name so the order is stable between visits. */
function ordered(muscles: MuscleInvolvement[], i18n: Translator): MuscleLine[] {
  return muscles
    .slice()
    .sort((a, b) => b.effectiveness - a.effectiveness || a.name.localeCompare(b.name))
    .map(muscle => line(muscle, i18n));
}

export function describeExercise(exercise: ExerciseDetail, i18n: Translator = EN): ExerciseView {
  return {
    title: exercise.name,
    summary: [exercise.equipment ? i18n.equipment(exercise.equipment) : null, i18n.ui(exercise.is_compound ? "Compound" : "Isolation")]
      .filter((part): part is string => Boolean(part))
      .join(" · "),
    primary: ordered(exercise.muscles.filter((muscle) => muscle.role === "primary"), i18n),
    secondary: ordered(exercise.muscles.filter((muscle) => muscle.role === "secondary"), i18n),
  };
}
