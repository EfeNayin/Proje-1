// The Add food hub and manual form, and the reusable Toast: what is shown, what is disabled, and
// which callbacks each control fires. The rules behind the numbers are in tests/food-math.test.cjs.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');
const h = require('./support/screen-harness.cjs');

const display = loadTs('src/nutrition/dietDisplay.ts');
const journalMath = loadTs('src/nutrition/dietJournal.ts');
const math = loadTs('src/nutrition/foodMath.ts');
const catalogueMath = loadTs('src/nutrition/catalogue.ts');
const { light, lightMacro, lightStatus } = loadTs('src/lightTheme.ts');

const food = (over = {}) => ({
  id: 'f1', name: 'Yoghurt', brand: null, ref_amount: 100, ref_unit: 'g', calories: 97, protein_g: 9, carbs_g: 4,
  fat_g: 5, fiber_g: null, sugar_g: null, saturated_fat_g: null, salt_g: null, kcal_source: 'manual',
  is_favorite: false, last_amount: 250, created_at: '', ...over,
});
const recent = (over = {}) => ({
  user_food_id: null, name: 'Toast', amount: 2, unit: 'serving', calories: 154, protein_g: 6, carbs_g: 28, fat_g: 2,
  fiber_g: null, sugar_g: null, saturated_fat_g: null, salt_g: null, kcal_source: 'computed', is_favorite: false,
  last_logged_on: '2026-12-19', ...over,
});

function hubWorld({ lib = {}, repeat = null } = {}) {
  const hooks = h.createHooks();
  const calls = [];
  const library = {
    recent: [], foods: [], catalogue: [], catalogueError: false, savedIds: new Set(), loading: false, error: null,
    actionError: null, searching: false, saveCatalogueFood: async (id) => { calls.push(['saveCatalogue', id]); return true; },
    reload: () => calls.push(['reload']), setFavorite: async (id, value) => { calls.push(['favorite', id, value]); return true; },
    removeFood: async (id) => { calls.push(['remove', id]); return true; }, ...lib,
  };
  const seen = [];
  const Hub = h.loadFile('src/nutrition/FoodHub.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      '../lightTheme': { light, lightMacro, lightStatus },
      './dietDisplay': display,
      './dietJournal': journalMath,
      './foodMath': math,
      './catalogue': catalogueMath,
      './useFoodLibrary': { useFoodLibrary: (tab, query) => { seen.push([tab, query]); return { ...library, searching: query.trim() !== '' }; } },
    },
  }).FoodHub;
  const props = {
    busy: false, repeat,
    onManual: () => calls.push(['manual']), onRepeat: () => calls.push(['repeat']),
    onOpenFood: (f) => calls.push(['openFood', f.id]), onOpenRecent: (r) => calls.push(['openRecent', r.name]),
    onAddFood: (f) => calls.push(['addFood', f.id]), onAddRecent: (r) => calls.push(['addRecent', r.name]),
  };
  return { hooks, calls, seen, tree: () => h.expand(hooks.render(Hub, props)), props };
}

test('the hub has exactly three tiles: Manual works, Barcode and AI are disabled and say Later; there is no macros-only tile', () => {
  const w = hubWorld();
  const tree = w.tree();
  const resolved = (n) => (typeof n.props.style === 'function' ? n.props.style({ pressed: false }) : n.props.style);
  const tiles = h.nodes(tree).filter((n) => n.props?.style && [resolved(n)].flat(Infinity).some((s) => s?.minHeight === 102));
  assert.equal(tiles.length, 3);
  assert.deepEqual(h.plain(tiles.map((t) => t.props.accessibilityLabel)), ['Manual', 'Barcode, coming later', 'AI, coming later']);
  const manual = h.byLabel(tree, 'Manual');
  assert.equal(typeof manual.props.onPress, 'function');
  const barcode = h.byLabel(tree, 'Barcode, coming later');
  const ai = h.byLabel(tree, 'AI, coming later');
  for (const later of [barcode, ai]) {
    assert.equal(later.props.accessibilityState.disabled, true);
    assert.equal(later.props.onPress, undefined);
    assert.ok(h.texts(later).includes('Later'));
  }
  assert.ok(h.texts(barcode).includes('Barcode') && h.texts(ai).includes('AI'));
  assert.doesNotMatch(h.texts(tree).join(' | '), /Macros only|Soon|Saved only on this device/);
  manual.props.onPress();
  assert.deepEqual(h.plain(w.calls), [['manual']]);
});

test('Recent, Favorites, My foods and Basic foods are tabs; a saved food can be starred and removed, an unsaved recent one cannot', () => {
  const w = hubWorld({ lib: { recent: [recent(), recent({ user_food_id: 'f1', name: 'Yoghurt', is_favorite: true })] } });
  let tree = w.tree();
  const tabs = h.nodes(tree).filter((n) => n.props?.accessibilityRole === 'tab');
  assert.deepEqual(h.plain(tabs.map((t) => t.props.accessibilityLabel)), ['Recent', 'Favorites', 'My foods', 'Basic foods']);
  assert.equal(tabs[0].props.accessibilityState.selected, true);
  assert.equal(h.nodes(tree).filter((n) => /^Favorite · /.test(n.props?.accessibilityLabel ?? '')).length, 1, 'only the saved food can be starred');
  const star = h.byLabel(tree, 'Favorite · Yoghurt');
  assert.equal(star.props.accessibilityState.selected, true);
  star.props.onPress();
  assert.deepEqual(h.plain(w.calls.pop()), ['favorite', 'f1', false]);

  tabs[2].props.onPress();
  tree = w.tree();
  assert.deepEqual(h.plain(w.seen.at(-1)), ['library', '']);
});

test('a row shows the last amount and its numbers; the plus adds it, tapping the row opens it in the form', () => {
  const w = hubWorld({ lib: { recent: [recent()] } });
  const tree = w.tree();
  assert.ok(h.texts(tree).includes('2 serving · 154 kcal · 6P  28C  2F'));
  h.byLabel(tree, 'Add Toast').props.onPress();
  h.byLabel(tree, 'Toast').props.onPress();
  assert.deepEqual(h.plain(w.calls), [['addRecent', 'Toast'], ['openRecent', 'Toast']]);
});

test('saved foods in My foods show their last amount scaled; Remove only exists there', () => {
  const w = hubWorld({ lib: { foods: [food()] } });
  let tree = w.tree();
  // Recent tab (default) lists recent rows, not foods; switch to My foods.
  h.nodes(tree).filter((n) => n.props?.accessibilityRole === 'tab')[2].props.onPress();
  tree = w.tree();
  assert.ok(h.texts(tree).includes('250 g · 243 kcal · 23P  10C  13F'));
  const remove = h.byLabel(tree, 'Remove Yoghurt from My foods');
  remove.props.onPress();
  assert.deepEqual(h.plain(w.calls.pop()), ['remove', 'f1']);
  h.byLabel(tree, 'Add Yoghurt').props.onPress();
  assert.deepEqual(h.plain(w.calls.pop()), ['addFood', 'f1']);
});

test('repeat the same meal from yesterday: shown with its totals, hidden while searching', () => {
  const w = hubWorld({ repeat: { meal: 'Breakfast', count: 2, calories: 320, protein: 11 } });
  const tree = w.tree();
  assert.ok(h.texts(tree).includes('Repeat previous day · Breakfast'));
  assert.ok(h.texts(tree).join('|').includes('2 items · 320 kcal · 11P'));
  const card = h.nodes(tree).find((n) => n.type === 'Pressable' && h.texts(n).includes('Repeat previous day · Breakfast'));
  card.props.onPress();
  assert.deepEqual(h.plain(w.calls), [['repeat']]);
  h.nodes(tree).find((n) => n.type === 'TextInput').props.onChangeText('yog');
  assert.ok(!h.texts(w.tree()).includes('Repeat previous day · Breakfast'));
});

test('a failed load has a real retry; nothing found says so; the busy state disables every action', () => {
  const failed = hubWorld({ lib: { error: 'offline' } });
  const tree = failed.tree();
  assert.match(h.texts(tree).join(' '), /Could not load your foods\.\s+Try again/);
  h.nodes(tree).find((n) => n.type === 'Pressable' && h.texts(n).join(' ').includes('Could not load your foods')).props.onPress();
  assert.deepEqual(h.plain(failed.calls), [['reload']]);

  const empty = hubWorld();
  assert.ok(h.texts(empty.tree()).includes('Your recent foods will appear here.'));

  const busy = hubWorld({ lib: { recent: [recent()] } });
  busy.props.busy = true;
  const t = busy.tree();
  assert.equal(h.byLabel(t, 'Manual').props.disabled, true);
  assert.equal(h.byLabel(t, 'Add Toast').props.disabled, true);
});

// ------------------------------------------------------------------------------- the form

function formWorld(form = math.blankForm('lunch'), over = {}) {
  const hooks = h.createHooks();
  const changes = [];
  const Form = h.loadFile('src/nutrition/FoodForm.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      '../lightTheme': { light, lightMacro },
      './dietJournal': journalMath,
      './foodMath': math,
    },
  }).FoodForm;
  const state = { form, details: false };
  const props = () => ({
    form: state.form, resolved: math.resolveForm(state.form), details: state.details,
    onChange: (next) => { changes.push(next); state.form = next; }, onToggleDetails: () => { state.details = !state.details; },
    ...over,
  });
  const self = {
    state, changes,
    tree: () => h.expand(hooks.render(Form, props())),
    type: (label, value) => h.byLabel(self.tree(), label).props.onChangeText(value),
  };
  return self;
}
const form = (formState) => formWorld(formState);

test('Save to My foods is off and disabled with no name; typing a name turns it on, and the user can turn it off', () => {
  const w = form();
  let tree = w.tree();
  const box = () => h.byLabel(w.tree(), 'Save to My foods');
  assert.equal(box().props.disabled, true);
  assert.equal(box().props.accessibilityState.checked, false);
  assert.ok(h.texts(tree).includes('Enter a name to save this food.'));

  w.type('Food name (optional)', 'Oats');
  assert.equal(w.state.form.saveFood, true, 'typing a name switches it on');
  assert.equal(box().props.disabled, false);
  assert.equal(box().props.accessibilityState.checked, true);
  box().props.onPress();
  assert.equal(w.state.form.saveFood, false, 'the user can switch it off');
  w.type('Food name (optional)', 'Oats and milk');
  assert.equal(w.state.form.saveFood, false, 'more typing does not switch it back on');
  w.type('Food name (optional)', '');
  assert.equal(box().props.disabled, true);
});

test('protein comes first; the macros accept a comma; the calorie estimate follows them and is labelled', () => {
  const w = form();
  const order = h.nodes(w.tree()).filter((n) => n.type === 'TextInput').map((n) => n.props.accessibilityLabel);
  assert.deepEqual(h.plain(order.slice(0, 4)), ['Food name (optional)', 'Protein', 'Carbs', 'Fat']);
  w.type('Protein', '12,5');
  w.type('Carbs', '30');
  const tree = w.tree();
  assert.ok(h.texts(tree).includes('170'), '4 × (12.5 + 30)');
  assert.ok(h.texts(tree).includes('From macros (estimate)'));
});

test('typing over the calories keeps the figure, warns softly when it is far from the macros or looks like kilojoules', () => {
  const w = form();
  w.type('Protein', '30');
  w.type('Carbs', '50');
  w.type('Fat', '10');
  h.byLabel(w.tree(), 'Enter manually').props.onPress();
  assert.equal(w.state.form.manualCalories, true);
  assert.equal(w.state.form.calories, '410', 'starts from the estimate, not from a blank');
  w.type('Calories (kcal)', '500');
  assert.ok(h.texts(w.tree()).includes('Macros suggest 410 kcal. Check the units.'));
  w.type('Calories (kcal)', '1715');
  assert.match(h.texts(w.tree()).join(' '), /looks like kilojoules/);
  w.type('Calories (kcal)', '420');
  assert.doesNotMatch(h.texts(w.tree()).join(' '), /Check the units|kilojoules/);
  h.byLabel(w.tree(), 'Calculate').props.onPress();
  assert.equal(w.state.form.manualCalories, false);
});

test('From label · per 100 asks for the amount eaten, offers the amount chips, and shows the scaled calories', () => {
  const w = form(math.blankForm('lunch'));
  h.byLabel(w.tree(), 'From label · per 100').props.onPress();
  assert.equal(w.state.form.mode, 'per100');
  w.type('Protein', '21');
  w.type('Carbs', '3');
  w.type('Fat', '1');
  let tree = w.tree();
  assert.ok(h.texts(tree).includes('Enter how much you ate.'));
  assert.deepEqual(h.plain(['50 g', '100 g', '150 g', '200 g', '250 g'].map((l) => !!h.byLabel(tree, l))), [true, true, true, true, true]);
  h.byLabel(tree, '150 g').props.onPress();
  assert.equal(w.state.form.amount, '150');
  assert.equal(h.byLabel(w.tree(), '150 g').props.accessibilityState.selected, true);
  assert.ok(!h.texts(w.tree()).includes('Enter how much you ate.'));
  h.byLabel(tree, '100 ml').props.onPress();
  assert.equal(w.state.form.unit, 'ml');
});

test('impossible values are explained next to the form', () => {
  const w = form();
  w.type('Protein', '5');
  w.type('Fat', '4');
  h.byLabel(w.tree(), 'Fiber, sugar, saturated fat, salt').props.onPress();
  w.type('Saturated fat', '5');
  assert.ok(h.texts(w.tree()).includes('Saturated fat cannot be more than fat.'));
  w.type('Protein', '4g');
  assert.ok(h.texts(w.tree()).includes('Use numbers only, with up to two decimals.'));
});

// ------------------------------------------------------------------------------------ Toast

function toastWorld(over = {}) {
  const hooks = h.createHooks();
  const timers = new Map();
  let next = 1;
  const dismissed = [];
  const Toast = h.loadFile('src/components/Toast.tsx', {
    globals: {
      React: { createElement: h.createElement },
      setTimeout: (fn, delay) => { const id = next++; timers.set(id, { fn, delay }); return id; },
      clearTimeout: (id) => { timers.delete(id); },
    },
    modules: { '@expo/vector-icons': { Ionicons: 'Ionicons' }, react: hooks.hooks, 'react-native': h.reactNative(), '../lightTheme': { light } },
  });
  const props = { id: 't1', message: 'Added · Lunch', actionLabel: 'Undo', onAction: async () => true, onDismiss: () => dismissed.push(true), ...over };
  return { timers, dismissed, props, tree: () => h.expand(hooks.render(Toast.Toast, props)), TOAST_MS: Toast.TOAST_MS };
}

test('a toast dismisses itself after five seconds, and a new toast restarts the countdown', () => {
  const w = toastWorld();
  w.tree();
  assert.equal(w.TOAST_MS, 5000);
  assert.deepEqual(h.plain([...w.timers.values()].map((t) => t.delay)), [5000]);
  [...w.timers.values()][0].fn();
  assert.equal(w.dismissed.length, 1);

  const second = toastWorld();
  second.tree();
  second.props.id = 't2';
  second.tree();
  assert.equal(second.timers.size, 1, 'the old countdown was cancelled, one new one runs');
});

test('Undo stops the countdown while it runs; a failed Undo keeps the toast, a successful one dismisses it', async () => {
  let works = false;
  const w = toastWorld({ onAction: async () => works });
  let tree = w.tree();
  const action = h.byLabel(tree, 'Undo');
  const running = action.props.onPress();
  tree = w.tree();
  assert.equal(w.timers.size, 0, 'no countdown while the undo is in flight');
  assert.equal(h.byLabel(tree, 'Undo').props.disabled, true);
  await running;
  assert.equal(w.dismissed.length, 0, 'it failed, so the toast stays');
  tree = w.tree();
  assert.equal(w.timers.size, 1, 'and its countdown restarts');
  works = true;
  await h.byLabel(tree, 'Undo').props.onPress();
  assert.equal(w.dismissed.length, 1);
});

test('a toast with no action has no button; an error toast is announced', () => {
  const w = toastWorld({ actionLabel: undefined, onAction: undefined, tone: 'error' });
  const tree = w.tree();
  assert.ok(!h.nodes(tree).some((n) => n.type === 'Pressable'));
  assert.equal(h.nodes(tree).find((n) => n.type === 'Text').props.accessibilityLiveRegion, 'polite');
});

// ------------------------------------------------------------------ basic (USDA) foods

const { chicken, rice } = require('./support/catalogue-fixtures.cjs');

test('Basic foods is its own tab: it lists catalogue foods with a USDA badge, preparation and per-100 g figures', () => {
  const w = hubWorld({ lib: { catalogue: [chicken(), rice()] } });
  let tree = w.tree();
  h.nodes(tree).filter((n) => n.props?.accessibilityRole === 'tab')[3].props.onPress();
  tree = w.tree();
  assert.deepEqual(h.plain(w.seen.at(-1)), ['basic', '']);
  const texts = h.texts(tree);
  assert.ok(texts.includes('Tavuk göğsü, derisiz ve kemiksiz, çiğ'));
  assert.ok(texts.includes('Raw · 120 kcal · 23P  0C  3F · per 100 g'), texts.join(' | '));
  assert.ok(texts.includes('Cooked · 130 kcal · 3P  28C  0F · per 100 g'));
  assert.equal(texts.filter((t) => t === 'USDA').length, 2, 'every row says where it comes from');
  assert.ok(texts.some((t) => /Generic reference foods from USDA/.test(t)), 'the tab says these are not brands or recipes');
});

test('choosing a basic food opens its portion; the plus does not add it in one tap', () => {
  const w = hubWorld({ lib: { catalogue: [chicken()] } });
  w.props.onOpenCatalogue = (f) => w.calls.push(['openCatalogue', f.id]);
  h.nodes(w.tree()).filter((n) => n.props?.accessibilityRole === 'tab')[3].props.onPress();
  const tree = w.tree();
  const opens = h.nodes(tree).filter((n) => n.props?.accessibilityLabel === 'Choose a portion of Tavuk göğsü, derisiz ve kemiksiz, çiğ');
  assert.equal(opens.length, 2, 'the row and its plus both lead to the portion');
  opens.forEach((n) => n.props.onPress());
  assert.deepEqual(h.plain(w.calls), [['openCatalogue', 'c-chicken'], ['openCatalogue', 'c-chicken']]);
  assert.equal(w.calls.some((c) => c[0] === 'addFood' || c[0] === 'addRecent'), false);
});

test('a search shows personal results first and a labelled Basic foods (USDA) section below, never mixed', () => {
  const w = hubWorld({ lib: { foods: [food()], catalogue: [chicken()] } });
  w.props.onOpenCatalogue = (f) => w.calls.push(['openCatalogue', f.id]);
  const search = h.nodes(w.tree()).find((n) => n.props?.placeholder === 'Search my foods');
  search.props.onChangeText('tavuk');
  const tree = w.tree();
  const texts = h.texts(tree);
  const personal = texts.indexOf('Yoghurt');
  const heading = texts.indexOf('Basic foods (USDA)');
  const shared = texts.indexOf('Tavuk göğsü, derisiz ve kemiksiz, çiğ');
  assert.ok(personal >= 0 && heading > personal && shared > heading, texts.join(' | '));
  assert.equal(texts.filter((t) => t === 'USDA').length, 1, 'only the shared row carries the badge');
  // The personal row keeps its own controls; the shared row has no remove (it is not the user's).
  assert.ok(h.byLabel(tree, 'Remove Yoghurt from My foods'));
  assert.equal(h.nodes(tree).some((n) => n.props?.accessibilityLabel === 'Remove Tavuk göğsü, derisiz ve kemiksiz, çiğ from My foods'), false);
});

test('starring a basic food saves it to My foods through the personal-food route and shows the star as set', () => {
  const w = hubWorld({ lib: { catalogue: [chicken(), rice()], savedIds: new Set(['c-rice']) } });
  h.nodes(w.tree()).filter((n) => n.props?.accessibilityRole === 'tab')[3].props.onPress();
  const tree = w.tree();
  const star = h.byLabel(tree, 'Favorite · Tavuk göğsü, derisiz ve kemiksiz, çiğ');
  assert.equal(star.props.accessibilityState.selected, false);
  star.props.onPress();
  assert.deepEqual(h.plain(w.calls.pop()), ['saveCatalogue', 'c-chicken']);
  assert.equal(h.byLabel(tree, 'Favorite · Beyaz pirinç, uzun taneli, yağsız ve tuzsuz pişmiş').props.accessibilityState.selected, true);
});

test('when only the catalogue part of a search fails, the personal results stay and the failure is stated', () => {
  const w = hubWorld({ lib: { foods: [food()], catalogue: [], catalogueError: true } });
  h.nodes(w.tree()).find((n) => n.props?.placeholder === 'Search my foods').props.onChangeText('yog');
  const texts = h.texts(w.tree());
  assert.ok(texts.includes('Yoghurt'));
  assert.ok(texts.includes('Could not load basic foods.'));
});

test('a saved copy of a basic food is marked USDA in My foods, and says edited once its figures are the user\'s own', () => {
  const source = (edited) => ({ edited, provider: 'usda_fdc', provider_record_id: '171077' });
  const w = hubWorld({ lib: { foods: [food({ id: 'f1', name: 'Tavuk', source: source(false) }), food({ id: 'f2', name: 'Pirinç', source: source(true) }), food({ id: 'f3', name: 'Mine', source: null })] } });
  h.nodes(w.tree()).filter((n) => n.props?.accessibilityRole === 'tab')[2].props.onPress();
  const details = h.texts(w.tree()).filter((t) => / kcal /.test(t));
  assert.ok(details[0].endsWith('· USDA'), details[0]);
  assert.ok(details[1].endsWith('· USDA, edited'), details[1]);
  assert.equal(/USDA/.test(details[2]), false);
});
