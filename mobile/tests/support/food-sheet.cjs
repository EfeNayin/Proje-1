const { loadTs } = require('./load-ts.cjs');
const h = require('./screen-harness.cjs');
const theme = loadTs('src/lightTheme.ts');
const math = loadTs('src/nutrition/dietJournal.ts');
const week = loadTs('src/nutrition/dietWeek.ts');
const food = loadTs('src/nutrition/manualFood.ts');
const core = loadTs('src/i18n/core.ts');

function foodSheet(props, lang = 'en') {
  const hooks = h.createHooks();
  const i18n = core.translatorFor(lang);
  let id = 0;
  const globals = { React: { createElement: h.createElement }, Intl };
  const modules = {
    react: hooks.hooks, 'react-native': h.reactNative({ Keyboard: { dismiss() {} } }),
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-crypto': { randomUUID: () => 'new' + (++id) },
    '../i18n': { useI18n: () => i18n }, '../lightTheme': theme,
    './dietJournal': math, './dietWeek': week, './manualFood': food,
  };
  modules['./FoodForm'] = h.loadFile('src/nutrition/FoodForm.tsx', { globals, modules });
  modules['./FoodHub'] = h.loadFile('src/nutrition/FoodHub.tsx', { globals, modules });
  const screen = h.loadFile('src/nutrition/ManualFoodSheet.tsx', { globals, modules }).ManualFoodSheet;
  const render = () => hooks.render(() => h.expand(screen(props)));
  const field = name => {
    const node = h.byLabel(render(), name);
    if (!node) throw Error('Missing control ' + name + ': ' + h.texts(render()).join(' | '));
    return node.props;
  };
  return { render, field, type: (name, value) => field(name).onChangeText(value), tap: name => field(name).onPress() };
}

module.exports = { foodSheet };
