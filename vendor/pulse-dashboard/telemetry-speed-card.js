// Optional Independent Speed Card (#speed-card) & Bottom-Bar Metrics Helper (Channel 13)
(function (root, factory) {
  const api = factory(root);
  if (root) root.__agCsTelemetrySpeedCard = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agCsTelemetrySpeedCard = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function (globalRoot) {
  'use strict';

  const VALID_METRICS = new Set(['auto', 'five', 'week', 'speed', 'ttft', 'cache', 'tokens', 'context']);
  const EXTRA_SPEED_ROWS = [
    ['winTps', 'speed-win-tps'],
    ['sessTps', 'speed-sess-tps'],
    ['cacheHit', 'speed-cache'],
  ];

  // Locale key order is shared with telemetry-popover-layout.js via localeIndex()
  const LOCALES_TABLE = Object.freeze({
    'zh-CN': Object.freeze({ speedHeading: '吞吐速率', ttft: '首字延迟', latestRate: '最近速率', winTps: '5 步滑窗速率', sessTps: '全程速率', cacheHit: '缓存命中' }),
    'zh-TW': Object.freeze({ speedHeading: '吞吐速率', ttft: '首字延遲', latestRate: '最近速率', winTps: '5 步滑窗速率', sessTps: '全程速率', cacheHit: '快取命中' }),
    en: Object.freeze({ speedHeading: 'Throughput', ttft: 'TTFT', latestRate: 'Latest Rate', winTps: '5-Step Window', sessTps: 'Session TPS', cacheHit: 'Cache Hit' }),
    ja: Object.freeze({ speedHeading: 'スループット', ttft: '初回応答', latestRate: '最新速度', winTps: '5ステップ速度', sessTps: 'セッション平均', cacheHit: 'キャッシュ命中' }),
    ko: Object.freeze({ speedHeading: '처리 속도', ttft: '첫 토큰 지연', latestRate: '최근 속도', winTps: '5단계 이동 속도', sessTps: '세션 평균 속도', cacheHit: '캐시 적중률' }),
    es: Object.freeze({ speedHeading: 'Rendimiento', ttft: 'TTFT', latestRate: 'Velocidad rec.', winTps: 'Ventana 5 pasos', sessTps: 'TPS sesión', cacheHit: 'Aciertos caché' }),
    fr: Object.freeze({ speedHeading: 'Débit', ttft: 'TTFT', latestRate: 'Dernier débit', winTps: 'Fenêtre 5 étapes', sessTps: 'Débit session', cacheHit: 'Taux de cache' }),
    de: Object.freeze({ speedHeading: 'Durchsatz', ttft: 'TTFT', latestRate: 'Akt. Rate', winTps: '5-Schritt-Rate', sessTps: 'Sitzungsrate', cacheHit: 'Cache-Treffer' }),
    tr: Object.freeze({ speedHeading: 'Verim', ttft: 'TTFT', latestRate: 'Son Hız', winTps: '5 Adım Hızı', sessTps: 'Oturum Hızı', cacheHit: 'Önbellek İsabeti' }),
    vi: Object.freeze({ speedHeading: 'Thông lượng', ttft: 'TTFT', latestRate: 'Tốc độ gần nhất', winTps: 'Cửa sổ 5 bước', sessTps: 'TPS phiên', cacheHit: 'Trúng Cache' }),
    'pt-BR': Object.freeze({ speedHeading: 'Vazão', ttft: 'TTFT', latestRate: 'Taxa recente', winTps: 'Janela 5 etapas', sessTps: 'TPS da sessão', cacheHit: 'Taxa de cache' }),
    ru: Object.freeze({ speedHeading: 'Скорость', ttft: 'TTFT', latestRate: 'Последн.', winTps: 'Окно 5 шагов', sessTps: 'TPS сессии', cacheHit: 'Кэш' }),
  });

  const LOCALE_CODES = Object.freeze(Object.keys(LOCALES_TABLE));
  const LANG_PREFIX_MAP = {
    ja: 'ja', jp: 'ja', japanese: 'ja',
    ko: 'ko', kr: 'ko', korean: 'ko',
    es: 'es', spanish: 'es',
    fr: 'fr', french: 'fr',
    de: 'de', german: 'de',
    tr: 'tr', turkish: 'tr', 'türkçe': 'tr', turkce: 'tr',
    vi: 'vi', vietnamese: 'vi',
    pt: 'pt-BR',
    ru: 'ru', russian: 'ru',
  };

  const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const REMOTE_SCOPE_RE = /^(?:ssh|remote|wsl|dev-container):/i;
  const REMOTE_TITLE_RE = /\[(?:SSH|WSL|Dev Container|Tunnel|Codespaces)(?::|\]|\s)/i;
  const URL_CID_RE = /\/c\/([0-9a-f-]{36})/i;
  const SUBAGENT_TESTID_RE = /^(?:subagent-|swarm-(?:tab-|worker-|panel$))/i;
  const SUBAGENT_CONTAINER_SEL =
    '[data-testid^="subagent-"],[data-testid^="swarm-tab-"],[data-testid^="swarm-worker-"],[data-testid="swarm-panel"],[data-subagent-id],[data-swarm-worker-id]';
  const CLAUDE_QUOTA_RE = /claude|anthropic|sonnet|opus|haiku|gpt|openai|\bo[134]\b|(?:^|[-_\s])3p(?:$|[-_\s])|third[-_\s]?party/i;
  const GEMINI_QUOTA_RE = /gemini|google|neon|carbon|hydrogen|argon|helium|orchestrator|wtu|pro|flash/i;

  const hasTagName = (node, upperTag) => String(node?.tagName || '').toUpperCase() === upperTag;
  const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const isObj = (v) => Boolean(v && typeof v === 'object');
  const getAttr = (el, key) => el?.getAttribute?.(key);
  const stateOf = (win) => win?.__agPrismTelemetryState || globalRoot?.__agPrismTelemetryState || (typeof window !== 'undefined' ? window.__agPrismTelemetryState : null);
  function isCompatibleScopeKey(scopeA, scopeB) {
    const st = stateOf();
    if (st?.isCompatibleScopeKey) return st.isCompatibleScopeKey(scopeA, scopeB);
    const a = typeof scopeA === 'string' ? scopeA.trim().toLowerCase() : '';
    const b = typeof scopeB === 'string' ? scopeB.trim().toLowerCase() : '';
    if (!a || !b) return true;
    if (a === 'remote:host') return REMOTE_SCOPE_RE.test(b);
    if (b === 'remote:host') return REMOTE_SCOPE_RE.test(a);
    if (REMOTE_SCOPE_RE.test(a) || REMOTE_SCOPE_RE.test(b)) return a === b;
    return true;
  }
  const getChildren = (el) => el?.children || el?.childNodes || [];
  const setText = (el, value) => {
    const str = String(value);
    if (el && el.textContent !== str) el.textContent = str;
  };

  function findById(root, id) {
    if (!root || !id) return null;
    const direct = root.getElementById?.(id) || root.querySelector?.(`#${id}`);
    if (direct) return direct;
    for (const child of getChildren(root)) {
      if (!child || child.nodeType !== 1) continue;
      if (child.id === id || getAttr(child, 'id') === id) return child;
      const nested = findById(child, id);
      if (nested) return nested;
    }
    return null;
  }

  function findRowTerm(dl, dd, key) {
    const byAttr = dl?.querySelector?.(`dt[data-sc-i18n="${key}"]`);
    if (byAttr) return byAttr;
    if (hasTagName(dd?.previousElementSibling, 'DT')) return dd.previousElementSibling;
    const kids = getChildren(dl);
    for (let i = 1; i < kids.length; i++) {
      if (kids[i] === dd && hasTagName(kids[i - 1], 'DT')) return kids[i - 1];
    }
    return null;
  }

  function normalizeLang(raw, win) {
    const clean = (v) => String(v || '').trim();
    const lower = (v) => clean(v).toLowerCase().replace(/_/g, '-');
    let orig = clean(raw);
    let norm = lower(orig);

    if (!norm || norm === 'auto') {
      const nav = (win || globalRoot)?.navigator;
      orig = clean(nav?.languages?.[0] || nav?.language);
      norm = lower(orig);
    }
    if (!norm || norm === 'auto') return 'en';

    const i18nCore = (win || globalRoot)?.__agCsI18nCore;
    if (typeof i18nCore?.normalizeLanguage === 'function') {
      return i18nCore.normalizeLanguage(orig, 'en');
    }

    if (/^(?:yue(?:-|$)|zh-yue|.*cantonese)/.test(norm)) return 'zh-CN';
    if (/^(?:zh-(?:tw|hant|hk|mo)|tw$|hant$)/.test(norm)) return 'zh-TW';
    if (/^zh/.test(norm)) return 'zh-CN';
    if (/^portugu/.test(norm)) return 'pt-BR';
    if (/^ti[eế]ng[\s-]*vi[eệ]t/.test(norm)) return 'vi';
    if (/^русск/.test(norm)) return 'ru';
    return LANG_PREFIX_MAP[norm.split('-')[0]] || 'en';
  }

  function localeIndex(raw, win) {
    return LOCALE_CODES.indexOf(normalizeLang(raw, win));
  }

  function getLabels(langOrMap, win) {
    if (isObj(langOrMap)) {
      const base = LOCALES_TABLE[normalizeLang(langOrMap.lang || langOrMap.language, win)] || LOCALES_TABLE.en;
      return { ...base, ...langOrMap };
    }
    return LOCALES_TABLE[normalizeLang(langOrMap, win)] || LOCALES_TABLE.en;
  }

  function resolveChipTargetCard(kind, speedCardEnabled, speedCardEl, contextCardEl) {
    return (kind === 'speed' || kind === 'ttft') && speedCardEnabled && speedCardEl ? speedCardEl : contextCardEl;
  }

  function ensureSpeedCardRows(doc, speedCard, labels) {
    if (!doc || !speedCard) return null;
    const textMap = getLabels(labels);
    let dl = speedCard.querySelector?.('dl') || [...getChildren(speedCard)].find((node) => hasTagName(node, 'DL'));
    if (!dl) {
      dl = doc.createElement('dl');
      speedCard.appendChild(dl);
    }

    const ttft = findById(speedCard, 'ttft');
    const latestRate = findById(speedCard, 'latest-rate');
    const rows = { ttft, latestRate };

    if (textMap.ttft) setText(findRowTerm(dl, ttft, 'ttft'), textMap.ttft);
    if (textMap.latestRate) setText(findRowTerm(dl, latestRate, 'latestRate'), textMap.latestRate);

    for (const [key, id] of EXTRA_SPEED_ROWS) {
      let dd = findById(speedCard, id);
      let dt = dd ? findRowTerm(dl, dd, key) : null;
      if (!dd) {
        dt = doc.createElement('dt');
        dd = doc.createElement('dd');
        dd.setAttribute('id', id);
        dd.id = id;
        setText(dd, '—');
        dl.appendChild(dt);
        dl.appendChild(dd);
      }
      if (dt && textMap[key]) {
        dt.setAttribute('data-sc-i18n', key);
        setText(dt, textMap[key]);
      }
      rows[key] = dd;
    }
    return { dl, rows };
  }

  function warnLevel(raw) {
    if (!raw) return 0;
    if (raw === 2 || raw === '2' || /^(?:critical|severe|high)$/.test(raw)) return 2;
    if (raw === 1 || raw === '1' || raw === true || /^(?:warn|warning|mild)$/.test(raw)) return 1;
    if (typeof raw === 'object') {
      if (raw.broken === false || raw.level === 0) return 0;
      if (raw.level === 2 || /^(?:critical|severe)$/.test(raw.severity) || raw.severe === true || (isFiniteNum(raw.drop) && raw.drop >= 0.35)) {
        return 2;
      }
      return 1;
    }
    return 0;
  }

  function syncSpeedCard(shadowRoot, snap, labels, helpers) {
    if (!shadowRoot) return null;
    const sCard = findById(shadowRoot, 'speed-card');
    const doc = helpers?.doc || sCard?.ownerDocument || shadowRoot.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (doc && sCard) ensureSpeedCardRows(doc, sCard, labels);

    const speed = isObj(snap?.speed) ? snap.speed : {};
    const helperFn = (name) => (typeof helpers?.[name] === 'function' ? helpers[name] : null);
    const fmtSec = helperFn('fmtSec') || ((v) => `${v.toFixed(2)}s`);
    const fmtTps = helperFn('fmtTps') || ((v) => `${v.toFixed(1)} tok/s`);
    const fmtPct = helperFn('fmtPct') || ((v) => `${(v > 1 && v <= 100 ? v : v * 100).toFixed(1)}%`);

    const winTps = speed.windowTps ?? speed.tps;
    const sessTps = speed.sessionTps;
    const latestTps = speed.latestTps;
    const ttftSec = isFiniteNum(speed.ttftSeconds) && speed.ttftSeconds >= 0 ? speed.ttftSeconds : null;
    const cacheObj = isObj(speed.cache) ? speed.cache : null;
    const hitRate = cacheObj?.latestHitRate ?? cacheObj?.hitRate ?? speed.cacheHitRate;

    const setField = (id, text) => {
      const el = findById(sCard || shadowRoot, id);
      if (el) setText(el, text);
      return el;
    };

    setField('ttft', ttftSec != null ? fmtSec(ttftSec) : '—');
    setField('latest-rate', isFiniteNum(latestTps) && latestTps > 0 ? fmtTps(latestTps) : '—');
    setField('speed-win-tps', isFiniteNum(winTps) && winTps > 0 ? fmtTps(winTps) : '—');
    setField('speed-sess-tps', isFiniteNum(sessTps) && sessTps > 0 ? fmtTps(sessTps) : '—');

    const cacheEl = setField('speed-cache', isFiniteNum(hitRate) && hitRate >= 0 ? fmtPct(hitRate) : '—');
    if (cacheEl) {
      const warn = warnLevel(cacheObj?.latestBreak ?? speed.cacheBreak);
      if (warn === 1 || warn === 2) cacheEl.setAttribute?.('data-warn', warn);
      else cacheEl.removeAttribute?.('data-warn');
    }

    return {
      sCard,
      ttftSec,
      latestTps: isFiniteNum(latestTps) ? latestTps : null,
      winTps: isFiniteNum(winTps) ? winTps : null,
      sessTps: isFiniteNum(sessTps) ? sessTps : null,
      hitRate: isFiniteNum(hitRate) ? hitRate : null,
    };
  }

  function parseMetrics(raw) {
    const parts = typeof raw === 'string'
      ? (raw.trim() ? raw.split(',') : null)
      : Array.isArray(raw)
        ? raw
        : raw instanceof Set
          ? [...raw]
          : null;
    if (!parts) return null;

    const out = new Set();
    for (const item of parts) {
      const key = String(item || '').trim().toLowerCase();
      if (VALID_METRICS.has(key)) out.add(key);
    }
    return out.size ? out : null;
  }

  const isLocalEst = (snap) => Boolean(snap && (snap.connection === 'local-estimate' || snap.source === 'local-estimate'));

  function tsMs(value, fallback = NaN) {
    if (isFiniteNum(value)) return value;
    const parsed = Date.parse(value || '');
    return isFiniteNum(parsed) ? parsed : fallback;
  }

  function isValidSnap(cid, snap, prevSnap) {
    if (!isObj(snap)) return false;
    const snapCid = snap.speed?.conversationId;
    if (snapCid && snapCid !== cid) return false;
    if (isObj(prevSnap)) {
      if (snap.speed && prevSnap.speed && !isCompatibleScopeKey(prevSnap.scopeKey, snap.scopeKey)) return false;
      const snapIsEst = isLocalEst(snap);
      if (snapIsEst !== isLocalEst(prevSnap)) return !snapIsEst;
    }
    const curSampled = tsMs(snap.speed?.context?.sampledAt);
    const prevSampled = tsMs(prevSnap?.speed?.context?.sampledAt);
    return !(snap.speed && isFiniteNum(curSampled) && isFiniteNum(prevSampled) && curSampled < prevSampled);
  }

  function resolveQuotaPoolKey(group) {
    const matchPool = (text) => (CLAUDE_QUOTA_RE.test(text) ? 'claude' : GEMINI_QUOTA_RE.test(text) ? 'gemini' : '');
    const joined = [
      group.id, group.groupId, group.name, group.label, group.displayName,
      group.windows?.['5h']?.id, group.windows?.weekly?.id,
    ].filter(Boolean).join(' ');
    return matchPool(joined) || (group.description && matchPool(group.description)) || String(group.id || '').trim();
  }

  const isUsableWindow = (win) => Boolean(win && win.available === true && win.disabled !== true && (win.remaining != null || win.amount != null));
  const formatQuotaPoolName = (poolKey, fallbackName) => (poolKey === 'claude' ? 'Claude / GPT' : poolKey === 'gemini' ? 'Gemini' : fallbackName);

  function pickPreferredWindow(a, b) {
    if (!isUsableWindow(b)) return a || b;
    if (!isUsableWindow(a)) return b;
    const aReset = tsMs(a.resetAt);
    const bReset = tsMs(b.resetAt);
    if (isFiniteNum(aReset) && isFiniteNum(bReset) && aReset !== bReset) return bReset > aReset ? b : a;
    if (b.remaining != null && (a.remaining == null || b.remaining <= a.remaining)) return b;
    return a;
  }

  function normalizeQuotaGroups(groups) {
    if (!Array.isArray(groups) || !groups.length) return groups;
    const byPool = new Map();
    let changed = false;

    for (const group of groups) {
      if (!isObj(group)) {
        changed = true;
        continue;
      }
      const poolKey = resolveQuotaPoolKey(group);
      const displayName = formatQuotaPoolName(poolKey, group.name);
      const normalized = poolKey && (group.id !== poolKey || group.name !== displayName)
        ? { ...group, id: poolKey, name: displayName }
        : group;
      if (normalized !== group) changed = true;

      const mapKey = poolKey || Symbol();
      const existing = byPool.get(mapKey);
      if (!existing) {
        byPool.set(mapKey, normalized);
        continue;
      }
      changed = true;
      const mergedWindows = { ...(existing.windows || {}) };
      for (const windowKey of ['5h', 'weekly']) {
        const picked = pickPreferredWindow(existing.windows?.[windowKey], normalized.windows?.[windowKey]);
        if (picked) mergedWindows[windowKey] = picked;
      }
      byPool.set(mapKey, {
        ...existing,
        name: formatQuotaPoolName(existing.id, existing.name || normalized.name),
        description: existing.description || normalized.description || '',
        windows: mergedWindows,
      });
    }
    return changed ? [...byPool.values()] : groups;
  }

  // Groups have already been normalized to the small set of account pools.
  function preserveActiveWeeklyWindow(prevGroups, groups, now) {
    return groups.map((group) => {
      const current = group?.windows?.weekly;
      if (!group?.id || isUsableWindow(current) || current?.disabled || current?.expired) return group;
      const weekly = prevGroups.find((old) => old?.id === group.id)?.windows?.weekly;
      return isUsableWindow(weekly) && !weekly.expired && tsMs(weekly.resetAt) > now
        ? { ...group, windows: { ...group.windows, weekly } }
        : group;
    });
  }

  function syncQuotaGroups(snap, box, forceReplace = false) {
    if (!isObj(snap) || isLocalEst(snap)) return snap;
    const isMapBox = typeof box?.get === 'function';
    const quotaContext = snap.quotaContext || '';
    const initialCur = isMapBox ? box.qg : box.q;
    let cachedContext = isMapBox ? box.quotaContext || '' : initialCur?.qc || '';

    if (quotaContext && cachedContext && quotaContext !== cachedContext) {
      if (isMapBox) {
        box.clear();
        delete box.qg;
      } else {
        box.q = null;
      }
      cachedContext = '';
    }

    const hasGroups = Array.isArray(snap.groups) && snap.groups.length > 0;
    const quotaTime = tsMs(snap.quotaUpdatedAt, 0);
    const cur = isMapBox ? box.qg : box.q;
    const curGroups = cur?.gs ? normalizeQuotaGroups(cur.gs) : cur?.gs;
    let nextGroups = hasGroups ? normalizeQuotaGroups(snap.groups) : snap.groups;
    if (cur && curGroups !== cur.gs) cur.gs = curGroups;

    const writeCached = (qt, iso, gs) => {
      if (isMapBox) box.qg = { qt, iso, gs };
      else box.q = { qc: quotaContext || cachedContext, qt, iso, gs };
    };
    const applyCached = () =>
      snap.groups !== cur.gs || snap.quotaUpdatedAt !== cur.iso
        ? { ...snap, groups: cur.gs, ...(cur.iso ? { quotaUpdatedAt: cur.iso } : {}) }
        : snap;

    if (hasGroups) {
      if (!cur || (quotaContext && !cachedContext)) {
        writeCached(quotaTime, snap.quotaUpdatedAt || null, nextGroups);
      } else if (quotaTime > 0 ? cur.qt <= 0 || quotaTime >= cur.qt : !(cur.qt > 0 && curGroups?.length) && forceReplace) {
        if (curGroups?.length && quotaContext && quotaContext === cachedContext) {
          nextGroups = preserveActiveWeeklyWindow(curGroups, nextGroups, Math.max(quotaTime, Date.now()));
        }
        writeCached(Math.max(quotaTime, 0), quotaTime > 0 ? snap.quotaUpdatedAt : null, nextGroups);
      } else if (quotaTime > 0 || (cur.qt > 0 && curGroups?.length)) {
        return applyCached();
      }
    } else if (cur && (!quotaContext || !cachedContext || quotaContext === cachedContext)) {
      return applyCached();
    }

    return nextGroups !== snap.groups ? { ...snap, groups: nextGroups } : snap;
  }

  function readReactCid(node, stopBoundary = null) {
    for (let cur = node, depth = 0; cur && depth < 4; cur = cur.parentElement, depth++) {
      if (stopBoundary && cur !== stopBoundary && !stopBoundary.contains?.(cur)) break;
      for (const key in cur) {
        if (key[0] !== '_' || !key.startsWith('__react') || !cur[key]?.return) continue;
        for (let fiber = cur[key], step = 0; fiber && step < 24; fiber = fiber.return, step++) {
          if (stopBoundary) {
            const domNode = fiber.stateNode?.nodeType === 1 ? fiber.stateNode : null;
            if (domNode && domNode !== stopBoundary && !stopBoundary.contains?.(domNode)) break;
          }
          const props = fiber.memoizedProps || fiber.pendingProps;
          const candidate = stopBoundary
            ? props?.subagentId || props?.childConversationId || props?.cascadeId || props?.conversationId || props?.activeConversationId
            : props?.cascadeId || props?.conversationId || props?.activeConversationId;
          if (typeof candidate === 'string' && GUID_RE.test(candidate)) return candidate;
        }
      }
    }
    return null;
  }

  function readDomCid(node, cidAttr = 'data-cascade-id', convSel = '[data-testid="conversation-view"]') {
    const cidSelector = `[${cidAttr}]`;
    const direct = getAttr(node?.closest?.(cidSelector), cidAttr);
    if (direct && GUID_RE.test(direct)) return direct;
    const convView = node?.closest?.(convSel);
    const viewCid = getAttr(convView, cidAttr) || getAttr(convView?.querySelector?.(cidSelector), cidAttr);
    return viewCid && GUID_RE.test(viewCid) ? viewCid : readReactCid(convView || node);
  }

  const readCtxState = (ctx) =>
    ctx
      ? {
          u: isFiniteNum(ctx.usedTokens) ? ctx.usedTokens : null,
          f: isFiniteNum(ctx.usedFraction) ? ctx.usedFraction : null,
          c: Boolean(ctx.compacted || ctx.estimatedAfterCompaction),
        }
      : null;

  function isCompactDrop(base, snap) {
    const ctx = snap?.speed?.context;
    const cur = ctx && !isLocalEst(snap) ? readCtxState(ctx) : null;
    if (!cur) return false;
    if (cur.c && (!base || !base.c || (cur.u !== null && base.u !== null && cur.u < base.u * 0.85))) return true;
    if (base && base.u > 0 && cur.u !== null && cur.u < base.u * 0.72) return true;
    return Boolean(base && base.f > 0.15 && cur.f !== null && cur.f < base.f - 0.12);
  }

  function readInputText(node, inputBoxSel = '[data-testid="agent-input-box"]') {
    const editor = node?.closest?.(inputBoxSel)?.querySelector?.('[contenteditable="true"],textarea,input') || node;
    return String(editor?.value ?? editor?.innerText ?? editor?.textContent ?? '').replace(/\u200B/g, '').trim();
  }

  function hasBusyButton(doc, busySelector) {
    const btn = doc?.querySelector?.(busySelector);
    return Boolean(btn && btn.hidden !== true && btn.style?.display !== 'none');
  }

  function isRemoteHost(win, doc, lastMetricsMap, lastSnap) {
    const st = stateOf(win);
    if (st?.isRemoteHost) return st.isRemoteHost(win, doc, lastMetricsMap, lastSnap);
    return Boolean(
      lastMetricsMap?.remote ||
      win?.__agPrismRemoteAuthority ||
      REMOTE_SCOPE_RE.test(getAttr(doc?.documentElement, 'data-ag-prism-scope') || '') ||
      REMOTE_SCOPE_RE.test(lastSnap?.scopeKey || '') ||
      /(?:remoteAuthority|ssh-remote|vscode-remote|dev-container)/i.test((win?.location?.href || '') + (win?.location?.search || '')) ||
      REMOTE_TITLE_RE.test(String(doc?.title || ''))
    );
  }

  function routeKey(win) {
    const loc = win?.location;
    return loc ? `${loc.href || ''}|${loc.pathname || ''}|${loc.hash || ''}` : '';
  }

  function extractUrlCid(win) {
    const loc = win?.location;
    const match =
      (typeof loc?.pathname === 'string' && loc.pathname.match(URL_CID_RE)) ||
      (typeof loc?.href === 'string' && loc.href.match(URL_CID_RE));
    return match ? match[1] : null;
  }

  function clearNavPend(nav) {
    nav.pNC = null;
    nav.pNE = 0;
    nav.pNA = 0;
    nav.pNS.clear();
  }

  function syncNavPending(nav, win, liveInstances, doc, isMultiPane) {
    const curHref = routeKey(win);
    const hadHref = Boolean(nav.lHr);
    const urlChanged = curHref !== nav.lHr;
    const curUrlCid = extractUrlCid(win) || '';
    const urlCidUpdated = Boolean(curUrlCid && curUrlCid !== nav.lUC);
    if (urlChanged) nav.lHr = curHref;

    if (isMultiPane) {
      if (nav.pNC) clearNavPend(nav);
      if (curUrlCid) nav.lUC = curUrlCid;
      return { uC: urlChanged, cU: curUrlCid, uU: false };
    }

    if (urlCidUpdated) {
      nav.pNS.clear();
      if (nav.lUC) nav.pNS.add(nav.lUC);
      for (const inst of liveInstances) {
        nav.pNS.add(readDomCid(inst.host));
        if (inst.cid) nav.pNS.add(inst.cid);
      }
      if (doc) {
        const cidEls = typeof doc.querySelectorAll === 'function' ? [...doc.querySelectorAll('[data-cascade-id]')] : [];
        if (!cidEls.length && typeof doc.querySelector === 'function') {
          const single = doc.querySelector('[data-cascade-id]');
          if (single) cidEls.push(single);
        }
        for (const el of cidEls) nav.pNS.add(getAttr(el, 'data-cascade-id'));
      }
      nav.pNS.delete(null);
      nav.pNS.delete('');
      nav.pNS.delete(curUrlCid);
      nav.nEp += 1;
      nav.pNC = curUrlCid;
      nav.pNE = nav.nEp;
      nav.pNA = Date.now();
      nav.lUC = curUrlCid;
    } else if (urlChanged && !curUrlCid) {
      if (hadHref || nav.pNC || nav.lUC) {
        nav.nEp += 1;
        clearNavPend(nav);
      }
      nav.lUC = '';
    }

    if (
      nav.pNC &&
      (!curUrlCid || curUrlCid === nav.pNC) &&
      (liveInstances.some((inst) => readDomCid(inst.host) === nav.pNC) || Date.now() - nav.pNA > 4500)
    ) {
      clearNavPend(nav);
    }
    return { uC: urlChanged, cU: curUrlCid, uU: urlCidUpdated };
  }

  function resolveNavCid(nav, node, win, isMultiPane, domOverride, skipUrl) {
    try {
      const domCid = domOverride !== undefined ? domOverride : readDomCid(node);
      const rawUrlCid = extractUrlCid(win) || null;
      const urlCid = isMultiPane || skipUrl ? null : rawUrlCid;
      if (!isMultiPane && nav.pNC && nav.pNE === nav.nEp && (!rawUrlCid || rawUrlCid === nav.pNC)) {
        if (domCid === nav.pNC) {
          clearNavPend(nav);
          return domCid;
        }
        if (Date.now() - nav.pNA <= 4500 && (!domCid || nav.pNS.has(domCid) || !nav.pNS.size)) {
          return nav.pNC;
        }
      }
      return domCid || urlCid || null;
    } catch {
      return null;
    }
  }

  function buildEstSnap(model, usedTokens, sampledAt) {
    return {
      connection: 'local-estimate',
      speed: {
        model,
        tps: null,
        latestTps: null,
        ttftSeconds: null,
        rounds: 0,
        cacheHitRate: null,
        totalTokens: usedTokens,
        context: { model, usedTokens, maxTokens: null, usedFraction: null, sampledAt },
      },
      groups: [],
    };
  }

  function recordLastMetrics(lastMap, quotaBox, cid, snap, includeConvs, sig, transport) {
    if (!isObj(snap) || isLocalEst(snap)) return null;
    if (!quotaBox && snap.quotaContext && snap.quotaContext !== lastMap.quotaContext) {
      lastMap.clear();
      delete lastMap.qg;
      lastMap.quotaContext = snap.quotaContext;
    }
    const syncedSnap = syncQuotaGroups(snap, quotaBox || lastMap, true);
    const resolvedTransport = transport || syncedSnap.transport || (syncedSnap.connection === 'renderer-proxy' ? 'renderer-proxy' : '');
    const px = resolvedTransport === 'renderer-proxy' ? true : syncedSnap.connection === 'live' && !resolvedTransport ? false : null;
    const cacheKey = cid || '';
    const wasRemote = Boolean(lastMap.remote);
    if (REMOTE_SCOPE_RE.test(syncedSnap.scopeKey || '')) lastMap.remote = true;
    lastMap.delete(cacheKey);
    lastMap.set(cacheKey, {
      at: Date.now(),
      snap: syncedSnap,
      inc: Boolean(includeConvs),
      sig: typeof sig === 'string' ? sig : typeof syncedSnap.sig === 'string' ? syncedSnap.sig : '',
      tr: resolvedTransport,
    });
    if (lastMap.size > 16) lastMap.delete(lastMap.keys().next().value);
    return { px, resched: !wasRemote && lastMap.remote };
  }

  function mergeCarrySnap(snap, prevSnap, quotaContext, quotaBox, cid) {
    const sameContext = prevSnap?.quotaContext === quotaContext;
    const sameScope = isCompatibleScopeKey(snap?.scopeKey, prevSnap?.scopeKey);
    const prevSpeed = sameContext && sameScope && !snap.speed && prevSnap?.speed;
    const keepSpeed = Boolean(prevSpeed && (prevSpeed.conversationId || null) === (cid || null));
    const keepConvs = Boolean(sameContext && sameScope && !snap.conversations?.length && prevSnap?.conversations?.length);
    const merged = keepSpeed || keepConvs
      ? {
          ...snap,
          ...(keepSpeed ? { speed: prevSpeed } : {}),
          ...(keepConvs ? { conversations: prevSnap.conversations } : {}),
        }
      : snap;
    return syncQuotaGroups(merged, quotaBox, true);
  }

  function isSubagentContainer(el) {
    const st = stateOf();
    if (st?.isSubagentContainer) return st.isSubagentContainer(el);
    if (!el) return false;
    const tid = getAttr(el, 'data-testid');
    return Boolean((tid && SUBAGENT_TESTID_RE.test(tid)) || el.hasAttribute?.('data-subagent-id') || el.hasAttribute?.('data-swarm-worker-id'));
  }

  function findSubagentContainer(node) {
    const st = stateOf();
    if (st?.findSubagentContainer) return st.findSubagentContainer(node);
    const direct = node?.closest?.(SUBAGENT_CONTAINER_SEL);
    if (isSubagentContainer(direct)) return direct;
    for (let cur = node, depth = 0; cur && depth < 128; cur = cur.parentElement, depth++) {
      if (isSubagentContainer(cur)) return cur;
    }
    return null;
  }
  findSubagentContainer.__prismStateDelegate = true;

  function resolveHostCid(host, win, doc, nav, isMultiPane, sqHelper) {
    try {
      if (sqHelper?.isSidePanelNode?.(host)) {
        const sideCid = sqHelper.resolveSideCascadeId?.(host, win, doc) || '';
        return GUID_RE.test(sideCid) ? sideCid : null;
      }
      const subContainer = findSubagentContainer(host);
      if (subContainer) {
        const closestCidEl = host?.closest?.('[data-cascade-id]');
        const directAttr = closestCidEl && (closestCidEl === subContainer || subContainer.contains?.(closestCidEl))
          ? getAttr(closestCidEl, 'data-cascade-id')
          : null;
        const scopedAttr =
          directAttr ||
          getAttr(subContainer, 'data-cascade-id') ||
          getAttr(subContainer.querySelector?.('[data-cascade-id]'), 'data-cascade-id');
        const subCid = (scopedAttr && GUID_RE.test(scopedAttr) ? scopedAttr : null) || readReactCid(host, subContainer);
        return subCid && GUID_RE.test(subCid) ? subCid : null;
      }
      if (sqHelper?.isFloatingMainComposer?.(host)) {
        const mainCid = sqHelper.resolveMainCascadeId?.(host, win, doc) || null;
        return nav ? resolveNavCid(nav, host, win, isMultiPane, mainCid, true) || null : mainCid;
      }
      return nav ? resolveNavCid(nav, host, win, isMultiPane) || null : readDomCid(host) || (!isMultiPane ? extractUrlCid(win) : null);
    } catch {
      return null;
    }
  }

  return {
    LOCALES_TABLE, normalizeLang, localeIndex, warnLevel, getLabels, resolveChipTargetCard,
    ensureSpeedCardRows, syncSpeedCard, parseMetrics, routeKey, extractUrlCid, isLocalEst,
    tsMs, isValidSnap, syncQuotaGroups, readReactCid, readCtxState, isCompactDrop,
    readInputText, hasBusyButton, isRemoteHost, clearNavPend, syncNavPending, findSubagentContainer, resolveHostCid,
    buildEstSnap, recordLastMetrics, mergeCarrySnap,
  };
});
