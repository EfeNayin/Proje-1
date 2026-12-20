/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const root = path.resolve(__dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const walk = (dir) =>
  readdirSync(path.join(root, dir)).flatMap((name) => {
    // Always forward slashes (path.join would give backslashes on Windows), because the
    // assertions below compare against and match on '/'-separated paths.
    const rel = path.posix.join(dir, name);
    return statSync(path.join(root, rel)).isDirectory() ? walk(rel) : [rel];
  });
const sources = [...walk('app'), ...walk('src')].filter((f) => /\.tsx?$/.test(f));

// The whole app is light, so appearance is decided in three places only: the
// root (status bar), the (app) stack (header + page colour) and the (auth)
// stack (page colour). These guard that decision against a screen quietly
// reintroducing its own; they are not a substitute for looking at the app.

test('status bar: the root layout is the single owner and every screen is dark-on-light', () => {
  const owners = sources.filter((f) => /expo-status-bar|<StatusBar\b|useIsFocused/.test(read(f)));
  assert.deepEqual(owners, ['app/_layout.tsx']);
  const rootLayout = read('app/_layout.tsx');
  assert.equal(rootLayout.match(/<StatusBar\b/g).length, 1);
  assert.match(rootLayout, /<StatusBar style="dark" \/>/);
});

test('stacks: the (app) stack sets the light header and page colour once; routes do not override colours', () => {
  const layout = read('app/(app)/_layout.tsx');
  assert.match(layout, /screenOptions=\{\{\s*\.\.\.lightHeaderOptions,/);
  assert.match(layout, /contentStyle: \{ backgroundColor: light\.background \}/);
  assert.doesNotMatch(layout, /headerStyle|headerTintColor|romanHeader|lightHeader\b|colors\./);
  const auth = read('app/(auth)/_layout.tsx');
  assert.match(auth, /backgroundColor: light\.background/);
  // No screen sets its own header colours inside the component; the title of the
  // template screen is the one legitimate per-screen header option.
  for (const file of sources.filter((f) => f.startsWith('app/(app)/') && !f.endsWith('_layout.tsx'))) {
    assert.doesNotMatch(read(file), /lightHeaderOptions/, file);
  }
});

test('the light palette is the only one: the dark and Roman palettes are gone and nothing refers to them', () => {
  // src/theme.ts (dark) and src/romanTheme.ts (Roman, with its Cinzel / Plus Jakarta Sans
  // fonts) were removed as unused; lightTheme.ts is the single palette module.
  const modules = sources.filter((f) => /(^|\/)(\w*[tT]heme)\.tsx?$/.test(f));
  assert.deepEqual(modules, ['src/lightTheme.ts']);
  for (const file of sources) {
    const source = read(file);
    assert.doesNotMatch(source, /romanTheme|romanFont|useRomanFonts/, file);
    // A bare `theme` module (the removed dark palette) must not come back unnoticed.
    assert.doesNotMatch(source, /from "[./@a-z]*\/theme";/, file);
  }
});

test('app is light-only: system dialogs and keyboards follow the app, not the device appearance', () => {
  assert.equal(JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8')).expo.userInterfaceStyle, 'light');
});

test('the app shell screens (restoring session, cannot connect) are light too', () => {
  const rootLayout = read('app/_layout.tsx');
  assert.match(rootLayout, /backgroundColor: light\.background/);
  assert.doesNotMatch(rootLayout, /colors\./);
});

test('diagnosis and check-in keep their states distinct and use no palette but the light one', () => {
  const diagnosis = read('app/(app)/diagnosis.tsx');
  // The two empty states are different statements and come from the view model:
  // too little recorded vs. enough recorded but nothing found (which is not "all good").
  assert.match(diagnosis, /view\.empty\.kind === "insufficient"/);
  assert.match(read('src/diagnosis/assessment.ts'), /Not enough records to say anything yet/);
  assert.match(read('src/diagnosis/assessment.ts'), /No observations from the records that are sufficient/);
  assert.match(diagnosis, /Showing the previous result for this period\./);
  assert.match(diagnosis, /lightStatus/);
  const checkin = read('app/(app)/workout/checkin.tsx');
  assert.match(checkin, /Could not start the workout\. Try again\./);
  assert.match(checkin, /Continue to workout/);
  for (const source of [diagnosis, checkin]) assert.doesNotMatch(source, /src\/theme"/);
});
