const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadTs } = require('./support/load-ts.cjs');

const t = loadTs('src/nutrition/deviceTransfer.ts');

const base = (over = {}) => ({ calories: 410, protein: 30, carbs: 50, fat: 10, ...over });
const entry = (id, over = {}) => ({
  id,
  date: '2026-12-01',
  name: 'Oats',
  time: '08:30',
  unit: 'g',
  basePortion: 100,
  portion: 100,
  base: base(),
  source: 'manual',
  meal: 'breakfast',
  ...over,
});
const state = (over = {}) => ({ library: [], entries: [], targetSnapshots: {}, ...over });
const result = (over = {}) => ({
  persisted: true,
  entries_created: 0,
  entries_unchanged: 0,
  entries_deleted: 0,
  entries_conflicting: [],
  entries_adjusted: 0,
  foods_created: 0,
  foods_matched: 0,
  day_goals_created: 0,
  day_goals_kept: 0,
  ...over,
});
const plain = (v) => JSON.parse(JSON.stringify(v));

test('an entry keeps its source calories, scaled to the portion eaten, and unknown stays unknown', () => {
  const e = t.toImportEntry(entry('a', { portion: 150, base: base({ protein: null }) }));
  assert.equal(e.source_ref, 'device:a');
  assert.equal(e.calories, 615);
  assert.equal(e.protein_g, null, 'a macro that was never entered is not sent as 0');
  assert.equal(e.carbs_g, 75);
  assert.equal(e.amount, 150);
  assert.equal(e.unit, 'g');
  assert.equal(e.kcal_source, 'manual');
  assert.equal(e.fiber_g, null);
});

test('no time is invented, and an estimate stays marked as one', () => {
  const noTime = t.toImportEntry(entry('b', { time: null, meal: undefined, estimated: true }));
  assert.equal(noTime.time, null);
  assert.equal(noTime.meal, null);
  assert.equal(noTime.kcal_source, 'computed');
  assert.equal(t.toImportEntry(entry('c', { time: '23:59' })).time, '23:59');
});

test('extras are scaled with the portion; an unnamed entry stays unnamed; a zero-calorie entry is sent', () => {
  const e = t.toImportEntry(
    entry('d', { name: ' ', portion: 50, extras: { fiber: 4, salt: 1 }, base: base({ calories: 0, protein: null, carbs: null, fat: null }) }),
  );
  assert.equal(e.name, null);
  assert.equal(e.fiber_g, 2);
  assert.equal(e.salt_g, 0.5);
  assert.equal(e.sugar_g, null);
  assert.equal(e.calories, 0);
});

test('a serving entry is sent per serving; an unknown unit loses only its amount', () => {
  const s = t.toImportEntry(entry('e', { unit: 'serving', basePortion: 1, portion: 2 }));
  assert.equal(s.unit, 'serving');
  assert.equal(s.amount, 2);
  assert.equal(s.calories, 820);
  const odd = t.toImportEntry(entry('f', { unit: 'cup' }));
  assert.equal(odd.unit, null);
  assert.equal(odd.amount, null);
  assert.equal(odd.calories, 410);
});

test('saved foods are sent with their reference amount and favourite flag; unsaved ones are not', () => {
  const plan = t.planTransfer(
    state({
      library: [
        { food: entry('x', { name: 'Skyr' }), saved: true, favorite: false },
        { food: entry('y', { name: 'Egg' }), saved: false, favorite: true },
        { food: entry('z', { name: 'Gone' }), saved: false, favorite: false },
        { food: entry('w', { name: '' }), saved: true, favorite: false },
      ],
    }),
  );
  assert.equal(plan.length, 1);
  assert.deepEqual(plain(plan[0].foods.map((f) => [f.name, f.is_favorite, f.ref_amount, f.ref_unit])), [
    ['Skyr', false, 100, 'g'],
    ['Egg', true, 100, 'g'],
  ]);
});

test('goal snapshots and entries are chunked within the server limits, oldest day first', () => {
  const entries = Array.from({ length: 650 }, (_, i) => entry('e' + i, { date: i < 300 ? '2026-12-02' : '2026-12-01' }));
  const snapshots = Object.fromEntries(
    Array.from({ length: 450 }, (_, i) => [`2025-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + Math.floor(i / 12)).padStart(2, '0')}`, { calories: 2000, protein: 150, carbs: null, fat: null }]),
  );
  const plan = t.planTransfer(state({ entries, targetSnapshots: snapshots }));
  const sizes = plan.map((c) => [c.foods.length, c.day_goals.length, c.entries.length]);
  assert.deepEqual(plain(sizes), [
    [0, 400, 0],
    [0, plan[1].day_goals.length, 0],
    [0, 0, 300],
    [0, 0, 300],
    [0, 0, 50],
  ]);
  assert.ok(plan.every((c) => c.entries.length <= 300 && c.day_goals.length <= 400 && c.foods.length <= 500));
  assert.equal(plan[2].entries[0].log_date, '2026-12-01');
  assert.deepEqual(plain(plan[1].day_goals[0]).carb_goal_g, null);
});

const deps = (over = {}) => {
  const calls = { send: [], removed: 0 };
  return {
    calls,
    read: async () => state({ entries: [entry('a'), entry('b')] }),
    send: async (chunk) => {
      calls.send.push(chunk);
      return result({ entries_created: chunk.entries.length });
    },
    removeLocal: async () => {
      calls.removed += 1;
    },
    isCurrent: () => true,
    ...over,
  };
};

test('the local copy is deleted only after every chunk was confirmed', async () => {
  const d = deps({ read: async () => state({ entries: Array.from({ length: 700 }, (_, i) => entry('e' + i)) }) });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.status, 'done');
  assert.equal(outcome.localDeleted, true);
  assert.equal(outcome.totals.entriesCreated, 700);
  assert.equal(d.calls.send.length, 3);
  assert.equal(d.calls.removed, 1);
});

test('a failure part-way keeps the local copy and a retry sends everything again', async () => {
  let call = 0;
  const d = deps({
    read: async () => state({ entries: Array.from({ length: 700 }, (_, i) => entry('e' + i)) }),
    send: async (chunk) => {
      call += 1;
      if (call === 2) throw new Error('offline');
      return result({ entries_created: chunk.entries.length });
    },
  });
  const first = await t.transferDeviceJournal(d);
  assert.deepEqual(plain(first), { status: 'failed', error: 'offline' });
  assert.equal(d.calls.removed, 0);

  call = 10;
  const retry = await t.transferDeviceJournal(d);
  assert.equal(retry.status, 'done');
  assert.equal(d.calls.removed, 1);
});

test('a chunk the server did not confirm is a failure, not a success', async () => {
  const d = deps({ send: async () => result({ persisted: false }) });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.status, 'failed');
  assert.equal(d.calls.removed, 0);
  const missing = await t.transferDeviceJournal(deps({ send: async () => undefined }));
  assert.equal(missing.status, 'failed');
});

test('entries the server already has are "unchanged"; different content is reported and the server keeps its own', async () => {
  const d = deps({
    send: async () => result({ entries_unchanged: 2, entries_conflicting: ['device:b'] }),
  });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.status, 'done');
  assert.equal(outcome.totals.entriesUnchanged, 2);
  assert.equal(outcome.totals.entriesConflicting, 1);
  assert.equal(outcome.localKept, true);
  assert.equal(outcome.localDeleted, false);
  assert.equal(d.calls.removed, 0, 'the phone copy is the only complete record of the original values: it is kept');
});

test('adjusted entries keep the phone copy too, because the server had to clear a figure', async () => {
  const d = deps({ send: async () => result({ entries_created: 1, entries_adjusted: 2 }) });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.status, 'done');
  assert.equal(outcome.totals.entriesAdjusted, 2);
  assert.equal(outcome.localKept, true);
  assert.equal(d.calls.removed, 0);
});

test('a difference in ANY chunk keeps the copy, even when the others were clean', async () => {
  let call = 0;
  const d = deps({
    read: async () => state({ entries: Array.from({ length: 700 }, (_, i) => entry('e' + i)) }),
    send: async (chunk) => {
      call += 1;
      return result({ entries_created: chunk.entries.length, entries_conflicting: call === 3 ? ['device:e650'] : [] });
    },
  });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.totals.entriesConflicting, 1);
  assert.equal(outcome.localKept, true);
  assert.equal(d.calls.removed, 0);
});

test('entries the user deleted from the account are counted, are not a difference, and let the copy go', async () => {
  const d = deps({ send: async () => result({ entries_unchanged: 1, entries_deleted: 2 }) });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.totals.entriesDeleted, 2);
  assert.equal(outcome.localKept, false);
  assert.equal(outcome.localDeleted, true);
  assert.equal(d.calls.removed, 1);
});

test('repeating the transfer gives the same answer every time and never deletes the kept copy', async () => {
  // The server answers a retry the way the receipts make it answer: nothing created, the same
  // conflict and the same adjusted count as the first time.
  let first = true;
  let sends = 0;
  const d = deps({
    read: async () => state({ entries: [entry('a'), entry('b'), entry('c')] }),
    send: async () => {
      sends += 1;
      const answer = first
        ? result({ entries_created: 3, entries_adjusted: 1 })
        : result({ entries_unchanged: 2, entries_deleted: 1, entries_adjusted: 1 });
      first = false;
      return answer;
    },
  });
  const runs = [];
  for (let i = 0; i < 4; i++) runs.push(await t.transferDeviceJournal(d));
  assert.deepEqual(runs.map((run) => run.localKept), [true, true, true, true]);
  assert.deepEqual(runs.map((run) => run.totals.entriesAdjusted), [1, 1, 1, 1]);
  assert.deepEqual(runs.slice(1).map((run) => run.totals.entriesCreated), [0, 0, 0]);
  assert.equal(d.calls.removed, 0);
  assert.equal(sends, 4);
});

test('if the account changes mid-run nothing more is sent and nothing is deleted', async () => {
  let current = true;
  let sent = 0;
  const d = deps({
    read: async () => state({ entries: Array.from({ length: 700 }, (_, i) => entry('e' + i)) }),
    send: async (chunk) => {
      sent += 1;
      current = false;
      return result({ entries_created: chunk.entries.length });
    },
    isCurrent: () => current,
  });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.status, 'cancelled');
  assert.equal(sent, 1);
  assert.equal(d.calls.removed, 0);

  let flips = 0;
  const late = deps({ isCurrent: () => ++flips < 2 });
  assert.equal((await t.transferDeviceJournal(late)).status, 'cancelled');
  assert.equal(late.calls.removed, 0);
});

test('nothing on this phone, an unreadable file, and an empty journal', async () => {
  assert.equal((await t.transferDeviceJournal(deps({ read: async () => null }))).status, 'none');
  const unreadable = deps({ read: async () => { throw new Error('Journal locked'); } });
  const outcome = await t.transferDeviceJournal(unreadable);
  assert.deepEqual(plain(outcome), { status: 'failed', error: 'Journal locked' });
  assert.equal(unreadable.calls.removed, 0);
  const empty = deps({ read: async () => state() });
  assert.equal((await t.transferDeviceJournal(empty)).status, 'done');
  assert.equal(empty.calls.send.length, 0);
  assert.equal(empty.calls.removed, 1);
});

test('a leftover local file after a confirmed transfer is reported, not hidden, and is not an error', async () => {
  const d = deps({ removeLocal: async () => { throw new Error('disk'); } });
  const outcome = await t.transferDeviceJournal(d);
  assert.equal(outcome.status, 'done');
  assert.equal(outcome.localDeleted, false);
});

test('the runner is single-flight, does not repeat after success, retries after failure, and is per account', async () => {
  let reads = 0;
  let fail = true;
  const make = (owner) => ({
    read: async () => {
      reads += 1;
      return state({ entries: [entry(owner)] });
    },
    send: async (chunk) => {
      if (fail) throw new Error('offline');
      return result({ entries_created: chunk.entries.length });
    },
    removeLocal: async () => {},
    isCurrent: () => true,
  });
  const runner = t.createTransferRunner(make);
  const a = runner.start('u1');
  const b = runner.start('u1');
  assert.equal(a, b);
  await a;
  assert.deepEqual(plain(runner.getSnapshot()), { phase: 'failed', error: 'offline' });

  fail = false;
  await runner.start('u1');
  assert.equal(runner.getSnapshot().phase, 'done');
  assert.equal(runner.getSnapshot().totals.entriesCreated, 1);
  const readsAfter = reads;
  await runner.start('u1');
  assert.equal(reads, readsAfter, 'once done, focusing the screen again does nothing');

  await runner.start('u2');
  assert.equal(reads, readsAfter + 1, 'another account is transferred on its own');
});

test('signing out during a run discards its result', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const runner = t.createTransferRunner(() => ({
    read: async () => state({ entries: [entry('a')] }),
    send: async (chunk) => {
      await gate;
      return result({ entries_created: chunk.entries.length });
    },
    removeLocal: async () => {},
    isCurrent: () => true,
  }));
  const run = runner.start('u1');
  runner.reset();
  release();
  await run;
  assert.equal(runner.getSnapshot().phase, 'idle');
});

test('the kept phone copy is deleted only by the user, only for the signed-in account, and only if it was kept', async () => {
  let removed = 0;
  let failRemove = false;
  let conflicting = ['device:a'];
  const make = () => ({
    read: async () => state({ entries: [entry('a')] }),
    send: async (chunk) => result({ entries_unchanged: chunk.entries.length, entries_conflicting: conflicting }),
    removeLocal: async () => {
      if (failRemove) throw new Error('disk');
      removed += 1;
    },
    isCurrent: () => true,
  });
  const runner = t.createTransferRunner(make);

  assert.equal(await runner.discardLocal('u1'), false, 'nothing ran yet');
  await runner.start('u1');
  assert.equal(runner.getSnapshot().phase, 'done');
  assert.equal(runner.getSnapshot().localKept, true);
  assert.equal(removed, 0, 'the run itself did not delete anything');

  assert.equal(await runner.discardLocal('u2'), false, 'another account cannot delete it');
  failRemove = true;
  assert.equal(await runner.discardLocal('u1'), false);
  assert.equal(runner.getSnapshot().localKept, true, 'a failed delete leaves the choice open');
  failRemove = false;
  assert.equal(await runner.discardLocal('u1'), true);
  assert.equal(removed, 1);
  assert.equal(runner.getSnapshot().localKept, false);
  assert.equal(runner.getSnapshot().totals.entriesConflicting, 1, 'what happened is still reported');
  assert.equal(await runner.discardLocal('u1'), false, 'a second tap deletes nothing more');
  assert.equal(removed, 1);
});

test('a clean transfer is never offered a discard', async () => {
  const runner = t.createTransferRunner(() => ({
    read: async () => state({ entries: [entry('a')] }),
    send: async (chunk) => result({ entries_created: chunk.entries.length }),
    removeLocal: async () => {},
    isCurrent: () => true,
  }));
  await runner.start('u1');
  assert.equal(runner.getSnapshot().localKept, false);
  assert.equal(await runner.discardLocal('u1'), false);
});

test('next launch re-sends the kept copy and reports the same differences; after the user deletes it there is nothing to send', async () => {
  let stored = state({ entries: [entry('a'), entry('b')] });
  let sends = 0;
  const make = () => ({
    read: async () => stored,
    send: async () => {
      sends += 1;
      return result({ entries_unchanged: 1, entries_deleted: 1, entries_conflicting: ['device:a'] });
    },
    removeLocal: async () => {
      stored = null;
    },
    isCurrent: () => true,
  });
  const launch = async () => {
    const runner = t.createTransferRunner(make);
    await runner.start('u1');
    return runner;
  };
  const first = await launch();
  const second = await launch();
  assert.deepEqual(plain(second.getSnapshot()), plain(first.getSnapshot()));
  assert.equal(second.getSnapshot().totals.entriesCreated, 0, 'nothing is restored on a later launch');
  assert.equal(sends, 2);

  await second.discardLocal('u1');
  const third = await launch();
  assert.equal(sends, 2, 'nothing left on the phone, nothing sent');
  assert.equal(third.getSnapshot().totals.entriesConflicting, 0);
});
