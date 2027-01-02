// Home Studio views: glass workspace picker, hero breakdown card, Codex heatmap, and multi-model workspace/conversation breakdown
(function (G) {
'use strict';
if (!G) return;
const isFn = (v) => typeof v === 'function', isFin = (v) => typeof v === 'number' && Number.isFinite(v), toNum = (v) => (isFin(v) ? v : Number.isFinite(Number(v)) ? Number(v) : 0);
const LT = ':is(html[data-ag-cs-theme="light"],html>body:is(.theme-light,.light-theme,.light)) ';
const VIEWS_CSS =
  '.ag-cs-home-panel{width:600px;border-radius:14px}.ag-cs-home-panel[data-expanded="1"]{width:100%}' +
  '.ag-cs-home-panel-head{flex-wrap:nowrap;gap:8px}.ag-cs-home-head-left,.ag-cs-home-head-right{flex-wrap:nowrap;gap:6px;min-width:0}' +
  '.ag-cs-home-subbar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}' +
  '.ag-cs-home-subtools{display:inline-flex;align-items:center;gap:6px;flex-wrap:nowrap;margin-left:auto}' +
  '.ag-cs-home-chart-plot,.ag-cs-home-chart-axis{margin-left:48px!important}.ag-cs-home-chart-tick{left:-48px!important;width:42px!important}' +
  '.ag-cs-home-model{flex-wrap:wrap}.ag-cs-home-model-effs{flex:0 0 100%;padding:1px 0 1px 16px;font-family:var(--ag-m1);font-size:10.5px;line-height:15px;color:var(--muted-foreground);opacity:.84;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
  '.ag-cs-ws-picker{display:inline-flex;align-items:center;gap:4px;min-width:0;max-width:264px}' +
  '.ag-cs-ws-btn{appearance:none;display:inline-flex;align-items:center;gap:6px;height:26px;max-width:240px;padding:0 9px;border:1px solid var(--_kb);border-radius:8px;background:var(--_tb);box-shadow:var(--_sp);color:var(--foreground);font-family:inherit;font-size:11.5px;font-weight:500;cursor:pointer;min-width:0;transition:var(--_t2),box-shadow .12s}' +
  '.ag-cs-ws-btn:hover,.ag-cs-ws-clear:hover,.ag-cs-mfilter-chip:hover,.ag-cs-mfilter-clr:hover{border-color:var(--ag-cs-border-2);background:var(--ag-cs-hover-wash)}' +
  '.ag-cs-ws-btn[data-filtered="1"]{border-color:color-mix(in srgb,var(--ag-cs-accent) 38%,var(--_kb));background:color-mix(in srgb,var(--ag-cs-accent) 9%,var(--_tb))}' +
  ':is(.ag-cs-ws-btn,.ag-cs-ws-clear,.ag-cs-proj-row,.ag-cs-mfilter-chip,.ag-cs-mfilter-clr):focus-visible{outline:2px solid var(--ag-cs-accent);outline-offset:1px}' +
  '.ag-cs-ws-btn-name,.ag-cs-ws-opt-name,.ag-cs-proj-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}' +
  '.ag-cs-ws-btn-tok{flex:none;font-family:var(--ag-m1);font-size:10.5px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}' +
  '.ag-cs-ws-btn-ico,.ag-cs-ws-btn-chev{flex:none;width:12px;height:12px;color:var(--muted-foreground);fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
  '.ag-cs-ws-clear{appearance:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:1px solid var(--_kb);border-radius:6px;background:var(--_tb);color:var(--muted-foreground);font-size:12px;line-height:1;cursor:pointer;flex:none;transition:var(--_t2)}' +
  '.ag-cs-ws-clear:hover,.ag-cs-mfilter-chip:hover,.ag-cs-mfilter-clr:hover{color:var(--foreground)}' +
  '.ag-cs-ws-pop{position:fixed;z-index:9992;box-sizing:border-box;width:280px;max-width:calc(100vw - 24px);display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:12px;border:1px solid var(--ag-cs-border-2);background:color-mix(in srgb,var(--card,#141418) 95%,transparent);backdrop-filter:blur(18px) saturate(140%);box-shadow:inset 0 1px 0 #FFFFFF1F,0 18px 42px -10px #000000B8;color:var(--foreground);font-family:var(--font-sans);user-select:none}' +
  '.ag-cs-ws-search{box-sizing:border-box;width:100%;height:28px;padding:0 9px;border-radius:7px;border:1px solid var(--_kb);background:var(--_k1);color:var(--foreground);font-family:inherit;font-size:11.5px;outline:0;transition:border-color .12s}' +
  '.ag-cs-ws-search:focus{border-color:color-mix(in srgb,var(--ag-cs-accent) 56%,var(--_kb))}' +
  '.ag-cs-ws-list{display:flex;flex-direction:column;gap:2px;max-height:264px;overflow:hidden auto;padding-right:2px}' +
  '.ag-cs-ws-opt{appearance:none;width:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--foreground);font-family:inherit;text-align:left;cursor:pointer;transition:background-color .1s,border-color .1s}' +
  '.ag-cs-ws-opt:hover{background:var(--ag-cs-hover-wash)}.ag-cs-ws-opt[data-active="1"]{background:color-mix(in srgb,var(--ag-cs-accent) 13%,transparent);border-color:color-mix(in srgb,var(--ag-cs-accent) 30%,transparent)}' +
  '.ag-cs-ws-opt-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;font-size:12px;line-height:16px}' +
  '.ag-cs-ws-opt-left,.ag-cs-proj-left{display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden}' +
  '.ag-cs-ws-dot{flex:none;width:6px;height:6px;border-radius:999px;background:var(--ag-cs-accent)}' +
  '.ag-cs-ws-opt-name{font-weight:500}.ag-cs-ws-opt-tok{flex:none;font-family:var(--ag-m1);font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}' +
  '.ag-cs-ws-bar{position:relative;height:3px;border-radius:999px;background:var(--_k1);overflow:hidden}' +
  '.ag-cs-ws-fill{position:absolute;inset:0 auto 0 0;border-radius:999px;background:linear-gradient(90deg,var(--ag-cs-accent),color-mix(in srgb,var(--ag-cs-accent) 62%,#38BDF8))}' +
  '.ag-cs-home-hero{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:11px;border:1px solid var(--_kb);background:linear-gradient(180deg,color-mix(in srgb,var(--ag-cs-accent) 6%,var(--card)),var(--_tb));box-shadow:var(--_sp);transition:border-color .14s}' +
  '.ag-cs-home-hero:hover{border-color:var(--ag-cs-border-2)}.ag-cs-hero-top,.ag-cs-hero-main{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}.ag-cs-hero-top{align-items:center}' +
  '.ag-cs-hero-pill{flex:none;padding:1.5px 7px;border-radius:999px;border:1px solid var(--_kb);background:var(--_k1);color:var(--muted-foreground);font-size:10px;font-weight:500;line-height:14px;white-space:nowrap;font-variant-numeric:tabular-nums}' +
  '.ag-cs-home-hero .ag-cs-home-stat-value{font-size:24px;line-height:28px;font-weight:650;letter-spacing:-.03em}.ag-cs-home-hero .ag-cs-home-stat-sub{margin-top:0;font-size:11px;opacity:.9}' +
  '.ag-cs-hero-segbar{display:flex;align-items:stretch;gap:2px;height:6px;border-radius:999px;background:var(--_k1);overflow:hidden}' +
  '.ag-cs-hero-seg,.ag-cs-proj-seg{height:100%;border-radius:999px;min-width:3px}.ag-cs-hero-seg{transition:width .24s cubic-bezier(.22,1,.36,1)}' +
  '.ag-cs-seg-cache{background:linear-gradient(90deg,#3B82F6,#38BDF8)}.ag-cs-seg-in{background:linear-gradient(90deg,#8B5CF6,#A78BFA)}.ag-cs-seg-out{background:linear-gradient(90deg,#10B981,#34D399)}' +
  '.ag-cs-hero-legend{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;font-size:10.5px;line-height:15px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}' +
  '.ag-cs-hero-leg-item,.ag-cs-msel-item{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}.ag-cs-hero-leg-dot{width:6px;height:6px;border-radius:999px;flex:none}' +
  '.ag-cs-hero-leg-val,.ag-cs-proj-mtok{color:var(--foreground);font-family:var(--ag-m1);font-weight:500}' +
  '.ag-cs-home-stats-2x2{grid-template-columns:repeat(2,minmax(0,1fr))!important}.ag-cs-home-stat[data-stat="model"]{padding-inline:11px;cursor:pointer}' +
  '.ag-cs-home-stat[data-stat="model"] .ag-cs-home-stat-value{font-family:var(--font-sans);font-size:13px;font-weight:600;letter-spacing:-.015em}' +
  '.ag-cs-heat-card{display:flex;flex-direction:column;gap:8px;padding:11px 13px 12px;border-radius:11px;border:1px solid var(--_kb);background:var(--_tb);box-shadow:var(--_sp)}' +
  '.ag-cs-heat-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:10.5px;color:var(--muted-foreground);line-height:15px}' +
  '.ag-cs-heat-meta{display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}.ag-cs-heat-title{color:var(--foreground);font-weight:600;font-size:11px}' +
  '.ag-cs-heat-chip{padding:1px 6px;border-radius:999px;background:var(--_k1);border:1px solid var(--_kb);font-family:var(--ag-m1);font-size:10px;color:var(--muted-foreground);font-variant-numeric:tabular-nums;white-space:nowrap}.ag-cs-heat-chip strong{color:var(--foreground);font-weight:600}' +
  '.ag-cs-heat-legend{display:inline-flex;align-items:center;gap:3px;flex:none;font-size:10px}' +
  '.ag-cs-heat-sw{width:9px;height:9px;border-radius:2.5px;background:var(--_he);box-shadow:inset 0 0 0 1px #FFFFFF0D}' +
  '.ag-cs-heat-sw[data-level="1"],.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="1"]{background:#0E4429;box-shadow:none}' +
  '.ag-cs-heat-sw[data-level="2"],.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="2"]{background:#006D32;box-shadow:none}' +
  '.ag-cs-heat-sw[data-level="3"],.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="3"]{background:#26A641;box-shadow:none}' +
  '.ag-cs-heat-sw[data-level="4"],.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="4"]{background:#39D353;box-shadow:0 0 5px #39D3534D}' +
  '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="5"]{background:#56F070;box-shadow:0 0 8px #56F07066}' +
  '.ag-cs-heat-months{position:relative;height:13px;margin-left:22px;font-size:9.5px;line-height:13px;color:var(--muted-foreground);opacity:.82}.ag-cs-heat-mon{position:absolute;top:0;white-space:nowrap}' +
  '.ag-cs-heat-body{display:flex;align-items:stretch;gap:5px;min-width:0}' +
  '.ag-cs-heat-days{flex:none;width:17px;display:grid;grid-template-rows:repeat(7,1fr);gap:3px;font-size:9.5px;line-height:1;color:var(--muted-foreground);opacity:.74;text-align:right;align-items:center}' +
  '.ag-cs-heat-body .ag-cs-home-heat{flex:1 1 auto;min-width:0;gap:3px}' +
  '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell{border-radius:3px;box-shadow:inset 0 0 0 1px #FFFFFF0C;transition:transform .12s ease,box-shadow .12s ease,background-color .15s}' +
  '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell:hover{transform:scale(1.24);z-index:3;box-shadow:0 0 0 1.5px var(--foreground)}' +
  LT + '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="0"]{background:#EBEDF0;box-shadow:inset 0 0 0 1px #0F172A0F}' +
  LT + '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="1"]{background:#9BE9A8}' +
  LT + '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="2"]{background:#40C463}' +
  LT + '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="3"]{background:#30A14E}' +
  LT + '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="4"]{background:#216E39;box-shadow:none}' +
  LT + '.ag-cs-home-heat[data-codex="1"] .ag-cs-home-heat-cell[data-level="5"]{background:#14532D;box-shadow:none}' +
  '.ag-cs-proj-wrap{display:flex;flex-direction:column;gap:8px}.ag-cs-proj-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.ag-cs-proj-list{display:flex;flex-direction:column;gap:6px}' +
  '.ag-cs-proj-row,.ag-cs-conv-row{appearance:none;width:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:9px;border:1px solid var(--_kb);background:var(--_tb);box-shadow:var(--_sp);color:var(--foreground);font-family:inherit;text-align:left;transition:var(--_t2),box-shadow .12s}' +
  '.ag-cs-proj-row{cursor:pointer}.ag-cs-proj-row:hover,.ag-cs-conv-row:hover{border-color:var(--ag-cs-border-2);background:color-mix(in srgb,var(--foreground) 4.8%,var(--card))}' +
  '.ag-cs-proj-row[data-active="1"]{border-color:color-mix(in srgb,var(--ag-cs-accent) 42%,var(--_kb));background:color-mix(in srgb,var(--ag-cs-accent) 10%,var(--_tb))}' +
  '.ag-cs-proj-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}' +
  '.ag-cs-proj-rank{flex:none;min-width:18px;font-family:var(--ag-m1);font-size:10.5px;font-weight:600;color:var(--muted-foreground);text-align:center}.ag-cs-proj-row[data-top="1"] .ag-cs-proj-rank{color:var(--ag-cs-accent)}' +
  '.ag-cs-proj-name{font-size:12.5px;font-weight:500}' +
  '.ag-cs-proj-cur,.ag-cs-conv-ws{flex:none;padding:0 5px;border-radius:999px;font-size:9.5px;line-height:15px;font-weight:600;color:var(--ag-cs-accent);background:color-mix(in srgb,var(--ag-cs-accent) 13%,transparent);border:1px solid color-mix(in srgb,var(--ag-cs-accent) 26%,transparent);max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
  '.ag-cs-conv-ws{color:var(--muted-foreground);background:var(--_k1);border-color:var(--_kb);font-weight:500}' +
  '.ag-cs-proj-meta{flex:none;display:inline-flex;align-items:baseline;gap:7px;font-family:var(--ag-m1);font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap}' +
  '.ag-cs-proj-tok{font-weight:600;color:var(--foreground)}.ag-cs-proj-pct,.ag-cs-proj-ses{color:var(--muted-foreground);font-size:10.5px}' +
  '.ag-cs-proj-bar{display:flex;align-items:stretch;gap:1.5px;height:4.5px;border-radius:999px;background:var(--_k1);overflow:hidden}' +
  '.ag-cs-proj-mods{display:flex;align-items:center;flex-wrap:wrap;gap:3px 10px;font-size:10.5px;line-height:15px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}' +
  '.ag-cs-proj-mod{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}.ag-cs-proj-mdot{width:6px;height:6px;border-radius:2px;flex:none}' +
  '.ag-cs-mfilter-bar{display:flex;align-items:center;flex-wrap:wrap;gap:5px;padding:7px 9px;border-radius:9px;border:1px solid var(--_kb);background:var(--_k1)}' +
  '.ag-cs-mfilter-lbl{font-size:10px;font-weight:600;color:var(--muted-foreground);margin-right:2px;white-space:nowrap}' +
  '.ag-cs-mfilter-chip{appearance:none;display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:999px;border:1px solid var(--_kb);background:var(--_tb);color:var(--muted-foreground);font-family:inherit;font-size:10.5px;font-weight:500;cursor:pointer;white-space:nowrap;transition:var(--_t2),box-shadow .12s}' +
  '.ag-cs-mfilter-chip[data-active="1"]{color:var(--foreground);font-weight:600;border-color:var(--_mc,var(--ag-cs-accent));background:color-mix(in srgb,var(--_mc,var(--ag-cs-accent)) 18%,var(--_tb));box-shadow:0 0 0 1px color-mix(in srgb,var(--_mc,var(--ag-cs-accent)) 28%,transparent)}' +
  '.ag-cs-mfilter-clr{appearance:none;margin-left:auto;height:22px;padding:0 7px;border-radius:999px;border:1px solid var(--_kb);background:transparent;color:var(--muted-foreground);font-family:inherit;font-size:10px;cursor:pointer;transition:var(--_t2)}' +
  '.ag-cs-msel-card{display:flex;flex-direction:column;gap:7px;padding:9px 11px;border-radius:10px;border:1px solid color-mix(in srgb,var(--ag-cs-accent) 30%,var(--_kb));background:linear-gradient(180deg,color-mix(in srgb,var(--ag-cs-accent) 7%,var(--card)),var(--_tb));box-shadow:var(--_sp)}' +
  '.ag-cs-msel-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;line-height:16px}.ag-cs-msel-title{font-weight:600;color:var(--foreground)}' +
  '.ag-cs-msel-sum{display:inline-flex;align-items:baseline;gap:7px;font-family:var(--ag-m1);font-variant-numeric:tabular-nums}.ag-cs-msel-tot{font-size:14px;font-weight:650;color:var(--foreground)}.ag-cs-msel-sub{font-size:10.5px;color:var(--muted-foreground)}' +
  '.ag-cs-msel-grid{display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}.ag-cs-proj-other{opacity:.72;font-size:10px}';

const HS_UI_EXT = {
  'zh-CN': '项目|配额|今日用量|缓存命中|新输入|输出|活跃热力图|少|多|搜索项目…|展开全部 {n} 项|收起|全部项目|7日均|次调用|当前|占|暂无项目数据|主|子代理|工作区排行|对话明细|连续 {n} 天|峰值|无活动|次|一,三,五|月|模型对比|清空|已选 {n} 个模型|合计|命中 {n} 项|其余|总|当前范围暂无所选模型的用量记录'.split('|'),
  'zh-TW': '專案|配額|今日用量|快取命中|新輸入|輸出|活躍熱力圖|少|多|搜尋專案…|展開全部 {n} 項|收起|全部專案|7日均|次呼叫|目前|佔|暫無專案資料|主|子代理|工作區排行|對話明細|連續 {n} 天|峰值|無活動|次|一,三,五|月|模型對比|清除|已選 {n} 個模型|合計|命中 {n} 項|其餘|總|目前範圍暫無所選模型的用量記錄'.split('|'),
  en: 'Projects|Quotas|Today|Cache Hit|New Input|Output|Activity|Less|More|Filter projects...|Show all {n}|Show less|All projects|7d avg|calls|Current|share|No project usage yet|Main|Swarm|Workspaces|Conversations|{n}d streak|Peak|No activity|calls|Mon,Wed,Fri||Compare|Clear|{n} selected|Subtotal|{n} matched|other|total|No usage for selected models'.split('|'),
};
const EN_MON = 'Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec'.split(',');
const getHsExt = (l) => HS_UI_EXT[l] || HS_UI_EXT.en;
const isLight = (d) => d?.documentElement?.getAttribute?.('data-ag-cs-theme') === 'light' || /(?:^|\s)(?:theme-light|light-theme|light)(?:\s|$)/.test(String(d?.body?.className || ''));
const shortM = (id) => String(id || '').replace(/^Gemini\s+/i, '');
const domH = (doc) => {
  const mk = (tag, cls, txt, a) => {
    if (txt && typeof txt === 'object') { a = txt; txt = null; }
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    if (a) for (const k in a) e.setAttribute(k, a[k]);
    return e;
  };
  return {
    mk, sp: (c, t, a) => mk('span', c, t, a), dv: (c, t, a) => mk('div', c, t, a),
    bt: (c, t, fn, a) => { const e = mk('button', c, t, a); e.type = 'button'; e.addEventListener('click', fn); return e; },
    ap: (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; },
    sv: (t, a) => { const n = doc.createElementNS('http://www.w3.org/2000/svg', t); for (let i = 0; i < a.length; i += 2) n.setAttribute(a[i], a[i + 1]); return n; },
  };
};

const renderWorkspacePicker = (o) => {
  const { doc, win, wsList, activeWorkspace: curWs, detectedCurrentWorkspace: detWs, ui, rl, fmtTok, markNoTr, clrEl, getPop, setPop, closeWsPop, onSelect } = o;
  const { mk, sp, dv, bt, ap, sv } = domH(doc);
  const picker = dv('ag-cs-ws-picker'), allLbl = ui.workspaceAll || rl[12], allTok = wsList.reduce((s, w) => s + w.tokens, 0), curObj = curWs === 'all' ? null : wsList.find((w) => w.id === curWs);
  const fIco = isFn(doc?.createElementNS) ? ap(sv('svg', ['class', 'ag-cs-ws-btn-ico', 'viewBox', '0 0 24 24', 'aria-hidden', 'true']), sv('path', ['d', 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'])) : null;
  const chIco = isFn(doc?.createElementNS) ? ap(sv('svg', ['class', 'ag-cs-ws-btn-chev', 'viewBox', '0 0 24 24', 'aria-hidden', 'true']), sv('path', ['d', 'M6 9l6 6 6-6'])) : null;
  const wsBtn = ap(bt('ag-cs-ws-btn', '', (ev) => {
    ev?.stopPropagation?.();
    if (getPop()) { closeWsPop(); wsBtn.setAttribute('aria-expanded', 'false'); return; }
    const host = doc?.body; if (!host) return;
    const pop = markNoTr(dv('ag-cs-ws-pop', { 'data-ag-ws-pop': '1', role: 'listbox' })), inp = mk('input', 'ag-cs-ws-search', { type: 'text', placeholder: rl[9], 'aria-label': rl[9] }), listBox = dv('ag-cs-ws-list'), topTok = Math.max(1, wsList[0]?.tokens || 1);
    const draw = (q) => {
      clrEl(listBox); const ql = String(q || '').trim().toLowerCase();
      const row = (id, name, tok, isCur, pct) => {
        const r = bt('ag-cs-ws-opt', '', () => { closeWsPop(); onSelect(id); }, { 'data-active': curWs === id ? '1' : '0', 'data-ws-opt': id });
        ap(r, ap(dv('ag-cs-ws-opt-row'), ap(sp('ag-cs-ws-opt-left'), isCur ? sp('ag-cs-ws-dot') : null, sp('ag-cs-ws-opt-name', name)), sp('ag-cs-ws-opt-tok', fmtTok(tok))));
        if (pct > 0) { const fl = sp('ag-cs-ws-fill'); fl.style?.setProperty?.('width', `${pct}%`); ap(r, ap(dv('ag-cs-ws-bar'), fl)); }
        return r;
      };
      if (!ql) ap(listBox, row('all', allLbl, allTok, false, 0));
      for (const w of wsList) if (!ql || w.id.toLowerCase().includes(ql)) ap(listBox, row(w.id, w.id, w.tokens, detWs && w.id === detWs, Math.max(4, Math.round((w.tokens / topTok) * 100))));
    };
    inp.addEventListener('input', () => draw(inp.value));
    draw(''); ap(pop, inp, listBox); host.appendChild(pop); wsBtn.setAttribute('aria-expanded', 'true');
    const rc = wsBtn.getBoundingClientRect?.();
    if (rc && pop.style) {
      const vw = +(win?.innerWidth || 1280), vh = +(win?.innerHeight || 800), ph = Math.min(320, pop.offsetHeight || 300);
      pop.style.left = `${Math.round(Math.max(8, Math.min(rc.left, vw - 288)))}px`;
      pop.style.top = `${Math.round(rc.bottom + 6 + ph <= vh - 8 ? rc.bottom + 6 : Math.max(8, rc.top - ph - 6))}px`;
    }
    const onDown = (e) => { const c = getPop(); if (c && !c.contains?.(e?.target) && !wsBtn.contains?.(e?.target)) { closeWsPop(); wsBtn.setAttribute('aria-expanded', 'false'); } };
    const onKey = (e) => { if (e?.key === 'Escape') { closeWsPop(); wsBtn.setAttribute('aria-expanded', 'false'); wsBtn.focus?.(); } };
    doc.addEventListener?.('pointerdown', onDown, true); doc.addEventListener?.('keydown', onKey, true);
    setPop(pop, () => { doc.removeEventListener?.('pointerdown', onDown, true); doc.removeEventListener?.('keydown', onKey, true); });
    try { inp.focus?.(); } catch {}
  }, { 'data-ag-cs-ws-filter': '1', 'data-filtered': curObj ? '1' : '0', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': ui.workspaceFilterAria || 'Workspace filter' }), fIco, sp('ag-cs-ws-btn-name', curObj ? curObj.id : allLbl), sp('ag-cs-ws-btn-tok', fmtTok(curObj ? curObj.tokens : allTok)), chIco);
  ap(picker, wsBtn);
  if (curObj) ap(picker, bt('ag-cs-ws-clear', '×', () => onSelect('all'), { title: rl[12], 'aria-label': rl[12] }));
  return picker;
};

const renderHeroOverview = (o) => {
  const { doc, data, ui, fb, scL, rl, lang, metricMode, mFb, dm, skeleton, arch, ar, arSplit, fmtTok, fmtCnt, fmtD, fmt, usageCore, markNoTr, onHeatOver, onHeatLeave, setHeatTipEl, onFocusModel } = o;
  const { sp, dv, ap } = domH(doc);
  const HC = 'ag-cs-home-', stC = HC + 'stat', skA = skeleton ? { 'data-skeleton': '' } : null;
  const cacheVal = isFin(data.cacheHitRate) ? usageCore.fmtPct(data.cacheHitRate * 100, 1) : '—';
  const cacheTitle = isFin(data.cacheHitRate) ? `${ui.cacheRead || 'Cache'}: ${fmtTok(data.cacheReadTokens || 0)} / ${fmtTok(data.totalInput || 0)}${data.peakHour ? ` · ${data.peakHour}` : ''}` : data.peakHour || '—';
  const subTok = toNum(data.subagentTokens), subSes = toNum(data.subagentSessions), subPct = data.tokens > 0 && subTok > 0 ? Math.round((subTok / data.tokens) * 100) : 0;
  const uL = 'subagentsUnit,tokenUnit,swarmBadge'.split(',').map((k, i) => ui[k] || fb[i]);
  const swarmSub = subTok > 0 ? `${rl[18]} ${100 - subPct}% · ${rl[19]} ${subPct}%` : '';
  const sT = `${data.sessions}${subSes > 0 ? ` + ${subSes} ${uL[0]}` : ''}${arSplit ? ` (${arSplit})` : ''}`, sTip = arch > 0 && (scL[5] || scL[6]) ? `${sT} · ${scL[5] || scL[6]}` : sT;
  const uCR = toNum(data.cacheReadTokens), uOut = toNum(data.outputTokens), uIn = Math.max(0, toNum(data.totalInput) - uCR);
  const tokBrk = uCR > 0 ? `${rl[4]} ${fmtTok(uIn)} + ${rl[3]} ${fmtTok(uCR)} + ${rl[5]} ${fmtTok(uOut)}` : '';
  const cacheTag = metricMode !== 'billable' && uCR > 0 ? (lang === 'zh-CN' ? `含缓存 ${fmtTok(uCR)}` : lang === 'zh-TW' ? `含快取 ${fmtTok(uCR)}` : `incl. ${fmtTok(uCR)} cache`) : '';
  const tokSub = cacheTag || swarmSub || scL[4], tokTip = `${fmtCnt(data.tokens)} ${uL[1]}${tokBrk ? ` (${tokBrk})` : ''}${swarmSub ? ` · ${swarmSub}` : ''}`;
  const heroVal = sp(stC + '-value', skeleton ? '' : fmtTok(data.tokens)), heroSub = !skeleton && tokSub ? sp(stC + '-sub', tokSub) : null;
  if (!skeleton) { heroVal.title = tokTip; if (heroSub) heroSub.title = tokTip; }
  const heroPill = !skeleton && (swarmSub || isFin(data.cacheHitRate)) ? sp('ag-cs-hero-pill', swarmSub || `${rl[3]} ${cacheVal}`) : null;
  const hero = ap(dv(HC + 'hero', { 'data-stat': 'tokens', ...skA }), ap(dv('ag-cs-hero-top'), sp(stC + '-label', metricMode === 'billable' ? mFb[2] : (ui.kpiTokens || 'Total tokens')), heroPill), ap(dv('ag-cs-hero-main'), heroVal, heroSub));

  if (!skeleton && data.tokens > 0) {
    const segDefs = metricMode === 'billable' ? [[uIn, 'ag-cs-seg-in', rl[4]], [uOut, 'ag-cs-seg-out', rl[5]]] : [[uCR, 'ag-cs-seg-cache', rl[3]], [uIn, 'ag-cs-seg-in', rl[4]], [uOut, 'ag-cs-seg-out', rl[5]]];
    const segSum = segDefs.reduce((s, x) => s + x[0], 0);
    if (segSum > 0) {
      const segBar = dv('ag-cs-hero-segbar'), segLeg = dv('ag-cs-hero-legend');
      for (const [sv0, cls, lb0] of segDefs) {
        if (sv0 <= 0) continue;
        const pct = (sv0 / segSum) * 100, segEl = sp('ag-cs-hero-seg ' + cls);
        segEl.style?.setProperty?.('width', `${Math.max(2, pct).toFixed(1)}%`);
        ap(segBar, segEl); ap(segLeg, ap(sp('ag-cs-hero-leg-item'), sp('ag-cs-hero-leg-dot ' + cls), sp('', lb0), sp('ag-cs-hero-leg-val', fmtTok(sv0)), sp('', `${pct >= 1 ? pct.toFixed(1) : '<1'}%`)));
      }
      ap(hero, segBar, segLeg);
    }
  }

  const topMod = data.groups?.[0] || data.models?.[0] || null, topPct = topMod && data.tokens > 0 ? ((topMod.tokens / data.tokens) * 100).toFixed(1) : '';
  const mainTier = topMod?.subs?.length ? topMod.subs.reduce((a, b) => (a.tokens >= b.tokens ? a : b)) : null;
  const tierSub = mainTier && (topMod.multi || mainTier.tier) ? `${mainTier.label}${topMod.multi && topMod.tokens ? ` ${Math.round((mainTier.tokens * 100) / topMod.tokens)}%` : ''}` : '';
  const todaySub = `${fmtCnt(toNum(data.todayCalls))} ${rl[14]}${toNum(data.avg7dTokens) > 0 ? ` · ${rl[13]} ${fmtTok(data.avg7dTokens)}` : ''}`;
  const sesSub = `${fmtCnt(data.calls)} ${ui.kpiCalls || 'Messages'}${arch > 0 ? ` · ${scL[3]} ${ar}` : ''}`;
  const modSub = tierSub || (topMod ? `${fmtTok(topMod.tokens)}${topPct ? ` · ${rl[16]} ${topPct}%` : ''}` : '');
  const modTip = topMod ? `${dm} · ${fmtTok(topMod.tokens)}${topPct ? ` · ${rl[16]} ${topPct}%` : ''}${tierSub ? ` (${tierSub})` : ''}` : dm;
  const stats = dv(stC + 's ' + stC + 's-2x2');
  for (const [k, lb, vt, tt, stx, fn] of [
    ['today', rl[2], fmtTok(toNum(data.todayTokens)), `${fmtCnt(toNum(data.todayTokens))} ${uL[1]} · ${todaySub}`, todaySub],
    ['sessions', ui.kpiSessions || 'Sessions', fmtCnt(data.sessions), sTip, sesSub],
    ['cache', ui.kpiCacheHit || 'Cache Hit Rate', cacheVal, cacheTitle, scL[4]],
    ['model', ui.kpiFavModel || 'Favorite model', dm, modTip, modSub, topMod ? () => onFocusModel(dm) : null],
  ]) {
    const cell = dv(stC, { 'data-stat': k, ...skA }), val = sp(stC + '-value', skeleton ? '' : vt), sEl = !skeleton && stx ? sp(stC + '-sub', stx) : null;
    if (!skeleton) { val.title = tt; if (sEl) sEl.title = tt; if (fn) cell.addEventListener('click', fn); }
    ap(stats, ap(cell, sp(stC + '-label', lb), val, sEl));
  }

  const allCells = data.grid.cells || [], totalWeeks = Math.max(1, Math.ceil(allCells.length / 7));
  const heat = dv(HC + 'heat', { ...skA, 'data-local-only': '1', 'data-codex': '1' }), frag = isFn(doc?.createDocumentFragment) ? doc.createDocumentFragment() : heat;
  for (const c of allCells) {
    const tip = skeleton ? '' : c.tokens > 0 ? `${fmtD(fmt, c.date)} · ${fmtTok(c.tokens)}${c.calls > 0 ? ` · ${fmtCnt(c.calls)} ${rl[25]}` : ''}` : `${fmtD(fmt, c.date)} · ${rl[24]}`;
    ap(frag, sp(HC + 'heat-cell', skeleton ? { 'data-level': c.level } : { 'data-level': c.level, 'data-tip': tip, 'aria-label': tip }));
  }
  if (frag !== heat) ap(heat, frag);
  const tipEl = markNoTr(sp(HC + 'heat-hint', { 'aria-hidden': 'true' }));
  setHeatTipEl(tipEl); ap(heat, tipEl);
  heat.addEventListener('mouseover', (ev) => { const t = ev.target?.closest?.('.' + HC + 'heat-cell'); if (t) onHeatOver(t, heat); });
  heat.addEventListener('mouseleave', onHeatLeave);

  const monthRow = dv('ag-cs-heat-months');
  for (let w = 0, lastM = -1, lastC = -9; w < totalWeeks; w += 1) {
    const mon = Number(String(allCells[w * 7]?.date || '').slice(5, 7));
    if (mon >= 1 && mon <= 12 && mon !== lastM && w - lastC >= 3) {
      lastM = mon; lastC = w;
      const mEl = sp('ag-cs-heat-mon', rl[27] ? `${mon}${rl[27]}` : EN_MON[mon - 1]);
      mEl.style?.setProperty?.('left', `${((w / totalWeeks) * 100).toFixed(1)}%`);
      ap(monthRow, mEl);
    }
  }
  const wd = String(rl[26] || 'Mon,Wed,Fri').split(','), dayRail = dv('ag-cs-heat-days');
  for (let r = 0; r < 7; r += 1) ap(dayRail, sp('', r === 1 ? wd[0] : r === 3 ? wd[1] : r === 5 ? wd[2] : ''));
  const chips = [sp('ag-cs-heat-title', rl[6])];
  if (!skeleton) {
    chips.push(ap(sp('ag-cs-heat-chip'), sp('', `${ui.kpiDays || 'Active'} `), ap(doc.createElement('strong'), sp('', fmtCnt(data.activeDays)))));
    if (toNum(data.streakDays) > 0) chips.push(sp('ag-cs-heat-chip', rl[22].replace('{n}', fmtCnt(data.streakDays))));
    if (toNum(data.grid?.peak) > 0) chips.push(sp('ag-cs-heat-chip', `${rl[23]} ${fmtTok(data.grid.peak)}`));
  }
  const heatLeg = ap(sp('ag-cs-heat-legend'), sp('', rl[7]), ...[0, 1, 2, 3, 4].map((lv) => sp('ag-cs-heat-sw', { 'data-level': lv })), sp('', rl[8]));
  const heatWrap = ap(dv('ag-cs-heat-card'), ap(dv('ag-cs-heat-head'), ap(dv('ag-cs-heat-meta'), ...chips), heatLeg), monthRow, ap(dv('ag-cs-heat-body'), dayRail, heat));
  return { hero, stats, heatWrap };
};

const renderModelBar = ({ doc, models, totalTokens, topScale, colourOf, fmtTok, light, maxChips = 4, otherTok = 0, otherLbl = '' }) => {
  const { sp, dv, ap } = domH(doc);
  const list = Array.isArray(models) ? models.filter((m) => m && m.tokens > 0) : [], bar = dv('ag-cs-proj-bar'), chips = dv('ag-cs-proj-mods');
  if (!list.length || totalTokens <= 0) return { bar, chips };
  const den = Math.max(1, topScale || totalTokens);
  for (const m of list) {
    const c = colourOf(m.id), seg = sp('ag-cs-proj-seg');
    seg.style?.setProperty?.('width', `${Math.max(2, (m.tokens / den) * 100).toFixed(1)}%`);
    seg.style?.setProperty?.('background', light ? c.light : c.dark);
    ap(bar, seg);
  }
  for (const m of list.slice(0, maxChips)) {
    const c = colourOf(m.id), dot = sp('ag-cs-proj-mdot');
    dot.style?.setProperty?.('background', light ? c.light : c.dark);
    ap(chips, ap(sp('ag-cs-proj-mod'), dot, sp('', shortM(m.id)), sp('ag-cs-proj-mtok', fmtTok(m.tokens)), sp('', `${Math.round((m.tokens / totalTokens) * 100)}%`)));
  }
  if (otherTok > 0 && otherLbl) ap(chips, sp('ag-cs-proj-other', `+ ${otherLbl} ${fmtTok(otherTok)}`));
  return { bar, chips };
};

const renderProjectsView = (o) => {
  const { doc, wsList, conversations, sessionTitles, activeWorkspace: curWs, detectedCurrentWorkspace: detWs, projectsSubTab, projectsExpanded, convsExpanded, selectedModels, ui, rl, fmtTok, fmtCnt, fmtD, fmt, resolveHomeModelColours: resCol, onSelectWorkspace, onResetWorkspace, onSubTabChange, onToggleProjectsExpand, onToggleConvsExpand, onToggleModel, onClearModels } = o;
  const { sp, dv, bt, ap } = domH(doc), HC = 'ag-cs-home-', pWrap = dv('ag-cs-proj-wrap');
  const convList = Array.isArray(conversations) ? conversations : [], subTab = projectsSubTab === 'conversations' ? 'conversations' : 'workspaces';
  const selSet = selectedModels instanceof Set ? selectedModels : new Set(Array.isArray(selectedModels) ? selectedModels : []), hasF = selSet.size > 0;
  const activeItems = subTab === 'conversations' ? convList : (wsList || []);

  const modMap = new Map();
  for (const w of wsList || []) for (const m of w.models || []) modMap.set(m.id, (modMap.get(m.id) || 0) + toNum(m.tokens));
  for (const c of convList) for (const m of c.models || []) if (!modMap.has(m.id)) modMap.set(m.id, toNum(m.tokens));
  for (const id of selSet) if (!modMap.has(id)) modMap.set(id, 0);
  const allMods = [...modMap.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
  const cMap = isFn(resCol) ? resCol(allMods) : {}, colourOf = (id) => cMap[id] || { dark: '#4F8BFF', light: '#2563EB' }, light = isLight(doc);

  const subSw = dv(HC + 'metrics', { 'data-ag-proj-sub': '1', role: 'group' });
  for (const [sid, slb] of [['workspaces', `${rl[20]} (${wsList.length})`], ['conversations', `${rl[21]} (${convList.length})`]]) {
    ap(subSw, bt(HC + 'metric', slb, () => onSubTabChange(sid), { 'data-proj-sub': sid, ...(subTab === sid ? { 'data-active': '' } : null) }));
  }
  const pHead = ap(dv('ag-cs-proj-head'), subSw);
  if (curWs !== 'all') ap(pHead, ap(dv(HC + 'focus-bar'), sp(HC + 'focus-info', curWs), bt(HC + 'focus-reset', rl[12], onResetWorkspace)));
  ap(pWrap, pHead);

  if (allMods.length > 0 && isFn(onToggleModel)) {
    const fBar = ap(dv('ag-cs-mfilter-bar', { 'data-ag-model-filter': '1', role: 'group' }), sp('ag-cs-mfilter-lbl', rl[28]));
    for (const mId of allMods) {
      const act = selSet.has(mId), c = colourOf(mId), hex = light ? c.light : c.dark, dot = sp('ag-cs-proj-mdot');
      dot.style?.setProperty?.('background', hex);
      const chip = ap(bt('ag-cs-mfilter-chip', '', () => onToggleModel(mId), { 'data-proj-model': mId, 'data-active': act ? '1' : '0', 'aria-pressed': String(act) }), dot, sp('', shortM(mId)));
      chip.style?.setProperty?.('--_mc', hex);
      ap(fBar, chip);
    }
    if (hasF && isFn(onClearModels)) ap(fBar, bt('ag-cs-mfilter-clr', rl[29], onClearModels, { 'data-proj-model-clear': '1' }));
    ap(pWrap, fBar);
  }

  const scopeTot = activeItems.reduce((s, it) => s + toNum(it.tokens), 0);
  const enriched = activeItems.map((it) => {
    const allM = Array.isArray(it.models) ? it.models : [];
    if (!hasF) return { it, selM: allM, selTok: toNum(it.tokens), othTok: 0 };
    const selM = allM.filter((m) => selSet.has(m.id) && m.tokens > 0), selTok = selM.reduce((s, m) => s + toNum(m.tokens), 0);
    return { it, selM, selTok, othTok: Math.max(0, toNum(it.tokens) - selTok) };
  });
  const filtered = hasF ? enriched.filter((e) => e.selTok > 0).sort((a, b) => b.selTok - a.selTok || b.it.tokens - a.it.tokens) : enriched;

  if (hasF) {
    const perM = new Map();
    for (const id of allMods) if (selSet.has(id)) perM.set(id, 0);
    let grand = 0;
    for (const e of filtered) { grand += e.selTok; for (const m of e.selM) perM.set(m.id, (perM.get(m.id) || 0) + toNum(m.tokens)); }
    const entries = [...perM.entries()].map(([id, tokens]) => ({ id, tokens })).sort((a, b) => b.tokens - a.tokens);
    const share = scopeTot > 0 ? `${((grand / scopeTot) * 100).toFixed(1)}%` : '0%';
    const card = dv('ag-cs-msel-card', { 'data-ag-msel-summary': '1' });
    ap(card, ap(dv('ag-cs-msel-top'), sp('ag-cs-msel-title', `${rl[30].replace('{n}', selSet.size)} · ${rl[32].replace('{n}', filtered.length)}`), ap(sp('ag-cs-msel-sum'), sp('ag-cs-msel-sub', rl[31]), sp('ag-cs-msel-tot', fmtTok(grand)), sp('ag-cs-msel-sub', `${rl[16]} ${share}`))));
    const bar = dv('ag-cs-proj-bar'), grid = dv('ag-cs-msel-grid');
    for (const sm of entries) {
      const c = colourOf(sm.id), hex = light ? c.light : c.dark;
      if (grand > 0 && sm.tokens > 0) { const seg = sp('ag-cs-proj-seg'); seg.style?.setProperty?.('width', `${Math.max(2, (sm.tokens / grand) * 100).toFixed(1)}%`); seg.style?.setProperty?.('background', hex); ap(bar, seg); }
      const dot = sp('ag-cs-proj-mdot'); dot.style?.setProperty?.('background', hex);
      ap(grid, ap(sp('ag-cs-msel-item'), dot, sp('', shortM(sm.id)), sp('ag-cs-proj-mtok', fmtTok(sm.tokens)), sp('ag-cs-msel-sub', grand > 0 ? `${Math.round((sm.tokens / grand) * 100)}%` : '0%')));
    }
    ap(pWrap, ap(card, grand > 0 ? bar : null, grid));
  }

  if (!filtered.length) return ap(pWrap, dv(HC + 'models-empty', hasF ? rl[35] : rl[17]));

  if (subTab === 'conversations') {
    const shown = convsExpanded ? filtered : filtered.slice(0, 8), topT = Math.max(1, filtered[0].selTok), box = dv('ag-cs-proj-list');
    for (const { it: c, selM, selTok, othTok } of shown) {
      const title = sessionTitles?.get?.(c.id) || `#${String(c.id || '').slice(0, 8)}`;
      const dt = c.lastDate && isFn(fmtD) && fmt ? fmtD(fmt, c.lastDate) : c.lastDate || '';
      const row = dv('ag-cs-conv-row', { 'data-conv-id': c.id });
      const left = ap(sp('ag-cs-proj-left'), sp('ag-cs-proj-name', title), curWs === 'all' && c.workspace ? sp('ag-cs-conv-ws', c.workspace) : null);
      const pctC = c.tokens > 0 ? Math.round((selTok / c.tokens) * 100) : 0;
      const meta = hasF
        ? ap(sp('ag-cs-proj-meta'), sp('ag-cs-proj-tok', fmtTok(selTok)), sp('ag-cs-proj-pct', `/ ${rl[34]} ${fmtTok(c.tokens)} · ${pctC}%`), dt ? sp('ag-cs-proj-ses', dt) : null)
        : ap(sp('ag-cs-proj-meta'), sp('ag-cs-proj-tok', fmtTok(c.tokens)), sp('ag-cs-proj-pct', `${fmtCnt(c.calls)} ${rl[25]}`), dt ? sp('ag-cs-proj-ses', dt) : null);
      const { bar, chips } = renderModelBar({ doc, models: selM, totalTokens: hasF ? selTok : c.tokens, topScale: topT, colourOf, fmtTok, light, maxChips: hasF ? selM.length : 4, otherTok: hasF ? othTok : 0, otherLbl: rl[33] });
      row.title = `${title}${c.workspace ? ` (${c.workspace})` : ''} · ${fmtTok(c.tokens)}${c.subagentTokens > 0 ? ` · ${rl[19]} ${fmtTok(c.subagentTokens)}` : ''}`;
      ap(box, ap(row, ap(dv('ag-cs-proj-top'), left, meta), bar, chips));
    }
    ap(pWrap, box);
    if (filtered.length > 8) ap(pWrap, bt(HC + 'models-more', convsExpanded ? rl[11] : rl[10].replace('{n}', filtered.length), onToggleConvsExpand));
    return pWrap;
  }

  const wsTot = Math.max(1, filtered.reduce((s, e) => s + e.selTok, 0)), topW = Math.max(1, filtered[0].selTok), shown = projectsExpanded ? filtered : filtered.slice(0, 8), pList = dv('ag-cs-proj-list');
  shown.forEach(({ it: w, selM, selTok, othTok }, idx) => {
    const row = bt('ag-cs-proj-row', '', () => onSelectWorkspace(w.id), { 'data-proj-id': w.id, 'data-top': idx < 3 ? '1' : '0', 'data-active': curWs === w.id ? '1' : '0' });
    const left = ap(sp('ag-cs-proj-left'), sp('ag-cs-proj-rank', String(idx + 1)), sp('ag-cs-proj-name', w.id), detWs && w.id === detWs ? sp('ag-cs-proj-cur', rl[15]) : null);
    const meta = hasF
      ? ap(sp('ag-cs-proj-meta'), sp('ag-cs-proj-tok', fmtTok(selTok)), sp('ag-cs-proj-pct', `/ ${rl[34]} ${fmtTok(w.tokens)}`), sp('ag-cs-proj-ses', `${w.sessions} ${ui.sessionsUnit || 'sessions'}`))
      : ap(sp('ag-cs-proj-meta'), sp('ag-cs-proj-tok', fmtTok(w.tokens)), sp('ag-cs-proj-pct', `${((selTok / wsTot) * 100).toFixed(1)}%`), sp('ag-cs-proj-ses', `${w.sessions} ${ui.sessionsUnit || 'sessions'}`));
    const { bar, chips } = renderModelBar({ doc, models: selM, totalTokens: hasF ? selTok : w.tokens, topScale: topW, colourOf, fmtTok, light, maxChips: hasF ? selM.length : 4, otherTok: hasF ? othTok : 0, otherLbl: rl[33] });
    ap(pList, ap(row, ap(dv('ag-cs-proj-top'), left, meta), bar, chips));
  });
  ap(pWrap, pList);
  if (filtered.length > 8) ap(pWrap, bt(HC + 'models-more', projectsExpanded ? rl[11] : rl[10].replace('{n}', filtered.length), onToggleProjectsExpand));
  return pWrap;
};

const api = { VIEWS_CSS, getHsExt, renderWorkspacePicker, renderHeroOverview, renderProjectsView };
G.__agPrismHomeViews = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis < 'u' ? globalThis : window);
