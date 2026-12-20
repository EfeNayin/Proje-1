/* global __dirname */
// Error reporting (Sentry). Run with node --test tests/error-reporting.test.cjs.
//
// The real src/monitoring/errorReporting.ts is loaded with an injected process.env and a
// recording stand-in for @sentry/react-native, so nothing reaches Sentry and the result does
// not depend on the environment running the tests. What this does not show: that the native
// SDK starts in a real build, that an event arrives in the ironhero-mobile project, that native
// crash reports are captured, or that source maps symbolicate. Those are device/account checks
// (docs/archive/tasks/005-mobil-hata-raporlama.md).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const h = require('./support/screen-harness.cjs');

const root = path.resolve(__dirname, '..');
const DSN = 'https://0123456789abcdef0123456789abcdef@o0.ingest.us.sentry.io/0'; // shape only, not a real project

function fakeSentry() {
  const calls = { init: [], captureException: [], wrap: [] };
  return {
    calls,
    module: {
      init: (options) => { calls.init.push(options); },
      captureException: (error) => { calls.captureException.push(error); },
      wrap: (component) => { calls.wrap.push(component); return { wrapped: component }; },
    },
  };
}

function load(env = {}, isDev = false) {
  const sentry = fakeSentry();
  const mod = h.loadFile('src/monitoring/errorReporting.ts', {
    globals: { process: { env }, __DEV__: isDev },
    modules: { '@sentry/react-native': sentry.module },
  });
  return { mod, calls: sentry.calls };
}

// ---------------------------------------------------------------- off without a DSN

test('without a DSN nothing is initialised, nothing is sent and the root is not wrapped', () => {
  for (const dsn of [undefined, '', '   ', 'not-a-dsn', 'http://key@o0.ingest.sentry.io/1', 'https://o0.ingest.sentry.io/1']) {
    const { mod, calls } = load({ EXPO_PUBLIC_SENTRY_DSN: dsn, EXPO_PUBLIC_SENTRY_VERIFY: '1' });
    const Root = () => null;
    assert.equal(mod.initErrorReporting(), false, `dsn ${JSON.stringify(dsn)}`);
    assert.equal(mod.wrapRoot(Root), Root);
    assert.deepEqual(calls, { init: [], captureException: [], wrap: [] });
  }
});

// ---------------------------------------------------------------- configured

test('with a DSN, Sentry is initialised exactly once however often init is called', () => {
  const { mod, calls } = load({ EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: 'staging' });
  assert.equal(mod.initErrorReporting(), true);
  assert.equal(mod.initErrorReporting(), true);
  assert.equal(mod.initErrorReporting(), true);
  assert.equal(calls.init.length, 1);
  assert.equal(calls.init[0].dsn, DSN);
  assert.equal(calls.init[0].environment, 'staging');
  assert.equal(calls.captureException.length, 0, 'no event is sent at start-up unless verification is asked for');
  const Root = () => null;
  assert.deepEqual(mod.wrapRoot(Root), { wrapped: Root });
});

test('errors and native crashes only: no replay, screenshots, tracing, profiling, logs, sessions, breadcrumbs, PII', () => {
  const { mod, calls } = load({ EXPO_PUBLIC_SENTRY_DSN: DSN });
  mod.initErrorReporting();
  const options = calls.init[0];
  assert.equal(options.sendDefaultPii, false);
  assert.equal(options.enableNativeCrashHandling, true);
  for (const key of ['attachScreenshot', 'attachViewHierarchy', 'attachThreads', 'enableCaptureFailedRequests',
    'enableAutoSessionTracking', 'enableAppHangTracking', 'enableAutoPerformanceTracing',
    'enableUserInteractionTracing', 'enableLogs', 'spotlight']) {
    assert.equal(options[key], false, key);
  }
  assert.equal(options.maxBreadcrumbs, 0); // also forwarded to the native SDK
  // The SDK turns tracing/profiling/replay on by the mere presence of these keys.
  for (const key of ['tracesSampleRate', 'tracesSampler', 'profilesSampleRate', 'replaysSessionSampleRate', 'replaysOnErrorSampleRate', '_experiments']) {
    assert.equal(key in options, false, key);
  }
  assert.equal(options.beforeBreadcrumb({ category: 'console', message: 'x' }), null);
  assert.equal(options.beforeSendTransaction({ type: 'transaction' }), null);

  const defaults = ['ReactNativeErrorHandlers', 'Breadcrumbs', 'HttpContext', 'ModulesLoader', 'Dedupe', 'Release', 'ExpoContext', 'DeviceContext']
    .map((name) => ({ name }));
  assert.deepEqual(options.integrations(defaults).map((i) => i.name),
    ['ReactNativeErrorHandlers', 'Dedupe', 'Release', 'ExpoContext', 'DeviceContext']);
});

test('environment: a valid explicit name, otherwise development in dev builds and release in others', () => {
  const env = (value, isDev) => load({ EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: value }, isDev).mod;
  const cfg = (value, isDev) => env(value, isDev).readErrorReportingConfig({ dsn: DSN, environment: value }, isDev);
  assert.equal(cfg('staging', false).environment, 'staging');
  assert.equal(cfg(undefined, true).environment, 'development');
  assert.equal(cfg(undefined, false).environment, 'release');
  assert.equal(cfg('Has Spaces!', false).environment, 'release');
});

// ---------------------------------------------------------------- opt-in verification

test('verification event: one handled synthetic error only when asked for, never in production', () => {
  const staging = load({ EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: 'staging', EXPO_PUBLIC_SENTRY_VERIFY: '1' });
  staging.mod.initErrorReporting();
  staging.mod.initErrorReporting();
  assert.equal(staging.calls.captureException.length, 1);
  assert.match(staging.calls.captureException[0].message, /synthetic/);

  for (const [environment, verify] of [['production', '1'], ['staging', 'true'], ['staging', undefined]]) {
    const other = load({ EXPO_PUBLIC_SENTRY_DSN: DSN, EXPO_PUBLIC_SENTRY_ENVIRONMENT: environment, EXPO_PUBLIC_SENTRY_VERIFY: verify });
    other.mod.initErrorReporting();
    assert.equal(other.calls.captureException.length, 0, `${environment} / ${verify}`);
  }
});

// ---------------------------------------------------------------- what an event may carry

test('beforeSend keeps the error and its identifiers and drops identity, request, health and session data', () => {
  const { mod, calls } = load({ EXPO_PUBLIC_SENTRY_DSN: DSN });
  mod.initErrorReporting();
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';
  const event = {
    event_id: 'e1', timestamp: 1, platform: 'javascript', level: 'error', release: 'com.efenayin.aures@1.0.1+6', dist: '6',
    environment: 'staging',
    user: { id: 'u1', email: 'efe@example.com', ip_address: '1.2.3.4' },
    request: { url: 'https://api.example.com/api/v1/auth/login?x=1', headers: { Authorization: `Bearer ${jwt}` }, data: '{"password":"p"}' },
    breadcrumbs: [{ category: 'fetch', data: { url: 'https://api.example.com/api/v1/nutrition' } }],
    extra: { bodyWeightKg: 82.5, workout: { sets: 3 } },
    modules: { react: '19' },
    server_name: 'Efe’s iPhone',
    transaction: '/profile',
    contexts: {
      device: { name: 'Efe’s iPhone', model: 'iPhone15,2' },
      os: { name: 'iOS', version: '18.1' },
      app: { app_version: '1.0.1', app_build: '6', device_app_hash: 'hash' },
      ota_updates: { update_id: '01a2086d-55fe-78fd-a8cd-6214f0b5258a', is_embedded_launch: false, channel: 'testflight-staging' },
      response: { status_code: 500, data: { detail: 'x' } },
      state: { meals: ['oats'] },
    },
    tags: { 'event.origin': 'javascript', user_email: 'efe@example.com' },
    exception: {
      values: [{
        type: 'ApiError',
        value: `Request to https://api.example.com/api/v1/me?token=abc failed for efe@example.com with Bearer ${jwt}: {"detail":"weight 82.5"}`,
        mechanism: { type: 'onerror', handled: false, data: { body: 'x' } },
        stacktrace: { frames: [{ filename: 'app:///index.bundle', function: 'save', lineno: 1, colno: 2, vars: { password: 'p' } }] },
      }],
    },
    debug_meta: { images: [{ type: 'sourcemap', debug_id: 'd1', code_file: 'app:///index.bundle' }] },
  };
  // Round-tripped: the module runs in its own vm realm, whose objects have other prototypes.
  const out = JSON.parse(JSON.stringify(calls.init[0].beforeSend(JSON.parse(JSON.stringify(event)), {})));
  const text = JSON.stringify(out);

  for (const key of ['user', 'request', 'breadcrumbs', 'extra', 'modules', 'server_name', 'transaction']) {
    assert.equal(key in out, false, key);
  }
  for (const secret of ['efe@example.com', 'Efe’s iPhone', '1.2.3.4', jwt, 'password', '82.5', 'oats', 'token=abc', 'detail', 'hash']) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.deepEqual(Object.keys(out.contexts).sort(), ['app', 'device', 'os', 'ota_updates']);
  assert.deepEqual(out.tags, {
    'event.origin': 'javascript', 'expo-update-id': '01a2086d-55fe-78fd-a8cd-6214f0b5258a', 'expo-is-embedded-update': 'false',
  });
  assert.equal(out.exception.values[0].type, 'ApiError');
  assert.equal(out.exception.values[0].value,
    'Request to https://api.example.com/api/v1/me failed for [email] with Bearer [token]: [body]');
  assert.deepEqual(out.exception.values[0].mechanism, { type: 'onerror', handled: false });
  assert.deepEqual(out.exception.values[0].stacktrace.frames, [{ filename: 'app:///index.bundle', function: 'save', lineno: 1, colno: 2 }]);
  assert.deepEqual(out.debug_meta, event.debug_meta, 'Debug IDs stay so uploaded source maps can be matched');
  assert.equal(out.release, event.release);
  assert.equal(out.dist, '6');
  assert.equal(out.contexts.device.model, 'iPhone15,2');
});

test('free text is capped so a long server message cannot carry a whole payload', () => {
  const { mod } = load({ EXPO_PUBLIC_SENTRY_DSN: DSN });
  assert.equal(mod.redactText('x'.repeat(1000)).length, 301);
  assert.equal(mod.redactText("undefined is not an object (evaluating 'a[0]')"), "undefined is not an object (evaluating 'a[0]')");
});

// ---------------------------------------------------------------- one entry point, no secrets in the app

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(relative);
    return /\.(ts|tsx|js)$/.test(entry.name) ? [relative] : [];
  });
}

test('only src/monitoring/errorReporting.ts uses the SDK, and only the root layout starts it', () => {
  // components/ and hooks/ held only unused Expo template code and were removed; a directory
  // that is added back later is still scanned.
  const dirs = ['app', 'src', 'components', 'hooks'].filter((dir) => fs.existsSync(path.join(root, dir)));
  const files = dirs.flatMap((dir) => walk(dir));
  const sdkUsers = files.filter((file) => /from ["']@sentry\/react-native["']/.test(fs.readFileSync(path.join(root, file), 'utf8')));
  assert.deepEqual(sdkUsers, ['src/monitoring/errorReporting.ts']);
  const starters = files.filter((file) => /initErrorReporting\(\)/.test(fs.readFileSync(path.join(root, file), 'utf8')) && file !== 'src/monitoring/errorReporting.ts');
  assert.deepEqual(starters, ['app/_layout.tsx']);
});

test('the upload token is never an app variable and no DSN or token is committed', () => {
  for (const file of ['app.json', 'app.config.js', 'eas.json', '.env.example', 'package.json', 'src/monitoring/errorReporting.ts']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, /EXPO_PUBLIC_SENTRY_AUTH|EXPO_PUBLIC_[A-Z_]*TOKEN/, file);
    assert.doesNotMatch(text, /sntrys_|sntryu_/, file);
    assert.doesNotMatch(text, /https:\/\/[a-f0-9]{32}@/, file);
  }
  const plugin = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo.plugins
    .find((entry) => Array.isArray(entry) && entry[0] === '@sentry/react-native/expo');
  assert.deepEqual(plugin[1], { url: 'https://sentry.io/', organization: 'ironhero', project: 'ironhero-mobile' });
});
