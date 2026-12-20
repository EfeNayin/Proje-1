import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { fetchBodySummary } from "../../src/api/body";
import { useAuth } from "../../src/auth/AuthContext";
import { newAccountSignal } from "../../src/auth/newAccountSignal";
import { useI18n } from "../../src/i18n";
import { BodyFatInput } from "../../src/nutrition/BodyFatInput";
import { leaveHref, parts } from "../../src/nutrition/MaintenanceParts";
import { DateWheels, HeightWheel, WeightRuler } from "../../src/nutrition/MeasurementInputs";
import { Answer, QuestionFrame } from "../../src/nutrition/QuestionFrame";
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

  const change = (patch: Partial<Draft>) => {
    maintenanceDraft.update(userId, patch);
    setDraft((current) => ({ ...current, ...patch }));
  };

  // Blanks are filled once from the saved profile and the latest weigh-in; typed values stay.
  useEffect(() => {
    if (!user || draft.prefilled || origin === "setup") return;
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

  const questions = [
    "sex", ...(draft.sex === "female" ? ["pregnancy" as const] : []), "dob", "height", "weight", "bodyFat",
  ] as const;
  const [index, setIndex] = useState(0);
  const question = questions[index];
  const skip = () => router.dismissTo(leaveHref(origin));
  const invalid = invalidBodyFields(draft, unit);
  const disabled = {
    sex: !draft.sex, pregnancy: !draft.pregnancy, dob: !draft.year || invalid.includes("dob"),
    height: !draft.heightText || invalid.includes("height"),
    weight: !draft.weightText || invalid.includes("weight"),
    bodyFat: invalid.includes("bodyFat"),
  }[question];
  const next = () => {
    if (disabled) return;
    if (index + 1 < questions.length) setIndex(index + 1);
    else router.push({ pathname: "/maintenance-activity", params: { origin } });
  };
  return (
    <QuestionFrame
      section={t("maintenance.basics")} title={t(`maintenance.${question}`)}
      progress={(index + 1) / (questions.length + 4)}
      back={index === 0 ? skip : () => setIndex(index - 1)}
      skip={skip} next={next} disabled={disabled}
    >
      {question === "sex" && (
        <View accessibilityRole="radiogroup">
          <Answer label={t("maintenance.female")} icon="female" selected={draft.sex === "female"}
            onPress={() => change({ sex: "female" })} />
          <Answer label={t("maintenance.male")} icon="male" selected={draft.sex === "male"}
            onPress={() => change({ sex: "male", pregnancy: null })} />
        </View>
      )}
      {question === "pregnancy" && (
        <View accessibilityRole="radiogroup">
          <Answer label={t("maintenance.yes")} icon="checkmark" selected={draft.pregnancy === "yes"}
            onPress={() => change({ pregnancy: "yes" })} />
          <Answer label={t("maintenance.no")} icon="close" selected={draft.pregnancy === "no"}
            onPress={() => change({ pregnancy: "no" })} />
        </View>
      )}
      {question === "dob" && <DateWheels draft={draft} change={change} />}
      {question === "height" && <HeightWheel draft={draft} change={change} />}
      {question === "weight" && <WeightRuler draft={draft} change={change} unit={unit} />}
      {question === "bodyFat" && <BodyFatInput value={draft.bodyFatText}
        onChange={bodyFatText => change({ bodyFatText })} />}
      {question === "dob" && !!draft.year && invalid.includes("dob") && <Text style={parts.error}>{t("maintenance.invalid.dob")}</Text>}
      {question === "weight" && invalid.includes("weight") && (
        <Text accessibilityRole="alert" style={parts.error}>
          {t("maintenance.invalid.weight")} {bodyWeightRangeLabel(unit)}
        </Text>
      )}
      {question === "bodyFat" && invalid.includes("bodyFat") && (
        <Text accessibilityRole="alert" style={parts.error}>{t("maintenance.invalid.bodyFat")}</Text>
      )}
    </QuestionFrame>
  );
}
