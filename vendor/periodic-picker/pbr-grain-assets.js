(function (root, factory) {
  var exported = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root && typeof root === 'object') {
    root.__agPrismGrainAssets = exported;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.__agPrismGrainAssets = exported;
  }
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var TILE_SIZE = 128;
  var ENV_W = 64;
  var ENV_H = 32;
  var METAL_ENV_WIDTH = ENV_W;
  var METAL_ENV_HEIGHT = ENV_H;
  var EMBLEM_VIEWBOX = 2048;

  var ASSET_DATA = (/* @periodic-assets:json */ null) || (root && root.__agPeriodicGrainData) || {};
  var PBT_GRAIN_B64 = ASSET_DATA.pbtGrainB64 || '';
  var ALU_GRAIN_B64 = ASSET_DATA.aluGrainB64 || '';
  var METAL_ENV_RGB_B64 = ASSET_DATA.metalEnvRgbB64 || '';
  var EMBLEM_PATHS = ASSET_DATA.emblemPaths || [];
  var OLED_WALLPAPERS = ASSET_DATA.oledWallpapers || {};
  var OLED_WALLPAPERS_LIGHT = ASSET_DATA.oledWallpapersLight || {};
  var NOVELTY_ICONS = ASSET_DATA.noveltyIcons || {};
  var DESKMAT_TOPO = ASSET_DATA.deskmatTopo || { viewBox: EMBLEM_VIEWBOX, paths: [] };

  function decodeB64ToUint8(b64, expectedLen) {
    if (typeof atob === 'function') {
      var bin = atob(b64);
      var n = bin.length;
      var arr = new Uint8Array(n);
      for (var i = 0; i < n; i += 1) arr[i] = bin.charCodeAt(i);
      return arr;
    }
    if (typeof Buffer === 'function') {
      var buf = Buffer.from(b64, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    return new Uint8Array(expectedLen || 0);
  }

  var _cached = null;
  function hasDecodedGrainTextures() {
    return Boolean(_cached);
  }
  function evictGrainTextures() {
    _cached = null;
  }
  function getGrainTextures() {
    if (_cached) return _cached;
    var texPixels = TILE_SIZE * TILE_SIZE;
    var pbt = decodeB64ToUint8(PBT_GRAIN_B64, texPixels);
    var alu = decodeB64ToUint8(ALU_GRAIN_B64, texPixels);
    var combinedRG = new Uint8Array(texPixels * 2);
    for (var i = 0; i < texPixels; i += 1) {
      combinedRG[i * 2] = pbt[i];
      combinedRG[i * 2 + 1] = alu[i];
    }
    var metalEnvRGB = decodeB64ToUint8(METAL_ENV_RGB_B64, ENV_W * ENV_H * 3);
    _cached = {
      size: TILE_SIZE,
      pbtHeight: pbt,
      aluHeight: alu,
      combinedRG: combinedRG,
      envW: ENV_W,
      envH: ENV_H,
      metalEnvRGB: metalEnvRGB,
      emblemViewBox: EMBLEM_VIEWBOX,
      emblemPaths: EMBLEM_PATHS,
    };
    return _cached;
  }

  return {
    TILE_SIZE: TILE_SIZE,
    ENV_W: ENV_W,
    ENV_H: ENV_H,
    METAL_ENV_WIDTH: METAL_ENV_WIDTH,
    METAL_ENV_HEIGHT: METAL_ENV_HEIGHT,
    EMBLEM_VIEWBOX: EMBLEM_VIEWBOX,
    EMBLEM_PATHS: EMBLEM_PATHS,
    OLED_WALLPAPERS: OLED_WALLPAPERS,
    OLED_WALLPAPERS_LIGHT: OLED_WALLPAPERS_LIGHT,
    NOVELTY_ICONS: NOVELTY_ICONS,
    DESKMAT_TOPO: DESKMAT_TOPO,
    getGrainTextures: getGrainTextures,
    hasDecodedGrainTextures: hasDecodedGrainTextures,
    evictGrainTextures: evictGrainTextures,
  };
});
