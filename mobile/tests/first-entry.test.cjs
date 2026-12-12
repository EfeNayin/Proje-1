// The optional first entry: who is sent to the welcome step (only an account the sign-in just
// created, once), what the welcome and program-finder screens do, and the recommendation rule.
// The auth side runs the real session controller, API client, token storage and onboarding
// code from source (support/session-world.cjs); the screens run in the screen harness.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { REFRESH_KEY, createServer, createWorld, reply } = require('./support/session-world.cjs');
const h = require('./support/screen-harness.cjs');

const plain = (value) => JSON.parse(JSON.stringify(value));
const outcome = (promise) => promise.then((value) => ({ value }), (error) => ({ error }));
const OFFER = {
  token: 'onboarding-token', expires_in: 900, provider: 'google', email: 'new@gmail.com',
  email_is_usable: true, is_private_email: false, first_name: 'Efe', suggested_username: 'efe',
};

// ── who gets the welcome ────────────────────────────────────────────────

function authApp() {
  const world = createWorld();
  const server = createServer(world.net);
  const client = world.load('api/client');
  const socialApi = world.load('api/social');
  const { createNewAccountSignal } = world.load('auth/newAccountSignal');
  const { createSessionController } = world.load('auth/sessionController');
  const { createAttemptGate } = world.load('auth/attemptGate');
  const onboardingModule = world.load('social/onboarding');
  const signal = createNewAccountSignal();
  const views = [];
  // Wired as AuthContext wires it.
  const controller = createSessionController({
    resetAccountState: () => undefined,
    apply: (view) => views.push(view),
    newAccount: signal.set,
  });
  client.setOnSessionExpired(() => controller.sessionExpired());
  const onboardingStore = onboardingModule.createOnboardingStore();
  const onboarding = onboardingModule.createOnboarding({
    store: onboardingStore,
    establish: controller.establish,
    complete: socialApi.socialComplete,
    linkExisting: socialApi.socialLinkExisting,
    gate: createAttemptGate(),
  });
  const lastUser = () => views[views.length - 1]?.user?.id ?? null;
  return { ...world, server, client, signal, controller, views, onboarding, onboardingStore, lastUser };
}

/** What the auth redirect would do for the account now shown. */
function redirectFor(t) {
  return t.signal.isPendingFor(t.lastUser()) ? '/welcome' : '/';
}

test('an existing account signing in with a password goes to the standard home', async () => {
  const t = authApp();
  await t.controller.signIn('a@example.com', 'right');
  assert.equal(t.lastUser(), 'A');
  assert.equal(redirectFor(t), '/');
});

test('email sign-up opens the welcome once, for that account only', async () => {
  const t = authApp();
  await t.controller.signUp({ email: 'a@example.com', password: 'right', username: 'aaa' });
  assert.equal(redirectFor(t), '/welcome');
  assert.equal(t.signal.isPendingFor('B'), false, 'never pending for another account');
  assert.equal(t.signal.take('A'), true, 'the welcome consumes it');
  assert.equal(redirectFor(t), '/', 'a second redirect goes home');
  assert.equal(t.signal.take('A'), false);
});

test('a refused sign-up marks nobody', async () => {
  const t = authApp();
  const result = await outcome(t.controller.signUp({ email: 'a@example.com', password: 'wrong', username: 'aaa' }));
  assert.equal(result.error.status, 401);
  assert.equal(t.signal.isPendingFor('A'), false);
});

test('Google/Apple account creation opens the welcome; linking an existing account does not', async () => {
  const created = authApp();
  created.onboardingStore.begin(OFFER);
  created.net.override((e) => e.path === '/auth/social/complete', () => reply(201, { user: { id: 'N', email: 'new@gmail.com' }, tokens: created.server.seed('A') }));
  assert.deepEqual(plain(await created.onboarding.create({ username: 'efe', firstName: '', email: '' })), { kind: 'success' });
  assert.equal(redirectFor(created), '/welcome');

  const linked = authApp();
  linked.onboardingStore.begin(OFFER);
  linked.net.override((e) => e.path === '/auth/social/link-existing', () => reply(200, { user: { id: 'A', email: 'a@example.com' }, tokens: linked.server.seed('A') }));
  assert.deepEqual(plain(await linked.onboarding.link({ email: 'a@example.com', password: 'right' })), { kind: 'success' });
  assert.equal(linked.lastUser(), 'A');
  assert.equal(redirectFor(linked), '/');
});

test('a known Google/Apple identity signing in goes to the standard home', async () => {
  const t = authApp();
  const pair = t.server.seed('A');
  const result = await t.controller.signInWithProvider(async () => ({ status: 'signed_in', user: { id: 'A', email: 'a@example.com' }, tokens: pair, onboarding: null }));
  assert.deepEqual(plain(result), { kind: 'signedIn' });
  assert.equal(redirectFor(t), '/');
});

test('a restored session on launch goes to the standard home', async () => {
  const t = authApp();
  const pair = t.server.seed('A');
  t.store.data.set(REFRESH_KEY, pair.refresh_token);
  t.net.override((e) => e.path === '/users/me', () => reply(200, { id: 'A', email: 'a@example.com' }));
  const restored = await t.controller.restore();
  assert.equal(restored.status, 'signedIn');
  assert.equal(t.signal.isPendingFor('A'), false);
});

test('sign-out, or another account signing in, leaves nothing pending from the new account', async () => {
  const out = authApp();
  await out.controller.signUp({ email: 'a@example.com', password: 'right', username: 'aaa' });
  await out.controller.signOut();
  assert.equal(out.signal.isPendingFor('A'), false);

  const switched = authApp();
  await switched.controller.signUp({ email: 'a@example.com', password: 'right', username: 'aaa' });
  await switched.controller.signIn('b@example.com', 'right');
  assert.equal(switched.lastUser(), 'B');
  assert.equal(switched.signal.isPendingFor('A'), false);
  assert.equal(redirectFor(switched), '/');
});

test('a sign-up answer that arrives after another account signed in marks nobody', async () => {
  const t = authApp();
  const slow = t.net.hold((c) => c.path === '/auth/register');
  const signUp = outcome(t.controller.signUp({ email: 'a@example.com', password: 'right', username: 'aaa' }));
  await slow.reached;
  await t.controller.signIn('b@example.com', 'right');
  slow.respond(reply(201, { user: { id: 'A', email: 'a@example.com' }, tokens: t.server.seed('A') }));
  assert.equal((await signUp).error.name, 'SessionChangedError');
  assert.equal(t.signal.isPendingFor('A'), false);
  assert.equal(redirectFor(t), '/');
});

test('a forced expiry clears a pending welcome', async () => {
  const t = authApp();
  await t.controller.signUp({ email: 'a@example.com', password: 'right', username: 'aaa' });
  t.controller.sessionExpired();
  assert.equal(t.signal.isPendingFor('A'), false);
});

test('the auth layout redirects a pending new account to /welcome, everyone else to /', () => {
  const signal = h.loadFile('src/auth/newAccountSignal.ts').createNewAccountSignal();
  let auth = { status: 'signedIn', user: { id: 'A' } };
  const layout = h.loadFile('app/(auth)/_layout.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      'expo-router': { Redirect: 'Redirect', Stack: 'Stack' },
      '../../src/auth/AuthContext': { useAuth: () => auth },
      '../../src/auth/newAccountSignal': { newAccountSignal: signal },
      '../../src/lightTheme': { light: { background: '#fff' } },
    },
  }).default;
  assert.equal(layout().props.href, '/');
  signal.set('A');
  assert.equal(layout().props.href, '/welcome');
  auth = { status: 'signedIn', user: { id: 'B' } };
  assert.equal(layout().props.href, '/', 'pending for A never sends B');
  auth = { status: 'signedOut', user: null };
  assert.equal(layout().type, 'Stack');
});

// ── the welcome step ────────────────────────────────────────────────────

function routerSpy() {
  const calls = [];
  return {
    calls,
    router: {
      push: (href) => calls.push(['push', plain(href)]),
      replace: (href) => calls.push(['replace', plain(href)]),
      dismissTo: (href) => calls.push(['dismissTo', plain(href)]),
      back: () => calls.push(['back']),
    },
  };
}

function welcomeWorld() {
  const hooks = h.createHooks();
  const nav = routerSpy();
  const signal = h.loadFile('src/auth/newAccountSignal.ts').createNewAccountSignal();
  signal.set('A');
  const screen = h.loadFile('app/(app)/welcome.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => nav.router },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      '../../src/auth/AuthContext': { useAuth: () => ({ user: { id: 'A' } }) },
      '../../src/auth/newAccountSignal': { newAccountSignal: signal },
      '../../src/lightTheme': { light: {} },
    },
  }).default;
  return { nav, signal, render: () => hooks.render(screen) };
}

test('the welcome offers Program, Workout and Nutrition and a visible skip, and is consumed as it opens', () => {
  const w = welcomeWorld();
  const tree = w.render();
  assert.equal(w.signal.isPendingFor('A'), false, 'reopening never replays it');
  const labels = h.nodes(tree).filter((n) => n.type === 'Pressable').map((n) => n.props.accessibilityLabel);
  assert.deepEqual(labels, ['Find a program', 'Log a workout', 'Set nutrition goals', 'Skip for now']);
  assert.ok(h.texts(tree).includes('Where do you want to start?'));
});

test('each welcome choice routes to an existing screen and creates nothing', () => {
  const cases = [
    ['Find a program', ['push', '/program-finder']],
    ['Log a workout', ['dismissTo', '/']],
    ['Set nutrition goals', ['push', { pathname: '/maintenance-body', params: { origin: 'welcome' } }]],
    ['Skip for now', ['dismissTo', '/']],
  ];
  for (const [label, expected] of cases) {
    const w = welcomeWorld();
    h.byLabel(w.render(), label).props.onPress();
    assert.deepEqual(w.nav.calls, [expected], label);
  }
});

// ── the program finder ──────────────────────────────────────────────────

const SUMMARIES = [
  { id: 'beginner-full-body-ab', level: 'Beginner', name: 'Full Body A/B', sessions_per_week: 3 },
  { id: 'intermediate-upper-lower', level: 'Intermediate', name: 'Upper/Lower', sessions_per_week: 4 },
  { id: 'advanced-push-pull-legs', level: 'Advanced', name: 'Push/Pull/Legs', sessions_per_week: 6 },
];

function finderWorld({ fail = false } = {}) {
  const hooks = h.createHooks();
  const nav = routerSpy();
  const spies = { list: 0, copy: 0, get: 0 };
  const failing = { value: fail };
  const screen = h.loadFile('app/(app)/program-finder.tsx', {
    globals: { React: { createElement: h.createElement } },
    modules: {
      'expo-router': { Stack: { Screen: 'StackScreen' }, useRouter: () => nav.router },
      react: hooks.hooks,
      'react-native': h.reactNative(),
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
      '../../src/api/examplePrograms': {
        listExamplePrograms: async () => { spies.list++; if (failing.value) throw new Error('offline'); return SUMMARIES; },
        getExampleProgram: async () => { spies.get++; return {}; },
        copyExampleProgram: async () => { spies.copy++; return {}; },
      },
      '../../src/lightTheme': { light: {} },
      '../../src/auth/AuthContext': { useAuth: () => ({ user: { id: 'A' } }) },
      '../../src/nutrition/maintenance': { maintenanceDraft: { get: () => ({ experience: null }) } },
      '../../src/programs/exampleLibrary': h.loadFile('src/programs/exampleLibrary.ts'),
      '../../src/programs/recommendation': h.loadFile('src/programs/recommendation.ts'),
    },
  }).default;
  const w = {
    nav, spies, failing,
    render: () => hooks.render(screen),
    async show() { w.render(); await h.settle(); return w.render(); },
    async choose(experience, days) {
      h.byLabel(w.render(), experience).props.onPress();
      h.byLabel(w.render(), days === 1 ? '1 day per week' : `${days} days per week`).props.onPress();
      await h.settle();
      return w.render();
    },
  };
  return w;
}

test('both questions are on one screen, as accessible radio choices; nothing is suggested until both are chosen', async () => {
  const w = finderWorld();
  const tree = await w.show();
  const radios = h.nodes(tree).filter((n) => n.props?.accessibilityRole === 'radio').map((n) => n.props.accessibilityLabel);
  assert.deepEqual(radios, ['Beginner', 'Intermediate', 'Advanced', '1 day per week',
    ...[2, 3, 4, 5, 6, 7].map((d) => `${d} days per week`)]);
  assert.ok(h.texts(tree).includes('Choose both to see a suggestion.'));
  h.byLabel(tree, 'Beginner').props.onPress();
  const half = w.render();
  assert.equal(h.byLabel(half, 'Beginner').props.accessibilityState.checked, true);
  assert.ok(h.texts(half).includes('Choose both to see a suggestion.'));
});

test('a beginner with 3 days is shown Full Body A/B, and only a deliberate tap opens the preview, with no write', async () => {
  const w = finderWorld();
  await w.show();
  const tree = await w.choose('Beginner', 3);
  const card = h.byLabel(tree, 'Full Body A/B, Beginner, 3 sessions per week');
  assert.ok(card, 'one suggestion, inline');
  assert.deepEqual(w.nav.calls, [], 'choosing navigates nowhere');
  card.props.onPress();
  assert.deepEqual(w.nav.calls, [['push', { pathname: '/example-program/[id]', params: { id: 'beginner-full-body-ab' } }]]);
  assert.equal(w.spies.copy, 0);
});

test('1 or 2 days fits no current plan: said plainly, with browse and skip, not as an error', async () => {
  const w = finderWorld();
  await w.show();
  const tree = await w.choose('Advanced', 2);
  assert.ok(h.texts(tree).includes('No example program fits 2 days a week yet.'));
  assert.equal(h.texts(tree).includes('Example programs are not available right now.'), false);
  assert.equal(h.nodes(tree).some((n) => /sessions? per week$/.test(n.props?.accessibilityLabel ?? '')), false);
  h.byLabel(tree, 'Browse example programs').props.onPress();
  h.byLabel(tree, 'Skip for now').props.onPress();
  assert.deepEqual(w.nav.calls, [['dismissTo', '/'], ['dismissTo', '/']]);
  const one = await w.choose('Beginner', 1);
  assert.ok(h.texts(one).includes('No example program fits 1 day a week yet.'));
});

test('an unavailable catalogue is told apart from no fit, and a retry recovers', async () => {
  const w = finderWorld({ fail: true });
  await w.show();
  let tree = await w.choose('Beginner', 3);
  assert.ok(h.texts(tree).includes('Example programs are not available right now.'));
  assert.equal(h.texts(tree).some((t) => t.startsWith('No example program fits')), false);
  w.failing.value = false;
  h.byLabel(tree, 'Try loading example programs again').props.onPress();
  await h.settle();
  tree = w.render();
  assert.ok(h.byLabel(tree, 'Full Body A/B, Beginner, 3 sessions per week'));
  assert.equal(w.spies.copy, 0);
});

test('the schedule is never above the chosen days: an advanced lifter with 5 days gets Upper/Lower, not 6-day PPL', async () => {
  const w = finderWorld();
  await w.show();
  assert.ok(h.byLabel(await w.choose('Advanced', 5), 'Upper/Lower, Intermediate, 4 sessions per week'));
  assert.ok(h.byLabel(await w.choose('Advanced', 6), 'Push/Pull/Legs, Advanced, 6 sessions per week'));
});

// ── the rule itself ─────────────────────────────────────────────────────

const { recommendExample } = h.loadFile('src/programs/recommendation.ts');
const pick = (examples, experience, days) => recommendExample(examples, experience, days)?.id ?? null;

test('eligible means level at most the experience and sessions at most the days', () => {
  assert.equal(pick(SUMMARIES, 'beginner', 3), 'beginner-full-body-ab');
  assert.equal(pick(SUMMARIES, 'beginner', 7), 'beginner-full-body-ab', 'never above the experience');
  assert.equal(pick(SUMMARIES, 'intermediate', 3), 'beginner-full-body-ab', 'never above the days');
  assert.equal(pick(SUMMARIES, 'intermediate', 4), 'intermediate-upper-lower');
  assert.equal(pick(SUMMARIES, 'advanced', 7), 'advanced-push-pull-legs');
  for (const exp of ['beginner', 'intermediate', 'advanced']) {
    assert.equal(pick(SUMMARIES, exp, 1), null);
    assert.equal(pick(SUMMARIES, exp, 2), null);
  }
  assert.equal(pick([], 'advanced', 7), null);
});

test('closest experience first, then closest days, then catalogue order', () => {
  const list = [
    { id: 'b4', level: 'Beginner', sessions_per_week: 4 },
    { id: 'i2', level: 'Intermediate', sessions_per_week: 2 },
    { id: 'i3a', level: 'Intermediate', sessions_per_week: 3 },
    { id: 'i3b', level: 'Intermediate', sessions_per_week: 3 },
  ];
  assert.equal(pick(list, 'intermediate', 4), 'i3a', 'experience beats days; ties keep catalogue order');
  assert.equal(pick(list, 'advanced', 2), 'i2');
  assert.equal(pick([{ id: 'x', level: 'Expert', sessions_per_week: 1 }], 'advanced', 7), null, 'an unknown level is skipped');
});
