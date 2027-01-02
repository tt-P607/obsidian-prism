// Obsidian Prism 扩展底座核心常量、白名单与基础校验器（无内部依赖）

export const GITHUB_REPO = 'RMvdesi/obsidian-prism';
export const ADDONS_LAB_ENV_VAR = 'OBSIDIAN_PRISM_ADDONS_LAB';
export const ADDONS_DIR_ENV_VAR = 'AG_PRISM_ADDONS_DIR';

export const MAX_MANIFEST_BYTES = 512 * 1024; // 512 KiB
export const MAX_ADDON_FILE_BYTES = 32 * 1024 * 1024; // 32 MiB
export const MAX_ADDON_TOTAL_BYTES = 128 * 1024 * 1024; // 128 MiB
export const MAX_ADDON_FILES = 64;
export const MAX_REDIRECTS = 5;

export const ADDON_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
export const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
export const EXPLICIT_PORT_RE = /^https:\/\/[^/?#]*:\d+(?:[/?#]|$)/i;
export const WINDOWS_INVALID_SEG_CHARS_RE = /[<>:"|?*]/;
export const WINDOWS_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
export const ENCODED_TRAVERSAL_RE = /(?:%2e|%5c|%00)/i;

export const TRUSTED_ADDON_HOSTS = Object.freeze([
  'github.com',
  'api.github.com',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

export const TRUSTED_HOST_SET = new Set(TRUSTED_ADDON_HOSTS);
export const REPO_LOCKED_HOST_PREFIXES = Object.freeze({
  'github.com': `/${GITHUB_REPO.toLowerCase()}/`,
  'raw.githubusercontent.com': `/${GITHUB_REPO.toLowerCase()}/`,
  'api.github.com': `/repos/${GITHUB_REPO.toLowerCase()}/`,
});

export const REDLINE_DIR_SEGMENTS = Object.freeze([
  'conversations_archive',
  'prism-knowledge-space',
  'antigravity-spark',
]);
export const REDLINE_DIR_SET = new Set(REDLINE_DIR_SEGMENTS);

export const RESERVED_ADDON_FILE_NAMES = new Set(['manifest.json', '.addon-meta.json']);

export const BUNDLED_ADDONS = Object.freeze([
  Object.freeze({
    id: 'periodic-picker',
    kind: 'bundled',
    name: 'Periodic Model Picker',
    entry: 'vendor/periodic-picker/periodic-picker.js',
    removable: false,
  }),
]);

/**
 * 开发者实验室隐藏标志门禁：仅当环境变量 OBSIDIAN_PRISM_ADDONS_LAB 严格等于 '1' 时放行。
 */
export function isLabEnabled(env = process.env) {
  return Boolean(env && env[ADDONS_LAB_ENV_VAR] === '1');
}

/**
 * 校验严格 SemVer 字符串（拒绝空预发布段或非法构建元数据段）。
 */
export function isValidSemver(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return false;
  const m = SEMVER_RE.exec(trimmed);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return false;
  }
  if (m[4]) {
    const preParts = m[4].split('.');
    if (preParts.some((p) => !p)) return false;
  }
  if (m[5]) {
    const buildParts = m[5].split('.');
    if (buildParts.some((p) => !p)) return false;
  }
  return true;
}
