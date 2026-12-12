/**
 * Maintenance estimate, step 2 of 2: everyday movement, current training and (optional)
 * lifting experience. Experience only informs the program finder; it is not part of the
 * estimate and the desired future training days are asked there, not here.
 */

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../../src/auth/AuthContext";
import { useI18n } from "../../src/i18n";
import {
  Choice,
  Heading,
  PrimaryButton,
  TextButton,
  leaveHref,
  parts,
} from "../../src/nutrition/MaintenanceParts";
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
  const insets = useSafeAreaInsets();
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

  return (
    <ScrollView
      style={parts.root}
      contentContainerStyle={[parts.content, { paddingBottom: insets.bottom + 24 }]}
    >
      <Stack.Screen options={{ title: t("maintenance.screenTitle") }} />
      <Text style={parts.step}>{t("maintenance.stepActivity")}</Text>
      <Text accessibilityRole="header" style={parts.title}>
        {t("maintenance.activityTitle")}
      </Text>

      <Heading>{t("maintenance.movementQuestion")}</Heading>
      <View accessibilityRole="radiogroup" style={parts.stack}>
        {MOVEMENTS.map((value) => (
          <Choice
            key={value}
            wide
            label={t(`maintenance.movement.${value}`)}
            selected={draft.movement === value}
            onPress={() => change({ movement: value })}
          />
        ))}
      </View>

      <Heading>{t("maintenance.sessionsQuestion")}</Heading>
      <View accessibilityRole="radiogroup" style={parts.row}>
        {SESSION_COUNTS.map((value) => (
          <Choice
            key={value}
            label={String(value)}
            selected={draft.sessions === value}
            onPress={() => change({ sessions: value, ...(value === 0 ? { minutes: null } : {}) })}
          />
        ))}
      </View>

      {draft.sessions !== null && draft.sessions > 0 ? (
        <>
          <Heading>{t("maintenance.minutesQuestion")}</Heading>
          <View accessibilityRole="radiogroup" style={parts.row}>
            {SESSION_MINUTE_OPTIONS.map((value) => (
              <Choice
                key={value}
                label={String(value)}
                selected={draft.minutes === value}
                onPress={() => change({ minutes: value })}
              />
            ))}
          </View>
        </>
      ) : null}

      <Heading>{t("maintenance.experienceQuestion")}</Heading>
      <View accessibilityRole="radiogroup" style={parts.row}>
        {EXPERIENCES.map((value) => (
          <Choice
            key={value}
            label={t(LEVEL_KEY[value])}
            selected={draft.experience === value}
            onPress={() => change({ experience: draft.experience === value ? null : value })}
          />
        ))}
      </View>
      <Text style={parts.note}>{t("maintenance.experienceHint")}</Text>

      <PrimaryButton
        label={t("maintenance.continue")}
        onPress={() => router.push({ pathname: "/maintenance-result", params: { origin } })}
      />
      <TextButton
        muted
        label={t("maintenance.skip")}
        onPress={() => router.dismissTo(leaveHref(origin))}
      />
    </ScrollView>
  );
}
