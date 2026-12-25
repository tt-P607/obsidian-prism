#!/usr/bin/env node
// Zero-dependency catalog synchronizer for official signed theme DLC packs on the `dlc` branch.
// Usage:
//   node scripts/sync-dlc-theme-catalog.mjs [--manifest dlc/manifest.json] [--allow-pre-v112] [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { sha256Hex, validateDlcPackManifest } from '../src/dlc/dlc-integrity.mjs';
import { prepareDlcZipInstall } from '../src/dlc/dlc-paradigm.mjs';
import {
  MAX_DLC_ZIP_BYTES,
  cancelRes,
  isTrustedDlcUrl,
  parseSafeZipBuffer,
  readResWithLimit,
  safeTrustedFetch,
  validateZipEntryPath,
} from '../src/dlc/dlc-zip.mjs';

const require = createRequire(import.meta.url);
const { compareSemverCore } = require('../src/channels/theme-pack-reader.cjs');

const DEFAULT_BOREALIS_REPO = 'RMvdesi/prism-borealis-console';
const DEFAULT_PRISM_REPO = 'RMvdesi/obsidian-prism';
const DEFAULT_PACK_ID = 'theme-borealis';
const NESTED_MIN_PRISM_VERSION = '1.1.2';
const MAX_API_JSON_BYTES = 4 * 1024 * 1024;
const SAFE_GH_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const UA = 'Obsidian-Prism-DlcCatalogSync';

function buildGitHubHeaders(token = '') {
  const headers = {
    'User-Agent': UA,
    Accept: 'application/vnd.github+json',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** Detect nested `prism-dlc/dlc.manifest.json` archive layout from the ZIP Central Directory without inflating. */
export function detectNestedPrismDlcZip(zipBuf) {
  if (!Buffer.isBuffer(zipBuf) || zipBuf.byteLength < 22) return false;
  const u16 = (o) => zipBuf.readUInt16LE(o);
  const u32 = (o) => zipBuf.readUInt32LE(o);
  let eocd = -1;
  for (let i = zipBuf.byteLength - 22, min = Math.max(0, zipBuf.byteLength - 65557); i >= min; i -= 1) {
    if (u32(i) === 0x06054b50 && i + 22 + u16(i + 20) === zipBuf.byteLength) { eocd = i; break; }
  }
  if (eocd < 0) return false;
  const nEnt = u16(eocd + 10);
  const cdSize = u32(eocd + 12);
  const cdOff = u32(eocd + 16);
  if (nEnt === 0 || nEnt === 0xffff || cdOff + cdSize > eocd) return false;
  let hasRootManifest = false;
  let hasNestedManifest = false;
  let p = cdOff;
  for (let i = 0; i < nEnt; i += 1) {
    if (p + 46 > cdOff + cdSize || u32(p) !== 0x02014b50) return false;
    const nLen = u16(p + 28);
    const eLen = u16(p + 30);
    const cLen = u16(p + 32);
    const attr = u32(p + 38);
    const nx = p + 46 + nLen + eLen + cLen;
    if (nx > cdOff + cdSize) return false;
    const raw = zipBuf.subarray(p + 46, p + 46 + nLen).toString('utf8');
    p = nx;
    const isDir = raw.endsWith('/') || (((attr >>> 16) & 0o170000) === 0o040000);
    if (isDir) continue;
    if (raw === 'dlc.manifest.json' || raw === 'manifest.json') hasRootManifest = true;
    else if (raw === 'prism-dlc/dlc.manifest.json') hasNestedManifest = true;
  }
  return !hasRootManifest && hasNestedManifest;
}

export function selectHighestThemeRelease(releases, packId = DEFAULT_PACK_ID) {
  if (!Array.isArray(releases)) return null;
  let best = null;
  for (const rel of releases) {
    if (!rel || rel.draft === true || !Array.isArray(rel.assets)) continue;
    const tag = String(rel.tag_name || '').trim();
    if (!/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) continue;
    const zipAssets = rel.assets.filter((a) => a && typeof a.name === 'string' && /\.zip$/i.test(a.name) && typeof a.browser_download_url === 'string');
    if (!zipAssets.length) continue;
    const asset = zipAssets.find((a) => a.name.toLowerCase().includes(packId.toLowerCase())) || zipAssets[0];
    if (!best || compareSemverCore(tag, best.tag) > 0) {
      best = { release: rel, tag, version: tag.replace(/^v/i, ''), asset };
    }
  }
  return best;
}

async function fetchJson(url, { fetchFn, token = '' }) {
  const res = await fetchFn(url, { method: 'GET', headers: buildGitHubHeaders(token) });
  if (!res?.ok) {
    await cancelRes(res);
    throw new Error(`HTTP ${res?.status || 0} fetching ${url}`);
  }
  const buf = await readResWithLimit(res, MAX_API_JSON_BYTES);
  return JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, ''));
}

async function downloadZip(url, { fetchFn, skipDnsLookup = false }) {
  if (!isTrustedDlcUrl(url)) throw new Error(`Untrusted DLC asset URL: ${url}`);
  const res = await safeTrustedFetch(url, {
    ...(typeof fetchFn === 'function' ? { fetchFn } : null),
    skipDnsLookup,
    headers: { 'User-Agent': UA, Accept: 'application/octet-stream' },
  });
  if (!res?.ok) {
    await cancelRes(res);
    throw new Error(`HTTP ${res?.status || 0} downloading ${url}`);
  }
  return readResWithLimit(res, MAX_DLC_ZIP_BYTES);
}

function writeFileAtomicUtf8(filePath, content) {
  const abs = path.resolve(filePath);
  const tmp = `${abs}.tmp.${process.pid}.${Date.now()}`;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, abs);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

export async function syncDlcThemeCatalog({
  manifestPath = 'dlc/manifest.json',
  borealisRepo = DEFAULT_BOREALIS_REPO,
  prismRepo = DEFAULT_PRISM_REPO,
  packId = DEFAULT_PACK_ID,
  allowPreV112 = false,
  dryRun = false,
  githubToken = process.env.GITHUB_TOKEN || '',
  trustedEd25519Pubkeys = null,
  fetchFn = globalThis.fetch,
  skipDnsLookup = false,
  log = (m) => console.log(m),
} = {}) {
  if (typeof fetchFn !== 'function') throw new Error('fetch is unavailable');
  if (!SAFE_GH_REPO_RE.test(String(borealisRepo || ''))) throw new Error(`Invalid borealisRepo: ${borealisRepo}`);
  if (!SAFE_GH_REPO_RE.test(String(prismRepo || ''))) throw new Error(`Invalid prismRepo: ${prismRepo}`);
  const absManifest = path.resolve(manifestPath);
  const rawCatalog = fs.readFileSync(absManifest, 'utf8').replace(/^\uFEFF/, '');
  const catalog = JSON.parse(rawCatalog);
  if (!catalog || !Array.isArray(catalog.packs)) throw new Error(`Invalid DLC catalog JSON at ${absManifest}`);

  const releasesUrl = `https://api.github.com/repos/${borealisRepo}/releases?per_page=20`;
  const releases = await fetchJson(releasesUrl, { fetchFn, token: githubToken });
  const chosen = selectHighestThemeRelease(releases, packId);
  if (!chosen) throw new Error(`No non-draft ZIP release found in ${borealisRepo}`);

  const zipUrl = String(chosen.asset.browser_download_url || '').trim();
  const zipBuf = await downloadZip(zipUrl, { fetchFn, skipDnsLookup });
  const zipSha = sha256Hex(zipBuf);
  const isNested = detectNestedPrismDlcZip(zipBuf);

  if (isNested && !allowPreV112) {
    const latestUrl = `https://api.github.com/repos/${prismRepo}/releases/latest`;
    const latest = await fetchJson(latestUrl, { fetchFn, token: githubToken });
    const latestTag = String(latest?.tag_name || '').trim();
    if (!latestTag || compareSemverCore(latestTag, NESTED_MIN_PRISM_VERSION) < 0) {
      log(`[skip] Nested prism-dlc/ package ${chosen.tag} held back because ${prismRepo} latest is ${latestTag || 'unknown'} (< v${NESTED_MIN_PRISM_VERSION}). Pass --allow-pre-v112 to override.`);
      return { ok: true, skipped: true, changed: false, reason: 'public_latest_below_v112', latestTag, releaseTag: chosen.tag, isNested: true };
    }
  }

  const verified = prepareDlcZipInstall(
    zipBuf,
    {
      expectedPackId: packId,
      expectedKind: 'theme',
      remoteCatalogVerified: true,
      ...(trustedEd25519Pubkeys ? { trustedEd25519Pubkeys } : {}),
    },
    { sha256Hex, validateDlcPackManifest, parseSafeZipBuffer, validateZipEntryPath },
  );
  if (!verified.ok) {
    throw new Error(`DLC package verification failed for ${packId} ${chosen.tag}: ${verified.error || verified.code || 'invalid_package'}`);
  }
  if (!verified.signedTheme || verified.manifest.integrity?.sigVersion !== 2) {
    throw new Error(`Official Ed25519 V2 signature required for ${packId} ${chosen.tag}`);
  }
  if (compareSemverCore(verified.manifest.version, chosen.version) !== 0) {
    throw new Error(`Manifest version (${verified.manifest.version}) does not match release tag (${chosen.tag})`);
  }

  const packMin = String(verified.manifest.compat?.minPrismVersion || verified.manifest.minPrismVersion || '1.1.0-beta.5').trim();
  const minPrismVersion = isNested && compareSemverCore(packMin, NESTED_MIN_PRISM_VERSION) < 0
    ? NESTED_MIN_PRISM_VERSION
    : packMin;

  const idx = catalog.packs.findIndex((p) => p && p.id === packId);
  const existing = idx >= 0 ? catalog.packs[idx] : null;
  if (
    existing &&
    existing.version === verified.manifest.version &&
    String(existing.sha256 || '').toLowerCase() === zipSha &&
    existing.url === zipUrl &&
    existing.sizeBytes === zipBuf.length &&
    existing.minPrismVersion === minPrismVersion
  ) {
    log(`[noop] ${packId} ${verified.manifest.version} already up to date (${zipSha.slice(0, 12)}).`);
    return { ok: true, skipped: false, changed: false, version: verified.manifest.version, sha256: zipSha, minPrismVersion, isNested };
  }

  const nextEntry = {
    ...(existing || {}),
    id: packId,
    kind: 'theme',
    themeId: String(verified.manifest.themeId || existing?.themeId || 'borealis'),
    name: String(verified.manifest.name || existing?.name || 'Borealis'),
    version: verified.manifest.version,
    minPrismVersion,
    url: zipUrl,
    sha256: zipSha,
    sizeBytes: zipBuf.length,
  };
  delete nextEntry.bytes;
  const nextPacks = idx >= 0
    ? catalog.packs.map((item, i) => (i === idx ? nextEntry : item))
    : [...catalog.packs, nextEntry];
  const nextCatalog = {
    ...catalog,
    updatedAt: new Date().toISOString(),
    packs: nextPacks,
  };

  if (!dryRun) {
    writeFileAtomicUtf8(absManifest, JSON.stringify(nextCatalog, null, 2) + '\n');
  }
  log(`[${dryRun ? 'dry-run' : 'updated'}] ${packId} -> ${nextEntry.version} (minPrism=${minPrismVersion}, nested=${isNested}, sha256=${zipSha.slice(0, 12)})`);
  return { ok: true, skipped: false, changed: true, version: nextEntry.version, sha256: zipSha, minPrismVersion, isNested, entry: nextEntry };
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--manifest' && i + 1 < argv.length) opts.manifestPath = argv[++i];
    else if (a === '--borealis-repo' && i + 1 < argv.length) opts.borealisRepo = argv[++i];
    else if (a === '--prism-repo' && i + 1 < argv.length) opts.prismRepo = argv[++i];
    else if (a === '--pack-id' && i + 1 < argv.length) opts.packId = argv[++i];
    else if (a === '--allow-pre-v112') opts.allowPreV112 = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log('Usage: node scripts/sync-dlc-theme-catalog.mjs [--manifest dlc/manifest.json] [--borealis-repo owner/repo] [--prism-repo owner/repo] [--allow-pre-v112] [--dry-run]');
      process.exit(0);
    }
    syncDlcThemeCatalog(opts).catch((err) => {
      console.error(err?.message || err);
      process.exitCode = 1;
    });
  } catch (err) {
    console.error(err?.message || err);
    process.exitCode = 1;
  }
}
