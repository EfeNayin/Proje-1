// The first-entry maintenance-calorie estimate (client side): the account-owned draft, input
// parsing, the request (no body fat, no experience), the minimal explicit writes, the order and
// failure behaviour of saves, and the screens' skip/back/prefill wiring. The calculation and the
// activity heuristic themselves are tested on the server (backend/tests/test_nutrition.py).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadTs } = require('./support/load-ts.cjs');
const h = require('./support/screen-harness.cjs');

const m = loadTs('src/nutrition/maintenance.ts');
const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const draftWith = (patch) => ({ ...m.emptyDraft(), ...patch });
const PROFILE = { gender: null, date_of_birth: null, height_cm: null };

test('the draft belongs to one account: another account, or a reset, starts empty', () => {
  const store = m.createMaintenanceDraftStore();
  store.update('A', { heightText: '180', sex: 'male' });
  assert.equal(store.get('A').heightText, '180');
  assert.equal(store.get('B').heightText, '', 'B never sees A');
  store.update('B', { heightText: '160' });
  assert.equal(store.get('A').heightText, '', 'and A is not restored from B');
  store.update(null, { heightText: '1' });
  assert.equal(store.get(null).heightText, '');
  store.reset();
  assert.equal(store.get('B').heightText, '');
});

test('inputs: ranges match the API, lb converts to kg at one decimal, comma decimals work', () => {
  assert.deepEqual(plain(m.parseHeightCm('180,5')), { kind: 'ok', value: 180.5 });
  assert.equal(m.parseHeightCm('20').kind, 'invalid');
  assert.equal(m.parseHeightCm('').kind, 'empty');
  assert.deepEqual(plain(m.parseWeightKg('180', 'lb')), { kind: 'ok', value: 81.6 });
  assert.equal(m.parseWeightKg('10', 'kg').kind, 'invalid');
  assert.equal(m.parseWeightKg('500', 'kg').kind, 'invalid');
  assert.equal(m.parseBodyFat('0').kind, 'invalid');
  assert.deepEqual(plain(m.parseBodyFat('18.5')), { kind: 'ok', value: 18.5 });
  assert.deepEqual(plain(m.parseDob('5', '3', '1999')), { kind: 'ok', value: '1999-03-05' });
  for (const bad of [['31', '2', '1999'], ['1', '1', '99'], ['1', '1', '2999'], ['x', '1', '1999'], ['1', '', '1999']]) {
    assert.equal(m.parseDob(...bad).kind, 'invalid', bad.join('/'));
  }
  assert.equal(m.parseDob('', '', '').kind, 'empty');
});

test('typed-but-wrong fields block Continue; blanks do not (the result names what is missing)', () => {
  assert.deepEqual(plain(m.invalidBodyFields(m.emptyDraft(), 'kg')), []);
  const bad = draftWith({ day: '40', month: '1', year: '2000', heightText: '10', weightText: '5', bodyFatText: '99' });
  assert.deepEqual(plain(m.invalidBodyFields(bad, 'kg')), ['dob', 'height', 'weight', 'bodyFat']);
});

test('prefill: saved profile and latest weight fill blanks once; typed values and other sexes are left alone', () => {
  const profile = { gender: 'female', date_of_birth: '1999-03-05', height_cm: '165.0' };
  const patch = m.prefillPatch(m.emptyDraft(), profile, 82.5, 'lb');
  assert.deepEqual(plain(patch), {
    prefilled: true, sex: 'female', year: '1999', month: '3', day: '5', heightText: '165', weightText: '181.9',
  });
  assert.deepEqual(plain(m.prefillPatch(draftWith({ prefilled: true }), profile, 82.5, 'kg')), {});
  const typed = m.prefillPatch(draftWith({ heightText: '170', sex: 'male' }), profile, null, 'kg');
  assert.equal(typed.heightText, undefined);
  assert.equal(typed.sex, undefined);
  assert.equal(m.prefillPatch(m.emptyDraft(), { ...profile, gender: 'other' }, null, 'kg').sex, undefined);
});

test('the estimate request carries only given, valid values; body fat and experience never go in', () => {
  const draft = draftWith({
    sex: 'male', day: '15', month: '1', year: '2004', heightText: '170', weightText: '77',
    bodyFatText: '15', experience: 'advanced', movement: 'seated', sessions: 0, minutes: 60,
  });
  const request = plain(m.buildEstimateRequest(draft, 'kg'));
  assert.deepEqual(request, {
    sex: 'male', date_of_birth: '2004-01-15', height_cm: 170, weight_kg: 77,
    daily_movement: 'seated', sessions_per_week: 0,
  });
  const text = JSON.stringify(request);
  assert.equal(/fat|experience/.test(text), false);
  assert.deepEqual(plain(m.buildEstimateRequest(m.emptyDraft(), 'kg')), {});
  const female = m.buildEstimateRequest(draftWith({ sex: 'female', pregnancy: 'no', sessions: 3, minutes: 45, activityOverride: 'light' }), 'kg');
  assert.equal(female.pregnant_or_breastfeeding, false);
  assert.equal(female.session_minutes, 45);
  assert.equal(female.activity_level, 'light');
  assert.equal(m.buildEstimateRequest(draftWith({ sex: 'male', pregnancy: 'yes' }), 'kg').pregnant_or_breastfeeding, undefined);
});

const FULL = draftWith({ sex: 'male', day: '15', month: '1', year: '2004', heightText: '170', weightText: '77' });
const plan = (draft, profile, latest, today = '2026-06-01') =>
  plain(m.planProfileWrites({ draft, unit: 'kg', profile, latest, today }));

test('writes: only what differs; nothing at all when the profile already matches', () => {
  const saved = { gender: 'male', date_of_birth: '2004-01-15', height_cm: '170.0' };
  const latest = { measured_on: '2026-05-01', weight_kg: '77.0', body_fat_pct: null, notes: null };
  const same = plan(FULL, saved, latest);
  assert.deepEqual(same, { userPatch: {}, weigh: null });
  assert.equal(m.hasWrites(same), false);
  const changed = plan(draftWith({ ...FULL, heightText: '171' }), saved, latest);
  assert.deepEqual(changed.userPatch, { height_cm: 171 });
  assert.equal(changed.weigh, null);
  const fresh = plan(FULL, PROFILE, null);
  assert.deepEqual(fresh.userPatch, { gender: 'male', height_cm: 170, date_of_birth: '2004-01-15' });
  assert.deepEqual(fresh.weigh, { weight_kg: 77, body_fat_pct: null, notes: null });
});

test('writes: a new weight today does not drop same-day body fat or notes; a typed body fat is recorded', () => {
  const saved = { gender: 'male', date_of_birth: '2004-01-15', height_cm: '170' };
  const today = { measured_on: '2026-06-01', weight_kg: '80.0', body_fat_pct: '16.0', notes: 'morning' };
  assert.deepEqual(plan(FULL, saved, today).weigh, { weight_kg: 77, body_fat_pct: 16, notes: 'morning' });
  const earlier = { ...today, measured_on: '2026-05-20' };
  assert.deepEqual(plan(FULL, saved, earlier).weigh, { weight_kg: 77, body_fat_pct: null, notes: null });
  const sameWeight = { ...today, weight_kg: '77.0', body_fat_pct: null, notes: null };
  assert.equal(plan(FULL, saved, sameWeight).weigh, null, 'same weight is not a second measurement');
  assert.deepEqual(plan(draftWith({ ...FULL, bodyFatText: '14' }), saved, sameWeight).weigh,
    { weight_kg: 77, body_fat_pct: 14, notes: null });
});

test('today is read in the account time zone', () => {
  const instant = new Date('2026-06-01T22:30:00Z');
  assert.equal(m.todayIn('Europe/Istanbul', instant), '2026-06-02');
  assert.equal(m.todayIn('UTC', instant), '2026-06-01');
});

function writeDeps({ failOn } = {}) {
  const calls = [];
  const step = (name) => async (arg) => {
    calls.push([name, plain(arg)]);
    if (failOn === name) throw new Error('boom');
  };
  return { calls, deps: { updateMe: step('updateMe'), upsertMeasurement: step('weigh') } };
}
const WRITES = { userPatch: { height_cm: 171 }, weigh: { weight_kg: 77, body_fat_pct: null, notes: null } };

test('the goal confirmation is one request built from the confirmed inputs, with no raw activity answers', () => {
  const d = draftWith({ ...FULL, movement: 'seated', sessions: 3, minutes: 60, bodyFatText: '18,5', experience: 'advanced' });
  assert.deepEqual(plain(m.buildApplyRequest(d, 'kg', { activity_level: 'moderate', nutrition_goal: 'cut' })), {
    sex: 'male', date_of_birth: '2004-01-15', height_cm: 170, weight_kg: 77,
    activity_level: 'moderate', nutrition_goal: 'cut', body_fat_pct: 18.5,
  });
  const woman = draftWith({ ...FULL, sex: 'female', pregnancy: 'no' });
  assert.equal(plain(m.buildApplyRequest(woman, 'kg', { activity_level: 'light', nutrition_goal: 'maintain' })).pregnant_or_breastfeeding, false);
  assert.equal(m.buildApplyRequest(draftWith({ ...FULL, sex: 'female' }), 'kg', { activity_level: 'light', nutrition_goal: 'maintain' }), null, 'no guessed eligibility answer');
  assert.equal(m.buildApplyRequest(draftWith({ ...FULL, heightText: '' }), 'kg', { activity_level: 'light', nutrition_goal: 'maintain' }), null, 'no guessed input');
  assert.equal(typeof m.commitGoalChoice, 'undefined', 'no client-side sequencing of goal writes remains');
});

test('saving details alone never touches goals, and an empty plan makes no request', async () => {
  const w = writeDeps();
  await m.commitWrites(WRITES, {}, w.deps);
  assert.deepEqual(w.calls.map((c) => c[0]), ['weigh', 'updateMe']);
  const none = writeDeps();
  await m.commitWrites({ userPatch: {}, weigh: null }, {}, none.deps);
  assert.deepEqual(none.calls, []);
});

// ── screens ─────────────────────────────────────────────────────────────

const routerSpy = () => {
  const calls = [];
  return {
    calls,
    router: {
      push: (href) => calls.push(['push', plain(href)]),
      dismissTo: (href) => calls.push(['dismissTo', plain(href)]),
      back: () => calls.push(['back']),
    },
  };
};

function questionModules(hooks) {
  const globals = { React: { createElement: h.createElement } };
  const modules = {
    // The harness expands child components outside React. A wheel owns its own scroll ref.
    react: { ...hooks.hooks, useRef: initial => ({ current: initial }) },
    'expo-router': { Stack: { Screen: 'StackScreen' }, useFocusEffect: hooks.hooks.useFocusEffect },
    'react-native': h.reactNative(),
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '../lightTheme': { light: {} },
    '../units/weight': loadTs('src/units/weight.ts'),
  };
  for (let i = 0; i < 9; i++) modules['../../assets/composition/torso-' + i + '.png'] = i;
  const load = name => h.loadFile('src/nutrition/' + name + '.tsx', { globals, modules });
  modules['./MaintenanceParts'] = load('MaintenanceParts');
  // Unlike siblings, the height picker and ruler must not share hook slots.
  const ruler = h.createHooks();
  const { WeightRuler } = h.loadFile('src/nutrition/MeasurementInputs.tsx', {
    globals, modules: { ...modules, react: ruler.hooks },
  });
  return {
    '../../src/nutrition/QuestionFrame': load('QuestionFrame'),
    '../../src/nutrition/MeasurementInputs': { ...load('MeasurementInputs'), WeightRuler: props => ruler.render(WeightRuler, props) },
    '../../src/nutrition/BodyFatInput': load('BodyFatInput'),
  };
}

function tap(world, label) {
  const node = h.byLabel(world.render(), label);
  assert.ok(node, label);
  assert.ok(!node.props.disabled, label + ' disabled');
  node.props.onPress();
}

function bodyWorld(origin, store = m.createMaintenanceDraftStore(), user = { id: 'A', weight_unit: 'kg', gender: 'male', date_of_birth: '1990-02-03', height_cm: '180.0' }) {
  const hooks = h.createHooks();
  const nav = routerSpy();
  const signal = h.loadFile('src/auth/newAccountSignal.ts').createNewAccountSignal();
  signal.set(user.id);
  const screen = h.loadFile('app/(app)/maintenance-body.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      ...questionModules(hooks),
      'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => nav.router, useLocalSearchParams: () => ({ origin }) },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      '../../src/api/body': { fetchBodySummary: async () => ({ current_weight_kg: '82.5' }) },
      '../../src/auth/AuthContext': { useAuth: () => ({ user }) },
      '../../src/auth/newAccountSignal': { newAccountSignal: signal },
      '../../src/lightTheme': { light: {} },
      '../../src/nutrition/MaintenanceParts': {
        ...h.loadFile('src/nutrition/MaintenanceParts.tsx', {
          globals: { React: { createElement: h.createElement } },
          modules: { react: hooks.hooks, 'react-native': h.reactNative(), '../lightTheme': { light: {} } },
        }),
      },
      '../../src/nutrition/maintenance': { ...m, maintenanceDraft: store },
      '../../src/units/weight': loadTs('src/units/weight.ts'),
    },
  }).default;
  return { nav, store, signal, render: () => h.expand(hooks.render(screen)) };
}

test('Skip returns to the origin. New accounts see only sex, with no preselected answer', () => {
  for (const [origin, href] of [['setup', '/'], ['targets', '/profile/nutrition-goals']]) {
    const w = bodyWorld(origin);
    const tree = w.render();
    assert.ok(h.texts(tree).includes('What is your sex?'));
    assert.ok(!h.texts(tree).some(x => /equation|born|height|weight/i.test(x)));
    assert.ok(h.byLabel(tree, 'Continue').props.disabled);
    assert.ok(!h.byLabel(tree, 'Male').props.accessibilityState.checked);
    tap(w, 'Skip for now');
    assert.deepEqual(w.nav.calls, [['dismissTo', href]]);
  }
});

test('pregnancy is a separate step, going back preserves the choice and changing sex clears the answer', () => {
  const w = bodyWorld('setup');
  tap(w, 'Female');
  assert.ok(!h.texts(w.render()).includes('Are you pregnant or breastfeeding?'));
  tap(w, 'Continue');
  assert.ok(h.texts(w.render()).includes('Are you pregnant or breastfeeding?'));
  assert.equal(h.byLabel(w.render(), 'Female'), undefined);
  tap(w, 'No');
  tap(w, 'Back');
  assert.equal(h.byLabel(w.render(), 'Female').props.accessibilityState.checked, true);
  tap(w, 'Male');
  assert.equal(w.store.get('A').pregnancy, null);
  tap(w, 'Continue');
  assert.ok(h.texts(w.render()).includes('When were you born?'));
});

test('a new account chooses date, height, weight and optional fat on separate pages', () => {
  const w = bodyWorld('setup');
  tap(w, 'Male');
  tap(w, 'Continue');
  const adjust = (label, actionName) => h.byLabel(w.render(), label).props.onAccessibilityAction({ nativeEvent: { actionName } });
  adjust('MM', 'increment');
  assert.equal(w.store.get('A').year, '', 'changing the month never invents a birth year');
  assert.ok(h.byLabel(w.render(), 'Continue').props.disabled);
  adjust('Year', 'decrement');
  assert.equal(w.store.get('A').year, '1999');
  tap(w, 'Continue');
  adjust('How tall are you?', 'increment');
  assert.equal(w.store.get('A').heightText, '171');
  tap(w, 'Continue');
  const type = text => h.byLabel(w.render(), 'How much do you weigh?').props.onChangeText(text);
  const ruler = h.nodes(w.render()).find(node => node.props.onResponderGrant);
  ruler.props.onResponderGrant({ nativeEvent: { pageX: 200 } });
  ruler.props.onResponderMove({ nativeEvent: { pageX: 120 } });
  assert.equal(w.store.get('A').weightText, '71');
  type('10');
  assert.ok(h.byLabel(w.render(), 'Continue').props.disabled);
  assert.ok(h.texts(w.render()).some(t => t.includes('20–400 kg')));
  type('97,1');
  const plus = h.byLabel(w.render(), 'Increase by 0.1 kg');
  assert.ok(plus);
  plus.props.onPress();
  assert.equal(w.store.get('A').weightText, '97.2');
  plus.props.onPress();
  assert.equal(w.store.get('A').weightText, '97.3');
  tap(w, 'Decrease by 0.1 kg');
  assert.equal(w.store.get('A').weightText, '97.2');
  const drag = h.nodes(w.render()).find(node => node.props.onResponderGrant);
  drag.props.onResponderGrant({ nativeEvent: { pageX: 160 } });
  drag.props.onResponderRelease({ nativeEvent: { pageX: 152 } });
  assert.equal(w.store.get('A').weightText, '97.3');
  for (let i = 0; i < 10; i++) {
    type('97.' + i);
    assert.equal(m.parseWeightKg(w.store.get('A').weightText, 'kg').value, (970+i)/10);
  }
  type('81,5');
  tap(w, 'lb');
  assert.equal(w.store.get('A').weightText, '81.5');
  tap(w, 'Continue');
  tap(w, '16%');
  assert.equal(w.store.get('A').bodyFatText, '16');
  tap(w, "I don't know");
  assert.equal(w.store.get('A').bodyFatText, '');
  tap(w, 'Back');
  assert.equal(w.store.get('A').weightText, '81.5');
  tap(w, 'Continue');
  assert.deepEqual(w.nav.calls, []);
  tap(w, 'Continue');
  assert.deepEqual(w.nav.calls, [['push', { pathname: '/maintenance-activity', params: { origin: 'setup' } }]]);
  const other = bodyWorld('setup', w.store, { id: 'B', weight_unit: 'kg', ...PROFILE });
  assert.ok(h.byLabel(other.render(), 'Continue').props.disabled);
  assert.equal(other.store.get('B').heightText, '');
});

test('targets prefills saved measurements and switching February to a non-leap year clamps day', async () => {
  const w = bodyWorld('targets');
  w.render();
  await h.settle();
  assert.equal(h.byLabel(w.render(), 'Male').props.accessibilityState.checked, true);
  assert.equal(w.store.get('A').weightText, '82.5');
  const store = m.createMaintenanceDraftStore();
  store.update('A', { ...FULL, year: '2000', month: '2', day: '29' });
  const leap = bodyWorld('setup', store);
  tap(leap, 'Continue');
  h.byLabel(leap.render(), 'Year').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
  assert.equal(store.get('A').day, '28');
});

test('the program finder offers the experience given here but never the days', () => {
  const src = h.read('app/(app)/program-finder.tsx');
  assert.match(src, /maintenanceDraft\.get\(user\?\.id\)\.experience/);
  assert.equal(/maintenanceDraft\.get\([^)]*\)\.(sessions|minutes)/.test(src), false);
});

test('the estimate screens are registered, and the goals screen offers re-entry', () => {
  const layout = h.read('app/(app)/_layout.tsx');
  for (const name of ['maintenance-body', 'maintenance-activity', 'maintenance-result']) {
    assert.ok(layout.includes(`name="${name}"`), name);
  }
  assert.match(h.read('app/(app)/profile/nutrition-goals.tsx'), /pathname: "\/maintenance-body", params: \{ origin: "targets" \}/);
});

test('draft is cleared with the other account state on sign-out and account change', () => {
  const src = h.read('src/auth/AuthContext.tsx');
  assert.match(src, /resetAccountState: \(\) => \{[\s\S]*maintenanceDraft\.reset\(\)/);
});

test('TR and EN both have every maintenance message', () => {
  const messages = h.loadFile('src/i18n/messages.ts');
  const keys = Object.keys(messages.en).filter((k) => k.startsWith('maintenance.'));
  assert.ok(keys.length > 60);
  for (const key of keys) assert.ok(messages.tr[key], key);
});

// ── result screen ───────────────────────────────────────────────────────

function resultWorld(estimate, { language = 'en', origin = 'setup', targets = { calorie_goal: 2200 }, failApply = false, failRefresh = false } = {}) {
  const hooks = h.createHooks();
  const nav = routerSpy();
  const calls = [];
  const rec = (name, value) => async (arg) => { calls.push([name, plain(arg)]); return value; };
  const store = m.createMaintenanceDraftStore();
  store.update('A', { ...FULL, movement: 'seated', sessions: 0 });
  const user = { id: 'A', weight_unit: 'kg', timezone: 'UTC', gender: null, date_of_birth: null, height_cm: null };
  const parts = h.loadFile('src/nutrition/MaintenanceParts.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: { react: hooks.hooks, 'react-native': h.reactNative(), '../lightTheme': { light: {} } },
  });
  const screen = h.loadFile('app/(app)/maintenance-result.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => nav.router, useLocalSearchParams: () => ({ origin }) },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      '../../src/api/auth': { updateMe: rec('updateMe', {}) },
      '../../src/api/body': {
        fetchBodySummary: async () => ({ current_weight_kg: '80.0' }),
        listMeasurements: async () => ({ items: [] }),
        upsertMeasurement: rec('weigh', {}),
      },
      '../../src/api/nutrition': {
        estimateMaintenance: rec('estimate', estimate),
        fetchNutritionGoals: async () => targets,
        applyEstimateGoal: async (arg) => { calls.push(['apply', plain(arg)]); if (failApply) throw new Error('offline'); return {}; },
      },
      '../../src/auth/AuthContext': { useAuth: () => ({ user, refreshProfile: async () => { calls.push(['refresh']); if (failRefresh) throw new Error('offline'); } }) },
      '../../src/lightTheme': { light: {} },
      '../../src/nutrition/MaintenanceParts': parts,
      '../../src/nutrition/TargetPreviewCard': h.loadFile('src/nutrition/TargetPreviewCard.tsx', {
        globals: { React: { createElement: h.createElement } },
        modules: {
          'react-native': h.reactNative(), '../lightTheme': { light: {}, lightMacro: {} },
          './maintenance': m, './MaintenanceParts': parts,
          '../i18n': { useI18n: () => h.englishI18n().core.translatorFor(language) },
        },
      }),
      '../../src/nutrition/maintenance': { ...m, maintenanceDraft: store },
      '../../src/units/weight': loadTs('src/units/weight.ts'),
    },
  }).default;
  const world = { nav, calls, store, render: () => h.expand(hooks.render(screen)) };
  world.show = async () => { world.render(); await h.settle(); return world.render(); };
  return world;
}
const OK = { status: 'ok', missing: [], maintenance_kcal: 2678, suggested_activity_level: 'moderate', activity_level: 'moderate' };

const withTargets = { ...OK, goal_previews: {
  cut: { calorie_goal: 2178, protein_goal_g: 154, carb_goal_g: 256, fat_goal_g: 60 },
  maintain: { calorie_goal: 2678, protein_goal_g: 154, carb_goal_g: 349, fat_goal_g: 74 },
  bulk: { calorie_goal: 3028, protein_goal_g: 154, carb_goal_g: 414, fat_goal_g: 84 },
} };

test('live target cards round calories, switch server macros and save only once', async () => {
  const w = resultWorld(withTargets, { targets: {} });
  const first = await w.show();
  assert.ok(h.texts(first).includes('2,700'));
  assert.equal(h.byLabel(first, 'Light'), undefined);
  assert.ok(h.byLabel(first, 'Continue with maintenance calories'));
  for (const [label, kcal, carbs, fat] of [
    ['Cut', '2,200', 256, 60], ['Maintain', '2,700', 349, 74], ['Bulk', '3,050', 414, 84],
  ]) {
    h.byLabel(w.render(), label).props.onPress();
    const tree = w.render();
    const shown = h.texts(tree);
    for (const expected of [kcal, '154 g', carbs+' g', fat+' g']) assert.ok(shown.includes(expected), expected);
    assert.doesNotMatch(shown.join(' '), /≈|→|500 kcal|will be saved|will be replaced/);
    assert.ok(h.byLabel(tree, 'Start with my goal'));
  }
  h.byLabel(w.render(), 'Calculation details').props.onPress();
  assert.ok(h.texts(w.render()).some(s => s.includes('3,028')));
  assert.deepEqual(w.calls.map(c => c[0]), ['estimate']);
  const button = h.byLabel(w.render(), 'Start with my goal');
  button.props.onPress();
  button.props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map(c => c[0]), ['estimate', 'apply', 'refresh']);
  assert.equal(w.calls[1][1].nutrition_goal, 'bulk');
  assert.equal('calorie_goal' in w.calls[1][1], false);
  assert.equal(w.store.get('A').weightText, '');
  assert.equal(w.store.takeProgramInvite(), true);
  assert.equal(w.store.takeProgramInvite(), false);
});

test('Turkish setup keeps the calorie card free of comparisons and save copy', async () => {
  const w = resultWorld(withTargets, { language: 'tr', targets: {} });
  await w.show();
  tap(w, 'Kilo vermek');
  const texts = h.texts(w.render());
  assert.ok(texts.includes('Kilo vermek · Tahmini hedef'));
  assert.ok(texts.includes('2.200'));
  assert.ok(texts.includes('kcal / gün'));
  assert.ok(texts.includes('Hedefimle başla'));
  assert.doesNotMatch(texts.join(' '), /≈|→|500 kcal|kaydedilecek|2\.700/);
  tap(w, 'Kilo vermek');
  assert.ok(h.texts(w.render()).includes('Koruma kalorisiyle devam et'));
});

test('clearing a selection saves only inputs, keeps experience and protects existing targets', async () => {
  const w = resultWorld(withTargets, { targets: { protein_goal_g: 100 } });
  w.store.update('A', { experience: 'advanced' });
  await w.show();
  h.byLabel(w.render(), 'Cut').props.onPress();
  assert.ok(h.texts(w.render()).some(s => s.includes('will be replaced')));
  h.byLabel(w.render(), 'Cut').props.onPress();
  h.byLabel(w.render(), 'Continue with maintenance calories').props.onPress();
  await h.settle();
  assert.equal('nutrition_goal' in w.calls[1][1], false);
  assert.equal(w.store.get('A').experience, 'advanced');
  assert.equal(w.store.get('B').experience, null);
  assert.equal(w.store.takeProgramInvite(), false);
});

test('editing activity reloads only the estimate and keeps the goal selected', async () => {
  const w = resultWorld(withTargets);
  await w.show();
  h.byLabel(w.render(), 'Cut').props.onPress();
  h.byLabel(w.render(), 'Edit').props.onPress();
  h.byLabel(w.render(), 'Light').props.onPress();
  assert.equal(h.byLabel(w.render(), 'Start with my goal'), undefined);
  await h.settle();
  assert.equal(w.calls[1][1].activity_level, 'light');
  assert.equal(h.byLabel(w.render(), 'Cut').props.accessibilityState.checked, true);
  assert.equal(h.byLabel(w.render(), 'Light'), undefined);
  h.byLabel(w.render(), 'Edit').props.onPress();
  h.byLabel(w.render(), 'Use suggested level').props.onPress();
  w.render();
  await h.settle();
  assert.equal('activity_level' in w.calls[2][1], false);
  assert.deepEqual(w.calls.map(c => c[0]), ['estimate', 'estimate', 'estimate']);
});

test('malformed previews cannot be confirmed and failed saves do not offer a program', async () => {
  const bad = resultWorld({ ...OK, goal_previews: {} });
  assert.ok(h.byLabel(await bad.show(), 'Try again'));
  const w = resultWorld(withTargets, { failApply: true });
  await w.show();
  h.byLabel(w.render(), 'Maintain').props.onPress();
  h.byLabel(w.render(), 'Start with my goal').props.onPress();
  await h.settle();
  assert.equal(w.store.takeProgramInvite(), false);
  assert.ok(w.store.get('A').weightText);
  assert.equal(h.byLabel(w.render(), 'Start with my goal').props.disabled, false);
});

test('result: shows the maintenance estimate with its label and next action, and saves nothing', async () => {
  const w = resultWorld(OK);
  const tree = await w.show();
  const texts = h.texts(tree);
  assert.ok(texts.includes('Estimated maintenance calories'));
  assert.ok(texts.includes('2678 kcal/day'));
  assert.ok(texts.some((t) => t.startsWith('A starting estimate')));
  assert.ok(texts.includes('Set a goal (optional)'));
  assert.equal(h.byLabel(tree, 'Save these details to my profile'), undefined);
  assert.equal(h.byLabel(tree, 'Moderate').props.accessibilityState.checked, true);
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate'], 'a preview only: no weigh-in, profile or goal write');
});

test('result: picking a goal changes nothing until the explicit confirmation, which is then ONE server mutation', async () => {
  const w = resultWorld(OK, { origin: 'targets' });
  await w.show();
  h.byLabel(w.render(), 'Cut').props.onPress();
  const tree = w.render();
  assert.ok(h.texts(tree).includes('Your saved calorie and macro targets will be replaced by the calculated ones.'));
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate'], 'selecting alone writes nothing');
  h.byLabel(tree, 'Save details and set Cut targets').props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'apply', 'refresh'], 'no separate weigh-in, profile or generate call');
  assert.deepEqual(w.calls[1][1], {
    sex: 'male', date_of_birth: '2004-01-15', height_cm: 170, weight_kg: 77, activity_level: 'moderate', nutrition_goal: 'cut',
  });
  assert.equal(w.nav.calls.length, 1);
  assert.equal(w.nav.calls[0][1].pathname, '/profile/nutrition-goals');
});

test('result: a failed apply has no implicit side effect, shows retry feedback, and a retry is again a single mutation', async () => {
  const w = resultWorld(OK, { failApply: true });
  await w.show();
  h.byLabel(w.render(), 'Bulk').props.onPress();
  h.byLabel(w.render(), 'Save details and set Bulk targets').props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'apply'], 'no weigh-in, profile write, generate or profile refresh');
  assert.deepEqual(w.nav.calls, []);
  assert.ok(h.texts(w.render()).includes('Could not save. Nothing further was changed. Try again.'));
  assert.ok(h.texts(w.render()).includes('2678 kcal/day'), 'the estimate stays on screen');
  h.byLabel(w.render(), 'Save details and set Bulk targets').props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'apply', 'apply']);
});

test('result: saving details alone still goes through the separate explicit action and never changes goals', async () => {
  const w = resultWorld(OK, { origin: 'targets' });
  await w.show();
  h.byLabel(w.render(), 'Save these details to my profile').props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'weigh', 'updateMe', 'refresh']);
  assert.equal(w.calls.some((c) => c[0] === 'apply'), false);
});

// ── first entry: finishing saves, then opens the app ────────────────────

const FINISH = 'Save and open the app';
const EXPECTED_PROFILE = { sex: 'male', date_of_birth: '2004-01-15', height_cm: 170, weight_kg: 77, activity_level: 'moderate' };

test('setup: the finish action is distinct from Skip, which saves nothing and opens the app', async () => {
  const w = resultWorld(OK);
  const tree = await w.show();
  assert.ok(h.byLabel(tree, FINISH));
  assert.ok(h.byLabel(tree, 'Skip for now'));
  h.byLabel(tree, 'Skip for now').props.onPress();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate'], 'no apply, weigh-in, profile write or refresh');
  assert.deepEqual(w.nav.calls, [['dismissTo', '/']]);
});

test('setup: finishing without a goal makes ONE save with no goal, and only then opens the app', async () => {
  const w = resultWorld(OK);
  await w.show();
  h.byLabel(w.render(), FINISH).props.onPress();
  assert.deepEqual(w.nav.calls, [], 'the app is not opened before the save has finished');
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'apply', 'refresh']);
  assert.deepEqual(w.calls[1][1], EXPECTED_PROFILE, 'no goal, no raw activity answers, no eligibility for a man');
  assert.equal('nutrition_goal' in w.calls[1][1], false);
  assert.deepEqual(w.nav.calls, [['dismissTo', '/']]);
});

test('setup: a body fat value and a "no" eligibility answer are sent only in the save', async () => {
  const w = resultWorld(OK);
  w.store.update('A', { sex: 'female', pregnancy: 'no', bodyFatText: '22' });
  await w.show();
  h.byLabel(w.render(), FINISH).props.onPress();
  await h.settle();
  assert.equal(w.calls[1][1].pregnant_or_breastfeeding, false);
  assert.equal(w.calls[1][1].body_fat_pct, 22);
});

test('setup: a failed save keeps the person in the setup, with retry feedback and no side effects', async () => {
  const w = resultWorld(OK, { failApply: true });
  await w.show();
  h.byLabel(w.render(), FINISH).props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'apply'], 'no weigh-in, profile write or refresh');
  assert.deepEqual(w.nav.calls, []);
  assert.ok(h.texts(w.render()).includes('Could not save. Nothing further was changed. Try again.'));
  assert.ok(h.byLabel(w.render(), FINISH), 'still offered for a retry');
});

test('setup: a failed profile refresh after a successful save still opens the app', async () => {
  const w = resultWorld(OK, { failRefresh: true });
  await w.show();
  h.byLabel(w.render(), FINISH).props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'apply', 'refresh']);
  assert.deepEqual(w.nav.calls, [['dismissTo', '/']]);
  assert.equal(h.texts(w.render()).includes('Could not save. Nothing further was changed. Try again.'), false);
});

test('setup: a chosen goal is confirmed in the same single save and then opens the app', async () => {
  const w = resultWorld(OK);
  await w.show();
  h.byLabel(w.render(), 'Maintain').props.onPress();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate'], 'choosing alone writes nothing');
  assert.equal(h.byLabel(w.render(), FINISH), undefined, 'one finish action: the goal confirmation');
  h.byLabel(w.render(), 'Save details and set Maintain targets').props.onPress();
  await h.settle();
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'apply', 'refresh']);
  assert.deepEqual(w.calls[1][1], { ...EXPECTED_PROFILE, nutrition_goal: 'maintain' });
  assert.deepEqual(w.nav.calls, [['dismissTo', '/']]);
});

test('setup: the first screen consumes the new-account signal once; Diet Targets never touches it', () => {
  const first = bodyWorld('setup');
  assert.equal(first.signal.isPendingFor('A'), true);
  first.render();
  assert.equal(first.signal.isPendingFor('A'), false);
  const targets = bodyWorld('targets');
  targets.render();
  assert.equal(targets.signal.isPendingFor('A'), true, 'only the setup origin takes it');
});

test('result: missing, under-age and pregnancy answers get a skip or manual path, never a number', async () => {
  const needs = resultWorld({ status: 'needs_input', missing: ['sex', 'weight'], maintenance_kcal: null, suggested_activity_level: null, activity_level: null });
  let tree = await needs.show();
  assert.ok(h.texts(tree).includes('• Sex'));
  assert.ok(h.texts(tree).includes('• Current weight'));
  assert.equal(h.texts(tree).some((t) => /kcal/.test(t)), false);
  h.byLabel(tree, 'Go back and fill in').props.onPress();
  h.byLabel(needs.render(), 'Enter targets by hand').props.onPress();
  h.byLabel(needs.render(), 'Skip for now').props.onPress();
  assert.deepEqual(needs.nav.calls, [['back'], ['dismissTo', '/profile/nutrition-goals'], ['dismissTo', '/']]);

  for (const [status, text] of [['adult_only', 'This estimate is for adults'], ['not_supported', 'We do not calculate an automatic number during pregnancy']]) {
    const w = resultWorld({ status, missing: [], maintenance_kcal: null, suggested_activity_level: null, activity_level: null });
    tree = await w.show();
    assert.ok(h.texts(tree).some((t) => t.startsWith(text)), status);
    assert.ok(h.byLabel(tree, 'Enter targets by hand'));
    assert.equal(h.texts(tree).some((t) => /kcal/.test(t)), false);
    assert.equal(h.byLabel(tree, 'Cut'), undefined, 'no goal offer without an estimate');
  }
});

test('result: correcting the category and reopening against the latest weight rerun the same estimate', async () => {
  const w = resultWorld(OK, { origin: 'targets' });
  await w.show();
  h.byLabel(w.render(), 'Light').props.onPress();
  w.render();
  await h.settle();
  assert.equal(w.calls[1][0], 'estimate');
  assert.equal(w.calls[1][1].activity_level, 'light');
  w.render();
  h.byLabel(w.render(), 'Recalculate with my latest weight').props.onPress();
  await h.settle();
  w.render();
  await h.settle();
  assert.equal(w.calls[2][1].weight_kg, 80);
  assert.deepEqual(w.calls.map((c) => c[0]), ['estimate', 'estimate', 'estimate'], 'still no writes');
});

// ── step 2: movement, current training, optional experience ────────────

function activityWorld(origin, store = m.createMaintenanceDraftStore()) {
  const hooks = h.createHooks();
  const nav = routerSpy();
  const screen = h.loadFile('app/(app)/maintenance-activity.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      ...questionModules(hooks),
      'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => nav.router, useLocalSearchParams: () => ({ origin }) },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      // No api module on purpose: this step can only touch the in-memory draft.
      '../../src/auth/AuthContext': { useAuth: () => ({ user: { id: 'A' } }) },
      '../../src/nutrition/MaintenanceParts': h.loadFile('src/nutrition/MaintenanceParts.tsx', {
        globals: { React: { createElement: h.createElement } },
        modules: { react: hooks.hooks, 'react-native': h.reactNative(), '../lightTheme': { light: {} } },
      }),
      '../../src/nutrition/maintenance': { ...m, maintenanceDraft: store },
      '../../src/programs/recommendation': { EXPERIENCES: ['beginner', 'intermediate', 'advanced'] },
    },
  }).default;
  const press = (label) => h.byLabel(world.render(), label).props.onPress();
  const world = { nav, store, press, render: () => h.expand(hooks.render(screen)) };
  return world;
}
const withOverride = (patch = {}) => {
  const store = m.createMaintenanceDraftStore();
  store.update('A', { movement: 'seated', sessions: 3, minutes: 60, activityOverride: 'active', ...patch });
  return store;
};

test('step 2: changing movement, sessions or minutes drops a manual category correction', () => {
  const answers = [['Some standing or walking', 'movement'], ['5', 'sessions'], ['90 min', 'minutes']];
  for (const [label, field] of answers) {
    const w = activityWorld('setup', withOverride());
    w.render();
    if (field !== 'movement') tap(w, 'Continue');
    if (field === 'minutes') tap(w, 'Continue');
    w.press(label);
    const draft = w.store.get('A');
    assert.equal(draft.activityOverride, null, `${field} resets the override`);
    assert.notEqual(draft[field], field === 'movement' ? 'seated' : null);
  }
});

test('step 2: lifting experience keeps the correction, and tapping it again turns it off', () => {
  const w = activityWorld('setup', withOverride());
  for (let i = 0; i < 3; i++) tap(w, 'Continue');
  w.press('Intermediate');
  assert.equal(w.store.get('A').experience, 'intermediate');
  assert.equal(w.store.get('A').activityOverride, 'active', 'experience never affects the estimate');
  assert.equal(h.byLabel(w.render(), 'Intermediate').props.accessibilityState.checked, true);
  w.press('Intermediate');
  assert.equal(w.store.get('A').experience, null);
  assert.equal(w.store.get('A').activityOverride, 'active');
  assert.equal(h.byLabel(w.render(), 'Intermediate').props.accessibilityState.checked, false);
});

test('step 2: zero sessions clears the duration and hides its question', () => {
  const w = activityWorld('setup', withOverride());
  tap(w, 'Continue');
  tap(w, 'Continue');
  let tree = w.render();
  assert.ok(h.texts(tree).includes('How long is a typical workout?'));
  assert.equal(h.byLabel(tree, '60 min').props.accessibilityState.checked, true);
  tap(w, 'Back');
  w.press('0');
  tap(w, 'Continue');
  tree = w.render();
  const draft = w.store.get('A');
  assert.equal(draft.sessions, 0);
  assert.equal(draft.minutes, null);
  assert.equal(draft.activityOverride, null);
  assert.equal(h.texts(tree).includes('How long is a typical workout?'), false);
  assert.equal(h.byLabel(tree, '90 min'), undefined, 'no duration choices');
  assert.ok(h.byLabel(tree, 'Intermediate'));
  tap(w, 'Back');
  w.press('3');
  assert.equal(w.store.get('A').minutes, null, 'the old duration does not come back');
});

test('step 2: Skip returns to where the flow opened, and neither Skip nor Continue saves anything', () => {
  for (const [origin, href] of [['setup', '/'], ['targets', '/profile/nutrition-goals']]) {
    const w = activityWorld(origin, withOverride());
    w.render();
    const before = JSON.stringify(w.store.get('A'));
    w.press('Skip for now');
    assert.deepEqual(w.nav.calls, [['dismissTo', href]], origin);
    assert.equal(JSON.stringify(w.store.get('A')), before, 'the draft is only in memory, not changed by leaving');
  }
});

test('step 2: Continue opens the result and keeps the origin; the typed step 1 values survive', () => {
  for (const origin of ['setup', 'targets']) {
    const store = withOverride();
    store.update('A', { heightText: '181' });
    const w = activityWorld(origin, store);
    w.render();
    for (let i = 0; i < 4; i++) tap(w, 'Continue');
    assert.deepEqual(w.nav.calls, [['push', { pathname: '/maintenance-result', params: { origin } }]]);
    assert.equal(store.get('A').heightText, '181');
  }
});

test('step 2: going back (the stack\'s own back) leaves the answers for when the person returns', () => {
  const store = withOverride();
  const first = activityWorld('setup', store);
  first.render();
  first.press('Mostly active');
  // The header back pops the screen without any handler of ours; reopening reads the draft again.
  const again = activityWorld('setup', store);
  const tree = again.render();
  assert.equal(h.byLabel(tree, 'Mostly active').props.accessibilityState.checked, true);
  assert.deepEqual(first.nav.calls, []);
});

test('weight ruler reaches every tenth by drag in both languages, including 97.2 and 97.3', () => {
  for (const lang of ['tr', 'en']) {
    const hooks = h.createHooks();
    const { WeightRuler } = h.loadFile('src/nutrition/MeasurementInputs.tsx', {
      globals: { React: { createElement: h.createElement } },
      modules: {
        react: hooks.hooks, 'react-native': h.reactNative(), '../lightTheme': { light: {} },
        '../i18n': { useI18n: () => h.englishI18n().core.translatorFor(lang) },
        '../units/weight': loadTs('src/units/weight.ts'),
      },
    });
    const draft = { weightText: '97' };
    const render = () => h.expand(hooks.render(WeightRuler, { draft, unit: 'kg', change: patch => Object.assign(draft, patch) }));
    const ruler = () => h.nodes(render()).find(node => node.props.onResponderGrant);
    const at = pageX => ({ nativeEvent: { pageX } });
    ruler().props.onResponderGrant(at(200));
    for (let tick = 0; tick < 10; tick++) {
      ruler().props.onResponderMove(at(200 - tick * 8));
      assert.equal(Number(draft.weightText), (970 + tick) / 10);
      assert.equal(ruler().props.accessibilityValue.text, '97' + (lang === 'tr' ? ',' : '.') + tick + ' kg');
    }
    ruler().props.onResponderRelease(at(184));
    assert.equal(draft.weightText, '97.2');
    ruler().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
    assert.equal(draft.weightText, '97.3');
  }
});
