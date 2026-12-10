import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

import {
  resolveMediaOriginBaseDir,
  resolveMediaOriginRetentionDays,
  resolveExtensionForMedia,
  savePastedMediaBuffer,
  deleteManagedPastedMedia,
  pruneExpiredPastedMediaAsync,
  createPastedStagingStore,
} from '../src/daemon/media-origin-store.mjs';
import { createMediaOriginHandler } from '../src/daemon/media-origin-rpc.mjs';
import { MEDIA_ORIGIN_BINDING } from '../src/daemon/constants.mjs';

const require = createRequire(import.meta.url);
const cdp = require('../cdp.js');
const { install, sync, uninstall } = require('../src/runtime/original-media-paths.js');

const ORIGIN = 'https://127.0.0.1:56726';
const SOCKET_URL = 'wss://127.0.0.1:56726/connect-websocket';
const SEND = '/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage';
const SAVE = '/exa.language_server_pb.LanguageServerService/SaveMediaAsArtifact';
const DEL = '/exa.language_server_pb.LanguageServerService/DeleteMediaArtifact';

function makeBrowser(href = ORIGIN) {
  const sent = [];
  const winListeners = new Map();
  const docListeners = new Map();
  const add = (map, type, fn) => {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  };
  const rem = (map, type, fn) => map.get(type)?.delete(fn);
  const fire = (map, type, ev) => {
    for (const fn of [...(map.get(type) || [])]) fn(ev);
  };

  class WebSocket {
    constructor(url = SOCKET_URL) {
      this.url = url;
      this.readyState = 1;
      this._listeners = new Set();
    }
    addEventListener(type, fn) {
      if (type === 'message') this._listeners.add(fn);
    }
    emitMessage(payload) {
      const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
      for (const fn of [...this._listeners]) fn({ data });
    }
    send(data) {
      sent.push({ kind: 'ws', socket: this, data });
    }
  }

  const document = {
    documentElement: {
      getAttribute() { return null; },
      setAttribute() {},
      removeAttribute() {},
      attributes: [],
      style: { removeProperty() {} },
      classList: { remove() {} },
    },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { add(docListeners, type, fn); },
    removeEventListener(type, fn) { rem(docListeners, type, fn); },
    dispatch(type, ev) { fire(docListeners, type, ev); },
  };

  const win = {
    URL,
    Uint8Array,
    DataView,
    WebSocket,
    TextEncoder,
    TextDecoder,
    Headers,
    Promise,
    WeakSet,
    setTimeout,
    clearTimeout,
    btoa: (bin) => Buffer.from(bin, 'binary').toString('base64'),
    location: { href },
    document,
    electronNative: {
      getPathForFile(file) {
        return file._nativePath || '';
      },
    },
    addEventListener(type, fn) { add(winListeners, type, fn); },
    removeEventListener(type, fn) { rem(winListeners, type, fn); },
    dispatch(type, ev) { fire(winListeners, type, ev); },
    fetch: (input, init) => {
      sent.push({ kind: 'fetch', input, init });
      return Promise.resolve({
        clone() {
          return { async arrayBuffer() { return new Uint8Array(0).buffer; } };
        },
      });
    },
  };
  win.top = win;
  win.window = win;
  win.globalThis = win;
  return { win, document, sent };
}

function makeRpcFrame(procedure, payload, streamId = 's1') {
  return JSON.stringify({
    streamId,
    procedure,
    type: 'start',
    stream: false,
    headers: { 'Content-Type': ['application/json'] },
    payload,
  });
}

function makeGrpcBody(payload) {
  const data = Buffer.from(JSON.stringify(payload));
  const body = Buffer.alloc(5 + data.length);
  body.writeUInt32BE(data.length, 1);
  data.copy(body, 5);
  return body;
}

test('store resolves config defaults, writes date-bucketed files, enforces delete guard & prunes after retentionDays', async () => {
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-mo-store-')));
  try {
    assert.equal(resolveMediaOriginRetentionDays(null), 7);
    assert.equal(resolveMediaOriginRetentionDays({ originalMediaRetentionDays: 14 }), 14);
    assert.equal(resolveMediaOriginRetentionDays({ originalMediaRetentionDays: -2 }), 7);
    assert.equal(resolveMediaOriginBaseDir({ originalMediaDir: tmpDir }), path.resolve(tmpDir));
    assert.equal(resolveExtensionForMedia('image/jpeg; charset=utf-8', 'foo'), 'jpg');
    assert.equal(resolveExtensionForMedia('', 'clip.WEBP'), 'webp');

    let nowMs = new Date('2026-12-01T10:00:00Z').getTime();
    const oldSave = await savePastedMediaBuffer({
      baseDir: tmpDir,
      buffer: Buffer.from('old-png-bytes'),
      mimeType: 'image/png',
      fileName: 'image.png',
      now: () => nowMs,
    });
    assert.equal(oldSave.ok, true);
    assert.ok(fs.existsSync(oldSave.path));

    // Refuses deleting unmanaged names or paths outside baseDir
    const outsider = path.join(path.dirname(tmpDir), 'outside.png');
    fs.writeFileSync(outsider, 'keep');
    try {
      const badName = await deleteManagedPastedMedia({ baseDir: tmpDir, filePath: path.join(tmpDir, 'custom.png') });
      assert.equal(badName.ok, false);
      const badEsc = await deleteManagedPastedMedia({ baseDir: tmpDir, filePath: outsider });
      assert.equal(badEsc.ok, false);
      assert.equal(fs.existsSync(outsider), true);
    } finally {
      fs.rmSync(outsider, { force: true });
    }

    // Fresh file saved 8 days later should survive 7-day prune while old file is removed
    const oldTime = new Date(nowMs);
    fs.utimesSync(oldSave.path, oldTime, oldTime);
    nowMs = new Date('2026-12-09T12:00:00Z').getTime();
    const freshSave = await savePastedMediaBuffer({
      baseDir: tmpDir,
      buffer: Buffer.from('fresh-png-bytes'),
      mimeType: 'image/png',
      fileName: 'image.png',
      now: () => nowMs,
    });
    assert.equal(freshSave.ok, true);

    const pruneRes = await pruneExpiredPastedMediaAsync({
      baseDir: tmpDir,
      retentionDays: 7,
      now: () => nowMs,
    });
    assert.equal(pruneRes.ok, true);
    assert.equal(pruneRes.deleted, 1);
    assert.equal(fs.existsSync(oldSave.path), false);
    assert.equal(fs.existsSync(freshSave.path), true);

    const delFresh = await deleteManagedPastedMedia({ baseDir: tmpDir, filePath: freshSave.path });
    assert.equal(delFresh.ok, true);
    assert.equal(delFresh.deleted, true);
    assert.equal(fs.existsSync(freshSave.path), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('staging store and daemon RPC handler save chunked paste bytes and enforce opt-in config', async () => {
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prism-mo-rpc-')));
  try {
    const staging = createPastedStagingStore();
    const handler = createMediaOriginHandler({ staging });
    let cfg = { originalMediaPaths: false, originalMediaDir: tmpDir, originalMediaRetentionDays: 7 };
    const evals = [];
    const entry = {
      mainFrameId: 'F1',
      hasFrameTree: true,
      sidebarDocument: 1,
      sidebarHostVerified: true,
      sidebarHostContextId: 5,
      contextFrames: new Map([[5, { frameId: 'F1', isDefault: true, type: 'default', docGen: 1 }]]),
      session: { closed: false },
    };
    const rpc = { getCdp: () => ({ readConfig: () => cfg }) };
    const helpers = {
      isTrustedHostContext: () => true,
      sendFireAndForgetEval: async (_s, expr) => { evals.push(expr); },
    };

    // Disabled config rejects immediately
    const offRes = await handler(rpc, entry, JSON.stringify({ id: 1, action: 'save-pasted', payload: {} }), 5, helpers);
    assert.equal(offRes.ok, false);
    assert.equal(offRes.error, 'original_media_paths_disabled');

    cfg = { originalMediaPaths: true, originalMediaDir: tmpDir, originalMediaRetentionDays: 7 };
    const raw = Buffer.from('RAW_HI_RES_PNG_PAYLOAD_DATA');
    const p1 = raw.subarray(0, 12);
    const p2 = raw.subarray(12);
    assert.equal((await handler(rpc, entry, JSON.stringify({ id: 2, action: 'stage-begin', payload: { uploadId: 'u_test_1', mimeType: 'image/png', fileName: 'shot.png', expectedBytes: raw.length } }), 5, helpers)).ok, true);
    assert.equal((await handler(rpc, entry, JSON.stringify({ id: 3, action: 'stage-chunk', payload: { uploadId: 'u_test_1', seq: 0, bytesBase64: p1.toString('base64') } }), 5, helpers)).ok, true);
    assert.equal((await handler(rpc, entry, JSON.stringify({ id: 4, action: 'stage-chunk', payload: { uploadId: 'u_test_1', seq: 1, bytesBase64: p2.toString('base64') } }), 5, helpers)).ok, true);
    const commitRes = await handler(rpc, entry, JSON.stringify({ id: 5, action: 'stage-commit', payload: { uploadId: 'u_test_1' } }), 5, helpers);
    assert.equal(commitRes.ok, true);
    assert.deepEqual(fs.readFileSync(commitRes.path), raw);
    assert.ok(evals.some((e) => e.includes('window.__agPrismMediaOriginResolve?.(5,')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runtime maps duplicate dropped names via SaveMediaAsArtifact uri and persists raw Ctrl+V screenshots', async () => {
  const { win, document, sent } = makeBrowser();
  const rpcCalls = [];
  win[MEDIA_ORIGIN_BINDING] = (rawJson) => {
    const req = JSON.parse(rawJson);
    rpcCalls.push(req);
    setTimeout(() => {
      if (req.action === 'save-pasted') {
        win.__agPrismMediaOriginResolve(req.id, { ok: true, path: 'E:\\DevCache\\antigravity-pasted-media\\2026-12-09\\paste-1-abcd1234.png' });
      } else if (req.action === 'delete-pasted') {
        win.__agPrismMediaOriginResolve(req.id, { ok: true, deleted: true });
      }
    }, 5);
  };

  const disable = install(win);
  const ws = new win.WebSocket();

  // Drop two files sharing identical basename from different directories
  win.dispatch('drop', {
    dataTransfer: {
      files: [
        { name: 'cover.png', type: 'image/png', size: 100, _nativePath: 'D:\\A\\cover.png' },
        { name: 'cover.png', type: 'image/png', size: 200, _nativePath: 'D:\\B\\cover.png' },
      ],
    },
  });
  ws.send(makeRpcFrame(SAVE, { media: { mimeType: 'image/png', description: 'cover.png' } }, 'sav1'));
  ws.send(makeRpcFrame(SAVE, { media: { mimeType: 'image/png', description: 'cover.png' } }, 'sav2'));
  ws.emitMessage({ streamId: 'sav1', type: 'data', payload: { uri: '.user_uploaded/media_1.jpg' } });
  ws.emitMessage({ streamId: 'sav2', type: 'data', payload: { uri: '.user_uploaded/media_2.jpg' } });

  // Cancel the first attachment before sending
  ws.send(makeRpcFrame(DEL, { uri: '.user_uploaded/media_1.jpg' }, 'del1'));

  // Ctrl+V uncompressed screenshot without disk path + immediate Enter before save finishes
  const rawShotBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  document.dispatch('paste', {
    clipboardData: {
      files: [{
        name: 'image.png',
        type: 'image/png',
        size: rawShotBytes.length,
        async arrayBuffer() { return rawShotBytes.buffer; },
      }],
    },
  });
  ws.send(makeRpcFrame(SAVE, { media: { mimeType: 'image/png', description: 'image.png' } }, 'sav3'));
  ws.emitMessage({ streamId: 'sav3', type: 'data', payload: { uri: '.user_uploaded/media_3.jpg' } });

  // Send message immediately with empty items
  ws.send(makeRpcFrame(SEND, {
    cascadeId: 'c1',
    items: [],
    media: [
      { uri: '.user_uploaded/media_2.jpg', description: 'cover.png', mimeType: 'image/jpeg' },
      { uri: '.user_uploaded/media_3.jpg', description: 'image.png', mimeType: 'image/jpeg' },
    ],
  }, 'send1'));

  await new Promise((r) => setTimeout(r, 40));
  const sendFrame = sent.filter((x) => x.kind === 'ws').map((x) => JSON.parse(x.data)).find((f) => f.procedure === SEND);
  assert.ok(sendFrame, 'SendUserCascadeMessage must be sent after awaited Ctrl+V persist');
  assert.equal(sendFrame.payload.items.length, 1);
  assert.equal(
    sendFrame.payload.items[0].text,
    '[附件原路径]\n- cover.png -> D:\\B\\cover.png\n- image.png -> E:\\DevCache\\antigravity-pasted-media\\2026-12-09\\paste-1-abcd1234.png'
  );
  assert.equal(rpcCalls.filter((c) => c.action === 'save-pasted').length, 1);

  // Cancel un-sent pasted screenshot triggers delete-pasted cleanup
  document.dispatch('paste', {
    clipboardData: {
      files: [{
        name: 'image.png',
        type: 'image/png',
        size: rawShotBytes.length,
        async arrayBuffer() { return rawShotBytes.buffer; },
      }],
    },
  });
  ws.send(makeRpcFrame(SAVE, { media: { mimeType: 'image/png', description: 'image.png' } }, 'sav4'));
  ws.emitMessage({ streamId: 'sav4', type: 'data', payload: { uri: '.user_uploaded/media_4.jpg' } });
  await new Promise((r) => setTimeout(r, 25));
  ws.send(makeRpcFrame(DEL, { uri: '.user_uploaded/media_4.jpg' }, 'del2'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(rpcCalls.some((c) => c.action === 'delete-pasted'), true);

  // gRPC-Web fetch fallback preserves request and leaves /compact alone
  const grpcSend = makeGrpcBody({
    cascadeId: 'c1',
    items: [{ text: 'look' }],
    media: [{ uri: 'C:\\docs\\spec.pdf', description: 'spec.pdf', mimeType: 'application/pdf' }],
  });
  win.fetch(new URL(SEND, ORIGIN), {
    method: 'POST',
    body: grpcSend,
    headers: new Headers({ 'content-type': 'application/grpc-web+json' }),
  });
  const fetchCall = sent.filter((x) => x.kind === 'fetch').pop();
  const decoded = JSON.parse(new TextDecoder().decode(fetchCall.init.body.subarray(5)));
  assert.equal(decoded.items[1].text, '\n\n[附件原路径]\n- spec.pdf -> C:\\docs\\spec.pdf');

  disable();
});

test('Ch1 inject, configRefresh budget, SYNC_ROOT_FILES, and teardown integrate cleanly without schema coupling', () => {
  assert.equal(Object.hasOwn(cdp.CONFIG_SCHEMA, 'originalMediaPaths'), false);
  assert.ok(cdp.SYNC_ROOT_FILES.includes('src/runtime/original-media-paths.js'));
  assert.ok(cdp.SYNC_ROOT_FILES.includes('src/compiler/original-media-hook.cjs'));
  assert.ok(cdp.SYNC_ROOT_FILES.includes('src/daemon/media-origin-store.mjs'));
  assert.ok(cdp.SYNC_ROOT_FILES.includes('src/daemon/media-origin-rpc.mjs'));

  const disabledExpr = cdp.buildInjectExpression({ ...cdp.DEFAULT_CONFIG }, { noDiskCache: true });
  const enabledExpr = cdp.buildInjectExpression({ ...cdp.DEFAULT_CONFIG, originalMediaPaths: true }, { noDiskCache: true });
  assert.equal(disabledExpr.includes('__agPrismOriginalMediaPaths'), false);
  assert.equal(enabledExpr.includes('__agPrismOriginalMediaPaths'), true);

  const { win, sent } = makeBrowser();
  const ctx = {
    ...win,
    __agPrism: {
      version: cdp.PLUGIN_VERSION,
      codeHash: cdp.resolveCurrentBundleCodeHash(),
      refreshConfig() { return true; },
      getState() { return { cfg: { originalMediaPaths: true } }; },
    },
  };
  ctx.window = ctx;
  ctx.top = ctx;
  ctx.globalThis = ctx;

  // Verify the complete combined inject bundle compiles and keeps hooks alive even when ui-runtime drains __agCsCleanups on cold boot
  const coldRoot = {
    getAttribute() { return null; },
    hasAttribute() { return false; },
    setAttribute() {},
    removeAttribute() {},
    attributes: [],
    style: { removeProperty() {}, setProperty() {} },
    classList: { contains() { return false; }, add() {}, remove() {} },
  };
  const coldEl = () => ({
    ...coldRoot,
    style: { removeProperty() {}, setProperty() {}, textContent: '' },
    appendChild() {},
    remove() {},
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  });
  const coldCtx = {
    ...win,
    setInterval() { return 1; },
    clearInterval() {},
    performance: { now: () => 0 },
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    CSS: undefined,
    localStorage: undefined,
    navigator: { userAgent: 'Mozilla/5.0', language: 'zh-CN', languages: ['zh-CN'] },
    location: { href: ORIGIN, origin: ORIGIN, protocol: 'https:', hostname: '127.0.0.1' },
    document: {
      readyState: 'complete',
      title: 'Antigravity',
      documentElement: coldRoot,
      head: coldEl(),
      body: { ...coldEl(), classList: { contains(c) { return c === 'agy-shell'; }, remove() {} } },
      getElementById() { return null; },
      querySelector(sel) { return sel.includes('.agy-shell') ? {} : null; },
      querySelectorAll() { return []; },
      createElement: coldEl,
      addEventListener() {},
      removeEventListener() {},
    },
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  coldCtx.window = coldCtx;
  coldCtx.top = coldCtx;
  coldCtx.globalThis = coldCtx;
  const bothExpr = cdp.buildInjectExpression(
    { ...cdp.DEFAULT_CONFIG, compactMediaBudget: true, originalMediaPaths: true },
    { noDiskCache: true }
  );
  const coldRes = vm.runInNewContext(bothExpr, coldCtx);
  assert.equal(coldRes.status, 'ok', `Cold boot Ch1 inject failed: ${coldRes?.status}`);
  assert.equal(typeof coldCtx.__agPrismCompactMediaBudgetCleanup, 'function', 'compactMediaBudget hook must survive ui-runtime cold boot');
  assert.equal(typeof coldCtx.__agPrismOriginalMediaPathsCleanup, 'function', 'originalMediaPaths hook must survive ui-runtime cold boot');
  new coldCtx.WebSocket().send(makeRpcFrame(SEND, {
    items: [{ text: 'cold' }],
    media: [{ uri: 'C:\\cold\\a.png', description: 'a.png' }],
    cascadeConfig: { checkpointConfig: { maxUserRequestMediaTokens: 500 } },
  }));
  const coldPayload = JSON.parse(sent.pop().data).payload;
  assert.equal(coldPayload.cascadeConfig.checkpointConfig.maxUserRequestMediaTokens, 1);
  assert.ok(coldPayload.items.some((it) => typeof it?.text === 'string' && it.text.includes('C:\\cold\\a.png')));
  vm.runInNewContext(cdp.REMOVE_EXPRESSION, coldCtx);
  assert.equal(coldCtx.__agPrismOriginalMediaPathsCleanup, undefined);

  // Boot the original-media prefix injected into Ch1, then test configRefresh & teardown
  const { buildOriginalMediaInjectSource } = require('../src/compiler/original-media-hook.cjs');
  const prefix = buildOriginalMediaInjectSource(path.resolve(import.meta.dirname, '..'), { originalMediaPaths: true });
  vm.runInNewContext(prefix, ctx);
  assert.equal(Boolean(ctx.__agPrismOriginalMediaPaths), true);
  assert.equal(typeof ctx.__agPrismOriginalMediaPathsCleanup, 'function');

  const offRefresh = cdp.buildConfigRefreshExpression({ originalMediaPaths: false });
  assert.ok(Buffer.byteLength(offRefresh, 'utf8') < 6144, 'configRefresh must stay under 6144B Law 4 limit');
  vm.runInNewContext(offRefresh, ctx);
  assert.equal(ctx.__agPrismOriginalMediaPathsCleanup, undefined);

  const onRefresh = cdp.buildConfigRefreshExpression({ originalMediaPaths: true });
  assert.ok(Buffer.byteLength(onRefresh, 'utf8') < 6144, 'enabled configRefresh must stay under 6144B Law 4 limit');
  vm.runInNewContext(onRefresh, ctx);
  assert.equal(typeof ctx.__agPrismOriginalMediaPathsCleanup, 'function');

  vm.runInNewContext(cdp.REMOVE_EXPRESSION, ctx);
  assert.equal(ctx.__agPrismOriginalMediaPaths, undefined);
  assert.equal(ctx.__agPrismOriginalMediaPathsCleanup, undefined);
  new ctx.WebSocket().send(makeRpcFrame(SEND, { items: [], media: [{ uri: 'C:\\a.png' }] }));
  assert.equal(JSON.parse(sent.pop().data).payload.items.length, 0);
});
