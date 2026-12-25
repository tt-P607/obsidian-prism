// Cross-platform OS available memory probe (macOS vm_stat, Linux /proc/meminfo, safe fallback)

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';

const MIN_PAGE_SIZE = 512;
const MAX_PAGE_SIZE = 1048576;

function clampAvailableMb(mb, totalMb = null) {
  if (!Number.isFinite(mb) || mb < 0) return null;
  let clamped = mb;
  if (totalMb !== null && totalMb !== undefined) {
    const cap = Number(totalMb);
    if (Number.isFinite(cap) && cap >= 0 && clamped > cap) clamped = cap;
  }
  return Number(clamped.toFixed(1));
}

function defaultExecFileAsync(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout) => {
      if (err) { reject(err); return; }
      resolve(typeof stdout === 'string' ? stdout : Buffer.isBuffer(stdout) ? stdout.toString('utf8') : '');
    });
  });
}

export function parseDarwinVmStatAvailableMb(stdout, totalMb = null) {
  if (typeof stdout !== 'string' || !stdout.trim()) return null;
  const pageMatch = /page size of (\d+) bytes/i.exec(stdout);
  if (!pageMatch) return null;
  const pageSize = Number(pageMatch[1]);
  if (!Number.isFinite(pageSize) || pageSize < MIN_PAGE_SIZE || pageSize > MAX_PAGE_SIZE) return null;
  const parseMetric = (re) => {
    const match = re.exec(stdout);
    const val = match ? Number(match[1]) : NaN;
    return Number.isFinite(val) && val >= 0 ? val : null;
  };
  const free = parseMetric(/\bPages free:\s*(\d+)/i);
  const inactive = parseMetric(/\bPages inactive:\s*(\d+)/i);
  const speculative = parseMetric(/\bPages speculative:\s*(\d+)/i);
  const purgeable = parseMetric(/\bPages purgeable:\s*(\d+)/i);
  if (free === null && inactive === null) return null;
  const pages = (free || 0) + (inactive || 0) + (speculative || 0) + (purgeable || 0);
  return clampAvailableMb((pages * pageSize) / 1048576, totalMb);
}

export function parseDarwinMemoryPressureFreePct(stdout) {
  if (typeof stdout !== 'string' || !stdout.trim()) return null;
  const match = /System-wide memory free percentage:\s*(\d+(?:\.\d+)?)%/i.exec(stdout);
  if (!match) return null;
  const pct = Number(match[1]);
  return Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : null;
}

export function parseDarwinPressureLevel(stdout) {
  if (typeof stdout !== 'string' || !stdout.trim()) return null;
  const trimmed = stdout.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const level = Number(trimmed);
  return level === 1 || level === 2 || level === 4 ? level : null;
}

export function parseLinuxMeminfoAvailableMb(content, totalMb = null) {
  if (typeof content !== 'string' || !content.trim()) return null;
  const match = /^MemAvailable:\s*(\d+)\s*kB/im.exec(content);
  if (!match) return null;
  const kb = Number(match[1]);
  return Number.isFinite(kb) && kb >= 0 ? clampAvailableMb(kb / 1024, totalMb) : null;
}

export async function getAvailableOsMemoryMbAsync({
  platform = process.platform,
  execFileAsync = null,
  readFileAsync = null,
  freememFn = os.freemem,
  totalmemFn = os.totalmem,
  timeoutMs = 1500,
} = {}) {
  let totalMb = null;
  try {
    const rawTotal = typeof totalmemFn === 'function' ? totalmemFn() : os.totalmem();
    if (typeof rawTotal === 'number' && Number.isFinite(rawTotal) && rawTotal > 0) totalMb = rawTotal / 1048576;
  } catch {}
  const fallback = () => {
    try {
      const rawFree = typeof freememFn === 'function' ? freememFn() : os.freemem();
      if (typeof rawFree === 'number' && Number.isFinite(rawFree) && rawFree >= 0) {
        return clampAvailableMb(rawFree / 1048576, totalMb);
      }
    } catch {}
    return null;
  };
  if (platform === 'darwin') {
    try {
      const runner = typeof execFileAsync === 'function' ? execFileAsync : defaultExecFileAsync;
      const out = await runner('vm_stat', [], { timeout: timeoutMs, maxBuffer: 65536, encoding: 'utf8', windowsHide: true });
      const text = typeof out === 'string' ? out : Buffer.isBuffer(out) ? out.toString('utf8')
        : typeof out?.stdout === 'string' ? out.stdout : Buffer.isBuffer(out?.stdout) ? out.stdout.toString('utf8') : '';
      const parsed = parseDarwinVmStatAvailableMb(text, totalMb);
      if (parsed !== null) return parsed;
    } catch {}
    return fallback();
  }
  if (platform === 'linux') {
    try {
      const reader = typeof readFileAsync === 'function' ? readFileAsync : fs.promises.readFile;
      const raw = await reader('/proc/meminfo', 'utf8');
      const parsed = parseLinuxMeminfoAvailableMb(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw || ''), totalMb);
      if (parsed !== null) return parsed;
    } catch {}
    return fallback();
  }
  return fallback();
}

function normalizeExecStdout(out) {
  if (typeof out === 'string') return out;
  if (Buffer.isBuffer(out)) return out.toString('utf8');
  if (typeof out?.stdout === 'string') return out.stdout;
  if (Buffer.isBuffer(out?.stdout)) return out.stdout.toString('utf8');
  return '';
}

export async function probeOsMemoryStatusAsync(options = {}) {
  const {
    platform = process.platform,
    execFileAsync = null,
    totalmemFn = os.totalmem,
    timeoutMs = 1500,
  } = options;
  let totalMb = null;
  try {
    const rawTotal = typeof totalmemFn === 'function' ? totalmemFn() : os.totalmem();
    if (typeof rawTotal === 'number' && Number.isFinite(rawTotal) && rawTotal > 0) totalMb = rawTotal / 1048576;
  } catch {}
  if (platform === 'darwin') {
    const runner = typeof execFileAsync === 'function' ? execFileAsync : defaultExecFileAsync;
    const execOpts = { timeout: timeoutMs, maxBuffer: 65536, encoding: 'utf8', windowsHide: true };
    let availableMb = null;
    let osPressureLevel = null;
    try {
      const [mpRes, sysctlRes] = await Promise.allSettled([
        runner('memory_pressure', ['-Q'], execOpts),
        runner('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], execOpts),
      ]);
      if (mpRes.status === 'fulfilled' && totalMb !== null) {
        const pct = parseDarwinMemoryPressureFreePct(normalizeExecStdout(mpRes.value));
        if (pct !== null) availableMb = clampAvailableMb((totalMb * pct) / 100, totalMb);
      }
      if (sysctlRes.status === 'fulfilled') {
        osPressureLevel = parseDarwinPressureLevel(normalizeExecStdout(sysctlRes.value));
      }
    } catch {}
    if (availableMb === null) {
      availableMb = await getAvailableOsMemoryMbAsync(options);
    }
    return { availableMb, osPressureLevel };
  }
  const availableMb = await getAvailableOsMemoryMbAsync(options);
  return { availableMb, osPressureLevel: null };
}
