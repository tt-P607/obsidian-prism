// Ch13 遥测编译产物无损后处理：折叠冗余 typeof 宿卫查找、清理块尾安全换行并执行声明级 1/2 字符双射频次换名（0 eval）
'use strict';

const vm = require('vm');
const {
  RESERVED_OR_GLOBAL,
  JS_KEYWORDS,
  BLOCK_PREV_TOKENS,
  tokenizeJs,
} = require('../compiler/js-tokenizer.cjs');
const { serializeTokens } = require('../compiler/js-serializer.cjs');

function foldHostGuardsAndBlockNewlines(code) {
  let out = code;
  const wMatch = /([A-Za-z_$][A-Za-z0-9_$]*)=typeof window/.exec(out);
  const dMatch = /([A-Za-z_$][A-Za-z0-9_$]*)=typeof document/.exec(out);
  const nullMatch = /,([A-Za-z_$][A-Za-z0-9_$]*)=null[,;]/.exec(out);
  const wV = wMatch?.[1];
  const dV = dMatch?.[1];
  const nV = nullMatch?.[1];
  if (wV && dV) {
    out = out
      .replace(new RegExp(`\\(\\(\\!\\!${dV}\\)\\?document:([A-Za-z0-9_$]+)\\)`, 'g'), `(${dV}||$1)`)
      .replace(new RegExp(`\\(\\(\\!\\!${wV}\\)\\?window:([A-Za-z0-9_$]+)\\)`, 'g'), `(${wV}||$1)`)
      .replace(new RegExp(`\\(\\(\\!\\!${wV}\\)&&window`, 'g'), `(${wV}&&${wV}`)
      .replace(new RegExp(`if\\(\\(\\!\\!${wV}\\)\\)window`, 'g'), `if(${wV})${wV}`);
    if (nV) {
      out = out
        .replace(new RegExp(`\\(${dV}\\|\\|${nV}\\)`, 'g'), dV)
        .replace(new RegExp(`\\(${wV}\\|\\|${nV}\\)`, 'g'), wV);
    }
  }
  return out.replace(/\}\n(?=[A-Za-z_$({[])/g, '}');
}

function swapDeclaredIdentifiersByFrequency(out) {
  const toks = tokenizeJs(out);
  const sigIdx = [];
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].type !== 'ws' && toks[i].type !== 'nl') sigIdx.push(i);
  }
  const banned = new Set([...RESERVED_OR_GLOBAL, ...JS_KEYWORDS, 'bC', 'tH', 'eval', 'with', 'arguments']);
  const occurrences = new Map();
  const declared = new Set();
  const bStack = [];
  const tern = [];
  let colonBlk = false;
  let pendCls = '';
  let inCls = 0;
  for (let si = 0; si < sigIdx.length; si++) {
    const i = sigIdx[si];
    const t = toks[i];
    const p = si > 0 ? toks[sigIdx[si - 1]] : null;
    const p2 = si > 1 ? toks[sigIdx[si - 2]] : null;
    const n = si + 1 < sigIdx.length ? toks[sigIdx[si + 1]] : null;
    if (t.type === 'lit' && t.val.endsWith('${')) {
      bStack.push('{_tpl');
      tern[bStack.length] = 0;
      colonBlk = false;
      continue;
    }
    if (t.type === 'punc') {
      const d = bStack.length;
      if (t.val === '?') { tern[d] = (tern[d] || 0) + 1; colonBlk = false; continue; }
      if (t.val === ':') {
        if ((tern[d] || 0) > 0) { tern[d]--; colonBlk = false; }
        else colonBlk = d === 0 || bStack[d - 1] === '{_blk';
        continue;
      }
      const wasCB = colonBlk;
      colonBlk = false;
      if (t.val === '(') { bStack.push('('); tern[bStack.length] = 0; }
      else if (t.val === '[') { bStack.push('['); tern[bStack.length] = 0; }
      else if (t.val === '{') {
        if (pendCls) { bStack.push(pendCls); inCls++; pendCls = ''; }
        else bStack.push((!p || BLOCK_PREV_TOKENS.has(p.val) || wasCB) ? '{_blk' : '{_obj');
        tern[bStack.length] = 0;
      } else if (t.val === ')' || t.val === ']' || t.val === '}') {
        tern[bStack.length] = 0;
        if (bStack.pop() === '{_cls') inCls--;
        if (t.val === '}') pendCls = '';
      } else if (t.val === ';') { tern[d] = 0; pendCls = ''; }
      continue;
    }
    colonBlk = false;
    if (t.type !== 'id') continue;
    if (t.val === 'class' && (!p || (p.val !== '.' && p.val !== '?.'))) { pendCls = '{_cls'; continue; }
    if (p && (p.val === '.' || p.val === '?.')) continue;
    const top = bStack[bStack.length - 1] || '{_blk';
    if (inCls > 0 && top === '{_cls') { banned.add(t.val); continue; }
    if (top === '{_obj' && p && (p.val === '{' || p.val === ',') && n && n.val === ':') continue;
    if (top === '{_obj' && p && (p.val === '{' || p.val === ',') && n && n.val === '(') { banned.add(t.val); continue; }
    if (top === '{_obj' && p && (p.val === 'get' || p.val === 'set' || p.val === 'async' || p.val === '*')) { banned.add(t.val); continue; }
    if (top === '{_blk' && n && n.val === ':' && (!p || p.val === '{' || p.val === ';' || p.val === '}' || p.val === ')')) { banned.add(t.val); continue; }
    if (t.val.startsWith('__ag') || t.val.length > 2) continue;
    if (
      (p && (p.val === 'let' || p.val === 'const' || p.val === 'var' || p.val === 'function' || p.val === 'catch')) ||
      (n && (n.val === '=>' || n.val === '=')) ||
      (p && p.val === ',' && p2 && p2.type === 'id') ||
      top === '['
    ) {
      declared.add(t.val);
    }
    const isSh = top === '{_obj' && p && (p.val === '{' || p.val === ',') && n && (n.val === ',' || n.val === '}' || n.val === '=');
    if (!occurrences.has(t.val)) occurrences.set(t.val, []);
    occurrences.get(t.val).push({ idx: i, isSh });
  }
  for (const k of banned) occurrences.delete(k);
  for (const k of occurrences.keys()) if (!declared.has(k)) occurrences.delete(k);

  const info = (k, list) => {
    const sh = list.filter((x) => x.isSh).length;
    return { k, list, tot: list.length, sh, nonSh: list.length - sh };
  };
  const ones = [...occurrences.entries()].filter(([k]) => k.length === 1).map(([k, l]) => info(k, l));
  const twos = [...occurrences.entries()].filter(([k]) => k.length === 2).map(([k, l]) => info(k, l));
  const pairs = [];
  for (const o of ones) {
    for (const w of twos) {
      const gain = w.nonSh - o.nonSh - 2 * w.sh - 3 * o.sh;
      if (gain > 0) pairs.push({ o, w, gain });
    }
  }
  pairs.sort((a, b) => b.gain - a.gain);
  const usedOne = new Set();
  const usedTwo = new Set();
  const replacements = new Map();
  for (const pr of pairs) {
    if (usedOne.has(pr.o.k) || usedTwo.has(pr.w.k)) continue;
    usedOne.add(pr.o.k);
    usedTwo.add(pr.w.k);
    for (const x of pr.o.list) replacements.set(x.idx, x.isSh ? `${pr.o.k}:${pr.w.k}` : pr.w.k);
    for (const x of pr.w.list) replacements.set(x.idx, x.isSh ? `${pr.w.k}:${pr.o.k}` : pr.o.k);
  }
  if (!replacements.size) return out;
  const rebuilt = toks.map((tk, i) => (replacements.has(i) ? { type: 'id', val: replacements.get(i) } : tk));
  const candidate = serializeTokens(rebuilt);
  return Buffer.byteLength(candidate, 'utf8') < Buffer.byteLength(out, 'utf8') ? candidate : out;
}

function optimizePackedTelemetryCode(code) {
  let out = foldHostGuardsAndBlockNewlines(code);
  out = swapDeclaredIdentifiersByFrequency(out);
  if (Buffer.byteLength(out, 'utf8') < Buffer.byteLength(code, 'utf8')) {
    new vm.Script(out, { filename: 'telemetry-channel-bundle.js' });
    return out;
  }
  return code;
}

module.exports = {
  optimizePackedTelemetryCode,
};
