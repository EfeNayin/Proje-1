/**
 * Page 3 of Add food: the portion of a basic (catalogue) food.
 *
 * Shows what the food is and where its numbers come from, takes the amount (a comma or a dot as
 * the decimal mark), and previews the scaled figures. Nothing is logged until the footer button
 * is pressed. The user may replace the figures with their own; the entry is then an edited one
 * and the USDA values stay on record on the server.
 */

import { StyleSheet, Text, TextInput, View, Pressable } from "react-native";

import type { CatalogFood } from "../api/food";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/messages";
import { light } from "../lightTheme";
import {
  CATALOG_FIELDS,
  preparationKey,
  type CatalogField,
  type Override,
  type Portion,
} from "./catalogue";
import { formatAmount } from "./dietJournal";

type Props = {
  food: CatalogFood;
  amountText: string;
  portion: Portion;
  override: Override | null;
  onAmountChange: (text: string) => void;
  onEdit: () => void;
  onReset: () => void;
  onOverrideChange: (field: CatalogField, text: string) => void;
};

const LABEL: Record<CatalogField, MessageKey> = {
  calories: "diet.calories",
  protein_g: "diet.protein",
  carbs_g: "diet.carbs",
  fat_g: "diet.fat",
  fiber_g: "diet.fiber",
};

export function CatalogPortion({
  food,
  amountText,
  portion,
  override,
  onAmountChange,
  onEdit,
  onReset,
  onOverrideChange,
}: Props) {
  const { t } = useI18n();
  const published = food.published_on ?? "—";

  return (
    <View style={s.container}>
      <View style={s.head}>
        <View style={s.titleRow}>
          <Text accessibilityRole="header" style={[s.name, s.grow]}>
            {food.name_tr}
          </Text>
          <Text style={s.badge}>{t(portion.edited ? "catalogue.badgeEdited" : "catalogue.badge")}</Text>
        </View>
        <Text style={s.small}>
          {t(preparationKey(food.preparation))} · {t("catalogue.per", { amount: food.ref_amount, unit: food.ref_unit })}
        </Text>
      </View>

      <View style={s.field}>
        <Text style={s.label}>{t("catalogue.amount", { unit: food.ref_unit })}</Text>
        <TextInput
          accessibilityLabel={t("catalogue.amount", { unit: food.ref_unit })}
          value={amountText}
          onChangeText={onAmountChange}
          keyboardType="decimal-pad"
          inputMode="decimal"
          autoCorrect={false}
          selectTextOnFocus
          style={[s.input, portion.problem === "amount" && s.invalid]}
        />
        {portion.problem === "amount" ? (
          <Text accessibilityRole="alert" style={s.error}>
            {t("catalogue.amountInvalid")}
          </Text>
        ) : null}
      </View>

      <View style={s.table}>
        {CATALOG_FIELDS.map((field) => {
          const unit = field === "calories" ? "kcal" : "g";
          const shown = portion.amount === null ? null : portion.values[field];
          return (
            <View key={field} style={s.line}>
              <Text style={s.muted}>{t(LABEL[field])}</Text>
              {override !== null && portion.amount !== null ? (
                <View style={s.edit}>
                  <TextInput
                    accessibilityLabel={t(LABEL[field])}
                    value={override[field]}
                    onChangeText={(text) => onOverrideChange(field, text)}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    style={s.editInput}
                  />
                  <Text style={s.muted}>{unit}</Text>
                </View>
              ) : (
                <Text style={s.figure}>
                  {shown === null ? "—" : formatAmount(shown)} {shown === null ? "" : unit}
                </Text>
              )}
            </View>
          );
        })}
        <Text style={s.small}>{t("catalogue.carbsNote")}</Text>
      </View>

      {portion.problem === "value" ? (
        <Text accessibilityRole="alert" style={s.error}>
          {t("catalogue.valueInvalid")}
        </Text>
      ) : null}

      {portion.amount !== null ? (
        override === null ? (
          <Pressable accessibilityRole="button" onPress={onEdit} style={s.link}>
            <Text style={s.linkText}>{t("catalogue.editValues")}</Text>
          </Pressable>
        ) : (
          <View style={s.gap}>
            <Text style={s.small}>{t("catalogue.editedNote")}</Text>
            <Pressable accessibilityRole="button" onPress={onReset} style={s.link}>
              <Text style={s.linkText}>{t("catalogue.useUsda")}</Text>
            </Pressable>
          </View>
        )
      ) : null}

      <View style={s.source}>
        <Text style={s.small}>{t("catalogue.usdaName")}: {food.name_en}</Text>
        <Text style={s.small}>
          USDA FoodData Central · {t("catalogue.source", { dataset: food.dataset, release: food.dataset_release, id: food.provider_record_id })}
        </Text>
        <Text style={s.small}>{t("catalogue.dates", { published, checked: food.verified_on })}</Text>
        {food.note ? <Text style={s.small}>{food.note}</Text> : null}
        <Text style={s.small}>{t("catalogue.licence")}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: { gap: 16 },
  head: { gap: 4 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  name: { color: light.text, fontSize: 20, fontWeight: "700" },
  badge: {
    color: light.textSecondary,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: light.separator,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  field: { gap: 6 },
  label: { color: light.textSecondary, fontSize: 14 },
  input: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: light.surface,
    paddingHorizontal: 16,
    color: light.text,
    fontSize: 18,
    fontVariant: ["tabular-nums"],
  },
  invalid: { borderWidth: 1, borderColor: light.danger },
  table: { gap: 8, backgroundColor: light.surface, borderRadius: 16, padding: 14 },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 30 },
  edit: { flexDirection: "row", alignItems: "center", gap: 6 },
  editInput: {
    minWidth: 84,
    minHeight: 40,
    textAlign: "right",
    borderRadius: 10,
    backgroundColor: light.background,
    paddingHorizontal: 10,
    color: light.text,
    fontSize: 16,
  },
  muted: { color: light.textSecondary, fontSize: 15 },
  figure: { color: light.text, fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
  small: { color: light.textSecondary, fontSize: 13, lineHeight: 18 },
  error: { color: light.danger, fontSize: 14 },
  link: { minHeight: 44, justifyContent: "center" },
  linkText: { color: light.positive, fontSize: 15, fontWeight: "700" },
  gap: { gap: 4 },
  source: { gap: 4 },
});
