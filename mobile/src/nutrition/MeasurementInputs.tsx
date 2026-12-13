import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { useI18n } from "../i18n";
import { light } from "../lightTheme";
import { fromDisplayWeight, toDisplayWeight, type WeightUnit } from "../units/weight";
import type { Draft } from "./maintenance";

type Change = (patch: Partial<Draft>) => void;
const ROW = 46;
const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i);
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function Wheel({ values, label, value, pick, initial, format = String }: {
  values: number[]; label: string; value: number; initial?: number; pick: (n: number) => void; format?: (n: number) => string;
}) {
  const ref = useRef<ScrollView>(null);
  const index = Math.max(0, values.indexOf(value || initial || 0));
  const dragging = useRef(false);
  const scrollTo = (i: number) => {
    const row = clamp(i, 0, values.length - 1);
    dragging.current = false;
    ref.current?.scrollTo({ y: row * ROW, animated: false });
    pick(values[row]);
  };
  return (
    <View style={s.wheel} accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ text: value ? format(value) : label }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={e => scrollTo(index + (e.nativeEvent.actionName === "increment" ? 1 : -1))}>
      <View pointerEvents="none" style={s.band} />
      <ScrollView ref={ref} snapToInterval={ROW} decelerationRate="fast" nestedScrollEnabled
        showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={{ paddingVertical: ROW * 2 }}
        onLayout={() => ref.current?.scrollTo({ y: index * ROW, animated: false })}
        onScrollBeginDrag={() => { dragging.current = true; }}
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => {
          if (!dragging.current) return;
          const row = clamp(Math.round(nativeEvent.contentOffset.y / ROW), 0, values.length - 1);
          if (values[row] !== value) pick(values[row]);
        }}
        onMomentumScrollEnd={e => scrollTo(Math.round(e.nativeEvent.contentOffset.y / ROW))}>
        {values.map((v, i) => (
          <Pressable key={v} onPress={() => scrollTo(i)} style={s.row}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[s.value, {
              opacity: i === index ? 1 : Math.abs(i - index) === 1 ? 0.45 : 0.19,
            }]}>{!value && i === index ? "—" : format(v)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

function Units({ choices, selected, onChange }: {
  choices: string[]; selected: number; onChange: (index: number) => void;
}) {
  return (
    <View style={s.segment} accessibilityRole="radiogroup">
      {choices.map((choice, i) => (
        <Pressable key={choice} accessibilityRole="radio" accessibilityLabel={choice}
          accessibilityState={{ checked: selected === i }} style={[s.unit, selected === i && s.selected]}
          onPress={() => onChange(i)}>
          <Text style={[s.unitLabel, selected === i && { color: light.onPrimary }]}>{choice}</Text>
        </Pressable>
      ))}
    </View>
  );
}

type MeasurementProps = { draft: Draft; change: Change };

export function DateWheels({ draft, change }: MeasurementProps) {
  const { t, language } = useI18n();
  const month = Number(draft.month) || 1;
  const year = Number(draft.year);
  const day = Number(draft.day) || 1;
  const days = (y: number, m: number) => new Date(Date.UTC(y || 2000, m, 0)).getUTCDate();
  const update = (d: number, m: number, y: number) =>
    change({ day: String(Math.min(d, days(y, m))), month: String(m), year: y ? String(y) : "" });
  const months = (language === "tr" ? "Oca Şub Mar Nis May Haz Tem Ağu Eyl Eki Kas Ara" :
    "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec").split(" ");
  const count = days(year, month);
  return (
    <View style={s.wheels}>
      <Wheel key={count} label={t("maintenance.day")} values={range(1, count)}
        value={day} pick={d => update(d, month, year)} />
      <Wheel label={t("maintenance.month")} values={range(1, 12)} format={m => months[m - 1]}
        value={month} pick={m => update(day, m, year)} />
      <Wheel label={t("maintenance.year")} values={range(1900, new Date().getFullYear())} initial={2000}
        value={year} pick={y => update(day, month, y)} />
    </View>
  );
}

export function HeightWheel({ draft, change }: MeasurementProps) {
  const [imperial, setImperial] = useState(false);
  const { t } = useI18n();
  const cm = Number(draft.heightText);
  const inches = cm ? clamp(Math.round(cm / 2.54), 20, 118) : 0;
  return (
    <>
      <Units choices={["ft / in", "cm"]} selected={imperial ? 0 : 1} onChange={i => setImperial(i === 0)} />
      <View style={s.wheels}>
        {imperial ? (
          <Wheel key="in" label={t("maintenance.height")} values={range(20, 118)} initial={67} value={inches}
            format={v => Math.floor(v / 12) + "′ " + (v % 12) + "″"}
            pick={v => change({ heightText: String(Math.round(v * 25.4) / 10) })} />
        ) : (
          <Wheel key="cm" label={t("maintenance.height")} values={range(50, 300)} initial={170}
            value={Math.round(cm)} format={v => (v === Math.round(cm) ? cm : v) + " cm"}
            pick={v => change({ heightText: String(v) })} />
        )}
      </View>
    </>
  );
}

// The ruler stores the value in the account's unit. Switching the readout alone
// never converts a saved measurement back and forth.
export function WeightRuler({ draft, change, unit }: MeasurementProps & { unit: WeightUnit }) {
  const { t } = useI18n();
  const [display, setDisplay] = useState(unit);
  const [typed, setTyped] = useState<string | null>(null);
  const kg = fromDisplayWeight(Number(draft.weightText.replace(",", ".")), unit);
  const value = Math.round(toDisplayWeight(kg || 70, display) * 10);
  const start = useRef({ x: 0, value });
  const set = (tenths: number) => {
    const bounded = clamp(tenths, Math.ceil(toDisplayWeight(20, display) * 10), Math.floor(toDisplayWeight(400, display) * 10));
    const accountValue = unit === display ? bounded / 10 : toDisplayWeight(fromDisplayWeight(bounded / 10, display), unit);
    setTyped(null);
    change({ weightText: String(accountValue) });
  };

  return (
    <>
      <Units choices={["lb", "kg"]} selected={display === "kg" ? 1 : 0}
        onChange={i => { setTyped(null); setDisplay(i === 1 ? "kg" : "lb"); }} />
      <View style={s.center}>
        <View style={s.readout}>
          <TextInput keyboardType="decimal-pad" selectTextOnFocus style={s.number}
            accessibilityLabel={t("maintenance.weight")}
            placeholder={String(value / 10)} placeholderTextColor={light.textSecondary}
            value={typed ?? (draft.weightText ? String(value / 10) : "")}
            onChangeText={text => {
              if (!/^\d{0,3}([,.]\d?)?$/.test(text)) return;
              setTyped(text);
              const n = Number(text.replace(",", "."));
              change({ weightText: n ? String(display === unit ? n : toDisplayWeight(fromDisplayWeight(n, display), unit)) : "" });
            }} />
          <Text style={s.value}>{display}</Text>
        </View>
        <View onStartShouldSetResponder={() => true}
          onResponderGrant={event => {
            start.current = { x: event.nativeEvent.pageX, value };
            set(value);
          }}
          onResponderMove={event => {
            const delta = Math.round((event.nativeEvent.pageX - start.current.x) / 8);
            set(start.current.value - delta);
          }}
          style={s.ruler} accessible accessibilityRole="adjustable"
          accessibilityLabel={t("maintenance.weight")} accessibilityValue={{ text: value / 10 + " " + display }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={e => set(value + (e.nativeEvent.actionName === "increment" ? 1 : -1))}>
          {range(-30, 30).map(i => {
            const v = value + i;
            const major = v % 10 === 0;
            const mass = fromDisplayWeight(v / 10, display);
            if (mass < 20 || mass > 400) return null;
            return (
              <View key={i} style={[s.tick, { marginLeft: i * 8, height: major ? 48 : v % 5 === 0 ? 33 : 21 }]}>
                {major && <Text style={s.tickLabel}>{v / 10}</Text>}
              </View>
            );
          })}
          <View style={s.needle} />
        </View>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  wheels: { flex: 1, minHeight: 250, flexDirection: "row", alignItems: "center" },
  wheel: { flex: 1, height: ROW * 5 },
  row: { height: ROW, justifyContent: "center", alignItems: "center" },
  band: { position: "absolute", top: ROW * 2, width: "100%", height: ROW,
    borderColor: "#CECED4", borderTopWidth: 1, borderBottomWidth: 1 },
  value: { color: light.primary, fontWeight: "600", fontSize: 23, fontVariant: ["tabular-nums"] },
  segment: { flexDirection: "row", alignSelf: "center", backgroundColor: light.separator, borderRadius: 14, padding: 4 },
  unit: { minWidth: 92, minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: 11 },
  selected: { backgroundColor: light.primary },
  unitLabel: { color: light.text, fontWeight: "600", fontSize: 16 },
  center: { flex: 1, justifyContent: "center", minHeight: 210 },
  readout: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6 },
  number: { color: light.text, fontSize: 35, fontWeight: "700", minWidth: 50, minHeight: 52, textAlign: "center" },
  ruler: { height: 116, overflow: "hidden" },
  tick: { width: 1, backgroundColor: "#A7A7AD", position: "absolute", bottom: 20, left: "50%" },
  tickLabel: { width: 60, left: -30, top: -24, position: "absolute", color: light.textSecondary, fontSize: 14, textAlign: "center" },
  needle: { position: "absolute", left: "50%", bottom: 14, height: 85, marginLeft: -1, width: 3, backgroundColor: light.positive },
});
