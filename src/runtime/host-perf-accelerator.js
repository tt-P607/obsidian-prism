// Ch26 Antigravity Host Performance Accelerator (runtime-only, off = 0 B)
(function (root, factory) {
const api = factory();
if (root) root.__agPrismHostPerfFactory = api;
if (typeof window !== 'undefined' && window && window !== root) window.__agPrismHostPerfFactory = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
'use strict';

const STYLE_ID='ag-prism-host-perf-css',A_HP='data-ag-cs-host-perf',A_PUB='data-ag-host-perf',A_OFF='data-ag-hp-offscreen';
const A_HIST='data-ag-hp-hist',A_STR='data-ag-hp-streaming',A_SACT='data-ag-cs-stream-active';
const A_BLUR='data-ag-hp-blur',A_HID='data-ag-hp-hidden',A_WBLUR='data-ag-cs-win-blur',A_PMODE='data-ag-cs-perf-mode',A_THM='data-ag-theme-id',A_TCV='data-ag-theme-owns-turn-cv';
const EV_BLUR='ag-prism-host-perf-blur';
const dt=(id)=>`[data-testid="${id}"]`;
const ANIM_CLS='shimmer-text-mask,shimmer-text-track,shimmer-text-content,skeleton-shimmer,animate-spin,animate-pulse,animate-bounce'.split(',');
const ANIM_SELECTOR=`${ANIM_CLS.map((c)=>'.'+c).join(',')},[data-agent-state-dot]`;
const TRACK_SEL=`${ANIM_SELECTOR},[aria-expanded="false"]`;
const EX_ONE='data-ag-cs-row-running,data-ag-sub-running,data-ag-overview-running,data-ag-sp-running,data-ag-cs-streaming-turn,data-ag-hp-active-turn'.split(',');
const EX_RUN=new Set(['status-task-running','status-loading-spinner','input-cancel-button']);
const COMP_T=new Set(['composer-input','chat-input-box','agent-input-box']);
const RUN_SELS=[...EX_ONE.slice(0,4).map((a)=>`[${a}="1"]`),...[...EX_RUN].map(dt)];
const RUN_SEL=RUN_SELS.join(','),ACT_SEL='[data-ag-hp-active-turn="1"],[data-ag-cs-streaming-turn="1"]';
const NOT_RUN=[...RUN_SELS,...ACT_SEL.split(',')].map((s)=>`:not(${s})`).join('');
const TURN_T=new Set('assistant-message,user-message,conversation-turn,planner-response,planner-response-text,agent-response,user-input-step,ask-question-entry-readonly,system-message-row'.split(','));
const TURN_H=[...TURN_T].map(dt).join(','),COMP_SEL=`${[...COMP_T].map(dt).join(',')},.surface-composer-card`;
const BUS_FLT=[...EX_ONE,'data-ag-cs-glide-running','contenteditable','role','data-testid','aria-expanded'];
const STR_ATTRS=new Set([...EX_ONE,'data-testid']);

// Safe containment & animation pause CSS (0 contain:paint, 0 contain:strict, 0 content-visibility:auto)
const CSS_PFX='html[data-ag-cs-host-perf="1"]',PAUSE_RULE='{animation-play-state:paused!important}';
const HIST_SEL=`${CSS_PFX}[data-ag-hp-streaming="1"] [data-testid="conversation-view"] [data-ag-hp-hist="1"]`;
const HOST_PERF_CSS=[
`${CSS_PFX} :is([data-testid="conversation-row-sidebar"],[data-testid="conversation-row-history"]){contain:layout style}`,
`${CSS_PFX} [data-ag-hp-offscreen="1"][aria-expanded="false"]:not([data-testid*="turn"]):not([data-testid*="message"]):not(pre):not(code){contain:layout style}`,
`${CSS_PFX} [data-ag-hp-offscreen="1"]${PAUSE_RULE}`,
`${CSS_PFX}[data-ag-cs-perf-mode="performance"][data-ag-hp-blur="1"] :is(${ANIM_SELECTOR})${NOT_RUN}:not(:is(${RUN_SEL},${ACT_SEL}) *)${PAUSE_RULE}`,
`${CSS_PFX}[${A_HID}="1"] :is(${ANIM_SELECTOR})${PAUSE_RULE}`,
`${HIST_SEL}{pointer-events:auto}`,
`${HIST_SEL}${NOT_RUN} :is(${ANIM_SELECTOR})${NOT_RUN}${PAUSE_RULE}`,
].join('\n');

const isFn=(v)=>typeof v==='function',isEnabledCfg=(c)=>!c||(c.hostPerf!=='off'&&c.hostPerf!==false);
const safe=(fn)=>{try{return fn();}catch{}};
const ga=(n,k)=>(isFn(n?.getAttribute)?n.getAttribute(k):null);
const sa=(n,k,v)=>{if(isFn(n?.setAttribute))safe(()=>n.setAttribute(k,v));};
const ra=(n,k)=>{if(isFn(n?.removeAttribute))safe(()=>n.removeAttribute(k));};
const getTid=(el)=>ga(el,'data-testid')||'';
const syncFlag=(el,a,on)=>on?(ga(el,a)!=='1'&&sa(el,a,'1')):(ga(el,a)!==null&&ra(el,a));
const qsa=(n,s)=>{try{const l=isFn(n?.querySelectorAll)?n.querySelectorAll(s):null;return l?Array.from(l):[];}catch{return[];}};
const qs=(n,s)=>{try{return isFn(n?.querySelector)?n.querySelector(s):null;}catch{return null;}};
const getCls=(el)=>(!el?'':typeof el.className==='string'?el.className:String(ga(el,'class')||''));
const hasCls=(el,c)=>isFn(el?.classList?.contains)?el.classList.contains(c):getCls(el).split(/\s+/).includes(c);
const elKids=(n)=>Array.from(n?.children||[]).filter((c)=>c&&(!c.nodeType||c.nodeType===1));
const isAnimEl=(el)=>Boolean(el&&(!el.nodeType||el.nodeType===1)&&(ga(el,'data-agent-state-dot')!==null||ANIM_CLS.some((c)=>hasCls(el,c))));
const isColTrack=(el)=>{
if(!el||(el.nodeType&&el.nodeType!==1)||ga(el,'aria-expanded')!=='false')return false;
const tag=String(el.tagName||'').toUpperCase(),tid=getTid(el);
return tag!=='PRE'&&tag!=='CODE'&&!tid.includes('turn')&&!tid.includes('message')&&tid!=='conversation-view'&&tid!=='autoscroll-viewport'
&&ga(el,'data-ag-autoscroll')===null&&ga(el,'data-radix-scroll-area-viewport')===null&&!qs(el,'pre,code')&&!qs(el,TURN_H);
};
const isTrackEl=(el)=>isAnimEl(el)||isColTrack(el);
const isCompEl=(el)=>{
if(!el)return false;
const tid=getTid(el);
if(COMP_T.has(tid)||hasCls(el,'surface-composer-card'))return true;
if(TURN_T.has(tid)||tid==='autoscroll-viewport'||tid==='conversation-view')return false;
return Boolean(qs(el,COMP_SEL))&&!qs(el,TURN_H);
};
const hasExOne=(el)=>EX_ONE.some((a)=>ga(el,a)==='1');
const probeTurnMeta=(ch)=>{
const tid=getTid(ch),isT=TURN_T.has(tid),hasTurn=isT||(tid!=='load-older-messages-button'&&Boolean(qs(ch,TURN_H)));
const isComp=COMP_T.has(tid)||hasCls(ch,'surface-composer-card')||(!isT&&tid!=='autoscroll-viewport'&&tid!=='conversation-view'&&!hasTurn&&Boolean(qs(ch,COMP_SEL)));
const empty=!isComp&&!tid&&ga(ch,'data-turn-idx')===null&&!elKids(ch).length&&!String(ch.textContent||'').trim();
const hasAct=ga(ch,'data-ag-cs-streaming-turn')==='1'||ga(ch,'data-ag-hp-active-turn')==='1';
return{tid,isComp,hasTurn,empty,hasAct,hasRun:undefined};
};
const isWrapCand=(el)=>{
if(!el||isCompEl(el))return false;
const tid=getTid(el);
if(TURN_T.has(tid)||ga(el,'data-turn-idx')!==null)return false;
if(tid==='autoscroll-viewport'||ga(el,'data-ag-autoscroll')==='true'||ga(el,'data-radix-scroll-area-viewport')!==null||qsa(el,TURN_H).length>=2)return true;
const kids=elKids(el).filter((c)=>!isCompEl(c));
return kids.length>=2&&kids.filter((c)=>getTid(c)||ga(c,'data-turn-idx')!==null||qs(c,TURN_H)).length>=2;
};
function mkTurns(convView,container,meta,dirty){
const raw=elKids(container),len=raw.length,tailFrom=Math.max(0,len-2),metas=meta?new Array(len):null;
let hasSem=false;
for(let i=0;i<len;i++){
const ch=raw[i];
if(meta){let m=meta.get(ch);if(!m||i>=tailFrom||dirty?.has(ch)){m=probeTurnMeta(ch);meta.set(ch,m);}metas[i]=m;if(m.hasTurn)hasSem=true;}
else if(!hasSem&&(TURN_T.has(getTid(ch))||Boolean(qs(ch,TURN_H))))hasSem=true;
}
const turns=[];
for(let i=0;i<len;i++){
const ch=raw[i];
if(meta){const m=metas[i];if(!m.isComp&&m.tid!=='load-older-messages-button'&&!(hasSem&&m.empty))turns.push(ch);}
else if(!isCompEl(ch)){const tid=getTid(ch);if(tid!=='load-older-messages-button'&&!(hasSem&&!tid&&ga(ch,'data-turn-idx')===null&&!elKids(ch).length&&!String(ch.textContent||'').trim()))turns.push(ch);}
}
const keepFrom=Math.max(0,turns.length-2),activeSet=new Set();
for(let i=0;i<turns.length;i++){
const t=turns[i],m=meta?meta.get(t):null;
if(i>=keepFrom||(m?m.hasAct:(ga(t,'data-ag-cs-streaming-turn')==='1'||ga(t,'data-ag-hp-active-turn')==='1')))activeSet.add(t);
}
return{convView,container,turns,activeSet,rawLen:len};
}
function resolveTurnContainerAndTurns(doc,cachedContainer,opts){
const meta=opts?.meta||null,dirty=opts?.dirty||null;
if(cachedContainer?.isConnected){
let convView=null;
for(let cur=cachedContainer,s=0;cur&&s<10;cur=cur.parentElement,s++){if(cur.isConnected===false){convView=null;break;}if(getTid(cur)==='conversation-view'){convView=cur;break;}}
if(convView)return mkTurns(convView,cachedContainer,meta,dirty);
}
const convView=qs(doc,dt('conversation-view'));
if(!convView)return{convView:null,container:null,turns:[],activeSet:new Set(),rawLen:0};
let container=qs(convView,dt('autoscroll-viewport'));
if(!container||isCompEl(container))container=convView;
for(let d=0;d<4;d++){
const nc=elKids(container).filter((c)=>!isCompEl(c));
if(nc.length===1&&isWrapCand(nc[0])){container=nc[0];continue;}
if(nc.length>1){
const th=nc.filter((c)=>!TURN_T.has(getTid(c))&&qsa(c,TURN_H).length>=2);
if(th.length===1&&nc.filter((c)=>TURN_T.has(getTid(c))||qs(c,TURN_H)).length===1){container=th[0];continue;}
}
break;
}
return mkTurns(convView,container,meta,dirty);
}
const isActTurn=(node,tc)=>{
if(!node||!tc)return false;
if(tc.activeSet)return tc.activeSet.has(node);
const ch=elKids(tc),idx=ch.indexOf(node);
return idx>=0&&idx>=Math.max(0,ch.length-2);
};
const hasRunInd=(turn)=>Boolean(turn&&(hasExOne(turn)||EX_RUN.has(getTid(turn))||qs(turn,`${RUN_SEL},${ACT_SEL}`)));
function isElementExempt(el,doc,cachedTc=null){
if(!el)return true;
const saOn=ga(doc?.documentElement,A_SACT)==='1',tc=saOn?(cachedTc||resolveTurnContainerAndTurns(doc)):null;
for(let cur=el,s=0;cur&&s<64;s++,cur=cur.parentElement||null){
const tid=getTid(cur),tag=String(cur.tagName||'').toUpperCase();
if(hasExOne(cur)||(ga(cur,'data-ag-cs-glide-running')==='1'&&hasCls(cur,'ag-cs-sidebar-glide-pill'))||EX_RUN.has(tid)||COMP_T.has(tid)||hasCls(cur,'surface-composer-card')||tag==='TEXTAREA'||tag==='INPUT'||ga(cur,'contenteditable')==='true'||ga(cur,'role')==='textbox'||(saOn&&tc&&cur.parentElement===tc.container&&isActTurn(cur,tc)))return true;
}
return false;
}
function mountHostPerfAccelerator(opts){
const o=opts&&typeof opts==='object'?opts:{};
const doc=o.doc||(typeof document!=='undefined'?document:null);
const win=o.root||(typeof window!=='undefined'?window:globalThis);
const state={status:'active',motionLevel:String(o.config?.motionLevel||'ultra'),performanceMode:String(o.config?.performanceMode||'balanced'),observedCount:0,offscreenCount:0,histTurnsCount:0,streamingActive:false,winBlurred:false,yieldedToTheme:false};
let io=null,rootMo=null,viewMo=null,observedView=null,domBusUnsub=null,viewRaf=0,viewTmr=0,hasInit=false,lastTC=null,isBlur=false,blurBound=false,lastFlushAt=0;
let obsSet=new WeakSet(),lastInt=new WeakMap(),turnMeta=new WeakMap(),lastStrC=null,lastTLen=-1,lastRawLen=-1,lastHead=null,lastTail=null;
const tracked=new Set(),offSet=new Set(),histSet=new Set(),prevStrSet=new Set(),dirtyTurns=new Set();
const docRoot=()=>doc?.documentElement||null,isAct=()=>state.status==='active',busOf=()=>win?.__agPrismDomBus;
const sT=(fn,ms)=>(win?.setTimeout||setTimeout)(fn,ms),cT=(id)=>(win?.clearTimeout||clearTimeout)(id);
const extCv=()=>{const h=docRoot(),tid=ga(h,A_THM);return Boolean(tid&&tid!=='classic'&&(ga(h,A_TCV)==='1'||qs(doc,'.ag-br-turn-cv')));};
const resetTurnCache=(fresh)=>{if(fresh)turnMeta=new WeakMap();dirtyTurns.clear();prevStrSet.clear();lastStrC=null;lastTLen=lastRawLen=-1;lastHead=lastTail=null;};
const markTurnUp=(n,c)=>{if(!n||!c)return;for(let cur=n,s=0;cur&&s<64;cur=cur.parentElement,s++){if(cur.parentElement===c){dirtyTurns.add(cur);return;}if(cur===c)return;}};
const markRecs=(recs,c)=>{if(c&&Array.isArray(recs))for(const m of recs){if(!m)continue;markTurnUp(m.target,c);for(const nd of m.addedNodes||[])markTurnUp(nd,c);for(const nd of m.removedNodes||[])markTurnUp(nd,c);}};
const hasRunCached=(t)=>{const m=turnMeta.get(t);if(m&&m.hasRun!==undefined&&!dirtyTurns.has(t))return m.hasRun;const r=hasRunInd(t);if(m)m.hasRun=r;return r;};
function syncBlur(){
const r=docRoot();if(!r||!isAct())return;
const hidden=Boolean(doc?.hidden);syncFlag(r,A_HID,hidden);
const blurred=Boolean(hidden||ga(r,A_WBLUR)==='1'||isBlur);
syncFlag(r,A_BLUR,blurred&&(state.performanceMode==='performance'||ga(r,A_PMODE)==='performance'));
if(blurred===state.winBlurred)return;
state.winBlurred=blurred;const fn=blurred?'pause':'resume';
safe(()=>{win?.__agPrismRippleHost?.[fn]?.();win?.__agPrismLivingStage?.[fn]?.();});
safe(()=>doc?.dispatchEvent?.(isFn(win?.CustomEvent)?new win.CustomEvent(EV_BLUR,{detail:{blurred}}):{type:EV_BLUR,detail:{blurred}}));
}
const onWinBlur=()=>{isBlur=true;syncBlur();},onWinFocus=()=>{isBlur=false;syncBlur();};
const bindBlur=(on)=>{const m=on?'addEventListener':'removeEventListener';safe(()=>{win?.[m]?.('blur',onWinBlur);win?.[m]?.('focus',onWinFocus);doc?.[m]?.('visibilitychange',syncBlur);});};
function ensureStyle(){
if(!isFn(doc?.getElementById))return null;
let el=doc.getElementById(STYLE_ID);
if(!el&&isFn(doc.createElement)){el=doc.createElement('style');el.id=STYLE_ID;sa(el,'data-ag-prism-owned','1');el.textContent=HOST_PERF_CSS;(doc.head||doc.documentElement)?.appendChild?.(el);}
else if(el&&el.textContent!==HOST_PERF_CSS)el.textContent=HOST_PERF_CSS;
return el;
}
function untrack(node,obs){if(!node)return;safe(()=>obs?.unobserve?.(node));obsSet.delete(node);lastInt.delete(node);ra(node,A_OFF);offSet.delete(node);tracked.delete(node);}
function reconcileOne(el,tc,em){
if(!el)return;
const isOff=lastInt.get(el)===false;let ex=false;
if(isOff){ex=em?.has(el)?em.get(el):isElementExempt(el,doc,tc);if(em&&!em.has(el))em.set(el,ex);}
const off=isOff&&!ex;syncFlag(el,A_OFF,off);if(off)offSet.add(el);else offSet.delete(el);state.offscreenCount=offSet.size;
}
const reconcileAll=(tc)=>{const em=new WeakMap();for(const n of tracked)reconcileOne(n,tc,em);};
const resolveTc=(c)=>resolveTurnContainerAndTurns(doc,c?.isConnected?c:null,{meta:turnMeta,dirty:dirtyTurns});
function onIntersect(entries){
if(!isAct()||state.yieldedToTheme||!Array.isArray(entries))return;
const tc=resolveTc(lastTC),em=new WeakMap();
for(const e of entries){const t=e?.target;if(!t||!tracked.has(t))continue;lastInt.set(t,Boolean(e.isIntersecting));reconcileOne(t,tc,em);}
}
function ensureIo(){
if(io||!isAct()||state.yieldedToTheme)return io;
const IO=win?.IntersectionObserver||(typeof IntersectionObserver!=='undefined'?IntersectionObserver:null);
if(!isFn(IO))return null;
safe(()=>{const cur=new IO((entries)=>{if(io===cur&&isAct())onIntersect(entries);},{rootMargin:'120px 0px',threshold:0});io=cur;obsSet=new WeakSet();});
return io;
}
const clrAttr=(list,a)=>{for(const n of list)ra(n,a);},discMo=(mo)=>{if(mo)safe(()=>mo.disconnect?.());return null;};
const clrView=()=>{if(viewRaf){safe(()=>win?.cancelAnimationFrame?.(viewRaf));viewRaf=0;}if(viewTmr){safe(()=>cT(viewTmr));viewTmr=0;}};
const pickTC=(tc)=>(tc.turns.length?(tc.container||tc.convView||null):null);
const resyncTurns=()=>{const t=resolveTc(null);syncStream(t);return t;};
const isGuarded=()=>Boolean(busOf()?.isTransitionGuarded?.());
const flushView=()=>{
viewRaf=viewTmr=0;if(!isAct())return;
if(extCv()){yieldScan();return;}
if(isGuarded()){viewTmr=sT(flushView,160);return;}
const now=Date.now();if(state.streamingActive&&lastFlushAt&&now-lastFlushAt<120){viewTmr=sT(flushView,120);return;}
lastFlushAt=now;reconcileAll(resyncTurns());
};
const detachViewMo=()=>{clrView();viewMo=discMo(viewMo);observedView=null;};
const clearHistSet=()=>{clrAttr(histSet,A_HIST);histSet.clear();resetTurnCache(false);};
function clearHistMarks(){detachViewMo();clearHistSet();clrAttr(qsa(doc,`[${A_HIST}]`),A_HIST);ra(docRoot(),A_STR);state.histTurnsCount=0;state.streamingActive=false;}
function detachScan(){io=discMo(io);obsSet=new WeakSet();detachViewMo();if(domBusUnsub){safe(domBusUnsub);domBusUnsub=null;}safe(()=>busOf()?.cancelTask?.('hp:route-scan'));}
function yieldScan(){
state.yieldedToTheme=true;detachScan();
if(tracked.size){clrAttr(tracked,A_OFF);offSet.clear();tracked.clear();lastInt=new WeakMap();}
if(histSet.size||state.streamingActive)clearHistMarks();
resetTurnCache(true);lastTC=null;syncCounts();
}
function syncStream(tcArg=null,forceFull=false){
if(!isAct()||!doc)return null;
if(extCv()){yieldScan();return null;}
const r=docRoot();if(ga(r,A_SACT)!=='1'){clearHistMarks();return null;}
state.streamingActive=true;syncFlag(r,A_STR,true);
const tc=tcArg||resolveTc(lastTC),target=tc.container||tc.convView||null;
attachViewMo(target);
if(!target){clearHistSet();state.histTurnsCount=0;return tc;}
const turns=tc.turns,len=turns.length,keep=Math.max(0,len-2),head=turns[0]||null,tail=turns[len-1]||null;
if(!forceFull&&target===lastStrC&&len===lastTLen&&head===lastHead&&tail===lastTail&&(histSet.size>0||len<=2)){
const liveTail=new Set();
for(let i=keep;i<len;i++){const t=turns[i];liveTail.add(t);if(histSet.delete(t))ra(t,A_HIST);prevStrSet.add(t);}
for(const t of[...prevStrSet,...dirtyTurns]){
if(!t||liveTail.has(t))continue;
if(t.parentElement!==target){histSet.delete(t);prevStrSet.delete(t);continue;}
if(hasRunCached(t)){if(histSet.delete(t))ra(t,A_HIST);prevStrSet.add(t);}
else{prevStrSet.delete(t);histSet.add(t);syncFlag(t,A_HIST,true);}
}
dirtyTurns.clear();state.histTurnsCount=histSet.size;return tc;
}
const next=new Set(),nextStr=new Set();
for(let i=0;i<keep;i++){const t=turns[i];if(t){if(hasRunCached(t))nextStr.add(t);else next.add(t);}}
for(const p of histSet)if(!next.has(p))ra(p,A_HIST);
for(const n of next)syncFlag(n,A_HIST,true);
for(let i=keep;i<len;i++){syncFlag(turns[i],A_HIST,false);nextStr.add(turns[i]);}
histSet.clear();for(const n of next)histSet.add(n);
prevStrSet.clear();for(const n of nextStr)prevStrSet.add(n);
lastStrC=target;lastTLen=len;lastRawLen=tc.rawLen??len;lastHead=head;lastTail=tail;dirtyTurns.clear();state.histTurnsCount=histSet.size;
return tc;
}
const obsEl=(obs,el)=>{if(obs&&!obsSet.has(el))safe(()=>{obs.observe(el);obsSet.add(el);});};
const getMo=()=>win?.MutationObserver||(typeof MutationObserver!=='undefined'?MutationObserver:null);
const syncCounts=()=>{state.observedCount=tracked.size;state.offscreenCount=offSet.size;};
function scanAnims(tArg=null,scoped=false){
if(!isAct()||!doc)return;
if(extCv()){yieldScan();return;}
const obs=ensureIo(),tc=tArg||resolveTc(lastTC);lastTC=pickTC(tc);hasInit=true;
const live=new Set([...qsa(scoped&&tc.convView?tc.convView:doc,ANIM_SELECTOR),...qsa(tc.convView||doc,'[aria-expanded="false"]')].filter(isTrackEl)),em=new WeakMap();
for(const p of[...tracked])if(!live.has(p)||p.isConnected===false)untrack(p,obs);
for(const el of live){tracked.add(el);reconcileOne(el,tc,em);obsEl(obs,el);}
syncCounts();
}
function scanNow(){
if(!isAct())return getStatus();
ensureStyle();const r=docRoot();syncFlag(r,A_HP,true);syncFlag(r,A_PUB,true);syncBlur();
if(extCv()){yieldScan();return getStatus();}
state.yieldedToTheme=false;resetTurnCache(true);scanAnims(syncStream(resolveTc(null),true));return getStatus();
}
function attachViewMo(target){
if(!target||!isAct()||state.yieldedToTheme){detachViewMo();return;}
if(observedView===target&&viewMo)return;
detachViewMo();const MO=getMo();if(!isFn(MO))return;
safe(()=>{
viewMo=new MO((recs)=>{
if(!isAct())return;
markRecs(recs,target);
if(viewRaf||viewTmr)return;
if(isFn(win?.requestAnimationFrame))viewRaf=win.requestAnimationFrame(flushView);else viewTmr=sT(flushView,16);
});
viewMo.observe(target,{childList:true});observedView=target;
});
}
const collectSub=(n,out)=>{if(!n||(n.nodeType&&n.nodeType!==1))return;if(isTrackEl(n))out.add(n);for(const el of qsa(n,TRACK_SEL))if(isTrackEl(el))out.add(el);};
function onBusRecs(recs){
if(!isAct()||!doc)return;
if(extCv()){yieldScan();return;}
if(!hasInit){scanNow();return;}
const b=busOf();
if(isGuarded()){if(isFn(b?.scheduleTask))b.scheduleTask('hp:route-scan',()=>isAct()&&!isGuarded()&&!extCv()&&scanAnims(resolveTc(lastTC),true),{priority:'background',delay:180});return;}
const list=Array.isArray(recs)?recs:[],obs=ensureIo(),toAdd=new Set(),toRem=new Set(),toRec=new Set();
const cachedC=lastTC?.isConnected?lastTC:null;let resync=false,needStream=false;
for(const m of list){
if(!m)continue;
if(m.type==='childList'){
if(cachedC){markTurnUp(m.target,cachedC);for(const nd of m.addedNodes||[])markTurnUp(nd,cachedC);for(const nd of m.removedNodes||[])markTurnUp(nd,cachedC);}
const walk=(nodes,out,chk)=>{for(const nd of nodes||[]){if(chk&&(!nd||nd.isConnected===false))continue;collectSub(nd,out);if(state.streamingActive&&!resync&&hasRunInd(nd)){resync=true;needStream=true;}}};
walk(m.removedNodes,toRem,0);walk(m.addedNodes,toAdd,1);
if(state.streamingActive&&m.target&&m.target===cachedC&&cachedC.children?.length!==lastRawLen)needStream=true;
}else if(m.type==='attributes'&&m.target){
const t=m.target;if(cachedC)markTurnUp(t,cachedC);
if(m.attributeName==='aria-expanded'){
if(isTrackEl(t)){if(!tracked.has(t)&&t.isConnected!==false)toAdd.add(t);else if(tracked.has(t))toRec.add(t);}
else if(tracked.has(t)&&!isAnimEl(t))toRem.add(t);
}else{if(tracked.has(t))toRec.add(t);for(const el of qsa(t,TRACK_SEL))if(isTrackEl(el)){if(tracked.has(el))toRec.add(el);else if(el.isConnected!==false)toAdd.add(el);}}
if(state.streamingActive&&STR_ATTRS.has(m.attributeName)){resync=true;needStream=true;}
}
}
const tc=resolveTc(cachedC),nextC=pickTC(tc);
if(nextC!==lastTC){
lastTC=nextC;if(state.streamingActive||ga(docRoot(),A_SACT)==='1')syncStream(tc,true);
if(isFn(b?.scheduleTask))b.scheduleTask('hp:route-scan',()=>isAct()&&!extCv()&&scanAnims(resolveTc(lastTC),true),{priority:'background'});else scanAnims(tc,true);
return;
}
if((state.streamingActive||ga(docRoot(),A_SACT)==='1')&&(needStream||dirtyTurns.size||!prevStrSet.size||tc.rawLen!==lastRawLen))syncStream(tc);
for(const p of[...tracked])if((p.isConnected===false||toRem.has(p))&&!toAdd.has(p))untrack(p,obs);
const em=new WeakMap();
for(const el of toAdd)if(el.isConnected!==false){tracked.add(el);obsEl(obs,el);toRec.add(el);}
if(resync)for(const n of tracked)toRec.add(n);
for(const el of toRec)if(tracked.has(el))reconcileOne(el,tc,em);
syncCounts();
}
function attachObservers(){
const r=docRoot();if(!isAct()||!r)return;
const MO=getMo();
if(!rootMo&&isFn(MO))safe(()=>{
rootMo=new MO(()=>{
if(!isAct())return;
syncBlur();if(extCv()){yieldScan();return;}
if(state.yieldedToTheme){state.yieldedToTheme=false;attachObservers();scanNow();return;}
if(isGuarded())return;
const tc=resyncTurns();if(pickTC(tc)!==lastTC||!hasInit){scanAnims(tc);return;}reconcileAll(tc);
});
rootMo.observe(r,{attributes:true,attributeFilter:[A_SACT,A_WBLUR,A_PMODE,A_THM,A_TCV]});
});
if(!blurBound){blurBound=true;bindBlur(true);}
if(extCv())return;
const b=busOf();
if(!domBusUnsub&&isFn(b?.subscribe))safe(()=>{
domBusUnsub=b.subscribe('host-perf-accelerator',onBusRecs,{doc,win,priority:'low',throttleMs:60,observeOptions:{childList:true,subtree:true,attributes:true,attributeFilter:BUS_FLT}});
});
}
function detachObservers(){detachScan();rootMo=discMo(rootMo);if(blurBound){blurBound=false;bindBlur(false);}}
function destroy(){
if(state.status==='destroyed')return getStatus();
state.status='destroyed';isBlur=false;state.winBlurred=false;detachObservers();clrAttr(tracked,A_OFF);
offSet.clear();tracked.clear();lastInt=new WeakMap();hasInit=false;lastTC=null;clearHistMarks();resetTurnCache(true);
safe(()=>win?.__agPrismHostMediaReclaim?.destroy?.());clrAttr(qsa(doc,`[${A_OFF}]`),A_OFF);
safe(()=>doc?.getElementById?.(STYLE_ID)?.remove?.());for(const a of[A_STR,A_HP,A_PUB,A_BLUR,A_HID])ra(docRoot(),a);
state.observedCount=state.offscreenCount=state.histTurnsCount=0;state.streamingActive=false;return getStatus();
}
function sync(nextCfg){
const cfg=nextCfg&&typeof nextCfg==='object'?nextCfg:{};
if(!isEnabledCfg(cfg))return destroy();
state.status='active';state.motionLevel=String(cfg.motionLevel||state.motionLevel||'ultra');state.performanceMode=String(cfg.performanceMode||state.performanceMode||'balanced');
if(state.performanceMode!=='performance')ra(docRoot(),A_BLUR);
attachObservers();safe(()=>win?.__agPrismHostMediaReclaim?.sync?.(cfg));return scanNow();
}
const getStatus=()=>({...state});
const getDebugState=()=>({destroyed:state.status==='destroyed',hasIo:Boolean(io),hasRootMo:Boolean(rootMo),hasViewMo:Boolean(viewMo),observedView,hasDomBus:Boolean(domBusUnsub),...state});
if(!isEnabledCfg(o.config))destroy();else sync(o.config||{});
return{sync,destroy,scanNow,getStatus,getDebugState,_onIntersect:onIntersect};
}
return{STYLE_ID,ANIM_SELECTOR,HOST_PERF_CSS,resolveTurnContainerAndTurns,isElementExempt,mountHostPerfAccelerator};
});
