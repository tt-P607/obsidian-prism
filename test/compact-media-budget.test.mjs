import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cdp = require('../cdp.js');
const { createConfigStore } = require('../src/config/store.cjs');
const { install, sync, uninstall } = require('../src/runtime/compact-media-budget.js');

const origin = 'http://127.0.0.1:30303';
const socketUrl = 'ws://127.0.0.1:30303/connect-websocket';
const procedure = '/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage';

function browser(href = origin) {
  const sent = [];
  class WebSocket {
    constructor(url = socketUrl) { this.url = url; }
    send(data) { sent.push(data); }
  }
  const win = {
    URL,
    Uint8Array,
    DataView,
    WebSocket,
    TextEncoder,
    TextDecoder,
    Headers,
    location: { href },
    fetch: (...args) => sent.push(args),
  };
  win.top = win;
  return { win, sent };
}

function frame(payload, fields = {}) {
  return JSON.stringify({
    streamId: 'synthetic',
    procedure,
    type: 'start',
    stream: false,
    headers: { 'Content-Type': ['application/json'] },
    payload,
    ...fields,
  });
}

function grpc(payload) {
  const data = Buffer.from(JSON.stringify(payload));
  const body = Buffer.alloc(5 + data.length);
  body.writeUInt32BE(data.length, 1);
  data.copy(body, 5);
  return body;
}

const prompt = {
  cascadeId: 'synthetic',
  items: [{ text: 'Follow up' }],
  media: [{ inlineData: 'YWJj', mimeType: 'image/png' }],
  cascadeConfig: { checkpointConfig: { contextWindow: 1024, maxUserRequestMediaTokens: 600 } },
};
const compact = { ...prompt, items: [{ item: { slashCommand: { info: { name: 'compact' } } } }] };

test('compact media budget is decoupled from CONFIG_SCHEMA, packaged in SYNC_ROOT_FILES, and preserved by config store', () => {
  assert.equal(Object.hasOwn(cdp.CONFIG_SCHEMA, 'compactMediaBudget'), false);
  assert.ok(!cdp.RUNTIME_PARTS.includes('src/runtime/compact-media-budget.js'));
  assert.ok(cdp.SYNC_ROOT_FILES.includes('src/runtime/compact-media-budget.js'));
  assert.ok(cdp.SYNC_ROOT_FILES.includes('src/compiler/compact-media-hook.cjs'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-cm-store-'));
  try {
    const cfgFile = path.join(tmpDir, 'config.json');
    const store = createConfigStore({ rootDir: tmpDir, configFile: cfgFile });
    store.writeConfig({ ...cdp.DEFAULT_CONFIG, compactMediaBudget: true, language: 'zh-CN' });
    const loaded = store.readConfig();
    assert.equal(loaded.compactMediaBudget, true);
    store.writeConfig({ ...loaded, pollIntervalMs: 3000 });
    assert.equal(store.readConfig().compactMediaBudget, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('WebSocket changes only the same-origin unary conversation request', () => {
  const { win, sent } = browser();
  const socket = new win.WebSocket();
  const original = win.WebSocket.prototype.send;
  const unmodified = frame(prompt);
  socket.send(unmodified);
  const disable = install(win);
  socket.send(unmodified);
  assert.equal(sent.shift(), unmodified);
  const updated = JSON.parse(sent.shift());
  assert.deepEqual(updated, {
    ...JSON.parse(unmodified),
    payload: { ...prompt, cascadeConfig: { checkpointConfig: { contextWindow: 1024, maxUserRequestMediaTokens: 1 } } },
  });

  const untouched = [
    frame(compact),
    frame(prompt, { procedure: '/service/Other' }),
    frame(prompt, { type: 'cancel' }),
    frame(prompt, { stream: true }),
    frame({ ...prompt, cascadeConfig: null }),
    frame({ ...prompt, cascadeConfig: { checkpointConfig: [] } }),
    `${unmodified.slice(0, -1)}!`,
  ];
  for (const data of untouched) socket.send(data);
  assert.deepEqual(sent.splice(0), untouched);

  new win.WebSocket('ws://127.0.0.1:30304/connect-websocket').send(unmodified);
  disable();
  assert.equal(win.WebSocket.prototype.send, original);
  socket.send(unmodified);
  assert.deepEqual(sent, [unmodified, unmodified]);
});

test('gRPC-Web reframes only one valid JSON data frame and preserves request options', () => {
  const { win, sent } = browser();
  const original = win.fetch;
  const disable = install(win);
  const headers = new Headers({ 'Content-Type': 'application/grpc-web+json', 'X-Grpc-Web': '1' });
  const body = grpc(prompt);
  const init = { method: 'POST', body, headers, signal: new AbortController().signal };
  win.fetch(new URL(procedure, origin), init);
  const [, updated] = sent.shift();
  assert.equal(updated.headers, headers);
  assert.equal(updated.signal, init.signal);
  assert.equal(updated.body[0], 0);
  assert.equal(new DataView(updated.body.buffer).getUint32(1), updated.body.length - 5);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(updated.body.subarray(5))), {
    ...prompt,
    cascadeConfig: { checkpointConfig: { contextWindow: 1024, maxUserRequestMediaTokens: 1 } },
  });

  const bad = { ...init, body: body.subarray(0, -1) };
  const compressed = { ...init, body: Uint8Array.from(body) };
  compressed.body[0] = 1;
  const compaction = { ...init, body: grpc(compact) };
  const otherType = { ...init, headers: new Headers({ 'Content-Type': 'application/grpc-web+proto' }) };
  for (const untouched of [bad, compressed, compaction, otherType]) win.fetch(procedure, untouched);
  win.fetch(`http://localhost:30303${procedure}`, init);
  assert.deepEqual(sent.splice(0).map((args) => args[1]), [bad, compressed, compaction, otherType, init]);

  disable();
  assert.equal(win.fetch, original);
  win.fetch(procedure, init);
  assert.equal(sent.pop()[1], init);
});

test('leaves remote and embedded pages alone and coexists with a later wrapper', () => {
  assert.equal(install(browser('https://antigravity.google').win), null);
  const embedded = browser().win;
  embedded.top = {};
  assert.equal(install(embedded), null);

  const { win, sent } = browser();
  const disable = install(win);
  const ours = win.WebSocket.prototype.send;
  const peer = function (data) { return ours.call(this, data); };
  win.WebSocket.prototype.send = peer;
  disable();
  const data = frame(prompt);
  new win.WebSocket().send(data);
  assert.equal(win.WebSocket.prototype.send, peer);
  assert.deepEqual(sent, [data]);
});

test('sync is idempotent and registers cleanup in __agCsCleanups', () => {
  const { win, sent } = browser();
  const prevCleanups = globalThis.__agCsCleanups;
  globalThis.__agCsCleanups = [];
  try {
    assert.equal(sync(true, win), true);
    const wrappedSend = win.WebSocket.prototype.send;
    assert.equal(sync(true, win), true);
    assert.equal(win.WebSocket.prototype.send, wrappedSend);
    new win.WebSocket().send(frame(prompt));
    assert.equal(JSON.parse(sent.pop()).payload.cascadeConfig.checkpointConfig.maxUserRequestMediaTokens, 1);

    assert.equal(globalThis.__agCsCleanups.length, 1);
    globalThis.__agCsCleanups.pop()();
    assert.equal(win.__agPrismCompactMediaBudgetCleanup, undefined);
    new win.WebSocket().send(frame(prompt));
    assert.equal(JSON.parse(sent.pop()).payload.cascadeConfig.checkpointConfig.maxUserRequestMediaTokens, 600);
  } finally {
    uninstall(win);
    if (prevCleanups === undefined) delete globalThis.__agCsCleanups;
    else globalThis.__agCsCleanups = prevCleanups;
  }
});

test('Ch1 inject, configRefresh, and teardown cleanly toggle compact media budget without schema coupling', () => {
  const disabledExpr = cdp.buildInjectExpression({ ...cdp.DEFAULT_CONFIG }, { noDiskCache: true });
  const enabledExpr = cdp.buildInjectExpression({ ...cdp.DEFAULT_CONFIG, compactMediaBudget: true }, { noDiskCache: true });
  assert.equal(disabledExpr.includes('__agPrismCompactMediaBudget'), false);
  assert.equal(enabledExpr.includes('__agPrismCompactMediaBudget'), true);

  const { win, sent } = browser();
  const ctx = {
    ...win,
    window: null,
    document: {
      documentElement: { getAttribute() { return null; }, setAttribute() {}, removeAttribute() {}, attributes: [], style: { removeProperty() {} }, classList: { remove() {} } },
      getElementById() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener() {},
    },
    __agPrism: {
      version: cdp.PLUGIN_VERSION,
      codeHash: cdp.resolveCurrentBundleCodeHash(),
      refreshConfig() { return true; },
      getState() { return { cfg: { compactMediaBudget: true } }; },
    },
    setTimeout() { return 1; },
    clearTimeout() {},
  };
  ctx.window = ctx;
  ctx.top = ctx;
  ctx.globalThis = ctx;

  // Boot only the compact-media prefix + refresh + teardown in isolated VM context
  const hookPrefix = enabledExpr.split('\n')[0];
  vm.runInNewContext(hookPrefix, ctx);
  assert.equal(Boolean(ctx.__agPrismCompactMediaBudget), true);
  assert.equal(typeof ctx.__agPrismCompactMediaBudgetCleanup, 'function');

  new ctx.WebSocket().send(frame(prompt));
  assert.equal(JSON.parse(sent.pop()).payload.cascadeConfig.checkpointConfig.maxUserRequestMediaTokens, 1);

  const offRefresh = cdp.buildConfigRefreshExpression({ compactMediaBudget: false });
  assert.ok(Buffer.byteLength(offRefresh, 'utf8') < 6144, 'configRefresh must stay within Law 4 6144B budget');
  vm.runInNewContext(offRefresh, ctx);
  assert.equal(ctx.__agPrismCompactMediaBudgetCleanup, undefined);

  new ctx.WebSocket().send(frame(prompt));
  assert.equal(JSON.parse(sent.pop()).payload.cascadeConfig.checkpointConfig.maxUserRequestMediaTokens, 600);

  const onRefresh = cdp.buildConfigRefreshExpression({ compactMediaBudget: true });
  assert.ok(Buffer.byteLength(onRefresh, 'utf8') < 6144, 'enabled configRefresh must stay within Law 4 6144B budget');
  vm.runInNewContext(onRefresh, ctx);
  new ctx.WebSocket().send(frame(prompt));
  assert.equal(JSON.parse(sent.pop()).payload.cascadeConfig.checkpointConfig.maxUserRequestMediaTokens, 1);

  vm.runInNewContext(cdp.REMOVE_EXPRESSION, ctx);
  assert.equal(ctx.__agPrismCompactMediaBudget, undefined);
  assert.equal(ctx.__agPrismCompactMediaBudgetCleanup, undefined);
  new ctx.WebSocket().send(frame(prompt));
  assert.equal(JSON.parse(sent.pop()).payload.cascadeConfig.checkpointConfig.maxUserRequestMediaTokens, 600);
});
