// Read-only /btw & side-panel cascadeId resolver (Ch13)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, require('./telemetry-speed-card.js'));
  else {
    const a = factory(root, root?.__agCsTelemetrySpeedCard);
    if (root) root.__agCsSideQuestionCid = a;
    if (typeof window < 'u' && window && window !== root) window.__agCsSideQuestionCid = a;
  }
})(typeof globalThis < 'u' ? globalThis : window, function (R, scD) {
'use strict';
const G = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i, TR = /^side[_-]?question__([0-9a-f-]{36})$/i, DR = /^draft$/i, ti = (s) => `[data-testid="${s}"]`;
const SQ = ti('side-question-panel'), CV = ti('conversation-view'), AX = ti('aux-pane-split'), BD = '[data-side-panel-body]', CA = 'data-cascade-id', TA = 'data-tab-id', SK = '__agPrismSqStoreRef';
const SS = 'panel,conversation,tab-conversation,tab-content,tab-composer'.split(',').map((k) => ti('side-question-' + k)) + ',' + 'conversation,content,composer'.split(',').map((k) => ti('subagent-tab-' + k)) + ',' + BD;
const SC = SS + ',[data-side-panel-focus-scope="true"]', FM = ti('aux-pane-floating-composer') + ',.agy-floating-composer-pill', CS = `[${CA}]`;
const at = (e, k) => e?.getAttribute?.(k) || '', qs = (e, s) => e?.querySelector?.(s) || null, qa = (e, s) => [...(e?.querySelectorAll?.(s) || [])], cl = (e, s) => e?.closest?.(s) || null;
const tr = (v) => (typeof v === 'string' ? v.trim() : ''), iS = (v) => typeof v?.getState === 'function', ag = (v) => (G.test((v = tr(v))) ? v : null);
const hC = (e, c) => !!(e?.classList?.contains?.(c) || ` ${e?.className || ''} `.includes(` ${c} `)), sc = (w) => w?.__agCsTelemetrySpeedCard || R?.__agCsTelemetrySpeedCard || scD;
const iF = (n) => { try { return !!(n && cl(n, FM) && !cl(n, SS)); } catch { return !1; } }, iP = (n) => { try { return !!n && !iF(n) && !!cl(n, SC); } catch { return !1; } };
const vC = (e) => ag(at(e, CA) || at(qs(e, CS), CA)), uC = (w) => ag(sc(w)?.extractUrlCid?.(w)), cO = (n, w, d) => [(d ||= n?.ownerDocument || w?.document || (typeof document < 'u' ? document : null)), w || d?.defaultView || (typeof window < 'u' ? window : R)];
const vi = (e) => { for (let c = e, i = 0; c && i < 16; c = c.parentElement, i++) if (c.isConnected === !1 || c.hidden || c.inert || c.hasAttribute?.('hidden') || c.hasAttribute?.('inert') || at(c, 'aria-hidden') === 'true' || c.style?.display === 'none' || c.style?.visibility === 'hidden' || hC(c, 'hidden')) return !1; return !!e; };
const gF = (e) => { const r = e && typeof e === 'object' && e[Object.keys(e).find((k) => /^__react(?:Fiber|Container)\$/.test(k))]; return r && typeof r === 'object' ? r.current || r.stateNode?.current || r : null; };
const fS = (f) => { for (const k of ['memoizedProps', 'pendingProps']) { const s = f?.[k]?.store || f?.[k]?.value?.store; if (iS(s)) return s; } for (let c = f?.dependencies?.firstContext, i = 0; c && i < 16; c = c.next, i++) if (iS(c.memoizedValue?.store)) return c.memoizedValue.store; };
const sS = (w, s, m) => { if (w) try { Object.defineProperty(w, SK, { value: s ? { r: typeof WeakRef < 'u' ? new WeakRef(s) : s, t: Date.now() } : { missAt: m }, configurable: !0, writable: !0 }); } catch {} };
const lC = (st) => { const l = st?.multiConvoLayout, f = l?.focusedPaneId; let p = ag(f); for (const q = l?.rootNode ? [l.rootNode] : []; q.length; ) { const x = q.pop(), c = ag(x?.cascadeId); if (c && (x.id === f || c === f)) return c; p ||= c; x?.children && q.length < 128 && q.push(...x.children); } return p || null; };
const gS = (d, w, h) => {
  const nw = Date.now(), ca = w?.[SK]; let s = [w?.__agPrismStoreRef, R?.__agPrismStoreRef, ca].map((r) => (r?.r && (!r.t || nw - r.t < 15e3) ? (r.r.deref?.() ?? r.r) : null)).find(iS);
  if (!s && !(ca?.missAt && nw - ca.missAt < 5e3)) {
    const sn = new WeakSet(), q = [h, d?.getElementById?.('root'), d?.body].map(gF).filter(Boolean);
    for (const f of q) { if (sn.has(f)) continue; sn.add(f); if ((s = fS(f))) break; for (const n of [f.return, f.child, f.sibling]) n && !sn.has(n) && q.length < 400 && q.push(n); }
    sS(w, s, s ? 0 : nw);
  }
  return s || null;
};
const fM = (n, w, d, stI, ps = '[data-tiling-pane]') => {
  [d, w] = cO(n, w, d); if (!d && !w) return null;
  const s0 = sc(w), cc = (e) => vC(e) || ag(s0?.readReactCid?.(e)); let h;
  if (stI !== void 0 && (h = cc(qs(cl(n, ps), CV)))) return h;
  if (stI === void 0) for (const e of [cl(n, CV), qs(cl(n, ps), CV), d?.activeElement && cl(d.activeElement, CV)]) if (e && !iP(e) && vi(e) && (h = cc(e))) return h;
  const ac = d ? qa(d, CV).filter((e) => e?.isConnected !== !1 && !iP(e)) : [];
  if (stI === void 0) { const vs = new Set(ac.filter(vi).map(cc).filter(Boolean)); if (vs.size === 1) return [...vs][0]; }
  const st = stI === null ? null : (stI || gS(d, w, n || ac[0])?.getState?.());
  if (st && typeof st === 'object' && (h = lC(st))) return h;
  const vw = new Set(ac.map(cc).filter(Boolean)); return vw.size === 1 ? [...vw][0] : (vw.size <= 1 ? uC(w) : null);
};
const rI = (n, w, d) => {
  if (!n || iF(n)) return; const bx = cl(n, SC); if (!bx) return; [d, w] = cO(n, w, d);
  const bd = cl(bx, BD) || bx, sqP = cl(n, SQ), an = cl(n, CS), tb = cl(n, `${SQ},${ti('side-question-tab-content')},${ti('subagent-tab-content')}`);
  const dv = (e) => e && vi(e) && !cl(e, CV) && ag(at(e, CA)), dc = (an && (an === bd || an === bx || bd.contains?.(an)) && dv(an)) || ((tb || sqP) && qa(tb || sqP, CS).map(dv).find(Boolean));
  if (dc) return dc; let mC;
  for (let f = gF(sqP) || gF(tb) || gF(bx), i = 0; f && i < 48; f = f.return, i++) {
    const dm = f.stateNode?.nodeType === 1 ? f.stateNode : null; if (dm && (dm.matches?.(`${AX},${CV}`) || (dm !== bd && !bd.contains?.(dm)))) break;
    const st = fS(f); st && sS(w, st);
    for (const p of [f.memoizedProps, f.pendingProps]) {
      const sq = p?.sideQuestionView || p?.content?.sideQuestionView, h = ag(sq?.cascadeId || p?.subagentId || p?.childConversationId); if (h) return h;
      const c = ag(p?.cascadeId); if (c) { const rf = ag(p?.parentCascadeId || p?.parentConversationId) || (mC ??= fM(bx, w, d, null, `[data-tiling-pane],${AX}`) || ''); if (rf && rf.toLowerCase() !== c.toLowerCase()) return c; }
    }
    if (dm === bd) break;
  }
  const ss = qa(cl(bx, AX) || d, '[data-side-panel-strip]').filter(vi), sp = ss.find((e) => bd.parentElement?.contains?.(e)) || ss[0];
  if (sp) {
    const pT = (sl, nT) => { for (const e of qa(sp, sl)) { if (!vi(e) || (nT && hC(e, 'bg-transparent'))) continue; const t = cl(e, `[${TA}],[id^="side_question__"],[id^="side-question__"]`) || qs(e, `[${TA}]`), id = tr(t && sp.contains?.(t) ? at(t, TA) || at(t, 'id') : at(e, 'id')); if (id) return id; } };
    const sC = ag((pT('[aria-selected="true"],[data-active="true"],[data-state="active"]') || tr(at(sp, 'data-active-tab-id')) || pT('.bg-secondary', !0) || '').match(TR)?.[1]); if (sC) return sC;
  }
  const st = gS(d, w, bx)?.getState?.(); if (!st || typeof st !== 'object') return;
  const sl = st.sidePanelV2 || st.sidePanel, cm = fM(bx, w, d, st, `[data-tiling-pane],${AX}`);
  if (sl) {
    const ps = sl.conversationPanes || {}, op = Object.values(ps).filter((p) => p?.tabs?.length && p.isOpen !== !1), pj = /[?&]project=([^&#]+)/.exec(w?.location?.search || '')?.[1];
    const pn = (cm && (ps[cm] || ps[cm.toLowerCase()])) || (pj && sl.newConversationPanes?.[pj]) || (op.length === 1 && op[0]) || sl.homePane || sl;
    const ts = Array.isArray(pn?.tabs) ? pn.tabs : [], ai = tr(pn?.activeTabId), t = ai ? ts.find((x) => x?.id === ai || x?.tabId === ai) : ts.length === 1 ? ts[0] : null;
    const ct = t?.content, sq = ct?.sideQuestionView || t?.sideQuestionView, tp = '' + (ct?.type || t?.type || ''), ti0 = tr(t?.id || t?.tabId || ai);
    if (sq || tp === 'sideQuestionView' || /^side[_-]?question__/i.test(ti0)) {
      const sI = tr(sq?.cascadeId), h = !DR.test(sI) && (ag(sI) || ag(ti0.match(TR)?.[1])); if (h) return h;
      if (DR.test(sI) || /^side[_-]?question__draft$/i.test(ti0)) return null;
    }
    if (/subagent/i.test(tp + at(bx, 'data-testid'))) return ag(ct?.subagentView?.cascadeId || t?.subagentId);
  }
  const sqC = tr(cm && st.sideQuestion?.states && (st.sideQuestion.states[cm] || st.sideQuestion.states[cm.toLowerCase()])?.cascadeId);
  return sqC && !DR.test(sqC) ? ag(sqC) : null;
};
return { SIDE_CONTAINER_SEL: SC, STORE_CACHE_KEY: SK, isSidePanelNode: iP, isFloatingMainComposer: iF, resolveSideCascadeId: (n, w, d) => { try { return rI(n, w, d) || null; } catch { return null; } }, resolveMainCascadeId: (n, w, d) => { try { return fM(n, w, d) || null; } catch { return null; } } };
});
