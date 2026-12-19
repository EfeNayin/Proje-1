import { Ionicons } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useI18n } from "../i18n";
import { light, lightStatus } from "../lightTheme";
import {
  dayTotals, displayEntry, entriesOn, entryNutrients, formatAmount, macroText, type DietEntry, type Meal,
} from "./dietJournal";
import type { DietJournalState, LibraryFood } from "./dietJournalStore";
import { addDays } from "./dietWeek";
import { foodKey, recentFoods, searchKey } from "./manualFood";

const tabs = ["recentTab", "favorites", "library"] as const;
type Tab = typeof tabs[number];
type Props = {
  data: DietJournalState;
  date: string;
  meal: Meal;
  busy: boolean;
  open: (entry?: DietEntry, quick?: boolean) => void;
  add: (entries: DietEntry[]) => void;
  change: (entry: DietEntry, flags: Partial<Pick<LibraryFood, "saved" | "favorite">>) => void;
};

export function FoodHub({ data, date, meal, busy, open, add, change }: Props) {
  const i18n = useI18n();
  const { t } = i18n;
  const [tab, setTab] = useState<Tab>("recentTab");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(25);
  const previous = entriesOn(data.entries, addDays(date, -1)).filter(e => e.meal === meal);
  const totals = dayTotals(previous);
  const library = useMemo(() => new Map(data.library.map(item => [foodKey(item.food), item])), [data.library]);
  const search = searchKey(query);
  const foods = useMemo(() => {
    if (tab !== "recentTab") {
      return data.library.filter(item => tab === "favorites" ? item.favorite : item.saved)
        .map(item => item.food).filter(food => searchKey(food.name).includes(search));
    }
    const list = search ? [...data.library.map(item => item.food), ...data.entries] : data.entries;
    return recentFoods(list, search ? Infinity : 25).filter(food => searchKey(food.name).includes(search));
  }, [tab, search, data.entries, data.library]);

  return (
    <View style={s.container}>
      <View style={s.search}>
        <Ionicons name="search" color={light.textSecondary} size={20} />
        <TextInput accessibilityLabel={t("diet.search")} placeholder={t("diet.search")}
          placeholderTextColor={light.textSecondary} value={query} autoCorrect={false}
          returnKeyType="search" clearButtonMode="while-editing" style={s.input}
          onChangeText={value => { setQuery(value); setTab("recentTab"); setLimit(25); }} />
      </View>
      <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("diet.manualAction")} disabled={busy}
          onPress={() => open()} style={({ pressed }) => [s.action, s.primary, pressed && s.pressed]}>
          <Ionicons name="pencil" size={24} color={light.positive} />
          <Text style={s.actionText}>{t("diet.manualAction")}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t("diet.quick")} disabled={busy}
          onPress={() => open(undefined, true)} style={({ pressed }) => [s.action, pressed && s.pressed]}>
          <Ionicons name="flash" size={24} color={lightStatus.below_mev.fill} />
          <Text style={s.actionText}>{t("diet.quick")}</Text>
        </Pressable>
        <View style={[s.action, s.soon]} accessible accessibilityState={{ disabled: true }}>
          <Ionicons name="barcode-outline" size={26} color={light.textSecondary} />
          <Text style={s.muted}>{t("diet.barcode")}</Text>
          <Text style={s.small}>{t("diet.soon")}</Text>
        </View>
      </View>
      {!!previous.length && !search && (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => add(previous)}
          style={({ pressed }) => [s.repeat, pressed && s.pressed]}>
          <View style={s.main}>
            <Text style={s.small}>{t("diet.repeat", { meal: t(`diet.${meal}`) })}</Text>
            <Text style={s.bold}>{t("diet.count", { count: previous.length })} · {formatAmount(totals.calories)} kcal · {formatAmount(totals.protein)}P</Text>
          </View>
          <Text style={s.link}>{t("diet.add")}</Text>
        </Pressable>
      )}
      <View>
        <View style={s.tabs}>
          {tabs.map(key => (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
              accessibilityLabel={t(`diet.${key}`)} style={[s.tab, tab === key && s.selected]}
              onPress={() => { setTab(key); setLimit(25); }}>
              <Text style={tab === key ? s.bold : s.muted}>{t(`diet.${key}`)}</Text>
            </Pressable>
          ))}
        </View>
        {!foods.length && <Text style={s.empty}>{t(search ? "diet.noMatches" :
          tab === "favorites" ? "diet.noStars" : tab === "library" ? "diet.noSaved" : "diet.noRecent")}</Text>}
        {foods.slice(0, limit).map(entry => {
          const id = foodKey(entry);
          const item = library.get(id);
          const values = entryNutrients(entry);
          const portion = displayEntry({ ...entry, time: null }, i18n).detail;
          return (
            <View key={id} style={s.food}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => open(entry)}
                style={({ pressed }) => [s.main, pressed && s.pressed]}>
                <Text style={s.bold}>{entry.name}</Text>
                <Text style={s.small}>{portion} · {formatAmount(values.calories)} kcal · {macroText(values, i18n)}</Text>
              </Pressable>
              {tab === "library" && (
                <Pressable accessibilityRole="button" accessibilityLabel={t("diet.unsave", { name: entry.name })}
                  disabled={busy} onPress={() => change(entry, { saved: false })} style={s.icon}>
                  <Ionicons name="bookmark" size={18} color={light.textSecondary} />
                </Pressable>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel={t("diet.star", { name: entry.name })}
                accessibilityState={{ selected: !!item?.favorite }} disabled={busy} style={s.icon}
                onPress={() => change(entry, { favorite: !item?.favorite })}>
                <Ionicons name={item?.favorite ? "star" : "star-outline"} size={20}
                  color={item?.favorite ? lightStatus.below_mev.fill : light.textSecondary} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("diet.quickAdd", { name: entry.name })}
                disabled={busy} onPress={() => add([entry])} style={({ pressed }) => [s.icon, pressed && s.pressed]}>
                <View style={s.plus}><Ionicons name="add" size={21} color={light.positive} /></View>
              </Pressable>
            </View>
          );
        })}
        {foods.length > limit && (
          <Pressable accessibilityRole="button" accessibilityLabel={t("diet.more")} onPress={() => setLimit(limit + 25)} style={s.icon}>
            <Ionicons name="chevron-down" size={22} color={light.text} />
          </Pressable>
        )}
      </View>
      <Text style={s.note}>{t("diet.local")}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  container: { gap: 16 },
  row: { flexDirection: "row", gap: 10 },
  search: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 17, backgroundColor: light.surface, paddingHorizontal: 16 },
  input: { flex: 1, minHeight: 52, color: light.text, fontSize: 16 },
  action: { flex: 1, minHeight: 102, alignItems: "center", justifyContent: "center", gap: 5, padding: 6, borderRadius: 18, backgroundColor: light.surface },
  primary: { borderColor: light.positive, borderWidth: 2 },
  actionText: { color: light.text, fontSize: 15, fontWeight: "600", textAlign: "center" },
  soon: { backgroundColor: light.pressed, gap: 2 },
  repeat: { flexDirection: "row", alignItems: "center", columnGap: 12, paddingHorizontal: 16, borderRadius: 18, backgroundColor: light.surface },
  main: { flex: 1, paddingVertical: 14, gap: 4 },
  bold: { color: light.text, fontSize: 16, fontWeight: "600" },
  muted: { color: light.textSecondary, fontSize: 15 },
  small: { color: light.textSecondary, fontSize: 13, lineHeight: 18 },
  link: { fontWeight: "700", fontSize: 16, color: light.positive },
  tabs: { flexDirection: "row", gap: 20, flexWrap: "wrap", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: light.separator },
  tab: { minHeight: 46, justifyContent: "center", borderBottomWidth: 3, borderColor: "transparent" },
  selected: { borderColor: light.positive },
  food: { flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: light.separator },
  icon: { minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center" },
  plus: { width: 35, height: 35, backgroundColor: light.surface, borderRadius: 20, justifyContent: "center", alignItems: "center" },
  empty: { fontSize: 15, textAlign: "center", color: light.textSecondary, marginVertical: 28, paddingHorizontal: 12 },
  note: { fontSize: 12, color: light.textSecondary, textAlign: "center" },
  pressed: { opacity: 0.55 },
});
