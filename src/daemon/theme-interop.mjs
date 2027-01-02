// Single-master Prism liveness signal & external theme preset mirror for standalone coexistence
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNotSymlinkSync, writeFileAtomicSync } from './fs-atomic.mjs';
import fsSafe from '../utils/fs-safe.cjs';
import { PKG_VERSION } from './constants.mjs';

const VALID_BOREALIS_PRESETS = new Set(['terracotta', 'porcelain', 'lilac_mint', 'deep_night']);
const SAFE_THEME_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const SAFE_PRESET_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/i;
const MASTER_SIGNAL_NAME = '.obsidian-prism-master.json';
const STATE_LIMIT = 64 * 1024;
const HEARTBEAT_MS = 60_000;
const LEASE_MS = 3 * HEARTBEAT_MS;

export function normalizeExternalThemeId(themeId) {
  if (typeof themeId !== 'string') return null;
  const clean = themeId.trim().toLowerCase();
  if (!clean || clean === 'classic' || !SAFE_THEME_ID_RE.test(clean)) return null;
  return clean;
}

export function resolveSharedThemeConfigName(themeId) {
  const clean = normalizeExternalThemeId(themeId);
  return clean ? `${clean}-config.json` : null;
}

function validateSharedThemePreset(themeId, preset, opts = {}) {
  const clean = typeof preset === 'string' ? preset.trim() : '';
  if (!clean) return null;
  if (opts.validPresets) {
    const allowed = opts.validPresets instanceof Set ? opts.validPresets : new Set(opts.validPresets);
    return allowed.has(clean) ? clean : null;
  }
  if (themeId === 'borealis') return VALID_BOREALIS_PRESETS.has(clean) ? clean : null;
  return SAFE_PRESET_ID_RE.test(clean) ? clean : null;
}

function resolveGeminiConfigDir(opts = {}) {
  const homeDir = opts.homeDir || os.homedir();
  const raw = typeof opts.geminiConfigDir === 'string' && opts.geminiConfigDir.trim()
    ? path.resolve(opts.geminiConfigDir.trim())
    : path.join(path.resolve(homeDir), '.gemini', 'config');
  const dir = fsSafe.resolveTrustedWindowsGeminiRootJunction(raw, { homeDir }) || raw;
  assertNotSymlinkSync(dir, 'gemini config dir');
  return dir;
}

function readThemeState(target, label) {
  assertNotSymlinkSync(target, label);
  if (!fs.existsSync(target)) return null;
  const raw = JSON.parse(fsSafe.readBoundedRegularFileSync(target, STATE_LIMIT).toString('utf8').replace(/^\uFEFF/, ''));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('invalid_theme_state');
  return raw;
}

export function readActivePrismMasterSignal(opts = {}) {
  try {
    const target = path.join(resolveGeminiConfigDir(opts), MASTER_SIGNAL_NAME);
    const data = readThemeState(target, 'prism master signal');
    if (data?.master !== 'obsidian-prism' || data.active !== true || !data.instanceId) return null;
    return Date.parse(data.expiresAt) > (opts.now ?? Date.now()) ? data : null;
  } catch {
    return null;
  }
}

export function writePrismMasterSignal(opts = {}) {
  const { instanceId, renew = false, now = Date.now() } = opts;
  if (typeof instanceId !== 'string' || !instanceId) return { ok: false };
  try {
    const dir = resolveGeminiConfigDir(opts);
    if (!fs.existsSync(dir)) return { ok: false, skipped: true };
    const target = path.join(dir, MASTER_SIGNAL_NAME);
    assertNotSymlinkSync(target, 'prism master signal');
    if (renew) {
      const previous = readThemeState(target, 'prism master signal');
      if (previous?.instanceId !== instanceId) return { ok: false, skipped: true };
    }
    const payload = {
      master: 'obsidian-prism',
      active: opts.active !== false,
      instanceId,
      pid: opts.pid ?? process.pid,
      version: opts.version || PKG_VERSION,
      themeId: typeof opts.themeId === 'string' ? opts.themeId : 'classic',
      updatedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + LEASE_MS).toISOString(),
    };
    writeFileAtomicSync(target, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    return { ok: true, path: target, payload };
  } catch {
    return { ok: false };
  }
}

export function clearPrismMasterSignal(opts = {}) {
  try {
    const dir = resolveGeminiConfigDir(opts);
    const target = path.join(dir, MASTER_SIGNAL_NAME);
    const previous = readThemeState(target, 'prism master signal');
    if (!opts.instanceId || previous?.instanceId !== opts.instanceId || previous.master !== 'obsidian-prism') {
      return { ok: true, removed: false };
    }
    fs.unlinkSync(target);
    return { ok: true, removed: true, path: target };
  } catch {
    return { ok: false };
  }
}

export function startPrismMasterSignal(readThemeId, opts = {}) {
  const instanceId = randomUUID();
  let themeId = readThemeId() || 'classic';
  if (!writePrismMasterSignal({ ...opts, instanceId, themeId }).ok) return null;
  const refresh = (nextTheme, heartbeat = false) => {
    const next = nextTheme || 'classic';
    if (!heartbeat && themeId === next) return;
    themeId = next;
    writePrismMasterSignal({ ...opts, instanceId, themeId, renew: true });
  };
  const timer = setInterval(() => refresh(readThemeId(), true), HEARTBEAT_MS);
  timer.unref();
  return {
    refresh,
    readPreset(targetThemeId) {
      const resolvedThemeId =
        targetThemeId !== undefined
          ? targetThemeId
          : (normalizeExternalThemeId(themeId) || 'borealis');
      return readSharedThemeConfig(resolvedThemeId, opts);
    },
    writePreset(preset, targetThemeId) {
      if (readActivePrismMasterSignal(opts)?.instanceId !== instanceId) return { ok: false, skipped: true };
      const resolvedThemeId =
        targetThemeId !== undefined
          ? targetThemeId
          : (normalizeExternalThemeId(themeId) || 'borealis');
      return writeSharedThemePreset(resolvedThemeId, preset, opts);
    },
    stop() {
      clearInterval(timer);
      clearPrismMasterSignal({ ...opts, instanceId });
    },
  };
}

export function readSharedThemeConfig(themeId, opts = {}) {
  const cleanId = normalizeExternalThemeId(themeId);
  const cfgName = resolveSharedThemeConfigName(cleanId);
  if (!cleanId || !cfgName) return null;
  try {
    const dir = resolveGeminiConfigDir(opts);
    const target = path.join(dir, cfgName);
    const raw = readThemeState(target, `${cleanId} shared config`);
    if (!raw) return null;
    const rawPreset = typeof raw.homePreset === 'string' && raw.homePreset.trim()
      ? raw.homePreset.trim()
      : (cleanId === 'borealis' && typeof raw.borealisHomePreset === 'string' ? raw.borealisHomePreset.trim() : '');
    const validPreset = validateSharedThemePreset(cleanId, rawPreset, opts);
    return {
      themeId: cleanId,
      homePreset: validPreset || null,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      source: typeof raw.source === 'string' ? raw.source : '',
    };
  } catch {
    return null;
  }
}

export function writeSharedThemePreset(themeId, preset, opts = {}) {
  const cleanId = normalizeExternalThemeId(themeId);
  const cfgName = resolveSharedThemeConfigName(cleanId);
  if (!cleanId || !cfgName) return { ok: false, error: 'invalid_theme_id' };
  const clean = validateSharedThemePreset(cleanId, preset, opts);
  if (!clean) return { ok: false, error: 'invalid_preset' };
  try {
    const dir = resolveGeminiConfigDir(opts);
    if (!fs.existsSync(dir)) return { ok: false, skipped: true };
    const target = path.join(dir, cfgName);
    const prev = readThemeState(target, `${cleanId} shared config`);
    const next = {
      ...prev,
      themeId: cleanId,
      homePreset: clean,
      ...(cleanId === 'borealis' ? { borealisHomePreset: clean } : null),
      source: 'obsidian-prism',
      updatedAt: new Date().toISOString(),
    };
    const content = JSON.stringify(next, null, 2) + '\n';
    if (Buffer.byteLength(content) > STATE_LIMIT) return { ok: false, error: 'shared_config_too_large' };
    writeFileAtomicSync(target, content, { mode: 0o600 });
    return { ok: true, path: target, themeId: cleanId, homePreset: clean };
  } catch {
    return { ok: false };
  }
}

export function readSharedBorealisConfig(opts = {}) {
  const res = readSharedThemeConfig('borealis', opts);
  if (!res) return null;
  return {
    homePreset: res.homePreset,
    updatedAt: res.updatedAt,
    source: res.source,
  };
}

export function writeSharedBorealisPreset(preset, opts = {}) {
  return writeSharedThemePreset('borealis', preset, opts);
}
