// Optional Independent Speed Card (#speed-card) & Bottom-Bar Metrics Helper (Channel 13)
(function (R, F) {
  const A = F(R); if (R) R.__agCsTelemetrySpeedCard = A;
  if (typeof window < 'u' && window && window !== R) window.__agCsTelemetrySpeedCard = A;
  if (typeof module === 'object' && module.exports) module.exports = A;
})(typeof globalThis < 'u' ? globalThis : typeof window < 'u' ? window : this, function (G) {
'use strict';
const MS = new Set('auto|five|week|speed|ttft|cache|tokens|context'.split('|')), EX = [['winTps', 'speed-win-tps'], ['sessTps', 'speed-sess-tps'], ['cacheHit', 'speed-cache']];
const LT = Object.freeze(Object.fromEntries('zh-CN:吞吐速率|首字延迟|最近速率|5 步滑窗速率|全程速率|缓存命中~zh-TW:吞吐速率|首字延遲|最近速率|5 步滑窗速率|全程速率|快取命中~en:Throughput|TTFT|Latest Rate|5-Step Window|Session TPS|Cache Hit~ja:スループット|初回応答|最新速度|5ステップ速度|セッション平均|キャッシュ命中~ko:처리 속도|첫 토큰 지연|최근 속도|5단계 이동 속도|세션 평균 속도|캐시 적중률~es:Rendimiento|TTFT|Velocidad rec.|Ventana 5 pasos|TPS sesión|Aciertos caché~fr:Débit|TTFT|Dernier débit|Fenêtre 5 étapes|Débit session|Taux de cache~de:Durchsatz|TTFT|Akt. Rate|5-Schritt-Rate|Sitzungsrate|Cache-Treffer~tr:Verim|TTFT|Son Hız|5 Adım Hızı|Oturum Hızı|Önbellek İsabeti~vi:Thông lượng|TTFT|Tốc độ gần nhất|Cửa sổ 5 bước|TPS phiên|Trúng Cache~pt-BR:Vazão|TTFT|Taxa recente|Janela 5 etapas|TPS da sessão|Taxa de cache~ru:Скорость|TTFT|Последн.|Окно 5 шагов|TPS сессии|Кэш'.split('~').map((x) => { const i = x.indexOf(':'), [speedHeading, ttft, latestRate, winTps, sessTps, cacheHit] = x.slice(i + 1).split('|'); return [x.slice(0, i), Object.freeze({ speedHeading, ttft, latestRate, winTps, sessTps, cacheHit })]; })));
const LC = Object.freeze(Object.keys(LT)), tq = (n, t) => ('' + (n?.tagName || '')).toUpperCase() === t, iN = (v) => typeof v === 'number' && Number.isFinite(v), iO = (v) => !!(v && typeof v === 'object'), st = (e, v) => { const s = '' + v; e && e.textContent !== s && (e.textContent = s); }, gA = (e, k) => e?.getAttribute?.(k), kd = (e) => e?.children || e?.childNodes || [];
const fI = (r, id) => (!r || !id ? null : r.getElementById?.(id) || r.querySelector?.('#' + id) || [...kd(r)].reduce((a, c) => a || (c?.nodeType === 1 && (c.id === id || gA(c, 'id') === id ? c : fI(c, id))), null));
const fD = (dl, dd, k) => dl?.querySelector?.(`dt[data-sc-i18n="${k}"]`) || (tq(dd?.previousElementSibling, 'DT') ? dd.previousElementSibling : null) || (() => { const ks = kd(dl); for (let i = 1; i < ks.length; i++) if (ks[i] === dd && tq(ks[i - 1], 'DT')) return ks[i - 1]; return null; })();
const LM = { ja: 'ja', jp: 'ja', japanese: 'ja', ko: 'ko', kr: 'ko', korean: 'ko', es: 'es', spanish: 'es', fr: 'fr', french: 'fr', de: 'de', german: 'de', tr: 'tr', turkish: 'tr', 'türkçe': 'tr', turkce: 'tr', vi: 'vi', vietnamese: 'vi', pt: 'pt-BR', ru: 'ru', russian: 'ru' };
const nL = (r, w) => {
  const cl = (v) => ('' + (v || '')).trim(), lc = (v) => cl(v).toLowerCase().replace(/_/g, '-'); let o = cl(r), s = lc(o);
  if (!s || s === 'auto') { const nv = (w || G)?.navigator; o = cl(nv?.languages?.[0] || nv?.language); s = lc(o); }
  if (!s || s === 'auto') return 'en'; const ic = (w || G)?.__agCsI18nCore; if (typeof ic?.normalizeLanguage === 'function') return ic.normalizeLanguage(o, 'en');
  return /^(?:yue(?:-|$)|zh-yue|.*cantonese)/.test(s) ? 'zh-CN' : /^(?:zh-(?:tw|hant|hk|mo)|tw$|hant$)/.test(s) ? 'zh-TW' : /^zh/.test(s) ? 'zh-CN' : /^portugu/.test(s) ? 'pt-BR' : /^ti[eế]ng[\s-]*vi[eệ]t/.test(s) ? 'vi' : /^русск/.test(s) ? 'ru' : LM[s.split('-')[0]] || 'en';
};
const lI = (r, w) => LC.indexOf(nL(r, w)), gL = (x, w) => (iO(x) ? { ...(LT[nL(x.lang || x.language, w)] || LT.en), ...x } : LT[nL(x, w)] || LT.en);
const ensR = (doc, sc, lb) => {
  if (!doc || !sc) return null;
  const t = gL(lb), dl = sc.querySelector?.('dl') || [...kd(sc)].find((n) => tq(n, 'DL')) || sc.appendChild(doc.createElement('dl')), ttft = fI(sc, 'ttft'), latestRate = fI(sc, 'latest-rate'), rows = { ttft, latestRate };
  t.ttft && st(fD(dl, ttft, 'ttft'), t.ttft); t.latestRate && st(fD(dl, latestRate, 'latestRate'), t.latestRate);
  for (const [k, id] of EX) { let dd = fI(sc, id), dt = dd ? fD(dl, dd, k) : null; dd || ((dt = doc.createElement('dt')), (dd = doc.createElement('dd')), dd.setAttribute('id', id), (dd.id = id), st(dd, '—'), dl.appendChild(dt), dl.appendChild(dd)); dt && t[k] && (dt.setAttribute('data-sc-i18n', k), st(dt, t[k])); rows[k] = dd; }
  return { dl, rows };
};
const brk = (r) => (!r ? 0 : r === 2 || r === '2' || /^(?:critical|severe|high)$/.test(r) ? 2 : r === 1 || r === '1' || r === !0 || /^(?:warn|warning|mild)$/.test(r) ? 1 : typeof r === 'object' ? (r.broken === !1 || r.level === 0 ? 0 : r.level === 2 || /^(?:critical|severe)$/.test(r.severity) || r.severe === !0 || (iN(r.drop) && r.drop >= 0.35) ? 2 : 1) : 0);
const syncSC = (sr, sn, lb, h) => {
  if (!sr) return null; const sc = fI(sr, 'speed-card'), doc = h?.doc || sc?.ownerDocument || sr.ownerDocument || (typeof document < 'u' ? document : null);
  doc && sc && ensR(doc, sc, lb);
  const sp = iO(sn?.speed) ? sn.speed : {}, fn = (k) => typeof h?.[k] === 'function' && h[k], fS = fn('fmtSec') || ((v) => `${v.toFixed(2)}s`), fT = fn('fmtTps') || ((v) => `${v.toFixed(1)} tok/s`), fP = fn('fmtPct') || ((v) => `${(v > 1 && v <= 100 ? v : v * 100).toFixed(1)}%`);
  const wT = sp.windowTps ?? sp.tps, sT = sp.sessionTps, lT = sp.latestTps, tf = iN(sp.ttftSeconds) && sp.ttftSeconds >= 0 ? sp.ttftSeconds : null, co = iO(sp.cache) ? sp.cache : null, hr = co?.latestHitRate ?? co?.hitRate ?? sp.cacheHitRate, sf = (id, v) => { const e = fI(sc || sr, id); e && st(e, v); return e; };
  sf('ttft', tf != null ? fS(tf) : '—'); sf('latest-rate', iN(lT) && lT > 0 ? fT(lT) : '—'); sf('speed-win-tps', iN(wT) && wT > 0 ? fT(wT) : '—'); sf('speed-sess-tps', iN(sT) && sT > 0 ? fT(sT) : '—');
  const ce = sf('speed-cache', iN(hr) && hr >= 0 ? fP(hr) : '—'); if (ce) { const w = brk(co?.latestBreak ?? sp.cacheBreak); w === 1 || w === 2 ? ce.setAttribute?.('data-warn', w) : ce.removeAttribute?.('data-warn'); }
  return { sCard: sc, ttftSec: tf, latestTps: iN(lT) ? lT : null, winTps: iN(wT) ? wT : null, sessTps: iN(sT) ? sT : null, hitRate: iN(hr) ? hr : null };
};
const pM = (r) => { const ps = typeof r === 'string' ? (r.trim() ? r.split(',') : 0) : Array.isArray(r) ? r : r instanceof Set ? [...r] : 0; if (!ps) return null; const o = new Set(); for (const x of ps) { const k = ('' + (x || '')).trim().toLowerCase(); MS.has(k) && o.add(k); } return o.size ? o : null; };
const GRE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, RMRE = /^(?:ssh|remote|wsl|dev-container):/i, RMTI = /\[(?:SSH|WSL|Dev Container|Tunnel|Codespaces)(?::|\]|\s)/i;
const iLE = (s) => !!(s && (s.connection === 'local-estimate' || s.source === 'local-estimate')), tMs = (v, fb = NaN) => { if (iN(v)) return v; const t = Date.parse(v || ''); return iN(t) ? t : fb; };
const iVS = (cid, sn, pv) => { if (!iO(sn)) return !1; const r = sn.speed?.conversationId; if (r && r !== cid) return !1; if (iO(pv)) { const sE = iLE(sn); if (sE !== iLE(pv)) return !sE; } const a = tMs(sn.speed?.context?.sampledAt), b = tMs(pv?.speed?.context?.sampledAt); return !(sn.speed && iN(a) && iN(b) && a < b); };
const QCL = /claude|anthropic|sonnet|opus|haiku|gpt|openai|\bo[134]\b|(?:^|[-_\s])3p(?:$|[-_\s])|third[-_\s]?party/i, QGM = /gemini|google|neon|carbon|hydrogen|argon|helium|orchestrator|wtu|pro|flash/i;
const qPK = (g) => { const m = (t) => (QCL.test(t) ? 'claude' : QGM.test(t) ? 'gemini' : ''); return m([g.id, g.groupId, g.name, g.label, g.displayName, g.windows?.['5h']?.id, g.windows?.weekly?.id].filter(Boolean).join(' ')) || (g.description && m(g.description)) || ('' + (g.id || '')).trim(); };
const uWin = (w) => !!(w && w.available === !0 && w.disabled !== !0 && (w.remaining != null || w.amount != null)), pWin = (a, b) => { if (!uWin(b)) return a || b; if (!uWin(a)) return b; const ar = tMs(a.resetAt), br = tMs(b.resetAt); return iN(ar) && iN(br) && ar !== br ? (br > ar ? b : a) : b.remaining != null && (a.remaining == null || b.remaining <= a.remaining) ? b : a; };
const qNm = (k, f) => (k === 'claude' ? 'Claude / GPT' : k === 'gemini' ? 'Gemini' : f);
const normQG = (gs) => {
  if (!Array.isArray(gs) || !gs.length) return gs; const mp = new Map(); let ch = !1;
  for (const g of gs) {
    if (!iO(g)) { ch = !0; continue; } const k = qPK(g), nm = qNm(k, g.name), ng = k && (g.id !== k || g.name !== nm) ? { ...g, id: k, name: nm } : g; ng !== g && (ch = !0);
    const rk = k || Symbol(), pv = mp.get(rk); if (!pv) { mp.set(rk, ng); continue; } ch = !0; const w = { ...(pv.windows || {}) };
    for (const wk of ['5h', 'weekly']) { const pw = pWin(pv.windows?.[wk], ng.windows?.[wk]); pw && (w[wk] = pw); }
    mp.set(rk, { ...pv, name: qNm(pv.id, pv.name || ng.name), description: pv.description || ng.description || '', windows: w });
  }
  return ch ? [...mp.values()] : gs;
};
const syncQG = (s, box, fr = !1) => {
  if (!iO(s) || iLE(s)) return s; const isM = typeof box?.get === 'function', qc = s.quotaContext || '', cur = isM ? box.qg : box.q; let cQc = isM ? (box.quotaContext || '') : (cur?.qc || '');
  qc && cQc && qc !== cQc && (isM ? (box.clear(), delete box.qg) : (box.q = null), cQc = '');
  const hG = Array.isArray(s.groups) && s.groups.length > 0, ng = hG ? normQG(s.groups) : s.groups, qt = tMs(s.quotaUpdatedAt, 0), c2 = isM ? box.qg : box.q, cGs = c2?.gs && normQG(c2.gs);
  c2 && cGs !== c2.gs && (c2.gs = cGs);
  const setQ = (q0, s0, g0) => (isM ? (box.qg = { qt: q0, iso: s0, gs: g0 }) : (box.q = { qc: qc || cQc, qt: q0, iso: s0, gs: g0 })), mQ = () => (s.groups !== c2.gs || s.quotaUpdatedAt !== c2.iso ? { ...s, groups: c2.gs, ...(c2.iso ? { quotaUpdatedAt: c2.iso } : {}) } : s);
  if (hG) { if (!c2 || (qc && !cQc)) setQ(qt, s.quotaUpdatedAt || null, ng); else if (qt > 0 ? (c2.qt <= 0 || qt >= c2.qt) : (!(c2.qt > 0 && cGs?.length) && fr)) setQ(qt > 0 ? qt : 0, qt > 0 ? s.quotaUpdatedAt : null, ng); else if (qt > 0 || (c2.qt > 0 && cGs?.length)) return mQ(); }
  else if (c2 && (!qc || !cQc || qc === cQc)) return mQ();
  return ng !== s.groups ? { ...s, groups: ng } : s;
};
const rRC = (n) => { for (let c = n, i = 0; c && i < 4; c = c.parentElement, i++) for (const k in c) if (k[0] === '_' && k.startsWith('__react') && c[k]?.return) for (let f = c[k], s = 0; f && s < 24; f = f.return, s++) { const p = f.memoizedProps || f.pendingProps, v = p?.cascadeId || p?.conversationId || p?.activeConversationId; if (typeof v === 'string' && GRE.test(v)) return v; } return null; };
const rDC = (n, ca = 'data-cascade-id', cvS = '[data-testid="conversation-view"]') => { const cs = `[${ca}]`, c = gA(n?.closest?.(cs), ca); if (c && GRE.test(c)) return c; const cv = n?.closest?.(cvS), cc = gA(cv, ca) || gA(cv?.querySelector?.(cs), ca); return cc && GRE.test(cc) ? cc : rRC(cv || n); };
const rCS = (x) => (x ? { u: iN(x.usedTokens) ? x.usedTokens : null, f: iN(x.usedFraction) ? x.usedFraction : null, c: !!(x.compacted || x.estimatedAfterCompaction) } : null);
const iCD = (b, s) => { const x = s?.speed?.context, q = x && !iLE(s) ? rCS(x) : null; return !!(q && ((q.c && (!b || !b.c || (q.u !== null && b.u !== null && q.u < b.u * 0.85))) || (b && b.u > 0 && q.u !== null && q.u < b.u * 0.72) || (b && b.f > 0.15 && q.f !== null && q.f < b.f - 0.12))); };
const rIT = (n, ib = '[data-testid="agent-input-box"]') => { const ed = n?.closest?.(ib)?.querySelector?.('[contenteditable="true"],textarea,input') || n; return ('' + (ed?.value ?? ed?.innerText ?? ed?.textContent ?? '')).replace(/\u200B/g, '').trim(); };
const hBB = (d, s) => { const e = d?.querySelector?.(s); return !!(e && e.hidden !== !0 && e.style?.display !== 'none'); };
const iRH = (w, d, lm, lS) => !!(lm?.remote || w?.__agPrismRemoteAuthority || RMRE.test(gA(d?.documentElement, 'data-ag-prism-scope') || '') || RMRE.test(lS?.scopeKey || '') || /(?:remoteAuthority|ssh-remote|vscode-remote|dev-container)/i.test((w?.location?.href || '') + (w?.location?.search || '')) || RMTI.test('' + (d?.title || '')));
const URE = /\/c\/([0-9a-f-]{36})/i, rKey = (w) => { const l = w?.location; return l ? `${l.href || ''}|${l.pathname || ''}|${l.hash || ''}` : ''; }, eUC = (w) => { const l = w?.location, m = (typeof l?.pathname === 'string' && l.pathname.match(URE)) || (typeof l?.href === 'string' && l.href.match(URE)); return m ? m[1] : null; };
const cNP = (nv) => { nv.pNC = null; nv.pNE = 0; nv.pNA = 0; nv.pNS.clear(); };
const sNP = (nv, w, lv, doc, ml) => {
  const cH = rKey(w), uC = cH !== nv.lHr, cU = eUC(w) || '', uU = !!(cU && cU !== nv.lUC); uC && (nv.lHr = cH);
  if (ml) { nv.pNC && cNP(nv); cU && (nv.lUC = cU); return { uC, cU, uU: !1 }; }
  if (uU) {
    nv.pNS.clear(); nv.lUC && nv.pNS.add(nv.lUC); for (const it of lv) { nv.pNS.add(rDC(it.host)); it.cid && nv.pNS.add(it.cid); }
    if (doc) { const cs = typeof doc.querySelectorAll === 'function' ? [...doc.querySelectorAll('[data-cascade-id]')] : []; !cs.length && typeof doc.querySelector === 'function' && ((o) => o && cs.push(o))(doc.querySelector('[data-cascade-id]')); for (const e of cs) nv.pNS.add(gA(e, 'data-cascade-id')); }
    [null, '', cU].forEach((k) => nv.pNS.delete(k)); nv.nEp++; nv.pNC = cU; nv.pNE = nv.nEp; nv.pNA = Date.now(); nv.lUC = cU;
  } else if (uC && !cU) { (nv.pNC || nv.lUC) && (nv.nEp++, cNP(nv)); nv.lUC = ''; }
  nv.pNC && (!cU || cU === nv.pNC) && (lv.some((it) => rDC(it.host) === nv.pNC) || Date.now() - nv.pNA > 4500) && cNP(nv);
  return { uC, cU, uU };
};
const rNC = (nv, n, w, ml, dO, sU) => { try { const c = dO !== void 0 ? dO : rDC(n), rU = eUC(w) || null, u = ml || sU ? null : rU; if (!ml && nv.pNC && nv.pNE === nv.nEp && (!rU || rU === nv.pNC)) { if (c === nv.pNC) return cNP(nv), c; if (Date.now() - nv.pNA <= 4500 && (!c || nv.pNS.has(c) || !nv.pNS.size)) return nv.pNC; } return c || u || null; } catch { return null; } };
const bES = (model, usedTokens, nw) => ({ connection: 'local-estimate', speed: { model, tps: null, latestTps: null, ttftSeconds: null, rounds: 0, cacheHitRate: null, totalTokens: usedTokens, context: { model, usedTokens, maxTokens: null, usedFraction: null, sampledAt: nw } }, groups: [] });
const rLM = (lm, qBox, cid, sn, inc, sig, tr) => {
  if (!iO(sn) || iLE(sn)) return null; !qBox && sn.quotaContext && sn.quotaContext !== lm.quotaContext && (lm.clear(), delete lm.qg, lm.quotaContext = sn.quotaContext);
  sn = syncQG(sn, qBox || lm, !0); const tr0 = tr || sn.transport || (sn.connection === 'renderer-proxy' ? 'renderer-proxy' : ''), px = tr0 === 'renderer-proxy' ? !0 : (sn.connection === 'live' && !tr0 ? !1 : null), ck = cid || '', wR = !!lm.remote;
  RMRE.test(sn.scopeKey || '') && (lm.remote = !0); lm.delete(ck); lm.set(ck, { at: Date.now(), snap: sn, inc: !!inc, sig: typeof sig === 'string' ? sig : (typeof sn.sig === 'string' ? sn.sig : ''), tr: tr0 }); lm.size > 16 && lm.delete(lm.keys().next().value);
  return { px, resched: !wR && lm.remote };
};
const mCS = (sy, pv, ctx, qB) => { const s0 = pv?.quotaContext === ctx, ks = s0 && !sy.speed && pv?.speed, kc = s0 && !sy.conversations?.length && pv?.conversations?.length; return syncQG(ks || kc ? { ...sy, ...(ks ? { speed: pv.speed } : {}), ...(kc ? { conversations: pv.conversations } : {}) } : sy, qB, !0); };
const rHC = (h, w, d, nv, ml, q) => { try { if (q?.isSidePanelNode?.(h)) return GRE.test((d = q.resolveSideCascadeId?.(h, w, d) || '')) ? d : null; if (q?.isFloatingMainComposer?.(h)) { const m = q.resolveMainCascadeId?.(h, w, d) || null; return nv ? rNC(nv, h, w, ml, m, !0) || null : m; } return nv ? rNC(nv, h, w, ml) || null : rDC(h) || (!ml ? eUC(w) : null); } catch { return null; } };
return { LOCALES_TABLE: LT, normalizeLang: nL, localeIndex: lI, warnLevel: brk, getLabels: gL, resolveChipTargetCard: (k, o, s, x) => ((k === 'speed' || k === 'ttft') && o && s ? s : x), ensureSpeedCardRows: ensR, syncSpeedCard: syncSC, parseMetrics: pM, routeKey: rKey, extractUrlCid: eUC, isLocalEst: iLE, tsMs: tMs, isValidSnap: iVS, syncQuotaGroups: syncQG, readReactCid: rRC, readCtxState: rCS, isCompactDrop: iCD, readInputText: rIT, hasBusyButton: hBB, isRemoteHost: iRH, clearNavPend: cNP, syncNavPending: sNP, resolveHostCid: rHC, buildEstSnap: bES, recordLastMetrics: rLM, mergeCarrySnap: mCS };
});
