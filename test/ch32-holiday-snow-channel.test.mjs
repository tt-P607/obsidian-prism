import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require(path.join(ROOT, 'cdp.js'));
const { ADDON_CHANNEL_SPECS } = require(path.join(ROOT, 'src', 'channels', 'channel-specs-addons.cjs'));
const { HOLIDAY_SNOW_REMOVE_EXPRESSION, CHANNEL_TEARDOWN_MAP } = require(path.join(ROOT, 'src', 'channels', 'channel-teardowns.cjs'));

test('Ch32 holidaySnow is extracted from Ch1 RUNTIME_PARTS and keeps Ch1 auto well below 512 KB Law 4 ceiling', () => {
  assert.equal(cdp.RUNTIME_PARTS.includes('src/runtime/holiday-snow-enhancer.js'), false);
  const spec = ADDON_CHANNEL_SPECS.find((s) => s.id === 'holidaySnow');
  assert.ok(spec, 'ADDON_CHANNEL_SPECS must register holidaySnow');
  assert.equal(spec.channelNumber, 32);
  assert.equal(spec.budgetBytes, 24 * 1024);
  assert.equal(CHANNEL_TEARDOWN_MAP.holidaySnow, HOLIDAY_SNOW_REMOVE_EXPRESSION);
  assert.ok(cdp.CHANNEL_CACHE_NAMES.includes('holidaySnow'));

  const ch1Auto = cdp.buildInjectExpression({ ...cdp.DEFAULT_CONFIG, language: 'auto' }, { noDiskCache: true });
  const ch1Bytes = Buffer.byteLength(ch1Auto, 'utf8');
  assert.ok(ch1Bytes < 512_000, `Expected Ch1[auto] to stay well below 512,000 B after Ch32 extraction, got ${ch1Bytes} B`);
});

test('Ch32 holidaySnow enforces 0 B off-state on motionLevel=off or external theme, mounts and tears down cleanly', () => {
  const ch = cdp.CHANNEL_REGISTRY.find((c) => c.id === 'holidaySnow');
  assert.ok(ch);

  assert.equal(ch.shouldEnable({ themeId: 'classic', motionLevel: 'ultra' }), true);
  assert.equal(ch.shouldEnable({ motionLevel: 'subtle' }), true);
  assert.equal(ch.shouldEnable({ themeId: 'classic', motionLevel: 'off' }), false);
  assert.equal(ch.shouldEnable({ themeId: 'borealis', motionLevel: 'ultra' }), false);

  assert.equal(ch.build({ themeId: 'classic', motionLevel: 'off' }, { noDiskCache: true }), '');
  assert.equal(ch.build({ themeId: 'borealis', motionLevel: 'ultra' }, { noDiskCache: true }), '');

  const expr = ch.build({ themeId: 'classic', motionLevel: 'ultra' }, { noDiskCache: true });
  assert.ok(expr.length > 0 && Buffer.byteLength(expr, 'utf8') <= ch.budgetBytes, `Ch32 payload ${Buffer.byteLength(expr, 'utf8')} B exceeds ${ch.budgetBytes} B`);
  assert.doesNotThrow(() => new vm.Script(expr, { filename: 'ch32-holiday-snow.js' }));

  let syncCalls = 0;
  let destroyed = 0;
  const shedNodes = [{ removed: false, remove() { this.removed = true; } }];
  const doc = {
    readyState: 'complete',
    title: 'Antigravity',
    documentElement: { getAttribute: () => null },
    querySelectorAll: (sel) => (sel === '.ag-cs-snow-shed-cv' ? shedNodes : []),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const win = {
    location: { href: 'vscode-file://vscode-app/index.html', protocol: 'vscode-file:', hostname: 'vscode-app' },
    document: doc,
    __agPrism: { getState: () => ({ cfg: { themeId: 'classic', motionLevel: 'ultra' } }) },
    __agPrismSyncSnowEnh: () => {
      syncCalls += 1;
      if (win.__agPrismSnowEnhancerFactory && !win.__agPrismSnowEnhancer) {
        win.__agPrismSnowEnhancer = { destroy: () => { destroyed += 1; } };
      }
    },
  };
  win.window = win;
  win.self = win;
  win.top = win;
  win.globalThis = win;
  const ctx = vm.createContext(win);

  const r1 = vm.runInContext(expr, ctx);
  assert.equal(r1.ok, true);
  assert.equal(r1.status, 'mounted');
  assert.equal(syncCalls, 1);
  assert.equal(typeof win.__agPrismSnowEnhancerFactory?.mountHolidaySnowEnhancer, 'function');
  assert.ok(win.__agPrismSnowEnhancerFactory.__prismCodeHash);

  const r2 = vm.runInContext(expr, ctx);
  assert.equal(r2.ok, true);
  assert.equal(r2.reused, true);
  assert.equal(syncCalls, 2);

  const td = vm.runInContext(HOLIDAY_SNOW_REMOVE_EXPRESSION, ctx);
  assert.equal(td.ok, true);
  assert.equal(td.status, 'off');
  assert.equal(destroyed, 1);
  assert.equal(shedNodes[0].removed, true);
  assert.equal('__agPrismSnowEnhancer' in win, false);
  assert.equal('__agPrismSnowEnhancerFactory' in win, false);
  assert.equal('__agPrismSnowEnhancerPending' in win, false);
});
