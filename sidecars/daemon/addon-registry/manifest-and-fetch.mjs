// Obsidian Prism 扩展底座 URL 白名单、Manifest Schema 校验与受控内存下载验签模块

import crypto from 'node:crypto';
import {
  ADDON_ID_RE,
  ENCODED_TRAVERSAL_RE,
  EXPLICIT_PORT_RE,
  MAX_ADDON_FILE_BYTES,
  MAX_ADDON_FILES,
  REPO_LOCKED_HOST_PREFIXES,
  SHA256_HEX_RE,
  TRUSTED_HOST_SET,
  isValidSemver,
} from './constants.mjs';
import { validateSafeRelativePath } from './path-security.mjs';

/**
 * 严格校验下载 URL 是否满足白名单安全红线：
 * - 仅允许 https:，严禁任何端口（含显式 :443）与 userInfo
 * - Host 严格限定在 TRUSTED_ADDON_HOSTS 6 个域名之内
 * - github.com / raw.githubusercontent.com 路径必须以 /RMvdesi/obsidian-prism/ 开头
 * - api.github.com 路径必须以 /repos/RMvdesi/obsidian-prism/ 开头
 * - 拒绝路径穿越（.. / \ / %2e / %5c / %00）
 */
export function isTrustedAddonUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 4096) return false;
  if (/[\x00-\x1f\x7f\s\\]/.test(trimmed)) return false;
  if (EXPLICIT_PORT_RE.test(trimmed)) return false;

  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  if (u.port) return false;

  const host = u.hostname.toLowerCase();
  if (!TRUSTED_HOST_SET.has(host)) return false;

  // 提取原始路径部分，防范编码穿越或规范化前含 .. 段
  const schemeEnd = trimmed.indexOf('://') + 3;
  const pathStart = trimmed.indexOf('/', schemeEnd);
  if (pathStart < 0) return false;
  const rawPathOnly = trimmed.slice(pathStart).split(/[?#]/)[0];
  if (ENCODED_TRAVERSAL_RE.test(rawPathOnly)) return false;
  if (rawPathOnly.split('/').some((seg) => seg === '..' || seg === '.')) return false;

  const normPathname = u.pathname;
  if (!normPathname || normPathname.includes('\\') || normPathname.includes('\0')) return false;
  if (normPathname.split('/').some((seg) => seg === '..' || seg === '.')) return false;

  const requiredPrefix = REPO_LOCKED_HOST_PREFIXES[host];
  if (requiredPrefix) {
    const lowerPath = normPathname.toLowerCase();
    if (!lowerPath.startsWith(requiredPrefix)) return false;
    if (lowerPath.length <= requiredPrefix.length) return false;
  }
  return true;
}

function validateManifestFileEntry(item, { seenPaths, manifestUrl, requireFileUrls }) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return { ok: false, error: 'invalid_manifest_file_entry' };
  }
  const relCheck = validateSafeRelativePath(item.path);
  if (!relCheck.ok) {
    return { ok: false, error: relCheck.error, file: String(item.path || '') };
  }
  const lowerKey = relCheck.normalized.toLowerCase();
  if (seenPaths.has(lowerKey)) {
    return { ok: false, error: 'duplicate_manifest_file_path', file: relCheck.normalized };
  }
  seenPaths.add(lowerKey);

  const sha256 = typeof item.sha256 === 'string' ? item.sha256.trim().toLowerCase() : '';
  if (!SHA256_HEX_RE.test(sha256)) {
    return { ok: false, error: 'invalid_file_sha256', file: relCheck.normalized };
  }

  let size = null;
  if (item.size !== undefined && item.size !== null) {
    const n = Number(item.size);
    if (!Number.isSafeInteger(n) || n < 0 || n > MAX_ADDON_FILE_BYTES) {
      return { ok: false, error: 'invalid_file_size', file: relCheck.normalized };
    }
    size = n;
  }

  let resolvedUrl = null;
  if (item.url !== undefined && item.url !== null && String(item.url).trim() !== '') {
    const candUrl = String(item.url).trim();
    if (!isTrustedAddonUrl(candUrl)) {
      return { ok: false, error: 'untrusted_addon_url', file: relCheck.normalized };
    }
    resolvedUrl = candUrl;
  } else if (requireFileUrls) {
    if (manifestUrl && isTrustedAddonUrl(manifestUrl)) {
      try {
        const derived = new URL(relCheck.normalized, manifestUrl).toString();
        if (!isTrustedAddonUrl(derived)) {
          return { ok: false, error: 'untrusted_addon_url', file: relCheck.normalized };
        }
        resolvedUrl = derived;
      } catch {
        return { ok: false, error: 'untrusted_addon_url', file: relCheck.normalized };
      }
    } else {
      return { ok: false, error: 'missing_file_url', file: relCheck.normalized };
    }
  }

  return {
    ok: true,
    entry: {
      path: relCheck.normalized,
      sha256,
      ...(size !== null ? { size } : {}),
      ...(resolvedUrl ? { url: resolvedUrl } : {}),
    },
  };
}

/**
 * 严格校验 manifest.json Schema（支持远端安装校验与本地加载校验）。
 */
export function validateAddonManifest(rawManifest, { manifestUrl = null, requireFileUrls = true } = {}) {
  if (!rawManifest || typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
    return { ok: false, error: 'invalid_manifest_object' };
  }

  const id = typeof rawManifest.id === 'string' ? rawManifest.id.trim() : '';
  if (!ADDON_ID_RE.test(id)) {
    return { ok: false, error: 'invalid_addon_id' };
  }

  const version = typeof rawManifest.version === 'string' ? rawManifest.version.trim() : '';
  if (!isValidSemver(version)) {
    return { ok: false, error: 'invalid_addon_version' };
  }

  const name = rawManifest.name !== undefined ? String(rawManifest.name).trim() : id;
  if (!name || name.length > 120) {
    return { ok: false, error: 'invalid_addon_name' };
  }

  const description = rawManifest.description !== undefined ? String(rawManifest.description).trim() : '';
  if (description.length > 500) {
    return { ok: false, error: 'invalid_addon_description' };
  }

  if (!Array.isArray(rawManifest.files) || rawManifest.files.length === 0 || rawManifest.files.length > MAX_ADDON_FILES) {
    return { ok: false, error: 'invalid_manifest_files' };
  }

  const seenPaths = new Set();
  const normalizedFiles = [];
  for (const item of rawManifest.files) {
    const fileRes = validateManifestFileEntry(item, { seenPaths, manifestUrl, requireFileUrls });
    if (!fileRes.ok) return fileRes;
    normalizedFiles.push(fileRes.entry);
  }

  let entry = null;
  if (rawManifest.entry !== undefined && rawManifest.entry !== null && String(rawManifest.entry).trim() !== '') {
    const entryCheck = validateSafeRelativePath(String(rawManifest.entry).trim());
    if (!entryCheck.ok) {
      return { ok: false, error: 'invalid_manifest_entry' };
    }
    if (!seenPaths.has(entryCheck.normalized.toLowerCase())) {
      return { ok: false, error: 'manifest_entry_not_in_files' };
    }
    entry = entryCheck.normalized;
  }

  return {
    ok: true,
    manifest: {
      id,
      version,
      name,
      description,
      ...(entry ? { entry } : {}),
      files: normalizedFiles,
    },
  };
}

export function getHeaderValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    return String(headers.get(name) || '');
  }
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return String(v || '');
  }
  return '';
}

export async function readResponseBufferWithLimit(res, maxBytes) {
  const clRaw = getHeaderValue(res.headers, 'content-length');
  if (clRaw) {
    const cl = Number(clRaw);
    if (Number.isFinite(cl) && cl > maxBytes) {
      try { await res.body?.cancel?.(); } catch {}
      throw new Error('payload_too_large');
    }
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        total += buf.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch {}
          throw new Error('payload_too_large');
        }
        chunks.push(buf);
      }
    } finally {
      try { reader.releaseLock(); } catch {}
    }
    return Buffer.concat(chunks, total);
  }
  if (typeof res.arrayBuffer === 'function') {
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.byteLength > maxBytes) {
      throw new Error('payload_too_large');
    }
    return buf;
  }
  if (typeof res.text === 'function') {
    const txt = await res.text();
    const buf = Buffer.from(txt, 'utf8');
    if (buf.byteLength > maxBytes) {
      throw new Error('payload_too_large');
    }
    return buf;
  }
  throw new Error('unsupported_response_body');
}

export function computeSha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
}

export async function trustedFetch(reg, rawUrl, opts = {}, redirectCount = 0) {
  if (typeof reg.fetchFn !== 'function') {
    throw new Error('fetch_unavailable');
  }
  if (!isTrustedAddonUrl(rawUrl)) {
    throw new Error(redirectCount > 0 ? 'untrusted_redirect_url' : 'untrusted_addon_url');
  }
  const signal =
    opts.signal ||
    (typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(opts.timeoutMs || reg.timeoutMs) : undefined);

  const res = await reg.fetchFn(rawUrl, {
    ...opts,
    ...(signal ? { signal } : {}),
    redirect: 'manual',
  });

  const status = Number(res?.status || 0);
  if (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) {
    try { await res.body?.cancel?.(); } catch {}
    if (redirectCount >= reg.maxRedirects) {
      throw new Error('too_many_redirects');
    }
    const loc = getHeaderValue(res.headers, 'location').trim();
    if (!loc) {
      throw new Error('redirect_without_location');
    }
    // 若 Location 为绝对 URL 且携带显式端口，new URL().toString() 可能剥离 :443，需预先拦截
    if (/^https?:\/\//i.test(loc) && EXPLICIT_PORT_RE.test(loc)) {
      throw new Error('untrusted_redirect_url');
    }
    let nextUrl;
    try {
      nextUrl = new URL(loc, rawUrl).toString();
    } catch {
      throw new Error('untrusted_redirect_url');
    }
    if (!isTrustedAddonUrl(nextUrl)) {
      throw new Error('untrusted_redirect_url');
    }
    const nextHeaders = { ...(opts.headers || {}) };
    delete nextHeaders.Authorization;
    delete nextHeaders.authorization;
    delete nextHeaders.Cookie;
    delete nextHeaders.cookie;
    return trustedFetch(reg, nextUrl, { ...opts, headers: nextHeaders }, redirectCount + 1);
  }
  return res;
}

export async function fetchAndVerifyAddonManifest(reg, { manifestUrl, expectedManifestSha256 = null, expectedId = null }) {
  if (!isTrustedAddonUrl(manifestUrl)) {
    return { ok: false, error: 'untrusted_addon_url' };
  }
  if (expectedManifestSha256 !== null && expectedManifestSha256 !== undefined) {
    const expHex = String(expectedManifestSha256).trim().toLowerCase();
    if (!SHA256_HEX_RE.test(expHex)) {
      return { ok: false, error: 'invalid_expected_manifest_sha256' };
    }
  }
  if (expectedId !== null && expectedId !== undefined && !ADDON_ID_RE.test(String(expectedId).trim())) {
    return { ok: false, error: 'invalid_addon_id' };
  }

  let manifestBuf;
  try {
    const mRes = await reg._trustedFetch(manifestUrl, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Obsidian-Prism-AddonRegistry',
      },
    });
    if (!mRes.ok) {
      try { await mRes.body?.cancel?.(); } catch {}
      return { ok: false, error: `manifest_http_${mRes.status}` };
    }
    manifestBuf = await readResponseBufferWithLimit(mRes, reg.maxManifestBytes);
  } catch (err) {
    return { ok: false, error: String(err?.message || 'manifest_fetch_failed') };
  }

  const actualManifestSha256 = computeSha256Hex(manifestBuf);
  if (expectedManifestSha256 !== null && expectedManifestSha256 !== undefined) {
    if (actualManifestSha256 !== String(expectedManifestSha256).trim().toLowerCase()) {
      return { ok: false, error: 'manifest_sha256_mismatch' };
    }
  }

  let rawManifest;
  try {
    rawManifest = JSON.parse(manifestBuf.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, error: 'invalid_manifest_json' };
  }

  const schemaCheck = validateAddonManifest(rawManifest, { manifestUrl, requireFileUrls: true });
  if (!schemaCheck.ok) {
    return {
      ok: false,
      error: schemaCheck.error,
      ...(schemaCheck.file ? { file: schemaCheck.file } : {}),
    };
  }

  const manifest = schemaCheck.manifest;
  if (expectedId !== null && expectedId !== undefined && manifest.id !== String(expectedId).trim()) {
    return { ok: false, error: 'manifest_id_mismatch' };
  }
  if (reg._bundledMap.has(manifest.id)) {
    return { ok: false, error: 'cannot_override_bundled_addon' };
  }

  return { ok: true, manifest, actualManifestSha256 };
}

export async function fetchAndVerifyAddonFiles(reg, manifest) {
  const verifiedBuffers = [];
  let totalBytes = 0;
  for (const fileItem of manifest.files) {
    let fileBuf;
    try {
      const fRes = await reg._trustedFetch(fileItem.url, {
        headers: {
          'User-Agent': 'Obsidian-Prism-AddonRegistry',
        },
      });
      if (!fRes.ok) {
        try { await fRes.body?.cancel?.(); } catch {}
        return { ok: false, error: `file_http_${fRes.status}`, file: fileItem.path };
      }
      fileBuf = await readResponseBufferWithLimit(fRes, reg.maxFileBytes);
    } catch (err) {
      return { ok: false, error: String(err?.message || 'file_fetch_failed'), file: fileItem.path };
    }

    if (fileItem.size !== undefined && fileBuf.byteLength !== fileItem.size) {
      return { ok: false, error: 'file_size_mismatch', file: fileItem.path };
    }
    totalBytes += fileBuf.byteLength;
    if (totalBytes > reg.maxTotalBytes) {
      return { ok: false, error: 'addon_total_size_exceeded', file: fileItem.path };
    }

    const actualSha = computeSha256Hex(fileBuf);
    if (actualSha !== fileItem.sha256) {
      return { ok: false, error: 'sha256_mismatch', file: fileItem.path };
    }
    verifiedBuffers.push({ fileItem, buf: fileBuf });
  }
  return { ok: true, verifiedBuffers };
}
