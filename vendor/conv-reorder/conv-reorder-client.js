// Obsidian Prism -- Ch31 Sidebar Conversation Drag-to-Reorder (vendor/conv-reorder/conv-reorder-client.js)
// Dual-mode lossless reorder (0 React DOM moves): Flow CSS order + AGY 2.42.0 virtual canvas translateY remapping.
// Pure DOM APIs only, pure ASCII CSS, zero parent-selector hazards, 100% --ag-prism-*/host tokens, 5 cross-theme DOM markers.
(function (root) {
'use strict';
const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
if (!G) return;
const STYLE_ID = 'ag-prism-conv-reorder-css', STORAGE_KEY = 'ag_prism_conv_order_v1';
const DRAG_THRESHOLD_PX = 5, EDGE_ZONE_PX = 36, CLICK_SUPPRESS_MS = 180;
const MAX_GROUPS = 64, MAX_IDS_PER_GROUP = 120, MAX_TOTAL_IDS = 600, STALE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SIDEBAR_SEL = '[data-testid="conversation-list-sidebar"]', CID_SEL = '[data-cascade-id]', OWNED_A = 'data-ag-owned';
const NO_TR = 'translate:no,data-no-translate:true,data-ag-localization-skip:true,data-agy-no-translate:true,data-antigravity-zh-skip:1,data-ag-no-i18n:1,data-agi18n-ignore:true,data-ag-owned:1'.split(',').map((s) => s.split(':'));
const BLOCK_HDR_SEL = '[data-testid="pinned-section-header"],[data-testid="project-header"],[data-testid="section-header"]';
const ALIEN_SEL = '.ag-prism-partitions-root,.ag-prism-sidebar-studio,.ag-prism-sidebar-rail';
const SUB_CTRL_SEL = 'button,input,textarea,select,[role="menu"],[role="menuitem"],[data-testid*="delete"],[data-testid*="more"],[data-testid*="pin"],[data-testid*="stop"]';

// Minimal native monochrome grayscale defaults (0 AI-slop neon; cleanly overridable by Borealis / external themes)
const REORDER_CSS = [
  '[data-ag-conv-flow-container="1"]{display:flex;flex-direction:column;}',
  '[data-ag-conv-dragging="1"],.ag-conv-dragging{opacity:.42!important;transition:opacity .12s ease;}',
  '[data-ag-conv-drop-target="1"]{box-shadow:inset 0 0 0 1px var(--ag-prism-border-subtle,rgba(148,163,184,.22));border-radius:var(--ag-cs-r-md,8px);}',
  '[data-ag-conv-drop-before="1"]{box-shadow:inset 0 2px 0 0 var(--ag-prism-text-secondary,var(--foreground,#9ca3af));}',
  '[data-ag-conv-drop-after="1"]{box-shadow:inset 0 -2px 0 0 var(--ag-prism-text-secondary,var(--foreground,#9ca3af));}',
  '.ag-conv-drop-line{position:fixed;z-index:10003;height:2px;border-radius:2px;background:var(--ag-prism-text-secondary,var(--foreground,#9ca3af));pointer-events:none;}',
  '.ag-conv-drag-ghost{position:fixed;z-index:10004;max-width:240px;padding:5px 10px;border-radius:8px;background:var(--ag-prism-bg-popover,var(--popover,rgba(24,24,27,.92)));border:1px solid var(--ag-prism-border-default,var(--border,rgba(255,255,255,.14)));box-shadow:0 8px 22px -10px rgba(0,0,0,.45);color:var(--ag-prism-text-primary,var(--foreground,#f4f4f5));font:500 12px/1.35 var(--font-sans,system-ui,sans-serif);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;transform:translate3d(12px,-50%,0);}',
  '.ag-conv-sr-live{position:fixed;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;pointer-events:none;}',
  '@media (prefers-reduced-motion:reduce){[data-ag-conv-dragging="1"],.ag-conv-dragging{transition:none!important;}}',
].join('\n');

const isFn = (v) => typeof v === 'function';
const ga = (e, k) => (e && isFn(e.getAttribute) ? e.getAttribute(k) : null);
const sa = (e, k, v) => { if (e && isFn(e.setAttribute) && ga(e, k) !== String(v)) e.setAttribute(k, String(v)); };
const ra = (e, k) => { if (e && isFn(e.removeAttribute) && e.hasAttribute?.(k)) e.removeAttribute(k); };
const sf = (fn) => { try { return fn(); } catch { return undefined; } };
const markOwned = (el) => { if (el && isFn(el.setAttribute)) for (let i = 0; i < NO_TR.length; i += 1) el.setAttribute(NO_TR[i][0], NO_TR[i][1]); return el; };
const normKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 96);

function parseTranslateY(el) {
  const raw = String(el?.style?.transform || ga(el, 'style') || '');
  const m = raw.match(/translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/i);
  return m ? Number(m[1]) : null;
}

function replaceTranslateY(rawTransform, nextY) {
  const yStr = `translateY(${Math.round(Number(nextY) * 100) / 100}px)`;
  const cur = String(rawTransform || '').trim();
  if (!cur) return yStr;
  return /translateY\(\s*-?\d+(?:\.\d+)?px\s*\)/i.test(cur) ? cur.replace(/translateY\(\s*-?\d+(?:\.\d+)?px\s*\)/i, yStr) : `${cur} ${yStr}`;
}

// Slot-preserving merge: brand-new unseen conversations stay in their native slot (e.g. top),
// while all known saved UUIDs fill their relative slots in user-defined order.
function computeOrderedList(items, savedIds) {
  if (!Array.isArray(items) || items.length <= 1) return Array.isArray(items) ? [...items] : [];
  if (!Array.isArray(savedIds) || !savedIds.length) return [...items];
  const rank = new Map();
  for (let i = 0; i < savedIds.length; i += 1) { const id = String(savedIds[i] || '').trim(); if (id && !rank.has(id)) rank.set(id, i); }
  const known = items.filter((it) => rank.has(it.cid)).sort((a, b) => rank.get(a.cid) - rank.get(b.cid));
  if (known.length <= 1) return [...items];
  const out = new Array(items.length);
  for (let i = 0, ki = 0; i < items.length; i += 1) out[i] = rank.has(items[i].cid) ? known[ki++] : items[i];
  return out;
}

function isOwnedOrAlien(el) {
  if (!el) return true;
  if (ga(el, OWNED_A) === '1') return true;
  const cl = el.classList;
  if (cl && (cl.contains('ag-prism-partitions-root') || cl.contains('ag-prism-sidebar-studio') || cl.contains('ag-conv-drag-ghost') || cl.contains('ag-conv-drop-line'))) return true;
  return Boolean(el.closest?.(ALIEN_SEL));
}

function isHeaderLike(el) {
  if (!el) return false;
  const tid = ga(el, 'data-testid') || '', drop = ga(el, 'data-sidebar-section-drop-id') || '';
  if (tid === 'pinned-section-header' || tid === 'project-header' || tid === 'section-header' || drop === 'main-section-header' || drop === 'pinned') return true;
  return Boolean(el.querySelector?.(BLOCK_HDR_SEL));
}

function findVirtualCanvas(listEl) {
  if (!listEl?.children) return null;
  const kids = [...listEl.children];
  let directTy = 0;
  for (let i = 0; i < kids.length; i += 1) if (kids[i] && !isOwnedOrAlien(kids[i]) && parseTranslateY(kids[i]) !== null) directTy += 1;
  if (directTy >= 2) return listEl;
  for (let i = 0; i < kids.length; i += 1) {
    const ch = kids[i];
    if (!ch || isOwnedOrAlien(ch) || !ch.children) continue;
    let tyCount = 0;
    for (let j = 0; j < ch.children.length; j += 1) {
      const gc = ch.children[j];
      if (gc && !isOwnedOrAlien(gc) && parseTranslateY(gc) !== null) {
        tyCount += 1;
        if (tyCount >= 2 || gc.querySelector?.(CID_SEL) || ga(gc, 'data-cascade-id')) return ch;
      }
    }
  }
  return null;
}

const readRowTitle = (el, cidEl) => {
  const src = cidEl || el;
  return String(ga(src, 'aria-label') || ga(src, 'title') || src?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48) || String(ga(cidEl, 'data-cascade-id') || '').slice(0, 12);
};

const isEditable = (el) => {
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || ga(el, 'contenteditable') === 'true') return true;
  return Boolean(el.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"]'));
};

function mountConvReorder(opts = {}) {
  const win = opts.window || opts.root || (typeof window !== 'undefined' ? window : G);
  const doc = opts.document || opts.doc || win?.document || (typeof document !== 'undefined' ? document : null);
  const nowFn = isFn(opts.now) ? opts.now : () => Date.now();
  const storage = opts.storage || sf(() => win?.localStorage) || null;
  const virtualMeta = new WeakMap(), managedFlow = new Set(), managedVirt = new Set(), unsubs = [];

  let dead = false, enabled = true, applying = false, store = { v: 1, groups: {} };
  let styleEl = null, liveEl = null, drag = null, ghostEl = null, lineEl = null, dropRowEl = null, dropTargetEl = null;
  let scrollRaf = 0, scrollListEl = null, scrollSpeed = 0, moveRaf = 0, pendingMove = null, applyRaf = 0;
  let suppressClickUntil = 0, sidebarMo = null, observedSidebar = null, lastGroups = [];

  function enforceLimits(st) {
    const entries = Object.entries(st.groups || {})
      .filter(([, g]) => g && Array.isArray(g.ids) && g.ids.length > 1)
      .sort((a, b) => (Number(b[1].updatedAt) || 0) - (Number(a[1].updatedAt) || 0));
    const next = {};
    let total = 0;
    for (let i = 0; i < entries.length && i < MAX_GROUPS; i += 1) {
      const [gk, g] = entries[i], room = Math.max(0, MAX_TOTAL_IDS - total);
      if (room < 2) break;
      const ids = g.ids.slice(0, Math.min(MAX_IDS_PER_GROUP, room)), seen = {};
      for (let j = 0; j < ids.length; j += 1) seen[ids[j]] = Number(g.seen?.[ids[j]]) || Number(g.updatedAt) || nowFn();
      next[gk] = { ids, seen, updatedAt: Number(g.updatedAt) || nowFn() };
      total += ids.length;
    }
    return { v: 1, groups: next };
  }

  function readStorage() {
    const empty = { v: 1, groups: {} };
    if (!storage || !isFn(storage.getItem)) return empty;
    const raw = sf(() => storage.getItem(STORAGE_KEY)), parsed = raw && typeof raw === 'string' ? sf(() => JSON.parse(raw)) : null;
    if (!parsed || typeof parsed !== 'object' || !parsed.groups || typeof parsed.groups !== 'object') return empty;
    const groups = {}, tNow = nowFn();
    for (const [gk, ent] of Object.entries(parsed.groups)) {
      if (!gk || !ent || !Array.isArray(ent.ids)) continue;
      const ids = [], seen = {}, rawSeen = ent.seen && typeof ent.seen === 'object' ? ent.seen : {};
      for (const rawId of ent.ids) {
        const id = String(rawId || '').trim();
        if (!id || seen[id]) continue;
        const ts = Number(rawSeen[id]) || Number(ent.updatedAt) || tNow;
        if (tNow - ts > STALE_TTL_MS) continue;
        ids.push(id); seen[id] = ts;
        if (ids.length >= MAX_IDS_PER_GROUP) break;
      }
      if (ids.length > 1) groups[gk] = { ids, seen, updatedAt: Number(ent.updatedAt) || tNow };
    }
    return enforceLimits({ v: 1, groups });
  }

  function saveStorage() {
    store = enforceLimits(store);
    if (storage && isFn(storage.setItem)) sf(() => storage.setItem(STORAGE_KEY, JSON.stringify(store)));
  }

  function ensureStyle() {
    if (dead || !doc?.createElement) return null;
    let st = isFn(doc.getElementById) ? doc.getElementById(STYLE_ID) : doc.querySelector?.(`#${STYLE_ID}`);
    if (!st) {
      st = markOwned(doc.createElement('style'));
      st.id = STYLE_ID; st.textContent = REORDER_CSS;
      (doc.head || doc.documentElement || doc.body)?.appendChild?.(st);
    } else if (st.textContent !== REORDER_CSS) st.textContent = REORDER_CSS;
    return (styleEl = st);
  }

  function announce(msg) {
    if (dead || !doc?.body || !msg) return;
    if (!liveEl || liveEl.isConnected === false) {
      liveEl = markOwned(doc.createElement('div'));
      liveEl.className = 'ag-conv-sr-live';
      liveEl.setAttribute('role', 'status'); liveEl.setAttribute('aria-live', 'polite');
      doc.body.appendChild(liveEl);
    }
    liveEl.textContent = String(msg);
  }

  function resolveVirtualHeaderKey(el) {
    const drop = ga(el, 'data-sidebar-section-drop-id') || ga(el.querySelector?.('[data-sidebar-section-drop-id]'), 'data-sidebar-section-drop-id') || '';
    if (drop === 'pinned' || ga(el, 'data-testid') === 'pinned-section-header' || el.querySelector?.('[data-testid="pinned-section-header"]')) return 'pinned';
    const proj = ga(el, 'data-testid') === 'project-header' || el.matches?.('[data-testid="project-header"]') ? el : el.querySelector?.('[data-testid="project-header"]');
    if (proj) return `proj:${drop || ga(proj, 'data-project-id') || ga(el, 'data-project-id') || normKey(proj.textContent) || 'project'}`;
    const sec = ga(el, 'data-testid') === 'section-header' || el.matches?.('[data-testid="section-header"]') ? el : el.querySelector?.('[data-testid="section-header"]');
    if (sec || drop === 'main-section-header') return `sec:${ga(sec, 'data-section-id') || drop || 'main'}`;
    return drop ? `grp:${drop}` : '';
  }

  function collectVirtualGroups(canvas) {
    const entries = [], kids = [...(canvas?.children || [])];
    for (let i = 0; i < kids.length; i += 1) {
      const ch = kids[i];
      if (!ch || isOwnedOrAlien(ch)) continue;
      const curY = parseTranslateY(ch);
      if (curY === null) continue;
      const prev = virtualMeta.get(ch);
      let nativeY = curY;
      if (prev && prev.appliedY !== null && Math.abs(curY - prev.appliedY) < 0.01) nativeY = prev.nativeY;
      else virtualMeta.set(ch, { nativeY: curY, appliedY: null, origTransform: prev?.origTransform ?? String(ch.style?.transform || '') });
      const cidEl = ga(ch, 'data-cascade-id') ? ch : ch.querySelector?.(CID_SEL);
      const cid = String(ga(cidEl, 'data-cascade-id') || '').trim();
      const hdr = !cid || isHeaderLike(ch);
      entries.push({ idx: i, el: ch, nativeY, cid: hdr ? '' : cid, cidEl: hdr ? null : cidEl, headerKey: hdr ? resolveVirtualHeaderKey(ch) : '' });
    }
    entries.sort((a, b) => (a.nativeY - b.nativeY) || (a.idx - b.idx));
    const groups = [], byKey = new Map();
    let activeHdr = 'default';
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      if (e.headerKey) { activeHdr = e.headerKey; continue; }
      if (!e.cid) continue;
      const isPin = ga(e.el, 'data-pinned') === 'true' || ga(e.cidEl, 'data-pinned') === 'true' || ga(e.el, 'data-testid') === 'pinned-conversation-row';
      const exP = ga(e.el, 'data-project-id') || ga(e.cidEl, 'data-project-id') || ga(e.el, 'data-conv-group') || '';
      const groupKey = isPin ? 'pinned' : (exP ? `proj:${exP}` : activeHdr);
      let grp = byKey.get(groupKey);
      if (!grp) { grp = { mode: 'virtual', groupKey, containerEl: canvas, highlightEl: canvas, items: [] }; byKey.set(groupKey, grp); groups.push(grp); }
      grp.items.push({ el: e.el, cid: e.cid, cidEl: e.cidEl, nativeY: e.nativeY, title: readRowTitle(e.el, e.cidEl) });
    }
    return groups;
  }

  function resolveFlowWrapper(cidEl, listEl) {
    let cur = cidEl;
    while (cur && cur.parentElement && cur.parentElement !== listEl) {
      const p = cur.parentElement;
      if (isOwnedOrAlien(p) || isHeaderLike(p)) break;
      const cidsInP = p.querySelectorAll?.(CID_SEL);
      if (cidsInP && cidsInP.length > 1) return cur;
      cur = p;
    }
    return cur;
  }

  function resolveFlowGroupKey(parentEl, itemEl, cidEl, fallbackIdx) {
    if (ga(itemEl, 'data-pinned') === 'true' || ga(cidEl, 'data-pinned') === 'true' || ga(parentEl, 'data-pinned-section') === 'true') return 'pinned';
    const sec = parentEl.closest?.('[data-sidebar-section-drop-id],[data-project-id],[data-section-id],[data-pinned-section="true"],[data-conv-group]');
    if (sec) {
      if (ga(sec, 'data-pinned-section') === 'true') return 'pinned';
      const d = ga(sec, 'data-sidebar-section-drop-id') || ga(sec, 'data-project-id') || ga(sec, 'data-section-id') || ga(sec, 'data-conv-group');
      if (d) return `flow:${d}`;
    }
    const tid = ga(parentEl, 'data-testid');
    return tid ? `flow:${tid}` : `flow:g${fallbackIdx}`;
  }

  function collectFlowGroups(listEl, skipRoot) {
    const cidNodes = [...(listEl?.querySelectorAll?.(CID_SEL) || [])], byParent = new Map();
    let gSeq = 0;
    for (let i = 0; i < cidNodes.length; i += 1) {
      const cidEl = cidNodes[i];
      if (!cidEl || isOwnedOrAlien(cidEl) || (skipRoot && skipRoot.contains?.(cidEl))) continue;
      const cid = String(ga(cidEl, 'data-cascade-id') || '').trim();
      if (!cid) continue;
      const wrapper = resolveFlowWrapper(cidEl, listEl), parentEl = wrapper?.parentElement;
      if (!wrapper || !parentEl || isHeaderLike(wrapper)) continue;
      const nativeIdx = [...(parentEl.children || [])].indexOf(wrapper);
      if (nativeIdx < 0) continue;
      let pMap = byParent.get(parentEl);
      if (!pMap) { pMap = new Map(); byParent.set(parentEl, pMap); }
      const groupKey = resolveFlowGroupKey(parentEl, wrapper, cidEl, ++gSeq);
      let grp = pMap.get(groupKey);
      if (!grp) { grp = { mode: 'flow', groupKey, containerEl: parentEl, highlightEl: parentEl, items: [] }; pMap.set(groupKey, grp); }
      if (!grp.items.some((x) => x.cid === cid)) grp.items.push({ el: wrapper, cid, cidEl, nativeIdx, title: readRowTitle(wrapper, cidEl) });
    }
    const out = [];
    for (const pMap of byParent.values()) for (const grp of pMap.values()) { grp.items.sort((a, b) => a.nativeIdx - b.nativeIdx); out.push(grp); }
    return out;
  }

  function collectAllGroups() {
    const listEl = doc?.querySelector?.(SIDEBAR_SEL);
    if (!listEl) return [];
    const vCanvas = findVirtualCanvas(listEl), groups = [];
    if (vCanvas) groups.push(...collectVirtualGroups(vCanvas));
    groups.push(...collectFlowGroups(listEl, vCanvas));
    return groups;
  }

  function applyGroup(grp) {
    const ent = store.groups[grp.groupKey], tNow = nowFn();
    let dirty = false;
    if (ent && Array.isArray(ent.ids)) {
      const liveSet = new Set(grp.items.map((x) => x.cid));
      for (const id of liveSet) if (ent.seen && ent.seen[id] !== undefined) ent.seen[id] = tNow;
      const nextIds = ent.ids.filter((id) => {
        if (liveSet.has(id)) return true;
        if (grp.mode === 'flow' && liveSet.size > 0) { dirty = true; return false; }
        if (tNow - (Number(ent.seen?.[id]) || Number(ent.updatedAt) || tNow) > STALE_TTL_MS) { dirty = true; return false; }
        return true;
      });
      if (dirty) {
        if (nextIds.length <= 1) delete store.groups[grp.groupKey];
        else { ent.ids = nextIds; const ns = {}; for (const id of nextIds) ns[id] = ent.seen?.[id] || tNow; ent.seen = ns; }
      }
    }
    const ordered = computeOrderedList(grp.items, store.groups[grp.groupKey]?.ids || null);
    const changed = ordered.some((it, i) => it.cid !== grp.items[i].cid);

    if (grp.mode === 'virtual') {
      const n = grp.items.length, slotYs = grp.items.map((it) => it.nativeY);
      const rowH = new Map();
      let allH = n > 0;
      for (let i = 0; i < n; i += 1) {
        const el = grp.items[i].el, r = el.getBoundingClientRect?.();
        const h = (r && Number.isFinite(r.height) && r.height > 0) ? r.height : (Number(el.offsetHeight) > 0 ? Number(el.offsetHeight) : 0);
        if (h > 0) rowH.set(grp.items[i].cid, h);
        else allH = false;
      }
      let contiguous = allH && n > 1, gapSum = 0, gapCnt = 0;
      if (contiguous) {
        for (let i = 0; i < n - 1; i += 1) {
          const diff = (slotYs[i + 1] - slotYs[i]) - rowH.get(grp.items[i].cid);
          if (diff < -1.5 || diff > 16) { contiguous = false; break; }
          gapSum += Math.max(0, diff); gapCnt += 1;
        }
      }
      const gap = gapCnt > 0 ? (gapSum / gapCnt) : 0;
      let accY = n > 0 ? slotYs[0] : 0;
      for (let i = 0; i < ordered.length; i += 1) {
        const it = ordered[i], targetY = contiguous ? accY : slotYs[i];
        if (contiguous) accY += (rowH.get(it.cid) || 0) + gap;
        const rec = virtualMeta.get(it.el) || { nativeY: it.nativeY, appliedY: null, origTransform: String(it.el.style?.transform || '') };
        if (changed) {
          const nextTf = replaceTranslateY(it.el.style?.transform || rec.origTransform, targetY);
          if (it.el.style && it.el.style.transform !== nextTf) it.el.style.transform = nextTf;
          sa(it.el, 'data-ag-conv-reordered', '1');
          rec.appliedY = targetY; virtualMeta.set(it.el, rec); managedVirt.add(it.el);
        } else if (rec.appliedY !== null || ga(it.el, 'data-ag-conv-reordered') === '1') {
          if (it.el.style) it.el.style.transform = replaceTranslateY(it.el.style.transform || rec.origTransform, rec.nativeY);
          ra(it.el, 'data-ag-conv-reordered'); rec.appliedY = null; virtualMeta.set(it.el, rec);
        }
      }
    } else {
      const parentEl = grp.containerEl, kids = [...(parentEl.children || [])];
      if (changed) {
        ensureStyle(); sa(parentEl, 'data-ag-conv-flow-container', '1'); managedFlow.add(parentEl);
        const groupSet = new Set(grp.items.map((x) => x.el)), slotIdxs = grp.items.map((it) => it.nativeIdx);
        for (let k = 0; k < kids.length; k += 1) {
          if (!groupSet.has(kids[k]) && kids[k]?.style) { if (kids[k].style.order !== String(k)) kids[k].style.order = String(k); sa(kids[k], 'data-ag-conv-order-managed', '1'); }
        }
        for (let i = 0; i < ordered.length; i += 1) {
          const ord = String(slotIdxs[i]);
          if (ordered[i].el.style && ordered[i].el.style.order !== ord) ordered[i].el.style.order = ord;
          sa(ordered[i].el, 'data-ag-conv-reordered', '1');
        }
      } else if (ga(parentEl, 'data-ag-conv-flow-container') === '1') {
        for (let i = 0; i < grp.items.length; i += 1) { if (grp.items[i].el.style) grp.items[i].el.style.order = ''; ra(grp.items[i].el, 'data-ag-conv-reordered'); }
        if (!kids.some((c) => ga(c, 'data-ag-conv-reordered') === '1')) {
          for (let k = 0; k < kids.length; k += 1) if (ga(kids[k], 'data-ag-conv-order-managed') === '1') { if (kids[k].style) kids[k].style.order = ''; ra(kids[k], 'data-ag-conv-order-managed'); }
          ra(parentEl, 'data-ag-conv-flow-container');
        }
      }
    }
    if (dirty) saveStorage();
    return ordered;
  }

  function applyAllGroups() {
    if (dead || !enabled) return [];
    applying = true;
    try {
      lastGroups = collectAllGroups();
      for (let i = 0; i < lastGroups.length; i += 1) applyGroup(lastGroups[i]);
      bindSidebarObserver();
      return lastGroups;
    } finally { applying = false; }
  }

  function scheduleApply() {
    if (dead || !enabled || applying) return;
    if (!isFn(win?.requestAnimationFrame)) { applyAllGroups(); return; }
    if (!applyRaf) applyRaf = win.requestAnimationFrame(() => { applyRaf = 0; if (!dead && enabled) applyAllGroups(); });
  }

  function bindSidebarObserver() {
    const listEl = doc?.querySelector?.(SIDEBAR_SEL);
    if (!listEl) { if (sidebarMo) { sf(() => sidebarMo.disconnect()); sidebarMo = null; observedSidebar = null; } return; }
    if (observedSidebar === listEl && sidebarMo) return;
    if (sidebarMo) sf(() => sidebarMo.disconnect());
    observedSidebar = listEl;
    const MO = win?.MutationObserver || G.MutationObserver;
    if (!isFn(MO)) return;
    sidebarMo = new MO((muts) => {
      if (dead || applying || !enabled) return;
      if (Array.isArray(muts) && muts.length && !muts.some((m) => (m.type === 'childList' || (m.type === 'attributes' && m.attributeName === 'style')) && !isOwnedOrAlien(m.target))) return;
      scheduleApply();
    });
    sf(() => sidebarMo.observe(listEl, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] }));
  }

  function commitReorder(groupKey, srcCid, targetCid, before, fallbackOrderedIds = null) {
    if (!groupKey || !srcCid || !targetCid || srcCid === targetCid) return false;
    const grp = collectAllGroups().find((g) => g.groupKey === groupKey);
    if (!grp || (grp.items.length < 2 && !(Array.isArray(fallbackOrderedIds) && fallbackOrderedIds.includes(srcCid)))) return false;
    const prevEnt = store.groups[groupKey];
    let curOrdered = computeOrderedList(grp.items, prevEnt?.ids || null).map((x) => x.cid);
    if (curOrdered.indexOf(srcCid) < 0 || curOrdered.indexOf(targetCid) < 0) {
      const seed = [];
      const addSeed = (list) => {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i += 1) { const id = String(list[i] || '').trim(); if (id && !seed.includes(id)) seed.push(id); }
      };
      addSeed(prevEnt?.ids);
      addSeed(fallbackOrderedIds);
      addSeed(curOrdered);
      curOrdered = seed;
    }
    const fromIdx = curOrdered.indexOf(srcCid), toIdx0 = curOrdered.indexOf(targetCid);
    if (fromIdx < 0 || toIdx0 < 0 || fromIdx === toIdx0) return false;
    curOrdered.splice(fromIdx, 1);
    const toIdx = curOrdered.indexOf(targetCid);
    curOrdered.splice(before ? toIdx : toIdx + 1, 0, srcCid);
    const liveSet = new Set(curOrdered), merged = [...curOrdered];
    if (grp.mode === 'virtual') {
      if (prevEnt && Array.isArray(prevEnt.ids)) for (const oldId of prevEnt.ids) if (!liveSet.has(oldId)) { liveSet.add(oldId); merged.push(oldId); }
      if (Array.isArray(fallbackOrderedIds)) for (const snapId of fallbackOrderedIds) if (snapId && !liveSet.has(snapId)) { liveSet.add(snapId); merged.push(snapId); }
    }
    const tNow = nowFn(), seen = {};
    for (const id of merged) seen[id] = curOrdered.includes(id) ? tNow : (Number(prevEnt?.seen?.[id]) || tNow);
    store.groups[groupKey] = { ids: merged.slice(0, MAX_IDS_PER_GROUP), seen, updatedAt: tNow };
    saveStorage(); applyAllGroups();
    return true;
  }

  function stopAutoScroll() { scrollSpeed = 0; scrollListEl = null; if (scrollRaf) { sf(() => win?.cancelAnimationFrame?.(scrollRaf)); scrollRaf = 0; } }
  function stepAutoScroll() {
    scrollRaf = 0;
    if (dead || !drag?.active || !scrollListEl || !scrollSpeed) return;
    sf(() => { scrollListEl.scrollTop = (scrollListEl.scrollTop || 0) + scrollSpeed; });
    if (isFn(win?.requestAnimationFrame)) scrollRaf = win.requestAnimationFrame(stepAutoScroll);
  }
  function updateEdgeScroll(cy) {
    const listEl = doc?.querySelector?.(SIDEBAR_SEL), r = listEl?.getBoundingClientRect?.();
    if (!r || r.height <= 0) { stopAutoScroll(); return; }
    let speed = 0;
    if (cy >= r.top && cy < r.top + EDGE_ZONE_PX) speed = -Math.max(3, Math.round(((r.top + EDGE_ZONE_PX - cy) / EDGE_ZONE_PX) * 10));
    else if (cy <= r.bottom && cy > r.bottom - EDGE_ZONE_PX) speed = Math.max(3, Math.round(((cy - (r.bottom - EDGE_ZONE_PX)) / EDGE_ZONE_PX) * 10));
    if (!speed) { stopAutoScroll(); return; }
    scrollListEl = listEl; scrollSpeed = speed;
    if (!scrollRaf && isFn(win?.requestAnimationFrame)) scrollRaf = win.requestAnimationFrame(stepAutoScroll);
  }

  function clearDropRow() { if (dropRowEl) { ra(dropRowEl, 'data-ag-conv-drop-before'); ra(dropRowEl, 'data-ag-conv-drop-after'); dropRowEl = null; } }
  function setDropRow(el, before) {
    if (dropRowEl && dropRowEl !== el) clearDropRow();
    dropRowEl = el || null;
    if (!dropRowEl) return;
    ra(dropRowEl, before ? 'data-ag-conv-drop-after' : 'data-ag-conv-drop-before');
    sa(dropRowEl, before ? 'data-ag-conv-drop-before' : 'data-ag-conv-drop-after', '1');
  }
  function setDropTarget(el) { if (dropTargetEl === el) return; if (dropTargetEl) ra(dropTargetEl, 'data-ag-conv-drop-target'); dropTargetEl = el || null; if (dropTargetEl) sa(dropTargetEl, 'data-ag-conv-drop-target', '1'); }
  function hideDropLine() { if (lineEl) { sf(() => lineEl.remove?.()); lineEl = null; } }
  function showDropLine(left, top, width) {
    if (!doc?.body) return;
    if (!lineEl) { lineEl = markOwned(doc.createElement('div')); lineEl.className = 'ag-conv-drop-line'; doc.body.appendChild(lineEl); }
    if (lineEl.style) Object.assign(lineEl.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.max(40, Math.round(width))}px` });
  }
  function cancelMoveRaf() { if (moveRaf) { sf(() => win?.cancelAnimationFrame?.(moveRaf)); moveRaf = 0; } pendingMove = null; }
  function clearVisuals() {
    cancelMoveRaf(); stopAutoScroll(); clearDropRow(); setDropTarget(null); hideDropLine();
    if (drag?.srcEl) { ra(drag.srcEl, 'data-ag-conv-dragging'); drag.srcEl.classList?.remove?.('ag-conv-dragging'); }
    if (ghostEl) { sf(() => ghostEl.remove?.()); ghostEl = null; }
  }
  function cancelDrag() { clearVisuals(); drag = null; }

  function resolveDragStart(target) {
    if (!target || !enabled || dead) return null;
    if (doc?.querySelector?.('.ag-pp-drag-ghost,[data-testid="pointer-drag-shield"]')) return null;
    if (target.closest?.(`[data-ag-owned="1"],${BLOCK_HDR_SEL},${ALIEN_SEL},input,textarea,select,[contenteditable="true"]`)) return null;
    const listEl = target.closest?.(SIDEBAR_SEL);
    const cidEl = listEl ? target.closest?.(CID_SEL) : null;
    if (!cidEl) return null;
    // Allow dragging when cidEl itself is a <button> or wraps an <a>, but ignore nested action buttons inside the row
    const subCtrl = target.closest?.(SUB_CTRL_SEL);
    if (subCtrl && subCtrl !== cidEl && cidEl.contains?.(subCtrl)) return null;
    const cid = String(ga(cidEl, 'data-cascade-id') || '').trim();
    if (!cid) return null;
    for (const grp of collectAllGroups()) {
      const hit = grp.items.find((it) => it.cid === cid);
      if (hit && grp.items.length >= 2) {
        const orderedSnapshot = computeOrderedList(grp.items, store.groups[grp.groupKey]?.ids || null).map((x) => x.cid);
        return { cid, srcEl: hit.el, groupKey: grp.groupKey, mode: grp.mode, highlightEl: grp.highlightEl, title: hit.title, orderedSnapshot };
      }
    }
    return null;
  }

  function hitTestSameGroup(cy) {
    if (!drag) return null;
    const grp = collectAllGroups().find((g) => g.groupKey === drag.groupKey);
    if (!grp || !grp.items.length) return null;
    let best = null, bestDist = Infinity;
    for (let i = 0; i < grp.items.length; i += 1) {
      const it = grp.items[i];
      if (it.cid === drag.cid) continue;
      const r = it.el.getBoundingClientRect?.();
      if (!r || r.height <= 0) continue;
      const dist = (cy >= r.top && cy <= r.bottom) ? 0 : Math.min(Math.abs(cy - r.top), Math.abs(cy - r.bottom));
      if (dist <= 28 && dist < bestDist) { bestDist = dist; best = { item: it, before: cy < r.top + r.height / 2, rect: r, highlightEl: grp.highlightEl }; }
    }
    return best;
  }

  function flushMove() {
    moveRaf = 0;
    const mv = pendingMove; pendingMove = null;
    if (dead || !drag || !drag.active || !mv) return;
    ensureStyle();
    if (!ghostEl && doc?.body) {
      sa(drag.srcEl, 'data-ag-conv-dragging', '1'); drag.srcEl.classList?.add?.('ag-conv-dragging');
      ghostEl = markOwned(doc.createElement('div')); ghostEl.className = 'ag-conv-drag-ghost'; ghostEl.textContent = drag.title;
      doc.body.appendChild(ghostEl);
    }
    if (ghostEl?.style) { ghostEl.style.left = `${Math.round(mv.cx)}px`; ghostEl.style.top = `${Math.round(mv.cy)}px`; }
    updateEdgeScroll(mv.cy);
    const hit = hitTestSameGroup(mv.cy);
    drag.drop = hit;
    setDropTarget(hit ? hit.highlightEl : drag.highlightEl);
    if (!hit) { clearDropRow(); hideDropLine(); }
    else { setDropRow(hit.item.el, hit.before); showDropLine(hit.rect.left + 6, hit.before ? hit.rect.top : hit.rect.bottom, Math.max(60, hit.rect.width - 12)); }
  }

  function onPointerDown(ev) {
    if (dead || !enabled || !ev || (ev.button !== undefined && ev.button !== 0)) return;
    const cand = resolveDragStart(ev.target);
    if (cand) drag = { ...cand, startX: Number(ev.clientX) || 0, startY: Number(ev.clientY) || 0, active: false, drop: null };
  }
  function onPointerMove(ev) {
    if (dead || !drag || !ev) return;
    const cx = Number(ev.clientX) || 0, cy = Number(ev.clientY) || 0;
    if (!drag.active) { if (Math.hypot(cx - drag.startX, cy - drag.startY) <= DRAG_THRESHOLD_PX) return; drag.active = true; }
    ev.preventDefault?.();
    pendingMove = { cx, cy };
    if (!isFn(win?.requestAnimationFrame)) { flushMove(); return; }
    if (!moveRaf) moveRaf = win.requestAnimationFrame(flushMove);
  }
  function onPointerUp(ev) {
    if (!drag) return;
    if (drag.active && Number.isFinite(ev?.clientX) && Number.isFinite(ev?.clientY)) { cancelMoveRaf(); pendingMove = { cx: ev.clientX, cy: ev.clientY }; flushMove(); }
    const d = drag, drop = d.drop;
    clearVisuals(); drag = null;
    if (!d.active) return;
    suppressClickUntil = nowFn() + CLICK_SUPPRESS_MS;
    if (drop?.item) commitReorder(d.groupKey, d.cid, drop.item.cid, drop.before, d.orderedSnapshot);
  }
  function onClickCapture(ev) {
    if (suppressClickUntil && nowFn() <= suppressClickUntil) { suppressClickUntil = 0; ev?.preventDefault?.(); ev?.stopPropagation?.(); }
  }
  function onKeyDown(ev) {
    if (dead || !enabled || !ev) return;
    if (ev.key === 'Escape' && drag) { ev.preventDefault?.(); cancelDrag(); return; }
    if (!ev.altKey || !ev.shiftKey || ev.ctrlKey || ev.metaKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
    const focusNode = ev.target || doc?.activeElement;
    if (!focusNode || isEditable(focusNode)) return;
    const cidEl = focusNode.closest?.(CID_SEL);
    if (!cidEl || !cidEl.closest?.(SIDEBAR_SEL)) return;
    const cid = String(ga(cidEl, 'data-cascade-id') || '').trim();
    const grp = cid ? collectAllGroups().find((g) => g.items.some((x) => x.cid === cid)) : null;
    if (!grp || grp.items.length < 2) return;
    const ordered = computeOrderedList(grp.items, store.groups[grp.groupKey]?.ids || null);
    const idx = ordered.findIndex((x) => x.cid === cid), delta = ev.key === 'ArrowUp' ? -1 : 1, nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ordered.length) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    ev.stopImmediatePropagation?.();
    if (commitReorder(grp.groupKey, cid, ordered[nextIdx].cid, delta < 0)) announce(`${ordered[idx].title} ${nextIdx + 1}/${ordered.length}`);
  }

  function restoreAllDom() {
    applying = true;
    try {
      for (const el of managedVirt) {
        const rec = virtualMeta.get(el);
        if (rec && el?.style) el.style.transform = replaceTranslateY(el.style.transform || rec.origTransform, rec.nativeY);
        if (rec) rec.appliedY = null;
        ra(el, 'data-ag-conv-reordered');
      }
      managedVirt.clear();
      for (const parentEl of managedFlow) {
        ra(parentEl, 'data-ag-conv-flow-container');
        for (const ch of parentEl?.children || []) {
          if (ga(ch, 'data-ag-conv-reordered') === '1' || ga(ch, 'data-ag-conv-order-managed') === '1') {
            if (ch.style) ch.style.order = '';
            ra(ch, 'data-ag-conv-reordered'); ra(ch, 'data-ag-conv-order-managed');
          }
        }
      }
      managedFlow.clear();
    } finally { applying = false; }
  }

  function pruneStale(liveIdsByGroup = null) {
    const tNow = nowFn();
    let removed = 0;
    for (const [gk, ent] of Object.entries(store.groups)) {
      if (!ent || !Array.isArray(ent.ids)) { delete store.groups[gk]; continue; }
      const liveSet = liveIdsByGroup?.[gk] ? new Set(liveIdsByGroup[gk]) : null;
      const kept = ent.ids.filter((id) => {
        if (liveSet && !liveSet.has(id)) { removed += 1; return false; }
        if (tNow - (Number(ent.seen?.[id]) || Number(ent.updatedAt) || tNow) > STALE_TTL_MS) { removed += 1; return false; }
        return true;
      });
      if (kept.length <= 1) delete store.groups[gk];
      else { ent.ids = kept; const ns = {}; for (const id of kept) ns[id] = ent.seen?.[id] || tNow; ent.seen = ns; }
    }
    if (removed > 0) saveStorage();
    return removed;
  }

  function bind(target, type, fn, cap) {
    if (!target || !isFn(target.addEventListener)) return;
    target.addEventListener(type, fn, cap);
    unsubs.push(() => sf(() => target.removeEventListener(type, fn, cap)));
  }

  store = readStorage();
  ensureStyle();
  bind(doc, 'pointerdown', onPointerDown, false);
  bind(win, 'pointermove', onPointerMove, false);
  bind(win, 'pointerup', onPointerUp, false);
  bind(win, 'pointercancel', cancelDrag, false);
  bind(win, 'blur', cancelDrag, false);
  bind(win, 'click', onClickCapture, true);
  bind(doc, 'keydown', onKeyDown, true);
  applyAllGroups();

  return {
    sync(cfg) {
      if (dead) return;
      enabled = !(cfg && (cfg.convReorder === 'off' || cfg.convReorder === false));
      if (!enabled) { cancelDrag(); restoreAllDom(); return; }
      ensureStyle(); applyAllGroups();
    },
    destroy() {
      if (dead) return;
      dead = true; cancelDrag();
      if (applyRaf) { sf(() => win?.cancelAnimationFrame?.(applyRaf)); applyRaf = 0; }
      if (sidebarMo) { sf(() => sidebarMo.disconnect()); sidebarMo = null; observedSidebar = null; }
      while (unsubs.length) sf(unsubs.pop());
      restoreAllDom();
      if (styleEl) { sf(() => styleEl.remove?.()); styleEl = null; }
      if (liveEl) { sf(() => liveEl.remove?.()); liveEl = null; }
    },
    applyNow: applyAllGroups,
    reorderById: commitReorder,
    getOrder: (gk) => (store.groups[gk] ? [...store.groups[gk].ids] : []),
    getAllOrders: () => Object.fromEntries(Object.entries(store.groups).map(([k, v]) => [k, [...v.ids]])),
    pruneStale,
    getStatus: () => ({ status: dead ? 'destroyed' : (enabled ? 'active' : 'off'), groups: Object.keys(store.groups).length }),
    getDebugState: () => ({ destroyed: dead, enabled, activeDrag: Boolean(drag?.active), groupCount: lastGroups.length }),
  };
}

const factory = Object.freeze({ mountConvReorder, parseTranslateY, replaceTranslateY, computeOrderedList, STORAGE_KEY, MAX_GROUPS, MAX_IDS_PER_GROUP, STALE_TTL_MS });
G.__agPrismConvReorderFactory = factory;
if (typeof window !== 'undefined' && window && window !== G) window.__agPrismConvReorderFactory = factory;
if (typeof module === 'object' && module.exports) module.exports = factory;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
