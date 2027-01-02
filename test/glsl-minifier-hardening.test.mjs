import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { minifyGlsl } = require(path.join(ROOT, 'src', 'compiler', 'glsl-minifier.cjs'));

test('P2-2: minifyGlsl protects unary double-sign boundaries (a - -b, a + +b, a-- - b, a - --b)', () => {
  const src = `#version 300 es
    precision highp float;
    uniform float uVal;
    out vec4 fragColor;
    void main() {
      float x = uVal - -1.0;
      float y = uVal + +2.0;
      float z = x + + + y;
      float w = x - - y;
      int k = 3;
      int d1 = k-- - 1;
      int d2 = 5 - --k;
      fragColor = vec4(x, y, z + w, float(d1 + d2));
    }
  `;
  const min = minifyGlsl(src);
  assert.ok(!/uVal--1/.test(min), `Must not collapse 'uVal - -1.0' into '--': ${min}`);
  assert.ok(!/uVal\+\+2/.test(min), `Must not collapse 'uVal + +2.0' into '++': ${min}`);
  assert.ok(min.includes('uVal- -1.'), `Expected preserved space in 'uVal- -1.': ${min}`);
  assert.ok(min.includes('uVal+ +2.'), `Expected preserved space in 'uVal+ +2.': ${min}`);
  assert.ok(!/---/.test(min), `Must not collapse 'k-- - 1' or '5 - --k' into '---': ${min}`);
  assert.ok(!/\+\+\+/.test(min), `Must not collapse '+ + +' into '+++': ${min}`);
  assert.ok(/-- -1/.test(min), `Expected preserved space in 'k-- -1': ${min}`);
  assert.ok(/5- --/.test(min), `Expected preserved space in '5- --k': ${min}`);
});

test('P2-2: minifyGlsl preserves token boundaries across newlines (return\\nx, float\\na, a-\\n-b)', () => {
  const src = `#version 300 es
    precision highp float;
    uniform float uIn;
    out vec4 fragColor;
    float
    computeValue(float v) {
      float
      localTmp = v -
      -0.5;
      float sum = localTmp +
      +0.25;
      return
      sum;
    }
    void main() {
      fragColor = vec4(computeValue(uIn));
    }
  `;
  const min = minifyGlsl(src);
  assert.ok(!/\breturn[A-Za-z0-9_]/.test(min), `Must not glue return across newline: ${min}`);
  assert.ok(!/\bfloat[A-Za-z0-9_]/.test(min), `Must not glue float across newline: ${min}`);
  assert.ok(!/--\.5/.test(min), `Must not glue '-' and '-0.5' across newline into '--': ${min}`);
  assert.ok(!/\+\+\.25/.test(min), `Must not glue '+' and '+0.25' across newline into '++': ${min}`);
  assert.ok(/\breturn [A-Za-z_]/.test(min), `Expected space after return across newline: ${min}`);
});

test('P2-2: minifyGlsl preserves multi-line #define backslash continuations without swallowing following code or renaming macro tokens', () => {
  const src = `#version 300 es
    precision highp float;
    #define SCALE_AND_BIAS(valIn) \\
      ((valIn) * 2.0) \\
      + 0.5
    #define EMPTY_END(x) \\

    uniform float uSrc;
    out vec4 fragColor;
    void main() {
      float myLongLocalVar = SCALE_AND_BIAS(uSrc);
      fragColor = vec4(myLongLocalVar);
    }
  `;
  const min = minifyGlsl(src);
  assert.ok(
    min.includes('#define SCALE_AND_BIAS(valIn) \\\n((valIn) * 2.0) \\\n+ 0.5\n'),
    `Multi-line #define continuation must remain intact with trailing newline: ${min}`
  );
  assert.ok(
    min.includes('\nuniform float uSrc;'),
    `Code after #define continuation must begin on a fresh line and not be swallowed: ${min}`
  );
  assert.ok(
    !min.includes('+ 0.5uniform'),
    `Must never glue code onto the final line of a #define continuation: ${min}`
  );
  assert.ok(
    min.includes('SCALE_AND_BIAS(uSrc)'),
    `Macro name must remain protected from identifier renaming: ${min}`
  );
});

test('R2-P2-6: minifyGlsl preserves newline from multi-line block comments before #ifdef and separates trailing dot from identifier across lines', () => {
  const srcWithBlockComment = `#version 300 es
    precision highp float;
    uniform float uScale; /*
      multi-line comment before preprocessor directive
    */ #ifdef FEATURE_GLOW_FLAG
    float helperGlow(float v) { return v * uScale; }
    #endif
    out vec4 fragColor;
    void main() {
      float localOut = 1.0;
      #ifdef FEATURE_GLOW_FLAG
      localOut = helperGlow(localOut);
      #endif
      fragColor = vec4(localOut);
    }
  `;
  const min1 = minifyGlsl(srcWithBlockComment);
  assert.ok(
    min1.includes('\n#ifdef FEATURE_GLOW_FLAG\n'),
    `Multi-line block comment before #ifdef must preserve leading newline so directive stays at line start: ${min1}`
  );
  assert.ok(
    !/uScale;#ifdef/.test(min1),
    `#ifdef must never be glued onto the previous statement line: ${min1}`
  );

  // Trailing decimal point on line 1 followed by identifier on line 2 (e.g. after macro expansion / split)
  const srcDotIdent = `#version 300 es
    precision highp float;
    #define ONE 1.0
    float x = 1.
    uniform float uKeep;
    out vec4 fragColor;
    void main() { fragColor = vec4(uKeep); }
  `;
  const min2 = minifyGlsl(srcDotIdent);
  assert.ok(
    !/1\.uniform\b/.test(min2),
    `Trailing decimal dot must not glue with following identifier across newline: ${min2}`
  );
  assert.ok(
    min2.includes('1. uniform'),
    `Expected separating space between trailing dot and identifier across newline: ${min2}`
  );
});
