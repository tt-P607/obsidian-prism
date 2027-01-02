// Obsidian Prism - Project Partitions UI primitives, 12-locale i18n, icons & compact CSS
(function (G) {
  'use strict';
  if (!G) return;

  const NS = 'http://www.w3.org/2000/svg';
  const STORAGE_KEY = 'ag-prism:project-partitions.v1';
  const STYLE_ID = 'ag-prism-project-partitions-css';
  const HIDE_STYLE_ID = 'ag-prism-part-hide-css';
  const ROOT_ATTR = 'data-ag-prism-project-partitions';
  const MAX_VISIBLE_CONVS = 8;

  const NO_TR_PAIRS = 'translate=no|data-no-translate=true|data-ag-localization-skip=true|data-agy-no-translate=true|data-antigravity-zh-skip=1|data-ag-no-i18n=|data-ag-owned=1|data-ag-prism-theme-pack-owned=1|data-agi18n-ignore=true'.split('|').map((s) => s.split('='));

  // Pure ASCII CSS, zero :has(, zero backdrop-filter, balanced delimiters
  const PARTITIONS_CSS = '[data-testid="conversation-list-sidebar"] [data-ag-pp-hidden-more="1"]{height:0!important;min-height:0!important;max-height:0!important;padding:0!important;margin:0!important;border:0!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important;visibility:hidden!important}.ag-prism-part-popup,.ag-prism-part-dialog,.ag-prism-part-toast{--ap-bg:var(--ag-cs-ov-bg,var(--ag-cs-menu-bg,rgba(14,16,22,.96)));--ap-dbg:var(--ag-cs-panel-bg,var(--card,#181920));--ap-bd:var(--ag-cs-menu-bd,rgba(255,255,255,.1));--ap-sh:inset 0 1px 0 rgba(255,255,255,.12),0 22px 48px -14px rgba(0,0,0,.7);--ap-hv:rgba(186,210,255,.075);--ap-sel:rgba(130,174,255,.11);--ap-err:#F28B82;--ap-sep:rgba(214,226,255,.1);--ap-inp:var(--ag-cs-tonal-0,rgba(0,0,0,.22));color:var(--foreground);font-family:var(--font-sans,inherit)}html[data-ag-cs-style][data-ag-cs-theme="light"] :is(.ag-prism-part-popup,.ag-prism-part-dialog,.ag-prism-part-toast,.ag-prism-partitions-root){--ap-bg:var(--ag-cs-menu-bg-l,rgba(252,253,255,.97));--ap-dbg:var(--ag-cs-panel-bg,rgba(255,255,255,.98));--ap-bd:rgba(15,23,42,.1);--ap-sh:0 1px 3px rgba(15,23,42,.08),0 18px 38px -12px rgba(15,23,42,.15);--ap-hv:rgba(15,23,42,.052);--ap-sel:color-mix(in srgb,var(--primary,#2563EB) 10%,transparent);--ap-err:#DC2626;--ag-pp-amber:#D97706;--ag-pp-qfg:#FFF;--ap-sep:rgba(15,23,42,.09);--ap-inp:#FFF}:is(.ag-prism-part-sec-toggle,.ag-prism-part-icon-btn,.ag-prism-part-proj-btn,.ag-prism-part-conv-row,.ag-prism-part-more-convs,.ag-prism-part-popup-item,.ag-prism-part-btn,.ag-prism-part-toast-act){appearance:none;border:0;background:transparent;font-family:inherit;cursor:pointer}:is(.ag-prism-part-sec-toggle,.ag-prism-part-sec-icon,.ag-prism-part-sec-count,.ag-prism-part-sec-chev,.ag-prism-part-sec-actions,.ag-prism-part-icon-btn,.ag-prism-part-proj-icon,.ag-prism-part-proj-actions,.ag-prism-part-conv-actions,.ag-prism-part-conv-meta,.ag-prism-part-pin,.ag-prism-part-popup-icon,.ag-prism-part-popup-check,.ag-prism-part-menu-chev,.ag-pp-wait){display:inline-flex;align-items:center}:is(.ag-prism-part-sec-icon,.ag-prism-part-sec-count,.ag-prism-part-sec-chev,.ag-prism-part-icon-btn,.ag-prism-part-proj-icon,.ag-prism-part-popup-icon,.ag-pp-wait){justify-content:center}:is(.ag-prism-part-sec-head,.ag-prism-part-proj-row,.ag-pp-cw,.ag-prism-part-proj-btn,.ag-prism-part-conv-row,.ag-pp-ce,.ag-prism-part-popup-item,.ag-prism-part-dialog-actions,.ag-prism-part-toast){display:flex;align-items:center}:is(.ag-prism-partitions-root,.ag-prism-part-section,.ag-prism-part-project,.ag-prism-part-grid-inner,.ag-prism-part-conv-list,.ag-prism-part-popup,.ag-prism-part-dialog){display:flex;flex-direction:column}:is(.ag-prism-part-proj-btn,.ag-prism-part-conv-row,.ag-prism-part-more-convs,.ag-prism-part-popup-item){transition:background .12s,color .12s}:is(.ag-prism-part-sec-icon,.ag-prism-part-sec-count,.ag-prism-part-sec-chev,.ag-prism-part-sec-actions,.ag-prism-part-icon-btn,.ag-prism-part-proj-icon,.ag-prism-part-conv-actions,.ag-prism-part-conv-meta,.ag-pp-ud,.ag-pp-wait,.ag-pp-err,.ag-prism-part-menu-badge,.ag-prism-part-menu-chev,.ag-prism-part-popup-icon,.ag-prism-part-popup-check,.ag-prism-part-toast-act){flex-shrink:0}:is(.ag-prism-partitions-root,.ag-prism-part-section,.ag-prism-part-project,.ag-prism-part-proj-row,.ag-pp-cw,.ag-prism-part-menu-item,.ag-prism-part-popup-item,.ag-pp-ci,.ag-prism-part-dialog-input){width:100%}:is(.ag-prism-part-sec-icon,.ag-prism-part-sec-count,.ag-prism-part-icon-btn,.ag-prism-part-proj-icon,.ag-prism-part-conv-meta,.ag-prism-part-empty,.ag-prism-part-more-convs,.ag-prism-part-popup-empty){color:var(--muted-foreground)}:is(.ag-prism-part-sec-toggle,.ag-prism-part-sec-count,.ag-prism-part-proj-btn,.ag-prism-part-popup-item.is-selected,.ag-prism-part-btn,.ag-prism-part-toast){font-weight:500}:is(.ag-prism-part-sec-toggle,.ag-prism-part-proj-btn,.ag-prism-part-conv-row,.ag-prism-part-more-convs,.ag-prism-part-menu-item,.ag-prism-part-popup-item){text-align:left}:is(.ag-prism-part-sec-count,.ag-pp-ud,.ag-pp-wait,.ag-pp-err,.ag-prism-part-spinner span,.ag-prism-part-menu-badge){border-radius:999px}:is(.ag-prism-part-popup,.ag-prism-part-dialog,.ag-prism-part-dialog-input,.ag-prism-part-btn,.ag-prism-part-toast){border:1px solid var(--ap-bd)}:is(.ag-prism-part-popup,.ag-prism-part-dialog,.ag-prism-part-toast){box-shadow:var(--ap-sh)}:is(.ag-prism-part-popup-item.is-danger,.ag-prism-part-dialog-err,.ag-prism-part-btn-danger){color:var(--ap-err)}:is(.ag-prism-part-sec-icon,.ag-prism-part-pin,.ag-prism-part-popup-icon){opacity:.82}:is(.ag-prism-part-menu-badge,.ag-prism-part-popup-check,.ag-prism-part-toast-act){color:var(--primary,#8AB4F8)}:is(.ag-prism-part-proj-btn,.ag-prism-part-dialog-msg,.ag-prism-part-btn){color:var(--secondary-foreground)}.ag-prism-partitions-root{gap:2px;padding:2px 0;margin-bottom:2px;contain:style;user-select:none}.ag-prism-partitions-root[data-ag-projects-collapsed="1"],html[data-ag-cs-style][data-ag-cs-sidebar-collapsed="1"] .ag-prism-partitions-root{display:none!important}.ag-prism-part-sec-head{justify-content:space-between;gap:6px;height:30px;min-height:30px;padding:0 6px 0 8px;border-radius:var(--ag-cs-r-md,6px);background-color:transparent;transition:var(--_t1,background-color .12s,color .12s),var(--_ts,transform .12s cubic-bezier(.34,1.4,.64,1))}.ag-prism-part-sec-head:hover{background-color:var(--_sv,rgba(255,255,255,.06))}.ag-prism-part-section.ag-pp-drop-target>.ag-prism-part-sec-head:hover{background-color:transparent;}.ag-prism-part-sec-head:active{transform:scale(.985)}.ag-prism-part-sec-toggle{padding:0;margin:0;flex:1 1 auto;min-width:0;gap:7px;height:100%;font-size:12.5px;font-weight:500;color:var(--secondary-foreground,var(--foreground));transition:color .14s}.ag-prism-part-sec-head:hover .ag-prism-part-sec-toggle,.ag-prism-part-section[data-collapsed="false"]>.ag-prism-part-sec-head .ag-prism-part-sec-toggle{color:var(--foreground)}.ag-prism-part-sec-icon{width:15px;height:15px;transition:color .14s,opacity .14s}.ag-prism-part-sec-head:hover .ag-prism-part-sec-icon,.ag-prism-part-section[data-collapsed="false"]>.ag-prism-part-sec-head .ag-prism-part-sec-icon{color:var(--foreground);opacity:.95}.ag-prism-part-sec-count{min-width:16px;height:16px;padding:0 5px;font-size:10.5px;line-height:1;font-variant-numeric:tabular-nums;background:color-mix(in srgb,var(--foreground) 7%,transparent)}.ag-prism-part-sec-title,.ag-prism-part-proj-name,.ag-prism-part-conv-title,.ag-prism-part-popup-label,.ag-prism-part-toast-msg{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ag-prism-part-proj-name,.ag-prism-part-conv-title,.ag-prism-part-popup-label,.ag-prism-part-toast-msg{flex:1 1 auto;min-width:0}.ag-prism-part-sec-chev{opacity:.92;transform:rotate(90deg);transition:transform .18s var(--ag-ease-out,cubic-bezier(.22,1,.36,1)),opacity .14s}.ag-prism-part-sec-head:is(:hover,:focus-within) .ag-prism-part-sec-chev{opacity:1}.ag-prism-part-section[data-collapsed="true"] .ag-prism-part-sec-chev{opacity:.62;transform:rotate(0deg)}.ag-prism-part-sec-actions{gap:2px;opacity:0;pointer-events:none;transition:opacity .14s}.ag-prism-part-sec-head:is(:hover,:focus-within) .ag-prism-part-sec-actions,.ag-prism-part-proj-row:is(:hover,:focus-within) .ag-prism-part-proj-actions,.ag-pp-cw:is(:hover,:focus-within,[data-menu-open="1"]):not([data-editing="1"]) .ag-prism-part-conv-actions{opacity:1;pointer-events:auto;}[data-testid="section-header"][data-ag-pp-peer-header="1"]{padding:0!important;min-height:0!important;&>div:first-child{height:30px!important;min-height:30px!important;padding:0 6px 0 8px!important;gap:6px!important;border-radius:var(--ag-cs-r-md,6px)!important;background-color:var(--sidebar,var(--ag-cs-sidebar,var(--background)))!important;transition:var(--_t1,background-color .12s,color .12s),var(--_ts,transform .12s cubic-bezier(.34,1.4,.64,1))!important;&:hover{background-color:var(--_sv,rgba(255,255,255,.06))!important}&:active{transform:scale(.985)!important}&>div:first-child{height:100%!important;flex:1 1 auto!important;min-width:0!important}}& h2{height:100%!important;flex:1 1 auto!important;min-width:0!important;& button>svg{width:13px!important;height:13px!important;opacity:.92!important;transition:transform .18s var(--ag-ease-out,cubic-bezier(.22,1,.36,1)),opacity .14s!important}}&[data-collapsed="false"] .ag-pp-nat-icon,&>div:first-child:hover .ag-pp-nat-icon{color:var(--foreground)!important;opacity:.95!important}&[data-collapsed="true"] h2 button>svg{opacity:.62!important}&>div:first-child:is(:hover,:focus-within) h2 button>svg{opacity:1!important}html[data-ag-cs-style] &{& :is(h2,h2 button){font-size:12.5px!important;font-weight:500!important;letter-spacing:normal!important;line-height:1.4!important;color:var(--secondary-foreground,var(--foreground))!important;transition:color .14s!important}& h2 button{width:100%!important;height:100%!important;gap:7px!important}&[data-collapsed="false"] :is(h2,h2 button),&>div:first-child:hover :is(h2,h2 button){color:var(--foreground)!important}}}.ag-prism-part-add-btn{height:20px!important;width:20px!important;padding:0!important;border:0!important;background:transparent!important;color:var(--muted-foreground)!important;border-radius:6px!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;cursor:pointer!important;flex-shrink:0!important;transition:background .12s,color .12s!important}.ag-prism-part-add-btn:hover{background:var(--sidebar-secondary,var(--secondary))!important;color:var(--foreground)!important}.ag-prism-part-icon-btn{width:20px;height:20px;padding:0;border-radius:6px;transition:background .12s,color .12s,transform .12s}.ag-prism-part-icon-btn:hover{background:var(--sidebar-secondary,rgba(255,255,255,.08));color:var(--foreground)}.ag-prism-part-icon-btn:active{transform:scale(.92)}.ag-prism-part-grid{display:grid;grid-template-rows:1fr;opacity:1;transform:none;transition:grid-template-rows .2s var(--ag-e1,cubic-bezier(.22,1,.36,1)),opacity .16s ease,transform .18s var(--ag-e1,cubic-bezier(.22,1,.36,1))}.ag-prism-part-grid[data-collapsed="1"]{grid-template-rows:0fr;opacity:0;transform:translate3d(0,-4px,0);pointer-events:none}.ag-prism-part-grid-inner{overflow:hidden;gap:2px;padding:2px 0}.ag-prism-part-section>.ag-prism-part-grid>.ag-prism-part-grid-inner{margin-left:15px;padding-left:4px;border-left:1px solid color-mix(in srgb,var(--foreground,#94a3b8) 11%,transparent);}.ag-prism-part-grid[data-collapsed="1"]>.ag-prism-part-grid-inner{padding:0;}.ag-prism-part-section[data-collapsed="false"] .ag-prism-part-project{animation:ag-cs-subtle-in .15s var(--ag-ease-out,ease-out)}.ag-prism-part-proj-row,.ag-pp-cw{position:relative}.ag-prism-part-proj-btn{width:100%;min-height:28px;height:28px;padding:4px 50px 4px 5px;border-radius:var(--ag-cs-r-sm,8px);gap:6px;font-size:12.5px}.ag-prism-part-proj-btn:hover,.ag-prism-part-proj-row:hover .ag-prism-part-proj-btn{background:var(--_sr,var(--sidebar-muted,rgba(255,255,255,.05)));color:var(--foreground)}.ag-prism-part-proj-icon{width:16px;height:16px;transition:color .12s}.ag-prism-part-proj-row:hover .ag-prism-part-proj-icon,.ag-prism-part-project[data-expanded="1"]>.ag-prism-part-proj-row .ag-prism-part-proj-icon{color:var(--secondary-foreground)}.ag-prism-part-project[data-ag-remote-kind]>.ag-prism-part-proj-row .ag-prism-part-proj-icon{color:color-mix(in srgb,var(--primary,#669DF6) 72%,var(--muted-foreground))}.ag-prism-part-project[data-ag-remote-kind][data-expanded="1"]>.ag-prism-part-proj-row .ag-prism-part-proj-icon,.ag-prism-part-project[data-ag-remote-kind]>.ag-prism-part-proj-row:hover .ag-prism-part-proj-icon{color:var(--primary,#669DF6)}.ag-prism-part-proj-actions,.ag-prism-part-conv-actions{position:absolute;right:4px;top:50%;transform:translateY(-50%);gap:2px;opacity:0;pointer-events:none;transition:opacity .12s;z-index:2}.ag-prism-part-conv-list{margin-left:7px;padding:1px 0 2px;gap:1px;}.ag-prism-part-conv-row{position:relative;width:100%;min-height:29px;padding:5px 8px 5px 11px;border-radius:var(--ag-cs-r-md,10px);justify-content:space-between;gap:8px;font-size:13px;line-height:1.35;color:var(--secondary-foreground)}.ag-prism-part-conv-row:hover,.ag-pp-cw:is(:hover,[data-menu-open="1"]) .ag-prism-part-conv-row:not([data-selected="true"]){background:var(--_sr,var(--sidebar-muted,rgba(255,255,255,.05)));color:var(--foreground)}.ag-pp-cw:is(:hover,:focus-within,[data-menu-open="1"]):not([data-editing="1"]) .ag-prism-part-conv-meta{display:none;}.ag-pp-cw:is(:hover,:focus-within,[data-menu-open="1"]):not([data-editing="1"]) .ag-prism-part-conv-row{padding-right:48px}.ag-pp-cw[data-editing="1"] .ag-prism-part-conv-row,.ag-pp-cw[data-editing="1"] .ag-prism-part-conv-actions{display:none;}.ag-pp-ce{flex:1 1 auto;min-width:0;min-height:29px;padding:3px 8px 3px 11px;}.ag-pp-ci{height:23px;padding:0 6px;border-radius:6px;border:1px solid var(--primary,#669DF6);background:var(--ap-inp);color:var(--foreground);font:inherit;font-size:12.5px;outline:none}.ag-pp-ud{width:6px;height:6px;background:var(--primary,#669DF6)}.ag-pp-wait,.ag-pp-err{width:7px;height:7px}.ag-pp-wait{background:var(--ag-pp-amber,#F59E0B);box-shadow:0 0 0 2px color-mix(in srgb,var(--ag-pp-amber,#F59E0B) 24%,transparent);animation:agentStateDot 1.8s ease-in-out infinite}.ag-pp-wait[data-kind="takeover"]{width:8px;height:8px;background:transparent;border:1.8px solid var(--ag-pp-amber,#F59E0B)}.ag-pp-wait[data-kind="question"]{width:auto;min-width:14px;height:14px;padding:0 3px;font:700 9.5px/1 inherit;color:var(--ag-pp-qfg,#111827);animation:none}.ag-pp-err{background:var(--ap-err,#F28B82);box-shadow:0 0 0 2px color-mix(in srgb,var(--ap-err,#F28B82) 24%,transparent)}html[data-ag-theme-id]:not([data-ag-theme-id="classic"]) :is(.ag-pp-wait,.ag-pp-err){display:none}.ag-pp-cw[data-unread="1"] .ag-prism-part-conv-title{font-weight:600;color:var(--foreground)}.ag-prism-part-conv-meta{gap:4px;font-size:11px;font-variant-numeric:tabular-nums}.ag-prism-part-conv-time{opacity:.72}.ag-prism-part-pin{color:var(--primary)}.ag-prism-part-spinner{display:grid;place-content:center;width:14px;height:14px;grid-template-columns:repeat(2,3.5px);gap:2px;opacity:.8}.ag-prism-part-spinner span{width:3.5px;height:3.5px;background:currentColor;animation:agentStateDot 1.4s ease-in-out infinite}.ag-prism-part-empty{padding:4px 12px;font-size:11.5px;opacity:.62}.ag-prism-part-empty-conv{padding-left:11px;}.ag-prism-part-more-convs{padding:3px 8px 3px 11px;border-radius:var(--ag-cs-r-sm,8px);font-size:11.5px}.ag-prism-part-more-convs:hover{color:var(--foreground);background:var(--_sr,rgba(255,255,255,.04))}.ag-prism-part-menu-item{display:flex!important;align-items:center!important;gap:8px!important;border:0!important;background:transparent;color:var(--foreground);cursor:pointer;font-family:inherit}.ag-prism-part-menu-item:not(.ag-prism-part-popup-item){padding:4px 8px 4px 6px;min-height:28px;border-radius:6px;gap:6px!important;font-size:13px;line-height:18px}.ag-prism-part-menu-badge{max-width:74px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:1;padding:2px 6px;background:color-mix(in srgb,var(--primary,#669DF6) 14%,transparent)}.ag-prism-part-menu-chev{margin-left:2px;opacity:.65}.ag-prism-part-popup{position:fixed;z-index:2147483640;min-width:176px;max-width:250px;padding:5px;border-radius:13px;background:var(--ap-bg) linear-gradient(rgba(255,255,255,.03) 0%,transparent 42%);gap:1px;animation:ag-part-pop-in .14s cubic-bezier(.22,1,.36,1) both}@keyframes ag-part-pop-in{from{opacity:0;transform:scale(.965)}to{opacity:1;transform:scale(1)}}@keyframes ag-part-toast-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}.ag-prism-part-popup-item{color:inherit;min-height:30px;padding:4px 9px;border-radius:8px;gap:8px;font-size:13px;line-height:18px}.ag-prism-part-popup-item:hover:not(:disabled),.ag-prism-part-popup-item[data-highlighted="1"]{background:var(--ap-hv)}.ag-prism-part-popup-item.is-selected{background:var(--ap-sel)}.ag-prism-part-popup-item.is-danger:hover:not(:disabled){background:rgba(234,67,53,.13);color:#FCA5A5}.ag-prism-part-popup-item:disabled{opacity:.38;cursor:default}.ag-prism-part-popup-icon{width:16px;height:16px}.ag-prism-part-popup-sep{height:1px;margin:4px 8px;background:linear-gradient(90deg,transparent,var(--ap-sep) 14%,var(--ap-sep) 86%,transparent)}.ag-prism-part-popup-empty{padding:6px 10px;font-size:12px;opacity:.72}.ag-prism-part-dialog-backdrop{position:fixed;inset:0;z-index:2147483645;background:var(--scrim,rgba(0,0,0,.44));display:flex;align-items:center;justify-content:center;padding:16px}.ag-prism-part-dialog{width:min(340px,100%);padding:16px;border-radius:14px;background:var(--ap-dbg);gap:10px;animation:ag-part-pop-in .15s cubic-bezier(.22,1,.36,1) both}.ag-prism-part-dialog-title{font-size:14px;font-weight:600}.ag-prism-part-dialog-msg{font-size:12.5px;line-height:1.45;word-break:break-word}.ag-prism-part-dialog-input{height:34px;padding:0 10px;border-radius:9px;background:var(--ap-inp);color:var(--foreground);font-size:13px;font-family:inherit;outline:none;transition:border-color .13s,box-shadow .13s}.ag-prism-part-dialog-input:focus{border-color:var(--primary,#669DF6);box-shadow:0 0 0 2px var(--ap-sel)}.ag-prism-part-dialog-err{min-height:14px;font-size:11.5px}.ag-prism-part-dialog-actions{justify-content:flex-end;gap:8px}.ag-prism-part-btn{height:30px;padding:0 12px;border-radius:8px;font-size:12.5px;transition:background .12s,color .12s,border-color .12s}.ag-prism-part-btn:hover{background:rgba(255,255,255,.06);color:var(--foreground)}.ag-prism-part-btn-primary{border-color:transparent;background:var(--primary,#669DF6);color:var(--primary-foreground,#FFF)}.ag-prism-part-btn-primary:hover{filter:brightness(1.08);background:var(--primary,#669DF6);color:var(--primary-foreground,#FFF)}.ag-prism-part-btn-danger{border-color:rgba(248,113,113,.38);background:rgba(234,67,53,.13)}.ag-prism-part-btn-danger:hover{background:rgba(234,67,53,.22);border-color:rgba(248,113,113,.55)}.ag-prism-part-toast{position:fixed;right:20px;bottom:20px;z-index:2147483642;max-width:min(360px,calc(100vw - 32px));padding:8px 12px;border-radius:11px;background:var(--ap-bg);font-size:12.5px;line-height:1.35;gap:10px;pointer-events:auto;animation:ag-part-toast-in .16s cubic-bezier(.22,1,.36,1) both;transition:opacity .2s,transform .2s}.ag-prism-part-toast.is-leaving{opacity:0;transform:translateY(6px);pointer-events:none}.ag-prism-part-toast-act{background:var(--ap-sel);padding:3px 9px;border-radius:7px;font-size:12px;font-weight:600;line-height:1.3;transition:filter .12s}.ag-prism-part-toast-act:hover{filter:brightness(1.15)}.ag-prism-part-locate-btn{-webkit-app-region:no-drag!important;app-region:no-drag!important;cursor:pointer}.ag-prism-part-locate-btn svg{transition:transform .2s cubic-bezier(.22,1,.36,1);pointer-events:none}.ag-prism-part-locate-btn:hover svg{transform:scale(1.12) rotate(90deg)}.ag-prism-part-locate-btn:active svg{transform:scale(.92) rotate(90deg)}@keyframes ag-pp-locate-pulse{0%,35%{box-shadow:0 0 0 2px color-mix(in srgb,var(--primary,#669DF6) 75%,transparent);background:color-mix(in srgb,var(--primary,#669DF6) 20%,transparent)}100%{box-shadow:0 0 0 0 transparent}}.ag-pp-locate-flash{animation:ag-pp-locate-pulse 1.3s cubic-bezier(.22,1,.36,1) both!important;border-radius:var(--ag-cs-r-md,10px)}html[data-ag-cs-style][data-ag-cs-sidebar="on"][data-ag-cs-sidebar-compact="on"]{& :is(.ag-prism-part-proj-btn,.ag-prism-part-conv-row,.ag-pp-ce){padding-block:1px;min-height:24px}& :is(.ag-prism-part-sec-head,[data-testid="section-header"][data-ag-pp-peer-header="1"]>div:first-child){height:25px!important;min-height:25px!important;padding-block:0!important}& [data-testid="section-header"][data-ag-pp-peer-header="1"]{padding:0!important;min-height:0!important}& .ag-prism-part-proj-btn{height:24px}}@media (prefers-reduced-motion:reduce){:is(.ag-prism-part-popup,.ag-prism-part-dialog,.ag-prism-part-toast,.ag-prism-part-grid,.ag-prism-part-spinner span,.ag-pp-wait,.ag-pp-locate-flash,.ag-prism-part-locate-btn svg){animation:none!important;transition:none!important}}html[data-ag-cs-style][data-ag-cs-motion="off"] :is(.ag-prism-part-popup,.ag-prism-part-dialog,.ag-prism-part-toast,.ag-prism-part-grid,.ag-prism-part-spinner span,.ag-pp-wait,.ag-pp-locate-flash,.ag-prism-part-locate-btn svg){animation:none!important;transition:none!important}html[data-ag-cs-style][data-ag-cs-perf-mode="performance"][data-ag-cs-win-blur="1"] .ag-prism-part-spinner span{animation-play-state:paused!important}';

  const I18N = G.__agPrismProjectPartitionsI18n || require('./partitions-i18n.js');
  const ICON_PATHS = G.__agPrismProjectPartitionsIcons || {};

  const safe = (fn) => { try { return fn(); } catch { return undefined; } };
  const fmt = (tpl, ...args) => String(tpl || '').replace(/\{(\d+)\}/g, (_, i) => String(args[+i] ?? ''));
  const cssEsc = (s) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));
  const isFn = (v) => typeof v === 'function';
  const qs = (n, s) => n?.querySelector?.(s) || null;
  const qsa = (n, s) => (isFn(n?.querySelectorAll) ? safe(() => n.querySelectorAll(s)) || [] : []);
  const ga = (n, k) => n?.getAttribute?.(k);
const sa1 = (n, k, v) => n?.setAttribute?.(k, v), ra = (n, k) => n?.removeAttribute?.(k);
  const rmNode = (n) => safe(() => n?.remove?.()), cls = (n, c, on) => (on ? n?.classList?.add?.(c) : n?.classList?.remove?.(c)), clrTm = (id) => (id && clearTimeout(id), 0);
  const rectOf = (n, def) => (n?.getBoundingClientRect ? n.getBoundingClientRect() : def);
  function resolveAnchorRect(anchor, fallbackEl = null) {
    if (anchor && isFn(anchor.getBoundingClientRect)) return anchor.getBoundingClientRect();
    if (anchor && (anchor.clientX || anchor.clientY)) return { left: anchor.clientX, right: anchor.clientX, top: anchor.clientY, bottom: anchor.clientY };
    if (anchor && (typeof anchor.left === 'number' || typeof anchor.top === 'number')) {
      const l = anchor.left || 0, t = anchor.top || 0;
      return { left: l, right: anchor.right ?? l, top: t, bottom: anchor.bottom ?? t };
    }
    return rectOf(fallbackEl, { left: 100, right: 120, top: 100, bottom: 120 });
  }
  const on = (n, ev, fn, cap) => n?.addEventListener?.(ev, fn, cap);
  const stopEv = (e) => { e.preventDefault(); e.stopPropagation(); };
  const onClk = (n, fn) => on(n, 'click', (e) => { stopEv(e); fn(e); });
  const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };
  const sa = (n, attrs) => {
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, String(v));
    return n;
  };

  const resolveLang = I18N.resolveLang;
  function dismissNativeMenu(win, doc, ref) {
    if (!ref) return;
    safe(() => {
      const Ev = win?.KeyboardEvent || G.KeyboardEvent;
      if (!Ev) return;
      const ev = new Ev('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true });
      ref.dispatchEvent?.(ev); doc?.dispatchEvent?.(ev);
    });
  }

  const isOwned = (n) => ga(n, 'data-ag-owned') === '1' || ga(n, 'data-ag-prism-theme-pack-owned') === '1';
  const getDomBus = (w, lg) => w?.__agPrismDomBus || G.__agPrismDomBus || (lg ? w?.__agDomBus || G.__agDomBus : null);
  function markOwned(node) {
    if (node?.setAttribute) for (let i = 0; i < NO_TR_PAIRS.length; i++) node.setAttribute(NO_TR_PAIRS[i][0], NO_TR_PAIRS[i][1]);
    return node;
  }

  function el(doc, tag, cls, text, attrs, kids) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (tag === 'button') node.type = 'button';
    sa(node, attrs);
    if (kids) ap(node, ...kids);
    return node;
  }

  function makeIcon(doc, name, size = 15) {
    if (!isFn(doc?.createElementNS)) return doc.createElement('span');
    const solid = name === 'moreVert', mkNs = (tag, attrs) => sa(doc.createElementNS(NS, tag), attrs);
    const svg = mkNs('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: solid ? 'currentColor' : 'none', stroke: solid ? 'none' : 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    for (const d of Array.isArray(name) ? name : (ICON_PATHS[name] || [])) svg.appendChild(mkNs('path', { d }));
    return svg;
  }

  function makeIconBtn(doc, icon, size, label, onClick, cls = 'ag-prism-part-icon-btn') {
    const b = el(doc, 'button', cls, null, { 'aria-label': label, title: label }, [makeIcon(doc, icon, size)]);
    onClk(b, () => onClick(b));
    return b;
  }

  function formatRelativeTime(tsMs, nowLabel) {
    if (!tsMs) return '';
    const sec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000)), m = Math.floor(sec / 60), h = Math.floor(m / 60);
    return sec < 60 ? (nowLabel || 'now') : m < 60 ? `${m}m` : h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
  }

  const buildRunningDots = (doc) => el(doc, 'span', 'ag-prism-part-spinner', null, { 'aria-hidden': 'true', 'data-testid': 'status-loading-spinner' },
    ['0s', '-1.05s', '-0.35s', '-0.7s'].map((d) => { const dot = el(doc, 'span', null, null, { 'data-agent-state-dot': '' }); dot.style.animationDelay = d; return dot; }));

  function positionPopup(win, node, ar, mode = 'below') {
    if (!node || !ar || !win) return;
    const st = node.style, max = Math.max, min = Math.min;
    st.visibility = 'hidden'; st.left = st.top = '0px';
    const r = rectOf(node, { width: 180, height: 140 }), vw = win.innerWidth || 1280, vh = win.innerHeight || 800;
    let left, top;
    if (mode === 'beside') {
      left = ar.right + 6;
      if (left + r.width > vw - 8) { const alt = ar.left - r.width - 6; left = alt >= 8 ? alt : max(8, vw - r.width - 8); }
      left = max(8, left); top = max(8, min(ar.top - 5, vh - r.height - 8));
    } else {
      left = ar.left + r.width > vw - 8 ? max(8, ar.right - r.width) : ar.left;
      top = ar.bottom + 5;
      if (top + r.height > vh - 8) top = max(8, ar.top - r.height - 5);
    }
    st.left = Math.round(left) + 'px'; st.top = Math.round(top) + 'px'; st.visibility = '';
  }

  function buildPopupMenu(doc, { className = 'ag-prism-part-popup', attrs = null, items = [], onPointerEnter = null, onPointerLeave = null }) {
    const mk = (t, c, tx, a, k) => el(doc, t, c, tx, a, k), stopProp = (e) => e.stopPropagation();
    const menu = markOwned(mk('div', className, null, { role: 'menu', ...attrs }));
    for (const it of items) {
      if (!it) continue;
      if (it.sep) { ap(menu, mk('div', 'ag-prism-part-popup-sep', null, { role: 'separator' })); continue; }
      if (it.empty) { ap(menu, mk('div', 'ag-prism-part-popup-empty', it.empty)); continue; }
      if (it.node) { ap(menu, it.node); continue; }
      const btn = mk('button', 'ag-prism-part-popup-item' + (it.checked ? ' is-selected' : '') + (it.danger ? ' is-danger' : ''), null, { role: 'menuitem' }, [
        mk('span', 'ag-prism-part-popup-icon', null, null, [makeIcon(doc, it.icon, it.iconSize || 14)]),
        mk('span', 'ag-prism-part-popup-label', it.label),
        it.checked ? mk('span', 'ag-prism-part-popup-check', null, null, [makeIcon(doc, 'check', 14)]) : null,
      ]);
      if (it.disabled) btn.disabled = true;
      if (it.stopPointerDown) on(btn, 'pointerdown', stopProp);
      if (it.onPointerEnter) on(btn, 'pointerenter', it.onPointerEnter);
      onClk(btn, () => it.onClick?.());
      ap(menu, btn);
    }
    if (onPointerEnter) on(menu, 'pointerenter', onPointerEnter);
    if (onPointerLeave) on(menu, 'pointerleave', onPointerLeave);
    on(menu, 'pointerdown', stopProp);
    return menu;
  }

  function openDialog(doc, { title, mode = 'input', initialValue = '', message = '', labels, cancelLabel, confirmLabel, danger = false, onSubmit, onConfirm, onClose }) {
    const mk = (t, c, tx, a, k) => el(doc, t, c, tx, a, k);
    const cancelBtn = mk('button', 'ag-prism-part-btn', cancelLabel || labels?.cancel);
    const okBtn = mk('button', 'ag-prism-part-btn ag-prism-part-btn-' + (danger ? 'danger' : 'primary'), confirmLabel || labels?.confirm);
    let input = null, errEl = null;
    const submit = () => {
      if (mode === 'confirm') { okBtn.disabled = true; onClose(); onConfirm?.(); return; }
      const res = onSubmit ? onSubmit(input.value) : { ok: true };
      if (res?.ok === false) { errEl.textContent = res.error || ''; safe(() => input.focus()); return; }
      onClose();
    };
    on(cancelBtn, 'click', onClose); on(okBtn, 'click', submit);
    const kids = [mk('div', 'ag-prism-part-dialog-title', title)];
    if (mode === 'confirm') kids.push(mk('div', 'ag-prism-part-dialog-msg', message));
    else {
      input = mk('input', 'ag-prism-part-dialog-input');
      Object.assign(input, { type: 'text', placeholder: labels?.inputPlaceholder || '', maxLength: 60, value: initialValue });
      errEl = mk('div', 'ag-prism-part-dialog-err');
      on(input, 'keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.key === 'Enter' ? submit() : onClose(); } });
      on(input, 'input', () => { errEl.textContent = ''; });
      kids.push(input, errEl);
    }
    kids.push(mk('div', 'ag-prism-part-dialog-actions', null, null, [cancelBtn, okBtn]));
    const overlay = markOwned(mk('div', 'ag-prism-part-dialog-backdrop', null, { 'data-ag-ext-plugin': '1' }, [markOwned(mk('div', 'ag-prism-part-dialog', null, { role: 'dialog', 'aria-modal': 'true' }, kids))]));
    on(overlay, 'pointerdown', (e) => { if (e.target === overlay) onClose(); });
    ap(doc.body, overlay);
    setTimeout(() => safe(() => (input ? (input.focus(), input.select()) : cancelBtn.focus())), 16);
    return overlay;
  }
  const openNameDialog = (doc, o) => openDialog(doc, { mode: 'input', ...o });
  const openConfirmDialog = (doc, o) => openDialog(doc, { mode: 'confirm', danger: true, ...o });

  const PROJ_ICON_BASE = { cloud: 'cloudFolder', remote_control: 'remoteFolder', ssh: 'sshFolder' };
  const resolveProjIconName = (proj, exp) => (PROJ_ICON_BASE[proj?.remoteKind || (proj?.projectIcon === 'cloud' || proj?.projectIcon === 'remote_control' ? proj.projectIcon : '')] || 'folder') + (exp ? 'Open' : '');

  function buildProjectBranch(doc, o) {
    const { proj, convs, expanded, activeCid, showAll, labels } = o;
    const mk = (t, c, tx, a, k) => el(doc, t, c, tx, a, k);
    const remoteAttrs = { 'data-project-icon': proj.projectIcon || 'folder', 'data-location-id': proj.locationId || null, 'data-ag-remote-kind': proj.remoteKind || null, 'data-ag-remote-provider': proj.remoteProvider || null };
    const btn = mk('button', 'ag-prism-part-proj-btn', null, { 'aria-expanded': expanded ? 'true' : 'false', ...remoteAttrs }, [
      mk('span', 'ag-prism-part-proj-icon', null, { 'data-ag-icon-state': expanded ? 'open' : 'closed' }, [makeIcon(doc, resolveProjIconName(proj, expanded), 15)]),
      mk('span', 'ag-prism-part-proj-name', proj.name),
    ]);
    onClk(btn, () => o.onToggleExpand(proj.id));
    const projRow = mk('div', 'ag-prism-part-proj-row', null, null, [btn, mk('div', 'ag-prism-part-proj-actions', null, null, [
      makeIconBtn(doc, 'moreVert', 14, labels.projectOptions, (b) => o.onProjectOptions(proj, b)),
      makeIconBtn(doc, 'plus', 14, labels.newConvInProject, () => o.onNewConv(proj.id)),
    ])]);
    if (o.onProjectOptions) on(projRow, 'contextmenu', (e) => { stopEv(e); o.onProjectOptions(proj, (e?.clientX || e?.clientY) ? e : projRow); });
    const convInner = mk('div', 'ag-prism-part-grid-inner ag-prism-part-conv-list');
    if (expanded) {
      if (!convs.length) ap(convInner, mk('div', 'ag-prism-part-empty ag-prism-part-empty-conv', labels.emptyConvs));
      else {
        const limit = showAll ? convs.length : Math.min(convs.length, MAX_VISIBLE_CONVS);
        for (let i = 0; i < limit; i++) {
          const c = convs[i], wk = c.waiting ? (c.waitingKind || 'approval') : null;
          const convState = c.convState || wk || (c.error ? 'error' : c.running ? 'running' : c.task ? 'task' : c.unread ? 'unread' : 'idle');
          const timeStr = !c.running ? formatRelativeTime(c.updatedAt, labels.now) : '';
          const meta = mk('span', 'ag-prism-part-conv-meta', null, null, c.running ? [buildRunningDots(doc)] : [
            (c.waiting || c.error || c.unread) ? mk('span', c.waiting ? 'ag-pp-wait' : c.error ? 'ag-pp-err' : 'ag-pp-ud', wk === 'question' ? '?' : null, { 'aria-hidden': 'true', 'data-kind': wk }) : null,
            c.pinned ? mk('span', 'ag-prism-part-pin', null, null, [makeIcon(doc, 'pin', 11)]) : null,
            timeStr ? mk('span', 'ag-prism-part-conv-time', timeStr) : null,
          ]);
          const rowAttrs = { 'data-cascade-id': c.cascadeId, 'data-selected': activeCid && c.cascadeId === activeCid ? 'true' : null, 'data-ag-pp-waiting': c.waiting ? '1' : null, 'data-ag-conv-state': convState, 'data-ag-conv-waiting-kind': wk };
          const cBtn = mk('button', 'ag-prism-part-conv-row agy-sidebar-row', null, { 'data-ag-cs-row-running': c.running ? '1' : null, 'data-status': wk, ...rowAttrs }, [
            mk('span', 'ag-prism-part-conv-title truncate', c.title, { title: c.title }), meta,
          ]);
          const cWrap = mk('div', 'ag-pp-cw', null, { 'data-pinned': c.pinned ? 'true' : 'false', 'data-unread': c.unread ? '1' : null, ...rowAttrs }, [cBtn, mk('div', 'ag-prism-part-conv-actions', null, null, [
            makeIconBtn(doc, 'archive', 13, labels.archiveConv, () => o.onConvArchive?.(c)),
            makeIconBtn(doc, 'moreVert', 13, labels.moreOptions, (b) => o.onConvContextMenu?.(c, proj, cWrap, b)),
          ])]);
          onClk(cBtn, () => o.onOpenConv(c.cascadeId));
          if (o.onConvDblClick) on(cBtn, 'dblclick', (e) => { stopEv(e); o.onConvDblClick(c, cWrap); });
          if (o.onConvContextMenu) on(cWrap, 'contextmenu', (e) => { if (ga(cWrap, 'data-editing') !== '1') { stopEv(e); o.onConvContextMenu(c, proj, cWrap, e); } });
          ap(convInner, cWrap);
        }
        if (convs.length > MAX_VISIBLE_CONVS) {
          const moreBtn = mk('button', 'ag-prism-part-more-convs', showAll ? labels.showLess : `${labels.showMore} (${convs.length - MAX_VISIBLE_CONVS})`);
          onClk(moreBtn, () => o.onToggleShowAll(proj.id, showAll));
          ap(convInner, moreBtn);
        }
      }
    }
    return mk('div', 'ag-prism-part-project', null, { 'data-project-id': proj.id, 'data-expanded': expanded ? '1' : '0', ...remoteAttrs }, [
      projRow, mk('div', 'ag-prism-part-grid', null, { 'data-collapsed': expanded ? '0' : '1' }, [convInner]),
    ]);
  }

  function syncProjectsHeaderPeer(doc, listEl, count) {
    const sh = qs(listEl, '[data-testid="section-header"][data-title="Projects"]'), btn = sh && (qs(sh, 'h2 button') || qs(sh, 'button[aria-expanded]'));
    if (!sh) return;
    if (count < 0 || !btn) { sh.removeAttribute?.('data-ag-pp-peer-header'); sh.querySelectorAll?.('.ag-pp-nat-icon,.ag-pp-nat-count').forEach((n) => n.remove?.()); return; }
    if (ga(sh, 'data-ag-pp-peer-header') !== '1') sh.setAttribute('data-ag-pp-peer-header', '1');
    const titleSpan = qs(btn, 'span.truncate') || btn.firstElementChild;
    if (!titleSpan) return;
    const ensure = (sel, make, ref, prevCheck) => {
      let n = qs(btn, sel);
      if (!n) btn.insertBefore((n = markOwned(make())), ref);
      else if (prevCheck(n)) btn.insertBefore(n, ref);
      return n;
    };
    ensure('.ag-pp-nat-icon', () => el(doc, 'span', 'ag-prism-part-sec-icon ag-pp-nat-icon', null, null, [makeIcon(doc, 'partition', 14)]), titleSpan, (n) => n.nextSibling !== titleSpan);
    const txt = String(count), cntEl = ensure('.ag-pp-nat-count', () => el(doc, 'span', 'ag-prism-part-sec-count ag-pp-nat-count', txt), titleSpan.nextSibling, (n) => n.previousSibling !== titleSpan);
    if (cntEl.textContent !== txt) cntEl.textContent = txt;
  }

  function syncPeerIconBtn(doc, root, enabled, anchorSel, clsName, icon, size, label, onClick, afterAnchor, extraCls) {
    const anchor = qs(root, anchorSel), bar = anchor?.parentElement;
    let btn = null;
    for (const node of qsa(root, '.' + clsName)) {
      if (enabled && bar && !btn && node.parentElement === bar) btn = node; else rmNode(node);
    }
    if (!enabled || !bar) return;
    const ref = afterAnchor ? anchor.nextSibling : anchor;
    const wantCls = clsName + (afterAnchor && anchor.className ? ' ' + anchor.className : extraCls);
    if (!btn) {
      btn = markOwned(makeIconBtn(doc, icon, size, label, onClick, wantCls));
      if (afterAnchor) sa1(btn, 'style', 'app-region:no-drag');
      bar.insertBefore(btn, ref);
    } else {
      if (afterAnchor && anchor.className && btn.className !== wantCls) btn.className = wantCls;
      if (afterAnchor ? btn.previousSibling !== anchor : (btn.nextElementSibling ?? btn.nextSibling) !== anchor) bar.insertBefore(btn, ref);
      if (btn.title !== label) { sa1(btn, 'aria-label', label); btn.title = label; }
    }
  }

  function flashLocateTarget(box, node, afterFn) {
    box.tm = clrTm(box.tm);
    if (box.el && box.el !== node) cls(box.el, 'ag-pp-locate-flash', false);
    box.el = node || null;
    if (!node) return;
    safe(() => node.scrollIntoView?.({ block: 'center', behavior: 'smooth' }));
    cls(node, 'ag-pp-locate-flash', false);
    void node.offsetWidth;
    cls(node, 'ag-pp-locate-flash', true);
    box.tm = afterFn(() => {
      box.tm = 0;
      if (box.el === node) { cls(box.el, 'ag-pp-locate-flash', false); box.el = null; }
    }, 1400);
  }

  const uiApi = {
    STORAGE_KEY,
    STYLE_ID,
    HIDE_STYLE_ID,
    ROOT_ATTR,
    MAX_VISIBLE_CONVS,
    PARTITIONS_CSS,
    I18N,
    safe,
    fmt,
    cssEsc,
    isFn,
    qs,
    qsa,
    ga,
    sa1,
    ra,
    rmNode,
    cls,
    clrTm,
    rectOf,
    resolveAnchorRect,
    on,
    stopEv,
    onClk,
    ap,
    sa,
    resolveLang,
    isOwned,
    getDomBus,
    markOwned,
    el,
    makeIcon,
    makeIconBtn,
    formatRelativeTime,
    buildRunningDots,
    positionPopup,
    buildPopupMenu,
    openNameDialog,
    openConfirmDialog,
    buildProjectBranch,
    syncProjectsHeaderPeer,
    syncPeerIconBtn,
    flashLocateTarget,
    dismissNativeMenu,
  };
  G.__agPrismProjectPartitionsUi = uiApi;
  if (typeof window !== 'undefined') window.__agPrismProjectPartitionsUi = uiApi;
  if (typeof module === 'object' && module.exports) module.exports = uiApi;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
