/* global __dirname */
// The Diet home: the Monday-Sunday week selector (real days in the user's timezone), the single
// calorie summary, the empty meal journal and the Add food button. The real screen file is driven with stand-ins for the router, the
// API and the native components (tests/support/screen-harness.cjs): state, effects and handlers as
// written, not native layout. Goal loading rules themselves are in tests/nutrition-goals.test.cjs.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');
const h = require('./support/screen-harness.cjs');

const week = loadTs('src/nutrition/dietWeek.ts');
const dietGoals = loadTs('src/nutrition/dietGoals.ts');
const journalMath = loadTs('src/nutrition/dietJournal.ts');
const { foodSheet } = require('./support/food-sheet.cjs');
const { createDietJournal } = loadTs('src/nutrition/dietJournalStore.ts');
const { light, lightMacro } = loadTs('src/lightTheme.ts');

// ------------------------------------------------------------------ calendar arithmetic

test('week: Monday to Sunday around today, with real day numbers', () => {
  const days = week.weekContaining('2026-11-25'); // a Wednesday
  assert.deepEqual(h.plain(days.map((d) => d.date)), [
    '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29',
  ]);
  assert.deepEqual(h.plain(days.map((d) => d.weekday)), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.deepEqual(h.plain(days.map((d) => d.dayOfMonth)), [23, 24, 25, 26, 27, 28, 29]);
  assert.deepEqual(h.plain(days.map((d) => d.isToday)), [false, false, true, false, false, false, false]);
  assert.deepEqual(h.plain(days.map((d) => d.isFuture)), [false, false, false, true, true, true, true]);
  assert.equal(days[0].longLabel, 'Monday, November 23, 2026');
});

test('week: a Monday and a Sunday today give the same Monday-start week', () => {
  assert.equal(week.weekContaining('2026-11-23')[0].date, '2026-11-23');
  assert.equal(week.weekContaining('2026-11-29')[0].date, '2026-11-23');
  assert.equal(week.weekContaining('2026-11-29')[6].date, '2026-11-29');
});

test('week: month, year and leap-day boundaries are real calendar arithmetic', () => {
  assert.deepEqual(h.plain(week.weekContaining('2026-12-31').map((d) => d.date)), [
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
  ]);
  assert.deepEqual(h.plain(week.weekContaining('2028-02-27').map((d) => d.date)), [
    '2028-02-21', '2028-02-22', '2028-02-23', '2028-02-24', '2028-02-25', '2028-02-26', '2028-02-27',
  ]);
  assert.equal(week.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(week.addDays('2027-02-28', 1), '2027-03-01');
  assert.equal(week.addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(week.addDays('2026-03-29', 1), '2026-03-30');
});

test('week: a daylight-saving change never skips or repeats a date', () => {
  // European spring-forward (2026-03-29) and fall-back (2026-10-25) weeks, and the US ones.
  for (const today of ['2026-03-29', '2026-10-25', '2026-03-08', '2026-11-01']) {
    const dates = week.weekContaining(today).map((d) => d.date);
    assert.equal(new Set(dates).size, 7);
    dates.slice(1).forEach((date, i) => assert.equal(week.addDays(dates[i], 1), date));
    assert.ok(dates.includes(today));
  }
});

test("today is decided in the user's timezone, not the device's or UTC", () => {
  // Monday 01:00 in Istanbul (UTC+3) is still Sunday 22:00 in UTC.
  const instant = new Date('2026-11-22T22:00:00Z');
  assert.equal(week.calendarDateIn(instant, 'Europe/Istanbul'), '2026-11-23');
  assert.equal(week.calendarDateIn(instant, 'UTC'), '2026-11-22');
  assert.equal(week.calendarDateIn(instant, 'America/Los_Angeles'), '2026-11-22');
  // Across the year boundary and a zone ahead of UTC.
  assert.equal(week.calendarDateIn(new Date('2026-12-31T20:00:00Z'), 'Pacific/Auckland'), '2027-01-01');
  // Around a DST change the local date still follows the zone.
  assert.equal(week.calendarDateIn(new Date('2026-03-29T00:30:00Z'), 'Europe/Istanbul'), '2026-03-29');
  assert.equal(week.calendarDateIn(new Date('2026-03-28T23:30:00Z'), 'Europe/Berlin'), '2026-03-29');
});

test('an unknown timezone falls back to the device calendar day instead of throwing', () => {
  const instant = new Date('2026-11-23T12:00:00');
  assert.equal(week.calendarDateIn(instant, 'Not/AZone'), '2026-11-23');
  assert.equal(week.calendarDateIn(instant, null), '2026-11-23');
  assert.equal(week.calendarDateIn(instant), '2026-11-23');
});

test('meal context names the day without claiming records exist (History > Diet day headings)', () => {
  assert.equal(week.formatMealContext('2026-11-23', '2026-11-23'), 'Today · Mon, Nov 23');
  assert.equal(week.formatMealContext('2026-11-22', '2026-11-23'), 'Yesterday · Sun, Nov 22');
  assert.equal(week.formatMealContext('2026-11-24', '2026-11-23'), 'Tomorrow · Tue, Nov 24');
  assert.equal(week.formatMealContext('2026-11-26', '2026-11-23'), 'Thu, Nov 26');
  assert.equal(week.formatMealContext('2027-01-01', '2026-12-31'), 'Tomorrow · Fri, Jan 1, 2027');
});

// ------------------------------------------------------------------------ the screen

/** A food record: `base` values are for `basePortion` of `unit`, `portion` is what was eaten. */
const food = (id, date, name, base, { portion = 100, basePortion = 100, unit = 'g', time = '08:30' } = {}) =>
  ({ id, date, name, time, unit, basePortion, portion, base });
const OATS = (date, extra) => food('oats', date, 'Oatmeal', { calories: 380, protein: 20, carbs: 60, fat: 10 }, extra);
const CHICKEN = (date, extra) => food('chicken', date, 'Chicken breast', { calories: 165, protein: 31, carbs: 0, fat: 3.6 }, { portion: 200, time: '13:10', ...extra });
const seeded = () => [OATS('2026-11-23'), CHICKEN('2026-11-23'), food('other', '2026-11-24', 'Rice', { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 })];

function summaryCardModule(state, i18n) {
  return h.loadFile('src/nutrition/DietSummaryCard.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      ...(i18n ? { '../i18n': i18n } : {}),
      'react-native': h.reactNative({ useWindowDimensions: () => ({ fontScale: state.fontScale }) }),
      '../lightTheme': { light, lightMacro },
      './dietJournal': journalMath,
    },
  });
}

/** The real src/i18n (store + React binding) over an in-memory storage holding `saved`. */
function realI18n(hooks, saved) {
  const messages = h.loadFile('src/i18n/messages.ts');
  const core = h.loadFile('src/i18n/core.ts', { modules: { './messages': messages } });
  const values = new Map([['bodytrack.ui_language', saved]]);
  return h.loadFile('src/i18n/index.ts', {
    modules: {
      'expo-localization': { getLocales: () => [{ languageTag: 'en-US' }], useLocales: () => [{ languageTag: 'en-US' }] },
      'expo-secure-store': {
        getItemAsync: async (key) => values.get(key) ?? null,
        setItemAsync: async (key, value) => { values.set(key, value); },
        deleteItemAsync: async (key) => { values.delete(key); },
      },
      react: hooks.hooks,
      'react-native': { Platform: { OS: 'ios' } },
      './core': core,
      './storage': h.loadFile('src/i18n/storage.ts', { modules: { './core': core } }),
    },
  });
}

function dietWorld({ user = { id: 'u1', timezone: 'Europe/Istanbul' }, now = '2026-11-23T10:00:00Z',
  fetchGoals = async () => ({ calorie_goal: 2400, protein_goal_g: 180, carb_goal_g: 260, fat_goal_g: 70 }),
  fontScale = 1, entries = [], savedLanguage = null } = {}) {
  const hooks = h.createHooks();
  // By default the harness's fixed English i18n; with `savedLanguage` the real language store
  // and React binding, on an English device with that manual choice saved.
  const i18n = savedLanguage === null ? null : realI18n(hooks, savedLanguage);
  const pushes = [];
  const alerts = [];
  const state = { user, fetches: 0, fetchGoals, fontScale };
  const journal = createDietJournal();
  journal.hydrate({ entries });
  // Fake timers and AppState: the clock only moves when a test says so.
  const timers = new Map();
  let nextTimer = 1;
  const appState = { listeners: new Set(), removed: 0 };
  const RealDate = Date;
  const clock = { now: new RealDate(now) };
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [clock.now.getTime()])); }
    static now() { return clock.now.getTime(); }
  }
  const screen = h.loadFile('app/(app)/(tabs)/diet.tsx', {
    globals: {
      React: { createElement: h.createElement }, Date: FakeDate, Intl,
      setTimeout: (fn, delay) => { const id = nextTimer++; timers.set(id, { fn, due: clock.now.getTime() + delay }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
    },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      'expo-router': { useFocusEffect: hooks.hooks.useFocusEffect, useRouter: () => ({ push: (href) => pushes.push(href) }) },
      react: hooks.hooks,
      'react-native': h.reactNative({
        Alert: { alert: (title, message) => alerts.push([title, message]) },
        AppState: {
          addEventListener: (event, listener) => {
            assert.equal(event, 'change');
            appState.listeners.add(listener);
            return { remove: () => { appState.listeners.delete(listener); appState.removed++; } };
          },
        },
      }),
      '../../../src/api/nutrition': { fetchNutritionGoals: () => { state.fetches++; return state.fetchGoals(); } },
      '../../../src/auth/AuthContext': { useAuth: () => ({ user: state.user }) },
      '../../../src/lightTheme': { light, lightMacro },
      '../../../src/navigation/TabTopBar': { TabTopBar: 'TabTopBar' },
      ...(i18n ? { '../../../src/i18n': i18n } : {}),
      '../../../src/nutrition/DietSummaryCard': summaryCardModule(state, i18n),
      '../../../src/nutrition/dietGoals': dietGoals,
      '../../../src/nutrition/dietJournal': journalMath,
      '../../../src/nutrition/ManualFoodSheet': { ManualFoodSheet: 'ManualFoodSheet' },
      '../../../src/nutrition/dietJournalSession': { dietJournalFor: () => journal },
      '../../../src/nutrition/dietWeek': week,
    },
  }).default;
  const world = {
    hooks, pushes, alerts, state, clock, timers, appState, journal, i18n,
    /** Moves the clock to `to` and fires every timer that has come due, in order (each may schedule the next). */
    advanceTo(to) {
      const target = new RealDate(to).getTime();
      for (;;) {
        const due = [...timers].filter(([, t]) => t.due <= target).sort((a, b) => a[1].due - b[1].due)[0];
        if (!due) break;
        timers.delete(due[0]);
        clock.now = new RealDate(due[1].due);
        due[1].fn();
      }
      clock.now = new RealDate(target);
    },
    foreground: () => [...appState.listeners].forEach((listener) => listener('active')),
    background: () => [...appState.listeners].forEach((listener) => listener('background')),
    render: () => h.expand(hooks.render(screen)),
    async show() { world.render(); hooks.focus(); await h.settle(); return world.render(); },
    days: (tree) => h.nodes(tree).filter((n) => n.type === 'Pressable' && /^\w+day, \w+ \d+, \d{4}/.test(n.props.accessibilityLabel ?? '')),
    /** The date the journal area is about, from its label: "Meal journal, Monday, November 23, 2026". */
    journalDate: (tree) => h.nodes(tree).find((n) => /^Meal journal, /.test(n.props?.accessibilityLabel ?? '')).props.accessibilityLabel.replace('Meal journal, ', ''),
    header: (tree) => h.nodes(tree).find((n) => n.type === 'TabTopBar'),
    action: (tree) => h.nodes(world.header(tree).props.trailing).find((n) => n.type === 'Pressable'),
    /** The toggle: the one Pressable that switches Left and Eaten. */
    toggles: (tree) => h.nodes(tree).filter((n) => n.type === 'Pressable' && /^Switches /.test(n.props.accessibilityHint ?? '')),
    foodRows: (tree) => h.nodes(tree).filter((n) => n.type === 'Pressable' && n.props.accessibilityHint === 'Edit, copy or delete food'),
    button: (tree, label) => h.byLabel(tree, label),
    input: (tree) => h.nodes(tree).find((n) => n.type === 'TextInput'),
    cardTexts: (tree) => h.texts(world.toggles(tree)[0]),
  };
  return world;
}

test('Diet shows seven real days with today selected first, and pressing a day selects it and moves the journal date', async () => {
  const world = dietWorld();
  let tree = await world.show();
  assert.equal(world.header(tree).props.title, 'Diet');
  let days = world.days(tree);
  assert.equal(days.length, 7);
  assert.deepEqual(days.map((d) => d.props.accessibilityLabel.split(',')[0]),
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
  assert.deepEqual(days.map((d) => h.texts(d)[1]), ['23', '24', '25', '26', '27', '28', '29']);
  assert.deepEqual(days.map((d) => h.texts(d)[0]), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.ok(days[0].props.accessibilityLabel.endsWith('today')); // 23 Nov 2026 is a Monday
  assert.deepEqual(days.map((d) => d.props.accessibilityState.selected), [true, false, false, false, false, false, false]);
  assert.equal(world.journalDate(tree), 'Monday, November 23, 2026');

  days[3].props.onPress();
  tree = world.render();
  days = world.days(tree);
  assert.deepEqual(days.map((d) => d.props.accessibilityState.selected), [false, false, false, true, false, false, false]);
  assert.equal(world.journalDate(tree), 'Thursday, November 26, 2026');
  // The selected day is drawn in the capsule style, the others are not.
  assert.notDeepEqual(h.plain(days[3].props.style({ pressed: false })), h.plain(days[1].props.style({ pressed: false })));
  assert.equal(world.state.fetches, 1); // picking a day does not reload the goals
});

test('Turkish: loading and unavailable goals are spoken in Turkish, with no English status words', async () => {
  const slow = h.deferred();
  const world = dietWorld({ fetchGoals: () => slow.promise, savedLanguage: 'tr' });
  await world.i18n.languageStore.hydrate();
  let tree = await world.show();
  assert.equal(world.header(tree).props.title, 'Beslenme');
  const spoken = (t) => h.nodes(t).map((n) => n.props?.accessibilityLabel ?? '').filter((label) => label.startsWith('Kalori'));
  assert.ok(h.texts(tree).includes('Hedeflerin yükleniyor…'));
  assert.ok(spoken(tree).some((label) => label.includes('Günlük hedef: yükleniyor.')), spoken(tree).join(' | '));
  assert.ok(spoken(tree).some((label) => label.includes('Protein yükleniyor.')));
  for (const label of spoken(tree)) assert.doesNotMatch(label, /loading|unavailable|Daily target/);

  slow.reject(new Error('Offline'));
  await h.settle();
  tree = world.render();
  assert.ok(h.texts(tree).join(' ').includes('Hedeflerin yüklenemedi. Offline'));
  assert.ok(spoken(tree).some((label) => label.includes('Günlük hedef: kullanılamıyor.')), spoken(tree).join(' | '));
  for (const label of spoken(tree)) assert.doesNotMatch(label, /loading|unavailable|Daily target/);
});

test('switching EN -> TR -> EN keeps the picked day, the Left/Eaten mode and the machine dates', async () => {
  const world = dietWorld({ savedLanguage: 'en', entries: seeded() });
  await world.i18n.languageStore.hydrate();
  let tree = await world.show();
  const days = (t) => h.nodes(t).filter((n) => n.type === 'Pressable' && n.props.accessibilityState?.selected !== undefined);
  const selectedIndex = (t) => days(t).findIndex((d) => d.props.accessibilityState.selected);
  // The Left/Eaten toggle in either language (its hint names the switch).
  const card = (t) => h.texts(h.nodes(t).find((n) => n.type === 'Pressable' && /^(Switches|Kalori, protein)/.test(n.props.accessibilityHint ?? '')));
  const journalLabel = (t) => h.nodes(t).find((n) => /^(Meal journal|Öğün günlüğü), /.test(n.props?.accessibilityLabel ?? '')).props.accessibilityLabel;
  assert.equal(days(tree).length, 7);
  days(tree)[1].props.onPress(); // Tuesday 24 Nov
  tree = world.render();
  world.toggles(tree)[0].props.onPress(); // Left -> Eaten
  tree = world.render();
  assert.equal(selectedIndex(tree), 1);
  assert.equal(journalLabel(tree), 'Meal journal, Tuesday, November 24, 2026');
  const eatenEn = card(tree);
  assert.ok(eatenEn.includes('Eaten'));
  assert.ok(eatenEn.includes('130'), `Tuesday's eaten calories: ${eatenEn.join(' | ')}`);
  const fetches = world.state.fetches;

  assert.equal(await world.i18n.languageStore.setPreference('tr'), true);
  tree = world.render();
  assert.equal(world.header(tree).props.title, 'Beslenme');
  assert.equal(selectedIndex(tree), 1, 'the picked day is kept');
  assert.equal(journalLabel(tree), 'Öğün günlüğü, 24 Kasım 2026 Salı');
  assert.deepEqual(days(tree).map((d) => h.texts(d)[0]), ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']);
  assert.deepEqual(days(tree).map((d) => h.texts(d)[1]), ['23', '24', '25', '26', '27', '28', '29']);
  const eatenTr = card(tree);
  assert.ok(eatenTr.includes('Yenen'), `still on Eaten: ${eatenTr.join(' | ')}`);
  // Same numbers: only the words differ.
  assert.deepEqual(eatenTr.filter((text) => /\d/.test(text)), eatenEn.filter((text) => /\d/.test(text)));

  assert.equal(await world.i18n.languageStore.setPreference('en'), true);
  tree = world.render();
  assert.equal(selectedIndex(tree), 1);
  assert.equal(journalLabel(tree), 'Meal journal, Tuesday, November 24, 2026');
  assert.deepEqual(card(tree), eatenEn, 'same numbers and mode as before the switches');
  assert.equal(world.state.fetches, fetches, 'a language switch does not reload the goals');
});

test('there is no separate Today / date caption under the week selector, no counter, no streak', async () => {
  const world = dietWorld();
  const tree = await world.show();
  assert.doesNotMatch(h.texts(tree).join(' | '), /Today ·|Yesterday ·|Tomorrow ·|Daily nutrition|Energy logged|streak|entries/i);
  assert.ok(!h.nodes(tree).some((n) => n.props?.testID === 'meal-context'));
});

test('"today" follows the signed-in user timezone, and a new week after midnight drops an old pick', async () => {
  // 22:30 UTC on Sunday is already Monday in Istanbul.
  const istanbul = dietWorld({ now: '2026-11-22T22:30:00Z' });
  let tree = await istanbul.show();
  assert.equal(istanbul.journalDate(tree), 'Monday, November 23, 2026');
  assert.equal(istanbul.days(tree)[0].props.accessibilityState.selected, true);

  const utc = dietWorld({ user: { id: 'u2', timezone: 'UTC' }, now: '2026-11-22T22:30:00Z' });
  tree = await utc.show();
  assert.equal(utc.journalDate(tree), 'Sunday, November 22, 2026');
  assert.equal(utc.days(tree)[6].props.accessibilityState.selected, true);

  // The app stays open past Sunday: back on focus, a pick from the finished week is dropped.
  const world = dietWorld({ now: '2026-11-29T12:00:00Z' });
  tree = await world.show();
  world.days(tree)[1].props.onPress(); // Tuesday 24 Nov
  assert.equal(world.journalDate(world.render()), 'Tuesday, November 24, 2026');
  world.hooks.blur();
  world.clock.now = new Date('2026-11-30T12:00:00Z');
  world.hooks.focus();
  tree = world.render();
  assert.equal(world.journalDate(tree), 'Monday, November 30, 2026');
  assert.equal(world.days(tree)[0].props.accessibilityState.selected, true);
});

test('without food records the card shows only the saved TARGETS under "Calories", and nothing can be toggled', async () => {
  const world = dietWorld();
  const tree = await world.show();
  const texts = h.texts(tree);
  assert.ok(texts.includes('Calories'));
  assert.ok(texts.includes('2400') && texts.includes('180') && texts.includes('260') && texts.includes('70'));
  assert.equal(texts.filter((t) => t === 'Daily target').length, 1, 'the label is stated once, top right');
  assert.equal(texts.filter((t) => t === '2400').length, 1, 'the calorie target is not duplicated beside the label');
  assert.equal(world.toggles(tree).length, 0);
  const spoken = h.nodes(tree).map((n) => n.props?.accessibilityLabel).filter(Boolean).join(' | ');
  assert.match(spoken, /Daily target: 2400 kilocalories\. Protein 180 grams\. Carbs 260 grams\. Fat 70 grams/);
  assert.doesNotMatch([...texts, spoken].join(' | '), /\b(left|remaining|consumed|eaten|streak|burned|completed|energy logged)\b/i);
  assert.ok(!h.nodes(tree).some((n) => n.type === 'Ionicons' && /^(flame|fish|leaf|water|nutrition)$/.test(n.props.name)), 'no decorative rings or header icon');
});

test('missing targets are em dashes, never zeros, and the action invites setting them', async () => {
  const world = dietWorld({ fetchGoals: async () => ({ calorie_goal: null, protein_goal_g: 150, carb_goal_g: null, fat_goal_g: null }) });
  let tree = await world.show();
  const texts = h.texts(tree);
  assert.equal(texts.filter((t) => t === '—').length, 3);
  assert.ok(!texts.includes('0'));
  assert.ok(texts.includes('150'));
  assert.equal(world.action(tree).props.accessibilityLabel, 'Targets');

  const none = dietWorld({ fetchGoals: async () => ({ calorie_goal: null, protein_goal_g: null, carb_goal_g: null, fat_goal_g: null }) });
  tree = await none.show();
  assert.equal(h.texts(tree).filter((t) => t === '—').length, 4);
  assert.equal(none.action(tree).props.accessibilityLabel, 'Set goals');
  assert.ok(h.texts(tree).includes('No daily goals saved yet.'));
});

test('loading keeps the layout; a failure shows a real retry, not "no goals"', async () => {
  const slow = h.deferred();
  const world = dietWorld({ fetchGoals: () => slow.promise });
  let tree = await world.show();
  assert.ok(h.texts(tree).includes('Loading your goals…'));
  assert.equal(h.texts(tree).filter((t) => t === '—').length, 4); // the card is all there
  assert.ok(h.texts(tree).includes('Meal journal'));
  assert.ok(h.nodes(tree).some((n) => /Daily target: loading\./.test(n.props?.accessibilityLabel ?? '')));
  assert.equal(world.action(tree).props.accessibilityLabel, 'Targets');

  slow.reject(new Error('Offline'));
  tree = await (async () => { await h.settle(); return world.render(); })();
  assert.ok(h.texts(tree).join(' ').includes('Could not load your goals. Offline'));
  assert.ok(!h.texts(tree).includes('No daily goals saved yet.'));
  assert.ok(h.nodes(tree).some((n) => /Daily target: unavailable\./.test(n.props?.accessibilityLabel ?? '')));

  // Retry loads again and recovers.
  world.state.fetchGoals = async () => ({ calorie_goal: 2000, protein_goal_g: 150, carb_goal_g: 200, fat_goal_g: 60 });
  h.byLabel(tree, 'Try loading goals again').props.onPress();
  await h.settle();
  tree = world.render();
  assert.ok(h.texts(tree).includes('2000'));
  assert.ok(!h.texts(tree).join(' ').includes('Could not load'));
  assert.equal(world.state.fetches, 2);
});

test('returning to Diet re-reads the goals, so an edit made on the goals screen shows up', async () => {
  const world = dietWorld();
  let tree = await world.show();
  assert.ok(h.texts(tree).includes('2400'));
  world.state.fetchGoals = async () => ({ calorie_goal: 2600, protein_goal_g: 190, carb_goal_g: 300, fat_goal_g: 75 });
  world.hooks.blur();
  world.hooks.focus();
  await h.settle();
  tree = world.render();
  assert.ok(h.texts(tree).includes('2600'));
  assert.ok(!h.texts(tree).includes('2400'));
  assert.equal(world.state.fetches, 2);
});

test('leaving the screen drops an answer still on its way; another account gets its own goals', async () => {
  const late = h.deferred();
  const world = dietWorld({ fetchGoals: () => late.promise });
  world.render();
  world.hooks.focus();
  world.hooks.blur(); // the user left before the answer arrived
  late.resolve({ calorie_goal: 1111, protein_goal_g: 1, carb_goal_g: 1, fat_goal_g: 1 });
  await h.settle();
  assert.ok(!h.texts(world.render()).includes('1111'));

  const account = dietWorld();
  let tree = await account.show();
  assert.ok(h.texts(tree).includes('2400'));
  account.state.user = { id: 'u-other', timezone: 'UTC' };
  account.state.fetchGoals = async () => ({ calorie_goal: null, protein_goal_g: null, carb_goal_g: null, fat_goal_g: null });
  tree = account.render(); // a different account: the previous account's numbers are not shown
  assert.ok(!h.texts(tree).includes('2400'));
});

test('staying focused across midnight advances today by itself, in the account timezone', async () => {
  // 23:59:30 Sunday in Istanbul (20:59:30 UTC): Diet is open and never loses focus.
  const world = dietWorld({ now: '2026-11-22T20:59:30Z' });
  let tree = await world.show();
  assert.equal(world.journalDate(tree), 'Sunday, November 22, 2026');
  assert.equal(world.days(tree)[6].props.accessibilityState.selected, true);
  assert.equal(world.timers.size, 1);

  world.advanceTo('2026-11-22T20:59:59Z');
  assert.equal(world.journalDate(world.render()), 'Sunday, November 22, 2026');

  // The minute boundary after local midnight: today moves to Monday, in a brand-new week.
  world.advanceTo('2026-11-22T21:01:00Z');
  tree = world.render();
  assert.equal(world.journalDate(tree), 'Monday, November 23, 2026');
  assert.equal(world.days(tree)[0].props.accessibilityState.selected, true);
  assert.ok(world.days(tree)[0].props.accessibilityLabel.endsWith('today'));
  assert.equal(world.timers.size, 1); // the next minute's check is already scheduled
  assert.equal(world.state.fetches, 1); // the clock check did not reload the goals

  // The UTC midnight (which is NOT local midnight for this account) never moved the day earlier.
  const utcMidnight = dietWorld({ now: '2026-11-22T20:59:30Z', user: { id: 'u3', timezone: 'Europe/Istanbul' } });
  await utcMidnight.show();
  utcMidnight.advanceTo('2026-11-22T21:00:20Z');
  assert.equal(utcMidnight.journalDate(utcMidnight.render()), 'Monday, November 23, 2026');
});

test('a deliberately picked day survives the clock check; a pick outside the new week falls back to today', async () => {
  const world = dietWorld({ now: '2026-11-25T12:00:00Z' }); // Wednesday
  let tree = await world.show();
  world.days(tree)[4].props.onPress(); // Friday 27
  world.advanceTo('2026-11-25T12:05:00Z'); // minutes pass, same day
  assert.equal(world.journalDate(world.render()), 'Friday, November 27, 2026');
  world.advanceTo('2026-11-26T09:00:00Z'); // the next day, same week
  tree = world.render();
  assert.equal(world.journalDate(tree), 'Friday, November 27, 2026'); // the pick is kept ...
  assert.ok(world.days(tree)[3].props.accessibilityLabel.endsWith('today')); // ... while today moved to Thursday

  // Across the weekend: the picked Friday belongs to the finished week, so today is selected.
  world.advanceTo('2026-11-30T09:00:00Z');
  tree = world.render();
  assert.equal(world.journalDate(tree), 'Monday, November 30, 2026');
  assert.equal(world.days(tree)[0].props.accessibilityState.selected, true);
});

test('returning from the background re-reads the day at once, even before the next minute check', async () => {
  const world = dietWorld({ now: '2026-11-22T12:00:00Z' }); // Sunday
  let tree = await world.show();
  assert.equal(world.journalDate(tree), 'Sunday, November 22, 2026');
  assert.equal(world.appState.listeners.size, 1);

  world.background(); // going to the background does nothing
  assert.equal(world.journalDate(world.render()), 'Sunday, November 22, 2026');

  // The phone slept for two days: timers did not fire, the clock jumped.
  world.clock.now = new Date('2026-11-24T08:00:00Z');
  world.foreground();
  tree = world.render();
  assert.equal(world.journalDate(tree), 'Tuesday, November 24, 2026');
  assert.equal(world.days(tree)[1].props.accessibilityState.selected, true);
  assert.equal(world.state.fetches, 1);

  // Resuming on the same day with a picked date changes nothing.
  world.days(tree)[4].props.onPress();
  world.foreground();
  assert.equal(world.journalDate(world.render()), 'Friday, November 27, 2026');
});

test('the clock timer and AppState listener are removed on blur and on unmount, and refocus starts one of each', async () => {
  const world = dietWorld();
  await world.show();
  assert.equal(world.timers.size, 1);
  assert.equal(world.appState.listeners.size, 1);

  world.hooks.blur();
  assert.equal(world.timers.size, 0);
  assert.equal(world.appState.listeners.size, 0);
  assert.equal(world.appState.removed, 1);
  // An event or timer arriving after blur has nothing left to run.
  world.foreground();
  world.advanceTo('2026-11-24T12:00:00Z');
  assert.equal(world.journalDate(world.render()), 'Monday, November 23, 2026');

  world.hooks.focus();
  assert.equal(world.timers.size, 1);
  assert.equal(world.appState.listeners.size, 1);
  await h.settle();
  assert.equal(world.journalDate(world.render()), 'Tuesday, November 24, 2026'); // refocus re-read the day

  world.hooks.unmount();
  assert.equal(world.timers.size, 0);
  assert.equal(world.appState.listeners.size, 0);
});

test('the week selector is a plain group of date buttons, not a tablist', async () => {
  const world = dietWorld();
  const tree = await world.show();
  assert.ok(!h.nodes(tree).some((n) => n.props?.accessibilityRole === 'tablist' || n.props?.role === 'tablist'));
  const days = world.days(tree);
  assert.equal(days.length, 7);
  days.forEach((day) => {
    assert.equal(day.props.accessibilityRole, 'button');
    assert.match(day.props.accessibilityLabel, /^\w+day, \w+ \d+, \d{4}/);
    assert.equal(typeof day.props.accessibilityState.selected, 'boolean');
  });
});

test('Targets / Set goals sits in the header and opens the existing nutrition goals form, once', async () => {
  const world = dietWorld();
  const tree = await world.show();
  const action = world.action(tree);
  assert.equal(action.props.accessibilityLabel, 'Targets');
  action.props.onPress();
  action.props.onPress(); // a double tap must not stack two copies
  assert.deepEqual(h.plain(world.pushes), ['/profile/nutrition-goals']);
  const fs = require('node:fs');
  const path = require('node:path');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', '(app)', 'profile', 'nutrition-goals.tsx')));
});

// ----------------------------------------------- the meal journal and Add food

test('the meal journal starts empty: no meal categories, no sample foods, and Add food is a full-width button BELOW it', async () => {
  const world = dietWorld();
  const tree = await world.show();
  assert.ok(h.texts(tree).includes('Meal journal'));
  assert.doesNotMatch(h.texts(tree).join(' | '), /Breakfast|Lunch|Dinner|Snacks/);
  assert.equal(world.foodRows(tree).length, 0);
  const order = h.nodes(tree);
  const journal = order.findIndex((n) => /^Meal journal, /.test(n.props?.accessibilityLabel ?? ''));
  const add = order.findIndex((n) => n.props?.accessibilityLabel === 'Add food');
  assert.ok(journal >= 0 && add > journal, 'Add food comes after the journal area');
  // It is not inside the Meal journal heading or the journal area itself.
  assert.ok(!h.nodes(order[journal]).some((n) => n.props?.accessibilityLabel === 'Add food'));
  assert.ok(!h.nodes(order.find((n) => n.props?.accessibilityRole === 'header' && h.texts(n).includes('Meal journal'))).some((n) => n.props?.accessibilityLabel === 'Add food'));
  // Seven days and Add food in the body; Targets in the header.
  assert.equal(order.filter((n) => n.type === 'Pressable').length, 8);
});

test('Add food opens a manual draft on the selected day, cancelling adds nothing', async () => {
  const world = dietWorld();
  let tree = await world.show();
  world.days(tree)[2].props.onPress();
  world.button(world.render(), 'Add food').props.onPress();
  assert.equal(world.alerts.length, 0);
  const sheet = h.nodes(world.render()).find(n => n.type === 'ManualFoodSheet');
  assert.equal(sheet.props.date, '2026-11-25');
  assert.equal(sheet.props.journal, world.journal);
  sheet.props.onClose();
  assert.equal(world.journal.getSnapshot().entries.length, 0);
});


// -------------------------------------------- Left / Eaten with real records

test('with records the whole summary card is ONE button that flips all four numbers together, Left first', async () => {
  const world = dietWorld({ entries: seeded() });
  let tree = await world.show();
  // Oatmeal 380 kcal + chicken 165 kcal x2 = 710 eaten; protein 20+62=82; carbs 60; fat 10+7.2=17.2.
  assert.equal(world.toggles(tree).length, 1);
  let texts = world.cardTexts(tree);
  assert.deepEqual(['1690', '98', '200', '53'].map((v) => texts.includes(v)), [true, true, true, true]);
  assert.equal(texts.filter((t) => t === 'Left').length, 4);
  assert.ok(!texts.includes('Eaten'));
  assert.equal(texts.filter((t) => t === 'Daily target').length, 1, 'one visible label, none under the macros');
  assert.ok(texts.includes('2400 kcal'), 'the denominator keeps its meaning next to that label');
  assert.match(world.toggles(tree)[0].props.accessibilityLabel, /^Calories left: 1690 kilocalories\. Protein left: 98 grams\./);
  assert.equal(world.toggles(tree)[0].props.accessibilityHint, 'Switches calories, protein, carbs and fat to eaten');
  // The card is a single Pressable, with no nested button that could toggle a second time.
  assert.equal(h.nodes(world.toggles(tree)[0]).filter((n) => n.type === 'Pressable').length, 1);

  world.toggles(tree)[0].props.onPress(); // one activation = one change
  tree = world.render();
  texts = world.cardTexts(tree);
  assert.deepEqual(['710', '82', '60', '17'].map((v) => texts.includes(v)), [true, true, true, true]);
  assert.equal(texts.filter((t) => t === 'Eaten').length, 4);
  assert.ok(!texts.includes('Left'));
  assert.equal(texts.filter((t) => t === 'Daily target').length, 1);
  assert.ok(texts.includes('2400 kcal'));
  assert.match(world.toggles(tree)[0].props.accessibilityLabel, /^Calories eaten: 710 kilocalories\./);
  assert.equal(world.toggles(tree)[0].props.accessibilityHint, 'Switches calories, protein, carbs and fat to left');

  world.toggles(tree)[0].props.onPress(); // back to the previous mode; records unchanged
  tree = world.render();
  assert.ok(world.cardTexts(tree).includes('1690'));
  assert.equal(world.journal.getSnapshot().entries.length, 3);
});

test("a food row's kcal is that food's own and does not follow Left / Eaten; goals keep their meaning", async () => {
  const world = dietWorld({ entries: seeded() });
  const tree = await world.show();
  const rows = () => world.foodRows(world.render()).map((r) => h.texts(r).join('|'));
  const before = rows();
  assert.deepEqual(h.plain(before), ['Oatmeal|100 g · 08:30|380 kcal', 'Chicken breast|200 g · 13:10|330 kcal']);
  world.toggles(tree)[0].props.onPress();
  assert.deepEqual(h.plain(rows()), h.plain(before));
  assert.equal(world.state.fetches, 1);
});

test('only the selected day counts; selecting a day without records returns the card to targets only', async () => {
  const world = dietWorld({ entries: seeded() });
  let tree = await world.show();
  world.days(tree)[1].props.onPress(); // Tuesday: only the rice
  tree = world.render();
  assert.equal(world.foodRows(tree).length, 1);
  assert.ok(world.cardTexts(tree).includes('2270')); // 2400 - 130
  world.days(tree)[2].props.onPress(); // Wednesday: nothing eaten
  tree = world.render();
  assert.equal(world.toggles(tree).length, 0);
  assert.equal(world.foodRows(tree).length, 0);
});

test('Left is unknown (a dash), not zero, when the target is missing; Eaten still works; overshoot is plain arithmetic', async () => {
  const world = dietWorld({
    entries: seeded(),
    fetchGoals: async () => ({ calorie_goal: null, protein_goal_g: 50, carb_goal_g: 260, fat_goal_g: 70 }),
  });
  let tree = await world.show();
  let texts = world.cardTexts(tree);
  assert.equal(texts.filter((t) => t === '—').length, 1);
  assert.equal(texts.filter((t) => t === 'Daily target').length, 1);
  assert.ok(texts.includes('Not set'));
  assert.ok(texts.includes('−32'), 'protein 50 - 82 is a real negative'); // no badge, no "over" wording
  assert.doesNotMatch(texts.join(' '), /\bover\b/i);
  assert.match(world.toggles(tree)[0].props.accessibilityLabel, /Calories left: not set\./);
  world.toggles(tree)[0].props.onPress();
  tree = world.render();
  texts = world.cardTexts(tree);
  assert.ok(texts.includes('710'));
  assert.ok(!texts.includes('—'));
});

function editor(world) {
  return foodSheet(h.nodes(world.render()).find(node => node.type === 'ManualFoodSheet').props);
}

test('tapping a food opens portion editing; a valid portion scales that record and the shared totals, source kcal is not re-derived', async () => {
  const world = dietWorld({ entries: seeded() });
  let tree = await world.show();
  assert.equal(h.nodes(tree).find(n => n.type === 'ManualFoodSheet'), undefined);
  world.foodRows(tree)[0].props.onPress();
  const ui = editor(world);
  assert.ok(ui.field('Save changes · 380 kcal') && ui.field('Delete'));
  assert.equal(ui.field('Amount consumed (g)').value, '100');
  ui.type('Amount consumed (g)', '50');
  await ui.tap('Save changes · 190 kcal');
  tree = world.render();
  assert.equal(h.nodes(tree).find(n => n.type === 'ManualFoodSheet'), undefined, 'the editor closes after saving');
  // Provider kcal 380 per 100 g -> 190 at 50 g (the macros would suggest 205): scaled, not re-derived.
  assert.equal(h.plain(world.foodRows(tree).map((r) => h.texts(r).join('|')))[0], 'Oatmeal|Manual|50 g · 08:30 · 10P  30C  5F|190 kcal');
  assert.ok(world.cardTexts(tree).includes('1880')); // 2400 - (190 + 330)
});

test('invalid, zero or negative portions are refused and change nothing; Close discards the draft', async () => {
  const world = dietWorld({ entries: seeded() });
  await world.show();
  const before = world.journal.getSnapshot().entries;
  world.foodRows(world.render())[0].props.onPress();
  const ui = editor(world);
  for (const bad of ['0', '-5', '', 'abc', '1e3', '0,0', '999999']) {
    ui.type('Amount consumed (g)', bad);
    assert.equal(ui.field('Save changes').disabled, true);
    await ui.tap('Save changes');
    assert.equal(world.journal.getSnapshot().entries, before);
  }
  ui.type('Amount consumed (g)', '75');
  ui.tap('Close');
  assert.equal(h.nodes(world.render()).find(n => n.type === 'ManualFoodSheet'), undefined);
  assert.equal(world.journal.getSnapshot().entries, before, 'closing never saves');
});

test('Delete removes only the tapped record of that day; other records, other days and the goals stay', async () => {
  const world = dietWorld({ entries: seeded() });
  let tree = await world.show();
  world.foodRows(tree)[1].props.onPress(); // the chicken
  await editor(world).tap('Delete');
  tree = world.render();
  assert.deepEqual(h.plain(world.foodRows(tree).map((r) => h.texts(r)[0])), ['Oatmeal']);
  assert.deepEqual(h.plain(world.journal.getSnapshot().entries.map((e) => e.id)), ['oats', 'other']);
  assert.ok(world.cardTexts(tree).includes('2020')); // 2400 - 380
  assert.equal(world.state.fetches, 1);

  // Deleting the last record of the day returns the card to targets only (nothing is "eaten").
  world.foodRows(tree)[0].props.onPress();
  await editor(world).tap('Delete');
  tree = world.render();
  assert.equal(world.toggles(tree).length, 0);
  assert.equal(world.journal.getSnapshot().entries.length, 1);
});

test('large text: the macros stack inside the card instead of being squeezed', async () => {
  const stacked = async (fontScale) => {
    const world = dietWorld({ fontScale, entries: seeded() });
    const tree = await world.show();
    return h.nodes(world.toggles(tree)[0]).some((n) => Array.isArray(n.props?.style) && n.props.style.some((s) => s?.flexDirection === 'column'));
  };
  assert.equal(await stacked(1), false);
  assert.equal(await stacked(2), true);
});

// ------------------------------------------------------------------ source-level guards

test('Diet uses the light tokens and the existing icon library only, with no new dependency or backend', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  for (const file of ['app/(app)/(tabs)/diet.tsx', 'src/nutrition/DietSummaryCard.tsx', 'src/nutrition/DietHistory.tsx']) {
    const source = h.read(file);
    assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(source, /romanTheme|\.\.\/theme"|useColorScheme|Cal AI|AsyncStorage|SecureStore/i);
    assert.doesNotMatch(source, /fatsecret|camera|barcode|barkod|WebView/i);
  }
  assert.match(h.read('app/(app)/(tabs)/diet.tsx'), /from "@expo\/vector-icons"/);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(!Object.keys(pkg.dependencies).some((name) => /fatsecret|camera|barcode|svg/i.test(name)));
  assert.deepEqual(Object.keys(lightMacro), ['protein', 'carbs', 'fat']);
});

test('only populated meals render and a deletion can be undone for five seconds', async () => {
  const world = dietWorld({ entries: seeded().map(entry => ({ ...entry, meal: 'lunch' })) });
  let tree = await world.show();
  assert.ok(h.texts(tree).includes('Lunch'));
  assert.ok(!h.texts(tree).includes('Dinner'));
  world.foodRows(tree)[0].props.onPress();
  await editor(world).tap('Delete');
  tree = world.render();
  assert.equal(world.foodRows(tree).length, 1);
  await world.button(tree, 'Undo').props.onPress();
  tree = world.render();
  assert.equal(world.foodRows(tree).length, 2);
  world.foodRows(tree)[0].props.onPress();
  await editor(world).tap('Delete');
  assert.ok(world.button(world.render(), 'Undo'));
  world.advanceTo('2026-11-23T10:00:05Z');
  assert.equal(world.button(world.render(), 'Undo'), undefined);
});
