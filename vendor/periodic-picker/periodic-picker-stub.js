(function(S){'use strict';
const T='[data-testid="model-selector-trigger"]',C='ag-pp-mini-keycap',K='__agPrismPeriodicStub',F='__agPeriodicFullLoaded',P='__agPeriodicPendingOpen',M=[],
d=(s,i)=>(i=s.charCodeAt(i))<65?i-40:i-68;let q=0;
'11!}g9-pn_d!7t!zp!dq!t<!|]7kNa/*Mg8e8@8q!?e!>fClhkc}K!jb+.~]r6!5lCrh)Mn]`Fe}r/gbaCun;Znr{)1f2As*`3w54q?Rb;qSrxq!+/ZrmxNb*x7gTc78qdmtPdjvAg;4Cd]ez)Sn8rSbt8g}!_f:nCs},vr^5Hfz=7>W!*,Re.oi14_Pt(fAu7eHgqiTlimPbk*5~uvAt5`Rnh8o>wi^,Rf@iDb0ySg|uBh7bHskdMt;~DseuRg0_Cnx8Nh5^3|Mcm@Lv5{Ts~@~.,pCsz(!f7FL0fOPp|SN@3HKkeCL:]GP|aCX'.replace(/([^A-Z!]{2})(!|[A-Z][a-zA-Z!])?/g,(_,k,s)=>{M[d(k,0)*59+d(k,1)]=[''+(q<57?q+1:q<75?q+15:q<90?q+29:[13,55,16][q-90]||''),s?.[1]=='!'?s[0]:s];q++});
const fa={TRIGGER_SELECTOR:T,mountPeriodicPickerStub({root:R=S,doc:D=R?.document}={}){
let st='',la=0,tm=0,un;
const up=()=>!!R[F]&&destroy(1),now=Date.now,
fT=(e,n=e?.target||e)=>up()?null:(n?.closest?n:n?.parentNode)?.closest?.(T)||null,
ins=(p,n,rf)=>rf?p.insertBefore(n,rf):p.appendChild(n),
el=(p,c,t,r)=>ins(p,Object.assign(D.createElement('span'),{className:c,textContent:t}),r),
qs=(e,s)=>e?.querySelector?.(s),qa=s=>D.querySelectorAll(s),
mt=(s,m)=>{(s?''+s:'').toLowerCase().replace(/\b[a-z]{3,14}\b/g,w=>{let h=79;for(const x of w)h=(h*13+x.charCodeAt())%3481;const e=M[h];if(e){const u=w[0].toUpperCase();m=[e[0],e[1]=='!'?u:e[1]||u+w[1]]}});return m},
paint=()=>{tm=0;if(up())return;for(const e of qa(T)){try{
const tx=`${e.textContent} ${e.getAttribute('aria-label')||''}`,o=/\borch(?:estrator)?\b|\u7f16\u6392|\u8c03\u5ea6\u5668/i.test(tx);
let m=mt(tx),b=qs(e,'.'+C);
if(o&&!m){const g=R.__agPrismTelemetry,s=g?.getSnapshotForBar?.(g.getBarForView?.(e)||e)?.speed;m=mt(s?.context?.model||s?.model||D.getElementById?.('context-model')?.textContent)}
if(!m&&!o){b?.remove();continue}
let[z='',y='OR']=m||[];if(o){if(m)y='0\u00b7'+(z?z+y:y[0]+y[1].toLowerCase());z=''}
const ic=qs(e,'[data-testid="model-selector-icon"]'),rf=ic?.parentNode===e?ic.nextSibling:e.firstChild;
b?rf!==b&&ins(e,b,rf):b=el(e,C,'',rf);
for(const[k,v]of[['ag-pp-mk-z',z],['ag-pp-mk-sym',y]]){const n=qs(b,'.'+k)||el(b,k,v);if(n.textContent!=v)n.textContent=v}
for(const[k,v]of[['data-symbol',y],['data-z',z],['data-aux-id',o?'orchestrator':'']])v?b.setAttribute(k,v):b.removeAttribute(k)
}catch{}}},
sc=()=>!st&&!up()&&!tm&&(tm=R.setTimeout(paint,99)),
mId=(e,p=R[P])=>p&&(p.pointerId==null||e?.pointerId==null||e.pointerId===p.pointerId)&&p,
onC=e=>mId(e)&&delete R[P],
onR=e=>{const p=mId(e);p&&(p.releasedAt||=now())-p.pointerDownAt<260&&(p.releasedEarly=!0,p.autoOpen=!1,p.relEv={clientX:e?.clientX||0,clientY:e?.clientY||0,pointerId:e?.pointerId??1,pointerType:e?.pointerType||'mouse'})},
onA=tp=>e=>{if(e.button||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;if(tp[0]=='k'&&(e.isComposing||e.keyCode==229||!/^(Enter| |ArrowD)/.test(e.key)))return;const tr=fT(e),nw=now(),pd=tp[0]=='p';if(!tr||(!pd&&nw-la<2e3))return;la=nw;if(pd)R[P]={trigger:tr,pointerDownAt:nw,pointerId:e.pointerId,autoOpen:!0};R.__agPrismSetting?.(`{"action":"request-periodic-picker","reason":"${tp}"}`)},
evs=[...['pointerdown','click','keydown'].map(k=>[k,onA(k)]),['pointerup',onR],['pointercancel',onC]],
bind=on=>{const fn=on?'addEventListener':'removeEventListener';for(const[k,h]of evs)D[fn](k,h,!0);R[fn]?.('popstate',sc)},
destroy=kp=>{if(!st){st='destroyed';R.clearTimeout(tm);bind(0);un?.();if(!kp&&!R[F])qa('.'+C).forEach(n=>n.remove());delete R[K]}return 1},
api={destroy,onHostTriggerChanged:sc,getStatus:()=>({status:st||'stub',mode:st=='upgraded'?'on':st?'off':'stub'})};
if(!D?.addEventListener||R[F])return st=R[F]?'upgraded':'off',api;R[K]?.destroy?.();bind(1);
try{const b=R.__agDomBus;if(b)un=b.subscribe(sc,{filter:r=>r.type=='childList'?[...r.addedNodes].some(n=>qs(n,T)||fT(n)):(r.type=='characterData'||r.attributeName=='aria-label')&&!!fT(r.target)});else{const mo=new R.MutationObserver(sc);mo.observe(D.body,{childList:!0,subtree:!0});un=()=>mo.disconnect()}}catch{}
paint();return(R[K]=api)}};
S[K+'Factory']=fa;if(typeof module=='object'&&module)module.exports=fa;
})(globalThis);
