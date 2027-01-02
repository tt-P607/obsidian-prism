// Obsidian Prism Home Studio Panel
(function (G) {
  'use strict';
  if (!G) return;

  const STUDIO_STYLE_ID = 'ag-prism-studio-v101-css';
  const isFn = (v) => typeof v === 'function', isFin = (v) => typeof v === 'number' && Number.isFinite(v);
  const toNum = (v) => { const t = typeof v, n = t === 'number' || t === 'bigint' || t === 'string' ? Number(v) : 0; return isFin(n) ? n : 0; };
  const markNoTr = (e) => { const g = G.__agPrismThirdPartyGuard; if (g?.markNoTranslate) return g.markNoTranslate(e); if (e?.setAttribute) for (const s of 'translate=no,data-no-translate=true,data-ag-localization-skip=true,data-agy-no-translate=true,data-antigravity-zh-skip=1,data-ag-no-i18n=,data-agi18n-ignore=true'.split(',')) { const p = s.split('='); e.setAttribute(p[0], p[1]); } return e; };

  const REMOTE_TITLE_RE = /\[(SSH|WSL|Dev Container|Codespaces|Tunnel|Remote):\s*([^\]]+)\]/i;
  const LOCAL_URI_RE = /^(?:file:\/\/|[a-z]:[\\/])/i;
  const decUri = (v) => { const s = String(v || '').trim(); try { return s ? decodeURIComponent(s) : ''; } catch { return s; } };
  const BAD_PROTO = /^(?:__proto__|constructor|prototype)$/i;
  const packScope = (pfx, v) => { const c = decUri(v).toLowerCase().replace(/[^a-z0-9._:@]+/g, '-').replace(/^-|-$/g, '').slice(0, 64); return !c || BAD_PROTO.test(c) ? '' : `${pfx}:${c}`; };
  const mkRem = (k, v) => (/^ssh(?:-remote)?$/i.test(k) ? packScope('ssh', v) : BAD_PROTO.test(k) || BAD_PROTO.test(v) ? '' : packScope('remote', `${k.toLowerCase()}-${v}`));
  const extractScopeFromUri = (u) => { const s = decUri(u), q = s.match(/[?&#]remoteAuthority=([^&#\s]+)/i)?.[1], t = (q || s).replace(/^vscode-remote:\/\//i, ''), m = t.match(/^([a-z0-9_-]+)\+([^/&#?\s]+)/i); return !m || (!q && t === s && (!/^(?:ssh-remote|wsl|(?:dev|attached|k8s)-container|codespaces|tunnel|vsonline)$/i.test(m[1]) || !'/?&#'.includes(t[m[0].length] || ''))) ? '' : mkRem(m[1], m[2]); };
  const normalizeScopeKey = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^local$/i.test(s)) return 'local';
    const pm = s.match(/^(ssh|remote):(.+)$/i);
    if (pm) return packScope(pm[1].toLowerCase(), pm[2]);
    const tm = s.match(REMOTE_TITLE_RE);
    return tm ? mkRem(tm[1], tm[2]) : extractScopeFromUri(s);
  };
  const formatScopeBadge = (sc) => (!sc || sc === 'local' ? '' : sc.startsWith('ssh:') ? 'SSH · ' + sc.slice(4) : sc.startsWith('remote:') ? 'Remote' + (sc.slice(7) ? ' · ' + sc.slice(7) : '') : '');
  const eqId = (a, b) => !!(a && b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase());
  const fixRec = (id, r) => {
    if (!r) return r;
    const s = id || r.cascadeId, sp = eqId(r.parentId, s), sr = eqId(r.rootId, s), sc = eqId(r.rootConversationId, s);
    if (!sp && !sr && !sc) return r;
    const o = { ...r };
    if (sp) o.parentId = '';
    if (sr) delete o.rootId;
    if (sc) delete o.rootConversationId;
    if (!o.parentId) o.subagent = false;
    return o;
  };
  // Fallback columns 11–16 cover session scope, 17–21 token metrics, 22 the local API key notice.
  const STUDIO_FB = Object.fromEntries(
    `zh-CN|子代理|Token|蜂群|入|出|额度偏低|余量偏紧|充裕|接下来做什么|，|？|含历史|仅当前|当前|历史|仅本地|包含已删除及离线归档会话的历史用量，用于保持总统计连续|含缓存|不含缓存|不含缓存 Token|统计完整真实消耗（新输入 + 缓存命中 + 输出；缓存读取同样计入额度）|仅统计未命中缓存的新输入与输出（不含缓存读取）|使用本地 Gemini API 密钥时无法查看云端额度
zh-TW|子代理|Token|蜂群|入|出|額度偏低|餘量偏緊|充裕|接下來做什麼|，|？|含歷史|僅當前|當前|歷史|僅本機|包含已刪除及離線封存工作階段的歷史用量，用於維持總統計連續|含快取|不含快取|不含快取 Token|統計完整真實消耗（新輸入 + 快取命中 + 輸出；快取讀取同樣計入額度）|僅統計未命中快取的新輸入與輸出（不含快取讀取）|使用本機 Gemini API 金鑰時無法查看雲端額度
en|subagents|tokens||in|out|Low Quota|Running Low|Healthy|What's up next|||All|Current|Active|History|Local only|Includes usage from deleted and archived sessions to keep totals continuous|Total|Billable|Billable tokens|Includes all tokens (input + cache read + output)|Excludes free cache reads|Local Gemini API key in use. Cloud quotas unavailable.
ja|サブエージェント|トークン||入力|出力|残枠少|残り少なめ|余裕あり|次は何をしますか|、|？|履歴含む|現在のみ|現在|履歴|ローカルのみ|削除済み・アーカイブ済みセッションの履歴使用量を含め、累計を連続して集計します|合計|課金|課金トークン|キャッシュ読込を含む|無料のキャッシュ読込を除外|ローカル Gemini API キーではクラウドの残枠を確認できません
ko|서브에이전트|토큰||입력|출력|할당량 부족|잔여량 적음|여유|다음은 무엇을 할까요|||이력 포함|현재만|현재|이력|로컬만|삭제되거나 보관된 세션의 이력 사용량을 포함해 누적 통계를 연속으로 유지합니다|합계|과금|과금 토큰|캐시 읽기 포함|무료 캐시 읽기 제외|로컬 Gemini API 키로는 클라우드 할당량을 볼 수 없습니다
es|subagentes|tokens||entr.|sal.|Cuota baja|Casi agotada|Óptima|¿Qué hacemos ahora|||Todo|Actuales|Activas|Hist.|Solo local|Incluye el uso de sesiones eliminadas y archivadas para mantener el total continuo|Total|Facturable|Tokens facturables|Incluye lecturas de caché|Excluye lecturas de caché gratuitas|Clave local de Gemini API. Cuotas en la nube no disponibles.
fr|sous-agents|tokens||entr.|sort.|Quota bas|Presque épuisé|Optimal|Que faisons-nous ensuite|| ?|Tout|Actuelles|Actives|Hist.|Local|Inclut l’utilisation des sessions supprimées et archivées pour garder un total continu|Total|Facturé|Jetons facturés|Avec lectures du cache|Hors lectures gratuites du cache|Clé API Gemini locale. Quotas cloud indisponibles.
de|Subagenten|Token||Ein|Aus|Wenig Kontingent|Wird knapp|Reichlich|Was steht als Nächstes an|||Alle|Aktuell|Aktiv|Verlauf|Nur lokal|Umfasst die Nutzung gelöschter und archivierter Sitzungen für eine fortlaufende Gesamtstatistik|Gesamt|Berechnet|Berechnete Token|Inkl. Cache-Lesevorgänge|Ohne kostenlose Cache-Lesevorgänge|Lokaler Gemini-API-Schlüssel. Cloud-Kontingente nicht verfügbar.
tr|alt ajan|token||giriş|çıkış|Düşük Kota|Azalıyor|Yeterli|Sırada ne var|||Tümü|Geçerli|Etkin|Geçmiş|Yalnızca yerel|Toplamların sürekliliğini korumak için silinen ve arşivlenen oturumların kullanımını içerir|Toplam|Ücretli|Ücretli token|Önbellek okuma dahil|Ücretsiz önbellek okuma hariç|Yerel Gemini API anahtarıyla bulut kotaları görünmez.
vi|subagent|token||vào|ra|Quota thấp|Sắp cạn|Dồi dào|Tiếp theo làm gì|||Tất cả|Hiện tại|Đang chạy|Lịch sử|Chỉ cục bộ|Gồm các phiên đã xóa/lưu trữ để giữ tổng liên tục|Tổng|Tính phí|Token tính phí|Gồm lượt đọc bộ nhớ đệm|Trừ lượt đọc bộ nhớ đệm miễn phí|Dùng khóa API Gemini cục bộ nên không xem được hạn mức đám mây.
pt-BR|subagentes|tokens||entr.|saída|Cota Baixa|Acabando|Saudável|O que vem a seguir|||Todas|Atuais|Ativas|Histórico|Apenas local|Inclui sessões excluídas e arquivadas para manter totais contínuos|Total|Cobrável|Tokens cobráveis|Inclui leituras de cache|Exclui leituras de cache gratuitas|Chave local da API Gemini. Cotas na nuvem indisponíveis.
ru|субагентов|токенов||вх.|исх.|Мало квоты|На исходе|В норме|Что дальше|||Все|Текущие|Активные|История|Только локально|Включает удалённые и архивные сессии для непрерывности общей статистики|Всего|Оплач.|Оплачиваемые токены|С чтением кэша|Без бесплатного чтения кэша|С локальным ключом API Gemini облачные квоты недоступны.`.split('\n').map((s) => { const [lang, ...a] = s.split('|'); a[2] ||= 'Swarm'; a[9] ||= ', '; a[10] ||= '?'; return [lang, a]; })
  );
  const hasTok = (r, c) => !!(r?.days && (toNum(r.calls) > 0 || Object.values(r.days).some((d) => d && (toNum(d.total || d.tokens) > 0 || (c && toNum(d.calls) > 0)))));
  const sT = (f, m) => G.setTimeout(f, m), cT = (t) => G.clearTimeout(t);
  const hasPersistedTokens = (r) => hasTok(r), hasRealUsage = (r) => hasPersistedTokens(r) || (!r?._do && hasTok(r, 1)), sleep = (ms) => new Promise((r) => sT(r, ms));
  const recTokSum = (r) => { let t = 0; for (const d of Object.values(r?.days || {})) t += toNum(d?.total || d?.tokens); return t; };
  const getDoc = () => (typeof document < 'u' ? document : null), getWin = () => (typeof window < 'u' ? window : G);
  const loadRuntimeMod = (key, relPath) => G[key] || (typeof require === 'function' ? (() => { try { return require(relPath); } catch { return null; } })() : null);
  const getStoreApi = () => loadRuntimeMod('__agPrismHomeStorage', './src/runtime/home-studio-storage.js');
  const getExpandApi = () => loadRuntimeMod('__agPrismHomeExpand', './src/runtime/home-studio-expand.js');
  const getModelsChartApi = () => loadRuntimeMod('__agPrismHomeModelsChart', './src/runtime/home-studio-models-chart.js');
  const getViewsApi = () => loadRuntimeMod('__agPrismHomeViews', './src/runtime/home-studio-views.js');

  const createHomeStudioPanelController = (cfg) => {
    const { usageCore, storageUsageCacheKey = 'ag-prism:trajRollup.v1', waitTickMs = 120, getHomeLayout, getLang, uiText, getDisplayName, ensureHooks, canMountRealCanvas, setAttrIfChanged, runGuardedMut } = cfg;
    const scOpt = cfg.scopeKey || '', isHostDead = cfg.isDestroyed;
    let disposed = false;
    const isDestroyed = () => disposed || !!isHostDead?.(), usageRecords = new Map(), sessionTitles = new Map(), selectedProjModels = new Set(), replacedGreetings = new Map(), stApi = getStoreApi(), expApi = getExpandApi(), chartApi = getModelsChartApi(), viewsApi = getViewsApi();
    const isColdRec = (id, r) => (stApi ? stApi.isColdId(id, r) : !!r?._cold);
    let usagePending = null, usageHasData = false, modelsExpanded = false, projectsExpanded = false, convsExpanded = false, projectsSubTab = 'workspaces', wasHero = false, localSaveBlocked = false, isExpanded = false, pendingHeroSync = false, lastBridgeOnline = false;
    let lastUsageFetchAt = 0, lastQuotaFetchAt = 0, lastQuotaFailAt = 0, lastQuotaTabTriggerAt = 0, lastManualRefreshAt = 0, lastRetryAt = 0, lastQuotaCooldownUntil = 0, lastOfflineWaitAt = 0, quotaEpoch = 0, quotaBindingSeq = 0, usageDataEpoch = 0, deferredUsageTimer = 0, retryUnlockTimer = 0, heatTipRaf = 0;
    let liveQuotaSnap = null, quotaStatus = null, quotaPending = null, cachedAggData = null, panelSeat = null, panelEl = null, panelBody = null, heatTipEl = null, shownHeatCell = null, pendingHeatCell = null, pendingHeatGrid = null, wsPopEl = null, wsPopCleanup = null;
    const closeWsPop = () => {
      if (wsPopCleanup) { try { wsPopCleanup(); } catch {} wsPopCleanup = null; }
      if (wsPopEl) { try { wsPopEl.remove?.(); } catch {} wsPopEl = null; }
    };
    let bookPick = 0.07, activeTab = 'overview', activeRange = 'all', activeWorkspace = 'all', includeArchived = true, metricMode = 'all', detectedCurrentWorkspace = '', lastPanelRenderKey = '', cachedAggKey = '', lastReduxSig = '', curScope = 'local', focusedModelId = '', focusedTier = null, modelsFocusCtl = null, escBound = false;
    const onEscKey = (ev) => {
      if (ev?.key === 'Escape' && focusedModelId) {
        modelsFocusCtl?.escape();
      }
    };
    const syncEscListener = (want) => {
      const target = getDoc() || getWin();
      if (want && !escBound && isFn(target?.addEventListener)) {
        target.addEventListener('keydown', onEscKey);
        escBound = true;
      } else if (!want && escBound && isFn(target?.removeEventListener)) {
        target.removeEventListener('keydown', onEscKey);
        escBound = false;
      }
    };
    const scopePrefKey = 'ag-prism:homeSessionScope.v1', tokenScopePrefKey = 'agCs.homeTokenScope.v1', HC = 'ag-cs-home-', QC = 'ag-cs-quota-';
    const normStudioLang = (l) => G.__agCsI18nCore?.normalizeLanguage?.(l, 'en') || usageCore?.resolveLang?.(l) || (STUDIO_FB[l] ? l : 'en');
    const studioFb = (l) => STUDIO_FB[normStudioLang(l)] || STUDIO_FB.en;
    const mk = (tag, cls, txt, attrs) => {
      if (txt && typeof txt === 'object') { attrs = txt; txt = null; }
      const e = getDoc().createElement(tag);
      if (cls) e.className = cls;
      if (txt != null) e.textContent = txt;
      if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
      return e;
    };
    const sp = (c, t, a) => mk('span', c, t, a), dv = (c, t, a) => mk('div', c, t, a);
    const bt = (c, t, fn, a) => { const e = mk('button', c, t, a); e.type = 'button'; e.addEventListener('click', fn); return e; };
    const ap = (p, ...cs) => { for (const c of cs) if (c) p.appendChild(c); return p; };
    const mkSv = (d, t, a) => { const n = d.createElementNS('http://www.w3.org/2000/svg', t); for (let i = 0; i < a.length; i += 2) n.setAttribute(a[i], a[i + 1]); return n; };
    const setArch = (r, on) => { const o = { ...r }; if (on) o.archived = true; else delete o.archived; return o; };
    const scopeStorageKey = (sc) => (sc && sc !== 'local' ? `${storageUsageCacheKey}:${sc}` : storageUsageCacheKey);
    const wsUrisOf = (s) => {
      const o = [], tm = s?.trajectoryMetadata;
      for (const w of [...(s?.workspaces || tm?.workspaces || []), s?.workspaceUri, s?.workspacePath, tm?.workspaceUri]) {
        const u = String(typeof w === 'string' ? w : w?.workspaceFolderAbsoluteUri || w?.gitRootAbsoluteUri || w?.uri || w?.path || '').trim();
        if (u && !o.includes(u) && o.length < 4) o.push(u);
      }
      return o;
    };
    const detectScope = (entries, st, bScope) => {
      const w = getWin(), d = getDoc() || w?.document, bn = normalizeScopeKey(bScope);
      for (const c of [scOpt, w?.__agPrismScopeKey, bn, w?.location?.href, d?.title, st?.remoteAuthority, st?.workspace?.uri, st?.workspaceUri]) {
        const sc = normalizeScopeKey(c);
        if (sc && sc !== 'local') return sc;
      }
      if (bn === 'local') return 'local';
      let rem = '', rc = 0, lc = 0;
      for (const [, sum] of entries || []) {
        let rh = '', lh = false;
        for (const u of wsUrisOf(sum)) { const sc = extractScopeFromUri(u); if (sc) { rh = sc; break; } if (LOCAL_URI_RE.test(u)) lh = true; }
        if (rh) { rem ||= rh; rc++; } else if (lh) lc++;
      }
      return rem && rc >= lc ? rem : 'local';
    };
    try { const st = ensureHooks?.()?.store?.getState?.(), ss = st?.trajectorySummaries?.summaries; curScope = detectScope(ss ? Object.entries(ss) : null, st, ''); } catch { curScope = detectScope(null, null, ''); }
    const syncScopeAttr = (sc) => { try { const de = getDoc()?.documentElement; if (de) sc && sc !== 'local' ? setAttrIfChanged(de, 'data-ag-prism-scope', sc) : de.removeAttribute?.('data-ag-prism-scope'); } catch {} };
    syncScopeAttr(curScope);

    const getLs = () => typeof localStorage < 'u' && localStorage;
    try { if (getLs()?.getItem(scopePrefKey) === 'active') includeArchived = false; if (getLs()?.getItem(tokenScopePrefKey) === 'billable') metricMode = 'billable'; } catch {}
    isExpanded = !!expApi?.readExpandedPref?.(getLs());
    const needsQuotaUi = () => activeTab === 'quotas' || (activeTab === 'overview' && isExpanded);
    const cacheStore = stApi?.createScopeCacheStore?.(
      usageRecords, scopeStorageKey, fixRec, hasRealUsage, isDestroyed,
      () => { usageHasData = true; usageDataEpoch += 1; cachedAggKey = ''; if (panelEl?.isConnected) renderHomePanel(); }
    ) || null;
    const loadScopeCache = (sc) => {
      if (cacheStore) { usageHasData = cacheStore.l(sc, () => curScope); if (usageHasData) usageDataEpoch += 1; }
      else { usageRecords.clear(); usageHasData = false; }
    };
    loadScopeCache(curScope);

    let qGen = 0, qCtx;
    const RETRY_COOLDOWN_MS = 3000;
    const clearRetryTimer = () => { if (retryUnlockTimer) { cT(retryUnlockTimer); retryUnlockTimer = 0; } };
    const isDegradedQuota = (s) => !!(s && (s.connection === 'degraded' || s.stale));
    const clearQuota = (ctx) => { clearRetryTimer(); qCtx = ctx; quotaEpoch++; liveQuotaSnap = quotaStatus = quotaPending = null; lastQuotaFetchAt = lastQuotaFailAt = lastManualRefreshAt = lastRetryAt = 0; return ++qGen; };
    const switchScope = (next) => {
      const norm = normalizeScopeKey(next) || 'local';
      if (norm === curScope) return false;
      clearQuota();
      cacheStore?.x();
      curScope = norm; localSaveBlocked = false; syncScopeAttr(curScope);
      activeWorkspace = 'all'; detectedCurrentWorkspace = cachedAggKey = lastPanelRenderKey = lastReduxSig = ''; lastUsageFetchAt = 0; pendingHeroSync = true; cachedAggData = null; usageDataEpoch += 1;
      loadScopeCache(curScope);
      return true;
    };

    const mkD = () => cacheStore?.m();
    const putRec = (id, r) => { usageRecords.set(id, r); mkD(); };
    const flushUsageCacheNow = () => cacheStore?.f(curScope, localSaveBlocked, lastUsageFetchAt);
    const saveUsageCache = () => cacheStore?.s(() => [curScope, localSaveBlocked, lastUsageFetchAt]);
    if (cacheStore?.d()) saveUsageCache();

    const toSec = (n, o, iso) => toNum(n || o?.seconds) || (typeof (o = typeof o === 'string' ? o : iso) === 'string' ? Math.floor((Date.parse(o) || 0) / 1000) : 0);
    const pickStr = (a, b, c) => String(a || b || c || '').trim();
    const extractMeta = (sum, id) => {
      const tm = sum?.trajectoryMetadata, s = pickStr(id, sum?.id, sum?.cascadeId);
      const workspace = usageCore?.extractWorkspaceId ? usageCore.extractWorkspaceId(sum) : String(sum?.workspace || '');
      const dp = pickStr(tm?.parentConversationId, sum?.parentConversationId, sum?.parentId), rp = pickStr(tm?.rootConversationId, sum?.rootConversationId, sum?.rootId);
      const parentId = dp && !eqId(dp, s) ? dp : rp && s && !eqId(rp, s) ? rp : '';
      return { workspace, u: wsUrisOf(sum), parentId, subagent: !!(parentId || usageCore?.isSubagentSummary?.(sum, s) || (sum?.subagent && !(eqId(dp, s) || (!dp && eqId(rp, s))))), lastModifiedSec: toSec(sum?.lastModifiedSec, sum?.lastModifiedTime, sum?.modifiedAt), createdSec: toSec(sum?.createdSec, sum?.createdTime, sum?.createdAt), stepCount: toNum(sum?.stepCount ?? sum?.steps ?? 0) };
    };
    const advanceCachedCursor = (prev, id, sum, defer) => {
      const m = extractMeta(sum, id), p = fixRec(id, prev), base = { stepCount: m.stepCount, lastModifiedSec: m.lastModifiedSec, workspace: m.workspace || p?.workspace || '', parentId: m.parentId || p?.parentId || '', ...(defer ? { _do: 1 } : null) };
      if (p?.days && hasPersistedTokens(p)) return setArch({ ...p, ...base, subagent: !!(p.subagent || m.subagent) }, false);
      return { cascadeId: String(id || ''), gmCount: 0, subagent: m.subagent, calls: 0, days: {}, ...base };
    };
    const detectCurrentWorkspaceName = (entries) => {
      try {
        const t = getDoc()?.title, c = t && String(t).replace(REMOTE_TITLE_RE, ' ').split(/\s+[-—|]\s+/).map((s) => s.trim()).find((p) => p && !/antigravity/i.test(p) && p.length <= 64);
        if (c && /^[a-zA-Z0-9._\-\u4e00-\u9fa5]+$/.test(c)) return c;
      } catch {}
      let latestSec = 0, latestWs = '';
      for (const [eid, sum] of entries || []) { const m = extractMeta(sum, eid); if (!m.subagent && m.workspace && m.lastModifiedSec >= latestSec) { latestSec = m.lastModifiedSec; latestWs = m.workspace; } }
      return latestWs;
    };
    const inCooldown = (at, ms, now = Date.now()) => at > 0 && now >= at && now - at < ms;
    const hasUsableQuotas = (snap) => Array.isArray(snap?.groups) && snap.groups.some((g) => g && (!usageCore?.quotaWindows || usageCore.quotaWindows(g).length > 0));
    const withTimeout = (fn, ms, onT) => new Promise((res) => {
      let s = 0, t = sT(() => { try { onT?.(); } catch {} done(null); }, ms);
      const done = (v) => { if (!s) { s = 1; cT(t); res(v); } };
      Promise.resolve().then(fn).then((v) => done(v || null), () => done(null));
    });
    const callPrismMetricsBinding = (win, input) => {
      const k = '__agPrismMetricsResolve', reqId = 8e8 + (++quotaBindingSeq), prev = win[k];
      let cb, done, restore = () => { if (!done && (done = 1) && win[k] === cb) prev ? (win[k] = prev) : delete win[k]; };
      return withTimeout(() => new Promise((res) => {
        win[k] = cb = (id, p) => (id === reqId ? (restore(), res(p && typeof p === 'object' ? p : null)) : isFn(prev) && prev(id, p));
        try { win.__agPrismMetricsCall(JSON.stringify({ id: reqId, input })); } catch { restore(); res(null); }
      }), 10500, restore);
    };

    const isTelOffNow = () => getDoc()?.documentElement?.getAttribute?.('data-ag-cs-telemetry') === 'off';
    const isRetryCooldown = (now = Date.now()) => inCooldown(lastRetryAt, RETRY_COOLDOWN_MS, now);
    const armRetryUnlock = () => {
      clearRetryTimer();
      const rem = lastRetryAt > 0 ? RETRY_COOLDOWN_MS - (Date.now() - lastRetryAt) : 0;
      if (rem > 0) { retryUnlockTimer = sT(() => { retryUnlockTimer = 0; if (!isDestroyed() && needsQuotaUi()) renderHomePanel(true); }, rem + 15); retryUnlockTimer?.unref?.(); }
    };
    const getEffectiveQuotaStatus = () => expApi?.resolveEffectiveQuotaStatus?.(liveQuotaSnap, quotaStatus, isTelOffNow(), hasUsableQuotas(liveQuotaSnap)) ?? quotaStatus;

    const hasExpiredQuotaWindow = (snap) => Array.isArray(snap?.groups) && snap.groups.some((g) => ['5h', 'weekly'].some((k) => {
      const w = g?.windows?.[k];
      if (!w || w.available === false || w.disabled === true) return false;
      const ms = typeof w.resetAt === 'string' ? Date.parse(w.resetAt) : NaN;
      return w.expired === true || (Number.isFinite(ms) && ms <= Date.now());
    }));
    const refreshLiveTelemetrySnapshot = (force = false, opts = null) => {
      if (isDestroyed()) return liveQuotaSnap;
      const win = getWin(), qk = 'quotaContext', chk = (c) => (c && c !== qCtx ? clearQuota(c) : qGen);
      let gen = chk(win.__agPrismMetricsLast?.[qk]);
      if (quotaPending) return quotaPending;
      const isLoc = curScope === 'local', isForce = !!(force || opts?.manual), isDegradedSnap = isDegradedQuota(liveQuotaSnap), telOff = isTelOffNow();
      const freshCooldownMs = hasExpiredQuotaWindow(liveQuotaSnap) ? 15000 : 45000;
      if (!isForce && ((liveQuotaSnap && !isDegradedSnap && inCooldown(lastQuotaFetchAt, freshCooldownMs)) || (!opts?.ignoreFailCooldown && !(quotaStatus?.kind === 'disabled' && !telOff) && inCooldown(lastQuotaFailAt, 15000)))) return liveQuotaSnap;
      let settled = false;
      const p = (async () => {
        let ok = 0, snap = null, diagSnap = null, hasBr = false;
        try {
          const isManualForce = !!opts?.manualQuotaForceRefresh;
          const req = { conversationId: null, force: isForce, quotaRefresh: !!(opts?.quotaRefresh ?? isForce), ...(isManualForce ? { manualQuotaForceRefresh: true } : {}), selectLatest: false };
          const host = win.agPulseHost, hm = isFn(host?.getMetrics) && host.getMetrics, isPH = !!host?.__prismFallback, mb = win.__agPrismMetricsBridge, br = isFn(mb?.getMetrics) && mb, mc = isFn(win.__agPrismMetricsCall), tel = win.__agPrismTelemetry;
          hasBr = Boolean(hm || br || mc || isFn(tel?.refresh));
          const pick = (v) => { if (v && typeof v === 'object') { diagSnap = v; if (v[qk] || hasUsableQuotas(v) || v.isUsingLocalGeminiApiKey === true || v.connection === 'disabled') snap = v; } };
          const wt = (fn, ms) => withTimeout(fn, ms).then(pick), callHm = (ms) => wt(() => host.getMetrics(req), ms);
          if (isLoc && hm && !isPH && (!qGen || telOff || !(br || mc))) await callHm(3000);
          if (!snap && !telOff) {
            if (isPH && hm) await callHm(10500);
            else if (br) await wt(() => br.getMetrics(req), 10500);
            else if (mc) pick(await callPrismMetricsBinding(win, req));
            else if (!hm && isFn(tel?.refresh)) await wt(() => tel.refresh(), 4500);
            if (!snap && !qGen && isLoc) pick(tel?.getLatestSnapshot?.());
          }
          if (gen !== qGen || isDestroyed()) return liveQuotaSnap;
          const eff = snap || diagSnap, prevCtx = qCtx, okQ = hasUsableQuotas(eff);
          gen = chk(eff?.[qk]);
          if (prevCtx && eff?.[qk] && eff[qk] !== prevCtx) lastQuotaCooldownUntil = 0;
          if (isManualForce && eff?.quotaCooldownMs > 0) lastQuotaCooldownUntil = Date.now() + eff.quotaCooldownMs;
          else if (isManualForce && okQ && !isDegradedQuota(eff)) lastQuotaCooldownUntil = Date.now() + 60000;
          const nextSt = expApi?.classifyQuotaStatus?.(eff, telOff, hasBr, okQ) ?? null;
          if (okQ || eff?.isUsingLocalGeminiApiKey === true) {
            liveQuotaSnap = eff; quotaStatus = nextSt; lastQuotaFailAt = lastRetryAt = 0; clearRetryTimer(); quotaEpoch++; ok = 1;
            if (isDegradedQuota(eff)) lastQuotaFetchAt = lastManualRefreshAt = 0; else lastQuotaFetchAt = Date.now();
          } else {
            if (!hasUsableQuotas(liveQuotaSnap)) { quotaStatus = nextSt; quotaEpoch++; }
            if (nextSt?.kind === 'disabled' || nextSt?.kind === 'empty') { lastQuotaFailAt = lastRetryAt = 0; clearRetryTimer(); ok = 1; }
          }
        } catch {
          if (gen === qGen && !hasUsableQuotas(liveQuotaSnap)) { quotaStatus = { kind: 'error', connection: 'offline', error: '' }; quotaEpoch++; }
        }
        finally { settled = true; if (gen === qGen) { if (!ok) { lastQuotaFailAt = Date.now(); lastManualRefreshAt = 0; if (isRetryCooldown()) armRetryUnlock(); } quotaPending = null; if (!isDestroyed() && needsQuotaUi()) renderHomePanel(); } }
        return liveQuotaSnap;
      })();
      if (!settled) { quotaPending = p; if (needsQuotaUi()) renderHomePanel(); }
      return p;
    };

    const scheduleUsageRollupRefresh = (delayMs = 1800) => {
      if (isDestroyed() || getHomeLayout() !== 'studio') return;
      if (!usageHasData && !canMountRealCanvas(getDoc()?.body)) { void refreshUsageRollup(false); return; }
      if (deferredUsageTimer) return;
      const onHome = () => !isDestroyed() && getDoc()?.querySelector('.agy-home') && getHomeLayout() === 'studio';
      deferredUsageTimer = sT(() => {
        deferredUsageTimer = 0;
        if (!onHome()) return;
        const run = () => { if (onHome()) void refreshUsageRollup(false); };
        if (usageHasData && isFn(G.requestIdleCallback)) G.requestIdleCallback(run, { timeout: 2200 });
        else run();
      }, usageHasData ? Math.max(400, delayMs) : 80);
    };

    const inspectReduxDelta = (reduxSums) => {
      let cnt = 0, stepSum = 0, maxMod = 0, newer = false;
      for (const id in reduxSums) {
        const s = reduxSums[id];
        if (!s) continue;
        cnt += 1;
        const sc = toNum(s.stepCount ?? s.steps ?? 0), lm = toSec(s.lastModifiedSec, s.lastModifiedTime, s.modifiedAt);
        stepSum += sc;
        if (lm > maxMod) maxMod = lm;
        const cur = usageRecords.get(id);
        if (!cur || sc > toNum(cur.stepCount) || lm > toNum(cur.lastModifiedSec)) newer = true;
      }
      const sig = `${cnt}:${stepSum}:${maxMod}`;
      return { sig, changed: newer || Boolean(lastReduxSig && sig !== lastReduxSig) };
    };

    const refreshUsageRollup = (force = false) => {
      if (isDestroyed() || !usageCore) return Promise.resolve();
      const h = ensureHooks(), st = h?.store?.getState?.() || {}, reduxSums = st.trajectorySummaries?.summaries || {};
      const scope = detectScope(Object.entries(reduxSums), st);
      if (usagePending?.scope === scope) return usagePending.promise;
      const job = usagePending = { scope };
      job.promise = runRollup(job, force, h, st, reduxSums).finally(() => { if (usagePending === job) usagePending = null; });
      return job.promise;
    };
    const runRollup = async (job, force, h, st, reduxSums) => {
      switchScope(job.scope);
      const liveSnapProm = refreshLiveTelemetrySnapshot(force);
      if (!h) { if (!usageHasData) { usageHasData = true; renderHomePanel(); } return; }
      const now = Date.now(), win = getWin(), usageBridge = win?.__agPrismUsageBridge;
      const bridgeOnlineNow = !!usageBridge?.isOnline?.(), reduxDelta = inspectReduxDelta(reduxSums);
      const needFreshSync = pendingHeroSync || (bridgeOnlineNow && !lastBridgeOnline) || (bridgeOnlineNow && reduxDelta.changed);
      if (!force && usageHasData && !needFreshSync && now - lastUsageFetchAt < 60000) return;

      if (!usageHasData && canMountRealCanvas(getDoc()?.body) && usageBridge && !usageBridge.isOnline?.() && !inCooldown(lastOfflineWaitAt, 15000)) {
        const wTick = Math.max(5, toNum(waitTickMs) || 120);
        renderHomePanel();
        for (let w = 0; w < 10 && !isDestroyed() && !usageBridge.isOnline?.(); w++) await sleep(wTick);
        if (isDestroyed() || usagePending !== job) return;
        if (usageBridge.isOnline?.()) !liveQuotaSnap && refreshLiveTelemetrySnapshot(true, { ignoreFailCooldown: true });
        else lastOfflineWaitAt = Date.now();
      }

      const sumsMap = new Map();
      for (const id in reduxSums) if (reduxSums[id]) sumsMap.set(id, reduxSums[id]);
      let seededCache = false, bridgeScopeKey = '', bridgeRecs = null, listed = false, canPrune = false;
      const bridgeOnline = !!usageBridge?.isOnline?.();
      if (bridgeOnline && isFn(usageBridge.listSummaries)) {
        try {
          const sr = await usageBridge.listSummaries(8000);
          const bs = sr?.ok === true && sr.summaries;
          if (!bs || typeof bs !== 'object') throw new Error('summary unavailable');
          const bList = Array.isArray(bs) ? bs : Object.entries(bs).map(([k, v]) => ({ id: k, ...v }));
          for (const it of bList) {
            const sid = String(it?.id || it?.cascadeId || '').trim();
            if (!sid) throw new Error('invalid summary');
            if (!sumsMap.has(sid)) sumsMap.set(sid, it);
            else {
              const cur = { ...sumsMap.get(sid) }, im = extractMeta(it, sid), cm = extractMeta(cur, sid);
              if (it.workspace && !cur.workspace && !cur.workspaces) cur.workspace = it.workspace;
              if (im.u.length && !cur.workspaces) cur.workspaces = im.u;
              if (im.parentId && !cm.parentId) cur.parentId = im.parentId;
              if (it.dbMtimeSec > 0) cur.dbMtimeSec ||= it.dbMtimeSec;
              if (it.dbSize > 0) cur.dbSize ||= it.dbSize;
              if (it.diskUnchanged) cur.diskUnchanged = true;
              if (!cm.stepCount && im.stepCount > 0) cur.stepCount = im.stepCount;
              sumsMap.set(sid, cur);
            }
          }
          if (typeof sr.scopeKey === 'string') bridgeScopeKey = normalizeScopeKey(sr.scopeKey);
          listed = true;
          canPrune = !sr.incomplete;
          if (Array.isArray(sr.records)) bridgeRecs = canPrune ? sr.records : sr.records.filter(r => !r?.archived);
        } catch { /* Retain the last good snapshot while the bridge recovers. */ }
      } else if (!liveQuotaSnap) { try { await liveSnapProm; } catch {} }
      if (isDestroyed() || usagePending !== job) return;

      const resolvedScope = detectScope([...sumsMap], st, bridgeScopeKey);
      if (switchScope(resolvedScope)) void refreshLiveTelemetrySnapshot(force);
      if (listed) { lastUsageFetchAt = now; pendingHeroSync = false; }
      else if (bridgeOnline) pendingHeroSync = true;
      if (canPrune && cacheStore?.c(bridgeRecs)) seededCache = true;
      for (const hit of bridgeRecs || []) {
        if (!hit?.id || !hit.record?.days) continue;
        const cur = usageRecords.get(hit.id);
        let cr = fixRec(hit.id, hit.record);
        if (hit.forkSliced && !cr.forkSliced) cr = { ...cr, forkSliced: 1 };
        if (!!hit.archived !== !!cr.archived) cr = setArch(cr, !!hit.archived);
        const curDayN = Object.keys(cur?.days || {}).length, nextDayN = Object.keys(cr.days || {}).length;
        const forkHeal = Boolean(cur && cr.forkSliced && !cur.forkSliced);
        const hasUsageUpgrade = Boolean(cur && (forkHeal || (hasRealUsage(cr) && (cur._do || !hasRealUsage(cur) || toNum(cr.stepCount) > toNum(cur.stepCount) || toNum(cr.lastModifiedSec) > toNum(cur.lastModifiedSec) || recTokSum(cr) > recTokSum(cur) || toNum(cr.calls) > toNum(cur.calls) || nextDayN > curDayN))));
        if (!cur || fixRec(hit.id, cur) !== cur || !!cur.archived !== !!cr.archived || hasUsageUpgrade) { putRec(hit.id, cr); seededCache = true; }
      }

      for (const c of (curScope === 'local' && liveQuotaSnap?.conversations) || []) if (c?.id && !sumsMap.has(c.id)) sumsMap.set(c.id, { stepCount: toNum(c.steps), subagent: !!c.subagent, parentId: c.parentConversationId, rootId: c.rootConversationId, workspace: c.workspace, modifiedAt: c.modifiedAt });
      const entries = [...sumsMap], rawTitle = String((getDoc() || win?.document)?.title || '').trim();
      localSaveBlocked = curScope === 'local' && !!(usageBridge && !bridgeOnline) && (!rawTitle || /^antigravity$/i.test(rawTitle)) && ![scOpt, win?.__agPrismScopeKey, bridgeScopeKey].some(normalizeScopeKey) && !entries.some(([, s]) => wsUrisOf(s).some((u) => LOCAL_URI_RE.test(u)));
      detectedCurrentWorkspace = detectCurrentWorkspaceName(entries) || detectedCurrentWorkspace;
      if (!entries.length) { usageHasData = true; lastBridgeOnline = bridgeOnline; lastReduxSig = reduxDelta.sig; if (seededCache || cacheStore?.h()) { mkD(); usageDataEpoch += 1; saveUsageCache(); } renderHomePanel(); return; }

      const presentIds = new Set(), mergeMeta = (o, m) => ({ ...o, workspace: o.workspace || m.workspace || '', parentId: o.parentId || m.parentId || '' });
      let patchedMeta = seededCache || !!cacheStore?.h(), deletedAny = false;
      for (const [id, sum] of entries) {
        presentIds.add(id);
        const sTitle = String(sum?.title || sum?.summary || sum?.trajectoryMetadata?.summary || '').trim();
        if (sTitle) sessionTitles.set(id, sTitle);
        if (sum?.dormant) continue;
        const m = extractMeta(sum, id), c = usageRecords.get(id);
        if (c && hasRealUsage(c)) {
          const nc = fixRec(id, c);
          if (nc !== c || nc.archived || (m.subagent && !nc.subagent) || (m.workspace && !nc.workspace) || (m.parentId && !nc.parentId)) {
            putRec(id, setArch(mergeMeta({ ...nc, subagent: !!(nc.subagent || m.subagent) }, m), false));
            patchedMeta = true;
          }
        } else if (!c || c.archived || (c._do && Object.keys(c.days || {}).length > 0) || toNum(c.stepCount) !== m.stepCount || toNum(c.lastModifiedSec) !== m.lastModifiedSec || (m.subagent && !c.subagent) || (m.workspace && !c.workspace) || (m.parentId && !c.parentId)) {
          putRec(id, advanceCachedCursor(c, id, sum, true));
          patchedMeta = true;
        }
      }
      if (canPrune && entries.length) {
        for (const oldId of [...usageRecords.keys()]) {
          if (presentIds.has(oldId)) continue;
          const oldRec = usageRecords.get(oldId);
          if (isColdRec(oldId, oldRec)) continue;
          if (oldRec?.subagent && oldRec?.parentId && presentIds.has(oldRec.parentId)) { if (oldRec.archived) { putRec(oldId, setArch(oldRec, false)); patchedMeta = true; } continue; }
          if (hasPersistedTokens(oldRec)) { if (!oldRec.archived) { putRec(oldId, setArch(oldRec, true)); patchedMeta = true; } continue; }
          usageRecords.delete(oldId); deletedAny = true; mkD();
        }
      }
      if (deletedAny || patchedMeta) { mkD(); usageDataEpoch += 1; }
      usageHasData = true;
      lastBridgeOnline = bridgeOnline;
      lastReduxSig = reduxDelta.sig;
      if (patchedMeta || deletedAny) saveUsageCache();
      renderHomePanel();
    };

    const syncGreeting = (inHero) => {
      if (inHero && !wasHero) { if (!usageHasData) bookPick = Math.random(); pendingHeroSync = true; if (getHomeLayout() === 'studio') scheduleUsageRollupRefresh(usageHasData ? 500 : 1800); }
      else if (!inHero && deferredUsageTimer) deferredUsageTimer = (cT(deferredUsageTimer), 0);
      wasHero = !!inHero;
      const h1 = getDoc()?.querySelector('[data-testid="home-greeting"] h1');
      if (!h1) return;
      if (getHomeLayout() !== 'studio') {
        h1.removeAttribute('data-ag-no-i18n');
        const orig = replacedGreetings.get(h1);
        if (orig) { if (h1.textContent !== orig.host) h1.textContent = orig.host; replacedGreetings.delete(h1); }
        return;
      }
      const name = getDisplayName(), fb = studioFb(getLang()), target = fb[8] + (name ? fb[9] + name : '') + fb[10];
      setAttrIfChanged(h1, 'data-ag-no-i18n', '');
      if (h1.textContent !== target) {
        const prev = replacedGreetings.get(h1);
        replacedGreetings.set(h1, { host: prev && h1.textContent === prev.written ? prev.host : h1.textContent || '', written: target });
        h1.textContent = target;
      }
    };
    const restoreGreetings = () => { for (const [el, rec] of replacedGreetings) { el.removeAttribute('data-ag-no-i18n'); if (el.isConnected && el.textContent === rec.written) el.textContent = rec.host; } replacedGreetings.clear(); };
    const useAnchorTip = () => { try { return !!(getWin()?.CSS || G.CSS)?.supports?.('anchor-name', '--a'); } catch { return false; } };
    const hideHeatTip = () => {
      shownHeatCell?.style?.removeProperty?.('anchor-name');
      shownHeatCell = pendingHeatCell = null;
      if (heatTipRaf && isFn(G.cancelAnimationFrame)) heatTipRaf = (G.cancelAnimationFrame(heatTipRaf), 0);
      if (heatTipEl) { heatTipEl.removeAttribute('data-shown'); try { heatTipEl.hidePopover?.(); } catch {} }
    };
    const flushHeatTip = () => {
      heatTipRaf = 0;
      const cell = pendingHeatCell, grid = pendingHeatGrid, tipText = cell?.isConnected !== false && grid && heatTipEl ? cell.getAttribute('data-tip') : '';
      if (!tipText) return;
      const prev = shownHeatCell, anchor = useAnchorTip() && cell.style?.setProperty;
      shownHeatCell = cell;
      let tf = '';
      if (!anchor) {
        const gW = grid.clientWidth || 480, gH = grid.clientHeight || 96, cL = cell.offsetLeft || 0, cT = cell.offsetTop || 0, cW = cell.offsetWidth || 10, cH = cell.offsetHeight || 10;
        const estW = Math.max(88, Math.min(240, tipText.length * 6.8 + 18)), left = Math.min(Math.max(cL + (cW - estW) * 0.5, 0), Math.max(0, gW - estW)), bH = gH - cT - cH, top = bH > cT && bH >= 30 ? cT + cH + 6 : cT - 30;
        tf = `translate3d(${Math.round(left)}px,${Math.round(top)}px,0)`;
      }
      runGuardedMut(() => {
        const sa = (k, v) => setAttrIfChanged(heatTipEl, k, v);
        if (anchor) {
          if (prev && prev !== cell) prev.style?.removeProperty?.('anchor-name');
          cell.style.setProperty('anchor-name', '--ag-heat-cell');
          sa('data-ag-anchor', '1'); sa('popover', 'manual');
        } else heatTipEl.style.transform = tf;
        if (heatTipEl.textContent !== tipText) heatTipEl.textContent = tipText;
        sa('data-shown', 'true');
        if (anchor) try { if (!heatTipEl.matches?.(':popover-open')) heatTipEl.showPopover?.(); } catch {}
      });
    };
    const showHeatTip = (cell, grid) => {
      if (!cell || !heatTipEl || cell === shownHeatCell) return;
      pendingHeatCell = cell; pendingHeatGrid = grid;
      if (isFn(G.requestAnimationFrame)) heatTipRaf ||= G.requestAnimationFrame(flushHeatTip);
      else flushHeatTip();
    };
    const parkPanelSeat = () => { hideHeatTip(); expApi?.cancelPanelAnim?.(panelEl, getWin()); panelSeat?.parentElement?.removeChild(panelSeat); };
    const unmountPanelSeat = () => { if (deferredUsageTimer) deferredUsageTimer = (cT(deferredUsageTimer), 0); parkPanelSeat(); panelSeat = panelEl = panelBody = heatTipEl = null; lastPanelRenderKey = ''; };
    const ensurePanelSeat = () => {
      if (getHomeLayout() !== 'studio') { unmountPanelSeat(); return null; }
      const d = getDoc(), st = d?.head && d.getElementById(STUDIO_STYLE_ID), css = (chartApi?.MODELS_CHART_CSS || '') + (expApi?.EXPAND_CSS || '') + (viewsApi?.VIEWS_CSS || '') + '.ag-cs-quota-apikey-note{padding:8px 10px;border-radius:6px;border:1px solid var(--_kb);background:var(--_k1);color:var(--muted-foreground);font-size:11.5px;line-height:1.45}';
      if (d?.head && (!st || st.textContent !== css)) runGuardedMut(() => { if (st) st.textContent = css; else { const s = mk('style', '', css, { 'data-ag-owned': '1' }); s.id = STUDIO_STYLE_ID; ap(d.head, s); } });
      const home = d?.querySelector('.agy-home');
      if (!home) { parkPanelSeat(); return null; }
      const greeting = home.querySelector('[data-testid="home-greeting"]');
      if (!greeting?.parentElement) return null;
      if (!panelBody) { panelSeat = markNoTr(dv(HC + 'panel-seat', { 'data-ag-owned': '1' })); panelEl = mk('section', HC + 'panel'); panelBody = dv(HC + 'panel-body'); ap(panelSeat, panelEl); }
      expApi?.syncExpandedAttrs?.(panelSeat, panelEl, isExpanded);
      if (panelBody.parentElement !== panelEl) ap(panelEl, panelBody);
      if (!panelSeat.isConnected || panelSeat.parentElement !== greeting.parentElement || panelSeat.previousSibling !== greeting) greeting.parentElement.insertBefore(panelSeat, greeting.nextSibling);
      return panelBody;
    };

    const dAct = (k, v, on) => (on ? { [k]: v, 'data-active': '' } : { [k]: v });
    const syncQuotaNow = (ev) => {
      if (ev && ev.isTrusted === false) return;
      const now = Date.now();
      if (quotaPending || inCooldown(lastManualRefreshAt, 5000, now)) return;
      lastManualRefreshAt = lastQuotaTabTriggerAt = now;
      void refreshLiveTelemetrySnapshot(true, { quotaRefresh: true, manualQuotaForceRefresh: true });
    };
    const retryQuotaNow = (ev) => {
      if (ev && ev.isTrusted === false) return;
      const now = Date.now();
      if (quotaPending || isRetryCooldown(now)) return;
      lastRetryAt = lastQuotaTabTriggerAt = now;
      void refreshLiveTelemetrySnapshot(true, { quotaRefresh: true, ignoreFailCooldown: true, manual: true });
    };
    const warmQuotaSnap = (opts = null) => {
      const isForce = !!(opts?.force), needFresh = isForce || !liveQuotaSnap || isDegradedQuota(liveQuotaSnap) || hasExpiredQuotaWindow(liveQuotaSnap);
      if (needFresh && (isForce || !inCooldown(lastQuotaTabTriggerAt, 20000))) {
        lastQuotaTabTriggerAt = Date.now();
        void refreshLiveTelemetrySnapshot(isForce, { quotaRefresh: true, ignoreFailCooldown: true });
      }
    };

    const quotaCooldownSec = () => Math.max(0, Math.ceil((lastQuotaCooldownUntil - Date.now()) / 1000));
    const renderQuotasView = (panel, lang, ui) => {
      const fmtTok = (n) => usageCore.formatCompactTokens(n, lang), qWin = usageCore.quotaWindows, wrap = dv(QC + 'wrap', isDegradedQuota(liveQuotaSnap) ? { 'data-quota-stale': '1' } : null);
      const es = expApi?.getExpandStrings?.(lang), qFb = studioFb(lang), cdSec = quotaCooldownSec(), baseLbl = ui.refreshBtnTitle || 'Refresh', btnLbl = cdSec > 0 ? `${baseLbl} (${cdSec}s)` : baseLbl;
      const refreshBtn = bt(QC + 'refresh', quotaPending ? ui.thinkingEllipsis || 'Loading…' : btnLbl, syncQuotaNow, cdSec > 0 ? { 'data-quota-cooldown': String(cdSec), title: btnLbl } : { title: baseLbl });
      refreshBtn.disabled = !!quotaPending;
      ap(wrap, ap(dv(QC + 'toolbar'), sp('', es?.pools || 'Quotas'), refreshBtn));
      const effStatus = getEffectiveQuotaStatus();
      const apiKeyNote = liveQuotaSnap?.isUsingLocalGeminiApiKey === true ? dv(QC + 'apikey-note', ui.localApiKeyHint || qFb[22], { 'data-local-api-key': '1', 'data-quota-state': 'local-api-key' }) : null;
      const groups = (liveQuotaSnap?.groups || []).filter((g) => g && (!qWin || qWin(g).length > 0));
      if (!groups.length) {
        const emptyNode = apiKeyNote || (expApi?.renderQuotaEmptyState
          ? expApi.renderQuotaEmptyState(getDoc(), { liveQuotaSnap, quotaStatus: effStatus, quotaPending, retryCooldown: isRetryCooldown(), onRetryQuota: retryQuotaNow, lang, ui, fb: qFb })
          : dv(HC + 'models-empty', quotaPending ? (es?.loading || 'Loading…') : (es?.empty || 'No quotas available')));
        return ap(panel, ap(wrap, emptyNode));
      }
      const grid = dv(QC + 'grid'), qUsage = liveQuotaSnap?.usage?.quotaWindows;
      for (const grp of groups) {
        const card = dv(QC + 'card', { 'data-quota-kind': usageCore.quotaGroupKind?.(grp) || 'other' }), wins = [];
        let minRem = 2;
        for (const [wk, bucket] of qWin ? qWin(grp) : []) {
          const fc = usageCore.quotaForecast?.(bucket, wk);
          if (!fc) continue;
          const rem = isFin(fc.remaining) ? Math.max(0, Math.min(1, fc.remaining)) : 0;
          if (rem < minRem) minRem = rem;
          wins.push([wk, fc, rem]);
        }
        const b = minRem > 1 ? ['idle', '—'] : minRem <= 0.15 ? ['low', ui.quotaLow || qFb[5]] : minRem <= 0.35 ? ['tight', ui.quotaTight || qFb[6]] : ['ok', ui.quotaHealthy || qFb[7]];
        ap(card, ap(dv(QC + 'card-head'), sp(QC + 'name', usageCore.quotaGroupLabel?.(grp, lang) || grp.name || grp.id), sp(QC + 'pace', b[1], { 'data-pace': b[0] })));
        for (const [wk, fc, rem] of wins) {
          const eta = fc.resetInMs > 0 && usageCore.shortEta ? ` · ${usageCore.shortEta(fc.resetInMs, lang)}` : '', solid = mk('i', 'ag-cs-qbar-solid'), pm = usageCore.quotaPaceMeta?.(fc, lang) || null;
          solid.style.width = `${(rem * 100).toFixed(1)}%`;
          const bar = ap(dv(QC + 'bar'), solid);
          if (pm) {
            const mark = mk('i', 'ag-cs-qbar-mark', null, { 'data-pace-trend': pm.trend, 'data-expected-pct': String(pm.expectedPct), 'aria-hidden': 'true' });
            mark.style.left = `${(pm.expectedRemaining * 100).toFixed(1)}%`;
            ap(bar, mark);
          }
          const winAttrs = { ...(rem <= 0.35 ? { 'data-warn': rem <= 0.15 ? '2' : '1' } : {}), ...(pm ? { 'data-pace-trend': pm.trend, title: pm.full } : {}) };
          ap(card, ap(dv(QC + 'win', Object.keys(winAttrs).length ? winAttrs : null), ap(dv(QC + 'win-row'), sp(QC + 'win-lbl', wk === 'weekly' ? ui.weeklyLabel || 'Weekly' : ui.fiveHourLabel || '5h'), sp(QC + 'win-val', `${Math.round(rem * 100)}%${eta}`)), bar));
        }
        const tok = qUsage?.[grp.id]?.totalTokens;
        if (tok > 0) ap(card, dv(QC + 'foot', `${fmtTok(tok)} tok`));
        ap(grid, card);
      }
      ap(panel, ap(wrap, apiKeyNote, grid));
    };

    const renderHomePanel = (force = false) => {
      if (isDestroyed() || !usageCore) return;
      const panel = ensurePanelSeat();
      if (!panel) return;
      const fmtTok = (n) => usageCore.formatCompactTokens(n, lang), fmtCnt = usageCore.formatHomeCount, fmtD = usageCore.homeShortDate;
      const lang = normStudioLang(getLang()), rawUi = uiText(lang), hm = getWin()?.__agPrismHomeI18n || G.__agPrismHomeI18n, hs = hm && (hm[lang] || (!lang.startsWith('zh') && hm.en));
      const ui = hs ? { ...hs } : {};
      if (rawUi) for (const k in rawUi) if (rawUi[k] !== undefined && rawUi[k] !== '') ui[k] = rawUi[k];
      const fb = studioFb(lang), skeleton = !usageHasData;
      const aggKey = `${usageDataEpoch}|${usageRecords.size}|${activeRange}|${activeWorkspace}|${+includeArchived}|${metricMode}|${lang}|${bookPick}`;
      if (!cachedAggData || cachedAggKey !== aggKey) {
        const rollup = usageCore.aggregateUsageRollup([...usageRecords.values()], activeRange, bookPick, lang, undefined, { workspace: activeWorkspace, includeArchived, metricMode, mergeProjectEffort: true });
        cachedAggData = { ...rollup, ...chartApi?.groupHomeModels?.(rollup.models, rollup.modelDays, metricMode, lang) };
        cachedAggKey = aggKey;
      }
      const data = cachedAggData, favorite = data.groups?.[0], dm = favorite?.id || data.model || '—', wsList = Array.isArray(data.workspaces) ? data.workspaces : [];
      if (activeWorkspace !== 'all' && wsList.length && !wsList.some((w) => w.id === activeWorkspace)) { activeWorkspace = 'all'; return renderHomePanel(true); }
      const isQuotasTab = activeTab === 'quotas', arch = toNum(data.archivedSessions), hasArch = !!(data.hasArchived || arch > 0), rl = viewsApi?.getHsExt?.(lang) || ['Projects', 'Quotas', 'Today', 'Cache Hit', 'New Input', 'Output', 'Activity', 'Less', 'More', 'Filter...', 'Show all {n}', 'Less', 'All', '7d avg', 'calls', 'Current', 'share', 'No data', 'Main', 'Swarm', 'Workspaces', 'Conversations', '{n}d streak', 'Peak', 'No activity', 'calls', 'Mon,Wed,Fri', ''];
      const effStatus = needsQuotaUi() ? getEffectiveQuotaStatus() : null;
      const renderKey = [curScope, aggKey, ui.tabOverview || '', ui.homeScopeAll || '', activeTab, projectsSubTab, [...selectedProjModels].sort().join(','), +hasArch, +modelsExpanded, +projectsExpanded, +convsExpanded, +isExpanded, +skeleton, needsQuotaUi() ? `${+!!quotaPending}:${quotaEpoch}:${effStatus?.kind || ''}:${+isRetryCooldown()}` : 0].join('|');
      if (!force && renderKey === lastPanelRenderKey && panel.childElementCount > 0) return;
      lastPanelRenderKey = renderKey;
      closeWsPop();

      const d = getDoc(), ae = d?.activeElement;
      let focusSel = '';
      if (ae && panel.contains?.(ae)) for (const a of ['data-ag-hs-expand', 'data-ag-hs-retry', 'data-ag-scope-toggle', 'data-metric-mode', 'data-tab', 'data-range', 'data-ag-cs-ws-filter', 'data-proj-model']) { const v = ae.getAttribute?.(a); if (v != null) { focusSel = a.startsWith('data-ag-') && a !== 'data-ag-cs-ws-filter' ? `[${a}]` : `[${a}="${v}"]`; break; } }

      const clrEl = (e) => { const u = G.__agPrismSvgUtil; if (u) u.mount(e); else if (e.replaceChildren) e.replaceChildren(); else for (let c; (c = e.firstChild || e.children?.[0]); ) e.removeChild ? e.removeChild(c) : (e.children.length = 0); };
      runGuardedMut(() => { clrEl(panel);
      const headLeft = dv(HC + 'head-left'), tabs = dv(HC + 'tabs');
      for (const [id, lb] of [['overview', ui.tabOverview || 'Overview'], ['models', ui.tabModels || 'Models'], ['projects', rl[0]], ['quotas', rl[1]]]) {
        ap(tabs, bt(HC + 'tab', lb, () => {
          activeTab = id;
          if (id !== 'models') { focusedModelId = ''; focusedTier = null; modelsFocusCtl = null; syncEscListener(false); }
          if (id === 'quotas') warmQuotaSnap();
          renderHomePanel();
        }, dAct('data-tab', id, activeTab === id)));
      }
      ap(headLeft, tabs);
      const scopeLabel = formatScopeBadge(curScope);
      if (scopeLabel) { const badge = markNoTr(sp('ag-cs-home-scope-badge', scopeLabel, { 'data-scope': curScope, 'data-scope-kind': curScope.startsWith('ssh:') ? 'ssh' : 'remote' })); badge.title = scopeLabel; ap(headLeft, badge); }

      const scL = 'homeScopeAll,homeScopeActive,homeScopeActiveCount,homeScopeArchivedCount,homeLocalOnlyTag,homeScopeHistoryNote'.split(',').map((k, i) => ui[k] || fb[11 + i]);
      const headRight = dv(HC + 'head-right');
      if (!isQuotasTab) {
        const ranges = dv(HC + 'ranges');
        for (const r of usageCore.HOME_RANGES) ap(ranges, bt(HC + 'range', usageCore.homeRangeLabel?.(r, lang) || r.labelEn, () => { activeRange = r.id; renderHomePanel(); }, dAct('data-range', r.id, activeRange === r.id)));
        ap(headRight, ranges);
      }
      if (expApi) {
        ap(headRight, expApi.createExpandToggleButton(d, isExpanded, lang, () => {
          isExpanded = !isExpanded;
          expApi.writeExpandedPref(getLs(), isExpanded);
          if (isExpanded) warmQuotaSnap();
          expApi.animatePanelToggle(panelEl, isExpanded, () => { expApi.syncExpandedAttrs(panelSeat, panelEl, isExpanded); renderHomePanel(true); }, d, getWin());
        }));
      }
      ap(panel, ap(dv(HC + 'panel-head'), headLeft, headRight));

      if (!isQuotasTab) {
        const subBar = dv(HC + 'subbar'), subTools = dv(HC + 'subtools');
        if (wsList.length && viewsApi?.renderWorkspacePicker) {
          ap(subBar, viewsApi.renderWorkspacePicker({
            doc: d, win: getWin(), wsList, activeWorkspace, detectedCurrentWorkspace, ui, rl, fmtTok, markNoTr, clrEl,
            getPop: () => wsPopEl,
            setPop: (el, clean) => { wsPopEl = el; wsPopCleanup = clean; },
            closeWsPop,
            onSelect: (id) => { activeWorkspace = id || 'all'; renderHomePanel(true); },
          }));
        }
        const metrics = dv(HC + 'metrics', { 'data-ag-token-scope': '1', role: 'group' });
        for (const [mId, mLbl, mTip] of [['all', fb[17], fb[20]], ['billable', fb[18], fb[21]]]) {
          ap(metrics, bt(HC + 'metric', mLbl, () => {
            if (metricMode === mId) return;
            metricMode = mId;
            try { getLs()?.setItem(tokenScopePrefKey, metricMode); } catch {}
            cachedAggKey = '';
            renderHomePanel(true);
          }, { ...dAct('data-metric-mode', mId, metricMode === mId), 'aria-pressed': String(metricMode === mId), title: mTip }));
        }
        ap(subTools, metrics);
        if (!skeleton && (hasArch || !includeArchived)) {
          const tTip = `${scL[0]} / ${scL[1]}`, sv = isFn(d?.createElementNS) ? ap(mkSv(d, 'svg', ['viewBox', '0 0 24 24', 'aria-hidden', 'true', 'focusable', 'false']), mkSv(d, 'path', ['d', 'M7 10h14l-4-4m0 8H3l4 4'])) : null;
          const tg = ap(bt('ag-cs-hs-tg', '', () => { includeArchived = !includeArchived; try { getLs()?.setItem(scopePrefKey, includeArchived ? 'all' : 'active'); } catch {} cachedAggKey = ''; renderHomePanel(true); }, { 'data-ag-scope-toggle': includeArchived ? 'all' : 'active', 'aria-pressed': String(!includeArchived), 'aria-label': tTip }), sv, sp('', includeArchived ? scL[0] : scL[1]));
          tg.title = scL[5] ? `${tTip} · ${scL[5]}` : tTip;
          ap(subTools, tg);
        }
        ap(panel, ap(subBar, subTools));
      }
      if (isQuotasTab) return renderQuotasView(panel, lang, ui);

      const ac = fmtCnt(toNum(data.activeSessions)), ar = fmtCnt(arch), arSplit = arch > 0 ? `${scL[2]} ${ac} · ${scL[3]} ${ar}` : '', fmt = usageCore.homeShortDateFormat(lang);
      if (activeTab === 'overview' && viewsApi?.renderHeroOverview) {
        const mFb = [fb[17], fb[18], fb[19], fb[20], fb[21]];
        const { hero, stats, heatWrap } = viewsApi.renderHeroOverview({
          doc: d, data, ui, fb, scL, rl, lang, metricMode, mFb, dm, skeleton, arch, ar, arSplit,
          fmtTok, fmtCnt, fmtD, fmt, usageCore, markNoTr,
          onHeatOver: showHeatTip, onHeatLeave: hideHeatTip, setHeatTipEl: (el) => { heatTipEl = el; },
          onFocusModel: (mId) => { focusedModelId = mId; activeTab = 'models'; renderHomePanel(true); },
        });
        if (isExpanded && expApi) {
          expApi.renderExpandedOverview({
            panel, doc: d, mainNodes: [hero, stats, heatWrap], lang, ui, fb,
            liveQuotaSnap, quotaStatus: effStatus, quotaPending, usageCore,
            quotaCooldownSec: quotaCooldownSec(),
            retryCooldown: isRetryCooldown(),
            onSyncQuota: syncQuotaNow,
            onRetryQuota: retryQuotaNow,
            onInspectQuotas: () => { activeTab = 'quotas'; warmQuotaSnap(); renderHomePanel(); },
          });
          return;
        }
        ap(panel, hero, stats, heatWrap);
      } else if (activeTab === 'projects' && viewsApi?.renderProjectsView) {
        ap(panel, viewsApi.renderProjectsView({
          doc: d, wsList, conversations: data.conversations || [], sessionTitles, activeWorkspace, detectedCurrentWorkspace,
          projectsSubTab, projectsExpanded, convsExpanded, selectedModels: selectedProjModels, ui, rl, fmtTok, fmtCnt, fmtD, fmt,
          resolveHomeModelColours: chartApi?.resolveHomeModelColours,
          onSelectWorkspace: (id) => { activeWorkspace = id; projectsSubTab = 'conversations'; renderHomePanel(true); },
          onResetWorkspace: () => { activeWorkspace = 'all'; projectsSubTab = 'workspaces'; renderHomePanel(true); },
          onSubTabChange: (sub) => { projectsSubTab = sub; renderHomePanel(true); },
          onToggleProjectsExpand: () => { projectsExpanded = !projectsExpanded; renderHomePanel(true); },
          onToggleConvsExpand: () => { convsExpanded = !convsExpanded; renderHomePanel(true); },
          onToggleModel: (mId) => { if (selectedProjModels.has(mId)) selectedProjModels.delete(mId); else selectedProjModels.add(mId); renderHomePanel(true); },
          onClearModels: () => { selectedProjModels.clear(); renderHomePanel(true); },
        }));
      } else {
        const emptyMsg = ui.noModelUsage || 'No model usage data yet';
        const emptyModelsText = !includeArchived && arch > 0 ? `${emptyMsg} (${scL[3]} ${ar})` : emptyMsg;
        modelsFocusCtl = chartApi?.renderModelsView?.({
          panel, doc: d, data, ui, fb, lang, modelsExpanded, focusedModelId, focusedTier, emptyModelsText,
          mk, sp, dv, bt, ap, mkSv,
          onToggleExpanded: expanded => { modelsExpanded = expanded; },
          onFocusChange: (nextId, tier) => {
            focusedTier = tier ?? null;
            focusedModelId = nextId || '';
            syncEscListener(Boolean(focusedModelId));
          },
          fmtTok, fmtD, fmt, usageCore, runGuardedMut, isDestroyed,
        }) || null;
        syncEscListener(Boolean(focusedModelId));
      }
      });
      if (focusSel) try { panel.querySelector?.(focusSel)?.focus?.(); } catch {}
    };

    const dispose = () => {
      if (disposed) return;
      closeWsPop();
      syncEscListener(false);
      modelsFocusCtl = null;
      focusedModelId = '';
      focusedTier = null;
      flushUsageCacheNow();
      disposed = true; unmountPanelSeat(); restoreGreetings(); usageRecords.clear();
      cachedAggData = null; clearQuota();
    };

    return {
      scheduleUsageRollupRefresh, refreshUsageRollup, refreshLiveTelemetrySnapshot, syncGreeting, restoreGreetings, parkPanelSeat, unmountPanelSeat, renderHomePanel, flushUsageCacheNow, clearQuota, dispose,
      wasHero: () => wasHero, getScopeKey: () => curScope,
      getUsageRecordsCount: () => cacheStore?.n() ?? usageRecords.size,
      hasConnectedPanel: () => !!(panelEl && panelEl.isConnected),
    };
  };

  const resolveHomeModelColours = (...a) => getModelsChartApi()?.resolveHomeModelColours?.(...a) || {};
  const api = { createHomeStudioPanelController, hasPersistedTokens, resolveHomeModelColours };
  if (typeof module === 'object' && module.exports) module.exports = api;
  G.__agPrismHomeStudioPanel = G.__agHomeStudioPanel = api;
})(typeof globalThis < 'u' ? globalThis : window);
