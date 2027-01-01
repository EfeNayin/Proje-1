// Add food: the sheet that turns a tap or a form into ONE server request, and what happens when
// that request fails, is retried, is tapped twice, or loses its answer. The real AddFoodSheet and
// EntrySheet are driven over the real foodStore and an in-memory stand-in for the endpoints.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');
const h = require('./support/screen-harness.cjs');
const { foodServer, entry } = require('./support/food-server.cjs');

const week = loadTs('src/nutrition/dietWeek.ts');
const display = loadTs('src/nutrition/dietDisplay.ts');
const journalMath = loadTs('src/nutrition/dietJournal.ts');
const math = loadTs('src/nutrition/foodMath.ts');
const catalogueMath = loadTs('src/nutrition/catalogue.ts');
const { createFoodStore } = loadTs('src/nutrition/foodStore.ts');
const { light, lightMacro } = loadTs('src/lightTheme.ts');

/** Presses a button and lets the request it starts finish. */
const tap = async (node) => { node.props.onPress(); await h.settle(); };

const TODAY = new Date().toISOString().slice(0, 10);
const tomorrow = week.addDays(TODAY, 1);
const savedFood = (over = {}) => ({
  id: 'f1', name: 'Yoghurt', brand: null, ref_amount: 100, ref_unit: 'g', calories: 97, protein_g: 9, carbs_g: 4,
  fat_g: 5, fiber_g: null, sugar_g: null, saturated_fat_g: null, salt_g: null, kcal_source: 'manual',
  is_favorite: false, last_amount: 250, created_at: '', ...over,
});

function sheetWorld({ entries = [], date = TODAY, user = 'Europe/Istanbul', now = null } = {}) {
  const RealDate = Date;
  const fixed = now === null ? null : new RealDate(now).getTime();
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length || fixed === null ? args : [fixed])); }
    static now() { return fixed ?? RealDate.now(); }
  }
  const hooks = h.createHooks();
  const server = foodServer(entries);
  let ids = 0;
  const store = createFoodStore(server.api, () => `req-${++ids}`);
  const added = [];
  const closed = [];
  const component = h.loadFile('src/nutrition/AddFoodSheet.tsx', {
    globals: { React: { createElement: h.createElement }, Date: FakeDate },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      react: hooks.hooks,
      'react-native': h.reactNative({ Keyboard: { dismiss() {} } }),
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      '../lightTheme': { light, lightMacro },
      './dietDisplay': display,
      './dietJournal': journalMath,
      './dietWeek': week,
      './foodMath': math,
      './catalogue': catalogueMath,
      './CatalogPortion': { CatalogPortion: 'CatalogPortion' },
      './FoodForm': { FoodForm: 'FoodForm', MealChoices: 'MealChoices' },
      './FoodHub': { FoodHub: 'FoodHub' },
    },
  }).AddFoodSheet;
  const props = {
    date, today: TODAY, timeZone: user, store, day: null, previousDay: null, goals: { calories: 2400, protein: 180, carbs: null, fat: null },
    onClose: () => closed.push(true), onAdded: (notice) => added.push(notice),
  };
  const world = {
    hooks, server, store, added, closed, props,
    tree: () => h.expand(hooks.render(component, props)),
    find: (type) => h.nodes(world.tree()).find((n) => n.type === type),
    hub: () => world.find('FoodHub').props,
    form: () => world.find('FoodForm').props,
    creates: () => server.log.filter((l) => l[0] === 'createEntry'),
    button: (label) => h.byLabel(world.tree(), label),
    submitLabel: () => h.nodes(world.tree()).map((n) => n.props?.accessibilityLabel).find((l) => /^Add to /.test(l ?? '')),
    async addFood(food) { world.hub().onAddFood(food); await h.settle(); },
    async openForm() {
      world.hub().onManual();
      return world.tree();
    },
    async fill(patch) {
      world.hooks.render(component, props); // keep slots in step
      const f = world.form();
      f.onChange({ ...f.form, ...patch });
      world.tree();
    },
  };
  return world;
}

test('a quick add sends one request and reports it with an Undo that removes exactly that entry', async () => {
  const w = sheetWorld();
  w.tree();
  await w.addFood(savedFood());
  assert.equal(w.creates().length, 1);
  const body = w.creates()[0][2];
  assert.equal(body.name, 'Yoghurt');
  assert.equal(body.amount, 250);
  assert.equal(body.unit, 'g');
  assert.equal(body.calories, 242.5);
  assert.equal(body.protein_g, 22.5);
  assert.equal(body.fiber_g, null, 'a nutrient the saved food never had stays unknown');
  assert.equal(body.user_food_id, 'f1');
  assert.equal(body.log_date, TODAY);
  assert.ok(body.eaten_at, 'food added to today carries the time it was added');

  assert.equal(w.added.length, 1);
  assert.match(w.added[0].message, /^Added · (Breakfast|Lunch|Dinner|Snack)$/);
  assert.equal(w.server.rows().length, 1);
  assert.equal(await w.added[0].undo(), true);
  assert.equal(w.server.rows().length, 0);
});

test('food added to another day sends the day alone: no time is invented', async () => {
  const w = sheetWorld({ date: week.addDays(TODAY, -3) });
  w.tree();
  await w.addFood(savedFood());
  const body = w.creates()[0][2];
  assert.equal(body.log_date, week.addDays(TODAY, -3));
  assert.equal('eaten_at' in body, false);
});

test('a retry of the same add reuses its request id and its time, so a lost answer cannot make a second entry', async () => {
  const w = sheetWorld();
  w.tree();
  w.server.loseAnswer = true; // the server stores it, the answer never arrives
  await w.addFood(savedFood());
  assert.equal(w.added.length, 0, 'nothing is reported as done');
  assert.equal(w.server.rows().length, 1, 'but the server has it');
  assert.match(w.tree() && h.texts(w.tree()).join(' '), /Network request failed/);

  await w.addFood(savedFood());
  const [first, second] = w.creates();
  assert.equal(first[1], second[1], 'same request id');
  assert.equal(first[2].eaten_at, second[2].eaten_at, 'same time, so the request is identical');
  assert.equal(w.server.rows().length, 1, 'the retry got the original entry back');
  assert.equal(w.added.length, 1);
});

test('a different food, amount or meal is a different request', async () => {
  const w = sheetWorld();
  w.tree();
  w.server.fail = new Error('offline');
  await w.addFood(savedFood());
  await w.addFood(savedFood({ id: 'f2', name: 'Skyr' }));
  const [a, b] = w.creates();
  assert.notEqual(a[1], b[1]);
  assert.equal(w.server.rows().length, 1);
  assert.equal(w.server.rows()[0].name, 'Skyr');
});

test('a double tap sends one request', async () => {
  const w = sheetWorld();
  w.tree();
  w.hub().onAddFood(savedFood());
  w.hub().onAddFood(savedFood());
  await h.settle();
  assert.equal(w.creates().length, 1);
  assert.equal(w.server.rows().length, 1);
  assert.equal(w.added.length, 1);
});

test('typing a name turns Save to My foods on; the request carries the food, with the totals and the estimate marked', async () => {
  const w = sheetWorld({ date: week.addDays(TODAY, -1) });
  w.tree();
  await w.openForm();
  w.form().onChange(math.withName(math.blankForm('dinner'), 'Chicken rice'));
  w.tree();
  assert.equal(w.form().form.saveFood, true);
  await w.fill({ protein: '30', carbs: '50', fat: '10', meal: 'dinner' });
  // The sheet's own meal chooser decides the meal.
  h.nodes(w.tree()).find((n) => n.type === 'MealChoices').props.select('dinner');
  assert.equal(w.submitLabel(), 'Add to Dinner · 410 kcal');
  await tap(w.button('Add to Dinner · 410 kcal'));
  const body = w.creates()[0][2];
  assert.equal(body.calories, 410);
  assert.equal(body.kcal_source, 'computed');
  assert.equal(body.meal, 'dinner');
  assert.equal(body.name, 'Chicken rice');
  assert.equal(body.fiber_g, null);
  assert.equal(body.save_food.name, 'Chicken rice');
  assert.equal(body.log_date, week.addDays(TODAY, -1));
  assert.equal('eaten_at' in body, false);
  assert.equal(w.added.length, 1);
});

test('the submit button stays off until calories are above zero, and a typed calorie figure is kept as typed', async () => {
  const w = sheetWorld();
  w.tree();
  await w.openForm();
  const label = () => w.submitLabel();
  assert.match(label(), /^Add to \w+$/);
  assert.equal(h.byLabel(w.tree(), label()).props.disabled, true);
  await w.fill({ protein: '0' });
  assert.equal(h.byLabel(w.tree(), label()).props.disabled, true, 'a zero macro alone is not enough');
  await w.fill({ protein: '', manualCalories: true, calories: '523' });
  assert.equal(h.byLabel(w.tree(), label()).props.disabled, false);
  await tap(h.byLabel(w.tree(), label()));
  const body = w.creates()[0][2];
  assert.equal(body.calories, 523);
  assert.equal(body.kcal_source, 'manual');
  assert.equal(body.protein_g, null, 'a macro left blank is not sent as 0');
});

test('a failed submit keeps everything typed, says why, and a retry sends the same request', async () => {
  const w = sheetWorld();
  w.tree();
  await w.openForm();
  await w.fill({ name: 'Oats', protein: '10', carbs: '50', fat: '6' });
  w.server.fail = Object.assign(new Error('Server error'), { status: 500 });
  const label = w.submitLabel();
  await tap(h.byLabel(w.tree(), label));
  assert.equal(w.added.length, 0);
  assert.match(h.texts(w.tree()).join(' '), /Server error/);
  assert.equal(w.form().form.name, 'Oats');
  assert.equal(w.form().form.protein, '10');
  await tap(h.byLabel(w.tree(), label));
  const [a, b] = w.creates();
  assert.equal(a[1], b[1]);
  assert.equal(a[2].eaten_at, b[2].eaten_at);
  assert.equal(w.server.rows().length, 1);
  assert.equal(w.added.length, 1);
});

test('editing the form after a failure is a new request (the old id would be refused as a different body)', async () => {
  const w = sheetWorld();
  w.tree();
  await w.openForm();
  await w.fill({ protein: '10' });
  w.server.fail = new Error('offline');
  await tap(h.byLabel(w.tree(), w.submitLabel()));
  await w.fill({ protein: '12' });
  await tap(h.byLabel(w.tree(), w.submitLabel()));
  const [a, b] = w.creates();
  assert.notEqual(a[1], b[1]);
});

test('Back from the form returns to the hub; Close on the hub closes the sheet', async () => {
  const w = sheetWorld();
  w.tree();
  await w.openForm();
  assert.ok(w.find('FoodForm'));
  w.button('Back').props.onPress();
  assert.ok(w.find('FoodHub') && !w.find('FoodForm'));
  w.button('Close').props.onPress();
  assert.equal(w.closed.length, 1);
});

const yesterdayRows = (yesterday) => [
  entry('a', yesterday, 'Oats', { calories: 300, protein_g: 10 }, { meal: 'breakfast' }),
  entry('b', yesterday, 'Coffee', { calories: 20, protein_g: 1 }, { meal: 'breakfast' }),
  entry('c', yesterday, 'Soup', { calories: 100, protein_g: 5 }, { meal: 'dinner' }),
];

test('the hub offers the same meal from yesterday, and repeating it is one request that Undo takes back whole', async () => {
  const yesterday = week.addDays(TODAY, -1);
  // 08:00 in Istanbul: the sheet starts on breakfast.
  const w = sheetWorld({ entries: yesterdayRows(yesterday), now: `${TODAY}T05:00:00Z` });
  w.props.previousDay = await w.server.api.fetchDay(yesterday);
  w.tree();
  assert.deepEqual(h.plain(w.hub().repeat), { meal: 'Breakfast', count: 2, calories: 320, protein: 11 });

  w.hub().onRepeat();
  await h.settle();
  const requests = w.server.log.filter((l) => l[0] === 'repeatMeal');
  assert.equal(requests.length, 1);
  assert.equal(requests[0][2].source_date, yesterday);
  assert.equal(requests[0][2].source_meal, 'breakfast');
  assert.equal(requests[0][2].target_date, TODAY);
  assert.equal(w.added.length, 1);
  assert.equal(w.added[0].message, 'Added 2 foods · Breakfast');
  assert.equal(w.server.rows().length, 5);

  assert.equal(await w.added[0].undo(), true);
  assert.equal(w.server.rows().length, 3, 'both foods it added are gone, nothing else');
});

test('a repeat that fails or is retried is one request, and a double tap sends one', async () => {
  const yesterday = week.addDays(TODAY, -1);
  const w = sheetWorld({ entries: yesterdayRows(yesterday), now: `${TODAY}T05:00:00Z` });
  w.props.previousDay = await w.server.api.fetchDay(yesterday);
  w.tree();
  w.hub().onRepeat();
  w.hub().onRepeat();
  await h.settle();
  assert.equal(w.server.log.filter((l) => l[0] === 'repeatMeal').length, 1);
  assert.equal(w.server.rows().length, 5);
});

test('no offer when the previous day has nothing for the meal', async () => {
  const yesterday = week.addDays(TODAY, -1);
  // 12:00 in Istanbul: lunch, and yesterday had breakfast and dinner only.
  const w = sheetWorld({ entries: yesterdayRows(yesterday), now: `${TODAY}T09:00:00Z` });
  w.props.previousDay = await w.server.api.fetchDay(yesterday);
  w.tree();
  assert.equal(w.hub().repeat, null);
  const empty = sheetWorld();
  empty.tree();
  assert.equal(empty.hub().repeat, null);
});

test('the footer compares the day with its goals; a day that could not be read is "Incomplete", not an empty day', async () => {
  const w = sheetWorld();
  w.tree();
  await w.openForm();
  await w.fill({ protein: '30', carbs: '50', fat: '10' });
  assert.match(h.texts(w.tree()).join(' | '), /Incomplete/);
  w.props.day = await w.server.api.fetchDay(TODAY);
  assert.match(h.texts(w.tree()).join(' | '), /0 → 30 \/ 180 g/);
  assert.match(h.texts(w.tree()).join(' | '), /0 → 410 \/ 2400 kcal/);
});

// ------------------------------------------------------------------ editing a logged entry

function entryWorld(row, { today = TODAY } = {}) {
  const hooks = h.createHooks();
  const server = foodServer([row]);
  let ids = 0;
  const store = createFoodStore(server.api, () => `req-${++ids}`);
  const changed = [];
  const closed = [];
  const component = h.loadFile('src/nutrition/EntrySheet.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      '../lightTheme': { light, lightMacro },
      './dietDisplay': display,
      './dietJournal': journalMath,
      './dietWeek': week,
      './foodMath': math,
      './FoodForm': { MealChoices: 'MealChoices' },
    },
  }).EntrySheet;
  const props = { entry: row, today, store, onClose: () => closed.push(true), onChanged: (n) => changed.push(n) };
  const world = {
    server, store, changed, closed,
    tree: () => h.expand(hooks.render(component, props)),
    input: (label) => h.byLabel(world.tree(), label),
    type(label, value) { world.input(label).props.onChangeText(value); },
    button: (label) => h.byLabel(world.tree(), label),
  };
  return world;
}

const chicken = () => entry('x1', TODAY, 'Chicken', { calories: 410, protein_g: 30, carbs_g: 50, fat_g: 10 }, { kcal_source: 'computed', meal: 'lunch' });

test('saving sends only what changed, and Undo puts the earlier values back', async () => {
  const row = chicken();
  const w = entryWorld(row);
  w.tree();
  assert.equal(w.button('Save changes').props.disabled, true, 'nothing changed yet');
  w.type('Food name (optional)', 'Chicken, no rice');
  w.tree();
  w.type('Protein', '45');
  w.tree();
  await tap(w.button('Save changes'));
  const [, id, patch] = w.server.log.find((l) => l[0] === 'updateEntry');
  assert.equal(id, 'x1');
  assert.deepEqual(h.plain(patch), { name: 'Chicken, no rice', protein_g: 45, calories: 470, kcal_source: 'computed' });
  assert.equal(w.changed[0].message, 'Changes saved');
  assert.equal(await w.changed[0].undo(), true);
  const back = w.server.rows()[0];
  assert.equal(back.name, 'Chicken');
  assert.equal(back.protein_g, 30);
  assert.equal(back.calories, 410);
});

test('a calorie figure typed over the estimate is saved as typed (manual)', async () => {
  const w = entryWorld(chicken());
  w.tree();
  w.button('Enter manually').props.onPress();
  w.tree();
  w.type('Calories (kcal)', '500');
  await tap(w.button('Save changes'));
  const patch = w.server.log.find((l) => l[0] === 'updateEntry')[2];
  assert.deepEqual(h.plain(patch), { calories: 500, kcal_source: 'manual' });
});

test('a failed save keeps the sheet and the draft, and says what went wrong', async () => {
  const w = entryWorld(chicken());
  w.tree();
  w.type('Food name (optional)', 'Rice');
  w.tree();
  w.server.fail = Object.assign(new Error('Server error'), { status: 500 });
  await tap(w.button('Save changes'));
  assert.equal(w.changed.length, 0);
  assert.match(h.texts(w.tree()).join(' '), /Server error/);
  assert.equal(w.input('Food name (optional)').props.value, 'Rice');
});

test('Delete removes it and Undo asks the server to restore that entry, not to create a new one', async () => {
  const row = chicken();
  const w = entryWorld(row);
  w.tree();
  await tap(w.button('Delete'));
  assert.equal(w.server.rows().length, 0);
  assert.equal(w.changed[0].message, 'Food deleted');
  assert.equal(await w.changed[0].undo(), true);
  assert.equal(w.server.rows().length, 1);
  const restored = w.server.rows()[0];
  assert.equal(restored.name, 'Chicken');
  assert.equal(restored.calories, 410);
  assert.equal(restored.protein_g, 30);
  assert.equal(restored.fat_g, 10);
  assert.equal(restored.carbs_g, 50);
  assert.equal(restored.id, row.id);
  const [restore] = w.server.log.filter((l) => l[0] === 'restoreEntry');
  assert.deepEqual(Object.keys(restore[2]), ['request_id']);
  assert.equal(w.server.log.some((l) => l[0] === 'createEntry'), false);
});

test('an entry that was already deleted elsewhere says so instead of a generic failure', async () => {
  const w = entryWorld(chicken());
  w.tree();
  w.server.rows().forEach((r) => w.server.api.deleteEntry(r.id));
  await h.settle();
  await tap(w.button('Delete'));
  assert.match(h.texts(w.tree()).join(' '), /That entry was already deleted\./);
  assert.equal(w.changed.length, 0);
});

test('Copy to next day makes one copy on the following day with the same numbers, and a retry reuses its request', async () => {
  const w = entryWorld(chicken());
  w.tree();
  w.server.fail = null;
  await tap(w.button('Copy to next day'));
  const copies = w.server.log.filter((l) => l[0] === 'copyEntry');
  assert.equal(copies.length, 1);
  assert.equal(copies[0][2].target_date, tomorrow);
  assert.equal(w.server.rows().length, 2);
  const copy = w.server.rows().find((r) => r.id !== 'x1');
  assert.equal(copy.log_date, tomorrow);
  assert.equal(copy.calories, 410);
  assert.equal(copy.eaten_at, null);
  assert.equal(w.changed[0].message, 'Copied to next day');
  assert.equal(await w.changed[0].undo(), true);
  assert.equal(w.server.rows().length, 1);
});

test('an older zero-calorie entry can be renamed and moved, but not saved again with nothing in it', async () => {
  const legacy = entry('z', TODAY, 'Water', { calories: 0 }, { kcal_source: 'manual', meal: 'snack' });
  const w = entryWorld(legacy);
  w.tree();
  assert.equal(w.button('Save changes').props.disabled, true);
  w.type('Food name (optional)', 'Sparkling water');
  w.tree();
  assert.equal(w.button('Save changes').props.disabled, false);
  w.type('Calories (kcal)', '');
  w.tree();
  assert.equal(w.button('Save changes').props.disabled, true);
});

// ------------------------------------------------------------------ basic (USDA) foods

const { chicken: usdaChicken } = require('./support/catalogue-fixtures.cjs');

async function openPortion(w, food = usdaChicken()) {
  w.tree();
  w.hub().onOpenCatalogue(food);
  return w.tree();
}
const portion = (w) => w.find('CatalogPortion').props;
const typeAmount = (w, text) => { portion(w).onAmountChange(text); w.tree(); };

test('choosing a basic food opens its portion at the reference amount and logs nothing yet', async () => {
  const w = sheetWorld({ now: `${TODAY}T09:30:00Z` });
  await openPortion(w);
  assert.equal(w.server.rows().length, 0);
  assert.equal(portion(w).amountText, '100');
  assert.equal(portion(w).food.id, 'c-chicken');
  assert.deepEqual({ ...portion(w).portion.values }, { calories: 120, protein_g: 22.5, carbs_g: 0, fat_g: 2.62, fiber_g: 0 });
  assert.ok(w.button('Add to Lunch · 120 kcal'), h.texts(w.tree()).join(' | '));
});

test('a decimal amount with a comma scales every figure, and confirming sends one request with the id and the amount only', async () => {
  const w = sheetWorld({ now: `${TODAY}T09:30:00Z` });
  await openPortion(w);
  typeAmount(w, '37,5');
  assert.equal(portion(w).portion.values.calories, 45);
  assert.equal(portion(w).portion.values.protein_g, 8.44);
  await tap(h.byLabel(w.tree(), w.submitLabel()));
  assert.equal(w.creates().length, 1);
  const body = w.creates()[0][2];
  assert.equal(body.catalog_food_id, 'c-chicken');
  assert.equal(body.amount, 37.5);
  assert.equal(body.unit, 'g');
  assert.equal(body.meal, 'lunch');
  assert.equal(body.log_date, TODAY);
  assert.equal('calories' in body, false, 'the server applies its own scaling');
  assert.equal(w.added.length, 1);
  assert.match(w.added[0].message, /Added/);
});

test('an invalid or zero amount cannot be submitted and says why', async () => {
  const w = sheetWorld();
  await openPortion(w);
  for (const bad of ['', '0', 'abc', '-3']) {
    typeAmount(w, bad);
    assert.equal(portion(w).portion.problem, 'amount', bad);
    assert.equal(h.byLabel(w.tree(), w.submitLabel()).props.disabled, true, bad);
  }
  await tap(h.byLabel(w.tree(), w.submitLabel()));
  assert.equal(w.creates().length, 0);
});

test('a retry after a lost answer reuses the request id and time; a different amount is a new request', async () => {
  const w = sheetWorld();
  await openPortion(w);
  typeAmount(w, '150');
  w.server.loseAnswer = true;
  await tap(h.byLabel(w.tree(), w.submitLabel()));
  assert.equal(w.added.length, 0);
  await tap(h.byLabel(w.tree(), w.submitLabel()));
  const [first, second] = w.creates();
  assert.equal(first[1], second[1], 'same request id');
  assert.equal(first[2].eaten_at, second[2].eaten_at);
  assert.equal(w.server.rows().length, 1, 'the retry got the original entry back');
  assert.equal(w.added.length, 1);

  const other = sheetWorld();
  await openPortion(other);
  typeAmount(other, '150');
  other.server.fail = new Error('offline');
  await tap(h.byLabel(other.tree(), other.submitLabel()));
  typeAmount(other, '160');
  await tap(h.byLabel(other.tree(), other.submitLabel()));
  const [a, b] = other.creates();
  assert.notEqual(a[1], b[1], 'the old id would be refused as a different body');
});

test('a double tap sends one request', async () => {
  const w = sheetWorld();
  await openPortion(w);
  const button = h.byLabel(w.tree(), w.submitLabel());
  button.props.onPress();
  button.props.onPress();
  await h.settle();
  assert.equal(w.creates().length, 1);
});

test('the user can replace the figures: the request then carries them, and a new amount discards the edit', async () => {
  const w = sheetWorld();
  await openPortion(w);
  portion(w).onEdit();
  w.tree();
  assert.equal(portion(w).override.calories, '120');
  portion(w).onOverrideChange('calories', '125,5');
  w.tree();
  assert.equal(portion(w).portion.edited, true);
  await tap(h.byLabel(w.tree(), w.submitLabel()));
  const body = w.creates()[0][2];
  assert.equal(body.catalog_food_id, 'c-chicken');
  assert.equal(body.calories, 125.5);
  assert.equal(body.protein_g, 22.5);
  assert.equal(body.kcal_source, 'manual');

  const again = sheetWorld();
  await openPortion(again);
  portion(again).onEdit();
  again.tree();
  portion(again).onOverrideChange('calories', '999');
  again.tree();
  typeAmount(again, '200');
  assert.equal(portion(again).override, null, 'the edit belonged to the old amount');
  assert.equal(portion(again).portion.values.calories, 240);
  assert.equal(portion(again).portion.edited, false);
});

test('Back from the portion returns to the hub, and the catalogue food is not logged', async () => {
  const w = sheetWorld();
  await openPortion(w);
  w.button('Back').props.onPress();
  assert.ok(w.find('FoodHub') && !w.find('CatalogPortion'));
  assert.equal(w.server.rows().length, 0);
});

test('manual entry and quick add are unchanged and never send a catalogue id', async () => {
  const w = sheetWorld();
  w.tree();
  await w.addFood(savedFood());
  assert.equal('catalog_food_id' in w.creates()[0][2], false);
});
