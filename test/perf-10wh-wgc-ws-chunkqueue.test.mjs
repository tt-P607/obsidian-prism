import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';

import {
  ChunkQueue,
  applyWsMaskInPlace,
  connectLoopbackWebSocket,
  encodeClientWsFrame,
  sendWsMessage,
} from '../src/daemon/wallpaper-wgc-ws.mjs';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_FRAME_BYTES = 16 * 1024 * 1024;

function deterministicBytes(len, seed = 0x51a7c3) {
  const buf = Buffer.allocUnsafe(len);
  let x = seed >>> 0;
  for (let i = 0; i < len; i += 1) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    buf[i] = (x >>> 24) & 0xff;
  }
  return buf;
}

function naiveMaskCopy(src, mask, maskOff = 0) {
  const out = Buffer.allocUnsafe(src.length);
  for (let i = 0; i < src.length; i += 1) {
    out[i] = src[i] ^ mask[maskOff + (i & 3)];
  }
  return out;
}

function naiveEncodeClientFrame(opcode, payload, mask) {
  const len = payload.length;
  let hdr;
  if (len < 126) hdr = Buffer.from([0x80 | (opcode & 0x0f), 0x80 | len]);
  else if (len <= 0xffff) {
    hdr = Buffer.allocUnsafe(4);
    hdr[0] = 0x80 | (opcode & 0x0f);
    hdr[1] = 0x80 | 126;
    hdr.writeUInt16BE(len, 2);
  } else {
    hdr = Buffer.allocUnsafe(10);
    hdr[0] = 0x80 | (opcode & 0x0f);
    hdr[1] = 0x80 | 127;
    hdr.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([hdr, mask, naiveMaskCopy(payload, mask)]);
}

function encodeServerFrame(opcode, payload, { fin = true, masked = false, mask = null, overrideBigLen = null } = {}) {
  const len = overrideBigLen !== null ? overrideBigLen : payload.length;
  let hdr;
  const b0 = (fin ? 0x80 : 0) | (opcode & 0x0f);
  if (overrideBigLen === null && len < 126) {
    hdr = Buffer.from([b0, (masked ? 0x80 : 0) | len]);
  } else if (overrideBigLen === null && len <= 0xffff) {
    hdr = Buffer.allocUnsafe(4);
    hdr[0] = b0;
    hdr[1] = (masked ? 0x80 : 0) | 126;
    hdr.writeUInt16BE(len, 2);
  } else {
    hdr = Buffer.allocUnsafe(10);
    hdr[0] = b0;
    hdr[1] = (masked ? 0x80 : 0) | 127;
    hdr.writeBigUInt64BE(BigInt(len), 2);
  }
  if (!masked) return Buffer.concat([hdr, payload]);
  const m = mask || crypto.randomBytes(4);
  return Buffer.concat([hdr, m, naiveMaskCopy(payload, m)]);
}

function decodeClientFrames(buf) {
  const frames = [];
  let off = 0;
  while (buf.length - off >= 2) {
    const b0 = buf[off];
    const b1 = buf[off + 1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let hdrEnd = off + 2;
    if (len === 126) {
      if (buf.length - off < 4) break;
      len = buf.readUInt16BE(off + 2);
      hdrEnd = off + 4;
    } else if (len === 127) {
      if (buf.length - off < 10) break;
      len = Number(buf.readBigUInt64BE(off + 2));
      hdrEnd = off + 10;
    }
    const maskLen = masked ? 4 : 0;
    if (buf.length - hdrEnd < maskLen + len) break;
    const mask = masked ? buf.subarray(hdrEnd, hdrEnd + 4) : null;
    const rawPayload = buf.subarray(hdrEnd + maskLen, hdrEnd + maskLen + len);
    const payload = masked ? naiveMaskCopy(rawPayload, mask) : Buffer.from(rawPayload);
    frames.push({ fin, opcode, masked, mask, payload });
    off = hdrEnd + maskLen + len;
  }
  return frames;
}

function startRawWsServer(onUpgrade, { badAccept = false } = {}) {
  const sockets = new Set();
  return new Promise((resolve) => {
    const server = net.createServer((sock) => {
      sockets.add(sock);
      sock.on('close', () => sockets.delete(sock));
      sock.on('error', () => {});
      let reqBuf = '';
      const onData = (d) => {
        reqBuf += d.toString('latin1');
        if (!reqBuf.includes('\r\n\r\n')) return;
        sock.removeListener('data', onData);
        const m = /sec-websocket-key:\s*([^\r\n]+)/i.exec(reqBuf);
        const key = m ? m[1].trim() : '';
        const accept = badAccept
          ? 'AAAAAAAAAAAAAAAAAAAAAAAAAAA='
          : crypto.createHash('sha1').update(`${key}${WS_GUID}`).digest('base64');
        const headPayload = onUpgrade?.(sock, { reqBuf, accept, send101: (extra) => {
          const hs = Buffer.from(
            `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
            'latin1'
          );
          sock.write(extra ? Buffer.concat([hs, extra]) : hs);
        } });
        if (headPayload !== false) {
          const hs = Buffer.from(
            `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
            'latin1'
          );
          sock.write(Buffer.isBuffer(headPayload) ? Buffer.concat([hs, headPayload]) : hs);
        }
      };
      sock.on('data', onData);
    });
    const closeAll = () => new Promise((r) => {
      for (const s of sockets) try { s.destroy(); } catch {}
      server.close(() => r());
    });
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, closeAll }));
  });
}

test('applyWsMaskInPlace: byteOffset 0..7 与全关键长度字节级等价及哨兵隔离', () => {
  const lengths = [0, 1, 2, 3, 4, 5, 7, 15, 16, 17, 31, 32, 33, 125, 126, 127, 65535, 65536, 131073];
  const masks = [
    Buffer.from([0x12, 0x34, 0x56, 0x78]),
    Buffer.from([0x00, 0x00, 0x00, 0x00]),
    Buffer.from([0xff, 0xff, 0xff, 0xff]),
    Buffer.from([0xa5, 0x5a, 0x3c, 0xc3]),
  ];

  for (const byteOffset of [0, 1, 2, 3, 4, 5, 6, 7]) {
    for (const len of lengths) {
      const mask = masks[(byteOffset + len) % masks.length];
      const src = deterministicBytes(len, 0x9e3779b9 ^ len ^ (byteOffset << 8));
      const expected = naiveMaskCopy(src, mask);

      // 1) 通过 subarray 制造精确 byteOffset
      const backing = Buffer.alloc(byteOffset + len + 4, 0xee);
      src.copy(backing, byteOffset);
      const view = backing.subarray(byteOffset, byteOffset + len);
      applyWsMaskInPlace(view, mask);
      assert.equal(Buffer.compare(view, expected), 0, `subarray mismatch offset=${byteOffset} len=${len}`);
      // 验证哨兵字节未越界写入
      for (let i = 0; i < byteOffset; i += 1) assert.equal(backing[i], 0xee);
      for (let i = byteOffset + len; i < backing.length; i += 1) assert.equal(backing[i], 0xee);

      // 2) 再异或一次必须无损还原
      applyWsMaskInPlace(view, mask);
      assert.equal(Buffer.compare(view, src), 0, `roundtrip mismatch offset=${byteOffset} len=${len}`);

      // 3) 通过显式 offset/len/maskOff 参数路径验证
      const maskPad = Buffer.concat([Buffer.from([0xde, 0xad, 0xbe]), mask, Buffer.from([0xef])]);
      const backing2 = Buffer.alloc(byteOffset + len + 4, 0xaa);
      src.copy(backing2, byteOffset);
      applyWsMaskInPlace(backing2, maskPad, byteOffset, len, 3);
      assert.equal(Buffer.compare(backing2.subarray(byteOffset, byteOffset + len), expected), 0, `offset arg mismatch offset=${byteOffset} len=${len}`);
      for (let i = 0; i < byteOffset; i += 1) assert.equal(backing2[i], 0xaa);
      for (let i = byteOffset + len; i < backing2.length; i += 1) assert.equal(backing2[i], 0xaa);
    }
  }
});

test('encodeClientWsFrame: 关键长度/非对齐输入/多种 opcode 与朴素算法字节级等价', () => {
  const lengths = [0, 1, 2, 3, 4, 5, 7, 15, 125, 126, 127, 65535, 65536, 131073];
  for (const len of lengths) {
    const raw = deterministicBytes(len + 3, 0x1337 ^ len).subarray(3); // 强制非 4 字节对齐源 Buffer
    const frame = encodeClientWsFrame(0x2, raw);
    const decoded = decodeClientFrames(frame);
    assert.equal(decoded.length, 1, `frame count len=${len}`);
    const f = decoded[0];
    assert.equal(f.fin, true);
    assert.equal(f.opcode, 0x2);
    assert.equal(f.masked, true);
    assert.equal(Buffer.compare(f.payload, raw), 0, `payload mismatch len=${len}`);
    const expectedFull = naiveEncodeClientFrame(0x2, raw, f.mask);
    assert.equal(Buffer.compare(frame, expectedFull), 0, `full frame byte mismatch len=${len}`);
  }

  // 验证字符串输入与控制帧 opcode
  const textFrame = encodeClientWsFrame(0x1, '棱镜-WebSocket-测试');
  const [tf] = decodeClientFrames(textFrame);
  assert.equal(tf.opcode, 0x1);
  assert.equal(tf.payload.toString('utf8'), '棱镜-WebSocket-测试');
  const closePayload = Buffer.allocUnsafe(2);
  closePayload.writeUInt16BE(1000, 0);
  const [cf] = decodeClientFrames(encodeClientWsFrame(0x8, closePayload));
  assert.equal(cf.opcode, 0x8);
  assert.equal(cf.payload.readUInt16BE(0), 1000);
});

test('ChunkQueue: 跨 chunk 任意切分、1 字节逐字节喂入、独立副本与自动压缩归零', () => {
  const q = new ChunkQueue();
  assert.equal(q.totalBytes, 0);
  assert.equal(q.peekBytes(1), null);
  q.push(null);
  q.push(undefined);
  q.push(Buffer.alloc(0));
  assert.equal(q.totalBytes, 0);

  const src = deterministicBytes(2048, 0xabcdef);
  // 模拟 1 字节 / 3 字节 / 7 字节 / 随机混合切分
  let off = 0;
  const steps = [1, 1, 2, 1, 3, 5, 7, 1, 13, 2, 19, 4];
  let si = 0;
  while (off < src.length) {
    const take = Math.min(steps[si % steps.length], src.length - off);
    q.push(Buffer.from(src.subarray(off, off + take)));
    off += take;
    si += 1;
  }
  assert.equal(q.totalBytes, src.length);

  // peekBytes 不消费字节
  for (const n of [1, 2, 4, 10, 14, 128]) {
    const p = q.peekBytes(n);
    assert.equal(Buffer.compare(p, src.subarray(0, n)), 0, `peek ${n}`);
    assert.equal(q.totalBytes, src.length);
  }
  assert.equal(q.peekBytes(src.length + 1), null);

  // skip + takeBuffer 逐步消费并比对
  let cursor = 0;
  const rebuilt = [];
  for (const n of [1, 3, 10, 4, 17, 125, 300, 600, src.length - (1 + 3 + 10 + 4 + 17 + 125 + 300 + 600)]) {
    const chunk = q.takeBuffer(n);
    assert.equal(chunk.length, n);
    assert.equal(Buffer.compare(chunk, src.subarray(cursor, cursor + n)), 0);
    rebuilt.push(chunk);
    cursor += n;
  }
  assert.equal(Buffer.compare(Buffer.concat(rebuilt), src), 0);
  assert.equal(q.totalBytes, 0);
  assert.equal(q.chunks.length, 0);
  assert.equal(q.headOffset, 0);

  // 验证 takeBuffer 不钉住旧大 slab（与源 slab 物理隔离，且大帧独占精确 ArrayBuffer）
  const bigSlab = Buffer.alloc(65536, 0x42);
  q.push(bigSlab.subarray(100, 116));
  const isolated = q.takeBuffer(16);
  bigSlab.fill(0x00);
  assert.equal(isolated.every((b) => b === 0x42), true, '修改源 slab 不应污染已取出副本');
  assert.notEqual(isolated.buffer, bigSlab.buffer, '独立副本不应钉住原 64KB slab');
  const bigSlab2 = Buffer.alloc(262144, 0x55);
  q.push(bigSlab2.subarray(1024, 1024 + 131072));
  const isolatedBig = q.takeBuffer(131072);
  bigSlab2.fill(0x00);
  assert.equal(isolatedBig.every((b) => b === 0x55), true);
  assert.notEqual(isolatedBig.buffer, bigSlab2.buffer, '大帧副本不应钉住原 256KB slab');
  assert.equal(isolatedBig.buffer.byteLength, 131072, '大帧副本应独占精确大小 ArrayBuffer');

  // clear 立即归零
  q.push(Buffer.alloc(1024, 1));
  q.skip(10);
  q.clear();
  assert.equal(q.totalBytes, 0);
  assert.equal(q.chunks.length, 0);
  assert.equal(q.headOffset, 0);

  // 验证超过 64 个已消费分片时自动压缩
  for (let i = 0; i < 150; i += 1) q.push(Buffer.from([i & 0xff]));
  q.skip(100);
  assert.equal(q.totalBytes, 50);
  assert.ok(q.chunks.length < 100, `expected compacted chunks < 100, got ${q.chunks.length}`);
  assert.equal(q.takeBuffer(50).length, 50);
  assert.equal(q.chunks.length, 0);
});

test('connectLoopbackWebSocket: 1 字节帧头切分、粘包、分片+Ping/Pong、恰好 16MB 与双 10MB 粘包', async () => {
  const payload125 = deterministicBytes(125, 11);
  const payload65536 = deterministicBytes(65536, 22);
  const payload131073 = deterministicBytes(131073, 33);
  const pingPayload = Buffer.from('ping-ok-123');
  const fragA = deterministicBytes(3000, 44);
  const fragB = deterministicBytes(4097, 55);
  const fragC = deterministicBytes(513, 66);

  let client;
  const serverFrames = [];
  const srv = await startRawWsServer((sock) => {
    sock.on('data', (d) => {
      for (const f of decodeClientFrames(d)) serverFrames.push(f);
    });
    const maskedFrame = encodeServerFrame(0x2, payload131073, { masked: true });
    const glued = Buffer.concat([
      encodeServerFrame(0x1, Buffer.from('hello-prism')),
      encodeServerFrame(0x2, payload125),
      encodeServerFrame(0x2, payload65536, { masked: true }),
      encodeServerFrame(0x2, fragA, { fin: false }),
      encodeServerFrame(0x9, pingPayload),
      encodeServerFrame(0x0, fragB, { fin: false }),
      encodeServerFrame(0x0, fragC, { fin: true }),
    ]);
    setTimeout(() => {
      let idx = 0;
      const trickle = () => {
        if (sock.destroyed) return;
        if (idx < 16) {
          sock.write(maskedFrame.subarray(idx, idx + 1));
          idx += 1;
          setImmediate(trickle);
        } else {
          sock.write(maskedFrame.subarray(16));
          setTimeout(() => sock.write(glued), 5);
        }
      };
      trickle();
    }, 5);
    return undefined;
  });

  try {
    const texts = [];
    const bins = [];
    let doneResolve;
    const done = new Promise((r) => { doneResolve = r; });
    client = await connectLoopbackWebSocket(`ws://127.0.0.1:${srv.port}/stream`, {
      onMessage: (t) => texts.push(t),
      onBinary: (b) => {
        bins.push(b);
        if (bins.length >= 4) doneResolve();
      },
    });
    await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))]);
    await new Promise((r) => setTimeout(r, 25));

    assert.deepEqual(texts, ['hello-prism']);
    assert.equal(bins.length, 4);
    assert.equal(Buffer.compare(bins[0], payload131073), 0);
    assert.equal(Buffer.compare(bins[1], payload125), 0);
    assert.equal(Buffer.compare(bins[2], payload65536), 0);
    assert.equal(Buffer.compare(bins[3], Buffer.concat([fragA, fragB, fragC])), 0);
    const pong = serverFrames.find((f) => f.opcode === 0xA);
    assert.ok(pong, '应自动回复 Pong 控制帧');
    assert.equal(pong.masked, true);
    assert.equal(Buffer.compare(pong.payload, pingPayload), 0);
  } finally {
    client?.close();
    await srv.closeAll();
  }
});

test('connectLoopbackWebSocket: head 尾随帧与回调内同步 close 不再继续派发', async () => {
  const headFrame = Buffer.concat([
    encodeServerFrame(0x1, Buffer.from('first-in-head')),
    encodeServerFrame(0x1, Buffer.from('second-must-not-fire')),
  ]);
  const srv = await startRawWsServer(() => headFrame);
  try {
    const seen = [];
    let client;
    client = await connectLoopbackWebSocket(`ws://127.0.0.1:${srv.port}/stream`, {
      onOpen: (c) => { client = c; },
      onMessage: (t) => {
        seen.push(t);
        client?.close(1000);
      },
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(seen, ['first-in-head']);
    assert.equal(client.isClosed(), true);
  } finally {
    await srv.closeAll();
  }
});

test('connectLoopbackWebSocket: 恰好 16MB 单帧与双 10MB 粘包均合法放行', async () => {
  // 1) 恰好 MAX_WS_FRAME_BYTES (16MB) + 14B 帧头+mask
  const exact16M = deterministicBytes(MAX_WS_FRAME_BYTES, 0x777);
  const srv1 = await startRawWsServer((sock) => {
    const frame = encodeServerFrame(0x2, exact16M, { masked: true });
    setImmediate(() => sock.write(frame));
  });
  let client1;
  try {
    const got = await new Promise((resolve, reject) => {
      connectLoopbackWebSocket(`ws://127.0.0.1:${srv1.port}/stream`, {
        onBinary: resolve,
        onError: reject,
        onClose: () => reject(new Error('unexpected_close_16mb')),
      }).then((c) => { client1 = c; }, reject);
    });
    assert.equal(got.length, MAX_WS_FRAME_BYTES);
    assert.equal(Buffer.compare(got, exact16M), 0);
  } finally {
    client1?.close();
    await srv1.closeAll();
  }

  // 2) 单包粘着两帧 10MB（总计 20MB > 16MB）不应误杀
  const frame10M = encodeServerFrame(0x2, deterministicBytes(10 * 1024 * 1024, 0x888), { masked: false });
  const twoGlued = Buffer.concat([frame10M, frame10M]);
  const srv2 = await startRawWsServer((sock) => {
    setImmediate(() => sock.write(twoGlued));
  });
  let client2;
  try {
    const lens = await new Promise((resolve, reject) => {
      const acc = [];
      connectLoopbackWebSocket(`ws://127.0.0.1:${srv2.port}/stream`, {
        onBinary: (b) => { acc.push(b.length); if (acc.length === 2) resolve(acc); },
        onError: reject,
        onClose: () => { if (acc.length < 2) reject(new Error('unexpected_close_2x10mb')); },
      }).then((c) => { client2 = c; }, reject);
    });
    assert.deepEqual(lens, [10 * 1024 * 1024, 10 * 1024 * 1024]);
  } finally {
    client2?.close();
    await srv2.closeAll();
  }
});

test('connectLoopbackWebSocket: 安全校验、超 16MB 熔断(1009)、分片超限熔断与半帧断连恢复', async () => {
  // 1) URL / 回环 / 握手校验
  await assert.rejects(() => connectLoopbackWebSocket('not-a-url'), /invalid_ws_url/);
  await assert.rejects(() => connectLoopbackWebSocket('ws://example.com:8080/ws'), /non_loopback_ws_url/);
  await assert.rejects(() => connectLoopbackWebSocket('wss://127.0.0.1:8080/ws'), /non_loopback_ws_url/);
  await assert.rejects(() => connectLoopbackWebSocket('ws://[::1]:8080/ws'), /non_loopback_ws_url/);

  const badSrv = await startRawWsServer(null, { badAccept: true });
  try {
    await assert.rejects(() => connectLoopbackWebSocket(`ws://127.0.0.1:${badSrv.port}/stream`), /ws_handshake_failed/);
  } finally {
    await badSrv.closeAll();
  }

  // 非 101 HTTP 响应
  const httpSrv = http.createServer((_req, res) => { res.writeHead(403); res.end('nope'); });
  await new Promise((r) => httpSrv.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(() => connectLoopbackWebSocket(`ws://127.0.0.1:${httpSrv.address().port}/stream`), /ws_unexpected_http_403/);
  } finally {
    await new Promise((r) => httpSrv.close(r));
  }

  const waitUntil = async (pred, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs;
    while (!pred() && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15));
    }
  };

  // 2) 单帧宣称 MAX_WS_FRAME_BYTES + 1 -> 1009 关闭
  for (const claimedLen of [MAX_WS_FRAME_BYTES + 1, 64 * 1024 * 1024]) {
    let sawCode = null;
    const rxChunks = [];
    const srv = await startRawWsServer((sock) => {
      sock.on('data', (d) => {
        rxChunks.push(d);
        for (const f of decodeClientFrames(Buffer.concat(rxChunks))) {
          if (f.opcode === 0x8 && f.payload.length >= 2) sawCode = f.payload.readUInt16BE(0);
        }
      });
      setImmediate(() => sock.write(encodeServerFrame(0x2, Buffer.alloc(0), { overrideBigLen: claimedLen })));
    });
    let client;
    try {
      client = await connectLoopbackWebSocket(`ws://127.0.0.1:${srv.port}/stream`, {});
      await waitUntil(() => client.isClosed() && sawCode === 1009);
      assert.equal(client.isClosed(), true, `claimed=${claimedLen}`);
      assert.equal(sawCode, 1009, `expected 1009 for claimed=${claimedLen}`);
    } finally {
      client?.close();
      await srv.closeAll();
    }
  }

  // 3) 分片帧累计超过 16MB -> 1009 关闭
  {
    let sawCode = null;
    const rxChunks = [];
    const srv = await startRawWsServer((sock) => {
      sock.on('data', (d) => {
        rxChunks.push(d);
        for (const f of decodeClientFrames(Buffer.concat(rxChunks))) {
          if (f.opcode === 0x8 && f.payload.length >= 2) sawCode = f.payload.readUInt16BE(0);
        }
      });
      const half = Buffer.alloc(9 * 1024 * 1024, 1);
      setImmediate(() => {
        sock.write(encodeServerFrame(0x2, half, { fin: false }));
        setImmediate(() => sock.write(encodeServerFrame(0x0, half, { fin: true })));
      });
    });
    let client;
    try {
      client = await connectLoopbackWebSocket(`ws://127.0.0.1:${srv.port}/stream`, {});
      await waitUntil(() => client.isClosed() && sawCode === 1009);
      assert.equal(client.isClosed(), true);
      assert.equal(sawCode, 1009);
    } finally {
      client?.close();
      await srv.closeAll();
    }
  }

  // 4) 半截帧头 + 半截 8MB 载荷断连 -> 干净 close 触发一次
  for (const kind of ['half-hdr', 'half-8mb']) {
    const srv = await startRawWsServer((sock) => {
      setImmediate(() => {
        if (kind === 'half-hdr') {
          sock.write(Buffer.from([0x82, 0x7f, 0x00, 0x00, 0x00]));
          setTimeout(() => sock.destroy(), 15);
        } else {
          sock.write(encodeServerFrame(0x2, Buffer.alloc(8 * 1024 * 1024, 7), { overrideBigLen: MAX_WS_FRAME_BYTES }));
          setTimeout(() => sock.destroy(), 20);
        }
      });
    });
    try {
      let closeCount = 0;
      await new Promise((resolve) => {
        connectLoopbackWebSocket(`ws://127.0.0.1:${srv.port}/stream`, {
          onClose: () => { closeCount += 1; resolve(); },
          onError: () => resolve(),
        });
      });
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(closeCount, 1, `closeCount for ${kind}`);
    } finally {
      await srv.closeAll();
    }
  }

  // 5) sendWsMessage 兼容路径
  assert.equal(sendWsMessage(null, { a: 1 }), false);
  const sent = [];
  assert.equal(sendWsMessage({ sendJson: (o) => { sent.push(o); return true; } }, { a: 1 }), true);
  assert.equal(sendWsMessage({ send: (s) => { sent.push(s); } }, { b: 2 }), true);
  assert.deepEqual(sent, [{ a: 1 }, '{"b":2}']);
});
