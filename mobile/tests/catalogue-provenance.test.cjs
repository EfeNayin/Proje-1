// A food that came from the basic-food catalogue keeps saying so however it is logged again:
// from My foods (one tap or with the amount changed), from Recent, and by undoing a delete.
// The server decides whether the figures were edited, so the phone must also scale the way the
// server does, or untouched USDA figures would be recorded as the user's own.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');

const m = loadTs('src/nutrition/foodMath.ts');
const ctx = { requestId: 'req-1', date: '2026-12-20', today: '2026-12-20', now: new Date('2026-12-20T09:30:00Z') };

const source = (over = {}) => ({ provider: 'usda_fdc', reference: { amount: 100, unit: 'g' }, edited: false, ...over });
const figures = { calories: 252, protein_g: 12.45, carbs_g: 42.71, fat_g: 3.5, fiber_g: 6, sugar_g: null, saturated_fat_g: null, salt_g: null };
const bread = (over = {}) => ({
  id: 'f-bread', name: 'Ekmek', brand: null, ref_amount: 100, ref_unit: 'g', kcal_source: 'manual', is_favorite: true,
  last_amount: null, catalog_food_id: 'c-bread', source: source(), ...figures, carbs_g: 42.7, ...over,
});
const personal = () => bread({ catalog_food_id: null, source: null });
const recent = (over = {}) => ({
  user_food_id: null, catalog_food_id: 'c-bread', name: 'Ekmek', amount: 50, unit: 'g', kcal_source: 'manual',
  is_favorite: false, last_logged_on: '2026-12-19', ...figures, ...over,
});
const entry = (over = {}) => ({
  id: 'e-1', meal: 'lunch', log_date: '2026-12-20', eaten_at: null, name: 'Ekmek', amount: 50, unit: 'g',
  kcal_source: 'manual', user_food_id: null, catalog_food_id: 'c-bread', source: source(), ...figures, ...over,
});
const submit = (form) => m.buildNewEntry(form, m.resolveForm(form), ctx);

test('a saved basic food is scaled exactly as the server scales it (one tap)', () => {
  // 42.7 g per 100 g at 5 g is 2.135: the server rounds half up to 2.14, floating point gives 2.13.
  const body = m.entryFromFood(bread(), 5, 'lunch', ctx);
  assert.equal(body.carbs_g, 2.14);
  assert.equal(body.user_food_id, 'f-bread');
});

test('changing the amount of a saved basic food keeps the link and the exact figures', () => {
  const body = submit({ ...m.formFromFood(bread(), 'lunch', 'tr'), amount: '5' });
  assert.equal(body.user_food_id, 'f-bread');
  assert.equal(body.carbs_g, 2.14);
  assert.equal('catalog_food_id' in body, false, 'the server takes the source from the saved food');
});

test('a form that is no longer that saved food does not claim to be', () => {
  const form = m.formFromFood(bread(), 'lunch', 'en');
  assert.equal(submit({ ...form, unit: 'ml' }).user_food_id, undefined, 'another unit');
  const saving = submit({ ...form, saveFood: true });
  assert.equal(saving.user_food_id, undefined, 'the server refuses user_food_id with save_food');
  assert.ok(saving.save_food);
});

test('an ordinary saved food opened in the form is logged as before, unlinked', () => {
  const body = submit(m.formFromFood(personal(), 'lunch', 'en'));
  assert.equal('user_food_id' in body, false);
  assert.equal('catalog_food_id' in body, false);
});

test('adding a basic food again from Recent keeps its catalogue id', () => {
  assert.equal(m.entryFromRecent(recent(), 'lunch', ctx).catalog_food_id, 'c-bread');
  assert.equal(submit(m.formFromRecent(recent(), 'lunch', 'en')).catalog_food_id, 'c-bread');
});

test('a Recent row that cannot be a catalogue entry is sent without the catalogue id', () => {
  // The server wants an amount in the reference unit with a catalogue id, and never both ids.
  assert.equal('catalog_food_id' in m.entryFromRecent(recent({ amount: null, unit: null }), 'lunch', ctx), false);
  assert.equal('catalog_food_id' in m.entryFromRecent(recent({ user_food_id: 'f-bread' }), 'lunch', ctx), false);
  assert.equal('catalog_food_id' in submit({ ...m.formFromRecent(recent(), 'lunch', 'en'), amount: '' }), false);
  assert.equal('catalog_food_id' in m.entryFromRecent(recent({ catalog_food_id: null }), 'lunch', ctx), false);
});

test('saving a saved basic food again names it as the origin, also with other figures', () => {
  const form = { ...m.formFromFood(bread(), 'lunch', 'en'), saveFood: true };
  for (const changed of [{}, { protein: '20' }, { unit: 'serving', mode: 'total' }]) {
    const body = submit({ ...form, ...changed });
    assert.ok(body.save_food);
    assert.equal(body.origin_food_id, 'f-bread');
    assert.equal('user_food_id' in body, false, 'the server refuses user_food_id with save_food');
    assert.equal('catalog_food_id' in body, false, 'only one origin');
    assert.equal('source' in body || 'source' in body.save_food, false, 'the phone never sends a snapshot');
  }
});

test('saving a Recent basic food names its entry, even once the catalogue row is gone', () => {
  for (const row of [
    recent({ origin_entry_id: 'e-9' }),
    recent({ origin_entry_id: 'e-9', catalog_food_id: null }),
    recent({ origin_entry_id: 'e-9', user_food_id: 'f-bread' }),
  ]) {
    const body = submit({ ...m.formFromRecent(row, 'lunch', 'en'), saveFood: true });
    assert.equal(body.origin_entry_id, 'e-9');
    assert.equal('catalog_food_id' in body, false);
    assert.equal('origin_food_id' in body, false);
  }
});

test('saving with only a catalogue id to go on sends that id', () => {
  const body = submit({ ...m.formFromRecent(recent(), 'lunch', 'en'), saveFood: true });
  assert.ok(body.save_food);
  assert.equal(body.catalog_food_id, 'c-bread');
});

test('an ordinary food being saved names no origin', () => {
  const body = submit({ ...m.formFromFood(personal(), 'lunch', 'en'), saveFood: true });
  for (const key of ['origin_food_id', 'origin_entry_id', 'catalog_food_id']) assert.equal(key in body, false, key);
});

test('logging a Recent food without saving it sends no save-only origin', () => {
  const body = submit(m.formFromRecent(recent({ origin_entry_id: 'e-9', catalog_food_id: null }), 'lunch', 'en'));
  assert.equal('origin_entry_id' in body, false);
  assert.equal('catalog_food_id' in body, false);
});
