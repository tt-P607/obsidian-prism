// Ch1 双脚本拆分（Core + BootCfg）与通道盘缓存元数据安全更新辅助（L2，供 bundle-cache.cjs 复用）
'use strict';

const path = require('path');
const { sha256Text, serializeJsonForEval } = require('../utils/fs-safe.cjs');
const { isShardedCachePath, resolveChannelShardFilename } = require('./cache-validate.cjs');

function splitCh1InjectExpressionWithTemplate(expr, template) {
  if (typeof expr !== 'string' || !expr || !template) return null;
  const prefix = template.basePrefix;
  const suffix = template.baseSuffix;
  const coreHash = template.baseSha256;
  if (!prefix || !suffix || typeof coreHash !== 'string' || !/^[0-9a-f]{64}$/i.test(coreHash)) return null;
  if (expr.length <= prefix.length + suffix.length) return null;
  if (!expr.startsWith(prefix) || !expr.endsWith(suffix)) return null;
  const bootCfgJson = expr.slice(prefix.length, expr.length - suffix.length);
  if (!bootCfgJson || bootCfgJson[0] !== '{' || bootCfgJson[bootCfgJson.length - 1] !== '}' || bootCfgJson.length > 131072) {
    return null;
  }
  try {
    const parsed = JSON.parse(bootCfgJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  } catch {
    return null;
  }
  const coreHashJson = serializeJsonForEval(coreHash);
  const coreSource = `(()=>{const f=function(__agPrismBootArg__){${prefix}__agPrismBootArg__${suffix}};f.__h=${coreHashJson};globalThis.__agPrismBootCore=f;})();`;
  const bootSource = `globalThis.__agPrismBootCore&&globalThis.__agPrismBootCore.__h===${coreHashJson}&&globalThis.__agPrismBootCore(${bootCfgJson});`;
  return {
    coreSource,
    bootSource,
    coreHash,
    bootHash: sha256Text(bootCfgJson),
    codeHash: template.codeHash || '',
  };
}

function patchChannelDiskMetaRecord({
  io,
  pendingWrites,
  queueWrite,
  persistChannels,
  cachePath,
  channelName,
  metaPatch,
  opts = null,
}) {
  if (!cachePath || !channelName || !metaPatch || typeof metaPatch !== 'object') return false;
  const resolved = path.resolve(cachePath);
  const deferCacheWrite = Boolean(opts && opts.deferCacheWrite === true);
  const pendingBucket = pendingWrites.get(resolved);
  if (pendingBucket?.records && Object.prototype.hasOwnProperty.call(pendingBucket.records, channelName)) {
    pendingBucket.records[channelName] = { ...pendingBucket.records[channelName], ...metaPatch };
    return true;
  }
  const sharded = isShardedCachePath(resolved, opts);
  let existingEnt = null;
  if (sharded) {
    const shardFile = resolveChannelShardFilename(channelName);
    if (shardFile) {
      const loaded = io.readValidBundleCacheRootSync(path.join(resolved, shardFile), false, { sharded: false });
      if (loaded && loaded.channel === channelName && loaded.entry && typeof loaded.entry === 'object') {
        existingEnt = loaded.entry;
      }
    }
  } else {
    const root = io.readValidBundleCacheRootSync(resolved, false, opts);
    if (root?.channels && Object.prototype.hasOwnProperty.call(root.channels, channelName)) {
      existingEnt = root.channels[channelName];
    }
  }
  if (!existingEnt || typeof existingEnt !== 'object') return false;
  const updated = { ...existingEnt, ...metaPatch };
  if (deferCacheWrite) {
    queueWrite(resolved, channelName, updated, opts);
    return true;
  }
  return persistChannels(resolved, { [channelName]: updated }, opts);
}

module.exports = {
  splitCh1InjectExpressionWithTemplate,
  patchChannelDiskMetaRecord,
};
