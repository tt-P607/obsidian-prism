// 10WH Wave 2 Agent C: async brain-fallback LRU, codex-flow incremental prefix reuse & linear-space Myers diff
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

import {
  detectConservativeBrainSubagentsSync,
  detectConservativeBrainSubagentsAsync,
  clearBrainFallbackDetectCache,
} from '../sidecars/daemon/brain-fallback-detect.mjs';
import {
  scanConversationStorage,
  scanConversationStorageAsync,
} from '../sidecars/daemon/conversation-archive.mjs';
import { computeLineLcsDiff } from '../src/daemon/inline-diff-lcs.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const cfGallery = require(path.join(ROOT, 'vendor', 'codex-flow', 'codex-flow-gallery.js'));
const cfInline = require(path.join(ROOT, 'vendor', 'codex-flow', 'codex-flow-inline.js'));

const makeGuid = (n) => `20900000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function writeFileOld(filePath, content, mtimeMs) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  const sec = mtimeMs / 1000;
  fs.utimesSync(filePath, sec, sec);
}

function touchDirOld(dirPath, mtimeMs) {
  const sec = mtimeMs / 1000;
  fs.utimesSync(dirPath, sec, sec);
}

function trySymlink(target, linkPath, type = 'dir') {
  try {
    fs.symlinkSync(target, linkPath, type === 'dir' ? (process.platform === 'win32' ? 'junction' : 'dir') : 'file');
    return true;
  } catch {
    return false;
  }
}

function reconstructFromDiff(oldLines, diffRes, startLine = 1) {
  const out = [];
  let oldIdx = 0;
  for (const sl of diffRes.structuredLines) {
    if (sl.type === 'hunk') continue;
    if (sl.type === 'ctx') {
      const targetOldIdx = sl.oldLine - startLine;
      while (oldIdx < targetOldIdx) out.push(oldLines[oldIdx++]);
      assert.equal(oldLines[oldIdx], sl.text, `ctx mismatch at oldLine ${sl.oldLine}`);
      out.push(oldLines[oldIdx++]);
    } else if (sl.type === 'del') {
      const targetOldIdx = sl.oldLine - startLine;
      while (oldIdx < targetOldIdx) out.push(oldLines[oldIdx++]);
      assert.equal(oldLines[oldIdx], sl.text, `del mismatch at oldLine ${sl.oldLine}`);
      oldIdx += 1;
    } else if (sl.type === 'add') {
      out.push(sl.text);
    }
  }
  while (oldIdx < oldLines.length) out.push(oldLines[oldIdx++]);
  return out;
}

function naiveDpEditDistance(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = new Int32Array((m + 1) * (n + 1));
  for (let i = 0; i <= m; i += 1) dp[i * (n + 1)] = i;
  for (let j = 0; j <= n; j += 1) dp[j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      if (a[i - 1] === b[j - 1]) dp[i * (n + 1) + j] = dp[(i - 1) * (n + 1) + (j - 1)];
      else dp[i * (n + 1) + j] = 1 + Math.min(dp[(i - 1) * (n + 1) + j], dp[i * (n + 1) + (j - 1)]);
    }
  }
  return dp[m * (n + 1) + n];
}

test('1. detectConservativeBrainSubagentsAsync matches Sync 100% including symlink fail-closed, missing dirs & partial logs', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-brain-'));
  t.after(() => {
    clearBrainFallbackDetectCache();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const brainDir = path.join(tmp, 'brain');
  const convDir = path.join(tmp, 'conversations');
  const archiveDir = path.join(tmp, 'archive');
  const outsideDir = path.join(tmp, 'outside');
  fs.mkdirSync(brainDir, { recursive: true });
  fs.mkdirSync(convDir, { recursive: true });
  fs.mkdirSync(archiveDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  const now = Date.now();
  const oldMs = now - 5 * 3600000;
  const freshMs = now - 10 * 60000;

  // id1: subagent via marker file
  const id1 = makeGuid(1);
  writeFileOld(path.join(brainDir, id1, '.system_generated', 'subagent-meta.json'), '{}', oldMs);
  touchDirOld(path.join(brainDir, id1, '.system_generated'), oldMs);
  touchDirOld(path.join(brainDir, id1), oldMs);

  // id2: subagent via <swarm_worker> in transcript
  const id2 = makeGuid(2);
  writeFileOld(path.join(brainDir, id2, '.system_generated', 'logs', 'transcript.jsonl'), '{"role":"sys"}\n<swarm_worker>\n', oldMs);
  touchDirOld(path.join(brainDir, id2, '.system_generated', 'logs'), oldMs);
  touchDirOld(path.join(brainDir, id2, '.system_generated'), oldMs);
  touchDirOld(path.join(brainDir, id2), oldMs);

  // id3: main conversation (<USER_REQUEST> overrides marker file)
  const id3 = makeGuid(3);
  writeFileOld(path.join(brainDir, id3, '.system_generated', 'subagent-info.json'), '{}', oldMs);
  writeFileOld(path.join(brainDir, id3, '.system_generated', 'logs', 'transcript.jsonl'), '<USER_REQUEST>hi</USER_REQUEST>\n', oldMs);
  touchDirOld(path.join(brainDir, id3, '.system_generated', 'logs'), oldMs);
  touchDirOld(path.join(brainDir, id3, '.system_generated'), oldMs);
  touchDirOld(path.join(brainDir, id3), oldMs);

  // id4: main conversation via disallowed top-level artifact
  const id4 = makeGuid(4);
  writeFileOld(path.join(brainDir, id4, '.system_generated', 'subagent-x.json'), '{}', oldMs);
  writeFileOld(path.join(brainDir, id4, 'implementation_plan.md'), '# plan', oldMs);
  touchDirOld(path.join(brainDir, id4), oldMs);

  // id5: valid subagent marker, but too fresh due to activityMs
  const id5 = makeGuid(5);
  writeFileOld(path.join(brainDir, id5, '.system_generated', 'logs', 'transcript.jsonl'), '{"parentConversationId":"abcd-1234-5678"}', oldMs);
  touchDirOld(path.join(brainDir, id5, '.system_generated', 'logs'), oldMs);
  touchDirOld(path.join(brainDir, id5, '.system_generated'), oldMs);
  touchDirOld(path.join(brainDir, id5), oldMs);

  // id6: subagent with allowed scratch & .tempmediastorage and truncated partial log
  const id6 = makeGuid(6);
  writeFileOld(path.join(brainDir, id6, '.system_generated', 'logs', 'transcript.jsonl'), '{"isSubagent": true, "partial": "截断', oldMs);
  fs.mkdirSync(path.join(brainDir, id6, 'scratch'), { recursive: true });
  fs.mkdirSync(path.join(brainDir, id6, '.tempmediastorage'), { recursive: true });
  touchDirOld(path.join(brainDir, id6, 'scratch'), oldMs);
  touchDirOld(path.join(brainDir, id6, '.tempmediastorage'), oldMs);
  touchDirOld(path.join(brainDir, id6, '.system_generated', 'logs'), oldMs);
  touchDirOld(path.join(brainDir, id6, '.system_generated'), oldMs);
  touchDirOld(path.join(brainDir, id6), oldMs);

  // id7: missing .system_generated
  const id7 = makeGuid(7);
  fs.mkdirSync(path.join(brainDir, id7, 'scratch'), { recursive: true });
  touchDirOld(path.join(brainDir, id7), oldMs);

  // id8: missing directory completely
  const id8 = makeGuid(8);

  // id9: empty transcript without marker
  const id9 = makeGuid(9);
  writeFileOld(path.join(brainDir, id9, '.system_generated', 'logs', 'transcript.jsonl'), '', oldMs);
  touchDirOld(path.join(brainDir, id9, '.system_generated', 'logs'), oldMs);
  touchDirOld(path.join(brainDir, id9, '.system_generated'), oldMs);
  touchDirOld(path.join(brainDir, id9), oldMs);

  // id10: logs directory symlinked to outside file containing <swarm_worker> -> MUST fail closed
  const id10 = makeGuid(10);
  const fakeLogs = path.join(outsideDir, 'evil-logs');
  writeFileOld(path.join(fakeLogs, 'transcript.jsonl'), '<swarm_worker>spoof</swarm_worker>', oldMs);
  fs.mkdirSync(path.join(brainDir, id10, '.system_generated'), { recursive: true });
  const logsLinked = trySymlink(fakeLogs, path.join(brainDir, id10, '.system_generated', 'logs'), 'dir');
  touchDirOld(path.join(brainDir, id10, '.system_generated'), oldMs);
  touchDirOld(path.join(brainDir, id10), oldMs);

  // id11: entire conv dir symlinked -> MUST fail closed
  const id11 = makeGuid(11);
  const fakeConv = path.join(outsideDir, 'evil-conv');
  writeFileOld(path.join(fakeConv, '.system_generated', 'subagent-evil.json'), '{}', oldMs);
  const convLinked = trySymlink(fakeConv, path.join(brainDir, id11), 'dir');

  const items = [
    { id: id1, activityMs: oldMs },
    { id: id2, activityMs: oldMs },
    { id: id3, activityMs: oldMs },
    { id: id4, activityMs: oldMs },
    { id: id5, activityMs: freshMs },
    { id: id6, activityMs: oldMs },
    { id: id7, activityMs: oldMs },
    { id: id8, activityMs: oldMs },
    { id: id9, activityMs: oldMs },
    ...(logsLinked ? [{ id: id10, activityMs: oldMs }] : []),
    ...(convLinked ? [{ id: id11, activityMs: oldMs }] : []),
    { id: 'not-a-guid', activityMs: oldMs },
  ];

  // Prepare DB files for end-to-end scanConversationStorage vs scanConversationStorageAsync
  for (const it of items) {
    if (!/^[a-f0-9-]{36}$/.test(it.id)) continue;
    writeFileOld(path.join(convDir, `${it.id}.db`), 'sqlite-stub', it.activityMs);
  }

  clearBrainFallbackDetectCache();
  const syncRes = detectConservativeBrainSubagentsSync({ brainDir, items, now, minAgeMs: 2 * 3600000 });
  const asyncRes = await detectConservativeBrainSubagentsAsync({ brainDir, items, now, minAgeMs: 2 * 3600000, concurrency: 4 });
  assert.deepStrictEqual(asyncRes, syncRes);
  assert.deepStrictEqual(Object.keys(asyncRes), [id1, id2, id6]);
  assert.equal(id10 in asyncRes, false);
  assert.equal(id11 in asyncRes, false);

  // Symlinked root must fail closed identically
  const linkRoot = path.join(tmp, 'brain-link');
  if (trySymlink(brainDir, linkRoot, 'dir')) {
    const syncLink = detectConservativeBrainSubagentsSync({ brainDir: linkRoot, items, now, minAgeMs: 2 * 3600000 });
    const asyncLink = await detectConservativeBrainSubagentsAsync({ brainDir: linkRoot, items, now, minAgeMs: 2 * 3600000 });
    assert.deepStrictEqual(syncLink, {});
    assert.deepStrictEqual(asyncLink, {});
  }

  // End-to-end scanConversationStorageAsync parity
  const scanSync = scanConversationStorage({ convDir, archiveDir, brainDir, now, subagentMaxAgeHours: 2 });
  const scanAsync = await scanConversationStorageAsync({ convDir, archiveDir, brainDir, now, subagentMaxAgeHours: 2 });
  assert.equal(scanAsync.hasConservativeFallback, true);
  assert.equal(scanSync.hasConservativeFallback, true);
  assert.equal(scanAsync.subagentCount, scanSync.subagentCount);
  assert.equal(scanAsync.unknownCount, scanSync.unknownCount);
  assert.deepStrictEqual(
    scanAsync.archivableSubagents.map((x) => x.id).sort(),
    scanSync.archivableSubagents.map((x) => x.id).sort()
  );

  // Missing brainDir returns empty cleanly
  assert.deepStrictEqual(
    await detectConservativeBrainSubagentsAsync({ brainDir: path.join(tmp, 'no-such-brain'), items, now }),
    {}
  );
});

test('2. detectConservativeBrainSubagentsAsync LRU hits skip readdir/open and invalidate immediately on transcript overwrite & bound eviction', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-lru-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const brainDir = path.join(tmp, 'brain');
  const now = Date.now();
  const oldMs = now - 6 * 3600000;
  const ids = [makeGuid(101), makeGuid(102), makeGuid(103), makeGuid(104)];
  for (const id of ids) {
    writeFileOld(path.join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl'), '<subagent name="a">', oldMs);
    touchDirOld(path.join(brainDir, id, '.system_generated', 'logs'), oldMs);
    touchDirOld(path.join(brainDir, id, '.system_generated'), oldMs);
    touchDirOld(path.join(brainDir, id), oldMs);
  }
  const items = ids.map((id) => ({ id, activityMs: oldMs }));

  const counts = { readdir: 0, open: 0, lstat: 0 };
  const spyFs = {
    lstatSync: fs.lstatSync.bind(fs),
    readdirSync: fs.readdirSync.bind(fs),
    openSync: fs.openSync.bind(fs),
    readSync: fs.readSync.bind(fs),
    closeSync: fs.closeSync.bind(fs),
    promises: {
      lstat: (...args) => { counts.lstat += 1; return fs.promises.lstat(...args); },
      readdir: (...args) => { counts.readdir += 1; return fs.promises.readdir(...args); },
      open: (...args) => { counts.open += 1; return fs.promises.open(...args); },
    },
  };

  // Cold scan (4 items) -> reads directories and opens transcripts
  const r1 = await detectConservativeBrainSubagentsAsync({ brainDir, items, now, minAgeMs: 2 * 3600000, fsImpl: spyFs, maxCacheEntries: 4 });
  assert.equal(Object.keys(r1).length, 4);
  assert.ok(counts.readdir >= 8 && counts.open === 4);

  // Warm scan -> 0 readdir, 0 open!
  counts.readdir = 0; counts.open = 0; counts.lstat = 0;
  const r2 = await detectConservativeBrainSubagentsAsync({ brainDir, items, now, minAgeMs: 2 * 3600000, fsImpl: spyFs, maxCacheEntries: 4 });
  assert.deepStrictEqual(r2, r1);
  assert.equal(counts.readdir, 0);
  assert.equal(counts.open, 0);

  // In-place transcript overwrite turning id[0] into a main conversation MUST invalidate cache immediately
  const t0Path = path.join(brainDir, ids[0], '.system_generated', 'logs', 'transcript.jsonl');
  writeFileOld(t0Path, '<USER_REQUEST>hello real user</USER_REQUEST>\n', oldMs + 5000);
  const r3 = await detectConservativeBrainSubagentsAsync({ brainDir, items, now, minAgeMs: 2 * 3600000, fsImpl: spyFs, maxCacheEntries: 4 });
  assert.equal(ids[0] in r3, false);
  assert.equal(Object.keys(r3).length, 3);
  assert.equal(counts.open, 1);

  // Bounded LRU eviction (maxCacheEntries = 2) -> forces eviction and re-read for oldest entries
  clearBrainFallbackDetectCache(spyFs);
  counts.readdir = 0; counts.open = 0;
  await detectConservativeBrainSubagentsAsync({ brainDir, items, now, minAgeMs: 2 * 3600000, fsImpl: spyFs, maxCacheEntries: 2, concurrency: 1 });
  assert.equal(counts.open, 4);
  counts.readdir = 0; counts.open = 0;
  await detectConservativeBrainSubagentsAsync({ brainDir, items, now, minAgeMs: 2 * 3600000, fsImpl: spyFs, maxCacheEntries: 2, concurrency: 1 });
  assert.equal(counts.open, 4, 'LRU cap=2 cycling through 4 items must evict & re-read all 4');
  // Re-scanning just the last 2 items (still resident in LRU) must hit cache with 0 open/readdir
  counts.readdir = 0; counts.open = 0;
  await detectConservativeBrainSubagentsAsync({ brainDir, items: items.slice(2), now, minAgeMs: 2 * 3600000, fsImpl: spyFs, maxCacheEntries: 2, concurrency: 1 });
  assert.equal(counts.open, 0);
  assert.equal(counts.readdir, 0);
});

function createCodexMockDom() {
  const makeEl = (tag, opts = {}) => {
    const attrs = new Map(Object.entries(opts.attrs || {}));
    const kids = [];
    const cls = new Set(String(opts.className || '').split(/\s+/).filter(Boolean));
    const counts = { gbt: 0, qsa: 0 };
    const el = {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      children: kids,
      childNodes: kids,
      parentElement: null,
      parentNode: null,
      isConnected: true,
      _txt: opts.text || '',
      style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
      classList: {
        add: (...c) => c.forEach((x) => cls.add(x)),
        remove: (...c) => c.forEach((x) => cls.delete(x)),
        contains: (c) => cls.has(c),
      },
      get className() { return [...cls].join(' '); },
      set className(v) { cls.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((x) => cls.add(x)); },
      get firstChild() { return kids[0] || null; },
      get textContent() { return kids.length && !el._txt ? kids.map((c) => c.textContent).join('') : el._txt; },
      set textContent(v) { kids.length = 0; el._txt = String(v ?? ''); },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: (k) => attrs.has(k),
      setAttribute: (k, v) => { attrs.set(k, String(v)); if (k === 'class') el.className = v; },
      removeAttribute: (k) => { attrs.delete(k); },
      appendChild(c) { c.parentElement = c.parentNode = el; kids.push(c); return c; },
      removeChild(c) { const i = kids.indexOf(c); if (i >= 0) kids.splice(i, 1); c.parentElement = c.parentNode = null; return c; },
      remove() { el.parentNode?.removeChild(el); },
      insertBefore(c, ref) {
        c.parentElement = c.parentNode = el;
        const i = ref ? kids.indexOf(ref) : -1;
        if (i >= 0) kids.splice(i, 0, c);
        else kids.push(c);
        return c;
      },
      addEventListener() {},
      removeEventListener() {},
      matches(sel) {
        return String(sel || '').split(',').map((s) => s.trim()).some((part) => {
          if (!part) return false;
          if (part.startsWith('.')) return part.slice(1).split('.').every((c) => cls.has(c));
          const m = /^([a-zA-Z0-9_-]+)?\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/.exec(part);
          if (m) {
            if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
            return m[3] === undefined ? attrs.has(m[2]) : attrs.get(m[2]) === m[3];
          }
          return el.tagName === part.toUpperCase();
        });
      },
      closest(sel) { let p = el; while (p) { if (p.matches?.(sel)) return p; p = p.parentElement; } return null; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        counts.qsa += 1;
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (ch.matches?.(sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      getElementsByTagName(tagName) {
        counts.gbt += 1;
        const target = String(tagName).toUpperCase();
        const out = [];
        const walk = (node) => {
          for (const ch of node.children) {
            if (target === '*' || ch.tagName === target) out.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return out;
      },
      _counts: counts,
    };
    return el;
  };

  const doc = {
    hidden: false,
    documentElement: makeEl('html'),
    body: makeEl('body'),
    createElement: (tag) => makeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    document: doc,
    location: { pathname: '/c/11111111-1111-4111-8111-000000000001' },
    addEventListener() {},
    removeEventListener() {},
  };

  function makeRichTurn(idx) {
    const turn = makeEl('div', { attrs: { 'data-testid': 'turn-row' } });
    if (idx % 4 === 0) {
      const md = makeEl('div', { attrs: { 'data-markdown-root': '1' } });
      const p = makeEl('p', { text: `See C:/repo/assets/img_${idx}.png for details` });
      md.appendChild(p);
      turn.appendChild(md);
    }
    if (idx % 6 === 0) {
      const mcf = makeEl('div', { attrs: { 'data-testid': 'media-card-frame' } });
      mcf.appendChild(makeEl('img', { attrs: { src: `/static/artifacts/native_${idx}.png`, alt: `native_${idx}.png` } }));
      const md = makeEl('div', { attrs: { 'data-markdown-root': '1' } });
      md.appendChild(makeEl('p', { text: `Shown /static/artifacts/native_${idx}.png` }));
      turn.appendChild(mcf);
      turn.appendChild(md);
    }
    if (idx % 5 === 0) {
      turn.appendChild(makeEl('a', { attrs: { href: `file:///C:/repo/shot_${idx}.png` }, text: `shot_${idx}.png` }));
    }
    doc.body.appendChild(turn);
    return turn;
  }

  return { win, doc, makeRichTurn, makeEl };
}

function snapshotExcludeMap(map) {
  const out = [];
  for (const [k, v] of map.entries()) out.push([k, [...v].sort()]);
  return out;
}

function snapshotPreMap(map) {
  const out = [];
  for (const [k, v] of map.entries()) out.push([k, v.map((it) => it.canonKey).sort()]);
  return out;
}

test('3. codex-flow incremental prefix reuse (1 -> 505 turns) matches full rescan 100% and eliminates 2,505-call gbt storm', () => {
  const env = createCodexMockDom();
  const galInc = cfGallery.createCodexFlowGallery({ win: env.win, doc: env.doc, getLang: () => 'zh-CN' });
  const inlInc = cfInline.createCodexFlowInline({ win: env.win, doc: env.doc, gallery: galInc, getLang: () => 'zh-CN' });

  const envFull = createCodexMockDom();
  const galFull = cfGallery.createCodexFlowGallery({ win: envFull.win, doc: envFull.doc, getLang: () => 'zh-CN' });
  const inlFull = cfInline.createCodexFlowInline({ win: envFull.win, doc: envFull.doc, gallery: galFull, getLang: () => 'zh-CN' });

  const turnsInc = [];
  const turnsFull = [];

  for (let i = 0; i < 500; i += 1) {
    turnsInc.push(env.makeRichTurn(i));
    turnsFull.push(envFull.makeRichTurn(i));
  }
  const exInc0 = inlInc.syncTurns(turnsInc, { activeTurnEl: turnsInc[499], dirtyTurns: null });
  galInc.syncTurns(turnsInc, { excludeMap: exInc0, preScannedMap: exInc0.preScannedMap, processOnly: true, activeTurnEl: turnsInc[499], dirtyTurns: null });

  const exFull0 = inlFull.syncTurns(turnsFull, { activeTurnEl: turnsFull[499], dirtyTurns: null, forceFull: true });
  galFull.syncTurns(turnsFull, { excludeMap: exFull0, preScannedMap: exFull0.preScannedMap, processOnly: true, activeTurnEl: turnsFull[499], dirtyTurns: null, forceFull: true });

  // Append turns 500..504 one by one and verify parity & minimal getElementsByTagName calls
  for (let n = 500; n < 505; n += 1) {
    const tInc = env.makeRichTurn(n);
    const tFull = envFull.makeRichTurn(n);
    turnsInc.push(tInc);
    turnsFull.push(tFull);
    for (const el of turnsInc) { el._counts.gbt = 0; el._counts.qsa = 0; }

    const exI = inlInc.syncTurns(turnsInc, { activeTurnEl: tInc, dirtyTurns: new Set([tInc]) });
    galInc.syncTurns(turnsInc, { excludeMap: exI, preScannedMap: exI.preScannedMap, processOnly: true, activeTurnEl: tInc, dirtyTurns: new Set([tInc]) });

    const exF = inlFull.syncTurns(turnsFull, { activeTurnEl: tFull, dirtyTurns: new Set([tFull]), forceFull: true });
    galFull.syncTurns(turnsFull, { excludeMap: exF, preScannedMap: exF.preScannedMap, processOnly: true, activeTurnEl: tFull, dirtyTurns: new Set([tFull]), forceFull: true });

    const totalGbt = turnsInc.reduce((s, el) => s + el._counts.gbt, 0);
    assert.ok(totalGbt < 25, `Append ${n} -> ${n + 1} must not rescan history; got gbt=${totalGbt}`);

    assert.equal(exI.size, exF.size);
    const snapIncEx = snapshotExcludeMap(exI).map(([, vals]) => vals);
    const snapFullEx = snapshotExcludeMap(exF).map(([, vals]) => vals);
    assert.deepStrictEqual(snapIncEx, snapFullEx, `excludeMap parity failed at turn ${n + 1}`);

    const snapIncPre = snapshotPreMap(exI.preScannedMap).map(([, vals]) => vals);
    const snapFullPre = snapshotPreMap(exF.preScannedMap).map(([, vals]) => vals);
    assert.deepStrictEqual(snapIncPre, snapFullPre, `preScannedMap parity failed at turn ${n + 1}`);

    // Confirm turn n-2 (flipped from eager=true to eager=false) collapsed automatically while last 2 stay expanded
    const oldExpandedCheck = turnsInc[n - 2].querySelector('[data-ag-cf-inline="1"]');
    if (oldExpandedCheck) {
      const btn = oldExpandedCheck.querySelector('.ag-cf-inline-toggle');
      if (btn) assert.equal(btn.getAttribute('aria-expanded'), 'false', `Turn ${n - 2} must auto-collapse when shifting out of AUTO_EXPAND_TURNS`);
    }
  }

  // Replacing a middle turn node reference must break prefix reuse and rescan safely
  const replacement = env.makeRichTurn(250);
  turnsInc[250] = replacement;
  const exAfterReplace = inlInc.syncTurns(turnsInc, { activeTurnEl: turnsInc[504], dirtyTurns: new Set([turnsInc[504]]) });
  assert.ok(exAfterReplace.preScannedMap.get(replacement).some((it) => it.canonKey.includes('shot_250.png')));

  // Truncating turns array (branch switch) handles gracefully
  const shortened = turnsInc.slice(0, 120);
  const exShort = inlInc.syncTurns(shortened, { activeTurnEl: shortened[119], dirtyTurns: new Set([shortened[119]]) });
  assert.equal(exShort.size, 120);

  inlInc.destroy(); galInc.destroy();
  inlFull.destroy(); galFull.destroy();
});

test('4. computeLineLcsDiff linear-space Myers handles 5k distant edits without degradation, fuzzy 200 cases & bounds hostile 10k inputs', () => {
  const mkLines = (n) => Array.from({ length: n }, (_, i) => `  public void ProcessStep_${i}(int arg${i}) { var v${i} = Compute(${i}, arg${i}); }`);

  // 4a) 5,000-line file top & bottom 1-line edits -> +2 / -2 (NO full-file red/green degradation!)
  const base5k = mkLines(5000);
  const edit5k = [...base5k];
  edit5k[5] = '  // edited top';
  edit5k[4995] = '  // edited bottom';
  const t0 = performance.now();
  const res5k = computeLineLcsDiff(base5k.join('\n'), edit5k.join('\n'), { maxLines: 500 });
  const dt5k = performance.now() - t0;
  assert.deepStrictEqual(res5k.stats, { added: 2, removed: 2 });
  assert.equal(res5k.truncated, false);
  assert.ok(res5k.structuredLines.some((l) => l.type === 'hunk' && l.text.includes('4993')));
  assert.deepStrictEqual(reconstructFromDiff(base5k, res5k), edit5k);
  assert.ok(dt5k < 100, `5k distant edit unexpectedly slow: ${dt5k.toFixed(2)}ms`);

  // 4b) 3,000-line span 390 & 410 (formerly slow DP / silent fallback)
  const base3k = mkLines(3000);
  const e390 = [...base3k];
  e390[1000] = '  // A'; e390[1390] = '  // B';
  const r390 = computeLineLcsDiff(base3k.join('\n'), e390.join('\n'), { maxLines: 500 });
  assert.deepStrictEqual(r390.stats, { added: 2, removed: 2 });
  assert.deepStrictEqual(reconstructFromDiff(base3k, r390), e390);

  const e410 = [...base3k];
  e410[1000] = '  // A'; e410[1410] = '  // B';
  const r410 = computeLineLcsDiff(base3k.join('\n'), e410.join('\n'), { maxLines: 500 });
  assert.deepStrictEqual(r410.stats, { added: 2, removed: 2 });
  assert.deepStrictEqual(reconstructFromDiff(base3k, r410), e410);

  // 4c) 10 scattered edits + startLine offset + maxLines truncation accounting
  const eMulti = [...base3k];
  for (let k = 0; k < 10; k += 1) eMulti[100 + k * 250] = `  // multi_${k}`;
  const rMulti = computeLineLcsDiff(base3k.join('\n'), eMulti.join('\n'), { startLine: 10, maxLines: 20 });
  assert.deepStrictEqual(rMulti.stats, { added: 10, removed: 10 });
  assert.equal(rMulti.truncated, true);
  assert.equal(rMulti.lines.length, 20);
  assert.ok(rMulti.totalLines > 20);
  assert.equal(rMulti.structuredLines.find((l) => l.type === 'del')?.oldLine, 110);

  // 4d) Empty / pure delete / pure add / CRLF identical
  assert.deepStrictEqual(computeLineLcsDiff('a\n', 'a\r\n').stats, { added: 0, removed: 0 });
  const pureDel = computeLineLcsDiff('x\ny\nz\n', '');
  assert.deepStrictEqual(pureDel.stats, { added: 0, removed: 3 });
  assert.equal(pureDel.isNewFile, false);
  const pureAdd = computeLineLcsDiff('', 'u\nv\n');
  assert.deepStrictEqual(pureAdd.stats, { added: 2, removed: 0 });
  assert.equal(pureAdd.isNewFile, true);

  // 4e) 200 deterministic fuzzy cases verifying exact lossless reconstruction & optimal edit distance
  let seed = 0x12345678;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  const alphabet = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', ''];
  for (let c = 0; c < 200; c += 1) {
    const lenA = Math.floor(rand() * 35);
    const lenB = Math.floor(rand() * 35);
    const a = Array.from({ length: lenA }, () => alphabet[Math.floor(rand() * alphabet.length)]);
    const b = Array.from({ length: lenB }, () => alphabet[Math.floor(rand() * alphabet.length)]);
    // Append trailing newline so splitNormalizedLines preserves intentional trailing empty line entries
    const aText = a.length ? a.join('\n') + '\n' : '';
    const bText = b.length ? b.join('\n') + '\n' : '';
    const res = computeLineLcsDiff(aText, bText, { maxLines: 500, contextLines: 2 });
    const rebuilt = reconstructFromDiff(a, res);
    assert.deepStrictEqual(rebuilt, b, `Fuzzy case ${c} failed reconstruction`);
    const optD = naiveDpEditDistance(a, b);
    assert.equal(res.stats.added + res.stats.removed, optD, `Fuzzy case ${c} not minimal`);
  }

  // 4f) Hostile completely unrelated 10,000-line files -> fast bounded fallback, no hang
  const uA = Array.from({ length: 10000 }, (_, i) => `old_unique_${i}`);
  const uB = Array.from({ length: 10000 }, (_, i) => `new_unique_${i}`);
  const tHostile0 = performance.now();
  const rHostile = computeLineLcsDiff(uA.join('\n'), uB.join('\n'), { maxLines: 500 });
  const dtHostile = performance.now() - tHostile0;
  assert.deepStrictEqual(rHostile.stats, { added: 10000, removed: 10000 });
  assert.equal(rHostile.truncated, true);
  assert.equal(rHostile.lines.length, 500);
  assert.ok(dtHostile < 200, `Hostile 10k unrelated diff too slow: ${dtHostile.toFixed(2)}ms`);

  // 4g) Hostile alternating repeated 5,000-line files -> budget-safe lossless fallback
  const altA = Array.from({ length: 5000 }, (_, i) => (i % 2 === 0 ? 'X' : `A_${i}`));
  const altB = Array.from({ length: 5000 }, (_, i) => (i % 2 === 0 ? 'X' : `B_${i}`));
  const tAlt0 = performance.now();
  const rAlt = computeLineLcsDiff(altA.join('\n'), altB.join('\n'), { maxLines: 20000, contextLines: 1 });
  const dtAlt = performance.now() - tAlt0;
  assert.deepStrictEqual(reconstructFromDiff(altA, rAlt), altB);
  assert.ok(dtAlt < 500, `Hostile alternating 5k diff too slow: ${dtAlt.toFixed(2)}ms`);
});
