const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./support/load-ts.cjs');

const { createFoodStore, createFoodStoreRegistry } = loadTs('src/nutrition/foodStore.ts');

const entry = (id, date = '2026-12-20') => ({ id, log_date: date, meal: 'lunch', name: id });
const dayOf = (date, ids = []) => ({ date, entry_count: ids.length, meals: [], totals: {}, goals: {}, ids });

function fakeApi(over = {}) {
  const calls = [];
  const rows = new Map();
  const api = {
    calls,
    fetchDay: async (date) => {
      calls.push(['fetchDay', date]);
      return dayOf(date, [...rows.values()].filter((e) => e.log_date === date).map((e) => e.id));
    },
    createEntry: async (body) => {
      calls.push(['createEntry', body.request_id]);
      const e = entry(body.request_id, body.log_date);
      rows.set(e.id, e);
      return e;
    },
    updateEntry: async (id, patch) => {
      calls.push(['updateEntry', id]);
      const e = { ...rows.get(id), ...patch };
      rows.set(id, e);
      return e;
    },
    deleteEntry: async (id) => {
      calls.push(['deleteEntry', id]);
      rows.delete(id);
    },
    restoreEntry: async (id, body) => {
      calls.push(['restoreEntry', id, body]);
      const e = entry(id);
      rows.set(e.id, e);
      return e;
    },
    copyEntry: async (id, body) => {
      calls.push(['copyEntry', id, body.request_id]);
      const e = entry('copy-' + id, body.target_date);
      rows.set(e.id, e);
      return e;
    },
    repeatMeal: async (body) => {
      calls.push(['repeatMeal', body.request_id]);
      const e = entry('rep-1', body.target_date);
      rows.set(e.id, e);
      return [e];
    },
    ...over,
  };
  return api;
}
let n = 0;
const ids = () => `id-${++n}`;
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};

test('a write re-reads the day it touched, and the screen shows what the server has', async () => {
  const api = fakeApi();
  const store = createFoodStore(api, ids);
  const result = await store.add({ request_id: 'r1', meal: 'lunch', log_date: '2026-12-20' });
  assert.equal(result.ok, true);
  assert.deepEqual(api.calls, [['createEntry', 'r1'], ['fetchDay', '2026-12-20']]);
  const day = store.getSnapshot().days['2026-12-20'];
  assert.equal(day.status, 'ready');
  assert.deepEqual([...day.day.ids], ['r1']);
  assert.equal(store.getSnapshot().saving, false);
});

test('an edit that moves an entry re-reads both days', async () => {
  const api = fakeApi();
  const store = createFoodStore(api, ids);
  const created = (await store.add({ request_id: 'r1', meal: 'lunch', log_date: '2026-12-20' })).value;
  api.calls.length = 0;
  await store.update(created, { log_date: '2026-12-21' });
  assert.deepEqual(
    api.calls.filter((c) => c[0] === 'fetchDay').map((c) => c[1]).sort(),
    ['2026-12-20', '2026-12-21'],
  );
});

test('a second write while one is running is refused, not queued, so a double tap cannot log twice', async () => {
  const gate = deferred();
  const api = fakeApi({
    createEntry: async (body) => {
      await gate.promise;
      return entry(body.request_id, body.log_date);
    },
  });
  const store = createFoodStore(api, ids);
  const first = store.add({ request_id: 'a', meal: 'lunch', log_date: '2026-12-20' });
  const second = await store.add({ request_id: 'b', meal: 'lunch', log_date: '2026-12-20' });
  assert.equal(second.ok, false);
  assert.equal(second.busy, true);
  assert.equal(store.getSnapshot().saving, true);
  gate.resolve();
  assert.equal((await first).ok, true);
  assert.equal(store.getSnapshot().saving, false);
});

test('a failed write changes nothing on screen and reports the server message and status', async () => {
  const err = Object.assign(new Error('That entry was deleted.'), { status: 410 });
  const api = fakeApi({ createEntry: async () => { throw err; } });
  const store = createFoodStore(api, ids);
  await store.loadDay('2026-12-20');
  const before = store.getSnapshot().days['2026-12-20'];
  const result = await store.add({ request_id: 'r', meal: 'lunch', log_date: '2026-12-20' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'That entry was deleted.');
  assert.equal(result.status, 410);
  assert.equal(store.getSnapshot().days['2026-12-20'], before);
  assert.equal(store.getSnapshot().saving, false);
  assert.equal(api.calls.filter((c) => c[0] === 'fetchDay').length, 1);
});

test('only the newest read of a day counts', async () => {
  const slow = deferred();
  let call = 0;
  const api = fakeApi({
    fetchDay: async (date) => {
      call += 1;
      if (call === 1) {
        await slow.promise;
        return dayOf(date, ['stale']);
      }
      return dayOf(date, ['fresh']);
    },
  });
  const store = createFoodStore(api, ids);
  const first = store.loadDay('2026-12-20');
  await store.loadDay('2026-12-20');
  slow.resolve();
  await first;
  assert.deepEqual([...store.getSnapshot().days['2026-12-20'].day.ids], ['fresh']);
});

test('a failed reload keeps the day that was already read', async () => {
  let fail = false;
  const api = fakeApi({
    fetchDay: async (date) => {
      if (fail) throw new Error('offline');
      return dayOf(date, ['x']);
    },
  });
  const store = createFoodStore(api, ids);
  await store.loadDay('2026-12-20');
  fail = true;
  await store.loadDay('2026-12-20');
  const state = store.getSnapshot().days['2026-12-20'];
  assert.equal(state.status, 'ready');
  assert.equal(state.error, 'offline');
  assert.deepEqual([...state.day.ids], ['x']);
});

test('a first read that fails is "failed", not an empty day', async () => {
  const store = createFoodStore(fakeApi({ fetchDay: async () => { throw new Error('offline'); } }), ids);
  await store.loadDay('2026-12-20');
  const state = store.getSnapshot().days['2026-12-20'];
  assert.equal(state.status, 'failed');
  assert.equal(state.day, null);
});

test('copy and repeat reuse the request id they are given, so a retry is the same request', async () => {
  const api = fakeApi();
  const store = createFoodStore(api, ids);
  const e = entry('e1');
  await store.copy(e, '2026-12-21', 'copy-req');
  await store.copy(e, '2026-12-21', 'copy-req');
  await store.repeat({ date: '2026-12-19', meal: 'lunch' }, { date: '2026-12-20' }, 'rep-req');
  assert.deepEqual(api.calls.filter((c) => c[0] === 'copyEntry').map((c) => c[2]), ['copy-req', 'copy-req']);
  assert.deepEqual(api.calls.filter((c) => c[0] === 'repeatMeal'), [['repeatMeal', 'rep-req']]);
});

test('after dispose nothing in flight reaches the screen', async () => {
  const gate = deferred();
  const api = fakeApi({ fetchDay: async (d) => { await gate.promise; return dayOf(d); } });
  const store = createFoodStore(api, ids);
  let notified = 0;
  store.subscribe(() => { notified += 1; });
  const read = store.loadDay('2026-12-20');
  const before = notified;
  store.dispose();
  gate.resolve();
  await read;
  assert.equal(notified, before);
  assert.equal(store.getSnapshot().days['2026-12-20'].status, 'loading');
  assert.equal((await store.add({ request_id: 'z', meal: 'lunch', log_date: '2026-12-20' })).ok, false);
});

test('each account gets its own store; switching or signing out disposes the old one', () => {
  let made = 0;
  const registry = createFoodStoreRegistry(() => {
    made += 1;
    return createFoodStore(fakeApi(), ids);
  });
  const a = registry.forOwner('a');
  assert.equal(registry.forOwner('a'), a);
  const b = registry.forOwner('b');
  assert.notEqual(a, b);
  assert.equal(made, 2);
  registry.reset();
  assert.notEqual(registry.forOwner('b'), b);
});

test('undo of a delete asks the server for the same entry, sending no figures', async () => {
  const api = fakeApi();
  const store = createFoodStore(api, ids);
  const gone = { ...entry('e-1'), calories: 90, catalog_food_id: 'c-1', source: { provider: 'usda_fdc' } };
  const result = await store.restore(gone, 'req-9');
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(api.calls[0])), ['restoreEntry', 'e-1', { request_id: 'req-9' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(api.calls[1])), ['fetchDay', '2026-12-20']);
});
