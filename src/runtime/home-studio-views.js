// Home Studio redesigned views: glass workspace picker, hero breakdown card, and Projects ranking tab
(function (G) {
  'use strict';
  if (!G) return;

  const isFn = (v) => typeof v === 'function';
  const isFin = (v) => typeof v === 'number' && Number.isFinite(v);
  const toNum = (v) => (isFin(v) ? v : Number.isFinite(Number(v)) ? Number(v) : 0);

  const VIEWS_CSS =
    '.ag-cs-home-panel{width:600px;border-radius:14px}' +
    '.ag-cs-home-panel[data-expanded="1"]{width:100%}' +
    '.ag-cs-home-panel-head{flex-wrap:nowrap;gap:8px}' +
    '.ag-cs-home-head-left,.ag-cs-home-head-right{flex-wrap:nowrap;gap:6px;min-width:0}' +
    '.ag-cs-home-subbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}' +
    '.ag-cs-home-subtools{display:inline-flex;align-items:center;gap:6px;flex-wrap:nowrap;margin-left:auto}' +
    '.ag-cs-ws-picker{display:inline-flex;align-items:center;gap:4px;min-width:0;max-width:264px}' +
    '.ag-cs-ws-btn{appearance:none;display:inline-flex;align-items:center;gap:6px;height:26px;max-width:240px;padding:0 9px;border:1px solid var(--_kb);border-radius:8px;background:var(--_tb);box-shadow:var(--_sp);color:var(--foreground);font-family:inherit;font-size:11.5px;font-weight:500;cursor:pointer;min-width:0;transition:var(--_t2),box-shadow .12s}' +
    '.ag-cs-ws-btn:hover{border-color:var(--ag-cs-border-2);background:var(--ag-cs-hover-wash)}' +
    '.ag-cs-ws-btn[data-filtered="1"]{border-color:color-mix(in srgb,var(--ag-cs-accent) 38%,var(--_kb));background:color-mix(in srgb,var(--ag-cs-accent) 9%,var(--_tb))}' +
    '.ag-cs-ws-btn:focus-visible,.ag-cs-ws-clear:focus-visible,.ag-cs-proj-row:focus-visible{outline:2px solid var(--ag-cs-accent);outline-offset:1px}' +
    '.ag-cs-ws-btn-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}' +
    '.ag-cs-ws-btn-tok{flex:none;font-family:var(--ag-m1);font-size:10.5px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}' +
    '.ag-cs-ws-btn-ico,.ag-cs-ws-btn-chev{flex:none;width:12px;height:12px;color:var(--muted-foreground);fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    '.ag-cs-ws-clear{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:1px solid var(--_kb);border-radius:6px;background:var(--_tb);color:var(--muted-foreground);font-size:12px;line-height:1;cursor:pointer;flex:none;transition:var(--_t2)}' +
    '.ag-cs-ws-clear:hover{color:var(--foreground);border-color:var(--ag-cs-border-2);background:var(--ag-cs-hover-wash)}' +
    '.ag-cs-ws-pop{position:fixed;z-index:9992;box-sizing:border-box;width:280px;max-width:calc(100vw - 24px);display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:12px;border:1px solid var(--ag-cs-border-2);background:color-mix(in srgb,var(--card,#141418) 95%,transparent);backdrop-filter:blur(18px) saturate(140%);box-shadow:inset 0 1px 0 #FFFFFF1F,0 18px 42px -10px #000000B8;color:var(--foreground);font-family:var(--font-sans);user-select:none}' +
    '.ag-cs-ws-search{box-sizing:border-box;width:100%;height:28px;padding:0 9px;border-radius:7px;border:1px solid var(--_kb);background:var(--_k1);color:var(--foreground);font-family:inherit;font-size:11.5px;outline:0;transition:border-color .12s}' +
    '.ag-cs-ws-search:focus{border-color:color-mix(in srgb,var(--ag-cs-accent) 56%,var(--_kb))}' +
    '.ag-cs-ws-list{display:flex;flex-direction:column;gap:2px;max-height:264px;overflow:hidden auto;padding-right:2px}' +
    '.ag-cs-ws-opt{appearance:none;width:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--foreground);font-family:inherit;text-align:left;cursor:pointer;transition:background-color .1s,border-color .1s}' +
    '.ag-cs-ws-opt:hover{background:var(--ag-cs-hover-wash)}' +
    '.ag-cs-ws-opt[data-active="1"]{background:color-mix(in srgb,var(--ag-cs-accent) 13%,transparent);border-color:color-mix(in srgb,var(--ag-cs-accent) 30%,transparent)}' +
    '.ag-cs-ws-opt-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;font-size:12px;line-height:16px}' +
    '.ag-cs-ws-opt-left{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden}' +
    '.ag-cs-ws-dot{flex:none;width:6px;height:6px;border-radius:999px;background:var(--ag-cs-accent)}' +
    '.ag-cs-ws-opt-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}' +
    '.ag-cs-ws-opt-tok{flex:none;font-family:var(--ag-m1);font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}' +
    '.ag-cs-ws-bar{position:relative;height:3px;border-radius:999px;background:var(--_k1);overflow:hidden}' +
    '.ag-cs-ws-fill{position:absolute;inset:0 auto 0 0;border-radius:999px;background:linear-gradient(90deg,var(--ag-cs-accent),color-mix(in srgb,var(--ag-cs-accent) 62%,#38BDF8))}' +
    '.ag-cs-home-hero{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:11px;border:1px solid var(--_kb);background:linear-gradient(180deg,color-mix(in srgb,var(--ag-cs-accent) 6%,var(--card)),var(--_tb));box-shadow:var(--_sp);transition:border-color .14s}' +
    '.ag-cs-home-hero:hover{border-color:var(--ag-cs-border-2)}' +
    '.ag-cs-hero-top,.ag-cs-hero-main{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}' +
    '.ag-cs-hero-top{align-items:center}' +
    '.ag-cs-hero-pill{flex:none;padding:1.5px 7px;border-radius:999px;border:1px solid var(--_kb);background:var(--_k1);color:var(--muted-foreground);font-size:10px;font-weight:500;line-height:14px;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.ag-cs-home-hero .ag-cs-home-stat-value{font-size:24px;line-height:28px;font-weight:650;letter-spacing:-.03em}' +
    '.ag-cs-home-hero .ag-cs-home-stat-sub{margin-top:0;font-size:11px;opacity:.9}' +
    '.ag-cs-hero-segbar{display:flex;align-items:stretch;gap:2px;height:6px;border-radius:999px;background:var(--_k1);overflow:hidden}' +
    '.ag-cs-hero-seg{height:100%;border-radius:999px;min-width:3px;transition:width .24s cubic-bezier(.22,1,.36,1)}' +
    '.ag-cs-seg-cache{background:linear-gradient(90deg,#3B82F6,#38BDF8)}' +
    '.ag-cs-seg-in{background:linear-gradient(90deg,#8B5CF6,#A78BFA)}' +
    '.ag-cs-seg-out{background:linear-gradient(90deg,#10B981,#34D399)}' +
    '.ag-cs-hero-legend{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;font-size:10.5px;line-height:15px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}' +
    '.ag-cs-hero-leg-item{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}' +
    '.ag-cs-hero-leg-dot{width:6px;height:6px;border-radius:999px;flex:none}' +
    '.ag-cs-hero-leg-val{color:var(--foreground);font-family:var(--ag-m1);font-weight:500}' +
    '.ag-cs-home-stats-2x2{grid-template-columns:repeat(2,minmax(0,1fr))!important}' +
    '.ag-cs-home-stat[data-stat="model"]{padding-inline:11px;cursor:pointer}' +
    '.ag-cs-home-stat[data-stat="model"] .ag-cs-home-stat-value{font-family:var(--font-sans);font-size:12.5px;font-weight:600;letter-spacing:-.015em}' +
    '.ag-cs-heat-wrap{display:flex;flex-direction:column;gap:6px}' +
    '.ag-cs-heat-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10.5px;color:var(--muted-foreground);line-height:15px}' +
    '.ag-cs-heat-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}' +
    '.ag-cs-heat-legend{display:inline-flex;align-items:center;gap:3px;flex:none;font-size:10px}' +
    '.ag-cs-heat-sw{width:8px;height:8px;border-radius:2px;background:var(--_he)}' +
    '.ag-cs-heat-sw[data-level="1"]{background:color-mix(in srgb,var(--_di) 22%,var(--_he))}' +
    '.ag-cs-heat-sw[data-level="2"]{background:color-mix(in srgb,var(--_di) 42%,var(--_he))}' +
    '.ag-cs-heat-sw[data-level="3"]{background:color-mix(in srgb,var(--_di) 64%,var(--_he))}' +
    '.ag-cs-heat-sw[data-level="4"]{background:color-mix(in srgb,var(--_h1) 34%,color-mix(in srgb,var(--_di) 86%,var(--_he)))}' +
    '.ag-cs-home-heat[data-compact="1"]{grid-auto-columns:minmax(0,15px);justify-content:space-between;gap:4px}' +
    '.ag-cs-home-heat[data-compact="1"] .ag-cs-home-heat-cell{border-radius:3px}' +
    '.ag-cs-proj-wrap{display:flex;flex-direction:column;gap:8px}' +
    '.ag-cs-proj-list{display:flex;flex-direction:column;gap:6px}' +
    '.ag-cs-proj-row{appearance:none;width:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:9px;border:1px solid var(--_kb);background:var(--_tb);box-shadow:var(--_sp);color:var(--foreground);font-family:inherit;text-align:left;cursor:pointer;transition:var(--_t2),box-shadow .12s}' +
    '.ag-cs-proj-row:hover{border-color:var(--ag-cs-border-2);background:color-mix(in srgb,var(--foreground) 4.8%,var(--card))}' +
    '.ag-cs-proj-row[data-active="1"]{border-color:color-mix(in srgb,var(--ag-cs-accent) 42%,var(--_kb));background:color-mix(in srgb,var(--ag-cs-accent) 10%,var(--_tb))}' +
    '.ag-cs-proj-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}' +
    '.ag-cs-proj-left{display:inline-flex;align-items:center;gap:7px;min-width:0;overflow:hidden}' +
    '.ag-cs-proj-rank{flex:none;min-width:18px;font-family:var(--ag-m1);font-size:10.5px;font-weight:600;color:var(--muted-foreground);text-align:center}' +
    '.ag-cs-proj-row[data-top="1"] .ag-cs-proj-rank{color:var(--ag-cs-accent)}' +
    '.ag-cs-proj-name{font-size:12.5px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}' +
    '.ag-cs-proj-cur{flex:none;padding:0 5px;border-radius:999px;font-size:9.5px;line-height:15px;font-weight:600;color:var(--ag-cs-accent);background:color-mix(in srgb,var(--ag-cs-accent) 14%,transparent);border:1px solid color-mix(in srgb,var(--ag-cs-accent) 28%,transparent)}' +
    '.ag-cs-proj-meta{flex:none;display:inline-flex;align-items:baseline;gap:8px;font-family:var(--ag-m1);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '.ag-cs-proj-tok{font-weight:600;color:var(--foreground)}' +
    '.ag-cs-proj-pct,.ag-cs-proj-ses{color:var(--muted-foreground);font-size:10.5px}' +
    '.ag-cs-proj-bar{position:relative;height:4px;border-radius:999px;background:var(--_k1);overflow:hidden}' +
    '.ag-cs-proj-fill{position:absolute;inset:0 auto 0 0;border-radius:999px;background:linear-gradient(90deg,var(--ag-cs-accent),color-mix(in srgb,var(--ag-cs-accent) 60%,#38BDF8))}';

  const HS_UI_EXT = {
    'zh-CN': '项目|配额|今日用量|缓存命中|新输入|输出|活跃分布|少|多|搜索项目…|展开全部 {n} 个项目|收起|全部项目|7日均|次调用|当前|占|暂无项目数据|主|子代理'.split('|'),
    'zh-TW': '專案|配額|今日用量|快取命中|新輸入|輸出|活躍分佈|少|多|搜尋專案…|展開全部 {n} 個專案|收起|全部專案|7日均|次呼叫|目前|佔|暫無專案資料|主|子代理'.split('|'),
    en: 'Projects|Quotas|Today|Cache Hit|New Input|Output|Activity|Less|More|Filter projects...|Show all {n} projects|Show less|All projects|7d avg|calls|Current|share|No project usage yet|Main|Swarm'.split('|'),
  };
  const getHsExt = (l) => HS_UI_EXT[l] || HS_UI_EXT.en;

  const makeDomHelpers = (doc) => {
    const mk = (tag, cls, txt, attrs) => {
      if (txt && typeof txt === 'object') { attrs = txt; txt = null; }
      const e = doc.createElement(tag);
      if (cls) e.className = cls;
      if (txt != null) e.textContent = txt;
      if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
      return e;
    };
    const sp = (c, t, a) => mk('span', c, t, a);
    const dv = (c, t, a) => mk('div', c, t, a);
    const bt = (c, t, fn, a) => { const e = mk('button', c, t, a); e.type = 'button'; e.addEventListener('click', fn); return e; };
    const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };
    const mkSv = (t, a) => { const n = doc.createElementNS('http://www.w3.org/2000/svg', t); for (let i = 0; i < a.length; i += 2) n.setAttribute(a[i], a[i + 1]); return n; };
    return { mk, sp, dv, bt, ap, mkSv };
  };

  const renderWorkspacePicker = ({
    doc, win, wsList, activeWorkspace, detectedCurrentWorkspace, ui, rl, fmtTok, markNoTr, clrEl,
    getPop, setPop, closeWsPop, onSelect,
  }) => {
    const { mk, sp, dv, bt, ap, mkSv } = makeDomHelpers(doc);
    const picker = dv('ag-cs-ws-picker');
    const allWsLbl = ui.workspaceAll || rl[12];
    const allWsTok = wsList.reduce((s, w) => s + w.tokens, 0);
    const curWsObj = activeWorkspace === 'all' ? null : wsList.find((w) => w.id === activeWorkspace);
    const fIco = isFn(doc?.createElementNS)
      ? ap(mkSv('svg', ['class', 'ag-cs-ws-btn-ico', 'viewBox', '0 0 24 24', 'aria-hidden', 'true']), mkSv('path', ['d', 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z']))
      : null;
    const chIco = isFn(doc?.createElementNS)
      ? ap(mkSv('svg', ['class', 'ag-cs-ws-btn-chev', 'viewBox', '0 0 24 24', 'aria-hidden', 'true']), mkSv('path', ['d', 'M6 9l6 6 6-6']))
      : null;

    const wsBtn = ap(
      bt('ag-cs-ws-btn', '', (ev) => {
        ev?.stopPropagation?.();
        if (getPop()) { closeWsPop(); wsBtn.setAttribute('aria-expanded', 'false'); return; }
        const host = doc?.body;
        if (!host) return;
        const pop = markNoTr(dv('ag-cs-ws-pop', { 'data-ag-ws-pop': '1', role: 'listbox' }));
        const inp = mk('input', 'ag-cs-ws-search', { type: 'text', placeholder: rl[9], 'aria-label': rl[9] });
        const listBox = dv('ag-cs-ws-list');
        const topTok = Math.max(1, wsList[0]?.tokens || 1);
        const drawList = (q) => {
          clrEl(listBox);
          const ql = String(q || '').trim().toLowerCase();
          const mkRow = (id, name, tok, isCur, pct) => {
            const r = bt('ag-cs-ws-opt', '', () => { closeWsPop(); onSelect(id); }, { 'data-active': activeWorkspace === id ? '1' : '0', 'data-ws-opt': id });
            const left = ap(sp('ag-cs-ws-opt-left'), isCur ? sp('ag-cs-ws-dot') : null, sp('ag-cs-ws-opt-name', name));
            ap(r, ap(dv('ag-cs-ws-opt-row'), left, sp('ag-cs-ws-opt-tok', fmtTok(tok))));
            if (pct > 0) {
              const fl = sp('ag-cs-ws-fill');
              fl.style?.setProperty?.('width', `${pct}%`);
              ap(r, ap(dv('ag-cs-ws-bar'), fl));
            }
            return r;
          };
          if (!ql) ap(listBox, mkRow('all', allWsLbl, allWsTok, false, 0));
          for (const w of wsList) {
            if (ql && !w.id.toLowerCase().includes(ql)) continue;
            ap(listBox, mkRow(w.id, w.id, w.tokens, detectedCurrentWorkspace && w.id === detectedCurrentWorkspace, Math.max(4, Math.round((w.tokens / topTok) * 100))));
          }
        };
        inp.addEventListener('input', () => drawList(inp.value));
        drawList('');
        ap(pop, inp, listBox);
        host.appendChild(pop);
        wsBtn.setAttribute('aria-expanded', 'true');
        const rc = wsBtn.getBoundingClientRect?.();
        if (rc && pop.style) {
          const vw = +(win?.innerWidth || 1280), vh = +(win?.innerHeight || 800), pw = 280, ph = Math.min(320, pop.offsetHeight || 300);
          const left = Math.max(8, Math.min(rc.left, vw - pw - 8));
          const top = rc.bottom + 6 + ph <= vh - 8 ? rc.bottom + 6 : Math.max(8, rc.top - ph - 6);
          pop.style.left = `${Math.round(left)}px`;
          pop.style.top = `${Math.round(top)}px`;
        }
        const onDown = (e) => {
          const cur = getPop();
          if (cur && !cur.contains?.(e?.target) && !wsBtn.contains?.(e?.target)) { closeWsPop(); wsBtn.setAttribute('aria-expanded', 'false'); }
        };
        const onKey = (e) => { if (e?.key === 'Escape') { closeWsPop(); wsBtn.setAttribute('aria-expanded', 'false'); wsBtn.focus?.(); } };
        doc.addEventListener?.('pointerdown', onDown, true);
        doc.addEventListener?.('keydown', onKey, true);
        setPop(pop, () => { doc.removeEventListener?.('pointerdown', onDown, true); doc.removeEventListener?.('keydown', onKey, true); });
        try { inp.focus?.(); } catch {}
      }, { 'data-ag-cs-ws-filter': '1', 'data-filtered': curWsObj ? '1' : '0', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': ui.workspaceFilterAria || 'Workspace filter' }),
      fIco, sp('ag-cs-ws-btn-name', curWsObj ? curWsObj.id : allWsLbl), sp('ag-cs-ws-btn-tok', fmtTok(curWsObj ? curWsObj.tokens : allWsTok)), chIco
    );
    ap(picker, wsBtn);
    if (curWsObj) ap(picker, bt('ag-cs-ws-clear', '×', () => onSelect('all'), { title: rl[12], 'aria-label': rl[12] }));
    return picker;
  };

  const renderHeroOverview = ({
    doc, data, ui, fb, scL, rl, lang, metricMode, mFb, dm, skeleton, arch, ar, arSplit,
    fmtTok, fmtCnt, fmtD, fmt, usageCore, markNoTr, onHeatOver, onHeatLeave, setHeatTipEl, onFocusModel,
  }) => {
    const { sp, dv, ap } = makeDomHelpers(doc);
    const HC = 'ag-cs-home-', stC = HC + 'stat', skA = skeleton ? { 'data-skeleton': '' } : null;
    const cacheVal = isFin(data.cacheHitRate) ? usageCore.fmtPct(data.cacheHitRate * 100, 1) : '—';
    const cacheTitle = isFin(data.cacheHitRate) ? `${ui.cacheRead || 'Cache'}: ${fmtTok(data.cacheReadTokens || 0)} / ${fmtTok(data.totalInput || 0)}${data.peakHour ? ` · ${data.peakHour}` : ''}` : data.peakHour || '—';
    const subTok = toNum(data.subagentTokens), subSes = toNum(data.subagentSessions), subPct = data.tokens > 0 && subTok > 0 ? Math.round((subTok / data.tokens) * 100) : 0;
    const uL = 'subagentsUnit,tokenUnit,swarmBadge'.split(',').map((k, i) => ui[k] || fb[i]);
    const swarmSub = subTok > 0 ? `${rl[18]} ${100 - subPct}% · ${rl[19]} ${subPct}%` : '';
    const sT = `${data.sessions}${subSes > 0 ? ` + ${subSes} ${uL[0]}` : ''}${arSplit ? ` (${arSplit})` : ''}`;
    const sTip = arch > 0 && scL[6] ? `${sT} · ${scL[6]}` : sT;
    const isCn = lang === 'zh-CN', isTw = lang === 'zh-TW';
    const uCR = toNum(data.cacheReadTokens), uOut = toNum(data.outputTokens), uIn = Math.max(0, toNum(data.totalInput) - uCR);
    const tokBreakdown = uCR > 0 ? `${rl[4]} ${fmtTok(uIn)} + ${rl[3]} ${fmtTok(uCR)} + ${rl[5]} ${fmtTok(uOut)}` : '';
    const cacheTag = metricMode !== 'billable' && uCR > 0
      ? (isCn ? `含缓存 ${fmtTok(uCR)}` : isTw ? `含快取 ${fmtTok(uCR)}` : `incl. ${fmtTok(uCR)} cache`)
      : '';
    const tokSub = cacheTag || swarmSub || scL[4];
    const tokTip = `${fmtCnt(data.tokens)} ${uL[1]}${tokBreakdown ? ` (${tokBreakdown})` : ''}${swarmSub ? ` · ${swarmSub}` : ''}`;
    const tokLbl = metricMode === 'billable' ? mFb[2] : (ui.kpiTokens || 'Total tokens');
    const heroVal = sp(stC + '-value', skeleton ? '' : fmtTok(data.tokens));
    const heroSub = !skeleton && tokSub ? sp(stC + '-sub', tokSub) : null;
    if (!skeleton) { heroVal.title = tokTip; if (heroSub) heroSub.title = tokTip; }
    const heroPill = !skeleton && (swarmSub || isFin(data.cacheHitRate)) ? sp('ag-cs-hero-pill', swarmSub || `${rl[3]} ${cacheVal}`) : null;
    const hero = ap(dv(HC + 'hero', { 'data-stat': 'tokens', ...skA }), ap(dv('ag-cs-hero-top'), sp(stC + '-label', tokLbl), heroPill), ap(dv('ag-cs-hero-main'), heroVal, heroSub));

    if (!skeleton && data.tokens > 0) {
      const segDefs = metricMode === 'billable'
        ? [[uIn, 'ag-cs-seg-in', rl[4]], [uOut, 'ag-cs-seg-out', rl[5]]]
        : [[uCR, 'ag-cs-seg-cache', rl[3]], [uIn, 'ag-cs-seg-in', rl[4]], [uOut, 'ag-cs-seg-out', rl[5]]];
      const segSum = segDefs.reduce((s, x) => s + x[0], 0);
      if (segSum > 0) {
        const segBar = dv('ag-cs-hero-segbar'), segLeg = dv('ag-cs-hero-legend');
        for (const [sv0, cls, lb0] of segDefs) {
          if (sv0 <= 0) continue;
          const pct = (sv0 / segSum) * 100;
          const segEl = sp('ag-cs-hero-seg ' + cls);
          segEl.style?.setProperty?.('width', `${Math.max(2, pct).toFixed(1)}%`);
          ap(segBar, segEl);
          ap(segLeg, ap(sp('ag-cs-hero-leg-item'), sp('ag-cs-hero-leg-dot ' + cls), sp('', lb0), sp('ag-cs-hero-leg-val', fmtTok(sv0)), sp('', `${pct >= 1 ? pct.toFixed(1) : '<1'}%`)));
        }
        ap(hero, segBar, segLeg);
      }
    }

    const topMod = data.models?.[0] || null;
    const topModPct = topMod && data.tokens > 0 ? ((topMod.tokens / data.tokens) * 100).toFixed(1) : '';
    const todaySub = `${fmtCnt(toNum(data.todayCalls))} ${rl[14]}${toNum(data.avg7dTokens) > 0 ? ` · ${rl[13]} ${fmtTok(data.avg7dTokens)}` : ''}`;
    const sesSub = `${fmtCnt(data.calls)} ${ui.kpiCalls || 'Messages'}${arch > 0 ? ` · ${scL[3]} ${ar}` : ''}`;
    const modSub = topMod ? `${fmtTok(topMod.tokens)}${topModPct ? ` · ${rl[16]} ${topModPct}%` : ''}` : '';
    const stats = dv(stC + 's ' + stC + 's-2x2');
    for (const [k, lb, vt, tt, stx, onClick] of [
      ['today', rl[2], fmtTok(toNum(data.todayTokens)), `${fmtCnt(toNum(data.todayTokens))} ${uL[1]} · ${todaySub}`, todaySub],
      ['sessions', ui.kpiSessions || 'Sessions', fmtCnt(data.sessions), sTip, sesSub],
      ['cache', ui.kpiCacheHit || 'Cache Hit Rate', cacheVal, cacheTitle, scL[4]],
      ['model', ui.kpiFavModel || 'Favorite model', dm, topMod ? `${dm} · ${modSub}` : dm, modSub, topMod ? () => onFocusModel(dm) : null],
    ]) {
      const cell = dv(stC, { 'data-stat': k, ...skA }), val = sp(stC + '-value', skeleton ? '' : vt), sEl = !skeleton && stx ? sp(stC + '-sub', stx) : null;
      if (!skeleton) { val.title = tt; if (sEl) sEl.title = tt; if (onClick) cell.addEventListener('click', onClick); }
      ap(stats, ap(cell, sp(stC + '-label', lb), val, sEl));
    }

    const allCells = data.grid.cells || [];
    const firstAct = allCells.findIndex((c) => c.tokens > 0);
    let sliceAt = firstAct >= 0 ? firstAct - (firstAct % 7) : Math.max(0, allCells.length - 70);
    sliceAt = Math.min(sliceAt, Math.max(0, allCells.length - 70));
    sliceAt -= sliceAt % 7;
    const shownCells = allCells.slice(sliceAt);
    const heat = dv(HC + 'heat', { ...skA, 'data-local-only': '1', 'data-compact': shownCells.length <= 112 ? '1' : '0' });
    const heatFrag = isFn(doc?.createDocumentFragment) ? doc.createDocumentFragment() : heat;
    for (const c of shownCells) {
      const lv = c.level, tip = skeleton ? '' : `${fmtD(fmt, c.date)} — ${fmtTok(c.tokens)} ${uL[1]}`;
      ap(heatFrag, sp(HC + 'heat-cell', skeleton ? { 'data-level': lv } : { 'data-level': lv, 'data-tip': tip, 'aria-label': tip }));
    }
    if (heatFrag !== heat) ap(heat, heatFrag);
    const tipEl = markNoTr(sp(HC + 'heat-hint', { 'aria-hidden': 'true' }));
    setHeatTipEl(tipEl);
    ap(heat, tipEl);
    heat.addEventListener('mouseover', (ev) => { const t = ev.target?.closest?.('.' + HC + 'heat-cell'); if (t) onHeatOver(t, heat); });
    heat.addEventListener('mouseleave', onHeatLeave);
    const heatLeg = ap(sp('ag-cs-heat-legend'), sp('', rl[7]), ...[0, 1, 2, 3, 4].map((lv) => sp('ag-cs-heat-sw', { 'data-level': lv })), sp('', rl[8]));
    const heatMeta = sp('ag-cs-heat-meta', `${rl[6]} · ${ui.kpiDays || 'Active days'} ${fmtCnt(data.activeDays)}${data.peakHour ? ` · ${data.peakHour}` : ''}`);
    const heatWrap = ap(dv('ag-cs-heat-wrap'), ap(dv('ag-cs-heat-head'), heatMeta, heatLeg), heat);
    return { hero, stats, heatWrap };
  };

  const renderProjectsView = ({
    doc, wsList, activeWorkspace, detectedCurrentWorkspace, projectsExpanded, ui, rl, fmtTok,
    onSelectWorkspace, onResetWorkspace, onToggleExpand,
  }) => {
    const { sp, dv, bt, ap } = makeDomHelpers(doc);
    const HC = 'ag-cs-home-';
    const pWrap = dv('ag-cs-proj-wrap');
    if (activeWorkspace !== 'all') {
      ap(pWrap, ap(dv(HC + 'focus-bar'), sp(HC + 'focus-info', activeWorkspace), bt(HC + 'focus-reset', rl[12], onResetWorkspace)));
    }
    if (!wsList.length) return ap(pWrap, dv(HC + 'models-empty', rl[17]));
    const wsTot = Math.max(1, wsList.reduce((s, w) => s + w.tokens, 0));
    const topWs = Math.max(1, wsList[0].tokens);
    const shownWs = projectsExpanded ? wsList : wsList.slice(0, 8);
    const pList = dv('ag-cs-proj-list');
    shownWs.forEach((w, idx) => {
      const pct = ((w.tokens / wsTot) * 100).toFixed(1);
      const bw = Math.max(3, Math.round((w.tokens / topWs) * 100));
      const isCur = detectedCurrentWorkspace && w.id === detectedCurrentWorkspace;
      const row = bt('ag-cs-proj-row', '', () => onSelectWorkspace(w.id), { 'data-proj-id': w.id, 'data-top': idx < 3 ? '1' : '0', 'data-active': activeWorkspace === w.id ? '1' : '0' });
      const left = ap(sp('ag-cs-proj-left'), sp('ag-cs-proj-rank', String(idx + 1)), sp('ag-cs-proj-name', w.id), isCur ? sp('ag-cs-proj-cur', rl[15]) : null);
      const meta = ap(sp('ag-cs-proj-meta'), sp('ag-cs-proj-tok', fmtTok(w.tokens)), sp('ag-cs-proj-pct', `${pct}%`), sp('ag-cs-proj-ses', `${w.sessions} ${ui.sessionsUnit || 'sessions'}`));
      const fill = sp('ag-cs-proj-fill');
      fill.style?.setProperty?.('width', `${bw}%`);
      ap(pList, ap(row, ap(dv('ag-cs-proj-top'), left, meta), ap(dv('ag-cs-proj-bar'), fill)));
    });
    ap(pWrap, pList);
    if (wsList.length > 8) {
      ap(pWrap, bt(HC + 'models-more', projectsExpanded ? rl[11] : rl[10].replace('{n}', wsList.length), onToggleExpand));
    }
    return pWrap;
  };

  const api = { VIEWS_CSS, getHsExt, renderWorkspacePicker, renderHeroOverview, renderProjectsView };
  G.__agPrismHomeViews = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis < 'u' ? globalThis : window);
