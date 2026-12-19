/* global TextDecoder, TextEncoder, atob, btoa */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const h = require('./support/screen-harness.cjs');
const { loadTs } = require('./support/load-ts.cjs');

const food = loadTs('src/nutrition/manualFood.ts');
const math = loadTs('src/nutrition/dietJournal.ts');
const store = loadTs('src/nutrition/dietJournalStore.ts');
const { foodSheet } = require('./support/food-sheet.cjs');
const day = '2026-12-05';
const goals = { calories: 2000, protein: 100, carbs: 250, fat: 60 };
const draft = { ...food.blankFood, name: 'Çilekli süt', unit: 'ml', portion: '250', calories: '60', protein: '3,5', carbs: '6', fat: '2' };
const example = (id) => ({ id, date: day, time: null, ...food.parseFood(draft) });

test('zero is explicit, blanks stay unknown, malformed input cannot be logged', () => {
  for (const calories of ['', ' ', '-5', 'Infinity', '1e2', '2,4.3', '5kcal', '1.234', '2001']) {
    assert.equal(food.parseFood({ ...draft, calories }), null);
  }
  for (const portion of ['', '0', '-1', 'NaN', '100001']) assert.equal(food.parseFood({ ...draft, portion }), null);
  assert.equal(food.parseFood({ ...draft, unit: 'g', fat: '101' }), null);
  assert.equal(food.parseFood({ ...draft, protein: '4g' }), null);
  const zero = food.parseFood({ ...food.blankFood, calories: '0', carbs: '0' });
  assert.deepEqual(h.plain(zero.base), { calories: 0, protein: null, carbs: 0, fat: null });
  const totals = math.dayTotals([example('milk'), zero]);
  assert.deepEqual(h.plain(totals), { calories: 150, protein: null, carbs: 15, fat: null });
  assert.equal(math.summaryValue('left', 'protein', goals, totals), null);
  assert.equal(math.summaryValue('eaten', 'fat', goals, totals), null);
  assert.equal(math.summaryValue('left', 'carbs', goals, totals), 235);
});

test('per 100 g and per 100 ml preserve source kcal, including fractional portions', () => {
  for (const unit of ['ml', 'g']) {
    const entry = food.parseFood({ ...draft, unit, portion: '150,5' });
    assert.equal(entry.unit, unit);
    assert.equal(entry.basePortion, 100);
    assert.equal(math.entryNutrients(entry).calories, 90.3);
    assert.deepEqual(h.plain(food.parseFood(food.draftFromEntry(entry))), h.plain(entry));
  }
  const recent = food.recentFoods([example('a'), { ...example('b'), portion: 125 }, { ...example('c'), name: '' }]);
  assert.deepEqual(h.plain(recent).map(x => x.id), ['b']);
});

test('failed reads block overwrites, failed writes preserve state and duplicate taps cannot race', async () => {
  let broken = true;
  const pending = h.deferred();
  const journal = store.createDietJournal({
    async read() { if (broken) throw Error('locked'); return null; },
    write() { return pending.promise; },
  });
  await journal.load();
  assert.equal(journal.getSnapshot().status, 'failed');
  assert.equal(await journal.add(example('a'), goals), false);
  broken = false;
  await journal.load();
  const saving = journal.add(example('a'), goals);
  assert.equal(await journal.add(example('b'), goals), false);
  assert.equal(journal.getSnapshot().entries.length, 0);
  pending.reject(Error('storage full'));
  assert.equal(await saving, false);
  assert.equal(journal.getSnapshot().saving, false);
  assert.equal(journal.getSnapshot().entries.length, 0);
});

// Use the installed Expo implementation with WebCrypto. Only the native file and keychain
// boundaries are replaced so tests never read or modify a user's phone data.
function expoCrypto() {
  const globals = { crypto: webcrypto, Uint8Array, ArrayBuffer, atob, btoa };
  const utils = h.loadFile('node_modules/expo-crypto/src/aes/web-utils.ts', { globals });
  const types = h.loadFile('node_modules/expo-crypto/src/aes/aes.types.ts');
  const modules = { './web-utils': utils, './aes.types': types };
  const web = h.loadFile('node_modules/expo-crypto/src/aes/ExpoCryptoAES.web.ts', {
    globals, modules: { ...modules, expo: { NativeModule: class {}, registerWebModule: C => new C() },
      'expo-modules-core': { CodedError: Error } },
  });
  return h.loadFile('node_modules/expo-crypto/src/aes/index.ts', { globals, modules: { ...modules, './ExpoCryptoAES': web } });
}

function device() {
  const keys = new Map();
  const disk = new Map();
  class Directory {
    constructor(_path, name) { this.name = name; }
    get exists() { return disk.has(this.name); }
    create() { disk.set(this.name, new Map()); }
    list() { return [...disk.get(this.name).keys()].map(name => new File(this, name)); }
    delete() { disk.delete(this.name); }
  }
  class File {
    constructor(dir, name) { this.files = disk.get(dir.name); this.name = name; }
    create() { this.files.set(this.name, null); }
    write(data) { this.files.set(this.name, data); }
    bytes() { return this.files.get(this.name); }
    move(dest) { dest.write(this.bytes()); this.delete(); }
    delete() { this.files.delete(this.name); }
  }
  const api = h.loadFile('src/nutrition/dietJournalStorage.ts', {
    globals: { TextDecoder, TextEncoder },
    modules: {
      'expo-crypto': expoCrypto(),
      'expo-file-system': { Directory, File, Paths: { document: 'app' } },
      'expo-secure-store': {
        getItemAsync: async name => keys.get(name),
        setItemAsync: async (name, data) => keys.set(name, data),
        deleteItemAsync: async name => keys.delete(name),
      },
    },
  });
  async function open(id) {
    const journal = store.createDietJournal(api.deviceJournal(id));
    await journal.load();
    return journal;
  }
  return { keys, disk, open, ...api };
}

test('encrypted journal reloads edits and deletes, isolates accounts, retains first target and ignores incomplete writes', async () => {
  const d = device();
  const a = await d.open('alice');
  assert.ok(await a.add(example('1'), goals));
  assert.ok(await a.add(example('2'), { ...goals, calories: 1500 }));
  assert.equal(await a.add(example('1'), goals), false);
  const files = d.disk.get('diet.v1.alice');
  assert.equal(files.size, 1);
  assert.ok(!new TextDecoder().decode([...files.values()][0]).includes('Çilekli süt'));
  files.set('pending', new Uint8Array(0));
  const b = await d.open('bob');
  assert.equal(b.getSnapshot().entries.length, 0);
  assert.ok(await b.add(example('3'), null));
  const restored = await d.open('alice');
  assert.equal(restored.getSnapshot().entries[0].name, 'Çilekli süt');
  assert.equal(restored.getSnapshot().targetSnapshots[day].calories, 2000);
  assert.ok(await restored.updatePortion('1', '125,5'));
  assert.ok(await restored.remove('2'));
  const edited = await d.open('alice');
  assert.equal(edited.getSnapshot().entries[0].portion, 125.5);
  assert.equal(edited.getSnapshot().entries.length, 1);
  assert.ok(await edited.remove('1'));
  assert.deepEqual(h.plain((await d.open('alice')).getSnapshot().targetSnapshots), {});
  await d.deleteDeviceJournal('alice');
  assert.ok(!d.keys.has('diet.v1.alice') && !d.disk.has('diet.v1.alice'));
  assert.equal((await d.open('bob')).getSnapshot().entries[0].id, '3');
});

test('a missing device key cannot replace an existing journal with an empty one', async () => {
  const d = device();
  const journal = await d.open('alice');
  assert.ok(await journal.add(example('a'), null));
  d.keys.clear();
  const locked = await d.open('alice');
  assert.equal(locked.getSnapshot().status, 'failed');
  assert.equal(await locked.add(example('b'), null), false);
});

function sheet(journal, lang = 'tr', editing) {
  let closed = 0;
  let notice;
  const ui = foodSheet({
    date: day, journal, editing, timeZone: 'Europe/Istanbul', goals,
    onClose: () => closed++, onSaved: n => { notice = n; closed++; },
  }, lang);
  return { ...ui, closed: () => closed, notice: () => notice };
}

test('Turkish manual sheet scales an ml label, opens on selected date, and guards double submit', async () => {
  const journal = store.createDietJournal();
  const ui = sheet(journal);
  ui.tap('Manuel');
  assert.equal(ui.field('Makro veya kalori gir').disabled, true);
  ui.type('Yemek adı (isteğe bağlı)', 'Süt');
  ui.field('Etiketten gir').onPress();
  ui.field('100 ml').onPress();
  ui.type('Kalori (kcal)', '60');
  ui.type('Protein', '3,5');
  ui.type('Tükettiğin miktar (ml)', '250');
  const button = ui.field('Günlüğe ekle · 150 kcal');
  await Promise.all([button.onPress(), button.onPress()]);
  assert.equal(ui.closed(), 1);
  const { entries, targetSnapshots } = journal.getSnapshot();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'Süt');
  assert.equal(entries[0].date, day);
  assert.equal(entries[0].base.protein, 3.5);
  assert.equal(entries[0].base.fat, null);
  assert.equal(targetSnapshots[day], undefined);
});

test('English sheet supports 0 kcal and recent selection requires confirmation', async () => {
  const journal = store.createDietJournal();
  await journal.add(example('old'), null);
  const ui = sheet(journal, 'en');
  const recent = h.nodes(ui.render()).find(n => n.type === 'Pressable' && h.texts(n).includes('Çilekli süt'));
  recent.props.onPress();
  assert.equal(ui.field('Amount consumed (ml)').value, '250');
  assert.equal(journal.getSnapshot().entries.length, 1);
  ui.field('What I ate').onPress();
  ui.tap('Enter manually');
  ui.type('Food name (optional)', '');
  ui.type('Calories (kcal)', '0');
  await ui.field('Add to journal · 0 kcal').onPress();
  assert.equal(journal.getSnapshot().entries[1].base.calories, 0);
  assert.equal(journal.getSnapshot().entries[1].name, '');
});

test('quick macros require all values, support a manual override and show the live daily impact', async () => {
  const journal = store.createDietJournal();
  await journal.add(example('existing'), goals);
  const ui = sheet(journal);
  ui.tap('Sadece makro');
  ui.tap('Akşam');
  ui.type('Protein', '42');
  ui.type('Karbonhidrat', '30');
  assert.equal(ui.field('Makro veya kalori gir').disabled, true);
  ui.type('Yağ', '24');
  assert.ok(ui.field('Günlüğe ekle · 504 kcal'));
  assert.ok(h.texts(ui.render()).includes('654 / 2000 kcal'));
  ui.tap('Elle gir');
  ui.type('Kalori (kcal)', '1200');
  assert.ok(h.texts(ui.render()).some(text => text.includes('504 kcal. Birimleri')));
  ui.type('Kalori (kcal)', '520');
  await ui.tap('Günlüğe ekle · 520 kcal');
  const row = journal.getSnapshot().entries[1];
  assert.equal(row.meal, 'dinner');
  assert.equal(row.base.calories, 520);
  assert.equal(row.estimated, undefined);
  assert.ok(await ui.notice().undo());
  assert.equal(journal.getSnapshot().entries.length, 1);
});

test('edit updates all values without double counting and copy creates a distinct next-day snapshot', async () => {
  const journal = store.createDietJournal();
  const row = { ...example('a'), meal: 'breakfast' };
  await journal.add(row, goals);
  const ui = sheet(journal, 'en', row);
  ui.tap('Lunch');
  ui.type('Calories (kcal)', '70');
  ui.type('Protein', '6');
  ui.type('Food name (optional)', 'Latte');
  assert.ok(h.texts(ui.render()).includes('175 / 2000 kcal'));
  await ui.tap('Save changes · 175 kcal');
  const [edited] = journal.getSnapshot().entries;
  assert.equal(edited.id, 'a');
  assert.equal(edited.name, 'Latte');
  assert.equal(edited.meal, 'lunch');
  assert.equal(edited.base.protein, 6);
  const edit = sheet(journal, 'en', edited);
  await edit.tap('Copy to next day');
  const copied = journal.getSnapshot().entries[1];
  assert.equal(copied.date, '2026-12-06');
  assert.notEqual(copied.id, 'a');
  assert.equal(copied.base.calories, 70);
  assert.equal(await ui.notice().undo(), false);
  assert.ok(await edit.notice().undo());
  assert.equal(journal.getSnapshot().entries.length, 1);
});

test('personal list, details and favorites survive reload and a deleted journal row; Turkish search and instant plus', async () => {
  const d = device();
  const journal = await d.open('efe');
  const ui = sheet(journal);
  ui.tap('Manuel');
  ui.type('Yemek adı (isteğe bağlı)', 'Iğdır köftesi');
  ui.type('Protein', '20');
  ui.type('Karbonhidrat', '5');
  ui.type('Yağ', '10');
  ui.tap('Lif, şeker, doymuş yağ, tuz');
  ui.type('Tuz', '1,2');
  ui.tap('Yiyeceklerime kaydet');
  await ui.tap('Günlüğe ekle · 190 kcal');
  const saved = journal.getSnapshot().entries[0];
  assert.equal(saved.estimated, true);
  assert.equal(saved.extras.salt, 1.2);
  const hub = sheet(journal);
  await hub.tap('Favori · Iğdır köftesi');
  await journal.remove(saved.id);
  const restored = await d.open('efe');
  const fresh = sheet(restored);
  fresh.tap('Favoriler');
  assert.ok(h.texts(fresh.render()).includes('Iğdır köftesi'));
  fresh.tap('Yiyeceklerim');
  assert.ok(h.texts(fresh.render()).includes('Iğdır köftesi'));
  fresh.type('Yiyeceklerimde ara', 'IGDIR kof');
  fresh.tap('Öğün seç');
  fresh.tap('Öğle');
  await fresh.tap('Iğdır köftesi ekle');
  const [row] = restored.getSnapshot().entries;
  assert.equal(row.meal, 'lunch');
  assert.equal(row.extras.salt, 1.2);
  assert.ok(await fresh.notice().undo());
  assert.equal(restored.getSnapshot().entries.length, 0);
  assert.ok(restored.getSnapshot().library[0].favorite);
});

test('repeat adds only the chosen previous-day meal in a single write and undo removes the whole batch', async () => {
  const rows = ['lunch', 'lunch', 'dinner'].map((meal, i) => ({ ...example(String(i)), date: '2026-12-04', meal }));
  let writes = 0;
  const journal = store.createDietJournal({
    async read() { return { entries: rows, targetSnapshots: {} }; }, // previous app format
    async write() { writes++; },
  });
  await journal.load();
  const ui = sheet(journal);
  ui.tap('Öğün seç');
  ui.tap('Öğle');
  const repeat = h.nodes(ui.render()).find(n => n.type === 'Pressable' && h.texts(n).includes('Önceki günden ekle · Öğle'));
  await repeat.props.onPress();
  assert.equal(writes, 1);
  assert.equal(journal.getSnapshot().entries.length, 5);
  const added = math.entriesOn(journal.getSnapshot().entries, day);
  assert.equal(added.length, 2);
  assert.equal(math.dayTotals(added).calories, 300);
  assert.ok(added.every(row => row.meal === 'lunch'));
  assert.ok(await ui.notice().undo());
  assert.equal(journal.getSnapshot().entries.length, 3);
  assert.equal(writes, 2);
});

test('automatic estimates never override a label, and meal defaults follow the clock', () => {
  assert.equal(food.previewFood(draft, true).base.calories, 60);
  assert.equal(food.previewFood({ ...draft, fiber: '-1' }, false), null);
  assert.equal(food.previewFood({ ...draft, unit: 'serving', fat: '' }, true), null);
  assert.deepEqual(['07:59','12:00','19:30','23:30'].map(t => math.mealAt(t)), ['breakfast','lunch','dinner','snack']);
});
