const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./support/load-ts.cjs');

const m = loadTs('src/nutrition/foodMath.ts');
const ctx = (over = {}) => ({
  requestId: 'req-1',
  date: '2026-12-20',
  today: '2026-12-20',
  now: new Date('2026-12-20T09:30:00Z'),
  ...over,
});
const form = (over = {}) => ({ ...m.blankForm('lunch'), ...over });

test('a comma is a decimal separator and blank is not zero', () => {
  assert.deepEqual({ ...m.parseDecimal('12,5') }, { state: 'ok', value: 12.5 });
  assert.deepEqual({ ...m.parseDecimal(',5') }, { state: 'ok', value: 0.5 });
  assert.deepEqual({ ...m.parseDecimal('0') }, { state: 'ok', value: 0 });
  assert.equal(m.parseDecimal('  ').state, 'empty');
  for (const bad of ['-1', '1e2', '1.2.3', '1,2,3', 'abc', '5g', '10001', 'Infinity']) {
    assert.equal(m.parseDecimal(bad).state, 'invalid', bad);
  }
  assert.equal(m.numberOrNull(''), null);
  assert.equal(m.formatInput(12.5, 'tr'), '12,5');
  assert.equal(m.formatInput(12.5, 'en'), '12.5');
  assert.equal(m.formatInput(null, 'en'), '');
});

test('calories come from the macros at 4/4/9, an unknown macro counting as 0 only there', () => {
  assert.equal(m.kcalFromMacros(30, 50, 10), 410);
  assert.equal(m.kcalFromMacros(30, null, null), 120);
  const r = m.resolveForm(form({ protein: '30', carbs: '', fat: '10' }));
  assert.equal(r.totals.calories, 210);
  assert.equal(r.totals.carbs_g, null, 'a blank macro stays unknown in what is stored');
  assert.equal(r.kcalSource, 'computed');
  assert.equal(r.canSubmit, true);
});

test('a typed calorie figure is kept as typed and marked manual', () => {
  const r = m.resolveForm(form({ manualCalories: true, calories: '523', protein: '30', carbs: '50', fat: '10' }));
  assert.equal(r.totals.calories, 523);
  assert.equal(r.kcalSource, 'manual');
  assert.equal(r.estimate, 410);
});

test('submit needs calories above zero; a zero macro alone does not unlock it', () => {
  assert.equal(m.resolveForm(form()).canSubmit, false);
  assert.ok(m.resolveForm(form()).problems.includes('calories_needed'));
  assert.equal(m.resolveForm(form({ protein: '0' })).canSubmit, false);
  assert.equal(m.resolveForm(form({ manualCalories: true, calories: '0' })).canSubmit, false);
  assert.equal(m.resolveForm(form({ manualCalories: true, calories: '90' })).canSubmit, true);
  assert.equal(m.resolveForm(form({ protein: '12' })).canSubmit, true);
});

test('malformed numbers block submit and are never coerced', () => {
  for (const patch of [{ protein: '1e2' }, { fat: '-3' }, { carbs: '4g' }, { amount: '0' }, { amount: 'x' }]) {
    const r = m.resolveForm(form({ protein: '20', ...patch }));
    assert.equal(r.canSubmit, false, JSON.stringify(patch));
    assert.ok(r.problems.includes('invalid_number'));
  }
});

test('saturated fat over fat and sugar over carbs are refused', () => {
  const a = m.resolveForm(form({ protein: '5', fat: '4', saturated_fat_g: '5' }));
  assert.ok(a.problems.includes('saturated_over_fat'));
  const b = m.resolveForm(form({ protein: '5', carbs: '10', sugar_g: '11' }));
  assert.ok(b.problems.includes('sugar_over_carbs'));
  assert.equal(m.resolveForm(form({ protein: '5', carbs: '10', sugar_g: '10' })).canSubmit, true);
});

test('per 100 g mode scales by the amount eaten and needs an amount', () => {
  const noAmount = m.resolveForm(form({ mode: 'per100', protein: '21', carbs: '0', fat: '1' }));
  assert.ok(noAmount.problems.includes('amount_needed'));
  const r = m.resolveForm(form({ mode: 'per100', protein: '21', carbs: '3', fat: '1', amount: '36' }));
  assert.equal(r.totals.protein_g, 7.56);
  assert.equal(r.totals.carbs_g, 1.08);
  assert.equal(r.reference.protein_g, 21);
  assert.equal(r.amount, 36);
  assert.equal(r.unit, 'g');
  assert.equal(r.canSubmit, true);
  const label = m.resolveForm(form({ mode: 'per100', manualCalories: true, calories: '210', amount: '36' }));
  assert.equal(label.totals.calories, 75.6, 'a label kcal figure scales too, and stays manual');
  assert.equal(label.kcalSource, 'manual');
});

test('the calorie hint: more than 15% off, or a kilojoule slip', () => {
  assert.equal(m.calorieHint(410, 410), 'none');
  assert.equal(m.calorieHint(460, 410), 'none');
  assert.equal(m.calorieHint(500, 410), 'differs');
  assert.equal(m.calorieHint(300, 410), 'differs');
  assert.equal(m.calorieHint(410 * 4.184, 410), 'kilojoules');
  assert.equal(m.calorieHint(410 * 3.5, 410), 'kilojoules');
  assert.equal(m.calorieHint(410 * 4.8, 410), 'kilojoules');
  assert.equal(m.calorieHint(410 * 5, 410), 'differs');
  assert.equal(m.calorieHint(500, 0), 'none', 'nothing to compare with when no macros are entered');
  assert.equal(m.calorieHint(null, 410), 'none');
});

test('the default meal follows the time of day', () => {
  const at = (h, min = 0) => m.defaultMeal(h, min);
  assert.equal(at(3, 59), 'snack');
  assert.equal(at(4), 'breakfast');
  assert.equal(at(10, 59), 'breakfast');
  assert.equal(at(11), 'lunch');
  assert.equal(at(15, 59), 'lunch');
  assert.equal(at(16), 'dinner');
  assert.equal(at(21, 59), 'dinner');
  assert.equal(at(22), 'snack');
  assert.equal(at(0), 'snack');
});

test('typing a name turns Save to My foods on, clearing it turns it off, the user can still switch it off', () => {
  let f = form();
  assert.equal(f.saveFood, false);
  f = m.withName(f, 'O');
  assert.equal(f.saveFood, true);
  f = { ...f, saveFood: false };
  f = m.withName(f, 'Oa');
  assert.equal(f.saveFood, false, 'more typing does not switch it back on');
  f = m.withName(f, '   ');
  assert.equal(f.saveFood, false);
  f = m.withName(f, 'Oats');
  assert.equal(f.saveFood, true, 'a new name after clearing is a new decision');
});

test('the create request: time only for today, the food only when asked, nothing invented', () => {
  const f = form({ name: ' Oats ', protein: '10', carbs: '50', fat: '6', saveFood: true });
  const r = m.resolveForm(f);
  const today = m.buildNewEntry(f, r, ctx());
  assert.equal(today.name, 'Oats');
  assert.equal(today.log_date, '2026-12-20');
  assert.equal(today.eaten_at, '2026-12-20T09:30:00.000Z');
  assert.equal(today.calories, 294);
  assert.equal(today.kcal_source, 'computed');
  assert.equal(today.fiber_g, null);
  assert.ok(today.save_food && today.save_food.name === 'Oats');

  const past = m.buildNewEntry({ ...f, saveFood: false }, r, ctx({ date: '2026-12-10' }));
  assert.equal(past.log_date, '2026-12-10');
  assert.equal('eaten_at' in past, false, 'a backfilled day sends no time');
  assert.equal('save_food' in past, false);

  const unnamed = m.buildNewEntry(form({ protein: '10' }), m.resolveForm(form({ protein: '10' })), ctx());
  assert.equal(unnamed.name, null);
});

test('saving a per-100 food stores the label figures, not the portion', () => {
  const f = form({ name: 'Skyr', mode: 'per100', protein: '11', carbs: '4', fat: '0,2', amount: '150', saveFood: true });
  const saved = m.foodToSave(f, m.resolveForm(f));
  assert.equal(saved.ref_amount, 100);
  assert.equal(saved.ref_unit, 'g');
  assert.equal(saved.protein_g, 11);
  assert.equal(m.foodToSave({ ...f, saveFood: false }, m.resolveForm(f)), null);
  assert.equal(m.foodToSave({ ...f, name: '' }, m.resolveForm(f)), null);
});

test('logging a saved food again scales it to the amount', () => {
  const food = {
    id: 'f1', name: 'Yoghurt', brand: null, ref_amount: 100, ref_unit: 'g', calories: 97, protein_g: 9,
    carbs_g: 4, fat_g: 5, fiber_g: null, sugar_g: null, saturated_fat_g: null, salt_g: 0.1,
    kcal_source: 'manual', is_favorite: false, last_amount: 250, created_at: '',
  };
  assert.equal(m.quickAmount(food), 250);
  assert.equal(m.quickAmount({ ...food, last_amount: null }), 100);
  const e = m.entryFromFood(food, 250, 'snack', ctx());
  assert.equal(e.calories, 242.5);
  assert.equal(e.protein_g, 22.5);
  assert.equal(e.fiber_g, null);
  assert.equal(e.user_food_id, 'f1');
  assert.equal(e.meal, 'snack');
});

test('editing an entry sends only what changed and keeps unknowns unknown', () => {
  const entry = {
    id: 'e1', meal: 'lunch', log_date: '2026-12-20', eaten_at: null, name: 'Rice', amount: null, unit: null,
    calories: 410, protein_g: 30, carbs_g: 50, fat_g: 10, fiber_g: null, sugar_g: null, saturated_fat_g: null,
    salt_g: null, kcal_source: 'computed', user_food_id: null, created_at: '',
  };
  const draft = m.draftFromEntry(entry, 'en');
  assert.equal(draft.manualCalories, false);
  assert.equal(m.resolveEntryEdit(entry, draft).canSave, false, 'no change, nothing to save');

  const renamed = m.resolveEntryEdit(entry, { ...draft, name: 'Brown rice' });
  assert.deepEqual({ ...renamed.patch }, { name: 'Brown rice' });

  const macros = m.resolveEntryEdit(entry, { ...draft, protein: '40' });
  assert.equal(macros.patch.protein_g, 40);
  assert.equal(macros.patch.calories, 450, 'an estimate follows the macros');
  assert.equal(macros.patch.kcal_source, 'computed');

  const typed = m.resolveEntryEdit(entry, { ...draft, manualCalories: true, calories: '500' });
  assert.equal(typed.patch.calories, 500);
  assert.equal(typed.patch.kcal_source, 'manual');

  const cleared = m.resolveEntryEdit(entry, { ...draft, carbs: '' });
  assert.equal(cleared.patch.carbs_g, null);
  assert.equal(cleared.patch.calories, 210);

  const moved = m.resolveEntryEdit(entry, { ...draft, meal: 'dinner' });
  assert.deepEqual({ ...moved.patch }, { meal: 'dinner' });
});

test('an older zero-calorie entry can be renamed or moved but not re-saved with nothing', () => {
  const entry = {
    id: 'z', meal: 'snack', log_date: '2026-12-20', eaten_at: null, name: 'Water', amount: null, unit: null,
    calories: 0, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null, sugar_g: null,
    saturated_fat_g: null, salt_g: null, kcal_source: 'manual', user_food_id: null, created_at: '',
  };
  const draft = m.draftFromEntry(entry, 'en');
  assert.equal(draft.manualCalories, true);
  const rename = m.resolveEntryEdit(entry, { ...draft, name: 'Sparkling water' });
  assert.equal(rename.canSave, true);
  assert.equal(rename.problems.length, 0);
  const move = m.resolveEntryEdit(entry, { ...draft, meal: 'lunch' });
  assert.equal(move.canSave, true);
  assert.equal(m.resolveEntryEdit(entry, { ...draft, calories: '' }).canSave, false);
});

test('undoing a delete recreates the entry as it was; undoing an edit patches it back', () => {
  const entry = {
    id: 'e1', meal: 'dinner', log_date: '2026-12-19', eaten_at: '2026-12-19T17:00:00Z', name: 'Soup',
    amount: 300, unit: 'ml', calories: 120, protein_g: 5, carbs_g: null, fat_g: 4, fiber_g: null, sugar_g: null,
    saturated_fat_g: null, salt_g: 0, kcal_source: 'manual', user_food_id: 'f9', created_at: '',
  };
  const back = m.recreateEntry(entry, 'req-2');
  assert.equal(back.request_id, 'req-2');
  assert.equal(back.log_date, '2026-12-19');
  assert.equal(back.eaten_at, '2026-12-19T17:00:00Z');
  assert.equal(back.carbs_g, null);
  assert.equal(back.salt_g, 0);
  const patch = m.patchBackTo(entry);
  assert.equal(patch.name, 'Soup');
  assert.equal(patch.carbs_g, null);
  assert.equal(patch.calories, 120);
  assert.equal(patch.meal, 'dinner');
});

test('goal impact: unknown totals give an empty bar, not a guess', () => {
  assert.deepEqual({ ...m.goalImpact(96, 42, 180) }, { before: 96, after: 138, goal: 180, fraction: 138 / 180 });
  assert.equal(m.goalImpact(200, 50, 180).fraction, 1);
  assert.equal(m.goalImpact(null, 50, 180).after, null);
  assert.equal(m.goalImpact(null, 50, 180).fraction, 0);
  assert.equal(m.goalImpact(10, null, 180).after, null);
  assert.equal(m.goalImpact(10, 5, null).fraction, 0);
});

const savedFood = (over = {}) => ({
  id: 'f1', name: 'Yoghurt', brand: null, ref_amount: 100, ref_unit: 'g', calories: 97, protein_g: 9, carbs_g: 4,
  fat_g: 5, fiber_g: null, sugar_g: null, saturated_fat_g: null, salt_g: 0.1, kcal_source: 'manual',
  is_favorite: false, last_amount: 250, created_at: '', ...over,
});

test('a saved food in grams opens per 100 with its last amount, and logs the same numbers as the quick add', () => {
  const food = savedFood();
  const f = m.formFromFood(food, 'snack', 'en');
  assert.equal(f.mode, 'per100');
  assert.equal(f.amount, '250');
  assert.equal(f.protein, '9');
  assert.equal(f.calories, '97');
  assert.equal(f.manualCalories, true);
  const r = m.resolveForm(f);
  const quick = m.entryFromFood(food, 250, 'snack', ctx());
  assert.equal(r.totals.calories, quick.calories);
  assert.equal(r.totals.protein_g, quick.protein_g);
  assert.equal(r.totals.salt_g, quick.salt_g);
  assert.equal(r.totals.fiber_g, null);
});

test('a food saved per 250 g is shown per 100, a serving food as totals, Turkish with a comma', () => {
  const big = m.formFromFood(savedFood({ ref_amount: 250, calories: 200, protein_g: 12.5, last_amount: null }), 'lunch', 'tr');
  assert.equal(big.protein, '5');
  assert.equal(big.calories, '80');
  assert.equal(big.amount, '250');
  const serving = m.formFromFood(
    savedFood({ ref_unit: 'serving', ref_amount: 1, last_amount: 2, protein_g: 1.25, calories: 100, kcal_source: 'computed' }), 'lunch', 'tr');
  assert.equal(serving.mode, 'total');
  assert.equal(serving.protein, '2,5');
  assert.equal(serving.amount, '2');
  assert.equal(serving.manualCalories, false);
});

test('a recent food comes back with its last amount and numbers as totals', () => {
  const recent = {
    user_food_id: null, name: 'Toast', amount: 2, unit: 'serving', calories: 154, protein_g: 6, carbs_g: 28, fat_g: 2,
    fiber_g: null, sugar_g: null, saturated_fat_g: null, salt_g: null, kcal_source: 'computed', is_favorite: false, last_logged_on: '2026-12-19',
  };
  const f = m.formFromRecent(recent, 'breakfast', 'en');
  assert.equal(f.mode, 'total');
  assert.equal(f.unit, 'serving');
  assert.equal(f.amount, '2');
  assert.equal(f.manualCalories, false);
  const r = m.resolveForm(f);
  assert.equal(r.totals.calories, 154);
  assert.equal(r.totals.fat_g, 2);
});
