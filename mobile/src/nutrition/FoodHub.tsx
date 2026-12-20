/**
 * Screen 1 of Add food: the hub.
 *
 * Exactly three ways in: Manual (the fast path: protein-first form, no separate macros-only
 * tile), Barcode and AI. Barcode and AI do not exist yet; they are shown disabled and marked
 * "Later" so the roadmap is visible without pretending they work. Below: repeat last meal from
 * the previous day, then Recent / Favorites / My foods (or search results), each row addable
 * with one tap or openable in the form to change the amount first.
 *
 * "Basic foods" is the fourth list and, while searching, a labelled second section: generic
 * USDA reference foods from the shared catalogue. They are visibly not the user's own (a USDA
 * badge, preparation and per-100 g figures) and never add in one tap: choosing one opens the
 * portion screen so the amount is confirmed first.
 */

import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import type { CatalogFood, RecentFood, UserFood } from "../api/food";
import { useI18n } from "../i18n";
import { light, lightStatus } from "../lightTheme";
import { preparationKey } from "./catalogue";
import { amountText, macroLine } from "./dietDisplay";
import { formatAmount } from "./dietJournal";
import { quickAmount, scaleByRatio } from "./foodMath";
import { useFoodLibrary, type LibraryTab } from "./useFoodLibrary";

const TABS: readonly LibraryTab[] = ["recentTab", "favorites", "library", "basic"];
const SHOWN = 25;

export type RepeatOffer = { meal: string; count: number; calories: number | null; protein: number | null };

type Props = {
  busy: boolean;
  repeat: RepeatOffer | null;
  onManual: () => void;
  onRepeat: () => void;
  onOpenFood: (food: UserFood) => void;
  onOpenRecent: (recent: RecentFood) => void;
  /** A catalogue food was chosen: the portion screen opens, nothing is logged yet. */
  onOpenCatalogue: (food: CatalogFood) => void;
  onAddFood: (food: UserFood) => void;
  onAddRecent: (recent: RecentFood) => void;
};

export function FoodHub({
  busy,
  repeat,
  onManual,
  onRepeat,
  onOpenFood,
  onOpenRecent,
  onOpenCatalogue,
  onAddFood,
  onAddRecent,
}: Props) {
  const i18n = useI18n();
  const { t } = i18n;
  const [tab, setTab] = useState<LibraryTab>("recentTab");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(SHOWN);
  const library = useFoodLibrary(tab, query);

  const basic = !library.searching && tab === "basic";
  const rows: Row[] = basic
    ? []
    : library.searching
      ? library.foods.map((food) => foodRow(food, i18n))
      : tab === "recentTab"
        ? library.recent.map((recent) => recentRow(recent, i18n))
        : library.foods.map((food) => foodRow(food, i18n));
  const catalogueRows: CatalogueRow[] =
    library.searching || basic ? library.catalogue.map((food) => catalogueRow(food, i18n)) : [];
  const nothing = rows.length === 0 && catalogueRows.length === 0;

  const emptyText = library.searching
    ? "diet.noMatches"
    : basic
      ? "catalogue.noMatches"
      : tab === "favorites"
        ? "diet.noStars"
        : tab === "library"
          ? "diet.noSaved"
          : "diet.noRecent";

  return (
    <View style={s.container}>
      <View style={s.search}>
        <Ionicons name="search" color={light.textSecondary} size={20} />
        <TextInput
          accessibilityLabel={t("diet.search")}
          placeholder={t("diet.search")}
          placeholderTextColor={light.textSecondary}
          value={query}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={s.input}
          onChangeText={(value) => {
            setQuery(value);
            setLimit(SHOWN);
          }}
        />
      </View>

      <View style={s.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("diet.manualAction")}
          disabled={busy}
          onPress={onManual}
          style={({ pressed }) => [s.action, s.primary, pressed && s.pressed]}
        >
          <Ionicons name="pencil-outline" size={24} color={light.positive} />
          <Text style={s.actionText}>{t("diet.manualAction")}</Text>
        </Pressable>
        <LaterTile icon="barcode-outline" name={t("diet.barcode")} />
        <LaterTile icon="sparkles-outline" name={t("diet.ai")} />
      </View>

      {repeat && !library.searching ? (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={onRepeat}
          style={({ pressed }) => [s.repeat, pressed && s.pressed]}
        >
          <View style={s.main}>
            <Text style={s.small}>{t("diet.repeat", { meal: repeat.meal })}</Text>
            <Text style={s.bold}>
              {t("diet.count", { count: repeat.count })} · {formatAmount(repeat.calories)} kcal ·{" "}
              {formatAmount(repeat.protein)}P
            </Text>
          </View>
          <Text style={s.link}>{t("diet.add")}</Text>
        </Pressable>
      ) : null}

      <View>
        {library.searching ? null : (
          <View style={s.tabs}>
            {TABS.map((key) => (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === key }}
                accessibilityLabel={t(`diet.${key}`)}
                style={[s.tab, tab === key && s.selected]}
                onPress={() => {
                  setTab(key);
                  setLimit(SHOWN);
                }}
              >
                <Text style={tab === key ? s.bold : s.muted}>{t(`diet.${key}`)}</Text>
              </Pressable>
            ))}
          </View>
        )}

        {library.error ? (
          <Pressable accessibilityRole="button" onPress={library.reload} style={s.state}>
            <Text accessibilityRole="alert" style={s.error}>
              {t("diet.foodsLoadFailed")} {t("common.tryAgain")}
            </Text>
          </Pressable>
        ) : library.loading && nothing ? (
          <ActivityIndicator color={light.textSecondary} style={s.state} />
        ) : nothing ? (
          <Text style={s.empty}>{t(emptyText)}</Text>
        ) : null}
        {basic && !library.error ? <Text style={s.small}>{t("catalogue.intro")}</Text> : null}
        {library.actionError ? (
          <Text accessibilityRole="alert" style={s.error}>
            {library.actionError}
          </Text>
        ) : null}

        {rows.slice(0, limit).map((row) => (
          <View key={row.key} style={s.food}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={row.name}
              accessibilityHint={t("diet.manualTitle")}
              disabled={busy}
              onPress={() => (row.food ? onOpenFood(row.food) : row.recent && onOpenRecent(row.recent))}
              style={({ pressed }) => [s.main, pressed && s.pressed]}
            >
              <Text style={s.bold}>{row.name}</Text>
              <Text style={s.small}>{row.detail}</Text>
            </Pressable>
            {(library.searching || tab === "library") && row.foodId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("diet.unsave", { name: row.name })}
                disabled={busy}
                onPress={() => void library.removeFood(row.foodId as string)}
                style={s.icon}
              >
                <Ionicons name="bookmark" size={18} color={light.textSecondary} />
              </Pressable>
            ) : null}
            {row.foodId ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("diet.star", { name: row.name })}
                accessibilityState={{ selected: row.favorite }}
                disabled={busy}
                style={s.icon}
                onPress={() => void library.setFavorite(row.foodId as string, !row.favorite)}
              >
                <Ionicons
                  name={row.favorite ? "star" : "star-outline"}
                  size={20}
                  color={row.favorite ? lightStatus.below_mev.fill : light.textSecondary}
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("diet.quickAdd", { name: row.name })}
              disabled={busy}
              onPress={() => (row.food ? onAddFood(row.food) : row.recent && onAddRecent(row.recent))}
              style={({ pressed }) => [s.icon, pressed && s.pressed]}
            >
              <View style={s.plus}>
                <Ionicons name="add" size={21} color={light.positive} />
              </View>
            </Pressable>
          </View>
        ))}
        {rows.length > limit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("diet.more")}
            onPress={() => setLimit(limit + SHOWN)}
            style={s.icon}
          >
            <Ionicons name="chevron-down" size={22} color={light.text} />
          </Pressable>
        ) : null}

        {catalogueRows.length > 0 || (library.searching && library.catalogueError) ? (
          <View style={s.section}>
            {library.searching ? (
              <Text accessibilityRole="header" style={s.sectionTitle}>
                {t("catalogue.section")}
              </Text>
            ) : null}
            {library.searching && library.catalogueError ? (
              <Text accessibilityRole="alert" style={s.error}>
                {t("catalogue.loadFailed")}
              </Text>
            ) : null}
            {catalogueRows.map((row) => (
              <View key={row.key} style={s.food}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("catalogue.open", { name: row.name })}
                  disabled={busy}
                  onPress={() => onOpenCatalogue(row.food)}
                  style={({ pressed }) => [s.main, pressed && s.pressed]}
                >
                  <View style={s.titleRow}>
                    <Text style={[s.bold, s.grow]}>{row.name}</Text>
                    <Text style={s.badge}>{t("catalogue.badge")}</Text>
                  </View>
                  <Text style={s.small}>{row.detail}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("diet.star", { name: row.name })}
                  accessibilityState={{ selected: library.savedIds.has(row.food.id) }}
                  disabled={busy}
                  style={s.icon}
                  onPress={() => void library.saveCatalogueFood(row.food.id)}
                >
                  <Ionicons
                    name={library.savedIds.has(row.food.id) ? "star" : "star-outline"}
                    size={20}
                    color={library.savedIds.has(row.food.id) ? lightStatus.below_mev.fill : light.textSecondary}
                  />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("catalogue.open", { name: row.name })}
                  disabled={busy}
                  onPress={() => onOpenCatalogue(row.food)}
                  style={({ pressed }) => [s.icon, pressed && s.pressed]}
                >
                  <View style={s.plus}>
                    <Ionicons name="add" size={21} color={light.positive} />
                  </View>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Barcode and AI: visible, labelled "Later", and not pressable. */
function LaterTile({ icon, name }: { icon: keyof typeof Ionicons.glyphMap; name: string }) {
  const { t } = useI18n();
  return (
    <View
      accessible
      accessibilityLabel={t("diet.laterA11y", { name })}
      accessibilityState={{ disabled: true }}
      style={[s.action, s.later]}
    >
      <Ionicons name={icon} size={26} color={light.textSecondary} />
      <Text style={s.muted}>{name}</Text>
      <Text style={s.small}>{t("diet.later")}</Text>
    </View>
  );
}

type Row = {
  key: string;
  name: string;
  detail: string;
  /** The saved food this row is, when it is one (what can be starred or removed). */
  foodId: string | null;
  favorite: boolean;
  food?: UserFood;
  recent?: RecentFood;
};

type I18n = ReturnType<typeof useI18n>;

type CatalogueRow = { key: string; name: string; detail: string; food: CatalogFood };

function catalogueRow(food: CatalogFood, i18n: I18n): CatalogueRow {
  const { t } = i18n;
  return {
    key: `c:${food.id}`,
    name: food.name_tr,
    detail: [
      t(preparationKey(food.preparation)),
      `${formatAmount(food.calories)} kcal`,
      macroLine(food, i18n),
      t("catalogue.per", { amount: food.ref_amount, unit: food.ref_unit }),
    ]
      .filter(Boolean)
      .join(" · "),
    food,
  };
}

function foodRow(food: UserFood, i18n: I18n): Row {
  const amount = quickAmount(food);
  const calories = scaleByRatio(food.calories, amount, food.ref_amount);
  return {
    key: `f:${food.id}`,
    name: food.name,
    detail: [
      amountText({ amount, unit: food.ref_unit }, i18n),
      `${formatAmount(calories)} kcal`,
      macroLine(
        {
          protein_g: scaleByRatio(food.protein_g, amount, food.ref_amount),
          carbs_g: scaleByRatio(food.carbs_g, amount, food.ref_amount),
          fat_g: scaleByRatio(food.fat_g, amount, food.ref_amount),
        },
        i18n,
      ),
      // A copy of a catalogue food says so; an edited one says the figures are the user's own.
      food.source ? i18n.t(food.source.edited ? "catalogue.badgeEdited" : "catalogue.badge") : "",
    ]
      .filter(Boolean)
      .join(" · "),
    foodId: food.id,
    favorite: food.is_favorite,
    food,
  };
}

function recentRow(recent: RecentFood, i18n: I18n): Row {
  return {
    key: `r:${recent.user_food_id ?? recent.name}:${recent.unit}:${recent.amount}:${recent.calories}`,
    name: recent.name,
    detail: [amountText(recent, i18n), `${formatAmount(recent.calories)} kcal`, macroLine(recent, i18n)]
      .filter(Boolean)
      .join(" · "),
    foodId: recent.user_food_id,
    favorite: recent.is_favorite,
    recent,
  };
}

const s = StyleSheet.create({
  container: { gap: 16 },
  row: { flexDirection: "row", gap: 10 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 17,
    backgroundColor: light.surface,
    paddingHorizontal: 16,
  },
  input: { flex: 1, minHeight: 52, color: light.text, fontSize: 16 },
  action: {
    flex: 1,
    minHeight: 102,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    padding: 6,
    borderRadius: 18,
    backgroundColor: light.surface,
  },
  primary: { borderColor: light.positive, borderWidth: 2 },
  actionText: { color: light.text, fontSize: 15, fontWeight: "600", textAlign: "center" },
  later: { backgroundColor: light.pressed, gap: 2 },
  repeat: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 12,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: light.surface,
  },
  main: { flex: 1, paddingVertical: 14, gap: 4 },
  section: { marginTop: 12 },
  sectionTitle: { color: light.text, fontSize: 15, fontWeight: "700", marginBottom: 2 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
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
  bold: { color: light.text, fontSize: 16, fontWeight: "600" },
  muted: { color: light.textSecondary, fontSize: 15 },
  small: { color: light.textSecondary, fontSize: 13, lineHeight: 18 },
  link: { fontWeight: "700", fontSize: 16, color: light.positive },
  tabs: {
    flexDirection: "row",
    gap: 20,
    flexWrap: "wrap",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: light.separator,
  },
  tab: { minHeight: 46, justifyContent: "center", borderBottomWidth: 3, borderColor: "transparent" },
  selected: { borderColor: light.positive },
  food: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: light.separator,
  },
  icon: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center" },
  plus: {
    width: 35,
    height: 35,
    backgroundColor: light.surface,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  state: { minHeight: 64, alignItems: "center", justifyContent: "center" },
  empty: {
    fontSize: 15,
    textAlign: "center",
    color: light.textSecondary,
    marginVertical: 28,
    paddingHorizontal: 12,
  },
  error: { color: light.danger, fontSize: 14, textAlign: "center", paddingHorizontal: 12 },
  pressed: { opacity: 0.55 },
});
