// Run with node --test tests/language.test.cjs.
// TR/EN language store, resources and React binding; screens run in the hook harness.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./support/screen-harness.cjs');
const { loadTs } = require('./support/load-ts.cjs');

const messages = h.loadFile('src/i18n/messages.ts');
const core = h.loadFile('src/i18n/core.ts', { modules: { './messages': messages } });
const storageModule = h.loadFile('src/i18n/storage.ts', { modules: { './core': core } });
const KEY = 'bodytrack.ui_language';

/** A SecureStore double whose operations the test can hold open and fail. */
function secureStore({ initial = {}, manual = false } = {}) {
  const data = new Map(Object.entries(initial));
  const ops = [];
  const run = (kind, fn) => {
    if (!manual) return Promise.resolve().then(fn);
    const d = h.deferred();
    ops.push({ kind, finish: () => d.resolve(fn()), fail: (error) => d.reject(error ?? new Error(`${kind} failed`)) });
    return d.promise;
  };
  return {
    data, ops,
    getItemAsync: (key) => run('read', () => data.get(key) ?? null),
    setItemAsync: (key, value) => run('write', () => { data.set(key, value); }),
    deleteItemAsync: (key) => run('remove', () => { data.delete(key); }),
  };
}
const storeOver = (secure, device = 'en') => core.createLanguageStore(storageModule.secureStoreStorage(secure), device);

test('device default: tr / tr-* is Turkish; other, missing or unsupported languages are English', () => {
  const from = core.deviceLanguageFrom;
  assert.equal(from([{ languageTag: 'tr-TR', languageCode: 'tr' }]), 'tr');
  assert.equal(from([{ languageTag: 'tr' }]), 'tr');
  assert.equal(from([{ languageCode: 'tr' }]), 'tr');
  assert.equal(from([{ languageTag: 'TR_cy' }]), 'tr');
  // Only the FIRST preferred language counts.
  assert.equal(from([{ languageTag: 'en-GB' }, { languageTag: 'tr-TR' }]), 'en');
  assert.equal(from([{ languageTag: 'de-DE' }]), 'en');
  assert.equal(from([{ languageTag: 'tre' }]), 'en');
  assert.equal(from([]), 'en');
  assert.equal(from(null), 'en');
  assert.equal(from(undefined), 'en');
  assert.equal(from([{ languageTag: null, languageCode: null }]), 'en');
});

test('a saved manual choice wins over the device language and survives a restart and sign-out', async () => {
  const secure = secureStore({ initial: { 'bodytrack.access_token': 'a', 'bodytrack.refresh_token': 'r' } });
  const first = storeOver(secure, 'tr');
  await first.hydrate();
  assert.equal(first.getSnapshot().language, 'tr');
  assert.equal(first.getSnapshot().preference, 'device');

  assert.equal(await first.setPreference('en'), true);
  assert.equal(secure.data.get(KEY), 'en');

  // Signing out clears the session keys only; the UI language is a device setting.
  secure.data.delete('bodytrack.access_token');
  secure.data.delete('bodytrack.refresh_token');

  const restarted = storeOver(secure, 'tr');
  assert.equal(restarted.getSnapshot().hydrated, false);
  await restarted.hydrate();
  assert.deepEqual(h.plain(restarted.getSnapshot()), {
    preference: 'en', deviceLanguage: 'tr', language: 'en', hydrated: true, saveFailed: false,
  });

  // "Device language" removes the key and follows the device again.
  assert.equal(await restarted.setPreference('device'), true);
  assert.equal(secure.data.has(KEY), false);
  assert.equal(restarted.getSnapshot().language, 'tr');
  restarted.setDeviceLanguage('en');
  assert.equal(restarted.getSnapshot().language, 'en');
});

test('a choice made while the saved value is still loading is not overwritten by it', async () => {
  const secure = secureStore({ initial: { [KEY]: 'tr' }, manual: true });
  const store = storeOver(secure, 'tr');
  const hydrated = store.hydrate();
  const saved = store.setPreference('en');
  assert.equal(store.getSnapshot().language, 'en', 'the choice applies at once');

  secure.ops[0].finish(); // the slow read returns the old "tr"
  await h.settle();
  secure.ops[1].finish(); // the write
  await hydrated;
  assert.equal(await saved, true);
  assert.equal(store.getSnapshot().language, 'en');
  assert.equal(store.getSnapshot().hydrated, true);
  assert.equal(secure.data.get(KEY), 'en');
});

test('rapid choices: the last one wins on screen and in storage, whatever order the writes finish', async () => {
  const secure = secureStore({ manual: true });
  const store = storeOver(secure, 'en');
  const results = [store.setPreference('tr'), store.setPreference('en'), store.setPreference('tr')];
  assert.equal(store.getSnapshot().language, 'tr');

  // Writes are queued: only one is in flight at a time, in call order.
  await h.settle();
  assert.deepEqual(secure.ops.map((op) => op.kind), ['write']);
  secure.ops[0].finish();
  await h.settle();
  secure.ops[1].finish();
  await h.settle();
  secure.ops[2].finish();
  assert.deepEqual(await Promise.all(results), [false, false, true]);
  assert.equal(secure.data.get(KEY), 'tr');
  assert.equal(store.getSnapshot().language, 'tr');
  assert.equal(store.getSnapshot().saveFailed, false);
});

test('invalid or unreadable storage opens with the device language; a failed save is reported, not hidden', async () => {
  const garbage = storeOver(secureStore({ initial: { [KEY]: '{"broken' } }), 'tr');
  await garbage.hydrate();
  assert.equal(garbage.getSnapshot().language, 'tr');
  assert.equal(garbage.getSnapshot().preference, 'device');

  const secure = secureStore({ manual: true });
  const failing = storeOver(secure, 'en');
  const hydrated = failing.hydrate();
  secure.ops[0].fail(new Error('Keychain locked'));
  await hydrated;
  assert.equal(failing.getSnapshot().hydrated, true);
  assert.equal(failing.getSnapshot().language, 'en');

  const saved = failing.setPreference('tr');
  await h.settle();
  secure.ops[1].fail();
  assert.equal(await saved, false);
  assert.equal(failing.getSnapshot().saveFailed, true);
  assert.equal(failing.getSnapshot().language, 'tr', 'still applies for this run');
  assert.equal(secure.data.has(KEY), false);

  // A later successful save clears the notice; a later write is not blocked by the failure.
  const retried = failing.setPreference('tr');
  await h.settle();
  secure.ops[2].finish();
  assert.equal(await retried, true);
  assert.equal(failing.getSnapshot().saveFailed, false);
});

test('web storage: SSR (no window), blocked localStorage and normal use; only the language key', async () => {
  const ssr = core.createLanguageStore(storageModule.webStorage(() => null), 'tr');
  await ssr.hydrate();
  assert.equal(ssr.getSnapshot().language, 'tr');
  assert.equal(await ssr.setPreference('en'), false);

  const blocked = storageModule.webStorage(() => { throw new Error('SecurityError'); });
  await assert.rejects(blocked.read());

  const local = new Map();
  const web = storageModule.webStorage(() => ({
    getItem: (key) => local.get(key) ?? null,
    setItem: (key, value) => local.set(key, value),
    removeItem: (key) => local.delete(key),
  }));
  const store = core.createLanguageStore(web, 'en');
  assert.equal(await store.setPreference('tr'), true);
  assert.deepEqual([...local.entries()], [[KEY, 'tr']]);
});

test('resources: identical key sets, placeholders kept, plurals and Turkish formatting', () => {
  const enKeys = Object.keys(messages.en).sort();
  assert.deepEqual(Object.keys(messages.tr).sort(), enKeys);
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  for (const key of enKeys) {
    assert.deepEqual(placeholders(messages.tr[key]), placeholders(messages.en[key]), key);
    assert.ok(messages.tr[key].trim(), `${key} is empty in Turkish`);
  }
  const en = core.translatorFor('en');
  const tr = core.translatorFor('tr');
  assert.equal(en.plural('exercises.count', 1), '1 exercise');
  assert.equal(en.plural('exercises.count', 12), '12 exercises');
  assert.equal(tr.plural('exercises.count', 12), '12 egzersiz');
  assert.equal(tr.t('workout.couldNotRefresh', { error: 'X' }), 'Yenilenemedi: X');
  assert.equal(en.spokenDuration(90), '1 minute 30 seconds');
  assert.equal(tr.spokenDuration(61), '1 dakika 1 saniye');
  assert.equal(tr.muscle('front_delts'), 'Ön Omuz');
  assert.equal(en.muscle('front_delts'), 'Front Delts');
  assert.equal(tr.muscle('neck_flexors'), 'Neck Flexors', 'unknown codes are not invented');
  assert.equal(tr.equipment('barbell'), 'Halter');
  assert.equal(core.translatorFor('tr'), tr, 'translators are stable for memo dependencies');
});

test('dates: only the wording changes; machine dates, Monday weeks and user-timezone days stay the same', () => {
  const week = loadTs('src/nutrition/dietWeek.ts');
  const tr = core.translatorFor('tr');
  const today = '2026-12-10'; // a Thursday
  const enWeek = week.weekContaining(today);
  const trWeek = week.weekContaining(today, tr);
  assert.deepEqual(trWeek.map((day) => day.date), enWeek.map((day) => day.date));
  assert.equal(trWeek[0].date, '2026-12-07');
  assert.deepEqual(trWeek.map((day) => day.weekday), ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']);
  assert.equal(enWeek[0].weekday, 'Mon');
  assert.equal(week.formatLong(today), 'Thursday, December 10, 2026');
  assert.equal(week.formatLong(today, tr), '10 Aralık 2026 Perşembe');
  assert.equal(week.formatMealContext('2026-12-09', today, tr), 'Dün · Çar, 9 Ara');
  assert.equal(week.formatMealContext('2025-12-31', today, tr), 'Çar, 31 Ara 2025');
  assert.equal(week.formatMealContext('2026-12-09', today), 'Yesterday · Wed, Dec 9');
  // 22:30 UTC on Sunday is already Monday in Istanbul: the day comes from the user's timezone.
  const instant = new Date('2026-12-06T22:30:00Z');
  assert.equal(week.calendarDateIn(instant, 'Europe/Istanbul'), '2026-12-07');
  assert.equal(week.startOfWeek(week.calendarDateIn(instant, 'Europe/Istanbul')), '2026-12-07');
});

// ---- the React binding, the Profile picker and a tab, through a real switch

function binding({ device = 'tr-TR', initial = {} } = {}) {
  const hooks = h.createHooks();
  const secure = secureStore({ initial });
  const i18n = h.loadFile('src/i18n/index.ts', {
    modules: {
      'expo-localization': { getLocales: () => [{ languageTag: device }], useLocales: () => [{ languageTag: device }] },
      'expo-secure-store': secure,
      react: hooks.hooks,
      'react-native': { Platform: { OS: 'ios' } },
      './core': core,
      './storage': storageModule,
    },
  });
  return { hooks, secure, i18n };
}

test('the Profile language picker: row, options, selection, cancel, and switching the visible language', async () => {
  const { hooks, secure, i18n } = binding({ device: 'tr-TR' });
  await i18n.languageStore.hydrate();
  const { LanguageSetting } = h.loadFile('src/profile/LanguagePicker.tsx', {
    globals: { React: { createElement: h.createElement, Fragment: 'Fragment' } },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      '../i18n': i18n,
      '../i18n/messages': messages,
      '../lightTheme': { light: {} },
    },
  });
  const rows = [];
  const render = () => h.expand(hooks.render(LanguageSetting, {
    renderRow: (row) => { rows.push(row); return { type: 'Row', props: { ...row, children: [] } }; },
  }));
  const modal = (tree) => h.nodes(tree).find((node) => node.type === 'Modal');
  const option = (tree, id) => h.nodes(tree).find((node) => node.props?.testID === `language-option-${id}`);

  let tree = render();
  assert.equal(rows.at(-1).label, 'Dil', 'device tr-TR opens in Turkish');
  assert.equal(rows.at(-1).hint, 'Türkçe');
  assert.equal(modal(tree).props.visible, false);

  rows.at(-1).onPress();
  tree = render();
  assert.equal(modal(tree).props.visible, true);
  assert.equal(h.nodes(tree).filter(node => node.props?.accessibilityRole === 'radio').length, 2);
  assert.equal(option(tree, 'device'), undefined);
  assert.equal(option(tree, 'tr').props.accessibilityState.checked, true);
  assert.equal(option(tree, 'en').props.accessibilityState.checked, false);
  assert.equal(h.byLabel(tree, 'İptal').props.accessibilityRole, 'button');

  // Cancel closes without changing anything.
  h.byLabel(tree, 'İptal').props.onPress();
  tree = render();
  assert.equal(modal(tree).props.visible, false);
  assert.equal(secure.data.has(KEY), false);

  // Choosing English switches the row (and everything else) at once and closes once saved.
  rows.at(-1).onPress();
  tree = render();
  option(tree, 'en').props.onPress();
  tree = render();
  assert.equal(rows.at(-1).label, 'Language');
  assert.equal(option(tree, 'en').props.accessibilityState.checked, true);
  await h.settle();
  tree = render();
  assert.equal(modal(tree).props.visible, false);
  assert.equal(secure.data.get(KEY), 'en');
  assert.equal(rows.at(-1).hint, 'English');

  rows.at(-1).onPress();
  option(render(), 'tr').props.onPress();
  await h.settle();
  tree = render();
  assert.equal(modal(tree).props.visible, false);
  assert.equal(secure.data.get(KEY), 'tr');
  assert.equal(rows.at(-1).hint, 'Türkçe');
  assert.equal(option(tree, 'tr').props.accessibilityState.checked, true);

  // Android back closes the sheet without changing the selection.
  rows.at(-1).onPress();
  tree = render();
  modal(tree).props.onRequestClose();
  tree = render();
  assert.equal(modal(tree).props.visible, false);
});

test('a tab title switches in place: the saved Turkish choice beats the device, then English applies', async () => {
  const { hooks, i18n } = binding({ device: 'en-US', initial: { [KEY]: 'tr' } });
  await i18n.languageStore.hydrate();
  const screen = h.loadFile('app/(app)/(tabs)/exercises.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      'expo-router': { useRouter: () => ({ push() {} }) },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      '../../../src/i18n': i18n,
      '../../../src/exercises/ExerciseBrowser': { ExerciseBrowser: 'ExerciseBrowser' },
      '../../../src/lightTheme': { light: {} },
      '../../../src/navigation/TabTopBar': { TabTopBar: 'TabTopBar' },
    },
  }).default;
  const title = (tree) => h.nodes(tree).find((node) => node.type === 'TabTopBar').props.title;
  assert.equal(title(hooks.render(screen)), 'Egzersizler', 'the saved Turkish choice beats the English device');
  await i18n.languageStore.setPreference('en');
  assert.equal(title(hooks.render(screen)), 'Exercises');
});

test('the live rest timer keeps its countdown through EN -> TR -> EN; only the spoken label changes', async () => {
  const { hooks, i18n } = binding({ device: 'en-US' });
  await i18n.languageStore.hydrate();
  const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);
  const timerStore = h.loadFile('src/workout/restTimerStore.ts');
  // The countdown started 18 s ago and runs for 90 s, so 72 s (1:12) are left.
  const timers = timerStore.createRestTimerStore(() => NOW - 18_000);
  assert.equal(timers.start({ userId: 'user', workoutId: 'workout' }, 90), true);
  const startedTimer = timers.getSnapshot().timer;
  const intervals = [];
  const fakeClock = { now: () => NOW };
  const useRestTimer = h.loadFile('src/workout/useRestTimer.ts', {
    globals: { Date: fakeClock, setInterval: (fn) => { intervals.push(fn); return intervals.length; }, clearInterval() {} },
    modules: {
      react: hooks.hooks,
      'react-native': h.reactNative({ AppState: { addEventListener: () => ({ remove() {} }) } }),
      './restTimerStore': { ...timerStore, restTimerStore: timers },
    },
  });
  const pill = h.loadFile('src/workout/RestTimerPill.tsx', {
    globals: { React: { createElement: h.createElement }, setTimeout: () => 1, clearTimeout() {} },
    modules: {
      react: hooks.hooks,
      'expo-router': { useRouter: () => ({ push() {}, dismissTo() {} }), useSegments: () => ['(app)', '(tabs)', 'volume'], useGlobalSearchParams: () => ({}) },
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 34 }) },
      '../auth/AuthContext': { useAuth: () => ({ user: { id: 'user' } }) },
      '../i18n': i18n,
      '../lightTheme': { light: {} },
      './restPreference': { formatRest: (value) => `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}` },
      './restTimerStore': { ...timerStore, restTimerStore: timers },
      './useRestTimer': useRestTimer,
    },
  });
  const view = () => {
    const strip = h.expand(hooks.render(pill.RestTimerStrip));
    const button = h.nodes(strip).find((node) => node.type === 'Pressable');
    assert.ok(button, 'the strip shows a running countdown');
    return { label: button.props.accessibilityLabel, time: h.texts(button).join('') };
  };
  const countdownIsUntouched = () => {
    const timer = timers.getSnapshot().timer;
    assert.equal(timer, startedTimer, 'the same timer object: not restarted, stopped or replaced');
    assert.deepEqual(h.plain(timer), { userId: 'user', workoutId: 'workout', startedAt: NOW - 18_000, durationSeconds: 90 });
  };

  assert.deepEqual(view(), { label: 'Rest timer, 1 minute 12 seconds remaining. Return to workout', time: '1:12' });

  assert.equal(await i18n.languageStore.setPreference('tr'), true);
  assert.deepEqual(view(), { label: 'Dinlenme sayacı, 1 dakika 12 saniye kaldı. Antrenmana dön', time: '1:12' });
  countdownIsUntouched();

  assert.equal(await i18n.languageStore.setPreference('en'), true);
  assert.deepEqual(view(), { label: 'Rest timer, 1 minute 12 seconds remaining. Return to workout', time: '1:12' });
  countdownIsUntouched();
  // A tick after the switches still counts from the original start.
  fakeClock.now = () => NOW + 2_000;
  intervals.at(-1)();
  assert.deepEqual(view(), { label: 'Rest timer, 1 minute 10 seconds remaining. Return to workout', time: '1:10' });
});

test('the Profile header reads Profil in Turkish and Profile in English', async () => {
  const { hooks, i18n } = binding({ device: 'tr-TR' });
  await i18n.languageStore.hydrate();
  const Profile = h.loadFile('app/(app)/(tabs)/profile.tsx', {
    globals: { React: { createElement: h.createElement, Fragment: 'Fragment' } },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      'expo-router': { useFocusEffect: hooks.hooks.useFocusEffect, useRouter: () => ({ push() {} }) },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      '../../../src/i18n': i18n,
      '../../../src/profile/LanguagePicker': { LanguageSetting: () => null },
      '../../../src/api/auth': { fullName: () => 'Test User', initials: () => 'TU' },
      '../../../src/api/body': { fetchBodySummary: async () => ({}) },
      '../../../src/auth/AuthContext': {
        useAuth: () => ({
          user: { id: 'u1', username: 'tester', email: 'a@b.c', weight_unit: 'kg', coach_enabled: false },
          signOut: async () => {}, refreshProfile: async () => {},
        }),
      },
      '../../../src/features': { COACHING_ENABLED: false },
      '../../../src/lightTheme': { light: {} },
      '../../../src/profile/bodySummaryLoader': {
        createBodySummaryLoader: () => ({ load: async () => {}, invalidate() {} }),
        initialBodySummaryState: { userId: null, summary: null, loading: false, error: null },
      },
      '../../../src/profile/profilePresentation': { describeLatestWeight: () => null },
      '../../../src/profile/signOutAction': { createSignOutAction: () => async () => ({ kind: 'ignored' }) },
    },
  }).default;
  const header = () => {
    const tree = h.expand(hooks.render(Profile, {}));
    const headers = h.nodes(tree).filter((node) => node.props?.accessibilityRole === 'header');
    return { first: h.texts(headers[0]).join(''), texts: h.texts(tree) };
  };
  let shown = header();
  assert.equal(shown.first, 'Profil');
  assert.ok(shown.texts.includes('Hesap'));
  assert.ok(shown.texts.includes('Çıkış yap'));
  assert.ok(shown.texts.includes('Kişisel bilgiler'));
  assert.ok(!shown.texts.includes('Sign out'));

  assert.equal(await i18n.languageStore.setPreference('en'), true);
  shown = header();
  assert.equal(shown.first, 'Profile');
  assert.ok(shown.texts.includes('Account'));
});

test('source check: the language code touches no workout/timer/draft state and the provider has no remount key', () => {
  const read = (file) => h.read(file);
  // The language store only knows its own storage; nothing it does reaches workout state.
  for (const file of ['src/i18n/core.ts', 'src/i18n/index.ts', 'src/i18n/storage.ts']) {
    assert.doesNotMatch(read(file), /restTimer|setDraft|activeWorkout|router/);
  }
  // The provider wraps the app without a key, so a language change re-renders rather than remounts.
  const root = read('app/_layout.tsx');
  assert.match(root, /<LanguageProvider>\s*<AuthProvider>/);
  assert.doesNotMatch(root, /key=\{[^}]*language/i);
});

test('UI templates keep all values in both languages without translating user content', () => {
  const en = core.translatorFor('en');
  const tr = core.translatorFor('tr');
  const slots = value => (value.match(/\{\d+\}/g) ?? []).sort();
  for (const [key, text] of Object.entries(messages.uiTurkish)) {
    assert.ok(text.trim(), key);
    assert.deepEqual(slots(text), slots(key), key);
    assert.equal(en.ui(key), key);
    assert.equal(tr.ui(key), text);
  }
  assert.equal(tr.ui('Sign out'), 'Çıkış yap');
  assert.equal(tr.ui('Edit profile. {0}, username {1}', 'Sign out', 'Ada').includes('Sign out'), true);
});

test('Turkish dates, exercise details and assessment follow the app language', () => {
  const tr = core.translatorFor('tr');
  const { describeLatestWeight } = loadTs('src/profile/profilePresentation.ts');
  const latest = describeLatestWeight({ current_weight_kg: '97.2', last_measured_on: '2026-12-16' }, 'kg', tr);
  assert.match(latest.date, /Ara/);
  assert.match(latest.accessibilityLabel, /Son kaydedilen kilo/);
  const { describeExercise } = loadTs('src/exercises/exerciseDetail.ts');
  const view = describeExercise({ name: 'Bench press', equipment: 'barbell', is_compound: true,
    muscles: [{ role: 'primary', name: 'chest', effectiveness: 4 }] }, tr);
  assert.equal(view.title, 'Bench press');
  assert.equal(view.summary, 'Halter · Bileşik');
  assert.equal(view.primary[0].name, 'Göğüs');
  assert.equal(view.primary[0].effectivenessLabel, 'Etki düzeyi 4/5');
  const { buildAssessment } = loadTs('src/diagnosis/assessment.ts');
  const report = buildAssessment({ findings: [], domains: null }, tr);
  assert.equal(report.empty.title, 'Henüz yeterli kayıt yok');
  assert.match(report.limitations[0], /Bu değerlendirme/);
});
