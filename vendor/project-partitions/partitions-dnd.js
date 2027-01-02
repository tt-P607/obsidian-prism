// Obsidian Prism -- Ch17 S1 Project Partitions Hierarchy Anchor & Direct Pointer DnD (vendor/project-partitions/partitions-dnd.js)
// Direct pointer drag (>5px), 2px accent drop line, 40px edge auto-scroll, #322 auto-assign, 1-click expand/collapse all.
// Pure DOM APIs only, SVG setAttribute('class', ...), pure ASCII CSS, 0 :has(), 100% --ag-prism-*, 12-locale dict (0 CJK in non-CJK).
(function (G) {
'use strict';
if (!G) return;
const STYLE_ID = 'ag-prism-partitions-dnd-css';
const U = G.__agPrismProjectPartitionsUi || require('./partitions-ui.js');
const I18N_MOD = G.__agPrismProjectPartitionsI18n || require('./partitions-i18n.js');
const { safe: sf, isFn, qs, qsa, ga, sa1: sa, ra, rmNode, cls, isOwned, getDomBus, markOwned, el: mkEl, makeIcon } = U;
const { DND_I18N: I18N, resolveLang: normalizeLang } = I18N_MOD;
const DROP_A='data-sidebar-section-drop-id',SHIFT_A='data-ag-pp-shift-item',MAIN_HDR='main-section-header',ROOT_C='ag-prism-partitions-root',ROOT_S='.'+ROOT_C,PART_A='data-part-id',PROJ_A='data-project-id',SEC_S='.ag-prism-part-section',PROJ_SEL=`.ag-prism-part-project[${PROJ_A}],.ag-prism-part-proj-row[${PROJ_A}]`,VIRT_A='virtual-after-projects',ANCHOR_A='data-ag-part-anchor',TID_A='data-testid';
const MAIN_SEL=`[${DROP_A}="${MAIN_HDR}"]`,ANCHOR_SEL=`${MAIN_SEL},[${TID_A}="projects-section-header"],[${TID_A}="pinned-section-header"],[${TID_A}="pinned-section"],[data-pinned-section="true"]`;
const isArr=Array.isArray,isOwn=(n,r)=>!n||n===r||isOwned(n)||n.classList?.contains?.(ROOT_C);
const hasAnchor=(nl,r,any)=>{for(const n of nl||[])if(n?.nodeType===1&&!isOwn(n,r)&&(any||n.matches?.(ANCHOR_SEL)||qs(n,ANCHOR_SEL)))return true;return false;};
const isAnchorMut=(m,l,r)=>m&&(m.type==='childList'?((!m.addedNodes?.length&&!m.removedNodes?.length)?!isOwn(m.target,r):hasAnchor(m.addedNodes,r,m.target===l)||hasAnchor(m.removedNodes,r,m.target===l)):m.type==='attributes'&&!isOwn(m.target,r)&&(m.attributeName==='style'?(ga(m.target,DROP_A)===MAIN_HDR||!!qs(m.target,MAIN_SEL)):(m.attributeName===DROP_A||m.attributeName===TID_A||m.attributeName==='data-pinned-section')));
const DRAG_THRESHOLD_PX=5,EDGE_ZONE_PX=40,AUTO_ASSIGN_TTL_MS=60000;
const SUPPORTED_LOCALES = Object.freeze(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']);
const DND_CSS='html[data-ag-cs-style]{& .ag-prism-part-sec-head,& .ag-prism-part-proj-row{touch-action:none}& .ag-pp-drag-src{opacity:.42!important;transition:opacity .12s}& .ag-pp-drop-target{background:var(--ag-prism-accent-soft)!important;box-shadow:inset 0 0 0 1px var(--ag-prism-accent-border);border-radius:var(--ag-cs-r-md,6px)}& .ag-pp-drop-line{position:fixed;left:0;top:0;z-index:10001;height:2px;border-radius:2px;background:var(--ag-prism-accent);box-shadow:0 0 8px var(--ag-prism-accent-border);pointer-events:none;opacity:0;visibility:hidden;will-change:transform}& .ag-pp-drag-ghost{position:fixed;left:0;top:0;z-index:10002;max-width:220px;padding:5px 10px;border-radius:10px;background:var(--ag-prism-bg-popover);border:1px solid var(--ag-prism-border-default);box-shadow:inset 0 1px 0 var(--ag-prism-glass-sheen),var(--ag-prism-shadow-popover);color:var(--ag-prism-text-primary);font:500 12px/1.3 var(--font-sans,system-ui,sans-serif);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;will-change:transform}& .ag-pp-sec-expall,& .ag-pp-sec-addproj{appearance:none;width:20px;height:20px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--muted-foreground,var(--ag-prism-text-muted));display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background-color .12s,color .12s;&:hover{background:var(--sidebar-secondary,var(--ag-prism-bg-hover,rgba(255,255,255,.08)));color:var(--foreground,var(--ag-prism-text-primary))}}& [data-ag-pp-virtual-host="1"]{padding-bottom:var(--ag-pp-shift-y,0px);box-sizing:content-box;overflow-anchor:none}& [data-ag-pp-shift-item="1"]{margin-top:var(--ag-pp-shift-y,0px)!important}& .ag-prism-partitions-root[data-ag-part-anchor="virtual-after-projects"]{position:absolute;left:0;right:0;top:var(--ag-pp-anchor-y,60px);z-index:15}}';
const t=(lang,key,vars)=>{const s=(I18N[I18N[lang]?lang:normalizeLang(lang)]||I18N.en)[key]||I18N.en[key]||key;return vars?s.split('{name}').join(String(vars.name)):s;};
function parseTranslateY(el){const m=String(el?.style?.transform||ga(el,'style')||'').match(/translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/i);return m?Number(m[1]):null;}
function findVirtualCanvas(listEl){for(const ch of listEl?.children||[])if(!isOwn(ch)&&(ga(ch,'data-ag-pp-virtual-host')==='1'||qs(ch,`${MAIN_SEL},[${DROP_A}="pinned"],[${TID_A}="pinned-section-header"]`)))return ch;return null;}
const dropOf=c=>ga(c,DROP_A)||ga(qs(c,`[${DROP_A}]`),DROP_A)||'';
const findVirtualProjectsHdr=cv=>[...(cv?.children||[])].find(c=>c&&(ga(c,DROP_A)===MAIN_HDR||qs(c,MAIN_SEL)))||null;
const isListScrolled=l=>{for(let e=l,i=0;e&&i<5;e=e.parentElement,i++)if(Number(e.scrollTop)>0)return true;return false;};
function isVirtualHostLost(listEl,canvas){const mHdr=findVirtualProjectsHdr(canvas);if(mHdr)return !isListScrolled(listEl)&&parseTranslateY(mHdr)===null;return[...(canvas?.children||[])].some(c=>dropOf(c).startsWith('status-'))||(!isListScrolled(listEl)&&!qs(canvas,`[${TID_A}="project-header"]`));}
const boxHOf=el=>+el.offsetHeight||+el.getBoundingClientRect?.().height||0;
const isHiddenBox=el=>el?.offsetHeight===0&&isFn(el?.getBoundingClientRect)&&!(+el.getBoundingClientRect()?.height>0);
function measureVirtualAnchorY(canvas) {
if (!canvas?.children) return 60;
if (isHiddenBox(canvas)) return canvas._agPpAnchorY || 60;
let projBottom = null, pinnedBottom = null;
for (const ch of canvas.children) {
if (isOwn(ch)) continue;
let drop = ga(ch, DROP_A) || '', ty = null;
if (!drop) { ty = parseTranslateY(ch); if (ty !== null && ty > 1200) continue; drop = ga(qs(ch, `[${DROP_A}]`), DROP_A) || ''; }
if (drop === MAIN_HDR) {
const py = ty ?? parseTranslateY(ch), h = boxHOf(ch);
if ((py === null || h <= 0) && canvas._agPpAnchorY > 0) return canvas._agPpAnchorY;
projBottom = Math.round((py ?? pinnedBottom ?? 37) + (h > 0 ? h : 23));
break;
}
if (drop === 'pinned' || (!drop && qs(ch, `[${TID_A}="pinned-section-header"]`))) {
const h = boxHOf(ch);
if (h > 0) pinnedBottom = Math.round(((ty ?? parseTranslateY(ch)) ?? 0) + h);
}
}
return (canvas._agPpAnchorY = projBottom ?? (canvas._agPpAnchorY || pinnedBottom || 60));
}
const findProjectsHeader = (listEl, doc) => { const s = `[${TID_A}="section-header"][data-section-id="${MAIN_HDR}"]`; return qs(listEl, s) || qs(doc, s) || null; };
function isNativeProjectsCollapsed(listEl, doc) {
const hdr = findProjectsHeader(listEl, doc);
if (!hdr) return false;
if (ga(hdr, 'data-collapsed') === 'true') return true;
const btn = qs(hdr, 'button[aria-expanded]');
return !!(btn && ga(btn, 'aria-expanded') === 'false');
}
const rootHeightCache = new WeakMap();
const saIf = (e, k, v) => { if (ga(e, k) !== v) sa(e, k, v); };
function applyProjectsCollapseState(rootEl, collapsed) {
if (!rootEl) return false;
const c = !!collapsed, nd = c ? 'none' : (rootEl.style?.display === 'none' ? '' : rootEl.style?.display);
if (rootEl.hidden !== c) rootEl.hidden = c;
if (rootEl.style && rootEl.style.display !== nd) rootEl.style.display = nd;
if (c) saIf(rootEl, 'data-ag-projects-collapsed', '1'); else ra(rootEl, 'data-ag-projects-collapsed');
return c;
}
const setVar = (sty, k, v) => { if (sty && (isFn(sty.getPropertyValue) ? sty.getPropertyValue(k) : sty[k]) !== v) sty.setProperty?.(k, v); };
function syncVirtualCanvasShift(canvas, rootEl, anchorY) {
if (!canvas || !rootEl || isHiddenBox(canvas)) return;
const collapsed = ga(rootEl, 'data-ag-projects-collapsed') === '1' || isNativeProjectsCollapsed(canvas.parentElement, rootEl.ownerDocument);
const cachedH = collapsed ? 0 : (rootHeightCache.get(rootEl) || 0), wasHid = rootEl.hidden || rootEl.style?.display === 'none';
const y = Number.isFinite(anchorY) ? anchorY : measureVirtualAnchorY(canvas);
if (wasHid && !collapsed) applyProjectsCollapseState(rootEl, false);
const boxH = collapsed ? 0 : (cachedH > 0 ? cachedH : Math.ceil(boxHOf(rootEl)));
if (!wasHid || collapsed) applyProjectsCollapseState(rootEl, collapsed);
const yPx = y + 'px', shiftPx = (!collapsed && boxH > 0 ? boxH + 4 : 0) + 'px';
setVar(rootEl.style, '--ag-pp-anchor-y', yPx);
if (rootEl.style && rootEl.style.top !== yPx) rootEl.style.top = yPx;
saIf(canvas, 'data-ag-pp-virtual-host', '1');
setVar(canvas.style, '--ag-pp-shift-y', shiftPx);
for (const ch of canvas.children || []) {
if (!ch || ch === rootEl || isOwned(ch)) continue;
const ty = collapsed ? null : parseTranslateY(ch);
const drop = ty !== null && ty >= y - 1 ? dropOf(ch) : null;
const want = drop !== null && drop !== 'pinned' && drop !== MAIN_HDR && !ga(ch, 'data-ag-pp-hidden-more');
if (want) saIf(ch, SHIFT_A, '1'); else ra(ch, SHIFT_A);
}
}
function clearVirtualCanvasShift(canvas) {
if (!canvas) return;
ra(canvas, 'data-ag-pp-virtual-host'); canvas.style?.removeProperty?.('--ag-pp-shift-y');
for (const ch of canvas.children || []) ra(ch, SHIFT_A);
}
// Anchor below Pinned / Projects when explicitly positioned, or peer before-canvas when Projects is sticky (2.40.0).
function resolvePartitionsMountAnchor(listEl) {
if (!listEl?.children) return { parent: listEl, before: listEl?.firstChild || null, anchorKind: 'top-fallback' };
const kids = [...listEl.children];
const activeHost = kids.find((ch) => !isOwn(ch) && ga(ch, 'data-ag-pp-virtual-host') === '1');
if (activeHost && !isVirtualHostLost(listEl, activeHost)) return { parent: activeHost, before: null, anchorKind: VIRT_A, canvas: activeHost, anchorY: measureVirtualAnchorY(activeHost) };
let afterIdx = -1, anchorKind = 'top-fallback';
for (let i = 0; i < kids.length; i++) {
const ch = kids[i];
if (isOwn(ch)) continue;
const tid = ga(ch, TID_A) || '', dropId = ga(ch, DROP_A) || '';
if (dropId === MAIN_HDR || tid === 'projects-section-header') { afterIdx = i; anchorKind = 'after-projects-header'; break; }
if (tid === 'pinned-section-header' || tid === 'pinned-section' || ga(ch, 'data-pinned-section') === 'true' || (qs(ch, `[${TID_A}="pinned-section-header"]`) && !qs(ch, MAIN_SEL))) { afterIdx = i; anchorKind = 'below-pinned'; continue; }
if (anchorKind === 'below-pinned') {
if (ga(ch, 'data-pinned') === 'true' || qs(ch, '[data-pinned="true"]') || tid === 'pinned-conversation-row') { afterIdx = i; continue; }
break;
}
}
if (afterIdx >= 0) return { parent: listEl, before: afterIdx + 1 < kids.length ? kids[afterIdx + 1] : null, anchorKind };
const vCanvas = findVirtualCanvas(listEl), mHdr = vCanvas ? findVirtualProjectsHdr(vCanvas) : null;
if (mHdr && parseTranslateY(mHdr) !== null) return { parent: vCanvas, before: null, anchorKind: VIRT_A, canvas: vCanvas, anchorY: measureVirtualAnchorY(vCanvas) };
return { parent: listEl, before: kids.find((ch) => !isOwn(ch)) || null, anchorKind: 'before-canvas' };
}
function mountPartitionsRoot(listEl, rootEl) {
if (!listEl || !rootEl) return 'none';
const info = resolvePartitionsMountAnchor(listEl), { parent, before, anchorKind } = info;
applyProjectsCollapseState(rootEl, anchorKind === VIRT_A ? isNativeProjectsCollapsed(listEl, rootEl.ownerDocument) : false);
sa(rootEl, ANCHOR_A, anchorKind);
const inPlace = anchorKind === VIRT_A ? rootEl.parentNode === parent : (rootEl.parentNode === parent && rootEl.nextSibling === before);
if (!inPlace) {
if (before && before !== rootEl && before.parentNode === parent && isFn(parent.insertBefore)) parent.insertBefore(rootEl, before);
else if (!before || before !== rootEl) parent.appendChild(rootEl);
}
if (anchorKind === VIRT_A && info.canvas) syncVirtualCanvasShift(info.canvas, rootEl, info.anchorY);
else { clearVirtualCanvasShift(findVirtualCanvas(listEl)); rootEl.style?.removeProperty?.('--ag-pp-anchor-y'); if (rootEl.style) rootEl.style.top = ''; }
return anchorKind;
}
function applyReorderPartition(state,srcId,dstId,before){
const p=state?.partitions;if(!isArr(p))return false;
const from=p.findIndex(x=>x.id===srcId),to0=p.findIndex(x=>x.id===dstId);
if(from<0||to0<0||from===to0)return false;
const[it]=p.splice(from,1),to=p.findIndex(x=>x.id===dstId);
p.splice(before?to:to+1,0,it);return true;}
function applyReorderProject(state,projectOrder,allProjects,normKey,projectId,targetPartId,targetProjectId,before){
const pid=normKey(projectId),tpid=normKey(targetProjectId);
if(!pid||!targetPartId||!state?.partitions?.some?.(p=>p.id===targetPartId))return false;
state.projectToPartition[pid]=targetPartId;
const ord=isArr(projectOrder[targetPartId])?projectOrder[targetPartId].filter(x=>x!==pid):[];
for(const p of allProjects||[]){const id=normKey(p.id);if(id&&id!==pid&&state.projectToPartition[id]===targetPartId&&!ord.includes(id))ord.push(id);}
const ti=tpid?ord.indexOf(tpid):-1;if(ti>=0)ord.splice(before?ti:ti+1,0,pid);else ord.push(pid);
projectOrder[targetPartId]=ord;return true;}
function applyTogglePartitionProjectsAll(state,allProjects,normKey,partId){
const ids=(allProjects||[]).map(p=>normKey(p.id)).filter(id=>id&&state?.projectToPartition?.[id]===partId);
if(!ids.length)return false;
const allOpen=ids.every(id=>!!state.expandedProjects[id]);
for(const id of ids){if(allOpen)delete state.expandedProjects[id];else state.expandedProjects[id]=true;}
return true;}
function sortProjectsByOrder(projectsByPart,projectOrder){
for(const[partId,list]of projectsByPart.entries()){const ord=projectOrder[partId];if(isArr(ord)&&ord.length>1)list.sort((a,b)=>(ord.indexOf(a.id)+1||9999)-(ord.indexOf(b.id)+1||9999));}}
function createPartitionsDndController(opts={}){
const win=opts.win||(typeof window!=='undefined'?window:G);
const doc=opts.doc||win?.document||(typeof document!=='undefined'?document:null);
const getLang=isFn(opts.getLang)?opts.getLang:()=>'en';
const getState=isFn(opts.getState)?opts.getState:()=>({partitions:[],projectToPartition:{},expandedProjects:{}});
const noop=()=>{},onAssign=isFn(opts.onAssign)?opts.onAssign:noop,onReorderPart=isFn(opts.onReorderPart)?opts.onReorderPart:noop;
const onReorderProj=isFn(opts.onReorderProj)?opts.onReorderProj:noop,onTogglePartAll=isFn(opts.onTogglePartAll)?opts.onTogglePartAll:noop;
const onToast=isFn(opts.onToast)?opts.onToast:noop,onCollapseSync=isFn(opts.onCollapseSync)?opts.onCollapseSync:null;
let dead=false,styleEl=null,drag=null,ghostEl=null,lineEl=null,dropHighlightEl=null;
let scrollRaf=0,scrollListEl=null,scrollSpeed=0,moveRaf=0,pendingMove=null,pendingAutoAssign=null;
let vCanvasEl=null,vRootEl=null,vListEl=null,vCanvasMo=null,vRootRo=null,vProjEl=null,vProjMo=null,vShiftRaf=0,vAnchorEl=null,vAnchorMo=null;
const unsubs=[],tr=(k,v)=>t(getLang(),k,v),mkMo=(fn,tg,opts)=>{const M=win?.MutationObserver||G.MutationObserver;if(!isFn(M))return null;const m=new M(fn);sf(()=>m.observe(tg,opts));return m;},raf=fn=>isFn(win?.requestAnimationFrame)?win.requestAnimationFrame(fn):0,caf=id=>id&&sf(()=>win?.cancelAnimationFrame?.(id));
function ensureStyle(){
if(dead||!doc?.createElement)return null;
let st=doc.getElementById?.(STYLE_ID);
if(!st){st=markOwned(doc.createElement('style'));st.id=STYLE_ID;st.textContent=DND_CSS;(doc.head||doc.documentElement||doc.body)?.appendChild?.(st);}
else if(st.textContent!==DND_CSS)st.textContent=DND_CSS;
return(styleEl=st);}
function setDragLock(on){const h=doc?.documentElement;if(h){if(on){sa(h,'data-ag-cs-resizing','1');sa(h,'data-ag-cs-drag-sorting','1');}else{ra(h,'data-ag-cs-resizing');ra(h,'data-ag-cs-drag-sorting');}}sf(()=>getDomBus(win)?.setDragResizing?.(!!on));sf(()=>win?.__agBorealisBusRouter?.setDragResizing?.(!!on));}
const cpRect=r=>{if(!r||!(r.height>0))return null;const l=r.left||0,t=r.top||0,w=r.width||0;return{left:l,top:t,right:r.right??l+w,bottom:r.bottom??t+r.height,width:w,height:r.height};};
function buildDragCache(){const listEl=qs(doc,`[${TID_A}="conversation-list-sidebar"]`),listRect=cpRect(listEl?.getBoundingClientRect?.()),secs=[],projs=[],rootEl=qs(listEl||doc,ROOT_S);let real=false;const add=(list,el,o)=>{const r=cpRect(el.getBoundingClientRect?.());if(r)list.push({...o,el,r});real=true;};for(const s of qsa(rootEl,SEC_S)){const pid=ga(s,PART_A);if(pid)drag?.kind==='partition'&&pid===drag.id?(real=true):add(secs,s,{pid});}if(drag?.kind!=='partition')for(const p of qsa(rootEl,PROJ_SEL)){const id=ga(p,PROJ_A),pid=ga(p.closest?.(SEC_S),PART_A);if(id&&pid)id===drag?.id?(real=true):add(projs,p,{id,pid});}return{listEl,listRect,rootEl,secs,projs,real};}
function stopAutoScroll(){scrollSpeed=0;scrollListEl=null;caf(scrollRaf);scrollRaf=0;}
function stepAutoScroll(){scrollRaf=0;if(dead||!drag?.active||!scrollListEl||!scrollSpeed)return;const pv=Number(scrollListEl.scrollTop)||0;sf(()=>{scrollListEl.scrollTop=pv+scrollSpeed;});if((Number(scrollListEl.scrollTop)||0)!==pv)drag.cache=buildDragCache();scrollRaf=raf(stepAutoScroll);}
function readEdgeAutoScroll(cy){const c=drag?.cache,l=c?.listEl,r=c?.listRect;if(!l||!r||r.height<=0)return null;const sp=cy>=r.top&&cy<r.top+EDGE_ZONE_PX?-1:cy<=r.bottom&&cy>r.bottom-EDGE_ZONE_PX?1:0;return sp?{listEl:l,speed:sp*Math.max(3,Math.round(((sp<0?r.top+EDGE_ZONE_PX-cy:cy-(r.bottom-EDGE_ZONE_PX))/EDGE_ZONE_PX)*10))}:null;}
function applyEdgeAutoScroll(es){if(!es){stopAutoScroll();return;}scrollListEl=es.listEl;scrollSpeed=es.speed;if(!scrollRaf)scrollRaf=raf(stepAutoScroll);}
function cancelMoveRaf(){caf(moveRaf);moveRaf=0;pendingMove=null;}
function clearVisuals(){cancelMoveRaf();stopAutoScroll();if(drag?.locked){if(drag.captureEl&&drag.pointerId!==undefined)sf(()=>drag.captureEl.releasePointerCapture?.(drag.pointerId));setDragLock(false);}cls(drag?.srcEl,'ag-pp-drag-src',0);cls(dropHighlightEl,'ag-pp-drop-target',0);dropHighlightEl=null;rmNode(ghostEl);rmNode(lineEl);ghostEl=lineEl=null;}
function cancelDrag(){clearVisuals();drag=null;}
function hideDropLine(){if(lineEl?.style){lineEl.style.opacity='0';lineEl.style.visibility='hidden';}}
function showDropLine(l,tp,w){if(!doc?.body)return;if(!lineEl){lineEl=markOwned(mkEl(doc,'div','ag-pp-drop-line'));doc.body.appendChild(lineEl);}const s=lineEl.style;if(s){s.left=s.top='0px';s.width=Math.max(40,Math.round(w))+'px';s.transform=`translate3d(${Math.round(l)}px,${Math.round(tp)}px,0)`;s.opacity='1';s.visibility='visible';}}
function setDropHighlight(el){if(dropHighlightEl===el)return;cls(dropHighlightEl,'ag-pp-drop-target',0);dropHighlightEl=el||null;cls(dropHighlightEl,'ag-pp-drop-target',1);}
function hitTestTarget(cx,cy,tn){
if(!drag)return null;const c=drag.cache,inR=r=>cx>=r.left&&cx<=r.right&&cy>=r.top&&cy<=r.bottom,isP=drag.kind==='partition';
const mk=(id,r,el,tid)=>isP?{kind:'partition-order',targetPartId:id,before:cy<r.top+r.height/2,rect:r,el}:{kind:'project-order',targetPartId:id,targetProjectId:tid,before:cy<r.top+r.height/2,rect:r,el};
if(c?.real){
if(isP){const s=c.secs.find(x=>x.pid!==drag.id&&inR(x.r));return s?mk(s.pid,s.r,s.el):null;}
const p=c.projs.find(x=>x.id!==drag.id&&inR(x.r));if(p)return mk(p.pid,p.r,p.el,p.id);
const s=c.secs.find(x=>inR(x.r));if(s)return{kind:'project-into-part',targetPartId:s.pid,el:s.el};
return c.listRect&&inR(c.listRect)&&drag.fromPartId?{kind:'project-remove',targetPartId:null,el:c.listEl}:null;
}
const els=doc?.elementsFromPoint?.(cx,cy);
const ea=(els&&[...els].find(n=>n&&!n.matches?.('[data-testid="pointer-drag-shield"],.ag-pp-drag-ghost,.ag-pp-drop-line')))||doc?.elementFromPoint?.(cx,cy)||tn;
if(!ea)return null;
const sec=ea.closest?.(SEC_S),spid=ga(sec,PART_A);
if(isP)return spid&&spid!==drag.id?mk(spid,sec.getBoundingClientRect?.()||{left:10,top:0,width:220,height:32},sec):null;
const pb=ea.closest?.(PROJ_SEL),tp=ga(pb,PROJ_A),td=ga(pb?.closest?.(SEC_S),PART_A);
if(tp&&td&&tp!==drag.id)return mk(td,pb.getBoundingClientRect?.()||{left:12,top:0,width:210,height:28},pb,tp);
if(spid)return{kind:'project-into-part',targetPartId:spid,el:sec};
const sb=ea.closest?.(`[${TID_A}="conversation-list-sidebar"]`);return sb&&!ea.closest?.(ROOT_S)&&drag.fromPartId?{kind:'project-remove',targetPartId:null,el:sb}:null;}
function resolveDragCandidate(tg){
if(!tg||tg.closest?.('button[data-ag-owned="1"],button[data-ag-prism-theme-pack-owned="1"],.ag-prism-part-sec-actions,.ag-prism-part-proj-actions,.ag-pp-sec-expall,.ag-pp-sec-addproj,input,textarea,[data-testid="conversation-row-sidebar"],.ag-pp-cw'))return null;
const sh=tg.closest?.('.ag-prism-part-sec-head');if(sh){const sec=sh.closest?.(SEC_S),pid=ga(sec,PART_A);if(pid)return{kind:'partition',id:pid,fromPartId:pid,label:qs(sh,'.ag-prism-part-sec-title')?.textContent?.trim()||tr('draggingPart'),srcEl:sec,captureEl:tg};}
const pr=tg.closest?.('.ag-prism-part-proj-row'),pb=pr?.closest?.(`.ag-prism-part-project[${PROJ_A}]`)||(ga(pr,PROJ_A)?pr:null);
if(ga(pb,PROJ_A)){const sec=pb.closest?.(SEC_S),lbl=qs(pb,'.ag-prism-part-proj-name')?.textContent?.trim()||pr.textContent?.trim()?.slice(0,36)||tr('draggingProj');return{kind:'project',id:ga(pb,PROJ_A),fromPartId:ga(sec,PART_A)||null,label:lbl,srcEl:pb,captureEl:tg};}
const dr=tg.closest?.(`[${DROP_A}]`);if(dr&&!dr.closest?.(ROOT_S)){const pid=ga(dr,DROP_A)||'',ph=qs(dr,`[${TID_A}="project-header"]`);if(pid&&pid!==MAIN_HDR&&pid!=='standalone'&&ph)return{kind:'project',id:pid,fromPartId:null,label:ga(ph,'data-project-label')||ph.textContent?.trim()?.slice(0,36)||tr('draggingProj'),srcEl:dr,captureEl:tg};}
return null;}
function onPointerDown(ev){if(dead||!ev||(ev.button!==undefined&&ev.button!==0))return;const c=resolveDragCandidate(ev.target);if(c)drag={...c,startX:Number(ev.clientX)||0,startY:Number(ev.clientY)||0,pointerId:ev.pointerId,active:false,locked:false,drop:null,cache:null};}
function flushPendingMove(){
moveRaf=0;const mv=pendingMove;pendingMove=null;if(dead||!drag||!drag.active||!mv)return;
if(!drag.cache)drag.cache=buildDragCache();
const{cx,cy,target}=mv,edge=readEdgeAutoScroll(cy),hit=hitTestTarget(cx,cy,target);
if(!drag.locked){drag.locked=true;if(drag.pointerId!==undefined)sf(()=>drag.captureEl?.setPointerCapture?.(drag.pointerId));setDragLock(true);}
if(!ghostEl){ensureStyle();cls(drag.srcEl,'ag-pp-drag-src',1);if(doc?.body){ghostEl=markOwned(mkEl(doc,'div','ag-pp-drag-ghost',drag.label));doc.body.appendChild(ghostEl);}}
if(ghostEl?.style){ghostEl.style.left=ghostEl.style.top='0px';ghostEl.style.transform=`translate3d(${Math.round(cx+12)}px,${Math.round(cy)}px,0) translateY(-50%)`;}
applyEdgeAutoScroll(edge);drag.drop=hit;
let hl=null,txt=drag.label,line=0;
if(hit?.kind==='partition-order'||hit?.kind==='project-order'){line=1;showDropLine(hit.rect.left+6,hit.before?hit.rect.top:hit.rect.bottom,Math.max(80,hit.rect.width-12));}
else if(hit?.kind==='project-into-part')hl=hit.el;
else if(hit?.kind==='project-remove')txt+=` · ${tr('dropOut')}`;
if(!line)hideDropLine();setDropHighlight(hl);if(ghostEl)ghostEl.textContent=txt;}
function onPointerMove(ev){if(dead||!drag||!ev)return;const cx=+ev.clientX||0,cy=+ev.clientY||0;if(!drag.active){if(Math.hypot(cx-drag.startX,cy-drag.startY)<=DRAG_THRESHOLD_PX)return;drag.active=true;}ev.preventDefault?.();pendingMove={cx,cy,target:ev.target};isFn(win?.requestAnimationFrame)?(!moveRaf&&(moveRaf=raf(flushPendingMove))):flushPendingMove();}
function onPointerUp(ev){
if(!drag)return;
const mv=(drag.active&&Number.isFinite(ev?.clientX)&&Number.isFinite(ev?.clientY))?{cx:ev.clientX,cy:ev.clientY,target:ev.target||pendingMove?.target}:pendingMove;
if(mv){cancelMoveRaf();pendingMove=mv;flushPendingMove();}
const d=drag,drop=d.drop;clearVisuals();drag=null;if(!d.active||!drop)return;
if(!d.fromPartId&&(drop.kind==='project-into-part'||drop.kind==='project-order')&&qs(doc,'[data-testid="pointer-drag-shield"]')){const Ev=win?.PointerEvent||win?.Event;if(isFn(Ev))sf(()=>win.dispatchEvent(new Ev('pointercancel')));}
if(drop.kind==='partition-order')onReorderPart(d.id,drop.targetPartId,drop.before);
else if(drop.kind==='project-order')onReorderProj(d.id,drop.targetPartId,drop.targetProjectId,drop.before);
else if(drop.kind==='project-into-part'){if(d.fromPartId!==drop.targetPartId)onAssign(d.id,drop.targetPartId);}
else if(drop.kind==='project-remove')onAssign(d.id,null);}
function onKeyDown(ev){if(drag&&ev?.key==='Escape'){ev.preventDefault?.();cancelDrag();}}
function armNewProjectForPartition(partId){pendingAutoAssign=partId?{partId:String(partId),ts:Date.now()}:null;}
function consumeAutoAssign(ids){
if(!pendingAutoAssign||!isArr(ids)||!ids.length)return false;
if(Date.now()-pendingAutoAssign.ts>AUTO_ASSIGN_TTL_MS){pendingAutoAssign=null;return false;}
const tp=pendingAutoAssign.partId,part=getState()?.partitions?.find?.(p=>p.id===tp);pendingAutoAssign=null;
if(!part)return false;onAssign(ids[0],tp);onToast(tr('autoAssigned',{name:part.name}));return true;}
function clrShiftRaf(){caf(vShiftRaf);vShiftRaf=0;}
const reanchor=(l,r)=>{if(!dead&&l?.isConnected!==false&&r?.isConnected!==false){mountPartitionsRoot(l,r);syncAfterRender(l,r);sf(()=>onCollapseSync?.(l,r));}};
function flushVirtualShift(){
vShiftRaf=0;if(dead)return;
if(vCanvasEl){if(vRootEl?.isConnected===false){detachVirtualObservers();return;}if(!isHiddenBox(vCanvasEl)&&vListEl?.isConnected!==false){if(vRootEl.parentNode!==vCanvasEl||isVirtualHostLost(vListEl,vCanvasEl)){reanchor(vListEl,vRootEl);return;}}syncVirtualCanvasShift(vCanvasEl,vRootEl);sf(()=>onCollapseSync?.(vListEl,vRootEl));}
else if(vAnchorMo&&vListEl?.isConnected!==false&&vRootEl?.isConnected!==false&&!isHiddenBox(vListEl)){const info=resolvePartitionsMountAnchor(vListEl);if(info.anchorKind!==ga(vRootEl,ANCHOR_A)||vRootEl.parentNode!==info.parent||vRootEl.nextSibling!==info.before)reanchor(vListEl,vRootEl);}}
function scheduleVirtualShift(){if(!dead)(isFn(win?.requestAnimationFrame)?(!vShiftRaf&&(vShiftRaf=raf(flushVirtualShift))):flushVirtualShift());}
function detachVirtualObservers(){clrShiftRaf();sf(()=>vCanvasMo?.disconnect?.());sf(()=>vRootRo?.disconnect?.());vCanvasMo=null;vRootRo=null;if(vCanvasEl){clearVirtualCanvasShift(vCanvasEl);vCanvasEl=null;}if(vRootEl){rootHeightCache.delete(vRootEl);vRootEl=null;}}
function detachAnchorObserver(){clrShiftRaf();sf(()=>vAnchorMo?.disconnect?.());vAnchorMo=null;vAnchorEl=null;}
function bindAnchorObserver(listEl){
if(!listEl){detachAnchorObserver();return;}if(vAnchorMo&&vAnchorEl===listEl)return;
detachAnchorObserver();vAnchorEl=listEl;
vAnchorMo=mkMo(ms=>{if(!dead&&(!ms?.length||ms.some(m=>isAnchorMut(m,vListEl,vRootEl))))scheduleVirtualShift();},listEl,{childList:true,subtree:true,attributes:true,attributeFilter:['style',DROP_A,TID_A,'data-pinned-section']});}
function detachProjectsHeaderObserver(){if(vProjMo){sf(()=>vProjMo.disconnect());vProjMo=null;}vProjEl=null;}
function bindProjectsHeaderObserver(listEl,rootEl){
const hdr=findProjectsHeader(listEl,doc),collapsed=applyProjectsCollapseState(rootEl,isNativeProjectsCollapsed(listEl,doc));
if(!hdr){detachProjectsHeaderObserver();return collapsed;}
vListEl=listEl;if(vProjEl===hdr&&vProjMo)return collapsed;
detachProjectsHeaderObserver();vProjEl=hdr;
vProjMo=mkMo(()=>{if(dead)return;const r=vRootEl||qs(vListEl,ROOT_S)||qs(doc,ROOT_S);if(!r)return;applyProjectsCollapseState(r,isNativeProjectsCollapsed(vListEl,doc));if(vCanvasEl&&r.isConnected!==false)syncVirtualCanvasShift(vCanvasEl,r);sf(()=>onCollapseSync?.(vListEl,r));},hdr,{attributes:true,subtree:true,attributeFilter:['data-collapsed','aria-expanded']});
return collapsed;}
function bindVirtualObservers(canvas, rootEl) {
if (!canvas || !rootEl) { detachVirtualObservers(); return; }
if (vCanvasEl === canvas && vRootEl === rootEl) { syncVirtualCanvasShift(canvas, rootEl); return; }
detachVirtualObservers(); vCanvasEl = canvas; vRootEl = rootEl; syncVirtualCanvasShift(canvas, rootEl);
const RO = win?.ResizeObserver || G.ResizeObserver;
vCanvasMo = mkMo((muts) => {
if(dead||(isArr(muts)&&muts.length&&!muts.some((m)=>(m.type==='childList'&&(m.target===canvas||hasAnchor(m.addedNodes,vRootEl)||hasAnchor(m.removedNodes,vRootEl)))||(m.type==='attributes'&&(m.target===canvas||(m.target?.parentNode===canvas&&m.target!==vRootEl&&!isOwn(m.target)))))))return;
scheduleVirtualShift();
}, canvas, { childList: true, attributes: true, subtree: true, attributeFilter: ['style', 'data-index'] });
if (isFn(RO)) {
let prevH = rootHeightCache.get(rootEl) || 0;
vRootRo = new RO((entries) => {
if (dead || !vCanvasEl || vRootEl?.isConnected === false) return;
const e = isArr(entries) ? entries[entries.length - 1] : null, bs = e?.borderBoxSize ? (isArr(e.borderBoxSize) ? e.borderBoxSize[0] : e.borderBoxSize) : null, h = Number(bs?.blockSize) || Number(e?.contentRect?.height) || 0;
if (h > 0) rootHeightCache.set(vRootEl, Math.ceil(h));
syncVirtualCanvasShift(vCanvasEl, vRootEl);
if (prevH === 0 && h > 0) scheduleVirtualShift();
prevH = h;
});
sf(() => vRootRo.observe(rootEl));
}
}
const pre=(p,c)=>(p.firstChild&&isFn(p.insertBefore)?p.insertBefore(c,p.firstChild):p.appendChild(c));
let releaseAddAnchor=null;
const relAdd=()=>{releaseAddAnchor?.();releaseAddAnchor=null;};
function triggerNativeAddProjectAt(anchorBtn){
relAdd();
const nat=qs(doc,`[${TID_A}="sidebar-add-project-button"]`);
if(!nat)return;
const R='getBoundingClientRect';
if(anchorBtn&&isFn(anchorBtn[R])&&isFn(nat[R])){
const hadOwn=Object.prototype.hasOwnProperty.call(nat,R),prevOwn=hadOwn?nat[R]:null,origRect=nat[R].bind(nat);
let obs=null,tm=0;
const cleanup=()=>{if(tm){clearTimeout(tm);tm=0;}if(obs){sf(()=>obs.disconnect());obs=null;}sf(()=>{if(hadOwn)nat[R]=prevOwn;else delete nat[R];});if(releaseAddAnchor===cleanup)releaseAddAnchor=null;};
releaseAddAnchor=cleanup;
nat[R]=()=>(anchorBtn.isConnected!==false?anchorBtn[R]():origRect());
obs=mkMo(()=>{if(ga(nat,'aria-expanded')!=='true')cleanup();},nat,{attributes:true,attributeFilter:['aria-expanded']});
tm=setTimeout(()=>{tm=0;if(ga(nat,'aria-expanded')!=='true')cleanup();},450);tm?.unref?.();}
if(isFn(nat.dispatchEvent))for(const[C,ev]of[[win?.PointerEvent,'pointerdown'],[win?.MouseEvent,'mousedown']])if(isFn(C))sf(()=>nat.dispatchEvent(new C(ev,{bubbles:true,cancelable:true,button:0,pointerType:'mouse'})));
nat.click?.();}
function syncAfterRender(listEl,rootEl){
if(dead||!rootEl?.querySelectorAll)return;ensureStyle();
const isV=ga(rootEl,ANCHOR_A)===VIRT_A,vCv=isV?findVirtualCanvas(listEl):null;
vCv?(detachAnchorObserver(),bindVirtualObservers(vCv,rootEl)):(detachVirtualObservers(),bindAnchorObserver(listEl));
vListEl=listEl;vRootEl=rootEl;isV?bindProjectsHeaderObserver(listEl,rootEl):detachProjectsHeaderObserver();
const expMap=getState()?.expandedProjects||{},mkAct=(p,cls,attr,pid,fn,ic)=>{const b=markOwned(mkEl(doc,'button',cls,null,{[attr]:pid},ic?[makeIcon(doc,ic,12)]:null));b.addEventListener('click',e=>{e.preventDefault?.();e.stopPropagation?.();fn();});return pre(p,b);};
for(const sec of qsa(rootEl,SEC_S)){
const partId=ga(sec,PART_A),actions=qs(sec,'.ag-prism-part-sec-actions');if(!partId||!actions)continue;
const addBtn=qs(actions,'.ag-pp-sec-addproj')||mkAct(actions,'ag-pp-sec-addproj','data-ag-pp-addproj',partId,()=>{armNewProjectForPartition(partId);triggerNativeAddProjectAt(addBtn);},['M12 5v14','M5 12h14']),addTip=tr('addProj');
sa(addBtn,'title',addTip);sa(addBtn,'aria-label',addTip);
const rows=[...qsa(sec,PROJ_SEL)];
let btn=qs(actions,'.ag-pp-sec-expall');if(!rows.length){rmNode(btn);continue;}
const allE=rows.every(r=>{const pid=ga(r,PROJ_A);return!pid||expMap[pid];}),tip=tr(allE?'collapseAll':'expandAll');
if(!btn)btn=mkAct(actions,'ag-pp-sec-expall','data-ag-pp-expall',partId,()=>onTogglePartAll(partId));
sa(btn,'title',tip);sa(btn,'aria-label',tip);sa(btn,'data-expanded-all',allE?'1':'0');
while(btn.firstChild)btn.removeChild(btn.firstChild);
btn.appendChild(makeIcon(doc,allE?['M7 10l5-5 5 5','M7 19l5-5 5 5']:['M7 5l5 5 5-5','M7 14l5 5 5-5'],12));}}
const bind=(o,ev,fn,cap)=>{if(isFn(o?.addEventListener)){o.addEventListener(ev,fn,cap);unsubs.push(()=>sf(()=>o.removeEventListener?.(ev,fn,cap)));}};
bind(doc,'pointerdown',onPointerDown,true);bind(win,'pointermove',onPointerMove,false);bind(win,'pointerup',onPointerUp,true);
bind(win,'pointercancel',cancelDrag,false);bind(win,'blur',cancelDrag,false);bind(doc,'keydown',onKeyDown,true);
function destroy(){
if(dead)return;dead=true;relAdd();cancelDrag();pendingAutoAssign=null;detachVirtualObservers();detachProjectsHeaderObserver();detachAnchorObserver();vListEl=vRootEl=null;
while(unsubs.length)sf(unsubs.pop());
for(const n of qsa(doc,'.ag-pp-sec-expall,.ag-pp-sec-addproj'))rmNode(n);
rmNode(doc?.getElementById?.(STYLE_ID)||styleEl);styleEl=null;}
return{syncAfterRender,armNewProjectForPartition,consumeAutoAssign,cancelDrag,destroy,getPendingAutoAssign:()=>(pendingAutoAssign?{...pendingAutoAssign}:null)};}
function attach(w,d,gl,s,gp,nk,cm,as,ts,oc){
const ord=Object.create(null);let ready=false;
const reorderPartition=(a,b,bef)=>{if(applyReorderPartition(s(),a,b,bef))cm(true);};
const reorderProject=(p,dp,tp,bef)=>{if(applyReorderProject(s(),ord,gp(),nk,p,dp,tp,bef))cm(true);};
const togglePartitionProjectsAll=pid=>{if(applyTogglePartitionProjectsAll(s(),gp(),nk,pid))cm(true);};
const ctl=createPartitionsDndController({win:w,doc:d,getLang:gl,getState:s,onAssign:as,onReorderPart:reorderPartition,onReorderProj:reorderProject,onTogglePartAll:togglePartitionProjectsAll,onToast:ts,onCollapseSync:oc});
return{a:added=>{const r=ready&&added.length>0&&ctl.consumeAutoAssign(added);ready=true;return !!r;},s:m=>sortProjectsByOrder(m,ord),c:(l,r)=>applyProjectsCollapseState(r,isNativeProjectsCollapsed(l,d)),m:(l,r)=>{mountPartitionsRoot(l,r);ctl.syncAfterRender(l,r);},e:ctl.destroy,api:{reorderPartition,reorderProject,togglePartitionProjectsAll,armNewProjectForPartition:ctl.armNewProjectForPartition}};}
const api={STYLE_ID,DND_CSS,SUPPORTED_LOCALES,I18N,normalizeLang,t,isNativeProjectsCollapsed,applyProjectsCollapseState,resolvePartitionsMountAnchor,mountPartitionsRoot,applyReorderPartition,applyReorderProject,applyTogglePartitionProjectsAll,sortProjectsByOrder,createPartitionsDndController,attach};
G.__agPrismPartitionsDnd=api;if(typeof window!=='undefined'&&window&&window!==G)window.__agPrismPartitionsDnd=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
