// Obsidian Prism -- Ch31 Sidebar Conversation Drag-to-Reorder (vendor/conv-reorder/conv-reorder-client.js)
// Dual-mode lossless reorder (0 React DOM moves): Flow CSS order + AGY 2.42.0 virtual canvas translateY remapping.
// Pure DOM APIs only, pure ASCII CSS, zero parent-selector hazards, 100% --ag-prism-*/host tokens, 5 cross-theme DOM markers.
(function (root) {
'use strict';
const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
if (!G) return;
const S_ID='ag-prism-conv-reorder-css',STORAGE_KEY='ag_prism_conv_order_v1';
const DRAG_PX=5,EDGE_PX=36,CLICK_MS=180,MAX_GROUPS=64,MAX_IDS_PER_GROUP=120,MAX_TOTAL_IDS=600,STALE_TTL_MS=30*24*60*60*1000;
const SB_SEL='[data-testid="conversation-list-sidebar"]',CID_A='data-cascade-id',CID_S=`[${CID_A}]`,TID_A='data-testid',PIN_A='data-pinned',DROP_A='data-sidebar-section-drop-id',SID_A='data-sidebar-section-id',PID_A='data-project-id',GRP_A='data-conv-group',OWN_A='data-ag-owned',TP_A='data-ag-prism-theme-pack-owned';
const REO_A='data-ag-conv-reordered',FC_A='data-ag-conv-flow-container',OM_A='data-ag-conv-order-managed',DRG_A='data-ag-conv-dragging',DT_A='data-ag-conv-drop-target',DB_A='data-ag-conv-drop-before',DA_A='data-ag-conv-drop-after';
const NO_TR=`translate:no,data-no-translate:true,data-ag-localization-skip:true,data-agy-no-translate:true,data-antigravity-zh-skip:1,data-ag-no-i18n:1,data-agi18n-ignore:true,${OWN_A}:1,${TP_A}:1`.split(',').map(s=>s.split(':'));
const HDR_S=`[${TID_A}="pinned-section-header"],[${TID_A}="project-header"],[${TID_A}="section-header"]`;
const ALN_S='.ag-prism-partitions-root,.ag-prism-sidebar-studio,.ag-prism-sidebar-rail';
const SUB_S='button,input,textarea,select,[role="menu"],[role="menuitem"],[data-testid*="delete"],[data-testid*="more"],[data-testid*="pin"],[data-testid*="stop"]';
const TY_RE=/translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/i,isFn=v=>typeof v==='function',isArr=Array.isArray,num=v=>+v||0;
const REORDER_CSS=`[${FC_A}="1"]{display:flex;flex-direction:column}[${DRG_A}="1"],.ag-conv-dragging{opacity:.42!important;transition:opacity .12s}[${DT_A}="1"]{box-shadow:inset 0 0 0 1px var(--ag-prism-border-subtle,rgba(148,163,184,.22));border-radius:var(--ag-cs-r-md,8px)}[${DB_A}="1"]{box-shadow:inset 0 2px 0 var(--ag-prism-text-secondary,var(--foreground,#9ca3af))}[${DA_A}="1"]{box-shadow:inset 0 -2px 0 var(--ag-prism-text-secondary,var(--foreground,#9ca3af))}.ag-conv-drop-line{position:fixed;left:0;top:0;z-index:10003;height:2px;border-radius:2px;background:var(--ag-prism-text-secondary,var(--foreground,#9ca3af));pointer-events:none;opacity:0;visibility:hidden;will-change:transform}.ag-conv-drag-ghost{position:fixed;left:0;top:0;z-index:10004;max-width:240px;padding:5px 10px;border-radius:8px;background:var(--ag-prism-bg-popover,var(--popover,rgba(24,24,27,.92)));border:1px solid var(--ag-prism-border-default,var(--border,rgba(255,255,255,.14)));box-shadow:0 8px 22px -10px rgba(0,0,0,.45);color:var(--ag-prism-text-primary,var(--foreground,#f4f4f5));font:500 12px/1.35 var(--font-sans,system-ui,sans-serif);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;will-change:transform}.ag-conv-sr-live{position:fixed;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;pointer-events:none}@media (prefers-reduced-motion:reduce){[${DRG_A}="1"],.ag-conv-dragging{transition:none!important}}`;
const ga=(e,k)=>e&&isFn(e.getAttribute)?e.getAttribute(k):null;
const sa=(e,k,v)=>{if(e&&isFn(e.setAttribute)&&ga(e,k)!==String(v))e.setAttribute(k,String(v));};
const ra=(e,k)=>{if(e&&isFn(e.removeAttribute)&&e.hasAttribute?.(k))e.removeAttribute(k);};
const sf=f=>{try{return f();}catch{}};
const mkOwn=e=>{if(e&&isFn(e.setAttribute))for(const[k,v]of NO_TR)e.setAttribute(k,v);return e;};
const nk=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ').slice(0,96);
const py=r=>{const m=String(r||'').match(TY_RE);return m?+m[1]:null;};
const parseTranslateY=e=>py(e?.style?.transform||ga(e,'style'));
const fGet=(e,w)=>{const h=w?.__agHostBridge||G.__agHostBridge;return h?.getFiber?h.getFiber(e):e&&typeof e==='object'?e[Object.keys(e).find(x=>x.startsWith('__reactFiber$'))]||null:null;};
const rfY=e=>{const f=fGet(e);if(!f)return null;const m=py(f.memoizedProps?.style?.transform);return m!==null?m:py(f.pendingProps?.style?.transform);};
const findVirt=(cv,w)=>{for(let n=cv,u=0;u<3&&n;u++,n=n.parentElement)for(let f=fGet(n,w),d=0;d<10&&f;d++,f=f.return)for(let h=f.memoizedState,i=0;i<48&&h;i++,h=h.next){const r=h.memoizedState,c=r&&r.current||r;if(isArr(c?.measurementsCache)&&c.measurementsCache.length)return c;}return null;};
const replaceTranslateY=(r,y)=>{const s=`translateY(${Math.round(num(y)*100)/100}px)`,c=String(r||'').trim();return !c?s:TY_RE.test(c)?c.replace(TY_RE,s):`${c} ${s}`;};
const fa=(es,ks)=>{for(const e of es)if(e)for(const k of ks){const v=ga(e,k);if(v)return v;}return'';};
const mkSeen=(ids,src,t)=>{const o={};for(const id of ids)o[id]=num(src?.[id])||t;return o;};
const place=(e,x,y,ex='')=>{const s=e?.style;if(s){s.left=s.top='0px';s.transform=`translate3d(${Math.round(x)}px,${Math.round(y)}px,0)${ex}`;}};
const rm=e=>{if(e)sf(()=>e.remove?.());return null;};
const rect=e=>e?.getBoundingClientRect?.();
function computeOrderedList(it,ids){
if(!isArr(it)||it.length<2)return isArr(it)?[...it]:[];
if(!isArr(ids)||!ids.length)return[...it];
const rk=new Map();ids.forEach((v,i)=>{const id=String(v||'').trim();if(id&&!rk.has(id))rk.set(id,i);});
const kn=it.filter(x=>rk.has(x.cid)).sort((a,b)=>rk.get(a.cid)-rk.get(b.cid));
if(kn.length<2)return[...it];
let ki=0;return it.map(x=>rk.has(x.cid)?kn[ki++]:x);}
const isAln=e=>!e||ga(e,OWN_A)==='1'||ga(e,TP_A)==='1'||!!(e.classList&&['ag-prism-partitions-root','ag-prism-sidebar-studio','ag-conv-drag-ghost','ag-conv-drop-line'].some(x=>e.classList.contains(x))||e.closest?.(ALN_S));
const isHdr=e=>!!e&&(['pinned-section-header','project-header','section-header'].includes(ga(e,TID_A))||['main-section-header','pinned'].includes(ga(e,DROP_A))||!!e.querySelector?.(HDR_S));
function findVC(l){if(!l?.children)return null;const ks=[...l.children];let dy=0;for(const k of ks)if(!isAln(k)&&parseTranslateY(k)!==null&&++dy>1)return l;for(const ch of ks){if(isAln(ch)||!ch.children)continue;let ty=0;for(const g of ch.children)if(!isAln(g)&&parseTranslateY(g)!==null&&(++ty>1||g.querySelector?.(CID_S)||ga(g,CID_A)))return ch;}return null;}
const rTitle=(e,c)=>{const s=c||e;return String(ga(s,'aria-label')||ga(s,'title')||s?.textContent||'').replace(/\s+/g,' ').trim().slice(0,48)||String(ga(c,CID_A)||'').slice(0,12);};
const isEd=e=>!!e&&(['INPUT','TEXTAREA','SELECT'].includes(String(e.tagName||'').toUpperCase())||e.isContentEditable||ga(e,'contenteditable')==='true'||!!e.closest?.('input,textarea,select,[contenteditable="true"],[role="textbox"]'));
function mountConvReorder(opts={}){
const win=opts.window||opts.root||(typeof window!=='undefined'?window:G);
const doc=opts.document||opts.doc||win?.document||(typeof document!=='undefined'?document:null);
const now=isFn(opts.now)?opts.now:()=>Date.now(),ls=opts.storage||sf(()=>win?.localStorage)||null;
const vm=new WeakMap(),mf=new Set(),mvS=new Set(),unsubs=[],ents=Object.entries,q=s=>doc?.querySelector?.(s);
let dead=false,on=true,busy=false,st={v:1,groups:{}},sEl=null,lvEl=null,dr=null,ghEl=null,lnEl=null,dRow=null,dTgt=null;
let scRaf=0,scEl=null,scSpd=0,mvRaf=0,pMv=null,apRaf=0,supT=0,mo=null,obsL=null,lastG=[];
const caf=id=>{if(id)sf(()=>win?.cancelAnimationFrame?.(id));return 0;};
const rAF=f=>isFn(win?.requestAnimationFrame)?win.requestAnimationFrame(f):(f(),0);
const mk=(t,c)=>{const e=mkOwn(doc.createElement(t));if(c)e.className=c;return e;};
const clEl=(e,f)=>e?.closest?.(f);
function cap(s){const es=ents(s.groups||{}).filter(([,g])=>isArr(g?.ids)&&g.ids.length>1).sort((a,b)=>num(b[1].updatedAt)-num(a[1].updatedAt)),nx={};let tot=0;for(let i=0;i<es.length&&i<MAX_GROUPS;i++){const[k,g]=es[i],r=MAX_TOTAL_IDS-tot;if(r<2)break;const ids=g.ids.slice(0,Math.min(MAX_IDS_PER_GROUP,r)),u=num(g.updatedAt)||now();nx[k]={ids,seen:mkSeen(ids,g.seen,u),updatedAt:u};tot+=ids.length;}return{v:1,groups:nx};}
function rdLs(){const em={v:1,groups:{}},raw=isFn(ls?.getItem)?sf(()=>ls.getItem(STORAGE_KEY)):null,p=typeof raw==='string'?sf(()=>JSON.parse(raw)):null;if(!p?.groups||typeof p.groups!=='object')return em;const gs={},tn=now();for(const[k,e]of ents(p.groups)){if(!k||!isArr(e?.ids))continue;const ids=[],seen={},rs=e.seen&&typeof e.seen==='object'?e.seen:{},u=num(e.updatedAt)||tn;for(const r of e.ids){const id=String(r||'').trim();if(!id||seen[id])continue;const ts=num(rs[id])||u;if(tn-ts>STALE_TTL_MS)continue;ids.push(id);seen[id]=ts;if(ids.length>=MAX_IDS_PER_GROUP)break;}if(ids.length>1)gs[k]={ids,seen,updatedAt:u};}return cap({v:1,groups:gs});}
const svLs=()=>{st=cap(st);if(isFn(ls?.setItem))sf(()=>ls.setItem(STORAGE_KEY,JSON.stringify(st)));};
function ensureS(){if(dead||!doc?.createElement)return;let e=isFn(doc.getElementById)?doc.getElementById(S_ID):q(`#${S_ID}`);if(!e){e=mk('style');e.id=S_ID;e.textContent=REORDER_CSS;(doc.head||doc.documentElement||doc.body)?.appendChild?.(e);}else if(e.textContent!==REORDER_CSS)e.textContent=REORDER_CSS;sEl=e;}
function ann(m){if(dead||!doc?.body||!m)return;if(!lvEl||lvEl.isConnected===false){lvEl=mk('div','ag-conv-sr-live');sa(lvEl,'role','status');sa(lvEl,'aria-live','polite');doc.body.appendChild(lvEl);}lvEl.textContent=String(m);}
function vHdrK(e){
const d=ga(e,DROP_A)||ga(e.querySelector?.(`[${DROP_A}]`),DROP_A)||'';
if(d==='pinned'||ga(e,TID_A)==='pinned-section-header'||e.querySelector?.(`[${TID_A}="pinned-section-header"]`))return'pinned';
const p=ga(e,TID_A)==='project-header'||e.matches?.(`[${TID_A}="project-header"]`)?e:e.querySelector?.(`[${TID_A}="project-header"]`);
if(p)return`proj:${d||fa([p,e],[SID_A,PID_A])||nk(p.textContent)||'project'}`;
const s=ga(e,TID_A)==='section-header'||e.matches?.(`[${TID_A}="section-header"]`)?e:e.querySelector?.(`[${TID_A}="section-header"]`);
return s||d==='main-section-header'?`sec:${ga(s,'data-section-id')||d||'main'}`:d?`grp:${d}`:'';}
function colV(cv){
const es=[],ks=[...(cv?.children||[])],mc=findVirt(cv,win)?.measurementsCache||null;
for(let i=0;i<ks.length;i++){
const ch=ks[i];if(isAln(ch))continue;
const cy=parseTranslateY(ch),fy=rfY(ch),ri=ga(ch,'data-index'),di=ri!==null&&ri!==''?+ri:NaN;
const ky=mc&&Number.isInteger(di)&&di>=0&&di<mc.length&&Number.isFinite(mc[di]?.start)?+mc[di].start:null;
const ay=fy!==null?fy:ky;if(ay===null&&cy===null)continue;
const pv=vm.get(ch);let ny=ay!==null?ay:cy;
if(ay===null&&pv&&pv.ay!==null&&Math.abs(cy-pv.ay)<.01)ny=pv.ny;
if(!pv||Math.abs(pv.ny-ny)>=.01||(ay===null&&(pv.ay===null||Math.abs(cy-pv.ay)>=.01)))
vm.set(ch,{ny,ay:pv&&ay!==null&&pv.ay!==null&&Math.abs(cy-pv.ay)<.01?pv.ay:null,ot:pv?.ot??String(ch.style?.transform||'')});
const ce=ga(ch,CID_A)?ch:ch.querySelector?.(CID_S),cid=String(ga(ce,CID_A)||'').trim(),h=!cid||isHdr(ch);
es.push({i,el:ch,ny,cid:h?'':cid,ce:h?null:ce,hk:h?vHdrK(ch):''});}
es.sort((a,b)=>(a.ny-b.ny)||(a.i-b.i));
const gs=[],bm=new Map();let ah='default';
for(const e of es){
if(e.hk){ah=e.hk;continue;}if(!e.cid)continue;
const pin=ga(e.el,PIN_A)==='true'||ga(e.ce,PIN_A)==='true'||ga(e.el,TID_A)==='pinned-conversation-row';
const ex=fa([e.el,e.ce],[SID_A,PID_A,GRP_A]),gk=pin?'pinned':ex?`proj:${ex}`:ah;
let g=bm.get(gk);if(!g){g={m:'v',gk,ce:cv,he:null,items:[]};bm.set(gk,g);gs.push(g);}
g.items.push({el:e.el,cid:e.cid,ce:e.ce,ny:e.ny,t:rTitle(e.el,e.ce)});}
return gs;}
function fGrpK(p,it,ce,fi){
if(ga(it,PIN_A)==='true'||ga(ce,PIN_A)==='true'||ga(p,'data-pinned-section')==='true')return'pinned';
const s=clEl(p,`[${DROP_A}],[${SID_A}],[${PID_A}],[data-section-id],[data-pinned-section="true"],[${GRP_A}]`);
if(s){if(ga(s,'data-pinned-section')==='true')return'pinned';const d=fa([s],[DROP_A,SID_A,PID_A,'data-section-id',GRP_A]);if(d)return`flow:${d}`;}
const t=ga(p,TID_A);return t?`flow:${t}`:`flow:g${fi}`;}
function colF(l,sk){
const ns=[...(l?.querySelectorAll?.(CID_S)||[])],cc=new Map(),bp=new Map();let sq=0;
for(const n of ns)for(let x=n.parentElement,c;x&&x!==l&&(c=cc.get(x)||0)<2;x=x.parentElement)cc.set(x,c+1);
for(const ce of ns){
if(isAln(ce)||sk?.contains?.(ce))continue;const cid=String(ga(ce,CID_A)||'').trim();if(!cid)continue;
let w=ce,p;while((p=w.parentElement)&&p!==l&&!(cc.get(p)>1||isAln(p)||isHdr(p)))w=p;
if(!(p=w.parentElement)||(w===ce&&isHdr(w)))continue;
let e=bp.get(p);if(!e){const cm=new Map(),ks=p.children||[];for(let i=0;i<ks.length;i++)if(!cm.has(ks[i]))cm.set(ks[i],i);bp.set(p,e=[new Map(),cm]);}
const ni=e[1].get(w)??-1;if(ni<0)continue;
const gk=fGrpK(p,w,ce,++sq);let g=e[0].get(gk);if(!g)e[0].set(gk,g=[{m:'f',gk,ce:p,he:p,items:[]},new Set()]);
if(!g[1].has(cid)){g[1].add(cid);g[0].items.push({el:w,cid,ce,ni,t:rTitle(w,ce)});}}
const out=[];for(const[pm]of bp.values())for(const[g]of pm.values()){g.items.sort((a,b)=>a.ni-b.ni);out.push(g);}return out;}
function colAll(){const l=q(SB_SEL);if(!l)return[];const vc=findVC(l);return[...(vc?colV(vc):[]),...colF(l,vc)];}
function apGrp(g){
const e=st.groups[g.gk],tn=now();let dirty=false;
if(isArr(e?.ids)){
const ls=new Set(g.items.map(x=>x.cid));for(const id of ls)if(e.seen?.[id]!==undefined)e.seen[id]=tn;
const nx=e.ids.filter(id=>ls.has(id)||(g.m!=='f'&&tn-(num(e.seen?.[id])||num(e.updatedAt)||tn)<=STALE_TTL_MS)||(dirty=true,false));
if(dirty){if(nx.length<2)delete st.groups[g.gk];else{e.ids=nx;e.seen=mkSeen(nx,e.seen,tn);}}}
const ord=computeOrderedList(g.items,st.groups[g.gk]?.ids||null),chg=ord.some((it,i)=>it.cid!==g.items[i].cid);
if(g.m==='v'){
const n=g.items.length,ys=g.items.map(x=>x.ny),rh=new Map();let ah=n>0;
for(const it of g.items){const r=rect(it.el),h=r?.height>0?r.height:num(it.el.offsetHeight);if(h>0)rh.set(it.cid,h);else ah=false;}
for(let i=1;i<n;i++)if(ys[i]<=ys[i-1]+.5)ys[i]=ys[i-1]+(rh.get(g.items[i-1].cid)||32);
let ctg=ah&&n>1,gs=0,gc=0;
if(ctg)for(let i=0;i<n-1;i++){const d=ys[i+1]-ys[i]-rh.get(g.items[i].cid);if(d<-1.5||d>16){ctg=false;break;}gs+=Math.max(0,d);gc++;}
const gap=gc?gs/gc:0;let ay=n?ys[0]:0;
for(let i=0;i<ord.length;i++){
const it=ord[i],ty=ctg?ay:ys[i];if(ctg)ay+=(rh.get(it.cid)||0)+gap;
const rc=vm.get(it.el)||{ny:it.ny,ay:null,ot:String(it.el.style?.transform||'')};
if(chg){const tf=replaceTranslateY(it.el.style?.transform||rc.ot,ty);if(it.el.style&&it.el.style.transform!==tf)it.el.style.transform=tf;sa(it.el,REO_A,'1');rc.ay=ty;vm.set(it.el,rc);mvS.add(it.el);}
else if(rc.ay!==null||ga(it.el,REO_A)==='1'){if(it.el.style)it.el.style.transform=replaceTranslateY(it.el.style.transform||rc.ot,rc.ny);ra(it.el,REO_A);rc.ay=null;vm.set(it.el,rc);}}
}else{
const p=g.ce,ks=[...(p.children||[])];
if(chg){ensureS();sa(p,FC_A,'1');mf.add(p);const gS=new Set(g.items.map(x=>x.el));
ks.forEach((k,i)=>{if(!gS.has(k)&&k?.style){if(k.style.order!==String(i))k.style.order=String(i);sa(k,OM_A,'1');}});
ord.forEach((it,i)=>{const o=String(g.items[i].ni);if(it.el.style&&it.el.style.order!==o)it.el.style.order=o;sa(it.el,REO_A,'1');});}
else if(ga(p,FC_A)==='1'){for(const it of g.items){if(it.el.style)it.el.style.order='';ra(it.el,REO_A);}if(!ks.some(c=>ga(c,REO_A)==='1')){for(const k of ks)if(ga(k,OM_A)==='1'){if(k.style)k.style.order='';ra(k,OM_A);}ra(p,FC_A);}}}
if(dirty)svLs();return ord;}
function apAll(){if(dead||!on)return[];busy=true;try{lastG=colAll();lastG.forEach(apGrp);bindMo();return lastG;}finally{busy=false;}}
const schedAp=()=>{if(!dead&&on&&!busy&&!apRaf)apRaf=rAF(()=>{apRaf=0;if(!dead&&on)apAll();});};
function bindMo(){
const l=q(SB_SEL);if(!l){if(mo){sf(()=>mo.disconnect());mo=obsL=null;}return;}
if(obsL===l&&mo)return;if(mo)sf(()=>mo.disconnect());obsL=l;const MO=win?.MutationObserver||G.MutationObserver;if(!isFn(MO))return;
mo=new MO(ms=>{if(dead||busy||!on)return;if(isArr(ms)&&ms.length&&!ms.some(m=>(m.type==='childList'||(m.type==='attributes'&&m.attributeName==='style'))&&!isAln(m.target)))return;schedAp();});
sf(()=>mo.observe(l,{childList:true,subtree:true,attributes:true,attributeFilter:['style']}));}
function commit(gk,src,dst,bef,fb=null){
if(!gk||!src||!dst||src===dst)return false;
const g=colAll().find(x=>x.gk===gk);if(!g||(g.items.length<2&&!(isArr(fb)&&fb.includes(src))))return false;
const pv=st.groups[gk],add=(u,ls)=>{if(isArr(ls))for(const v of ls){const id=String(v||'').trim();if(id&&!u.includes(id))u.push(id);}return u;};
let cur=computeOrderedList(g.items,pv?.ids||null).map(x=>x.cid);
if(!cur.includes(src)||!cur.includes(dst))cur=add(add(add([],pv?.ids),fb),cur);
const fi=cur.indexOf(src),ti0=cur.indexOf(dst);if(fi<0||ti0<0||fi===ti0)return false;
cur.splice(fi,1);cur.splice(bef?cur.indexOf(dst):cur.indexOf(dst)+1,0,src);
const mg=g.m==='v'?add(add([...cur],pv?.ids),fb):cur,tn=now(),ls=new Set(cur),seen={};
for(const id of mg)seen[id]=ls.has(id)?tn:num(pv?.seen?.[id])||tn;
st.groups[gk]={ids:mg.slice(0,MAX_IDS_PER_GROUP),seen,updatedAt:tn};svLs();apAll();return true;}
const setLock=v=>{const h=doc?.documentElement;if(h)for(const a of['data-ag-cs-resizing','data-ag-cs-drag-sorting'])v?sa(h,a,'1'):ra(h,a);sf(()=>(win?.__agPrismDomBus||G.__agPrismDomBus||win?.__agDomBus)?.setDragResizing?.(!!v));sf(()=>win?.__agBorealisBusRouter?.setDragResizing?.(!!v));};
function mkCache(gk){const l=q(SB_SEL),g=colAll().find(x=>x.gk===gk),rs=[];if(g)for(const it of g.items){if(it.cid===dr?.cid)continue;const r=rect(it.el);if(r?.height>0)rs.push({it,r:{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height},he:g.he});}return{l,lr:rect(l)||null,rs};}
const stopSc=()=>{scSpd=0;scEl=null;scRaf=caf(scRaf);};
function stepSc(){scRaf=0;if(dead||!dr?.active||!scEl||!scSpd)return;const pt=num(scEl.scrollTop);sf(()=>{scEl.scrollTop=pt+scSpd;});if(num(scEl.scrollTop)!==pt)dr.cache=mkCache(dr.gk);scRaf=rAF(stepSc);}
function edgeSc(cy){const c=dr?.cache,r=c?.lr;if(!c?.l||!r?.height){stopSc();return;}const s=cy>=r.top&&cy<r.top+EDGE_PX?-Math.max(3,Math.round((r.top+EDGE_PX-cy)/EDGE_PX*10)):cy<=r.bottom&&cy>r.bottom-EDGE_PX?Math.max(3,Math.round((cy-r.bottom+EDGE_PX)/EDGE_PX*10)):0;if(!s){stopSc();return;}scEl=c.l;scSpd=s;if(!scRaf)scRaf=rAF(stepSc);}
const clrDR=()=>{if(dRow){ra(dRow,DB_A);ra(dRow,DA_A);dRow=null;}};
const setDR=(e,b)=>{if(dRow&&dRow!==e)clrDR();dRow=e||null;if(dRow){ra(dRow,b?DA_A:DB_A);sa(dRow,b?DB_A:DA_A,'1');}};
const setDT=e=>{if(dTgt!==e){if(dTgt)ra(dTgt,DT_A);dTgt=e||null;if(dTgt)sa(dTgt,DT_A,'1');}};
const vis=(e,v)=>{if(e?.style){e.style.opacity=v?'1':'0';e.style.visibility=v?'visible':'hidden';}};
function showLn(x,y,w){if(!doc?.body)return;if(!lnEl){lnEl=mk('div','ag-conv-drop-line');doc.body.appendChild(lnEl);}if(lnEl.style){lnEl.style.width=`${Math.max(40,Math.round(w))}px`;place(lnEl,x,y);vis(lnEl,1);}}
function clrVis(){mvRaf=caf(mvRaf);pMv=null;stopSc();clrDR();setDT(null);lnEl=rm(lnEl);if(dr?.locked){if(dr.cap&&dr.pid!==undefined)sf(()=>dr.cap.releasePointerCapture?.(dr.pid));setLock(false);}if(dr?.src){ra(dr.src,DRG_A);dr.src.classList?.remove?.('ag-conv-dragging');}ghEl=rm(ghEl);}
const cancel=()=>{clrVis();dr=null;};
function resStart(tg){
if(!tg||!on||dead||q(`.ag-pp-drag-ghost,[${TID_A}="pointer-drag-shield"]`)||clEl(tg,`[${OWN_A}="1"],[${TP_A}="1"],${HDR_S},${ALN_S},input,textarea,select,[contenteditable="true"]`))return null;
const ce=clEl(tg,SB_SEL)?clEl(tg,CID_S):null;if(!ce)return null;const sc=clEl(tg,SUB_S);if(sc&&sc!==ce&&ce.contains?.(sc))return null;
const cid=String(ga(ce,CID_A)||'').trim();if(!cid)return null;
for(const g of colAll()){const h=g.items.find(x=>x.cid===cid);if(h&&g.items.length>1)return{cid,src:h.el,cap:tg,gk:g.gk,m:g.m,he:g.he,t:h.t,snap:computeOrderedList(g.items,st.groups[g.gk]?.ids||null).map(x=>x.cid)};}
return null;}
function hitG(cy){const rs=dr?.cache?.rs;if(!rs?.length)return null;let b=null,bd=1e9;for(const x of rs){const r=x.r,d=cy>=r.top&&cy<=r.bottom?0:Math.min(Math.abs(cy-r.top),Math.abs(cy-r.bottom));if(d<=28&&d<bd){bd=d;b={it:x.it,bef:cy<r.top+r.height/2,r,he:x.he};}}return b;}
function flushMv(){
mvRaf=0;const m=pMv;pMv=null;if(dead||!dr?.active||!m)return;ensureS();
if(!dr.cache)dr.cache=mkCache(dr.gk);
if(!dr.locked){dr.locked=true;if(dr.pid!==undefined)sf(()=>dr.cap?.setPointerCapture?.(dr.pid));setLock(true);}
if(!ghEl&&doc?.body){sa(dr.src,DRG_A,'1');dr.src.classList?.add?.('ag-conv-dragging');ghEl=mk('div','ag-conv-drag-ghost');ghEl.textContent=dr.t;doc.body.appendChild(ghEl);}
place(ghEl,m.cx+12,m.cy,' translateY(-50%)');edgeSc(m.cy);const h=hitG(m.cy);dr.drop=h;
setDT(dr.m==='v'?null:h?h.he:dr.he);
if(!h){clrDR();vis(lnEl,0);}else{setDR(h.it.el,h.bef);showLn(h.r.left+6,h.bef?h.r.top:h.r.bottom,Math.max(60,h.r.width-12));}}
const onDown=e=>{if(dead||!on||!e||(e.button!==undefined&&e.button!==0))return;const c=resStart(e.target);if(c)dr={...c,sx:num(e.clientX),sy:num(e.clientY),pid:e.pointerId,active:false,locked:false,drop:null,cache:null};};
const onMove=e=>{if(dead||!dr||!e)return;const cx=num(e.clientX),cy=num(e.clientY);if(!dr.active){if(Math.hypot(cx-dr.sx,cy-dr.sy)<=DRAG_PX)return;dr.active=true;}e.preventDefault?.();pMv={cx,cy};if(!mvRaf)mvRaf=rAF(flushMv);};
const onUp=e=>{if(!dr)return;if(dr.active&&Number.isFinite(e?.clientX)&&Number.isFinite(e?.clientY)){mvRaf=caf(mvRaf);pMv={cx:e.clientX,cy:e.clientY};flushMv();}const d=dr,dp=d.drop;clrVis();dr=null;if(!d.active)return;supT=now()+CLICK_MS;if(dp?.it)commit(d.gk,d.cid,dp.it.cid,dp.bef,d.snap);};
const onClk=e=>{if(!supT)return;if(now()>supT){supT=0;return;}if(!clEl(e?.target,SB_SEL))return;supT=0;e.preventDefault?.();e.stopPropagation?.();};
function onKey(e){
if(dead||!on||!e)return;if(e.key==='Escape'&&dr){e.preventDefault?.();cancel();return;}
if(!e.altKey||!e.shiftKey||e.ctrlKey||e.metaKey||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;
const fn=e.target||doc?.activeElement;if(!fn||isEd(fn))return;const ce=clEl(fn,CID_S);if(!clEl(ce,SB_SEL))return;
const cid=String(ga(ce,CID_A)||'').trim(),g=cid?colAll().find(x=>x.items.some(y=>y.cid===cid)):null;if(!g||g.items.length<2)return;
const o=computeOrderedList(g.items,st.groups[g.gk]?.ids||null),i=o.findIndex(x=>x.cid===cid),dl=e.key==='ArrowUp'?-1:1,ni=i+dl;
if(i<0||ni<0||ni>=o.length)return;e.preventDefault?.();e.stopPropagation?.();e.stopImmediatePropagation?.();
if(commit(g.gk,cid,o[ni].cid,dl<0))ann(`${o[i].t} ${ni+1}/${o.length}`);}
function restore(){busy=true;try{for(const e of mvS){const r=vm.get(e);if(r&&e?.style)e.style.transform=replaceTranslateY(e.style.transform||r.ot,r.ny);if(r)r.ay=null;ra(e,REO_A);}mvS.clear();for(const p of mf){ra(p,FC_A);for(const c of p?.children||[])if(ga(c,REO_A)==='1'||ga(c,OM_A)==='1'){if(c.style)c.style.order='';ra(c,REO_A);ra(c,OM_A);}}mf.clear();}finally{busy=false;}}
function pruneStale(live=null){const tn=now();let rmN=0;for(const[k,e]of ents(st.groups)){if(!isArr(e?.ids)){delete st.groups[k];continue;}const ls=live?.[k]?new Set(live[k]):null,kp=e.ids.filter(id=>(!ls||ls.has(id))&&tn-(num(e.seen?.[id])||num(e.updatedAt)||tn)<=STALE_TTL_MS||(rmN++,false));if(kp.length<2)delete st.groups[k];else{e.ids=kp;e.seen=mkSeen(kp,e.seen,tn);}}if(rmN)svLs();return rmN;}
const b=(t,ev,fn,c)=>{if(isFn(t?.addEventListener)){t.addEventListener(ev,fn,c);unsubs.push(()=>sf(()=>t.removeEventListener(ev,fn,c)));}};
st=rdLs();ensureS();b(doc,'pointerdown',onDown,false);b(win,'pointermove',onMove,false);b(win,'pointerup',onUp,false);b(win,'pointercancel',cancel,false);b(win,'blur',cancel,false);b(win,'click',onClk,true);b(doc,'keydown',onKey,true);apAll();
return{
sync(cfg){if(dead)return;on=!(cfg&&(cfg.convReorder==='off'||cfg.convReorder===false));if(!on){cancel();restore();return;}ensureS();apAll();},
destroy(){if(dead)return;dead=true;cancel();apRaf=caf(apRaf);if(mo){sf(()=>mo.disconnect());mo=obsL=null;}while(unsubs.length)sf(unsubs.pop());restore();sEl=rm(sEl);lvEl=rm(lvEl);},
applyNow:apAll,reorderById:commit,getOrder:k=>st.groups[k]?[...st.groups[k].ids]:[],getAllOrders:()=>Object.fromEntries(ents(st.groups).map(([k,v])=>[k,[...v.ids]])),pruneStale,
getStatus:()=>({status:dead?'destroyed':on?'active':'off',groups:Object.keys(st.groups).length}),
getDebugState:()=>({destroyed:dead,enabled:on,activeDrag:!!dr?.active,groupCount:lastG.length})};}
const factory=Object.freeze({mountConvReorder,parseTranslateY,replaceTranslateY,computeOrderedList,STORAGE_KEY,MAX_GROUPS,MAX_IDS_PER_GROUP,STALE_TTL_MS});
G.__agPrismConvReorderFactory=factory;if(typeof window!=='undefined'&&window&&window!==G)window.__agPrismConvReorderFactory=factory;if(typeof module==='object'&&module.exports)module.exports=factory;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
