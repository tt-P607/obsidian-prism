import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const HOST = require(path.join(ROOT, 'vendor', 'project-partitions', 'partitions-host.js'));
const { mountConvReorder } = require(path.join(ROOT, 'vendor', 'conv-reorder', 'conv-reorder-client.js'));

// Faithful CSS simple-selector matcher (tag, #id, .cls, [attr], [attr="val"], [attr*="val" i])
function unescAttr(v) {
  return String(v).replace(/\\(.)/g, '$1');
}

function matchSimple(el, sel) {
  if (!sel || !el || el.nodeType !== 1) return false;
  let s = sel;
  const tagM = s.match(/^([a-zA-Z0-9]+)/);
  if (tagM) {
    if (el.tagName !== tagM[1].toUpperCase()) return false;
    s = s.slice(tagM[1].length);
  }
  const attrRe = /\[([a-zA-Z0-9_-]+)(?:(\*)?="((?:\\.|[^"\\])*)"(\s+i)?)?\]/g;
  let m;
  while ((m = attrRe.exec(s)) !== null) {
    const val = el.getAttribute(m[1]);
    if (m[3] === undefined) {
      if (val === null) return false;
    } else {
      const needle = unescAttr(m[3]);
      if (m[2] === '*') {
        if (val === null) return false;
        const hay = m[4] ? val.toLowerCase() : val;
        const ndl = m[4] ? needle.toLowerCase() : needle;
        if (!hay.includes(ndl)) return false;
      } else if (val !== needle) {
        return false;
      }
    }
  }
  const rest = s.replace(attrRe, '');
  const clsRe = /\.([a-zA-Z0-9_-]+)/g;
  while ((m = clsRe.exec(rest)) !== null) {
    if (!el.classList.contains(m[1])) return false;
  }
  const rem = rest.replace(clsRe, '');
  if (rem.startsWith('#')) return el.getAttribute('id') === rem.slice(1);
  if (rem.length > 0 && rem !== '*') throw new Error(`Unsupported selector: ${sel}`);
  return true;
}

function splitTopLevelCommas(sel) {
  const out = [];
  let buf = '', inQuote = false, esc = false;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (esc) { buf += ch; esc = false; continue; }
    if (ch === '\\') { buf += ch; esc = true; continue; }
    if (ch === '"') { inQuote = !inQuote; buf += ch; continue; }
    if (ch === ',' && !inQuote) { out.push(buf.trim()); buf = ''; continue; }
    buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

function matchCompound(el, sel) {
  const tokens = [];
  let buf = '', inBracket = 0, inQuote = false, esc = false;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (esc) { buf += ch; esc = false; continue; }
    if (ch === '\\') { buf += ch; esc = true; continue; }
    if (ch === '"') { inQuote = !inQuote; buf += ch; continue; }
    if (!inQuote) {
      if (ch === '[') inBracket++;
      else if (ch === ']') inBracket = Math.max(0, inBracket - 1);
      else if (/\s/.test(ch) && inBracket === 0) {
        if (buf) { tokens.push(buf); buf = ''; }
        continue;
      }
    }
    buf += ch;
  }
  if (buf) tokens.push(buf);
  if (!tokens.length || !matchSimple(el, tokens[tokens.length - 1])) return false;
  let cur = el.parentElement;
  for (let i = tokens.length - 2; i >= 0; i--) {
    let hit = false;
    while (cur) {
      if (matchSimple(cur, tokens[i])) { hit = true; cur = cur.parentElement; break; }
      cur = cur.parentElement;
    }
    if (!hit) return false;
  }
  return true;
}

function findFirst(root, parts, stats) {
  for (let i = 0; i < root.children.length; i++) {
    const ch = root.children[i];
    if (stats) stats.visited++;
    for (let j = 0; j < parts.length; j++) if (matchCompound(ch, parts[j])) return ch;
    const hit = findFirst(ch, parts, stats);
    if (hit) return hit;
  }
  return null;
}

function collectAll(root, parts, out, stats) {
  for (let i = 0; i < root.children.length; i++) {
    const ch = root.children[i];
    if (stats) stats.visited++;
    for (let j = 0; j < parts.length; j++) {
      if (matchCompound(ch, parts[j])) { out.push(ch); break; }
    }
    collectAll(ch, parts, out, stats);
  }
}

class FakeEl {
  constructor(tag, attrs = {}, doc = null) {
    this.tagName = tag.toUpperCase();
    this.nodeType = 1;
    this.attrs = { ...attrs };
    this.children = [];
    this.parentElement = null;
    this.parentNode = null;
    this._ownerDoc = doc;
    this.style = { transform: '', order: '', left: '', top: '', opacity: '', visibility: '', width: '' };
    this.classList = {
      _s: new Set((attrs.class || '').split(/\s+/).filter(Boolean)),
      add: (c) => this.classList._s.add(c),
      remove: (c) => this.classList._s.delete(c),
      contains: (c) => this.classList._s.has(c),
    };
    this.textContent = attrs._text || '';
    this.isConnected = true;
    this.hidden = false;
  }
  appendChild(c) {
    c.parentElement = this;
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); }
  removeAttribute(k) { delete this.attrs[k]; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 260, bottom: 32, width: 260, height: 32 }; }
  matches(sel) { return splitTopLevelCommas(sel).some((p) => matchCompound(this, p)); }
  closest(sel) {
    for (let cur = this; cur; cur = cur.parentElement) if (cur.matches(sel)) return cur;
    return null;
  }
  contains(other) {
    for (let cur = other; cur; cur = cur.parentElement) if (cur === this) return true;
    return false;
  }
  querySelector(sel) {
    const q = this._ownerDoc?._stats;
    if (q) q.qs++;
    return findFirst(this, splitTopLevelCommas(sel), q);
  }
  querySelectorAll(sel) {
    const q = this._ownerDoc?._stats;
    if (q) q.qsa++;
    const out = [];
    collectAll(this, splitTopLevelCommas(sel), out, q);
    return out;
  }
  remove() {
    if (this.parentNode) {
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = this.parentElement = null;
    }
    this.isConnected = false;
  }
}

function makeDoc() {
  const stats = { qs: 0, docQs: 0, qsa: 0, visited: 0 };
  const doc = {
    _stats: stats,
    head: null,
    body: null,
    documentElement: null,
    createElement: (t) => new FakeEl(t, {}, doc),
    getElementById: (id) => findFirst(doc.head, [`#${id}`], stats) || findFirst(doc.body, [`#${id}`], stats),
    querySelector: (sel) => { stats.qs++; stats.docQs++; return findFirst(doc.body, splitTopLevelCommas(sel), stats); },
    querySelectorAll: (sel) => { stats.qsa++; const out = []; collectAll(doc.body, splitTopLevelCommas(sel), out, stats); return out; },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  doc.head = new FakeEl('head', {}, doc);
  doc.body = new FakeEl('body', {}, doc);
  doc.documentElement = new FakeEl('html', {}, doc);
  return { doc, stats };
}

// Reference oracle matching the pre-optimization readConversationsByProject behavior verbatim
function oracleReadConversationsByProject(doc, projects, summaries, untitledLabel) {
  const map = new Map(), p2p = new Map();
  for (const p of projects) {
    map.set(p.id, []);
    for (const k of p.pathKeys) { if (!p2p.has(k)) p2p.set(k, []); p2p.get(k).push(p.id); }
  }
  for (const [cid, s] of Object.entries(summaries)) {
    if (!cid || !HOST.isVisibleConversation(s)) continue;
    const matched = new Set(), tm = s.trajectoryMetadata, ann = s.annotations;
    const directPid = s.projectId || s.workspaceId || tm?.projectId || tm?.workspaceId || '';
    if (directPid && map.has(directPid)) matched.add(directPid);
    else for (const ws of Array.isArray(s.workspaces) ? s.workspaces : []) {
      for (const rawUri of typeof ws === 'string' ? [ws] : [ws?.workspaceFolderAbsoluteUri, ws?.gitRootAbsoluteUri, ws?.uri, ws?.path].filter(Boolean)) {
        const pids = p2p.get(HOST.normalizeUriKey(rawUri));
        if (pids) for (const pid of pids) matched.add(pid);
      }
    }
    if (!matched.size) continue;
    const esc = String(cid).replace(/["\\]/g, '\\$&');
    const nativeRow = doc.querySelector(`[data-testid="conversation-row-sidebar"][data-cascade-id="${esc}"]`);
    const stInfo = HOST.resolveWaitingState(s, nativeRow, cid, {}, {});
    const waiting = !!stInfo.waiting, waitingKind = stInfo.waitingKind || '';
    const running = !waiting && HOST.isRunningConversation(s, null, cid);
    const error = !waiting && !running && !!stInfo.error;
    const unread = !!(ann?.markedAsUnread || s.hasUnread);
    const item = {
      cascadeId: cid, title: String(ann?.title || s.summary || s.title || '').trim() || untitledLabel,
      updatedAt: HOST.parseTsMs(s.lastModifiedTime) || HOST.parseTsMs(s.updatedAt) || HOST.parseTsMs(s.createdTime) || 0,
      pinned: !!ann?.pinned, unread, conversationGroupId: String(ann?.conversationGroupId || ''),
      running, waiting, waitingKind, error, task: false, convState: '',
    };
    for (const pid of matched) map.get(pid).push(item);
  }
  for (const arr of map.values()) arr.sort((a, b) => (+b.pinned) - (+a.pinned) || b.updatedAt - a.updatedAt);
  return map;
}

// Reference oracle matching the pre-optimization colF behavior verbatim
function oracleColF(l, sk) {
  const isAln = (e) => !e || e.getAttribute('data-ag-owned') === '1' || e.getAttribute('data-ag-prism-theme-pack-owned') === '1' || ['ag-prism-partitions-root', 'ag-prism-sidebar-studio', 'ag-conv-drag-ghost', 'ag-conv-drop-line'].some((x) => e.classList.contains(x)) || !!e.closest?.('.ag-prism-partitions-root,.ag-prism-sidebar-studio,.ag-prism-sidebar-rail');
  const hdrS = '[data-testid="pinned-section-header"],[data-testid="project-header"],[data-testid="section-header"]';
  const isHdr = (e) => !!e && (['pinned-section-header', 'project-header', 'section-header'].includes(e.getAttribute('data-testid')) || ['main-section-header', 'pinned'].includes(e.getAttribute('data-sidebar-section-drop-id')) || !!e.querySelector?.(hdrS));
  const fWrap = (ce) => {
    let c = ce;
    while (c?.parentElement && c.parentElement !== l) {
      const p = c.parentElement;
      if (isAln(p) || isHdr(p) || p.querySelectorAll('[data-cascade-id]').length > 1) break;
      c = p;
    }
    return c;
  };
  const rTitle = (e, c) => {
    const s = c || e;
    return String(s.getAttribute('aria-label') || s.getAttribute('title') || s.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48) || String(c.getAttribute('data-cascade-id') || '').slice(0, 12);
  };
  const fa = (es, ks) => { for (const e of es) if (e) for (const k of ks) { const v = e.getAttribute(k); if (v) return v; } return ''; };
  const fGrpK = (p, it, ce, fi) => {
    if (it.getAttribute('data-pinned') === 'true' || ce.getAttribute('data-pinned') === 'true' || p.getAttribute('data-pinned-section') === 'true') return 'pinned';
    const s = p.closest('[data-sidebar-section-drop-id],[data-sidebar-section-id],[data-project-id],[data-section-id],[data-pinned-section="true"],[data-conv-group]');
    if (s) {
      if (s.getAttribute('data-pinned-section') === 'true') return 'pinned';
      const d = fa([s], ['data-sidebar-section-drop-id', 'data-sidebar-section-id', 'data-project-id', 'data-section-id', 'data-conv-group']);
      if (d) return `flow:${d}`;
    }
    const t = p.getAttribute('data-testid');
    return t ? `flow:${t}` : `flow:g${fi}`;
  };
  const ns = [...l.querySelectorAll('[data-cascade-id]')];
  const bp = new Map();
  let sq = 0;
  for (const ce of ns) {
    if (isAln(ce) || sk?.contains?.(ce)) continue;
    const cid = String(ce.getAttribute('data-cascade-id') || '').trim();
    if (!cid) continue;
    const w = fWrap(ce);
    const p = w?.parentElement;
    if (!w || !p || isHdr(w)) continue;
    const ni = [...(p.children || [])].indexOf(w);
    if (ni < 0) continue;
    let pm = bp.get(p);
    if (!pm) { pm = new Map(); bp.set(p, pm); }
    const gk = fGrpK(p, w, ce, ++sq);
    let g = pm.get(gk);
    if (!g) { g = { m: 'f', gk, ce: p, he: p, items: [] }; pm.set(gk, g); }
    if (!g.items.some((x) => x.cid === cid)) g.items.push({ el: w, cid, ce, ni, t: rTitle(w, ce) });
  }
  const out = [];
  for (const pm of bp.values()) for (const g of pm.values()) { g.items.sort((a, b) => a.ni - b.ni); out.push(g); }
  return out;
}

test('Ch17 readConversationsByProject & readProjects parity across duplicates, special IDs, hidden/replaced badges, empty & collapsed workspaces', () => {
  const { doc, stats } = makeDoc();
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  doc.body.appendChild(sb);

  // Add unrelated workbench nodes outside sidebar (must be completely skipped)
  const wb = doc.createElement('div');
  wb.setAttribute('data-testid', 'workbench-main');
  for (let i = 0; i < 200; i++) {
    const n = doc.createElement('div');
    n.setAttribute('data-cascade-id', `unrelated-${i}`);
    wb.appendChild(n);
  }
  doc.body.appendChild(wb);

  const projects = [
    { id: 'proj-a', name: 'Alpha', path: 'C:\\ws\\a' },
    { id: 'proj-b', name: 'Beta', path: 'C:\\ws\\b' },
    { id: 'proj-empty', name: 'Empty', path: 'C:\\ws\\empty' },
    { id: 'proj-collapsed', name: 'Collapsed', path: 'C:\\ws\\col' },
  ];

  // Header icons to exercise hdrMap pre-indexing
  const secA = doc.createElement('div'); secA.setAttribute('data-sidebar-section-drop-id', 'proj-a');
  const hA = doc.createElement('div'); hA.setAttribute('data-testid', 'project-header'); hA.setAttribute('data-project-icon', 'cloud'); hA.setAttribute('data-location-id', 'loc-1');
  secA.appendChild(hA);
  sb.appendChild(secA);

  const secB = doc.createElement('div'); secB.setAttribute('data-sidebar-section-drop-id', 'proj-b');
  const hB = doc.createElement('div'); hB.setAttribute('data-testid', 'project-header'); hB.setAttribute('data-project-icon', 'remote_control');
  secB.appendChild(hB);
  sb.appendChild(secB);

  const mkRow = (parent, cid, setup) => {
    const row = doc.createElement('button');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', cid);
    if (setup) setup(row);
    parent.appendChild(row);
    return row;
  };

  // Duplicate data-cascade-id: FIRST row has no badge, SECOND row has error badge -> must match FIRST (querySelector semantics)
  mkRow(secA, 'dup-cid');
  mkRow(secA, 'dup-cid', (r) => { const e = doc.createElement('span'); e.setAttribute('data-tone', 'error'); r.appendChild(e); });

  // Non-row decoy element with same data-cascade-id before real row -> must ignore decoy
  const decoy = doc.createElement('span'); decoy.setAttribute('data-cascade-id', 'decoy-cid'); secA.appendChild(decoy);
  mkRow(secA, 'decoy-cid', (r) => { const d = doc.createElement('span'); d.setAttribute('data-testid', 'attention-dot'); r.appendChild(d); });

  // Special characters requiring CSS escaping
  const specialId = 'cid "quote" \\slash:0[a]';
  mkRow(secA, specialId, (r) => { const q = doc.createElement('span'); q.setAttribute('aria-label', 'Waiting Question'); r.appendChild(q); });

  // Self-annotated row must NOT match descendant querySelectorAll
  mkRow(secA, 'self-attr', (r) => { r.setAttribute('data-status', 'question'); r.setAttribute('data-tone', 'error'); });

  // Hidden badge and .ag-cs-conv-state-badge must be ignored
  mkRow(secB, 'hidden-badge', (r) => {
    const hWrap = doc.createElement('span'); hWrap.hidden = true;
    const dot = doc.createElement('span'); dot.setAttribute('data-testid', 'attention-dot');
    hWrap.appendChild(dot); r.appendChild(hWrap);
    const owned = doc.createElement('span'); owned.classList.add('ag-cs-conv-state-badge');
    const err = doc.createElement('span'); err.setAttribute('data-tone', 'error');
    owned.appendChild(err); r.appendChild(owned);
  });

  // Valid Chinese aria-label question marker + visible error marker (question wins priority)
  mkRow(secB, 'zh-q-and-err', (r) => {
    const q = doc.createElement('span'); q.setAttribute('aria-label', '等待回复'); r.appendChild(q);
    const e = doc.createElement('span'); e.setAttribute('data-tone', 'error'); r.appendChild(e);
  });

  // Plain error marker
  mkRow(secB, 'err-only', (r) => { const e = doc.createElement('span'); e.setAttribute('data-tone', 'error'); r.appendChild(e); });

  // Summaries include missing DOM rows (collapsed workspace)
  const summaries = {
    'dup-cid': { summary: 'Dup', projectId: 'proj-a', lastModifiedTime: { seconds: 1760000100 }, annotations: { pinned: true } },
    'decoy-cid': { summary: 'Decoy', projectId: 'proj-a', lastModifiedTime: { seconds: 1760000200 } },
    [specialId]: { summary: 'Special', projectId: 'proj-a', lastModifiedTime: { seconds: 1760000300 } },
    'self-attr': { summary: 'SelfAttr', projectId: 'proj-a', lastModifiedTime: { seconds: 1760000400 } },
    'hidden-badge': { summary: 'Hidden', projectId: 'proj-b', lastModifiedTime: { seconds: 1760000500 } },
    'zh-q-and-err': { summary: 'ZhQ', projectId: 'proj-b', lastModifiedTime: { seconds: 1760000600 } },
    'err-only': { summary: 'ErrOnly', projectId: 'proj-b', lastModifiedTime: { seconds: 1760000700 } },
    'missing-dom-row': { summary: 'CollapsedChat', projectId: 'proj-collapsed', lastModifiedTime: { seconds: 1760000800 } },
  };

  const store = { getState: () => ({ trajectorySummaries: { summaries }, indexes: {} }), subscribe: () => () => {} };
  const services = { core: { projectManagementService: { projectsStateProvider: { getState: () => projects }, onDidAnyProjectChange: () => ({ dispose: () => {} }) } } };
  const win = { document: doc, location: { pathname: '/' }, addEventListener: () => {}, removeEventListener: () => {} };
  const bridge = HOST.createHostBridge({ win, doc, hostStore: store, hostServices: services, hostRouter: { navigate: () => {}, state: { location: { pathname: '/' } } }, hostClient: { updateConversationAnnotations: () => {}, deleteCascadeTrajectory: () => {} }, hostAgentMgr: { peek: () => null } });

  stats.qs = stats.docQs = stats.qsa = stats.visited = 0;
  const readProj = bridge.readProjects().projects;
  assert.equal(readProj.find((p) => p.id === 'proj-a')?.remoteKind, 'cloud', 'hdrMap must preserve cloud icon detection');
  assert.equal(readProj.find((p) => p.id === 'proj-b')?.remoteKind, 'remote_control', 'hdrMap must preserve remote_control detection');
  assert.equal(stats.docQs, 2, 'readProjects must do at most 1 doc sidebar lookup (plus 1 readProjOrder lookup)');
  assert.equal(stats.qsa, 1, 'readProjects must scan project sections in 1 qsa call');

  stats.qs = stats.docQs = stats.qsa = stats.visited = 0;
  const actual = bridge.readConversationsByProject(readProj, 'Untitled');
  const actualStats = { ...stats };
  const expected = oracleReadConversationsByProject(doc, readProj, summaries, 'Untitled');

  assert.deepStrictEqual([...actual.entries()], [...expected.entries()]);
  assert.equal(actualStats.qs, 1, 'readConversationsByProject must only query sidebar root once');
  assert.equal(actualStats.qsa, 4, 'readConversationsByProject must do 1 row index + 3 marker qsa calls');

  // Verify specific edge semantics explicitly
  const aItems = actual.get('proj-a');
  const bItems = actual.get('proj-b');
  assert.equal(aItems.find((x) => x.cascadeId === 'dup-cid').error, false, 'duplicate cid must bind to FIRST DOM row');
  assert.equal(aItems.find((x) => x.cascadeId === 'decoy-cid').waitingKind, 'approval');
  assert.equal(aItems.find((x) => x.cascadeId === specialId).waitingKind, 'question');
  assert.equal(aItems.find((x) => x.cascadeId === 'self-attr').waiting, false);
  assert.equal(aItems.find((x) => x.cascadeId === 'self-attr').error, false);
  assert.equal(bItems.find((x) => x.cascadeId === 'hidden-badge').waiting, false);
  assert.equal(bItems.find((x) => x.cascadeId === 'hidden-badge').error, false);
  assert.equal(bItems.find((x) => x.cascadeId === 'zh-q-and-err').waitingKind, 'question');
  assert.equal(bItems.find((x) => x.cascadeId === 'err-only').error, true);
  assert.deepStrictEqual(actual.get('proj-empty'), []);
  assert.equal(actual.get('proj-collapsed').length, 1);

  // Fallback when doc lacks querySelectorAll
  const noQsaDoc = {
    querySelector: (s) => doc.querySelector(s),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const fbBridge = HOST.createHostBridge({ win: { ...win, document: noQsaDoc }, doc: noQsaDoc, hostStore: store, hostServices: services });
  assert.deepStrictEqual([...fbBridge.readConversationsByProject(readProj, 'Untitled').entries()], [...expected.entries()]);

  bridge.dispose();
  fbBridge.dispose();
});

test('Ch31 colF O(N) parity across multi-workspace, duplicates, nested wrappers, ungrouped flow:gN, owned/header exclusions & orphan nodes', () => {
  const { doc, stats } = makeDoc();
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  doc.body.appendChild(sb);

  // Section 1: explicit project with duplicates & nested wrappers
  const sec1 = doc.createElement('div');
  sec1.setAttribute('data-project-id', 'proj-1');
  const hdr1 = doc.createElement('div');
  hdr1.setAttribute('data-testid', 'project-header');
  sec1.appendChild(hdr1);
  for (const cid of ['c-1', 'c-2', 'c-1', 'c-3']) {
    const outer = doc.createElement('div');
    const inner = doc.createElement('div');
    const row = doc.createElement('button');
    row.setAttribute('data-testid', 'conversation-row-sidebar');
    row.setAttribute('data-cascade-id', cid);
    row.textContent = `Title ${cid}`;
    inner.appendChild(row);
    outer.appendChild(inner);
    sec1.appendChild(outer);
  }
  // Owned decoy with data-cascade-id must be ignored by colF yet counted in parent subtree cid count
  const owned = doc.createElement('div');
  owned.setAttribute('data-ag-owned', '1');
  owned.setAttribute('data-cascade-id', 'owned-skip');
  sec1.appendChild(owned);
  sb.appendChild(sec1);

  // Section 2: pinned section + ungrouped anonymous containers (tests flow:gN numbering parity)
  const pinSec = doc.createElement('div');
  pinSec.setAttribute('data-pinned-section', 'true');
  for (const cid of ['p-1', 'p-2']) {
    const w = doc.createElement('div');
    const r = doc.createElement('button');
    r.setAttribute('data-cascade-id', cid);
    r.textContent = `Pinned ${cid}`;
    w.appendChild(r);
    pinSec.appendChild(w);
  }
  sb.appendChild(pinSec);

  const anon1 = doc.createElement('div');
  for (const cid of ['a-1', 'a-2']) {
    const r = doc.createElement('button');
    r.setAttribute('data-cascade-id', cid);
    r.textContent = `Anon ${cid}`;
    anon1.appendChild(r);
  }
  sb.appendChild(anon1);

  // Simulate React mid-flight anomaly: element listed inside querySelectorAll with broken parentElement
  const origQsa = sb.querySelectorAll.bind(sb);
  const orphan = doc.createElement('button');
  orphan.setAttribute('data-cascade-id', 'orphan-1');
  sb.querySelectorAll = (sel) => {
    const res = origQsa(sel);
    return sel === '[data-cascade-id]' ? [...res, orphan] : res;
  };

  const win = {
    document: doc,
    addEventListener: () => {},
    removeEventListener: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  const ctl = mountConvReorder({ window: win, document: doc });

  stats.qs = stats.qsa = stats.visited = 0;
  const actual = ctl.applyNow();
  assert.equal(stats.qsa, 1, 'colF must run only 1 querySelectorAll([data-cascade-id]) across entire sidebar');

  const expected = oracleColF(sb, null);
  assert.deepStrictEqual(actual, expected);

  // Mutate: simulate collapsing sec1 and re-mounting fresh nodes (no stale reference leaks or errors)
  sec1.remove();
  const resAfterCollapse = ctl.applyNow();
  assert.ok(resAfterCollapse.every((g) => g.gk !== 'flow:proj-1'));
  ctl.destroy();
});

test('Ch17 & Ch31 large-account scale guard: 1000 convs x 30 projects + 15000 workbench nodes stay linear', () => {
  const { doc, stats } = makeDoc();
  const sb = doc.createElement('div');
  sb.setAttribute('data-testid', 'conversation-list-sidebar');
  doc.body.appendChild(sb);

  // 15,000 unrelated workbench nodes
  const wb = doc.createElement('div');
  for (let i = 0; i < 15000; i++) wb.appendChild(doc.createElement('span'));
  doc.body.appendChild(wb);

  const projects = [];
  const summaries = {};
  let seq = 0;
  for (let p = 0; p < 30; p++) {
    const pid = `proj-${p}`;
    projects.push({ id: pid, name: `Project ${p}`, path: `C:\\ws\\p${p}` });
    const sec = doc.createElement('div');
    sec.setAttribute('data-sidebar-section-drop-id', pid);
    const hdr = doc.createElement('div');
    hdr.setAttribute('data-testid', 'project-header');
    sec.appendChild(hdr);
    const count = p < 10 ? 34 : 33; // total = 1000
    for (let c = 0; c < count; c++) {
      const cid = `cid-${seq++}`;
      const row = doc.createElement('button');
      row.setAttribute('data-testid', 'conversation-row-sidebar');
      row.setAttribute('data-cascade-id', cid);
      sec.appendChild(row);
      summaries[cid] = { summary: `Conv ${cid}`, projectId: pid, lastModifiedTime: { seconds: 1760000000 - seq } };
    }
    sb.appendChild(sec);
  }
  assert.equal(seq, 1000);

  const store = { getState: () => ({ trajectorySummaries: { summaries }, indexes: {} }), subscribe: () => () => {} };
  const services = { core: { projectManagementService: { projectsStateProvider: { getState: () => projects }, onDidAnyProjectChange: () => ({ dispose: () => {} }) } } };
  const win = {
    document: doc,
    location: { pathname: '/' },
    addEventListener: () => {},
    removeEventListener: () => {},
    localStorage: { getItem: () => null, setItem: () => {} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };

  const bridge = HOST.createHostBridge({ win, doc, hostStore: store, hostServices: services, hostRouter: { navigate: () => {}, state: { location: { pathname: '/' } } }, hostClient: { updateConversationAnnotations: () => {}, deleteCascadeTrajectory: () => {} }, hostAgentMgr: { peek: () => null } });
  const projs = bridge.readProjects().projects;
  stats.qs = stats.docQs = stats.qsa = stats.visited = 0;
  const byProj = bridge.readConversationsByProject(projs, 'Untitled');
  assert.equal([...byProj.values()].reduce((s, a) => s + a.length, 0), 1000);
  assert.equal(stats.docQs, 1);
  assert.equal(stats.qs, 1);
  assert.equal(stats.qsa, 4);
  assert.ok(stats.visited < 10000, `Expected linear sidebar-scoped DOM visits < 10000, got ${stats.visited}`);
  bridge.dispose();

  const ctl = mountConvReorder({ window: win, document: doc });
  stats.qs = stats.qsa = stats.visited = 0;
  const groups = ctl.applyNow();
  assert.equal(groups.length, 30);
  assert.equal(stats.qsa, 1);
  assert.ok(stats.visited < 5000, `Expected linear colF DOM visits < 5000, got ${stats.visited}`);
  ctl.destroy();
});
