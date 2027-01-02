// Obsidian Prism — Channel 7 Schema v2/v4 配方存储、LRU 64 淘汰与 0o600 原子落盘
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_MEDIA_EXTENSIONS,
  CONTROL_CHAR_RE,
  FORBIDDEN_OBJECT_KEYS,
  MAX_CONFIG_FILE_BYTES,
  RECENT_ID_RE,
  WORKSHOP_ID_RE,
  clampNumber,
  collectAllowedConfigRoots,
  hasOwn,
  hasRedlineSegment,
  hasSymlinkInChain,
  isPlainObject,
  isSymlinkPathSync,
  isUncOrDevicePath,
  isWithinOrEqualDir,
  normalizeCmpPath,
  readSmallTextFileSingleFdSync,
} from './media-security.mjs';

import {
  MAX_MEDIA_PRESETS,
  mergeMediaPresetsPatch,
  sanitizeMediaPresets,
} from './media-preset-store.mjs';
import {
  ALLOWED_DIRECTOR_MOODS,
  ALLOWED_FOCAL_MODES,
  ALLOWED_STAGES,
  DEFAULT_DARK_BUILTIN_ID,
  DEFAULT_LIGHT_BUILTIN_ID,
  MAX_MEDIA_RECIPES,
  SCENE_ID_RE,
  applySourceSwitchRecipesAndReset,
  enforceMediaRecipesLru,
  getSlotMediaRecipeKeys,
  isSameSlotSource,
  isValidMediaRecipeKey,
  makeRecentId,
  mergeRecipesPatch,
  normalizeDepthSandwich,
  pickAllowedStr,
  pickSceneId,
  sanitizeMediaRecipeEntry,
  sanitizeMediaRecipes,
} from './media-recipe-store.mjs';

export {
  MAX_MEDIA_PRESETS,
  MAX_MEDIA_RECIPES,
  makeRecentId,
  isValidMediaRecipeKey,
  sanitizeMediaRecipeEntry,
  enforceMediaRecipesLru,
  isSameSlotSource,
  getSlotMediaRecipeKeys,
  mergeRecipesPatch,
  applySourceSwitchRecipesAndReset,
};
export const WALLPAPER_SCHEMA_VERSION = 2;
export const MAX_RECENT_ITEMS = 24;
export const MAX_FAVORITE_ITEMS = 200;

const ALLOWED_BUILTIN_IDS = new Set([
  'obsidian-caustics', 'daylight-blinds', 'liquid-mica', 'obsidian-facets', 'monolith-meridian',
]);
const ALLOWED_PRESETS = new Set(['focus', 'balanced', 'airy', 'custom']);
const ALLOWED_VIBES = new Set(['static', 'ambient', 'reactive']);
export const ALLOWED_STEAM_FILTERS = new Set(['all', 'video', 'scene']);
const ALLOWED_SLOT_MEDIA_TYPES = new Set(['image', 'video', 'scene', 'live-scene']);
const ALLOWED_PRE_WALLPAPER_THEMES = new Set(['auto', 'dark', 'light']);
export const PEEK_HOTKEY_RE = /^[A-Za-z0-9+\-_ ]{1,32}$/;
const ADVANCED_CURATOR_BOOL_KEYS = ['brandResonance', 'ambilight', 'galleryCurtain', 'focusSink', 'homePlaque', 'bottomAura'];
export function normalizePreWallpaperTheme(raw) {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return ALLOWED_PRE_WALLPAPER_THEMES.has(v) ? v : '';
}
export function normalizePreWallpaperHostMode(raw) {
  const n = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);
  return n === 1 || n === 2 || n === 3 ? n : 0;
}

function buildFrozenSlot(builtinId, exposure, zonalReadingMask, zonalSidebarTrans, oklchTintStrength) {
  return Object.freeze({
    source: Object.freeze({ kind: 'builtin', builtinId, path: '', steamId: '' }),
    stage: 'melt', directorMood: 'auto', fit: 'cover', preset: 'balanced', vibe: 'ambient', exposure, blurPx: 0,
    advanced: Object.freeze({
      wcagLock: true, zonalReadingMask, zonalSidebarTrans, oklchTintStrength, selectedSwatchIndex: 0,
      mascotResonance: true, focalMode: 'auto', depthSandwich: 'auto', surfaceCohesion: 0.75,
      filmGrain: true, brandResonance: true, ambilight: true, galleryCurtain: true, focusSink: true, homePlaque: true, bottomAura: true,
    }),
  });
}

export const DEFAULT_DARK_SLOT = buildFrozenSlot(DEFAULT_DARK_BUILTIN_ID, 0.36, 0.86, 0.64, 0.1);
export const DEFAULT_LIGHT_SLOT = buildFrozenSlot(DEFAULT_LIGHT_BUILTIN_ID, 0.3, 0.88, 0.62, 0.08);

export const PRESET_PROFILES = Object.freeze({
  focus: Object.freeze({
    dark: Object.freeze({ exposure: 0.2, blurPx: 10, zonalReadingMask: 0.92, zonalSidebarTrans: 0.72 }),
    light: Object.freeze({ exposure: 0.18, blurPx: 12, zonalReadingMask: 0.93, zonalSidebarTrans: 0.7 }),
  }),
  balanced: Object.freeze({
    dark: Object.freeze({ exposure: 0.36, blurPx: 6, zonalReadingMask: 0.86, zonalSidebarTrans: 0.64 }),
    light: Object.freeze({ exposure: 0.3, blurPx: 8, zonalReadingMask: 0.88, zonalSidebarTrans: 0.62 }),
  }),
  airy: Object.freeze({
    dark: Object.freeze({ exposure: 0.56, blurPx: 2, zonalReadingMask: 0.78, zonalSidebarTrans: 0.48 }),
    light: Object.freeze({ exposure: 0.48, blurPx: 3, zonalReadingMask: 0.8, zonalSidebarTrans: 0.48 }),
  }),
});

// 保持 v1 导出的纯平默认配置对象
export const DEFAULT_WALLPAPER_CONFIG = Object.freeze({
  version: 1, enabled: false, mediaPath: '', mediaType: '', opacity: 0.28, blurPx: 4, dimOverlay: 0.45, convOverlay: null, fit: 'cover', pauseOnBlur: true,
});

export const DEFAULT_WALLPAPER_CONFIG_V2 = Object.freeze({
  version: 1, schemaVersion: WALLPAPER_SCHEMA_VERSION, enabled: false, preWallpaperTheme: '', preWallpaperHostMode: 0, syncLightDarkSlot: false, adaptiveTint: true,
  mediaPath: '', path: '', mediaType: '', opacity: 0.36, blurPx: 0, dimOverlay: 0.45, convOverlay: null, fit: 'cover',
  pauseOnBlur: true, peekHotkey: 'Alt+Shift+P',
  steam: Object.freeze({ authorizedRoot: '', filter: 'all' }),
  library: Object.freeze({ recent: Object.freeze([]), favorites: Object.freeze([]) }),
  slots: Object.freeze({ dark: DEFAULT_DARK_SLOT, light: DEFAULT_LIGHT_SLOT }),
  mediaRecipes: Object.freeze({}), mediaPresets: Object.freeze({}),
});

export function normalizeConvOverlay(val, fallback = null) {
  if (val === null || val === '') return null;
  if (val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? clampNumber(n, 0, 1, fallback, 2) : fallback;
}

export function normalizeSlotName(raw) {
  return String(raw || '').trim().toLowerCase() === 'light' ? 'light' : 'dark';
}

export function computeMediaKey(slotOrSource, slotKeyOrIsLight = 'dark') {
  const isLight = typeof slotKeyOrIsLight === 'string' ? slotKeyOrIsLight === 'light' : Boolean(slotKeyOrIsLight);
  const obj = isPlainObject(slotOrSource) ? slotOrSource : {};
  const src = isPlainObject(obj.source) ? obj.source : obj;
  const kind = typeof src.kind === 'string' ? src.kind : 'builtin';
  if (kind === 'steam' && typeof src.steamId === 'string' && src.steamId.trim()) {
    if (src.mediaType === 'scene') {
      const sid = typeof src.sceneId === 'string' && SCENE_ID_RE.test(src.sceneId.trim()) ? src.sceneId.trim() : src.steamId.trim();
      return `steam-scene:${sid}`;
    }
    return `steam:${src.steamId.trim()}`;
  }
  if (kind === 'local') {
    const assetId = typeof src.assetId === 'string' && src.assetId.trim() ? src.assetId.trim() : '';
    if (assetId) return `local:${assetId}`;
    return `path:${(typeof src.path === 'string' ? src.path.trim() : '').toLowerCase()}`;
  }
  if (kind === 'none') return 'none';
  const bid = typeof src.builtinId === 'string' && src.builtinId.trim()
    ? src.builtinId.trim()
    : (isLight ? DEFAULT_LIGHT_BUILTIN_ID : DEFAULT_DARK_BUILTIN_ID);
  return `builtin:${bid}`;
}

export function cloneDefaultSlot(slotKey) {
  const def = slotKey === 'light' ? DEFAULT_LIGHT_SLOT : DEFAULT_DARK_SLOT;
  return { ...def, source: { ...def.source }, advanced: { ...def.advanced } };
}

const clF = (o, k, lo, hi, fb, d = 2) => clampNumber(hasOwn(o, k) ? o[k] : fb, lo, hi, fb, d);
const ADV_NUM_SPECS = [
  ['zonalReadingMask', 0.35, 0.96, 2],
  ['zonalSidebarTrans', 0.15, 0.95, 2],
  ['oklchTintStrength', 0, 0.25, 2],
  ['selectedSwatchIndex', 0, 3, 0],
  ['surfaceCohesion', 0, 1, 2],
];

const strLow = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

export function sanitizeSlotConfig(raw, slotKey, fallbackSlot = null) {
  const base = fallbackSlot || cloneDefaultSlot(slotKey);
  const src = isPlainObject(raw) ? raw : {}, rs = isPlainObject(src.source) ? src.source : {};
  const defBuiltin = slotKey === 'light' ? DEFAULT_LIGHT_BUILTIN_ID : DEFAULT_DARK_BUILTIN_ID;
  const rk = typeof rs.kind === 'string' ? strLow(rs.kind) : base.source.kind;
  const kind = rk === 'local' || rk === 'steam' || rk === 'builtin' ? rk : 'builtin';
  const rawBuiltin = typeof rs.builtinId === 'string' && ALLOWED_BUILTIN_IDS.has(rs.builtinId.trim()) ? rs.builtinId.trim() : base.source.builtinId || defBuiltin;
  const srcPath = typeof rs.path === 'string' && !CONTROL_CHAR_RE.test(rs.path) ? rs.path.trim().slice(0, 4096) : base.source.path || '';
  const rawSteamId = pickSceneId(rs.steamId, base.source.steamId || '');
  const isSteamScene = kind === 'steam' && (strLow(rs.mediaType) === 'scene' || (!hasOwn(rs, 'mediaType') && !hasOwn(rs, 'path') && !hasOwn(rs, 'steamId') && strLow(base.source?.mediaType) === 'scene'));
  const rawSceneId = pickSceneId(rs.sceneId, rawSteamId || pickSceneId(base.source?.sceneId));
  const rMt = hasOwn(src, 'mediaType') ? strLow(src.mediaType) : '', bMt = strLow(base.mediaType);
  const slotMediaType = ALLOWED_SLOT_MEDIA_TYPES.has(rMt) ? rMt : (isSteamScene ? 'scene' : (ALLOWED_SLOT_MEDIA_TYPES.has(bMt) && !hasOwn(src, 'source') ? bMt : ''));

  const stage = pickAllowedStr(hasOwn(src, 'stage') ? src.stage : '', ALLOWED_STAGES, ALLOWED_STAGES.has(base.stage) ? base.stage : 'melt');
  const directorMood = pickAllowedStr(hasOwn(src, 'directorMood') ? src.directorMood : (hasOwn(src, 'mood') ? src.mood : ''), ALLOWED_DIRECTOR_MOODS, ALLOWED_DIRECTOR_MOODS.has(base.directorMood) ? base.directorMood : 'auto');
  const fit = src.fit === 'contain' ? 'contain' : src.fit === 'cover' ? 'cover' : base.fit;
  const preset = typeof src.preset === 'string' && ALLOWED_PRESETS.has(src.preset.trim()) ? src.preset.trim() : base.preset;
  const vibe = typeof src.vibe === 'string' && ALLOWED_VIBES.has(src.vibe.trim()) ? src.vibe.trim() : base.vibe;
  const exposure = clF(src, 'exposure', 0.05, 0.95, base.exposure, 2);
  const blurPx = clF(src, 'blurPx', 0, 24, base.blurPx, 0);
  const scale = clF(src, 'scale', 0.5, 2.5, base.scale ?? 1, 2);
  const sat = clF(src, 'sat', 0, 2, base.sat ?? 1, 2);
  const focalX = clF(src, 'focalX', 0, 1, base.focalX ?? 0.5, 3);
  const focalY = clF(src, 'focalY', 0, 1, base.focalY ?? 0.42, 3);

  const rawAdv = isPlainObject(src.advanced) ? src.advanced : {}, baseAdv = base.advanced;
  const advanced = {
    wcagLock: hasOwn(rawAdv, 'wcagLock') ? Boolean(rawAdv.wcagLock) : Boolean(baseAdv.wcagLock),
    mascotResonance: hasOwn(rawAdv, 'mascotResonance') ? Boolean(rawAdv.mascotResonance) : Boolean(baseAdv.mascotResonance),
    focalMode: pickAllowedStr(hasOwn(rawAdv, 'focalMode') ? rawAdv.focalMode : '', ALLOWED_FOCAL_MODES, ALLOWED_FOCAL_MODES.has(baseAdv.focalMode) ? baseAdv.focalMode : 'auto'),
    depthSandwich: normalizeDepthSandwich(hasOwn(rawAdv, 'depthSandwich') ? rawAdv.depthSandwich : undefined, normalizeDepthSandwich(baseAdv.depthSandwich, 'auto')),
    filmGrain: hasOwn(rawAdv, 'filmGrain') && typeof rawAdv.filmGrain === 'boolean' ? rawAdv.filmGrain : Boolean(baseAdv.filmGrain),
  };
  for (const [k, lo, hi, d] of ADV_NUM_SPECS) advanced[k] = clF(rawAdv, k, lo, hi, baseAdv[k], d);
  for (const k of ADVANCED_CURATOR_BOOL_KEYS) advanced[k] = hasOwn(rawAdv, k) && typeof rawAdv[k] === 'boolean' ? rawAdv[k] : Boolean(hasOwn(baseAdv, k) ? baseAdv[k] : true);

  return {
    source: {
      kind, builtinId: rawBuiltin, path: kind === 'builtin' ? '' : srcPath, steamId: kind === 'steam' ? rawSteamId : '',
      ...(isSteamScene ? { mediaType: 'scene', ...(rawSceneId ? { sceneId: rawSceneId } : {}) } : {}),
      ...(kind === 'steam' && !isSteamScene && Boolean(rs.coverOnly) ? { coverOnly: true } : {}),
    },
    ...(slotMediaType ? { mediaType: slotMediaType } : {}),
    stage, directorMood, fit, preset, vibe, exposure, blurPx, scale, sat, focalX, focalY, advanced,
  };
}

function sanitizeRecentList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seenId = new Set();
  const seenPath = new Set();
  for (const item of rawList) {
    if (out.length >= MAX_RECENT_ITEMS) break;
    if (!isPlainObject(item)) continue;
    const p = typeof item.path === 'string' ? item.path.trim() : '';
    if (!p || p.length > 4096 || CONTROL_CHAR_RE.test(p) || isUncOrDevicePath(p)) continue;
    const ext = path.extname(p).toLowerCase();
    const spec = hasOwn(ALLOWED_MEDIA_EXTENSIONS, ext) ? ALLOWED_MEDIA_EXTENSIONS[ext] : null;
    if (!spec) continue;
    const id = typeof item.id === 'string' && RECENT_ID_RE.test(item.id.trim()) ? item.id.trim() : makeRecentId(p);
    const pKey = normalizeCmpPath(p);
    if (seenId.has(id) || seenPath.has(pKey)) continue;
    seenId.add(id);
    seenPath.add(pKey);
    const kind = item.kind === 'video' || item.kind === 'image' ? item.kind : spec.mediaType;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 120) : path.basename(p).slice(0, 120);
    const addedAt = Number.isFinite(Number(item.addedAt)) && Number(item.addedAt) > 0 ? Math.floor(Number(item.addedAt)) : Date.now();
    out.push({ id, path: p, kind, name, addedAt });
  }
  return out;
}

function sanitizeFavoritesList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of rawList) {
    if (out.length >= MAX_FAVORITE_ITEMS) break;
    if (typeof raw !== 'string') continue;
    const key = raw.trim();
    if (!key || key.length > 128 || CONTROL_CHAR_RE.test(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

function inferMediaTypeFromPath(p) {
  if (typeof p !== 'string' || !p.trim()) return '';
  const ext = path.extname(p.trim()).toLowerCase();
  const spec = hasOwn(ALLOWED_MEDIA_EXTENSIONS, ext) ? ALLOWED_MEDIA_EXTENSIONS[ext] : null;
  return spec ? spec.mediaType : '';
}

export function sanitizeStoredConfig(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const isLegacyV1 = Number(src.schemaVersion || 0) < WALLPAPER_SCHEMA_VERSION && !isPlainObject(src.slots);
  const legacyMediaPath = typeof src.mediaPath === 'string' && src.mediaPath.trim()
    ? src.mediaPath.trim()
    : (typeof src.path === 'string' && src.path.trim() ? src.path.trim() : '');
  const legacyFit = src.fit === 'contain' ? 'contain' : 'cover';
  const legacyOpacity = clampNumber(src.opacity, 0.05, 0.85, DEFAULT_WALLPAPER_CONFIG.opacity, 2);
  const legacyBlurPx = clampNumber(src.blurPx, 0, 24, DEFAULT_WALLPAPER_CONFIG.blurPx, 0);
  const legacyDimOverlay = clampNumber(src.dimOverlay, 0, 0.85, DEFAULT_WALLPAPER_CONFIG.dimOverlay, 2);

  let darkSlot;
  let lightSlot;
  let singleSlotMigrated = Boolean(src.singleSlotMigrated);
  if (isLegacyV1) {
    darkSlot = cloneDefaultSlot('dark');
    lightSlot = cloneDefaultSlot('light');
    darkSlot.stage = pickAllowedStr(hasOwn(src, 'stage') ? src.stage : '', ALLOWED_STAGES, darkSlot.stage);
    darkSlot.fit = legacyFit;
    if (legacyMediaPath) {
      darkSlot.source = { kind: 'local', builtinId: DEFAULT_DARK_BUILTIN_ID, path: legacyMediaPath, steamId: '' };
      darkSlot.exposure = legacyOpacity;
      darkSlot.blurPx = legacyBlurPx;
    } else {
      if (hasOwn(src, 'blurPx')) darkSlot.blurPx = legacyBlurPx;
      if (hasOwn(src, 'opacity')) darkSlot.exposure = legacyOpacity;
    }
    singleSlotMigrated = true;
  } else {
    const rawSlots = isPlainObject(src.slots) ? src.slots : {};
    darkSlot = sanitizeSlotConfig(rawSlots.dark, 'dark');
    lightSlot = sanitizeSlotConfig(rawSlots.light, 'light');
    // 单槽迁移兼容：仅在尚未标记迁移时执行一次，防止用户切回默认壁纸后再次回弹
    const rawDarkMissing = !isPlainObject(rawSlots.dark) || !isPlainObject(rawSlots.dark.source);
    const darkIsDefault = darkSlot.source.kind === 'builtin' && darkSlot.source.builtinId === DEFAULT_DARK_BUILTIN_ID && !darkSlot.mediaType && (rawDarkMissing || !hasOwn(rawSlots.dark.source, 'kind') || strLow(rawSlots.dark.source.kind) === 'builtin');
    const lightHasCustom = isPlainObject(rawSlots.light) && (lightSlot.source.kind !== 'builtin' || (lightSlot.source.builtinId && lightSlot.source.builtinId !== DEFAULT_LIGHT_BUILTIN_ID && lightSlot.source.builtinId !== DEFAULT_DARK_BUILTIN_ID));
    if (!singleSlotMigrated && darkIsDefault && lightHasCustom) {
      darkSlot = sanitizeSlotConfig(lightSlot, 'dark');
      lightSlot = cloneDefaultSlot('light');
    }
    singleSlotMigrated = true;
  }

  const rawSteam = isPlainObject(src.steam) ? src.steam : {};
  const rawAuthRoot = typeof rawSteam.authorizedRoot === 'string' && !CONTROL_CHAR_RE.test(rawSteam.authorizedRoot)
    ? rawSteam.authorizedRoot.trim().slice(0, 4096) : '';
  const steamFilter = typeof rawSteam.filter === 'string' && ALLOWED_STEAM_FILTERS.has(rawSteam.filter.trim())
    ? rawSteam.filter.trim() : 'all';
  const rawLib = isPlainObject(src.library) ? src.library : {};
  const rawHotkey = typeof src.peekHotkey === 'string' ? src.peekHotkey.trim() : '';

  const darkPath = darkSlot.source.kind !== 'builtin' && darkSlot.source.path ? darkSlot.source.path : '';
  const primarySlotPath = darkPath;
  let mirroredMediaPath = '';
  if (isLegacyV1) {
    mirroredMediaPath = primarySlotPath || legacyMediaPath;
  } else if (hasOwn(src, 'mediaPath') || hasOwn(src, 'path')) {
    const rawMirror = typeof src.mediaPath === 'string' ? src.mediaPath.trim() : (typeof src.path === 'string' ? src.path.trim() : '');
    if (!rawMirror) mirroredMediaPath = '';
    else if (rawMirror === darkPath) mirroredMediaPath = rawMirror;
    else mirroredMediaPath = primarySlotPath;
  } else {
    mirroredMediaPath = primarySlotPath;
  }
  const inferredType = inferMediaTypeFromPath(mirroredMediaPath);
  const mirroredIsScene = Boolean(mirroredMediaPath && darkSlot.source.kind === 'steam' && darkSlot.source.mediaType === 'scene' && mirroredMediaPath === darkPath);
  const mirroredMediaType = mirroredMediaPath
    ? (mirroredIsScene ? 'scene' : (inferredType || (ALLOWED_SLOT_MEDIA_TYPES.has(src.mediaType) ? src.mediaType : '')))
    : '';

  return {
    version: 1,
    schemaVersion: WALLPAPER_SCHEMA_VERSION,
    singleSlotMigrated,
    enabled: Boolean(src.enabled),
    preWallpaperTheme: normalizePreWallpaperTheme(src.preWallpaperTheme),
    preWallpaperHostMode: normalizePreWallpaperHostMode(src.preWallpaperHostMode),
    syncLightDarkSlot: Boolean(src.syncLightDarkSlot),
    adaptiveTint: src.adaptiveTint === undefined ? true : Boolean(src.adaptiveTint),
    pauseOnBlur: src.pauseOnBlur === undefined ? true : Boolean(src.pauseOnBlur),
    peekHotkey: PEEK_HOTKEY_RE.test(rawHotkey) ? rawHotkey : 'Alt+Shift+P',
    mediaPath: mirroredMediaPath,
    path: mirroredMediaPath,
    mediaType: mirroredMediaType,
    fit: darkSlot.fit || legacyFit,
    opacity: clampNumber(hasOwn(src, 'opacity') ? src.opacity : darkSlot.exposure, 0.05, 0.95, DEFAULT_WALLPAPER_CONFIG.opacity, 2),
    blurPx: clampNumber(hasOwn(src, 'blurPx') ? src.blurPx : darkSlot.blurPx, 0, 24, DEFAULT_WALLPAPER_CONFIG.blurPx, 0),
    dimOverlay: clampNumber(hasOwn(src, 'dimOverlay') ? src.dimOverlay : legacyDimOverlay, 0, 0.85, DEFAULT_WALLPAPER_CONFIG.dimOverlay, 2),
    convOverlay: normalizeConvOverlay(src.convOverlay, null),
    steam: { authorizedRoot: rawAuthRoot, filter: steamFilter },
    library: { recent: sanitizeRecentList(rawLib.recent), favorites: sanitizeFavoritesList(rawLib.favorites) },
    slots: { dark: darkSlot, light: lightSlot },
    mediaRecipes: sanitizeMediaRecipes(src.mediaRecipes),
    mediaPresets: sanitizeMediaPresets(src.mediaPresets),
  };
}

export function readConfigFileSync(configPath) {
  try {
    const resolved = path.resolve(configPath);
    if (isSymlinkPathSync(path.dirname(resolved)) || isSymlinkPathSync(resolved)) {
      return sanitizeStoredConfig(DEFAULT_WALLPAPER_CONFIG_V2);
    }
    const rawText = readSmallTextFileSingleFdSync(resolved, MAX_CONFIG_FILE_BYTES);
    if (!rawText) return sanitizeStoredConfig(DEFAULT_WALLPAPER_CONFIG_V2);
    return sanitizeStoredConfig(JSON.parse(rawText.replace(/^\uFEFF/, '')));
  } catch {
    return sanitizeStoredConfig(DEFAULT_WALLPAPER_CONFIG_V2);
  }
}

export function writeConfigFileAtomicSync(configPath, cfg, fsImpl = fs) {
  const resolved = path.resolve(configPath);
  if (isUncOrDevicePath(resolved)) throw new Error(`Refusing UNC or device wallpaper config path: ${resolved}`);
  if (hasRedlineSegment(resolved)) throw new Error(`Refusing protected user data directory for wallpaper config: ${resolved}`);
  const dir = path.dirname(resolved);
  const matchedRoot = collectAllowedConfigRoots().allRoots.find((root) => isWithinOrEqualDir(dir, root)) || '';
  const assertNoSymlink = () => {
    if (isSymlinkPathSync(dir) || isSymlinkPathSync(resolved) || hasSymlinkInChain(resolved, matchedRoot)) {
      throw new Error(`Refusing symbolic link wallpaper config path: ${resolved}`);
    }
  };
  assertNoSymlink();
  fsImpl.mkdirSync(dir, { recursive: true });
  assertNoSymlink();

  const content = JSON.stringify(sanitizeStoredConfig(cfg), null, 2) + '\n';
  if (Buffer.byteLength(content, 'utf8') > MAX_CONFIG_FILE_BYTES) throw new Error(`Wallpaper config exceeds ${MAX_CONFIG_FILE_BYTES} bytes limit`);
  const tmpPath = path.join(dir, `.obsidian-prism-wallpaper.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  let fd = null;
  try {
    fd = fsImpl.openSync(tmpPath, 'wx', 0o600);
    fsImpl.writeFileSync(fd, content, 'utf8');
    fsImpl.closeSync(fd);
    fd = null;
    try { fsImpl.chmodSync(tmpPath, 0o600); } catch {}
    let renamed = false, lastErr = null;
    const isWin = process.platform === 'win32';
    const isRetryErr = (e) => isWin && ['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes(e && e.code);
    for (let attempt = 0; attempt < 3; attempt++) {
      try { fsImpl.renameSync(tmpPath, resolved); renamed = true; break; }
      catch (err) { lastErr = err; if (!isRetryErr(err)) throw err; }
    }
    if (!renamed) {
      if (!isRetryErr(lastErr)) throw lastErr;
      assertNoSymlink();
      try {
        const dstStat = fsImpl.lstatSync(resolved);
        if (dstStat.isSymbolicLink()) throw new Error(`Refusing symbolic link wallpaper config path: ${resolved}`);
        if (typeof dstStat.nlink === 'number' && dstStat.nlink > 1) throw new Error(`Refusing hardlinked wallpaper config path (nlink=${dstStat.nlink}): ${resolved}`);
      } catch (statErr) { if (!statErr || statErr.code !== 'ENOENT') throw statErr; }
      fsImpl.copyFileSync(tmpPath, resolved);
      try { fsImpl.unlinkSync(tmpPath); } catch {}
    }
    try { fsImpl.chmodSync(resolved, 0o600); } catch {}
  } catch (err) {
    if (fd !== null) { try { fsImpl.closeSync(fd); } catch {} }
    try { fsImpl.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

export function recordRecentMedia(targetCfg, checked) {
  if (!checked || !checked.ok || !checked.realPath) return null;
  const id = makeRecentId(checked.realPath);
  const entry = {
    id, path: checked.realPath, kind: checked.mediaType,
    name: path.basename(checked.realPath).slice(0, 120), addedAt: Date.now(),
  };
  const cmpNew = normalizeCmpPath(checked.realPath);
  const filtered = (targetCfg.library?.recent || []).filter((r) => r.id !== id && normalizeCmpPath(r.path) !== cmpNew);
  targetCfg.library = { recent: [entry, ...filtered].slice(0, MAX_RECENT_ITEMS), favorites: [...(targetCfg.library?.favorites || [])] };
  return entry;
}

export function applySlotPatchObject(baseSlot, patchObj, slotKey) {
  if (!isPlainObject(patchObj)) return baseSlot;
  const merged = { ...baseSlot, source: { ...baseSlot.source }, advanced: { ...baseSlot.advanced } };
  if (hasOwn(patchObj, 'stage')) merged.stage = pickAllowedStr(patchObj.stage, ALLOWED_STAGES, merged.stage);
  if (hasOwn(patchObj, 'directorMood') || hasOwn(patchObj, 'mood')) {
    merged.directorMood = pickAllowedStr(hasOwn(patchObj, 'directorMood') ? patchObj.directorMood : patchObj.mood, ALLOWED_DIRECTOR_MOODS, merged.directorMood);
  }
  if (hasOwn(patchObj, 'fit')) merged.fit = patchObj.fit === 'contain' ? 'contain' : 'cover';
  if (hasOwn(patchObj, 'vibe') && typeof patchObj.vibe === 'string' && ALLOWED_VIBES.has(patchObj.vibe.trim())) {
    merged.vibe = patchObj.vibe.trim();
  }
  if (hasOwn(patchObj, 'preset') && typeof patchObj.preset === 'string' && ALLOWED_PRESETS.has(patchObj.preset.trim())) {
    const nextPreset = patchObj.preset.trim();
    merged.preset = nextPreset;
    if (hasOwn(PRESET_PROFILES, nextPreset)) {
      const prof = PRESET_PROFILES[nextPreset][slotKey];
      if (!hasOwn(patchObj, 'exposure')) merged.exposure = prof.exposure;
      if (!hasOwn(patchObj, 'blurPx')) merged.blurPx = prof.blurPx;
      if (!isPlainObject(patchObj.advanced) || !hasOwn(patchObj.advanced, 'zonalReadingMask')) merged.advanced.zonalReadingMask = prof.zonalReadingMask;
      if (!isPlainObject(patchObj.advanced) || !hasOwn(patchObj.advanced, 'zonalSidebarTrans')) merged.advanced.zonalSidebarTrans = prof.zonalSidebarTrans;
    }
  }
  if (hasOwn(patchObj, 'exposure')) merged.exposure = clF(patchObj, 'exposure', 0.05, 0.95, merged.exposure, 2);
  if (hasOwn(patchObj, 'blurPx')) merged.blurPx = clF(patchObj, 'blurPx', 0, 24, merged.blurPx, 0);
  if (hasOwn(patchObj, 'scale')) merged.scale = clF(patchObj, 'scale', 0.5, 2.5, merged.scale ?? 1, 2);
  if (hasOwn(patchObj, 'sat')) merged.sat = clF(patchObj, 'sat', 0, 2, merged.sat ?? 1, 2);
  if (hasOwn(patchObj, 'focalX')) merged.focalX = clF(patchObj, 'focalX', 0, 1, merged.focalX ?? 0.5, 3);
  if (hasOwn(patchObj, 'focalY')) merged.focalY = clF(patchObj, 'focalY', 0, 1, merged.focalY ?? 0.42, 3);
  if (isPlainObject(patchObj.advanced)) {
    const adv = patchObj.advanced;
    if (hasOwn(adv, 'wcagLock')) merged.advanced.wcagLock = Boolean(adv.wcagLock);
    if (hasOwn(adv, 'mascotResonance')) merged.advanced.mascotResonance = Boolean(adv.mascotResonance);
    if (hasOwn(adv, 'focalMode')) merged.advanced.focalMode = pickAllowedStr(adv.focalMode, ALLOWED_FOCAL_MODES, merged.advanced.focalMode);
    if (hasOwn(adv, 'depthSandwich')) merged.advanced.depthSandwich = normalizeDepthSandwich(adv.depthSandwich, merged.advanced.depthSandwich);
    if (hasOwn(adv, 'filmGrain') && typeof adv.filmGrain === 'boolean') merged.advanced.filmGrain = adv.filmGrain;
    for (const [k, lo, hi, d] of ADV_NUM_SPECS) if (hasOwn(adv, k)) merged.advanced[k] = clF(adv, k, lo, hi, merged.advanced[k], d);
    for (const k of ADVANCED_CURATOR_BOOL_KEYS) if (hasOwn(adv, k) && typeof adv[k] === 'boolean') merged.advanced[k] = adv[k];
  }
  if (hasOwn(patchObj, 'bottomAura') && typeof patchObj.bottomAura === 'boolean') merged.advanced.bottomAura = patchObj.bottomAura;
  if (hasOwn(patchObj, 'mediaType')) {
    const mt = strLow(patchObj.mediaType);
    if (ALLOWED_SLOT_MEDIA_TYPES.has(mt)) merged.mediaType = mt;
    else if (!mt) delete merged.mediaType;
  }
  if (isPlainObject(patchObj.source)) {
    const s = patchObj.source, defB = slotKey === 'light' ? DEFAULT_LIGHT_BUILTIN_ID : DEFAULT_DARK_BUILTIN_ID;
    const nk = typeof s.kind === 'string' ? strLow(s.kind) : merged.source.kind;
    if (nk === 'builtin') {
      const bId = typeof s.builtinId === 'string' && ALLOWED_BUILTIN_IDS.has(s.builtinId.trim()) ? s.builtinId.trim() : merged.source.builtinId || defB;
      merged.source = { kind: 'builtin', builtinId: bId, path: '', steamId: '' };
      if (!hasOwn(patchObj, 'mediaType')) delete merged.mediaType;
    } else if (nk === 'local') {
      merged.source = { kind: 'local', builtinId: merged.source.builtinId || defB, path: typeof s.path === 'string' ? s.path.trim() : merged.source.path || '', steamId: '' };
      if (!hasOwn(patchObj, 'mediaType')) delete merged.mediaType;
    } else if (nk === 'steam') {
      const sid = typeof s.steamId === 'string' ? s.steamId.trim() : merged.source.steamId || '';
      const isSc = strLow(s.mediaType) === 'scene', scId = pickSceneId(s.sceneId, sid);
      merged.source = {
        kind: 'steam', builtinId: merged.source.builtinId || defB, path: typeof s.path === 'string' ? s.path.trim() : merged.source.path || '', steamId: sid,
        ...(isSc ? { mediaType: 'scene', ...(scId ? { sceneId: scId } : {}) } : {}),
        ...(!isSc && s.coverOnly ? { coverOnly: true } : {}),
      };
      if (isSc) { if (merged.mediaType !== 'live-scene') merged.mediaType = 'scene'; }
      else if (!hasOwn(patchObj, 'mediaType')) delete merged.mediaType;
    }
  }
  return sanitizeSlotConfig(merged, slotKey, merged);
}

export function applyTopAndSlotPatches(nextCfg, src, targetSlot) {
  if (hasOwn(src, 'enabled')) nextCfg.enabled = Boolean(src.enabled);
  if (hasOwn(src, 'preWallpaperTheme')) nextCfg.preWallpaperTheme = normalizePreWallpaperTheme(src.preWallpaperTheme);
  if (hasOwn(src, 'preWallpaperHostMode')) nextCfg.preWallpaperHostMode = normalizePreWallpaperHostMode(src.preWallpaperHostMode);
  if (hasOwn(src, 'enabled') && src.enabled === false && !nextCfg.preWallpaperTheme) nextCfg.preWallpaperTheme = 'auto';
  if (hasOwn(src, 'syncLightDarkSlot')) nextCfg.syncLightDarkSlot = Boolean(src.syncLightDarkSlot);
  if (hasOwn(src, 'adaptiveTint')) nextCfg.adaptiveTint = Boolean(src.adaptiveTint);
  if (hasOwn(src, 'pauseOnBlur')) nextCfg.pauseOnBlur = Boolean(src.pauseOnBlur);
  if (hasOwn(src, 'peekHotkey') && typeof src.peekHotkey === 'string' && PEEK_HOTKEY_RE.test(src.peekHotkey.trim())) {
    nextCfg.peekHotkey = src.peekHotkey.trim();
  }
  if (isPlainObject(src.steam) && hasOwn(src.steam, 'filter')) {
    const f = String(src.steam.filter || '').trim();
    if (ALLOWED_STEAM_FILTERS.has(f)) nextCfg.steam.filter = f;
  }
  if (isPlainObject(src.mediaPresets)) {
    nextCfg.mediaPresets = mergeMediaPresetsPatch(nextCfg.mediaPresets, src.mediaPresets);
  }
  mergeRecipesPatch(nextCfg, src);

  const hasSlotsPatch = isPlainObject(src.slots);
  const hasTopOpacity = !hasSlotsPatch && (hasOwn(src, 'opacity') || (!hasOwn(src, 'slot') && hasOwn(src, 'exposure')));
  const hasTopBlur = !hasSlotsPatch && hasOwn(src, 'blurPx');
  const hasTopFit = !hasSlotsPatch && hasOwn(src, 'fit');
  if (hasTopOpacity) {
    const rawOp = !hasOwn(src, 'slot') && hasOwn(src, 'exposure') ? src.exposure : src.opacity;
    nextCfg.opacity = clampNumber(rawOp, 0.05, 0.95, nextCfg.opacity, 2);
    nextCfg.slots[targetSlot].exposure = nextCfg.opacity;
  }
  if (hasTopBlur) {
    nextCfg.blurPx = clampNumber(src.blurPx, 0, 24, nextCfg.blurPx, 0);
    nextCfg.slots[targetSlot].blurPx = nextCfg.blurPx;
  }
  if (hasOwn(src, 'dimOverlay')) nextCfg.dimOverlay = clampNumber(src.dimOverlay, 0, 0.85, nextCfg.dimOverlay, 2);
  if (hasOwn(src, 'convOverlay')) nextCfg.convOverlay = normalizeConvOverlay(src.convOverlay, nextCfg.convOverlay);
  if (hasTopFit) {
    nextCfg.fit = src.fit === 'contain' ? 'contain' : 'cover';
    nextCfg.slots[targetSlot].fit = nextCfg.fit;
  }
  if (isPlainObject(src.slots)) {
    if (isPlainObject(src.slots.dark)) nextCfg.slots.dark = applySlotPatchObject(nextCfg.slots.dark, src.slots.dark, 'dark');
    if (isPlainObject(src.slots.light)) nextCfg.slots.light = applySlotPatchObject(nextCfg.slots.light, src.slots.light, 'light');
  }
  if (hasOwn(src, 'slot')) {
    nextCfg.slots[targetSlot] = applySlotPatchObject(nextCfg.slots[targetSlot], isPlainObject(src.patch) ? src.patch : src, targetSlot);
  } else if (!isPlainObject(src.slots)) {
    const sl = nextCfg.slots[targetSlot];
    if (hasOwn(src, 'stage')) sl.stage = pickAllowedStr(src.stage, ALLOWED_STAGES, sl.stage);
    if (hasOwn(src, 'directorMood') || hasOwn(src, 'mood')) sl.directorMood = pickAllowedStr(hasOwn(src, 'directorMood') ? src.directorMood : src.mood, ALLOWED_DIRECTOR_MOODS, sl.directorMood);
    if (hasOwn(src, 'bottomAura') && typeof src.bottomAura === 'boolean') sl.advanced.bottomAura = src.bottomAura;
    if (hasOwn(src, 'scale')) sl.scale = clampNumber(src.scale, 0.5, 2.5, sl.scale ?? 1, 2);
    if (hasOwn(src, 'sat')) sl.sat = clampNumber(src.sat, 0, 2, sl.sat ?? 1, 2);
    if (hasOwn(src, 'focalX')) sl.focalX = clampNumber(src.focalX, 0, 1, sl.focalX ?? 0.5, 3);
    if (hasOwn(src, 'focalY')) sl.focalY = clampNumber(src.focalY, 0, 1, sl.focalY ?? 0.42, 3);
  }
  return { hasTopOpacity, hasTopBlur, hasTopFit };
}
