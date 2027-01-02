// Shared test helper for reading/loading modularized vendor/periodic-picker/ 3D sources.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  PERIODIC_3D_ASSEMBLED_FILES,
  PERIODIC_GL_RENDERER_PARTS,
  PERIODIC_GL_TOP_PARTS,
  PERIODIC_PBR_DATA_REL,
  PERIODIC_PICKER_MOUNT_PARTS,
  PERIODIC_PICKER_TOP_PARTS,
  assemblePeriodic3dFile,
  assemblePeriodic3dSources,
  listPeriodic3dSourceRelPaths,
} from '../../scripts/lib/assemble-periodic-3d.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASSEMBLED_SET = new Set(PERIODIC_3D_ASSEMBLED_FILES);

export {
  PERIODIC_3D_ASSEMBLED_FILES,
  PERIODIC_GL_RENDERER_PARTS,
  PERIODIC_GL_TOP_PARTS,
  PERIODIC_PBR_DATA_REL,
  PERIODIC_PICKER_MOUNT_PARTS,
  PERIODIC_PICKER_TOP_PARTS,
  assemblePeriodic3dFile,
  assemblePeriodic3dSources,
  listPeriodic3dSourceRelPaths,
};

export function readPeriodicSource(fileName, rootDir = DEFAULT_ROOT) {
  const baseName = path.basename(String(fileName || ''));
  if (ASSEMBLED_SET.has(baseName)) {
    return assemblePeriodic3dFile(baseName, rootDir);
  }
  return fs.readFileSync(path.join(rootDir, 'vendor', 'periodic-picker', baseName), 'utf8');
}

export function loadPeriodicModule(fileName, rootDir = DEFAULT_ROOT) {
  const baseName = path.basename(String(fileName || ''));
  const code = readPeriodicSource(baseName, rootDir);
  const fullPath = path.join(rootDir, 'vendor', 'periodic-picker', baseName);
  const nativeReq = createRequire(fullPath);
  const scopedReq = (spec) => {
    if (typeof spec === 'string' && spec.startsWith('./')) {
      const sibling = path.basename(spec);
      if (ASSEMBLED_SET.has(sibling)) return loadPeriodicModule(sibling, rootDir);
    }
    return nativeReq(spec);
  };
  const mod = { exports: {} };
  const loader = vm.runInThisContext(`(function (module, exports, require) {\n${code}\n})`, {
    filename: fullPath,
  });
  loader(mod, mod.exports, scopedReq);
  return mod.exports;
}
