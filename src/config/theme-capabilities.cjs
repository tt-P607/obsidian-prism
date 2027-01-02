// Declarative external theme capability resolver (zero runtime deps, 100% backward compatible).
// Unknown or legacy theme manifests (including signed Borealis packs without extended capability flags)
// automatically default classic-only visual capabilities to false and pass-through capabilities to true,
// requiring zero theme re-signing.
'use strict';

const CLASSIC_THEME_ID = 'classic';

const CAPABILITY_NAMES = Object.freeze([
  'supportsWallpaper',
  'supportsMascot',
  'homeStudio',
  'homeEffects',
  'convEffects',
  'composerVisual',
  'sidebarVisual',
  'visualAccents',
  'effortCrystal',
  'motionAndPerf',
  'themeOverride',
  'themePrefs',
]);

const CLASSIC_CAPABILITIES = Object.freeze({
  supportsWallpaper: true,
  supportsMascot: true,
  homeStudio: true,
  homeEffects: true,
  convEffects: true,
  composerVisual: true,
  sidebarVisual: true,
  visualAccents: true,
  effortCrystal: true,
  motionAndPerf: true,
  themeOverride: true,
  themePrefs: true,
});

// Capabilities whose runtime/channels currently support explicit manifest opt-in under external themes.
// Classic-only visual chrome capabilities remain locked to false under external themes until their
// corresponding channels & Ch1 CSS implement manifest-driven opt-in (eliminating UI/channel split-brain).
const MANIFEST_OPT_IN_CAPABILITIES = Object.freeze(new Set(['supportsWallpaper', 'supportsMascot']));

// External themes default to owning classic visual chrome unless explicitly opted in via manifest.capabilities.
const EXTERNAL_DEFAULT_CAPABILITIES = Object.freeze({
  supportsWallpaper: false,
  supportsMascot: false,
  homeStudio: false,
  homeEffects: false,
  convEffects: false,
  composerVisual: false,
  sidebarVisual: false,
  visualAccents: false,
  effortCrystal: false,
  motionAndPerf: true,
  themeOverride: true,
  themePrefs: true,
});

function normalizeThemeIdValue(raw) {
  const normalized = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return normalized || CLASSIC_THEME_ID;
}

function isExternalThemeId(themeId) {
  return normalizeThemeIdValue(themeId) !== CLASSIC_THEME_ID;
}

/**
 * Resolve normalized capabilities for a theme ID + optional manifest.
 * Legacy manifests that only declare `supportsWallpaper` / `supportsMascot` (or nothing at all)
 * inherit safe external defaults without requiring any manifest changes or re-signing.
 */
function resolveThemeCapabilities(themeId, manifest = null) {
  const tid = normalizeThemeIdValue(themeId);
  if (tid === CLASSIC_THEME_ID) {
    return CLASSIC_CAPABILITIES;
  }
  // Match Dock's identity rule. A previous theme's late manifest cannot opt
  // the active theme into visual channels. Legacy unlabelled inputs still work.
  const manifestId = String(manifest?.themeId || manifest?.id || '').trim().toLowerCase();
  if (manifestId && manifestId !== tid) return EXTERNAL_DEFAULT_CAPABILITIES;
  const rawCaps =
    manifest && typeof manifest === 'object' && manifest.capabilities && typeof manifest.capabilities === 'object'
      ? manifest.capabilities
      : null;
  if (!rawCaps) {
    return EXTERNAL_DEFAULT_CAPABILITIES;
  }
  const resolved = {};
  for (const cap of CAPABILITY_NAMES) {
    const defVal = EXTERNAL_DEFAULT_CAPABILITIES[cap];
    if (typeof rawCaps[cap] === 'boolean') {
      if (defVal === false) {
        resolved[cap] = MANIFEST_OPT_IN_CAPABILITIES.has(cap) ? rawCaps[cap] : false;
      } else {
        resolved[cap] = rawCaps[cap];
      }
    } else {
      resolved[cap] = defVal;
    }
  }
  return Object.freeze(resolved);
}

function isCapabilitySupported(themeIdOrCaps, capability, manifest = null) {
  if (!capability) return true;
  const caps =
    themeIdOrCaps && typeof themeIdOrCaps === 'object'
      ? themeIdOrCaps
      : resolveThemeCapabilities(themeIdOrCaps, manifest);
  return caps[capability] !== false;
}

function resolveThemeDisplayName(themeId, manifest = null) {
  const tid = normalizeThemeIdValue(themeId);
  if (manifest && typeof manifest === 'object' && typeof manifest.name === 'string' && manifest.name.trim()) {
    return manifest.name.trim();
  }
  if (tid === CLASSIC_THEME_ID) return 'Classic';
  if (tid === 'borealis') return 'Borealis';
  return tid.charAt(0).toUpperCase() + tid.slice(1);
}

module.exports = {
  CLASSIC_THEME_ID,
  CAPABILITY_NAMES,
  MANIFEST_OPT_IN_CAPABILITIES,
  CLASSIC_CAPABILITIES,
  EXTERNAL_DEFAULT_CAPABILITIES,
  normalizeThemeIdValue,
  isExternalThemeId,
  resolveThemeCapabilities,
  isCapabilitySupported,
  resolveThemeDisplayName,
};
