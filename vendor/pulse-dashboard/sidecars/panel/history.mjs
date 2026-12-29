// Upstream: ATtacK030130/antigrative-dashboard v0.9.1 (MIT License — Copyright (c) 2026 AG Pulse contributors)
// Integrated & adapted for Obsidian Prism under GPL-3.0-only compatibility terms.
import { readFile, mkdir, writeFile, rename, unlink, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { safeContext } from './context.mjs';
import { safeTranscriptStats } from './transcript.mjs';
import { RATE_VERSION, RATE_REASONS } from './rate-quality.mjs';
import { safeTaskUsage } from './task-usage.mjs';
import { normalizeConversationId } from './delegation.mjs';
import { platformPaths } from '../../compat/platform.mjs';
import { PruneHysteresis, runBoundedPool } from './usage-file-cache.mjs';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPE = /^[0-9a-f]{64}$/;
const numeric = ['steps','rounds','requests','measuredRequests','missingTiming','tps','sessionTps','windowTps','responseTps','latestTps','peakTps','streamingSeconds','modelSeconds','toolSeconds','ttftSeconds','sessionTtftSeconds','latestTtftSeconds','excludedTiming','rateWarnings'];
const counts = ['input','output','responseOutput','thinkingOutput','cacheRead','cacheWrite'];
const cache = ['inputTokens','cachedTokens','cacheWriteTokens','uncachedTokens','outputTokens','measuredRequests','missingRequests','totalTokens','hitRate','latestHitRate','latestInputTokens','latestCachedTokens','latestCacheWriteTokens','breakCount'];
const tokens = ['inputTokens','cachedTokens','cacheWriteTokens','uncachedTokens','outputTokens','measuredRequests','inputRequests','outputRequests','missingInputRequests','missingOutputRequests','totalTokens'];
const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;

const tokenNumber = value => number(value) && Number.isSafeInteger(value);

export function safeMetrics(value, conversationId) {
  if (!GUID.test(conversationId) || !value || typeof value !== 'object') throw new Error('Invalid conversation statistics');
  const result = { conversationId, counts: {}, cache: {}, source: 'Antigravity request metadata' };
  for (const key of numeric) result[key] = number(value[key]) ? value[key] : null;
  for (const key of counts) result.counts[key] = tokenNumber(value.counts?.[key]) ? value.counts[key] : 0;
  for (const key of cache) result.cache[key] = ((key==='hitRate'||key==='latestHitRate')?number:tokenNumber)(value.cache?.[key]) ? value.cache[key] : null;
  if (result.cache.hitRate > 1) result.cache.hitRate = null;
  if (result.cache.latestHitRate > 1) result.cache.latestHitRate = null;
  if (result.cache.breakCount === null && value.cache && typeof value.cache === 'object') result.cache.breakCount = 0;
  result.cache.latestBreak = value.cache?.latestBreak === true;
  for (const key of ['complete','latestShortSample']) result[key] = value[key] === true;
  result.cache.complete = value.cache?.complete === true;
  result.tokens = {};
  if (value.tokens && typeof value.tokens === 'object') {
    for (const key of tokens) result.tokens[key] = tokenNumber(value.tokens[key]) ? value.tokens[key] : null;
    for (const key of ['uncachedRequests','cachedRequests','cacheWriteRequests']) result.tokens[key] =
      tokenNumber(value.tokens[key]) ? value.tokens[key] : result.tokens.inputRequests;
    result.tokens.outputAvailable = tokenNumber(result.tokens.outputTokens) &&
      (value.tokens.outputAvailable === true || result.tokens.outputRequests > 0);
    const suppliedTotal = result.tokens.totalTokens;
    const total = (result.tokens.inputTokens??0)+(result.tokens.outputTokens??0);
    result.tokens.totalTokens = (result.tokens.inputTokens!==null||result.tokens.outputTokens!==null)&&tokenNumber(total) ? total : null;
    result.tokens.coverageUnknown = value.tokens.coverageUnknown === true || tokens.some(key=>result.tokens[key]===null) || suppliedTotal!==result.tokens.totalTokens;
    result.tokens.complete = value.tokens.complete === true && !result.tokens.coverageUnknown &&
      result.tokens.missingInputRequests === 0 && result.tokens.missingOutputRequests === 0 &&
      result.tokens.inputRequests === result.requests && result.tokens.outputRequests === result.requests &&
      tokens.every(key=>result.tokens[key]!==null) &&
      result.tokens.inputTokens === result.tokens.uncachedTokens+result.tokens.cachedTokens+result.tokens.cacheWriteTokens &&
      suppliedTotal === result.tokens.totalTokens;
  } else {
    const inputRequests = result.cache.measuredRequests || 0;
    const outputAvailable = tokenNumber(value.counts?.output);
    for (const [key,counter] of [['uncachedTokens','input'],['cachedTokens','cacheRead'],['cacheWriteTokens','cacheWrite']]) {
      result.tokens[key] = tokenNumber(value.counts?.[counter]) ? value.counts[counter] : result.cache[key] || 0;
    }
    const inputTotal=result.tokens.uncachedTokens+result.tokens.cachedTokens+result.tokens.cacheWriteTokens;
    result.tokens.inputTokens=tokenNumber(inputTotal)?inputTotal:null;
    const minimumCoverage=field=>Math.max(inputRequests,result.tokens[field]>0?1:0);
    const total=(result.tokens.inputTokens??0)+result.counts.output;
    Object.assign(result.tokens,{outputTokens:result.counts.output,inputRequests,outputRequests:null,outputAvailable,
      uncachedRequests:minimumCoverage('uncachedTokens'),cachedRequests:minimumCoverage('cachedTokens'),cacheWriteRequests:minimumCoverage('cacheWriteTokens'),
      measuredRequests:Math.max(inputRequests,result.counts.output>0||inputTotal>0?1:0),
      missingInputRequests:Math.max(0,(result.requests||0)-inputRequests),
      missingOutputRequests:null,coverageUnknown:true,
      totalTokens:tokenNumber(total)?total:null,
      complete:false});
  }
  for (const key of ['speedRestoredFromHistory','cacheRestoredFromHistory']) result[key] = value[key] === true;
  for (const key of ['speedSavedAt','cacheSavedAt','lastActiveAt']) result[key] = typeof value[key] === 'string' && Number.isFinite(Date.parse(value[key])) ? new Date(value[key]).toISOString() : null;
  result.recentTps = Array.isArray(value.recentTps) ? value.recentTps.filter(v => number(v) && v > 0).slice(-16).map(v => Math.round(v * 10) / 10) : [];
  result.rateBasis = ['total-output','response','all-output'].includes(value.rateBasis) ? value.rateBasis : 'all-output';
  result.model = typeof value.model === 'string' ? value.model.slice(0,256) : null;
  result.status = typeof value.status === 'string' && /^[A-Z0-9_]+$/.test(value.status) ? value.status : null;
  result.context = safeContext(value.context) || null;
  const task=safeTaskUsage(value.taskUsage);
  if(task)result.taskUsage=task;
  const previousTask=safeTaskUsage(value.previousTaskUsage);
  if(previousTask)result.previousTaskUsage=previousTask;
  if(Array.isArray(value.delegatedConversations))result.delegatedConversations=[...new Set(value.delegatedConversations.map(normalizeConversationId).filter(id=>id&&id!==conversationId.toLowerCase()))].slice(0,128);
  const transcript=safeTranscriptStats(value.transcriptStats);
  if(transcript&&['ready','partial'].includes(transcript.status)&&(transcript.matchedSteps>0||transcript.complete))result.transcriptStats=transcript;
  result.rateVersion = value.rateVersion === RATE_VERSION ? RATE_VERSION : 0;
  result.timingReasons = Object.fromEntries(RATE_REASONS.map(key=>[key,number(value.timingReasons?.[key]) ? value.timingReasons[key] : 0]));
  result.latestRateStatus = ['ok','missing','unreliable'].includes(value.latestRateStatus) ? value.latestRateStatus : 'missing';
  if (result.rateVersion !== RATE_VERSION) {
    result.tps = result.sessionTps = result.windowTps = result.responseTps = result.latestTps = result.peakTps = result.streamingSeconds = null;
    result.recentTps = [];
    result.measuredRequests = 0;
    result.rateBasis = 'all-output';
    result.latestRateStatus = 'legacy';
    result.latestShortSample = false;
  }
  result.routedModel = typeof value.routedModel === 'string' && value.routedModel ? value.routedModel.slice(0, 256) : null;
  result.selectedModel = typeof value.selectedModel === 'string' && value.selectedModel ? value.selectedModel.slice(0, 256) : null;
  result.modelEnum = typeof value.modelEnum === 'string' && value.modelEnum ? value.modelEnum.slice(0, 256) : null;
  result.routeMismatch = value.routeMismatch === true;
  const nLcr = number(value.latestCacheRate) && value.latestCacheRate >= 0 && value.latestCacheRate <= 1 ? value.latestCacheRate : null;
  const nAcr = number(value.avgCacheRate) && value.avgCacheRate >= 0 && value.avgCacheRate <= 1 ? value.avgCacheRate : null;
  result.latestCacheRate = nLcr ?? result.cache?.latestHitRate ?? null;
  result.avgCacheRate = nAcr ?? result.cache?.hitRate ?? null;
  if (value.forkSliced === true) result.forkSliced = true;
  return result;
}

export function usableMetrics(metrics) {
  return number(metrics?.tps) && metrics.measuredRequests > 0 || metrics?.tokens?.measuredRequests > 0 || metrics?.cache?.measuredRequests > 0 ||
    metrics?.requests > 0 && metrics?.counts?.output > 0 || !!safeContext(metrics?.context) || safeTaskUsage(metrics?.taskUsage)?.tokens.measuredRequests > 0;
}

export function shouldKeepSaved(saved, fresh) {
  if (fresh?.forkSliced === true && saved?.forkSliced !== true && usableMetrics(fresh)) return false;
  return usableMetrics(saved) && (!usableMetrics(fresh) || fresh.complete === false ||
    fresh.requests < saved.requests || fresh.counts?.output < saved.counts?.output);
}

export function reconcileMetrics(saved, fresh, savedAt = null) {
  if (shouldKeepSaved(saved,fresh)) return {...saved,taskUsage:safeTaskUsage(fresh.taskUsage)||safeTaskUsage(saved.taskUsage),delegatedConversations:fresh.delegatedConversations||saved.delegatedConversations,transcriptStats:fresh.transcriptStats||null,transcriptRestoredFromHistory:false,context:fresh.context || null,contextRestored:false,
    restoredFromHistory:true,savedAt};
  const result = {...fresh,contextRestored:false,transcriptRestoredFromHistory:false,restoredFromHistory:false,
    speedRestoredFromHistory:fresh.speedRestoredFromHistory===true,
    cacheRestoredFromHistory:fresh.cacheRestoredFromHistory===true};
  if (!usableMetrics(saved)) return result;
  if (!(fresh?.forkSliced === true && saved?.forkSliced !== true) && (fresh.cache?.measuredRequests||0) < (saved.cache?.measuredRequests||0)) {
    result.cache = saved.cache;
    result.latestCacheRate = saved.cache?.latestHitRate ?? result.latestCacheRate ?? null;
    result.avgCacheRate = saved.cache?.hitRate ?? result.avgCacheRate ?? null;
    result.cacheRestoredFromHistory = true;
    result.cacheSavedAt = saved.cacheSavedAt || savedAt;
  }
  return result;
}

export class SessionHistory {
  pending = new Map();
  _prunePromise = null;
  _recent = new Map();
  constructor(directory = join(platformPaths().data, 'history-v1'), {io={}, maxFiles=300, pruneOptions=null}={}) {
    this.directory = directory;
    this.maxFiles = Number.isInteger(maxFiles) && maxFiles > 0 ? maxFiles : 300;
    this.io={readFile,mkdir,writeFile,rename,unlink,readdir,stat,...io};
    this._canCacheRecent = this.io.readFile === readFile && this.io.writeFile === writeFile && this.io.rename === rename && this.io.stat === stat;
    this._pruneState = new PruneHysteresis({ maxFiles: this.maxFiles, ...(pruneOptions || {}) });
  }
  get _knownFileCount() { return this._pruneState.knownFileCount; }
  set _knownFileCount(v) { this._pruneState.knownFileCount = v; }
  get _pruneWrites() { return this._pruneState.pruneWrites; }
  set _pruneWrites(v) { this._pruneState.pruneWrites = v; }
  _setRecent(file, entry) {
    if (this._recent.has(file)) this._recent.delete(file);
    this._recent.set(file, entry);
    while (this._recent.size > 64) this._recent.delete(this._recent.keys().next().value);
  }
  async pruneOldFiles(maxFiles = this.maxFiles) {
    if (!Number.isInteger(maxFiles) || maxFiles <= 0) return 0;
    let scopeEntries;
    try { scopeEntries = await this.io.readdir(this.directory, { withFileTypes: true }); }
    catch { return 0; }
    const targets = [];
    for (const se of scopeEntries) {
      if (!se?.isDirectory?.()) continue;
      const scopeDir = join(this.directory, se.name);
      let entries;
      try { entries = await this.io.readdir(scopeDir, { withFileTypes: true }); }
      catch { continue; }
      for (const e of entries) {
        if (!e?.isFile?.() || !e.name.endsWith('.json')) continue;
        targets.push(join(scopeDir, e.name));
      }
    }
    const stats = await runBoundedPool(targets, 16, async (full) => {
      try {
        const st = await this.io.stat(full);
        return { path: full, mtimeMs: Number.isFinite(st?.mtimeMs) ? st.mtimeMs : 0 };
      } catch { return null; }
    });
    const files = stats.filter(Boolean);
    this._pruneState.noteScanResult(files.length, 0);
    if (files.length <= maxFiles) return 0;
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const excess = files.length - maxFiles;
    let removed = 0;
    for (let i = 0; i < files.length && removed < excess; i++) {
      if (this.pending?.has(files[i].path)) continue;
      try {
        await this.io.unlink(files[i].path);
        this._recent.delete(files[i].path);
        removed++;
      } catch {}
    }
    this._pruneState.noteScanResult(files.length, removed);
    return removed;
  }
  async _maybePrune(isNewFile) {
    if (!this._pruneState.shouldPrune(isNewFile)) return;
    if (!this._prunePromise) {
      this._prunePromise = this.pruneOldFiles().catch(() => { this._pruneState.noteScanError(); return 0; }).finally(() => { this._prunePromise = null; });
    }
    await this._prunePromise;
  }
  file(scope, id) {
    if (!SCOPE.test(scope) || !GUID.test(id)) throw new Error('Invalid history scope');
    return join(this.directory, scope, id.toLowerCase() + '.json');
  }
  async _loadEntry(scope, id) {
    if (!scope) return null;
    try {
      const target = this.file(scope, id);
      let st = null;
      if (this._canCacheRecent) {
        const cached = this._recent.get(target);
        if (cached) {
          st = await this.io.stat(target);
          if (cached.mtimeMs === st.mtimeMs && cached.size === st.size && (cached.ctimeMs ?? -1) === (st.ctimeMs ?? -1) && (cached.ino ?? -1) === (st.ino ?? -1)) {
            this._setRecent(target, cached);
            return cached;
          }
        }
      }
      const text = await this.io.readFile(target, 'utf8');
      if (text.length > 65536) return null;
      const record = JSON.parse(text);
      if (record.schema !== 1 || record.account !== scope || record.conversationId !== id.toLowerCase() || !Number.isFinite(Date.parse(record.savedAt))) return null;
      const metrics = safeMetrics(record.metrics, id);
      if (!usableMetrics(metrics)) return null;
      const entry = { metrics, savedAt: record.savedAt, metricsJson: null };
      if (this._canCacheRecent) {
        if (!st) try { st = await this.io.stat(target); } catch {}
        if (st) {
          entry.mtimeMs = st.mtimeMs;
          entry.size = st.size;
          entry.ctimeMs = st.ctimeMs ?? -1;
          entry.ino = st.ino ?? -1;
          this._setRecent(target, entry);
        }
      }
      return entry;
    } catch { return null; }
  }
  async load(scope, id) {
    const entry = await this._loadEntry(scope, id);
    return entry ? { metrics: entry.metrics, savedAt: entry.savedAt } : null;
  }
  async save(scope, id, value, {isCurrent=()=>true}={}) {
    if (!scope||isCurrent()!==true) return null;
    const key = this.file(scope,id);
    const previous = this.pending.get(key) || Promise.resolve();
    const pending = previous.catch(()=>{}).then(()=>isCurrent()===true?this.write(scope,id,value,{isCurrent}):null);
    this.pending.set(key,pending);
    try { return await pending; }
    finally { if (this.pending.get(key) === pending) this.pending.delete(key); }
  }
  async write(scope, id, value, {isCurrent=()=>true}={}) {
    if(isCurrent()!==true)return null;
    let metrics = safeMetrics(value,id);
    const file = this.file(scope,id);
    if (!usableMetrics(metrics)) return null;
    const prevEntry = await this._loadEntry(scope,id);
    if(isCurrent()!==true)return null;
    if (prevEntry && shouldKeepSaved(prevEntry.metrics,metrics)) {
      if (!metrics.context&&!Object.hasOwn(value,'transcriptStats')&&!Object.hasOwn(value,'taskUsage')) return { metrics: prevEntry.metrics, savedAt: prevEntry.savedAt };
      metrics = safeMetrics(reconcileMetrics(prevEntry.metrics,metrics,prevEntry.savedAt), id);
    } else if (prevEntry) {
      metrics = safeMetrics(reconcileMetrics(prevEntry.metrics,metrics,prevEntry.savedAt), id);
    }
    const nextMetricsJson = JSON.stringify(metrics);
    if (prevEntry) {
      if (prevEntry.metricsJson === null) prevEntry.metricsJson = JSON.stringify(prevEntry.metrics);
      if (prevEntry.metricsJson === nextMetricsJson) return { metrics: prevEntry.metrics, savedAt: prevEntry.savedAt };
    }
    const convId = id.toLowerCase();
    const savedAt = new Date().toISOString();
    const payload = `{"schema":1,"account":${JSON.stringify(scope)},"conversationId":${JSON.stringify(convId)},"savedAt":${JSON.stringify(savedAt)},"metrics":${nextMetricsJson}}`;
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      await this.io.mkdir(join(this.directory,scope),{recursive:true});
      if(isCurrent()!==true)return null;
      await this.io.writeFile(temporary,payload,{encoding:'utf8',mode:0o600});
      if(isCurrent()!==true){await this.io.unlink(temporary).catch(()=>{});return null;}
      await this.io.rename(temporary,file);
      if (this._canCacheRecent) {
        try {
          const st = await this.io.stat(file);
          this._setRecent(file, { metrics, savedAt, metricsJson: nextMetricsJson, mtimeMs: st.mtimeMs, size: st.size, ctimeMs: st.ctimeMs ?? -1, ino: st.ino ?? -1 });
        } catch { this._recent.delete(file); }
      }
      await this._maybePrune(!prevEntry);
    }
    catch (error) { await this.io.unlink(temporary).catch(()=>{});if(isCurrent()!==true)return null;throw error; }
    return {metrics,savedAt};
  }
}
