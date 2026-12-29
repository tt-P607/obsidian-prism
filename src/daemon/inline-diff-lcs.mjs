// Obsidian Prism Daemon 行级 LCS Diff 与结构化 UnifiedDiff 解析器（Tier 1）
import {
  INLINE_DIFF_MAX_DIFF_LINES,
  INLINE_DIFF_MAX_LINE_CHARS,
  truncateInlineDiffLine,
} from './inline-diff-filter.mjs';

const DEFAULT_MAX_EDIT_DIST = 2048;
const QUICK_REJECT_DEPTH = 64;
const MAX_MYERS_WORK = 4000000;

function splitNormalizedLines(text) {
  const raw = String(text ?? '');
  if (!raw) return [];
  const s = raw.includes('\r') ? raw.replace(/\r\n/g, '\n') : raw;
  const arr = s.split('\n');
  if (arr.length > 1 && arr[arr.length - 1] === '') arr.pop();
  return arr;
}

function toLegacyLine(sl) {
  if (sl.type === 'hunk') return { kind: 'hunk', ln: '', sign: '@@', text: sl.text };
  if (sl.type === 'add') return { kind: 'add', ln: String(sl.newLine ?? ''), sign: '+', text: sl.text };
  if (sl.type === 'del') return { kind: 'del', ln: String(sl.oldLine ?? ''), sign: '-', text: sl.text };
  return { kind: 'ctx', ln: String(sl.newLine ?? sl.oldLine ?? ''), sign: ' ', text: sl.text };
}

function exceedsEditDistLowerBound(a, aStart, n, b, bStart, m, maxEditDist) {
  // Exact pigeonhole bound: D = n + m - 2*LCS >= n + m - 2*sum(min(cntA, cntB)).
  // Guaranteed zero false rejections for any pair with true edit distance <= maxEditDist.
  const freq = new Map();
  const minKeep = Math.ceil((n + m - maxEditDist) / 2);
  if (minKeep <= 0) return false;
  const buildOnA = n <= m;
  const smallArr = buildOnA ? a : b;
  const smallStart = buildOnA ? aStart : bStart;
  const smallLen = buildOnA ? n : m;
  const largeArr = buildOnA ? b : a;
  const largeStart = buildOnA ? bStart : aStart;
  const largeLen = buildOnA ? m : n;

  for (let i = 0; i < smallLen; i += 1) {
    const line = smallArr[smallStart + i];
    freq.set(line, (freq.get(line) || 0) + 1);
  }
  let overlap = 0;
  for (let j = 0; j < largeLen; j += 1) {
    const line = largeArr[largeStart + j];
    const c = freq.get(line);
    if (c > 0) {
      overlap += 1;
      if (overlap >= minKeep) return false;
      freq.set(line, c - 1);
    }
  }
  return true;
}

function pushDiffRun(runs, kind, aStart, bStart, len) {
  if (len <= 0) return;
  const prev = runs.length > 0 ? runs[runs.length - 1] : null;
  if (prev && prev.kind === kind && prev.aStart + prev.len === aStart && prev.bStart + prev.len === bStart && kind === 'eq') {
    prev.len += len;
    return;
  }
  if (prev && prev.kind === 'del' && kind === 'del' && prev.aStart + prev.len === aStart) {
    prev.len += len;
    return;
  }
  if (prev && prev.kind === 'add' && kind === 'add' && prev.bStart + prev.len === bStart) {
    prev.len += len;
    return;
  }
  runs.push({ kind, aStart, bStart, len });
}

function findMiddleSnake(a, b, aStart, n, bStart, m, vFwd, vRev, offset, maxHalf, maxEditDist, budget, allowQuickReject) {
  const delta = n - m;
  const odd = (delta & 1) !== 0;
  vFwd[offset + 1] = 0;
  vRev[offset + 1] = 0;

  for (let d = 0; d <= maxHalf; d += 1) {
    if (allowQuickReject && d === QUICK_REJECT_DEPTH + 1 && exceedsEditDistLowerBound(a, aStart, n, b, bStart, m, maxEditDist)) {
      return null;
    }
    const minDiag = -d;
    const maxDiag = d;
    const fwdStepCost = 2 * d + 1;
    if (budget.work < fwdStepCost) return null;
    budget.work -= fwdStepCost;

    for (let k = minDiag; k <= maxDiag; k += 2) {
      let x;
      if (k === -d || (k !== d && vFwd[offset + k - 1] < vFwd[offset + k + 1])) {
        x = vFwd[offset + k + 1];
      } else {
        x = vFwd[offset + k - 1] + 1;
      }
      let y = x - k;
      const sx = x;
      const sy = y;
      while (x < n && y < m && a[aStart + x] === b[bStart + y]) {
        x += 1;
        y += 1;
      }
      vFwd[offset + k] = x;
      if (odd) {
        const rk = delta - k;
        if (rk >= -(d - 1) && rk <= d - 1 && x + vRev[offset + rk] >= n) {
          const editDist = 2 * d - 1;
          if (editDist > maxEditDist) return null;
          return { sx, sy, ex: x, ey: y, editDist };
        }
      }
    }

    if (budget.work < fwdStepCost) return null;
    budget.work -= fwdStepCost;

    for (let rk = minDiag; rk <= maxDiag; rk += 2) {
      let rx;
      if (rk === -d || (rk !== d && vRev[offset + rk - 1] < vRev[offset + rk + 1])) {
        rx = vRev[offset + rk + 1];
      } else {
        rx = vRev[offset + rk - 1] + 1;
      }
      let ry = rx - rk;
      const startRx = rx;
      const startRy = ry;
      while (rx < n && ry < m && a[aStart + n - 1 - rx] === b[bStart + m - 1 - ry]) {
        rx += 1;
        ry += 1;
      }
      vRev[offset + rk] = rx;
      if (!odd) {
        const k = delta - rk;
        if (k >= -d && k <= d && vFwd[offset + k] + rx >= n) {
          const editDist = 2 * d;
          if (editDist > maxEditDist) return null;
          return {
            sx: n - rx,
            sy: m - ry,
            ex: n - startRx,
            ey: m - startRy,
            editDist,
          };
        }
      }
    }
  }
  return null;
}

function computeMyersRuns(a, b, aStart, n, bStart, m, runs, vFwd, vRev, offset, maxEditDist, budget, isRoot) {
  let pre = 0;
  while (pre < n && pre < m && a[aStart + pre] === b[bStart + pre]) pre += 1;
  if (pre > 0) pushDiffRun(runs, 'eq', aStart, bStart, pre);

  let suf = 0;
  const remN = n - pre;
  const remM = m - pre;
  while (suf < remN && suf < remM && a[aStart + n - 1 - suf] === b[bStart + m - 1 - suf]) suf += 1;

  const midN = remN - suf;
  const midM = remM - suf;
  const midA = aStart + pre;
  const midB = bStart + pre;

  if (midN > 0 && midM > 0) {
    const maxHalf = Math.min(Math.ceil((midN + midM) / 2), Math.ceil(maxEditDist / 2));
    if (Math.abs(midN - midM) > maxEditDist) {
      pushDiffRun(runs, 'del', midA, midB, midN);
      pushDiffRun(runs, 'add', midA + midN, midB, midM);
    } else {
      const snake = findMiddleSnake(
        a, b, midA, midN, midB, midM, vFwd, vRev, offset, maxHalf, maxEditDist, budget, isRoot
      );
      if (!snake) {
        pushDiffRun(runs, 'del', midA, midB, midN);
        pushDiffRun(runs, 'add', midA + midN, midB, midM);
      } else {
        if (snake.sx > 0 || snake.sy > 0) {
          computeMyersRuns(a, b, midA, snake.sx, midB, snake.sy, runs, vFwd, vRev, offset, maxEditDist, budget, false);
        }
        if (snake.ex > snake.sx) {
          pushDiffRun(runs, 'eq', midA + snake.sx, midB + snake.sy, snake.ex - snake.sx);
        }
        if (snake.ex < midN || snake.ey < midM) {
          computeMyersRuns(
            a, b, midA + snake.ex, midN - snake.ex, midB + snake.ey, midM - snake.ey,
            runs, vFwd, vRev, offset, maxEditDist, budget, false
          );
        }
      }
    }
  } else if (midN > 0) {
    pushDiffRun(runs, 'del', midA, midB, midN);
  } else if (midM > 0) {
    pushDiffRun(runs, 'add', midA, midB, midM);
  }

  if (suf > 0) pushDiffRun(runs, 'eq', aStart + n - suf, bStart + m - suf, suf);
}

function normalizeChangeRunOrder(runs) {
  for (let i = 0; i < runs.length;) {
    if (runs[i].kind === 'eq') {
      i += 1;
      continue;
    }
    let j = i;
    while (j < runs.length && runs[j].kind !== 'eq') j += 1;
    if (j - i > 1) {
      const dels = [];
      const adds = [];
      for (let k = i; k < j; k += 1) {
        if (runs[k].kind === 'del') dels.push(runs[k]);
        else adds.push(runs[k]);
      }
      const ordered = [...dels, ...adds];
      for (let k = 0; k < ordered.length; k += 1) runs[i + k] = ordered[k];
    }
    i = j;
  }
}

export function computeLineLcsDiff(
  oldText,
  newText,
  {
    startLine = 1,
    maxLines = INLINE_DIFF_MAX_DIFF_LINES * 10,
    maxLineChars = INLINE_DIFF_MAX_LINE_CHARS,
    contextLines = 3,
    maxEditDist = DEFAULT_MAX_EDIT_DIST,
  } = {}
) {
  const sOld = String(oldText ?? '');
  const sNew = String(newText ?? '');
  const base = Math.max(1, Math.trunc(Number(startLine) || 1));
  const ctx = Math.max(0, Math.trunc(Number(contextLines) || 0));
  if (sOld === sNew) {
    return { structuredLines: [], lines: [], stats: { added: 0, removed: 0 }, isNewFile: false, totalLines: 0, truncated: false };
  }
  const a = splitNormalizedLines(sOld);
  const b = splitNormalizedLines(sNew);
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p += 1;
  let saI = a.length - 1;
  let sbI = b.length - 1;
  while (saI >= p && sbI >= p && a[saI] === b[sbI]) {
    saI -= 1;
    sbI -= 1;
  }
  const m = saI >= p ? saI - p + 1 : 0;
  const n = sbI >= p ? sbI - p + 1 : 0;
  if (!m && !n) {
    return { structuredLines: [], lines: [], stats: { added: 0, removed: 0 }, isNewFile: false, totalLines: 0, truncated: false };
  }

  const runs = [];
  const ctxPreStart = Math.max(0, p - ctx);
  if (p > ctxPreStart) pushDiffRun(runs, 'eq', ctxPreStart, ctxPreStart, p - ctxPreStart);

  if (m > 0 && n > 0) {
    const editLimit = Math.max(1, Math.trunc(Number(maxEditDist) || DEFAULT_MAX_EDIT_DIST));
    if (Math.abs(m - n) <= editLimit) {
      const rootMaxHalf = Math.min(Math.ceil((m + n) / 2), Math.ceil(editLimit / 2));
      const vecLen = 2 * rootMaxHalf + 3;
      const offset = rootMaxHalf + 1;
      const vFwd = new Int32Array(vecLen);
      const vRev = new Int32Array(vecLen);
      const budget = { work: MAX_MYERS_WORK };
      computeMyersRuns(a, b, p, m, p, n, runs, vFwd, vRev, offset, editLimit, budget, true);
    } else {
      pushDiffRun(runs, 'del', p, p, m);
      pushDiffRun(runs, 'add', p + m, p, n);
    }
  } else if (m > 0) {
    pushDiffRun(runs, 'del', p, p, m);
  } else if (n > 0) {
    pushDiffRun(runs, 'add', p, p, n);
  }

  const postEnd = Math.min(b.length, sbI + 1 + ctx);
  if (postEnd > sbI + 1) {
    const oldPostStart = a.length - (b.length - (sbI + 1));
    pushDiffRun(runs, 'eq', oldPostStart, sbI + 1, postEnd - (sbI + 1));
  }

  normalizeChangeRunOrder(runs);

  const cap = Math.max(1, Math.trunc(Number(maxLines) || INLINE_DIFF_MAX_DIFF_LINES));
  const structuredLines = [];
  let totalLines = 0;
  let added = 0;
  let removed = 0;
  const emit = (entry) => {
    if (structuredLines.length < cap) structuredLines.push(entry);
    totalLines += 1;
  };

  if (runs.length > 0) {
    const first = runs[0];
    const o0 = first.kind === 'add' ? base + p : base + first.aStart;
    const n0 = first.kind === 'del' ? base + p : base + first.bStart;
    emit({ type: 'hunk', oldLine: null, newLine: null, text: `@@ -${o0} +${n0} @@` });
  }

  const minCollapseSpan = ctx * 2 + 1;
  for (let idx = 0; idx < runs.length; idx += 1) {
    const run = runs[idx];
    if (run.kind === 'del') {
      removed += run.len;
      for (let i = 0; i < run.len; i += 1) {
        if (structuredLines.length < cap) {
          structuredLines.push({
            type: 'del',
            oldLine: base + run.aStart + i,
            newLine: null,
            text: truncateInlineDiffLine(a[run.aStart + i], maxLineChars),
          });
        }
        totalLines += 1;
      }
      continue;
    }
    if (run.kind === 'add') {
      added += run.len;
      for (let j = 0; j < run.len; j += 1) {
        if (structuredLines.length < cap) {
          structuredLines.push({
            type: 'add',
            oldLine: null,
            newLine: base + run.bStart + j,
            text: truncateInlineDiffLine(b[run.bStart + j], maxLineChars),
          });
        }
        totalLines += 1;
      }
      continue;
    }
    const isMiddle = idx > 0 && idx < runs.length - 1;
    if (isMiddle && run.len > minCollapseSpan) {
      for (let k = 0; k < ctx; k += 1) {
        if (structuredLines.length < cap) {
          structuredLines.push({
            type: 'ctx',
            oldLine: base + run.aStart + k,
            newLine: base + run.bStart + k,
            text: truncateInlineDiffLine(a[run.aStart + k], maxLineChars),
          });
        }
        totalLines += 1;
      }
      const tailOffset = run.len - ctx;
      emit({ type: 'hunk', oldLine: null, newLine: null, text: `@@ -${base + run.aStart + tailOffset} +${base + run.bStart + tailOffset} @@` });
      for (let k = tailOffset; k < run.len; k += 1) {
        if (structuredLines.length < cap) {
          structuredLines.push({
            type: 'ctx',
            oldLine: base + run.aStart + k,
            newLine: base + run.bStart + k,
            text: truncateInlineDiffLine(a[run.aStart + k], maxLineChars),
          });
        }
        totalLines += 1;
      }
    } else {
      for (let k = 0; k < run.len; k += 1) {
        if (structuredLines.length < cap) {
          structuredLines.push({
            type: 'ctx',
            oldLine: base + run.aStart + k,
            newLine: base + run.bStart + k,
            text: truncateInlineDiffLine(a[run.aStart + k], maxLineChars),
          });
        }
        totalLines += 1;
      }
    }
  }

  const lines = structuredLines.map(toLegacyLine);
  return {
    structuredLines,
    lines,
    stats: { added, removed },
    isNewFile: added > 0 && removed === 0,
    totalLines,
    truncated: totalLines > cap,
  };
}

export function parseUnifiedDiffStructured(
  rawDiff,
  { maxLines = INLINE_DIFF_MAX_DIFF_LINES * 10, maxLineChars = INLINE_DIFF_MAX_LINE_CHARS } = {}
) {
  const rawLines = String(rawDiff || '').replace(/\r\n/g, '\n').split('\n');
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') rawLines.pop();
  const structuredLines = [];
  let oldLn = 1;
  let newLn = 1;
  let added = 0;
  let removed = 0;
  let inHunk = false;
  let sawNewFileHeader = false;
  const cap = Math.max(1, Math.trunc(Number(maxLines) || INLINE_DIFF_MAX_DIFF_LINES));

  for (let i = 0; i < rawLines.length; i += 1) {
    const l = rawLines[i];
    if (!inHunk) {
      if (l.startsWith('--- /dev/null') || l.startsWith('new file mode')) {
        sawNewFileHeader = true;
        continue;
      }
      if (/^(?:diff --git|index |--- |\+\+\+ )/.test(l)) continue;
    }
    const hm = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(l);
    if (hm) {
      inHunk = true;
      oldLn = Number(hm[1]) || 1;
      newLn = Number(hm[2]) || 1;
      if (structuredLines.length < cap) {
        structuredLines.push({ type: 'hunk', oldLine: null, newLine: null, text: truncateInlineDiffLine(l, maxLineChars) });
      }
      continue;
    }
    if (!inHunk || l.startsWith('\\')) continue;
    if (l.startsWith('+')) {
      added += 1;
      if (structuredLines.length < cap) {
        structuredLines.push({ type: 'add', oldLine: null, newLine: newLn, text: truncateInlineDiffLine(l.slice(1), maxLineChars) });
      }
      newLn += 1;
    } else if (l.startsWith('-')) {
      removed += 1;
      if (structuredLines.length < cap) {
        structuredLines.push({ type: 'del', oldLine: oldLn, newLine: null, text: truncateInlineDiffLine(l.slice(1), maxLineChars) });
      }
      oldLn += 1;
    } else if (l.startsWith(' ') || l === '') {
      if (structuredLines.length < cap) {
        structuredLines.push({
          type: 'ctx',
          oldLine: oldLn,
          newLine: newLn,
          text: truncateInlineDiffLine(l.startsWith(' ') ? l.slice(1) : '', maxLineChars),
        });
      }
      oldLn += 1;
      newLn += 1;
    }
  }

  return {
    structuredLines,
    lines: structuredLines.map(toLegacyLine),
    stats: { added, removed },
    isNewFile: (sawNewFileHeader && removed === 0) || (added > 0 && removed === 0),
    totalLines: structuredLines.length,
    truncated: false,
  };
}

export function buildStructuredLinesFromProjected(lines = [], { mode = 'git-diff', additions = null, deletions = null } = {}) {
  const arr = Array.isArray(lines) ? lines : [];
  const structuredLines = [];
  let curOld = 1;
  let curNew = 1;
  let addedCount = 0;
  let removedCount = 0;

  for (let i = 0; i < arr.length; i += 1) {
    const r = arr[i];
    if (!r || typeof r !== 'object') continue;
    const k = r.kind || 'ctx';
    const text = String(r.text ?? '');
    if (k === 'hunk') {
      const hm = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(text);
      if (hm) {
        curOld = Number(hm[1]) || 1;
        curNew = Number(hm[2]) || 1;
      }
      structuredLines.push({ type: 'hunk', oldLine: null, newLine: null, text });
    } else if (k === 'add') {
      const nl = Number.isFinite(Number(r.ln)) && Number(r.ln) > 0 ? Math.trunc(Number(r.ln)) : curNew;
      structuredLines.push({ type: 'add', oldLine: null, newLine: nl, text });
      curNew = nl + 1;
      addedCount += 1;
    } else if (k === 'del') {
      const ol = Number.isFinite(Number(r.ln)) && Number(r.ln) > 0 ? Math.trunc(Number(r.ln)) : curOld;
      structuredLines.push({ type: 'del', oldLine: ol, newLine: null, text });
      curOld = ol + 1;
      removedCount += 1;
    } else {
      const nl = Number.isFinite(Number(r.ln)) && Number(r.ln) > 0 ? Math.trunc(Number(r.ln)) : curNew;
      const ol = curOld;
      structuredLines.push({ type: 'ctx', oldLine: ol, newLine: nl, text });
      curOld = ol + 1;
      curNew = nl + 1;
    }
  }

  const added = Number.isFinite(Number(additions)) ? Math.max(0, Math.trunc(Number(additions))) : addedCount;
  const removed = Number.isFinite(Number(deletions)) ? Math.max(0, Math.trunc(Number(deletions))) : removedCount;
  const isNewFile = mode === 'new-file' || (added > 0 && removed === 0);
  return {
    structuredLines,
    stats: { added, removed },
    isNewFile,
  };
}
