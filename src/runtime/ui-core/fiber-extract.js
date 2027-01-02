// React Fiber & host store extraction helpers.
let cachedSvc = null;
let cachedStore = null;
let storeUnsub = null;
let storeDebounce = null;
const findFiber = (el) => {
  const hb = hostBr();
  if (hb?.getFiber) return hb.getFiber(el);
  const k = el && O.keys(el).find((s) => s.startsWith('__reactFiber$'));
  return k ? el[k] : null;
};
const ensureHooks = (allowPartial) => {
  const hb = hostBr();
  if (!cachedStore && hb?.getStore) cachedStore = hb.getStore(D) || null;
  if (cachedSvc && cachedStore) return { svc: cachedSvc, store: cachedStore };
  const anchors = qaD(`${S_CV},${S_IB},${S_SBR},${_ts('new-conversation-button')},${S_HG}`);
  for (const el of anchors) {
    for (let f = findFiber(el); f && !(cachedSvc && cachedStore); f = f.return) {
      const p = f.memoizedProps;
      if (!cachedStore && isFn(p?.store?.getState)) cachedStore = p.store;
      for (let d = f.dependencies?.firstContext; d; d = d.next) {
        const v = d.memoizedValue;
        if (!isO(v)) continue;
        if (!cachedSvc && isFn(v.getCascadeTrajectory)) cachedSvc = v;
        if (!cachedStore && isFn(v.store?.getState)) cachedStore = v.store;
      }
    }
    if (cachedSvc && cachedStore) break;
  }
  if (cachedStore && hb?.setStore) hb.setStore(cachedStore, D);
  if (cachedStore && !storeUnsub) {
    storeUnsub = cachedStore.subscribe(() => {
      if (destroyed || storeDebounce) return;
      storeDebounce = ST(() => {
        storeDebounce = null;
        if (!destroyed) onStoreChanged();
      }, 400);
    });
  }
  return (cachedSvc && cachedStore) || (allowPartial && (cachedSvc || cachedStore))
    ? { svc: cachedSvc, store: cachedStore }
    : null;
};
const stOf = () => ensureHooks(true)?.store?.getState?.();
const cidOfCs = (cs) =>
  cs?.type === 'active' ? strNe(cs.cascadeId) : cs?.type === 'subagent' ? strNe(cs.childConversationId) : '';
const getDisplayName = () => {
  const raw = String(stOf()?.userStatus?.name || '').trim();
  return raw ? raw.split(/\s+/)[0] || raw : '';
};
const resolveCascadeId = (inputBox) => {
  const cv = inputBox ? cl(inputBox, S_CV) : qsD(S_CV);
  if (inputBox && !cv && cl(inputBox, S_HM)) return '';
  if (cv) {
    const attrId = ga(cv, K_CID);
    if (attrId && attrId !== 'conversation') return attrId;
  }
  const m = /\/c\/([0-9a-f-]{36})/i.exec(location.pathname || '');
  if (m) return m[1];
  const rC = (el, md) => {
    for (let f = findFiber(el), d = 0; f && d < md; f = f.return, d++) {
      const id = strNe((f.memoizedProps || f.pendingProps)?.cascadeId);
      if (id) return id;
    }
    return '';
  };
  const fromIn = rC(inputBox, 60) || rC(cv, 35);
  return (
    fromIn || (cv && !cl(inputBox, _ts('subagent-tab-conversation')) ? cidOfCs(stOf()?.conversation?.convoState) : '')
  );
};
const isSumRun = (s) => !!(s?.notFullyIdle || s?.hasActivity || s?.status === 2 || s?.hasRunningSubagents);
const sumOf = (st, id) => {
  const e = id && (st?.trajectorySummaries?.summaries?.[id] ?? st?.cascadeTrajectorySummaries?.[id]);
  return e?.summary || e || {};
};
const getLightweightActiveInfo = (card) => {
  if (!card) return null;
  const inputBox = cl(card, S_IB);
  const cv = cl(card, S_CV);
  const cid = cv ? resolveCascadeId(inputBox) : '';
  const sum = cid ? sumOf(stOf(), cid) : null;
  const br = cid ? safe(() => gMod('__agPrismConvStateBridge')?.get?.(cid)) : null;
  const tr = sum?.latestExecutorTerminationReason;
  const isErr = !!(
    tr === 1 ||
    tr === 'ERROR' ||
    tr === 'EXECUTOR_TERMINATION_REASON_ERROR' ||
    sum?.hasError ||
    br?.state === 'error'
  );
  return { r: br?.waiting ? false : !!qs(card, S_ICB) || isSumRun(sum), e: isErr };
};

/* @ui-core:exports */
void [cachedSvc, cachedStore, storeUnsub, storeDebounce, findFiber, ensureHooks, stOf, cidOfCs];
void [getDisplayName, resolveCascadeId, isSumRun, sumOf, getLightweightActiveInfo];
void [(_v) => (cachedSvc = _v), (_v) => (cachedStore = _v), (_v) => (storeUnsub = _v)];
void [(_v) => (storeDebounce = _v)];
