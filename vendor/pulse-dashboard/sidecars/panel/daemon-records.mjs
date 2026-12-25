// Clean-room local ~/.gemini/antigravity/daemon/*.json direct discovery & endpoint-loss helpers.
import { lstat, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const DEFAULT_MAX_DAEMON_JSON_BYTES = 16 * 1024;
const REMOTE_SSH_PROC_RE = /(?:^|[\s/\\])ssh(?:\.exe)?(?:\s|$)|--remote(?:_|-)?ssh|--host-type[=\s]+ssh/i;
const CLI_CSRF_RE = /--csrf_token(?:=|\s+)"?([^\s"]+)/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const WIN_SYS_DIR_RE = /^[a-z]:[\\/](?:windows|programdata|system volume information|\$recycle\.bin)(?:[\\/]|$)/i;

const validPort = (v) => Number.isSafeInteger(v) && v >= 1 && v <= 65535;
const validPid = (v) => Number.isSafeInteger(v) && v > 0;

function cleanToken(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || CONTROL_CHAR_RE.test(trimmed)) return '';
  return trimmed;
}

function cleanVersion(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || CONTROL_CHAR_RE.test(trimmed)) return '';
  return trimmed;
}

/** Resolve the host daemon JSON directory, honoring trusted win32 .gemini/antigravity junctions. */
export async function resolveDefaultDaemonDir(homeDir = homedir(), { platform = process.platform } = {}) {
  const baseAgy = join(resolve(homeDir || homedir()), '.gemini', 'antigravity');
  if (platform === 'win32') {
    try {
      const lst = await lstat(baseAgy);
      if (lst.isSymbolicLink()) {
        const st = await stat(baseAgy);
        const real = st.isDirectory() ? String(await realpath(baseAgy)).replace(/^\\\\\?\\(?=[a-zA-Z]:\\)/, '') : '';
        if (real && !real.startsWith('\\\\') && !WIN_SYS_DIR_RE.test(real)) {
          return join(real, 'daemon');
        }
        return '';
      }
    } catch {}
  }
  return join(baseAgy, 'daemon');
}

/** Parse and validate one daemon/*.json payload strictly. */
export function parseDaemonJsonRecord(rawText, meta = null) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  let obj;
  try {
    obj = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const pid = Number(obj.pid);
  if (!validPid(pid)) return null;
  const httpPort = obj.httpPort === undefined || obj.httpPort === null ? null : Number(obj.httpPort);
  const httpsPort = obj.httpsPort === undefined || obj.httpsPort === null ? null : Number(obj.httpsPort);
  const safeHttp = validPort(httpPort) ? httpPort : null;
  const safeHttps = validPort(httpsPort) ? httpsPort : null;
  if (!safeHttp && !safeHttps) return null;
  const csrfToken = cleanToken(obj.csrfToken);
  if (!csrfToken) return null;
  const mtimeMs = Number.isFinite(Number(meta?.mtimeMs)) ? Number(meta.mtimeMs) : 0;
  return {
    file: typeof meta?.file === 'string' ? meta.file : '',
    pid,
    httpPort: safeHttp,
    httpsPort: safeHttps,
    port: safeHttp || safeHttps,
    lsVersion: cleanVersion(obj.lsVersion),
    csrfToken,
    mtimeMs,
  };
}

/** Safely read regular, non-symlinked daemon/*.json files sorted newest mtime first. */
export async function readDaemonJsonRecords({
  daemonDir = '',
  homeDir = homedir(),
  platform = process.platform,
  maxBytes = DEFAULT_MAX_DAEMON_JSON_BYTES,
  livePids = null,
  livePorts = null,
  maxCandidates = 24,
} = {}) {
  const dir = daemonDir ? resolve(daemonDir) : await resolveDefaultDaemonDir(homeDir, { platform });
  if (!dir) return [];
  let dirStat;
  try {
    dirStat = await lstat(dir);
  } catch {
    return [];
  }
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return [];

  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const pidSet = livePids instanceof Set && livePids.size ? livePids : null;
  const portSet = livePorts instanceof Set && livePorts.size ? livePorts : null;
  const candidateEntries = entries.filter((entry) => {
    if (!entry || !entry.name.endsWith('.json') || entry.isSymbolicLink() || !entry.isFile()) return false;
    if (pidSet || portSet) {
      const m = entry.name.match(/^(?:hub|ls)_(\d+)\.json$/i);
      if (m) {
        const num = Number(m[1]);
        const hitPid = pidSet ? pidSet.has(num) : false;
        const hitPort = portSet ? portSet.has(num) : false;
        if (!hitPid && !hitPort) return false;
      }
    }
    return true;
  });

  const statResults = await Promise.all(
    candidateEntries.map(async (entry) => {
      const fullPath = join(dir, entry.name);
      try {
        const st = await lstat(fullPath);
        if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
        return { name: entry.name, fullPath, mtimeMs: st.mtimeMs };
      } catch {
        return null;
      }
    })
  );

  const validFiles = statResults
    .filter(Boolean)
    .sort((a, b) => (b.mtimeMs !== a.mtimeMs ? b.mtimeMs - a.mtimeMs : b.name.localeCompare(a.name)))
    .slice(0, maxCandidates);

  const parsedList = await Promise.all(
    validFiles.map(async ({ name, fullPath, mtimeMs }) => {
      try {
        const rawText = await readFile(fullPath, 'utf8');
        return parseDaemonJsonRecord(rawText, { file: name, mtimeMs });
      } catch {
        return null;
      }
    })
  );

  return parsedList.filter(Boolean);
}

export function isRemoteSshProcess(proc) {
  if (!proc || typeof proc !== 'object') return false;
  if (proc.Remote === true) return true;
  const name = String(proc.Name || '').trim().toLowerCase();
  if (name === 'ssh' || name === 'ssh.exe') return true;
  return REMOTE_SSH_PROC_RE.test(String(proc.CommandLine || ''));
}

/** Cross-check newest daemon records against live non-SSH processes & listening TCP ports. */
export function matchLiveDaemonRecords(records, processes, { expectedPorts = [] } = {}) {
  if (!Array.isArray(records) || !records.length || !Array.isArray(processes) || !processes.length) return [];
  const procByPid = new Map();
  for (const proc of processes) {
    if (!proc || typeof proc !== 'object' || isRemoteSshProcess(proc)) continue;
    const pid = Number(proc.ProcessId);
    if (validPid(pid)) procByPid.set(pid, proc);
  }
  if (!procByPid.size) return [];

  const expSet = new Set([expectedPorts].flat().map(Number).filter(validPort));
  const matches = [];
  for (const rec of records) {
    if (!rec || !validPid(rec.pid)) continue;
    const proc = procByPid.get(rec.pid);
    if (!proc) continue;
    const procPorts = new Set([proc.Ports].flat().map(Number).filter(validPort));
    const probedPorts = new Set([proc.ProbedPorts].flat().map(Number).filter(validPort));
    const verifiedPorts = new Set([...procPorts].filter((p) => !probedPorts.has(p)));
    const httpOk = validPort(rec.httpPort) && verifiedPorts.has(rec.httpPort);
    const httpsOk = validPort(rec.httpsPort) && verifiedPorts.has(rec.httpsPort);
    if (!httpOk && !httpsOk) continue;
    const port = httpOk ? rec.httpPort : rec.httpsPort;
    const logMatch = (validPort(rec.httpPort) && expSet.has(rec.httpPort)) || (validPort(rec.httpsPort) && expSet.has(rec.httpsPort));
    matches.push({ record: rec, process: proc, port, logMatch });
  }

  matches.sort((a, b) => {
    if (a.logMatch !== b.logMatch) return a.logMatch ? -1 : 1;
    const mDiff = (b.record.mtimeMs || 0) - (a.record.mtimeMs || 0);
    return mDiff !== 0 ? mDiff : String(b.record.file || '').localeCompare(String(a.record.file || ''));
  });
  return matches;
}

/** Resolve CSRF token in strict priority: CLI --csrf_token > daemon/*.json > ANTIGRAVITY_CSRF_TOKEN. */
export function resolveCsrfTokenChain({ commandLine = '', daemonRecord = null, env = process.env } = {}) {
  const cliMatch = String(commandLine || '').match(CLI_CSRF_RE)?.[1];
  const cliTok = cleanToken(cliMatch);
  if (cliTok) return { token: cliTok, source: 'cli' };
  const jsonTok = cleanToken(daemonRecord?.csrfToken);
  if (jsonTok) return { token: jsonTok, source: 'daemon-json' };
  const envTok = cleanToken(env?.ANTIGRAVITY_CSRF_TOKEN);
  if (envTok) return { token: envTok, source: 'env' };
  return { token: null, source: null };
}

/** Select the highest-priority direct local server endpoint backed by verified live daemon JSON records. */
export function selectDaemonDirectServer({ daemonRecords = [], processes = [], expectedPorts = [], env = process.env } = {}) {
  const matches = matchLiveDaemonRecords(daemonRecords, processes, { expectedPorts });
  for (const m of matches) {
    // AntigravityClient connects via plain HTTP loopback Connect-RPC; only select httpPort unless none verified.
    if (!validPort(m.record.httpPort) || m.port !== m.record.httpPort) continue;
    const { token, source } = resolveCsrfTokenChain({
      commandLine: m.process.CommandLine,
      daemonRecord: m.record,
      env,
    });
    if (!token) continue;
    return {
      port: m.port,
      csrf: token,
      csrfSource: source,
      pid: m.record.pid,
      mode: 'daemon-json',
      ...(m.record.httpsPort ? { httpsPort: m.record.httpsPort } : {}),
      ...(m.record.lsVersion ? { lsVersion: m.record.lsVersion } : {}),
      ...(m.record.file ? { recordFile: m.record.file } : {}),
    };
  }
  return null;
}

export function isEndpointLossError(error) {
  if (!error) return false;
  if ([401, 403].includes(Number(error.status))) return true;
  if (['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ENOTCONN', 'ETIMEDOUT'].includes(error.code)) return true;
  const msg = String(error.message || '');
  return /fetch failed|ECONNREFUSED|ECONNRESET/i.test(msg);
}

/** Resolve live processes and daemon/*.json direct endpoint using fastest PID-filtered path when logs exist. */
export async function resolveDaemonProcesses({ logPortsAll = [], paths = null, cdpPort = null, processesFn, readDaemonRecordsFn, env = process.env } = {}) {
  const daemonOpts = { ...(paths?.daemonDir ? { daemonDir: paths.daemonDir } : {}), ...(paths?.homeDir ? { homeDir: paths.homeDir } : {}) };
  let daemonRecords = [], expectedPorts = logPortsAll, parsed;
  if (logPortsAll.length > 0) {
    parsed = await processesFn({ expectedPorts, ...(cdpPort ? { cdpPort } : {}) });
    if (Array.isArray(parsed) && parsed.length) {
      const livePids = new Set(parsed.map((r) => Number(r?.ProcessId)).filter(validPid));
      const livePorts = new Set([expectedPorts, parsed.flatMap((r) => [r?.Ports].flat())].flat().map(Number).filter(validPort));
      daemonRecords = await readDaemonRecordsFn({ ...daemonOpts, livePids, livePorts }).catch(() => []);
    }
  } else {
    daemonRecords = await readDaemonRecordsFn(daemonOpts).catch(() => []);
    const daemonPorts = daemonRecords.flatMap((r) => [r.httpPort, r.httpsPort]).filter(validPort);
    expectedPorts = [...new Set(daemonPorts)];
    parsed = await processesFn({ expectedPorts, ...(cdpPort ? { cdpPort } : {}) });
  }
  const daemonDirect = Array.isArray(parsed) && parsed.length
    ? selectDaemonDirectServer({ daemonRecords, processes: parsed, expectedPorts, env })
    : null;
  return { parsed, expectedPorts, daemonDirect };
}
