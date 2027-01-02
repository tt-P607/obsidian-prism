// Context slice breakdown, physical vial overlay & 5h/weekly quota popover bridge (Ch13).
// Delegated runtime lives in vendor/pulse-dashboard/pulse-vial-runtime.js + telemetry-shared-state.js.
// Embedded stylesheets, 12-locale tables, and pace helpers remain inline for standalone VM & contract tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      root,
      require('./vendor/pulse-dashboard/capsule-skin.js'),
      require('./vendor/pulse-dashboard/side-question-cid.js'),
      require('./vendor/pulse-dashboard/telemetry-speed-card.js'),
      require('./vendor/pulse-dashboard/pulse-vial-runtime.js')
    );
  } else {
    root.__agCsPulseVialBridge = factory(
      root,
      root.__agPrismCapsuleSkin,
      root.__agCsSideQuestionCid,
      root.__agCsTelemetrySpeedCard,
      root.__agCsPulseVialRuntime
    );
  }
})(globalThis, function (globalRoot, capsuleSkin, _sideQuestionCid, _speedCard, pulseVialRuntime) {
  'use strict';

  const STORAGE_KEY = 'agCs.pulseVialMode.v1';
  const HOST_ID = 'ag-prism-pulse-bar';
  const BRIDGE_INST_KEY = '__agCsPulseBridgeInst';
  const STYLE_ATTR = 'data-ag-cs-pulse-style';
  const INJECTED_ATTR = 'data-ag-cs-pulse-injected';
  const CAMP_GEMINI = 'gemini';
  const CAMP_CLAUDE = 'claude';
  const WINDOW_WEEKLY = 'weekly';
  const PACE_LEVELS = Object.freeze(['low', 'tight', 'ok', 'idle']);
  const FIVE_HOUR_MS = 18e6;
  const WEEKLY_MS = 6048e5;

  const PULSE_TOKEN_CSS = [
    'scheme:scm', 'page:pg', 'background:bg', 'card:cd', 'card-end:ce', 'foreground:f',
    'chip:ch', 'muted:mu', 'subtle:mu', 'label:lb', 'hover:hv', 'hover-text:f',
    'accent:ac', 'emphasis:em', 'border:b', 'separator:d', 'track:t', 'control:ct',
    'control-text:ch', 'menu:mn', 'selected:sl', 'ring:ac', 'ring-track:rt', 'dot:dt',
    'success:ok', 'warning:wn', 'danger:er', 'shadow:sh', 'font:ui', 'font-mono:mo',
  ]
    .map((entry) => {
      const [name, token] = entry.split(':');
      return `--pulse-${name}:var(--${token})!important;`;
    })
    .join('');

  const CSS = `
:host{
  --scm:dark;--ez:cubic-bezier(.22,1,.36,1);--ls:cubic-bezier(.22,1.22,.36,1);--ui:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;--mo:var(--ag-cs-mono-stack,"JetBrains Mono","Cascadia Code",ui-monospace,SFMono-Regular,monospace);--cr:10px;--dr:14px;--bf:blur(22px) saturate(145%);--pg:#0a0c12;--bg:#0e1118;--cd:#131722;--ce:#171c28;
  --c:linear-gradient(160deg,#12151ff5,#0b0d13fa);--b:#ffffff14;--sp:#ffffff1a;--s:0 18px 46px #000a;--sh:#0009;--f:#eef1f7;--t:#ffffff11;--d:rgba(255,255,255,.06);--ch:#dae2f0db;--mu:#94a0b6b8;--lb:#b8c2d4d9;--hv:#ffffff12;--ct:#ffffff0c;--ac:#3186ff;--em:#5cc6fc;--g0:#1b49b2;--dt:#64748b;--ok:#34d399;--wn:#f59e0b;--er:#f87171;
  --mn:#0f121af8;--sl:#3186ff29;--rt:#94a3b836;${PULSE_TOKEN_CSS}
}
@supports(animation-timing-function:linear(0,1)){:host{--ls:linear(0,.38,.82,1.01,1.028,1.008,1)}}
:host([data-pv-light="1"]){
  --scm:light;--bf:none;--pg:#f4f7fb;--bg:#ffffff;--cd:#FFFFFF;--ce:#f6f9fc;--c:#FFFFFF;--b:rgba(15,23,42,.135);--sp:#fff;--s:0 2px 6px rgba(15,23,42,.07),0 14px 34px -6px rgba(30,58,138,.14),0 0 0 1px rgba(15,23,42,.06);--sh:rgba(15,23,42,.14);--f:#0f172a;--t:rgba(15,23,42,.085);--d:rgba(15,23,42,.1);--ch:#1e293b;--mu:#475569;
  --lb:#334155;--hv:rgba(37,99,235,.08);--ct:#f4f7fb;--ac:#2563eb;--em:#0284c7;--g0:#1d4ed8;--ok:#059669;--wn:#ea580c;--er:#dc2626;--mn:#FFFFFF;--sl:rgba(37,99,235,.12);--rt:rgba(30,41,59,.22)
}
:host([data-pv-light="1"][data-pv-preset="alabaster"]){
  --pg:#f5f2eb;--bg:#faf8f3;--cd:#FFFFFF;--ce:#f6f3ec;--c:#FFFFFF;--b:rgba(42,32,20,.14);--s:0 2px 6px rgba(42,32,20,.07),0 14px 32px -6px rgba(68,52,32,.14),0 0 0 1px rgba(42,32,20,.06);--sh:rgba(42,32,20,.14);--f:#1c1917;--t:rgba(42,32,20,.085);--d:rgba(42,32,20,.1);--ch:#292524;--mu:#57534e;--lb:#44403c;--ct:#f6f4ee;
  --rt:rgba(42,32,20,.22)
}
:host(:not([data-pv-light="1"])[data-pv-pal="warm"]){--pg:#110f0d;--bg:#161412;--cd:#1c1916;--ce:#211d19;--c:linear-gradient(160deg,#1c1916f5,#12100efa);--b:#f5efe616;--d:#f5efe610;--f:#f2ede4;--ch:#e5ddd0db;--mu:#a89f91b8;--lb:#cbbba8;--mn:#171412f8}
:host([data-pv-corners="sharp"]){--cr:6px;--dr:9px}
:host([data-pv-corners="soft"]){--cr:14px;--dr:18px}
:host([data-layout="blocked"]){position:fixed!important;left:-9999px!important;top:-9999px!important;width:0!important;height:0!important;min-width:0!important;max-width:0!important;margin:0!important;padding:0!important;overflow:hidden!important;visibility:hidden!important;pointer-events:none!important}
:host([data-layout="blocked"])>.bar{display:none!important}
:host,.bar,.card,.pv-hd,.pv-tl,.pv-ft{font-family:var(--ui);font-variant-numeric:tabular-nums}
.quota-row-top strong,.quota-usage-val,#cache-coverage,#latest-rate{font-variant-numeric:tabular-nums}
.pv-cb,.pv-cb>i,.pv-btn,.track,.track>i,.language-options,.language-options .language-button,.pv-trk,.pv-seg,.pv-cmp,.pace-badge,.pv-pace,.pv-qtabs,.pv-qtab,.pv-qbar,.pv-qs,.pv-qtask,.rate-pill,#open-usage,.update-trigger,.quota-section .quota-track,#plugin-update-dialog footer button{border-radius:999px}
:host(:not(.icons-only):not([data-layout="blocked"])){flex-shrink:0!important}
.bar{gap:2px;align-items:center;flex:none}
.bar .chip{flex:none;white-space:nowrap;background:transparent!important;border:0!important;box-shadow:none!important;height:24px;padding:0 5px;border-radius:5px;line-height:16px;font-size:11px;color:var(--ch);gap:3.5px;overflow:visible!important;font-variant-numeric:tabular-nums;transition:background .15s,color .15s}
.bar .chip:is(:hover,[aria-expanded="true"]){background:rgba(255,255,255,.05)!important;color:var(--f)}
:host([data-pv-light="1"]) .bar .chip:is(:hover,[aria-expanded="true"]){background:rgba(15,23,42,.05)!important}
.bar .chip strong{font-weight:600}
.bar .chip .dim{color:var(--mu);opacity:.66;font-size:9.5px}
.bar .chip [data-i18n="cache"]{opacity:.62}
.bar .chip[data-card="speed"]>span:last-child{opacity:.66;font-size:10px}
:host(:not(.icons-only)) :is(.chip[data-card="speed"]>:is(svg,.rounds),.chip[data-card="cache"]>:is(svg:first-child,.cache-total,.dim),.chip[data-card="context"]>.context-label),:host([data-pv-mode="bar"]) #context-ring,#context-card[data-ag-pulse-vial-mode] :is(#context-track,#context-note),.quota-track .track-forecast,#context-card[data-ag-pulse-vial-mode="bar"]>.pv-rail,:is(.pv-bw,.pv-cmp,.pv-qt,.pv-qtask)[hidden]{
  display:none!important
}
:host(:not(.icons-only)) .bar .chip:not([hidden])~.chip:not([hidden]){position:relative;margin-left:6px}
:host(:not(.icons-only)) .bar .chip:not([hidden])~.chip:not([hidden])::before{content:"·";position:absolute;left:-4px;top:50%;transform:translate(-50%,-50%);color:var(--mu);opacity:.32;pointer-events:none}
:host(.narrow) .bar{gap:1px}
:host(.narrow) .bar .chip{padding:0 4px;font-size:10px}
:host(.icons-only) .bar{gap:3px}
:host(.icons-only) .bar .chip{width:22px;min-width:22px;height:22px;padding:0;justify-content:center;overflow:hidden!important}
:host([data-pv-mode]) #context-ring{background:conic-gradient(var(--pv-tint,#3186ff) var(--used-angle,0deg),var(--rt) 0)}
.pv-cb{display:none;width:18px;height:5px;overflow:hidden;background:var(--t);box-shadow:inset 0 1px 1.5px #0006;pointer-events:none;flex:none}
:host([data-pv-mode="bar"]) .pv-cb,:host([data-pv-mode="bar"].icons-only) .chip>.pv-cb{display:inline-flex!important}
.pv-cb>i{display:block;height:100%;width:var(--pv-pct,0%);min-width:1.5px;background:linear-gradient(90deg,var(--g0),var(--pv-tint,#3186ff))}
:host([data-pv-crit="1"]) #context-percent,.pv-hd strong[data-warn="1"]{color:var(--wn)}
.card,#context-card[data-ag-pulse-vial-mode],.group-menu,.language-guide{background:var(--c)!important;backdrop-filter:var(--bf);border:1px solid var(--b)!important;box-shadow:inset 0 1px 0 var(--sp),var(--s)!important;color:var(--f)}
.card,#context-card[data-ag-pulse-vial-mode]{box-sizing:border-box!important;border-radius:var(--cr,10px)!important}
.card::-webkit-scrollbar{width:5px;height:5px}
.card::-webkit-scrollbar-thumb{background:#94a3b83d;border-radius:999px}
#speed-card,#cache-card{width:min(328px,calc(100vw - 24px))}
@keyframes pv-in{0%{opacity:0;transform:translateX(var(--pv-cx,0px)) scale(0.95)}100%{opacity:1;transform:translateX(var(--pv-cx,0px)) scale(1)}}
@keyframes pv-sub{0%{opacity:0}100%{opacity:1}}
#context-card[data-ag-pulse-vial-mode]{transform-origin:calc(100% - 28px) 0%;transform:translateX(var(--pv-cx,0px));transition:width .2s var(--ez),padding-left .2s var(--ez),opacity .14s ease-in,transform .14s ease-in,display .14s allow-discrete}
#context-card[data-ag-pulse-vial-mode]:not([hidden]){animation:pv-in .22s var(--ls) backwards}
#context-card[data-ag-pulse-vial-mode][hidden]{opacity:0;transform:translateX(var(--pv-cx,0px)) scale(0.95)}
:host([data-pv-motion="subtle"]) #context-card[data-ag-pulse-vial-mode]{filter:none;transform:translateX(var(--pv-cx,0px));transition:opacity 120ms ease-out,display 120ms allow-discrete}
:host([data-pv-motion="subtle"]) #context-card[data-ag-pulse-vial-mode]:not([hidden]){animation:pv-sub 120ms ease-out backwards}
:host([data-pv-motion="subtle"]) #context-card[data-ag-pulse-vial-mode][hidden]{opacity:0;transform:translateX(var(--pv-cx,0px));filter:none}
:host([data-pv-motion="off"]) #context-card[data-ag-pulse-vial-mode],:host([data-pv-motion="off"]) .pv-seg,:host([data-pv-motion="off"]) .bar .chip{animation:none!important;transition-duration:0ms!important;filter:none!important}
#context-card[data-ag-pulse-vial-mode="vial"]{width:min(396px,calc(100vw - 24px))!important;padding:12px 13px 12px 116px!important;min-height:284px}
#context-card[data-ag-pulse-vial-mode="bar"]{width:min(304px,calc(100vw - 24px))!important;padding:12px 13px!important}
#context-card[data-ag-pulse-vial-mode]>.heading:first-of-type{cursor:grab;user-select:none;gap:6px}
#context-card[data-ag-pulse-vial-mode]>.heading:first-of-type[data-dragging="1"]{cursor:grabbing}
#context-card>.heading.context-hero{display:grid!important;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:5px 8px;padding:0 0 8px;margin-bottom:7px;border-bottom:1px solid var(--d)}
#context-card>.heading.context-hero>.hero-label{grid-area:1/1;min-width:0;color:var(--lb);font-weight:600}
#context-card>.heading.context-hero>.pv-acts{grid-area:1/2;justify-self:end;margin:0}
#context-card>.heading.context-hero>#context-model{grid-column:1/-1;grid-row:2;max-width:100%!important;width:fit-content;padding:2px 7px;border-radius:5px;background:var(--ct);border:1px solid var(--b);color:var(--lb);font:500 10.5px/1.35 var(--ui);overflow:hidden;text-overflow:ellipsis}
#context-card>.heading.context-hero>#context-model:empty{display:none}
.pv-acts{display:inline-flex;align-items:center;gap:4px;margin-left:auto}
.pv-cmp{height:20px;padding:0 7px;border:1px solid #f59e0b6b;background:#f59e0b1f;color:var(--wn);font:600 9.5px/1 var(--ui);cursor:pointer}
.pv-cmp:hover{background:#f59e0b38}
.pv-btn{height:20px;padding:0 8px 0 6.5px;gap:5px;border:1px solid var(--b);background:var(--ct);box-shadow:inset 0 1px 0 var(--sp);color:var(--f);opacity:.9;font:500 10px/1 var(--ui);display:inline-flex;align-items:center;cursor:pointer;white-space:nowrap}
.pv-btn::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--em);box-shadow:0 0 6px #5cc6fcb8;flex:none}
.pv-btn[data-mode="bar"]::before{background:var(--ac);box-shadow:0 0 5px #3186ff99}
.pv-btn:hover,.pv-btn[data-mode="bar"]{opacity:1;border-color:#5cc6fc52;background:#3186ff1f}
.track{height:4.5px;background:var(--t);box-shadow:inset 0 1px 1.5px #0005,inset 0 0 0 .5px var(--b)}
.track>i{background:linear-gradient(90deg,var(--g0),var(--ac) 58%,var(--em))!important}
.group-trigger,select{border-radius:6px;border:1px solid var(--b);background:var(--ct);box-shadow:inset 0 1px 0 var(--sp);padding:3px 7px}
.group-trigger:hover,select:hover{border-color:#5cc6fc47;background:var(--hv)}
.group-menu,.language-guide{border-radius:8px!important}
.group-menu button{border-radius:5px;font-size:11px}
.card-language{border-top:1px solid var(--d);padding:8px 0 0;margin-top:10px}
:is(.language-options,.style-toggle,.pv-qtabs){padding:2px;background:var(--t);border:1px solid var(--b)}
.style-toggle{border-radius:7px}
.language-options .language-button,.pv-qtab{padding:2px 7px;font-size:10px}
:is(.language-options .language-button,.style-toggle-button,.pv-qtab)[aria-pressed="true"],.language-options .language-button[aria-pressed=true]{background:var(--sl);color:var(--f);box-shadow:inset 0 1px 0 var(--sp)}
.pv-rail{position:absolute;left:7px;top:12px;bottom:12px;width:102px;padding:0 5px 0 0;border-right:1px solid var(--d);display:flex;align-items:center;justify-content:center}
.pv-well{width:100%;padding:2px 0;background:0 0;border:0;box-shadow:none;display:flex;flex-direction:column;align-items:center;gap:3px}
:host(:not([data-pv-light="1"])) #context-card[data-has-quota="1"] .pv-well{background:#ffffff06;border:1px solid var(--d);border-radius:calc(var(--cr) - 2px);padding:6px 2px}
.pv-hd,.pv-tl,.pv-ft{font-size:10px;font-weight:500;line-height:1.2}
.pv-hd,.pv-tl{width:100%;display:flex;align-items:baseline;justify-content:space-between}
.pv-hd{padding:0 5px}
.pv-hd span{font-size:9px;font-weight:600;letter-spacing:.06em;opacity:.52}
.pv-hd strong{font-size:11px;font-weight:600}
.pv-slot,.pv-cv{width:96px!important;height:220px!important;min-width:96px;min-height:220px;flex:none;display:block}
.pv-cv{cursor:pointer}
.pv-ft{font-size:9.5px;opacity:.64}
:host([data-pv-light="1"]) :is(.pv-hd span,.pv-ft){color:rgba(30,41,59,.62);opacity:1}
.pv-bw{display:flex;flex-direction:column;gap:5px;margin:6px 0 10px}
.pv-trk{position:relative;height:6.5px;padding:1px;display:flex;gap:1.5px;overflow:hidden;background:var(--t);box-shadow:inset 0 1px 2px #0006,inset 0 0 0 .5px var(--b)}
.pv-bw[data-warn="1"] .pv-trk{box-shadow:inset 0 0 0 .85px #f59e0b8f}
.pv-seg{height:100%;background:linear-gradient(#fff4,transparent 78%) var(--sc,#3186ff);transition:width .22s var(--ez),filter .15s;cursor:pointer}
.pv-seg:hover,.pv-seg[data-hover="1"]{filter:brightness(1.22)}
.pv-seg[data-active="1"]{min-width:2.5px}
.pv-th{position:absolute;left:85%;top:1px;bottom:1px;width:1px;background:#f59e0b8c;pointer-events:none}
.pv-tl{opacity:.78;gap:6px}
:host([data-pv-light="1"]) .pv-tl{opacity:.92}
.context-hero-row{margin:2px 0 4px}
#context-card .context-hero-row #context-summary{font-size:16.5px;font-weight:600;letter-spacing:-.02em}
#context-card .context-hero-row #context-tokens{font:500 10.5px/1.3 var(--mo);color:var(--mu)}
:is(.quota-bar-head,#quota-siblings,.pv-qt){margin-top:8px;padding:8px 0 0;border-top:1px solid var(--d)}
.spot-dot{box-shadow:0 0 7px var(--ac)}
:is(.pace-badge,.pv-pace){border:1px solid var(--b);background:var(--ct);padding:1.5px 6.5px;font-size:9.5px;font-weight:600;color:var(--lb)}
:is(.pace-badge,.pv-pace)[data-pace="ok"]{border-color:#34d39945;background:#34d39914;color:var(--ok)}
:is(.pace-badge,.pv-pace)[data-pace="tight"]{color:var(--wn);border-color:#f59e0b57;background:#f59e0b1f}
:is(.pace-badge,.pv-pace)[data-pace="low"],:is(.pace-badge,.pv-pace)[data-pace="exhaust"],.pace-badge[data-critical="true"]{color:var(--er);border-color:#f8717161;background:#f8717120}
.quota-details{margin-top:7px}
:is(.quota-section .quota-track,.pv-qbar,.cache-meter,#plugin-update-dialog .update-progress-track){height:6px;background:var(--t);box-shadow:inset 0 1px 1.5px #0004;overflow:hidden}
:is(.quota-track .track-actual:not([style*="danger"]):not([style*="warning"]),.pv-qs){background:linear-gradient(90deg,var(--g0),var(--ac) 62%,var(--em))!important}
#quota-siblings{gap:5px}
:is(.quota-sibling,dl.stats-grid>div:not(.span-row),#usage-entry,.collection-notice,#plugin-update-dialog .update-versions>div){border-radius:calc(var(--cr) - 3px);border:1px solid var(--b);background:var(--ct)}
.quota-sibling,#usage-entry{padding:6px 9px;box-shadow:inset 0 1px 0 var(--sp)}
.quota-sibling:hover{background:var(--hv);border-color:color-mix(in srgb,var(--ac) 42%,var(--b))}
.sibling-bar{height:3.5px;background:var(--t)}
dl.stats-grid{gap:6px}
dl.stats-grid>div:not(.span-row),#plugin-update-dialog .update-versions>div{padding:6px 8px;border:1px solid var(--d)}
dl.stats-grid>.span-row{padding:5px 0 0;border-top:1px dashed var(--d)}
#task-subagents{color:var(--em);font-weight:600}
.rate-pill{padding:2px 7px;border:1px solid color-mix(in srgb,var(--ac) 34%,transparent))}
#usage-entry{margin-top:10px}
#open-usage{padding:4px 9px;border:1px solid color-mix(in srgb,var(--ac) 36%,var(--b));background:color-mix(in srgb,var(--ac) 13%,transparent);color:var(--f);font-weight:600}
#open-usage:hover{background:color-mix(in srgb,var(--ac) 22%,transparent);border-color:var(--ac)}
.scope-note{font-size:10.5px;opacity:.85}
.collection-notice{margin-top:8px;padding:7px 9px}
.update-trigger{padding:3px 8px;border:1px solid transparent}
.update-trigger:hover{border-color:var(--b);background:var(--hv)}
:is(#usage-dashboard,#plugin-update-dialog){visibility:visible!important;pointer-events:auto!important;border-radius:var(--dr,14px)!important;border:1px solid var(--b)!important;background:var(--bg)!important;color:var(--f)!important;box-shadow:inset 0 1px 0 var(--sp),0 28px 80px #000a,0 0 0 1px #0004!important}
:is(#usage-dashboard,#plugin-update-dialog)::backdrop{background:rgba(5,8,15,.62)!important;backdrop-filter:blur(8px) saturate(125%)}
:host([data-pv-light="1"]) :is(#usage-dashboard,#plugin-update-dialog)::backdrop{background:rgba(15,23,42,.3)!important;backdrop-filter:blur(6px)}
:host([data-pv-motion="off"]) :is(#usage-dashboard,#plugin-update-dialog)::backdrop{backdrop-filter:none!important}
#plugin-update-dialog{background:var(--c)!important;backdrop-filter:var(--bf)}
#plugin-update-dialog #update-icon{border:1px solid var(--b);background:var(--ct);border-radius:9px}
#plugin-update-dialog #update-progress-fill{background:linear-gradient(90deg,var(--g0),var(--ac),var(--em))}
#plugin-update-dialog footer button{padding:5px 13px}
.pv-qt{display:flex;flex-direction:column;gap:7px;font-size:10px}
.pv-qh{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.pv-qtitle,.pv-qtabs{display:inline-flex;align-items:center;gap:5px}
.pv-qtitle{font-weight:600;font-size:11px;color:var(--f)}
.pv-qtab{border:0;background:0 0;color:var(--mu);font:500 9.5px/1.2 var(--ui);cursor:pointer}
.pv-qrows{display:flex;flex-direction:column;gap:6.5px}
.pv-qrow{display:grid;grid-template-columns:42px 1fr auto;align-items:center;gap:8px}
.pv-qlbl{color:var(--mu);font-size:10px;white-space:nowrap}
.pv-qbar{position:relative}
.pv-qs{position:absolute;inset:0 auto 0 0;transition:width .24s var(--ez)}
.pv-qrow[data-warn="1"] .pv-qs{background:linear-gradient(90deg,#d97706,var(--wn))!important}
.pv-qrow[data-warn="2"] .pv-qs{background:linear-gradient(90deg,#dc2626,var(--er))!important}
.pv-qval{font-size:10px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--ch);white-space:nowrap;text-align:right;min-width:76px}
.pv-qtask{align-self:flex-start;display:inline-flex;align-items:center;gap:5px;margin-top:1px;padding:2px 8px;background:var(--ct);border:1px solid var(--d);color:var(--mu);font-size:9.5px;line-height:1.35;font-variant-numeric:tabular-nums}
#context-card[data-ag-pulse-vial-mode] #context-note[data-ag-ak="1"]{display:block!important;margin:8px 0 0;font-size:10.5px;opacity:.85}
`;

  const USAGE_CSS = `
.page{background:radial-gradient(62% 200px at 50% 0%,color-mix(in srgb,var(--pulse-accent) 7%,transparent),transparent),var(--pulse-background)!important}
.page-head{background:transparent!important;padding:18px 24px 0!important}
.live-dot{box-shadow:0 0 7px var(--pulse-success)}
.actions button,.year-trigger{border:1px solid var(--pulse-border)!important;border-radius:8px!important}
.tabs button[aria-selected=true]:after{height:2px;border-radius:2px;box-shadow:0 0 8px color-mix(in srgb,var(--pulse-accent) 55%,transparent)}
.totals{gap:10px!important;border-bottom:0!important;padding:14px 0 4px!important;margin-bottom:14px!important}
.metric{padding:11px 14px!important;border:1px solid var(--pulse-border)!important;border-radius:10px;background:linear-gradient(180deg,color-mix(in srgb,var(--pulse-foreground) 3%,var(--pulse-card)),var(--pulse-card));box-shadow:inset 0 1px 0 #ffffff0d}
.metric+.metric{border-left:1px solid var(--pulse-border)!important}
.value{font-family:var(--pulse-font-mono,var(--pulse-font));font-size:20px;letter-spacing:-.03em}
.seg{border:1px solid var(--pulse-border);background:var(--pulse-track)!important;border-radius:8px;padding:2.5px}
.seg button[aria-pressed=true]{background:var(--pulse-selected)!important;box-shadow:inset 0 1px 0 #ffffff14}
.year-menu,.tip{backdrop-filter:blur(16px) saturate(140%);border:1px solid var(--pulse-border)!important;box-shadow:inset 0 1px 0 #ffffff12,0 16px 40px var(--pulse-shadow)!important}
.heat-wrap,.chart-wrap{padding:11px 12px!important;border-radius:10px;border:1px solid var(--pulse-separator)!important;background:color-mix(in srgb,var(--pulse-card) 58%,transparent)}
.selected{margin-top:4px;padding:10px 12px!important;border:1px solid var(--pulse-separator)!important;border-radius:9px}
.table td:not(:first-child){font-family:var(--pulse-font-mono,var(--pulse-font))}
#usage-intro-done,.selected button{border-radius:999px!important}
`.trim();

  const QUOTA_PACE_CSS = [
    '#context-card .pv-qrows{display:grid!important;grid-template-columns:auto minmax(0,1fr) auto!important;column-gap:8px!important;row-gap:6.5px!important;align-items:center!important}',
    '#context-card .pv-qrow{grid-column:1/-1!important;display:grid!important;grid-template-columns:subgrid!important;align-items:center!important}',
    '#context-card .pv-qval{justify-self:end!important;text-align:right!important;min-width:0!important}',
    '#context-card .pv-qrow .pv-qbar{overflow:visible!important}',
    '.pv-qmark{position:absolute;top:-2px;bottom:-2px;width:1.5px;margin-left:-.75px;border-radius:9px;background:#fffd;box-shadow:0 0 4px #0007;pointer-events:none;z-index:2}',
    ':host([data-pv-light="1"]) .pv-qmark{background:#0f172ac7;box-shadow:0 0 3px #fffc}',
  ].join('');

  function expandLocaleRows(rawRows) {
    return rawRows.map((row) => {
      let prev = '';
      return row.split(',').map((cell) => {
        prev = cell || prev;
        return prev;
      });
    });
  }

  // 12-locale tables: zh-CN, zh-TW, en, ja, ko, es, fr, de, tr, vi, pt-BR, ru (empty cell inherits previous locale)
  const LOCALE_ROWS = expandLocaleRows(
    [
    "实体试管,實體試管,Vial,試験管,시험관,Tubo,Fiole,Gefäß,Tüp,Ống đo,Frasco,Колба",
    "极简长条,極簡長條,Bar,スリムバー,슬림바,Barra,Barre,Leiste,Çubuk,Thanh,Barra,Шкала",
    "系统与规则,系統與規則,System & Rules,システム規約,시스템·규칙,Sist. y reglas,Syst. & règles,Syst. & Regeln,Sistem ve Kurallar,Hệ thống & Quy tắc,Sist. e Regras,Система и правила",
    "对话消息,對話訊息,Messages,会話履歴,대화 기록,Mensajes,,Nachrichten,Mesajlar,Tin nhắn,Mensagens,Сообщения",
    "工具输出,工具輸出,Tool Output,ツール出力,도구 출력,Salida,Outils,Ausgabe,Araç Çıktısı,Đầu ra công cụ,Saída,Вывод инстр.",
    "配额,配額,Quota,枠,할당량,Cuota,Quota,Kontingent,Kota,Quota,Cota,Квота",
    "模型配额,模型配額,Model Quota,モデル枠,모델 할당,Cuota,Quota,Kontingent,Model Kotası,Quota mô hình,Cota do modelo,Квота модели",
    "即将刷新,即將刷新,Resetting soon,更新中,곧 갱신,Pronto,Bientôt,Bald,Yakında,Sắp làm mới,Em breve,Скоро сброс",
    "已填入,,Inserted,入力済,입력됨,Insertado,Inséré,Eingefügt,Eklendi,Đã chèn,Inserido,Вставлено",
    "已复制,已複製,Copied,コピー済,복사됨,Copiado,Copié,Kopiert,Kopyalandı,Đã sao chép,Copiado,Скопировано",
    "填入 ~,,Insert ~,~ を入力,~ 입력,Insertar ~,Insérer ~,~ einfügen,~ ekle,Chèn ~,Inserir ~,Вставить ~",
    "额度偏低,額度偏低,Low Quota,残枠少,할당 부족,Cuota baja,Quota bas,Knapp,Düşük Kota,Quota thấp,Cota baixa,Мало квоты",
    "余量偏紧,餘量偏緊,Running Low,残り少なめ,잔여 적음,Casi agotada,Presque épuisé,Wird knapp,Azalıyor,Sắp cạn,Quase esgotada,На исходе",
    "充裕,,Healthy,余裕あり,여유,Óptima,Optimal,Reichlich,Yeterli,Dồi dào,Saudável,Достаточно",
    "待命,,Idle,待機中,대기 중,Inactivo,Inactif,Bereit,Boşta,Chờ,Ocioso,Ожидание",
    "周额度,週額度,Weekly,週間枠,주간,Semanal,Hebdo,Woche,Haftalık,Tuần,Semanal,Неделя",
    "5h窗口,5h視窗,5h Win,5h枠,5h 창,5h,,,5s,Khung 5h,5h,Окно 5ч",
    "主会话,主會話,Main,メイン,메인,Principal,,Haupt,Ana,Chính,Principal,Основной",
    "^子代理,,^Sub,^サブ,^서브,^Sub,^Sous,^Sub,^Alt,^Phụ,^Sub,^Подагент",
    ].map((row) => row.replace(/~/g, '/compact').replace(/\^/g, 'Swarm/'))
  );

  const PACE_LOCALE_ROWS = expandLocaleRows([
    "偏快,,Fast,速め,빠름,Rápido,Rapide,Schnell,Hızlı,Nhanh,Rápido,Быстро",
    "正常,,On pace,適正,적정,Normal,,Im Takt,Dengeli,Ổn định,No ritmo,В темпе",
    "偏慢,,Slow,緩やか,여유,Lento,Lent,Langsam,Yavaş,Chậm,Lento,Медленно",
    "应余,應餘,Exp,目安,예상,Esp.,Att.,Soll,Bekl.,Dự kiến,Esp.,Ожид.",
  ]);

  const clamp = (val, minVal, maxVal) => Math.max(minVal, Math.min(maxVal, val));
  const toFixed = (num, digits = 1) => num.toFixed(digits);
  const detectCamp = (model) => (/claude|anthropic/i.test(model || '') ? CAMP_CLAUDE : CAMP_GEMINI);

  function computeLayerRatios(usedTokens, maxTokens, payload, stateMod = globalRoot.__agPrismTelemetryState || pulseVialRuntime) {
    return stateMod?.computeLayerRatios?.(usedTokens, maxTokens, payload) || [0, 0, 0];
  }

  function classifyQuotaGroup(group, fallback) {
    const name = group?.name || group?.id;
    const kind = capsuleSkin?.qKind?.(group);
    if (kind === CAMP_CLAUDE) return [CAMP_CLAUDE, 'Claude', 'Claude / GPT'];
    if (kind === CAMP_GEMINI) return [CAMP_GEMINI, 'Gemini', 'Gemini'];
    return ['other', (name || fallback[0]).slice(0, 10), name || fallback[1]];
  }

  function extractQuotaWindows(group) {
    return ['5h', WINDOW_WEEKLY]
      .map((key, idx) => {
        const rawWin = group?.windows?.[key] || group?.[idx ? key : 'fiveHour'];
        return rawWin && [key, capsuleSkin?.qWin?.(rawWin), rawWin];
      })
      .filter((entry) => entry?.[1]);
  }

  function computeQuotaPace(remainingFrac, msUntilReset, winKey) {
    const spanMs = winKey === WINDOW_WEEKLY ? WEEKLY_MS : FIVE_HOUR_MS;
    if (!(msUntilReset > 0) || msUntilReset >= spanMs) return null;
    const expected = msUntilReset / spanMs;
    if (remainingFrac >= 0.995 && expected >= 0.98) return null;
    const delta = remainingFrac - expected;
    const threshold = winKey === WINDOW_WEEKLY ? 0.1 : 0.05;
    const trend = (remainingFrac <= 0.01 && expected > 0.02) || delta <= -threshold
      ? 'fast'
      : delta >= threshold
        ? 'slow'
        : 'on_track';
    const severity = trend === 'fast' ? Number(remainingFrac <= 0.15 || delta <= -0.2) + 1 : 0;
    return { ex: expected, tr: trend, sv: severity };
  }

  function renderQuotaSection(args) {
    const [
      win, skin, state, secEl, titleEl, paceEl, tabsEl, rowsEl, taskEl,
      selectedKey, setSelectedKey, groups, taskUsage, subCount, fallback,
      tr, trPace, mkBtn, mkEl, mkDiv, mkSpan, onEv, domUtils,
    ] = args;
    const [clearEl, appendEl, setAttrs, setText, stopEv, fmtK] = domUtils;

    secEl.hidden = false;
    const activeGroup =
      (selectedKey && groups.find((g) => g.id === selectedKey || g.name === selectedKey)) ||
      skin?.resolveQuotaGroup?.(groups, state.m, win) ||
      null;

    clearEl(tabsEl);
    clearEl(rowsEl);

    if (activeGroup) {
      titleEl.hidden = false;
      paceEl.hidden = false;
      setText(titleEl, classifyQuotaGroup(activeGroup, fallback)[2]);

      const now = Date.now();
      const rows = extractQuotaWindows(activeGroup).map(([winKey, parsed, raw]) => {
        const msLeft = (skin?.qRt?.(parsed.t) ?? NaN) - now;
        const backendIdx = PACE_LEVELS.indexOf(raw?.pace);
        const severity = backendIdx < 0 ? (parsed.r <= 0.15 ? 0 : parsed.r <= 0.35 ? 1 : 2) : backendIdx;
        return [winKey, parsed.r, Number.isFinite(msLeft) ? Math.max(0, msLeft) : -1, severity, raw];
      });

      const worst = rows.length ? Math.min(...rows.map((r) => r[3])) : 3;
      setAttrs(paceEl, { 'data-pace': PACE_LEVELS[worst] });
      setText(paceEl, tr(11 + worst));

      tabsEl.hidden = groups.length <= 1;
      if (!tabsEl.hidden) {
        for (const group of groups) {
          const key = group.id || group.name || '';
          const btn = mkBtn({
            c: 'pv-qtab',
            'data-ag-pulse-qgroup': key,
            'aria-pressed': group === activeGroup,
            _: classifyQuotaGroup(group, fallback)[1],
          });
          onEv(btn, 'click', (ev) => {
            stopEv(ev);
            setSelectedKey(key);
          });
          appendEl(tabsEl, btn);
        }
      }

      for (const [winKey, frac, msLeft, severity, raw] of rows) {
        const pct = clamp(frac * 100, 0, 100);
        const fillEl = mkEl('i', { c: 'pv-qs', 'data-ag-pulse-quota-fill': winKey });
        const backendTrend = raw?.paceTrend;
        const pace = Number.isFinite(raw?.expPct)
          ? { ex: clamp(raw.expPct / 100, 0, 1), tr: backendTrend || 'on_track' }
          : backendTrend === 'idle'
            ? null
            : computeQuotaPace(frac, msLeft, winKey);

        const barChildren = [fillEl];
        let rowTitle = '';
        const etaMs = raw?.etaMs;
        const depleteEta =
          Number.isFinite(etaMs) && etaMs >= 0 && msLeft > 0 && etaMs < msLeft * 0.95
            ? ' ~' + ((etaMs > 0 && skin?.qEta?.(now + etaMs)) || '0m')
            : '';

        fillEl.style.width = toFixed(pct) + '%';

        if (pace) {
          const expPct = Math.round(pace.ex * 100);
          const diffPct = Math.abs(Math.round(pct) - expPct);
          const isFast = pace.tr === 'fast';
          const isSlow = pace.tr === 'slow';
          const markEl = mkEl('i', {
            c: 'pv-qmark',
            'data-pace-trend': pace.tr,
            'data-ag-pulse-quota-expected': expPct,
            'aria-hidden': 'true',
          });
          markEl.style.left = toFixed(pace.ex * 100) + '%';
          barChildren.push(markEl);
          const delta = diffPct && (isFast || isSlow) ? ` (${isFast ? '-' : '+'}${diffPct}%)` : '';
          rowTitle = `${trPace(3)} ${expPct}% · ${trPace(isFast ? 0 : isSlow ? 2 : 1)}${delta}${depleteEta ? ' ·' + depleteEta : ''}`;
        }

        const resetEta = msLeft >= 0 ? ' · ' + ((msLeft > 0 && Number.isFinite(msLeft) && skin?.qEta?.(now + msLeft)) || tr(7)) : '';
        const rowAttrs = {
          'data-window': winKey,
          'data-warn': severity < 2 ? 2 - severity : 0,
          ...(pace ? { 'data-pace-trend': pace.tr, title: rowTitle } : depleteEta ? { title: depleteEta.trim() } : {}),
        };
        appendEl(
          rowsEl,
          mkDiv(
            'qrow',
            [mkSpan('qlbl', tr(winKey === WINDOW_WEEKLY ? 15 : 16)), mkDiv('qbar', barChildren), mkSpan('qval', Math.round(pct) + '%' + resetEta)],
            rowAttrs
          )
        );
      }
    } else {
      titleEl.hidden = paceEl.hidden = tabsEl.hidden = true;
    }

    taskEl.hidden = subCount <= 0;
    if (!taskEl.hidden) {
      const readTotal = (bucket) => bucket?.totalTokens ?? 0;
      const own = readTotal(taskUsage?.own);
      const del = taskUsage.delegated ? readTotal(taskUsage.delegated) : Math.max(0, readTotal(taskUsage.total) - own);
      setText(taskEl, own + del > 0 ? `${tr(17)} ${fmtK(own)} · ${tr(18)}(${subCount}) ${fmtK(del)}` : `${tr(18)} · ${subCount}`);
    }
  }

  // Minimal fallback for standalone VM sandbox tests loaded without pulse-vial-runtime.js
  function mountStandaloneFallback(opts = {}) {
    const win = opts.win || globalRoot;
    const doc = opts.doc || win.document;
    if (!opts.allowMultiple) {
      try { win[BRIDGE_INST_KEY]?.destroy?.(); } catch {}
    }
    let host = null;

    const createTagged = (tag, cls) => {
      const el = doc.createElement(tag);
      el.setAttribute('class', cls);
      el.setAttribute(INJECTED_ATTR, '1');
      return el;
    };

    const clearNodes = (sr) => {
      if (!sr) return;
      const sel = `[${STYLE_ATTR}="1"],[${INJECTED_ATTR}="1"],.pv-btn,.pv-acts,.pv-rail,.pv-cb,.pv-bw,.pv-qt`;
      for (const node of sr.querySelectorAll?.(sel) || []) node.remove?.();
    };

    const attach = () => {
      const bars = doc?.querySelectorAll?.('#ag-prism-pulse-bar,[data-ag-prism-pulse-bar],[data-ag-prism-fallback="1"]') || [];
      host = [...bars].find((el) => el?.shadowRoot && el.isConnected !== false) || null;
      const sr = host?.shadowRoot;
      if (!host || !sr) return false;
      clearNodes(sr);
      if (doc.createElement) {
        const styleEl = doc.createElement('style');
        styleEl.setAttribute(STYLE_ATTR, '1');
        styleEl.textContent = CSS + QUOTA_PACE_CSS;
        sr.appendChild(styleEl);

        const card = sr.getElementById?.('context-card') || sr.querySelector?.('#context-card');
        if (card) {
          const rail = createTagged('aside', 'pv-rail');
          if (card.insertBefore) card.insertBefore(rail, card.firstChild);
          else card.appendChild(rail);
          card.querySelector?.('.heading')?.appendChild(createTagged('button', 'pv-btn'));
          card.appendChild(createTagged('div', 'pv-bw'));
        }
        sr.querySelector?.('[data-card="context"]')?.appendChild(createTagged('span', 'pv-cb'));
      }
      return true;
    };

    const getDebugState = () => ({ attached: Boolean(host && host.shadowRoot && host.isConnected !== false), mode: 'vial' });
    const instance = {
      sync: async () => { attach(); return getDebugState(); },
      setVialEnabled: () => {},
      setActiveHost: () => host,
      getActiveHost: () => host,
      getDebugState,
      destroy: () => {
        try { clearNodes(host?.shadowRoot); } catch {}
        host = null;
        if (win[BRIDGE_INST_KEY] === instance) delete win[BRIDGE_INST_KEY];
      },
    };
    if (!opts.allowMultiple) win[BRIDGE_INST_KEY] = instance;
    return instance;
  }

  const RUNTIME_BUNDLE = {
    K0: capsuleSkin,
    CSS,
    U0: USAGE_CSS,
    QP_CSS: QUOTA_PACE_CSS,
    L0: LOCALE_ROWS,
    LP0: PACE_LOCALE_ROWS,
    qI: classifyQuotaGroup,
    qW: extractQuotaWindows,
    qPc: computeQuotaPace,
    renderQuotaSection,
  };

  function mountPulseVialBridge(opts = {}) {
    const rt = (opts.win || globalRoot)?.__agCsPulseVialRuntime || globalRoot.__agCsPulseVialRuntime || pulseVialRuntime;
    if (rt?.createBridge) return rt.createBridge(opts, RUNTIME_BUNDLE);
    return mountStandaloneFallback(opts);
  }

  return {
    STORAGE_KEY,
    HOST_ID,
    CSS,
    USAGE_CSS,
    QUOTA_PACE_CSS,
    LOCALE_ROWS,
    PACE_LOCALE_ROWS,
    computeLayerRatios,
    detectCamp,
    computeQuotaPace,
    mountPulseVialBridge,
  };
});
