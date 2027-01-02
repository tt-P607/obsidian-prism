import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const stateMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'telemetry-shared-state.js'));
const speedCardMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'telemetry-speed-card.js'));
const sqCidMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'side-question-cid.js'));
const inlineMod = require(path.join(ROOT, 'vendor', 'pulse-dashboard', 'inline-fallback.js'));
const compatMod = require(path.join(ROOT, 'src', 'compat', 'third-party-compat.cjs'));
const upstreamMod = require(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'));
const hostBridgeMod = require(path.join(ROOT, 'vendor', 'periodic-picker', 'host-bridge.js'));

function createMiniDom(opts = {}) {
  const mkEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const styleMap = new Map();
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      nodeType: 1,
      children: [],
      childNodes: [],
      parentElement: null,
      parentNode: null,
      isConnected: true,
      hidden: false,
      textContent: '',
      className: '',
      style: {
        setProperty(k, v) { styleMap.set(k, String(v)); },
        getPropertyValue(k) { return styleMap.get(k) || ''; },
        removeProperty(k) { styleMap.delete(k); },
      },
      get id() { return attrs.get('id') || ''; },
      set id(v) { v ? attrs.set('id', String(v)) : attrs.delete('id'); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        c.parentElement = this;
        c.parentNode = this;
        this.children.push(c);
        this.childNodes.push(c);
        return c;
      },
      insertBefore(c, ref) {
        c.parentElement = this;
        c.parentNode = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) {
          this.children.splice(idx, 0, c);
          this.childNodes.splice(idx, 0, c);
        } else {
          this.children.push(c);
          this.childNodes.push(c);
        }
        return c;
      },
      remove() {
        if (this.parentElement) {
          this.parentElement.children = this.parentElement.children.filter((x) => x !== this);
          this.parentElement.childNodes = this.parentElement.childNodes.filter((x) => x !== this);
          this.parentElement = null;
          this.parentNode = null;
        }
        this.isConnected = false;
      },
      addEventListener(t, f) {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(f);
      },
      removeEventListener(t, f) {
        if (listeners.has(t)) listeners.set(t, listeners.get(t).filter((x) => x !== f));
      },
      attachShadow() {
        const sr = mkEl('shadow-root');
        sr.host = this;
        this.shadowRoot = sr;
        return sr;
      },
      getBoundingClientRect() { return { left: 0, top: 0, right: 900, bottom: 32, width: 900, height: 32 }; },
      matches(sel) {
        return String(sel || '').split(',').some((raw) => {
          const s = raw.trim();
          if (!s) return false;
          if (s.startsWith('#')) return this.id === s.slice(1);
          if (s.startsWith('.')) return ` ${this.className} `.includes(` ${s.slice(1)} `);
          const m = s.match(/^([a-z0-9_-]*)\[([^\]=^$*]+)(?:(\^|\$|\*)?="([^"]*)")?\]$/i);
          if (m) {
            if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
            const val = this.getAttribute(m[2]);
            if (m[4] === undefined) return this.hasAttribute(m[2]);
            if (val === null) return false;
            if (m[3] === '^') return val.startsWith(m[4]);
            if (m[3] === '$') return val.endsWith(m[4]);
            if (m[3] === '*') return val.includes(m[4]);
            return val === m[4];
          }
          return this.tagName === s.toUpperCase();
        });
      },
      closest(sel) {
        let cur = this;
        while (cur && cur.nodeType === 1) {
          if (cur.matches(sel)) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      getElementById(id) { return this.querySelectorAll('*').find((x) => x.id === id) || null; },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (sel === '*' || ch.matches?.(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      contains(n) { return n === this || this.children.some((c) => c === n || c.contains?.(n)); },
    };
    return el;
  };

  const documentElement = mkEl('html');
  const head = mkEl('head');
  const body = mkEl('body');
  documentElement.appendChild(head);
  documentElement.appendChild(body);
  const winListeners = new Map();
  const doc = {
    hidden: false,
    title: opts.title || 'Antigravity',
    documentElement,
    head,
    body,
    createElement: mkEl,
    createTextNode: (t) => ({ nodeType: 3, nodeValue: String(t || '') }),
    querySelector: (s) => documentElement.querySelector(s),
    querySelectorAll: (s) => documentElement.querySelectorAll(s),
    getElementById: (id) => documentElement.getElementById(id),
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    document: doc,
    location: { href: opts.href || 'https://local/workspace', pathname: opts.pathname || '/workspace', search: opts.search || '', hash: '' },
    history: { pushState() {}, replaceState() {} },
    navigator: { language: 'en-US', languages: ['en-US'] },
    requestAnimationFrame: (cb) => { cb(); return 1; },
    cancelAnimationFrame() {},
    addEventListener(t, f) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(f);
    },
    removeEventListener(t, f) {
      if (winListeners.has(t)) winListeners.set(t, winListeners.get(t).filter((x) => x !== f));
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
    },
  };
  doc.defaultView = win;
  return { win, doc, body, head, documentElement, mkEl };
}

function mountComposerFooter(env, parent, cid = null) {
  const box = env.mkEl('div');
  box.setAttribute('data-testid', 'agent-input-box');
  const footer = env.mkEl('div');
  footer.className = 'agy-composer-footer';
  const sendBtn = env.mkEl('button');
  sendBtn.setAttribute('data-testid', 'input-send-button');
  footer.appendChild(sendBtn);
  box.appendChild(footer);
  if (cid) parent.setAttribute('data-cascade-id', cid);
  parent.appendChild(box);
  return { box, footer };
}

test('PD-1.1: unified telemetry scope SSOT classifies main/side/subagent/swarm/remote and invalidates CID across scope flips', () => {
  const MAIN_CID = '11111111-2222-4333-8444-555555555555';
  const env = createMiniDom({ href: `https://local/c/${MAIN_CID}`, pathname: `/c/${MAIN_CID}` });

  const mainConv = env.mkEl('div');
  mainConv.setAttribute('data-testid', 'conversation-view');
  const { footer: mainFooter } = mountComposerFooter(env, mainConv, MAIN_CID);
  env.body.appendChild(mainConv);

  const sqPanel = env.mkEl('div');
  sqPanel.setAttribute('data-testid', 'side-question-panel');
  const { footer: sqFooter } = mountComposerFooter(env, sqPanel);
  env.body.appendChild(sqPanel);

  const subPanel = env.mkEl('div');
  subPanel.setAttribute('data-testid', 'subagent-panel');
  const { footer: subFooter } = mountComposerFooter(env, subPanel);
  env.body.appendChild(subPanel);

  const swarmPanel = env.mkEl('div');
  swarmPanel.setAttribute('data-testid', 'swarm-worker-1');
  const { footer: swarmFooter } = mountComposerFooter(env, swarmPanel);
  env.body.appendChild(swarmPanel);

  const sMain = stateMod.classifyTelemetryScope(mainFooter, env.win, env.doc, sqCidMod, null, null);
  assert.equal(sMain.kind, 'main');
  assert.equal(sMain.isIsolated, false);
  assert.equal(sMain.isRemote, false);
  assert.equal(stateMod.canInheritMainSnapshot(sMain, false), true);
  assert.equal(stateMod.canInheritMainSnapshot(sMain, true), false);

  const sSide = stateMod.classifyTelemetryScope(sqFooter, env.win, env.doc, sqCidMod, null, null);
  assert.equal(sSide.kind, 'side');
  assert.equal(sSide.isIsolated, true);
  assert.equal(stateMod.canInheritMainSnapshot(sSide, false), false);

  const sSub = stateMod.classifyTelemetryScope(subFooter, env.win, env.doc, sqCidMod, null, null);
  assert.equal(sSub.kind, 'subagent');
  assert.equal(sSub.isIsolated, true);
  assert.equal(sSub.container, subPanel);
  assert.equal(stateMod.canInheritMainSnapshot(sSub, false), false);

  const sSwarm = stateMod.classifyTelemetryScope(swarmFooter, env.win, env.doc, sqCidMod, null, null);
  assert.equal(sSwarm.kind, 'swarm');
  assert.equal(sSwarm.isIsolated, true);
  assert.equal(sSwarm.container, swarmPanel);
  assert.equal(stateMod.canInheritMainSnapshot(sSwarm, false), false);

  // Explicit remote scope flips main -> remote and invalidates cached mainCidByHost when DOM CID clears
  env.documentElement.setAttribute('data-ag-prism-scope', 'local');
  const rLocal = stateMod.resolveTelemetryScope(mainFooter, env.win, env.doc, null, false, sqCidMod, null, false, null, null);
  assert.equal(rLocal.kind, 'main');
  assert.equal(rLocal.cid, MAIN_CID);

  env.documentElement.setAttribute('data-ag-prism-scope', 'ssh:prod-box');
  mainConv.removeAttribute('data-cascade-id');
  env.win.location.pathname = '/remote/prod-box';
  env.win.location.href = 'https://local/remote/prod-box';
  const rRemote = stateMod.resolveTelemetryScope(mainFooter, env.win, env.doc, null, false, sqCidMod, MAIN_CID, true, null, null);
  assert.equal(rRemote.kind, 'remote');
  assert.equal(rRemote.isRemote, true);
  assert.equal(rRemote.scopeKey, 'ssh:prod-box');
  assert.equal(rRemote.cid, null, 'Flipping local -> ssh:prod-box must NOT keep stale local mainCidByHost');
});

test('PD-1.2: cid=null never borrows parent/foreign speed and remote scopeKey rejects cross-host snapshot contamination', async () => {
  const MAIN_CID = 'aaaaaaaa-1111-4222-8333-444444444444';
  const quotaGroups = [
    {
      id: 'gemini',
      name: 'Gemini',
      windows: { '5h': { available: true, remaining: 0.88, resetAt: new Date(Date.now() + 3600_000).toISOString() } },
    },
  ];
  const localMainSnap = {
    connection: 'live',
    quotaContext: 'acct:1',
    scopeKey: 'local',
    groups: quotaGroups,
    speed: {
      conversationId: MAIN_CID,
      model: 'Gemini 4 Neon',
      tps: 245.5,
      context: { model: 'Gemini 4 Neon', usedTokens: 420000, maxTokens: 1000000, usedFraction: 0.42, sampledAt: new Date().toISOString() },
    },
  };

  // 1) Unit isolation checks
  assert.equal(stateMod.isCompatibleScopeKey('', 'ssh:box-a'), true, 'Cold-boot unspecified scope accepts first remote snapshot');
  assert.equal(stateMod.isCompatibleScopeKey('local', 'ssh:box-a'), false, 'Explicit local scope rejects remote snapshot');
  assert.equal(stateMod.isCompatibleScopeKey('ssh:box-a', 'ssh:box-b'), false, 'Distinct remote hosts must not share scope');
  assert.equal(stateMod.isCompatibleScopeKey('ssh:box-a', 'ssh:box-a'), true);

  assert.equal(
    stateMod.isValidScopedSnap(null, { cid: null, kind: 'subagent', isIsolated: true, scopeKey: 'local' }, { connection: 'live', speed: { tps: 50 } }, null),
    false,
    'Isolated subagent with cid=null must reject speed payload'
  );
  assert.equal(
    stateMod.isValidScopedSnap(null, { cid: MAIN_CID, kind: 'remote', isIsolated: false, scopeKey: 'ssh:box-a' }, localMainSnap, null),
    false,
    'Remote ssh:box-a scope must reject local speed snapshot'
  );

  // mergeCarrySnap blocks cross-scope speed & conversations carry even when cid=null and quotaContext matches
  const prevLocalNull = {
    connection: 'live',
    quotaContext: 'acct:1',
    scopeKey: 'local',
    groups: quotaGroups,
    conversations: [{ id: MAIN_CID }],
    speed: { tps: 180.2, context: { usedTokens: 50000 } },
  };
  const mergedCrossScope = speedCardMod.mergeCarrySnap(
    { connection: 'live', quotaContext: 'acct:1', scopeKey: 'ssh:box-a', groups: quotaGroups, speed: null },
    prevLocalNull,
    'acct:1',
    { q: null },
    null
  );
  assert.equal(mergedCrossScope.speed, null, 'mergeCarrySnap must block speed carry across local -> ssh:box-a');
  assert.equal(mergedCrossScope.conversations, undefined, 'mergeCarrySnap must block conversations carry across scopes');

  // resolveScopedFallbackSnap strips foreign MAIN_CID speed when cid=null while keeping quota groups
  const fbNull = stateMod.resolveScopedFallbackSnap(
    { kind: 'main', isSide: false, isIsolated: false, isRemote: false, scopeKey: 'local' },
    null,
    { snapByCid: new Map(), mainSnap: localMainSnap, multiMain: false }
  );
  assert.equal(fbNull?.speed, null, 'cid=null fallback must strip MAIN_CID speed');
  assert.equal(fbNull?.groups?.length, 1, 'cid=null fallback keeps quota groups');
  assert.equal(
    stateMod.resolveScopedFallbackSnap(
      { kind: 'swarm', isSide: true, isIsolated: true, isRemote: false, scopeKey: 'local' },
      null,
      { snapByCid: new Map(), mainSnap: localMainSnap, multiMain: false }
    ),
    null,
    'Isolated swarm with cid=null must NEVER inherit mainSnap'
  );

  // 2) End-to-end controller: same-route remount to cid=null + concurrent swarm/subagent + scope flip
  const env = createMiniDom({ href: 'https://local/workspace', pathname: '/workspace' });
  env.documentElement.setAttribute('data-ag-prism-scope', 'local');
  const mainConv = env.mkEl('div');
  mainConv.setAttribute('data-testid', 'conversation-view');
  mountComposerFooter(env, mainConv, MAIN_CID);
  env.body.appendChild(mainConv);

  let nextReply = localMainSnap;
  env.win.__agPrismMetricsCall = (raw) => {
    const req = JSON.parse(raw);
    const reply = typeof nextReply === 'function' ? nextReply(req.input) : nextReply;
    if (reply) queueMicrotask(() => env.win.__agPrismMetricsResolve?.(req.id, reply));
  };

  const ctl = inlineMod.createTelemetryController({ window: env.win, document: env.doc });
  try {
    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'compact', language: 'en' });
    await new Promise((r) => setTimeout(r, 25));
    const mainBar = ctl.getPrimaryBar();
    assert.equal(ctl.getSnapshotForBar(mainBar)?.speed?.conversationId, MAIN_CID);

    // Mount a swarm-panel bar without CID alongside main: must stay null, never borrow MAIN_CID
    const swarmEl = env.mkEl('div');
    swarmEl.setAttribute('data-testid', 'swarm-panel');
    const { footer: swarmFooter } = mountComposerFooter(env, swarmEl);
    env.body.appendChild(swarmEl);
    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'compact', language: 'en' });
    const swarmBar = ctl.getBarForView(swarmFooter);
    assert.ok(swarmBar, 'swarm-panel bar mounts');
    assert.equal(ctl.getSnapshotForBar(swarmBar), null, 'Unresolved swarm-panel bar must NEVER borrow MAIN_CID snapshot');

    // Remove swarm, remount main composer on the SAME route with cid=null (no data-cascade-id)
    swarmEl.remove();
    mainConv.remove();
    const unresConv = env.mkEl('div');
    unresConv.setAttribute('data-testid', 'conversation-view');
    const { footer: unresFooter } = mountComposerFooter(env, unresConv, null);
    env.body.appendChild(unresConv);
    nextReply = null; // keep RPC pending so getSnapshotForBar exercises fallback resolution
    ctl.sync({ telemetryModule: 'on', telemetryQuotaMode: 'compact', language: 'en' });
    const unresBar = ctl.getBarForView(unresFooter);
    const unresSnap = ctl.getSnapshotForBar(unresBar);
    assert.equal(unresSnap?.speed ?? null, null, 'Same-route cid=null main bar must NEVER borrow MAIN_CID speed');
    assert.equal(unresSnap?.groups?.length, 1, 'Quota groups remain available on cid=null main bar');

    // Flip scope to ssh:box-a and attempt to inject a stray local speed reply -> must be rejected
    env.documentElement.setAttribute('data-ag-prism-scope', 'ssh:box-a');
    nextReply = { ...localMainSnap, scopeKey: 'local', speed: { tps: 999, context: { usedTokens: 9999 } } };
    await ctl.refresh({ immediate: true, force: true });
    assert.equal(ctl.getSnapshotForBar(unresBar)?.speed ?? null, null, 'Stray local speed reply must be rejected on ssh:box-a scope');

    // P1-1 (D3) regression: valid live ssh:box-a snapshot MUST replace prior local snapshot after scope flip (no permanent stale lock)
    nextReply = {
      connection: 'live',
      quotaContext: 'acct:1',
      scopeKey: 'ssh:box-a',
      groups: quotaGroups,
      speed: { model: 'Gemini 4 Neon', tps: 250.5, context: { model: 'Gemini 4 Neon', usedTokens: 25000, maxTokens: 1000000, usedFraction: 0.025, sampledAt: new Date().toISOString() } },
    };
    await ctl.refresh({ immediate: true, force: true });
    const sshSnap = ctl.getSnapshotForBar(unresBar);
    assert.equal(sshSnap?.scopeKey, 'ssh:box-a', 'Valid ssh:box-a snapshot must apply after local -> ssh:box-a flip');
    assert.equal(sshSnap?.speed?.tps, 250.5, 'Valid ssh:box-a speed must replace stale local state');
  } finally {
    ctl.destroy();
  }

  // P1-2 (D4) regression: remote SSH window detected via title/location (no data-ag-prism-scope attr) must NOT inherit stale lastSnap.scopeKey='local'
  {
    const sshEnv = createMiniDom({
      title: 'MyRepo [SSH: prod-box] - Antigravity',
      href: 'vscode-remote://ssh-remote+prod-box/workspace',
      pathname: '/workspace',
    });
    const sshConv = sshEnv.mkEl('div');
    sshConv.setAttribute('data-testid', 'conversation-view');
    const { footer: sshFooter } = mountComposerFooter(sshEnv, sshConv, null);
    sshEnv.body.appendChild(sshConv);

    const staleLocal = { connection: 'live', scopeKey: 'local', groups: [], speed: { tps: 120, context: { usedTokens: 12000 } } };
    const sc = stateMod.classifyTelemetryScope(sshFooter, sshEnv.win, sshEnv.doc, sqCidMod, null, staleLocal);
    assert.equal(sc.kind, 'remote');
    assert.equal(sc.isRemote, true);
    assert.notEqual(sc.scopeKey, 'local', 'Live SSH title/URL signal must take precedence over stale local lastSnap.scopeKey');
    assert.equal(
      stateMod.isValidScopedSnap(sshEnv.win, { ...sc, cid: null }, staleLocal, null),
      false,
      'SSH remote window must reject stale local snapshot'
    );
    assert.equal(
      stateMod.isValidScopedSnap(sshEnv.win, { ...sc, cid: null }, { connection: 'live', scopeKey: 'ssh:prod-box', groups: [], speed: { tps: 210 } }, null),
      true,
      'Generic remote:host scope must accept valid concrete ssh:* snapshot'
    );
  }
});

test('PD-1.3: inline-fallback EXT_WIN_GLOBALS & selector SSOT covers agy-telemetry & agy-quota-badge without false yield', () => {
  const fbSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'pulse-dashboard', 'inline-fallback.js'), 'utf8');
  for (const providerId of ['agy-telemetry', 'agy-quota-badge']) {
    const provider = compatMod.CTX_PROVIDERS.find((p) => p.id === providerId);
    assert.ok(provider, `third-party-compat.cjs must register ${providerId}`);
    for (const g of provider.globals) {
      assert.ok(fbSrc.includes(g), `inline-fallback.js EXT_WIN_GLOBALS must include ${g} from ${providerId}`);
    }
  }

  // 1) With 0 external bars/globals, mode=auto must NOT false-yield (proving dynamic EXT_EMPTY_SIG matches)
  const cleanEnv = createMiniDom({ href: 'https://local/workspace', pathname: '/workspace' });
  const conv = cleanEnv.mkEl('div');
  conv.setAttribute('data-testid', 'conversation-view');
  mountComposerFooter(cleanEnv, conv);
  cleanEnv.body.appendChild(conv);
  const cleanCtl = inlineMod.createTelemetryController({ window: cleanEnv.win, document: cleanEnv.doc });
  try {
    const st = cleanCtl.sync({ telemetryModule: 'auto', __fallbackDelayMs: 0 });
    assert.equal(st.hasExternal, false, 'Clean env must report hasExternal=false (no EXT_EMPTY_SIG length mismatch)');
    assert.equal(st.yieldedToExternal, false);
  } finally {
    cleanCtl.destroy();
  }

  // 2) Presence of __agy_telemetry_dispose or __agy_quota_badge_dispose or DOM selectors triggers clean auto yield
  for (const setup of [
    (e) => { e.win.__agy_telemetry_dispose = () => {}; },
    (e) => { e.win.__agy_quota_badge_dispose = () => {}; },
    (e) => { const n = e.mkEl('div'); n.setAttribute('data-agy-telemetry-bar', '1'); e.body.appendChild(n); },
    (e) => { const n = e.mkEl('div'); n.setAttribute('data-agy-quota-badge', '1'); e.body.appendChild(n); },
  ]) {
    const env = createMiniDom({ href: 'https://local/workspace', pathname: '/workspace' });
    const cv = env.mkEl('div');
    cv.setAttribute('data-testid', 'conversation-view');
    mountComposerFooter(env, cv);
    env.body.appendChild(cv);
    setup(env);
    const ctl = inlineMod.createTelemetryController({ window: env.win, document: env.doc });
    try {
      const st = ctl.sync({ telemetryModule: 'auto', __fallbackDelayMs: 0 });
      assert.equal(st.hasExternal, true, 'External agy-telemetry / agy-quota-badge provider must be detected');
      assert.equal(st.yieldedToExternal, true, 'mode=auto must yield to agy-telemetry / agy-quota-badge');
      assert.equal(st.mountedFallback, false);
    } finally {
      ctl.destroy();
    }
  }
});

test('PD-2: unified window.__agPrismEffortMemory single-writer merges concurrent Effort Slider + Periodic Picker edits losslessly with 0 IPC while open', () => {
  // Scenario A: with localStorage + open model-selector-panel & periodic-picker overlay
  {
    const env = createMiniDom();
    const store = new Map();
    env.win.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    };
    const batches = [];
    let cfgMap = { 'Existing Model': 'medium' };
    env.win.__agPrism = {
      getState: () => ({ cfg: { effortMemoryMap: { ...cfgMap } } }),
      saveSettingsBatch: (patch) => {
        batches.push(patch);
        if (patch?.effortMemoryMap) cfgMap = { ...patch.effortMemoryMap };
      },
    };

    // Open overlay so writes defer until close/flush
    env.documentElement.setAttribute('data-ag-pp-open', '1');
    const panel = env.mkEl('div');
    panel.setAttribute('data-testid', 'model-selector-panel');
    env.body.appendChild(panel);

    const slider = upstreamMod.installAntigravityObserver({
      document: env.doc,
      window: env.win,
      memoryOnly: true,
      rememberEffort: true,
    });

    // Both modules share the exact same singleton coordinator
    const coord = env.win.__agPrismEffortMemory;
    assert.ok(coord && coord.v === 1, 'upstream-client must install window.__agPrismEffortMemory v1');

    // Concurrent cross-module edits while overlays are open
    assert.equal(coord.record('Gemini 4 Neon', 'xhigh', false, env.doc, { rememberEffort: true }), true);
    assert.equal(coord.record('Gemini 4 Carbon', 'high', true, env.doc, { rememberEffort: true }), true);
    assert.equal(hostBridgeMod.writeSharedEffortMemory(env.win, env.doc, 'Claude 4.6 Opus', 'max', false), true);
    assert.equal(hostBridgeMod.writeSharedEffortMemory(env.win, env.doc, 'Gemini 4 Neon', 'ultra', false), true);

    assert.equal(env.win.__agPrismEffortMemory, coord, 'host-bridge must reuse the exact same coordinator singleton');
    assert.equal(batches.length, 0, '0 IPC / saveSettingsBatch writes while overlays remain open');

    // Close overlays and flush once -> single lossless merged write
    env.documentElement.removeAttribute('data-ag-pp-open');
    panel.remove();
    assert.equal(hostBridgeMod.flushPendingEffortMemory(env.win, env.doc), true);
    assert.equal(batches.length, 1, 'Exactly 1 merged saveSettingsBatch write on overlay close');
    assert.deepEqual(batches[0].effortMemoryMap, {
      'Existing Model': 'medium',
      'Gemini 4 Neon': 'ultra',
      'Claude 4.6 Opus': 'max',
      'orch:Gemini 4 Carbon': 'high',
    });

    // Idempotent second flush & slider.stop() emit 0 extra IPC
    assert.equal(hostBridgeMod.flushPendingEffortMemory(env.win, env.doc), false);
    slider.stop();
    assert.equal(batches.length, 1, 'No redundant IPC on stop() after flush');

    const mem = hostBridgeMod.readSharedEffortMemory(env.win, env.doc);
    assert.equal(mem.models['Gemini 4 Neon'], 'ultra');
    assert.equal(mem.models['Claude 4.6 Opus'], 'max');
    assert.equal(mem.orch['Gemini 4 Carbon'], 'high');
  }

  // Scenario B: localStorage throwing SecurityError still merges in memory and flushes once on pagehide
  {
    const env = createMiniDom();
    env.win.localStorage = {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('SecurityError'); },
    };
    const batches = [];
    env.win.__agPrism = {
      getState: () => ({ cfg: { effortMemoryMap: {} } }),
      saveSettingsBatch: (patch) => { batches.push(patch); },
    };

    env.documentElement.setAttribute('data-ag-pp-open', '1');
    assert.equal(hostBridgeMod.writeSharedEffortMemory(env.win, env.doc, 'Gemini 4 Helium', 'xhigh', false), true);
    assert.equal(env.win.__agPrismEffortMemory.record('Claude Sonnet 4.6', 'high', false, env.doc, {}), true);
    assert.equal(batches.length, 0, 'Deferred while picker open even without localStorage');

    env.win.dispatchEvent({ type: 'pagehide' });
    assert.equal(batches.length, 1, 'pagehide flushes merged in-memory edits once');
    assert.deepEqual(batches[0].effortMemoryMap, {
      'Gemini 4 Helium': 'xhigh',
      'Claude Sonnet 4.6': 'high',
    });
  }

  // Scenario C: SLIDER_CSS is decompressed into readable multi-line blocks (no >2000-char monolith)
  {
    const upSrc = fs.readFileSync(path.join(ROOT, 'vendor', 'effort-slider', 'upstream-client.js'), 'utf8');
    const m = upSrc.match(/var SLIDER_CSS =\s*([\s\S]*?");\r?\n/);
    assert.ok(m, 'SLIDER_CSS declaration must exist');
    const cssLines = m[1].split(/\r?\n/);
    assert.ok(cssLines.length >= 6, `SLIDER_CSS should be split across multiple readable lines (got ${cssLines.length})`);
    assert.ok(Math.max(...cssLines.map((l) => l.length)) < 2000, 'No single SLIDER_CSS line should be a multi-KB monolith');
  }
});

test('PD-2: either writer preserves the newest main effort when all 32 persisted slots are orchestration models', () => {
  const schema = require('../src/config/schema.cjs');
  for (const sliderFirst of [true, false]) {
    const env = createMiniDom();
    const prior = Object.fromEntries(Array.from({ length: 32 }, (_, i) => ['orch:Model ' + i, 'medium']));
    const writes = [];
    env.win.__agPrism = {
      getState: () => ({ cfg: { effortMemoryMap: prior } }),
      saveSettingsBatch: patch => { writes.push(patch.effortMemoryMap); },
    };
    const slider = sliderFirst && upstreamMod.installAntigravityObserver({
      document: env.doc, window: env.win, memoryOnly: true, rememberEffort: true,
    });
    try {
      hostBridgeMod.writeSharedEffortMemory(env.win, env.doc, 'New main', 'ultra', false);
      hostBridgeMod.writeSharedEffortMemory(env.win, env.doc, 'New orchestration', 'high', true);
      assert.equal(writes.length, 2);
      const last = writes.at(-1);
      assert.equal(Object.keys(last).length, 32);
      assert.equal(last['New main'], 'ultra');
      assert.equal(last['orch:New orchestration'], 'high');
      assert.equal(schema.validateConfigEntry('effortMemoryMap', last), true);
      assert.equal(schema.validateConfigEntry('effortMemoryMap', { ...last, extra: 'low' }), false);
      assert.equal(schema.validateConfigEntry('effortMemoryMap', { model: 'unrecognized' }), false);
    } finally { slider?.stop?.(); }
  }
});

test('PD-2 Codex P1 #2: shared 32-slot effortMemoryMap never resurrects evicted entries or drops persisted Ultra main effort across reload', () => {
  const schema = require('../src/config/schema.cjs');
  for (const sliderFirst of [false, true]) {
    const store = new Map();
    const mkStorage = () => ({
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
    });
    let persisted = Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`orch:Model ${i}`, 'medium']));

    // Session 1: at 32 orch slots, set a new primary model to Ultra
    const env1 = createMiniDom();
    env1.win.localStorage = mkStorage();
    env1.win.__agPrism = {
      getState: () => ({ cfg: { effortMemoryMap: { ...persisted } } }),
      saveSettingsBatch: (patch) => { if (patch?.effortMemoryMap) persisted = { ...patch.effortMemoryMap }; },
    };
    const s1 = sliderFirst && upstreamMod.installAntigravityObserver({ document: env1.doc, window: env1.win, memoryOnly: true, rememberEffort: true });
    try {
      assert.equal(hostBridgeMod.writeSharedEffortMemory(env1.win, env1.doc, 'New main', 'ultra', false), true);
      assert.equal(Object.keys(persisted).length, 32);
      assert.equal(persisted['New main'], 'ultra');
      assert.equal(persisted['orch:Model 0'], undefined, 'oldest orch entry must be evicted');
      const ls1 = JSON.parse(store.get('ag.prism.effortMemory.v1'));
      assert.equal(Object.keys(ls1.models).length + Object.keys(ls1.orch).length, 32, 'localStorage must share the same 32-slot cap');
      assert.equal(ls1.orch['Model 0'], undefined, 'evicted entry must not remain in localStorage');
      assert.deepEqual(ls1.dirty, [], 'committed cache must clear dirty list');
    } finally { s1?.stop?.(); }

    // Session 2: reload same origin (with committed cache) and edit an existing orch key
    const env2 = createMiniDom();
    env2.win.localStorage = mkStorage();
    env2.win.__agPrism = {
      getState: () => ({ cfg: { effortMemoryMap: { ...persisted } } }),
      saveSettingsBatch: (patch) => { if (patch?.effortMemoryMap) persisted = { ...patch.effortMemoryMap }; },
    };
    const s2 = sliderFirst && upstreamMod.installAntigravityObserver({ document: env2.doc, window: env2.win, memoryOnly: true, rememberEffort: true });
    try {
      assert.equal(hostBridgeMod.writeSharedEffortMemory(env2.win, env2.doc, 'Model 5', 'low', true), true);
      assert.equal(Object.keys(persisted).length, 32);
      assert.equal(persisted['New main'], 'ultra', 'editing an existing orch key after reload must NOT drop persisted Ultra main effort');
      assert.equal(persisted['orch:Model 5'], 'low');
      assert.equal(persisted['orch:Model 0'], undefined, 'evicted orch:Model 0 must NOT resurrect');
      assert.equal(schema.validateConfigEntry('effortMemoryMap', persisted), true);
    } finally { s2?.stop?.(); }

    // Session 3: even with a stale pre-fix legacy 33-entry localStorage (no dirty field), reload + edit must NOT resurrect Model 0 or drop Ultra
    store.set('ag.prism.effortMemory.v1', JSON.stringify({
      v: 1,
      models: { 'New main': 'ultra' },
      orch: Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`Model ${i}`, 'medium'])),
    }));
    const env3 = createMiniDom();
    env3.win.localStorage = mkStorage();
    env3.win.__agPrism = {
      getState: () => ({ cfg: { effortMemoryMap: { ...persisted } } }),
      saveSettingsBatch: (patch) => { if (patch?.effortMemoryMap) persisted = { ...patch.effortMemoryMap }; },
    };
    const s3 = sliderFirst && upstreamMod.installAntigravityObserver({ document: env3.doc, window: env3.win, memoryOnly: true, rememberEffort: true });
    try {
      assert.equal(hostBridgeMod.writeSharedEffortMemory(env3.win, env3.doc, 'Model 6', 'high', true), true);
      assert.equal(Object.keys(persisted).length, 32);
      assert.equal(persisted['New main'], 'ultra', 'stale legacy 33-entry localStorage must NOT drop persisted Ultra main effort');
      assert.equal(persisted['orch:Model 6'], 'high');
      assert.equal(persisted['orch:Model 0'], undefined, 'stale legacy 33-entry localStorage must NOT resurrect evicted Model 0');
      assert.equal(schema.validateConfigEntry('effortMemoryMap', persisted), true);
    } finally { s3?.stop?.(); }
  }
});
