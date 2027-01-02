import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const CYR_RE = /[\u0400-\u04FF]/;

test('R2 hostI18n[ru] & swarmI18n[ru]: full key/pattern parity, 0 CJK, valid regexes, locale resolution & channel budgets', () => {
  const cdp = require(path.join(ROOT, 'cdp.js'));
  const viHost = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'vi.json'), 'utf8'));
  const ruHost = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'ru.json'), 'utf8'));
  assert.equal(ruHost.locale, 'ru');
  assert.deepEqual(Object.keys(ruHost.exact), Object.keys(viHost.exact));
  assert.equal(ruHost.patterns.length, viHost.patterns.length);
  for (const [k, v] of Object.entries(ruHost.exact)) {
    assert.equal(typeof v, 'string', `exact[${k}] must be string`);
    assert.equal(CJK_RE.test(v), false, `CJK leak in host ru.json exact[${k}]: ${v}`);
  }
  for (let i = 0; i < viHost.patterns.length; i++) {
    const bp = viHost.patterns[i], rp = ruHost.patterns[i];
    if (i >= 31 && i <= 42) {
      assert.match(rp.regex, /^\(\?<=\\b\\d\{1,2\}\\s\+\)(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\\b$/);
      assert.equal(CJK_RE.test(rp.regex), false, `CJK 日 lookahead must not remain in ru.json patterns[${i}]`);
    } else {
      assert.equal(rp.regex, bp.regex);
    }
    assert.doesNotThrow(() => new RegExp(rp.regex));
    assert.equal(CJK_RE.test(rp.replacement), false, `CJK leak in host ru.json patterns[${i}]`);
    const bc = (bp.replacement.match(/\$\d+/g) || []).sort().join(',');
    const rc = (rp.replacement.match(/\$\d+/g) || []).sort().join(',');
    assert.equal(rc, bc, `capture mismatch in host ru.json patterns[${i}]`);
  }

  const viSwarm = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'swarm-vi.json'), 'utf8'));
  const ruSwarm = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'swarm-ru.json'), 'utf8'));
  assert.equal(ruSwarm.locale, 'ru');
  assert.deepEqual(Object.keys(ruSwarm.exact), Object.keys(viSwarm.exact));
  assert.equal(ruSwarm.patterns.length, viSwarm.patterns.length);
  assert.deepEqual(Object.keys(ruSwarm.protectedUiKeys), Object.keys(viSwarm.protectedUiKeys));
  for (const [k, v] of Object.entries(ruSwarm.protectedUiKeys)) {
    assert.equal(CYR_RE.test(v), true, `swarm-ru.json protectedUiKeys[${k}] must be Russian, got: ${v}`);
  }
  assert.equal(ruSwarm.optionPatterns.length, viSwarm.optionPatterns.length);
  assert.equal(CJK_RE.test(JSON.stringify(ruSwarm)), false);

  for (const hint of ['ru', 'ru-RU', 'ru-BY', 'ru-KZ', 'russian']) {
    assert.equal(cdp.resolveHostI18nLocale({ language: 'auto', hostLocalization: 'auto' }, hint), 'ru');
  }
  assert.equal(cdp.shouldEnableHostI18n({ language: 'ru', hostLocalization: 'on' }), true);
  assert.equal(cdp.shouldEnableHostI18n({ language: 'ru', hostLocalization: 'off' }), false);
  assert.equal(cdp.shouldEnableSwarmI18n({ language: 'ru', hostLocalization: 'on' }), true);

  const hostExpr = cdp.buildHostI18nExpression({ language: 'ru', hostLocalization: 'on' }, 'ru-RU', { noDiskCache: true });
  const swarmExpr = cdp.buildSwarmI18nExpression({ language: 'ru', hostLocalization: 'on' }, 'ru-RU', { noDiskCache: true });
  assert.ok(Buffer.byteLength(hostExpr, 'utf8') > 0 && Buffer.byteLength(hostExpr, 'utf8') < 573440);
  assert.ok(Buffer.byteLength(swarmExpr, 'utf8') > 0 && Buffer.byteLength(swarmExpr, 'utf8') < 49152);
});

test('R2 thought-translator: Russian MT/prompts/settings/verbs + bidirectional Cyrillic detection', async () => {
  const mt = await import(pathToFileURL(path.join(ROOT, 'vendor', 'thought-translator', 'machine-translate-client.mjs')).href);
  const svc = await import(pathToFileURL(path.join(ROOT, 'vendor', 'thought-translator', 'translator-service.mjs')).href);
  const pr = await import(pathToFileURL(path.join(ROOT, 'vendor', 'thought-translator', 'prompts-ru.mjs')).href);
  assert.equal(mt.mapGtxTargetLang('ru-RU'), 'ru');
  assert.equal(mt.mapBingTargetLang('ru-BY'), 'ru');
  assert.equal(svc.normalizeTargetLang('ru-KZ'), 'ru');
  assert.equal(CJK_RE.test(JSON.stringify(pr)), false);
  assert.ok(svc.SYSTEM_PROMPTS_BY_LANG.ru?.technical && svc.SYSTEM_PROMPTS_BY_LANG.ru?.concise);
  assert.ok(svc.TOOL_SUMMARY_PROMPTS_BY_LANG.ru);

  const ruThought = 'Я проверю обработку ошибок в файле auth.js и обновлю тесты для проверки граничных случаев.';
  const enThought = 'I will inspect the error handling in auth.js and update the tests for edge cases.';
  const mixedThought = `${ruThought}\n\nLet us also verify that all edge cases work properly when the connection drops.`;
  assert.equal(svc.isAlreadyTargetLang(ruThought, 'ru'), true);
  assert.equal(svc.isAlreadyTargetLang(enThought, 'ru'), false);
  assert.equal(svc.isAlreadyTargetLang(mixedThought, 'ru'), false);
  assert.equal(svc.isAlreadyTargetLang(ruThought, 'en'), false);
  assert.equal(svc.isAlreadyTargetLang(ruThought, 'zh-CN'), false);
  assert.equal(svc.isToolSummaryTranslatable('Analyzing configuration files', 'ru'), true);
  assert.equal(svc.isToolSummaryTranslatable('Проверка файлов конфигурации', 'en'), true);
  assert.equal(svc.isToolSummaryTranslatable('Проверка файлов конфигурации', 'zh-CN'), true);

  const verbs = require(path.join(ROOT, 'vendor', 'thought-translator', 'tool-step-verbs.js'));
  assert.equal(verbs.lookupStaticToolVerb('Analyzed', 'ru') ? true : false, true);
  assert.equal(CYR_RE.test(verbs.TOOL_STEP_VERB_LOCALES.ru), true);
  assert.equal(CJK_RE.test(verbs.TOOL_STEP_VERB_LOCALES.ru), false);

  // Verify thought-settings-i18n-ru.js loads cleanly into thought-settings-ui.js inside a fresh VM
  const sliceSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'thought-translator', 'thought-settings-i18n-ru.js'), 'utf8');
  const uiSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'thought-translator', 'thought-settings-ui.js'), 'utf8');
  const g = { console, Math, Date, Object, Array, String, Number, Boolean, RegExp, JSON, Error, Map, Set, URL };
  g.globalThis = g; g.window = g;
  const ctx = vm.createContext(g);
  vm.runInContext(sliceSrc, ctx);
  assert.equal(g.__agThSetRu.wb[0].split('|').length, 48);
  assert.equal(g.__agThSetRu.wb[1].length, 7);
  assert.equal(g.__agThSetRu.extra.split('|').length, 33);
  assert.equal(CJK_RE.test(JSON.stringify(g.__agThSetRu)), false);
  vm.runInContext(uiSrc, ctx);
  assert.ok(g.__agPrismThoughtSettingsUi);
});

test('R2 addons (inline-diff, wallpaper, prompt-enhancer, context-guard, prompt-suggester): full Russian coverage & 0 CJK leaks', async () => {
  const idMod = require(path.join(ROOT, 'vendor', 'inline-diff', 'inline-diff-i18n.js'));
  assert.ok(idMod.SUPPORTED_LOCALES.includes('ru'));
  assert.equal(idMod.normalizeLang('ru-RU'), 'ru');
  assert.equal(Object.keys(idMod.DICT.ru).length, Object.keys(idMod.DICT.en).length);
  assert.equal(CJK_RE.test(JSON.stringify(idMod.DICT.ru)), false);

  const hudMod = require(path.join(ROOT, 'vendor', 'wallpaper', 'hud-i18n.js'));
  assert.equal(hudMod.normalizeLang('ru-RU'), 'ru');
  assert.equal(Object.keys(hudMod.HUD_I18N.ru).length, hudMod.HUD_I18N_KEYS.length);
  assert.equal(CJK_RE.test(JSON.stringify(hudMod.HUD_I18N.ru)), false);

  const wsMod = require(path.join(ROOT, 'vendor', 'wallpaper', 'settings-ui-i18n.js'));
  assert.equal(wsMod.normalizeLang('ru-RU'), 'ru');
  assert.equal(Object.keys(wsMod.WALLPAPER_I18N.ru).length, wsMod.I18N_KEYS.length);
  assert.equal(CJK_RE.test(JSON.stringify(wsMod.WALLPAPER_I18N.ru)), false);

  const plaqueSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'wallpaper', 'home-plaque.js'), 'utf8');
  assert.match(plaqueSrc, /\bru:\s*\{[\s\S]*?untitled:\s*'[^']*'/);

  const peMod = require(path.join(ROOT, 'vendor', 'prompt-enhancer', 'prompt-enhancer-i18n.js'));
  assert.equal(peMod.resolveLocale('ru-RU'), 'ru');
  assert.equal(Object.keys(peMod.CLIENT_TEXT.ru).length, Object.keys(peMod.CLIENT_TEXT.en).length);
  assert.equal(CJK_RE.test(JSON.stringify(peMod.CLIENT_TEXT.ru)), false);

  const cgMod = require(path.join(ROOT, 'vendor', 'context-guard', 'context-guard-i18n.js'));
  assert.equal(cgMod.LOCALE_MAP.ru, 11);
  assert.equal(cgMod.resolveLocaleIdx('ru-RU'), 11);
  for (const [k, vals] of Object.entries(cgMod.COPY)) {
    assert.equal(vals.length, 12, `context-guard COPY[${k}] must have 12 locales`);
    assert.equal(CJK_RE.test(vals[11]), false, `CJK leak in context-guard COPY[${k}][11]`);
  }

  const sgSvc = await import(pathToFileURL(path.join(ROOT, 'vendor', 'prompt-suggester', 'suggester-service.mjs')).href);
  assert.equal(sgSvc.detectConversationLang([{ role: 'user', text: 'Проверь обработку ошибок в этом модуле' }], 'en'), 'ru');
});

test('R2 Russian polish regressions: host-i18n dates/plurals, swarm-ru protectedUiKeys, and effort-slider Russian label parsing', () => {
  const ruHost = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'ru.json'), 'utf8'));
  const engFactory = require(path.join(ROOT, 'vendor', 'host-i18n', 'host-i18n-engine.js'));
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const [, , createHostI18nEngine] = engFactory.createHostI18nEngineMod(globalThis, /[A-Za-z]/, /[\u4e00-\u9fa5]/, hasOwn, (v) => typeof v === 'function');
  const hostEng = createHostI18nEngine(ruHost, { locale: 'ru' });
  assert.equal(hostEng.translateUnit('Dec 28'), '28 дек.');
  assert.equal(hostEng.translateUnit('May 9, 2026'), '9 мая 2026');
  assert.equal(hostEng.translateUnit('Dec 25 – 28'), '25–28 дек.');
  assert.equal(hostEng.translateUnit('Dec 25 – Jan 2'), '25 дек. – 2 янв.');
  assert.equal(hostEng.translateUnit('Dec 28, 3:45 PM'), '28 дек., 3:45 PM');
  assert.equal(hostEng.translateUnit('1 subagent'), 'Субагентов: 1');
  assert.equal(hostEng.translateUnit('1 insertion(+)'), 'Добавлений: 1 (+)');

  const ruSwarm = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'host-i18n', 'swarm-ru.json'), 'utf8'));
  const swarmEng = createHostI18nEngine(ruSwarm, { locale: 'ru' });
  assert.equal(swarmEng.translateUnit('1 needs you'), 'Ждут вас: 1');
  assert.equal(swarmEng.translateUnit('1 thread open'), 'Открыто потоков: 1');
  assert.equal(swarmEng.translateUnit('last seen 5m ago'), '5 мин назад');

  const slider = require(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'));
  const ruDoc = { documentElement: { getAttribute: (k) => (k === 'data-ag-cs-lang' ? 'ru' : '') } };
  const ruModels = [
    { label: 'Gemini Neon Выключено', modelId: 'gn-off' },
    { label: 'Gemini Neon Низкий', modelId: 'gn-low' },
    { label: 'Gemini Neon (Средний)', modelId: 'gn-med' },
    { label: 'Gemini Neon Высокий', modelId: 'gn-high' },
    { label: 'Gemini Neon (Сверхвысокий)', modelId: 'gn-xhigh' },
  ];
  const idx = slider.normalizeEffortIndex(null, ruModels);
  const prof = slider.resolveModelEffortProfile({ selectedModel: ruModels[3], modelOptions: ruModels, effortIndex: idx }, null, null, null, ruDoc, {});
  assert.equal(prof?.baseName, 'Gemini Neon');
  assert.equal(prof?.currentEffort, 'high');
  assert.deepEqual(prof?.levels.map((l) => l.effort), ['off', 'low', 'medium', 'high', 'xhigh']);
  const profShort = slider.resolveModelEffortProfile(
    { selectedModel: { label: 'Gemini Neon Выс.', modelId: 'gn-high-short' }, modelOptions: ruModels, effortIndex: idx },
    null, null, null, ruDoc, {}
  );
  assert.equal(profShort?.currentEffort, 'high');
});
