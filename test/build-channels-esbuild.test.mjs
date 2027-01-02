import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {
  buildAllChannels,
  detectForbiddenEvalConstructs,
  isEsbuildAvailable,
  minifyCssWithEsbuildSync,
  minifyJsWithEsbuildSync,
  upgradeChannelPayloadSync,
  upgradeChannelPayloadWithEsbuild,
} from '../scripts/build-channels.mjs';
import {
  assembleInstallerPayload,
  cdp,
  collectNativePluginEntries,
  collectOptionalOmniTopEntries,
  collectStaticRuntimeChannelEntries,
  readCompiledCssForInstaller,
} from '../scripts/build-common.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { extractTaggedChannelHash } = require(path.join(ROOT, 'src', 'channels', 'channel-spec.cjs'));
const { PACK_DEFLATE_B91_DEC } = require(path.join(ROOT, 'src', 'compiler', 'pack-deflate-b91.cjs'));
const {
  EXTRA_SOURCE_DIGEST_FILES,
  computeChannelRuntimeSignature,
  computeManifestSourceHash,
  loadVerifiedPrecompiledChannel,
  readPrecompiledManifest,
  verifyPrecompiledChannelSet,
} = require(path.join(ROOT, 'src', 'compiler', 'precompiled-channels.cjs'));

function createGuardSandbox({ subframe = false, href = 'https://example.com/', isAntigravityHost = false } = {}) {
  const attrs = new Map();
  const docEl = {
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    style: { setProperty() {}, removeProperty() {} },
    classList: { contains: () => false, add() {}, remove() {} },
  };
  const bodyEl = {
    classList: {
      contains: (c) => isAntigravityHost && (c === 'theme-standalone' || c === 'monaco-workbench'),
      add() {},
      remove() {},
    },
    appendChild() {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const headEl = { appendChild() {}, querySelector: () => null };
  const doc = {
    title: isAntigravityHost ? 'Antigravity' : 'Example Page',
    readyState: 'complete',
    documentElement: docEl,
    body: bodyEl,
    head: headEl,
    getElementById: () => null,
    querySelector: (sel) => (isAntigravityHost && /\.agy-shell|\.monaco-workbench/.test(sel) ? bodyEl : null),
    querySelectorAll: () => [],
    createElement: (tag) => ({
      tagName: String(tag || 'DIV').toUpperCase(),
      style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {},
      removeAttribute() {},
      getAttribute: () => null,
      appendChild() {},
      remove() {},
      addEventListener() {},
      removeEventListener() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      textContent: '',
    }),
    createTextNode: (t) => ({ textContent: String(t || '') }),
    createDocumentFragment: () => ({ appendChild() {} }),
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    location: { href, protocol: href.startsWith('https:') ? 'https:' : 'vscode-file:', hostname: '' },
    document: doc,
    navigator: { language: 'en-US', languages: ['en-US'], userAgent: 'Chrome/120.0.0.0' },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    CustomEvent: class {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    Event: class {
      constructor(type) {
        this.type = type;
      }
    },
    performance: { now: () => 0 },
    TextDecoder,
    TextEncoder,
    URL,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
  };
  win.window = win;
  win.self = win;
  win.top = subframe ? {} : win;
  win.globalThis = win;
  return win;
}

function evalChannelInSandbox(expr, opts) {
  const sandbox = createGuardSandbox(opts);
  const res = vm.runInNewContext(expr, sandbox, { timeout: 3000 });
  return { res, sandbox };
}

test('build-channels.mjs compiles all 33 channels via esbuild + deflateB91 with 0 regressions, valid AST, 0 eval, and manifest integrity', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-build-channels-'));
  try {
    const result = await buildAllChannels({
      rootDir: ROOT,
      outDir: tmpDir,
      useEsbuild: true,
      write: true,
      cold: false,
    });
    const { manifest, channels } = result;

    // 1) All 33 channels present, within budget, valid AST, 0 eval/new Function
    assert.equal(manifest.channelCount, 33, 'Must compile Ch1 + all 32 CHANNEL_REGISTRY channels (33 total)');
    assert.equal(channels.length, 33);
    assert.equal(manifest.totals.overBudgetCount, 0, 'Zero channels may exceed their budget');
    assert.equal(manifest.totals.syntaxErrors, 0);
    assert.equal(manifest.totals.evalViolations, 0);

    const hasEsbuild = manifest.compiler === 'esbuild+deflateB91';
    if (hasEsbuild) {
      assert.ok(manifest.esbuildVersion, 'esbuildVersion must be recorded when esbuild is active');
      assert.ok(
        manifest.totals.savedBytes > 100 * 1024,
        `Expected >100 KiB total savings across 33 channels, got ${manifest.totals.savedBytes} B`
      );
    }

    // 2) Per-channel checks: AST parse, non-regression, hash header preservation, SHA-256 disk match
    const byId = new Map();
    for (const ch of channels) {
      byId.set(ch.id, ch);
      assert.ok(ch.bytes > 0, `Channel ${ch.id} must be non-empty`);
      assert.ok(ch.bytes <= ch.budgetBytes, `Channel ${ch.id} (${ch.bytes} B) exceeded budget (${ch.budgetBytes} B)`);
      assert.ok(
        ch.bytes <= ch.legacyBytes,
        `Channel ${ch.id} regressed in size: precompiled=${ch.bytes} B > legacy=${ch.legacyBytes} B`
      );
      new vm.Script(ch.expr, { filename: `${ch.id}-verify.js` });

      const evalAudit = detectForbiddenEvalConstructs(ch.expr);
      assert.equal(evalAudit.clean, true, `Forbidden eval/new Function in ${ch.id}`);

      const legHash = extractTaggedChannelHash(ch.legacyExpr);
      const preHash = extractTaggedChannelHash(ch.expr);
      assert.equal(preHash, legHash, `Channel ${ch.id} /*#h:...*/ hash header must be preserved`);

      const diskPath = path.join(tmpDir, ch.file);
      assert.equal(fs.existsSync(diskPath), true, `Missing precompiled file ${ch.file}`);
      const diskText = fs.readFileSync(diskPath, 'utf8');
      const diskSha = crypto.createHash('sha256').update(diskText, 'utf8').digest('hex');
      assert.equal(diskSha, ch.sha256, `SHA-256 mismatch on ${ch.file}`);
    }

    // 3) Manifest on disk matches returned object
    const diskManifest = JSON.parse(fs.readFileSync(path.join(tmpDir, 'manifest.json'), 'utf8'));
    assert.equal(diskManifest.channelCount, 33);
    assert.equal(diskManifest.totals.precompiledBytes, manifest.totals.precompiledBytes);

    // 4) Key tight-budget channels get tangible relief when esbuild is installed
    if (hasEsbuild) {
      for (const tightId of ['ch1', 'telemetry', 'effortSlider', 'projectPartitions', 'convReorder']) {
        const ch = byId.get(tightId);
        assert.ok(ch.savedBytes > 500, `Expected >500 B saved on ${tightId}, got ${ch.savedBytes} B`);
      }
      assert.ok(byId.get('telemetry').headroomBytes >= 1500, 'Ch13 telemetry headroom must grow >= 1,500 B');
      assert.ok(byId.get('convReorder').headroomBytes >= 1000, 'Ch31 convReorder headroom must grow >= 1,000 B');
    }

    // 5) Ch1 embedded CSS + shared string pool parity (legacy vs esbuild+B91)
    const ch1 = byId.get('ch1');
    const b91Re = /[A-Za-z_$][\w$]*\.__agB91\("([^"]+)",(\d+)\)/;
    const legMatch = b91Re.exec(ch1.legacyExpr);
    const preMatch = b91Re.exec(ch1.expr);
    assert.ok(legMatch && preMatch, 'Both legacy and precompiled Ch1 must carry __agB91 combined CSS+pool payload');
    const decFn = vm.runInNewContext(`(${PACK_DEFLATE_B91_DEC})`, { TextDecoder }, { timeout: 2000 });
    const legCombined = decFn(legMatch[1], Number(legMatch[2]));
    const preCombined = decFn(preMatch[1], Number(preMatch[2]));
    const legBar = legCombined.indexOf('|');
    const preBar = preCombined.indexOf('|');
    const legCssLen = Number(legCombined.slice(0, legBar));
    const preCssLen = Number(preCombined.slice(0, preBar));
    const preCss = preCombined.slice(preBar + 1, preBar + 1 + preCssLen);
    const legPoolTail = legCombined.slice(legBar + 1 + legCssLen);
    const prePoolTail = preCombined.slice(preBar + 1 + preCssLen);
    assert.equal(prePoolTail, legPoolTail, 'Ch1 shared string pool tail must remain 100% byte-identical');
    assert.ok(preCss.length > 150000, `Ch1 esbuild CSS unexpectedly truncated (${preCss.length} chars)`);
    for (const marker of [
      'html[data-ag-cs-style]',
      'interaction-takeover-card',
      'side-question-panel',
      'ag-cs-home-panel',
    ]) {
      assert.ok(preCss.includes(marker), `Ch1 esbuild CSS missing critical selector marker "${marker}"`);
    }

    // 6) Behavioral parity across ALL 32 registry channels on subframe & non-host guards
    for (const ch of channels) {
      if (ch.id === 'ch1') continue;
      const legSub = evalChannelInSandbox(ch.legacyExpr, {
        subframe: true,
        href: 'vscode-file://vscode-app/index.html',
      });
      const preSub = evalChannelInSandbox(ch.expr, { subframe: true, href: 'vscode-file://vscode-app/index.html' });
      assert.equal(
        preSub.res?.ok,
        legSub.res?.ok,
        `Channel ${ch.id} subframe ok mismatch: legacy=${JSON.stringify(legSub.res)} vs pre=${JSON.stringify(preSub.res)}`
      );
      assert.equal(
        preSub.res?.status,
        legSub.res?.status,
        `Channel ${ch.id} subframe status mismatch: legacy=${legSub.res?.status} vs pre=${preSub.res?.status}`
      );

      const legNonHost = evalChannelInSandbox(ch.legacyExpr, { subframe: false, href: 'https://example.com/' });
      const preNonHost = evalChannelInSandbox(ch.expr, { subframe: false, href: 'https://example.com/' });
      assert.equal(
        preNonHost.res?.ok,
        legNonHost.res?.ok,
        `Channel ${ch.id} non-host ok mismatch: legacy=${JSON.stringify(legNonHost.res)} vs pre=${JSON.stringify(preNonHost.res)}`
      );
      assert.equal(
        preNonHost.res?.status,
        legNonHost.res?.status,
        `Channel ${ch.id} non-host status mismatch: legacy=${legNonHost.res?.status} vs pre=${preNonHost.res?.status}`
      );
    }

    // 7) Real host-page mount parity on representative & B91-upgraded channels (both standalone and with shared __agB91)
    const mountCheckIds = [
      'sidebar',
      'hostI18n',
      'periodicPicker',
      'telemetry',
      'effortSlider',
      'projectPartitions',
      'sidePanelVtabs',
      'customAssets',
      'promptEnhancer',
      'hostPerf',
      'sideStage',
      'convReorder',
      'holidaySnow',
    ];
    for (const id of mountCheckIds) {
      const ch = byId.get(id);
      const legHost = evalChannelInSandbox(ch.legacyExpr, {
        subframe: false,
        href: 'vscode-file://vscode-app/index.html',
        isAntigravityHost: true,
      });
      const preHost = evalChannelInSandbox(ch.expr, {
        subframe: false,
        href: 'vscode-file://vscode-app/index.html',
        isAntigravityHost: true,
      });
      assert.equal(
        preHost.res?.ok,
        legHost.res?.ok,
        `Channel ${id} host-mount ok mismatch: legacy=${JSON.stringify(legHost.res)} vs pre=${JSON.stringify(preHost.res)}`
      );
      assert.equal(
        preHost.res?.status,
        legHost.res?.status,
        `Channel ${id} host-mount status mismatch: legacy=${legHost.res?.status} vs pre=${preHost.res?.status}`
      );
      if (legHost.res?.codeHash) {
        assert.equal(preHost.res?.codeHash, legHost.res?.codeHash, `Channel ${id} runtime codeHash mismatch`);
      }
      if (ch.mountGlobal && legHost.sandbox[ch.mountGlobal]) {
        assert.ok(
          preHost.sandbox[ch.mountGlobal],
          `Channel ${id} failed to mount expected global window.${ch.mountGlobal}`
        );
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('build-channels.mjs preserves Law 1 zero-dependency native fallback (--no-esbuild) and fast CLI warm rebuild', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-build-channels-cli-'));
  try {
    // 1) Pure native zero-dep fallback mode
    const fallbackRes = await buildAllChannels({
      rootDir: ROOT,
      outDir: tmpDir,
      useEsbuild: false,
      write: false,
      cold: false,
    });
    assert.equal(fallbackRes.manifest.compiler, 'native-fallback');
    assert.equal(fallbackRes.manifest.esbuildVersion, null);
    assert.equal(fallbackRes.manifest.channelCount, 33);
    assert.equal(fallbackRes.manifest.totals.overBudgetCount, 0);
    assert.equal(fallbackRes.manifest.totals.savedBytes, 0);

    // 2) Real CLI run #1 (populates isolated .bundle-cache) + run #2 (warm rebuild)
    const run1Out = execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'build-channels.mjs'), '--out', tmpDir, '--json'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        windowsHide: true,
      }
    );
    const run1 = JSON.parse(run1Out);
    assert.equal(run1.channelCount, 33);
    assert.equal(run1.totals.overBudgetCount, 0);

    const run2Out = execFileSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'build-channels.mjs'), '--out', tmpDir, '--json'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        windowsHide: true,
      }
    );
    const run2 = JSON.parse(run2Out);
    assert.equal(run2.channelCount, 33);
    assert.equal(run2.warmCache, true, 'Second CLI run must hit warm sharded .bundle-cache');
    assert.equal(
      run2.totals.precompiledBytes,
      run1.totals.precompiledBytes,
      'Precompiled output must be 100% deterministic'
    );

    // 3) Zero-dep read-only consumption bridge (src/compiler/precompiled-channels.cjs)
    const manifestOnDisk = readPrecompiledManifest(tmpDir);
    assert.ok(manifestOnDisk && manifestOnDisk.channelCount === 33);
    const verifiedSet = verifyPrecompiledChannelSet({
      precompiledDir: tmpDir,
      expectedPluginVersion: cdp.PLUGIN_VERSION,
    });
    assert.equal(verifiedSet.ok, true, `Expected full set verification ok, got ${JSON.stringify(verifiedSet.failed)}`);
    assert.equal(verifiedSet.verifiedCount, 33);

    const ch13Entry = manifestOnDisk.channels.find((c) => c.id === 'telemetry');
    // Default Fail-Closed on non-static channel without expectedRuntimeSignature / expectedConfig
    assert.equal(
      loadVerifiedPrecompiledChannel('telemetry', {
        precompiledDir: tmpDir,
        expectedCodeHash: ch13Entry.codeHash,
        expectedPluginVersion: cdp.PLUGIN_VERSION,
      }).reason,
      'non_static_requires_runtime_binding'
    );
    const hit = loadVerifiedPrecompiledChannel('telemetry', {
      precompiledDir: tmpDir,
      expectedCodeHash: ch13Entry.codeHash,
      expectedRuntimeSignature: ch13Entry.runtimeSignature,
      expectedPluginVersion: cdp.PLUGIN_VERSION,
    });
    assert.equal(hit.hit, true);
    assert.equal(hit.sha256, ch13Entry.sha256);
    assert.equal(hit.codeHash, ch13Entry.codeHash);

    // Fail-closed guards: mismatched hash, mismatched pluginVersion, missing dir, tampered payload
    assert.equal(
      loadVerifiedPrecompiledChannel('telemetry', { precompiledDir: tmpDir, expectedCodeHash: 'deadbeef' }).reason,
      'expected_codehash_mismatch'
    );
    assert.equal(
      loadVerifiedPrecompiledChannel('telemetry', { precompiledDir: tmpDir, expectedPluginVersion: '0.0.0-wrong' }).reason,
      'plugin_version_mismatch'
    );
    assert.equal(
      loadVerifiedPrecompiledChannel('telemetry', { precompiledDir: path.join(tmpDir, 'nonexistent') }).reason,
      'manifest_missing_or_invalid'
    );
    fs.appendFileSync(path.join(tmpDir, 'telemetry.js'), '\n/* tampered */', 'utf8');
    assert.equal(
      loadVerifiedPrecompiledChannel('telemetry', { precompiledDir: tmpDir }).reason,
      'sha256_mismatch'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('build-common installer wiring uses optional esbuild+deflateB91 with seamless native fallback and 0 node_modules in shipped payload', () => {
  const hasEsbuild = isEsbuildAvailable();

  // 1) Static Ch13-Ch16 runtime-channels/*.js dual-track comparison
  const nativeStatic = collectStaticRuntimeChannelEntries({ useEsbuild: false });
  const esbuildStatic = collectStaticRuntimeChannelEntries({ useEsbuild: true });
  assert.deepEqual(
    esbuildStatic.map((e) => e.name),
    nativeStatic.map((e) => e.name)
  );
  let totalStaticSaved = 0;
  for (let i = 0; i < nativeStatic.length; i += 1) {
    const natCode = nativeStatic[i].data.toString('utf8');
    const esCode = esbuildStatic[i].data.toString('utf8');
    assert.ok(esCode.length <= natCode.length, `${esbuildStatic[i].name} must never regress in size`);
    assert.equal(extractTaggedChannelHash(esCode), extractTaggedChannelHash(natCode));
    assert.equal(detectForbiddenEvalConstructs(esCode).clean, true);
    assert.doesNotThrow(() => new vm.Script(esCode, { filename: esbuildStatic[i].name }));
    totalStaticSaved += nativeStatic[i].data.length - esbuildStatic[i].data.length;
  }
  const effortEntry = esbuildStatic.find((e) => e.name === 'runtime-channels/effortSlider.js');
  assert.ok(effortEntry?.data.toString('utf8').includes('__agCrystalPrismCore'));

  // 2) Top-level installer style.css dual-track comparison
  const nativeCss = readCompiledCssForInstaller({ useEsbuild: false });
  const esbuildCss = readCompiledCssForInstaller({ useEsbuild: true });
  assert.equal(nativeCss.usedEsbuild, false);
  assert.equal(nativeCss.css, cdp.readCss());
  assert.ok(esbuildCss.data.length <= nativeCss.data.length);
  assert.ok(esbuildCss.css.includes('html[data-ag-cs-style]'));

  if (hasEsbuild) {
    assert.ok(totalStaticSaved > 3000, `Expected >3 KiB saved across static runtime-channels, got ${totalStaticSaved} B`);
    assert.equal(esbuildCss.usedEsbuild, true);
    assert.ok(esbuildCss.savedBytes > 1000, `Expected >1 KiB saved on installer style.css, got ${esbuildCss.savedBytes} B`);

    // PRISM_NO_ESBUILD=1 forces pure-Node zero-dep fallback even when esbuild is installed
    const prevEnv = process.env.PRISM_NO_ESBUILD;
    process.env.PRISM_NO_ESBUILD = '1';
    try {
      assert.equal(isEsbuildAvailable(true), false);
      const envFallbackCss = minifyCssWithEsbuildSync('body { color: #ffffff; }', { useEsbuild: true });
      assert.equal(envFallbackCss.usedEsbuild, false);
      const envFallbackJs = minifyJsWithEsbuildSync('(() => { const longName = 1; return longName; })()', {
        useEsbuild: true,
      });
      assert.equal(envFallbackJs.usedEsbuild, false);
      const envFallbackCh = upgradeChannelPayloadSync('sample', '/*#h:abc*/(()=>{return 1})()', { useEsbuild: true });
      assert.equal(envFallbackCh.usedEsbuild, false);
    } finally {
      if (prevEnv === undefined) delete process.env.PRISM_NO_ESBUILD;
      else process.env.PRISM_NO_ESBUILD = prevEnv;
    }
  }

  // 3) Law 1 shipped payload purity: 0 node_modules, 0 esbuild, 0 biome.json, 0 package-lock.json
  const topEntries = collectOptionalOmniTopEntries({ useEsbuild: true });
  const nativeEntries = collectNativePluginEntries();
  const assembled = assembleInstallerPayload(cdp.PLUGIN_VERSION, topEntries, nativeEntries);
  const forbiddenPatterns = [/(?:^|\/)node_modules(?:\/|$)/i, /(?:^|\/)biome\.json$/i, /(?:^|\/)package-lock\.json$/i];
  for (const entry of assembled) {
    for (const re of forbiddenPatterns) {
      assert.equal(re.test(entry.name), false, `Forbidden dev artifact leaked into installer payload: ${entry.name}`);
    }
  }
});

test('P1-6: detectForbiddenEvalConstructs uses js-tokenizer to catch eval/new Function past /regex/ quotes and inside template ${...} across all 33 channels', async () => {
  // 1) Regex containing quotes must not flip string state and blind eval/new Function detection
  assert.equal(detectForbiddenEvalConstructs('const r = /"/g; eval("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs("const r = /'/g; new Function('return 1')();").clean, false);
  assert.equal(detectForbiddenEvalConstructs('const s = `prefix ${eval("1")} suffix`;').clean, false);
  assert.equal(detectForbiddenEvalConstructs('const s = `prefix ${new Function("return 1")()} suffix`;').clean, false);
  assert.equal(detectForbiddenEvalConstructs('(0, eval)("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs('new globalThis.Function("return 1")();').clean, false);
  // R2-P1-6: bare Function(, bracket ["eval"]/['Function'], parenthesized (eval)( / (0, obj.eval)(, tagged templates
  assert.equal(detectForbiddenEvalConstructs('Function("return 1")();').clean, false);
  assert.equal(detectForbiddenEvalConstructs('window.Function("return 1")();').clean, false);
  assert.equal(detectForbiddenEvalConstructs('Function`return 1`();').clean, false);
  assert.equal(detectForbiddenEvalConstructs('globalThis["eval"]("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs("globalThis['eval']?.('1');").clean, false);
  assert.equal(detectForbiddenEvalConstructs('globalThis["\\x65val"]("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs('new globalThis["Function"]("return 1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs('globalThis[`Function`]("return 1")();').clean, false);
  assert.equal(detectForbiddenEvalConstructs('(eval)("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs('((eval))("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs('(0, window.eval)("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs('(0, globalThis["eval"])("1");').clean, false);
  assert.equal(detectForbiddenEvalConstructs('(Function)("return 1")();').clean, false);
  assert.equal(
    detectForbiddenEvalConstructs('const ok = "eval(1)"; const x = fn instanceof Function; const p = Function.prototype;').clean,
    true
  );

  // 2) Appending ;eval("x") to EVERY ONE of the 33 real channels must be caught (0/33 blind spots)
  const { channels } = await buildAllChannels({ rootDir: ROOT, useEsbuild: true, write: false, cold: false });
  assert.equal(channels.length, 33);
  for (const ch of channels) {
    assert.equal(detectForbiddenEvalConstructs(ch.expr).clean, true, `Real channel ${ch.id} must be clean`);
    const poisoned = detectForbiddenEvalConstructs(`${ch.expr};eval("x")`);
    assert.equal(poisoned.clean, false, `Channel ${ch.id} blinded detectForbiddenEvalConstructs on trailing ;eval("x")`);
    assert.equal(poisoned.hasEvalCall, true, `Channel ${ch.id} must flag hasEvalCall`);
  }
});

test('P1-5 & P2-8: lazy multi-pool B91 skips unpack on subframe/non-host/reused paths, catches unpack errors inside channel try/catch, and falls back when esbuild throws or lone surrogates fail verify', async () => {
  const { channels } = await buildAllChannels({ rootDir: ROOT, useEsbuild: true, write: false, cold: false });
  const byId = new Map(channels.map((c) => [c.id, c]));
  const realDec = vm.runInNewContext(`(${PACK_DEFLATE_B91_DEC})`, { TextDecoder }, { timeout: 2000 });

  // 1) Multi-pool B91 channels must NOT call __agB91 on subframe, non-host, or reused fast paths
  const multiPoolIds = ['hostI18n', 'periodicPicker', 'customAssets', 'promptEnhancer', 'sideStage'];
  for (const id of multiPoolIds) {
    const ch = byId.get(id);
    assert.ok(ch, `Missing channel ${id}`);
    const runWithSpy = (opts, existingSandbox = null) => {
      const sb = existingSandbox || createGuardSandbox(opts);
      let calls = 0;
      sb.__agB91 = (s, u) => {
        calls += 1;
        return realDec(s, u);
      };
      const res = vm.runInNewContext(ch.expr, sb, { timeout: 3000 });
      return { res, calls, sb };
    };

    const sub = runWithSpy({ subframe: true, href: 'vscode-file://vscode-app/index.html' });
    assert.equal(sub.calls, 0, `${id} must perform 0 __agB91 unpacks on subframe fast path`);

    const nonHost = runWithSpy({ subframe: false, href: 'https://example.com/' });
    assert.equal(nonHost.calls, 0, `${id} must perform 0 __agB91 unpacks on non-host fast path`);

    const firstHost = runWithSpy({
      subframe: false,
      href: 'vscode-file://vscode-app/index.html',
      isAntigravityHost: true,
    });
    const secondHost = runWithSpy(
      { subframe: false, href: 'vscode-file://vscode-app/index.html', isAntigravityHost: true },
      firstHost.sb
    );
    assert.equal(secondHost.calls, 0, `${id} must perform 0 __agB91 unpacks on reused fast path`);

    // Throwing inside __agB91 on host mount must be caught inside the channel's own try/catch (not escape uncaught)
    if (ch.b91Upgraded >= 2) {
      const failSb = createGuardSandbox({
        subframe: false,
        href: 'vscode-file://vscode-app/index.html',
        isAntigravityHost: true,
      });
      failSb.__agB91 = () => {
        throw new Error('simulated b91 failure');
      };
      let escaped = false;
      let res = null;
      try {
        res = vm.runInNewContext(ch.expr, failSb, { timeout: 3000 });
      } catch {
        escaped = true;
      }
      assert.equal(escaped, false, `${id} lazy __gP unpack error must stay inside channel try/catch`);
      assert.equal(res?.ok, false, `${id} must return fail-closed { ok: false } when unpack throws`);
    }
  }

  // 2) Throwing esbuild binary (e.g. WSL/AV EACCES) falls back cleanly to legacyExpr in both sync and async paths
  const sampleLegacy = '/*#h:abc123*/(()=>{return {ok:true,v:1}})()';
  const brokenEsbuild = {
    transformSync() {
      throw new Error('EACCES: esbuild binary blocked');
    },
    async transform() {
      throw new Error('EACCES: esbuild binary blocked');
    },
  };
  const syncFb = upgradeChannelPayloadSync('sample', sampleLegacy, { esbuild: brokenEsbuild });
  assert.equal(syncFb.usedEsbuild, false);
  assert.equal(syncFb.expr, sampleLegacy);
  const asyncFb = await upgradeChannelPayloadWithEsbuild('sample', sampleLegacy, { esbuild: brokenEsbuild });
  assert.equal(asyncFb.usedEsbuild, false);
  assert.equal(asyncFb.expr, sampleLegacy);

  // 3) P2-8 verify:true refuses corrupting lone UTF-16 surrogate into U+FFFD
  const loneSurrogateIife = `(()=>{let d="\\ud800${'A'.repeat(2400)}";if(0){new Uint16Array(0);String.fromCharCode.apply(null,[]);}return d})()`;
  const surrogateLegacy = `/*#h:surr01*/(()=>{const s=${loneSurrogateIife};globalThis.__surrOut=s;return {ok:true,ch:s.charCodeAt(0)}})()`;
  const surrRes = upgradeChannelPayloadSync('surrogateTest', surrogateLegacy, { useEsbuild: true });
  assert.equal(surrRes.b91Upgraded, 0, 'verify:true must reject B91 packing for lone UTF-16 surrogate');
  const surrSb = { TextDecoder };
  surrSb.globalThis = surrSb;
  const evalOut = vm.runInNewContext(surrRes.expr, surrSb, { timeout: 2000 });
  assert.equal(evalOut?.ch, 0xd800, 'verify:true must preserve lone UTF-16 surrogate instead of corrupting to U+FFFD');
  assert.equal(surrSb.__surrOut.charCodeAt(0), 0xd800);
});

test('P1-4 & P2-8: manifest pins buildLocale/sourceHash/runtimeSignature, blocks empty codeHash fail-open, enforces config boundaries, and catches count/duplicate tampering', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-p1-4-precomp-'));
  try {
    const { manifest } = await buildAllChannels({
      rootDir: ROOT,
      outDir: tmpDir,
      useEsbuild: true,
      write: true,
      cold: false,
    });
    assert.equal(manifest.buildLocale, 'zh-CN');
    assert.match(manifest.sourceHash, /^[0-9a-f]{64}$/);
    const ch1Entry = manifest.channels.find((c) => c.id === 'ch1');
    const hostI18nEntry = manifest.channels.find((c) => c.id === 'hostI18n');
    const wallpaperEntry = manifest.channels.find((c) => c.id === 'wallpaper');
    assert.ok(ch1Entry && hostI18nEntry && wallpaperEntry);
    assert.match(ch1Entry.sourceHash, /^[0-9a-f]{64}$/);
    assert.match(ch1Entry.runtimeSignature, /^[0-9a-f]{64}$/);
    assert.equal(ch1Entry.staticCompatible, false);
    assert.equal(hostI18nEntry.staticCompatible, false);
    assert.equal(wallpaperEntry.staticCompatible, true);

    // 1) Empty codeHash fail-open is blocked on untagged ch1 unless sourceHash or sha256 AND runtime binding are pinned
    assert.equal(
      loadVerifiedPrecompiledChannel('ch1', { precompiledDir: tmpDir, expectedPluginVersion: cdp.PLUGIN_VERSION }).reason,
      'untagged_requires_source_or_sha256'
    );
    assert.equal(
      loadVerifiedPrecompiledChannel('ch1', {
        precompiledDir: tmpDir,
        expectedPluginVersion: cdp.PLUGIN_VERSION,
        expectedSourceHash: ch1Entry.sourceHash,
      }).reason,
      'non_static_requires_runtime_binding'
    );
    const ch1Pinned = loadVerifiedPrecompiledChannel('ch1', {
      precompiledDir: tmpDir,
      expectedPluginVersion: cdp.PLUGIN_VERSION,
      expectedSourceHash: ch1Entry.sourceHash,
      expectedRuntimeSignature: ch1Entry.runtimeSignature,
    });
    assert.equal(ch1Pinned.hit, true);

    // 2) R2-P1-5: dynamic runtime channels (omni/sidebar/projectPartitions/themePack/customAssets) always fail closed
    for (const dynId of ['omni', 'sidebar', 'projectPartitions', 'themePack', 'customAssets']) {
      const dynEntry = manifest.channels.find((c) => c.id === dynId);
      assert.ok(dynEntry, `Missing dynamic channel ${dynId}`);
      assert.equal(
        loadVerifiedPrecompiledChannel(dynId, {
          precompiledDir: tmpDir,
          expectedCodeHash: dynEntry.codeHash,
          expectedRuntimeSignature: dynEntry.runtimeSignature,
        }).reason,
        'requires_dynamic_runtime_data',
        `${dynId} must reject direct precompiled runtime consumption`
      );
    }

    // R2-P1-5: themePack runtimeSignature binds actual baked sample-ext (not classic), and 7 channels + 5 extra files are covered
    const themePackEntry = manifest.channels.find((c) => c.id === 'themePack');
    const sampleSig = computeChannelRuntimeSignature({
      id: 'themePack',
      locale: 'zh-CN',
      configKeys: themePackEntry.configKeys,
      config: { ...cdp.DEFAULT_CONFIG, language: 'zh-CN', perfModeExplicit: true, themeId: 'sample-ext', omniModule: 'on', sidebarStudio: 'on', hostLocalization: 'on', thoughtTranslate: 'ai', periodicModelPicker: 'on', mascot: 'crab', homeLayout: 'studio', telemetryModule: 'auto', effortSliderModule: 'on', contextMenu: true, sidebarNavFold: true, projectPartitions: 'on', userBubbleStyle: 'prism', permissionIconTone: 'duotone', scrollBottomMotion: 'on', sidebarRestyle: true, sidePanelVerticalTabs: 'on', customCss: 'on', promptEnhancer: 'on', contextGuard: 'on', composerDrafts: 'on', hostPerf: 'on', codexFlow: 'on', sideStage: 'on', nativeSkin: 'on', convReorder: 'on', holidaySnow: 'on' },
      staticCompatible: false,
      requiresDynamicServerMeta: false,
      requiresDynamicUserData: true,
    });
    assert.equal(themePackEntry.runtimeSignature, sampleSig, 'themePack runtimeSignature must match baked sample-ext config');
    assert.ok(manifest.channels.find((c) => c.id === 'promptEnhancer').configKeys.includes('features'));
    assert.ok(manifest.channels.find((c) => c.id === 'ch1').configKeys.includes('__pmAuto'));
    assert.ok(manifest.channels.find((c) => c.id === 'effortSlider').configKeys.includes('effortMemoryMap'));
    assert.ok(manifest.channels.find((c) => c.id === 'thought').configKeys.includes('translateTitles'));
    assert.ok(manifest.channels.find((c) => c.id === 'contextMenu').configKeys.includes('codexFlow'));
    for (const [cid, extras] of Object.entries(EXTRA_SOURCE_DIGEST_FILES)) {
      for (const rel of extras) assert.equal(fs.existsSync(path.join(ROOT, ...rel.split('/'))), true, `Missing extra digest file ${rel} for ${cid}`);
    }

    // 3) runtimeSignature / expectedConfig / requireStaticCompatible boundaries reject mismatched configs
    assert.equal(
      loadVerifiedPrecompiledChannel('hostI18n', {
        precompiledDir: tmpDir,
        expectedCodeHash: hostI18nEntry.codeHash,
        expectedConfig: { hostLocalization: 'off', language: 'zh-CN' },
      }).reason,
      'runtime_signature_mismatch'
    );
    assert.equal(
      loadVerifiedPrecompiledChannel('hostI18n', {
        precompiledDir: tmpDir,
        requireStaticCompatible: true,
      }).reason,
      'channel_not_static_compatible'
    );
    assert.equal(
      loadVerifiedPrecompiledChannel('wallpaper', {
        precompiledDir: tmpDir,
        requireStaticCompatible: true,
      }).hit,
      true
    );
    assert.equal(
      loadVerifiedPrecompiledChannel('hostI18n', {
        precompiledDir: tmpDir,
        expectedLocale: 'en',
      }).reason,
      'locale_mismatch'
    );

    // 4) Stripping entry.codeHash to '' on a tagged channel must fail closed
    const manifestPath = path.join(tmpDir, 'manifest.json');
    const origManifestText = fs.readFileSync(manifestPath, 'utf8');
    const stripped = JSON.parse(origManifestText);
    stripped.channels.find((c) => c.id === 'hostI18n').codeHash = '';
    fs.writeFileSync(manifestPath, JSON.stringify(stripped), 'utf8');
    assert.equal(
      loadVerifiedPrecompiledChannel('hostI18n', { precompiledDir: tmpDir }).reason,
      'manifest_codehash_mismatch'
    );

    // 5) Tampering top-level manifest.sourceHash must fail verifyPrecompiledChannelSet
    const badTopHash = JSON.parse(origManifestText);
    badTopHash.sourceHash = '0'.repeat(64);
    fs.writeFileSync(manifestPath, JSON.stringify(badTopHash), 'utf8');
    assert.equal(verifyPrecompiledChannelSet({ precompiledDir: tmpDir }).reason, 'manifest_sourcehash_mismatch');

    // 6) channelCount mismatch must fail verifyPrecompiledChannelSet
    const badCount = JSON.parse(origManifestText);
    badCount.channelCount = 99;
    fs.writeFileSync(manifestPath, JSON.stringify(badCount), 'utf8');
    assert.equal(verifyPrecompiledChannelSet({ precompiledDir: tmpDir }).reason, 'channel_count_mismatch');

    // 7) Duplicate channel id must fail verifyPrecompiledChannelSet & loadVerifiedPrecompiledChannel
    const dupManifest = JSON.parse(origManifestText);
    dupManifest.channels.push({ ...wallpaperEntry });
    dupManifest.channelCount = dupManifest.channels.length;
    dupManifest.sourceHash = computeManifestSourceHash(dupManifest.channels);
    fs.writeFileSync(manifestPath, JSON.stringify(dupManifest), 'utf8');
    const dupVerify = verifyPrecompiledChannelSet({ precompiledDir: tmpDir });
    assert.equal(dupVerify.ok, false);
    assert.ok(dupVerify.failed.some((f) => f.id === 'wallpaper' && f.reason === 'duplicate_channel_id'));
    assert.equal(
      loadVerifiedPrecompiledChannel('wallpaper', { precompiledDir: tmpDir }).reason,
      'duplicate_channel_id'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
