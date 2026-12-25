// 独立维护 compactMediaBudget（旧图省流）与 Ch1 编译/热刷新链路之间的最小接入点
'use strict';

const fs = require('fs');
const path = require('path');
const { getFileSig } = require('../utils/fs-safe.cjs');
const { minifySingleSource } = require('./js-string-pool.cjs');

let _cache = { sig: '', min: '' };

function readCompactMediaMinified(rootDir) {
  try {
    const filePath = path.join(rootDir, 'src', 'runtime', 'compact-media-budget.js');
    const sig = getFileSig(filePath);
    if (_cache.sig !== sig) {
      const source = fs.readFileSync(filePath, 'utf8');
      _cache = { sig, min: minifySingleSource(source, { allowMemberProps: false }) };
    }
    return _cache.min;
  } catch {
    return '';
  }
}

function buildCompactMediaInjectSource(rootDir, config, { armHold = false } = {}) {
  if (config?.compactMediaBudget !== true) return '';
  const min = readCompactMediaMinified(rootDir);
  if (!min) return '';
  const holdCall = armHold ? 'm?.armBootHold?.();' : '';
  return `try{(()=>{const module=undefined;${min};const w=typeof window!=='undefined'?window:globalThis,m=w.__agPrismCompactMediaBudget||globalThis.__agPrismCompactMediaBudget;m?.sync?.(true,w);${holdCall}})();}catch{}`;
}

function wrapCompactMediaInject(rootDir, config, expr) {
  const prefix = buildCompactMediaInjectSource(rootDir, config, { armHold: true });
  return prefix ? `${prefix}\n${expr}` : expr;
}

function buildCompactMediaRefreshSource(_rootDir, config) {
  const on = config?.compactMediaBudget === true ? 'true' : 'false';
  return `try{(W.__agPrismCompactMediaBudget||G.__agPrismCompactMediaBudget)?.sync?.(${on},W);}catch{}`;
}

module.exports = {
  buildCompactMediaInjectSource,
  wrapCompactMediaInject,
  buildCompactMediaRefreshSource,
};
