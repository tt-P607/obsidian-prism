import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sampleStorageSettleSnapshot,
  probeBaseStorageBaselineDriftSync,
  probeStorageBaselineDriftSync,
} from '../sidecars/daemon/archive-storage-probe.mjs';
import { evaluateWindowsFastLoopGuardSync } from '../sidecars/daemon/archive-process-gate.mjs';
import * as arch from '../sidecars/daemon/conversation-archive.mjs';

const BASE_FILES = [
  'conversation_summaries.db',
  'conversation_summaries.db-wal',
  'conversation_summaries.db-shm',
  'agyhub_summaries_proto.pb',
  'antigravity_state.pbtxt',
];

const CLEAN_VERBOSE_CSV = Buffer.from(
  '"System","4","Services","0","128 K","Unknown","NT AUTHORITY\\\\SYSTEM","0:00:00","N/A"\r\n',
  'utf8'
);
const NO_LS_CSV = Buffer.from(
  'INFO: No tasks are running which match the specified criteria.\r\n',
  'utf8'
);

function makeGuid(n) {
  return `10101010-2020-4040-8080-${n.toString(16).padStart(12, '0')}`;
}

function mkTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function seedFixture(tmpRoot, { totalSub = 5, oldSub = 5, includeBrain = false, extraFiles = true } = {}) {
  const baseDir = path.join(tmpRoot, 'antigravity');
  const convDir = path.join(baseDir, 'conversations');
  const brainDir = path.join(baseDir, 'brain');
  const archiveDir = path.join(baseDir, 'conversations_archive');
  const lockfilePath = path.join(tmpRoot, 'antigravity.lockfile');
  fs.mkdirSync(convDir, { recursive: true });
  fs.mkdirSync(brainDir, { recursive: true });
  fs.mkdirSync(archiveDir, { recursive: true });

  const now = Date.now();
  const baseTime = new Date(now - 2000);
  const oldTime = new Date(now - 24 * 3600_000);
  const recentTime = new Date(now - 60_000);
  const mainId = makeGuid(0);

  for (const f of BASE_FILES) {
    const p = path.join(baseDir, f);
    fs.writeFileSync(p, `base-${f}`);
    fs.utimesSync(p, baseTime, baseTime);
  }

  fs.writeFileSync(path.join(convDir, `${mainId}.db`), 'main-db');
  fs.utimesSync(path.join(convDir, `${mainId}.db`), recentTime, recentTime);

  const summaries = {
    [mainId]: { summary: 'Main', status: 'IDLE', lastModifiedTime: recentTime.toISOString() },
  };
  const subIds = [];
  for (let i = 1; i <= totalSub; i++) {
    const id = makeGuid(i);
    subIds.push(id);
    const isOld = i <= oldSub;
    const t = isOld ? oldTime : recentTime;
    const dbPath = path.join(convDir, `${id}.db`);
    fs.writeFileSync(dbPath, `sub-${i}`);
    fs.utimesSync(dbPath, t, t);
    if (extraFiles) {
      for (const sfx of ['.db-wal', '.db-shm']) {
        const ep = path.join(convDir, `${id}${sfx}`);
        fs.writeFileSync(ep, '');
        fs.utimesSync(ep, t, t);
      }
    }
    if (includeBrain && isOld) {
      const b = path.join(brainDir, id);
      fs.mkdirSync(b, { recursive: true });
      fs.writeFileSync(path.join(b, 'note.md'), `brain-${i}`);
    }
    summaries[id] = {
      summary: `Sub ${i}`,
      status: 'IDLE',
      parentConversationId: mainId,
      lastModifiedTime: t.toISOString(),
    };
  }
  arch.saveCatalogIndex(archiveDir, summaries);
  return { baseDir, convDir, brainDir, archiveDir, lockfilePath, mainId, subIds };
}

test('10WH: sampleStorageSettleSnapshot exposes lazy cached fingerprint getter & zero-copy ignoreSet + ino drift detection', () => {
  const tmpRoot = mkTmp('prism-10wh-snap-');
  try {
    const { baseDir, convDir } = seedFixture(tmpRoot, { totalSub: 20, oldSub: 20 });
    const origStringify = JSON.stringify;
    let stringifyCalls = 0;
    JSON.stringify = function (...args) {
      stringifyCalls += 1;
      return origStringify.apply(this, args);
    };
    let snap;
    try {
      snap = sampleStorageSettleSnapshot(convDir);
      assert.ok(snap);
      assert.equal(stringifyCalls, 0, 'sampleStorageSettleSnapshot must not eagerly call JSON.stringify');
      const desc = Object.getOwnPropertyDescriptor(snap, 'fingerprint');
      assert.equal(typeof desc?.get, 'function', 'fingerprint must be a lazy getter');
      assert.equal(probeBaseStorageBaselineDriftSync(convDir, snap).busy, false);
      assert.equal(probeStorageBaselineDriftSync(convDir, snap).busy, false);
      assert.equal(stringifyCalls, 0, 'structured drift checks must never evaluate lazy fingerprint');

      // Lazy getter evaluates once and caches across reads
      const fp1 = snap.fingerprint;
      const fp2 = snap.fingerprint;
      assert.equal(fp1, fp2);
      assert.equal(stringifyCalls, 1);
      const parsed = JSON.parse(fp1);
      assert.equal(parsed.convDirMtimeMs, snap.convDirMtimeMs);
      assert.ok(parsed.baseFiles['conversation_summaries.db']);
      assert.ok(parsed.convFiles[`${makeGuid(1)}.db`]);
    } finally {
      JSON.stringify = origStringify;
    }

    // Legacy baseline without `ino` stays compatible
    const legacyBaseline = {
      convDirMtimeMs: snap.convDirMtimeMs,
      baseFiles: Object.fromEntries(
        Object.entries(snap.baseFiles).map(([k, v]) => [k, { exists: v.exists, size: v.size, mtimeMs: v.mtimeMs }])
      ),
      convFiles: Object.fromEntries(
        Object.entries(snap.convFiles).map(([k, v]) => [k, { exists: v.exists, size: v.size, mtimeMs: v.mtimeMs }])
      ),
    };
    assert.equal(probeBaseStorageBaselineDriftSync(convDir, legacyBaseline).busy, false);
    assert.equal(probeStorageBaselineDriftSync(convDir, legacyBaseline).busy, false);

    // Atomic replacement changing only inode (same size & mtimeMs) MUST be caught
    const baseDb = path.join(baseDir, 'conversation_summaries.db');
    const origSt = fs.lstatSync(baseDb);
    const tmpSwap = `${baseDb}.swap`;
    fs.writeFileSync(tmpSwap, fs.readFileSync(baseDb));
    fs.utimesSync(tmpSwap, new Date(origSt.mtimeMs), new Date(origSt.mtimeMs));
    fs.renameSync(tmpSwap, baseDb);
    const swappedSt = fs.lstatSync(baseDb);
    if (swappedSt.ino !== origSt.ino) {
      const inoHit = probeBaseStorageBaselineDriftSync(convDir, snap);
      assert.equal(inoHit.busy, true);
      assert.equal(inoHit.reason, 'storage-baseline-drift');
      assert.equal(inoHit.file, 'conversation_summaries.db');
    }

    // Mixed-case ignoreFileNames Set and lower-case tagged Set both skip restored files accurately
    const freshSnap = sampleStorageSettleSnapshot(convDir);
    const addedName = `${makeGuid(999)}.db`;
    fs.writeFileSync(path.join(convDir, addedName), 'restored');
    assert.equal(probeStorageBaselineDriftSync(convDir, freshSnap).busy, true);
    assert.equal(probeStorageBaselineDriftSync(convDir, freshSnap, { ignoreFileNames: new Set([addedName.toUpperCase()]) }).busy, false);
    const lowerSet = new Set([addedName.toLowerCase()]);
    lowerSet.__isLowerCaseSet = true;
    const origArrayFrom = Array.from;
    let arrayFromCalls = 0;
    Array.from = function (...args) {
      arrayFromCalls += 1;
      return origArrayFrom.apply(this, args);
    };
    try {
      assert.equal(probeStorageBaselineDriftSync(convDir, freshSnap, { ignoreFileNames: lowerSet }).busy, false);
      assert.equal(arrayFromCalls, 0, 'pre-normalized __isLowerCaseSet must not trigger Array.from copy');
    } finally {
      Array.from = origArrayFrom;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('10WH: two-tier drift guard throttles readdirSync inside 500ms, catches clock rollback & slow scans, and honors forceFullCheck', () => {
  const tmpRoot = mkTmp('prism-10wh-guard-');
  try {
    const { baseDir, convDir, lockfilePath, subIds } = seedFixture(tmpRoot, { totalSub: 50, oldSub: 50 });
    const baseline = sampleStorageSettleSnapshot(convDir);
    const lsState = { lastCheckedAt: 0, lastDriftCheckedAt: 0 };
    let fakeNow = 10_000;
    let readdirCalls = 0;
    let execCalls = 0;
    const origReaddir = fs.readdirSync;
    fs.readdirSync = function (...args) {
      readdirCalls += 1;
      return origReaddir.apply(this, args);
    };
    try {
      const callGuard = (extra = {}) => evaluateWindowsFastLoopGuardSync({
        convDir,
        lockfilePath,
        settleBaseline: baseline,
        lsCheckState: lsState,
        lsCheckIntervalMs: 500,
        driftCheckIntervalMs: 500,
        nowFn: () => fakeNow,
        exec: () => {
          execCalls += 1;
          return NO_LS_CSV;
        },
        ...extra,
      });

      assert.equal(callGuard().running, false);
      assert.equal(readdirCalls, 1);
      assert.equal(execCalls, 1);

      // Inside 500ms window: no readdirSync and no tasklist exec
      fakeNow += 10;
      assert.equal(callGuard().running, false);
      assert.equal(readdirCalls, 1, 'full dir scan must be throttled inside 500ms');
      assert.equal(execCalls, 1, 'tasklist exec must be throttled inside 500ms');

      // Sub-DB modified silently inside 500ms -> skipped by throttled check, 100% caught by forceFullCheck
      const silentDb = path.join(convDir, `${subIds[49]}.db`);
      fs.writeFileSync(silentDb, 'silent-host-write');
      fakeNow += 10;
      assert.equal(callGuard().running, false);
      assert.equal(readdirCalls, 1);
      const forced = callGuard({ forceFullCheck: true });
      assert.equal(forced.running, true);
      assert.equal(forced.blockers[0].imageName, 'storage');
      assert.equal(forced.blockers[0].reason, 'storage-baseline-drift');
      assert.equal(readdirCalls, 2);

      // Reset baseline, test slow scan timestamps AFTER completion, and busy scan never writes timestamp
      const baseline2 = sampleStorageSettleSnapshot(convDir);
      const slowState = { lastCheckedAt: 0, lastDriftCheckedAt: 0 };
      let slowNow = 50_000;
      const origReaddirInner = origReaddir;
      fs.readdirSync = function (...args) {
        readdirCalls += 1;
        slowNow += 900; // simulate slow AV/disk scan > 500ms
        return origReaddirInner.apply(this, args);
      };
      const slowRes1 = evaluateWindowsFastLoopGuardSync({
        convDir,
        lockfilePath,
        settleBaseline: baseline2,
        lsCheckState: slowState,
        lsCheckIntervalMs: 500,
        driftCheckIntervalMs: 500,
        nowFn: () => slowNow,
        exec: () => NO_LS_CSV,
      });
      assert.equal(slowRes1.running, false);
      const stamped = slowState.lastDriftCheckedAt;
      const rBefore = readdirCalls;
      slowNow += 10;
      assert.equal(evaluateWindowsFastLoopGuardSync({
        convDir,
        lockfilePath,
        settleBaseline: baseline2,
        lsCheckState: slowState,
        lsCheckIntervalMs: 500,
        driftCheckIntervalMs: 500,
        nowFn: () => slowNow,
        exec: () => NO_LS_CSV,
      }).running, false);
      assert.equal(readdirCalls, rBefore, 'slow full scan must still throttle subsequent rapid moves');

      // Clock rollback resets lastDriftCheckedAt and triggers immediate full re-scan
      slowNow = stamped - 1000;
      assert.equal(evaluateWindowsFastLoopGuardSync({
        convDir,
        lockfilePath,
        settleBaseline: baseline2,
        lsCheckState: slowState,
        lsCheckIntervalMs: 500,
        driftCheckIntervalMs: 500,
        nowFn: () => slowNow,
        exec: () => NO_LS_CSV,
      }).running, false);
      assert.equal(readdirCalls, rBefore + 1, 'clock rollback must trigger immediate full re-scan');

      // Blocked full scan must NOT grant a cached clear timestamp
      const blockState = { lastCheckedAt: 0, lastDriftCheckedAt: 0 };
      fs.writeFileSync(path.join(baseDir, 'conversation_summaries.db-wal'), 'wal-touch');
      const blocked = evaluateWindowsFastLoopGuardSync({
        convDir,
        lockfilePath,
        settleBaseline: baseline2,
        lsCheckState: blockState,
        lsCheckIntervalMs: 500,
        driftCheckIntervalMs: 500,
        nowFn: () => 90_000,
        exec: () => NO_LS_CSV,
      });
      assert.equal(blocked.running, true);
      assert.equal(blockState.lastDriftCheckedAt, 0);
    } finally {
      fs.readdirSync = origReaddir;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('10WH adversarial A: host updates WAL or creates lockfile at 3rd session (10ms inside 500ms window) -> immediate abort', async () => {
  for (const mode of ['wal', 'lockfile']) {
    const tmpRoot = mkTmp(`prism-10wh-adv-a-${mode}-`);
    try {
      const { baseDir, convDir, brainDir, archiveDir, lockfilePath, subIds } = seedFixture(tmpRoot, { totalSub: 5, oldSub: 5 });
      const res = await arch.executeArchiveTaskSequence(
        {
          action: 'archive-and-restart',
          convDir,
          archiveDir,
          brainDir,
          hostPid: 999999,
          cdpPort: 59999,
          gracefulQuit: false,
          relaunch: false,
          settleMs: 0,
          recheckGapMs: 0,
          includeBrain: false,
          subagentMaxAgeHours: 6,
        },
        {
          platform: 'win32',
          lockfilePath,
          killFn: () => { const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e; },
          probeCdpPortFn: async () => ({ status: 'refused' }),
          execAsync: async () => CLEAN_VERBOSE_CSV,
          execSync: () => NO_LS_CSV,
          archiveFn: (opts) => {
            let calls = 0;
            const realCheck = opts.checkRunning;
            const wrapped = (arg) => {
              calls += 1;
              if (calls === 2) {
                const r = realCheck(arg);
                sleepSync(10);
                return r;
              }
              if (calls === 4) {
                if (mode === 'wal') fs.writeFileSync(path.join(baseDir, 'conversation_summaries.db-wal'), 'host-hijack-wal');
                else fs.writeFileSync(lockfilePath, '1');
              }
              return realCheck(arg);
            };
            wrapped.__allowLoopThrottle = realCheck.__allowLoopThrottle;
            wrapped.__supportsForceFull = realCheck.__supportsForceFull;
            return arch.archiveConversations({ ...opts, checkRunning: wrapped });
          },
        }
      );
      assert.equal(res.ok, false, `mode=${mode} must abort immediately`);
      assert.equal(res.code, 'LANGUAGE_SERVER_RUNNING');
      assert.equal(res.movedCount, 2, `mode=${mode} must abort on 3rd item`);
      assert.equal(fs.existsSync(path.join(convDir, `${subIds[2]}.db`)), true);
      assert.equal(fs.existsSync(path.join(convDir, `${subIds[4]}.db`)), true);
      const manifest = JSON.parse(fs.readFileSync(path.join(res.batchDir, 'manifest.json'), 'utf8'));
      assert.equal(manifest.status, 'aborted');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  }
});

test('10WH adversarial B: host silently modifies unarchived xyz.db at final item inside 500ms window -> final forced full check aborts', async () => {
  const tmpRoot = mkTmp('prism-10wh-adv-b-');
  try {
    const { convDir, brainDir, archiveDir, lockfilePath, mainId } = seedFixture(tmpRoot, { totalSub: 4, oldSub: 4, includeBrain: true });
    const res = await arch.executeArchiveTaskSequence(
      {
        action: 'archive-and-restart',
        convDir,
        archiveDir,
        brainDir,
        hostPid: 999999,
        cdpPort: 59999,
        gracefulQuit: false,
        relaunch: false,
        settleMs: 0,
        recheckGapMs: 0,
        includeBrain: false,
        subagentMaxAgeHours: 6,
      },
      {
        platform: 'win32',
        lockfilePath,
        killFn: () => { const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e; },
        probeCdpPortFn: async () => ({ status: 'refused' }),
        execAsync: async () => CLEAN_VERBOSE_CSV,
        execSync: () => NO_LS_CSV,
        archiveFn: (opts) => {
          let calls = 0;
          const realCheck = opts.checkRunning;
          const wrapped = (arg) => {
            calls += 1;
            // After last item (call 5 = 1 pre + 4 loop), host silently modifies unarchived mainId.db before final check
            const r = realCheck(arg);
            if (calls === 5) {
              fs.writeFileSync(path.join(convDir, `${mainId}.db`), 'silent-host-write-at-end');
            }
            return r;
          };
          wrapped.__allowLoopThrottle = realCheck.__allowLoopThrottle;
          wrapped.__supportsForceFull = realCheck.__supportsForceFull;
          return arch.archiveConversations({ ...opts, checkRunning: wrapped });
        },
      }
    );
    assert.equal(res.ok, false, 'final forced full drift check must catch silent unarchived DB edit');
    assert.equal(res.code, 'LANGUAGE_SERVER_RUNNING');
    const manifest = JSON.parse(fs.readFileSync(path.join(res.batchDir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.status, 'aborted');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('10WH adversarial B-restore: host modifies unarchived DB before restore completion -> restore aborts without marking restored', async () => {
  const tmpRoot = mkTmp('prism-10wh-adv-b-restore-');
  try {
    const { convDir, brainDir, archiveDir, lockfilePath, mainId } = seedFixture(tmpRoot, { totalSub: 3, oldSub: 3 });
    const archRes = arch.archiveConversations({ convDir, archiveDir, brainDir, includeBrain: false, checkRunning: () => false });
    assert.equal(archRes.ok, true);
    assert.equal(archRes.movedCount, 3);

    const res = await arch.executeArchiveTaskSequence(
      {
        action: 'restore-and-restart',
        convDir,
        archiveDir,
        brainDir,
        batchName: archRes.batchName,
        hostPid: 999999,
        cdpPort: 59999,
        gracefulQuit: false,
        relaunch: false,
        settleMs: 0,
        recheckGapMs: 0,
        includeBrain: false,
      },
      {
        platform: 'win32',
        lockfilePath,
        killFn: () => { const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e; },
        probeCdpPortFn: async () => ({ status: 'refused' }),
        execAsync: async () => CLEAN_VERBOSE_CSV,
        execSync: () => NO_LS_CSV,
        restoreFn: (opts) => {
          let calls = 0;
          const realCheck = opts.checkRunning;
          const wrapped = (arg) => {
            calls += 1;
            const r = realCheck(arg);
            if (calls === 4) {
              fs.writeFileSync(path.join(convDir, `${mainId}.db`), 'host-write-during-restore');
            }
            return r;
          };
          wrapped.__allowLoopThrottle = realCheck.__allowLoopThrottle;
          wrapped.__supportsForceFull = realCheck.__supportsForceFull;
          return arch.restoreArchiveBatch({ ...opts, checkRunning: wrapped });
        },
      }
    );
    assert.equal(res.ok, false);
    assert.equal(res.code, 'LANGUAGE_SERVER_RUNNING');
    assert.equal(fs.existsSync(archRes.batchDir), true, 'aborted restore must not clean/finalize batch directory');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('10WH adversarial C: symlink companion -wal file is 100% rejected even with single-layer lstat fast path', () => {
  const tmpRoot = mkTmp('prism-10wh-adv-c-');
  try {
    const { convDir, archiveDir, subIds } = seedFixture(tmpRoot, { totalSub: 2, oldSub: 2, extraFiles: false });
    const targetSecret = path.join(tmpRoot, 'secret-target.txt');
    fs.writeFileSync(targetSecret, 'DO_NOT_TOUCH');
    const evilWal = path.join(convDir, `${subIds[0]}.db-wal`);
    const normalWal = path.join(convDir, `${subIds[1]}.db-wal`);
    fs.writeFileSync(normalWal, 'ok-wal');

    let usedRealSymlink = false;
    try {
      fs.symlinkSync(targetSecret, evilWal, 'file');
      usedRealSymlink = true;
    } catch {
      // Fallback for unprivileged Windows environments without symlink privilege
      fs.writeFileSync(evilWal, 'mock-symlink-wal');
    }

    const origLstat = fs.lstatSync;
    if (!usedRealSymlink) {
      fs.lstatSync = function (p, ...rest) {
        const st = origLstat.call(this, p, ...rest);
        if (path.resolve(String(p)) === path.resolve(evilWal)) {
          return Object.assign(Object.create(Object.getPrototypeOf(st)), st, {
            isSymbolicLink: () => true,
            isFile: () => false,
          });
        }
        return st;
      };
    }
    try {
      const res = arch.archiveConversations({ convDir, archiveDir, includeBrain: false, checkRunning: () => false });
      assert.equal(res.ok, false, 'symlink companion file must fail archival');
      assert.equal(res.failedItems.length, 1);
      assert.equal(res.failedItems[0].id, subIds[0]);
      assert.match(res.failedItems[0].error, /symbolic link/i);
      assert.equal(fs.existsSync(path.join(convDir, `${subIds[0]}.db`)), true, 'session with symlink companion must stay untouched');
      assert.equal(fs.readFileSync(targetSecret, 'utf8'), 'DO_NOT_TOUCH');
      // Benign sibling session still archives cleanly
      assert.equal(res.movedCount, 1);
      assert.equal(fs.existsSync(path.join(convDir, `${subIds[1]}.db`)), false);
    } finally {
      fs.lstatSync = origLstat;
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('10WH scale invariant: N=500 K=30 archive keeps readdirSync <= 10 and eliminates O(K*N) lstatSync storm', async () => {
  const tmpRoot = mkTmp('prism-10wh-scale-');
  try {
    const { convDir, brainDir, archiveDir, lockfilePath } = seedFixture(tmpRoot, { totalSub: 500, oldSub: 30 });
    let lstatCalls = 0;
    let readdirCalls = 0;
    const origLstat = fs.lstatSync;
    const origReaddir = fs.readdirSync;
    fs.lstatSync = function (...args) {
      lstatCalls += 1;
      return origLstat.apply(this, args);
    };
    fs.readdirSync = function (...args) {
      readdirCalls += 1;
      return origReaddir.apply(this, args);
    };
    let res;
    try {
      res = await arch.executeArchiveTaskSequence(
        {
          action: 'archive-and-restart',
          convDir,
          archiveDir,
          brainDir,
          hostPid: 999999,
          cdpPort: 59999,
          gracefulQuit: false,
          relaunch: false,
          settleMs: 0,
          recheckGapMs: 0,
          includeBrain: false,
          subagentMaxAgeHours: 6,
        },
        {
          platform: 'win32',
          lockfilePath,
          killFn: () => { const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e; },
          probeCdpPortFn: async () => ({ status: 'refused' }),
          execAsync: async () => CLEAN_VERBOSE_CSV,
          execSync: () => NO_LS_CSV,
        }
      );
    } finally {
      fs.lstatSync = origLstat;
      fs.readdirSync = origReaddir;
    }
    assert.equal(res.ok, true);
    assert.equal(res.movedCount, 30);
    // Before 10WH: readdirSync=33, lstatSync=49,718. After: readdirSync<=10, lstatSync<10,000.
    assert.ok(readdirCalls <= 10, `Expected readdirSync <= 10, got ${readdirCalls}`);
    assert.ok(lstatCalls < 10_000, `Expected lstatSync < 10,000 (eliminated O(K*N) storm), got ${lstatCalls}`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
