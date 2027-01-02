(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__agCsUsageCore = factory();
})(typeof globalThis < 'u' ? globalThis : window, () => {
  const fin = Number.isFinite, isA = Array.isArray, M = Math, mx = M.max, mn = M.min, fl = M.floor, rd = M.round, S = String;
  const isS = (v) => typeof v === 'string', isN = (v) => typeof v === 'number', isB = (v) => typeof v === 'bigint';
  const numOr = (v) => (isB(v) ? Number(v) : v), isObj = (v) => !!(v && typeof v === 'object');
  const toNum = (v) => (fin(v) ? v : isB(v) || isS(v) ? (fin((v = Number(v))) ? v : 0) : 0);
  const L8 = 'zh-CN,zh-TW,en,ja,ko,es,fr,de,tr,vi,pt-BR,ru'.split(',');
  const resolveLang = (l) => {
    if (l === true) return 'zh-CN';
    const lo = S(l || '').trim().toLowerCase().replace(/_/g, '-');
    return !lo ? 'en' : /^(?:yue|zh)(?:$|-)/.test(lo) ? (lo[0] === 'z' && /tw|hk|mo|hant/.test(lo) ? 'zh-TW' : 'zh-CN') : /^(?:pt(?:$|-)|portugu[eê]s|portuguese)/.test(lo) ? 'pt-BR' : /^(?:vi(?:$|-)|vietnamese|ti[eế]ng\s*vi[eệ]t)/.test(lo) ? 'vi' : /^(?:ru(?:$|-)|russian|русский)/.test(lo) ? 'ru' : lo.match(/^(en|ja|ko|es|fr|de|tr)(?:$|-)/)?.[1] || 'en';
  };
  const pick8 = (arr, l) => { const i = L8.indexOf(resolveLang(l)); return arr[i >= 0 ? i : 2] ?? arr[2]; };
  const HOME_RANGES = 'all|0|全部,全部,All,全期間,전체,Todo,Tout,Alle,Tümü,Tất cả,Tudo,Все;30d|30|30天,30天,30d,30日間,30일,30d,30j,30T,30 gün,30 ngày,30d,30д;7d|7|7天,7天,7d,7日間,7일,7d,7j,7T,7 gün,7 ngày,7d,7д;1d|1|今日,今日,Today,今日,오늘,Hoy,Auj.,Heute,Bugün,Hôm nay,Hoje,Сегодня'.split(';').map((s) => {
    const [id, d, ls] = s.split('|'), a = ls.split(',');
    return { id, days: +d, labelZh: a[0], labelEn: a[2], labels: Object.fromEntries(L8.map((k, i) => [k, a[i]])) };
  });

  const wrapTitle = (s, l, r) => (s[0] === l ? s : l + s + r);
  const HOME_BOOKS = `tao|7607|道德经|道德經|老子（道徳経）|Tao Te Ching
yellow|7778|黄色壁纸|黃色壁紙|黄色い壁紙|The Yellow Wallpaper
meta|27557|变形记|變形記|変身|Metamorphosis
jekyll|34713|化身博士||ジーキル博士とハイド氏|The Strange Case of Dr Jekyll and Mr Hyde
alice|37248|爱丽丝漫游奇境|愛麗絲夢遊仙境|不思議の国のアリス|Alice's Adventures in Wonderland
animal|39000|动物农场|動物農莊|動物農場|Animal Farm
carol|40306|圣诞颂歌|小氣財神|クリスマス・キャロル|A Christmas Carol
wild|42383|野性的呼唤|野性的呼喚|野生の呼び声|The Call of the Wild
time|42817|时间机器|時間機器|タイム・マシン|The Time Machine
oz|51004|绿野仙踪|綠野仙蹤|オズの魔法使い|The Wonderful Wizard of Oz
darkness|52163|黑暗之心||闇の奥|Heart of Darkness
faust|53930|浮士德||ファウスト|Faust
screw|57484|螺丝在拧紧|碧廬冤孽|ねじの回転|The Turn of the Screw
aesop|60707|伊索寓言||イソップ寓話|Aesop's Fables
peter|63821|彼得·潘|小飛俠彼得潘|ピーター・パン|Peter Pan
gatsby|65763|了不起的盖茨比|大亨小傳|グレート・ギャツビー|The Great Gatsby
prince|66670|君主论|君王論|君主論|The Prince
invisible|68163|隐形人|隱形人|透明人間|The Invisible Man
andersen|73931|安徒生童话|安徒生童話|アンデルセン童話集|Andersen's Fairy Tales
worlds|80168|世界大战|世界大戰|宇宙戦争|The War of the Worlds
beyond|89836|善恶的彼岸|善惡的彼岸|善悪の彼岸|Beyond Good and Evil
whitefang|96418|白牙||白い牙|White Fang
meditations|96973|沉思录|沉思錄|自省録|Meditations
frankenstein|97886|弗兰肯斯坦|科學怪人|フランケンシュタイン|Frankenstein
stone|100000|哈利·波特与魔法石|哈利波特：神秘的魔法石|ハリー・ポッターと賢者の石|Harry Potter and the Philosopher's Stone
dorian|106339|道林·格雷的画像|格雷的畫像|ドリアン・グレイの肖像|The Picture of Dorian Gray
tolive|115000|活着|活著|生きる|To Live
hobbit|123000|霍比特人|哈比人歷險記|ホビットの冒険|The Hobbit
grimm|132467|格林童话|格林童話|グリム童話集|Grimms' Fairy Tales
1984|136278|一九八四||1984年|Nineteen Eighty-Four
sherlock|138725|福尔摩斯冒险史|福爾摩斯冒險史|シャーロック・ホームズの冒険|The Adventures of Sherlock Holmes
gulliver|138958|格列佛游记|格列佛遊記|ガリヴァー旅行記|Gulliver's Travels
walden|152659|瓦尔登湖|湖濱散記|ウォールデン 森の生活|Walden
crusoe|153596|鲁滨逊漂流记|魯賓遜漂流記|ロビンソン・クルーソー|Robinson Crusoe
huck|154263|哈克贝利·费恩历险记|頑童歷險記|ハックルベリー・フィンの冒険|Adventures of Huckleberry Finn
divine|157765|神曲||神曲|The Divine Comedy
bovary|159575|包法利夫人||ボヴァリー夫人|Madame Bovary
zarathustra|161488|查拉图斯特拉如是说|查拉圖斯特拉如是說|ツァラトゥストラはこう語った|Thus Spoke Zarathustra
pride|171701|傲慢与偏见|傲慢與偏見|高慢と偏見|Pride and Prejudice
odyssey|173150|奥德赛|奧德賽|オデュッセイア|The Odyssey
twocities|187333|双城记|雙城記|二都物語|A Tale of Two Cities
threebody|202000|三体|三體|三体|The Three-Body Problem
dracula|213648|德古拉||ドラキュラ|Dracula
expectations|252176|远大前程|孤星血淚|大いなる遺産|Great Expectations
janeeyre|256179|简·爱|簡·愛|ジェイン・エア|Jane Eyre
republic|279539|理想国|理想國|国家|The Republic
crime|285009|罪与罚|罪與罰|罪と罰|Crime and Punishment
leviathan|304696|利维坦|利維坦|リヴァイアサン|Leviathan
moby|306522|白鲸|白鯨記|白鯨|Moby-Dick
darkforest|307000|三体Ⅱ·黑暗森林|三體Ⅱ·黑暗森林|三体II 黒暗森林|The Dark Forest
deathsend|336000|三体Ⅲ·死神永生|三體Ⅲ·死神永生|三体III 死神永生|Death's End
anna|481659|安娜·卡列尼娜||アンナ・カレーニナ|Anna Karenina
karamazov|487590|卡拉马佐夫兄弟|卡拉馬佐夫兄弟|カラマーゾフの兄弟|The Brothers Karamazov
quixote|574243|堂吉诃德|唐吉訶德|ドン・キホーテ|Don Quixote
lotr|625000|魔戒||指輪物語|The Lord of the Rings
kingdoms|638009|三国演义|三國演義|三国志演義|Romance of the Three Kingdoms
montecristo|651128|基督山伯爵|基督山恩仇記|モンテ・クリスト伯|The Count of Monte Cristo
warpeace|769001|战争与和平|戰爭與和平|戦争と平和|War and Peace
journeywest|783200|西游记|西遊記|西遊記|Journey to the West
miserables|801791|悲惨世界|悲慘世界|レ・ミゼラブル|Les Misérables
redchamber|903956|红楼梦|紅樓夢|紅楼夢|Dream of the Red Chamber
watermargin|958242|水浒传|水滸傳|水滸伝|Water Margin
ordinary|998000|平凡的世界||平凡な世界|Ordinary World
harrypotter|1409000|《哈利·波特》全集|《哈利波特》全集|『ハリー・ポッター』全巻|the entire Harry Potter series
losttime|1647000|追忆似水年华|追憶似水年華|失われた時を求めて|In Search of Lost Time`.split('\n').map((row) => {
    const [key, tk, z0, t0, j0, en] = row.split('|');
    const zh = wrapTitle(z0, '《', '》');
    return { key, tokens: +tk, zh, zhTW: t0 ? wrapTitle(t0, '《', '》') : zh, ja: wrapTitle(j0, '『', '』'), en };
  });

  const hBkT=(b,l)=>!b?'':(l=resolveLang(l),l==='zh-CN'?b.zh:l==='zh-TW'?b.zhTW||b.zh:l==='ja'?b.ja||b.en:b.en);
  const pad2=v=>(v<10?'0'+v:S(v)),hDayK=dt=>{const d=dt instanceof Date?dt:new Date(numOr(dt));return`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`;};
  const hRngS=(days,now)=>{if(!days)return null;const s=now?new Date(now.getTime()):new Date();s.setHours(0,0,0,0);s.setDate(s.getDate()-days+1);return hDayK(s);};
  const fmtHC=c=>S(rd(toNum(c))).replace(/\B(?=(\d{3})+(?!\d))/g,',');
  const fmtHH=(hour,lz)=>{const h=((fl(toNum(hour))%24)+24)%24,h12=h%12||12,pm=h>=12?1:0,l=resolveLang(lz);if(l==='fr')return h+'h';if(l==='de')return h+' Uhr';if(l==='es'||l==='tr'||l==='vi'||l==='pt-BR'||l==='ru')return h+':00';if(l==='en')return h12+(pm?' PM':' AM');const[a,b,s]=pick8(['上午 |下午 | 点','上午 |下午 | 點','','午前 |午後 | 時','오전 |오후 |시','','','','','','',''],l).split('|');return(pm?b:a)+h12+s;};
  const tsToMs=ts=>{if(!ts)return 0;if(isN(ts))return fin(ts)?ts:0;if(isS(ts)||isB(ts)){const p=isS(ts)?Date.parse(ts):NaN;if(p>0)return p;const n=toNum(ts);return n>0?(n>1e11?n:n*1e3):0;}const s=toNum(ts.seconds);return s>0?s*1e3+fl(toNum(ts.nanos)/1e6):0;};
  const PH_RE=/^model_placeholder_/i;
  const ROLLUP_ALIAS={model_openai_gpt_oss_120b_medium:'GPT-OSS 120B (Medium)',...Object.fromEntries('318,319,320:Gemini 3.8 Flash:High,Medium,Low|381:Gemini Flash Next:|427,437,438:Gemini Carbon:High,Medium,Low|532,533,534,535:Gemini Neon:High,Medium,Low,XHigh|556,557,558,559:Gemini Helium:High,Medium,Low,XHigh|525,526,527,528:Gemini Hydrogen:High,Medium,Low,XHigh|537,667:Orchestrator:Neon,Carbon|400,401,402:Claude Opus 5.5:Low,Medium,High|403,404,405:Claude Sonnet 5.5:Low,Medium,High|35:Claude Sonnet 4.6:Thinking|26:Claude Opus 4.6:Thinking'.split('|').flatMap(row=>{const[ids,base,effs]=row.split(':'),es=effs.split(',');return ids.split(',').map((id,i)=>[`model_placeholder_m${id}`,es[i]?`${base} (${es[i]})`:base]);}))};
  const cleanM=v=>{const cs=[v?.responseModelFull,v?.responseModel,v?.modelDisplayName,v?.selectedModel,v?.modelName].map(x=>S(x||'').trim()).filter(Boolean),m=v?.model,ms=isS(m)?m.trim():'';if(ms&&!/^\d+$/.test(ms))cs.push(ms);return cs.find(s=>!PH_RE.test(s)||ROLLUP_ALIAS[s.toLowerCase()])||cs[0]||(ms?'Model #'+ms:m?'Model #'+m:'unknown');};
  const eqId=(a,b)=>!!(a&&b&&S(a).trim().toLowerCase()===S(b).trim().toLowerCase()),pickS=(...a)=>S(a.find(Boolean)||'').trim();
  const isSub=(sum,selfId)=>{if(!isObj(sum))return false;const s=pickS(selfId,sum.cascadeId,sum.id),m=sum.trajectoryMetadata||{},p=pickS(m.parentConversationId,sum.parentConversationId,sum.parentId),r=pickS(m.rootConversationId,sum.rootConversationId,sum.rootId);return!!((p&&!eqId(p,s))||(s&&r&&!eqId(r,s))||toNum(m.nestingDepth)>0||(sum.subagent===true&&!eqId(p,s)&&!eqId(r,s)));};
  const normWs=raw=>{let s=S(raw||'').trim();if(!s)return'';try{s=decodeURIComponent(s.replace(/^file:\/\//i,''));}catch{}return s.replace(/[\\/]+$/,'').split(/[\\/]/).filter(Boolean).pop()||'';};
  const extWs=(sum,traj)=>{if(isS(sum?.workspace)&&sum.workspace.trim())return normWs(sum.workspace);const tm=sum?.trajectoryMetadata,ws=sum?.workspaces||tm?.workspaces||traj?.metadata?.workspaces,f=isA(ws)?ws[0]:null;return normWs(f?.workspaceFolderAbsoluteUri||f?.gitRootAbsoluteUri||f?.uri||f?.path||sum?.workspaceUri||sum?.workspacePath||tm?.workspaceUri||'');};
  const extPar=(sum,traj,selfId)=>{const s=pickS(selfId,sum?.cascadeId,sum?.id,traj?.cascadeId),tm=sum?.trajectoryMetadata,p=pickS(tm?.parentConversationId,sum?.parentConversationId,sum?.parentId,traj?.metadata?.parentConversationId);if(p)return eqId(p,s)?'':p;const r=pickS(tm?.rootConversationId,sum?.rootConversationId,sum?.rootId);return r&&s&&!eqId(r,s)?r:'';};
  const M_KEYS='input,output,cacheRead,cacheWrite,total,calls'.split(','),mkMod=()=>({input:0,output:0,cacheRead:0,cacheWrite:0,total:0,calls:0}),mkDay=()=>({...mkMod(),hours:new Array(24).fill(0),models:{}});
  const addHrs=(t,s)=>{if(isA(s))for(let h=0;h<24;h++)t[h]+=toNum(s[h]);else if(s)for(const k in s){const h=+k;if(h>=0&&h<24)t[h]+=toNum(s[k]);}};
  const hGrid=(dayMap,nowD)=>{const td=nowD?new Date(nowD.getTime()):new Date();td.setHours(0,0,0,0);const st=new Date(td);st.setDate(st.getDate()-181);st.setDate(st.getDate()-st.getDay());const cells=[];let peak=0;for(const cur=new Date(st);cur<=td;cur.setDate(cur.getDate()+1)){const k=hDayK(cur),t=toNum(dayMap[k]);if(t>peak)peak=t;cells.push({date:k,tokens:t,level:0});}for(const c of cells)if(c.tokens>0&&peak>0)c.level=mx(1,mn(5,M.ceil((c.tokens/peak)*5)));return{cells,peak};};

  const L8_T = `你的 Token 用量相当于 {c} 本{t}。|您的 Token 用量相當於 {c} 本{t}。|You've used ~{c}× the tokens in {t}.|消費トークン数は{t} {c} 冊分に相当します。|사용한 토큰은 {t} 약 {c}권 분량입니다.|Has usado ~{c}× los tokens de {t}.|Vous avez utilisé ~{c}× les tokens de {t}.|Verbraucht: ~{c}× die Token von {t}.|Yaklaşık {c} adet {t} kadar token kullandınız.|Bạn đã dùng lượng token tương đương ~{c}× cuốn {t}.|Você usou ~{c}× os tokens de {t}.|Использовано ~{c}× токенов книги «{t}».
预计 {e}后耗尽|預計 {e}後耗盡|Est. empty in {e}|約{e}で枯渇予測|약 {e} 후 소진|Se agota en ~{e}|Vide dans ~{e}|Leer in ~{e}|Tahmini {e} içinde biter|Dự kiến cạn sau {e}|Esgota em ~{e}|Оценка исчерпания: ~{e}
{e}后重置 · 预计结余 {p}%|{e}後重設 · 預計結餘 {p}%|Resets in {e} · Est. {p}% left|{e}後に更新 · 予測残 {p}%|{e} 후 초기화 · 예상 잔여 {p}%|Reinicio en {e} · Est. {p}%|Reset dans {e} · Est. {p}%|Reset in {e} · Ca. {p}%|{e} sonra yenilenir · Tahmini %{p} kalır|Làm mới sau {e} · Dự kiến còn {p}%|Renova em {e} · Est. {p}% restante|Сброс через {e} · Ост. ~{p}%
模型配额|模型配額|Quota Pool|クォータ|할당량 풀|Cuota|Quota|Kontingent|Kota Havuzu|Quota|Grupo de Cota|Пул квот
即将刷新|即將重設|Refreshing|間もなく更新|곧 초기화|Actualizando|Actualisation|Aktualisiert|Yenileniyor|Đang làm mới|Atualizando|Обновление
提前耗尽|提前耗盡|Depleting early|早期枯渇予測|조기 소진 예상|Se agota pronto|Épuisement rapide|Bald erschöpft|Erken tükeniyor|Sắp cạn sớm|Esgotando cedo|Скоро иссякнет
配速偏紧|配速偏緊|Burning fast|消費やや速め|소모 빠름|Consumo rápido|Conso rapide|Hoher Verbrauch|Hızlı tüketim|Tiêu thụ nhanh|Consumo rápido|Быстрый расход
配额充裕|配額充裕|On track|ペース良好|정상 페이스|En rango|Dans les temps|Im Plan|Normal tempo|Ổn định|No ritmo|В графике
待命充裕|待命充裕|Standby|待機中|대기 중|En espera|En veille|Bereit|Beklemede|Sẵn sàng|Em espera|Ожидание
你的计费 Token 用量相当于 {c} 本{t}。|您的計費 Token 用量相當於 {c} 本{t}。|Your billable token usage equals ~{c}× {t}.|課金トークン使用量は{t} {c} 冊分に相当します。|과금 토큰 사용량은 {t} 약 {c}권 분량입니다.|Tu uso de tokens facturables equivale a ~{c}× {t}.|Vos jetons facturés équivalent à ~{c}× {t}.|Dein berechneter Token-Verbrauch entspricht ~{c}× {t}.|Ücretli token kullanımınız yaklaşık {c} adet {t} değerindedir.|Lượng token tính phí tương đương ~{c}× cuốn {t}.|Seu uso de tokens cobráveis equivale a ~{c}× {t}.|Расход оплач. токенов: ~{c}× «{t}».
偏快|偏快|Fast|速め|빠름|Rápido|Rapide|Schnell|Hızlı|Nhanh|Rápido|Быстро
正常|正常|On pace|適正|적정|Normal|Normal|Im Takt|Dengeli|Ổn định|No ritmo|Норма
偏慢|偏慢|Slow|緩やか|여유|Lento|Lent|Langsam|Yavaş|Chậm|Lento|Медленно
应余 {p}%|應餘 {p}%|Exp {p}%|目安 {p}%|예상 {p}%|Esp. {p}%|Att. {p}%|Soll {p}%|Bekl. %{p}|Dự kiến {p}%|Esp. {p}%|План {p}%`.split('\n').map((s) => s.split('|'));
  const t8 = (i, l) => pick8(L8_T[i], l);

  // ── v0.9.1 Unified Quota Pools & Sliding-Window Forecast ──
  const E90='hydro3|hel1|lith1|b6yll1|bor4|carb4|nitro3|oxy3|fluor2|ne4|sod1|magnes1|al5in1|al5in5|silic4|phosphorus|sulfur|chlor2|arg4|potass1|calc1|scand1|titan1|vanad1|chrom1|manganese|ir4|cobalt|nickel|copp6|zinc|gall1|g6man1|arsenic|selen1|brom2|krypt4|rubid1|str4t1|yttr1|zirc41|niob1|molybden5|technet1|ruthen1|rhod1|pallad1|silv6|cadm1|ind1|tin|antim4y|tellur1|iod2|xen4|caes1|ces1|bar1|lanthan5|hafn1|tantal5|tungsten|rhen1|osm1|irid1|platin5|gold|m6cury|thall1|lead|bismuth|pol41|astat2|rad4|franc1|rad1|actin1|ruth6ford1|dubn1|seaborg1|bohr1|hass1|meitn61|darmstadt1|roent31|cop6nic1|nih41|fl6ov1|moscov1|liv6mor1|tenness2|oganess4'.replace(/6/g,'er').replace(/5/g,'um').replace(/4/g,'on').replace(/3/g,'gen').replace(/2/g,'ine').replace(/1/g,'ium'),E90S=new Set(E90.split('|')),Q_CL=/claude|anthropic|gpt|openai/i,Q_GM=new RegExp(`gemini|google|orchestrator|wtu|(?:^|[^a-z])(?:${E90})(?:$|[^a-z])`,'i');
  const qKindOf=s=>Q_CL.test(s)?'claude':Q_GM.test(s)?'gemini':'';
  const quotaGroupKind=g=>!isObj(g)?'other':qKindOf([g.id,g.groupId,g.name,g.label,g.displayName,g.windows?.['5h']?.id||g.fiveHour?.id,g.windows?.weekly?.id||g.weekly?.id].join(' '))||(g.description&&qKindOf(g.description))||'other';
  const Q_KIND_LBL={claude:'Claude / GPT',gemini:'Gemini'};
  const quotaRemaining=(b,nowMs=Date.now())=>{
    if(!isObj(b)||b.available===false||b.disabled===true)return null;
    const nowV=numOr(nowMs),now=fin(nowV)?nowV:Date.now(),t=b.resetAt??b.resetTime,r0=numOr(t);
    const rMs=isN(r0)?(r0>1e11?r0:r0*1e3):isS(t)&&t.trim()?(/^\d+(?:\.\d+)?$/.test(t.trim())?(+t>1e11?+t:+t*1e3):Date.parse(t)):isObj(t)&&t.seconds!=null?Number(t.seconds)*1e3:NaN;
    if(b.expired===true||(fin(rMs)&&rMs<=now))return 1;
    const r=numOr(b.remaining??b.remainingFraction),n=isN(r)?r:isS(r)&&r.trim()?Number(r):NaN;
    return fin(n)?mx(0,mn(1,n)):null;
  };
  const quotaWindows=g=>isObj(g)?[['5h',g.windows?.['5h']||g.fiveHour],['weekly',g.windows?.weekly||g.weekly]].filter(([,b])=>b&&quotaRemaining(b)!==null):[];
  const ETA_U='天|小时|分|分钟|,天|小時|分|分鐘|,d|h|m|m| ,日|時間|分|分|,일|시간|분|분| ,d|h|m|m| ,j|h|m|m| ,T|Std|m|m| ,g|sa|dk|dk| , ngày| giờ| phút| phút| ,d|h|m|min| ,д|ч|м|мин| '.split(',');
  const fmtEtaSec=(s,l)=>{const d=fl(s/86400),h=fl((s%86400)/3600),m=fl((s%3600)/60),u=pick8(ETA_U,l).split('|');return d>0?`${d}${u[0]}${u[4]}${h}${u[1]}`:h>0?`${h}${u[1]}${u[4]}${m}${u[2]}`:`${mx(1,m)}${u[3]}`;};
  const shortEta=(ms,l)=>{l=resolveLang(l);const v=numOr(ms);return v>0&&fin(v)?fmtEtaSec(mx(1,rd(v/1e3)),l):t8(4,l);};
  const quotaForecast=(b,wk,nowMs=Date.now())=>{
    const rem=quotaRemaining(b,nowMs);if(rem===null)return null;
    const now=numOr(nowMs),isW=wk==='weekly',sp=isW?6048e5:18e6,th=isW?.1:.05,r0=numOr(b?.resetAt??b?.resetTime),rMs=isN(r0)?(r0>1e11?r0:r0*1e3):(tsToMs(r0)||NaN);
    const mk=(er,fd,we,ei,pr,st,ra,ri,ex=null,pd=null,pt='idle')=>({window:wk,remaining:rem,endRemaining:er,forecastDrop:fd,willExhaust:we,exhaustInMs:ei,paceRatio:pr,status:st,resetAtMs:ra,resetInMs:ri,expectedRemaining:ex,paceDelta:pd,paceTrend:pt});
    if(!fin(rMs)||rMs<=now)return mk(rem,0,false,null,0,rem<1?'ok':'idle',fin(rMs)?rMs:null,0);
    const lf=mx(0,mn(sp,rMs-now)),el=mx(0,sp-lf),used=mx(0,1-rem);
    const bkP=b?.pace,bkT=b?.paceTrend,hasBk=isObj(b)&&(isN(b.expPct)||bkT==='fast'||bkT==='on_track'||bkT==='slow'||bkP==='low'||bkP==='tight'||bkP==='ok'||bkP==='idle');
    if(hasBk){
      const ex=isN(b.expPct)&&fin(b.expPct)?mx(0,mn(1,b.expPct/100)):null,pd=ex===null?null:+(rem-ex).toFixed(4);
      const pt=(bkT==='fast'||bkT==='on_track'||bkT==='slow')?bkT:(bkT==='idle'||ex===null)?'idle':((rem<=.01&&ex>.02)||pd<=-th)?'fast':pd>=th?'slow':'on_track';
      const em=isN(b.etaMs)&&fin(b.etaMs)&&b.etaMs>=0?rd(b.etaMs):null,we=rem<=.005||(em!==null&&lf>0&&em<lf*.95);
      const er=em>0&&lf>0?mx(0,mn(rem,rem-(rem/em)*lf)):rem<=.005?0:rem,pr=ex!==null&&ex<.98?+((1-rem)/mx(.02,1-ex)).toFixed(2):0;
      const st=(rem<=.005||(we&&(bkP==='low'||bkP==='tight')))?'exhaust':(bkP==='low'||bkP==='tight')?'tight':bkP==='idle'?'idle':'ok';
      return mk(er,mx(0,rem-er),we,we?(em??(rem<=.005?0:null)):null,pr,st,rMs,lf,ex,pd,pt);
    }
    const ex=(lf>0&&lf<sp&&(rem<.995||lf<sp*.98))?+mx(0,mn(1,lf/sp)).toFixed(4):null,pd=ex===null?null:+(rem-ex).toFixed(4);
    const pt=ex===null?'idle':((rem<=.01&&ex>.02)||pd<=-th)?'fast':pd>=th?'slow':'on_track';
    if(used<.005||el<6e4)return mk(rem,0,rem<=.005,rem<=.005?0:null,0,rem<=.005?'exhaust':'idle',rMs,lf,ex,pd,pt);
    const burn=used/mx(el,wk==='weekly'?72e5:9e5),er=mx(0,mn(rem,rem-burn*lf)),id=el/sp,pr=id>.02?used/id:used/.02,tz=burn>0?rem/burn:Infinity,we=rem<=.01||(tz<lf*.95&&(rem<=.35||pt==='fast'||tz<=72e5));
    return mk(er,mx(0,rem-er),we,fin(tz)&&we?mx(0,rd(tz)):null,+pr.toFixed(2),we?'exhaust':pr>1.18&&used>=.05&&(rem<=.35||pt==='fast')?'tight':'ok',rMs,lf,ex,pd,pt);
  };
  const quotaPaceMeta = (fc, langOrZh) => {
    if (!isObj(fc) || !isN(fc.expectedRemaining) || !fin(fc.expectedRemaining)) return null;
    const l = resolveLang(langOrZh), rem = isN(fc.remaining) ? mx(0, mn(1, fc.remaining)) : 0, exp = mx(0, mn(1, fc.expectedRemaining));
    const delta = isN(fc.paceDelta) ? fc.paceDelta : +(rem - exp).toFixed(4);
    const th = fc.window === 'weekly' ? 0.1 : 0.05;
    const trend = fc.paceTrend === 'fast' || fc.paceTrend === 'slow' || fc.paceTrend === 'on_track' ? fc.paceTrend : fc.paceTrend === 'steady' ? 'on_track' : ((rem <= 0.01 && exp > 0.02) || delta <= -th ? 'fast' : delta >= th ? 'slow' : 'on_track');
    const sev = trend === 'fast' ? (rem <= 0.15 || delta <= -0.2 ? 2 : 1) : 0;
    const label = t8(trend === 'fast' ? 10 : trend === 'slow' ? 12 : 11, l);
    const remPct = rd(rem * 100), expPct = rd(exp * 100), signedDiff = remPct - expPct, diffPct = M.abs(signedDiff);
    const expectedText = t8(13, l).replace('{p}', S(expPct));
    const diffTag = trend === 'fast' && diffPct > 0 ? ` (-${diffPct}%)` : trend === 'slow' && diffPct > 0 ? ` (+${diffPct}%)` : '';
    const full = `${expectedText} · ${label}${diffTag}`;
    return { expectedRemaining: exp, expectedPct: expPct, remainingPct: remPct, delta, signedDiff, diffPct, trend, sev, onFill: exp <= rem, label, expectedText, detail: expectedText, full };
  };
  const durSec=d=>!d?0:isObj(d)?toNum(d.seconds)+toNum(d.nanos)/1e9:toNum(d),tsSec=ts=>!ts?0:isS(ts)?(fin(Date.parse(ts))?Date.parse(ts)/1e3:toNum(ts)):durSec(ts),Q_IDX={exhaust:5,tight:6,ok:7,idle:8},capW=w=>w?w[0].toUpperCase()+w.slice(1).toLowerCase():'';
  const fmtEff=e=>(!e||e==='n'||e==='tiered'||e==='default'?'':e==='xhigh'?'XHigh':e==='extra-high'||e==='extra'?'Extra High':e==='med'?'Medium':capW(e));
  const EFF_S=new Set('off|minimal|low|medium|med|high|xhigh|extra|ultra|max|thinking|default'.split('|'));
  const fmtSfx=w=>!w?'':(w.length<=2||/^v\d+[a-z0-9]*$/i.test(w))?w.toUpperCase():capW(w);
  const peelT=(a,lg)=>{const sf=[];let ef='';for(let i=0;i<a.length;i++){const x=a[i];if(x==='extra'&&a[i+1]==='high'){ef='extra-high';i++;continue;}if(lg&&x==='n')continue;if(EFF_S.has(x)){ef=x;continue;}sf.push(x);}return[sf.length?'-'+sf.map(fmtSfx).join('-'):'',fmtEff(ef)];};
  const _nmC=new Map(),normRM=raw=>{
    const t=raw.trim();if(!t)return'Unknown';const al=ROLLUP_ALIAS[t.toLowerCase()];if(al)return al;
    const n=t.replace(/\s*\[\s*\d+(?:\.\d+)?\s*[km](?:-context)?\s*\]/ig,'').trim().toLowerCase().replace(/^model[-_]+(?!placeholder)/,'').replace(/(\d)[._-](\d)/g,'$1.$2').replace(/[\s()_]+/g,'-').replace(/(?:^|-)tiered(?=-|$)/g,'').replace(/-+/g,'-').replace(/^-|-$/g,'');
    let m=n.match(/^(?:gemini-pro-)?orchestrator(?:-([a-z]+))?$/);
    if(m){const s=m[1]&&E90S.has(m[1])?m[1]:'';if(!m[1]||s)return`Orchestrator${s?` (${capW(s)})`:''}`;}
    m=n.match(/^gemini-(3(?:\.\d+)?|2\.5)-(flash-lite|flash|pro|ultra|lite)(?:-(.+))?$/);
    if(m){const[sx,ef]=peelT(m[3]?m[3].split('-'):[],1);return`Gemini ${m[1]} ${m[2].split('-').map(capW).join(' ')}${sx}${ef?` (${ef})`:''}`;}
    if(n.startsWith('gemini-')){
      const p=n.split('-').slice(1),g=p[0]&&/^\d+(?:\.\d+)?$/.test(p[0])?p.shift():'';
      if(p.length){const two=p[0]==='flash'&&(p[1]==='next'||p[1]==='lite'),b=two?`${p[0]}-${p[1]}`:(E90S.has(p[0])||/^(?:pro|flash|ultra|lite)$/.test(p[0]))?p[0]:'';if(b){const[sx,ef]=peelT(p.slice(two?2:1),0),kg=g&&g!=='4'?g+' ':'';return`Gemini ${kg}${b.split('-').map(capW).join(' ')}${sx}${ef?` (${ef})`:''}`;}}
      if(g)return`Gemini ${g}`;
    }
    m=n.match(/^claude-(sonnet|opus|haiku)-(\d+(?:\.\d+)?)(?:-(thinking|extra-high|xhigh|high|medium|low|ultra|minimal|off|max))?(?:-\d{8})?$/);
    if(m){const ef=fmtEff(m[3]);return`Claude ${capW(m[1])} ${m[2]}${ef?` (${ef})`:''}`;}
    return t;
  };
  const normRollupModel=raw=>{if(!isS(raw)||!raw)return S(raw||'Unknown');let r=_nmC.get(raw);if(r!==undefined)return r;r=normRM(raw);if(_nmC.size>=2048)_nmC.clear();_nmC.set(raw,r);return r;};

  const EFF_P_RE = /\s*\((Off|Minimal|Low|Medium|High|XHigh|Extra High|Ultra|Max|Thinking)\)\s*$/i;
  const splitModelEffort = (nm) => { const s = S(nm || ''), m = EFF_P_RE.exec(s); return m ? [s.slice(0, m.index).trim() || s, m[1]] : [s, '']; };

  return {
    HOME_CHART_DAYS: 30, HOME_MODEL_ROWS: 6, HOME_RANGES, HOME_BOOKS,
    resolveLang, homeDayKey: hDayK, formatHomeCount: fmtHC, formatHomeHour: fmtHH, splitModelEffort,
    isSubagentSummary: isSub, extractWorkspaceId: extWs, homeHeatGrid: hGrid, quotaGroupKind, quotaRemaining, quotaWindows, shortEta, quotaForecast, quotaPaceMeta, durSec, tsSec,
    analyzeTrajectoryForUsage: (t0, s0, cid) => {
      const t = t0?.response?.trajectory || t0?.trajectory || t0 || {}, st = isA(t.steps) ? t.steps : [], gmL = isA(t.generatorMetadata) ? t.generatorMetadata : [], sTm = new Map();
      for (let i = 0; i < st.length; i++) { const ms = tsToMs(st[i]?.metadata?.createdAt || st[i]?.createdAt); if (ms > 0) sTm.set(i, ms); }
      const cMs = tsToMs(s0?.createdTime) || tsToMs(t?.metadata?.createdAt) || 0, lMs = tsToMs(s0?.lastModifiedTime) || 0, fbMs = lMs || cMs || 0;
      const span = mx(1, toNum(s0?.stepCount ?? t0?.numTotalSteps ?? st.length ?? 1)), days = {};
      let calls = 0;
      for (const gm of gmL) {
        const val = gm?.metadata?.value || gm?.chatModel, u = val && (val.usage || val.retryInfos?.[val.retryInfos.length - 1]?.usage || gm?.usage);
        if (!u) continue;
        const i0 = toNum(u.inputTokens), cr = toNum(u.cacheReadTokens), cw = toNum(u.cacheWriteTokens), o0 = toNum(u.outputTokens), tot = i0 + cr + cw + o0;
        if (tot <= 0 && !i0 && !o0) continue;
        calls += 1;
        const sI = isA(gm.stepIndices) ? gm.stepIndices : [];
        let ts = 0;
        for (const idx of sI) if ((ts = sTm.get(numOr(idx)) || 0)) break;
        if (!ts) {
          const cm = tsToMs(val?.chatStartMetadata?.createdAt);
          ts = cm > 0 ? cm : !st.length && cMs > 0 && lMs > cMs && sI.length > 0 ? rd(cMs + mn(1, mx(0, toNum(sI[0]) / span)) * (lMs - cMs)) : fbMs;
        }
        if (!ts) continue;
        const d = new Date(ts), day = days[hDayK(d)] ||= mkDay(), mod = day.models[cleanM(val)] ||= mkMod();
        for (const o of [day, mod]) { o.calls += 1; o.input += i0; o.output += o0; o.cacheRead += cr; o.cacheWrite += cw; o.total += tot; }
        day.hours[d.getHours()] = (day.hours[d.getHours()] || 0) + 1;
      }
      return {
        cascadeId: S(cid || t.cascadeId || ''),
        stepCount: mx(toNum(s0?.stepCount), toNum(t0?.numTotalSteps), st.length),
        lastModifiedSec: toNum(s0?.lastModifiedSec) || toNum(s0?.lastModifiedTime?.seconds) || (lMs > 0 ? fl(lMs / 1000) : 0),
        gmCount: toNum(t0?.numTotalGeneratorMetadata ?? gmL.length),
        subagent: isSub(s0, cid), workspace: extWs(s0, t), parentId: extPar(s0, t, cid), calls, days,
      };
    },
    mergeUsageRecordDelta: (b0, d0, nm = {}) => {
      if (!b0?.days) return d0;
      const days = {};
      for (const src of [b0.days, d0?.days]) {
        for (const dk in src || {}) {
          const dd = src[dk];
          if (!dd) continue;
          const dst = days[dk] ||= mkDay();
          for (const k of M_KEYS) dst[k] += toNum(dd[k]);
          addHrs(dst.hours, dd.hours);
          for (const mk in dd.models || {}) if (dd.models[mk]) { const dm = dst.models[mk] ||= mkMod(); for (const k of M_KEYS) dm[k] += toNum(dd.models[mk][k]); }
        }
      }
      const cid = S(nm.cascadeId ?? d0?.cascadeId ?? b0.cascadeId ?? '');
      const p = S(nm.parentId ?? d0?.parentId ?? b0.parentId ?? '').trim(), r = S(nm.rootId ?? d0?.rootId ?? b0.rootId ?? '').trim();
      const sp = eqId(p, cid) || (!p && eqId(r, cid)), bp = eqId(b0.parentId, cid) || (!b0.parentId && eqId(b0.rootId || b0.rootConversationId, cid));
      return {
        cascadeId: cid, stepCount: toNum(nm.stepCount ?? d0?.stepCount ?? b0.stepCount ?? 0),
        lastModifiedSec: toNum(nm.lastModifiedSec ?? d0?.lastModifiedSec ?? b0.lastModifiedSec ?? 0),
        gmCount: toNum(nm.gmCount ?? d0?.gmCount ?? b0.gmCount ?? 0),
        subagent: sp ? false : Boolean(nm.subagent ?? d0?.subagent ?? (bp ? false : b0.subagent)),
        workspace: S(nm.workspace ?? d0?.workspace ?? b0.workspace ?? ''), parentId: sp ? '' : p, calls: toNum(b0.calls) + toNum(d0?.calls), days,
      };
    },
    aggregateUsageRollup: (recs, rId, bPk, zh, nowD, opts = {}) => {
      const list=isA(recs)?recs:[],rObj=HOME_RANGES.find(r=>r.id===rId)||HOME_RANGES[0],st0=hRngS(rObj.days,nowD),cSt=hRngS(rObj.days&&rObj.days<30?rObj.days:30,nowD),todayK=hDayK(nowD||new Date()),d7St=hRngS(7,nowD);
      const inR=d=>st0===null||d>=st0,wsF=isS(opts?.workspace)&&opts.workspace&&opts.workspace!=='all'?opts.workspace:'',incA=opts?.includeArchived!==false;
      const bil=opts?.metricMode==='billable',metricMode=bil?'billable':'all',mEff=opts?.mergeEffort===true,mProj=mEff||opts?.mergeProjectEffort===true;
      const pickTok=o=>{if(!o)return 0;const t=toNum(o.total);return !bil?t:o.input!=null||o.output!=null||o.cacheWrite!=null?mx(0,toNum(o.input)+toNum(o.cacheWrite)+toNum(o.output)):mx(0,t-toNum(o.cacheRead));};
      const byId=new Map();for(const r of list)if(r?.cascadeId)byId.set(r.cascadeId,r);
      const walk=(rec,fn)=>{for(let c=rec,h=0;c&&h<5;h++){const v=fn(c);if(v)return v;if(!c.parentId||eqId(c.parentId,c.cascadeId))break;c=byId.get(c.parentId);}return'';};
      let totT=0,mT=0,subT=0,totC=0,totIn=0,totCR=0,totUnc=0,totOut=0,tdT=0,tdC=0,w7T=0,hasA=false;
      const cc=[0,0,0,0],sets=[new Set(),new Set(),new Set(),new Set()],actD=new Set(),hrs=new Array(24).fill(0),mTot={},dTot={},dCalls={},dMod={},wsM={},convM={};
      for(let i=0;i<list.length;i++){
        const rec=list[i],ds=rec?.days;if(!ds)continue;
        const rid=rec.cascadeId||S(i),isC=!!rec._cold,cN=isC?mx(1,toNum(rec._sc||1)):1,bump=x=>isC?(cc[x]+=cN):sets[x].add(rid);
        const isS0=!!(rec.subagent&&!eqId(rec.parentId,rec.cascadeId)&&(rec.parentId||!eqId(rec.rootId||rec.rootConversationId,rec.cascadeId)));
        const isA0=!!walk(rec,c=>c.archived);if(!isS0&&isA0)hasA=true;
        const wsId=S(walk(rec,c=>c.workspace)||''),okW=!wsF||wsId===wsF;
        if(!isS0&&isA0&&okW)for(const dk in ds){const dd=ds[dk];if(dd&&inR(dk)&&(toNum(dd.total)>0||toNum(dd.calls)>0)){bump(2);break;}}
        if(!incA&&isA0)continue;
        const wsE=wsId?(wsM[wsId]||={id:wsId,tokens:0,calls:0,s:new Set(),c:0,m:{}}):null,cMod=isC&&!isS0?new Set():null;let hitS=false,hitW=false;
        const rootCid=!isC?(isS0&&rec.parentId&&!eqId(rec.parentId,rid)?rec.parentId:rid):'';
        const cvE=okW&&rootCid?(convM[rootCid]||={id:rootCid,workspace:wsId,tokens:0,calls:0,input:0,cacheRead:0,output:0,subagentTokens:0,lastDate:'',m:{}}):null;
        for(const dk in ds){
          const day=ds[dk];if(!day)continue;
          const rawDT=toNum(day.total),dT=pickTok(day),dC=toNum(day.calls),okR=inR(dk);
          if(wsE&&okR){wsE.tokens+=dT;wsE.calls+=dC;if(!isS0&&(rawDT>0||dC>0))isC?(!hitW&&(wsE.c+=cN,hitW=true)):wsE.s.add(rid);}
          const mods=day.models;
          if(wsE&&okR&&mods){for(const mId in mods){const mt=pickTok(mods[mId]);if(mt>0){const rn=normRollupModel(mId),bn=mProj?splitModelEffort(rn)[0]:rn;wsE.m[bn]=(wsE.m[bn]||0)+mt;}}}
          if(!okW)continue;
          dTot[dk]=(dTot[dk]||0)+dT;dCalls[dk]=(dCalls[dk]||0)+dC;
          if(dk===todayK){tdT+=dT;tdC+=dC;}
          if(d7St&&dk>=d7St&&dk<=todayK)w7T+=dT;
          if(okR){
            if(rawDT>0||dC>0){if(dk!=='1970-01-01')actD.add(dk);if(!hitS){hitS=true;isS0?bump(3):(bump(0),!isA0&&bump(1));}}
            totT+=dT;isS0?(subT+=dT):(mT+=dT);totC+=dC;
            const dCR=toNum(day.cacheRead),dIn0=toNum(day.input),dOut0=toNum(day.output);totUnc+=dIn0;totOut+=dOut0;totIn+=dIn0+dCR+toNum(day.cacheWrite);totCR+=dCR;addHrs(hrs,day.hours);
            if(cvE&&(dT>0||dC>0)){cvE.tokens+=dT;cvE.calls+=dC;cvE.input+=dIn0;cvE.cacheRead+=dCR;cvE.output+=dOut0;if(isS0)cvE.subagentTokens+=dT;if(wsId&&!cvE.workspace)cvE.workspace=wsId;if(dk!=='1970-01-01'&&dk>cvE.lastDate)cvE.lastDate=dk;}
          }
          const okC=dk>=cSt;
          if(mods&&(okC||okR)){
            let dm=okC?dMod[dk]:0;
            for(const mId in mods){
              const md=mods[mId],mt=pickTok(md),rawNm=normRollupModel(mId),[nm,tier]=mEff?splitModelEffort(rawNm):[rawNm,''];
              if(okC&&(!bil||mt>0)){dm||=dMod[dk]={};dm[nm]=(dm[nm]||0)+mt;}
              if(okR){
                const en=mTot[nm]||={id:nm,...mkMod(),tokens:0,subagentTokens:0,s:new Set(),c:0,eff:{}};
                for(const k of M_KEYS)if(k!=='total')en[k]+=toNum(md[k]);en.tokens+=mt;
                if(mEff&&(mt>0||toNum(md.calls)>0)){const tk=tier||'Default',ef=en.eff[tk]||={tier:tk,tokens:0,calls:0,input:0,cacheRead:0,output:0};ef.tokens+=mt;ef.calls+=toNum(md.calls);ef.input+=toNum(md.input);ef.cacheRead+=toNum(md.cacheRead);ef.output+=toNum(md.output);}
                if(cvE&&mt>0){const cvNm=mProj?splitModelEffort(rawNm)[0]:nm,cm=cvE.m[cvNm]||={id:cvNm,tokens:0,calls:0};cm.tokens+=mt;cm.calls+=toNum(md.calls);}
                if(isS0)en.subagentTokens+=mt;else if(cMod){if(!cMod.has(nm)){cMod.add(nm);en.c+=cN;}}else en.s.add(rid);
              }
            }
          }
        }
      }
      let bH=0,hS=0;for(let h=0;h<24;h++){hS+=hrs[h];if(hrs[h]>hrs[bH])bH=h;}
      const models=Object.values(mTot).map(({s,c,eff,...m})=>{const inp=m.input+m.cacheRead+m.cacheWrite;return{...m,cacheHitRate:inp>0?m.cacheRead/inp:null,sessions:s.size+c,efforts:Object.values(eff).sort((a,b)=>b.tokens-a.tokens)};}).sort((a,b)=>b.tokens-a.tokens||b.calls-a.calls||a.id.localeCompare(b.id));
      const workspaces=Object.values(wsM).map(w=>({id:w.id,tokens:w.tokens,calls:w.calls,sessions:w.s.size+w.c,models:Object.entries(w.m).map(([id,tokens])=>({id,tokens})).sort((a,b)=>b.tokens-a.tokens)})).filter(w=>w.tokens>0||w.sessions>0).sort((a,b)=>b.tokens-a.tokens||a.id.localeCompare(b.id));
      const conversations=Object.values(convM).filter(c=>c.tokens>0).map(({m,...c})=>({...c,models:Object.values(m).sort((a,b)=>b.tokens-a.tokens)})).sort((a,b)=>b.tokens-a.tokens||b.calls-a.calls).slice(0,80);
      const grid=hGrid(dTot,nowD);
      let streak=0,curSt=0,maxSt=0;
      for(const c of grid.cells){c.calls=toNum(dCalls[c.date]);if(c.tokens>0){curSt+=1;if(curSt>maxSt)maxSt=curSt;}else curSt=0;}
      const gLen=grid.cells.length;
      if(gLen){let idx=gLen-1;if(grid.cells[idx].tokens<=0&&idx>0)idx-=1;while(idx>=0&&grid.cells[idx].tokens>0){streak+=1;idx-=1;}}
      let funBook=null;
      if(totT>0){
        const pk=isN(bPk)&&fin(bPk)?mx(0,mn(0.999999,bPk)):0.07;let idx=mn(HOME_BOOKS.length-1,fl(pk*HOME_BOOKS.length));
        while(idx>=0&&totT<HOME_BOOKS[idx].tokens)idx-=1;
        if(idx>=0){const b=HOME_BOOKS[idx],l=resolveLang(zh);funBook=t8(bil?9:0,l).replace('{c}',fmtHC(mx(1,rd(totT/b.tokens)))).replace('{t}',hBkT(b,l));}
      }
      return{metricMode,sessions:sets[0].size+cc[0],activeSessions:sets[1].size+cc[1],archivedSessions:sets[2].size+cc[2],hasArchived:hasA,subagentSessions:sets[3].size+cc[3],calls:totC,tokens:totT,mainTokens:mT,subagentTokens:subT,totalInput:totIn,uncachedInput:totUnc,outputTokens:totOut,cacheReadTokens:totCR,cacheHitRate:totIn>0?totCR/totIn:null,todayTokens:tdT,todayCalls:tdC,avg7dTokens:rd(w7T/7),streakDays:streak,maxStreakDays:maxSt,activeDays:actD.size,peakHour:hS>0?fmtHH(bH,zh):null,model:models[0]?.id||null,grid,funBook,models,modelDays:Object.keys(dMod).sort().map(dk=>({date:dk,models:dMod[dk]})),workspaces,conversations};
    },
    homeRangeLabel:(r,l)=>((r=isS(r)?HOME_RANGES.find(x=>x.id===r)||HOME_RANGES[0]:r)?(r.labels&&(r.labels[resolveLang(l)]??r.labels.en))||r.labelEn||'':''),
    formatCompactTokens:(c,l)=>{const v=toNum(c),lg=l?resolveLang(l):'',u0=lg==='zh-CN'?[[1e8,'亿'],[1e4,'万']]:lg==='zh-TW'?[[1e8,'億'],[1e4,'萬']]:[[1e9,'B'],[1e6,'M'],[1e3,'k']];for(const[b,u]of u0){const s=rd((v/b)*10)/10;if(s>=1)return s+u;}return S(rd(v));},
    homeShortDateFormat:l=>new Intl.DateTimeFormat(pick8('zh-CN,zh-TW,en-US,ja-JP,ko-KR,es-ES,fr-FR,de-DE,tr-TR,vi-VN,pt-BR,ru-RU'.split(','),l),{month:'short',day:'numeric'}),
    homeShortDate:(f,d)=>{const p=S(d||'').split('-');return p.length===3?f.format(new Date(+p[0],+p[1]-1,+p[2])):S(d||'');},
    quotaGroupLabel:(g,l)=>Q_KIND_LBL[quotaGroupKind(g)]||S(g?.name||g?.id||'').trim()||t8(3,l),
    chooseQuotaGroup: (groups, models, sid) => {
      const list = isA(groups) ? groups.filter(isObj) : [];
      if (!list.length) return null;
      if (sid) { const hit = list.find((g) => g.id === sid || g.name === sid); if (hit) return hit; }
      const byK = (k) => list.find((g) => quotaGroupKind(g) === k), ms = (isA(models) ? models.join(' ') : S(models || '')).toLowerCase();
      return (/claude|anthropic|sonnet|opus|haiku|gpt|openai|o1|o3|o4/.test(ms) ? byK('claude') : /gemini|orchestrator|pro|flash/.test(ms) || Q_GM.test(ms) ? byK('gemini') : null) || list.find((g) => quotaWindows(g).length > 0) || list[0];
    },
    groupQuotaPace: (group, langOrZh, nowMs = Date.now()) => {
      const l = resolveLang(langOrZh), forecasts = quotaWindows(group).map(([wk, b]) => quotaForecast(b, wk, nowMs)).filter(Boolean), rank = { exhaust: 3, tight: 2, ok: 1, idle: 0 };
      let primary = null;
      for (const f of forecasts) if (!primary || (rank[f.status] ?? 0) > (rank[primary.status] ?? 0)) primary = f;
      const status = primary ? primary.status : 'idle';
      const det = !primary ? '' : primary.willExhaust && primary.exhaustInMs !== null ? t8(1, l).replace('{e}', shortEta(primary.exhaustInMs, l)) : primary.resetInMs > 0 ? t8(2, l).replace('{e}', shortEta(primary.resetInMs, l)).replace('{p}', S(rd(primary.endRemaining * 100))) : '';
      return { status, label: t8(Q_IDX[status] ?? 8, l), detail: det, primary, forecasts };
    },
    axisMax: (peak) => {
      const p = numOr(peak);
      if (!(p > 0)) return 0;
      const m = 10 ** fl(M.log10(p)), s = p / m;
      return (s <= 1 ? 1 : s <= 2 ? 2 : s <= 2.5 ? 2.5 : s <= 5 ? 5 : 10) * m;
    },
    homeChartTicks: (widths, axisW, gap = 8, colGap = 2) => {
      const n = widths.length, col = n && axisW > 0 ? (axisW - colGap * (n - 1)) / n : 0;
      if (!(col > 0)) return [];
      const w0 = mx(0, ...widths), need = w0 + gap + mx(0, (w0 - col) / 2);
      let step = 1;
      while (step < n && step * (col + colGap) < need) step += 1;
      const boxes = [], kept = [];
      for (let i = n - 1; i >= 0; i -= step) boxes.unshift({ index: i, left: mn(mx(i * (col + colGap) + (col - widths[i]) / 2, 0), mx(axisW - widths[i], 0)) });
      for (let i = boxes.length - 1; i >= 0; i--) if (!kept[0] || boxes[i].left + widths[boxes[i].index] + gap <= kept[0].left) kept.unshift(boxes[i]);
      return kept;
    },
    fmtPct:(p,d=1)=>toNum(p).toFixed(d)+'%',fmtSec:s=>{const v=toNum(s);return v<=0?'—':v<1?rd(v*1e3)+'ms':v.toFixed(1)+'s';},fmtResetTime:(ts,l,nowS)=>{const n0=numOr(nowS),sec=(isObj(ts)?tsSec(ts):toNum(ts))-(isN(n0)?n0:Date.now()/1e3);return sec<=0?t8(4,l):fmtEtaSec(sec,resolveLang(l));},
  };
});
