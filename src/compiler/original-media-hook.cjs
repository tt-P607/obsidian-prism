// 独立维护 originalMediaPaths（附件原路径透传与 Ctrl+V 原图落盘）与 Ch1 编译/热刷新链路之间的最小接入点
'use strict';

const fs = require('fs');
const path = require('path');
const { getFileSig } = require('../utils/fs-safe.cjs');
const { minifySingleSource } = require('./js-string-pool.cjs');

let _cache = { sig: '', min: '' };

function readOriginalMediaMinified(rootDir) {
  try {
    const filePath = path.join(rootDir, 'src', 'runtime', 'original-media-paths.js');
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

function buildOriginalMediaInjectSource(rootDir, config) {
  if (config?.originalMediaPaths !== true) return '';
  const min = readOriginalMediaMinified(rootDir);
  if (!min) return '';
  return `try{(()=>{const module=undefined;${min};(typeof window!=='undefined'&&window.__agPrismOriginalMediaPaths||globalThis.__agPrismOriginalMediaPaths)?.sync?.(true,typeof window!=='undefined'?window:globalThis);})();}catch{}`;
}

function wrapOriginalMediaInject(rootDir, config, expr) {
  const prefix = buildOriginalMediaInjectSource(rootDir, config);
  return prefix ? `${prefix}\n${expr}` : expr;
}

function buildOriginalMediaRefreshSource(_rootDir, config) {
  const on = config?.originalMediaPaths === true ? 'true' : 'false';
  return `try{(W.__agPrismOriginalMediaPaths||G.__agPrismOriginalMediaPaths)?.sync?.(${on},W);}catch{}`;
}

module.exports = {
  buildOriginalMediaInjectSource,
  wrapOriginalMediaInject,
  buildOriginalMediaRefreshSource,
};
