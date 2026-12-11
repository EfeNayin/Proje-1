/**
 * Picks at most one example program for the program-finder step (app/(app)/program-finder.tsx).
 *
 * A plan is eligible only when it is not above the lifter's experience and does not ask for
 * more sessions a week than the days they said they can train: a schedule beyond their
 * choice is never offered. Among eligible plans the closest experience wins, then the closest
 * weekly days; anything still tied keeps the catalogue's own order. No plan fits → null.
 */

import type { ExampleLevel, ExampleSummary } from "../api/examplePrograms";

export type Experience = "beginner" | "intermediate" | "advanced";

export const EXPERIENCES: readonly Experience[] = ["beginner", "intermediate", "advanced"];
export const MIN_DAYS = 1;
export const MAX_DAYS = 7;

const EXPERIENCE_RANK: Record<Experience, number> = { beginner: 0, intermediate: 1, advanced: 2 };
const LEVEL_RANK: Record<ExampleLevel, number> = { Beginner: 0, Intermediate: 1, Advanced: 2 };

export function recommendExample<T extends Pick<ExampleSummary, "level" | "sessions_per_week">>(
  examples: readonly T[],
  experience: Experience,
  daysPerWeek: number,
): T | null {
  const rank = EXPERIENCE_RANK[experience];
  let best: { example: T; levelGap: number; dayGap: number } | null = null;
  for (const example of examples) {
    const level = LEVEL_RANK[example.level];
    // An unknown level from a newer server is skipped rather than guessed.
    if (level === undefined || level > rank || example.sessions_per_week > daysPerWeek) continue;
    const levelGap = rank - level;
    const dayGap = daysPerWeek - example.sessions_per_week;
    // Strictly better only, so the first in catalogue order wins a tie.
    if (!best || levelGap < best.levelGap || (levelGap === best.levelGap && dayGap < best.dayGap)) {
      best = { example, levelGap, dayGap };
    }
  }
  return best?.example ?? null;
}
