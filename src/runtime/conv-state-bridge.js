// Ch26 Cross-Theme Conversation Special State Bridge (SSOT, zero RPC, zero polling)
(function (root, factory) {
const api = factory();
if (root) root.__agPrismConvStateBridgeFactory = api;
if (typeof window !== 'undefined' && window && window !== root) window.__agPrismConvStateBridgeFactory = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
'use strict';

const GLOBAL_KEY='__agPrismConvStateBridge',STYLE_ID='ag-prism-conv-state-css',CACHE_KEY='ag-prism:conv-state-cache.v1',CACHE_CAP=96;
const EVENT_CHANGE='ag-prism:conv-state-change',ATTR_STATE='data-ag-conv-state',ATTR_WAITING_KIND='data-ag-conv-waiting-kind';
const ATTR_SUPPRESSED='data-ag-cs-conv-suppressed',BADGE_CLASS='ag-cs-conv-state-badge';

const byTestId=(id)=>`[data-testid="${id}"]`;
const SEL_CONV_VIEW=byTestId('conversation-view'),SEL_SIDEBAR_ROW=byTestId('conversation-row-sidebar');
const SEL_SYNC_ROWS=`${SEL_SIDEBAR_ROW}[data-cascade-id],.ag-prism-part-conv-row[data-cascade-id]`;
const SEL_TAKEOVER_CARD=byTestId('interaction-takeover-card');
const SEL_PERMISSION_CARD=`${byTestId('inline-permission-card')},${byTestId('computer-permissions-card')}`;
const SEL_QUESTION_ICON=byTestId('ask-question-header-icon'),SEL_QUESTION_READONLY=byTestId('ask-question-entry-readonly');
const SEL_VIEW_CARDS=`${SEL_TAKEOVER_CARD},${SEL_PERMISSION_CARD},${SEL_QUESTION_ICON}`;
const SEL_NATIVE_ATTENTION=`${byTestId('attention-dot')},${byTestId('attention-count')}`;
const VIEW_IDS=new Set(['conversation-view']),CARD_IDS=new Set(['interaction-takeover-card','inline-permission-card','computer-permissions-card','ask-question-header-icon']);
const WATCH_TESTIDS=new Set([...VIEW_IDS,...CARD_IDS,'conversation-row-sidebar','attention-dot','attention-count','status-unread-dot']);
const WATCH_SELECTOR=`${SEL_CONV_VIEW},${SEL_SIDEBAR_ROW},${SEL_VIEW_CARDS},${SEL_NATIVE_ATTENTION},${byTestId('status-unread-dot')}`;
const ROW_ATTRS=new Set(['data-selected','data-cascade-id','data-status','data-agent-state','aria-label','title','hidden','style','data-ag-br-status-replaced','data-tone']);
const PROBE_COOLDOWN_MS=3000,OPEN_VIEW_TTL_MS=200;

const BRIDGE_CSS=`.${BADGE_CLASS}{--a:#F59E0B;--e:#F28B82;--q:#111827;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;pointer-events:none;font:700 9.5px/1 var(--font-sans,inherit)}[${ATTR_SUPPRESSED}="1"]{display:none!important}html[data-ag-cs-theme="light"] .${BADGE_CLASS},html>body:is(.theme-light,.light-theme,.light) .${BADGE_CLASS}{--a:#D97706;--e:#DC2626;--q:#FFF}.${BADGE_CLASS}[data-state="approval"],.${BADGE_CLASS}[data-state="error"]{width:7px;height:7px;border-radius:999px;background:var(--a);box-shadow:0 0 0 2px color-mix(in srgb,var(--a) 24%,transparent)}.${BADGE_CLASS}[data-state="approval"]{animation:ag-cs-conv-pulse 1.8s ease-in-out infinite}.${BADGE_CLASS}[data-state="takeover"]{width:8px;height:8px;border-radius:999px;border:1.8px solid var(--a);box-shadow:0 0 0 2px color-mix(in srgb,var(--a) 18%,transparent);animation:ag-cs-conv-pulse 1.8s ease-in-out infinite}.${BADGE_CLASS}[data-state="question"]{min-width:14px;height:14px;padding:0 3px;border-radius:999px;color:var(--q);background:var(--a);box-shadow:0 0 0 1.5px color-mix(in srgb,var(--a) 28%,transparent)}.${BADGE_CLASS}[data-state="error"]{--a:var(--e)}@keyframes ag-cs-conv-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.55;transform:scale(.88)}}html[data-ag-cs-motion="off"] .${BADGE_CLASS}{animation:none!important}@media (prefers-reduced-motion:reduce){.${BADGE_CLASS}{animation:none!important}}`;

const safeCall=(fn)=>{try{return fn();}catch{return undefined;}};
const isFn=(v)=>typeof v==='function',isObj=(v)=>Boolean(v&&typeof v==='object'),isArr=Array.isArray;
const toNum=(v)=>(typeof v==='bigint'?Number(v):Number(v)||0);
const getAttr=(n,k)=>(isFn(n?.getAttribute)?n.getAttribute(k):null);
const setAttr=(n,k,v)=>{if(isFn(n?.setAttribute)&&getAttr(n,k)!==v)safeCall(()=>n.setAttribute(k,v));};
const removeAttr=(n,k)=>{if(isFn(n?.removeAttribute)&&getAttr(n,k)!==null)safeCall(()=>n.removeAttribute(k));};
const queryOne=(n,s)=>safeCall(()=>n?.querySelector?.(s))||null;
const queryAll=(n,s)=>{const l=safeCall(()=>n?.querySelectorAll?.(s));return l?Array.from(l):[];};

// Calibrated Antigravity 2.43.1 Protobuf enum maps (CascadeRunStatus=3 CANCELING is NEVER waiting or error)
const RUN_STATUS_MAP={IDLE:1,RUNNING:2,CANCELING:3,CANCELLING:3,BUSY:4};
const STEP_STATUS_MAP={PENDING:1,RUNNING:2,DONE:3,INVALID:4,CLEARED:5,CANCELED:6,CANCELLED:6,ERROR:7,GENERATING:8,WAITING:9,QUEUED:11,INTERRUPTED:12};
const TERM_REASON_MAP={ERROR:1,USER_CANCELED:2,USER_CANCELLED:2,MAX_INVOCATIONS:3,NO_TOOL_CALL:4};
const normalizeEnum=(v,re,m)=>(typeof v==='number'?v:m[String(v||'').trim().toUpperCase().replace(re,'')]||0);
const normRunStatus=(v)=>normalizeEnum(v,/^CASCADE_RUN_STATUS_/,RUN_STATUS_MAP);
const normStepStatus=(v)=>normalizeEnum(v,/^CORTEX_STEP_STATUS_/,STEP_STATUS_MAP);
const normTermReason=(v)=>normalizeEnum(v,/^EXECUTOR_TERMINATION_REASON_/,TERM_REASON_MAP);

const QUESTION_TOOL_RE=/^(?:ask_question|ask_user_question|request_user_input)$/i;
const TAKEOVER_CASE_RE=/^(?:openbrowserurl|executebrowserjavascript|capturebrowserscreenshot|clickbrowserpixel|browseraction|openbrowsersetup|confirmbrowsersetup)$/;
const APPROVAL_CASE_RE=/^(?:permission|filepermission|approvalinteraction|elicitation|mcp|deploy|runcommand|runextensioncode|sendcommandinput|readurlcontent)$/;

const buildResult=(cascadeId,state,waitingKind='',toolName='')=>({
cascadeId,state,waiting:Boolean(waitingKind),waitingKind,
running:state==='running',task:state==='task',error:state==='error',unread:state==='unread',toolName,
});

function classifyInteraction(step){
if(!isObj(step))return{waitingKind:'approval',toolName:''};
const inter=step.requestedInteraction?.interaction||step.interaction||step.requestedInteraction||step;
const rawCase=String(inter?.case||step.interactionCase||step.kind||step.case||'').trim();
const normCase=rawCase.replace(/^requested_?interaction_?/i,'').replace(/_/g,'').toLowerCase();
const toolName=String(step.toolName||step.tool?.name||step.requestedInteraction?.toolName||step.plannerResponse?.toolCalls?.[0]?.name||step.name||'').trim();
const resource=inter?.value?.resource||step.permission?.resource||step.resource||null;
if(normCase==='askquestion'||QUESTION_TOOL_RE.test(toolName))return{waitingKind:'question',toolName:toolName||rawCase};
if(TAKEOVER_CASE_RE.test(normCase))return{waitingKind:'takeover',toolName:toolName||rawCase};
if(normCase==='permission'&&String(resource?.action||'').toLowerCase()==='custom'&&/^computer_confirm:/i.test(String(resource?.target||'')))return{waitingKind:'takeover',toolName:toolName||'computer_confirm'};
if(APPROVAL_CASE_RE.test(normCase))return{waitingKind:'approval',toolName:toolName||rawCase};
if(/takeover|browser_action|open_browser|computer_confirm/i.test(toolName))return{waitingKind:'takeover',toolName};
return{waitingKind:'approval',toolName:toolName||rawCase};
}

function toTimestampKey(val){
if(val==null||val==='')return'';
if(typeof val==='bigint'||(typeof val==='number'&&Number.isFinite(val)))return String(val);
if(typeof val==='string')return val.trim();
if(isObj(val)&&(val.seconds!==undefined||val.nanos!==undefined))return`${toNum(val.seconds)}:${toNum(val.nanos)}`;
return'';
}

function toTimestampMs(val){
if(val==null||val==='')return 0;
if(typeof val==='bigint'||(typeof val==='number'&&Number.isFinite(val))){const num=toNum(val);return num>1e11?num:num*1000;}
if(typeof val==='string'){
if(/^\d+:\d+$/.test(val)){const[sec,nano]=val.split(':');return toNum(sec)*1000+Math.floor(toNum(nano)/1e6);}
const p=Date.parse(val);return Number.isFinite(p)?p:0;
}
if(isObj(val)&&(val.seconds!==undefined||val.nanos!==undefined))return toNum(val.seconds)*1000+Math.floor(toNum(val.nanos)/1e6);
return 0;
}

const hasIdInCollection=(c,id)=>Boolean(c&&id&&(isFn(c.has)?c.has(id):isArr(c)?c.includes(id):isObj(c)&&c[id]));
const unwrapSummary=(raw)=>(raw?.summary&&isObj(raw.summary)?raw.summary:(isObj(raw)?raw:null));
const mkLive=(state,waitingKind='',error=false,toolName='',verifiedClear=false)=>({
state,waiting:Boolean(waitingKind),waitingKind,error,toolName,...(verifiedClear?{verifiedClear:true}:null),
});

function inspectStepList(steps){
if(!isArr(steps)||!steps.length)return null;
let sawActive=false,tailError=null;
for(let i=steps.length-1;i>=0;i--){
const step=steps[i];if(!isObj(step))continue;
const ts=String(step.type||step.step?.case||step.case||'').toUpperCase();
if(step.userInput||ts==='USER_INPUT'||ts==='CORTEX_STEP_TYPE_USER_INPUT'||ts==='USERINPUT')break;
const st=normStepStatus(step.status);
if(st===9){const cls=classifyInteraction(step);return mkLive(cls.waitingKind,cls.waitingKind,false,cls.toolName);}
if(st===2||st===8||st===1||st===11)sawActive=true;
else if(st===7&&!sawActive&&!tailError)tailError=mkLive('error','',true,String(step.toolName||step.name||''));
}
return tailError||mkLive('');
}

const hostBr=(r)=>(r?.__agHostBridge||globalThis.__agHostBridge);
const findFiber=(e,p='__reactFiber$',r)=>{const h=e&&isObj(e)&&hostBr(r);if(h?.getFiber)return h.getFiber(e,p);const k=e&&isObj(e)&&Object.keys(e).find(x=>x.startsWith(p));return k?e[k]:null;};

function pickStepsFromObject(obj){
if(!isObj(obj))return null;
if(isArr(obj.steps)&&obj.steps.length&&isObj(obj.steps[0]))return obj.steps;
if(isArr(obj.trajectory?.steps)&&obj.trajectory.steps.length)return obj.trajectory.steps;
if(isArr(obj.turns)&&obj.turns.length){
const flat=[];for(const turn of obj.turns)if(isArr(turn?.steps))for(const step of turn.steps)flat.push(step);
if(flat.length)return flat;
}
return null;
}

function extractStepsFromViewFiber(viewEl){
const start=findFiber(viewEl);if(!start)return null;
for(let f=start,d=0;f&&d<36;f=f.return,d++){const hit=pickStepsFromObject(f.memoizedProps)||pickStepsFromObject(f.memoizedProps?.value);if(hit)return hit;}
const seen=new Set(),q=[start];
for(let i=0;i<q.length&&i<320;i++){
const f=q[i];if(!isObj(f)||seen.has(f))continue;seen.add(f);
const hit=pickStepsFromObject(f.memoizedProps)||pickStepsFromObject(f.memoizedProps?.value);if(hit)return hit;
for(let hk=f.memoizedState,hi=0;hk&&hi<18;hk=hk.next,hi++){
const ms=hk.memoizedState,hh=pickStepsFromObject(ms)||(isArr(ms)&&ms.length&&isObj(ms[0])&&('status' in ms[0]||'requestedInteraction' in ms[0])?ms:null);
if(hh)return hh;
}
if(f.child)q.push(f.child);if(f!==start&&f.sibling)q.push(f.sibling);
}
return null;
}

function inspectViewDomCards(convView){
if(!convView)return null;
let qHit=false,pHit=false;
for(const n of queryAll(convView,SEL_VIEW_CARDS)){
const tid=getAttr(n,'data-testid');
if(tid==='interaction-takeover-card')return mkLive('takeover','takeover',false,'takeover-card');
if(tid==='inline-permission-card'||tid==='computer-permissions-card')pHit=true;
else if(tid==='ask-question-header-icon'&&!n.closest?.(SEL_QUESTION_READONLY))qHit=true;
}
if(pHit)return mkLive('approval','approval',false,'permission-card');
if(qHit)return mkLive('question','question',false,'ask-question-card');
return null;
}

// Only truly visually hidden or external-theme-replaced nodes are skipped; decorative aria-hidden="true" passes through.
function isNodeHidden(n,stop){for(let c=n;c&&c!==stop&&c.nodeType===1;c=c.parentElement||c.parentNode){const s=c.style;if(c.hidden||c.hasAttribute?.('hidden')||getAttr(c,'data-ag-br-status-replaced')==='1'||(s&&(s.visibility==='hidden'||s.getPropertyValue?.('visibility')==='hidden'||s.display==='none'||s.getPropertyValue?.('display')==='none')))return true;}return false;}

function inspectNativeRowDom(rowEl){
if(!rowEl||getAttr(rowEl,'data-testid')!=='conversation-row-sidebar')return null;
const slot=queryOne(rowEl,'.agy-row-status');if(!slot)return null;
const isOwn=(n)=>Boolean(n?.closest?.('[data-ag-cs-conv-badge="1"]')||n?.closest?.(`.${BADGE_CLASS}`));
const firstVis=(sel)=>queryAll(slot,sel).find((n)=>!isOwn(n)&&!isNodeHidden(n,slot))||null;
if(firstVis(`${byTestId('status-unread-dot')}[data-tone="error"],[data-tone="error"]`))return mkLive('error','',true);
if(firstVis(`${SEL_NATIVE_ATTENTION},${byTestId('status-unread-dot')}[data-tone="amber"]`)){
const q=firstVis('[data-status="question"],[aria-label*="question" i],[title*="question" i],[aria-label*="回复"],[aria-label*="提问"],svg[class*="help" i],svg[data-lucide*="help" i]');
return mkLive(q?'question':'approval',q?'question':'approval');
}
for(const n of queryAll(slot,'[data-status],[data-agent-state],[aria-label],[title],svg')){
if(isOwn(n)||isNodeHidden(n,slot))continue;
const lbl=`${getAttr(n,'aria-label')||''} ${getAttr(n,'title')||''} ${getAttr(n,'data-status')||''} ${getAttr(n,'data-agent-state')||''} ${getAttr(n,'data-lucide')||''}`.toLowerCase();
if(/question|ask|circle-help|help-circle|回复|提问/.test(lbl))return mkLive('question','question');
if(/takeover|browser-confirm|接管/.test(lbl))return mkLive('takeover','takeover');
if(/approval|permission|waiting|lock|shield|terminal|bell|批准|等待/.test(lbl))return mkLive('approval','approval');
}
return null;
}

const isExtTheme=(d)=>{const h=hostBr(d?.defaultView);if(h?.isExternalTheme)return h.isExternalTheme(d);const i=String(getAttr(d?.documentElement,'data-ag-theme-id')||'').trim().toLowerCase();return!!(i&&i!=='classic');};

function isLiveAgentIdle(agentMgr,cid){
if(!cid||!isFn(agentMgr?.peek))return false;
const st=safeCall(()=>agentMgr.peek(cid)?.getState?.())||safeCall(()=>agentMgr.peek(cid));
if(!isObj(st))return false;
const rs=normRunStatus(st.status);
if(rs===2||rs===4||st.hasRunningSubagents||st.hasActiveChildren)return false;
return rs===1||st.fullyIdle===true;
}

function mountConvStateBridge(opts={}){
const root=opts.root||(typeof window!=='undefined'?window:globalThis),doc=opts.doc||root?.document;
if(!root||!doc)return null;
if(isFn(root[GLOBAL_KEY]?.destroy))safeCall(()=>root[GLOBAL_KEY].destroy());

let store=opts.hostStore||null,agentMgr=opts.hostAgentMgr||null,destroyed=false;
let storeUnsub=null,domBusUnsub=null,fallbackMo=null,scanTimer=0,pendingForce=false,lastExt=false;
let lastProbeAt=0,probeCount=0,lastOpenRefreshAt=0,lastOpenViewsKey='',lastOpenViewNodes=[],lastOpenFibers=[];
let fiberWalkCount=0,cachedPoolRefs=null,cachedPoolSteps=null,poolScanCount=0;
let viewsDirty=true,rowsDirty=true,cardsDirty=true,cachedViews=[],cachedRows=[],rowsParent=null,rowsParentLen=-1;
let rowCache=new WeakMap(),cardCache=new WeakMap(),domCache=new WeakMap();
const listeners=new Set(),cache=new Map(),lastSigByCid=new Map(),liveViewByCid=new Map(),clearedWaitByCid=new Map(),sawWaitingCids=new Set(),dirtyRows=new Set();
const hasObs=()=>Boolean(domBusUnsub||fallbackMo);

const putCapped=(col,key,val)=>{if(!key)return;col.delete(key);if(col instanceof Set)col.add(key);else col.set(key,val);while(col.size>CACHE_CAP)col.delete(col.keys().next().value);};

safeCall(()=>{
const saved=JSON.parse(root.sessionStorage?.getItem?.(CACHE_KEY)||'null');if(!isArr(saved))return;
for(const it of saved.slice(-CACHE_CAP)){
if(isObj(it)&&typeof it.cid==='string'&&it.cid&&/^(?:approval|question|takeover|error)$/.test(it.state||'')){
cache.set(it.cid,{state:it.state,waitingKind:it.waitingKind||'',toolName:it.toolName||'',modKey:String(it.modKey||''),userKey:String(it.userKey||''),observedAt:toNum(it.observedAt),obsStatus:toNum(it.obsStatus)});
}
}
});

const syncR=(b)=>Boolean(b&&safeCall(()=>root.sessionStorage?.setItem?.(CACHE_KEY,JSON.stringify([...cache].map(([cid,v])=>({cid,...v})).slice(-CACHE_CAP)))));
const persistCache=()=>syncR(isFn(root.sessionStorage?.setItem));
const writeCache=(cid,e)=>{const p=cache.get(cid);if(p&&p.state===e.state&&p.waitingKind===e.waitingKind&&p.modKey===e.modKey&&p.userKey===e.userKey&&p.obsStatus===e.obsStatus)return;putCapped(cache,cid,e);persistCache();};
const deleteCache=(cid)=>{if(cache.delete(cid))persistCache();};
const markRowDirty=(n)=>{const r=n?.closest?.(SEL_SIDEBAR_ROW);if(r){dirtyRows.add(r);domCache.delete(r);}return Boolean(r);};
const listValid=(ls,p,pLen)=>Boolean(ls.length&&(p?(p.children?.length===pLen&&ls[0]?.parentElement===p&&ls[ls.length-1]?.parentElement===p):ls.every((el)=>el&&el.isConnected!==false)));

function probeHost(){
const hb=hostBr(root);
if(!store&&hb?.getStore)store=hb.getStore(doc)||null;
if(!store||!agentMgr){
const now=Date.now();
if(lastProbeAt===0||now-lastProbeAt>=PROBE_COOLDOWN_MS){
lastProbeAt=now;probeCount+=1;
const rootEl=doc.getElementById?.('root')||doc.body?.firstElementChild;
const rf=findFiber(rootEl,'__reactContainer$',root)||findFiber(rootEl,'__reactFiber$',root),start=rf?.current||rf?.stateNode?.current||rf;
if(start){
const seen=new Set(),q=[start];
for(let i=0;i<q.length&&i<6000;i++){
const f=q[i];if(!isObj(f)||seen.has(f))continue;seen.add(f);
const cv=f.memoizedProps?.value;
if(!store&&isFn(cv?.store?.getState))store=cv.store;
if(!agentMgr&&isFn(cv?.peek))agentMgr=cv;
if(!agentMgr&&isFn(cv?.agentManager?.peek))agentMgr=cv.agentManager;
if(store&&agentMgr)break;
if(f.child)q.push(f.child);if(f.sibling)q.push(f.sibling);
}
if(store&&hb?.setStore)hb.setStore(store,doc);
}
}
}
if(store&&!storeUnsub&&isFn(store.subscribe))storeUnsub=safeCall(()=>store.subscribe(()=>scheduleScan(false)))||null;
}

function readRedux(){
probeHost();
const state=safeCall(()=>store?.getState?.())||{},ts=state.trajectorySummaries||{};
return{state,summaries:ts.summaries||state.cascadeTrajectorySummaries||state.conversation?.summaries||{},indexes:ts.indexes||{},capErrors:state.remoteCapacityErrors?.byConversation||{}};
}

function readViewCascadeId(convView,reduxState){
const attrId=getAttr(convView,'data-cascade-id');if(attrId&&attrId!=='conversation')return attrId;
for(let f=findFiber(convView),d=0;f&&d<36;f=f.return,d++){const p=f.memoizedProps||f.pendingProps,id=p?.cascadeId||p?.conversationId;if(typeof id==='string'&&id.trim())return id.trim();}
const m=String(root.location?.pathname||'').match(/\/c\/([^/?#]+)/);if(m&&m[1])return safeCall(()=>decodeURIComponent(m[1]))||m[1];
const cv=reduxState?.conversation?.convoState;return String(cv?.cascadeId||cv?.conversationId||'').trim();
}

function getReduxStepsIndex(reduxState){
if(!reduxState)return null;
const p0=reduxState.turnsApi?.queries||null,p1=reduxState.runningItemsApi?.queries||null,p2=reduxState.inlineCards?.byConversation||null,p3=reduxState.inlineCards||null;
if(!p0&&!p1&&!p2&&!p3)return null;
if(cachedPoolRefs&&cachedPoolRefs[0]===p0&&cachedPoolRefs[1]===p1&&cachedPoolRefs[2]===p2&&cachedPoolRefs[3]===p3)return cachedPoolSteps;
cachedPoolRefs=[p0,p1,p2,p3];poolScanCount+=1;
const idx=new Map();
for(const pool of cachedPoolRefs){
if(!isObj(pool))continue;
for(const[key,val]of Object.entries(pool)){
const data=val?.data||val;
const picked=pickStepsFromObject(data)||(isArr(data?.items)&&data.items.length&&isObj(data.items[0])&&('status' in data.items[0]||'requestedInteraction' in data.items[0])?data.items:null)||(isArr(data)&&data.length&&isObj(data[0])&&('status' in data[0]||'requestedInteraction' in data[0])?data:null);
if(!picked)continue;
const did=data?.cascadeId||data?.conversationId||val?.originalArgs?.cascadeId||val?.originalArgs?.conversationId||(typeof val?.originalArgs==='string'?val.originalArgs:'');
if(did&&!idx.has(did))idx.set(did,picked);if(!idx.has(key))idx.set(key,picked);
const cm=key.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
if(cm&&!idx.has(cm[0]))idx.set(cm[0],picked);
}
}
cachedPoolSteps=idx;return idx;
}

function readReduxSteps(reduxState,cid){
if(!reduxState||!cid)return null;
const idx=getReduxStepsIndex(reduxState);if(!idx||!idx.size)return null;
if(idx.has(cid))return idx.get(cid);
for(const[k,s]of idx)if(k.includes(cid))return s;
return null;
}

function getViews(){
if(hasObs()&&!viewsDirty&&listValid(cachedViews,null,-1))return cachedViews;
cachedViews=queryAll(doc,SEL_CONV_VIEW);viewsDirty=false;return cachedViews;
}

function refreshOpenViews(rx,force=false){
const views=getViews(),now=Date.now(),viewPairs=[],fibers=[];let viewsKey='';
for(const convView of views){
const cid=readViewCascadeId(convView,rx.state);if(!cid)continue;
viewPairs.push([convView,cid]);fibers.push(findFiber(convView));
viewsKey+=`${cid}:${normRunStatus(unwrapSummary(rx.summaries[cid])?.status)}|`;
}
if(!force&&viewsKey===lastOpenViewsKey&&views.length===lastOpenViewNodes.length&&views.every((v,i)=>v===lastOpenViewNodes[i]&&fibers[i]===lastOpenFibers[i])&&now-lastOpenRefreshAt<OPEN_VIEW_TTL_MS)return;
lastOpenViewsKey=viewsKey;lastOpenViewNodes=views;lastOpenFibers=fibers;lastOpenRefreshAt=now;
liveViewByCid.clear();
for(const[convView,cid]of viewPairs){
fiberWalkCount+=1;
const summary=unwrapSummary(rx.summaries[cid]);
const steps=extractStepsFromViewFiber(convView)||readReduxSteps(rx.state,cid);
const sr=steps?inspectStepList(steps):null;
let cr;if(hasObs()&&!cardsDirty&&cardCache.has(convView))cr=cardCache.get(convView);else{cr=inspectViewDomCards(convView);cardCache.set(convView,cr);}
const prev=cache.get(cid);
const vc=Boolean(sr!==null||(!cr&&!sr?.waiting&&Boolean(queryOne(convView,'[data-step-index],[data-testid="user-message"],[data-testid="planner-response-text"]')))||(prev&&/-card$/.test(prev.toolName||'')&&!cr));
const live=sr?.waiting?sr:cr?.waiting?cr:(sr?.error||rx.capErrors?.[cid])?(sr?.error?sr:mkLive('error','',true)):mkLive('','',false,'',vc);
const modKey=toTimestampKey(summary?.lastModifiedTime||summary?.updatedAt),userKey=toTimestampKey(summary?.lastUserInputTime);
liveViewByCid.set(cid,live);
if(live.waiting||live.error){
if(live.waiting){clearedWaitByCid.delete(cid);putCapped(sawWaitingCids,cid);}
writeCache(cid,{state:live.state,waitingKind:live.waitingKind||'',toolName:live.toolName||'',modKey,userKey,observedAt:now,obsStatus:normRunStatus(summary?.status)});
}else if(live.verifiedClear){
const hadW=Boolean(prev?.waitingKind||sawWaitingCids.has(cid));deleteCache(cid);sawWaitingCids.delete(cid);
if(hadW&&!readSummaryWait(summary,cid,rx.indexes))putCapped(clearedWaitByCid,cid,`${modKey}|${userKey}`);
}
}
cardsDirty=false;
}

function readSummaryWait(summary,cid,indexes){
if(isArr(summary?.waitingSteps)&&summary.waitingSteps.length){
let best=null;
for(const ws of summary.waitingSteps){const cls=classifyInteraction(ws);if(cls.waitingKind==='takeover')return cls;if(cls.waitingKind==='question'||!best)best=cls;}
return best;
}
if(((typeof summary?.waitingSteps==='number'||typeof summary?.waitingSteps==='bigint')?toNum(summary.waitingSteps)>0:false)||hasIdInCollection(indexes?.hasWaitingSteps,cid)||toNum(summary?.openCardCount)>0)return{waitingKind:'approval',toolName:''};
return null;
}

function bubbleSubagents(cid,summaries,indexes){
const byParent=indexes?.byParent;if(!isObj(byParent)&&!isFn(byParent?.get))return{waitingKind:'',hasRunning:false};
const visited=new Set([cid]),q=[cid];let waitingKind='',hasRunning=false;
for(let i=0;i<q.length&&i<64;i++){
const ch=isFn(byParent.get)?byParent.get(q[i]):byParent[q[i]];if(!ch)continue;
const list=isFn(ch.forEach)?Array.from(ch):isArr(ch)?ch:[];
for(const id of list){
if(!id||visited.has(id))continue;visited.add(id);q.push(id);
const cs=unwrapSummary(summaries[id]);if(!cs||cs.killed)continue;
const cw=readSummaryWait(cs,id,indexes)||(cache.get(id)?.waitingKind?{waitingKind:cache.get(id).waitingKind}:null);
if(cw&&(!waitingKind||cw.waitingKind==='takeover'||(cw.waitingKind==='question'&&waitingKind==='approval')))waitingKind=cw.waitingKind;
const cr=normRunStatus(cs.status);if(cr===2||cr===4||cs.notFullyIdle)hasRunning=true;
}
}
return{waitingKind,hasRunning};
}

const getActiveCid=(rx,rows)=>liveViewByCid.keys().next().value
||safeCall(()=>{const m=String(root.location?.pathname||'').match(/\/c\/([^/?#]+)/);return m?.[1]?decodeURIComponent(m[1]):'';})
||String(getAttr(rows?rows.find((r)=>getAttr(r,'data-selected')==='true'):queryOne(doc,`${SEL_SIDEBAR_ROW}[data-selected="true"]`),'data-cascade-id')||rx.state?.conversation?.convoState?.cascadeId||'').trim();

const rowDom=(rowEl,useCache)=>{
if(!useCache||!rowEl)return inspectNativeRowDom(rowEl);
if(domCache.has(rowEl))return domCache.get(rowEl);
const d=inspectNativeRowDom(rowEl);domCache.set(rowEl,d);return d;
};
const rowFlags=(s,cid,rx,ext,isAct)=>{
const an=s?.annotations;
return (s?.notFullyIdle?1:0)|(s?.killed?2:0)|(s?.hasRunningSubagents?4:0)|(s?.hasActiveChildren?8:0)|(s?.hasError?16:0)|(s?.hasUnread?32:0)|(an?.archived?64:0)|(an?.markedAsUnread?128:0)|(rx.capErrors?.[cid]?256:0)|(ext?512:0)|(isAct?1024:0)|(hasIdInCollection(rx.indexes?.hasWaitingSteps,cid)?2048:0)|(hasIdInCollection(rx.indexes?.serverUnread,cid)?4096:0);
};
const subSigOf=(cid,rx)=>{
const bp=rx.indexes?.byParent,ch=bp?(isFn(bp.get)?bp.get(cid):bp[cid]):null;if(!ch)return'';
const ls=isFn(ch.forEach)?Array.from(ch):isArr(ch)?ch:[];let k='';
for(const sid of ls){const cs=unwrapSummary(rx.summaries[sid]);k+=`${sid}:${cs?normRunStatus(cs.status):0}:${cs?.killed?1:0}:${isArr(cs?.waitingSteps)?cs.waitingSteps.length:toNum(cs?.waitingSteps)}:${cache.get(sid)?.waitingKind||''},`;}
return k;
};
const getRowSnap=(cid,rawCid,rx,ext,activeCid)=>{
const s=unwrapSummary(rx.summaries[cid]),ws=s?.waitingSteps,wl=isArr(ws)?ws.length:toNum(ws);
let wk='';if(isArr(ws)&&wl)for(let i=0;i<wl;i++)wk+=String(ws[i]?.requestedInteraction?.interaction?.case||ws[i]?.toolName||ws[i]?.case||'');
const lv=liveViewByCid.get(cid),cc=cache.get(cid),an=s?.annotations;
const m=s?.lastModifiedTime||s?.updatedAt,ms=isObj(m)?m.seconds:undefined,mn=isObj(m)?m.nanos:undefined;
return{cid,rawCid,s,st:s?.status,mod:m,ms,mn,usr:s?.lastUserInputTime,vw:an?.lastUserViewTime,ws,wl,wk,oc:s?.openCardCount,bg:s?.backgroundTaskCount,tm:s?.latestExecutorTerminationReason,fl:rowFlags(s,cid,rx,ext,cid===activeCid),ls:lv?lv.state:'',lv:Boolean(lv?.verifiedClear),cs:cc?cc.state:'',co:cc?cc.obsStatus:0,cf:clearedWaitByCid.get(cid),ps:poolScanCount,sk:rx.indexes?.byParent?subSigOf(cid,rx):''};
};
const sameRowSnap=(p,cid,rawCid,rx,ext,activeCid)=>{
const s=unwrapSummary(rx.summaries[cid]),ws=s?.waitingSteps,wl=isArr(ws)?ws.length:toNum(ws);
const m=s?.lastModifiedTime||s?.updatedAt,ms=isObj(m)?m.seconds:undefined,mn=isObj(m)?m.nanos:undefined;
if(p.rawCid!==rawCid||p.cid!==cid||p.s!==s||p.st!==s?.status||p.mod!==m||p.ms!==ms||p.mn!==mn||p.usr!==s?.lastUserInputTime||p.vw!==s?.annotations?.lastUserViewTime||p.ws!==ws||p.wl!==wl||p.oc!==s?.openCardCount||p.bg!==s?.backgroundTaskCount||p.tm!==s?.latestExecutorTerminationReason||p.ps!==poolScanCount||p.cf!==clearedWaitByCid.get(cid))return false;
if(p.fl!==rowFlags(s,cid,rx,ext,cid===activeCid))return false;
const lv=liveViewByCid.get(cid),cc=cache.get(cid);
if((lv?lv.state:'')!==p.ls||Boolean(lv?.verifiedClear)!==p.lv||(cc?cc.state:'')!==p.cs||(cc?cc.obsStatus:0)!==p.co)return false;
if(wl&&isArr(ws)){let wk='';for(let i=0;i<wl;i++)wk+=String(ws[i]?.requestedInteraction?.interaction?.case||ws[i]?.toolName||ws[i]?.case||'');if(wk!==p.wk)return false;}
if(rx.indexes?.byParent&&subSigOf(cid,rx)!==p.sk)return false;
return true;
};

function resolve(cid,summaryOpt,rowOpt,reduxOpt,activeCidOpt,useDomCache=false){
const id=String(cid||'').trim();if(!id)return buildResult('','idle');
const rx=reduxOpt||readRedux();if(!reduxOpt)refreshOpenViews(rx,false);
const summary=unwrapSummary(summaryOpt!==undefined?summaryOpt:rx.summaries[id]);
const modKey=toTimestampKey(summary?.lastModifiedTime||summary?.updatedAt),userKey=toTimestampKey(summary?.lastUserInputTime);
const viewMs=toTimestampMs(summary?.annotations?.lastUserViewTime),runStatus=normRunStatus(summary?.status);
const live=liveViewByCid.get(id)||null,fp=`${modKey}|${userKey}`;

let cached=cache.get(id)||null;
if(cached){
const archivedOrKilled=Boolean(summary?.annotations?.archived||summary?.killed);
const statusSettled=Boolean(cached.obsStatus===2&&runStatus===1&&!live?.waiting);
const viewedAfter=Boolean(viewMs>0&&cached.observedAt>0&&viewMs>cached.observedAt+1500&&!live?.waiting);
const userAdv=Boolean(userKey&&((cached.userKey&&userKey!==cached.userKey)||(!cached.userKey&&cached.observedAt>0&&toTimestampMs(userKey)>cached.observedAt+1000)));
const modAdv=Boolean(modKey&&!live?.waiting&&!live?.error&&((cached.modKey&&modKey!==cached.modKey)||(!cached.modKey&&cached.observedAt>0&&toTimestampMs(modKey)>cached.observedAt+1500)));
if(archivedOrKilled||statusSettled||viewedAfter||userAdv||modAdv||Boolean(live?.verifiedClear)){deleteCache(id);cached=null;}
}

if(live?.waiting){clearedWaitByCid.delete(id);putCapped(sawWaitingCids,id);return buildResult(id,live.waitingKind,live.waitingKind,live.toolName);}
if(!live){
const rs=readReduxSteps(rx.state,id),rr=rs?inspectStepList(rs):null;
if(rr?.waiting){clearedWaitByCid.delete(id);putCapped(sawWaitingCids,id);writeCache(id,{state:rr.waitingKind,waitingKind:rr.waitingKind,toolName:rr.toolName||'',modKey,userKey,observedAt:Date.now(),obsStatus:runStatus});return buildResult(id,rr.waitingKind,rr.waitingKind,rr.toolName);}
}
if(cached?.waitingKind){putCapped(sawWaitingCids,id);return buildResult(id,cached.waitingKind,cached.waitingKind,cached.toolName);}

const sub=bubbleSubagents(id,rx.summaries,rx.indexes),sumWait=readSummaryWait(summary,id,rx.indexes);
if(sumWait||sub.waitingKind){clearedWaitByCid.delete(id);putCapped(sawWaitingCids,id);const kind=sumWait?sumWait.waitingKind:sub.waitingKind;return buildResult(id,kind,kind,sumWait?.toolName||'');}

const cfp=clearedWaitByCid.get(id);if(cfp!==undefined&&cfp!==fp)clearedWaitByCid.delete(id);
const shield=Boolean(live?.verifiedClear||(clearedWaitByCid.has(id)&&clearedWaitByCid.get(id)===fp));
const rowEl=rowOpt||queryOne(doc,`${SEL_SIDEBAR_ROW}[data-cascade-id="${id.replace(/["\\]/g,'\\$&')}"]`);
const domSig=rowDom(rowEl,useDomCache);
if(domSig?.waiting&&!shield){putCapped(sawWaitingCids,id);return buildResult(id,domSig.waitingKind,domSig.waitingKind);}
if(live?.error||cached?.state==='error'||normTermReason(summary?.latestExecutorTerminationReason)===1||summary?.hasError||rx.capErrors?.[id]||domSig?.error)return buildResult(id,'error','',live?.toolName||cached?.toolName||'');

const subRun=Boolean(summary?.hasRunningSubagents||sub.hasRunning);
const isTask=Boolean(!summary?.killed&&(runStatus===1||runStatus===0)&&!subRun&&!summary?.hasActiveChildren&&(summary?.notFullyIdle||toNum(summary?.backgroundTaskCount)>0));
let isRun=Boolean(!summary?.killed&&(runStatus===2||runStatus===4||subRun||summary?.hasActiveChildren||(summary?.notFullyIdle&&!isTask)));
if(isRun&&!subRun&&!summary?.hasActiveChildren&&isLiveAgentIdle(agentMgr,id))isRun=false;
if(isRun)return buildResult(id,'running');
if(isTask)return buildResult(id,'task');

const activeCid=activeCidOpt!==undefined?activeCidOpt:getActiveCid(rx);
const modMs=toTimestampMs(summary?.lastModifiedTime||summary?.updatedAt);
if(id!==activeCid&&(summary?.annotations?.markedAsUnread||summary?.hasUnread||hasIdInCollection(rx.indexes?.serverUnread,id)||(modMs>0&&viewMs>0&&modMs>viewMs)))return buildResult(id,'unread');
return buildResult(id,'idle');
}

function ensureStyle(enable){
const existing=doc.getElementById?.(STYLE_ID);
if(!enable){existing?.remove?.();return;}
if(existing)return;
const el=doc.createElement('style');el.id=STYLE_ID;setAttr(el,'data-ag-owned','1');el.textContent=BRIDGE_CSS;
(doc.head||doc.documentElement)?.appendChild?.(el);
}
function clearRowBadge(scope){for(const b of queryAll(scope,'[data-ag-cs-conv-badge="1"]'))b.remove?.();for(const s of queryAll(scope,`[${ATTR_SUPPRESSED}="1"]`))removeAttr(s,ATTR_SUPPRESSED);}
const clearAllBadges=()=>{ensureStyle(false);clearRowBadge(doc);};

function syncClassicRow(rowEl,result,prev){
if(getAttr(rowEl,'data-testid')!=='conversation-row-sidebar')return false;
const mayHave=prev?prev.hasBadge:true;
if(!result.waiting&&!result.error){if(mayHave)clearRowBadge(rowEl);return false;}
const slot=queryOne(rowEl,'.agy-row-status');
if(!slot||queryAll(rowEl,SEL_NATIVE_ATTENTION).some((n)=>!isNodeHidden(n,rowEl))){if(mayHave)clearRowBadge(rowEl);return false;}
for(const ch of Array.from(slot.children||[]))if(!ch.classList?.contains?.(BADGE_CLASS))setAttr(ch,ATTR_SUPPRESSED,'1');
let badge=queryOne(slot,'[data-ag-cs-conv-badge="1"]');
if(!badge){badge=doc.createElement('span');badge.className=BADGE_CLASS;setAttr(badge,'data-ag-cs-conv-badge','1');setAttr(badge,'data-ag-owned','1');setAttr(badge,'aria-hidden','true');slot.appendChild(badge);}
setAttr(badge,'data-state',result.state);
const text=result.state==='question'?'?':'';if(badge.textContent!==text)badge.textContent=text;
return true;
}

function emitChange(result){
const sig=`${result.state}|${result.waitingKind||''}`;if(lastSigByCid.get(result.cascadeId)===sig)return;
lastSigByCid.set(result.cascadeId,sig);
const detail={cascadeId:result.cascadeId,state:result.state,waitingKind:result.waitingKind||''};
for(const fn of listeners)safeCall(()=>fn(detail));
safeCall(()=>{const CE=root.CustomEvent||globalThis.CustomEvent;if(isFn(CE)&&isFn(root.dispatchEvent))root.dispatchEvent(new CE(EVENT_CHANGE,{detail}));});
}

function getSyncRows(){
if(hasObs()&&!rowsDirty&&listValid(cachedRows,rowsParent,rowsParentLen))return cachedRows;
cachedRows=queryAll(doc,SEL_SYNC_ROWS);rowsDirty=false;
rowsParent=cachedRows.length&&cachedRows[0]?.parentElement&&cachedRows.every((r)=>r.parentElement===cachedRows[0].parentElement)?cachedRows[0].parentElement:null;
rowsParentLen=rowsParent?.children?.length??-1;
return cachedRows;
}

function doScan(forceViews=false){
if(destroyed)return;
const rx=readRedux();getReduxStepsIndex(rx.state);refreshOpenViews(rx,forceViews);
const extTheme=isExtTheme(doc);
if(extTheme){if(!lastExt){clearAllBadges();rowCache=new WeakMap();domCache=new WeakMap();}else ensureStyle(false);}else ensureStyle(true);
lastExt=extTheme;

const rows=getSyncRows(),activeCid=getActiveCid(rx,rows),seenCids=new Set(),obsOn=hasObs();
for(let i=0;i<rows.length;i++){
const rowEl=rows[i];
try{
const rawCid=getAttr(rowEl,'data-cascade-id'),prev=rowCache.get(rowEl);
const cid=prev&&prev.rawCid===rawCid?prev.cid:String(rawCid||'').trim();if(!cid)continue;
seenCids.add(cid);
const isDirty=dirtyRows.has(rowEl);
if(!isDirty&&prev&&sameRowSnap(prev,cid,rawCid,rx,extTheme,activeCid)&&getAttr(rowEl,ATTR_STATE)===prev.state&&(getAttr(rowEl,ATTR_WAITING_KIND)||'')===prev.wait)continue;
const isNative=getAttr(rowEl,'data-testid')==='conversation-row-sidebar';
const res=resolve(cid,undefined,isNative?rowEl:null,rx,activeCid,obsOn&&!isDirty);
const wait=res.waiting&&res.waitingKind?res.waitingKind:'';
setAttr(rowEl,ATTR_STATE,res.state);if(wait)setAttr(rowEl,ATTR_WAITING_KIND,wait);else removeAttr(rowEl,ATTR_WAITING_KIND);
const hasBadge=!extTheme?syncClassicRow(rowEl,res,prev):false;
const snap=getRowSnap(cid,rawCid,rx,extTheme,activeCid);snap.state=res.state;snap.wait=wait;snap.hasBadge=hasBadge;
rowCache.set(rowEl,snap);emitChange(res);
}catch{}
}
dirtyRows.clear();
for(const cid of liveViewByCid.keys())if(!seenCids.has(cid)){try{emitChange(resolve(cid,undefined,null,rx,activeCid));}catch{}}
}

const scanNow=(force=true)=>doScan(force!==false);
const scheduleScan=(force=false)=>{if(force)pendingForce=true;if(!destroyed&&!scanTimer)scanTimer=root.setTimeout(()=>{scanTimer=0;const f=pendingForce;pendingForce=false;doScan(f);},64);};
const onPopState=()=>scheduleScan(true);
safeCall(()=>root.addEventListener?.('popstate',onPopState));

const dN=(n)=>n?.nodeType===1,mV=(t)=>{if(VIEW_IDS.has(t))return 1;if(CARD_IDS.has(t))return 2;return 0;};
const domBus=root.__agPrismDomBus||globalThis.__agPrismDomBus;
if(domBus&&isFn(domBus.subscribe)){
let forceViewNext=false;
domBusUnsub=safeCall(()=>domBus.subscribe('conv-state-bridge',()=>{const f=forceViewNext;forceViewNext=false;scheduleScan(f);},{
attributes:true,attributeFilter:['data-ag-theme-id',...ROW_ATTRS],
filter:(rec)=>{
if(rec.type==='attributes')return rec.attributeName==='data-ag-theme-id'||(ROW_ATTRS.has(rec.attributeName)&&markRowDirty(rec.target));
if(rec.type!=='childList')return false;
let hit=markRowDirty(rec.target);
for(const n of[...(rec.addedNodes||[]),...(rec.removedNodes||[])]){
if(!dN(n))continue;
const tid=getAttr(n,'data-testid'),mk=mV(tid);
if(mk){viewsDirty||=mk===1;cardsDirty=forceViewNext=hit=true;continue;}
if(tid==='conversation-row-sidebar'||n.classList?.contains?.('ag-prism-part-conv-row')){rowsDirty=hit=true;dirtyRows.add(n);continue;}
if(WATCH_TESTIDS.has(tid)||markRowDirty(n)){markRowDirty(n);hit=true;continue;}
const fd=queryOne(n,WATCH_SELECTOR);
if(fd){const ft=getAttr(fd,'data-testid'),fm=mV(ft);if(fm){viewsDirty||=fm===1;cardsDirty=forceViewNext=true;}else if(ft==='conversation-row-sidebar'||fd.classList?.contains?.('ag-prism-part-conv-row'))rowsDirty=true;else markRowDirty(fd);hit=true;}
}
return hit;
},
}))||null;
}else if(isFn(root.MutationObserver)&&doc.documentElement){
fallbackMo=new root.MutationObserver((recs)=>{
let hit=false,fv=false;
for(const rec of recs){
if(rec.type==='attributes'&&rec.attributeName==='data-ag-theme-id'){hit=true;continue;}
if(rec.type==='childList'&&(rec.addedNodes?.length||rec.removedNodes?.length)){
hit=true;markRowDirty(rec.target);
for(const n of[...(rec.addedNodes||[]),...(rec.removedNodes?.length?rec.removedNodes:[])]){
if(!dN(n))continue;
const td=getAttr(n,'data-testid'),mk=mV(td);
if(mk){viewsDirty||=mk===1;cardsDirty=fv=true;}
else if(td==='conversation-row-sidebar'||n.classList?.contains?.('ag-prism-part-conv-row')){rowsDirty=true;dirtyRows.add(n);}
else if(queryOne(n,SEL_CONV_VIEW)){viewsDirty=cardsDirty=fv=true;}
else if(queryOne(n,SEL_SYNC_ROWS))rowsDirty=true;
else markRowDirty(n);
}
}
}
if(hit)scheduleScan(fv);
});
safeCall(()=>fallbackMo.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-ag-theme-id']}));
}

function destroy(){
if(destroyed)return;destroyed=true;
if(scanTimer){safeCall(()=>root.clearTimeout(scanTimer));scanTimer=0;}
safeCall(()=>root.removeEventListener?.('popstate',onPopState));
if(storeUnsub){safeCall(storeUnsub);storeUnsub=null;}
if(domBusUnsub){safeCall(domBusUnsub);domBusUnsub=null;}
if(fallbackMo){safeCall(()=>fallbackMo.disconnect());fallbackMo=null;}
listeners.clear();clearedWaitByCid.clear();sawWaitingCids.clear();dirtyRows.clear();
cachedViews=[];cachedRows=[];rowsParent=null;rowsParentLen=-1;rowCache=new WeakMap();cardCache=new WeakMap();domCache=new WeakMap();
clearAllBadges();
for(const rowEl of queryAll(doc,`[${ATTR_STATE}],[${ATTR_WAITING_KIND}]`)){removeAttr(rowEl,ATTR_STATE);removeAttr(rowEl,ATTR_WAITING_KIND);}
if(root[GLOBAL_KEY]===inst)safeCall(()=>{delete root[GLOBAL_KEY];});
if(globalThis[GLOBAL_KEY]===inst)safeCall(()=>{delete globalThis[GLOBAL_KEY];});
}

const inst={
__v:1,
resolve:(cid,summaryOpt,rowOpt)=>resolve(cid,summaryOpt,rowOpt),
get:(cid)=>(String(cid||'').trim()?resolve(String(cid).trim()):null),
scanNow,
subscribe:(fn)=>{if(!isFn(fn))return()=>{};listeners.add(fn);return()=>{listeners.delete(fn);};},
destroy,
getDebugState:()=>({destroyed,cacheSize:cache.size,extTheme:isExtTheme(doc),probeCount,fiberWalkCount,poolScanCount}),
};

root[GLOBAL_KEY]=inst;
if(globalThis&&globalThis!==root)safeCall(()=>{globalThis[GLOBAL_KEY]=inst;});
lastExt=isExtTheme(doc);doScan(true);
return inst;
}

return{GLOBAL_KEY,STYLE_ID,EVENT_CHANGE,EV_CHANGE:EVENT_CHANGE,classifyInteraction,normRunStatus,normStepStatus,normTermReason,inspectStepList,mountConvStateBridge};
});
