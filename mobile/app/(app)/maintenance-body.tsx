/**
 * Maintenance estimate, step 1 of 2: the inputs of the resting-energy equation.
 *
 * Opened first, straight after account creation (origin "setup"; the new-account signal is
 * consumed as it opens), or from Nutrition Goals. Everything typed stays in the account-owned
 * in-memory draft (src/nutrition/maintenance.ts); nothing is saved here. Back and Skip never
 * change saved data. Blank is allowed: the result step names what is missing.
 */

import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fetchBodySummary } from "../../src/api/body";
import { useAuth } from "../../src/auth/AuthContext";
import { newAccountSignal } from "../../src/auth/newAccountSignal";
import { useI18n } from "../../src/i18n";
import { light } from "../../src/lightTheme";
import {
  Choice,
  Field,
  Heading,
  PrimaryButton,
  TextButton,
  leaveHref,
  parts,
} from "../../src/nutrition/MaintenanceParts";
import {
  invalidBodyFields,
  maintenanceDraft,
  prefillPatch,
} from "../../src/nutrition/maintenance";
import type { Draft } from "../../src/nutrition/maintenance";
import { bodyWeightRangeLabel } from "../../src/units/weight";
import type { WeightUnit } from "../../src/units/weight";

export default function MaintenanceBodyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const { user } = useAuth();
  const { origin } = useLocalSearchParams<{ origin?: string }>();
  const userId = user?.id;
  const unit: WeightUnit = user?.weight_unit === "lb" ? "lb" : "kg";

  const [draft, setDraft] = useState<Draft>(() => maintenanceDraft.get(userId));
  // Shown once: a later redirect for this account goes straight to the Workout tab.
  useEffect(() => {
    if (origin === "setup") newAccountSignal.take(userId);
  }, [origin, userId]);
  const [showErrors, setShowErrors] = useState(false);
  const [fatUnknown, setFatUnknown] = useState(false);

  const change = (patch: Partial<Draft>) => {
    maintenanceDraft.update(userId, patch);
    setDraft((current) => ({ ...current, ...patch }));
  };

  // Blanks are filled once from the saved profile and the latest weigh-in; typed values stay.
  useEffect(() => {
    if (!user || draft.prefilled) return;
    let cancelled = false;
    void fetchBodySummary()
      .then((summary) => (summary.current_weight_kg === null ? null : Number(summary.current_weight_kg)))
      .catch(() => null)
      .then((weightKg) => {
        if (cancelled) return;
        const current = maintenanceDraft.get(user.id);
        const patch = prefillPatch(current, user, Number.isFinite(weightKg) ? weightKg : null, unit);
        maintenanceDraft.update(user.id, patch);
        setDraft(maintenanceDraft.get(user.id));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const invalid = showErrors ? invalidBodyFields(draft, unit) : [];
  const next = () => {
    if (invalidBodyFields(draft, unit).length > 0) {
      setShowErrors(true);
      return;
    }
    router.push({ pathname: "/maintenance-activity", params: { origin } });
  };

  return (
    <ScrollView
      style={parts.root}
      contentContainerStyle={[parts.content, { paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: t("maintenance.screenTitle") }} />
      <Text style={parts.step}>{t("maintenance.stepBody")}</Text>
      <Text accessibilityRole="header" style={parts.title}>
        {t("maintenance.bodyTitle")}
      </Text>
      <Text style={parts.note}>{t("maintenance.bodyIntro")}</Text>

      <Heading>{t("maintenance.sex")}</Heading>
      <View accessibilityRole="radiogroup" style={parts.row}>
        <Choice
          label={t("maintenance.male")}
          selected={draft.sex === "male"}
          onPress={() => change({ sex: "male", pregnancy: null })}
        />
        <Choice
          label={t("maintenance.female")}
          selected={draft.sex === "female"}
          onPress={() => change({ sex: "female" })}
        />
      </View>
      <Text style={parts.note}>{t("maintenance.sexWhy")}</Text>

      {draft.sex === "female" ? (
        <>
          <Heading>{t("maintenance.pregnancy")}</Heading>
          <View accessibilityRole="radiogroup" style={parts.row}>
            <Choice
              label={t("maintenance.yes")}
              selected={draft.pregnancy === "yes"}
              onPress={() => change({ pregnancy: "yes" })}
            />
            <Choice
              label={t("maintenance.no")}
              selected={draft.pregnancy === "no"}
              onPress={() => change({ pregnancy: "no" })}
            />
          </View>
        </>
      ) : null}

      <Heading>{t("maintenance.dob")}</Heading>
      <View style={parts.row}>
        <Field
          label={t("maintenance.day")}
          value={draft.day}
          onChangeText={(day) => change({ day })}
          invalid={invalid.includes("dob")}
          error={t("maintenance.invalid.dob")}
        />
        <Field label={t("maintenance.month")} value={draft.month} onChangeText={(month) => change({ month })} />
        <Field label={t("maintenance.year")} value={draft.year} onChangeText={(year) => change({ year })} />
      </View>

      <View style={[parts.row, styles.gap]}>
        <Field
          label={t("maintenance.height")}
          value={draft.heightText}
          onChangeText={(heightText) => change({ heightText })}
          invalid={invalid.includes("height")}
          error={t("maintenance.invalid.height")}
        />
        <Field
          label={t("maintenance.weight", { unit })}
          value={draft.weightText}
          onChangeText={(weightText) => change({ weightText })}
          invalid={invalid.includes("weight")}
          error={`${t("maintenance.invalid.weight")} ${bodyWeightRangeLabel(unit)}`}
        />
      </View>

      <Heading>{t("maintenance.bodyFat")}</Heading>
      <Field
        label={t("maintenance.bodyFat")}
        value={fatUnknown ? "" : draft.bodyFatText}
        editable={!fatUnknown}
        onChangeText={(bodyFatText) => change({ bodyFatText })}
        invalid={invalid.includes("bodyFat")}
        error={t("maintenance.invalid.bodyFat")}
      />
      <View style={styles.switchRow}>
        <Text style={styles.switchLabel}>{t("maintenance.bodyFatUnknown")}</Text>
        <Switch
          accessibilityLabel={t("maintenance.bodyFatUnknown")}
          value={fatUnknown}
          onValueChange={(value) => {
            setFatUnknown(value);
            if (value) change({ bodyFatText: "" });
          }}
          trackColor={{ false: light.separator, true: light.primary }}
        />
      </View>
      <Text style={parts.note}>{t("maintenance.bodyFatHint")}</Text>

      <PrimaryButton label={t("maintenance.continue")} onPress={next} />
      <TextButton
        muted
        label={t("maintenance.skip")}
        onPress={() => router.dismissTo(leaveHref(origin))}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  gap: { marginTop: 16 },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, marginTop: 8 },
  switchLabel: { color: light.text, fontSize: 16 },
});
