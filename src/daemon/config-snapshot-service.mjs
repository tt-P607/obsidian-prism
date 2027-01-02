// Obsidian Prism 配置快照服务（<baseDir>/backups/snapshots/，最多滚存 5 份，单份 < 20 KB，强制脱敏且绝不读写 llm-profiles.json）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertNotSymlinkSync,
  hasSymlinkSegment,
  isPathWithinRoot,
  writeFileAtomicSync,
} from './fs-atomic.mjs';

export const SNAPSHOT_MAX_COUNT = 5;
export const SNAPSHOT_MAX_BYTES = 20 * 1024;
export const MODULE_MEMORY_FILENAME = 'module-memory.json';
const SNAPSHOT_FILE_RE = /^snap-[A-Za-z0-9_-]{4,96}\.json$/;
const SNAPSHOT_ID_RE = /^[A-Za-z0-9_-]{4,96}$/;
const SENSITIVE_KEY_RE = /(?:key|token|secret|password|auth)/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

let _snapshotSeq = 0;

function resolveBaseDir(baseDir) {
  if (typeof baseDir !== 'string' || !baseDir.trim()) {
    throw new Error('baseDir must be a non-empty string');
  }
  const resolved = path.resolve(baseDir.trim());
  assertNotSymlinkSync(resolved, 'base directory');
  return resolved;
}

function getSnapshotsDir(baseDir) {
  const root = resolveBaseDir(baseDir);
  return {
    root,
    backupsDir: path.join(root, 'backups'),
    snapshotsDir: path.join(root, 'backups', 'snapshots'),
  };
}

function ensureSnapshotsDirSync(baseDir) {
  const { root, backupsDir, snapshotsDir } = getSnapshotsDir(baseDir);
  assertNotSymlinkSync(backupsDir, 'backups directory');
  assertNotSymlinkSync(snapshotsDir, 'snapshots directory');
  if (!fs.existsSync(snapshotsDir)) {
    fs.mkdirSync(snapshotsDir, { recursive: true, mode: 0o700 });
  }
  assertNotSymlinkSync(backupsDir, 'backups directory');
  const snapStat = assertNotSymlinkSync(snapshotsDir, 'snapshots directory');
  if (!snapStat || !snapStat.isDirectory()) {
    throw new Error(`Snapshots path is not a directory: ${snapshotsDir}`);
  }
  if (hasSymlinkSegment(root, snapshotsDir)) {
    throw new Error(`Refusing symbolic link segment in snapshots path: ${snapshotsDir}`);
  }
  return { root, backupsDir, snapshotsDir };
}

/** 递归过滤敏感键与原型污染键，生成纯 JSON 可序列化快照数据。 */
export function sanitizeSnapshotData(value, depth = 0) {
  if (depth > 16 || value === null || value === undefined) return null;
  const t = typeof value;
  if (t === 'string' || t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value) ? value : null;
  if (t !== 'object') return null;
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeSnapshotData(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(k) || SENSITIVE_KEY_RE.test(k)) continue;
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    out[k] = sanitizeSnapshotData(v, depth + 1);
  }
  return out;
}

function readMainConfigFallbackSync(root) {
  const cfgPath = path.join(root, 'config.json');
  const st = assertNotSymlinkSync(cfgPath, 'config.json');
  if (!st || !st.isFile()) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function sanitizeReason(reason) {
  const s = typeof reason === 'string' ? reason : 'manual';
  const clean = s.replace(/[\0\r\n\t]+/g, ' ').trim().slice(0, 80);
  return clean || 'manual';
}

function resolveSnapshotFilePath(baseDir, id) {
  if (typeof id !== 'string' || !SNAPSHOT_ID_RE.test(id)) {
    throw new Error(`Invalid snapshot id: ${String(id)}`);
  }
  const { root, snapshotsDir } = getSnapshotsDir(baseDir);
  if (hasSymlinkSegment(root, snapshotsDir)) {
    throw new Error(`Refusing symbolic link segment in snapshots path: ${snapshotsDir}`);
  }
  const fileName = id.startsWith('snap-') ? `${id}.json` : `snap-${id}.json`;
  const candidate = path.join(snapshotsDir, fileName);
  const directCandidate = path.join(snapshotsDir, `${id}.json`);
  const chosen = fs.existsSync(directCandidate) ? directCandidate : candidate;
  if (!isPathWithinRoot(snapshotsDir, chosen)) {
    throw new Error(`Snapshot path escapes snapshots directory: ${id}`);
  }
  assertNotSymlinkSync(chosen, 'snapshot file');
  return chosen;
}

function readSnapshotRecords(snapshotsDir) {
  if (!fs.existsSync(snapshotsDir)) return [];
  assertNotSymlinkSync(snapshotsDir, 'snapshots directory');
  const entries = fs.readdirSync(snapshotsDir, { withFileTypes: true });
  const records = [];
  for (const ent of entries) {
    if (ent.name === MODULE_MEMORY_FILENAME || !SNAPSHOT_FILE_RE.test(ent.name)) continue;
    if (ent.isSymbolicLink() || !ent.isFile()) continue;
    const filePath = path.join(snapshotsDir, ent.name);
    try {
      assertNotSymlinkSync(filePath, 'snapshot file');
      const rawText = fs.readFileSync(filePath, 'utf8');
      const bytes = Buffer.byteLength(rawText, 'utf8');
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      if (typeof parsed.id !== 'string' || !SNAPSHOT_ID_RE.test(parsed.id)) continue;
      records.push({
        id: parsed.id,
        reason: typeof parsed.reason === 'string' ? parsed.reason : 'manual',
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
        timestampMs: Number(parsed.timestampMs) || 0,
        seq: Number(parsed.seq) || 0,
        bytes,
        path: filePath,
        config: sanitizeSnapshotData(parsed.config && typeof parsed.config === 'object' ? parsed.config : {}),
      });
    } catch {
      // 忽略损坏文件
    }
  }
  records.sort((a, b) => (b.timestampMs - a.timestampMs) || (b.seq - a.seq) || b.id.localeCompare(a.id));
  return records;
}

/** 创建并落盘配置快照，自动脱敏并按时间/序号滚存保留最新 5 份。 */
export function createSnapshot(baseDir, reason = 'manual', cfg = null) {
  const { root, snapshotsDir } = ensureSnapshotsDirSync(baseDir);
  const rawCfg = cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : readMainConfigFallbackSync(root);
  const sanitizedCfg = sanitizeSnapshotData(rawCfg);
  const timestampMs = Date.now();
  _snapshotSeq = (_snapshotSeq + 1) % 1000000;
  const seq = _snapshotSeq;
  const id = `snap-${timestampMs}-${String(seq).padStart(4, '0')}-${crypto.randomBytes(2).toString('hex')}`;
  const safeReason = sanitizeReason(reason);
  const payload = {
    version: 1,
    id,
    seq,
    timestampMs,
    createdAt: new Date(timestampMs).toISOString(),
    reason: safeReason,
    config: sanitizedCfg,
  };
  const jsonText = JSON.stringify(payload, null, 2) + '\n';
  const bytes = Buffer.byteLength(jsonText, 'utf8');
  if (bytes >= SNAPSHOT_MAX_BYTES) {
    throw new Error(`Snapshot exceeds ${SNAPSHOT_MAX_BYTES} B limit (${bytes} B)`);
  }

  const targetPath = path.join(snapshotsDir, `${id}.json`);
  writeFileAtomicSync(targetPath, jsonText, { mode: 0o600 });

  const all = readSnapshotRecords(snapshotsDir);
  if (all.length > SNAPSHOT_MAX_COUNT) {
    for (const stale of all.slice(SNAPSHOT_MAX_COUNT)) {
      if (!isPathWithinRoot(snapshotsDir, stale.path)) continue;
      assertNotSymlinkSync(stale.path, 'stale snapshot');
      try { fs.unlinkSync(stale.path); } catch {}
    }
  }

  return {
    ok: true,
    id,
    reason: safeReason,
    createdAt: payload.createdAt,
    timestampMs,
    bytes,
    path: targetPath,
    config: sanitizedCfg,
  };
}

/** 按最新优先顺序列出当前保留的快照列表。 */
export function listSnapshots(baseDir) {
  const { root, snapshotsDir } = getSnapshotsDir(baseDir);
  if (!fs.existsSync(snapshotsDir)) return [];
  if (hasSymlinkSegment(root, snapshotsDir)) {
    throw new Error(`Refusing symbolic link segment in snapshots path: ${snapshotsDir}`);
  }
  return readSnapshotRecords(snapshotsDir).map(({ seq: _seqIgnored, ...meta }) => meta);
}

function readSingleSnapshot(baseDir, id) {
  const filePath = resolveSnapshotFilePath(baseDir, id);
  const st = assertNotSymlinkSync(filePath, 'snapshot file');
  if (!st || !st.isFile()) {
    throw new Error(`Snapshot not found: ${id}`);
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || !parsed.config || typeof parsed.config !== 'object') {
    throw new Error(`Invalid snapshot payload: ${id}`);
  }
  return {
    id: parsed.id || id,
    reason: typeof parsed.reason === 'string' ? parsed.reason : 'manual',
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
    timestampMs: Number(parsed.timestampMs) || 0,
    config: sanitizeSnapshotData(parsed.config),
    path: filePath,
  };
}

/** 对比指定快照与当前配置（自动脱敏）的差异。 */
export function diffSnapshot(baseDir, id, currentCfg = null) {
  const root = resolveBaseDir(baseDir);
  const snap = readSingleSnapshot(root, id);
  const rawCur = currentCfg && typeof currentCfg === 'object' && !Array.isArray(currentCfg)
    ? currentCfg
    : readMainConfigFallbackSync(root);
  const cur = sanitizeSnapshotData(rawCur);
  const prev = snap.config;

  const allKeys = Array.from(new Set([...Object.keys(prev), ...Object.keys(cur)])).sort();
  const changed = [];
  const added = [];
  const removed = [];
  const changes = {};
  let unchangedCount = 0;

  for (const key of allKeys) {
    const inPrev = Object.prototype.hasOwnProperty.call(prev, key);
    const inCur = Object.prototype.hasOwnProperty.call(cur, key);
    if (inPrev && !inCur) {
      removed.push({ key, value: prev[key] });
      changes[key] = { before: prev[key], after: undefined };
    } else if (!inPrev && inCur) {
      added.push({ key, value: cur[key] });
      changes[key] = { before: undefined, after: cur[key] };
    } else if (JSON.stringify(prev[key]) !== JSON.stringify(cur[key])) {
      changed.push({ key, before: prev[key], after: cur[key] });
      changes[key] = { before: prev[key], after: cur[key] };
    } else {
      unchangedCount += 1;
    }
  }

  return {
    id: snap.id,
    reason: snap.reason,
    createdAt: snap.createdAt,
    changed,
    added,
    removed,
    changes,
    unchangedCount,
    hasChanges: changed.length > 0 || added.length > 0 || removed.length > 0,
  };
}

/** 原子恢复指定快照到 <baseDir>/config.json。 */
export function restoreSnapshot(baseDir, id, { mergeBeforeReset } = {}) {
  const root = resolveBaseDir(baseDir);
  const snap = readSingleSnapshot(root, id);
  const cleaned = sanitizeSnapshotData(snap.config);
  const restored = snap.reason === 'before-reset' && typeof mergeBeforeReset === 'function'
    ? mergeBeforeReset(cleaned)
    : cleaned;
  const cfgPath = path.join(root, 'config.json');
  assertNotSymlinkSync(cfgPath, 'config.json');
  writeFileAtomicSync(cfgPath, JSON.stringify(restored, null, 2) + '\n', { mode: 0o600 });
  return {
    ok: true,
    id: snap.id,
    config: restored,
    path: cfgPath,
  };
}
