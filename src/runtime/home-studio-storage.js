// Home Studio 分层存储：localStorage <80KB 热窗+冷折叠 + 异步 IndexedDB 全量账本
(function (G) {
  'use strict';
  if (!G) return;
  const LS_CHAR_BUDGET=72000,COLD_PREFIX='__ag_cold__:',IDB_STORE='scopes',EP='1970-01-01',K='calls,total,input,output,cacheRead,cacheWrite'.split(','),O=Object,isF=Number.isFinite,isA=Array.isArray,mx=Math.max,mn=Math.min;
  const ok=k=>k&&k!=='__proto__'&&k!=='constructor'&&k!=='prototype';
  const tn=v=>isF(v)?v:typeof v==='bigint'||typeof v==='string'?(isF(v=Number(v))?v:0):0;
  const isColdId=(id,r)=>!!(r?._cold||(typeof id==='string'&&id.startsWith(COLD_PREFIX)));
  const getLs=()=>(typeof localStorage<'u'&&localStorage)||G.localStorage||null;
  const getIdb=()=>{try{return(typeof indexedDB<'u'&&indexedDB)||G.indexedDB||null;}catch{return null;}};
  const addTok=(d,s)=>{for(let i=0,k,v;i<6;i++)if((v=tn(s[k=K[i]]))>0||i<2)d[k]=(d[k]||0)+v;};
  const addMH=(d,s)=>{
    const h0=s.hours,m0=s.models;let dh=d.hours,h,v;
    if(isA(h0)){for(h=0;h<24;h++)if((v=tn(h0[h]))>0)(dh||=d.hours={})[h]=(dh[h]||0)+v;}
    else if(h0)for(const k in h0)if(ok(k)&&(h=+k)>=0&&h<24&&(v=tn(h0[k]))>0)(dh||=d.hours={})[h]=(dh[h]||0)+v;
    if(m0)for(const k in m0)if(ok(k)&&m0[k])addTok((d.models||={})[k]||={calls:0,total:0},m0[k]);
  };
  const mergeDay=(days,dk,s,mhOnly,slim)=>{if(!s||typeof s!=='object'||!ok(dk))return;const d=days[dk]||={calls:0,total:0};if(!mhOnly)addTok(d,s);if(!slim)addMH(d,s);};
  const compactRecord=(id,r)=>{
    if(!r?.days)return null;const o={};
    for(const k in r){const v=r[k];if(ok(k)&&k!=='days'&&v!==undefined&&!((k==='dbMtimeSec'||k==='dbSize')&&tn(v)<=0))o[k]=typeof v==='bigint'?tn(v):v;}
    o.cascadeId=String(r.cascadeId||id||'');o.lastModifiedSec=tn(r.lastModifiedSec);const ds=o.days={};
    for(const dk in r.days)if(ok(dk))mergeDay(ds,dk,r.days[dk]);return o;
  };
  const bad=o=>{if(o&&typeof o==='object'&&!isA(o))for(const k in o)if(!ok(k)||typeof o[k]==='bigint'||bad(o[k]))return 1;};
  const minRL=r=>{let n=48,ds=r.days;for(const k in ds){n+=k.length+23;for(const m in ds[k]?.models)n+=m.length+22;}return n;};
  const buildTieredLocalPayload=(map,opts={})=>{
    const maxR=mx(1,tn(opts.maxRecords)||4000),hotMax=mx(1,tn(opts.hotMax)||120),budget=mx(4096,tn(opts.charBudget)||LS_CHAR_BUDGET),real=[],coldIn=[];
    for(const e of map instanceof Map?map:O.entries(map||{}))if(ok(e[0])&&e[1]?.days)(isColdId(e[0],e[1])?coldIn:real).push(e);
    const byRec=(a,b)=>tn(b[1].lastModifiedSec)-tn(a[1].lastModifiedSec);
    real.sort(real.length>maxR?(a,b)=>(a[1].subagent?1:0)-(b[1].subagent?1:0)||byRec(a,b):byRec);
    const evictedIds=real.splice(maxR).map(e=>e[0]);
    if(evictedIds.length)real.sort(byRec);
    const N=real.length,tailS=mn(hotMax,N),fullEntries=new Array(N),pref=[0];
    for(let i=0;i<N;i++){
      const[id,r]=real[i],c=i<tailS||typeof r.cascadeId!=='string'||!r.cascadeId||!isF(r.lastModifiedSec)||bad(r)?compactRecord(id,r):r;
      fullEntries[i]=[id,c];if(i<tailS)pref[i+1]=pref[i]+minRL(c);
    }
    const now=Date.now(),cut=new Date(now-185*864e5).toISOString().slice(0,10),cut30=new Date(now-32*864e5).toISOString().slice(0,10),cRaw=pref[tailS]<=budget?'':cut;
    const addC=(cm,r,cCut,w)=>{
      const ws=w?'':`${r.workspace||''}`,arch=!!r.archived,sub=!!r.subagent,bk=`${ws}\0${+arch}\0${+sub}`,sl=cCut===cut;
      const b=cm.get(bk)||cm.set(bk,{cascadeId:COLD_PREFIX+cm.size,lastModifiedSec:0,subagent:sub,workspace:ws,calls:0,days:{},_cold:1,_sc:0,...(arch?{archived:true}:null)}).get(bk);
      b.lastModifiedSec=mx(b.lastModifiedSec,tn(r.lastModifiedSec));b._sc+=r._cold?mx(1,tn(r._sc||1)):1;b.calls+=tn(r.calls);
      for(const dk in r.days)if(ok(dk)){const dd=r.days[dk],bd=b.days;if(cCut&&dk<cCut)mergeDay(bd,EP,dd);else if(sl&&dk<cut30){mergeDay(bd,dk,dd,0,1);mergeDay(bd,EP,dd,1,0);}else mergeDay(bd,dk,dd);}
    };
    const morph=(s,c,w)=>{const d=new Map();for(const b of s.values())addC(d,b,c,w);return d;};
    let json='{}',hotCount=0,coldCount=0,cm=new Map(),prevTk=tailS,prevW=0;
    const emit=(tk,f)=>{
      if(!f){let lb=pref[tk];for(const b of cm.values())lb+=40+minRL(b);if(lb>budget)return 0;}
      const out={};for(let i=0;i<tk;i++)out[fullEntries[i][0]]=fullEntries[i][1];for(const b of cm.values())out[b.cascadeId]=b;
      hotCount=tk;coldCount=cm.size;return(json=JSON.stringify(out)).length<=budget||f;
    };
    for(let i=tailS;i<N;i++)addC(cm,fullEntries[i][1],cRaw,0);
    for(const e of coldIn)addC(cm,e[1],cRaw,0);
    if(cRaw||!emit(tailS)){
      if(!cRaw)cm=morph(cm,cut,0);
      for(const t of[48,16,4,0,-1])if(t<0){cm=morph(cm,'9999',1);emit(0,1);}else{
        const tk=mn(t,N),w=t<=4;if(w&&!prevW)cm=morph(cm,cut,1);prevW=w;
        while(prevTk>tk)addC(cm,fullEntries[--prevTk][1],cut,w);if(emit(tk))break;
      }
    }
    return{json,fullEntries,evictedIds,hotCount,coldCount,hasColdBuckets:coldIn.length>0||coldCount>0};
  };

  let dbP = null;
  const idbOp = async (key, full) => {
    const idb = getIdb(), rw = !!full, fb = rw ? false : null;
    if (!idb?.open) return fb;
    const db = await (dbP ||= new Promise((ok) => {
      try {
        const q = idb.open('ag-prism-usage-v1', 1);
        q.onupgradeneeded = () => { try { q.result.objectStoreNames?.contains?.(IDB_STORE) || q.result.createObjectStore(IDB_STORE); } catch {} };
        q.onsuccess = () => ok(q.result || null);
        q.onerror = () => ok(dbP = null);
      } catch { ok(dbP = null); }
    }));
    return db ? new Promise((ok) => {
      try {
        const tx = db.transaction(IDB_STORE, rw ? 'readwrite' : 'readonly'), st = tx.objectStore(IDB_STORE), k = String(key || '');
        if (rw) { st.put({ v: 1, records: O.fromEntries(full) }, k); tx.oncomplete = () => ok(true); tx.onerror = tx.onabort = () => ok(false); }
        else { const q = st.get(k); q.onsuccess = () => ok(q.result?.records || null); q.onerror = () => ok(null); }
      } catch { ok(fb); }
    }) : fb;
  };

  const createScopeCacheStore = (recs, scopeKey, fixRec, hasReal, isDead, onHyd) => {
    let dirty = false, healed = false, hasCold = false, seq = 0, tm = 0, idle = 0;
    const x = () => { if (tm) tm = (G.clearTimeout?.(tm), 0); if (idle) { try { G.cancelIdleCallback?.(idle); } catch {} idle = 0; } };
    const dropCold = () => { if (!hasCold) return false; for (const [k, v] of recs) if (isColdId(k, v)) recs.delete(k); return !(hasCold = false); };
    const f = (sc, blk, lf) => {
      x();
      if ((sc === 'local' && blk) || (!recs.size && !lf) || (!dirty && !healed)) return false;
      try {
        const ls = getLs(), k = ls && scopeKey(sc);
        if (!k) return false;
        const p = buildTieredLocalPayload(recs);
        for (const id of p.evictedIds) recs.delete(id);
        ls.setItem(k, p.json);
        dirty = healed = false;
        if (!hasCold && p.fullEntries.length && getIdb()) void idbOp(k, p.fullEntries);
        return true;
      } catch { return false; }
    };
    return {
      x, f, m: () => { dirty = true; }, h: () => healed, d: () => dirty,
      n: () => { let n = 0; for (const [k, r] of recs) n += isColdId(k, r) ? Math.max(1, tn(r?._sc || 1)) : 1; return n; },
      l: (sc, getSc) => {
        recs.clear(); dirty = healed = hasCold = false;
        const k = scopeKey(sc);
        try {
          const s = getLs()?.getItem(k), raw = s && JSON.parse(s);
          if (raw && typeof raw === 'object') {
            for (const id in raw) {
              if (!ok(id)) continue;
              const r = raw[id];
              if (!r?.days) continue;
              const c = isColdId(id, r), cr = c ? r : fixRec(id, r);
              if (c) hasCold = true; else if (cr !== r) healed = true;
              recs.set(id, cr);
            }
            if (s.length > LS_CHAR_BUDGET) dirty = true;
          }
        } catch {}
        if (getIdb()) {
          const q = ++seq;
          void idbOp(k).then((ir) => {
            if (isDead() || q !== seq || getSc() !== sc || !ir) return;
            let chg = 0;
            for (const id in ir) {
              if (!ok(id)) continue;
              const raw = ir[id];
              if (!raw?.days || isColdId(id, raw)) continue;
              if (!chg) chg = dropCold() ? 2 : 1;
              const cr = fixRec(id, raw), cur = recs.get(id);
              if (!cur || (!hasReal(cur) && hasReal(cr)) || tn(cr.lastModifiedSec) > tn(cur.lastModifiedSec)) { recs.set(id, cr); chg = 2; }
            }
            if (chg > 1) onHyd?.();
          }).catch(() => {});
        }
        return recs.size > 0;
      },
      s: (getSt) => {
        const s0 = getSt();
        if (s0[0] === 'local' && s0[1]) return;
        if (isDead() || typeof G.setTimeout !== 'function') return f(...s0);
        x();
        tm = G.setTimeout(() => { tm = 0; const r = () => { idle = 0; if (!isDead()) f(...getSt()); }; if (!isDead()) idle = G.requestIdleCallback ? G.requestIdleCallback(r, { timeout: 2500 }) : (r(), 0); }, 1200);
      },
      c: (bRecs) => {
        if (!hasCold || !bRecs?.length) return false;
        let mx = 0;
        for (const [k, v] of recs) if (isColdId(k, v)) mx = Math.max(mx, tn(v.lastModifiedSec));
        return bRecs.some((h) => h?.archived || (h?.record?.days && mx > 0 && tn(h.record.lastModifiedSec) <= mx)) && dropCold() ? (dirty = true) : false;
      },
    };
  };

  const pub = { isColdId, createScopeCacheStore };
  if (typeof module === 'object' && module.exports) module.exports = { ...pub, LS_CHAR_BUDGET, COLD_PREFIX, compactRecord, buildTieredLocalPayload, idbReadScope: (k) => idbOp(k), idbWriteScope: (k, full) => idbOp(k, full || []), resetIdbHandle: () => { dbP = null; } };
  G.__agPrismHomeStorage = pub;
})(typeof globalThis < 'u' ? globalThis : window);
