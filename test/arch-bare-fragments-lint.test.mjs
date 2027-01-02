import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assemblePeriodic3dFile } from '../scripts/lib/assemble-periodic-3d.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { assembleUiRuntimeSource } = require(path.join(ROOT, 'src', 'utils', 'ui-runtime-assembler.cjs'));
const { assembleRippleCoreSource } = require(path.join(ROOT, 'src', 'utils', 'ripple-core-assembler.cjs'));

const BIOME_CLI = path.join(ROOT, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
const BIOME_CONFIG = path.join(ROOT, 'biome.json');

test('P1-14 & P2-10: biome.json cleans dead excludes, includes assets/brand-mark-svg.js, enforces noUndeclaredVariables, and verifies all 4 assembled bare-fragment bundles', (t) => {
  const cfg = JSON.parse(fs.readFileSync(BIOME_CONFIG, 'utf8'));
  const includes = cfg?.files?.includes || [];
  assert.equal(includes.includes('!assets'), false, 'biome.json must not blanket-exclude assets/ (brand-mark-svg.js)');
  assert.equal(
    includes.includes('!vendor/clawd-mascot/tavern-atlas-data.js'),
    false,
    'biome.json must not retain deleted tavern-atlas-data.js exclusion'
  );
  assert.equal(
    cfg?.linter?.rules?.correctness?.noUndeclaredVariables,
    'error',
    'biome.json must enforce noUndeclaredVariables: error globally on standalone modules'
  );

  if (!fs.existsSync(BIOME_CLI)) {
    t.skip('Optional devDependency @biomejs/biome is not installed (Law 1 pure-clone mode)');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-biome-assembled-'));
  try {
    const assembledCases = [
      ['assembled-ui-runtime.js', assembleUiRuntimeSource(ROOT)],
      ['assembled-ripple-core.js', assembleRippleCoreSource(ROOT)],
      ['assembled-keyboard-3d-gl.js', assemblePeriodic3dFile('keyboard-3d-gl.js', ROOT)],
      ['assembled-periodic-picker.js', assemblePeriodic3dFile('periodic-picker.js', ROOT)],
    ];
    for (const [name, code] of assembledCases) {
      assert.ok(typeof code === 'string' && code.length > 10_000, `${name} must assemble to full source`);
      const outFile = path.join(tmpDir, name);
      fs.writeFileSync(outFile, code, 'utf8');
      const res = spawnSync(
        process.execPath,
        [BIOME_CLI, 'lint', '--config-path', BIOME_CONFIG, '--diagnostic-level=error', '--reporter=concise', outFile],
        { encoding: 'utf8', windowsHide: true }
      );
      assert.equal(
        res.status,
        0,
        `${name} failed Biome noUndeclaredVariables gate:\n${res.stdout || ''}\n${res.stderr || ''}`
      );
    }

    // Negative assertion: an undeclared variable in an assembled bundle MUST fail closed
    const badFile = path.join(tmpDir, 'assembled-negative-check.js');
    fs.writeFileSync(badFile, '(() => { return definitelyUndeclaredSentinelVar + 1; })();\n', 'utf8');
    const badRes = spawnSync(
      process.execPath,
      [BIOME_CLI, 'lint', '--config-path', BIOME_CONFIG, '--diagnostic-level=error', '--reporter=concise', badFile],
      { encoding: 'utf8', windowsHide: true }
    );
    assert.notEqual(badRes.status, 0, 'Negative check: Biome must reject undeclared variables');
    assert.match(`${badRes.stdout || ''}\n${badRes.stderr || ''}`, /noUndeclaredVariables/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
