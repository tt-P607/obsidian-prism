import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nsStyles = require(path.join(ROOT, 'vendor', 'native-skin', 'native-skin-styles.js'));

test('native-skin preserves interactive radio/option cards inside settings-main-scroller', () => {
  const css = nsStyles.NATIVE_SKIN_CSS;
  const lines = css.split('\n');
  const scrollerCardLines = lines.filter(
    (l) => l.includes('[data-testid="settings-main-scroller"]') && (l.includes('.rounded-xl') || l.includes('.bg-card'))
  );
  assert.ok(scrollerCardLines.length >= 4, 'Expected 3 static settings card rules plus radio corner rule');

  const expectedExcl = ':not([role="radio"],[role="checkbox"],[role="option"],[role="tab"],[role="switch"],button,[data-checked],[aria-checked],[aria-selected],[aria-pressed])';
  const staticCardRules = scrollerCardLines.filter((l) => !l.includes('[role="radiogroup"] [role="radio"]'));
  assert.equal(staticCardRules.length, 3, 'Expected 3 static card rules (radius/shadow, surface/border, nested reset)');
  for (const rule of staticCardRules) {
    assert.ok(
      rule.includes(expectedExcl),
      `Static settings card rule must exclude interactive radio/option controls: ${rule}`
    );
  }

  const radioCornerRule = scrollerCardLines.find((l) => l.includes('[role="radiogroup"] [role="radio"].rounded-xl'));
  assert.ok(radioCornerRule, 'Expected corner-radius-only alignment rule for settings radio cards');
  assert.ok(radioCornerRule.includes('border-radius:var(--ag-ns-rc)'), 'Radio card corner rule must apply --ag-ns-rc');
  assert.equal(
    /background|border:|border-color|box-shadow/i.test(radioCornerRule),
    false,
    'Radio card corner rule must not clobber selected background, border, or ring box-shadow'
  );
});
