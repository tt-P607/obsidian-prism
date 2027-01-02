// Pulse Popover 3-Tier Layout, 280ms Long-Press Drag Reorder & Gear Dock Entry (Channel 13)
(function (root, factory) {
  const api = factory(root);
  if (root) root.__agCsPulseCardLayout = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agCsPulseCardLayout = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (globalRoot) {
  'use strict';

  const STORAGE_KEY = 'agCs.pulseCardLayout.v1';
  const CACHE_MODE_KEY = 'agCs.pulseCacheMode.v1';
  const STYLE_ATTR = 'data-ag-cs-pulse-layout-style';
  const HOLD_MS = 280;
  const DATA_PREFIX = 'data-pvl-';
  const WARN_ATTR = 'data-warn';
  const AVG_MODE = 'avg';

  const KPI_IDS = Object.freeze(['speed', 'ttft', 'cache']);
  const BLOCK_IDS = Object.freeze(['ctx', 'perf', 'quota']);
  const ITEM_IDS = Object.freeze(['model', 'comp', 'speed', 'ttft', 'cache', 'subagents']);

  // Locale order matches telemetry-speed-card.js LOCALES_TABLE (zh-CN, zh-TW, en, ja, ko, es, fr, de, tr, vi, pt-BR, ru)
  const LOCALES_TABLE = Object.freeze({
    gearTip: Object.freeze(['遥测设置', '遙測設定', 'Telemetry Settings', 'テレメトリ設定', '텔레메트리 설정', 'Telemetría', 'Télémétrie', 'Telemetrie', 'Telemetri', 'Cài đặt telemetry', 'Config. telemetria', 'Настройки телеметрии']),
    speed: Object.freeze(['速率', '速率', 'Speed', '速度', '속도', 'Velocidad', 'Débit', 'Tempo', 'Hız', 'Tốc độ', 'Vazão', 'Скорость']),
    ttft: Object.freeze(['首字', '首字', 'TTFT', '初回', '첫토큰', 'TTFT', 'TTFT', 'TTFT', 'TTFT', 'TTFT', 'TTFT', 'TTFT']),
    cache: Object.freeze(['缓存', '快取', 'Cache', 'キャッシュ', '캐시', 'Caché', 'Cache', 'Cache', 'Önbellek', 'Cache', 'Cache', 'Кэш']),
    used: Object.freeze(['已用', '已用', 'used', '使用', '사용', 'usado', 'utilisé', 'belegt', 'dolu', 'đã dùng', 'usado', 'исп.']),
    free: Object.freeze(['剩余', '剩餘', 'free', '残り', '여유', 'libre', 'libre', 'frei', 'boş', 'trống', 'livre', 'своб.']),
    sys: Object.freeze(['系统', '系統', 'System', 'システム', '시스템', 'Sist.', 'Syst.', 'System', 'Sistem', 'Hệ thống', 'Sist.', 'Сист.']),
    msg: Object.freeze(['消息', '訊息', 'Messages', '会話', '메시지', 'Mensajes', 'Messages', 'Nachr.', 'Mesaj', 'Tin nhắn', 'Mens.', 'Сообщ.']),
    tool: Object.freeze(['工具', '工具', 'Tools', 'ツール', '도구', 'Herram.', 'Outils', 'Tools', 'Araç', 'Công cụ', 'Ferram.', 'Инстр.']),
    cum: Object.freeze(['累计', '累計', 'cum', '累計', '누적', 'acum.', 'cum.', 'ges.', 'topl.', 'tổng', 'acum.', 'всего']),
    avg: Object.freeze(['均值', '均值', 'avg', '平均', '평균', 'prom.', 'moy.', 'Ø', 'ort.', 'TB', 'méd.', 'сред.']),
    lat: Object.freeze(['单轮', '單輪', 'Latest', '直近', '최근', 'Últ.', 'Dern.', 'Aktuell', 'Son', 'Gần nhất', 'Rec.', 'Посл.']),
    avgM: Object.freeze(['均值', '均值', 'Avg', '平均', '평균', 'Prom.', 'Moy.', 'Ø', 'Ort.', 'TB', 'Méd.', 'Сред.']),
  });

  const stateByShadowRoot = new WeakMap();

  const isFn = (v) => typeof v === 'function';
  const isBool = (v) => typeof v === 'boolean';
  const isStr = (v) => typeof v === 'string';
  const isObj = (v) => Boolean(v && typeof v === 'object');
  const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const tryCall = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
  const getSpeedCardHelper = (win) => (win || globalRoot)?.__agCsTelemetrySpeedCard || globalRoot?.__agCsTelemetrySpeedCard;

  const defaultFmtTokens = (n) => (!isFiniteNum(n) || n < 0 ? '—' : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
  const defaultFmtSec = (sec) => (isFiniteNum(sec) && sec >= 0 ? `${sec.toFixed(sec < 10 ? 2 : 1)}s` : '—');
  const resolveLocaleIdx = (rawLang, win) => getSpeedCardHelper(win)?.localeIndex?.(rawLang, win) ?? 2;
  const translate = (key, idx) => LOCALES_TABLE[key]?.[idx] || LOCALES_TABLE[key]?.[2] || key;
  const makeToggleMap = (keys, source) => Object.fromEntries(keys.map((k) => [k, isBool(source?.[k]) ? source[k] : true]));

  function parseOrder(raw) {
    const list = Array.isArray(raw) ? raw : isStr(raw) && raw.trim() ? raw.split(',') : null;
    if (!list) return null;
    const out = [];
    for (const item of list) {
      const id = String(item || '').trim().toLowerCase();
      if (BLOCK_IDS.includes(id) && !out.includes(id)) out.push(id);
    }
    if (!out.length) return null;
    for (const id of BLOCK_IDS) if (!out.includes(id)) out.push(id);
    return out;
  }

  const defaultPrefs = () => ({ order: [...BLOCK_IDS], blocks: makeToggleMap(BLOCK_IDS), items: makeToggleMap(ITEM_IDS) });

  function normPrefs(raw) {
    if (!isObj(raw)) return defaultPrefs();
    const blocks = makeToggleMap(BLOCK_IDS, raw.blocks);
    const items = makeToggleMap(ITEM_IDS, raw.items);
    blocks.perf = KPI_IDS.some((k) => items[k]) && blocks.perf;
    if (!blocks.ctx && !blocks.quota && !blocks.perf) blocks.ctx = true;
    return { order: parseOrder(raw.order) || [...BLOCK_IDS], blocks, items };
  }

  const loadPrefs = (storage) => tryCall(() => normPrefs(JSON.parse(storage?.getItem?.(STORAGE_KEY))), defaultPrefs());
  const savePrefs = (storage, prefs) => tryCall(() => storage?.setItem?.(STORAGE_KEY, JSON.stringify(prefs)));
  const loadCacheMode = (storage) => tryCall(() => (storage?.getItem?.(CACHE_MODE_KEY) === AVG_MODE ? AVG_MODE : 'latest'), 'latest');
  const saveCacheMode = (storage, mode) => tryCall(() => storage?.setItem?.(CACHE_MODE_KEY, mode));

  // Keep identifier `CSS` + `\` line continuations so embedded CSS minifier pools it cleanly and runtime CSS stays newline-free & pure ASCII
  const CSS = `#context-card[data-pvl="1"][data-ag-pulse-vial-mode="vial"]{width:min(436px,calc(100vw - 24px))!important;padding:13px 15px 14px 128px!important;min-height:242px!important}\
#context-card[data-pvl="1"][data-ag-pulse-vial-mode="bar"]{width:min(324px,calc(100vw - 24px))!important;padding:13px 15px 14px!important}\
#context-card[data-pvl="1"]>:is(#context-summary,#context-tokens,dl:not(.stats-grid)),#context-card[data-pvl="1"] .pv-bw .pv-tl,:is(.pvl-blk,.pvl-model,.pvl-msel,.pvl-mbadge,.pvl-comp,.pvl-leg-tip,.pvl-leg-dots,.pvl-kpi)[hidden]{display:none!important}\
#context-card[data-pvl="1"] #context-note[data-ag-ak="1"]{display:block!important;margin:8px 0 0;font-size:10.5px;opacity:.85}\
#context-card[data-pvl="1"] .pv-bw{margin:0}\
#context-card[data-pvl="1"] .pv-qt{margin-top:0!important;padding:0!important;border-top:0}\
#context-card[data-pvl="1"] .pv-rail{width:104px!important;top:11px;bottom:11px;left:11px}\
.pvl-gear-btn{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border-radius:6px;border:1px solid var(--b);background:var(--ct);color:var(--ch);cursor:pointer}\
.pvl-gear-btn:hover{color:var(--f);border-color:var(--ac)}\
.pvl-deck,.pvl-blk,.pvl-comp,.pvl-kpi{display:flex;flex-direction:column}\
.pvl-deck{gap:11px;margin-top:2px}\
.pvl-blk{gap:7px;position:relative;border-radius:9px;touch-action:pan-y;transition:transform .16s,opacity .16s}\
.pvl-blk[data-sep="1"]{padding-top:10px;border-top:1px solid var(--d);border-radius:0}\
.pvl-blk[data-pvl-arm="1"]{transform:scale(.992);opacity:.94}\
.pvl-deck[data-pvl-dragging="1"] .pvl-blk:not([data-pvl-drag="1"]){opacity:.74}\
.pvl-blk[data-pvl-drag="1"]{z-index:6;cursor:grabbing;transform:translate3d(0,var(--pvl-dy,0px),0) scale(1.018);border-radius:10px;padding:8px 10px;margin:-8px -10px;border:1px solid var(--ac);background:var(--bg,#141722);box-shadow:0 12px 28px -8px rgba(0,0,0,.5)}\
:is(.pvl-pct,.pvl-sub,.pvl-tok,.pvl-leg,.pvl-kv){font-variant-numeric:tabular-nums}\
:is(.pvl-sub,.pvl-tok,.pvl-ld,.pvl-kl,.pvl-kv,.pvl-mtxt,.pvl-msel,.pvl-leg-tip){white-space:nowrap}\
:is(.pvl-mtxt,.pvl-msel,.pvl-leg-tip,.pvl-kv){overflow:hidden;text-overflow:ellipsis}\
:is(.pvl-ctx-top,.pvl-leg){display:flex;justify-content:space-between;gap:8px;align-items:baseline}\
.pvl-leg{align-items:center;min-height:15px;font-size:10.5px;color:var(--mu)}\
:is(.pvl-ctx-l,.pvl-kv,.pvl-leg-dots,.pvl-ld){display:inline-flex;align-items:baseline}\
:is(.pvl-leg-dots,.pvl-ld){align-items:center}\
.pvl-ctx-l{gap:6px;min-width:0;flex-wrap:wrap}\
.pvl-pct{font:600 20px/1.05 var(--ui);letter-spacing:-.03em;color:var(--f)}\
:is(.pvl-pct[data-warn="1"],.pvl-kpi[data-warn="1"] .pvl-kv,.pvl-model[data-mismatch="1"] .pvl-mtxt){color:var(--wn,#f59e0b)}\
:is(.pvl-pct[data-warn="2"],.pvl-kpi[data-warn="2"] .pvl-kv){color:var(--er,#f87171)}\
.pvl-sub{font-size:11px;color:var(--mu)}\
.pvl-tok{font:500 11px/1.2 var(--mo);color:var(--lb)}\
.pvl-model{display:flex;align-items:center;gap:6px;min-width:0;font:500 11.5px/1.3 var(--ui);color:var(--ch)}\
.pvl-mdot{width:5px;height:5px;border-radius:999px;background:var(--ac);flex:none}\
.pvl-model[data-mismatch="1"]{flex-wrap:wrap;row-gap:3px}\
.pvl-model[data-mismatch="1"] .pvl-mdot{background:var(--wn,#f59e0b)}\
.pvl-msel{color:var(--mu);font-size:10.5px;flex:1 1 calc(100% - 14px)}\
.pvl-mbadge{color:#f59e0b;background:#f59e0b26;border:1px solid #f59e0b5c;border-radius:4px;padding:0 4px;font:600 9.5px/1.3 var(--ui);flex:none}\
.pvl-mtxt{min-width:0;flex:1 1 0}\
.pvl-comp{gap:5px}\
.pvl-leg-dots{gap:10px;flex-wrap:wrap}\
.pvl-ld{gap:4px}\
.pvl-ld i{width:6px;height:6px;border-radius:999px;background:var(--ldc,var(--ac))}\
.pvl-leg-tip{color:var(--ch);font-weight:500}\
.pvl-kpis{display:flex;border-radius:8px;border:1px solid var(--b);background:var(--ct);overflow:hidden}\
.pvl-kpi{flex:1 1 auto;gap:2px;padding:7px 9px;min-width:0}\
.pvl-kpi~.pvl-kpi{border-left:1px solid var(--d)}\
.pvl-kpi[data-pvl-kpi="cache"]{cursor:pointer;transition:background .14s}\
.pvl-kpi[data-pvl-kpi="cache"]:hover{background:color-mix(in srgb,var(--ac) 8%,#0000)}\
.pvl-kpi[data-pvl-kpi="cache"]:focus-visible{outline:1.5px solid var(--ac);outline-offset:-1.5px}\
.pvl-kpi[data-warn="1"]{background:color-mix(in srgb,var(--wn,#f59e0b) 9%,#0000)}\
.pvl-kpi[data-warn="2"]{background:color-mix(in srgb,var(--er,#f87171) 12%,#0000)}\
.pvl-kl{font:500 10.5px/1.2 var(--ui);color:var(--mu)}\
.pvl-kv{gap:3px;font:600 13px/1.2 var(--ui);color:var(--f)}\
.pvl-kv small{font:400 10px/1 var(--ui);color:var(--mu)}\
:host([data-pv-light="1"]) .pvl-kpis{background:rgba(15,23,42,.025)}\
:host([data-pv-light="1"]) .pvl-blk[data-pvl-drag="1"]{background:#fff}\
:host([data-pv-light="1"]) .pvl-mbadge{color:#b45309;background:#d9770624;border-color:#b4530961}\
:host([data-pv-light="1"]) .pvl-model[data-mismatch="1"] .pvl-mtxt{color:#b45309}\
:host([data-pv-motion="off"]) .pvl-blk{transition:none!important}\
@media (prefers-reduced-motion:reduce){:host(:not([data-pv-ignore-rm="1"])) .pvl-blk{transition:none!important}}`;

  const setText = (el, val) => { if (el) el.textContent = String(val); };
  const getAttr = (el, key) => el?.getAttribute?.(key);
  const setAttr = (el, key, val) => el?.setAttribute?.(key, String(val));
  const removeAttr = (el, key) => el?.removeAttribute?.(key);
  const setOrRemoveAttr = (el, key, val) => (val ? setAttr(el, key, val) : removeAttr(el, key));
  const getRect = (el) => el?.getBoundingClientRect?.();
  const queryOne = (el, sel) => el?.querySelector?.(sel);
  const stopEv = (ev) => { ev?.preventDefault?.(); ev?.stopPropagation?.(); };
  const addEv = (el, type, fn, opts) => el?.addEventListener?.(type, fn, opts);
  const trimStr = (val) => (isStr(val) ? val.trim() : '');

  function commitOrderChange(handle, prevOrderCsv) {
    savePrefs(handle.g, handle.p);
    apply(handle, handle.l);
    if (handle.p.order.join(',') !== prevOrderCsv && isFn(handle.l?.onOrderChange)) {
      tryCall(() => handle.l.onOrderChange(handle.p.order.slice()));
    }
    (handle.l?.onRelayout || handle.l?.onR)?.();
  }

  function detach(shadowRoot) {
    const handle = shadowRoot && stateByShadowRoot.get(shadowRoot);
    if (handle) {
      tryCall(() => {
        handle.X?.();
        for (const node of [handle.w, handle.q]) {
          if (node && handle.c && node.parentNode !== handle.c) handle.c.appendChild(node);
        }
        removeAttr(handle.c, 'data-pvl');
      });
      stateByShadowRoot.delete(shadowRoot);
    }
    tryCall(() => {
      shadowRoot?.querySelectorAll?.(`[${STYLE_ATTR}="1"],.pvl-gear-btn,.pvl-deck`)?.forEach?.((n) => n.remove?.());
    });
  }

  function applyBlockOrder(handle, visibilityMap) {
    let prevVisibleId = '';
    let cssOrder = 0;
    for (const id of handle.p.order) {
      const el = handle.m[id];
      if (!el) continue;
      const shown = visibilityMap ? Boolean(visibilityMap[id]) : !el.hidden;
      if (visibilityMap) el.hidden = !shown;
      if (el.style) el.style.order = String(cssOrder++);
      if (shown && prevVisibleId && (id === BLOCK_IDS[2] || prevVisibleId === BLOCK_IDS[2])) {
        setAttr(el, 'data-sep', 1);
      } else {
        removeAttr(el, 'data-sep');
      }
      if (shown) prevVisibleId = id;
    }
  }

  function syncConfigOverrides(handle, ctx) {
    let changed = false;
    const cfgOrder = ctx.cfgOrder != null ? parseOrder(ctx.cfgOrder) : null;
    if (cfgOrder) {
      const csv = cfgOrder.join(',');
      if (csv !== handle.cO) {
        handle.cO = csv;
        if (handle.p.order.join(',') !== csv) {
          handle.p.order = cfgOrder;
          changed = true;
        }
      }
    } else if (ctx.cfgOrder === '' && handle.cO) {
      handle.cO = '';
      const defOrder = defaultPrefs().order;
      if (handle.p.order.join(',') !== defOrder.join(',')) {
        handle.p.order = defOrder;
        changed = true;
      }
    }

    for (const [ctxKey, keys, prefKey, cacheKey] of [['cfgBlocks', BLOCK_IDS, 'blocks', 'cB'], ['cfgItems', ITEM_IDS, 'items', 'cI']]) {
      const src = ctx[ctxKey];
      if (src === null) {
        if (handle[cacheKey]) {
          handle[cacheKey] = '';
          handle.p = normPrefs({ ...handle.p, [prefKey]: makeToggleMap(keys) });
          changed = true;
        }
        continue;
      }
      if (!isObj(src)) continue;
      const sig = keys.map((k) => (isBool(src[k]) ? Number(src[k]) : '_')).join('');
      if (sig !== handle[cacheKey]) {
        handle[cacheKey] = sig;
        const nextMap = { ...handle.p[prefKey] };
        for (const k of keys) if (isBool(src[k])) nextMap[k] = src[k];
        handle.p = normPrefs({ ...handle.p, [prefKey]: nextMap });
        changed = true;
      }
    }
    if (changed) savePrefs(handle.g, handle.p);
  }

  function apply(handle, ctx) {
    if (!handle || !ctx) return;
    handle.l = ctx;
    syncConfigOverrides(handle, ctx);

    const { st, rE, qK, T } = ctx;
    const fmtTokens = isFn(ctx.kS) ? ctx.kS : defaultFmtTokens;
    const fmtSec = isFn(ctx.fS) ? ctx.fS : defaultFmtSec;
    const segColors = ctx.cs || st?.cs;
    const win = ctx.win ?? ctx.w;
    const langIdx = resolveLocaleIdx(ctx.lang ?? ctx.l, win);
    const { blocks, items } = handle.p;

    const pct = Math.round(Math.max(0, Math.min(9.99, Number(st?.f) || 0)) * 100);
    const maxTokens = st?.mx > 0 ? st.mx : 512e3;
    const cleanNonDash = (v) => {
      const trimmed = trimStr(v);
      return trimmed && trimmed !== '—' ? trimmed : '';
    };
    const isPlaceholder = (v) => /^model_placeholder_/i.test(v);
    const stripPlaceholder = (v) => (isPlaceholder(v) ? '' : v);
    const pickField = (a, b) => cleanNonDash(st?.[a]) || cleanNonDash(st?.[b]);

    const modelRaw = cleanNonDash(st?.m);
    const routedRaw = pickField('rm', 'routedModel');
    const selectedRaw = pickField('sm', 'selectedModel');
    const modelEnum = pickField('me', 'modelEnum');
    const routedDisp = stripPlaceholder(routedRaw);
    const selectedDisp = stripPlaceholder(selectedRaw);
    const isMismatch = Boolean((st?.mm === true || st?.routeMismatch === true) && !isPlaceholder(routedRaw));
    const displayModel = routedDisp || selectedDisp || stripPlaceholder(modelRaw);
    const hoverSeg = typeof st?.hs === 'number' ? st.hs : -1;
    const segKeys = ['sys', 'msg', 'tool'];

    setText(handle.P, `${pct}%`);
    setOrRemoveAttr(handle.P, WARN_ATTR, st?.cr ? 2 : st?.wn ? 1 : 0);
    setText(handle.S, `${translate('used', langIdx)} · ${Math.max(0, 100 - pct)}% ${translate('free', langIdx)}`);
    setText(handle.T, `${st?.u != null ? fmtTokens(st.u) : `${pct}%`} / ${fmtTokens(maxTokens)}`);

    handle.M.hidden = !(items.model && displayModel);
    if (displayModel) {
      setText(handle.N, displayModel);
      setOrRemoveAttr(handle.M, 'data-mismatch', isMismatch ? 1 : 0);
      const showSelected = Boolean(isMismatch && selectedDisp && selectedDisp !== displayModel);
      handle.MS.hidden = !showSelected;
      if (showSelected) setText(handle.MS, `${selectedDisp} \u2192`);
      handle.MB.hidden = !isMismatch;
      const titleText = routedRaw || selectedRaw || modelEnum
        ? `Selected: ${selectedRaw || modelRaw || '—'} | Routed: ${routedRaw || modelRaw || '—'}${modelEnum ? ` (${modelEnum})` : ''}`
        : displayModel;
      setOrRemoveAttr(handle.M, 'title', titleText);
    } else {
      removeAttr(handle.M, 'data-mismatch');
      removeAttr(handle.M, 'title');
      handle.MS.hidden = true;
      handle.MB.hidden = true;
    }

    handle.B.hidden = !items.comp;
    for (let k = 0; k < 3; k++) {
      if (segColors?.[k]) handle.I[k][0]?.style?.setProperty?.('--ldc', segColors[k]);
      setText(handle.I[k][1], translate(segKeys[k], langIdx));
    }

    if (hoverSeg >= 0 && hoverSeg <= 2) {
      const ratio = st?.rt?.[hoverSeg] || 0;
      const segLabel = isFn(T) ? T(2 + hoverSeg) : translate(segKeys[hoverSeg], langIdx);
      setText(handle.L, `${segLabel} · ~${fmtTokens(Math.round(ratio * maxTokens))} (${(ratio * 100).toFixed(1)}%)`);
      handle.D.hidden = true;
      handle.L.hidden = false;
    } else {
      handle.D.hidden = false;
      handle.L.hidden = true;
    }

    const cacheObj = isObj(st?.cache) ? st.cache : null;
    const toPct = (v) => (v > 1 && v <= 100 ? v : v * 100);
    const latestHit = isFiniteNum(st?.lcr) ? st.lcr : cacheObj?.latestHitRate ?? st?.cacheLatestHitRate;
    const avgHit = isFiniteNum(st?.acr) ? st.acr : cacheObj?.hitRate ?? st?.cacheHitRate ?? st?.cacheRate ?? cacheObj?.avgHitRate;
    const cacheMode = handle.cm === AVG_MODE ? AVG_MODE : 'latest';
    const latestLabel = translate('lat', langIdx);
    const avgLabel = translate('avgM', langIdx);
    const primaryHit = cacheMode === AVG_MODE ? avgHit : latestHit;
    const secondaryHit = cacheMode === AVG_MODE ? latestHit : avgHit;
    const domCacheEl = handle.s?.getElementById?.('cache-rate');

    let cacheText = isFiniteNum(primaryHit) ? `${toPct(primaryHit).toFixed(1)}%` : isFiniteNum(secondaryHit) ? `${toPct(secondaryHit).toFixed(1)}%` : '—';
    let cacheSub = isFiniteNum(primaryHit) && isFiniteNum(secondaryHit)
      ? `${cacheMode === AVG_MODE ? latestLabel : translate(AVG_MODE, langIdx)} ${Math.round(toPct(secondaryHit))}%`
      : '';

    if (cacheText === '—') {
      const stCacheText = trimStr(st?.cacheText);
      const domText = trimStr(String(domCacheEl?.textContent || ''));
      cacheText = stCacheText || (domText && domText !== '—' && /\d/.test(domText) ? domText : cacheText);
    }

    const stCacheSub = trimStr(st?.cacheSub);
    if (stCacheSub) cacheSub = stCacheSub;
    else if (!cacheSub && (st?.cacheMode === 'cum' || st?.cacheMode === AVG_MODE) && cacheText !== '—') {
      cacheSub = translate(st.cacheMode, langIdx);
    }

    const rawWarn = st?.cacheWarn ?? cacheObj?.latestBreak ?? st?.cacheBreak;
    const domWarn = getAttr(domCacheEl, WARN_ATTR) || getAttr(queryOne(handle.s, '[data-card="cache"]'), WARN_ATTR);
    const resolvedWarn =
      (rawWarn != null && rawWarn !== false && rawWarn !== 0 && rawWarn !== ''
        ? getSpeedCardHelper(win)?.warnLevel?.(rawWarn)
        : undefined) ?? (domWarn === '2' ? 2 : domWarn === '1' ? 1 : 0);

    const rate = st?.l ?? st?.t;
    const hasSpeed = isFiniteNum(rate) && rate > 1e-6;
    const hasTtft = isFiniteNum(st?.tf) && st.tf >= 0;

    const paintKpi = (kpiId, visible, value, sub, warn, customLabel) => {
      const [cellEl, labelEl, valEl, subEl] = handle.K[kpiId];
      setText(labelEl, customLabel || translate(kpiId, langIdx));
      setText(valEl, value);
      setText(subEl, sub);
      cellEl.hidden = !visible;
      setOrRemoveAttr(cellEl, WARN_ATTR, warn === 1 || warn === 2 ? warn : 0);
    };

    paintKpi(KPI_IDS[0], items.speed, hasSpeed ? rate.toFixed(1) : '—', hasSpeed ? 'tok/s' : '', 0);
    paintKpi(KPI_IDS[1], items.ttft, hasTtft ? fmtSec(st.tf).replace(/s$/, '') : '—', hasTtft ? 's' : '', 0);
    paintKpi(KPI_IDS[2], items.cache, cacheText, cacheSub, resolvedWarn, `${translate(KPI_IDS[2], langIdx)} \u00b7 ${cacheMode === AVG_MODE ? avgLabel : latestLabel}`);

    const cacheCellEl = handle.K.cache[0];
    const latestTip = isFiniteNum(latestHit) ? `${latestLabel}: ${toPct(latestHit).toFixed(1)}%` : '';
    const avgTip = isFiniteNum(avgHit) ? `${avgLabel}: ${toPct(avgHit).toFixed(1)}%` : '';
    const gearTip = translate('gearTip', langIdx);
    setAttr(cacheCellEl, 'data-cache-mode', cacheMode);
    setAttr(cacheCellEl, 'aria-pressed', cacheMode === AVG_MODE ? 'true' : 'false');
    setOrRemoveAttr(cacheCellEl, 'title', latestTip && avgTip ? `${latestTip} \u00b7 ${avgTip}` : latestTip || avgTip);

    const perfVisible = blocks.perf && (items.speed || items.ttft || items.cache);
    if (rE) rE.hidden = !(perfVisible && items.speed);
    if (qK) qK.hidden = !(Number(st?.tu?.subagents || 0) > 0 && items.subagents);

    applyBlockOrder(handle, { ctx: blocks.ctx, perf: perfVisible, quota: blocks.quota && Boolean(handle.q && !handle.q.hidden) });
    setAttr(handle.b, 'title', gearTip);
    setAttr(handle.b, 'aria-label', gearTip);
  }

  function bindBlockDrag(handle, blockId, blockEl) {
    addEv(blockEl, 'pointerdown', (ev) => {
      if (
        (ev.button != null && ev.button !== 0 && ev.pointerType !== 'touch') ||
        ev.target?.closest?.('button,a,input,select,.pv-seg,.pv-qsw,.pv-qbtn,.pv-btn,.pvl-gear-btn,[role="button"]')
      ) {
        return;
      }

      handle.X?.();
      const win = handle.l?.win || handle.l?.w || globalRoot;
      const target = win?.addEventListener ? win : handle.d;
      const startX = ev.clientX || 0;
      const startY = ev.clientY || 0;
      const pointerId = ev.pointerId;
      const style = blockEl.style;

      let lastY = startY;
      let baseY = startY;
      let dragging = false;
      let holdTimer = 0;
      let deltaY = 0;
      let startOrder = null;

      const setDyProp = (val) => style?.setProperty?.('--pvl-dy', val);
      const syncDeltaY = () => {
        deltaY = Math.max(-220, Math.min(220, lastY - baseY));
        setDyProp(`${deltaY.toFixed(1)}px`);
      };
      const toggleListeners = (method) => {
        target?.[method]?.('pointermove', onPointerMove);
        target?.[method]?.('pointerup', onPointerUp);
        target?.[method]?.('pointercancel', onCancel);
      };

      const finishDrag = (commit) => {
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = 0;
        }
        removeAttr(blockEl, `${DATA_PREFIX}arm`);
        toggleListeners('removeEventListener');
        if (handle.X === onCancel) handle.X = null;
        if (!dragging) return;
        dragging = false;
        tryCall(() => pointerId != null && blockEl.releasePointerCapture?.(pointerId));
        removeAttr(blockEl, `${DATA_PREFIX}drag`);
        removeAttr(handle.k, `${DATA_PREFIX}dragging`);
        style?.removeProperty?.('--pvl-dy');
        handle.W = Date.now() + 260;
        if (commit) {
          commitOrderChange(handle, startOrder ? startOrder.join(',') : '');
        } else if (startOrder) {
          handle.p.order = startOrder;
          applyBlockOrder(handle, null);
        }
      };

      const onCancel = () => finishDrag(false);
      const onPointerUp = () => finishDrag(true);

      function onPointerMove(moveEv) {
        lastY = moveEv.clientY || 0;
        if (!dragging) {
          if (Math.hypot((moveEv.clientX || 0) - startX, lastY - startY) > 6) finishDrag(false);
          return;
        }

        stopEv(moveEv);
        syncDeltaY();

        const visibleOrder = handle.p.order.filter((k) => handle.m[k] && !handle.m[k].hidden);
        const curIdx = visibleOrder.indexOf(blockId);
        const elRect = getRect(blockEl);
        if (curIdx < 0 || !elRect) return;

        const elMid = elRect.top + elRect.height / 2;
        const shouldSwapWith = (neighborId) => {
          const nRect = getRect(handle.m[neighborId]);
          if (!nRect) return '';
          const nMid = nRect.top + nRect.height / 2;
          return (neighborId === visibleOrder[curIdx - 1] ? elMid < nMid : elMid > nMid) ? neighborId : '';
        };
        const swapId =
          (curIdx > 0 && shouldSwapWith(visibleOrder[curIdx - 1])) ||
          (curIdx < visibleOrder.length - 1 && shouldSwapWith(visibleOrder[curIdx + 1]));
        if (!swapId) return;

        const neighborEl = handle.m[swapId];
        const origElTop = elRect.top - deltaY;
        const origNeighborTop = getRect(neighborEl).top;
        const order = handle.p.order;
        const idxA = order.indexOf(blockId);
        const idxB = order.indexOf(swapId);
        [order[idxA], order[idxB]] = [order[idxB], order[idxA]];
        applyBlockOrder(handle, null);

        const shiftY = origNeighborTop - getRect(neighborEl).top;
        const nStyle = neighborEl.style;
        const hostAttr = (k) => getAttr(handle.s?.host, `data-pv-${k}`);
        const reducedMotion =
          ['off', 'subtle'].includes(hostAttr('motion')) ||
          (hostAttr('ignore-rm') !== '1' && Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches));

        baseY += getRect(blockEl).top - deltaY - origElTop;
        syncDeltaY();

        if (nStyle && Math.abs(shiftY) > 0.5 && !reducedMotion) {
          nStyle.transition = 'none';
          nStyle.transform = `translate3d(0,${shiftY.toFixed(1)}px,0)`;
          const _forceReflow = neighborEl.offsetHeight;
          if (_forceReflow < -1) return;
          nStyle.transition = 'transform .2s cubic-bezier(.22,1,.36,1)';
          nStyle.transform = '';
          setTimeout(() => {
            if (!getAttr(neighborEl, `${DATA_PREFIX}drag`)) nStyle.transition = '';
          }, 220);
        }
      }

      setAttr(blockEl, `${DATA_PREFIX}arm`, 1);
      handle.X = onCancel;
      toggleListeners('addEventListener');
      holdTimer = setTimeout(() => {
        holdTimer = 0;
        dragging = true;
        startOrder = handle.p.order.slice();
        baseY = lastY;
        deltaY = 0;
        removeAttr(blockEl, `${DATA_PREFIX}arm`);
        setAttr(blockEl, `${DATA_PREFIX}drag`, 1);
        setAttr(handle.k, `${DATA_PREFIX}dragging`, 1);
        setDyProp('0px');
        tryCall(() => pointerId != null && blockEl.setPointerCapture?.(pointerId));
      }, HOLD_MS);
    });
  }

  function attach(ctx) {
    const { sr, cd, hd, bw, qE } = ctx || {};
    const doc = ctx?.doc || ctx?.d;
    const storage = ctx?.storage || ctx?.sg;
    if (
      !sr || !cd || !doc ||
      queryOne(sr, 'dl.stats-grid,.quota-details,.quota-bar-head,[data-quota-section="1"]') ||
      sr.getElementById?.('five-quota-section') ||
      sr.getElementById?.('week-quota-section')
    ) {
      return null;
    }
    if (stateByShadowRoot.has(sr)) return stateByShadowRoot.get(sr);

    const makeEl = (tag, cls, parent, text, attrs) => {
      const el = doc.createElement(tag);
      if (cls) el.className = `pvl-${cls}`;
      if (isStr(text)) setText(el, text);
      if (attrs) for (const key in attrs) setAttr(el, key, attrs[key]);
      parent?.appendChild?.(el);
      return el;
    };
    const makeSvg = (tag, attrs, parent) => {
      const el = doc.createElementNS ? doc.createElementNS('http://www.w3.org/2000/svg', tag) : doc.createElement(tag);
      for (const key in attrs) setAttr(el, key, attrs[key]);
      parent?.appendChild?.(el);
      return el;
    };

    setAttr(makeEl('style', '', sr, CSS), STYLE_ATTR, 1);
    setAttr(cd, 'data-pvl', 1);

    const actsEl = queryOne(hd, '.pv-acts');
    const gearBtn = makeEl('button', 'gear-btn', null, null, { type: 'button', [`${DATA_PREFIX}gear`]: 1 });
    const gearSvg = makeSvg('svg', {
      viewBox: '0 0 16 16', width: 12, height: 12, fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.45, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    }, gearBtn);
    makeSvg('path', { d: 'M7 1.6h2l.4 1.6 1.4.8 1.5-.5 1 1.7-1.1 1.2v3.2l1.1 1.2-1 1.7-1.5-.5-1.4.8L9 14.4H7l-.4-1.6-1.4-.8-1.5.5-1-1.7 1.1-1.2V6.4L2.7 5.2l1-1.7 1.5.5 1.4-.8z' }, gearSvg);
    makeSvg('circle', { cx: 8, cy: 8, r: 2.1 }, gearSvg);

    if (actsEl) {
      const modeBtn = queryOne(actsEl, '.pv-btn');
      if (modeBtn && actsEl.insertBefore) actsEl.insertBefore(gearBtn, modeBtn);
      else actsEl.appendChild(gearBtn);
    }

    const deckEl = makeEl('div', 'deck', null, null, { [`${DATA_PREFIX}deck`]: 1 });
    const insertRef = hd && hd.parentNode === cd ? hd.nextSibling : null;
    if (insertRef && cd.insertBefore) cd.insertBefore(deckEl, insertRef);
    else cd.appendChild(deckEl);

    const ctxBlock = makeEl('section', 'blk', deckEl, null, { [`${DATA_PREFIX}blk`]: BLOCK_IDS[0] });
    const ctxTop = makeEl('div', 'ctx-top', ctxBlock);
    const ctxLeft = makeEl('span', 'ctx-l', ctxTop);
    const pctEl = makeEl('strong', 'pct', ctxLeft, '0%');
    const subEl = makeEl('span', 'sub', ctxLeft, '');
    const tokEl = makeEl('span', 'tok', ctxTop, '');

    const modelRow = makeEl('div', 'model', ctxBlock, null, { [`${DATA_PREFIX}item`]: 'model' });
    makeEl('span', 'mdot', modelRow);
    const modelSelEl = makeEl('span', 'msel', modelRow, '');
    const modelBadgeEl = makeEl('span', 'mbadge', modelRow, '\u26a1', { 'aria-hidden': 'true' });
    const modelTextEl = makeEl('span', 'mtxt', modelRow, '');
    modelSelEl.hidden = true;
    modelBadgeEl.hidden = true;

    const compEl = makeEl('div', 'comp', ctxBlock, null, { [`${DATA_PREFIX}item`]: 'comp' });
    if (bw) compEl.appendChild(bw);

    const legendEl = makeEl('div', 'leg', compEl);
    const legendDotsEl = makeEl('span', 'leg-dots', legendEl);
    const legendTipEl = makeEl('span', 'leg-tip', legendEl, '');
    legendTipEl.hidden = true;
    const legendItems = [0, 1, 2].map(() => {
      const wrap = makeEl('span', 'ld', legendDotsEl);
      return [makeEl('i', '', wrap), makeEl('span', '', wrap, '')];
    });

    const perfBlock = makeEl('section', 'blk', deckEl, null, { [`${DATA_PREFIX}blk`]: BLOCK_IDS[1] });
    const kpisWrap = makeEl('div', 'kpis', perfBlock);
    const quotaBlock = makeEl('section', 'blk', deckEl, null, { [`${DATA_PREFIX}blk`]: BLOCK_IDS[2] });
    if (qE) quotaBlock.appendChild(qE);

    const kpiMap = Object.fromEntries(
      KPI_IDS.map((id) => {
        const cellEl = makeEl('div', 'kpi', kpisWrap, null, { [`${DATA_PREFIX}kpi`]: id });
        const labelEl = makeEl('span', 'kl', cellEl, '');
        const valWrap = makeEl('span', 'kv', cellEl);
        return [id, [cellEl, labelEl, makeEl('span', '', valWrap, '—'), makeEl('small', '', valWrap, '')]];
      })
    );

    // Keep exact handle key contract relied on by callers and unit tests (K, M, N, MB, MS, cO, p, m, ...)
    const handle = {
      s: sr, c: cd, k: deckEl, w: bw, q: qE, d: doc, g: storage,
      p: loadPrefs(storage), cm: loadCacheMode(storage), l: ctx, b: gearBtn,
      m: { ctx: ctxBlock, perf: perfBlock, quota: quotaBlock },
      P: pctEl, S: subEl, T: tokEl, M: modelRow, MS: modelSelEl, MB: modelBadgeEl, N: modelTextEl,
      B: compEl, D: legendDotsEl, I: legendItems, L: legendTipEl, K: kpiMap,
      W: 0, X: null, cO: '', cB: '', cI: '',
    };

    const cacheCellEl = kpiMap.cache[0];
    const toggleCacheMode = (ev) => {
      stopEv(ev);
      handle.cm = handle.cm === AVG_MODE ? 'latest' : AVG_MODE;
      saveCacheMode(handle.g, handle.cm);
      apply(handle, handle.l);
    };
    setAttr(cacheCellEl, 'role', 'button');
    setAttr(cacheCellEl, 'tabindex', 0);
    addEv(cacheCellEl, 'click', toggleCacheMode);
    addEv(cacheCellEl, 'keydown', (ev) => {
      if (ev?.key === 'Enter' || ev?.key === ' ') toggleCacheMode(ev);
    });
    addEv(cd, 'click', (ev) => { if (Date.now() < handle.W) stopEv(ev); }, true);

    addEv(gearBtn, 'click', (ev) => {
      stopEv(ev);
      if (ev?.shiftKey) {
        const prevOrderCsv = handle.p.order.join(',');
        handle.p = defaultPrefs();
        commitOrderChange(handle, prevOrderCsv);
        return;
      }
      if (isFn(handle.l?.onOpenDock)) {
        tryCall(() => handle.l.onOpenDock(ev));
        return;
      }
      const payload = { tab: 'workspace', subtab: 'telemetry' };
      const win = handle.l?.win || handle.l?.w || globalRoot;
      const dock = win?.__agPrismDock || globalRoot?.__agPrismDock;
      let opened = false;
      if (dock) {
        tryCall(() => {
          opened = isFn(dock.open) && dock.open(payload) !== false;
          if (!opened && isFn(dock.shuttle?.open)) {
            opened = dock.shuttle.open({ ...payload, fieldId: 'telemetryModule' }) !== false;
          }
        });
      }
      if (!opened && win?.dispatchEvent) {
        tryCall(() => {
          const CE = win.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null);
          const customEv = CE
            ? new CE('ag-prism-open-dock', { detail: payload })
            : Object.assign(new (win.Event || Event)('ag-prism-open-dock'), { detail: payload });
          win.dispatchEvent(customEv);
        });
      }
    });

    for (const id of BLOCK_IDS) bindBlockDrag(handle, id, handle.m[id]);
    stateByShadowRoot.set(sr, handle);
    apply(handle, ctx);
    return handle;
  }

  function sync(ctx) {
    if (!ctx?.sr) return null;
    const handle = stateByShadowRoot.get(ctx.sr) || attach(ctx);
    if (handle) apply(handle, ctx);
    return handle;
  }

  function getCardWidth(shadowRoot, mode) {
    if (!shadowRoot || !stateByShadowRoot.has(shadowRoot)) return mode === 'vial' ? 396 : 304;
    return mode === 'vial' ? 436 : 324;
  }

  return {
    STORAGE_KEY, CACHE_MODE_KEY, HOLD_MS, BLOCK_IDS, ITEM_IDS, LOCALES_TABLE,
    defaultPrefs, normPrefs, attach, detach, sync, getCardWidth,
  };
});
