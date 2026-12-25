// Obsidian Prism — Preserve original local paths for dropped, picked, and pasted media.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    const api = factory();
    for (const o of [root, typeof window !== 'undefined' ? window : null]) {
      try { if (o) o.__agPrismOriginalMediaPaths = api; } catch {}
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const SEND = '/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage';
  const SAVE = '/exa.language_server_pb.LanguageServerService/SaveMediaAsArtifact';
  const DEL = '/exa.language_server_pb.LanguageServerService/DeleteMediaArtifact';
  const BINDING = '__agPrismMediaOriginCall';
  const RESOLVE_KEY = '__agPrismMediaOriginResolve';
  const CLEANUP_KEY = '__agPrismOriginalMediaPathsCleanup';
  const HEADER = '[\u9644\u4ef6\u539f\u8def\u5f84]';
  const MAX_HISTORY = 240;
  const CHUNK_BYTES = 245760;
  const MAX_PASTE_BYTES = 32 * 1024 * 1024;
  const WAIT_SAVE_MS = 2500;
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isTempArtifactUri = (u) => typeof u === 'string' && (!u || /(?:^|[\\/])\.user_uploaded(?:[\\/]|$)/i.test(u));

  function extractOriginalPath(win, file) {
    if (!file) return '';
    try {
      const p = win?.electronNative?.getPathForFile?.(file) || file.path || '';
      return typeof p === 'string' ? p.trim() : '';
    } catch {
      return '';
    }
  }

  function mediaGroup(mime) {
    const m = String(mime || '').toLowerCase();
    if (m.startsWith('image/')) return 'image';
    if (m.startsWith('video/')) return 'video';
    if (m.startsWith('audio/')) return 'audio';
    return 'other';
  }

  function bytesToBase64(win, u8) {
    const btoaFn = win?.btoa || globalThis.btoa;
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + 0x8000)));
    }
    return btoaFn(bin);
  }

  function fallbackName(mime) {
    const m = String(mime || '').split(';')[0].trim().toLowerCase();
    const ext = m === 'image/jpeg' ? 'jpg' : (m.split('/')[1] || 'png').replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
    return `paste.${ext}`;
  }

  function alreadyHasHeader(items) {
    return Array.isArray(items) && items.some((it) => typeof it?.text === 'string' && it.text.includes(HEADER));
  }

  function formatPathAnnotation(pairs, hasExistingItems) {
    if (!Array.isArray(pairs) || pairs.length === 0) return null;
    const lines = pairs.map((p) => '- ' + (p.label || 'file') + ' -> ' + p.path);
    return { text: (hasExistingItems ? '\n\n' : '') + HEADER + '\n' + lines.join('\n') };
  }

  function install(win) {
    const page = new win.URL(win.location.href);
    if (win.top !== win || !['http:', 'https:'].includes(page.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(page.hostname)) return null;

    const socketUrl = `${page.protocol === 'https:' ? 'wss:' : 'ws:'}//${page.host}/connect-websocket`;
    const socket = win.WebSocket?.prototype;
    const originalSend = socket?.send;
    const originalFetch = win.fetch;
    const decoder = new win.TextDecoder('utf-8', { fatal: true });
    const encoder = new win.TextEncoder();
    const doc = win.document;

    let active = true;
    let seq = 0;
    const rpcPending = new Map();
    const captured = [];
    const byArtifactUri = new Map();
    const pendingSaveByStream = new Map();
    const observedSockets = typeof win.WeakSet === 'function' ? new win.WeakSet() : new Set();

    win[RESOLVE_KEY] = (id, res) => {
      const slot = rpcPending.get(id);
      if (!slot) return;
      rpcPending.delete(id);
      win.clearTimeout?.(slot.t);
      slot.r(res || { ok: false, error: 'empty' });
    };

    function callDaemon(action, payload, timeoutMs = 15000) {
      if (!active || typeof win[BINDING] !== 'function') return Promise.resolve({ ok: false, error: 'offline' });
      const id = ++seq;
      return new win.Promise((resolve) => {
        const t = win.setTimeout?.(() => {
          rpcPending.delete(id);
          resolve({ ok: false, error: 'timeout' });
        }, timeoutMs);
        rpcPending.set(id, { r: resolve, t });
        try {
          win[BINDING](JSON.stringify({ id, action, payload }));
        } catch (err) {
          win.clearTimeout?.(t);
          rpcPending.delete(id);
          resolve({ ok: false, error: String(err?.message || err) });
        }
      });
    }

    async function persistPastedBlob(file) {
      if (!active || !file || file.size <= 0 || file.size > MAX_PASTE_BYTES) return '';
      const ab = await file.arrayBuffer();
      if (!active) return '';
      const bytes = new win.Uint8Array(ab);
      if (bytes.length <= CHUNK_BYTES) {
        const res = await callDaemon('save-pasted', {
          mimeType: file.type || '',
          fileName: file.name || fallbackName(file.type),
          bytesBase64: bytesToBase64(win, bytes),
        });
        return res?.ok && typeof res.path === 'string' ? res.path : '';
      }
      const uploadId = `u_${Date.now()}_${++seq}`;
      const beginRes = await callDaemon('stage-begin', {
        uploadId,
        mimeType: file.type || '',
        fileName: file.name || fallbackName(file.type),
        expectedBytes: bytes.length,
      });
      if (!beginRes?.ok) return '';
      for (let off = 0, part = 0; off < bytes.length; off += CHUNK_BYTES, part += 1) {
        if (!active) {
          void callDaemon('stage-abort', { uploadId });
          return '';
        }
        const chunkRes = await callDaemon('stage-chunk', {
          uploadId,
          seq: part,
          bytesBase64: bytesToBase64(win, bytes.subarray(off, Math.min(bytes.length, off + CHUNK_BYTES))),
        });
        if (!chunkRes?.ok) {
          void callDaemon('stage-abort', { uploadId });
          return '';
        }
      }
      const finRes = await callDaemon('stage-commit', { uploadId }, 30000);
      return finRes?.ok && typeof finRes.path === 'string' ? finRes.path : '';
    }

    function pushEntry(entry) {
      captured.push(entry);
      while (captured.length > MAX_HISTORY) {
        const dropped = captured.shift();
        if (dropped?.artifactUri) byArtifactUri.delete(dropped.artifactUri);
      }
    }

    function bindArtifactUri(uri, entry) {
      if (!uri || !entry) return;
      entry.artifactUri = uri;
      entry.bound = true;
      if (entry.deleted) {
        byArtifactUri.delete(uri);
        return;
      }
      if (byArtifactUri.has(uri)) byArtifactUri.delete(uri);
      byArtifactUri.set(uri, entry);
      while (byArtifactUri.size > MAX_HISTORY) {
        const oldestKey = byArtifactUri.keys().next().value;
        if (oldestKey === undefined) break;
        byArtifactUri.delete(oldestKey);
      }
    }

    function captureFiles(fileList, allowBlobPersist) {
      if (!active || !fileList) return;
      for (let i = 0; i < fileList.length; i += 1) {
        const f = fileList[i];
        if (!f) continue;
        const direct = extractOriginalPath(win, f);
        if (direct) {
          pushEntry({
            fileName: f.name || '',
            group: mediaGroup(f.type),
            path: direct,
            managedPasted: false,
            savePromise: null,
            artifactUri: '',
            claimed: false,
            bound: false,
            deleted: false,
            consumed: false,
          });
        } else if (allowBlobPersist && f.size > 0 && f.size <= MAX_PASTE_BYTES) {
          const entry = {
            fileName: f.name || fallbackName(f.type),
            group: mediaGroup(f.type),
            path: '',
            managedPasted: true,
            savePromise: null,
            artifactUri: '',
            claimed: false,
            bound: false,
            deleted: false,
            consumed: false,
          };
          entry.savePromise = persistPastedBlob(f).then((savedPath) => {
            entry.savePromise = null;
            if (savedPath) {
              if (entry.deleted || !active) {
                void callDaemon('delete-pasted', { path: savedPath });
              } else {
                entry.path = savedPath;
              }
            }
            return savedPath;
          }).catch(() => {
            entry.savePromise = null;
            return '';
          });
          pushEntry(entry);
        }
      }
    }

    function matchForSave(media) {
      if (!isObj(media)) return null;
      if (typeof media.uri === 'string' && media.uri && !isTempArtifactUri(media.uri)) {
        const existing = captured.find((e) => !e.deleted && !e.bound && !e.claimed && e.path === media.uri);
        if (existing) {
          existing.claimed = true;
          return existing;
        }
        const synthetic = {
          fileName: media.description || media.displayName || '',
          group: mediaGroup(media.mimeType),
          path: media.uri,
          managedPasted: false,
          savePromise: null,
          artifactUri: '',
          claimed: true,
          bound: false,
          deleted: false,
          consumed: false,
        };
        pushEntry(synthetic);
        return synthetic;
      }
      const desc = typeof media.description === 'string' ? media.description : '';
      const grp = mediaGroup(media.mimeType);
      const match =
        captured.find((e) => !e.deleted && !e.bound && !e.claimed && desc && e.fileName === desc && (!grp || e.group === grp || e.group === 'image')) ||
        captured.find((e) => !e.deleted && !e.bound && !e.claimed && desc && e.fileName === desc);
      if (match) match.claimed = true;
      return match || null;
    }

    function handleDeleteUri(uri) {
      if (typeof uri !== 'string' || !uri) return;
      const entry = byArtifactUri.get(uri);
      if (!entry) return;
      byArtifactUri.delete(uri);
      entry.deleted = true;
      if (entry.managedPasted && entry.path && !entry.consumed) {
        const p = entry.path;
        entry.path = '';
        void callDaemon('delete-pasted', { path: p });
      }
    }

    function resolveEntryForMedia(m) {
      if (!isObj(m)) return null;
      if (typeof m.uri === 'string' && m.uri && byArtifactUri.has(m.uri)) {
        const e = byArtifactUri.get(m.uri);
        return e && !e.deleted ? e : null;
      }
      const desc = typeof m.description === 'string' ? m.description : '';
      const match = captured.find((e) => !e.deleted && !e.consumed && (!desc || e.fileName === desc));
      return match || null;
    }

    function collectPendingForMedia(mediaList) {
      const pending = [];
      for (const m of mediaList) {
        const entry = resolveEntryForMedia(m);
        if (entry?.savePromise) pending.push(entry.savePromise);
      }
      return pending;
    }

    function buildEnrichedPayload(request) {
      if (!isObj(request) || !Array.isArray(request.media) || request.media.length === 0) return request;
      if (Array.isArray(request.items) && request.items.some((it) => it?.item?.slashCommand?.info?.name === 'compact')) return request;
      if (alreadyHasHeader(request.items)) return request;

      const pairs = [];
      const seenPaths = new Set();
      for (const m of request.media) {
        const entry = resolveEntryForMedia(m);
        let p = entry?.path || '';
        if (!p && typeof m?.uri === 'string' && m.uri && !isTempArtifactUri(m.uri)) {
          p = m.uri;
        }
        if (!p || seenPaths.has(p)) continue;
        seenPaths.add(p);
        if (entry) entry.consumed = true;
        const label = (typeof m?.description === 'string' && m.description) || entry?.fileName || p.split(/[\\/]/).pop() || 'file';
        pairs.push({ label, path: p });
      }
      if (pairs.length === 0) return request;

      const existingItems = Array.isArray(request.items) ? request.items : [];
      const block = formatPathAnnotation(pairs, existingItems.length > 0);
      if (!block) return request;
      return {
        ...request,
        items: [...existingItems, block],
      };
    }

    function onSocketMessage(ev) {
      if (!active || typeof ev?.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data);
        if (!msg?.streamId) return;
        const tracked = pendingSaveByStream.get(msg.streamId);
        if (!tracked) return;
        if (msg.type === 'data' && typeof msg.payload?.uri === 'string' && msg.payload.uri) {
          bindArtifactUri(msg.payload.uri, tracked);
          pendingSaveByStream.delete(msg.streamId);
        } else if (msg.type === 'end') {
          if (!tracked.bound) tracked.claimed = false;
          pendingSaveByStream.delete(msg.streamId);
        }
      } catch {}
    }

    function observeSocket(ws) {
      if (!ws || observedSockets.has(ws) || typeof ws.addEventListener !== 'function') return;
      observedSockets.add(ws);
      try { ws.addEventListener('message', onSocketMessage); } catch {}
    }

    function onDrop(ev) {
      if (active && ev?.dataTransfer?.files?.length) captureFiles(ev.dataTransfer.files, false);
    }

    function onChange(ev) {
      const t = ev?.target;
      if (active && t?.tagName === 'INPUT' && t.type === 'file' && t.files?.length) {
        captureFiles(t.files, false);
      }
    }

    function onPaste(ev) {
      if (!active || !ev?.clipboardData) return;
      const cd = ev.clipboardData;
      if (cd.files && cd.files.length > 0) {
        captureFiles(cd.files, true);
        return;
      }
      const items = cd.items;
      if (!items || !items.length) return;
      const picked = [];
      for (let i = 0; i < items.length; i += 1) {
        const it = items[i];
        if (it?.kind === 'file' && !it.webkitGetAsEntry?.()?.isDirectory) {
          const f = it.getAsFile?.();
          if (f) picked.push(f);
        }
      }
      if (picked.length > 0) captureFiles(picked, true);
    }

    win.addEventListener?.('drop', onDrop, true);
    doc?.addEventListener?.('change', onChange, true);
    doc?.addEventListener?.('paste', onPaste, true);

    function send(...args) {
      const data = args[0];
      if (active && typeof data === 'string' && this.url === socketUrl) {
        try {
          if (data.includes(SAVE) || data.includes(DEL) || data.includes(SEND)) {
            observeSocket(this);
            const frame = JSON.parse(data);
            if (frame?.type === 'start' && frame.stream === false) {
              if (frame.procedure === SAVE) {
                const matched = matchForSave(frame.payload?.media);
                if (matched && frame.streamId) pendingSaveByStream.set(frame.streamId, matched);
              } else if (frame.procedure === DEL) {
                handleDeleteUri(frame.payload?.uri);
              } else if (frame.procedure === SEND && Array.isArray(frame.payload?.media) && frame.payload.media.length > 0) {
                const pending = collectPendingForMedia(frame.payload.media);
                if (pending.length > 0) {
                  const self = this;
                  win.Promise.race([
                    win.Promise.allSettled(pending),
                    new win.Promise((r) => win.setTimeout?.(r, WAIT_SAVE_MS)),
                  ]).then(() => {
                    if (self.readyState !== undefined && self.readyState !== 1) return;
                    try {
                      const nextPayload = active ? buildEnrichedPayload(frame.payload) : frame.payload;
                      const out = nextPayload !== frame.payload ? JSON.stringify({ ...frame, payload: nextPayload }) : data;
                      Reflect.apply(originalSend, self, [out, ...args.slice(1)]);
                    } catch {
                      try { Reflect.apply(originalSend, self, args); } catch {}
                    }
                  });
                  return;
                }
                const nextPayload = buildEnrichedPayload(frame.payload);
                if (nextPayload !== frame.payload) args[0] = JSON.stringify({ ...frame, payload: nextPayload });
              }
            }
          }
        } catch {}
      }
      return Reflect.apply(originalSend, this, args);
    }

    function wrappedFetch(...args) {
      const [input, init] = args;
      if (active && init?.method === 'POST' && init.body instanceof win.Uint8Array &&
          (typeof input === 'string' || input instanceof win.URL)) {
        try {
          const url = new win.URL(input, page);
          const ct = new win.Headers(init.headers).get('content-type');
          if (url.origin === page.origin && !url.search && ct === 'application/grpc-web+json' &&
              (url.pathname === SAVE || url.pathname === DEL || url.pathname === SEND)) {
            const body = init.body;
            const header = new win.DataView(body.buffer, body.byteOffset, body.byteLength);
            if (body.length > 5 && body[0] === 0 && header.getUint32(1) === body.length - 5) {
              const payload = JSON.parse(decoder.decode(body.subarray(5)));
              if (url.pathname === SAVE) {
                const matched = matchForSave(payload?.media);
                const respP = Reflect.apply(originalFetch, this, args);
                if (matched && typeof respP?.then === 'function') {
                  void respP.then(async (resp) => {
                    try {
                      const buf = new win.Uint8Array(await resp.clone().arrayBuffer());
                      if (buf.length > 5 && buf[0] === 0) {
                        const len = new win.DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(1);
                        if (5 + len <= buf.length) {
                          const msg = JSON.parse(decoder.decode(buf.subarray(5, 5 + len)));
                          if (typeof msg?.uri === 'string' && msg.uri) bindArtifactUri(msg.uri, matched);
                        }
                      }
                    } catch {}
                  }).catch(() => {});
                }
                return respP;
              }
              if (url.pathname === DEL) {
                handleDeleteUri(payload?.uri);
              } else if (url.pathname === SEND && Array.isArray(payload?.media) && payload.media.length > 0) {
                const reframe = (next) => {
                  const json = encoder.encode(JSON.stringify(next));
                  const out = new win.Uint8Array(5 + json.length);
                  new win.DataView(out.buffer).setUint32(1, json.length);
                  out.set(json, 5);
                  return { ...init, body: out };
                };
                const pending = collectPendingForMedia(payload.media);
                if (pending.length > 0) {
                  return win.Promise.race([
                    win.Promise.allSettled(pending),
                    new win.Promise((r) => win.setTimeout?.(r, WAIT_SAVE_MS)),
                  ]).then(() => {
                    const updated = active ? buildEnrichedPayload(payload) : payload;
                    const nextArgs = updated !== payload ? [input, reframe(updated)] : args;
                    return Reflect.apply(originalFetch, this, nextArgs);
                  });
                }
                const updated = buildEnrichedPayload(payload);
                if (updated !== payload) args[1] = reframe(updated);
              }
            }
          }
        } catch {}
      }
      return Reflect.apply(originalFetch, this, args);
    }

    if (typeof originalSend === 'function') {
      try { socket.send = send; } catch {}
    }
    if (typeof originalFetch === 'function') {
      try { win.fetch = wrappedFetch; } catch {}
    }

    return () => {
      active = false;
      win.removeEventListener?.('drop', onDrop, true);
      doc?.removeEventListener?.('change', onChange, true);
      doc?.removeEventListener?.('paste', onPaste, true);
      for (const slot of rpcPending.values()) win.clearTimeout?.(slot.t);
      rpcPending.clear();
      pendingSaveByStream.clear();
      byArtifactUri.clear();
      captured.length = 0;
      try { delete win[RESOLVE_KEY]; } catch {}
      try { if (socket?.send === send) socket.send = originalSend; } catch {}
      try { if (win.fetch === wrappedFetch) win.fetch = originalFetch; } catch {}
    };
  }

  let bootHold = false;

  function armBootHold() {
    bootHold = true;
  }

  function uninstall(win) {
    bootHold = false;
    const h = win || globalThis;
    const p = h?.[CLEANUP_KEY] || globalThis[CLEANUP_KEY];
    if (typeof p === 'function') try { p(); } catch {}
    for (const o of [h, globalThis]) try { if (o && CLEANUP_KEY in o) delete o[CLEANUP_KEY]; } catch {}
  }

  function sync(enabled, win) {
    const h = win || (typeof window !== 'undefined' ? window : globalThis);
    if (!enabled) return uninstall(h), false;
    if (typeof h?.[CLEANUP_KEY] === 'function') return true;
    const dispose = install(h);
    if (typeof dispose !== 'function') return false;
    const cleanup = () => {
      if (bootHold) {
        bootHold = false;
        Promise.resolve().then(() => {
          if (h?.[CLEANUP_KEY] === cleanup) {
            try { (globalThis.__agCsCleanups = globalThis.__agCsCleanups || []).push(cleanup); } catch {}
          }
        });
        return;
      }
      try { dispose(); } catch {}
      for (const o of [h, globalThis]) try { if (o?.[CLEANUP_KEY] === cleanup) delete o[CLEANUP_KEY]; } catch {}
    };
    for (const o of [h, globalThis]) try { if (o) o[CLEANUP_KEY] = cleanup; } catch {}
    try { (globalThis.__agCsCleanups = globalThis.__agCsCleanups || []).push(cleanup); } catch {}
    return true;
  }

  return {
    extractOriginalPath,
    alreadyHasHeader,
    formatPathAnnotation,
    install,
    sync,
    uninstall,
    armBootHold,
  };
});
