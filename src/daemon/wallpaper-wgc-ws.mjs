// Obsidian Prism — 零依赖最小 RFC 6455 127.0.0.1 回环 WebSocket 客户端（仅用于本机 WGC 桥通信）
import crypto from 'node:crypto';
import http from 'node:http';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const DEFAULT_WS_CONNECT_TIMEOUT_MS = 5000;
const MAX_WS_FRAME_BYTES = 16 * 1024 * 1024;
const MAX_WS_HEADER_BYTES = 14;
const COMPACT_HEAD_THRESHOLD = 64;
const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

const clampInt = (val, min, max, fb) => (Number.isFinite(Number(val)) ? Math.max(min, Math.min(max, Math.round(Number(val)))) : fb);

/**
 * 原地 RFC 6455 XOR 掩码：先处理 0..3 前导字节使绝对偏移 4 字节对齐，
 * 再旋转 32-bit 掩码用 4 路展开 Uint32Array 批量异或，最后收尾 0..3 字节。
 */
export function applyWsMaskInPlace(buf, maskKey, offset = 0, len = buf ? buf.length - offset : 0, maskOff = 0) {
  if (!buf || len <= 0) return buf;
  if (len < 16) {
    for (let i = 0; i < len; i += 1) buf[offset + i] ^= maskKey[maskOff + (i & 3)];
    return buf;
  }
  const alignShift = (buf.byteOffset + offset) & 3;
  const head = alignShift === 0 ? 0 : Math.min(4 - alignShift, len);
  let i = 0;
  for (; i < head; i += 1) buf[offset + i] ^= maskKey[maskOff + (i & 3)];
  const r0 = maskKey[maskOff + (head & 3)];
  const r1 = maskKey[maskOff + ((head + 1) & 3)];
  const r2 = maskKey[maskOff + ((head + 2) & 3)];
  const r3 = maskKey[maskOff + ((head + 3) & 3)];
  const m32 = IS_LITTLE_ENDIAN
    ? ((r0 | (r1 << 8) | (r2 << 16) | (r3 << 24)) >>> 0)
    : ((r3 | (r2 << 8) | (r1 << 16) | (r0 << 24)) >>> 0);
  const words = (len - head) >>> 2;
  if (words > 0) {
    const u32 = new Uint32Array(buf.buffer, buf.byteOffset + offset + head, words);
    const w4 = words & ~3;
    let w = 0;
    for (; w < w4; w += 4) {
      u32[w] ^= m32;
      u32[w + 1] ^= m32;
      u32[w + 2] ^= m32;
      u32[w + 3] ^= m32;
    }
    for (; w < words; w += 1) u32[w] ^= m32;
    i = head + (words << 2);
  }
  for (; i < len; i += 1) buf[offset + i] ^= maskKey[maskOff + (i & 3)];
  return buf;
}

/** 零依赖 O(N) 接收分片队列，按需提取精确独立 Buffer 以避免 O(N^2) concat 与大 slab 滞留。 */
export class ChunkQueue {
  constructor() {
    this.chunks = [];
    this.headIdx = 0;
    this.headOffset = 0;
    this.totalBytes = 0;
  }

  push(chunk) {
    if (!chunk || chunk.length === 0) return;
    this.chunks.push(chunk);
    this.totalBytes += chunk.length;
  }

  peekBytes(count) {
    if (count <= 0) return Buffer.alloc(0);
    if (this.totalBytes < count) return null;
    const first = this.chunks[this.headIdx];
    if (first.length - this.headOffset >= count) {
      return first.subarray(this.headOffset, this.headOffset + count);
    }
    const out = Buffer.allocUnsafe(count);
    let copied = 0;
    let ci = this.headIdx;
    let off = this.headOffset;
    while (copied < count) {
      const c = this.chunks[ci];
      const take = Math.min(c.length - off, count - copied);
      c.copy(out, copied, off, off + take);
      copied += take;
      ci += 1;
      off = 0;
    }
    return out;
  }

  _compact() {
    if (this.headIdx >= this.chunks.length) {
      this.chunks.length = 0;
      this.headIdx = 0;
      this.headOffset = 0;
    } else if (this.headIdx >= COMPACT_HEAD_THRESHOLD && this.headIdx * 2 >= this.chunks.length) {
      this.chunks = this.chunks.slice(this.headIdx);
      this.headIdx = 0;
    }
  }

  skip(count) {
    let left = count;
    while (left > 0 && this.headIdx < this.chunks.length) {
      const c = this.chunks[this.headIdx];
      const avail = c.length - this.headOffset;
      if (avail > left) {
        this.headOffset += left;
        this.totalBytes -= left;
        return;
      }
      left -= avail;
      this.totalBytes -= avail;
      this.chunks[this.headIdx] = null;
      this.headIdx += 1;
      this.headOffset = 0;
    }
    this._compact();
  }

  takeBuffer(count) {
    if (count <= 0) return Buffer.alloc(0);
    const out = Buffer.allocUnsafe(count);
    let copied = 0;
    while (copied < count && this.headIdx < this.chunks.length) {
      const c = this.chunks[this.headIdx];
      const take = Math.min(c.length - this.headOffset, count - copied);
      c.copy(out, copied, this.headOffset, this.headOffset + take);
      copied += take;
      this.headOffset += take;
      if (this.headOffset === c.length) {
        this.chunks[this.headIdx] = null;
        this.headIdx += 1;
        this.headOffset = 0;
      }
    }
    this.totalBytes -= copied;
    this._compact();
    return copied === count ? out : out.subarray(0, copied);
  }

  clear() {
    this.chunks.length = 0;
    this.headIdx = 0;
    this.headOffset = 0;
    this.totalBytes = 0;
  }
}

export function encodeClientWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf || ''), 'utf8');
  const len = payload.length;
  const headerLen = len < 126 ? 2 : len <= 0xffff ? 4 : 10;
  const out = Buffer.allocUnsafe(headerLen + 4 + len);
  out[0] = 0x80 | (opcode & 0x0f);
  if (len < 126) out[1] = 0x80 | len;
  else if (len <= 0xffff) { out[1] = 0x80 | 126; out.writeUInt16BE(len, 2); }
  else { out[1] = 0x80 | 127; out.writeBigUInt64BE(BigInt(len), 2); }
  crypto.randomFillSync(out, headerLen, 4);
  if (len > 0) {
    payload.copy(out, headerLen + 4, 0, len);
    applyWsMaskInPlace(out, out, headerLen + 4, len, headerLen);
  }
  return out;
}

/** 零依赖最小 RFC 6455 127.0.0.1 回环 WebSocket 客户端（仅用于与本机 WGC 桥通信）。 */
export function connectLoopbackWebSocket(urlStr, handlers = {}, opts = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(String(urlStr || '')); } catch { reject(new Error('invalid_ws_url')); return; }
    const port = Number(parsed.port);
    if (parsed.protocol !== 'ws:' || parsed.hostname !== '127.0.0.1' || !Number.isInteger(port) || port < 1 || port > 65535) {
      reject(new Error('non_loopback_ws_url')); return;
    }
    const wsKey = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto.createHash('sha1').update(`${wsKey}${WS_GUID}`).digest('base64');
    const connectTimeoutMs = clampInt(opts.connectTimeoutMs, 200, 30000, DEFAULT_WS_CONNECT_TIMEOUT_MS);
    const rxQueue = new ChunkQueue();
    let settled = false, closed = false, socket = null, fragOpcode = 0, fragChunks = [], fragBytes = 0;

    const resetRxState = () => { rxQueue.clear(); fragOpcode = 0; fragChunks = []; fragBytes = 0; };

    const req = http.request({
      host: '127.0.0.1', port, method: 'GET', path: `${parsed.pathname || '/'}${parsed.search || ''}`,
      headers: {
        Host: `127.0.0.1:${port}`, Upgrade: 'websocket', Connection: 'Upgrade',
        'Sec-WebSocket-Key': wsKey, 'Sec-WebSocket-Version': '13', Origin: `http://127.0.0.1:${port}`,
      },
    });
    const timer = setTimeout(() => {
      if (settled) return; settled = true; try { req.destroy(); } catch {} reject(new Error('ws_connect_timeout'));
    }, connectTimeoutMs);
    const clearTimer = () => { try { clearTimeout(timer); } catch {} };

    const closeSocket = (code = 1000) => {
      if (closed) return; closed = true;
      resetRxState();
      if (socket && !socket.destroyed) {
        const s = socket;
        try {
          const p = Buffer.allocUnsafe(2); p.writeUInt16BE(code, 0);
          s.end(encodeClientWsFrame(0x8, p), () => { try { s.destroy(); } catch {} });
          const kt = setTimeout(() => { try { s.destroy(); } catch {} }, 150);
          if (typeof kt.unref === 'function') kt.unref();
        } catch {
          try { s.destroy(); } catch {}
        }
      }
    };
    const sendRaw = (opcode, data) => {
      if (closed || !socket || socket.destroyed) return false;
      try { socket.write(encodeClientWsFrame(opcode, data)); return true; } catch { return false; }
    };
    const client = {
      send: (data) => sendRaw(0x1, typeof data === 'string' ? data : JSON.stringify(data)),
      sendJson: (obj) => sendRaw(0x1, JSON.stringify(obj)),
      close: closeSocket, isClosed: () => closed,
    };
    const dispatchPayload = (opcode, payload) => {
      if (opcode === 0x1) {
        const text = payload.toString('utf8');
        if (typeof handlers.onMessage === 'function') { try { handlers.onMessage(text); } catch {} }
        else if (typeof handlers.onJson === 'function') { try { handlers.onJson(JSON.parse(text)); } catch {} }
      } else if (opcode === 0x2) { try { handlers.onBinary?.(payload); } catch {} }
      else if (opcode === 0x9) sendRaw(0xA, payload);
      else if (opcode === 0x8) closeSocket(1000);
    };
    const drainFrames = () => {
      while (!closed && rxQueue.totalBytes >= 2) {
        const hdr2 = rxQueue.peekBytes(2);
        const b0 = hdr2[0], b1 = hdr2[1], fin = (b0 & 0x80) !== 0, opcode = b0 & 0x0f, masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f, offset = 2;
        if (payloadLen === 126) {
          if (rxQueue.totalBytes < 4) return;
          payloadLen = rxQueue.peekBytes(4).readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (rxQueue.totalBytes < 10) return;
          const bigLen = rxQueue.peekBytes(10).readBigUInt64BE(2);
          if (bigLen > BigInt(MAX_WS_FRAME_BYTES)) { closeSocket(1009); return; }
          payloadLen = Number(bigLen);
          offset = 10;
        }
        if (payloadLen > MAX_WS_FRAME_BYTES) { closeSocket(1009); return; }
        const maskLen = masked ? 4 : 0;
        if (rxQueue.totalBytes < offset + maskLen + payloadLen) return;
        rxQueue.skip(offset);
        const maskKey = masked ? rxQueue.takeBuffer(4) : null;
        const payload = rxQueue.takeBuffer(payloadLen);
        if (masked && payloadLen > 0) applyWsMaskInPlace(payload, maskKey);
        if (opcode >= 0x8) { dispatchPayload(opcode, payload); continue; }
        if (opcode !== 0x0) {
          if (fin) dispatchPayload(opcode, payload);
          else { fragOpcode = opcode; fragChunks = [payload]; fragBytes = payload.length; }
        } else if (fragOpcode !== 0) {
          fragBytes += payload.length;
          if (fragBytes > MAX_WS_FRAME_BYTES) { closeSocket(1009); return; }
          fragChunks.push(payload);
          if (fin) {
            const full = Buffer.concat(fragChunks, fragBytes), op = fragOpcode;
            fragOpcode = 0; fragChunks = []; fragBytes = 0;
            dispatchPayload(op, full);
          }
        }
      }
      if (!closed && rxQueue.totalBytes > MAX_WS_FRAME_BYTES + MAX_WS_HEADER_BYTES) closeSocket(1009);
    };

    req.on('upgrade', (res, sock, head) => {
      clearTimer();
      const accept = String(res.headers?.['sec-websocket-accept'] || '').trim();
      if (res.statusCode !== 101 || accept !== expectedAccept) {
        try { sock.destroy(); } catch {}
        if (!settled) { settled = true; reject(new Error('ws_handshake_failed')); }
        return;
      }
      socket = sock;
      sock.on('data', (chunk) => { if (closed) return; rxQueue.push(chunk); drainFrames(); });
      sock.on('error', (err) => { if (!closed) { closed = true; resetRxState(); try { handlers.onError?.(err); } catch {} } });
      sock.on('close', () => { const wasClosed = closed; closed = true; resetRxState(); if (!wasClosed) { try { handlers.onClose?.(); } catch {} } });
      if (!settled) { settled = true; try { handlers.onOpen?.(client); } catch {} resolve(client); }
      if (head && head.length > 0 && !closed) { rxQueue.push(Buffer.from(head)); drainFrames(); }
    });
    req.on('response', (res) => { clearTimer(); res.resume?.(); if (!settled) { settled = true; reject(new Error(`ws_unexpected_http_${res.statusCode || 0}`)); } });
    req.on('error', (err) => { clearTimer(); if (!settled) { settled = true; reject(err); } });
    req.end();
  });
}

export function sendWsMessage(ws, payload) {
  if (!ws) return false;
  if (typeof ws.sendJson === 'function') return ws.sendJson(payload) !== false;
  if (typeof ws.send === 'function') { ws.send(JSON.stringify(payload)); return true; }
  return false;
}
