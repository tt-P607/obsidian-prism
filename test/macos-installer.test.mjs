import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildIcns } from '../scripts/build-common.mjs';
import { buildMacosApp, generateInfoPlist } from '../scripts/build-macos.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const cdp = require(path.join(ROOT_DIR, 'cdp.js'));
const { createFreshInstallConfig } = require(path.join(ROOT_DIR, 'src', 'config', 'schema.cjs'));
const installPluginMod = require(path.join(ROOT_DIR, 'tools', 'install-plugin.cjs'));

function runBin(binPath, args, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const child = spawn(binPath, args, { stdio: 'ignore' });
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      reject(new Error(`Timeout running ${path.basename(binPath)} ${args.join(' ')}`));
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(binPath)} exited with code ${code}`));
    });
  });
}

function createMockCdpServer() {
  const receivedCalls = [];
  const sockets = new Set();
  let claudeStyleMounted = false;
  let lastInjectedExpr = null;
  let lastRemovedExpr = null;

  function encodeWsTextFrame(str) {
    const payload = Buffer.from(str, 'utf8');
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x81;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x81;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x81;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([header, payload]);
  }

  function sendWsMessage(socket, obj) {
    if (!socket.destroyed) {
      socket.write(encodeWsTextFrame(JSON.stringify(obj)));
    }
  }

  function handleCdpCommand(socket, msg) {
    receivedCalls.push(msg);
    let result = {};
    if (msg.method === 'Page.addScriptToEvaluateOnNewDocument') {
      result = { identifier: 'script-' + receivedCalls.length };
    } else if (msg.method === 'Runtime.evaluate') {
      const expr = msg.params && msg.params.expression ? msg.params.expression : '';
      if (expr.startsWith('Boolean(window.__agPrism') || expr === 'Boolean(window.__agClaudeStyle)') {
        result = { result: { type: 'boolean', value: claudeStyleMounted } };
      } else if (expr.includes('delete globalThis.__agCsUiMain')) {
        lastRemovedExpr = expr;
        claudeStyleMounted = false;
        result = { result: { type: 'object', value: { removed: 3 } } };
      } else if (expr.includes('const serverMeta = window.__agPrismOmniServerMeta')) {
        result = {
          result: {
            type: 'object',
            value: { ok: true, status: 'mounted' },
          },
        };
      } else if (expr.includes('const targetHash =') && expr.includes('__agPrismInlineDiff')) {
        result = {
          result: {
            type: 'object',
            value: { ok: true, status: 'mounted' },
          },
        };
      } else if (
        !expr.includes('globalThis.__agCsUiMain') &&
        !expr.includes('"codeHash":') &&
        /channel:\s*['"](?:telemetry|effortSlider|workbenchEnhancer|contextMenu)['"]/.test(expr)
      ) {
        result = {
          result: {
            type: 'object',
            value: { ok: true, status: 'mounted' },
          },
        };
      } else if (expr.includes('const targetHash =') && expr.includes('__agPrismThoughtSettingsUi')) {
        result = {
          result: {
            type: 'object',
            value: { ok: true, status: 'mounted' },
          },
        };
      } else if (
        (expr.includes('delete window.__agPrismInlineDiff') || expr.includes('delete window.__agPrismThoughtSettingsUi')) &&
        expr.includes("status: 'off'") &&
        !expr.includes('const targetHash =')
      ) {
        result = {
          result: {
            type: 'object',
            value: { ok: true, status: 'off' },
          },
        };
      } else if (
        expr.includes('window.__agPrismRepoBridge') &&
        expr.includes('window.__agPrismThoughtBridge') &&
        !expr.includes('globalThis.__agCsUiMain')
      ) {
        result = {
          result: {
            type: 'object',
            value: { ok: true },
          },
        };
      } else {
        lastInjectedExpr = expr;
        claudeStyleMounted = true;
        result = {
          result: {
            type: 'object',
            value: { version: cdp.PLUGIN_VERSION, status: 'ok', state: { mounted: true } },
          },
        };
      }
    }
    sendWsMessage(socket, { id: msg.id, result });
  }

  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      const addr = server.address();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify([
          {
            id: 'PAGE_1',
            type: 'page',
            title: 'Antigravity',
            url: 'https://127.0.0.1:9999/',
            webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/PAGE_1`,
          },
          {
            id: 'DEVTOOLS_1',
            type: 'page',
            title: 'DevTools',
            url: 'devtools://devtools/bundled/inspector.html',
            webSocketDebuggerUrl: `ws://127.0.0.1:${addr.port}/devtools/page/DEVTOOLS_1`,
          },
        ])
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto
      .createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));

    let buf = Buffer.alloc(0);
    let fragChunks = [];
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const b0 = buf[0];
        const b1 = buf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;
        if (payloadLen === 126) {
          if (buf.length < 4) return;
          payloadLen = buf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (buf.length < 10) return;
          payloadLen = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (buf.length < offset + maskLen + payloadLen) return;
        let payload = buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
        if (masked) {
          const mask = buf.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i++) {
            unmasked[i] = payload[i] ^ mask[i & 3];
          }
          payload = unmasked;
        }
        buf = buf.subarray(offset + maskLen + payloadLen);

        if (opcode === 0x8) {
          socket.end();
          return;
        }
        if (opcode === 0x9) {
          const pong = Buffer.alloc(2 + payload.length);
          pong[0] = 0x8a;
          pong[1] = payload.length;
          payload.copy(pong, 2);
          socket.write(pong);
          continue;
        }
        if (opcode === 0x1 || opcode === 0x0) {
          fragChunks.push(payload);
          if (fin) {
            const fullText = Buffer.concat(fragChunks).toString('utf8');
            fragChunks = [];
            try {
              const msg = JSON.parse(fullText);
              handleCdpCommand(socket, msg);
            } catch {}
          }
        }
      }
    });
  });

  return {
    async start() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      return server.address().port;
    },
    emitBindingCalled(name, payload) {
      for (const s of sockets) {
        sendWsMessage(s, {
          method: 'Runtime.bindingCalled',
          params: { name, payload: JSON.stringify(payload) },
        });
      }
    },
    getCalls() {
      return receivedCalls;
    },
    getLastInjectedExpr() {
      return lastInjectedExpr;
    },
    getLastRemovedExpr() {
      return lastRemovedExpr;
    },
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function waitFor(fn, timeoutMs = 6000, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw lastErr || new Error('Timed out waiting for condition');
}

test('buildIcns generates a valid Apple ICNS container with PNG icon chunks', () => {
  const icns = buildIcns();
  assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);

  let offset = 8;
  const types = [];
  const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  while (offset < icns.length) {
    const chunkType = icns.subarray(offset, offset + 4).toString('ascii');
    const chunkLen = icns.readUInt32BE(offset + 4);
    assert.ok(chunkLen > 16, `Chunk ${chunkType} has payload`);
    assert.deepEqual(icns.subarray(offset + 8, offset + 16), pngMagic, `Chunk ${chunkType} is valid PNG`);
    types.push(chunkType);
    offset += chunkLen;
  }
  assert.equal(offset, icns.length);
  assert.ok(types.includes('icp4'));
  assert.ok(types.includes('ic08'));
  assert.ok(types.includes('ic10'));
});

test('generateInfoPlist generates valid bundle metadata and escapes special XML characters', () => {
  const plist = generateInfoPlist('1.2.3-beta&1<test>');
  assert.ok(plist.includes('<key>CFBundleExecutable</key>'));
  assert.ok(plist.includes('<string>Obsidian Prism</string>'));
  assert.ok(plist.includes('<string>io.github.rmvdesi.obsidian-prism</string>'));
  assert.ok(plist.includes('<key>NSAllowsLocalNetworking</key>'));
  assert.ok(plist.includes('<string>1.2.3-beta&amp;1&lt;test&gt;</string>'));
});

test('macOS Swift installer & LaunchAgent contracts enforce KeepAlive <true/>, native Sidecar yield, and bundleUnchanged fast-refresh', () => {
  const setupSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Setup', 'main.swift'), 'utf8');
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');

  assert.match(setupSwift, /<key>KeepAlive<\/key>\s*<true\/>/, 'macOS LaunchAgent must set KeepAlive to <true/>');
  assert.ok(setupSwift.includes('--plugin-dir'), 'macOS Setup supports --plugin-dir');
  assert.ok(setupSwift.includes('.gemini/config/plugins') || cdpSwift.includes('.gemini/config/plugins'), 'Deploys to standard native plugin dir');
  assert.ok(cdpSwift.includes('ELECTRON_RUN_AS_NODE'), 'macOS CdpClient boots full 5-channel Sidecar via ELECTRON_RUN_AS_NODE=1');
  assert.ok(cdpSwift.includes('Antigravity Helper'), 'macOS CdpClient prefers Antigravity Helper binary to avoid second Dock icon');
  assert.ok(cdpSwift.includes('ensureNativeDaemonRunning'), 'macOS CdpClient implements zero-Node ensureNativeDaemonRunning');
  assert.ok(setupSwift.includes('ensureNativeDaemonRunning'), 'macOS Setup launches native Sidecar daemon immediately on install');
  assert.ok(watcherSwift.includes('ensureNativeDaemonRunning'), 'macOS Watcher auto-respawns native Sidecar daemon when host CDP is active');
  assert.ok(cdpSwift.includes('syncHostPluginRegistry'), 'macOS CdpClient enables/cleans plugins[\"obsidian-prism\"] in config.json');
  assert.ok(cdpSwift.includes('obsidian-prism-thought-cache.json'), 'macOS CdpClient cleans thought cache on uninstall while preserving secret file');
  assert.equal(cdpSwift.includes('obsidian-prism-usage-rollup-cache.json'), false, 'macOS CdpClient default uninstall must preserve usage rollup cache');
  assert.ok(setupSwift.includes('"obsidian-prism-usage-rollup-cache.json"'), 'macOS Setup purgeUserPluginData must clean usage rollup cache on --purge-data');
  assert.ok(setupSwift.includes('"obsidian-prism-wallpaper.json"'), 'macOS Setup purgeUserPluginData must clean obsidian-prism-wallpaper.json on --purge-data');
  assert.ok(setupSwift.includes('PRISM_USAGE_CACHE_PATH'), 'macOS Setup purgeUserPluginData must safely handle PRISM_USAGE_CACHE_PATH override');
  assert.ok(cdpSwift.includes('isBareAuxiliaryTarget'), 'macOS CdpClient narrows Untitled/launchpad filtering to bare auxiliary targets');
  assert.ok(cdpSwift.includes('checkHostIdentity'), 'macOS CdpClient enforces in-page checkHostIdentity gate');
  assert.ok(cdpSwift.includes('--remote-debugging-port=0'), 'macOS CdpClient defines v2.33.0+ --remote-debugging-port=0 flag');
  assert.ok(cdpSwift.includes('findBareAntigravityMainProcess'), 'macOS CdpClient detects bare v2.33.0+ Antigravity process');
  assert.ok(cdpSwift.includes('.relaunch-prompt-state.json'), 'macOS CdpClient shares .relaunch-prompt-state.json deduplication lock');
  assert.ok(cdpSwift.includes('relaunchAntigravityWithCdp'), 'macOS CdpClient supports graceful quit + open --args --remote-debugging-port=0 relaunch');
  assert.ok(setupSwift.includes('shouldCleanHostLaunchAgent'), 'macOS Setup unconditionally cleans LaunchAgent on host uninstall');
  assert.ok(watcherSwift.includes('isNativeDaemonAlive'), 'macOS Watcher politely yields when native Sidecar daemon is alive');
  assert.ok(watcherSwift.includes('patch-batch'), 'macOS Watcher supports patch-batch atomic config updates');
  assert.ok(cdpSwift.includes('bundleUnchanged'), 'macOS CdpClient implements bundleUnchanged -> refreshConfig fast path');
  assert.ok(cdpSwift.includes('__agPrismThought?.sync?.(effectiveCfg)'), 'macOS CdpClient syncs __agPrismThought');
  assert.ok(cdpSwift.includes('isEligibleTarget'), 'macOS CdpClient filters non-host preview targets via isEligibleTarget');
  assert.ok(cdpSwift.includes('reconcileConfigAliases'), 'macOS CdpClient reconciles canonical & legacy config aliases');
  assert.ok(cdpSwift.includes('__fromFile'), 'macOS CdpClient marks file-driven config refresh with __fromFile');
  assert.ok(watcherSwift.includes('isTrustedMainFrameBinding'), 'macOS Watcher isolates privileged CDP bindings to top-level frame');

  // Channel 5 (thought-translator on-demand injection) & stripForeignMount full-module destroy parity
  assert.ok(cdpSwift.includes('static func shouldEnableThought('), 'macOS CdpClient implements shouldEnableThought');
  assert.ok(cdpSwift.includes('static func buildThoughtExpression('), 'macOS CdpClient implements buildThoughtExpression');
  assert.ok(cdpSwift.includes('static let thoughtRemoveExpression'), 'macOS CdpClient defines thoughtRemoveExpression');
  assert.ok(cdpSwift.includes('vendor/thought-translator/thought-client.js'), 'macOS CdpClient loads thought-client.js');
  assert.ok(cdpSwift.includes('vendor/thought-translator/thought-settings-ui.js'), 'macOS CdpClient loads thought-settings-ui.js');
  assert.ok(cdpSwift.includes('resolveSafePluginFile'), 'macOS CdpClient validates thought asset paths safely');

  const thoughtRemoveMatch = cdpSwift.match(/static let thoughtRemoveExpression:\s*String\s*=\s*"""\r?\n([\s\S]*?)\r?\n\s*"""/);
  assert.ok(thoughtRemoveMatch, 'macOS CdpClient thoughtRemoveExpression literal must be parseable');
  const swiftThoughtRemoveJs = thoughtRemoveMatch[1];
  assert.doesNotThrow(() => new vm.Script(swiftThoughtRemoveJs), 'macOS thoughtRemoveExpression must be valid JS');
  assert.ok(swiftThoughtRemoveJs.includes('window.__agPrismThought?.destroy?.()'));
  assert.ok(swiftThoughtRemoveJs.includes('prism-thought-ai-config'));
  assert.ok(swiftThoughtRemoveJs.includes('delete window.__agPrismThoughtSettingsUi'));

  const stripMatch = cdpSwift.match(/const stripForeignMount = \(\) => \{[\s\S]*?sb\.append\("    \};\\n"\)/);
  assert.ok(stripMatch, 'macOS CdpClient must define stripForeignMount');
  const stripBlock = stripMatch[0];
  for (const modDestroy of [
    'window.__agPrismTelemetry?.destroy?.()',
    'window.__agPrismEffortSlider?.destroy?.()',
    'window.__agPrismThought?.destroy?.()',
    'window.__agPrismOmni?.destroy?.()',
    'window.__agPrismContextMenu?.destroy?.()',
    'window.__agPrism?.destroy?.()',
  ]) {
    assert.ok(stripBlock.includes(modDestroy), `macOS stripForeignMount must destroy ${modDestroy}`);
  }
  assert.ok(stripBlock.includes('delete window.__agPrismOmni'), 'macOS stripForeignMount clears window.__agPrismOmni');
  assert.ok(stripBlock.includes('delete window.__agPrism;'), 'macOS stripForeignMount clears window.__agPrism');

  assert.ok(watcherSwift.includes('var thoughtScriptId: String?'), 'macOS Watcher tracks thoughtScriptId per page');
  assert.ok(watcherSwift.includes('CdpHelper.shouldEnableThought('), 'macOS Watcher checks shouldEnableThought before injecting Channel 5');
  assert.ok(watcherSwift.includes('CdpHelper.buildThoughtExpression('), 'macOS Watcher builds Channel 5 thought expression on demand');
  assert.ok(watcherSwift.includes('CdpHelper.thoughtRemoveExpression'), 'macOS Watcher cleans up Channel 5 with thoughtRemoveExpression when disabled');
  const stampMatch = watcherSwift.match(/private func computeDirStamp\(\)[\s\S]*?\n    \}/);
  assert.ok(stampMatch, 'macOS Watcher defines computeDirStamp()');
  assert.ok(stampMatch[0].includes('vendor/thought-translator/thought-client.js'), 'macOS Watcher computeDirStamp scans thought-client.js');
  assert.ok(stampMatch[0].includes('vendor/thought-translator/thought-settings-ui.js'), 'macOS Watcher computeDirStamp scans thought-settings-ui.js');

  const buildMacosSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'build-macos.mjs'), 'utf8');
  assert.ok(buildMacosSrc.includes('collectNativePluginEntries'), 'macOS app payload must bundle native-plugin Sidecar directory');
  assert.ok(buildMacosSrc.includes('collectOptionalOmniTopEntries'), 'macOS app payload must bundle top-level omni-client.js');
  assert.ok(buildMacosSrc.includes("'-volname', 'Obsidian Prism'"), 'macOS DMG volume name must be Obsidian Prism');

  // SetFix #5 & #7b: Swift reconcileConfigAliases parity & buildConfigRefreshExpression thoughtView off removal
  const reconcileMatch = cdpSwift.match(/static func reconcileConfigAliases\([\s\S]*?\n    \}/);
  assert.ok(reconcileMatch, 'macOS CdpClient must define reconcileConfigAliases');
  const reconcileBlock = reconcileMatch[0];
  const genSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'GeneratedSsot.g.swift'), 'utf8');
  assert.ok(reconcileBlock.includes('GeneratedSsot.boolToOnOffKeys'), 'Swift reconcileConfigAliases must consume GeneratedSsot.boolToOnOffKeys');
  for (const key of ['telemetryModule', 'effortSliderModule', 'omniModule', 'sidebarStudio', 'autoUpdate']) {
    assert.ok(genSwift.includes(`"${key}"`), `GeneratedSsot.g.swift boolToOnOffKeys must include ${key}`);
  }
  assert.ok(reconcileBlock.includes('GeneratedSsot.legacyValueMaps'), 'Swift reconcileConfigAliases must consume GeneratedSsot.legacyValueMaps');
  assert.ok(genSwift.includes('("palette", "claude", "warm")'), 'GeneratedSsot.g.swift legacyValueMaps must map palette claude -> warm');
  assert.ok(reconcileBlock.includes('out["mascot"]?.stringValue == "dual"') && reconcileBlock.includes('.string("crab")'));

  const refreshFnMatch = cdpSwift.match(/static func buildConfigRefreshExpression\([\s\S]*?\n    \}/);
  assert.ok(refreshFnMatch, 'macOS CdpClient must define buildConfigRefreshExpression');
  const refreshFnBlock = refreshFnMatch[0];
  assert.ok(
    refreshFnBlock.includes("effectiveCfg.thoughtTranslate !== 'off'") &&
      refreshFnBlock.includes("removeAttribute('data-ag-prism-thought-view')"),
    'Swift buildConfigRefreshExpression must remove data-ag-prism-thought-view when thoughtTranslate is off'
  );
  // Extract the JS lines emitted for document.documentElement thoughtView sync and verify in VM
  const tvJsSnippet = `((effectiveCfg) => {
    if (document.documentElement) {
      if (effectiveCfg && effectiveCfg.thoughtTranslate && effectiveCfg.thoughtTranslate !== 'off') document.documentElement.setAttribute('data-ag-prism-thought-view', effectiveCfg.thoughtView === 'bilingual' ? 'bilingual' : 'immersive');
      else document.documentElement.removeAttribute('data-ag-prism-thought-view');
    }
  })`;
  const swiftAttrs = new Map([['data-ag-prism-thought-view', 'bilingual']]);
  const swiftHtml = {
    hasAttribute: (k) => swiftAttrs.has(k),
    getAttribute: (k) => (swiftAttrs.has(k) ? swiftAttrs.get(k) : null),
    setAttribute: (k, v) => swiftAttrs.set(k, String(v)),
    removeAttribute: (k) => swiftAttrs.delete(k),
  };
  const runThoughtSync = vm.runInNewContext(tvJsSnippet, { document: { documentElement: swiftHtml } });
  runThoughtSync({ thoughtTranslate: 'off', thoughtView: 'bilingual' });
  assert.equal(swiftHtml.hasAttribute('data-ag-prism-thought-view'), false);
  runThoughtSync({ thoughtTranslate: 'machine', thoughtView: 'bilingual' });
  assert.equal(swiftHtml.getAttribute('data-ag-prism-thought-view'), 'bilingual');
});

test('macOS main.swift P1-4: normalizes /tmp & /var system symlink prefixes and fails closed on non-ENOENT attributesOfItem errors', () => {
  const setupSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Setup', 'main.swift'), 'utf8');
  assert.equal(setupSwift.includes('\r\n'), false, 'main.swift must use pure LF line endings');
  assert.equal(setupSwift.startsWith('\uFEFF'), false, 'main.swift must not contain UTF-8 BOM');

  // 1) Must normalize macOS system root symlinks (/tmp -> /private/tmp, /var -> /private/var) without loosening user symlinks under /private/tmp
  const normFnMatch = setupSwift.match(/(?:private )?static func normalizeSystemRootPrefix\([\s\S]*?\n    \}/);
  assert.ok(normFnMatch, 'main.swift must define normalizeSystemRootPrefix');
  const normFn = normFnMatch[0];
  assert.ok(normFn.includes('if clean == "/tmp" { return "/private/tmp" }'));
  assert.ok(normFn.includes('if clean.hasPrefix("/tmp/") { return "/private" + clean }'));
  assert.ok(normFn.includes('if clean == "/var" { return "/private/var" }'));
  assert.ok(normFn.includes('if clean.hasPrefix("/var/") { return "/private" + clean }'));

  // 2) isSymbolicLink must NOT fail open via `try?` on non-ENOENT errors (EACCES / ELOOP / ENOTDIR -> true)
  const noSuchMatch = setupSwift.match(/private static func isNoSuchFileError\([\s\S]*?\n    \}/);
  assert.ok(noSuchMatch, 'main.swift must define isNoSuchFileError');
  assert.ok(noSuchMatch[0].includes('NSFileReadNoSuchFileError'));
  assert.ok(noSuchMatch[0].includes('NSFileNoSuchFileError'));
  assert.ok(noSuchMatch[0].includes('ENOENT'));

  const isSymMatch = setupSwift.match(/(?:private )?static func isSymbolicLink\([\s\S]*?\n    \}/);
  assert.ok(isSymMatch, 'main.swift must define isSymbolicLink');
  const isSymBlock = isSymMatch[0];
  assert.equal(isSymBlock.includes('try? FileManager.default.attributesOfItem'), false, 'isSymbolicLink must not fail-open with try?');
  assert.ok(isSymBlock.includes('try FileManager.default.attributesOfItem(atPath: path)'));
  assert.ok(isSymBlock.includes('return !isNoSuchFileError(error)'), 'isSymbolicLink must fail-closed on non-ENOENT errors');
  assert.ok(isSymBlock.includes('guard !path.isEmpty else { return true }'), 'empty path must fail-closed');

  // 3) resolveAllowedUsageCacheOverrideFile & hasSymbolicLinkInChain must normalize prefixes and enforce reachedStop fail-closed
  const resolveMatch = setupSwift.match(/private static func resolveAllowedUsageCacheOverrideFile\([\s\S]*?\n    \}/);
  assert.ok(resolveMatch, 'main.swift must define resolveAllowedUsageCacheOverrideFile');
  assert.ok(resolveMatch[0].includes('normalizeSystemRootPrefix(trimmed)'));
  assert.ok(resolveMatch[0].includes('normalizeSystemRootPrefix(NSTemporaryDirectory())'));
  assert.ok(resolveMatch[0].includes('"/private/tmp"'));
  assert.equal(resolveMatch[0].includes('"/tmp",'), false, 'allowedRoots must store canonical /private/tmp instead of /tmp symlink');

  const chainMatch = setupSwift.match(/(?:private )?static func hasSymbolicLinkInChain\([\s\S]*?\n    \}/);
  assert.ok(chainMatch, 'main.swift must define hasSymbolicLinkInChain');
  const chainBlock = chainMatch[0];
  assert.ok(chainBlock.includes('var cur = normalizeSystemRootPrefix(targetDir)'));
  assert.ok(chainBlock.includes('let stop = normalizeSystemRootPrefix(stopRoot)'));
  assert.ok(chainBlock.includes('if isSymbolicLink(cur) { return true }'));
  assert.ok(chainBlock.includes('reachedStop = true'));
  assert.ok(chainBlock.includes('return !reachedStop'), 'hasSymbolicLinkInChain must fail-closed if stopRoot is never reached');

  // 4) purgeUserPluginData must guard override removal with chain check, symlink check, and regular file check
  const purgeMatch = setupSwift.match(/private static func purgeUserPluginData\([\s\S]*?\n    \}/);
  assert.ok(purgeMatch, 'main.swift must define purgeUserPluginData');
  assert.ok(purgeMatch[0].includes('!hasSymbolicLinkInChain(parentDir, stopRoot: allowed.stopRoot)'));
  assert.ok(
    (purgeMatch[0].includes('!isSymbolicLink(allowed.path)') && purgeMatch[0].includes('isRegularFileNoSymlink(allowed.path)')) ||
      (purgeMatch[0].includes('for t in [allowed.path, allowed.path + ".wal.jsonl"]') &&
        purgeMatch[0].includes('!isSymbolicLink(t) && isRegularFileNoSymlink(t)'))
  );
  assert.ok(purgeMatch[0].includes('normalizeSystemRootPrefix(envTel)'), 'telemetry override must also normalize /tmp -> /private/tmp');

  // 5) Semantic equivalence check for /tmp/sub vs /tmp/evil-link & non-ENOENT fail-closed state machine
  const normalizeSystemRootPrefix = (rawPath) => {
    const trimmed = String(rawPath || '').trim();
    if (!trimmed) return '';
    let clean = path.posix.normalize(trimmed);
    if (clean.length > 1 && clean.endsWith('/')) clean = clean.slice(0, -1);
    if (clean === '/tmp') return '/private/tmp';
    if (clean.startsWith('/tmp/')) return '/private' + clean;
    if (clean === '/var') return '/private/var';
    if (clean.startsWith('/var/')) return '/private' + clean;
    return clean;
  };
  const evalChain = (targetDir, stopRoot, lstatMap) => {
    let cur = normalizeSystemRootPrefix(targetDir);
    const stop = normalizeSystemRootPrefix(stopRoot);
    if (!cur || !stop) return true;
    let reachedStop = false;
    for (let i = 0; i < 64; i++) {
      const st = lstatMap.get(cur);
      if (st === 'SYMLINK' || st === 'EACCES' || st === 'ELOOP') return true;
      if (cur === stop) {
        reachedStop = true;
        break;
      }
      const parent = path.posix.dirname(cur);
      if (!parent || parent === cur) break;
      cur = parent;
    }
    return !reachedStop;
  };

  // Normal /tmp/sub/obsidian-prism-usage-rollup-cache.json -> /private/tmp/sub -> allowed (false = no symlink)
  const fsState = new Map([
    ['/tmp', 'SYMLINK'],
    ['/private', 'DIR'],
    ['/private/tmp', 'DIR'],
    ['/private/tmp/sub', 'DIR'],
    ['/private/tmp/evil-link', 'SYMLINK'],
    ['/private/tmp/locked', 'EACCES'],
  ]);
  assert.equal(normalizeSystemRootPrefix('/tmp/sub/obsidian-prism-usage-rollup-cache.json'), '/private/tmp/sub/obsidian-prism-usage-rollup-cache.json');
  assert.equal(evalChain('/tmp/sub', '/tmp', fsState), false, '/tmp/sub must pass after /private/tmp normalization');
  assert.equal(evalChain('/tmp/evil-link', '/tmp', fsState), true, 'user symlink /tmp/evil-link under /private/tmp must still be blocked');
  assert.equal(evalChain('/tmp/locked', '/tmp', fsState), true, 'EACCES during chain check must fail-closed');
  assert.equal(evalChain('/etc/sub', '/tmp', fsState), true, 'path outside stopRoot must fail-closed');
});

test(
  'macOS .app builds cleanly as universal binary and executes full install, CDP injection, setting sync, upgrade, and uninstall lifecycle',
  { skip: process.platform !== 'darwin' ? 'macOS-only .app E2E test' : false },
  async () => {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prism-macos-e2e-'));
    const appPath = path.join(workDir, 'Obsidian Prism.app');
    const installDir = path.join(workDir, 'installed');
    const outInstall = path.join(workDir, 'install.json');
    const outUpgrade = path.join(workDir, 'upgrade.json');
    const outUninstall = path.join(workDir, 'uninstall.json');
    const outStatus = path.join(workDir, 'status.json');
    const mockCdp = createMockCdpServer();

    try {
      const buildRes = buildMacosApp({ appOut: appPath, createDmg: false });
      assert.ok(fs.existsSync(appPath));
      assert.ok(buildRes.appSizeBytes > 100 * 1024);

      const installerBin = path.join(appPath, 'Contents', 'MacOS', 'Obsidian Prism');
      const watcherBundleBin = path.join(appPath, 'Contents', 'MacOS', 'obsidian-prism-watcher');
      assert.ok(fs.existsSync(installerBin));
      assert.ok(fs.existsSync(watcherBundleBin));

      for (const bin of [installerBin, watcherBundleBin]) {
        const archs = execFileSync('lipo', ['-archs', bin], { encoding: 'utf8' }).trim().split(/\s+/);
        assert.ok(archs.includes('arm64'), `${path.basename(bin)} includes arm64`);
        assert.ok(archs.includes('x86_64'), `${path.basename(bin)} includes x86_64`);
      }

      execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });

      // Verify compiled universal watcher launch-guard policy state machine (--self-test-launch-guard)
      const guardSelfTestOut = execFileSync(watcherBundleBin, ['--self-test-launch-guard'], {
        encoding: 'utf8',
        timeout: 10000,
      }).trim();
      assert.equal(guardSelfTestOut, 'LAUNCH_GUARD_SELF_TEST_OK');

      const port = await mockCdp.start();

      // 1. Check --status CLI
      await runBin(
        installerBin,
        ['--status', '--install-dir', installDir, '--cdp-port', String(port), '--out', outStatus],
        10000
      );
      const st = JSON.parse(fs.readFileSync(outStatus, 'utf8'));
      assert.equal(st.installed, false);
      assert.equal(st.cdpPort, port);

      // 2. Run --silent install against mock CDP server
      await runBin(
        installerBin,
        [
          '--silent',
          '--no-autostart',
          '--no-kill-legacy',
          '--no-native-daemon',
          '--install-dir',
          installDir,
          '--cdp-port',
          String(port),
          '--out',
          outInstall,
        ],
        20000
      );

      const installResult = JSON.parse(fs.readFileSync(outInstall, 'utf8'));
      assert.equal(installResult.ok, true);
      assert.equal(installResult.preservedExistingConfig, false);
      assert.deepEqual(installResult.injectedPages, ['Antigravity']);
      assert.ok(fs.existsSync(path.join(installDir, 'obsidian-prism-watcher')));
      assert.ok(fs.existsSync(path.join(installDir, 'obsidian-prism-installer')));
      assert.ok(fs.existsSync(path.join(installDir, 'manifest.json')));
      assert.ok(fs.existsSync(path.join(installDir, '.watch.pid')));

      const expectedCfg = JSON.stringify(createFreshInstallConfig(), null, 2) + '\n';
      assert.equal(fs.readFileSync(path.join(installDir, 'config.json'), 'utf8'), expectedCfg);

      // Verify exact CDP sequence & valid JS payload
      const calls = mockCdp.getCalls();
      assert.ok(calls.some((c) => c.method === 'Page.enable'));
      assert.ok(calls.some((c) => c.method === 'Runtime.enable'));
      assert.ok(
        calls.some(
          (c) =>
            c.method === 'Runtime.addBinding' &&
            c.params &&
            c.params.name === cdp.SETTING_BINDING
        )
      );
      assert.ok(calls.some((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument'));
      const injectedExpr = mockCdp.getLastInjectedExpr();
      assert.ok(injectedExpr, 'injected expression was sent over CDP');
      assert.doesNotThrow(() => new vm.Script(injectedExpr), 'Swift injected JS compiles cleanly');

      // Verify codeHash parity and active config values between Node cdp.js and Swift watcher
      const nodeExpr = cdp.buildInjectExpression();
      const nodeHash = nodeExpr.match(/"codeHash":"([^"]+)"/)[1];
      const swiftHash = injectedExpr.match(/"codeHash":"([^"]+)"/)[1];
      assert.equal(swiftHash, nodeHash);
      const expectedCfgObj = JSON.parse(expectedCfg);
      assert.ok(injectedExpr.includes(`"palette":"${expectedCfgObj.palette}"`));
      assert.ok(injectedExpr.includes(`"omniModule":"${expectedCfgObj.omniModule}"`));

      // Verify watcher --once CLI mode works standalone against CDP
      const watcherBin = path.join(installDir, 'obsidian-prism-watcher');
      const onceOut = path.join(workDir, 'once.json');
      await runBin(
        watcherBin,
        ['--once', '--dir', installDir, '--cdp-port', String(port), '--out', onceOut],
        10000
      );
      const onceResult = JSON.parse(fs.readFileSync(onceOut, 'utf8'));
      assert.equal(onceResult.ok, true);
      assert.deepEqual(onceResult.pages, ['Antigravity']);

      // 3. Test Runtime.bindingCalled -> config.json update (including legacy alias normalization) & hot-reload
      const beforeCallCount = mockCdp.getCalls().length;
      mockCdp.emitBindingCalled(cdp.SETTING_BINDING, { key: 'palette', value: 'hacker-invalid' });
      mockCdp.emitBindingCalled(cdp.SETTING_BINDING, { key: 'palette', value: 'claude' });
      mockCdp.emitBindingCalled(cdp.SETTING_BINDING, { key: 'mascot', value: 'dual' });

      const updatedCfg = await waitFor(() => {
        const parsed = JSON.parse(fs.readFileSync(path.join(installDir, 'config.json'), 'utf8'));
        return parsed.palette === 'warm' && parsed.mascot === 'crab' ? parsed : null;
      });
      assert.equal(updatedCfg.palette, 'warm');
      assert.equal(updatedCfg.mascot, 'crab');

      // Confirm hot-reload fired on watcher
      await waitFor(() => {
        const newer = mockCdp.getCalls().slice(beforeCallCount);
        return newer.some((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument') ? true : null;
      });

      // 4. Test re-install / upgrade preserves existing user config.json
      await runBin(
        installerBin,
        [
          '--silent',
          '--no-autostart',
          '--no-kill-legacy',
          '--no-native-daemon',
          '--install-dir',
          installDir,
          '--cdp-port',
          String(port),
          '--out',
          outUpgrade,
        ],
        20000
      );
      const upgradeResult = JSON.parse(fs.readFileSync(outUpgrade, 'utf8'));
      assert.equal(upgradeResult.ok, true);
      assert.equal(upgradeResult.preservedExistingConfig, true);
      const cfgAfterUpgrade = JSON.parse(fs.readFileSync(path.join(installDir, 'config.json'), 'utf8'));
      assert.equal(cfgAfterUpgrade.palette, 'warm');
      assert.equal(cfgAfterUpgrade.mascot, 'crab');

      // 5. Test --uninstall from installed copy inside installDir
      const installedSelf = path.join(installDir, 'obsidian-prism-installer');
      await runBin(
        installedSelf,
        [
          '--uninstall',
          '--silent',
          '--no-autostart',
          '--install-dir',
          installDir,
          '--cdp-port',
          String(port),
          '--out',
          outUninstall,
        ],
        20000
      );

      const uninstallResult = JSON.parse(fs.readFileSync(outUninstall, 'utf8'));
      assert.equal(uninstallResult.ok, true);
      assert.deepEqual(uninstallResult.injectedPages, ['Antigravity']);
      assert.equal(mockCdp.getLastRemovedExpr(), cdp.REMOVE_EXPRESSION);

      await waitFor(() => (!fs.existsSync(installDir) ? true : null), 5000, 100);
      assert.equal(fs.existsSync(installDir), false);
    } finally {
      try {
        const pidPath = path.join(installDir, '.watch.pid');
        if (fs.existsSync(pidPath)) {
          const pid = parseInt(fs.readFileSync(pidPath, 'utf8'), 10);
          if (pid) process.kill(pid);
        }
      } catch {}
      await mockCdp.close();
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch {}
    }
  }
);

test('Issue #38: macOS CdpClient.swift relaunch normalizes .app path, waits for full app family + SingletonLock, strips ELECTRON_RUN_AS_NODE, and launches with open -na', () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const setupSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Setup', 'main.swift'), 'utf8');

  // 1) .app bundle path normalization
  const normMatch = cdpSwift.match(/static func normalizeAntigravityAppPath\([\s\S]*?\n    \}/);
  assert.ok(normMatch, 'CdpClient.swift must define normalizeAntigravityAppPath');
  assert.ok(normMatch[0].includes('.app/contents/'), 'normalizeAntigravityAppPath strips internal /Contents/... suffix');
  assert.ok(normMatch[0].includes('"/Applications/Antigravity.app"'), 'normalizeAntigravityAppPath falls back to /Applications/Antigravity.app');

  // Semantic check via JS helper mirror in tools/install-plugin.cjs
  assert.equal(
    installPluginMod.normalizeMacosAntigravityAppPath('/Applications/Antigravity.app/Contents/MacOS/Antigravity'),
    '/Applications/Antigravity.app'
  );
  assert.equal(
    installPluginMod.normalizeMacosAntigravityAppPath('/Users/test/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper'),
    '/Users/test/Applications/Antigravity.app'
  );
  assert.equal(
    installPluginMod.normalizeMacosAntigravityAppPath(''),
    '/Applications/Antigravity.app'
  );
  assert.equal(
    installPluginMod.normalizeMacosAntigravityAppPath('/usr/local/bin/not-a-bundle'),
    '/Applications/Antigravity.app'
  );

  // 2) App family PID scan (main + Electron Helpers, excluding Sidecar/Watcher) + SingletonLock check
  const famMatch = cdpSwift.match(/static func listRunningAppFamilyPids\([\s\S]*?\n    \}/);
  assert.ok(famMatch, 'CdpClient.swift must define listRunningAppFamilyPids');
  assert.ok(famMatch[0].includes('/contents/macos/'), 'listRunningAppFamilyPids scans Contents/MacOS main executables');
  assert.ok(famMatch[0].includes('/contents/frameworks/'), 'listRunningAppFamilyPids scans Contents/Frameworks Electron Helper processes');
  assert.ok(famMatch[0].includes('isSidecarOrWatcherCommand'), 'listRunningAppFamilyPids must exclude Prism Sidecar/Watcher processes');

  const lockMatch = cdpSwift.match(/static func isSingletonLockHeld\([\s\S]*?\n    \}/);
  assert.ok(lockMatch, 'CdpClient.swift must define isSingletonLockHeld');
  assert.ok(cdpSwift.includes('Library/Application Support/Antigravity/SingletonLock'), 'Checks Chromium SingletonLock path');
  assert.ok(lockMatch[0].includes('lstat(lockPath'), 'Uses lstat to inspect Chromium symlink SingletonLock');
  assert.ok(lockMatch[0].includes('destinationOfSymbolicLink'), 'Reads symlink target PID from SingletonLock');
  assert.ok(lockMatch[0].includes('kill(lockPid, 0) == 0'), 'Verifies SingletonLock owner PID liveness');

  // 3) relaunchAntigravityWithCdp full contract
  const relaunchMatch = cdpSwift.match(/static func relaunchAntigravityWithCdp\([\s\S]*?\n    \}/);
  assert.ok(relaunchMatch, 'CdpClient.swift must define relaunchAntigravityWithCdp');
  const relaunchBody = relaunchMatch[0];
  assert.ok(relaunchBody.includes('normalizeAntigravityAppPath(host.appPath)'), 'Normalizes host.appPath');
  assert.ok(relaunchBody.includes('tell application \\"Antigravity\\" to quit'), 'Sends AppleScript quit for default Antigravity.app');
  assert.ok(relaunchBody.includes('POSIX file'), 'Supports AppleScript quit by POSIX file for custom app paths');
  assert.ok(relaunchBody.includes('listRunningAppFamilyPids(appPath: normalizedAppPath'), 'Waits for entire Antigravity process family to exit');
  assert.ok(relaunchBody.includes('isSingletonLockHeld(lockPath: lockPath)'), 'Waits for SingletonLock release');
  assert.ok(relaunchBody.includes('kill(pid, SIGTERM)'), 'Uses gentle SIGTERM fallback on timeout');
  assert.ok(relaunchBody.includes('Thread.sleep(forTimeInterval: 0.5)'), 'Waits 0.5s LaunchServices unregister buffer after full exit');
  assert.ok(relaunchBody.includes('cleanEnv.removeValue(forKey: "ELECTRON_RUN_AS_NODE")'), 'Strips ELECTRON_RUN_AS_NODE before spawning open');
  assert.ok(relaunchBody.includes('openProc.arguments = ["-na", normalizedAppPath, "--args", cdpOptInFlag]'), 'Uses open -na to force new instance with --remote-debugging-port=0');
  assert.ok(relaunchBody.includes('findRunningAntigravityWithCdp(appPath: normalizedAppPath)'), 'Polls post-launch for DevToolsActivePort or live CDP process');

  // 4) Setup GUI "Launch Antigravity" button also strips ELECTRON_RUN_AS_NODE and uses -na
  const launchClickMatch = setupSwift.match(/@objc private func handleLaunchAgClick\([\s\S]*?\n    \}/);
  assert.ok(launchClickMatch, 'Setup main.swift must define handleLaunchAgClick');
  assert.ok(launchClickMatch[0].includes('removeValue(forKey: "ELECTRON_RUN_AS_NODE")'));
  assert.ok(launchClickMatch[0].includes('"-na"'));
});

test('macOS lossless wrapper launcher: sandbox creation, Info.plist/marker/script validation, symlink refusal, and Fail-Closed uninstall', async () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-prism-launcher-test-'));
  const launcherDir = path.join(workDir, 'Applications');
  const iconFile = path.join(workDir, 'AppIcon.icns');
  fs.writeFileSync(iconFile, buildIcns());

  try {
    // 1) CLI argument parsing for --create-launcher / --no-launcher / --launcher-dir
    const cliDefault = installPluginMod.parseCliArgs(['node', 'install-plugin.cjs', '--install']);
    assert.equal(cliDefault.createLauncher, undefined);
    const cliCreate = installPluginMod.parseCliArgs(['node', 'install-plugin.cjs', '--install', '--create-launcher', '--launcher-dir', launcherDir]);
    assert.equal(cliCreate.createLauncher, true);
    assert.equal(cliCreate.launcherDir, launcherDir);
    const cliNo = installPluginMod.parseCliArgs(['node', 'install-plugin.cjs', '--install', '--no-launcher']);
    assert.equal(cliNo.createLauncher, false);

    // 2) Create lossless wrapper launcher in sandbox with tricky spaces & single-quote target path
    const trickyTarget = "/Users/O'Brien/My Apps/Antigravity.app/Contents/MacOS/Antigravity";
    const created = installPluginMod.createMacosLosslessLauncher({
      platformOverride: 'darwin',
      launcherDir,
      stopRoot: workDir,
      targetApp: trickyTarget,
      version: cdp.PLUGIN_VERSION,
      iconPath: iconFile,
    });
    assert.equal(created.supported, true);
    assert.equal(created.created, true);
    assert.equal(created.updated, false);
    assert.equal(created.iconCopied, true);
    assert.equal(created.targetApp, "/Users/O'Brien/My Apps/Antigravity.app");
    assert.equal(path.basename(created.appPath), 'Antigravity Prism.app');

    // Verify Info.plist metadata
    const plist = fs.readFileSync(created.plistPath, 'utf8');
    assert.ok(plist.includes('<key>CFBundleIdentifier</key>'));
    assert.ok(plist.includes('<string>io.github.rmvdesi.obsidian-prism.launcher</string>'));
    assert.ok(plist.includes('<key>CFBundleName</key>'));
    assert.ok(plist.includes('<string>Antigravity Prism</string>'));
    assert.ok(plist.includes('<key>CFBundleExecutable</key>'));
    assert.ok(plist.includes('<string>launch</string>'));
    assert.ok(plist.includes('<key>CFBundleIconFile</key>'));
    assert.ok(plist.includes('<string>AppIcon</string>'));
    assert.match(plist, /<key>LSUIElement<\/key>\s*<false\/>/);
    assert.match(plist, /<key>LSMinimumSystemVersion<\/key>\s*<string>12\.0<\/string>/);

    // Verify marker JSON
    const marker = JSON.parse(fs.readFileSync(created.markerPath, 'utf8'));
    assert.equal(marker.managedBy, 'obsidian-prism');
    assert.equal(marker.bundleIdentifier, 'io.github.rmvdesi.obsidian-prism.launcher');
    assert.equal(marker.version, cdp.PLUGIN_VERSION);
    assert.equal(marker.targetApp, "/Users/O'Brien/My Apps/Antigravity.app");

    // Verify icon copied
    assert.ok(fs.existsSync(path.join(created.appPath, 'Contents', 'Resources', 'AppIcon.icns')));

    // Verify launch script is POSIX sh, safely single-quoted, strips ELECTRON_RUN_AS_NODE, uses open -na
    const script = fs.readFileSync(created.launchScriptPath, 'utf8');
    assert.ok(script.startsWith('#!/bin/sh\n'));
    assert.ok(script.includes("PREFERRED_APP='/Users/O'\\''Brien/My Apps/Antigravity.app'"), 'Target path must be POSIX single-quote escaped');
    assert.ok(script.includes('unset ELECTRON_RUN_AS_NODE'), 'Launch script must unset ELECTRON_RUN_AS_NODE');
    assert.ok(script.includes('exec /usr/bin/open -na "$TARGET_APP" --args --remote-debugging-port=0'), 'Launch script must use open -na with --remote-debugging-port=0');
    assert.ok(script.includes('exec /usr/bin/open -a "$TARGET_APP"'), 'Launch script activates existing CDP-enabled instance cleanly');
    assert.equal(script.includes('eval '), false, 'Launch script must never use eval');

    // Run `sh -n` if available on this machine
    for (const shBin of ['sh', 'C:\\Program Files\\Git\\bin\\sh.exe']) {
      const shRes = spawnSync(shBin, ['-n', created.launchScriptPath], { encoding: 'utf8' });
      if (!shRes.error) {
        assert.equal(shRes.status, 0, `Launch script failed POSIX sh -n syntax check: ${shRes.stderr}`);
        break;
      }
    }

    // Re-running create updates safely in-place
    const updated = installPluginMod.createMacosLosslessLauncher({
      platformOverride: 'darwin',
      launcherDir,
      stopRoot: workDir,
      targetApp: '/Applications/Antigravity.app',
      version: cdp.PLUGIN_VERSION,
    });
    assert.equal(updated.updated, true);
    assert.equal(installPluginMod.isManagedMacosLauncherBundle(created.appPath), true);

    // 3) Managed uninstall removes it cleanly
    const removed = installPluginMod.removeMacosLosslessLauncher({
      platformOverride: 'darwin',
      launcherDir,
      stopRoot: workDir,
    });
    assert.equal(removed.removed, true);
    assert.equal(removed.refused, false);
    assert.equal(fs.existsSync(created.appPath), false);

    // 4) Fail-Closed: refuse to overwrite or delete unmanaged user app with the same name
    const userApp = path.join(launcherDir, 'Antigravity Prism.app');
    fs.mkdirSync(path.join(userApp, 'Contents'), { recursive: true });
    fs.writeFileSync(
      path.join(userApp, 'Contents', 'Info.plist'),
      '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.user.custom.app</string></dict></plist>\n'
    );
    const userSentinel = path.join(userApp, 'Contents', 'user-data.txt');
    fs.writeFileSync(userSentinel, 'do-not-delete');

    assert.equal(installPluginMod.isManagedMacosLauncherBundle(userApp), false);
    assert.throws(
      () =>
        installPluginMod.createMacosLosslessLauncher({
          platformOverride: 'darwin',
          launcherDir,
          stopRoot: workDir,
        }),
      /unmanaged app bundle/i
    );
    const refusedUninstall = installPluginMod.removeMacosLosslessLauncher({
      platformOverride: 'darwin',
      launcherDir,
      stopRoot: workDir,
    });
    assert.equal(refusedUninstall.removed, false);
    assert.equal(refusedUninstall.refused, true);
    assert.equal(refusedUninstall.reason, 'unmanaged-bundle');
    assert.equal(fs.readFileSync(userSentinel, 'utf8'), 'do-not-delete');
    fs.rmSync(userApp, { recursive: true, force: true });

    // 5) Symlink refusal on both target .app and parent launcherDir
    const innocentTarget = path.join(workDir, 'innocent-real-dir');
    fs.mkdirSync(innocentTarget, { recursive: true });
    fs.writeFileSync(path.join(innocentTarget, 'keep.txt'), 'safe');
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';

    // 5a) Target .app is a symlink
    fs.symlinkSync(innocentTarget, userApp, linkType);
    assert.throws(
      () =>
        installPluginMod.createMacosLosslessLauncher({
          platformOverride: 'darwin',
          launcherDir,
          stopRoot: workDir,
        }),
      /symbolic link/i
    );
    const refusedLinkUninstall = installPluginMod.removeMacosLosslessLauncher({
      platformOverride: 'darwin',
      launcherDir,
      stopRoot: workDir,
    });
    assert.equal(refusedLinkUninstall.removed, false);
    assert.equal(refusedLinkUninstall.refused, true);
    assert.equal(refusedLinkUninstall.reason, 'symlink');
    assert.equal(fs.readFileSync(path.join(innocentTarget, 'keep.txt'), 'utf8'), 'safe');
    fs.rmSync(userApp, { recursive: true, force: true });

    // 5b) Parent launcherDir is a symlink
    const symParent = path.join(workDir, 'SymApplications');
    fs.symlinkSync(innocentTarget, symParent, linkType);
    assert.throws(
      () =>
        installPluginMod.createMacosLosslessLauncher({
          platformOverride: 'darwin',
          launcherDir: symParent,
          stopRoot: workDir,
        }),
      /symbolic link/i
    );

    // 6) End-to-end installPlugin + uninstallPlugin with platformOverride:'darwin'
    const pluginTarget = path.join(workDir, 'sandbox-plugin');
    const hostCfgDir = path.join(workDir, 'sandbox-gemini-cfg');
    const e2eLauncherDir = path.join(workDir, 'E2EApps');

    // --no-launcher skips creation
    const noLauncherRes = await installPluginMod.installPlugin({
      targetDir: pluginTarget,
      hostConfigDir: hostCfgDir,
      startDaemon: false,
      syncShortcuts: false,
      platformOverride: 'darwin',
      createLauncher: false,
      launcherDir: e2eLauncherDir,
      launcherStopRoot: workDir,
    });
    assert.equal(noLauncherRes.ok, true);
    assert.equal(noLauncherRes.launcher.created, false);
    assert.equal(fs.existsSync(path.join(e2eLauncherDir, 'Antigravity Prism.app')), false);

    // --create-launcher creates it and uninstallPlugin cleans it up
    const withLauncherRes = await installPluginMod.installPlugin({
      targetDir: pluginTarget,
      hostConfigDir: hostCfgDir,
      startDaemon: false,
      syncShortcuts: false,
      platformOverride: 'darwin',
      createLauncher: true,
      launcherDir: e2eLauncherDir,
      launcherStopRoot: workDir,
    });
    assert.equal(withLauncherRes.ok, true);
    assert.equal(withLauncherRes.launcher.created, true);
    assert.ok(fs.existsSync(path.join(e2eLauncherDir, 'Antigravity Prism.app', 'Contents', 'MacOS', 'launch')));

    const uninstallRes = await installPluginMod.uninstallPlugin({
      targetDir: pluginTarget,
      hostConfigDir: hostCfgDir,
      noCdp: true,
      syncShortcuts: false,
      platformOverride: 'darwin',
      launcherDir: e2eLauncherDir,
      launcherStopRoot: workDir,
    });
    assert.equal(uninstallRes.ok, true);
    assert.equal(uninstallRes.launcher.removed, true);
    assert.equal(fs.existsSync(path.join(e2eLauncherDir, 'Antigravity Prism.app')), false);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('macOS Swift Setup lossless launcher & Issue #37 100% bilingual i18n contracts across Setup, Watcher, CdpClient, and LaunchGuard', () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const launchGuardSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'LaunchGuard.swift'), 'utf8');
  const generatedSsotSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'GeneratedSsot.g.swift'), 'utf8');
  const setupSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Setup', 'main.swift'), 'utf8');
  const setupLauncherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Setup', 'LosslessLauncher.swift'), 'utf8');
  const setupCombinedSwift = setupSwift + '\n' + setupLauncherSwift;
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');

  // 1) Pure LF & no UTF-8 BOM on all Swift sources
  for (const [name, src] of [
    ['Common/GeneratedSsot.g.swift', generatedSsotSwift],
    ['CdpClient.swift', cdpSwift],
    ['LaunchGuard.swift', launchGuardSwift],
    ['Setup/LosslessLauncher.swift', setupLauncherSwift],
    ['Setup/main.swift', setupSwift],
    ['Watcher/main.swift', watcherSwift],
  ]) {
    assert.equal(src.includes('\r\n'), false, `${name} must use pure LF`);
    assert.equal(src.startsWith('\uFEFF'), false, `${name} must not have UTF-8 BOM`);
  }

  // 2) Swift Setup lossless launcher contracts (split into Setup/LosslessLauncher.swift)
  assert.ok(setupSwift.includes('var createLauncher = true'), 'InstallerOptions defaults createLauncher to true');
  assert.ok(setupSwift.includes('"--create-launcher"'), 'Setup supports --create-launcher CLI flag');
  assert.ok(setupSwift.includes('"--no-launcher"'), 'Setup supports --no-launcher CLI flag');
  assert.ok(setupSwift.includes('NSButton(\n            checkboxWithTitle:'), 'Setup GUI adds default-checked checkbox for lossless launcher');
  assert.ok(setupSwift.includes('创建无损启动器（~/Applications/Antigravity Prism.app，可拖进 Dock 一键开启）'), 'Setup GUI checkbox has Chinese label');
  assert.ok(setupSwift.includes('Create lossless launcher (~/Applications/Antigravity Prism.app, pin to Dock)'), 'Setup GUI checkbox has English label');
  assert.ok(setupCombinedSwift.includes('O_NOFOLLOW'), 'Swift launcher uses O_NOFOLLOW atomic writes');
  assert.ok(setupCombinedSwift.includes('io.github.rmvdesi.obsidian-prism.launcher'), 'Swift launcher uses canonical CFBundleIdentifier');
  assert.ok(setupCombinedSwift.includes('Contents/Resources/.obsidian-prism-launcher'), 'Swift launcher writes ownership marker file');
  assert.ok(setupCombinedSwift.includes('isManagedLauncherBundle(at:'), 'Swift uninstall verifies ownership marker/BundleID Fail-Closed');
  assert.ok(setupCombinedSwift.includes('removeLosslessLauncherIfManaged('), 'Swift runUninstall invokes safe launcher cleanup');

  // 3) Issue #37 InstallerI18n priority & AppleScript button self-consistency
  const i18nMatch = cdpSwift.match(/enum InstallerI18n \{[\s\S]*?\n\}/);
  assert.ok(i18nMatch, 'CdpClient.swift must define enum InstallerI18n');
  const i18nBlock = i18nMatch[0];
  const cliPos = i18nBlock.indexOf('parseCliLang(args)');
  const envPos = i18nBlock.indexOf('environment["AG_PRISM_LANG"]');
  const localePos = i18nBlock.indexOf('preferredLanguages.first');
  assert.ok(cliPos > 0 && envPos > cliPos && localePos > envPos, 'InstallerI18n priority must be CLI --lang > AG_PRISM_LANG > Locale.preferredLanguages');
  assert.ok(i18nBlock.includes('static func tr(_ zh: String, _ en: String) -> String'), 'InstallerI18n exposes tr(_:_:)');

  // Verify Setup & Watcher parse both `--lang <val>` and `--lang=<val>`
  assert.ok(setupSwift.includes('a == "--lang"') && setupSwift.includes('a.hasPrefix("--lang=")'), 'Setup parses --lang and --lang=');
  assert.ok(watcherSwift.includes('a == "--lang"') && watcherSwift.includes('a.hasPrefix("--lang=")'), 'Watcher parses --lang and --lang=');

  // Verify promptUserForCdpRelaunch shares the same `relaunchBtn` constant for AppleScript default button & out.contains check
  const promptMatch = cdpSwift.match(/static func promptUserForCdpRelaunch\(\) -> Bool \{[\s\S]*?\n    \}/);
  assert.ok(promptMatch, 'CdpClient.swift must define promptUserForCdpRelaunch');
  const promptBody = promptMatch[0];
  assert.ok(promptBody.includes('let relaunchBtn = InstallerI18n.tr("立即重新打开", "Relaunch Now")'));
  assert.ok(promptBody.includes('default button \\"\\(escRelaunch)\\"'), 'AppleScript default button uses escaped relaunchBtn');
  assert.ok(promptBody.includes('return out.contains(relaunchBtn)'), 'osascript output matching dynamically checks relaunchBtn (never hardcoded Chinese)');

  // Verify Setup verify-cdp recognizes both Chinese and English watcher injection log lines
  assert.ok(
    setupSwift.includes('logContent.contains("[✓] 已注入 obsidian-prism:")') &&
      setupSwift.includes('logContent.contains("[✓] Injected obsidian-prism:")'),
    'Setup verify-cdp must recognize both Chinese and English watcher injection log entries'
  );

  // 4) Zero unwrapped Chinese user-visible strings across all Swift files
  for (const [name, src] of [
    ['Common/GeneratedSsot.g.swift', generatedSsotSwift],
    ['CdpClient.swift', cdpSwift],
    ['LaunchGuard.swift', launchGuardSwift],
    ['Setup/LosslessLauncher.swift', setupLauncherSwift],
    ['Setup/main.swift', setupSwift],
    ['Watcher/main.swift', watcherSwift],
  ]) {
    const lines = src.split('\n');
    let insideTr = false;
    let insideShellGen = false;
    let trDepth = 0;
    const unwrapped = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//')) continue;
      if (line.includes('func generateLauncherShellScript')) insideShellGen = true;
      if (insideShellGen && trimmed.startsWith('return lines.joined')) {
        insideShellGen = false;
        continue;
      }
      const codePart = line.replace(/\/\/.*$/, '');
      if (!insideTr && codePart.includes('InstallerI18n.tr(')) {
        const idx = codePart.indexOf('InstallerI18n.tr(');
        const rest = codePart.slice(idx + 'InstallerI18n.tr'.length);
        trDepth = 0;
        let inStr = false;
        for (let k = 0; k < rest.length; k++) {
          const c = rest[k];
          if (inStr) {
            if (c === '\\') { k++; continue; }
            if (c === '"') inStr = false;
          } else {
            if (c === '"') inStr = true;
            else if (c === '(') trDepth++;
            else if (c === ')') { trDepth--; if (trDepth === 0) break; }
          }
        }
        if (trDepth > 0) insideTr = true;
        continue;
      }
      if (insideTr) {
        let inStr = false;
        for (let k = 0; k < codePart.length; k++) {
          const c = codePart[k];
          if (inStr) {
            if (c === '\\') { k++; continue; }
            if (c === '"') inStr = false;
          } else {
            if (c === '"') inStr = true;
            else if (c === '(') trDepth++;
            else if (c === ')') { trDepth--; if (trDepth === 0) { insideTr = false; break; } }
          }
        }
        continue;
      }
      if (insideShellGen) continue;
      // Allow the bilingual log-match line in Setup/main.swift that checks both ZH & EN watcher output
      if (name === 'Setup/main.swift' && codePart.includes('logContent.contains("[✓] 已注入 obsidian-prism:")')) {
        continue;
      }
      if (/[\u4e00-\u9fff]/.test(codePart)) {
        unwrapped.push(`${name}:${i + 1}: ${trimmed}`);
      }
    }
    assert.deepEqual(unwrapped, [], `Found unwrapped Chinese strings in ${name}: ${unwrapped.join('; ')}`);
  }
});

test('Phase 4A P0: macOS Swift CdpClient fixes bundleUnchanged and integrates static runtime-channels/*.js fallback', async () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const rtSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'RuntimeChannels.swift'), 'utf8');
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');
  const buildMacosSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'build-macos.mjs'), 'utf8');

  // 1) Swift bundleUnchanged must NOT require offloaded Ch13/Ch14 globals, and keeps existingPrism?.destroy?.()
  const unchangedMatch = cdpSwift.match(/const bundleUnchanged = Boolean\([\s\S]*?if \(bundleUnchanged\)[\s\S]*?\} else \{[\s\S]*?globalThis\.__agCsUiMain\(bootCfg\);/);
  assert.ok(unchangedMatch, 'CdpClient.swift must contain bundleUnchanged block');
  const unchangedBlock = unchangedMatch[0];
  const condOnly = unchangedBlock.slice(0, unchangedBlock.indexOf('if (bundleUnchanged)'));
  assert.equal(condOnly.includes('window.__agPrismTelemetry'), false, 'Swift bundleUnchanged must not check offloaded __agPrismTelemetry');
  assert.equal(condOnly.includes('window.__agPrismEffortSlider'), false, 'Swift bundleUnchanged must not check offloaded __agPrismEffortSlider');
  assert.ok(unchangedBlock.includes('existingPrism?.destroy?.()'), 'Swift BuildInjectExpression must destroy existingPrism before remount');

  // 2) RuntimeChannels.swift loads precompiled runtime-channels/<id>.js with zero hand-assembled JS templates
  for (const id of ['telemetry', 'effortSlider', 'workbenchEnhancer', 'contextMenu']) {
    assert.ok(rtSwift.includes(`"${id}"`), `RuntimeChannels.swift must register static channel "${id}"`);
  }
  assert.ok(rtSwift.includes('runtime-channels/\\(channelId).js'), 'RuntimeChannels.swift must read runtime-channels/<id>.js');
  assert.equal(rtSwift.includes('(() =>'), false, 'RuntimeChannels.swift must not hand-assemble JS templates');
  assert.equal(rtSwift.includes('document.createElement'), false, 'RuntimeChannels.swift must not hand-assemble DOM JS');
  assert.ok(watcherSwift.includes('RuntimeChannelFallback.loadEnabledExpressions'), 'macOS Watcher must load precompiled runtime channels');
  assert.ok(watcherSwift.includes('RuntimeChannelFallback.watchedRelPaths'), 'macOS Watcher computeDirStamp must watch runtime-channels/*.js');
  assert.ok(buildMacosSrc.includes('RuntimeChannels.swift'), 'scripts/build-macos.mjs must compile RuntimeChannels.swift into watcher & setup');

  // 3) Static runtime-channels/*.js entries are included in macOS top-level payload & install-manifest.json
  const buildCommon = await import('../scripts/build-common.mjs');
  const topEntries = buildCommon.collectOptionalOmniTopEntries();
  const topNames = new Set(topEntries.map((e) => e.name));
  for (const id of ['telemetry', 'effortSlider', 'workbenchEnhancer', 'contextMenu']) {
    assert.equal(topNames.has(`runtime-channels/${id}.js`), true, `macOS top entries must include runtime-channels/${id}.js`);
  }
  const { manifest } = buildCommon.createInstallManifestPayload({
    version: cdp.PLUGIN_VERSION,
    installEntries: topEntries,
    pluginEntries: [],
  });
  const manifestPaths = new Set(manifest.files.map((f) => f.path));
  for (const id of ['telemetry', 'effortSlider', 'workbenchEnhancer', 'contextMenu']) {
    assert.equal(manifestPaths.has(`runtime-channels/${id}.js`), true, `macOS install-manifest.json must include runtime-channels/${id}.js`);
  }
});

test('macOS Cold-start event-driven Launch Guard (default-on with opt-out): LaunchGuard.swift, NSWorkspace observer, double-layer circuit breaker, native quit, healthy-CDP guard, and schema SSOT contracts', () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const launchGuardSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'LaunchGuard.swift'), 'utf8');
  const setupSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Setup', 'main.swift'), 'utf8');
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');
  const buildMacosSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'build-macos.mjs'), 'utf8');
  const schemaSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'config', 'schema.cjs'), 'utf8');

  // 1) src/config/schema.cjs SSOT & cdp.js facade config validation (strict optional boolean toggle)
  assert.ok(schemaSrc.includes('autoRelaunchOnBareLaunch:'), 'autoRelaunchOnBareLaunch must be registered in src/config/schema.cjs');
  assert.deepEqual(cdp.CONFIG_SCHEMA.autoRelaunchOnBareLaunch, {
    type: 'boolean',
    optional: true,
    strictBoolean: true,
    inValidators: false,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(cdp.DEFAULT_CONFIG, 'autoRelaunchOnBareLaunch'), false);
  assert.equal(cdp.validateConfigEntry('autoRelaunchOnBareLaunch', true), true);
  assert.equal(cdp.validateConfigEntry('autoRelaunchOnBareLaunch', false), true);
  assert.equal(cdp.validateConfigEntry('autoRelaunchOnBareLaunch', 'always'), false);
  assert.equal(cdp.validateConfigEntry('autoRelaunchOnBareLaunch', 'on'), false);
  assert.equal(cdp.validateConfigEntry('autoRelaunchOnBareLaunch', 1), false);

  // 2) LaunchGuard.swift policy, NSWorkspace observer, healthy-CDP guard, native quit & safety redlines
  assert.ok(launchGuardSwift.includes('struct BareLaunchRelaunchPolicy'), 'LaunchGuard.swift defines BareLaunchRelaunchPolicy');
  assert.ok(launchGuardSwift.includes('mutating func recordCdpConfirmed() -> Bool'), 'Policy clears unconfirmed cooldown on confirmed CDP launch');
  assert.ok(launchGuardSwift.includes('case skipUnconfirmedCooldown'), 'Policy exposes unconfirmed cooldown decision');
  assert.ok(launchGuardSwift.includes('case skipBurstLimit'), 'Policy exposes sliding burst-window circuit breaker');
  assert.ok(launchGuardSwift.includes('defaultMaxColdStartUptimeMs: Int64 = 5000'), 'Policy enforces <=5s cold-start window gate');
  assert.ok(launchGuardSwift.includes('defaultStartupSweepMaxUptimeMs: Int64 = 45000'), 'Policy defines bounded startup sweep window for login/Session Restore races');
  assert.ok(launchGuardSwift.includes('NSWorkspace.shared.runningApplications'), 'LaunchGuard sweeps already-running cold-booted Antigravity instances on startup');
  assert.ok(launchGuardSwift.includes('CdpHelper.stateFileMatchesHost('), 'LaunchGuard startup sweep skips hosts already tracked in .relaunch-prompt-state.json');
  assert.ok(launchGuardSwift.includes('static func hasRemoteDebuggingPortFlag('), 'LaunchGuard.swift defines word-boundary CDP flag matcher');
  assert.ok(launchGuardSwift.includes('static func isHostPluginExplicitlyDisabled('), 'LaunchGuard.swift checks host config.json plugin enabled flag');
  assert.ok(launchGuardSwift.includes('static func requestNativeGracefulQuit(pid: Int32) -> Bool'), 'LaunchGuard.swift supports native NSRunningApplication.terminate()');
  assert.ok(launchGuardSwift.includes('NSWorkspace.didLaunchApplicationNotification'), 'LaunchGuard listens to NSWorkspace launch notifications');
  assert.ok(launchGuardSwift.includes('nsApp.setActivationPolicy(.prohibited)'), 'LaunchGuard keeps zero Dock icon / zero focus steal');
  assert.ok(launchGuardSwift.includes('isAutoRelaunchOnBareLaunchEnabled('), 'LaunchGuard checks config/CLI/env before silent auto-relaunch');
  assert.ok(launchGuardSwift.includes('findRunningAntigravityWithCdp(appPath: bundlePath)'), 'LaunchGuard skips silent relaunch if a healthy CDP Antigravity instance is already running');
  assert.ok(launchGuardSwift.includes('promptExplicitlyDisabled'), 'LaunchGuard respects legacy autoPromptCdpRelaunch: false when autoRelaunchOnBareLaunch is unset');
  assert.ok(launchGuardSwift.includes('SSH_CONNECTION') && launchGuardSwift.includes('SSH_TTY'), 'LaunchGuard skips NSApplication/NSWorkspace observer in headless SSH sessions');
  assert.ok(launchGuardSwift.includes('LAUNCH_GUARD_SELF_TEST_OK'), 'LaunchGuard provides self-test sentinel');
  assert.equal(launchGuardSwift.includes('forceTerminate'), false, 'LaunchGuard must never call forceTerminate()');
  assert.equal(launchGuardSwift.includes('SIGKILL'), false, 'LaunchGuard must never use SIGKILL');
  assert.equal(launchGuardSwift.includes('app.asar'), false, 'LaunchGuard must never touch app.asar');

  assert.match(launchGuardSwift, /guard let started = app\.launchDate/);
  assert.match(launchGuardSwift, /reserveSilentAttempt\(in: baseDir, at: now\)/);
  assert.match(cdpSwift, /if abortIfStillAlive && !quitSent \{ return false \}/);
  assert.match(cdpSwift, /if !aliveFamilyPids\.isEmpty && !abortIfStillAlive/);
  assert.match(cdpSwift, /if abortIfStillAlive && !isCurrentBareInstance\(host\)/);

  // 3) CdpClient.swift fail-closed abortIfStillAlive & native-quit first before AppleScript fallback
  assert.ok(cdpSwift.includes('abortIfStillAlive: Bool = false'), 'relaunchAntigravityWithCdp supports fail-closed abortIfStillAlive for silent relaunch');
  assert.ok(cdpSwift.includes('requestNativeGracefulQuit(pid: host.pid)'), 'relaunchAntigravityWithCdp tries native NSRunningApplication.terminate() first');
  assert.ok(cdpSwift.includes('if abortIfStillAlive {'), 'relaunchAntigravityWithCdp aborts safely on timeout when abortIfStillAlive is true');

  // 4) Watcher/main.swift observer orchestration, in-flight coordination & CLI flags
  assert.ok(watcherSwift.includes('autoRelaunchInFlight'), 'Watcher coordinates event guard and polling prompt loop');
  assert.ok(watcherSwift.includes('LaunchGuard.runWatchWithOptionalObserver('), 'Watcher runs main watch loop via LaunchGuard observer orchestrator');
  assert.ok(watcherSwift.includes('LaunchGuard.runSelfTest()'), 'Watcher routes --self-test-launch-guard to LaunchGuard.runSelfTest()');
  assert.ok(watcherSwift.includes('"--auto-relaunch"') && watcherSwift.includes('"--no-auto-relaunch"'), 'Watcher accepts --auto-relaunch / --no-auto-relaunch');
  assert.ok(watcherSwift.includes('"--self-test-launch-guard"'), 'Watcher exposes --self-test-launch-guard');

  // 5) Setup/main.swift default-on cold-start guard with --no-auto-relaunch opt-out & Aqua/Background LaunchAgent keys
  assert.ok(setupSwift.includes('var noAutoRelaunch = false'), 'Setup enables cold-start auto-relaunch by default with opt-out');
  assert.ok(setupSwift.includes('"--auto-relaunch"') && setupSwift.includes('"--no-auto-relaunch"'), 'Setup supports --auto-relaunch / --no-auto-relaunch');
  assert.ok(setupSwift.includes('CdpHelper.buildWatcherWatchArgs('), 'Setup uses shared buildWatcherWatchArgs helper');
  assert.match(setupSwift, /<key>LimitLoadToSessionType<\/key>\s*<string>Aqua<\/string>/, 'LaunchAgent limits load to Aqua GUI session');
  assert.ok(cdpSwift.includes('static func createFreshInstallConfig()'), 'CdpClient.swift defines createFreshInstallConfig()');
  assert.match(cdpSwift, /!FileManager\.default\.fileExists\(atPath:\s*cfgPath\)\s*\{\s*return createFreshInstallConfig\(\)/, 'CdpClient.swift readConfig returns createFreshInstallConfig() when config.json is missing');
  assert.match(setupSwift, /<key>ProcessType<\/key>\s*<string>Background<\/string>/, 'LaunchAgent sets ProcessType to Background');

  // 6) build-macos.mjs compiles LaunchGuard.swift into watcher & setup and links AppKit for Universal Watcher binary
  assert.ok(buildMacosSrc.includes('LaunchGuard.swift'), 'build-macos.mjs compiles LaunchGuard.swift into watcher & setup');
  assert.ok(buildMacosSrc.includes("frameworks: ['AppKit']"), 'build-macos.mjs links AppKit for watcher binary');

  // 7) CdpClient.swift string validator (custom fonts) & optional Ch5 tool-step-verbs.js prepend parity
  assert.ok(
    cdpSwift.includes('if ruleStr == "string"') &&
      cdpSwift.includes('sv.utf16.count <= 160') &&
      cdpSwift.includes('unicodeScalars.contains') &&
      cdpSwift.includes('"\\0"') &&
      cdpSwift.includes('"\\r"') &&
      cdpSwift.includes('"\\n"'),
    'CdpClient.swift validateConfigEntry must validate string rule (<=160 chars, no NUL/CR/LF via unicodeScalars)'
  );
  assert.ok(
    cdpSwift.includes('vendor/thought-translator/tool-step-verbs.js') &&
      cdpSwift.includes('verbsSource + ";\\n" + rawClientSource'),
    'CdpClient.swift buildThoughtExpression must safely prepend optional tool-step-verbs.js before thought-client.js'
  );
});

test('macOS Watcher process queries route all stdout captures through CdpHelper.readProcessOutput with autoreleasepool + defer pipe close', () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const launchGuardSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'LaunchGuard.swift'), 'utf8');
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');

  // 1) Shared readProcessOutput helper drains stdout before waitUntilExit and closes both pipe ends inside autoreleasepool
  const helperMatch = cdpSwift.match(/static func readProcessOutput\(_ process: Process\) throws -> Data \{[\s\S]*?\n    \}/);
  assert.ok(helperMatch, 'CdpClient.swift must define static func readProcessOutput(_ process: Process) throws -> Data');
  const helperBody = helperMatch[0];
  assert.ok(helperBody.includes('try autoreleasepool {'), 'readProcessOutput must wrap Pipe/FileHandle lifecycle in autoreleasepool');
  assert.ok(helperBody.includes('try? output.fileHandleForReading.close()'), 'readProcessOutput must close reading pipe handle in defer');
  assert.ok(helperBody.includes('try? output.fileHandleForWriting.close()'), 'readProcessOutput must close writing pipe handle in defer');
  assert.ok(helperBody.includes('process.standardError = FileHandle.nullDevice'), 'readProcessOutput must redirect unused stderr to FileHandle.nullDevice');
  const readIdx = helperBody.indexOf('readDataToEndOfFile()');
  const waitIdx = helperBody.indexOf('process.waitUntilExit()');
  assert.ok(readIdx > 0 && waitIdx > readIdx, 'readProcessOutput must drain stdout before process.waitUntilExit()');

  // 2) Zero stray Pipe() allocations outside readProcessOutput across CdpClient, LaunchGuard, and Watcher
  assert.equal((cdpSwift.match(/\bPipe\(\)/g) || []).length, 1, 'CdpClient.swift should only allocate Pipe() inside readProcessOutput');
  assert.equal((launchGuardSwift.match(/\bPipe\(\)/g) || []).length, 0, 'LaunchGuard.swift must have 0 raw Pipe() allocations');
  assert.equal((watcherSwift.match(/\bPipe\(\)/g) || []).length, 0, 'Watcher/main.swift must have 0 raw Pipe() allocations');

  // 3) All 7 subprocess output queries route through CdpHelper.readProcessOutput
  assert.equal((cdpSwift.match(/CdpHelper\.readProcessOutput\(/g) || []).length, 5, 'CdpClient.swift must route all 5 queries through CdpHelper.readProcessOutput');
  assert.equal((launchGuardSwift.match(/CdpHelper\.readProcessOutput\(/g) || []).length, 1, 'LaunchGuard.swift must route the remaining ps query through CdpHelper.readProcessOutput');
  assert.equal((watcherSwift.match(/CdpHelper\.readProcessOutput\(/g) || []).length, 1, 'Watcher/main.swift must route ps query through CdpHelper.readProcessOutput');
});

test('macOS Watcher process queries release their pipe descriptors', { skip: process.platform !== 'darwin' }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-pipe-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const common = path.join(ROOT_DIR, 'installer/macos/Common');
  const sources = ['GeneratedSsot.g', 'MiniJson', 'ConfigMapValidators', 'CdpClient', 'LaunchGuard', 'RuntimeChannels']
    .map(name => path.join(common, name + '.swift'));
  const driver = path.join(dir, 'main.swift');
  const binary = path.join(dir, 'probe');
  fs.writeFileSync(driver, `
import Foundation
import Darwin

func pipeCount() throws -> Int {
    let descriptors = try FileManager.default.contentsOfDirectory(atPath: "/dev/fd")
    var info = stat()
    return descriptors.compactMap(Int32.init).filter { fd in
        fstat(fd, &info) == 0 && (info.st_mode & S_IFMT) == S_IFIFO
    }.count
}

func query() {
    let missing = Process()
    missing.executableURL = URL(fileURLWithPath: "/dev/null/missing")
    precondition((try? CdpHelper.readProcessOutput(missing)) == nil)
    _ = CdpHelper.isExpectedDaemonProcess(pid: getpid())
    _ = CdpHelper.listRunningAppFamilyPids(appPath: "/Applications/Antigravity.app")
}

let seq = Process()
seq.executableURL = URL(fileURLWithPath: "/usr/bin/seq")
seq.arguments = ["1", "20000"]
let output = try CdpHelper.readProcessOutput(seq)
precondition(output.count > 65536 && seq.terminationStatus == 0)

query() // Warm up Foundation before measuring steady-state usage.
let before = try pipeCount()
for _ in 0..<8 { query() }
print(before, try pipeCount())
`);
  execFileSync('xcrun', ['swiftc', '-swift-version', '5', ...sources, driver, '-o', binary]);
  const counts = execFileSync(binary, { encoding: 'utf8', timeout: 15000 }).trim();
  const [before, after] = counts.split(/\s+/).map(Number);
  assert.equal(after, before, 'open pipe descriptors before and after repeated queries: ' + counts);
});

test('macOS Watcher listPages reuses shared URLSession and drains watchloop autoreleasepool', () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');

  // 1) listPages reuses a shared ephemeral URLSession with proxy and URLCache disabled
  const sessionMatch = cdpSwift.match(/private static let listPagesSession:\s*URLSession\s*=\s*\{[\s\S]*?\n    \}\(\)/);
  assert.ok(sessionMatch, 'CdpClient.swift must define shared private static let listPagesSession: URLSession');
  assert.ok(sessionMatch[0].includes('URLSessionConfiguration.ephemeral'), 'listPagesSession must use ephemeral configuration');
  assert.ok(sessionMatch[0].includes('cfg.connectionProxyDictionary = [:]'), 'listPagesSession must bypass system proxy');
  assert.ok(sessionMatch[0].includes('cfg.urlCache = nil'), 'listPagesSession must disable URLCache');
  assert.ok(
    sessionMatch[0].includes('cfg.requestCachePolicy = .reloadIgnoringLocalCacheData'),
    'listPagesSession must ignore local cache data'
  );

  const listPagesMatch = cdpSwift.match(/static func listPages\(port: Int\) throws -> \[CdpPageInfo\] \{[\s\S]*?\n    \}/);
  assert.ok(listPagesMatch, 'CdpClient.swift must define static func listPages(port: Int)');
  assert.ok(listPagesMatch[0].includes('listPagesSession.dataTask('), 'listPages must reuse listPagesSession');
  assert.ok(!listPagesMatch[0].includes('URLSession(configuration:'), 'listPages must not allocate a new URLSession per call');
  assert.ok(!listPagesMatch[0].includes('finishTasksAndInvalidate'), 'listPages must not invalidate shared listPagesSession');

  // 2) Watcher main watch loop wraps each iteration in autoreleasepool
  const loopMatch = watcherSwift.match(/let runMainWatchLoop:\s*\(\)\s*->\s*Void\s*=\s*\{[\s\S]*?while !isExiting\(\)\s*\{[\s\S]{0,200}autoreleasepool\s*\{/);
  assert.ok(loopMatch, 'Watcher/main.swift runMainWatchLoop must wrap each while !isExiting() iteration in autoreleasepool');
});

test('macOS Watcher repeated listPages probes do not leak Mach ports', { skip: process.platform !== 'darwin' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-port-leak-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // Allocate and close an ephemeral loopback port so probes fail fast with ECONNREFUSED
  const closedPort = await new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });

  const common = path.join(ROOT_DIR, 'installer/macos/Common');
  const sources = ['GeneratedSsot.g', 'MiniJson', 'ConfigMapValidators', 'CdpClient', 'LaunchGuard', 'RuntimeChannels']
    .map(name => path.join(common, name + '.swift'));
  const driver = path.join(dir, 'main.swift');
  const binary = path.join(dir, 'probe');
  fs.writeFileSync(driver, `
import Foundation
import Darwin

func machPortCount() -> Int {
    var names: mach_port_name_array_t?
    var namesCount: mach_msg_type_number_t = 0
    var types: mach_port_type_array_t?
    var typesCount: mach_msg_type_number_t = 0
    let kr = mach_port_names(mach_task_self_, &names, &namesCount, &types, &typesCount)
    precondition(kr == KERN_SUCCESS)
    if let names = names {
        vm_deallocate(mach_task_self_, vm_address_t(bitPattern: names), vm_size_t(namesCount) * vm_size_t(MemoryLayout<mach_port_name_t>.size))
    }
    if let types = types {
        vm_deallocate(mach_task_self_, vm_address_t(bitPattern: types), vm_size_t(typesCount) * vm_size_t(MemoryLayout<mach_port_type_t>.size))
    }
    return Int(namesCount)
}

let port = ${closedPort}
let q = DispatchQueue(label: "test.watchloop")
let done = DispatchSemaphore(value: 0)
var before = 0
var after = 0

q.async {
    // Warm up the shared URLSession before measuring steady-state port count.
    autoreleasepool { _ = try? CdpHelper.listPages(port: port) }
    Thread.sleep(forTimeInterval: 0.2)
    before = machPortCount()
    for _ in 0..<60 {
        autoreleasepool {
            _ = try? CdpHelper.listPages(port: port)
        }
    }
    Thread.sleep(forTimeInterval: 0.2)
    after = machPortCount()
    done.signal()
}

done.wait()
print(before, after)
`);
  execFileSync('xcrun', ['swiftc', '-swift-version', '5', ...sources, driver, '-o', binary]);
  const counts = execFileSync(binary, { encoding: 'utf8', timeout: 20000 }).trim();
  const [before, after] = counts.split(/\s+/).map(Number);
  assert.ok(
    after - before <= 10,
    `Mach ports grew excessively after 60 listPages probes: before=${before}, after=${after}`
  );
});

test('macOS CdpSession retain-cycle cleanup, Watcher onClose session.close(), and Swift array hiddenDockTabs/telemetry list normalization', () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');

  assert.equal(cdpSwift.includes('\r\n'), false, 'CdpClient.swift must use pure LF');
  assert.equal(watcherSwift.includes('\r\n'), false, 'Watcher/main.swift must use pure LF');
  assert.ok(
    Buffer.byteLength(cdpSwift, 'utf8') <= 121111,
    `CdpClient.swift exceeded 121111 byte budget: ${Buffer.byteLength(cdpSwift, 'utf8')}`
  );

  // 1) CdpSession markClosed breaks URLSession delegate retain cycle and clears listeners/callbacks
  const markClosedMatch = cdpSwift.match(/private func markClosed\(\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(markClosedMatch, 'CdpClient.swift must define private func markClosed()');
  const markClosedBody = markClosedMatch[0];
  assert.ok(markClosedBody.includes('invalidateAndCancel()'), 'markClosed() must call invalidateAndCancel()');
  assert.ok(markClosedBody.includes('urlSession = nil'), 'markClosed() must clear urlSession = nil');
  assert.ok(markClosedBody.includes('wsTask = nil'), 'markClosed() must clear wsTask = nil');
  assert.ok(markClosedBody.includes('listeners.removeAll()'), 'markClosed() must clear listeners.removeAll()');
  assert.ok(markClosedBody.includes('onClose = nil'), 'markClosed() must clear onClose = nil');
  assert.match(cdpSwift, /func close\(\)\s*\{\s*markClosed\(\)\s*\}/, 'close() delegates cleanly to markClosed()');

  // 2) Watcher s.onClose calls removed.session.close()
  const onCloseMatch = watcherSwift.match(/s\.onClose\s*=\s*\{[\s\S]*?\n                \}/);
  assert.ok(onCloseMatch, 'Watcher/main.swift must assign s.onClose');
  assert.ok(onCloseMatch[0].includes('removed.session.close()'), 'Watcher s.onClose must call removed.session.close()');

  // 3) Swift normalizeHiddenDockTabs & normListStr handle array hiddenDockTabs and telemetryMetrics/telemetryCardOrder
  const normTabsMatch = cdpSwift.match(/static func normalizeHiddenDockTabs\(_ raw: JsonValue\) -> String\?\s*\{[\s\S]*?\n    \}/);
  assert.ok(normTabsMatch, 'CdpClient.swift must define normalizeHiddenDockTabs(_ raw: JsonValue) -> String?');
  assert.ok(normTabsMatch[0].includes('raw.arrayValue') && normTabsMatch[0].includes('a.count <= 16'), 'normalizeHiddenDockTabs must validate array input (<=16 items)');
  assert.ok(normTabsMatch[0].includes('utf16.count > 64'), 'normalizeHiddenDockTabs must enforce <=64 UTF-16 length per item');

  const normListMatch = cdpSwift.match(/private static func normListStr\(_ v: JsonValue\) -> String\s*\{[\s\S]*?\n    \}/);
  assert.ok(normListMatch, 'CdpClient.swift must define normListStr(_ v: JsonValue) -> String');
  assert.ok(normListMatch[0].includes('v.arrayValue') && normListMatch[0].includes('sanitizeCustomFont('), 'normListStr must convert arrays and apply 160-char/control-char sanitization');

  const reconcileMatch = cdpSwift.match(/static func reconcileConfigAliases\([\s\S]*?\n    \}/);
  assert.ok(reconcileMatch, 'CdpClient.swift must define reconcileConfigAliases');
  assert.ok(
    reconcileMatch[0].includes('"telemetryMetrics"') &&
      reconcileMatch[0].includes('"telemetryCardOrder"') &&
      reconcileMatch[0].includes('normListStr('),
    'reconcileConfigAliases must normalize telemetryMetrics and telemetryCardOrder via normListStr'
  );
  assert.ok(
    reconcileMatch[0].includes('out["hiddenDockTabs"], let nt = normalizeHiddenDockTabs(ht)'),
    'reconcileConfigAliases must pass raw JsonValue for hiddenDockTabs to normalizeHiddenDockTabs'
  );
  assert.ok(
    cdpSwift.includes('if key == "hiddenDockTabs" { return normalizeHiddenDockTabs(value) != nil }'),
    'validateConfigEntry must pass raw JsonValue for hiddenDockTabs to normalizeHiddenDockTabs'
  );
});

test('macOS P0-2: Watcher setting-resolve ack protocol, clientEpoch plumbing & CdpClient __ackEpoch refresh', () => {
  const cdpSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Common', 'CdpClient.swift'), 'utf8');
  const watcherSwift = fs.readFileSync(path.join(ROOT_DIR, 'installer', 'macos', 'Watcher', 'main.swift'), 'utf8');

  // 1) CdpClient.buildConfigRefreshExpression accepts ackEpoch and injects __ackEpoch only when positive
  const refreshFnMatch = cdpSwift.match(/static func buildConfigRefreshExpression\([\s\S]*?\n    \}/);
  assert.ok(refreshFnMatch, 'CdpClient.swift must define buildConfigRefreshExpression');
  const refreshFn = refreshFnMatch[0];
  assert.ok(
    refreshFn.startsWith('static func buildConfigRefreshExpression(baseDir: String, manifest: PluginManifest, ackEpoch: Int64 = 0) -> String {'),
    'buildConfigRefreshExpression must accept ackEpoch: Int64 = 0'
  );
  assert.ok(
    refreshFn.includes('if ackEpoch > 0 { nextCfg["__ackEpoch"] = .int(ackEpoch) }'),
    'buildConfigRefreshExpression must inject __ackEpoch when ackEpoch > 0'
  );
  assert.ok(
    refreshFn.includes("effectiveCfg.thoughtTranslate !== 'off'") &&
      refreshFn.includes("removeAttribute('data-ag-prism-thought-view')"),
    'thoughtView off removal contracts must stay intact'
  );
  assert.ok(
    cdpSwift.includes('static func extractSchemaInteger(_ value: JsonValue) -> Int64? {') &&
      !cdpSwift.includes('private static func extractSchemaInteger'),
    'extractSchemaInteger must be module-visible for the Watcher'
  );

  // 2) AttachedEntry buffers clientEpoch acks behind ctxLock
  const entryMatch = watcherSwift.match(/final class AttachedEntry \{[\s\S]*?\n\}/);
  assert.ok(entryMatch, 'Watcher must define AttachedEntry');
  const entryBlock = entryMatch[0];
  assert.ok(entryBlock.includes('private var pendingAckEpoch: Int64 = 0'), 'AttachedEntry must store pendingAckEpoch');
  assert.ok(entryBlock.includes('func updatePendingAckEpoch(_ epoch: Int64)'), 'AttachedEntry must expose updatePendingAckEpoch');
  assert.ok(entryBlock.includes('guard epoch > 0 else { return }'), 'updatePendingAckEpoch must ignore non-positive epochs');
  assert.ok(entryBlock.includes('pendingAckEpoch = max(pendingAckEpoch, epoch)'), 'updatePendingAckEpoch must keep the max epoch');
  assert.ok(entryBlock.includes('func takePendingAckEpoch() -> Int64'), 'AttachedEntry must expose takePendingAckEpoch');
  assert.ok(entryBlock.includes('pendingAckEpoch = 0'), 'takePendingAckEpoch must reset the buffered epoch');

  // 3) Runtime.bindingCalled parses id/clientEpoch and asynchronously resolves via window.__agPrismSettingResolve
  const bindingMatch = watcherSwift.match(/s\.on\("Runtime\.bindingCalled"\)[\s\S]*?\n                \}/);
  assert.ok(bindingMatch, 'Watcher must register Runtime.bindingCalled');
  const bindingBlock = bindingMatch[0];
  for (const needle of [
    'kv["id"].flatMap',
    'if case .int(let n) = v { return "\\(n)" }',
    'if case .double(let d) = v { return "\\(Int64(d))" }',
    'MiniJson.stringifyString(sv)',
    'kv["clientEpoch"].flatMap { CdpHelper.extractSchemaInteger($0) }',
    'params["executionContextId"]?.intValue',
    'func sendResolve(_ ok: Bool, _ err: String?)',
    '"config": ok ? .object(CdpHelper.readConfig(baseDir: self.baseDir, manifest: manifestSnap)) : .null',
    'if clientEpoch > 0 { res["epoch"] = .int(clientEpoch) }',
    'res["error"] = .string(err ?? "config_write_failed")',
    'window.__agPrismSettingResolve?.(\\(idJ),',
    'DispatchQueue.global(qos: .userInitiated).async { _ = try? s.send("Runtime.evaluate", params: rp) }',
    'rp["contextId"] = .int(Int64(c))',
    'entry.updatePendingAckEpoch(clientEpoch)',
    'sendResolve(true, nil)',
    'sendResolve(false, "config_write_failed")',
  ]) {
    assert.ok(bindingBlock.includes(needle), `Runtime.bindingCalled must include ${needle}`);
  }

  // 4) performReload passes each entry's pending ack epoch into the fast config refresh
  assert.ok(watcherSwift.includes('let entryAck = entry.takePendingAckEpoch()'), 'performReload must take pending ack per entry');
  assert.ok(
    watcherSwift.includes('CdpHelper.buildConfigRefreshExpression(baseDir: self.baseDir, manifest: nextManifest, ackEpoch: entryAck)'),
    'performReload must build the fast refresh expression with the per-entry ack epoch'
  );
  assert.ok(
    watcherSwift.includes('if !fastRefreshed && entryAck > 0 { entry.updatePendingAckEpoch(entryAck) }'),
    'performReload must restore the ack epoch when the fast refresh throws or reports refreshed:false'
  );

  // 5) Byte budgets, pure LF and no BOM
  assert.equal(cdpSwift.includes('\r\n'), false, 'CdpClient.swift must use pure LF');
  assert.equal(watcherSwift.includes('\r\n'), false, 'Watcher/main.swift must use pure LF');
  assert.equal(cdpSwift.startsWith('﻿'), false, 'CdpClient.swift must not contain UTF-8 BOM');
  assert.equal(watcherSwift.startsWith('﻿'), false, 'Watcher/main.swift must not contain UTF-8 BOM');
  assert.ok(
    Buffer.byteLength(cdpSwift, 'utf8') <= 121111,
    `CdpClient.swift exceeded 121111 byte budget: ${Buffer.byteLength(cdpSwift, 'utf8')}`
  );
  assert.ok(
    Buffer.byteLength(watcherSwift, 'utf8') <= 73129,
    `Watcher/main.swift exceeded 73129 byte budget: ${Buffer.byteLength(watcherSwift, 'utf8')}`
  );
});
