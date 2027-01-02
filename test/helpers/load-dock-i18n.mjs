// Shared test helper: loads all Prism Dock 12-locale i18n packs into an isolated VM sandbox.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

export const CANONICAL_12_LOCALES = Object.freeze([
  'zh-CN',
  'zh-TW',
  'en',
  'ja',
  'ko',
  'es',
  'fr',
  'de',
  'tr',
  'vi',
  'pt-BR',
  'ru',
]);

export const NON_CJK_12_LOCALES = new Set([
  'en',
  'ko',
  'es',
  'fr',
  'de',
  'tr',
  'vi',
  'pt-BR',
  'ru',
]);

const DOCK_I18N_FILES = Object.freeze([
  'dock-i18n-cjk.js',
  'dock-i18n-latin.js',
  'dock-i18n-v2-cjk.js',
  'dock-i18n-v2-latin.js',
  'dock-i18n-v2-vi.js',
  'dock-i18n-v2-pt-br.js',
  'dock-i18n-v2-ru.js',
  'dock-i18n-v3-cjk.js',
  'dock-i18n-v3-latin.js',
]);

export function loadDockI18nPacks(rootDir) {
  const dockDir = path.join(rootDir, 'vendor', 'prism-dock');
  const sb = {};
  sb.globalThis = sb;
  sb.window = sb;
  for (const rel of DOCK_I18N_FILES) {
    const filePath = path.join(dockDir, rel);
    if (!fs.existsSync(filePath)) continue;
    vm.runInNewContext(fs.readFileSync(filePath, 'utf8'), sb, { filename: rel });
  }
  return sb.__agPrismDockI18n?.packs || {};
}
