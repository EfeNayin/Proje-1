// The food-record arithmetic (src/nutrition/dietJournal.ts), the shared record store, and
// History > Diet. There is no food logging in the app yet, so every record here is test data
// handed to the store the way a future logging flow would.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');
const h = require('./support/screen-harness.cjs');

const math = loadTs('src/nutrition/dietJournal.ts');
const store = loadTs('src/nutrition/dietJournalStore.ts');
const week = loadTs('src/nutrition/dietWeek.ts');
const { light, lightMacro } = loadTs('src/lightTheme.ts');

const food = (id, date, name, base, { portion = 100, basePortion = 100, unit = 'g', time = '08:30' } = {}) =>
  ({ id, date, name, time, unit, basePortion, portion, base });
const OATS = { calories: 380, protein: 20, carbs: 60, fat: 10 };

test('changing a portion scales every source value by the same ratio; kcal is never re-derived from macros', () => {
  const entry = food('a', '2026-11-23', 'Oatmeal', OATS, { portion: 150 });
  assert.deepEqual(h.plain(math.entryNutrients(entry)), { calories: 570, protein: 30, carbs: 90, fat: 15 });
  // 20 g protein, 60 g carbs, 10 g fat would give 410 kcal; the provider says 380 and that is what scales.
  assert.equal(math.entryNutrients({ ...entry, portion: 100 }).calories, 380);
  // A base that is not 100: 2 servings of a 0.5-serving source.
  assert.equal(math.entryNutrients(food('b', 'd', 'x', { calories: 100, protein: 0, carbs: 0, fat: 0 }, { basePortion: 0.5, portion: 2 })).calories, 400);
});

test('day totals are summed from the records, so edits and deletes can only move them one way', () => {
  const entries = [food('a', 'd', 'A', OATS), food('b', 'd', 'B', OATS, { portion: 50 })];
  assert.deepEqual(h.plain(math.dayTotals(entries)), { calories: 570, protein: 30, carbs: 90, fat: 15 });
  assert.deepEqual(h.plain(math.dayTotals([])), { calories: 0, protein: 0, carbs: 0, fat: 0 });
});

test('Left is target minus eaten for each nutrient, null without a target; Eaten ignores the target', () => {
  const totals = { calories: 700, protein: 80, carbs: 90, fat: 20 };
  const goals = { calories: 2400, protein: 180, carbs: null, fat: 15 };
  assert.equal(math.summaryValue('left', 'calories', goals, totals), 1700);
  assert.equal(math.summaryValue('left', 'carbs', goals, totals), null);
  assert.equal(math.summaryValue('left', 'fat', goals, totals), -5);
  assert.equal(math.summaryValue('left', 'protein', null, totals), null);
  assert.equal(math.summaryValue('eaten', 'carbs', goals, totals), 90);
  assert.equal(math.summaryValue('eaten', 'protein', null, totals), 80);
  assert.equal(math.formatAmount(null), '—');
  assert.equal(math.formatAmount(-5.4), '−5');
  assert.equal(math.formatAmount(52.8), '53');
});

test('only a positive, finite, bounded number is a portion', () => {
  for (const ok of ['1', '0.5', '1,5', ' 150 ', '100000']) assert.ok(math.parsePortion(ok) > 0, ok);
  for (const bad of ['', '0', '0.0', '-1', 'abc', '1e3', '1.', '.5', 'Infinity', 'NaN', '100001', '1 2']) assert.equal(math.parsePortion(bad), null, bad);
  assert.equal(math.parsePortion('1,5'), 1.5);
});

test('the store: a valid portion changes one record; an invalid one or an unknown id changes nothing; delete is per record', () => {
  const journal = store.createDietJournal();
  assert.equal(journal.getSnapshot().entries.length, 0, 'it starts empty: nothing is invented');
  journal.hydrate({ entries: [food('a', 'd1', 'A', OATS), food('b', 'd1', 'B', OATS), food('c', 'd2', 'C', OATS)] });
  let notifications = 0;
  const off = journal.subscribe(() => { notifications++; });

  assert.equal(journal.updatePortion('a', '250'), true);
  assert.deepEqual(h.plain(journal.getSnapshot().entries.map((e) => e.portion)), [250, 100, 100]);
  const before = journal.getSnapshot();
  assert.equal(journal.updatePortion('a', '0'), false);
  assert.equal(journal.updatePortion('a', '-3'), false);
  assert.equal(journal.updatePortion('missing', '5'), false);
  assert.equal(journal.getSnapshot(), before);
  assert.equal(notifications, 1);

  journal.remove('b');
  assert.deepEqual(h.plain(journal.getSnapshot().entries.map((e) => e.id)), ['a', 'c']);
  journal.remove('missing');
  assert.equal(notifications, 2);
  off();
  journal.remove('a');
  assert.equal(notifications, 2);
});

test('records are per account: asking for another account starts it empty', () => {
  const first = store.dietJournalFor('u1');
  first.hydrate({ entries: [food('a', 'd1', 'A', OATS)] });
  assert.equal(store.dietJournalFor('u1'), first);
  const second = store.dietJournalFor('u2');
  assert.equal(second.getSnapshot().entries.length, 0);
  assert.equal(store.dietJournalFor('u1').getSnapshot().entries.length, 0, 'the earlier account is not kept around');
});

// ------------------------------------------------------------------- History > Diet

function historyWorld({ entries = [], targetSnapshots = {}, now = '2026-11-25T10:00:00Z' } = {}) {
  const hooks = h.createHooks();
  const journal = store.createDietJournal();
  journal.hydrate({ entries, targetSnapshots });
  const card = h.loadFile('src/nutrition/DietSummaryCard.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      'react-native': h.reactNative({ useWindowDimensions: () => ({ fontScale: 1 }) }),
      '../lightTheme': { light, lightMacro },
      './dietJournal': math,
    },
  });
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [new RealDate(now).getTime()])); }
  }
  const screen = h.loadFile('src/nutrition/DietHistory.tsx', {
    globals: { React: { createElement: h.createElement }, Date: FakeDate, Intl },
    modules: {
      react: hooks.hooks,
      'react-native': h.reactNative(),
      '../auth/AuthContext': { useAuth: () => ({ user: { id: 'u1', timezone: 'UTC' } }) },
      '../lightTheme': { light },
      './DietSummaryCard': card,
      './dietJournal': math,
      './dietJournalStore': { dietJournalFor: () => journal },
      './dietWeek': week,
    },
  }).DietHistory;
  return { journal, render: () => h.expand(hooks.render(screen)), toggles: (tree) => h.nodes(tree).filter((n) => /^Switches /.test(n.props?.accessibilityHint ?? '')) };
}

test('History > Diet with no records is an honest empty state: no cards, no zero consumption, no borrowed targets', () => {
  const world = historyWorld();
  const tree = world.render();
  const texts = h.texts(tree);
  assert.ok(texts.includes('No diet history yet'));
  assert.equal(world.toggles(tree).length, 0);
  assert.doesNotMatch(texts.join(' | '), /kcal|\b0\b|Left|Eaten/);
});

test('History > Diet lists days newest first from the same records, with each day\'s own totals and foods', () => {
  const world = historyWorld({
    entries: [
      food('a', '2026-11-24', 'Oatmeal', OATS),
      food('b', '2026-11-25', 'Rice', { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }),
      food('c', '2026-11-24', 'Eggs', { calories: 150, protein: 12, carbs: 1, fat: 10 }, { portion: 200, unit: 'g', time: null }),
    ],
    targetSnapshots: { '2026-11-24': { calories: 2000, protein: 150, carbs: 200, fat: 60 } },
  });
  let tree = world.render();
  const headers = h.nodes(tree).filter((n) => n.props?.accessibilityRole === 'header').map((n) => h.texts(n)[0]);
  assert.deepEqual(h.plain(headers), ['Today · Wed, Nov 25', 'Yesterday · Tue, Nov 24']);
  assert.equal(world.toggles(tree).length, 2);
  // 24 Nov: 380 + 300 = 680 eaten, with that day's own 2000 target -> 1320 left.
  const [today, yesterday] = world.toggles(tree).map((card) => h.texts(card));
  assert.ok(yesterday.includes('1320'));
  assert.equal(yesterday.filter((t) => t === 'Daily target').length, 1, 'one label per card, not under each macro');
  // 25 Nov has no recorded target: Left is unknown for all four numbers, not today's target and not zero.
  assert.equal(today.filter((t) => t === '—').length, 4);
  assert.ok(h.texts(tree).includes('Eggs'));
  assert.ok(h.texts(tree).includes('200 g'));

  // One press flips all four numbers on every card, once.
  world.toggles(tree)[0].props.onPress();
  tree = world.render();
  const flipped = world.toggles(tree).map((card) => h.texts(card));
  assert.equal(flipped[0].filter((t) => t === 'Eaten').length, 4);
  assert.equal(flipped[1].filter((t) => t === 'Eaten').length, 4);
  assert.ok(flipped[1].includes('680') && flipped[0].includes('130'));

  // A portion change or a delete in the shared store shows up here.
  world.journal.updatePortion('a', '200');
  tree = world.render();
  assert.ok(world.toggles(tree)[1] && h.texts(world.toggles(tree)[1]).includes('1060')); // 760 + 300
  world.journal.remove('b');
  tree = world.render();
  assert.equal(world.toggles(tree).length, 1);
});
