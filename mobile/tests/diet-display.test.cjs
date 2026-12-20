// How server food-log data is shown: summary numbers, times, amounts, the transfer banner, the
// History > Diet list, and the food library lists behind the hub.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');
const h = require('./support/screen-harness.cjs');
const { entry } = require('./support/food-server.cjs');

const display = loadTs('src/nutrition/dietDisplay.ts');
const journalMath = loadTs('src/nutrition/dietJournal.ts');
const week = loadTs('src/nutrition/dietWeek.ts');
const { light, lightMacro } = loadTs('src/lightTheme.ts');
const en = h.englishI18n().useI18n();

test('summary numbers keep unknown as null; goals are null when the day has none', () => {
  assert.deepEqual(h.plain(display.totalsToNutrients({ calories: 410, protein_g: null, carbs_g: 50, fat_g: 0 })),
    { calories: 410, protein: null, carbs: 50, fat: 0 });
  assert.equal(display.goalsOf({ source: 'none', calorie_goal: null, protein_goal_g: null, carb_goal_g: null, fat_goal_g: null }), null);
  assert.deepEqual(h.plain(display.goalsOf({ source: 'snapshot', calorie_goal: 2400, protein_goal_g: 180, carb_goal_g: null, fat_goal_g: null })),
    { calories: 2400, protein: 180, carbs: null, fat: null });
});

test('the recorded instant is shown on the account clock; no time, a bad value or a bad zone show none', () => {
  assert.equal(display.clockTime('2026-12-01T05:30:00Z', 'Europe/Istanbul'), '08:30');
  assert.equal(display.clockTime('2026-12-01T05:30:00Z', 'UTC'), '05:30');
  assert.equal(display.clockTime('2026-12-01T05:30:00Z', 'America/Los_Angeles'), '21:30');
  assert.equal(display.clockTime(null, 'UTC'), null);
  assert.equal(display.clockTime('not a time', 'UTC'), null);
  assert.equal(display.clockTime('2026-12-01T05:30:00Z', 'Not/AZone'), null);
});

test('amounts read naturally, and an entry with no amount shows none', () => {
  assert.equal(display.amountText({ amount: 150, unit: 'g' }, en), '150 g');
  assert.equal(display.amountText({ amount: 1.5, unit: 'serving' }, en), '1.5 serving');
  assert.equal(display.amountText({ amount: null, unit: null }, en), '');
  const detail = display.entryDetail(entry('a', '2026-12-01', 'Oats', { calories: 300, protein_g: 10 }, { amount: 100, unit: 'g', eaten_at: '2026-12-01T05:30:00Z' }), en, 'Europe/Istanbul');
  assert.equal(detail, '100 g · 08:30 · 10P  —C  —F');
  assert.equal(display.entryTitle({ name: '  ' }, en), 'Manual entry');
  assert.equal(display.entryTitle({ name: 'Oats' }, en), 'Oats');
});

test('the transfer banner: running, failed with a retry, done with what happened, and nothing when there is nothing to say', () => {
  const totals = (over = {}) => ({ entriesCreated: 0, entriesUnchanged: 0, entriesDeleted: 0, entriesConflicting: 0, entriesAdjusted: 0, foodsCreated: 0, foodsMatched: 0, ...over });
  assert.equal(display.transferNotice({ phase: 'idle' }, en), null);
  assert.deepEqual(h.plain(display.transferNotice({ phase: 'running' }, en)), { text: 'Moving your earlier entries to your account…', retry: false, busy: true, discard: false });
  assert.equal(display.transferNotice({ phase: 'failed', error: 'x' }, en).retry, true);
  assert.match(display.transferNotice({ phase: 'failed', error: 'x' }, en).text, /still safe on this phone/);
  assert.equal(display.transferNotice({ phase: 'done', totals: totals(), localKept: false }, en), null);
  assert.equal(display.transferNotice({ phase: 'done', totals: totals({ entriesUnchanged: 5, entriesDeleted: 2 }), localKept: false }, en), null, 'a re-run that finds everything already there stays quiet');
  assert.equal(display.transferNotice({ phase: 'done', totals: totals({ entriesCreated: 3 }), localKept: false }, en).text, '3 earlier entries are now saved to your account.');
  const kept = display.transferNotice({ phase: 'done', totals: totals({ entriesConflicting: 2, entriesAdjusted: 1 }), localKept: true }, en);
  assert.match(kept.text, /2 had already been changed in your account/);
  assert.match(kept.text, /1 had impossible fat or sugar details/);
  assert.match(kept.text, /The original entries stay on this phone until you delete them\./);
  assert.equal(kept.discard, true, 'the user can delete the kept copy from the banner');
  const discarded = display.transferNotice({ phase: 'done', totals: totals({ entriesConflicting: 2 }), localKept: false }, en);
  assert.match(discarded.text, /The phone copy was deleted\. The original values stay in your account's archive\./);
  assert.equal(discarded.discard, false);
  assert.equal(display.transferNotice({ phase: 'done', totals: totals({ entriesCreated: 3 }), localKept: false }, en).discard, false);
});

// ------------------------------------------------------------------------ History > Diet

function historyWorld({ pages, user = { id: 'u1', timezone: 'Europe/Istanbul' } }) {
  const hooks = h.createHooks();
  const requested = [];
  const History = h.loadFile('src/nutrition/DietHistory.tsx', {
    globals: { React: { createElement: h.createElement }, Date },
    modules: {
      react: hooks.hooks,
      'react-native': h.reactNative(),
      '../api/food': { foodApi: { fetchHistory: async (before) => { requested.push(before ?? null); const page = pages.shift(); if (page instanceof Error) throw page; return page; } } },
      '../auth/AuthContext': { useAuth: () => ({ user }) },
      '../lightTheme': { light },
      './DietSummaryCard': { DietSummaryCard: 'DietSummaryCard' },
      './dietDisplay': display,
      './dietJournal': journalMath,
      './dietWeek': week,
    },
  }).DietHistory;
  const w = { requested, tree: () => h.expand(hooks.render(History)), async show() { w.tree(); await h.settle(); return w.tree(); } };
  return w;
}
const day = (date, entries, goals) => ({
  date, entry_count: entries.length,
  totals: { calories: entries.reduce((s, e) => s + (e.calories ?? 0), 0), protein_g: null, carbs_g: null, fat_g: null },
  goals: goals ?? { source: 'none', calorie_goal: null, protein_goal_g: null, carb_goal_g: null, fat_goal_g: null },
  meals: [{ meal: 'lunch', totals: {}, entries }],
});

test('History > Diet lists the server days newest first, each with only the goals recorded for it', async () => {
  const w = historyWorld({
    pages: [{
      days: [
        day('2026-12-02', [entry('b', '2026-12-02', 'Rice', { calories: 130 })], { source: 'snapshot', calorie_goal: 2400, protein_goal_g: 180, carb_goal_g: null, fat_goal_g: null }),
        day('2026-12-01', [entry('a', '2026-12-01', 'Oats', { calories: 380 })]),
      ],
      next_before: null,
    }],
  });
  const tree = await w.show();
  const cards = h.nodes(tree).filter((n) => n.type === 'DietSummaryCard');
  assert.equal(cards.length, 2);
  assert.equal(cards[0].props.targets.calories, 2400);
  assert.equal(cards[1].props.targets, null, 'a day without recorded goals does not borrow today\'s');
  assert.equal(cards[0].props.totals.calories, 130);
  assert.ok(h.texts(tree).includes('Rice') && h.texts(tree).includes('Oats'));
  assert.ok(h.texts(tree).indexOf('Rice') < h.texts(tree).indexOf('Oats'));
  assert.ok(!h.texts(tree).includes('Show earlier days'), 'no more pages');
});

test('more days are fetched on request, from where the last page ended; a failure keeps what is shown', async () => {
  const w = historyWorld({
    pages: [
      { days: [day('2026-12-02', [entry('b', '2026-12-02', 'Rice', { calories: 130 })])], next_before: '2026-12-02' },
      new Error('offline'),
      { days: [day('2026-11-20', [entry('c', '2026-11-20', 'Soup', { calories: 90 })])], next_before: null },
    ],
  });
  let tree = await w.show();
  const more = () => h.nodes(w.tree()).find((n) => n.type === 'Pressable' && h.texts(n).includes('Show earlier days'));
  more().props.onPress();
  await h.settle();
  tree = w.tree();
  assert.ok(h.texts(tree).includes('Rice'), 'the first page stays');
  assert.ok(h.texts(tree).includes('offline'));
  more().props.onPress();
  await h.settle();
  tree = w.tree();
  assert.ok(h.texts(tree).includes('Soup'));
  assert.deepEqual(h.plain(w.requested), [null, '2026-12-02', '2026-12-02']);
  assert.ok(!more());
});

test('History > Diet: an empty history and a failed first load are honest, with a real retry', async () => {
  const empty = historyWorld({ pages: [{ days: [], next_before: null }] });
  const tree = await empty.show();
  assert.ok(h.texts(tree).includes('No diet history yet'));
  assert.equal(h.nodes(tree).filter((n) => n.type === 'DietSummaryCard').length, 0);

  const failed = historyWorld({ pages: [new Error('offline'), { days: [day('2026-12-01', [entry('a', '2026-12-01', 'Oats', { calories: 380 })])], next_before: null }] });
  let t = await failed.show();
  assert.match(h.texts(t).join(' '), /Your food log could not be loaded\.\s+Try again/);
  h.nodes(t).find((n) => n.type === 'Pressable' && h.texts(n).join(' ').includes('could not be loaded')).props.onPress();
  await h.settle();
  t = failed.tree();
  assert.ok(h.texts(t).includes('Oats'));
});

// ------------------------------------------------------------------------- the library hook

function libraryWorld(api) {
  const hooks = h.createHooks();
  const timers = [];
  const { useFoodLibrary } = h.loadFile('src/nutrition/useFoodLibrary.ts', {
    globals: {
      setTimeout: (fn, delay) => { const t = { fn, delay, live: true }; timers.push(t); return t; },
      clearTimeout: (t) => { if (t) t.live = false; },
    },
    modules: { react: hooks.hooks, '../api/food': { foodApi: api } },
  });
  const args = { tab: 'recentTab', query: '' };
  const w = {
    timers, args,
    render: () => hooks.render(() => useFoodLibrary(args.tab, args.query)),
    async flush() { for (const t of timers.splice(0)) if (t.live) await t.fn(); await h.settle(); return w.render(); },
  };
  return w;
}

test('a search also reads the shared catalogue; if only that part fails the personal results stay; Basic foods lists it; saving marks it', async () => {
  const calls = [];
  let catalogueFails = false;
  const api = {
    recentFoods: async () => [],
    listFoods: async (params) => { calls.push(['foods', params.q ?? null]); return [{ id: 'mine' }]; },
    searchCatalogue: async (params) => {
      calls.push(['catalogue', params.q ?? null, params.limit]);
      if (catalogueFails) throw new Error('catalogue down');
      return [{ id: 'usda-1' }];
    },
    saveCatalogueFood: async (id, favorite) => { calls.push(['save', id, favorite]); return {}; },
    updateFood: async () => ({}), deleteFood: async () => {},
  };
  const w = libraryWorld(api);
  w.args.query = 'tavuk';
  w.render();
  let state = await w.flush();
  assert.equal(state.foods[0].id, 'mine');
  assert.equal(state.catalogue[0].id, 'usda-1');
  assert.equal(state.catalogueError, false);
  assert.deepEqual(calls.slice(0, 2).map((c) => c[0]).sort(), ['catalogue', 'foods']);

  catalogueFails = true;
  w.args.query = 'tavuk c';
  w.render();
  state = await w.flush();
  assert.equal(state.foods[0].id, 'mine', 'the personal results are not lost');
  assert.equal(state.catalogue.length, 0);
  assert.equal(state.catalogueError, true);
  assert.equal(state.error, null, 'a catalogue failure is not a failure of the whole list');

  catalogueFails = false;
  w.args.query = '';
  w.args.tab = 'basic';
  w.render();
  state = await w.flush();
  assert.equal(state.catalogue[0].id, 'usda-1');
  assert.deepEqual(calls.at(-1), ['catalogue', null, 100], 'the whole catalogue, not a search');

  assert.equal(await state.saveCatalogueFood('usda-1'), true);
  assert.deepEqual(calls.at(-1), ['save', 'usda-1', true]);
  assert.equal(w.render().savedIds.has('usda-1'), true);
});

test('the library loads recent foods, favorites and My foods; a search replaces the tab; only the newest answer counts', async () => {
  const calls = [];
  const slow = h.deferred();
  const api = {
    recentFoods: async () => { calls.push('recent'); return [{ name: 'Toast' }]; },
    listFoods: async (params) => {
      calls.push(JSON.stringify(params));
      if (params.q === 'sl') await slow.promise;
      return [{ id: params.q ?? (params.favorite ? 'fav' : 'all') }];
    },
    searchCatalogue: async () => [],
    updateFood: async () => ({}), deleteFood: async () => {},
  };
  const w = libraryWorld(api);
  w.render();
  let state = await w.flush();
  assert.equal(state.recent[0].name, 'Toast');
  w.args.tab = 'favorites';
  w.render();
  state = await w.flush();
  assert.equal(state.foods[0].id, 'fav');
  assert.ok(calls.includes('{"favorite":true,"limit":50}'));

  w.args.query = 'sl';
  w.render();
  const pendingSlow = w.timers.splice(0).find((t) => t.live).fn();
  w.args.query = 'sla';
  w.render();
  await w.flush();
  slow.resolve();
  await pendingSlow;
  await h.settle();
  state = w.render();
  assert.equal(state.foods[0].id, 'sla', 'the older, slower answer was dropped');
  assert.equal(state.searching, true);
});

test('starring changes the list only after the server agreed; a refusal is reported and nothing moves', async () => {
  let refuse = true;
  const api = {
    recentFoods: async () => [{ user_food_id: 'f1', name: 'Yoghurt', is_favorite: false }],
    listFoods: async () => [], deleteFood: async () => {},
    updateFood: async () => { if (refuse) throw new Error('Server error'); return {}; },
  };
  const w = libraryWorld(api);
  w.render();
  let state = await w.flush();
  assert.equal(await state.setFavorite('f1', true), false);
  state = w.render();
  assert.equal(state.recent[0].is_favorite, false);
  assert.equal(state.actionError, 'Server error');
  refuse = false;
  assert.equal(await state.setFavorite('f1', true), true);
  state = w.render();
  assert.equal(state.recent[0].is_favorite, true);
  assert.equal(state.actionError, null);
});

test('a failed load keeps what was shown and reports it; removing a food forgets its link in recents', async () => {
  let fail = false;
  const api = {
    recentFoods: async () => { if (fail) throw new Error('offline'); return [{ user_food_id: 'f1', name: 'Yoghurt', is_favorite: true }]; },
    listFoods: async () => [], updateFood: async () => ({}), deleteFood: async () => {},
  };
  const w = libraryWorld(api);
  w.render();
  let state = await w.flush();
  fail = true;
  state.reload();
  w.render();
  state = await w.flush();
  assert.equal(state.error, 'offline');
  assert.equal(state.loading, false);
  assert.equal(state.recent.length, 1, 'the list that was already shown is kept');
  assert.equal(await state.removeFood('f1'), true);
  state = w.render();
  assert.equal(state.recent[0].user_food_id, null);
  assert.equal(state.recent[0].is_favorite, false);
});
