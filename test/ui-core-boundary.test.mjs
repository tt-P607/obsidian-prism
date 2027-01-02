// Zero-runtime-overhead static boundary audit for ui-runtime.js + src/runtime/ui-core/ (14 parts).
// Enforces: (1) 1:1 part inventory & 0 duplicate top-level declarations,
// (2) 0 undeclared free identifiers after single-IIFE assembly,
// (3) 0 top-level synchronous TDZ forward references across UI_CORE_PARTS order,
// (4) strictly non-growing ratchet on cross-file `let` writes outside teardown.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');

const { UI_CORE_PARTS, INJECT_MARKER, assembleUiRuntimeSource } = require(
  path.join(ROOT, 'src', 'utils', 'ui-runtime-assembler.cjs')
);
const { tokenizeJs, JS_KEYWORDS, RESERVED_OR_GLOBAL, BLOCK_PREV_TOKENS } = require(
  path.join(ROOT, 'src', 'compiler', 'js-tokenizer.cjs')
);

const EXPORT_MARKER_RE = /\n?\/\* @ui-core:exports \*\/[\s\S]*$/m;
const ASSIGN_OPS = new Set([
  '=', '+=', '-=', '*=', '/=', '%=', '**=', '|=', '&=', '^=', '<<=', '>>=', '>>>=', '&&=', '||=', '??=',
]);
const UPDATE_OPS = new Set(['++', '--']);
const EXTRA_BROWSER_GLOBALS = new Set([
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'HTMLSelectElement',
  'HTMLButtonElement',
  'HTMLCanvasElement',
  'HTMLIFrameElement',
  'HTMLStyleElement',
  'CSSRule',
  'CSSStyleRule',
  'CSSMediaRule',
  'CSSLayerBlockRule',
  'CSSSupportsRule',
  'DOMRect',
  'Range',
  'Selection',
  'TreeWalker',
]);

function isGlobalIdentifier(name) {
  return JS_KEYWORDS.has(name) || RESERVED_OR_GLOBAL.has(name) || EXTRA_BROWSER_GLOBALS.has(name);
}

function stripExportHint(src) {
  return String(src || '').replace(EXPORT_MARKER_RE, '');
}

function lexSignificant(code) {
  const raw = tokenizeJs(code);
  const out = [];
  let line = 1;
  for (const t of raw) {
    if (t.type === 'ws') continue;
    if (t.type === 'nl') {
      line += 1;
      continue;
    }
    const startLine = line;
    if (t.val.includes('\n')) {
      for (let i = 0; i < t.val.length; i++) {
        if (t.val[i] === '\n') line += 1;
      }
    }
    out.push({ type: t.type, val: t.val, line: startLine });
  }
  return out;
}

// Parse a binding pattern (identifier, [a, b = 1, ...c], { a, b: c = 1, ...d }) starting at idx.
// Returns { bindings: Array<{ name, line, idx }>, endIdx } with exact token indices for binding sites.
function parseBindingPattern(sig, startIdx) {
  const bindings = [];
  const t = sig[startIdx];
  if (!t) return { bindings, endIdx: startIdx };

  if (t.type === 'id') {
    if (!JS_KEYWORDS.has(t.val)) bindings.push({ name: t.val, line: t.line, idx: startIdx });
    return { bindings, endIdx: startIdx };
  }

  if (t.type === 'punc' && (t.val === '{' || t.val === '[')) {
    const closeVal = t.val === '{' ? '}' : ']';
    const isObj = t.val === '{';
    let i = startIdx + 1;
    while (i < sig.length) {
      const cur = sig[i];
      if (cur.type === 'punc' && cur.val === closeVal) return { bindings, endIdx: i };
      if (cur.type === 'punc' && cur.val === ',') {
        i++;
        continue;
      }
      if (cur.type === 'punc' && cur.val === '...') {
        i++;
        const sub = parseBindingPattern(sig, i);
        bindings.push(...sub.bindings);
        i = sub.endIdx + 1;
        continue;
      }
      if (isObj) {
        if (cur.type === 'punc' && cur.val === '[') {
          let depth = 1;
          i++;
          while (i < sig.length && depth > 0) {
            if (sig[i].val === '[') depth++;
            else if (sig[i].val === ']') depth--;
            i++;
          }
          if (sig[i]?.val === ':') {
            const sub = parseBindingPattern(sig, i + 1);
            bindings.push(...sub.bindings);
            i = sub.endIdx + 1;
          }
        } else if ((cur.type === 'id' || cur.type === 'lit') && sig[i + 1]?.val === ':') {
          const sub = parseBindingPattern(sig, i + 2);
          bindings.push(...sub.bindings);
          i = sub.endIdx + 1;
        } else {
          const sub = parseBindingPattern(sig, i);
          bindings.push(...sub.bindings);
          i = sub.endIdx + 1;
        }
      } else {
        const sub = parseBindingPattern(sig, i);
        bindings.push(...sub.bindings);
        i = sub.endIdx + 1;
      }
      // Skip optional default initializer `= expr` until `,` or matching close bracket.
      if (sig[i]?.val === '=') {
        i++;
        let p = 0;
        let b = 0;
        let c = 0;
        while (i < sig.length) {
          const v = sig[i].val;
          if (p === 0 && b === 0 && c === 0 && (v === ',' || v === closeVal)) break;
          if (v === '(') p++;
          else if (v === ')') p = Math.max(0, p - 1);
          else if (v === '[') b++;
          else if (v === ']') b = Math.max(0, b - 1);
          else if (v === '{' || (sig[i].type === 'lit' && v.endsWith('${'))) c++;
          else if (v === '}') c = Math.max(0, c - 1);
          i++;
        }
      }
    }
    return { bindings, endIdx: sig.length - 1 };
  }
  return { bindings, endIdx: startIdx };
}

function parseParamList(sig, openParenIdx) {
  const bindings = [];
  let i = openParenIdx + 1;
  while (i < sig.length) {
    const cur = sig[i];
    if (cur.type === 'punc' && cur.val === ')') return { bindings, closeIdx: i };
    if (cur.type === 'punc' && (cur.val === ',' || cur.val === '...')) {
      i++;
      continue;
    }
    const sub = parseBindingPattern(sig, i);
    bindings.push(...sub.bindings);
    i = sub.endIdx + 1;
    if (sig[i]?.val === '=') {
      i++;
      let p = 0;
      let b = 0;
      let c = 0;
      while (i < sig.length) {
        const v = sig[i].val;
        if (p === 0 && b === 0 && c === 0 && (v === ',' || v === ')')) break;
        if (v === '(') p++;
        else if (v === ')') p = Math.max(0, p - 1);
        else if (v === '[') b++;
        else if (v === ']') b = Math.max(0, b - 1);
        else if (v === '{' || (sig[i].type === 'lit' && v.endsWith('${'))) c++;
        else if (v === '}') c = Math.max(0, c - 1);
        i++;
      }
    }
  }
  return { bindings, closeIdx: sig.length - 1 };
}

function findMatchingParen(sig, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < sig.length; i++) {
    if (sig[i].val === '(') depth++;
    else if (sig[i].val === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function isArrowParamParen(sig, openIdx) {
  const closeIdx = findMatchingParen(sig, openIdx);
  return closeIdx > openIdx && sig[closeIdx + 1]?.val === '=>';
}

// Two-pass lexical scope analyzer built directly on src/compiler/js-tokenizer.cjs.
// Pass 1 builds the full lexical scope tree and collects all declarations & identifier references.
// Pass 2 resolves each reference against its exact lexical scope chain (accurately handling
// deferred closures referencing later const/let declarations in enclosing scopes).
function analyzeTokens(sig, { topDeclBraceDepth = 0, predeclared = [] } = {}) {
  const allScopes = [{ id: 0, parentId: -1, kind: 'root', bindings: new Set(predeclared), isFn: false }];
  const scopeStack = [0];
  const topDecls = [];
  const rawRefs = [];

  const pushScope = (kind, initialNames, isFn) => {
    const id = allScopes.length;
    const parentId = scopeStack[scopeStack.length - 1];
    allScopes.push({ id, parentId, kind, bindings: new Set(initialNames || []), isFn: !!isFn });
    scopeStack.push(id);
    return id;
  };
  const popScope = () => {
    if (scopeStack.length > 1) scopeStack.pop();
  };
  const curScope = () => allScopes[scopeStack[scopeStack.length - 1]];
  const addBinding = (name) => curScope().bindings.add(name);
  const addVarBinding = (name) => {
    for (let s = scopeStack.length - 1; s >= 0; s--) {
      const sc = allScopes[scopeStack[s]];
      if (sc.isFn || sc.id === 0) {
        sc.bindings.add(name);
        return;
      }
    }
  };

  // bStack entries: '{_blk' | '{_obj' | '{_tpl' | '{_fn' | '{_for' | '(' | '(_for' | '['
  const bStack = [];
  const ternaryAtDepth = [];
  const transientScopes = []; // { depth, isFn, stopOnComma } for expr-bodied arrows & braceless for-statements
  const declBindingTokens = new Set();

  let pendingFnBrace = false;
  let pendingParams = null;
  let pendingCatchParams = null;
  let pendingForParen = false;
  let pendingForBlock = false;
  let fnDepth = 0;
  let lastColonWasLabel = false;

  const closeTransients = (tokVal) => {
    while (transientScopes.length > 0) {
      const top = transientScopes[transientScopes.length - 1];
      const matches =
        bStack.length <= top.depth &&
        (tokVal === ';' || tokVal === ')' || tokVal === ']' || tokVal === '}' || (tokVal === ',' && top.stopOnComma));
      if (!matches) break;
      transientScopes.pop();
      popScope();
      if (top.isFn) fnDepth = Math.max(0, fnDepth - 1);
    }
  };
  const closeBracelessForAfterBlock = () => {
    while (transientScopes.length > 0) {
      const top = transientScopes[transientScopes.length - 1];
      if (!top.isFn && bStack.length <= top.depth) {
        transientScopes.pop();
        popScope();
      } else {
        break;
      }
    }
  };

  const markDeclarationBindings = (kwIdx, kwVal, braceDepth) => {
    const isTop = braceDepth === topDeclBraceDepth;
    const inForHead = bStack[bStack.length - 1] === '(_for';
    let i = kwIdx + 1;
    while (i < sig.length) {
      const { bindings, endIdx } = parseBindingPattern(sig, i);
      for (const b of bindings) {
        declBindingTokens.add(b.idx);
        if (kwVal === 'var') addVarBinding(b.name);
        else addBinding(b.name);
        if (isTop && !inForHead) {
          topDecls.push({ name: b.name, kind: kwVal, line: b.line });
        }
      }
      i = endIdx + 1;
      if (sig[i]?.val === '=') {
        i++;
        let p = 0;
        let b = 0;
        let c = 0;
        while (i < sig.length) {
          const cur = sig[i];
          const v = cur.val;
          if (p === 0 && b === 0 && c === 0) {
            if (v === ',' || v === ';' || v === ')' || v === '}') break;
            if (cur.type === 'id' && (v === 'of' || v === 'in')) break;
          }
          if (v === '(') p++;
          else if (v === ')') p = Math.max(0, p - 1);
          else if (v === '[') b++;
          else if (v === ']') b = Math.max(0, b - 1);
          else if (v === '{' || (cur.type === 'lit' && v.endsWith('${'))) c++;
          else if (v === '}') c = Math.max(0, c - 1);
          i++;
        }
      }
      if (sig[i]?.val === ',') {
        i++;
        continue;
      }
      break;
    }
  };

  for (let i = 0; i < sig.length; i++) {
    const t = sig[i];
    const prev = i > 0 ? sig[i - 1] : null;
    const next = i + 1 < sig.length ? sig[i + 1] : null;

    if (t.type === 'lit' && t.val.endsWith('${')) {
      bStack.push('{_tpl');
      ternaryAtDepth[bStack.length] = 0;
      lastColonWasLabel = false;
      continue;
    }

    if (t.type === 'punc') {
      const sd = bStack.length;
      if (t.val === '?') {
        ternaryAtDepth[sd] = (ternaryAtDepth[sd] || 0) + 1;
        lastColonWasLabel = false;
        continue;
      }
      if (t.val === ':') {
        if ((ternaryAtDepth[sd] || 0) > 0) {
          ternaryAtDepth[sd]--;
          lastColonWasLabel = false;
        } else {
          const top = bStack[sd - 1];
          lastColonWasLabel = sd === 0 || top === '{_blk' || top === '{_fn' || top === '{_for';
        }
        continue;
      }

      if (t.val === '=>') {
        if (next?.val === '{') {
          pendingFnBrace = true;
        } else {
          if (pendingParams) {
            pushScope('arrow-expr', pendingParams, true);
            pendingParams = null;
          }
          // Otherwise ('(_fn') already pushed the arrow parameter scope and kept it open
          fnDepth++;
          transientScopes.push({ depth: bStack.length, isFn: true, stopOnComma: true });
        }
        lastColonWasLabel = false;
        continue;
      }

      const prevColonWasLabel = lastColonWasLabel;
      lastColonWasLabel = false;

      if (t.val === '(') {
        if (pendingForParen) {
          pendingForParen = false;
          bStack.push('(_for');
          pushScope('for', [], false);
        } else if (pendingParams) {
          // Function / method parameter list: keep parameter scope active across default initializers
          bStack.push('(_fn');
          pushScope('fn-params', pendingParams, true);
          pendingParams = null;
        } else if (isArrowParamParen(sig, i)) {
          const { bindings } = parseParamList(sig, i);
          for (const b of bindings) declBindingTokens.add(b.idx);
          bStack.push('(_fn');
          pushScope('fn-params', bindings.map((b) => b.name), true);
        } else {
          bStack.push('(');
        }
        ternaryAtDepth[bStack.length] = 0;
        continue;
      }

      if (t.val === '[') {
        bStack.push('[');
        ternaryAtDepth[bStack.length] = 0;
        continue;
      }

      if (t.val === '{') {
        if (pendingFnBrace) {
          bStack.push('{_fn');
          if (pendingParams) {
            pushScope('fn', pendingParams, true);
            pendingParams = null;
          }
          // Otherwise ('(_fn') already pushed the parameter scope and kept it open for this body
          fnDepth++;
          pendingFnBrace = false;
        } else if (pendingForBlock) {
          // Reuse the active 'for' scope created when entering `for (`
          pendingForBlock = false;
          bStack.push('{_for');
        } else {
          const isBlock = !prev || BLOCK_PREV_TOKENS.has(prev.val) || prevColonWasLabel;
          bStack.push(isBlock ? '{_blk' : '{_obj');
          if (isBlock) {
            pushScope('blk', pendingCatchParams || [], false);
            pendingCatchParams = null;
          }
        }
        ternaryAtDepth[bStack.length] = 0;
        continue;
      }

      if (t.val === ')' || t.val === ']' || t.val === '}') {
        closeTransients(t.val);
        ternaryAtDepth[bStack.length] = 0;
        const popped = bStack.pop();
        if (popped === '{_fn') {
          popScope();
          fnDepth = Math.max(0, fnDepth - 1);
        } else if (popped === '{_blk' || popped === '{_for') {
          popScope();
          if (t.val === '}') closeBracelessForAfterBlock();
        } else if (popped === '(_for') {
          if (next?.val === '{') {
            pendingForBlock = true;
          } else {
            // Single-statement `for (...) stmt;` — close the 'for' scope at `;` or statement block end
            transientScopes.push({ depth: bStack.length, isFn: false, stopOnComma: false });
          }
        }
        // Note: popped === '(_fn' intentionally keeps its parameter scope open for the immediately following `{_fn` or `=>`
        continue;
      }

      if (t.val === ';' || t.val === ',') {
        closeTransients(t.val);
        if (t.val === ';') ternaryAtDepth[sd] = 0;
        continue;
      }
      continue;
    }

    lastColonWasLabel = false;
    if (t.type !== 'id') continue;
    const name = t.val;
    const braceDepth = bStack.filter((x) => x.startsWith('{')).length;

    if (name === 'for' && next?.val === '(') {
      pendingForParen = true;
      continue;
    }
    if (name === 'for' && next?.val === 'await' && sig[i + 2]?.val === '(') {
      pendingForParen = true;
      continue;
    }

    if (name === 'const' || name === 'let' || name === 'var') {
      markDeclarationBindings(i, name, braceDepth);
      continue;
    }

    if (name === 'function') {
      let idx = i + 1;
      if (sig[idx]?.val === '*') idx++;
      let fnName = null;
      if (sig[idx]?.type === 'id') {
        fnName = sig[idx].val;
        declBindingTokens.add(idx);
        const isDecl = !prev || BLOCK_PREV_TOKENS.has(prev.val) || prev.val === 'async';
        if (isDecl) {
          addBinding(fnName);
          if (braceDepth === topDeclBraceDepth) {
            topDecls.push({ name: fnName, kind: 'function', line: sig[idx].line });
          }
        }
        idx++;
      }
      if (sig[idx]?.val === '(') {
        const { bindings } = parseParamList(sig, idx);
        pendingParams = bindings.map((b) => b.name);
        if (fnName) pendingParams.push(fnName);
        for (const b of bindings) declBindingTokens.add(b.idx);
        pendingFnBrace = true;
      }
      continue;
    }

    if (name === 'class') {
      if (sig[i + 1]?.type === 'id' && sig[i + 1].val !== 'extends') {
        addBinding(sig[i + 1].val);
        declBindingTokens.add(i + 1);
        if (braceDepth === topDeclBraceDepth) {
          topDecls.push({ name: sig[i + 1].val, kind: 'class', line: sig[i + 1].line });
        }
      }
      continue;
    }

    if (name === 'catch' && next?.val === '(') {
      const { bindings } = parseParamList(sig, i + 1);
      pendingCatchParams = bindings.map((b) => b.name);
      for (const b of bindings) declBindingTokens.add(b.idx);
      continue;
    }

    // Object literal getter/setter modifier `{ get foo() { ... }, set bar(v) { ... } }`
    if (
      bStack[bStack.length - 1] === '{_obj' &&
      (name === 'get' || name === 'set') &&
      (prev?.val === '{' || prev?.val === ',') &&
      next?.type === 'id' &&
      sig[i + 2]?.val === '('
    ) {
      continue;
    }

    // Object literal method shorthand `{ refreshConfig(n) { ... } }`
    if (
      bStack[bStack.length - 1] === '{_obj' &&
      (prev?.val === '{' || prev?.val === ',' || prev?.val === 'async' || prev?.val === 'get' || prev?.val === 'set') &&
      next?.val === '('
    ) {
      const closeIdx = findMatchingParen(sig, i + 1);
      if (closeIdx > i + 1 && sig[closeIdx + 1]?.val === '{') {
        const { bindings } = parseParamList(sig, i + 1);
        pendingParams = bindings.map((b) => b.name);
        for (const b of bindings) declBindingTokens.add(b.idx);
        pendingFnBrace = true;
        continue;
      }
    }

    // Single-identifier arrow parameter `x => ...`
    if (next?.val === '=>') {
      pendingParams = [name];
      declBindingTokens.add(i);
      continue;
    }

    if (declBindingTokens.has(i)) continue;
    if (JS_KEYWORDS.has(name)) continue;

    // Property access `obj.prop` / `obj?.prop`
    if (prev?.type === 'punc' && (prev.val === '.' || prev.val === '?.')) continue;

    // Object literal property key `{ key: val }` (shorthand `{ key }` IS a value reference!)
    if (
      bStack[bStack.length - 1] === '{_obj' &&
      next?.val === ':' &&
      (prev?.val === '{' || prev?.val === ',')
    ) {
      continue;
    }

    // Statement label `outer: for (...)` or `break outer;` / `continue outer;`
    if (
      (next?.val === ':' &&
        (bStack.length === 0 ||
          bStack[bStack.length - 1] === '{_blk' ||
          bStack[bStack.length - 1] === '{_fn' ||
          bStack[bStack.length - 1] === '{_for')) ||
      prev?.val === 'break' ||
      prev?.val === 'continue'
    ) {
      continue;
    }

    const isDirectWrite =
      (next?.type === 'punc' && (ASSIGN_OPS.has(next.val) || UPDATE_OPS.has(next.val))) ||
      (prev?.type === 'punc' && UPDATE_OPS.has(prev.val));

    rawRefs.push({
      name,
      line: t.line,
      fnDepth,
      isDirectWrite,
      scopeId: scopeStack[scopeStack.length - 1],
    });
  }

  // Pass 2: resolve each reference against the complete scope tree
  const refs = rawRefs.map((r) => {
    let boundInner = false;
    let boundAnywhere = false;
    for (let sid = r.scopeId; sid >= 0; sid = allScopes[sid].parentId) {
      if (allScopes[sid].bindings.has(r.name)) {
        boundAnywhere = true;
        if (sid > 0) boundInner = true;
        break;
      }
    }
    return {
      name: r.name,
      line: r.line,
      fnDepth: r.fnDepth,
      isDirectWrite: r.isDirectWrite,
      boundInner,
      boundAnywhere,
    };
  });

  return { topDecls, refs };
}

// Baseline cross-file `let` writes outside teardown.js (non-growing ratchet: shrinking passes, adding fails).
const CROSS_FILE_LET_WRITE_ALLOWLIST = new Set([
  'actPane@composer-sync.js<-dirty-classifier.js',
  'baseCfg@config-store.js<-ui-runtime.js#tail',
  'cfg@config-store.js<-input-events.js',
  'cfg@config-store.js<-ui-runtime.js#tail',
  'dirtyTableRemoved@dom-helpers.js<-dirty-classifier.js',
  'dirtyTableRemoved@dom-helpers.js<-sync-orchestrator.js',
  'hadClassicComp@mascot-clearance.js<-composer-sync.js',
  'hadCrabClearance@mascot-clearance.js<-composer-sync.js',
  'hadModelPanelOpen@host-dom-patches.js<-composer-sync.js',
  'hadModelPanelOpen@host-dom-patches.js<-sync-orchestrator.js',
  'hasSnowOff@mascot-clearance.js<-composer-sync.js',
  'hasTt@mascot-clearance.js<-composer-sync.js',
  'lastAbsorbedSyncKey@theme-root.js<-ui-runtime.js#tail',
  'lcStarted@dom-helpers.js<-input-events.js',
  'mainObserver@dom-helpers.js<-input-events.js',
  'motionBinding@theme-root.js<-input-events.js',
  'msActAt@mascot-clearance.js<-controllers.js',
  'msLastTier@mascot-clearance.js<-composer-sync.js',
  'msOrch@mascot-clearance.js<-composer-sync.js',
  'natT@config-store.js<-dirty-classifier.js',
  'ownedCtxMenu@dom-helpers.js<-theme-root.js',
  'pendHidS@dom-helpers.js<-dirty-classifier.js',
  'pendHidS@dom-helpers.js<-input-events.js',
  'pendHidS@dom-helpers.js<-sync-orchestrator.js',
  'queuedCrabAnchor@mascot-clearance.js<-composer-sync.js',
  'quotaEmail@input-events.js<-sync-orchestrator.js',
  'resizeEndTm@host-shell-bridges.js<-input-events.js',
  'spDrag@host-shell-bridges.js<-input-events.js',
  'tkMicroQueued@mascot-clearance.js<-composer-sync.js',
]);

test('ui-core inventory matches disk 1:1, assembles cleanly, and has 0 duplicate top-level declarations', () => {
  const diskParts = fs
    .readdirSync(path.join(ROOT, 'src', 'runtime', 'ui-core'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => `src/runtime/ui-core/${f}`)
    .sort();
  assert.deepEqual(
    [...UI_CORE_PARTS].sort(),
    diskParts,
    'Every file in src/runtime/ui-core/*.js must be registered in UI_CORE_PARTS'
  );

  const assembled = assembleUiRuntimeSource(ROOT);
  assert.equal(assembled.includes(INJECT_MARKER), false, 'Assembled ui-runtime.js must replace inject marker');
  assert.doesNotThrow(() => new vm.Script(assembled, { filename: 'ui-runtime.assembled.js' }));

  const uiRuntimeRaw = fs.readFileSync(path.join(ROOT, 'ui-runtime.js'), 'utf8');
  const injectIdx = uiRuntimeRaw.indexOf(INJECT_MARKER);
  assert.ok(injectIdx > 0, 'ui-runtime.js must contain /* @ui-core:inject */');
  const uiHead = uiRuntimeRaw.slice(0, injectIdx);
  const uiTail = uiRuntimeRaw.slice(injectIdx + INJECT_MARKER.length);

  const seen = new Map([
    ['initialConfig', 'ui-runtime.js#head'],
    ['VERSION', 'ui-runtime.js#head'],
    ['CODE_HASH', 'ui-runtime.js#head'],
    ['existingRuntime', 'ui-runtime.js#head'],
    ['gCln', 'ui-runtime.js#head'],
  ]);
  const duplicates = [];

  for (const rel of UI_CORE_PARTS) {
    const id = path.basename(rel);
    const code = stripExportHint(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    const { topDecls } = analyzeTokens(lexSignificant(code), { topDeclBraceDepth: 0 });
    for (const d of topDecls) {
      if (seen.has(d.name)) duplicates.push(`${d.name}: ${seen.get(d.name)} vs ${id}:${d.line}`);
      else seen.set(d.name, `${id}:${d.line}`);
    }
  }
  const tailBody = uiTail.replace(/\}\s*\)\s*;?\s*$/, '');
  const { topDecls: tailDecls } = analyzeTokens(lexSignificant(tailBody), { topDeclBraceDepth: 0 });
  for (const d of tailDecls) {
    if (seen.has(d.name)) duplicates.push(`${d.name}: ${seen.get(d.name)} vs ui-runtime.js#tail:${d.line}`);
    else seen.set(d.name, `ui-runtime.js#tail:${d.line}`);
  }
  assert.ok(uiHead.includes('function (initialConfig)'), 'ui-runtime.js head must expose initialConfig factory param');
  assert.deepEqual(duplicates, [], `Duplicate top-level declarations across ui-core: ${duplicates.join(', ')}`);
});

test('assembled ui-runtime.js has 0 undeclared free identifiers', () => {
  const assembled = assembleUiRuntimeSource(ROOT);
  const sig = lexSignificant(assembled);
  const { refs } = analyzeTokens(sig, { topDeclBraceDepth: 1 });
  const undeclared = [];
  for (const r of refs) {
    if (r.boundAnywhere || isGlobalIdentifier(r.name)) continue;
    undeclared.push(`${r.name}@L${r.line}`);
  }
  assert.deepEqual(
    [...new Set(undeclared)],
    [],
    `Undeclared identifiers found in assembled ui-runtime.js: ${undeclared.slice(0, 20).join(', ')}`
  );
});

test('ui-core has 0 top-level synchronous TDZ forward references across UI_CORE_PARTS order', () => {
  const uiRuntimeRaw = fs.readFileSync(path.join(ROOT, 'ui-runtime.js'), 'utf8');
  const injectIdx = uiRuntimeRaw.indexOf(INJECT_MARKER);
  const uiTail = uiRuntimeRaw.slice(injectIdx + INJECT_MARKER.length).replace(/\}\s*\)\s*;?\s*$/, '');

  const parts = [
    ...UI_CORE_PARTS.map((rel, order) => ({
      id: path.basename(rel),
      order,
      code: stripExportHint(fs.readFileSync(path.join(ROOT, rel), 'utf8')),
    })),
    { id: 'ui-runtime.js#tail', order: UI_CORE_PARTS.length, code: uiTail },
  ];

  const symbolOwner = new Map([
    ['initialConfig', { partId: 'ui-runtime.js#head', order: -1, kind: 'param', line: 5 }],
    ['VERSION', { partId: 'ui-runtime.js#head', order: -1, kind: 'const', line: 6 }],
    ['CODE_HASH', { partId: 'ui-runtime.js#head', order: -1, kind: 'const', line: 7 }],
    ['existingRuntime', { partId: 'ui-runtime.js#head', order: -1, kind: 'const', line: 8 }],
    ['gCln', { partId: 'ui-runtime.js#head', order: -1, kind: 'const', line: 17 }],
  ]);

  const analyzed = parts.map((p) => {
    const res = analyzeTokens(lexSignificant(p.code), { topDeclBraceDepth: 0 });
    for (const d of res.topDecls) {
      if (!symbolOwner.has(d.name)) {
        symbolOwner.set(d.name, { partId: p.id, order: p.order, kind: d.kind, line: d.line });
      }
    }
    return { ...p, ...res };
  });

  const tdzViolations = [];
  for (const p of analyzed) {
    for (const r of p.refs) {
      if (r.fnDepth > 0 || r.boundInner) continue;
      const owner = symbolOwner.get(r.name);
      if (!owner) continue;
      if (owner.kind !== 'const' && owner.kind !== 'let' && owner.kind !== 'class') continue;
      if (owner.order > p.order || (owner.order === p.order && owner.line > r.line)) {
        tdzViolations.push(`${p.id}:L${r.line} synchronously reads ${r.name} (${owner.kind} in ${owner.partId}:L${owner.line})`);
      }
    }
  }

  assert.deepEqual(
    tdzViolations,
    [],
    `Top-level synchronous TDZ forward references detected:\n${tdzViolations.join('\n')}`
  );
});

test('ui-core cross-file let writes outside teardown.js obey strictly non-growing ratchet', () => {
  const uiRuntimeRaw = fs.readFileSync(path.join(ROOT, 'ui-runtime.js'), 'utf8');
  const injectIdx = uiRuntimeRaw.indexOf(INJECT_MARKER);
  const uiTail = uiRuntimeRaw.slice(injectIdx + INJECT_MARKER.length).replace(/\}\s*\)\s*;?\s*$/, '');

  const parts = [
    ...UI_CORE_PARTS.map((rel, order) => ({
      id: path.basename(rel),
      order,
      code: stripExportHint(fs.readFileSync(path.join(ROOT, rel), 'utf8')),
    })),
    { id: 'ui-runtime.js#tail', order: UI_CORE_PARTS.length, code: uiTail },
  ];

  const symbolOwner = new Map();
  const analyzed = parts.map((p) => {
    const res = analyzeTokens(lexSignificant(p.code), { topDeclBraceDepth: 0 });
    for (const d of res.topDecls) {
      if (!symbolOwner.has(d.name)) {
        symbolOwner.set(d.name, { partId: p.id, order: p.order, kind: d.kind, line: d.line });
      }
    }
    return { ...p, ...res };
  });

  const crossWrites = new Set();
  for (const p of analyzed) {
    if (p.id === 'teardown.js') continue;
    for (const r of p.refs) {
      if (!r.isDirectWrite || r.boundInner) continue;
      const owner = symbolOwner.get(r.name);
      if (!owner || owner.partId === p.id) continue;
      if (owner.kind !== 'let' && owner.kind !== 'var') continue;
      crossWrites.add(`${r.name}@${owner.partId}<-${p.id}`);
    }
  }

  const unexpected = [...crossWrites].filter((edge) => !CROSS_FILE_LET_WRITE_ALLOWLIST.has(edge)).sort();
  assert.deepEqual(
    unexpected,
    [],
    `New cross-file let writes outside teardown.js are forbidden (use owner setters/helpers):\n${unexpected.join('\n')}`
  );
  assert.ok(
    crossWrites.size <= CROSS_FILE_LET_WRITE_ALLOWLIST.size,
    `Cross-file let write count (${crossWrites.size}) must not exceed ratchet baseline (${CROSS_FILE_LET_WRITE_ALLOWLIST.size})`
  );
});

test('static analyzer self-test catches synthetic undeclared identifier and top-level TDZ forward reference', () => {
  const badUndeclared = analyzeTokens(lexSignificant('function demo(x) { return x + missingGlobalFoo; }'), {
    topDeclBraceDepth: 0,
  });
  const freeNames = badUndeclared.refs.filter((r) => !r.boundAnywhere && !isGlobalIdentifier(r.name)).map((r) => r.name);
  assert.deepEqual(freeNames, ['missingGlobalFoo']);

  const tdzSample = analyzeTokens(lexSignificant('const a = lateVal + 1;\nconst lateVal = 2;\n'), {
    topDeclBraceDepth: 0,
  });
  const lateDecl = tdzSample.topDecls.find((d) => d.name === 'lateVal');
  const syncRead = tdzSample.refs.find((r) => r.name === 'lateVal' && r.fnDepth === 0 && r.line < lateDecl.line);
  assert.ok(syncRead, 'Analyzer must detect synchronous top-level read before const declaration');

  const safeClosureSample = analyzeTokens(lexSignificant('const f = () => lateVal + 1;\nconst lateVal = 2;\n'), {
    topDeclBraceDepth: 0,
  });
  const deferredRead = safeClosureSample.refs.find((r) => r.name === 'lateVal');
  assert.equal(deferredRead.boundAnywhere, true, 'Closure reading later const in same scope is lexically bound');
  assert.ok(deferredRead.fnDepth > 0, 'Closure body read must have fnDepth > 0 (not synchronous TDZ)');
});
