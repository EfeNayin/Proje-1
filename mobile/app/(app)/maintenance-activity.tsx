import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../src/auth/AuthContext";
import { useI18n } from "../../src/i18n";
import { Choice, leaveHref, parts } from "../../src/nutrition/MaintenanceParts";
import { Answer, QuestionFrame } from "../../src/nutrition/QuestionFrame";
import {
  MAX_SESSIONS_PER_WEEK,
  MOVEMENTS,
  SESSION_MINUTE_OPTIONS,
  maintenanceDraft,
} from "../../src/nutrition/maintenance";
import type { Draft } from "../../src/nutrition/maintenance";
import { EXPERIENCES } from "../../src/programs/recommendation";

const SESSION_COUNTS = Array.from({ length: MAX_SESSIONS_PER_WEEK + 1 }, (_, i) => i);
const LEVEL_KEY = { beginner: "level.Beginner", intermediate: "level.Intermediate", advanced: "level.Advanced" } as const;

export default function MaintenanceActivityScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { user } = useAuth();
  const { origin } = useLocalSearchParams<{ origin?: string }>();
  const userId = user?.id;
  const [draft, setDraft] = useState<Draft>(() => maintenanceDraft.get(userId));

  const change = (patch: Partial<Draft>) => {
    // A changed answer drops an older manual correction: the suggestion is recomputed.
    const withReset = "movement" in patch || "sessions" in patch || "minutes" in patch
      ? { ...patch, activityOverride: null }
      : patch;
    maintenanceDraft.update(userId, withReset);
    setDraft((current) => ({ ...current, ...withReset }));
  };

  const [index, setIndex] = useState(0);
  const questions = [
    "movementQuestion", "sessionsQuestion",
    ...(draft.sessions === 0 ? [] : ["minutesQuestion" as const]), "experienceQuestion",
  ] as const;
  const question = questions[index];
  const disabled = {
    movementQuestion: !draft.movement, sessionsQuestion: draft.sessions === null,
    minutesQuestion: draft.minutes === null, experienceQuestion: false,
  }[question];
  const bodyCount = draft.sex === "female" ? 6 : 5;
  const next = () => {
    if (disabled) return;
    if (index + 1 < questions.length) setIndex(index + 1);
    else router.push({ pathname: "/maintenance-result", params: { origin } });
  };

  return (
    <QuestionFrame section={t("maintenance.activityTitle")} title={t(`maintenance.${question}`)}
      progress={(bodyCount + index + 1) / (bodyCount + questions.length)}
      back={() => index === 0 ? router.back() : setIndex(index - 1)}
      skip={() => router.dismissTo(leaveHref(origin))} next={next} disabled={disabled}>
      {question === "experienceQuestion" && (
        <Text style={parts.info}>{t("maintenance.experienceWhy")}</Text>
      )}
      <View accessibilityRole="radiogroup">
        {question === "movementQuestion" && MOVEMENTS.map((value, i) => (
          <Answer key={value} icon={movementIcons[i]} label={t(`maintenance.movement.${value}`)}
            selected={draft.movement === value} onPress={() => change({ movement: value })} />
        ))}
        {question === "sessionsQuestion" && (
          <View style={styles.grid}>
            {SESSION_COUNTS.map(value => (
              <View key={value} style={styles.cell}>
                <Choice wide label={String(value)} selected={draft.sessions === value}
                  onPress={() => change({ sessions: value, ...(value === 0 ? { minutes: null } : {}) })} />
              </View>
            ))}
          </View>
        )}
        {question === "minutesQuestion" && SESSION_MINUTE_OPTIONS.map(value => (
          <Answer key={value} icon="time-outline" label={t("maintenance.duration", { count: value })}
            selected={draft.minutes === value} onPress={() => change({ minutes: value })} />
        ))}
        {question === "experienceQuestion" && (
          <>
            <Answer icon="ellipse-outline" label={t("maintenance.noLifting")}
              selected={!!draft.noLifting} onPress={() => change({ noLifting: !draft.noLifting, experience: null })} />
            {EXPERIENCES.map((value, i) => (
              <Answer key={value} label={t(LEVEL_KEY[value])} hint={t(`maintenance.${value}Hint`)}
                icon={experienceIcons[i]} selected={draft.experience === value}
                onPress={() => change({ noLifting: false, experience: draft.experience === value ? null : value })} />
            ))}
          </>
        )}
      </View>
    </QuestionFrame>
  );
}

const movementIcons = ["desktop-outline", "walk-outline", "footsteps-outline", "hammer-outline"] as const;
const experienceIcons = ["barbell-outline", "stats-chart-outline", "trophy-outline"] as const;
const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  cell: { width: "48%" },
});
