// The basic-food (USDA) catalogue on the phone: scaling with the server's rounding, what the portion
// screen resolves from a typed amount, and the request it builds. The server's own scaling is
// pinned in backend/tests/test_food_catalogue.py; the numbers below are the same cases.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');
const { chicken, rice } = require('./support/catalogue-fixtures.cjs');

const c = loadTs('src/nutrition/catalogue.ts');
const ctx = (over = {}) => ({ requestId: 'req-1', date: '2026-12-20', today: '2026-12-20', now: new Date('2026-12-20T09:30:00Z'), ...over });

test('scaling is exact decimal arithmetic rounded half up to two places, as the server does it', () => {
  assert.equal(c.scaleHalfUp(120, 150, 100), 180);
  assert.equal(c.scaleHalfUp(22.5, 150, 100), 33.75);
  assert.equal(c.scaleHalfUp(22.5, 37.5, 100), 8.44, '8.4375 rounds up');
  assert.equal(c.scaleHalfUp(22.5, 0.5, 100), 0.11, '0.1125 rounds down');
  assert.equal(c.scaleHalfUp(0.5, 1, 100), 0.01, '0.005 is a tie and rounds up, which float rounding gets wrong');
  assert.equal(c.scaleHalfUp(1.005, 100, 100), 1.01);
  assert.equal(c.scaleHalfUp(0, 250, 100), 0, 'a published zero stays zero');
  assert.equal(c.scaleHalfUp(null, 250, 100), null, 'unknown stays unknown');
  assert.equal(c.scaleHalfUp(884, 99999.99, 100), 883999.91, 'the largest amount stays exact');
});

test('a typed amount accepts a comma or a dot and must be above zero', () => {
  for (const [text, amount] of [['150', 150], ['37,5', 37.5], ['37.5', 37.5], [',5', 0.5], ['100,00', 100]]) {
    const p = c.resolvePortion(chicken(), text, null);
    assert.equal(p.amount, amount, text);
    assert.equal(p.canSubmit, true, text);
    assert.equal(p.problem, null, text);
  }
  for (const text of ['', '  ', '0', '0,0', '-5', 'abc', '1e3', '1.2.3', '100001', '5g']) {
    const p = c.resolvePortion(chicken(), text, null);
    assert.equal(p.canSubmit, false, `"${text}" must not submit`);
    assert.equal(p.problem, 'amount', text);
    assert.equal(p.amount, null);
  }
});

test('the preview scales every figure from the catalogue, keeping zero and unknown apart', () => {
  const p = c.resolvePortion(chicken(), '150', null);
  assert.deepEqual({ ...p.values }, { calories: 180, protein_g: 33.75, carbs_g: 0, fat_g: 3.93, fiber_g: 0 });
  assert.equal(p.edited, false);
  const unknownFibre = c.resolvePortion(chicken({ fiber_g: null }), '150', null);
  assert.equal(unknownFibre.values.fiber_g, null);
  assert.equal(unknownFibre.canSubmit, true);
  // Cooked rice is its own food with its own figures, not the dry one.
  assert.equal(c.resolvePortion(rice(), '200', null).values.calories, 260);
});

test('the request carries the catalogue id and the amount only: no figures, no unit but the reference one', () => {
  const food = chicken();
  const body = c.entryFromCatalogue(food, c.resolvePortion(food, '37,5', null), 'lunch', ctx());
  assert.deepEqual({ ...body }, {
    request_id: 'req-1', meal: 'lunch', log_date: '2026-12-20', catalog_food_id: 'c-chicken', amount: 37.5, unit: 'g',
    eaten_at: '2026-12-20T09:30:00.000Z',
  });
  for (const field of ['calories', 'protein_g', 'kcal_source', 'user_food_id', 'save_food', 'name']) {
    assert.equal(field in body, false, `${field} is the server's to fill in`);
  }
  const backfill = c.entryFromCatalogue(food, c.resolvePortion(food, '100', null), 'dinner', ctx({ date: '2026-12-18' }));
  assert.equal('eaten_at' in backfill, false, 'a backfilled day invents no time');
});

test('the same inputs always give the same request body (a retry is the same request)', () => {
  const food = chicken();
  const a = c.entryFromCatalogue(food, c.resolvePortion(food, '150', null), 'lunch', ctx());
  const b = c.entryFromCatalogue(food, c.resolvePortion(food, '150,0', null), 'lunch', ctx());
  assert.deepEqual({ ...a }, { ...b });
});

test('editing the figures sends them, marks the calories as typed, and a blank field stays unknown', () => {
  const food = chicken();
  const seeded = c.seedOverride(c.resolvePortion(food, '100', null).values, 'tr');
  assert.deepEqual({ ...seeded }, { calories: '120', protein_g: '22,5', carbs_g: '0', fat_g: '2,62', fiber_g: '0' });
  assert.equal(c.resolvePortion(food, '100', seeded).edited, false, 'the seeded values are not an edit');

  const mine = { ...seeded, calories: '125', fiber_g: '' };
  const p = c.resolvePortion(food, '100', mine);
  assert.equal(p.edited, true);
  assert.equal(p.canSubmit, true);
  assert.equal(p.values.calories, 125);
  assert.equal(p.values.fiber_g, null);
  const body = c.entryFromCatalogue(food, p, 'lunch', ctx());
  assert.equal(body.catalog_food_id, 'c-chicken');
  assert.equal(body.calories, 125);
  assert.equal(body.fiber_g, null);
  assert.equal(body.kcal_source, 'manual');
});

test('invalid or empty edited figures block submitting instead of being guessed', () => {
  const food = chicken();
  const seeded = c.seedOverride(c.resolvePortion(food, '100', null).values, 'en');
  const bad = c.resolvePortion(food, '100', { ...seeded, protein_g: 'abc' });
  assert.equal(bad.canSubmit, false);
  assert.equal(bad.problem, 'value');
  const nothing = c.resolvePortion(food, '100', { calories: '', protein_g: '', carbs_g: '', fat_g: '', fiber_g: '' });
  assert.equal(nothing.canSubmit, false, 'an entry with no figures at all is not a meal');
});

test('preparation and source labels are present for every kind the catalogue has', () => {
  for (const kind of ['raw', 'dry', 'cooked', 'canned', 'as_sold']) assert.equal(c.preparationKey(kind), `catalogue.prep.${kind}`);
  assert.equal(c.sourceLine(chicken()), 'USDA FoodData Central · SR Legacy 2018-04 · FDC 171077');
});
