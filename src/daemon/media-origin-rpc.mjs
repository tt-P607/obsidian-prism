// 原始媒体路径 / 剪贴板高清原图落盘 CDP Binding RPC 处理器（L3）
import { MEDIA_ORIGIN_BINDING, MEDIA_ORIGIN_MAX_PAYLOAD_BYTES, MEDIA_ORIGIN_ALLOWED_ACTIONS } from './constants.mjs';
import { formatJsonArgForEval, serializeJsonForEval } from './fs-atomic.mjs';
import {
  MEDIA_ORIGIN_MAX_FILE_BYTES,
  resolveMediaOriginBaseDir,
  resolveMediaOriginRetentionDays,
  savePastedMediaBuffer,
  deleteManagedPastedMedia,
  pruneExpiredPastedMediaAsync,
  createPastedStagingStore,
} from './media-origin-store.mjs';

const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const DEFAULT_STAGING = createPastedStagingStore();
let _lastOpportunisticPruneAt = 0;

function decodeStrictBase64(b64, maxBytes = MEDIA_ORIGIN_MAX_FILE_BYTES) {
  if (typeof b64 !== 'string' || !b64.length) return null;
  const clean = b64.trim();
  if (clean.length > Math.ceil((maxBytes * 4) / 3) + 8) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) return null;
  try {
    const buf = Buffer.from(clean, 'base64');
    return buf.length > 0 && buf.length <= maxBytes ? buf : null;
  } catch {
    return null;
  }
}

export function createMediaOriginHandler({ staging = createPastedStagingStore(), now = Date.now } = {}) {
  return async function handleMediaOriginBinding(
    rpc,
    entry,
    payload,
    executionContextId,
    { isTrustedHostContext, sendFireAndForgetEval } = {}
  ) {
    if (typeof isTrustedHostContext !== 'function' || typeof sendFireAndForgetEval !== 'function') {
      return;
    }

    const initialCtx =
      typeof executionContextId === 'number' ? entry?.contextFrames?.get?.(executionContextId) : undefined;
    const expectedDocGen = typeof entry?.sidebarDocument === 'number' ? entry.sidebarDocument : null;
    const checkCtx = () =>
      isTrustedHostContext(entry, executionContextId, expectedDocGen, {
        expectedContext: initialCtx,
      });
    if (!checkCtx()) return;

    if (
      typeof payload !== 'string' ||
      payload.length > MEDIA_ORIGIN_MAX_PAYLOAD_BYTES ||
      Buffer.byteLength(payload, 'utf8') > MEDIA_ORIGIN_MAX_PAYLOAD_BYTES
    ) {
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (!isPlainObject(parsed)) return;

    const reqId = Number.isSafeInteger(parsed.id) && parsed.id >= 0 ? parsed.id : null;
    if (reqId === null) return;

    const sendResolve = async (res, raw = false) => {
      const safeId = Number(reqId) | 0;
      const rExpr = raw ? serializeJsonForEval(res) : formatJsonArgForEval(res);
      const expr = `window.__agPrismMediaOriginResolve?.(${safeId},${rExpr})`;
      await sendFireAndForgetEval(entry.session, expr, executionContextId);
    };

    const cdp = typeof rpc?.getCdp === 'function' ? rpc.getCdp() : null;
    const cfg = typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null;
    if (cfg?.originalMediaPaths !== true) {
      const disabledRes = { ok: false, error: 'original_media_paths_disabled' };
      if (checkCtx()) await sendResolve(disabledRes, true);
      return disabledRes;
    }

    const action = typeof parsed.action === 'string' ? parsed.action.trim() : '';
    if (!MEDIA_ORIGIN_ALLOWED_ACTIONS.has(action)) {
      const badRes = { ok: false, error: `Unknown media-origin action: ${action || 'empty'}` };
      if (checkCtx()) await sendResolve(badRes, true);
      return badRes;
    }

    const baseDir = resolveMediaOriginBaseDir(cfg);
    const retentionDays = resolveMediaOriginRetentionDays(cfg);
    const body = isPlainObject(parsed.payload) ? parsed.payload : {};

    let result;
    try {
      if (action === 'save-pasted') {
        const buffer = decodeStrictBase64(body.bytesBase64, 512 * 1024);
        if (!buffer) {
          result = { ok: false, error: 'invalid_base64_payload' };
        } else {
          result = await savePastedMediaBuffer({
            baseDir,
            buffer,
            mimeType: typeof body.mimeType === 'string' ? body.mimeType : '',
            fileName: typeof body.fileName === 'string' ? body.fileName : '',
            now,
          });
        }
      } else if (action === 'stage-begin') {
        result = staging.begin({
          uploadId: body.uploadId,
          mimeType: body.mimeType,
          fileName: body.fileName,
          expectedBytes: body.expectedBytes,
        });
      } else if (action === 'stage-chunk') {
        const buffer = decodeStrictBase64(body.bytesBase64, 512 * 1024);
        if (!buffer) {
          result = { ok: false, error: 'invalid_chunk_base64' };
        } else {
          result = staging.chunk({
            uploadId: typeof body.uploadId === 'string' ? body.uploadId : '',
            seq: Number.isInteger(body.seq) ? body.seq : -1,
            buffer,
          });
        }
      } else if (action === 'stage-commit') {
        const staged = staging.commit(typeof body.uploadId === 'string' ? body.uploadId : '');
        if (!staged.ok) {
          result = staged;
        } else {
          result = await savePastedMediaBuffer({
            baseDir,
            buffer: staged.buffer,
            mimeType: staged.mimeType,
            fileName: staged.fileName,
            now,
          });
        }
      } else if (action === 'stage-abort') {
        result = staging.abort(typeof body.uploadId === 'string' ? body.uploadId : '');
      } else if (action === 'delete-pasted') {
        result = await deleteManagedPastedMedia({
          baseDir,
          filePath: typeof body.path === 'string' ? body.path : '',
        });
      }

      const t = now();
      if (result?.ok && (action === 'save-pasted' || action === 'stage-commit') && t - _lastOpportunisticPruneAt > 6 * 60 * 60 * 1000) {
        _lastOpportunisticPruneAt = t;
        void pruneExpiredPastedMediaAsync({ baseDir, retentionDays, now }).catch(() => {});
      }
    } catch (err) {
      result = { ok: false, error: err?.message || 'media_origin_rpc_failed' };
    }

    if (checkCtx()) await sendResolve(result || { ok: false, error: 'empty_result' });
    return result;
  };
}

export const handleMediaOriginBinding = createMediaOriginHandler({ staging: DEFAULT_STAGING });

export async function syncMediaOriginBinding(entry, enabled) {
  if (!entry || entry.session?.closed) return;
  const want = Boolean(enabled);
  if (want && !entry.mediaOriginBindingAdded) {
    const ok = await entry.session.send('Runtime.addBinding', { name: MEDIA_ORIGIN_BINDING }, 2600).then(() => true).catch(() => false);
    if (ok) entry.mediaOriginBindingAdded = true;
  } else if (!want && entry.mediaOriginBindingAdded) {
    await entry.session.send('Runtime.removeBinding', { name: MEDIA_ORIGIN_BINDING }, 2000).catch(() => {});
    entry.mediaOriginBindingAdded = false;
  }
}
