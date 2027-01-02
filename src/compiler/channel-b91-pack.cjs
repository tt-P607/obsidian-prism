// Shared cross-module string/member-property pool packer backed by RFC 1951 Deflate + Safe-Base91 (0 eval, 0 new Function)
'use strict';

const vm = require('vm');
const { tokenizeJs } = require('./js-tokenizer.cjs');
const { mangleSafeLocals } = require('./js-mangler.cjs');
const { decodeSimpleJsString, minifyEmbeddedCssTemplate } = require('./js-serializer.cjs');
const { desugarInterpolatedTemplateTokens, foldStaticCssConstTokens } = require('./part-preprocess.cjs');
const { scanModulePoolCandidates, applyModulePoolReplacements } = require('./js-string-pool.cjs');
const { packDeflateBase91Expr } = require('./pack-deflate-b91.cjs');

function isInRanges(idx, ranges) {
  for (let i = 0; i < ranges.length; i++) {
    if (idx >= ranges[i][0] && idx < ranges[i][1]) return true;
  }
  return false;
}

function collectExtraPoolStrings(tokens, occurrences, minStrBytes) {
  const prevSig = new Array(tokens.length).fill(null);
  const nextSig = new Array(tokens.length).fill(null);
  let last = null;
  for (let i = 0; i < tokens.length; i++) {
    prevSig[i] = last;
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i];
  }
  last = null;
  for (let i = tokens.length - 1; i >= 0; i--) {
    nextSig[i] = last;
    if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i];
  }

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'lit' || (t.val[0] !== "'" && t.val[0] !== '"')) continue;
    const p = prevSig[i];
    const nx = nextSig[i];
    if (nx && nx.val === ':' && p && (p.val === '{' || p.val === ',')) continue;
    if (p && (p.val === 'case' || p.val === 'import' || p.val === 'export' || p.val === 'from')) continue;
    const decoded = decodeSimpleJsString(t.val);
    if (!decoded || decoded === 'use strict' || decoded.includes('\x7f')) continue;
    if (Buffer.byteLength(decoded, 'utf8') < minStrBytes) continue;
    let list = occurrences.get(decoded);
    if (!list) {
      list = [];
      occurrences.set(decoded, list);
    }
    if (!list.some((x) => x.startIdx === i)) {
      list.push({ kind: 'str', startIdx: i, endIdx: i, origBytes: Buffer.byteLength(t.val, 'utf8') });
    }
  }
}

/**
 * Pack one or more JS parts into a single CSP-safe (0 eval / 0 new Function) block
 * whose shared string / member-property table is compressed via RFC 1951 Deflate + Safe-Base91.
 *
 * @param {Array<{ src: string, allowMemberProps?: boolean, minifyCssTemplates?: boolean, raw?: boolean }>} parts
 * @param {{
 *   baseline?: string,
 *   filename?: string,
 *   sharedGlobal?: boolean,
 *   memLevel?: number,
 *   minStrBytes?: number,
 *   minSavingsBytes?: number,
 * }} [opts]
 * @returns {string}
 */
function packChannelPartsWithB91(parts, opts = {}) {
  const baseline = typeof opts.baseline === 'string' ? opts.baseline : '';
  if (!Array.isArray(parts) || parts.length === 0) return baseline;

  const sharedGlobal = opts.sharedGlobal !== false;
  const memLevel = Number.isInteger(opts.memLevel) ? opts.memLevel : 6;
  const minStrBytes = Number.isInteger(opts.minStrBytes) ? opts.minStrBytes : 5;
  const minSavingsBytes = Number.isInteger(opts.minSavingsBytes) ? opts.minSavingsBytes : 20;
  const filename = typeof opts.filename === 'string' && opts.filename ? opts.filename : 'channel-b91-bundle.js';

  try {
    const allTokens = [];
    const noMemberPropRanges = [];
    let anyMemberPropsAllowed = false;

    for (const part of parts) {
      if (!part || typeof part.src !== 'string' || !part.src.trim()) continue;
      const allowMP = part.allowMemberProps !== false;
      if (allowMP) anyMemberPropsAllowed = true;
      let pre = part.src;
      if (part.minifyCssTemplates !== false) pre = minifyEmbeddedCssTemplate(pre);
      const partTokens = part.raw
        ? tokenizeJs(pre)
        : desugarInterpolatedTemplateTokens(mangleSafeLocals(foldStaticCssConstTokens(tokenizeJs(pre))));
      if (allTokens.length > 0) allTokens.push({ type: 'punc', val: ';' }, { type: 'nl', val: '\n' });
      const wrapBlock = !part.raw && parts.length > 1;
      if (wrapBlock) allTokens.push({ type: 'punc', val: '{' });
      const rangeStart = allTokens.length;
      for (let i = 0; i < partTokens.length; i++) allTokens.push(partTokens[i]);
      const rangeEnd = allTokens.length;
      if (wrapBlock) allTokens.push({ type: 'punc', val: '}' });
      if (!allowMP) noMemberPropRanges.push([rangeStart, rangeEnd]);
    }

    if (allTokens.length === 0) return baseline;

    const occurrences = scanModulePoolCandidates(allTokens, anyMemberPropsAllowed);
    collectExtraPoolStrings(allTokens, occurrences, minStrBytes);

    const selected = [];
    for (const [strVal, rawList] of occurrences.entries()) {
      const list = rawList.filter((x) => {
        if (x.kind !== 'str' && isInRanges(x.startIdx, noMemberPropRanges)) return false;
        return x.kind === 'str' ? x.origBytes > 2 : x.origBytes > 4;
      });
      if (!list.length) continue;
      const vb = Buffer.byteLength(strVal, 'utf8');
      const save = list.reduce((s, x) => s + x.origBytes - (x.kind === 'str' ? 2 : 4), 0);
      const hc = 3 + 0.42 * (vb + 1);
      if (save > hc || (list.some((x) => x.kind === 'str') && vb >= 8)) {
        selected.push({ strVal, list, totalOrig: save - hc });
      }
    }

    if (!selected.length) return baseline;
    selected.sort((a, b) => b.list.length - a.list.length || b.totalOrig - a.totalOrig);

    const packed = applyModulePoolReplacements(allTokens, selected, (items, bodyCode) => {
      const sorted = [...items].sort((a, b) => (a.strVal < b.strVal ? -1 : a.strVal > b.strVal ? 1 : 0));
      const joined = sorted.map((x) => x.strVal).join('\x7f');
      const poolExpr = packDeflateBase91Expr(joined, { forceB91: true, sharedGlobal, memLevel });
      return `{const[${sorted.map((x) => x.varName).join(',')}]=${poolExpr}.split("\\x7f");${bodyCode}}`;
    });

    if (packed && (!baseline || Buffer.byteLength(packed, 'utf8') + minSavingsBytes < Buffer.byteLength(baseline, 'utf8'))) {
      new vm.Script(packed, { filename });
      return packed;
    }
  } catch {}

  return baseline;
}

function packChannelSourceWithB91(rawSource, opts = {}) {
  return packChannelPartsWithB91(
    [{ src: rawSource, allowMemberProps: opts.allowMemberProps !== false, minifyCssTemplates: opts.minifyCssTemplates !== false }],
    opts
  );
}

module.exports = {
  packChannelPartsWithB91,
  packChannelSourceWithB91,
};
