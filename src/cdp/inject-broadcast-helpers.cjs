// inject.js 多窗口受控并发与 newDoc 脚本哈希去重辅助（保持 legacy monolith inject.js 瘦身达标，L0 零内部依赖）
'use strict';

const runner = require('../channels/channel-runtime-runner.cjs');
const {
  hashScriptSource,
  buildCh1NewDocPlan: buildCh1NewDocPlanLocal,
  evaluateCh1NewDocSyncStep,
} = runner;

async function syncEntryNewDocScript(entry, prop, source) {
  if (entry[prop]) {
    const rmOk = await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry[prop] }).then(() => true, () => false);
    if (!rmOk && !source) return entry[prop];
    if (rmOk) entry[prop] = null;
  }
  if (!source) {
    if (prop === 'scriptId' && entry.bootCfgScriptId) {
      await entry.session.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.bootCfgScriptId }).catch(() => {});
      entry.bootCfgScriptId = null;
      entry.lastCh1NewDocCoreHash = entry.lastCh1NewDocBootHash = entry.lastCh1NewDocHash = '';
      entry._ch1NewDocSession = null;
    }
    return null;
  }
  const add = await entry.session.send('Page.addScriptToEvaluateOnNewDocument', { source }).catch(() => null);
  if (add && add.identifier) entry[prop] = add.identifier;
  return entry[prop];
}

async function runWithConcurrency(items, limit, worker) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const width = Math.max(1, Math.min(limit | 0 || 1, list.length));
  const results = new Array(list.length);
  let cursor = 0;
  const runners = [];
  for (let i = 0; i < width; i++) {
    runners.push((async () => {
      while (cursor < list.length) {
        const idx = cursor++;
        try {
          results[idx] = { status: 'fulfilled', value: await worker(list[idx], idx) };
        } catch (reason) {
          results[idx] = { status: 'rejected', reason };
        }
      }
    })());
  }
  await Promise.all(runners);
  return results;
}

async function syncCh1NewDocOnEntry(entry, plan) {
  if (!entry || !entry.session || entry.session.closed) return null;
  const step = evaluateCh1NewDocSyncStep(entry, plan, entry.session);
  if (step.action === 'empty') {
    await syncEntryNewDocScript(entry, 'scriptId', '');
    if (entry.bootCfgScriptId) await syncEntryNewDocScript(entry, 'bootCfgScriptId', '');
    entry.lastCh1NewDocCoreHash = entry.lastCh1NewDocBootHash = entry.lastCh1NewDocHash = '';
    entry._ch1NewDocSession = null;
    return null;
  }
  if (step.clearBoot) {
    await syncEntryNewDocScript(entry, 'bootCfgScriptId', '');
    entry.lastCh1NewDocBootHash = '';
  }
  if (step.action === 'skip') return entry.scriptId;
  if (step.action === 'split-core-and-boot') {
    const coreId = await syncEntryNewDocScript(entry, 'scriptId', plan.coreSource);
    if (!coreId) {
      entry.lastCh1NewDocCoreHash = entry.lastCh1NewDocBootHash = entry.lastCh1NewDocHash = '';
      return null;
    }
    entry.lastCh1NewDocCoreHash = plan.coreHash;
    entry._ch1NewDocSession = entry.session;
    const bootId = await syncEntryNewDocScript(entry, 'bootCfgScriptId', plan.bootSource);
    entry.lastCh1NewDocBootHash = bootId ? plan.bootHash : '';
    entry.lastCh1NewDocHash = bootId ? plan.fullHash : '';
    return coreId;
  }
  if (step.action === 'split-boot-only') {
    const bootId = await syncEntryNewDocScript(entry, 'bootCfgScriptId', plan.bootSource);
    entry.lastCh1NewDocBootHash = bootId ? plan.bootHash : '';
    entry.lastCh1NewDocHash = bootId ? plan.fullHash : '';
    entry._ch1NewDocSession = entry.session;
    return entry.scriptId;
  }
  const id = await syncEntryNewDocScript(entry, 'scriptId', plan.source);
  entry.lastCh1NewDocCoreHash = entry.lastCh1NewDocBootHash = '';
  entry.lastCh1NewDocHash = id ? plan.fullHash : '';
  entry._ch1NewDocSession = id ? entry.session : null;
  return id;
}

async function syncRuntimeChannelScriptsOnEntry(entry, items) {
  await Promise.all(items.map(async (item) => {
    const src = item.expr && item.enabled ? item.expr : '';
    const sigKey = `${item.scriptKey}__h`;
    if (!src) {
      if (entry[item.scriptKey]) await syncEntryNewDocScript(entry, item.scriptKey, '');
      entry[sigKey] = '';
      return;
    }
    const hash = hashScriptSource(src, 24);
    if (entry[item.scriptKey] && entry[sigKey] === hash) return;
    const id = await syncEntryNewDocScript(entry, item.scriptKey, src);
    entry[sigKey] = id ? hash : '';
  }));
}

module.exports = {
  ...runner,
  runWithConcurrency,
  buildCh1NewDocPlanLocal,
  syncEntryNewDocScript,
  syncCh1NewDocOnEntry,
  syncRuntimeChannelScriptsOnEntry,
};
