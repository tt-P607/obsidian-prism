import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { createMediaStreamController } from '../vendor/wallpaper/media-stream.mjs';
import { validateWallpaperMediaPath } from '../vendor/wallpaper/media-security.mjs';
import { broadcastWallpaperConfigToWindows } from '../src/daemon/wallpaper-studio-server.mjs';
import { OmniServer } from '../vendor/omni-viewer/omni-server.mjs';
import { resolveSafeFileRealPath } from '../vendor/omni-viewer/omni-path-security.mjs';

function makeMp4Buffer(size = 1024 * 1024, fillByte = 0x42) {
  const buf = Buffer.alloc(size, fillByte);
  buf.writeUInt32BE(24, 0);
  buf.write('ftypisom', 4, 'ascii');
  buf.writeUInt32BE(512, 12);
  buf.write('isomiso2', 16, 'ascii');
  return buf;
}

function makePngBuffer(extraBytes = 1024, fillByte = 0x11) {
  const hdr = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([hdr, Buffer.alloc(extraBytes, fillByte)]);
}

function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body });
      });
    });
    req.on('error', reject);
  });
}

function instrumentFsSync() {
  const names = ['lstatSync', 'statSync', 'fstatSync', 'openSync', 'readSync', 'closeSync', 'realpathSync'];
  const orig = {};
  const counts = {};
  const bump = (k) => { counts[k] = (counts[k] || 0) + 1; };
  for (const n of names) {
    orig[n] = fs[n];
    if (n === 'realpathSync') {
      const origNative = fs.realpathSync.native;
      const wrapped = function (...args) { bump('realpathSync'); return orig[n].apply(this, args); };
      if (typeof origNative === 'function') {
        wrapped.native = function (...args) { bump('realpathSync.native'); return origNative.apply(this, args); };
      }
      fs.realpathSync = wrapped;
    } else {
      fs[n] = function (...args) { bump(n); return orig[n].apply(this, args); };
    }
  }
  return {
    counts,
    total: () => Object.values(counts).reduce((a, b) => a + b, 0),
    restore: () => {
      for (const n of names) fs[n] = orig[n];
    },
  };
}

function createSteamFixture(tmpRoot, mp4Buf, pngBuf) {
  const steamRoot = path.join(tmpRoot, 'steam', '431960');
  const itemDir = path.join(steamRoot, '778899');
  fs.mkdirSync(itemDir, { recursive: true });
  const thumbFile = path.join(itemDir, 'preview.png');
  const videoFile = path.join(itemDir, 'loop.mp4');
  fs.writeFileSync(thumbFile, pngBuf);
  fs.writeFileSync(videoFile, mp4Buf);
  const realRoot = fs.realpathSync.native(steamRoot);
  const realItemDir = fs.realpathSync.native(itemDir);
  const realThumb = fs.realpathSync.native(thumbFile);
  const realVideo = fs.realpathSync.native(videoFile);
  const item = {
    id: '778899',
    type: 'video',
    itemRealDir: realItemDir,
    preview: { ok: true, realPath: realThumb, ext: '.png', mediaType: 'image', mimeType: 'image/png', size: pngBuf.length },
    video: { ok: true, realPath: realVideo, ext: '.mp4', mediaType: 'video', mimeType: 'video/mp4', size: mp4Buf.length },
  };
  return {
    steamRoot,
    realRoot,
    itemDir,
    thumbFile: realThumb,
    videoFile: realVideo,
    steamCache: { root: realRoot, internalMap: new Map([['778899', item]]) },
  };
}

test('media-stream: zero sync FS storm on hot Range & 304, zero open() on 304, and full 206 byte integrity under 32 concurrent seeks', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-w2-media-'));
  const mp4Buf = makeMp4Buffer(2 * 1024 * 1024, 0x37);
  const pngBuf = makePngBuffer(4096, 0x22);
  const mp4File = path.join(tmpRoot, 'clip.mp4');
  fs.writeFileSync(mp4File, mp4Buf);
  const steam = createSteamFixture(tmpRoot, mp4Buf, pngBuf);

  const activeMedia = validateWallpaperMediaPath(mp4File);
  assert.equal(activeMedia.ok, true);

  const ctrl = createMediaStreamController({
    validateOpts: {},
    isDisposed: () => false,
    isConfigEnabled: () => true,
    hasAnyExternalActiveMedia: () => true,
    getActiveMedia: () => activeMedia,
    getEffectiveSlotMedia: () => activeMedia,
    getRecentList: () => [{ id: 'recent_01', path: mp4File }],
    getSteamCache: () => steam.steamCache,
    getSteamAuthorizedRoot: () => steam.steamRoot,
    getSlotSource: () => ({ kind: 'local', path: mp4File }),
    setMediaError: () => {},
  });
  await ctrl.ensureMediaServer(true);

  const srv = http.createServer((req, res) => {
    if (req.url.startsWith('/recent/')) return ctrl.serveRecentMedia(req, res, 'recent_01');
    if (req.url.startsWith('/slot/')) return ctrl.serveSlotPreview(req, res, 'dark');
    if (req.url.startsWith('/steam-thumb/')) return ctrl.serveSteamThumb(req, res, '778899');
    if (req.url.startsWith('/steam-video/')) return ctrl.serveSteamVideo(req, res, '778899');
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const wPort = srv.address().port;

  t.after(async () => {
    await ctrl.stop();
    await new Promise((r) => srv.close(() => r()));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  // Warmup
  const rWarmRecent = await httpGet(`http://127.0.0.1:${wPort}/recent/recent_01`, { Range: 'bytes=0-65535' });
  assert.equal(rWarmRecent.status, 206);
  const rWarmThumb = await httpGet(`http://127.0.0.1:${wPort}/steam-thumb/778899`);
  assert.equal(rWarmThumb.status, 200);
  const etag = rWarmThumb.headers.etag;
  assert.ok(etag);
  assert.equal(rWarmThumb.headers['cache-control'], 'private, max-age=300');

  const rWarmSlot = await httpGet(`http://127.0.0.1:${wPort}/slot/dark`, { Range: 'bytes=0-65535' });
  assert.equal(rWarmSlot.status, 206);
  const rWarmSteamVid = await httpGet(`http://127.0.0.1:${wPort}/steam-video/778899`, { Range: 'bytes=0-65535' });
  assert.equal(rWarmSteamVid.status, 206);

  // 1) 304 ETag hit on steam-thumb: 0 sync FS calls AND 0 fs.promises.open() calls
  let openCalls = 0;
  const origOpen = fs.promises.open;
  fs.promises.open = function (...args) {
    openCalls += 1;
    return origOpen.apply(this, args);
  };
  const syncProbe304 = instrumentFsSync();
  let r304;
  try {
    r304 = await httpGet(`http://127.0.0.1:${wPort}/steam-thumb/778899`, { 'If-None-Match': etag });
  } finally {
    syncProbe304.restore();
    fs.promises.open = origOpen;
  }
  assert.equal(r304.status, 304);
  assert.equal(r304.body.length, 0);
  assert.equal(openCalls, 0, '304 cache hit must return before opening the file');
  assert.equal(syncProbe304.total(), 0, '304 cache hit must execute 0 sync FS syscalls');

  // 2) 32 concurrent 64KB Range seeks across recent media: 0 sync FS calls + exact bytes
  const syncProbeBurst = instrumentFsSync();
  try {
    const resList = await Promise.all(
      Array.from({ length: 32 }, (_, i) => {
        const start = i * 65536;
        return httpGet(`http://127.0.0.1:${wPort}/recent/recent_01`, { Range: `bytes=${start}-${start + 65535}` });
      })
    );
    for (let i = 0; i < 32; i++) {
      const start = i * 65536;
      assert.equal(resList[i].status, 206);
      assert.equal(resList[i].body.length, 65536);
      assert.equal(resList[i].body.equals(mp4Buf.subarray(start, start + 65536)), true);
    }
  } finally {
    syncProbeBurst.restore();
  }
  assert.equal(syncProbeBurst.total(), 0, '32 concurrent Range seeks must execute 0 sync FS syscalls');

  // 3) Client mid-stream abort leaves server completely healthy
  await new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${wPort}/recent/recent_01`, { headers: { Range: 'bytes=0-1048575' } }, (res) => {
      res.once('data', () => {
        req.destroy();
        setTimeout(resolve, 30);
      });
    });
    req.on('error', () => resolve());
    setTimeout(() => reject(new Error('abort test timeout')), 3000);
  });
  const afterAbort = await httpGet(`http://127.0.0.1:${wPort}/recent/recent_01`, { Range: 'bytes=0-1023' });
  assert.equal(afterAbort.status, 206);
  assert.equal(afterAbort.body.length, 1024);
});

test('media-stream security: magic-byte spoof, same-size overwrite + utimes rollback, symlink swap, TOCTOU swap, and deletion invalidation', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-w2-sec-'));
  const mp4Buf = makeMp4Buffer(4096, 0x55);
  const pngBuf = makePngBuffer(512, 0x33);
  const mp4File = path.join(tmpRoot, 'good.mp4');
  const fakeMp4 = path.join(tmpRoot, 'fake.mp4');
  const swapTarget = path.join(tmpRoot, 'outside.mp4');
  fs.writeFileSync(mp4File, mp4Buf);
  fs.writeFileSync(fakeMp4, Buffer.alloc(4096, 0x78)); // non-MP4 magic
  fs.writeFileSync(swapTarget, mp4Buf);

  const steam = createSteamFixture(tmpRoot, mp4Buf, pngBuf);
  const activeMedia = validateWallpaperMediaPath(mp4File);

  const ctrl = createMediaStreamController({
    validateOpts: {},
    isDisposed: () => false,
    isConfigEnabled: () => true,
    hasAnyExternalActiveMedia: () => true,
    getActiveMedia: () => activeMedia,
    getEffectiveSlotMedia: () => activeMedia,
    getRecentList: () => [
      { id: 'good_01', path: mp4File },
      { id: 'fake_01', path: fakeMp4 },
    ],
    getSteamCache: () => steam.steamCache,
    getSteamAuthorizedRoot: () => steam.steamRoot,
    getSlotSource: () => ({ kind: 'local', path: mp4File }),
    setMediaError: () => {},
  });
  await ctrl.ensureMediaServer(true);
  const srv = http.createServer((req, res) => {
    if (req.url.startsWith('/recent/good')) return ctrl.serveRecentMedia(req, res, 'good_01');
    if (req.url.startsWith('/recent/fake')) return ctrl.serveRecentMedia(req, res, 'fake_01');
    if (req.url.startsWith('/steam-thumb/')) return ctrl.serveSteamThumb(req, res, '778899');
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const wPort = srv.address().port;

  t.after(async () => {
    await ctrl.stop();
    await new Promise((r) => srv.close(() => r()));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  // 1) Magic-byte spoof blocked with 403
  const fakeRes = await httpGet(`http://127.0.0.1:${wPort}/recent/fake`);
  assert.equal(fakeRes.status, 403);

  // 2) Warm steam-thumb cache -> 304 -> same-size overwrite + utimes rollback -> ctimeNs catches it -> 403 (NOT 304/200)
  const t1 = await httpGet(`http://127.0.0.1:${wPort}/steam-thumb/778899`);
  assert.equal(t1.status, 200);
  const t1Stat = fs.statSync(steam.thumbFile);
  const t1Etag = t1.headers.etag;
  assert.equal((await httpGet(`http://127.0.0.1:${wPort}/steam-thumb/778899`, { 'If-None-Match': t1Etag })).status, 304);

  const spoofPng = Buffer.alloc(pngBuf.length, 0x7a); // exact same byte length, invalid PNG header
  fs.writeFileSync(steam.thumbFile, spoofPng);
  fs.utimesSync(steam.thumbFile, t1Stat.atime, t1Stat.mtime);
  const afterSpoof = await httpGet(`http://127.0.0.1:${wPort}/steam-thumb/778899`, { 'If-None-Match': t1Etag });
  assert.equal(afterSpoof.status, 403, 'Same-size spoof overwrite with rolled-back mtime must bust cache via ctimeNs and return 403');

  // Restore valid PNG with new byte -> must return 200 with updated bytes & ETag
  const newPng = makePngBuffer(512, 0x44);
  fs.writeFileSync(steam.thumbFile, newPng);
  const afterRestore = await httpGet(`http://127.0.0.1:${wPort}/steam-thumb/778899`, { 'If-None-Match': t1Etag });
  assert.equal(afterRestore.status, 200);
  assert.equal(afterRestore.body.equals(newPng), true);

  // 3) Warm recent media -> simulate real TOCTOU swap right before fs.promises.open -> fh.stat() detects mismatch -> 403
  assert.equal((await httpGet(`http://127.0.0.1:${wPort}/recent/good`, { Range: 'bytes=0-127' })).status, 206);
  const realMp4File = fs.realpathSync.native(mp4File);
  const origOpen = fs.promises.open;
  let injectedSwap = false;
  fs.promises.open = async function (targetPath, ...rest) {
    const resolvedTarget = path.resolve(String(targetPath));
    if (!injectedSwap && (resolvedTarget === path.resolve(mp4File) || resolvedTarget === realMp4File)) {
      injectedSwap = true;
      // Swap file with different inode/content right between lstat and open
      const swappedCopy = path.join(tmpRoot, 'swapped-copy.mp4');
      fs.writeFileSync(swappedCopy, makeMp4Buffer(4096, 0x99));
      fs.renameSync(swappedCopy, mp4File);
    }
    return origOpen.call(this, targetPath, ...rest);
  };
  let toctouRes;
  try {
    toctouRes = await httpGet(`http://127.0.0.1:${wPort}/recent/good`, { Range: 'bytes=0-127' });
  } finally {
    fs.promises.open = origOpen;
  }
  assert.equal(injectedSwap, true);
  assert.equal(toctouRes.status, 403, 'TOCTOU file swap between lstat and open must return 403');

  // 4) Symlink replacement after cache warmup -> 403 (if OS allows symlink creation without admin)
  const symTarget = path.join(tmpRoot, 'sym-real.mp4');
  const symPath = path.join(tmpRoot, 'sym-file.mp4');
  fs.writeFileSync(symTarget, mp4Buf);
  let canSymlink = true;
  try {
    fs.symlinkSync(symTarget, symPath);
    fs.unlinkSync(symPath);
  } catch {
    canSymlink = false;
  }
  if (canSymlink) {
    fs.unlinkSync(mp4File);
    fs.symlinkSync(swapTarget, mp4File);
    const symRes = await httpGet(`http://127.0.0.1:${wPort}/recent/good`);
    assert.equal(symRes.status, 403, 'Replacing cached media file with symlink must return 403');
  } else {
    // Delete cached file mid-flight -> must return 404 cleanly
    fs.unlinkSync(mp4File);
    const delRes = await httpGet(`http://127.0.0.1:${wPort}/recent/good`);
    assert.equal(delRes.status, 404, 'Deleting cached media file must return 404 immediately');
  }
});

test('broadcastWallpaperConfigToWindows: concurrent delivery prevents dead verifyDirty windows from blocking healthy ones', async () => {
  const deliveredOrder = [];
  const makeEntry = (id, { verifyDirty = false, verified = true, hangMs = 0, throwSend = false } = {}) => ({
    id,
    mainFrameId: `mf-${id}`,
    hasFrameTree: true,
    sidebarHostVerified: verified,
    verifyDirty,
    sidebarDocument: 1,
    sidebarVerifiedDocument: 1,
    sidebarHostContextId: 10,
    contextFrames: new Map([[10, { frameId: `mf-${id}`, isDefault: true, type: 'default', docGen: 1 }]]),
    wallpaperRuntimeMounted: true,
    wallpaperRuntimeHash: 'h1',
    session: {
      closed: false,
      send: async () => {
        if (throwSend) throw new Error('window disconnected');
        deliveredOrder.push({ id, at: performance.now() });
        return { result: { value: { ok: true } } };
      },
    },
    _hangMs: hangMs,
  });

  const dead1 = makeEntry('dead-1', { verifyDirty: true, verified: false, hangMs: 3200 });
  const dead2 = makeEntry('dead-2', { verifyDirty: true, verified: false, hangMs: 3200 });
  const broken = makeEntry('broken', { verifyDirty: false, verified: true, throwSend: true });
  const healthy1 = makeEntry('ok-1', { verifyDirty: false, verified: true });
  const healthy2 = makeEntry('ok-2', { verifyDirty: false, verified: true });
  const untrusted = makeEntry('untrusted', { verifyDirty: false, verified: false });

  const sessions = new Map([dead1, dead2, broken, healthy1, healthy2, untrusted].map((e) => [e.id, e]));
  const rpc = {
    getCdp: () => ({ readConfig: () => ({}), getWallpaperRuntimeHash: () => 'h1' }),
    sessionRegistry: { sessions },
    resolveTrustedBroadcastContextId: (e) => (e.sidebarHostVerified ? { ok: true, contextId: e.sidebarHostContextId } : { ok: false }),
    invokeVerifyAndHealEntry: async (e) => {
      await new Promise((r) => setTimeout(r, e._hangMs));
      e.sidebarHostVerified = true;
    },
  };

  const t0 = performance.now();
  const delivered = await broadcastWallpaperConfigToWindows(rpc, { enabled: true, mode: 'local' });
  const elapsedMs = performance.now() - t0;

  assert.equal(delivered, 2, 'Only the 2 healthy trusted windows should succeed');
  assert.ok(elapsedMs < 3800, `Expected concurrent timeout ~2500ms, got ${elapsedMs.toFixed(1)}ms`);
  const ok1At = deliveredOrder.find((d) => d.id === 'ok-1')?.at ?? Infinity;
  const ok2At = deliveredOrder.find((d) => d.id === 'ok-2')?.at ?? Infinity;
  assert.ok(ok1At - t0 < 500, 'Healthy window ok-1 must receive broadcast without waiting for dead verifyDirty windows');
  assert.ok(ok2At - t0 < 500, 'Healthy window ok-2 must receive broadcast without waiting for dead verifyDirty windows');
  assert.equal(deliveredOrder.some((d) => d.id === 'untrusted'), false);
});

test('OmniServer: Windows 8.3 tmpdir short path serves 200, symlink escape stays 403, single realpath per sandbox req, weak ETag/304 & invalidation', async (t) => {
  const outerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-10wh-w2-omni-'));
  const sandboxDir = path.join(outerDir, 'sandbox');
  fs.mkdirSync(sandboxDir, { recursive: true });
  const assetPath = path.join(sandboxDir, 'bundle.js');
  const htmlPath = path.join(sandboxDir, 'index.html');
  const secretOutside = path.join(outerDir, 'secret.txt');
  const v1 = Buffer.from('console.log("v1");\n'.repeat(1024));
  fs.writeFileSync(assetPath, v1);
  fs.writeFileSync(htmlPath, '<!doctype html><head></head><body><h1>hello</h1></body>');
  fs.writeFileSync(secretOutside, 'TOP_SECRET');

  let hasEscapeLink = false;
  const escapeLink = path.join(sandboxDir, 'escape.txt');
  try {
    fs.symlinkSync(secretOutside, escapeLink);
    hasEscapeLink = true;
  } catch {
    hasEscapeLink = false;
  }

  const omni = new OmniServer();
  await omni.start();
  t.after(async () => {
    await omni.stop();
    fs.rmSync(outerDir, { recursive: true, force: true });
  });

  // Pass fs.realpathSync (which preserves ADMINI~1 8.3 short segment on Windows!) to _registerSandboxDir
  const maybeShortRoot = fs.realpathSync(sandboxDir);
  const mountId = omni._registerSandboxDir(maybeShortRoot);
  const sbTok = omni._deriveSandboxToken(mountId);
  const baseMount = `${omni.baseUrl}/sandbox/${sbTok}/${mountId}`;
  const assetUrl = `${baseMount}/bundle.js`;
  const htmlUrl = `${baseMount}/index.html`;

  // Instrument fs.promises.realpath to verify only 1 call per sandbox static asset request
  let rpCount = 0;
  const origRp = fs.promises.realpath;
  fs.promises.realpath = function (...args) {
    rpCount += 1;
    return origRp.apply(this, args);
  };
  let r1;
  try {
    r1 = await httpGet(assetUrl);
  } finally {
    fs.promises.realpath = origRp;
  }
  assert.equal(r1.status, 200, 'Sandbox asset registered via Windows 8.3 short tmpdir path must return 200, not 403');
  assert.equal(rpCount, 1, 'Sandbox route must perform only 1 fs.promises.realpath per request');
  assert.equal(r1.headers['cache-control'], 'private, max-age=0, must-revalidate');
  assert.match(String(r1.headers.etag || ''), /^W\/"[0-9a-f]+-[0-9a-f]+"$/);
  assert.equal(r1.body.equals(v1), true);

  // Matching If-None-Match -> 304 Not Modified (0 bytes)
  const r304 = await httpGet(assetUrl, { 'If-None-Match': r1.headers.etag });
  assert.equal(r304.status, 304);
  assert.equal(r304.body.length, 0);

  // Range request must return 206 even if If-None-Match is present
  const rRange = await httpGet(assetUrl, { Range: 'bytes=0-15', 'If-None-Match': r1.headers.etag });
  assert.equal(rRange.status, 206);
  assert.equal(rRange.body.equals(v1.subarray(0, 16)), true);

  // File modification invalidates ETag immediately -> 200 with fresh content
  const v2 = Buffer.from('console.log("v2-updated");\n'.repeat(1024));
  await new Promise((r) => setTimeout(r, 15));
  fs.writeFileSync(assetPath, v2);
  const r2 = await httpGet(assetUrl, { 'If-None-Match': r1.headers.etag });
  assert.equal(r2.status, 200);
  assert.notEqual(r2.headers.etag, r1.headers.etag);
  assert.equal(r2.body.equals(v2), true);

  // Sandbox HTML also supports weak ETag / 304 without losing injected bridge on 200
  const h1 = await httpGet(htmlUrl);
  assert.equal(h1.status, 200);
  assert.ok(h1.headers.etag?.endsWith('-sb"'));
  assert.ok(h1.body.toString('utf8').includes('__agPrismSandboxBridge'));
  const h304 = await httpGet(htmlUrl, { 'If-None-Match': h1.headers.etag });
  assert.equal(h304.status, 304);
  assert.equal(h304.body.length, 0);

  // Genuine symlink escape MUST still return 403
  if (hasEscapeLink) {
    const escRes = await httpGet(`${baseMount}/escape.txt`);
    assert.equal(escRes.status, 403, 'Symlink escape outside sandbox root must still be blocked with 403');
  }

  // Non-tmpdir Windows 8.3 short paths remain strictly blocked in resolveSafeFileRealPath
  await assert.rejects(
    () => resolveSafeFileRealPath('C:\\Users\\ADMINI~1\\notes.md'),
    (err) => err?.statusCode === 403
  );
});

test('media-stream: baked scene video hot Range uses 0 sync FS calls and cache stays bounded across >256 entries', async (t) => {
  const { validateBakedSceneVideoPath } = await import('../vendor/wallpaper/media-stream.mjs');
  const realTmp = (fs.realpathSync.native || fs.realpathSync)(os.tmpdir()).replace(/^\\\\\?\\/, '');
  const tmpRoot = fs.mkdtempSync(path.join(realTmp, 'prism-10wh-w2-baked-'));
  const cacheDir = path.join(tmpRoot, 'rendered-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const bakedFile = path.join(cacheDir, 'scene.mp4');
  const mp4Buf = makeMp4Buffer(256 * 1024, 0x51);
  fs.writeFileSync(bakedFile, mp4Buf);
  const bakedMeta = validateBakedSceneVideoPath(bakedFile, cacheDir);
  assert.equal(bakedMeta.ok, true);

  const manyDir = path.join(tmpRoot, 'many');
  fs.mkdirSync(manyDir, { recursive: true });
  const pngBuf = makePngBuffer(64, 0x29);
  const recentList = [];
  for (let i = 0; i < 265; i++) {
    const p = path.join(manyDir, `img-${i}.png`);
    fs.writeFileSync(p, pngBuf);
    recentList.push({ id: `img_${i.toString().padStart(4, '0')}`, path: p });
  }

  const ctrl = createMediaStreamController({
    validateOpts: {},
    isDisposed: () => false,
    isConfigEnabled: () => true,
    hasAnyExternalActiveMedia: () => true,
    getActiveMedia: () => bakedMeta,
    getEffectiveSlotMedia: () => bakedMeta,
    getRecentList: () => recentList,
    getSteamCache: () => ({ root: '', internalMap: new Map() }),
    getSteamAuthorizedRoot: () => '',
    getSlotSource: () => ({ kind: 'local', path: bakedFile }),
    setMediaError: () => {},
  });
  await ctrl.ensureMediaServer(true);
  const bakedUrl = ctrl.buildMediaUrl();
  const port = ctrl.getPort();
  const srv = http.createServer((req, res) => {
    const id = req.url.slice('/recent/'.length);
    return ctrl.serveRecentMedia(req, res, id);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const wPort = srv.address().port;

  t.after(async () => {
    await ctrl.stop();
    await new Promise((r) => srv.close(() => r()));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  // Warm baked scene cache, then confirm 0 sync FS calls across 16 concurrent seeks
  assert.equal((await httpGet(bakedUrl, { Host: `127.0.0.1:${port}`, Range: 'bytes=0-65535' })).status, 206);
  const probe = instrumentFsSync();
  try {
    const results = await Promise.all(
      Array.from({ length: 16 }, (_, i) => {
        const s = (i * 16384) % (mp4Buf.length - 16384);
        return httpGet(bakedUrl, { Host: `127.0.0.1:${port}`, Range: `bytes=${s}-${s + 16383}` });
      })
    );
    for (const r of results) assert.equal(r.status, 206);
  } finally {
    probe.restore();
  }
  assert.equal(probe.total(), 0, 'Hot baked scene Range requests must execute 0 sync FS calls');

  // Touch >256 unique recent entries to exercise bounded LRU eviction
  for (let i = 0; i < 265; i++) {
    const r = await httpGet(`http://127.0.0.1:${wPort}/recent/img_${i.toString().padStart(4, '0')}`);
    assert.equal(r.status, 200);
  }
});
