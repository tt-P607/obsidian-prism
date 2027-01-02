// Deterministic zero-dependency assembler for the 6-file periodic-keyboard-3d DLC payload.
// Keeps source files modular under vendor/periodic-picker/{gl,picker,pbr-grain-assets.json}
// while emitting the exact legacy 6-file DLC wire format with 0 runtime overhead.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const PERIODIC_3D_ASSEMBLED_FILES = Object.freeze([
  'pbr-grain-assets.js',
  'keyboard-3d-gl.js',
  'periodic-picker.js',
]);

export const PERIODIC_3D_PASSTHROUGH_FILES = Object.freeze([
  'audio-fx.js',
  'oled-cyber-screen.js',
  'bento-ui.js',
]);

export const PERIODIC_3D_WIRE_FILES = Object.freeze([
  'pbr-grain-assets.js',
  'audio-fx.js',
  'oled-cyber-screen.js',
  'keyboard-3d-gl.js',
  'bento-ui.js',
  'periodic-picker.js',
]);

export const PERIODIC_PBR_DATA_REL = 'vendor/periodic-picker/pbr-grain-assets.json';

export const PERIODIC_GL_TOP_PARTS = Object.freeze([
  'vendor/periodic-picker/gl/01-assets-and-fallback.js',
  'vendor/periodic-picker/gl/02-layout-and-constants.js',
  'vendor/periodic-picker/gl/03-math-and-color.js',
  'vendor/periodic-picker/gl/04-mesh-builder-and-keycap.js',
  'vendor/periodic-picker/gl/05-mesh-chassis-main.js',
  'vendor/periodic-picker/gl/06-mesh-chassis-aux.js',
  'vendor/periodic-picker/gl/07-mesh-switch-and-controls.js',
  'vendor/periodic-picker/gl/08-mesh-widgets-and-flux.js',
  'vendor/periodic-picker/gl/09-legend-atlas.js',
  'vendor/periodic-picker/gl/10-oled-deck-canvas.js',
  'vendor/periodic-picker/gl/11-shaders-pbr-and-solid.js',
  'vendor/periodic-picker/gl/12-shaders-keycap.js',
  'vendor/periodic-picker/gl/13-shaders-screen.js',
]);

export const PERIODIC_GL_RENDERER_PARTS = Object.freeze([
  'vendor/periodic-picker/gl/14-renderer-state-and-bounds.js',
  'vendor/periodic-picker/gl/15-renderer-webgl-init.js',
  'vendor/periodic-picker/gl/16-renderer-colors-and-layout.js',
  'vendor/periodic-picker/gl/17-renderer-pointer-and-orbit.js',
  'vendor/periodic-picker/gl/18-renderer-transforms.js',
  'vendor/periodic-picker/gl/19-renderer-springs-orbit.js',
  'vendor/periodic-picker/gl/20-renderer-springs-keys.js',
  'vendor/periodic-picker/gl/21-renderer-gpu-sync.js',
  'vendor/periodic-picker/gl/22-renderer-draw-webgl2.js',
  'vendor/periodic-picker/gl/23-renderer-draw-2d-and-loop.js',
  'vendor/periodic-picker/gl/24-renderer-pick-and-project.js',
  'vendor/periodic-picker/gl/25-renderer-orbit-and-fx.js',
  'vendor/periodic-picker/gl/26-renderer-api-and-dispose.js',
]);

export const PERIODIC_PICKER_TOP_PARTS = Object.freeze([
  'vendor/periodic-picker/picker/top-preamble.js',
]);

export const PERIODIC_PICKER_MOUNT_PARTS = Object.freeze([
  'vendor/periodic-picker/picker/state-and-timers.js',
  'vendor/periodic-picker/picker/sleep-badges-and-hold.js',
  'vendor/periodic-picker/picker/orch-registry-and-session.js',
  'vendor/periodic-picker/picker/deck-payload.js',
  'vendor/periodic-picker/picker/layout-and-orbit.js',
  'vendor/periodic-picker/picker/selection-and-scene-sync.js',
  'vendor/periodic-picker/picker/actions-and-controls.js',
  'vendor/periodic-picker/picker/session-sync-and-pointer.js',
  'vendor/periodic-picker/picker/open-shell-builder.js',
  'vendor/periodic-picker/picker/open-stage-interactions.js',
  'vendor/periodic-picker/picker/lifecycle-open-close.js',
  'vendor/periodic-picker/picker/doc-handlers.js',
  'vendor/periodic-picker/picker/observer-and-api.js',
]);

const PBR_DATA_ANCHOR = 'var ASSET_DATA = (/* @periodic-assets:json */ null) || (root && root.__agPeriodicGrainData) || {};';
const GL_TOP_MARKER = '/* @periodic-gl:top */';
const GL_RENDERER_MARKER = '/* @periodic-gl:renderer */';
const PICKER_TOP_MARKER = '/* @periodic-picker:top */';
const PICKER_MOUNT_MARKER = '/* @periodic-picker:mount */';

function readRegularUtf8(rootDir, relPath) {
  const fullPath = path.join(rootDir, relPath);
  const stat = fs.lstatSync(fullPath);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`missing_periodic_3d_source:${relPath}`);
  }
  return fs.readFileSync(fullPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function isRegularFile(rootDir, relPath) {
  try {
    const stat = fs.lstatSync(path.join(rootDir, relPath));
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

function joinParts(rootDir, relPaths) {
  return relPaths.map((rel) => readRegularUtf8(rootDir, rel).trimEnd()).join('\n\n');
}

export function listPeriodic3dSourceRelPaths() {
  return [
    ...PERIODIC_3D_WIRE_FILES.map((name) => `vendor/periodic-picker/${name}`),
    PERIODIC_PBR_DATA_REL,
    ...PERIODIC_GL_TOP_PARTS,
    ...PERIODIC_GL_RENDERER_PARTS,
    ...PERIODIC_PICKER_TOP_PARTS,
    ...PERIODIC_PICKER_MOUNT_PARTS,
  ];
}

export function hasPeriodic3dSources(rootDir = DEFAULT_ROOT) {
  const resolved = path.resolve(rootDir);
  for (const name of PERIODIC_3D_WIRE_FILES) {
    if (!isRegularFile(resolved, `vendor/periodic-picker/${name}`)) return false;
  }
  const pbrShell = readRegularUtf8(resolved, 'vendor/periodic-picker/pbr-grain-assets.js');
  if (pbrShell.includes(PBR_DATA_ANCHOR) && !isRegularFile(resolved, PERIODIC_PBR_DATA_REL)) return false;
  const glShell = readRegularUtf8(resolved, 'vendor/periodic-picker/keyboard-3d-gl.js');
  if (glShell.includes(GL_TOP_MARKER) || glShell.includes(GL_RENDERER_MARKER)) {
    for (const rel of [...PERIODIC_GL_TOP_PARTS, ...PERIODIC_GL_RENDERER_PARTS]) {
      if (!isRegularFile(resolved, rel)) return false;
    }
  }
  const pickerShell = readRegularUtf8(resolved, 'vendor/periodic-picker/periodic-picker.js');
  if (pickerShell.includes(PICKER_TOP_MARKER) || pickerShell.includes(PICKER_MOUNT_MARKER)) {
    for (const rel of [...PERIODIC_PICKER_TOP_PARTS, ...PERIODIC_PICKER_MOUNT_PARTS]) {
      if (!isRegularFile(resolved, rel)) return false;
    }
  }
  return true;
}

export function assemblePeriodic3dFile(fileName, rootDir = DEFAULT_ROOT) {
  const resolved = path.resolve(rootDir);
  const relShell = `vendor/periodic-picker/${fileName}`;
  const shell = readRegularUtf8(resolved, relShell);

  if (fileName === 'pbr-grain-assets.js') {
    if (!shell.includes(PBR_DATA_ANCHOR)) return shell;
    const rawJson = readRegularUtf8(resolved, PERIODIC_PBR_DATA_REL).trim();
    JSON.parse(rawJson);
    return shell.replace(PBR_DATA_ANCHOR, () => `var ASSET_DATA = ${rawJson};`);
  }

  if (fileName === 'keyboard-3d-gl.js') {
    if (!shell.includes(GL_TOP_MARKER) && !shell.includes(GL_RENDERER_MARKER)) return shell;
    if (!shell.includes(GL_TOP_MARKER) || !shell.includes(GL_RENDERER_MARKER)) {
      throw new Error('invalid_periodic_gl_shell_markers');
    }
    return shell
      .replace(GL_TOP_MARKER, () => joinParts(resolved, PERIODIC_GL_TOP_PARTS))
      .replace(GL_RENDERER_MARKER, () => joinParts(resolved, PERIODIC_GL_RENDERER_PARTS));
  }

  if (fileName === 'periodic-picker.js') {
    if (!shell.includes(PICKER_TOP_MARKER) && !shell.includes(PICKER_MOUNT_MARKER)) return shell;
    if (!shell.includes(PICKER_TOP_MARKER) || !shell.includes(PICKER_MOUNT_MARKER)) {
      throw new Error('invalid_periodic_picker_shell_markers');
    }
    return shell
      .replace(PICKER_TOP_MARKER, () => joinParts(resolved, PERIODIC_PICKER_TOP_PARTS))
      .replace(PICKER_MOUNT_MARKER, () => joinParts(resolved, PERIODIC_PICKER_MOUNT_PARTS));
  }

  return shell;
}

export function assemblePeriodic3dSources(rootDir = DEFAULT_ROOT, fileNames = PERIODIC_3D_WIRE_FILES) {
  const resolved = path.resolve(rootDir);
  const files = new Map();
  for (const name of fileNames) {
    const assembled = assemblePeriodic3dFile(name, resolved);
    files.set(name, Buffer.from(assembled, 'utf8'));
  }
  return files;
}
