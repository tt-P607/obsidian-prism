import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import * as arch from '../sidecars/daemon/conversation-archive.mjs';
import { scanBrainStorageAsync } from '../sidecars/daemon/brain-archive.mjs';
import { attachWatcherFastFailMonitor } from '../src/daemon/online-archive-fallback.mjs';
import { handleStorageAction, checkActiveHostIdleState } from '../src/daemon/storage-guard-actions.mjs';
import { evalRendererRpcOnEntry } from '../src/daemon/telemetry-scope.mjs';
import { handleRestoreArchiveAction, checkStorageGuardAndNotify } from '../src/daemon/storage-guard-coordinator.mjs';
import { buildStorageGuardBannerExpression, STORAGE_GUARD_LOCALES, getStorageGuardLocaleStrings } from '../sidecars/daemon/storage-guard-ui.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function makeUuid(idx) {
  const hex = idx.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function makeFakeUpd(rootDir, { activeCascadeIds = [], lang = 'zh-CN' } = {}) {
  const sessions = new Map(
    activeCascadeIds.map((id, i) => [
      `t-${i}`,
      { activeCascadeId: id, session: { closed: false, evaluate: async () => '' } },
    ])
  );
  return {
    rootDir,
    _storageHealthCache: { totalMb: 9999, warn: true },
    _storageHealthAt: Date.now(),
    _storageGuardStateFile: path.join(rootDir, '.sg-state.json'),
    getCdp: () => ({
      readConfig: () => ({ language: lang, autoArchiveOnExit: false }),
      detectRunningAntigravityHost: async () => ({ pid: 99999, exePath: 'C:\\Antigravity.exe' }),
    }),
    getSessions: () => sessions,
    invalidateStorageHealthCache() {
      this._storageHealthCache = null;
      this._storageHealthAt = 0;
    },
    telemetry: {
      flushUsageDiskCache() {},
      getDiscoveredSubagents: () => new Map(),
      getStoreSessions: () => new Map(),
      ensureLsClient: async () => { throw new Error('offline in test'); },
    },
  };
}

test('online-archive 1: watcher.exe fast exit(2) aborts claim poll in <500ms, cleans markers, and falls back to online lock-safe archive (0 Browser.close)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-ff-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldTs = now - 7 * 3600 * 1000;
    const subId = makeUuid(1);
    const activeId = makeUuid(2);
    const mainId = makeUuid(3);
    for (const id of [subId, activeId, mainId]) {
      fs.writeFileSync(path.join(convDir, `${id}.db`), 'x'.repeat(2048));
      fs.mkdirSync(path.join(brainDir, id), { recursive: true });
      fs.writeFileSync(path.join(brainDir, id, 'note.txt'), 'hello');
    }
    const oldIso = new Date(oldTs).toISOString();
    arch.saveCatalogIndex(archiveDir, {
      [subId]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [activeId]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [mainId]: { subagent: false, lastModifiedTime: oldIso, status: '1' },
    }, { mergeExisting: false, extraSignals: { protectedMainIds: [mainId] } });

    const upd = makeFakeUpd(tmp, { activeCascadeIds: [activeId] });
    const fakeChild = new EventEmitter();
    fakeChild.pid = 4242;
    fakeChild.unref = () => {};
    let browserCloseCalled = false;

    const t0 = Date.now();
    const res = await handleStorageAction(
      upd,
      'archive-and-restart',
      {
        convDir,
        archiveDir,
        brainDir,
        now,
        forceBusy: true,
        skipUsageSnapshot: true,
        platform: 'win32',
        inHostJobObject: true,
        watcherAlive: false,
        watcherExeExists: true,
        watcherExePath: path.join(tmp, 'obsidian-prism-watcher.exe'),
        watcherClaimTimeoutMs: 6500,
        watcherClaimPollMs: 40,
        spawnFn: () => {
          setTimeout(() => fakeChild.emit('exit', 2), 30);
          return fakeChild;
        },
        detectHost: async () => ({ pid: 1234, exePath: 'C:\\Antigravity.exe' }),
        onBrowserClose: () => { browserCloseCalled = true; },
      },
      { confirm: true, lang: 'zh-CN', includeBrain: true }
    );
    const elapsedMs = Date.now() - t0;

    assert.equal(browserCloseCalled, false);
    const fastLimitMs = process.env.CI ? 3000 : 1000;
    assert.ok(elapsedMs < fastLimitMs, `Expected fast fallback (<${fastLimitMs}ms, no 6.5s wait), got ${elapsedMs}ms`);
    assert.equal(res.ok, true);
    assert.equal(res.scheduled, false);
    assert.equal(res.onlineArchive, true);
    assert.equal(res.relaunched, false);
    assert.equal(res.method, 'online-lock-safe');
    assert.equal(res.movedCount, 1);
    assert.equal(res.brainMovedCount, 1);
    assert.equal(res.skippedLockedCount, 0);
    assert.equal(fs.existsSync(path.join(archiveDir, '.archive-task-pending.json')), false);
    assert.equal(fs.existsSync(path.join(archiveDir, '.archive-task-active.json')), false);
    assert.equal(fs.existsSync(path.join(convDir, `${subId}.db`)), false);
    assert.equal(fs.existsSync(path.join(brainDir, subId)), false);
    assert.equal(fs.existsSync(path.join(convDir, `${activeId}.db`)), true, 'active CDP window cascadeId must remain protected');
    assert.equal(fs.existsSync(path.join(convDir, `${mainId}.db`)), true, 'protectedMain must remain untouched');
    assert.equal(upd._storageHealthCache, null, 'health cache must be invalidated');
    const last = arch.readLastArchiveResult(archiveDir);
    assert.equal(last?.onlineArchive, true);
    assert.equal(last?.relaunched, false);
    assert.equal(last?.movedCount, 1);
    assert.equal(last?.brainMovedCount, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('online-archive 2: 405 free subagents + brain move cleanly while 2 locked DB/brain items roll back atomically and skip', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-400-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldTs = now - 6 * 3600 * 1000;
    const oldIso = new Date(oldTs).toISOString();
    const lockedWalId = makeUuid(10);
    const lockedBrainId = makeUuid(11);
    const entries = {};
    for (let i = 1; i <= 407; i++) {
      const id = makeUuid(i);
      fs.writeFileSync(path.join(convDir, `${id}.db`), 'db');
      fs.writeFileSync(path.join(convDir, `${id}.db-wal`), 'wal');
      fs.writeFileSync(path.join(convDir, `${id}.db-shm`), 'shm');
      fs.mkdirSync(path.join(brainDir, id), { recursive: true });
      fs.writeFileSync(path.join(brainDir, id, 'a.txt'), 'ok');
      entries[id] = { subagent: true, lastModifiedTime: oldIso, status: '1' };
    }
    arch.saveCatalogIndex(archiveDir, entries, { mergeExisting: false });

    const origRename = fs.renameSync;
    fs.renameSync = (src, dst) => {
      if (String(src).endsWith(`${lockedWalId}.db-wal`)) {
        const err = new Error('EBUSY: resource busy');
        err.code = 'EBUSY';
        throw err;
      }
      return origRename(src, dst);
    };
    let res;
    try {
      res = arch.archiveConversations({
        convDir,
        archiveDir,
        brainDir,
        includeBrain: true,
        mode: 'subagents',
        subagentMaxAgeHours: 2,
        now,
        checkRunning: () => true,
        onlineMode: true,
        retryOpts: { retries: 0, baseDelayMs: 1 },
        moveBrainDirFn: (src, dst, opts) => {
          if (String(src).endsWith(lockedBrainId)) {
            const err = new Error('EPERM: directory locked');
            err.code = 'EPERM';
            throw err;
          }
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          origRename(src, dst);
        },
      });
    } finally {
      fs.renameSync = origRename;
    }

    assert.equal(res.ok, true);
    assert.equal(res.onlineArchive, true);
    assert.equal(res.movedCount, 405);
    assert.equal(res.movedBrainCount, 405);
    assert.equal(res.skippedLockedCount, 2);
    assert.equal(fs.existsSync(path.join(convDir, `${lockedWalId}.db`)), true, 'locked WAL item DB must roll back');
    assert.equal(fs.existsSync(path.join(convDir, `${lockedWalId}.db-wal`)), true);
    assert.equal(fs.existsSync(path.join(convDir, `${lockedBrainId}.db`)), true, 'locked brain item DB must roll back');
    assert.equal(fs.existsSync(path.join(brainDir, lockedBrainId)), true);

    // All-locked batch cleans up empty batch-* directory cleanly
    const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-empty-'));
    try {
      const c2 = path.join(tmp2, 'conversations');
      const b2 = path.join(tmp2, 'brain');
      const a2 = path.join(tmp2, 'conversations_archive');
      fs.mkdirSync(c2, { recursive: true });
      fs.mkdirSync(b2, { recursive: true });
      fs.mkdirSync(a2, { recursive: true });
      const onlyId = makeUuid(999);
      fs.writeFileSync(path.join(c2, `${onlyId}.db`), 'db');
      arch.saveCatalogIndex(a2, { [onlyId]: { subagent: true, lastModifiedTime: oldIso, status: '1' } }, { mergeExisting: false });
      fs.renameSync = (src, dst) => {
        if (String(src).endsWith(`${onlyId}.db`)) { const e = new Error('EBUSY'); e.code = 'EBUSY'; throw e; }
        return origRename(src, dst);
      };
      let r2;
      try {
        r2 = arch.archiveConversations({ convDir: c2, archiveDir: a2, brainDir: b2, now, onlineMode: true, retryOpts: { retries: 0, baseDelayMs: 1 } });
      } finally {
        fs.renameSync = origRename;
      }
      assert.equal(r2.ok, true);
      assert.equal(r2.movedCount, 0);
      assert.equal(r2.skippedLockedCount, 1);
      assert.equal(r2.batchName, null);
      assert.equal(arch.listArchiveBatches(a2).length, 0, 'empty batch dir must be removed');
    } finally {
      fs.rmSync(tmp2, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('online-archive 3: online conflict-free restore skips live conflicts & locked files without overwriting', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-restore-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldTs = now - 7 * 3600 * 1000;
    const okId = makeUuid(20);
    const conflictId = makeUuid(21);
    for (const id of [okId, conflictId]) {
      fs.writeFileSync(path.join(convDir, `${id}.db`), 'archived-' + id);
      fs.mkdirSync(path.join(brainDir, id), { recursive: true });
      fs.writeFileSync(path.join(brainDir, id, 'f.txt'), 'archived');
    }
    const oldIso = new Date(oldTs).toISOString();
    arch.saveCatalogIndex(archiveDir, {
      [okId]: { subagent: true, lastModifiedTime: oldIso, status: '1' },
      [conflictId]: { subagent: true, lastModifiedTime: oldIso, status: '1' },
    }, { mergeExisting: false });
    const archived = arch.archiveConversations({ convDir, archiveDir, brainDir, now, checkRunning: () => false });
    assert.equal(archived.movedCount, 2);

    // Re-create a live file for conflictId
    fs.writeFileSync(path.join(convDir, `${conflictId}.db`), 'LIVE_DATA_KEEP');

    const upd = makeFakeUpd(tmp);
    const fakeChild = new EventEmitter();
    fakeChild.unref = () => {};
    const restRes = await handleRestoreArchiveAction(
      upd,
      { confirm: true, batchName: archived.batchName, lang: 'en', includeBrain: true },
      {
        convDir,
        archiveDir,
        brainDir,
        now,
        forceBusy: true,
        platform: 'win32',
        inHostJobObject: true,
        watcherAlive: false,
        watcherExeExists: true,
        watcherExePath: path.join(tmp, 'watcher.exe'),
        watcherClaimTimeoutMs: 6500,
        watcherClaimPollMs: 30,
        spawnFn: () => {
          setTimeout(() => fakeChild.emit('exit', 2), 20);
          return fakeChild;
        },
        detectHost: async () => ({ pid: 1234, exePath: 'C:\\Antigravity.exe' }),
      }
    );

    assert.equal(restRes.ok, true);
    assert.equal(restRes.scheduled, false);
    assert.equal(restRes.onlineRestore, true);
    assert.equal(restRes.relaunched, false);
    assert.equal(restRes.restoredCount, 1);
    assert.equal(restRes.restoredBrainCount, 1);
    assert.equal(restRes.skippedCount, 1);
    assert.equal(fs.readFileSync(path.join(convDir, `${conflictId}.db`), 'utf8'), 'LIVE_DATA_KEEP');
    assert.equal(fs.readFileSync(path.join(convDir, `${okId}.db`), 'utf8'), `archived-${okId}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('online-archive 4: 12-locale UI strings for onlineArchivedMsg/onlineSkippedMsg and dock v3 keys have 0 CJK leak', () => {
  const nonCjk = new Set(['en', 'es', 'fr', 'de', 'tr', 'vi', 'pt-BR', 'ru']);
  assert.equal(STORAGE_GUARD_LOCALES.length, 12);
  for (const loc of STORAGE_GUARD_LOCALES) {
    const s = getStorageGuardLocaleStrings(loc);
    assert.ok(s.onlineArchivedMsg?.includes('{n}') && s.onlineArchivedMsg?.includes('{mb}'), `${loc} onlineArchivedMsg missing placeholders`);
    assert.ok(s.onlineSkippedMsg?.includes('{skip}'), `${loc} onlineSkippedMsg missing {skip}`);
    if (nonCjk.has(loc)) {
      assert.doesNotMatch(s.onlineArchivedMsg, /[\u4e00-\u9fff]/, `${loc} onlineArchivedMsg leaked Hanzi`);
      assert.doesNotMatch(s.onlineSkippedMsg, /[\u4e00-\u9fff]/, `${loc} onlineSkippedMsg leaked Hanzi`);
    }
  }
  const bannerExpr = buildStorageGuardBannerExpression({ lang: 'zh-CN', memoryPressureLevel: 2 });
  assert.ok(bannerExpr.includes('onlineArchivedMsg') && bannerExpr.includes('onlineArchive'));

  const ctx = { __agPrismDockI18n: { packs: {} } };
  vm.createContext(ctx);
  for (const f of ['dock-i18n-v3-cjk.js', 'dock-i18n-v3-latin.js']) {
    vm.runInContext(fs.readFileSync(path.join('vendor/prism-dock', f), 'utf8'), ctx);
  }
  for (const loc of STORAGE_GUARD_LOCALES) {
    const p = ctx.__agPrismDockI18n.packs[loc];
    assert.ok(p?.sysArchiveOnlineDone?.includes('{n}') && p?.sysArchiveOnlineDone?.includes('{mb}'), `dock ${loc} sysArchiveOnlineDone`);
    assert.ok(p?.sysRestoreOnlineDone?.includes('{n}'), `dock ${loc} sysRestoreOnlineDone`);
    if (nonCjk.has(loc)) {
      assert.doesNotMatch(p.sysArchiveOnlineDone, /[\u4e00-\u9fff]/, `dock ${loc} sysArchiveOnlineDone Hanzi leak`);
      assert.doesNotMatch(p.sysRestoreOnlineDone, /[\u4e00-\u9fff]/, `dock ${loc} sysRestoreOnlineDone Hanzi leak`);
    }
  }
});

test('online-archive 5: busy sessions bypass HOST_BUSY directly to online mode on Win32 sidecar job (0 watcher spawn) while keeping HOST_BUSY for offline paths', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-busy-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldIso = new Date(now - 5 * 3600 * 1000).toISOString();
    const deadSubId = makeUuid(101);
    const runningMainId = makeUuid(102);
    const childOfRunningId = makeUuid(103);
    const runningSubId = makeUuid(104);
    for (const id of [deadSubId, runningMainId, childOfRunningId, runningSubId]) {
      fs.writeFileSync(path.join(convDir, `${id}.db`), 'db-data');
      fs.mkdirSync(path.join(brainDir, id), { recursive: true });
      fs.writeFileSync(path.join(brainDir, id, 'note.txt'), 'ok');
    }
    arch.saveCatalogIndex(archiveDir, {
      [deadSubId]: { subagent: true, lastModifiedTime: oldIso, status: '1' },
      [runningMainId]: { subagent: false, lastModifiedTime: oldIso, status: '2' },
      [childOfRunningId]: { subagent: true, parentConversationId: runningMainId, lastModifiedTime: oldIso, status: '1' },
      [runningSubId]: { subagent: true, lastModifiedTime: oldIso, status: '2' },
    }, { mergeExisting: false });

    const upd = makeFakeUpd(tmp);
    let spawnCalled = 0;
    const busyArchiveRes = await handleStorageAction(
      upd,
      'archive-and-restart',
      {
        convDir,
        archiveDir,
        brainDir,
        now,
        skipUsageSnapshot: true,
        platform: 'win32',
        inHostJobObject: true,
        watcherAlive: false,
        watcherExeExists: true,
        watcherExePath: path.join(tmp, 'obsidian-prism-watcher.exe'),
        checkIdle: async () => ({ idle: false, runningCount: 2, reason: 'running-cascade' }),
        spawnFn: () => { spawnCalled += 1; throw new Error('must not spawn watcher while busy'); },
      },
      { confirm: true, lang: 'zh-CN', includeBrain: true }
    );
    assert.equal(spawnCalled, 0, 'busy Win32 sidecar must skip watcher spawn to avoid closing host window');
    assert.equal(busyArchiveRes.ok, true);
    assert.equal(busyArchiveRes.onlineArchive, true);
    assert.equal(busyArchiveRes.scheduled, false);
    assert.equal(busyArchiveRes.relaunched, false);
    assert.equal(busyArchiveRes.method, 'online-lock-safe');
    assert.equal(busyArchiveRes.movedCount, 1);
    assert.equal(busyArchiveRes.brainMovedCount, 1);
    assert.equal(fs.existsSync(path.join(convDir, `${deadSubId}.db`)), false);
    assert.equal(fs.existsSync(path.join(convDir, `${runningMainId}.db`)), true);
    assert.equal(fs.existsSync(path.join(convDir, `${childOfRunningId}.db`)), true);
    assert.equal(fs.existsSync(path.join(convDir, `${runningSubId}.db`)), true);
    assert.ok(arch.readLastArchiveResult(archiveDir)?.movedBytes > 0, 'last archive result must persist movedBytes');

    // Busy restore on Win32 sidecar job also bypasses HOST_BUSY directly without spawning watcher
    const busyRestoreRes = await handleRestoreArchiveAction(
      upd,
      { confirm: true, batchName: busyArchiveRes.batchName, lang: 'zh-CN', includeBrain: true },
      {
        convDir,
        archiveDir,
        brainDir,
        now,
        platform: 'win32',
        inHostJobObject: true,
        watcherAlive: false,
        watcherExeExists: true,
        watcherExePath: path.join(tmp, 'obsidian-prism-watcher.exe'),
        checkIdle: async () => ({ idle: false, runningCount: 1, reason: 'running-cascade' }),
        spawnFn: () => { spawnCalled += 1; throw new Error('must not spawn watcher while busy'); },
      }
    );
    assert.equal(spawnCalled, 0);
    assert.equal(busyRestoreRes.ok, true);
    assert.equal(busyRestoreRes.onlineRestore, true);
    assert.equal(busyRestoreRes.restoredCount, 1);
    assert.equal(busyRestoreRes.restoredBrainCount, 1);
    assert.equal(fs.existsSync(path.join(convDir, `${deadSubId}.db`)), true);

    // Offline paths (resident watcher alive, or macOS/Linux) MUST still strictly block with HOST_BUSY
    for (const ov of [
      { platform: 'win32', inHostJobObject: true, watcherAlive: true },
      { platform: 'darwin', inHostJobObject: false, watcherAlive: false },
    ]) {
      const blockedArch = await handleStorageAction(
        upd,
        'archive-and-restart',
        { convDir, archiveDir, brainDir, now, skipUsageSnapshot: true, ...ov, checkIdle: async () => ({ idle: false, runningCount: 1 }) },
        { confirm: true, lang: 'en' }
      );
      assert.equal(blockedArch.ok, false);
      assert.equal(blockedArch.code, 'HOST_BUSY');

      const blockedRest = await handleRestoreArchiveAction(
        upd,
        { confirm: true, batchName: 'latest', lang: 'en' },
        { convDir, archiveDir, brainDir, now, ...ov, checkIdle: async () => ({ idle: false, runningCount: 1 }) }
      );
      assert.equal(blockedRest.ok, false);
      assert.equal(blockedRest.code, 'HOST_BUSY');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('online-archive Codex #1: unfocused split-pane/subagent [data-cascade-id] is protected, and unverifiable live window fails closed', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-panes-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldIso = new Date(now - 7 * 3600 * 1000).toISOString();
    const deadSubId = makeUuid(51);
    const openPaneSubId = makeUuid(52);
    const mainId = makeUuid(53);
    const urlId = makeUuid(54);
    for (const id of [deadSubId, openPaneSubId, mainId, urlId]) {
      fs.writeFileSync(path.join(convDir, `${id}.db`), 'x'.repeat(2048));
    }
    arch.saveCatalogIndex(archiveDir, {
      [deadSubId]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [openPaneSubId]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [mainId]: { subagent: false, lastModifiedTime: oldIso, status: '1' },
      [urlId]: { subagent: false, lastModifiedTime: oldIso, status: '1' },
    }, { mergeExisting: false, extraSignals: { protectedMainIds: [mainId, urlId] } });

    const brokenUpd = makeFakeUpd(tmp, { lang: 'en' });
    brokenUpd.getSessions().set('w-broken', {
      session: { closed: false, evaluate: async () => { throw new Error('cdp-detached'); } },
    });
    const blocked = await handleStorageAction(
      brokenUpd,
      'archive-and-restart',
      {
        convDir, archiveDir, brainDir, now, forceBusy: true, skipUsageSnapshot: true,
        platform: 'win32', inHostJobObject: true, watcherAlive: false, probeOpenPanes: true,
        checkIdle: async () => ({ idle: false, runningCount: 1 }),
      },
      { confirm: true, lang: 'en', includeBrain: false }
    );
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, 'OPEN_PANES_UNVERIFIED');
    assert.equal(fs.existsSync(path.join(convDir, `${deadSubId}.db`)), true);
    assert.equal(fs.existsSync(path.join(convDir, `${openPaneSubId}.db`)), true);

    const upd = makeFakeUpd(tmp, { lang: 'en' });
    upd.getSessions().set('w-1', {
      session: {
        closed: false,
        evaluate: async () => ({ ok: true, href: `vscode-file://host/c/${urlId}`, ids: [openPaneSubId] }),
      },
    });
    const res = await handleStorageAction(
      upd,
      'archive-and-restart',
      {
        convDir, archiveDir, brainDir, now, forceBusy: true, skipUsageSnapshot: true,
        platform: 'win32', inHostJobObject: true, watcherAlive: false, probeOpenPanes: true,
        checkIdle: async () => ({ idle: false, runningCount: 1 }),
      },
      { confirm: true, lang: 'en', includeBrain: false }
    );
    assert.equal(res.ok, true);
    assert.equal(res.movedCount, 1);
    assert.equal(fs.existsSync(path.join(convDir, `${deadSubId}.db`)), false, 'unreferenced dead subagent archived');
    assert.equal(fs.existsSync(path.join(convDir, `${openPaneSubId}.db`)), true, 'unfocused split-pane subagent MUST stay protected');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('online-archive Codex #2: rollback partial split writes status=partial_rollback_failed and restoreArchiveBatch recovers or fails explicitly', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-split-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldIso = new Date(now - 7 * 3600 * 1000).toISOString();
    const idA = makeUuid(61);
    const idB = makeUuid(62);
    const mainId = makeUuid(63);
    fs.writeFileSync(path.join(convDir, `${idA}.db`), 'db-a');
    fs.writeFileSync(path.join(convDir, `${idB}.db`), 'db-b');
    fs.writeFileSync(path.join(convDir, `${idB}.db-wal`), 'wal-b');
    fs.writeFileSync(path.join(convDir, `${mainId}.db`), 'db-main');
    arch.saveCatalogIndex(archiveDir, {
      [idA]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [idB]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [mainId]: { subagent: false, lastModifiedTime: oldIso, status: '1' },
    }, { mergeExisting: false, extraSignals: { protectedMainIds: [mainId] } });

    const origRename = fs.renameSync;
    fs.renameSync = (from, to) => {
      const f = path.basename(String(from));
      const tDir = path.dirname(String(to));
      if (f === `${idB}.db-wal` && tDir.includes('batch-')) {
        const e = new Error('locked wal'); e.code = 'EBUSY'; throw e;
      }
      if (f === `${idB}.db` && tDir === convDir) {
        const e = new Error('rollback denied'); e.code = 'EACCES'; throw e;
      }
      return origRename(from, to);
    };
    let archRes;
    try {
      archRes = arch.archiveConversations({
        convDir, archiveDir, brainDir, includeBrain: false, mode: 'subagents', now,
        checkRunning: () => false, onlineMode: true, retryOpts: { retries: 0, baseDelayMs: 0 },
      });
    } finally {
      fs.renameSync = origRename;
    }

    assert.equal(archRes.ok, false);
    assert.equal(archRes.code, 'ROLLBACK_FAILED');
    assert.equal(archRes.partialSplits.length, 1);
    const manifest = JSON.parse(fs.readFileSync(path.join(archRes.batchDir, 'manifest.json'), 'utf8'));
    assert.equal(manifest.status, 'partial_rollback_failed');
    assert.equal(manifest.rollbackFailed, true);

    fs.writeFileSync(path.join(convDir, `${idB}.db`), 'new-db-b');
    const conflictRest = arch.restoreArchiveBatch({
      convDir, archiveDir, brainDir, includeBrain: false, batchName: archRes.batchName,
      checkRunning: () => false, onlineMode: true, retryOpts: { retries: 0, baseDelayMs: 0 },
    });
    assert.equal(conflictRest.ok, false);
    assert.equal(conflictRest.code, 'PARTIAL_RECOVERY_INCOMPLETE');
    assert.ok(conflictRest.failed.some((f) => f.id === idB && f.reason === 'partial-split-conflict'));

    fs.unlinkSync(path.join(convDir, `${idB}.db`));
    const cleanRest = arch.restoreArchiveBatch({
      convDir, archiveDir, brainDir, includeBrain: false, batchName: archRes.batchName,
      checkRunning: () => false, onlineMode: true, retryOpts: { retries: 0, baseDelayMs: 0 },
    });
    assert.equal(cleanRest.ok, true);
    assert.equal(fs.existsSync(path.join(convDir, `${idB}.db`)), true);
    assert.equal(fs.readFileSync(path.join(convDir, `${idB}.db`), 'utf8'), 'db-b');
    assert.equal(fs.existsSync(path.join(convDir, `${idB}.db-wal`)), true);
    assert.equal(fs.existsSync(path.join(convDir, `${idA}.db`)), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P0-1 regression: handleStorageAction awaits async steps so _archiveActionInFlight stays locked during flight and async errors are caught & redacted', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-p0-1-lock-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldIso = new Date(now - 7 * 3600 * 1000).toISOString();
    const subId = makeUuid(71);
    const mainId = makeUuid(72);
    fs.writeFileSync(path.join(convDir, `${subId}.db`), 'x'.repeat(2048));
    fs.writeFileSync(path.join(convDir, `${mainId}.db`), 'x'.repeat(2048));
    arch.saveCatalogIndex(archiveDir, {
      [subId]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [mainId]: { subagent: false, lastModifiedTime: oldIso, status: '1' },
    }, { mergeExisting: false, extraSignals: { protectedMainIds: [mainId] } });

    // 1) While runArchiveAndRestartStep awaits checkIdle, _archiveActionInFlight must stay true and reject concurrent re-entry
    let releaseIdle;
    let idleStarted;
    const idleStartedP = new Promise((resolve) => { idleStarted = resolve; });
    const idleGateP = new Promise((resolve) => { releaseIdle = resolve; });

    const upd = makeFakeUpd(tmp, { lang: 'en' });
    const firstP = handleStorageAction(
      upd,
      'archive-and-restart',
      {
        convDir, archiveDir, brainDir, now, skipUsageSnapshot: true,
        checkIdle: async () => {
          idleStarted();
          return idleGateP;
        },
      },
      { confirm: true, lang: 'en', includeBrain: false }
    );

    await idleStartedP;
    assert.equal(upd._archiveActionInFlight, true, '_archiveActionInFlight must remain locked while async step is pending');

    const concurrentRes = await handleStorageAction(
      upd,
      'archive-and-restart',
      { convDir, archiveDir, brainDir, now, skipUsageSnapshot: true },
      { confirm: true, lang: 'en', includeBrain: false }
    );
    assert.equal(concurrentRes.ok, false);
    assert.equal(concurrentRes.code, 'ARCHIVE_IN_PROGRESS');

    releaseIdle({ idle: false, runningCount: 1, domBusy: true, reason: 'busy' });
    const firstRes = await firstP;
    assert.equal(firstRes.ok, false);
    assert.equal(firstRes.code, 'HOST_BUSY');
    assert.equal(upd._archiveActionInFlight, false, '_archiveActionInFlight must be released after awaited step completes');

    // 2) Async throw inside runArchiveAndRestartStep must be caught by try/catch, redacted by sanitizeSecretText, and unlock in finally
    const secretToken = 'sk-proj-supersecret9876543210';
    const failRes = await handleStorageAction(
      upd,
      'archive-and-restart',
      {
        convDir, archiveDir, brainDir, now, skipUsageSnapshot: true,
        checkIdle: async () => {
          throw new Error(`CDP auth failed with Bearer ${secretToken}`);
        },
      },
      { confirm: true, lang: 'en', includeBrain: false }
    );
    assert.equal(failRes.ok, false);
    assert.equal(failRes.action, 'archive-and-restart');
    assert.equal(String(failRes.error || '').includes(secretToken), false, 'async rejection error must be redacted');
    assert.equal(upd._archiveActionInFlight, false, '_archiveActionInFlight must be released after async error');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P0-2 regression: evalRendererRpcOnEntry(useSend) throws on exceptionDetails and checkActiveHostIdleState fails closed on unverified responses', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-p0-2-failclosed-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldIso = new Date(now - 7 * 3600 * 1000).toISOString();
    const subId = makeUuid(81);
    const mainId = makeUuid(82);
    fs.writeFileSync(path.join(convDir, `${subId}.db`), 'x'.repeat(2048));
    fs.writeFileSync(path.join(convDir, `${mainId}.db`), 'x'.repeat(2048));
    arch.saveCatalogIndex(archiveDir, {
      [subId]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [mainId]: { subagent: false, lastModifiedTime: oldIso, status: '1' },
    }, { mergeExisting: false, extraSignals: { protectedMainIds: [mainId] } });

    const makeEntryWithSend = (sendResult) => ({
      sidebarDocument: 0,
      _rendererRpcInstalledDocGen: -1,
      session: {
        closed: false,
        send: async () => sendResult,
        evaluate: async () => '',
      },
    });

    // 1) CDP exceptionDetails under useSend: true must throw and trigger fail-closed probe-failed -> HOST_BUSY
    const excEntry = makeEntryWithSend({
      result: { type: 'object', subtype: 'error' },
      exceptionDetails: { text: 'Uncaught', exception: { description: 'ReferenceError: renderer crashed' } },
    });
    await assert.rejects(
      () => evalRendererRpcOnEntry(excEntry, 'CheckHostIdleState', {}, 2000, { useSend: true }),
      /renderer crashed/
    );
    const excUpd = makeFakeUpd(tmp, { lang: 'en' });
    excUpd.getSessions().set('local-exc', excEntry);
    const excIdle = await checkActiveHostIdleState(excUpd);
    assert.equal(excIdle.idle, false);
    assert.equal(excIdle.reason, 'probe-failed');

    const excArchRes = await handleStorageAction(
      excUpd,
      'archive-and-restart',
      { convDir, archiveDir, brainDir, now, skipUsageSnapshot: true },
      { confirm: true, lang: 'en', includeBrain: false }
    );
    assert.equal(excArchRes.ok, false);
    assert.equal(excArchRes.code, 'HOST_BUSY');
    assert.equal(fs.existsSync(path.join(convDir, `${subId}.db`)), true);

    // 2) { ok: false }, undefined, or missing boolean data.idle must trigger fail-closed probe-unverified -> HOST_BUSY
    for (const badSendRes of [
      { result: { value: { ok: false, error: 'renderer-busy-error' } } },
      { result: {} },
      { result: { value: { ok: true, data: {} } } },
    ]) {
      const badUpd = makeFakeUpd(tmp, { lang: 'en' });
      badUpd.getSessions().set('local-bad', makeEntryWithSend(badSendRes));
      const badIdle = await checkActiveHostIdleState(badUpd);
      assert.equal(badIdle.idle, false);
      assert.equal(badIdle.reason, 'probe-unverified');
    }

    const failObjUpd = makeFakeUpd(tmp, { lang: 'en' });
    failObjUpd.getSessions().set('local-bad-obj', makeEntryWithSend({ result: { value: { ok: false, error: 'not-ready' } } }));
    const failObjArchRes = await handleStorageAction(
      failObjUpd,
      'archive-and-restart',
      { convDir, archiveDir, brainDir, now, skipUsageSnapshot: true },
      { confirm: true, lang: 'en', includeBrain: false }
    );
    assert.equal(failObjArchRes.ok, false);
    assert.equal(failObjArchRes.code, 'HOST_BUSY');
    assert.equal(fs.existsSync(path.join(convDir, `${subId}.db`)), true);

    // 3) Verified { ok: true, data: { idle: true } } succeeds cleanly
    const okUpd = makeFakeUpd(tmp, { lang: 'en' });
    okUpd.getSessions().set('local-ok', makeEntryWithSend({ result: { value: { ok: true, data: { idle: true, runningCount: 0, domBusy: false } } } }));
    const okIdle = await checkActiveHostIdleState(okUpd);
    assert.equal(okIdle.idle, true);
    assert.equal(okIdle.reason, 'idle');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('online-archive regression: clearBrainScanCache refreshes brainCount/brainMb immediately after online archive/restore and fast-fail monitor handles signal/pre-exited child', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-online-brain-cache-'));
  try {
    const convDir = path.join(tmp, 'conversations');
    const brainDir = path.join(tmp, 'brain');
    const archiveDir = path.join(tmp, 'conversations_archive');
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.mkdirSync(archiveDir, { recursive: true });

    const now = Date.now();
    const oldIso = new Date(now - 7 * 3600 * 1000).toISOString();
    const subId = makeUuid(201);
    const mainId = makeUuid(202);
    for (const id of [subId, mainId]) {
      fs.writeFileSync(path.join(convDir, `${id}.db`), 'd'.repeat(2048));
      fs.mkdirSync(path.join(brainDir, id), { recursive: true });
      fs.writeFileSync(path.join(brainDir, id, 'blob.bin'), 'b'.repeat(600 * 1024));
    }
    arch.saveCatalogIndex(archiveDir, {
      [subId]: { subagent: true, parentConversationId: mainId, lastModifiedTime: oldIso, status: '1' },
      [mainId]: { subagent: false, lastModifiedTime: oldIso, status: '1' },
    }, { mergeExisting: false, extraSignals: { protectedMainIds: [mainId] } });

    // Warm _brainScanCache right before online archive (simulating pre-archive storage-health scan)
    const preScan = await scanBrainStorageAsync(brainDir, { force: true });
    assert.equal(preScan.brainCount, 2);
    assert.ok(preScan.brainMb >= 1.1, `expected preScan brainMb >= 1.1, got ${preScan.brainMb}`);

    const upd = makeFakeUpd(tmp, { lang: 'zh-CN' });
    const archRes = await handleStorageAction(
      upd,
      'archive-and-restart',
      {
        convDir,
        archiveDir,
        brainDir,
        now,
        skipUsageSnapshot: true,
        platform: 'win32',
        inHostJobObject: true,
        watcherAlive: false,
        checkIdle: async () => ({ idle: false, runningCount: 1, reason: 'running' }),
      },
      { confirm: true, lang: 'zh-CN', includeBrain: true }
    );
    assert.equal(archRes.ok, true);
    assert.equal(archRes.onlineArchive, true);
    assert.equal(archRes.brainMovedCount, 1);
    assert.equal(archRes.brainCount, 1, 'rebuildFreshStorageHealth must clear _brainScanCache and reflect post-archive brainCount immediately');
    assert.ok(archRes.brainMb < preScan.brainMb, `expected post-archive brainMb (${archRes.brainMb}) < preScan (${preScan.brainMb})`);

    // Warm cache again at brainCount=1, then online restore must immediately reflect brainCount=2
    const restRes = await handleRestoreArchiveAction(
      upd,
      { confirm: true, batchName: archRes.batchName, lang: 'zh-CN', includeBrain: true },
      {
        convDir,
        archiveDir,
        brainDir,
        now,
        platform: 'win32',
        inHostJobObject: true,
        watcherAlive: false,
        checkIdle: async () => ({ idle: false, runningCount: 1, reason: 'running' }),
      }
    );
    assert.equal(restRes.ok, true);
    assert.equal(restRes.onlineRestore, true);
    assert.equal(restRes.restoredBrainCount, 1);
    assert.equal(restRes.brainCount, 2, 'rebuildFreshStorageHealth must clear _brainScanCache and reflect post-restore brainCount immediately');

    // attachWatcherFastFailMonitor must abort immediately for pre-exited and signal-terminated children
    const preExitedMon = attachWatcherFastFailMonitor({ exitCode: 2, signalCode: null, once() {}, removeListener() {} });
    assert.equal(preExitedMon.shouldAbort(), true);
    assert.equal(preExitedMon.getState().exitCode, 2);
    preExitedMon.cleanup();

    const sigChild = new EventEmitter();
    const sigMon = attachWatcherFastFailMonitor(sigChild);
    assert.equal(sigMon.shouldAbort(), false);
    sigChild.emit('exit', null, 'SIGTERM');
    assert.equal(sigMon.shouldAbort(), true);
    sigMon.cleanup();

    // checkStorageGuardAndNotify wires allowBusyOnlineFallback=true on Win32 sidecar without watcher and false otherwise
    for (const [label, ov, expectedFlag] of [
      ['win32-sidecar', { platform: 'win32', inHostJobObject: true, watcherAlive: false }, '"allowBusyOnlineFallback":true'],
      ['win32-watcher-alive', { platform: 'win32', inHostJobObject: true, watcherAlive: true }, '"allowBusyOnlineFallback":false'],
      ['darwin', { platform: 'darwin', inHostJobObject: false, watcherAlive: false }, '"allowBusyOnlineFallback":false'],
    ]) {
      let capturedExpr = '';
      const notifyUpd = makeFakeUpd(tmp, { lang: 'zh-CN' });
      notifyUpd.isRunning = () => true;
      notifyUpd._storageGuardBannerShownAt = 0;
      notifyUpd.getSessions().set('local-0', {
        session: {
          closed: false,
          send: async (_m, params) => {
            if (params?.expression?.includes('ag-prism-storage-guard')) capturedExpr = params.expression;
            return { result: { value: { mounted: true } } };
          },
          evaluate: async () => '',
        },
      });
      const shown = await checkStorageGuardAndNotify(notifyUpd, {
        convDir,
        archiveDir,
        brainDir,
        now,
        lsMemoryMb: 5000,
        checkIdle: async () => ({ idle: true, runningCount: 0 }),
        ...ov,
      });
      assert.equal(shown.shown, true, `${label} banner should mount`);
      assert.ok(capturedExpr.includes(expectedFlag), `${label} expected ${expectedFlag} in mounted banner expression`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
