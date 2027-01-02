import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createManagedUpdateServiceSource } from '../scripts/build-agy-dock-zip.mjs';
import { upgradeChannelPayloadSync } from '../scripts/build-channels.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { packLzssJsExpr } = require(path.join(ROOT, 'src', 'compiler', 'css-pack.cjs'));

test('CodeQL #97: build-channels static separator table emits compact hex escapes and avoids JSON.stringify codegen', () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'build-channels.mjs'), 'utf8');
  assert.equal(src.includes('JSON.stringify(sep)'), false, 'build-channels.mjs must not feed JSON.stringify(sep) into codegen');
  assert.ok(src.includes('lit: \'"\\\\x1e"\''), 'build-channels.mjs must use static hex literal table');

  const identityEsbuild = { transformSync: (code) => ({ code }) };
  // Realistic CSS/JSON-like pools where merged deflate+B91 beats two separate LZSS decoders cleanly
  const poolA = Array.from(
    { length: 400 },
    (_, i) => `.ag-panel-item-${i}{background:rgba(${(i * 7) % 255},${(i * 13) % 255},${(i * 29) % 255},0.85);padding:${i % 12}px ${(i * 3) % 16}px;border-radius:${(i % 8) + 2}px}`
  ).join('\n');
  const poolB = Array.from(
    { length: 400 },
    (_, i) => `.ag-badge-node-${i}{color:hsl(${(i * 19) % 360},68%,${42 + (i % 30)}%);margin:${i % 10}px ${(i * 5) % 14}px;opacity:0.${50 + (i % 49)}}`
  ).join('\n');
  const exprA = packLzssJsExpr(poolA);
  const exprB = packLzssJsExpr(poolB);
  assert.ok(exprA && exprB, 'test payloads must compress with LZSS');

  // 1) Normal multi-pool merge uses compact "\x1e" (6 bytes instead of 8-byte "\u001e")
  const sample = `(() => { try { const a = ${exprA}; const b = ${exprB}; return [a, b]; } catch (e) { return null; } })()`;
  const upgraded = upgradeChannelPayloadSync('codeql97-test', sample, { esbuild: identityEsbuild });
  assert.equal(upgraded.b91Upgraded, 2);
  assert.ok(upgraded.expr.includes('.split("\\x1e")'), 'merged B91 pool must emit static "\\x1e" literal');
  assert.equal(upgraded.expr.includes('\\u001e'), false, 'must not emit verbose JSON.stringify \\u001e escape');
  const out = vm.runInNewContext(upgraded.expr, { TextDecoder, Uint8Array, globalThis: {} });
  assert.equal(out[0], poolA);
  assert.equal(out[1], poolB);

  // 2) When a decoded pool contains \x1e, static table selects fallback "\x1f" cleanly
  const poolWith1e = Array.from(
    { length: 400 },
    (_, i) => `.ag-fallback-\x1e-${i}{border:${(i % 3) + 1}px solid rgba(${(i * 11) % 255},${(i * 23) % 255},${(i * 37) % 255},0.5);gap:${i % 14}px}`
  ).join('\n');
  const expr1e = packLzssJsExpr(poolWith1e);
  assert.ok(expr1e);
  const sampleFallback = `(() => { try { const a = ${expr1e}; const b = ${exprB}; return [a, b]; } catch (e) { return null; } })()`;
  const upgradedFb = upgradeChannelPayloadSync('codeql97-fallback', sampleFallback, { esbuild: identityEsbuild });
  assert.equal(upgradedFb.b91Upgraded, 2);
  assert.ok(upgradedFb.expr.includes('.split("\\x1f")'), 'fallback separator must emit static "\\x1f" literal');
  const outFb = vm.runInNewContext(upgradedFb.expr, { TextDecoder, Uint8Array, globalThis: {} });
  assert.equal(outFb[0], poolWith1e);
  assert.equal(outFb[1], poolB);
});

test('CodeQL sibling: createManagedUpdateServiceSource enforces strict semver charset and rejects code injection', async () => {
  const zipScriptSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'build-agy-dock-zip.mjs'), 'utf8');
  assert.equal(
    zipScriptSrc.includes('currentVersion = ${JSON.stringify(cleanVer)}'),
    false,
    'createManagedUpdateServiceSource must not interpolate JSON.stringify(cleanVer) into JS source'
  );

  for (const [input, expected] of [
    [undefined, '1.0.8'],
    ['1.1.7', '1.1.7'],
    ['v1.1.7-beta.4+build.1', '1.1.7-beta.4+build.1'],
    [' V2.0.0-rc.1 ', '2.0.0-rc.1'],
  ]) {
    const code = createManagedUpdateServiceSource(input);
    assert.ok(code.includes(`currentVersion = "${expected}"`), `expected sanitized literal for ${String(input)}`);
    const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
    const mod = await import(dataUrl);
    const svc = new mod.UpdateService();
    assert.equal(svc.currentVersion, expected);
    assert.equal(svc.getStatus().managedBy, 'agy-dock');
  }

  for (const bad of [
    'v',
    '   ',
    '1.0.0"; process.exit(1); //',
    "1.0.0'; alert(1); '",
    '1.0.0\u2028alert(1)',
    '1.0.0\u2029alert(1)',
    '1.0.0\nalert(1)',
    '1.0.0<script>',
    '1.0.0 /etc/passwd',
  ]) {
    assert.throws(
      () => createManagedUpdateServiceSource(bad),
      /Invalid AGY Dock version string/,
      `malformed version ${JSON.stringify(bad)} must be rejected`
    );
  }
});
