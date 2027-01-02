(() => {
const g=globalThis,SEC='ag-cs-settings-sec',CID='ag-prism-settings-bridge-css',D='Prism Dock',BR='data-ag-prism-settings-bridge';
const PRISM_STORAGE_KEYS='ag-prism:config|ag-prism:lastFileConfig|agClaudeStyle.settings.v3|ag-claude-style:config|ag-prism:trajRollup.v1|ag-prism:homeSessionScope.v1|ag-prism:settings-open|ag-prism:settings-subtab|__op_chroma_v1|agCs.pulseVialMode.v1|ag_prism_thought_zh_cache_v1|ag_prism_thought_view_mode_v1|ag_prism_thought_style_tag_v1|ag_prism_pp_muted|ag.prism.effortMemory.v1|ag.codexEffortSlider.settings.v1'.split('|');
const PRISM_STORAGE_PREFIXES=['ag-prism:trajRollup.v1:'];
const AP=/^(Appearance|外观|外觀|外観|외관|모양|Apariencia|Apparence|Darstellung|Erscheinungsbild|Görünüm|Aparência|Giao diện|Внешний вид|Оформление)$/;
const L10N={'zh-CN':[`在 ${D} 管理全部视觉与高级模块设置`,`打开 ${D}`],'zh-TW':[`在 ${D} 管理全部視覺與進階模組設定`,`開啟 ${D}`],en:[`Visual & module settings in ${D}`,`Open ${D}`],ja:[`外観・モジュール設定を ${D} で管理`,`${D} を開く`],ko:[`${D}에서 시각 및 모듈 설정 관리`,`${D} 열기`],es:[`Ajustes visuales en ${D}`,`Abrir ${D}`],fr:[`Réglages visuels dans ${D}`,`Ouvrir ${D}`],de:[`Optik & Module im ${D}`,`${D} öffnen`],tr:[`Görünüm ve modüller ${D}'ta`,`${D} Aç`],vi:[`Cài đặt giao diện & mô-đun tại ${D}`,`Mở ${D}`],'pt-BR':[`Configurações visuais e módulos no ${D}`,`Abrir ${D}`],ru:[`Оформление и модули в ${D}`,`Открыть ${D}`]};
const CSS=`#${SEC}{display:flex;align-items:center;justify-content:space-between;gap:16px;width:100%;box-sizing:border-box;margin:0;padding:10px 12px;border-radius:12px;border:1px solid var(--border,#8883);background:var(--card,#8881);color:var(--foreground,inherit)}#${SEC}>div{display:flex;flex-direction:column;gap:2px;flex:1 1 auto;min-width:0}#${SEC} b{font-size:13px;font-weight:500}#${SEC} p{margin:0;font-size:12px;line-height:1.35;color:var(--muted-foreground,#8a8a98)}#${SEC} button{flex:none;white-space:nowrap;border:0;border-radius:8px;padding:6px 12px;font-size:12.5px;font-weight:500;background:var(--primary,#669df6);color:var(--primary-foreground,#fff);cursor:pointer}`;
const gw=()=>g.window&&typeof g.window==='object'?g.window:g,gd=()=>gw().document||g.document,q=(r,s)=>r?.querySelector?.(s),qa=(r,s)=>r?.querySelectorAll?.(s)||[],ga=(e,k)=>e?.getAttribute?.(k),sa=(e,k,v)=>e.setAttribute(k,v),ti=v=>`[data-testid="${v}"]`;
const resolveLocale=r=>{
  const w=gw(),s=String(r||w.__agPrism?.getLanguage?.()||g.__agPrism?.getLanguage?.()||gd()?.documentElement?.lang||'en').toLowerCase().replace(/_/g,'-');
  if(/^(yue|zh)/.test(s))return/tw|hk|mo|hant/.test(s)?'zh-TW':'zh-CN';
  if(/^pt(?:-|$)/.test(s))return'pt-BR';
  const b=s.split('-')[0];
  return L10N[b]?b:'en';
};
const mapTab=t=>(t=String(t||'').toLowerCase(),/wall|bg/.test(t)?'wallpaper':/work|ws|home|part/.test(t)?'workspace':/masc|pet/.test(t)?'mascot':/ai|thought|telem|prompt/.test(t)?'ai':/sys|mod|gen|perf|i18n|back|upd/.test(t)?'system':'appearance');
const openSettings=(t,tg)=>{
  const k=mapTab(t),w=gw(),d=w.__agPrismDock||g.__agPrismDock,fn=tg&&d?.toggle||d?.open;
  if(typeof fn==='function')return fn.call(d,{tab:k}),{ok:!0,tab:k};
  const CE=w.CustomEvent||g.CustomEvent,ev=w.dispatchEvent?w:g;
  if(typeof ev.dispatchEvent==='function'&&typeof CE==='function')return ev.dispatchEvent(new CE('ag-prism-open-dock',{detail:{tab:k}})),{ok:!0,tab:k};
  return{ok:!1,tab:k};
};
const cleanCfg=v=>{try{return v&&typeof v==='object'?JSON.parse(JSON.stringify(v,(k,x)=>k&&(k[0]==='_'||/proto|constr|token|secret|pass|key|auth|cookie/i.test(k))?void 0:x)):{};}catch{return{};}};
const buildSanitizedConfigExport = (currentSettings = {}, rawThoughtCfg = null, version = '1.1.7-beta.6') => ({ schema: 'obsidian-prism-config-v1', version: String(version || '1.1.7-beta.6'), settings: cleanCfg(currentSettings), thought: rawThoughtCfg ? cleanCfg(rawThoughtCfg) : null });
const clearStorage=(s=gw().localStorage||g.localStorage)=>{let n=0;if(s?.removeItem){for(const k of PRISM_STORAGE_KEYS)try{s.getItem?.(k)!==null&&(s.removeItem(k),n++);}catch{}for(let i=s.length||0;i--;)try{const k=s.key?.(i);k?.startsWith(PRISM_STORAGE_PREFIXES[0])&&(s.removeItem(k),n++);}catch{}}return n;};
const findHost=d=>{
  const sc=q(d,ti('settings-main-scroller')),sb=!sc&&q(d,ti('settings-sidebar'));
  if(sb)return[sb];
  for(const r of sc?[sc]:qa(d,'[role="dialog"]')){
    const a=q(r,'[data-prism-anchor="appearance"]');if(a)return[a.parentElement||a,a];
    for(const tag of['h2','h1','h3'])for(const h of qa(r,tag))if(AP.test((h.textContent||'').trim()))return[h.closest?.('div.p-6')||h.parentElement||r];
    if(sc){
      const n=q(d,`${ti('settings-nav-item-Appearance')},${ti('settings-nav-item-appearance')}`);
      const an=!!(n&&'aria-current,aria-selected,data-active,data-selected,data-state'.split(',').some(k=>{const v=ga(n,k);return/^(?:page|true|active)$/.test(v||'')||((k==='data-active'||k==='data-selected')&&(n.hasAttribute?n.hasAttribute(k):v!=null)&&(v===''||v==='1'||v===k));}));
      const ac=e=>!!(q(e,`[data-testid*="appearance"],${ti('theme-selector')},${ti('settings-theme-selector')}`)||[...qa(e,'[role="radiogroup"]')].some(x=>/\blight\b/i.test(x.textContent||'')&&/\bdark\b/i.test(x.textContent||'')));
      let p=null;
      for(const e of qa(r,'div.p-6')){
        if((e.checkVisibility&&!e.checkVisibility())||!q(e,'h2')||(!an&&!ac(e)))continue;
        if(p)return[];
        p=e;
      }
      return p?[p]:[];
    }
  }
  return[];
};
const mountBridge=(ctx={})=>{
  const d=ctx.document||gd();if(!d?.createElement)return{mounted:!1};
  const[h,a]=findHost(d),ge=i=>d.getElementById?.(i),mk=(t,p)=>p?p.appendChild(d.createElement(t)):d.createElement(t);
  let s=ge(SEC);if(!h)return s?.remove?.(),{mounted:!1};
  if(!ge(CID)&&d.head)Object.assign(mk('style',d.head),{id:CID,textContent:CSS});
  const l=resolveLocale(ctx.lang||ctx.getLang?.()||ctx.settings?.language),[ds,ct]=L10N[l]||L10N.en;
  if(s&&ga(s,BR)!=='1')s.__agMascotStageApi?.dispose?.(),s.remove?.(),s=null;
  if(!s){s=mk('section');s.id=SEC;['data-ag-owned','data-ag-no-i18n',BR].forEach(k=>sa(s,k,'1'));const x=mk('div',s);mk('b',x).textContent='Obsidian Prism';s._p=mk('p',x);const b=mk('button',s);b.type='button';sa(b,'data-ag-prism-open-dock-btn','1');b.addEventListener?.('click',e=>{e?.stopPropagation?.();s.closest?.('[role="dialog"]')?setTimeout(()=>openSettings('appearance'),0):openSettings('appearance');});s._b=b;}
  sa(s,'data-ag-locale',l);const p=s._p||q(s,'p'),b=s._b||q(s,'button');if(p)p.textContent=ds;if(b)b.textContent=ct;
  if(s.parentNode!==h)a?.nextSibling?h.insertBefore(s,a.nextSibling):h.appendChild(s);
  return{mounted:!0,locale:l};
};
const destroyBridge=(d=gd())=>{for(const x of[SEC,CID])try{d?.getElementById?.(x)?.remove?.();}catch{}for(const w of[gw(),g])try{delete w.__agSettingsReady;delete w.__agOpenSettings;delete w.__agToggleSettings;}catch{}};
const api=g.__agPrismSettingsPanel=Object.assign(g.__agPrismSettingsPanel||{},{SETTINGS_SEC_ID:SEC,PRISM_STORAGE_KEYS,PRISM_STORAGE_PREFIXES,clearPrismLocalStorage:clearStorage,buildSanitizedConfigExport,mountOrSyncSettingsSection:mountBridge,openSettings,toggleSettings:t=>openSettings(t,1),destroy:destroyBridge,resolveLocale});
for(const w of[gw(),g])try{w.__agPrismSettingsPanel=api;w.__agSettingsReady=!0;w.__agOpenSettings=openSettings;w.__agToggleSettings=api.toggleSettings;}catch{}
if(typeof module==='object'&&module?.exports)module.exports=api;
})();
