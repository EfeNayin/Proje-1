/* global __dirname */
// The coaching feature flag (EXPO_PUBLIC_FEATURE_COACHING). Run with node --test tests/coaching-flag.test.cjs.
//
// Real files are driven with stand-ins (tests/support/screen-harness.cjs): the flag module is loaded with
// an injected process.env, so these tests give the same result whatever the environment running them has.
// Every request goes through a recording stand-in for the HTTP client, so "no coaching request" is
// checked against a request log. What this does not show: the real router, native layout, or a device.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const h = require('./support/screen-harness.cjs');

const root = path.resolve(__dirname, '..');
const ts = require(require.resolve('typescript', { paths: [process.env.BODYTRACK_DEPENDENCIES || root] }));
const { light } = h.loadFile('src/lightTheme.ts', {});

const features = (value) =>
  h.loadFile('src/features.ts', { globals: { process: { env: value === undefined ? {} : { EXPO_PUBLIC_FEATURE_COACHING: value } } } });
const FLAG_ON = features('1');
const FLAG_OFF = features(undefined);

/** Every file under `dir` (relative to the app root) with one of the extensions. */
function walk(dir, extensions) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(relative, extensions);
    return extensions.some((ext) => entry.name.endsWith(ext)) ? [relative] : [];
  });
}

// ---------------------------------------------------------------- the flag itself

test('flag: only the exact string "1" turns coaching on', () => {
  assert.equal(features('1').COACHING_ENABLED, true);
  for (const value of [undefined, '', '0', 'true', 'TRUE', 'yes', 'on', ' 1', '1 ', '01', '11']) {
    assert.equal(features(value).COACHING_ENABLED, false, `value ${JSON.stringify(value)}`);
  }
});

test('flag: it is read in one module; screens and layouts never touch process.env for it', () => {
  const readers = walk('app', ['.ts', '.tsx']).concat(walk('src', ['.ts', '.tsx']))
    .filter((file) => fs.readFileSync(path.join(root, file), 'utf8').includes('EXPO_PUBLIC_FEATURE_COACHING'));
  assert.deepEqual(readers, ['src/features.ts']);
  // The literal form is what Metro inlines; a dynamic key would silently stay undefined in a build.
  assert.match(fs.readFileSync(path.join(root, 'src/features.ts'), 'utf8'), /process\.env\.EXPO_PUBLIC_FEATURE_COACHING === "1"/);
});

test('flag: .env.example documents it, off by default', () => {
  const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  assert.match(example, /EXPO_PUBLIC_FEATURE_COACHING/);
  assert.match(example, /unset \(the default\)/);
  // Documented as a commented-out line: copying the file must not switch coaching on.
  assert.doesNotMatch(example, /^EXPO_PUBLIC_FEATURE_COACHING=/m);
});

// ---------------------------------------------------------------- the profile screen

function renderProfile(flagModule) {
  const hooks = h.createHooks();
  const pushes = [];
  const Profile = h.loadFile('app/(app)/(tabs)/profile.tsx', {
    globals: { React: { createElement: h.createElement, Fragment: 'Fragment' } },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      'expo-router': { useFocusEffect: hooks.hooks.useFocusEffect, useRouter: () => ({ push: (href) => pushes.push(href) }) },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      // The language row has its own tests (tests/language.test.cjs).
      '../../../src/profile/LanguagePicker': { LanguageSetting: () => null },
      '../../../src/api/auth': { fullName: () => 'Test User', initials: () => 'TU' },
      '../../../src/api/body': { fetchBodySummary: async () => ({}) },
      '../../../src/auth/AuthContext': {
        useAuth: () => ({
          user: { id: 'u1', username: 'tester', email: 'a@b.c', weight_unit: 'kg', coach_enabled: false },
          signOut: async () => {}, refreshProfile: async () => {},
        }),
      },
      '../../../src/features': flagModule,
      '../../../src/lightTheme': { light },
      '../../../src/profile/bodySummaryLoader': {
        createBodySummaryLoader: () => ({ load: async () => {}, invalidate() {} }),
        initialBodySummaryState: { userId: null, summary: null, loading: false, error: null },
      },
      '../../../src/profile/profilePresentation': { describeLatestWeight: () => null },
      '../../../src/profile/signOutAction': { createSignOutAction: () => async () => ({ kind: 'ignored' }) },
    },
  }).default;
  const tree = h.expand(hooks.render(Profile, {}));
  return { texts: h.texts(tree), pushes };
}

test('profile: with the flag off there is no Coaching section, My Coaches, My Athletes or Coach Tools', () => {
  const { texts } = renderProfile(FLAG_OFF);
  for (const hidden of ['Coaching', 'My Coaches', 'My Athletes', 'Coach Tools']) {
    assert.ok(!texts.some((text) => text.includes(hidden)), `${hidden} is visible: ${texts.join(' | ')}`);
  }
  // The rest of the menu is untouched.
  for (const shown of ['Nutrition Goals', 'Daily check-in']) {
    assert.ok(texts.includes(shown), `${shown} missing`);
  }
});

test('profile: with the flag on the Coaching section is as before', () => {
  const { texts } = renderProfile(FLAG_ON);
  for (const shown of ['Coaching', 'My Coaches', 'Coach Tools', 'Connect with a coach using an invite code', 'Turn on to invite athletes']) {
    assert.ok(texts.includes(shown), `${shown} missing: ${texts.join(' | ')}`);
  }
  assert.ok(!texts.includes('My Athletes'), 'a user without coach tools sees "Coach Tools"');
});

// ---------------------------------------------------------------- the finished workout's feedback section

/** The real gate, section, store and API module, with the HTTP client replaced by a request log. */
function feedbackWorld(flagModule) {
  const hooks = h.createHooks();
  const requests = [];
  const sessionStore = {};
  const ts_ = (file, modules, globals) => h.loadFile(file, { modules, globals: { React: { createElement: h.createElement }, ...globals } });
  const coachingApi = ts_('src/api/coaching.ts', {
    './client': { apiRequest: async (route, options) => { requests.push({ method: options?.method ?? 'GET', url: `/api/v1${route}` }); return { items: [] }; } },
  });
  const { createReceivedFeedbackStore, initialReceivedFeedbackState } = ts_('src/coaching/receivedFeedback.ts', {});
  const store = createReceivedFeedbackStore({ list: coachingApi.getReceivedFeedback });
  Object.assign(sessionStore, { receivedFeedbackStore: store });
  const useReceivedFeedback = ts_('src/coaching/useReceivedFeedback.ts', {
    react: hooks.hooks,
    './receivedFeedback': { initialReceivedFeedbackState },
    './receivedFeedbackSession': sessionStore,
  }).useReceivedFeedback;
  const section = ts_('src/coaching/ReceivedFeedbackSection.tsx', {
    'expo-router': { useFocusEffect: hooks.hooks.useFocusEffect },
    react: hooks.hooks,
    'react-native': h.reactNative(),
    '../lightTheme': { light },
    './feedbackDisplay': h.loadFile('src/coaching/feedbackDisplay.ts', {}),
    './presentation': h.loadFile('src/coaching/presentation.ts', {}),
    './receivedFeedback': { initialReceivedFeedbackState },
    './receivedFeedbackSession': sessionStore,
    './useReceivedFeedback': { useReceivedFeedback },
  }).ReceivedFeedbackSection;
  const gate = ts_('src/coaching/ReceivedFeedbackGate.tsx', {
    '../features': flagModule,
    './ReceivedFeedbackSection': { ReceivedFeedbackSection: section },
  }).ReceivedFeedbackSection;
  return { hooks, requests, gate, store };
}

async function renderFeedback(flagModule) {
  const world = feedbackWorld(flagModule);
  const tree = world.hooks.render(() => h.expand(world.gate({ userId: 'u1', workoutId: 'w1' })), {});
  world.hooks.focus();
  await h.settle();
  return { ...world, tree };
}

test('finished workout: with the flag off no feedback section renders and no coaching request is made', async () => {
  const { requests, tree, store } = await renderFeedback(FLAG_OFF);
  assert.equal(tree, null);
  assert.deepEqual(requests, []);
  assert.equal(store.getSnapshot().scope, null, 'the feedback store was never opened');
});

test('finished workout: with the flag on the section loads the feedback as before', async () => {
  const { requests } = await renderFeedback(FLAG_ON);
  assert.deepEqual(h.plain(requests), [{ method: 'GET', url: '/api/v1/coaching/workouts/w1/feedback' }]);
});

test('finished workout: the screen still mounts the section only for finished workouts, through the gate', () => {
  const screen = h.read('app/(app)/workout/[id].tsx');
  assert.match(screen, /isFinished \? <ReceivedFeedbackSection/);
  assert.match(screen, /import \{ ReceivedFeedbackSection \} from "\.\.\/\.\.\/\.\.\/src\/coaching\/ReceivedFeedbackGate"/);
  assert.doesNotMatch(screen, /coaching\/ReceivedFeedbackSection"/, 'the ungated section must not be imported');
});

// ---------------------------------------------------------------- the program screens' draft banner

/**
 * Evaluates the real conditional expression that wraps <RecipientBanner> in a screen file,
 * with the given values in scope, and returns the rendered text and the requests made.
 */
function renderBannerExpression(file, scope, flagModule) {
  const source = h.read(file);
  const parsed = ts.createSourceFile('x.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let banner;
  (function find(node) {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(parsed) === 'RecipientBanner') banner = node;
    ts.forEachChild(node, find);
  })(parsed);
  assert.ok(banner, `${file}: no <RecipientBanner>`);
  let gate = banner;
  while (gate && !ts.isConditionalExpression(gate)) gate = gate.parent;
  assert.ok(gate, `${file}: <RecipientBanner> is not inside a conditional`);

  const requests = [];
  const banners = h.loadFile('src/coaching/RecipientBanner.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      '@expo/vector-icons': { Ionicons: 'Ionicons' },
      'react-native': h.reactNative(),
      '../lightTheme': { light },
      './presentation': h.loadFile('src/coaching/presentation.ts', {}),
    },
  });
  const code = ts.transpileModule(`result = (${gate.getText(parsed)});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const sandbox = {
    React: { createElement: h.createElement },
    COACHING_ENABLED: flagModule.COACHING_ENABLED,
    RecipientBanner: banners.RecipientBanner,
    View: 'View', Text: 'Text',
    styles: new Proxy({}, { get: () => ({}) }),
    ...scope,
    result: undefined,
  };
  vm.runInNewContext(code, sandbox);
  return { texts: h.texts(h.expand(sandbox.result)), requests };
}

const athlete = { username: 'ayse', first_name: 'Ayse', last_name: 'Yilmaz' };
const programScope = { preparedFor: { athlete }, program: { is_active: false } };
const templateScope = { template: { prepared_for: { athlete } } };

for (const [name, file, scope] of [
  ['program', 'app/(app)/program/[id].tsx', programScope],
  ['template', 'app/(app)/program/template/[id].tsx', templateScope],
]) {
  test(`${name} screen: with the flag off a coach's draft shows no "Draft prepared for" banner or coaching copy`, () => {
    const { texts, requests } = renderBannerExpression(file, scope, FLAG_OFF);
    assert.deepEqual(texts, []);
    assert.deepEqual(requests, []);
  });

  test(`${name} screen: with the flag on the draft banner shows as before`, () => {
    const { texts } = renderBannerExpression(file, scope, FLAG_ON);
    assert.ok(texts.includes('Draft prepared for'), texts.join(' | '));
    assert.ok(texts.includes('Ayse Yilmaz'), texts.join(' | '));
  });

  test(`${name} screen: a draft is still the same program with the flag off; only the banner is gated`, () => {
    const source = h.read(file);
    // Delete/activate rules for a prepared draft are not coaching UI; they stay as they were.
    assert.doesNotMatch(source, /COACHING_ENABLED[\s\S]{0,40}(handleDelete|onDelete)/);
    assert.equal((source.match(/COACHING_ENABLED/g) ?? []).length, 2, 'one import and one use');
  });
}

// ---------------------------------------------------------------- /coaching/** routes

const appLayoutFile = 'app/(app)/_layout.tsx';
const coachingRoutes = walk('app/(app)/coaching', ['.tsx']);

function renderAppLayout(flagModule, segments, status = 'signedIn') {
  const Layout = h.loadFile(appLayoutFile, {
    globals: { React: { createElement: h.createElement } },
    modules: {
      'expo-router': { Redirect: 'Redirect', Stack: Object.assign(function Stack() {}, { Screen: function Screen() {} }), useSegments: () => segments },
      'react-native': h.reactNative(),
      '../../src/auth/AuthContext': { useAuth: () => ({ status }) },
      '../../src/features': flagModule,
      '../../src/lightHeaderOptions': { lightHeaderOptions: {} },
      '../../src/lightTheme': { light },
      '../../src/workout/RestTimerPill': { RestTimerOverlay: 'RestTimerOverlay' },
    },
  }).default;
  return Layout();
}

/** The segments expo-router reports for a route file, e.g. ["(app)", "coaching", "athlete", "[linkId]"]. */
const segmentsOf = (file) => ['(app)', ...file.replace(/^app\/\(app\)\//, '').replace(/\.tsx$/, '').split('/').filter((part) => part !== 'index')];

test('routes: there are 11 coaching screens, including the four named in the task', () => {
  assert.equal(coachingRoutes.length, 11);
  const names = coachingRoutes.map((file) => segmentsOf(file).slice(1).join('/'));
  for (const required of ['coaching/athletes', 'coaching/coaches', 'coaching/athlete/[linkId]', 'coaching/program-offer/[offerId]']) {
    assert.ok(names.includes(required), required);
  }
});

test('routes: with the flag off every /coaching/** route redirects to the Workout tab instead of rendering', () => {
  assert.ok(fs.existsSync(path.join(root, 'app/(app)/(tabs)/index.tsx')), 'the redirect target "/" is the Workout tab');
  for (const file of coachingRoutes) {
    const result = renderAppLayout(FLAG_OFF, segmentsOf(file));
    assert.equal(result.type, 'Redirect', file);
    assert.equal(result.props.href, '/', file);
    assert.ok(!('children' in result.props) || result.props.children.length === 0, 'no coaching UI under the redirect');
  }
});

test('routes: with the flag off other screens still render the stack, and signed-out users still go to login', () => {
  for (const segments of [['(app)', '(tabs)'], ['(app)', '(tabs)', 'profile'], ['(app)', 'program', '[id]'], ['(app)', 'workout', '[id]'], ['(app)', 'research']]) {
    assert.equal(renderAppLayout(FLAG_OFF, segments).props.children.some((child) => child?.type?.name === 'Stack'), true, segments.join('/'));
  }
  const signedOut = renderAppLayout(FLAG_OFF, ['(app)', 'coaching', 'coaches'], 'signedOut');
  assert.equal(signedOut.type, 'Redirect');
  assert.equal(signedOut.props.href, '/login');
});

test('routes: with the flag on the same routes render the stack, unchanged', () => {
  for (const file of coachingRoutes) {
    const result = renderAppLayout(FLAG_ON, segmentsOf(file));
    assert.notEqual(result.type, 'Redirect', file);
    assert.equal(result.props.children.some((child) => child?.type?.name === 'Stack'), true, file);
  }
});

test('routes: every coaching screen keeps its registered Stack.Screen title (no nested layout was introduced)', () => {
  const layout = h.read(appLayoutFile);
  const registered = [...layout.matchAll(/<Stack\.Screen name="(coaching\/[^"]+)" options=\{\{ title: "([^"]+)" \}\} \/>/g)].map((match) => match[1]);
  const expected = coachingRoutes.map((file) => file.replace(/^app\/\(app\)\//, '').replace(/\.tsx$/, '')).sort();
  assert.deepEqual([...registered].sort(), expected);
  assert.ok(!fs.existsSync(path.join(root, 'app/(app)/coaching/_layout.tsx')));
  // The guard sits after the signed-out redirect and the layout imports nothing from the coaching modules.
  assert.match(layout, /if \(!COACHING_ENABLED && segments\[1\] === "coaching"\)/);
  assert.doesNotMatch(layout, /^import .*coaching/m);
});

// ---------------------------------------------------------------- sign-out is independent of the flag

test('sign-out: the coaching stores are cleared unconditionally, never behind the flag', () => {
  const auth = h.read('src/auth/AuthContext.tsx');
  assert.doesNotMatch(auth, /features|COACHING_ENABLED/);
  for (const store of ['coachingStore', 'programOffersStore', 'receivedFeedbackStore', 'workoutFeedbackStore', 'programPreparationStore']) {
    assert.match(auth, new RegExp(`${store}\\.reset\\(\\)`), store);
  }
});
