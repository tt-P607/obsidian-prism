// Obsidian Prism — Omni Local Streaming Gateway & Sandbox RPC (127.0.0.1 loopback)

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  isBlockedUncPath,
  hasNonDriveColonSegment,
  hasWindowsShortNameSegment,
  hasUserShortNameOutsideOsTmp,
  canonicalizeRealPathSync,
  realpathNativeCleanAsync,
} from '../../src/security/path-guard.mjs';
import {
  DEFAULT_HEAD_BYTES,
  normalizeViewerLang,
  MIME_BY_EXT,
  BLOCKED_EXTERNAL_EXEC_EXTS,
  isSensitiveFilePath,
  OMNI_CONTROL_CHAR_RE,
  OMNI_OPEN_NOFOLLOW_RDONLY,
  etagMatchesHeader,
  detectPreviewKind,
  lookupMimeType,
  parseRawPathInput,
  constantTimeTokenMatch,
  resolveSafeFileRealPath,
  readSafeFileSlice,
  parseHttpByteRange,
  buildFallbackViewerHtml,
} from './omni-path-security.mjs';

export { isBlockedUncPath, isSensitiveFilePath, detectPreviewKind, lookupMimeType, parseRawPathInput };

function readPackageVersion(fallback = '1.1.7-beta.6') {
  try {
    const pkgPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) return pkg.version.trim();
  } catch {}
  return fallback;
}

export const OMNI_VERSION = readPackageVersion();
export const OMNI_BINDING = '__agPrismOmniCall';

const MAX_SANDBOX_MOUNTS = 64;
const DEFAULT_SANDBOX_TTL_MS = 30 * 60 * 1000;
const HEAL_FOCUS_COOLDOWN_MS = 1500;
const REMOTE_SCHEME_RE = /^(?:vscode-remote|ssh-remote|dev-container|codespaces|remote-file|sftp|scp):\/\//i;
const WIN32_CLOUD_POSIX_PREFIX_RE = /^\/(?:home|workspace|workspaces|root|opt|var|usr|etc|app|tmp)(?:\/|$)/i;

function isAutomatedTestRuntime() {
  if (process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT) return true;
  return Array.isArray(process.execArgv) && process.execArgv.some((a) => a === '--test' || a.startsWith('--test-'));
}

function stripPathDecoration(rawVal) {
  let s = String(rawVal || '').trim();
  if (!s) return '';
  if (s.startsWith('@') && s.length > 1 && !s.startsWith('@/')) s = s.slice(1).trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function isRemotePathInput(rawVal, platform = process.platform) {
  const s = stripPathDecoration(rawVal);
  if (!s) return false;
  if (REMOTE_SCHEME_RE.test(s)) return true;
  if (platform !== 'win32') return false;
  if (/^file:\/\//i.test(s)) {
    let pathname = '';
    try {
      const u = new URL(s.replace(/#.*$/, ''));
      const host = String(u.hostname || '').toLowerCase();
      if (host && host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') return false;
      pathname = decodeURIComponent(u.pathname || '');
    } catch {
      const after = s.slice(7).replace(/[#?].*$/, '');
      if (!after.startsWith('/')) return false;
      try { pathname = decodeURIComponent(after); } catch { pathname = after; }
    }
    if (!pathname || /^\/[a-zA-Z]:/.test(pathname)) return false;
    return WIN32_CLOUD_POSIX_PREFIX_RE.test(pathname);
  }
  if (/^[\\/]{2}/.test(s) || /^[a-zA-Z]:[\\/]/.test(s)) return false;
  const clean = s.replace(/#L?\d+(?:-(?:L)?\d+)?$/i, '').replace(/:\d+(?::\d+|-\d+)?$/, '');
  return WIN32_CLOUD_POSIX_PREFIX_RE.test(clean);
}

function isAbsolutePathLike(s, platform = process.platform) {
  if (!s) return false;
  if (/^file:\/\//i.test(s) || /^[\\/]{2}/.test(s)) return true;
  if (platform === 'win32' && /^[a-zA-Z]:[\\/]/.test(s)) return true;
  return path.isAbsolute(s);
}

const VIEWER_CSP = [
  "default-src 'self' blob: data:",
  "script-src 'unsafe-inline' 'self' blob:",
  "style-src 'unsafe-inline' 'self'",
  "img-src 'self' data: blob: http: https:",
  "media-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self'",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
].join('; ');

export const SANDBOX_HTML_CSP = "sandbox allow-scripts; connect-src 'none'; form-action 'none'; navigate-to 'none'";

export function buildWindowsExplorerRevealInvocation(winPath, isDir) {
  const normalized = String(winPath || '').replace(/\//g, '\\');
  const baseOpts = { detached: true, stdio: 'ignore', windowsHide: false, shell: false };
  if (isDir) {
    return { args: [normalized], opts: baseOpts };
  }
  const canSelectVerbatim =
    Boolean(normalized) &&
    !/[\x00-\x1f\x7f]/.test(normalized) &&
    !normalized.includes(',') &&
    !normalized.includes('"') &&
    !normalized.endsWith('\\');
  if (canSelectVerbatim) {
    return {
      args: [`/select,"${normalized}"`],
      opts: { ...baseOpts, windowsVerbatimArguments: true },
    };
  }
  return { args: [path.win32.dirname(normalized)], opts: baseOpts };
}

export class OmniServer {
  constructor(options = {}) {
    this.host = '127.0.0.1';
    this.requestedPort = Number.isInteger(options.port) && options.port >= 0 ? options.port : 0;
    this.token =
      typeof options.token === 'string' && options.token.length >= 32
        ? options.token
        : crypto.randomBytes(32).toString('hex');
    this.sandboxSecret = crypto.randomBytes(32);
    this.sandboxTtlMs =
      Number.isFinite(Number(options.sandboxTtlMs)) && Number(options.sandboxTtlMs) > 0
        ? Math.floor(Number(options.sandboxTtlMs))
        : DEFAULT_SANDBOX_TTL_MS;
    this.version = options.version || OMNI_VERSION;
    this.execHooks = options.execHooks || null;
    this.customWorkbenchRenderer = options.renderWorkbenchHtml || null;
    this.server = null;
    this.port = 0;
    this.baseUrl = '';
    this.sockets = new Set();
    this.sandboxMounts = new Map();
    this._workbenchModPromise = null;
    this._lastHealFocusAt = 0;
  }

  get running() {
    return Boolean(this.server && this.port > 0);
  }

  async start() {
    if (this.server && this.port > 0) return this.getServerInfo();

    const srv = http.createServer((req, res) => {
      void this._handleHttpRequest(req, res);
    });

    srv.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });

    await new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(this.requestedPort, this.host, () => {
        srv.removeListener('error', reject);
        resolve();
      });
    });

    const addr = srv.address();
    this.server = srv;
    this.port = typeof addr === 'object' && addr ? addr.port : this.requestedPort;
    this.baseUrl = `http://127.0.0.1:${this.port}`;
    return this.getServerInfo();
  }

  async stop() {
    const srv = this.server;
    this.server = null;
    this.port = 0;
    this.baseUrl = '';
    this.sandboxMounts.clear();
    for (const sock of this.sockets) {
      try {
        sock.destroy();
      } catch {}
    }
    this.sockets.clear();
    if (srv) {
      await new Promise((resolve) => srv.close(() => resolve()));
    }
  }

  getServerInfo() {
    return {
      ok: Boolean(this.server && this.port > 0),
      baseUrl: this.baseUrl,
      token: this.token,
      port: this.port,
      pid: process.pid,
      version: this.version,
    };
  }

  _deriveSandboxToken(mountId) {
    return crypto
      .createHmac('sha256', this.sandboxSecret)
      .update(`omni-sandbox-v1:${mountId}`)
      .digest('hex');
  }

  _pruneExpiredSandboxMounts(now = Date.now()) {
    for (const [id, entry] of this.sandboxMounts.entries()) {
      if (!entry || entry.expiresAt <= now) {
        this.sandboxMounts.delete(id);
      }
    }
  }

  _registerSandboxDir(realRootDir) {
    const now = Date.now();
    this._pruneExpiredSandboxMounts(now);
    const canonicalRoot = canonicalizeRealPathSync(realRootDir);
    const mountId = crypto.createHash('sha256').update(canonicalRoot).digest('hex').slice(0, 16);
    if (this.sandboxMounts.has(mountId)) {
      this.sandboxMounts.delete(mountId);
    } else if (this.sandboxMounts.size >= MAX_SANDBOX_MOUNTS) {
      const oldestKey = this.sandboxMounts.keys().next().value;
      if (oldestKey !== undefined) this.sandboxMounts.delete(oldestKey);
    }
    this.sandboxMounts.set(mountId, { realRootDir: canonicalRoot, expiresAt: now + this.sandboxTtlMs });
    return mountId;
  }

  _resolveSandboxRoot(mountId) {
    const entry = this.sandboxMounts.get(mountId);
    if (!entry) return null;
    const now = Date.now();
    if (entry.expiresAt <= now) {
      this.sandboxMounts.delete(mountId);
      return null;
    }
    entry.expiresAt = now + this.sandboxTtlMs;
    return entry.realRootDir;
  }

  _isValidHostHeader(req) {
    const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
    if (!rawHost) return false;
    return rawHost === `127.0.0.1:${this.port}` || rawHost === '127.0.0.1';
  }

  _isTrustedLocalOrigin(origin) {
    if (typeof origin !== 'string' || !origin || origin === 'null' || /[\r\n\s]/.test(origin)) {
      return false;
    }
    const lowOrigin = origin.toLowerCase();
    if (/^(?:vscode-file|app):\/\/[a-z0-9._-]+$/.test(lowOrigin)) {
      return true;
    }
    return /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(lowOrigin);
  }

  _resolveCorsHeaders(req, { isSandbox = false } = {}) {
    const rawOrigin = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : '';
    const corsHeaders = { Vary: 'Origin' };
    if (!rawOrigin) {
      return corsHeaders;
    }
    if (rawOrigin === 'null') {
      if (isSandbox) {
        corsHeaders['Access-Control-Allow-Origin'] = 'null';
      }
      return corsHeaders;
    }
    if (this._isTrustedLocalOrigin(rawOrigin)) {
      corsHeaders['Access-Control-Allow-Origin'] = rawOrigin;
    }
    return corsHeaders;
  }

  _isTrustedOriginAndFetchSite(req, { isSandbox = false, isViewerOrStream = false } = {}) {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    let trustedLocalOrigin = false;
    if (origin && origin !== 'null') {
      if (this._isTrustedLocalOrigin(origin)) {
        trustedLocalOrigin = true;
      } else {
        return false;
      }
    }
    const fetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].trim().toLowerCase() : '';
    if (fetchSite === 'cross-site' && !isSandbox) {
      const fetchDest = typeof req.headers['sec-fetch-dest'] === 'string' ? req.headers['sec-fetch-dest'].trim().toLowerCase() : '';
      const fetchMode = typeof req.headers['sec-fetch-mode'] === 'string' ? req.headers['sec-fetch-mode'].trim().toLowerCase() : '';
      // 允许本地桌面宿主 (vscode-file:// / https://127.0.0.1) 通过 iframe/video/audio 嵌入 /viewer 与 /stream，拒绝跨站 API 探测
      if (isViewerOrStream && (trustedLocalOrigin || fetchMode === 'navigate' || fetchDest === 'iframe' || fetchDest === 'video' || fetchDest === 'audio' || fetchDest === 'font' || fetchDest === 'image')) {
        return true;
      }
      if (!trustedLocalOrigin) return false;
    }
    return true;
  }

  async _loadWorkbenchModule() {
    if (this.customWorkbenchRenderer) {
      return { renderWorkbenchHtml: this.customWorkbenchRenderer };
    }
    if (!this._workbenchModPromise) {
      this._workbenchModPromise = import('./workbench-page.mjs').catch(() => {
        this._workbenchModPromise = null;
        return null;
      });
    }
    return this._workbenchModPromise;
  }

  _sendJson(res, statusCode, obj, extraHeaders = {}) {
    if (res.headersSent) return;
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    });
    res.end(body);
  }

  async _serveFileStream(req, res, absPath, { isSandbox = false, resolved: preResolved = null } = {}) {
    let realTarget;
    let st;
    if (preResolved && preResolved.realTarget && preResolved.stat) {
      realTarget = preResolved.realTarget;
      st = preResolved.stat;
    } else {
      try {
        const resolved = await resolveSafeFileRealPath(absPath, { allowDir: false });
        realTarget = resolved.realTarget;
        st = resolved.stat;
      } catch (err) {
        const code = err?.statusCode || (err?.code === 'ENOENT' ? 404 : 400);
        return this._sendJson(res, code, { ok: false, error: err?.message || 'File unavailable' });
      }
    }

    const ext = path.extname(realTarget).toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
    const isSandboxHtmlDoc = isSandbox && (ext === '.html' || ext === '.htm' || ext === '.xhtml');
    const baseHeaders = {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=0, must-revalidate',
      'Referrer-Policy': 'no-referrer',
      ...this._resolveCorsHeaders(req, { isSandbox }),
      'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Range, Content-Length',
      'X-Content-Type-Options': 'nosniff',
    };
    if (isSandboxHtmlDoc) {
      delete baseHeaders['X-Content-Type-Options'];
      baseHeaders['Content-Security-Policy'] = SANDBOX_HTML_CSP;
    } else if (ext === '.html' || ext === '.htm' || ext === '.xhtml' || ext === '.svg') {
      baseHeaders['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    }

    const rangeInfo = parseHttpByteRange(req.headers.range, st.size);
    if (rangeInfo && rangeInfo.unsatisfiable) {
      res.writeHead(416, {
        ...baseHeaders,
        'Content-Range': `bytes */${st.size}`,
        'Content-Length': 0,
      });
      res.end();
      return;
    }

    if (!rangeInfo) {
      const etagSuffix = isSandboxHtmlDoc ? '-sb' : '';
      const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}${etagSuffix}"`;
      baseHeaders.ETag = etag;
      if (etagMatchesHeader(req.headers['if-none-match'], etag)) {
        res.writeHead(304, baseHeaders);
        res.end();
        return;
      }
    }

    const isHead = req.method === 'HEAD';
    if (isHead) {
      if (rangeInfo) {
        res.writeHead(206, {
          ...baseHeaders,
          'Content-Range': `bytes ${rangeInfo.start}-${rangeInfo.end}/${st.size}`,
          'Content-Length': rangeInfo.length,
        });
      } else {
        res.writeHead(200, { ...baseHeaders, 'Content-Length': st.size });
      }
      res.end();
      return;
    }

    const cancelled = () => req.aborted || res.destroyed || res.writableEnded || res.closed;
    let fh = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (cancelled()) return;
      try {
        fh = await fs.promises.open(realTarget, OMNI_OPEN_NOFOLLOW_RDONLY);
        break;
      } catch (e) {
        if (attempt < 2 && (e?.code === 'EBUSY' || e?.code === 'EPERM')) {
          await new Promise((r) => setTimeout(r, 15));
          continue;
        }
        const code = e?.code === 'ELOOP' ? 403 : (e?.code === 'ENOENT' ? 404 : 500);
        return this._sendJson(res, code, {
          ok: false,
          error: code === 403 ? 'Access to symbolic link blocked' : 'File unavailable',
        });
      }
    }

    let handedOff = false;
    try {
      if (cancelled()) return;
      const fdStat = await fh.stat();
      if (cancelled()) return;
      if (!fdStat.isFile() || (st.ino && fdStat.ino && (fdStat.ino !== st.ino || fdStat.dev !== st.dev))) {
        return this._sendJson(res, 403, { ok: false, error: 'Target changed during read' });
      }
      if (isSandboxHtmlDoc && !rangeInfo && fdStat.size <= 2 * 1024 * 1024) {
        const rawHtml = await fh.readFile({ encoding: 'utf8' });
        if (cancelled()) return;
        const bridgeTag = '<script>(function(){if(window.__agPrismSandboxBridge)return;window.__agPrismSandboxBridge=1;var post=function(m){try{window.parent&&window.parent!==window&&window.parent.postMessage(m,"*")}catch(_){}};var origErr=console.error;console.error=function(){try{var msg=Array.prototype.slice.call(arguments).map(function(a){return typeof a==="string"?a:JSON.stringify(a)}).join(" ");post({type:"ag-prism-sandbox-console",level:"error",message:msg.slice(0,500)})}catch(_){}return origErr.apply(console,arguments)};window.addEventListener("error",function(e){post({type:"ag-prism-sandbox-console",level:"error",message:String((e&&e.message)||"Uncaught error").slice(0,500)})});window.addEventListener("unhandledrejection",function(e){var r=e&&e.reason;post({type:"ag-prism-sandbox-console",level:"error",message:String((r&&r.message)||r||"Unhandled rejection").slice(0,500)})});window.addEventListener("pointerdown",function(e){if(e&&e.button!==2)post({type:"ag-prism-sandbox-dismiss"})},true);window.addEventListener("keydown",function(e){if(e&&e.key==="Escape")post({type:"ag-prism-sandbox-dismiss"})},true);window.addEventListener("contextmenu",function(e){if(!e||e.shiftKey)return;e.preventDefault();var sel="";try{sel=String((window.getSelection&&window.getSelection().toString())||"").trim()}catch(_){}var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;var href=a&&a.getAttribute?String(a.getAttribute("href")||a.href||"").trim():"";post({type:"ag-prism-sandbox-contextmenu",clientX:e.clientX,clientY:e.clientY,selectedText:sel,linkHref:href})});})();</script>';
        const injected = /<head[^>]*>/i.test(rawHtml)
          ? rawHtml.replace(/<head[^>]*>/i, (m) => m + bridgeTag)
          : /<html[^>]*>/i.test(rawHtml)
            ? rawHtml.replace(/<html[^>]*>/i, (m) => m + bridgeTag)
            : /^\s*<!doctype\b[^>]*>/i.test(rawHtml)
              ? rawHtml.replace(/^\s*<!doctype\b[^>]*>/i, (m) => m + bridgeTag)
              : bridgeTag + rawHtml;
        const buf = Buffer.from(injected, 'utf8');
        res.writeHead(200, { ...baseHeaders, 'Content-Length': buf.length });
        res.end(buf);
        return;
      }

      const effectiveRange = rangeInfo ? parseHttpByteRange(req.headers.range, fdStat.size) : null;
      if (effectiveRange && effectiveRange.unsatisfiable) {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${fdStat.size}`,
          'Content-Length': 0,
        });
        res.end();
        return;
      }

      let stream;
      if (effectiveRange) {
        res.writeHead(206, {
          ...baseHeaders,
          'Content-Range': `bytes ${effectiveRange.start}-${effectiveRange.end}/${fdStat.size}`,
          'Content-Length': effectiveRange.length,
        });
        stream = fh.createReadStream({ start: effectiveRange.start, end: effectiveRange.end, autoClose: true });
      } else {
        res.writeHead(200, { ...baseHeaders, 'Content-Length': fdStat.size });
        if (fdStat.size === 0) {
          res.end();
          return;
        }
        stream = fh.createReadStream({ autoClose: true });
      }
      const cleanup = () => {
        if (!stream.destroyed) stream.destroy();
      };
      req.once('aborted', cleanup);
      res.once('close', cleanup);
      stream.on('error', () => {
        cleanup();
        if (!res.headersSent) this._sendJson(res, 500, { ok: false, error: 'Stream read error' });
        else res.destroy();
      });
      handedOff = true;
      if (cancelled()) return cleanup();
      try { stream.pipe(res); } catch (error) { cleanup(); throw error; }
    } finally {
      if (!handedOff && fh) {
        await fh.close().catch(() => {});
      }
    }
  }

  async _handleHttpRequest(req, res) {
    try {
      if (!this._isValidHostHeader(req)) {
        return this._sendJson(res, 403, { ok: false, error: 'Forbidden Host header' });
      }

      const rawUrl = req.url || '/';
      const rawPathname = rawUrl.split('?')[0];
      const u = new URL(rawUrl, `http://127.0.0.1:${this.port || 80}`);
      const pathname = u.pathname;
      const isSandboxRoute = pathname.startsWith('/sandbox/');
      const isStreamOrViewer = pathname === '/stream' || pathname === '/viewer';

      if (!this._isTrustedOriginAndFetchSite(req, { isSandbox: isSandboxRoute, isViewerOrStream: isStreamOrViewer })) {
        return this._sendJson(res, 403, { ok: false, error: 'Cross-site request blocked' });
      }

      if (req.method === 'OPTIONS') {
        if (isSandboxRoute || pathname === '/stream') {
          res.writeHead(204, {
            ...this._resolveCorsHeaders(req, { isSandbox: isSandboxRoute }),
            'Access-Control-Allow-Headers': 'Range, Content-Type',
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Max-Age': '600',
            'Referrer-Policy': 'no-referrer',
          });
          res.end();
          return;
        }
        res.writeHead(204, { 'Referrer-Policy': 'no-referrer' });
        res.end();
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return this._sendJson(res, 405, { ok: false, error: 'Method not allowed' });
      }

      // 1. 单目录只读子令牌沙盒路由: /sandbox/<sandboxTok>/<mountId>/<relPath...>
      if (isSandboxRoute) {
        const rawSegs = rawPathname.slice('/sandbox/'.length).split('/');
        if (rawSegs.length < 3) {
          return this._sendJson(res, 404, { ok: false, error: 'Invalid sandbox path' });
        }
        let pathTok = '';
        let mountId = '';
        let decodedRelSegs;
        try {
          pathTok = decodeURIComponent(rawSegs[0]);
          mountId = decodeURIComponent(rawSegs[1]);
          decodedRelSegs = rawSegs.slice(2).map((s) => decodeURIComponent(s));
        } catch {
          return this._sendJson(res, 400, { ok: false, error: 'Malformed URI encoding' });
        }
        if (!/^[0-9a-f]{16}$/.test(mountId)) {
          return this._sendJson(res, 404, { ok: false, error: 'Invalid sandbox mount' });
        }
        const expectedSandboxTok = this._deriveSandboxToken(mountId);
        if (!constantTimeTokenMatch(expectedSandboxTok, pathTok)) {
          return this._sendJson(res, 401, { ok: false, error: 'Unauthorized sandbox token' });
        }
        if (decodedRelSegs.some((seg) => seg === '..' || seg.includes('\\') || seg.includes('/') || OMNI_CONTROL_CHAR_RE.test(seg))) {
          return this._sendJson(res, 403, { ok: false, error: 'Sandbox path traversal blocked' });
        }
        const realRoot = this._resolveSandboxRoot(mountId);
        if (!realRoot) {
          return this._sendJson(res, 404, { ok: false, error: 'Sandbox mount expired or not found' });
        }
        const subRel = decodedRelSegs.filter(Boolean).join(path.sep);
        if (!subRel) {
          return this._sendJson(res, 404, { ok: false, error: 'Missing sandbox file path' });
        }
        const candidate = path.resolve(realRoot, subRel);
        const relToRoot = path.relative(realRoot, candidate);
        if (!relToRoot || relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) {
          return this._sendJson(res, 403, { ok: false, error: 'Sandbox path traversal blocked' });
        }
        if (isBlockedUncPath(candidate) || isSensitiveFilePath(candidate)) {
          return this._sendJson(res, 403, { ok: false, error: 'Access to sensitive file blocked' });
        }
        let candLstat;
        try {
          candLstat = await fs.promises.lstat(candidate);
        } catch {
          return this._sendJson(res, 404, { ok: false, error: 'Sandbox asset not found' });
        }
        if (candLstat.isSymbolicLink()) {
          return this._sendJson(res, 403, { ok: false, error: 'Access to symbolic link blocked' });
        }
        let realTarget;
        try {
          realTarget = await realpathNativeCleanAsync(candidate);
        } catch {
          return this._sendJson(res, 404, { ok: false, error: 'Sandbox asset not found' });
        }
        if (isBlockedUncPath(realTarget) || hasWindowsShortNameSegment(realTarget) || isSensitiveFilePath(realTarget)) {
          return this._sendJson(res, 403, { ok: false, error: 'Access to sensitive file blocked' });
        }
        const realRel = path.relative(realRoot, realTarget);
        if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
          return this._sendJson(res, 403, { ok: false, error: 'Sandbox symlink escape blocked' });
        }
        let st;
        try {
          st = await fs.promises.lstat(realTarget);
        } catch (err) {
          const code = err?.code === 'ENOENT' ? 404 : 400;
          return this._sendJson(res, code, { ok: false, error: 'Sandbox asset not found' });
        }
        if (st.isSymbolicLink()) {
          return this._sendJson(res, 403, { ok: false, error: 'Access to symbolic link blocked' });
        }
        if (!st.isFile()) {
          return this._sendJson(res, 400, { ok: false, error: 'Target is not a regular file' });
        }
        return await this._serveFileStream(req, res, realTarget, {
          isSandbox: true,
          resolved: { realTarget, stat: st },
        });
      }

      // 2. 主鉴权令牌常量时间校验（沙盒子令牌在此 100% 拒绝）
      const headerTok = typeof req.headers['x-prism-token'] === 'string' ? req.headers['x-prism-token'].trim() : '';
      const queryTok = u.searchParams.get('token') || '';
      const providedTok = headerTok || queryTok;
      if (!constantTimeTokenMatch(this.token, providedTok)) {
        return this._sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }

      if (pathname === '/health') {
        return this._sendJson(res, 200, { ok: true, pid: process.pid, version: this.version });
      }

      if (pathname === '/meta') {
        const rawPath = u.searchParams.get('path') || '';
        const parsed = parseRawPathInput(rawPath);
        if (parsed.blockedUnc) return this._sendJson(res, 403, { ok: false, error: 'Blocked remote UNC path' });
        const absPath = parsed.cleanPath;
        if (!absPath) return this._sendJson(res, 400, { ok: false, error: 'Missing path parameter' });

        const headBytes = u.searchParams.has('headBytes')
          ? parseInt(u.searchParams.get('headBytes'), 10)
          : DEFAULT_HEAD_BYTES;
        const offset = u.searchParams.has('offset') ? parseInt(u.searchParams.get('offset'), 10) : 0;

        let sliceRes;
        try {
          sliceRes = await readSafeFileSlice(absPath, offset, headBytes);
        } catch (err) {
          const code = err?.statusCode || (err?.code === 'ENOENT' ? 404 : 400);
          return this._sendJson(res, code, { ok: false, error: err?.message || 'Unable to read file metadata' });
        }

        const ext = path.extname(absPath).toLowerCase();
        const previewKind = detectPreviewKind(absPath, MIME_BY_EXT[ext] || '');
        const forceBinary =
          previewKind === 'video' || previewKind === 'audio' || previewKind === 'pdf' || previewKind === 'font' ||
          (previewKind === 'image' && ext !== '.svg');
        const isBinary = forceBinary || sliceRes.hasNullByte;
        const mime = lookupMimeType(absPath, isBinary);

        const payload = {
          ok: true,
          path: absPath,
          name: path.basename(absPath),
          ext,
          size: sliceRes.stat.size,
          mtimeMs: sliceRes.stat.mtimeMs,
          mime,
          isBinary,
          previewKind,
        };
        if (!isBinary) {
          payload.textSlice = sliceRes.buffer.toString('utf8');
          payload.truncated = sliceRes.truncated;
          payload.nextOffset = sliceRes.nextOffset;
        }
        return this._sendJson(res, 200, payload);
      }

      if (pathname === '/stream') {
        const rawPath = u.searchParams.get('path') || '';
        const parsed = parseRawPathInput(rawPath);
        if (parsed.blockedUnc) return this._sendJson(res, 403, { ok: false, error: 'Blocked remote UNC path' });
        const absPath = parsed.cleanPath;
        if (!absPath) return this._sendJson(res, 400, { ok: false, error: 'Missing path parameter' });
        return await this._serveFileStream(req, res, absPath, { isSandbox: false });
      }

      if (pathname === '/sandbox-init') {
        const rawPath = u.searchParams.get('path') || '';
        const parsed = parseRawPathInput(rawPath);
        if (parsed.blockedUnc) return this._sendJson(res, 403, { ok: false, error: 'Blocked remote UNC path' });
        const absPath = parsed.cleanPath;
        if (!absPath) return this._sendJson(res, 400, { ok: false, error: 'Missing path parameter' });

        let realHtmlPath;
        try {
          const resolved = await resolveSafeFileRealPath(absPath, { allowDir: false });
          realHtmlPath = resolved.realTarget;
        } catch (err) {
          const code = err?.statusCode || (err?.code === 'ENOENT' ? 404 : 400);
          return this._sendJson(res, code, { ok: false, error: err?.message || 'HTML file unavailable' });
        }

        const realRootDir = path.dirname(realHtmlPath);
        const fileName = path.basename(realHtmlPath);
        const mountId = this._registerSandboxDir(realRootDir);
        const sandboxTok = this._deriveSandboxToken(mountId);
        const sandboxUrl = `${this.baseUrl}/sandbox/${sandboxTok}/${mountId}/${encodeURIComponent(fileName)}`;
        return this._sendJson(res, 200, {
          ok: true,
          mountId,
          fileName,
          url: sandboxUrl,
          sandboxUrl,
        });
      }

      if (pathname === '/viewer') {
        const rawPath = u.searchParams.get('path') || '';
        const reqKind = (u.searchParams.get('kind') || 'auto').trim().toLowerCase();
        const parsed = rawPath ? parseRawPathInput(rawPath) : { cleanPath: '', blockedUnc: false };
        if (parsed.blockedUnc) {
          return this._sendJson(res, 403, { ok: false, error: 'Blocked remote UNC path' });
        }
        const absPath = parsed.cleanPath;

        let st = null;
        let realTargetPath = '';
        if (absPath) {
          try {
            const resolved = await resolveSafeFileRealPath(absPath, { allowDir: false });
            realTargetPath = resolved.realTarget;
            st = resolved.stat;
          } catch (err) {
            if (err?.statusCode === 403) {
              return this._sendJson(res, 403, { ok: false, error: err.message });
            }
            st = null;
          }
          if (!st && reqKind !== 'mermaid') {
            return this._sendJson(res, 404, { ok: false, error: 'Target file not found' });
          }
        } else if (reqKind !== 'mermaid') {
          return this._sendJson(res, 400, { ok: false, error: 'Missing path parameter' });
        }

        const wbMod = await this._loadWorkbenchModule();
        const mime = absPath ? lookupMimeType(absPath, false) : 'text/plain; charset=utf-8';
        let resolvedKind = reqKind;
        if (!resolvedKind || resolvedKind === 'auto') {
          if (wbMod && typeof wbMod.detectWorkbenchKind === 'function') {
            resolvedKind = wbMod.detectWorkbenchKind(absPath, mime) || detectPreviewKind(absPath, mime);
          } else {
            resolvedKind = detectPreviewKind(absPath, mime);
          }
        }

        let sandboxUrl = '';
        if (resolvedKind === 'html' && realTargetPath && st) {
          const mountId = this._registerSandboxDir(path.dirname(realTargetPath));
          const sandboxTok = this._deriveSandboxToken(mountId);
          sandboxUrl = `${this.baseUrl}/sandbox/${sandboxTok}/${mountId}/${encodeURIComponent(path.basename(realTargetPath))}`;
        }

        const theme = u.searchParams.get('theme') === 'light' ? 'light' : 'dark';
        const rawPal = u.searchParams.get('palette') || 'obsidian';
        const palette = rawPal === 'warm' || rawPal === 'host' ? rawPal : 'obsidian';
        const lightPreset = u.searchParams.get('lightPreset') === 'alabaster' ? 'alabaster' : 'crystal';
        const rawAccent = u.searchParams.get('accent') || 'follow';
        const accent = ['follow', 'cobalt', 'iris', 'amber', 'mono'].includes(rawAccent) ? rawAccent : 'follow';
        const rawCorners = u.searchParams.get('corners') || 'balanced';
        const corners = ['sharp', 'balanced', 'soft'].includes(rawCorners) ? rawCorners : 'balanced';
        const rawLang = u.searchParams.get('lang') || 'zh-CN';
        const lang = normalizeViewerLang(rawLang);
        const embed = String(u.searchParams.get('embed') || '').trim().toLowerCase();

        const ctx = {
          baseUrl: this.baseUrl,
          port: this.port,
          token: this.token,
          path: absPath,
          filePath: absPath,
          embed,
          name: absPath ? path.basename(absPath) : u.searchParams.get('name') || 'Mermaid Diagram',
          fileName: absPath ? path.basename(absPath) : u.searchParams.get('name') || 'Mermaid Diagram',
          ext: absPath ? path.extname(absPath).toLowerCase() : '',
          size: st ? st.size : 0,
          mtimeMs: st ? st.mtimeMs : 0,
          mime,
          kind: resolvedKind,
          previewKind: resolvedKind,
          streamUrl: absPath
            ? `${this.baseUrl}/stream?token=${encodeURIComponent(this.token)}&path=${encodeURIComponent(absPath)}`
            : '',
          metaUrl: absPath
            ? `${this.baseUrl}/meta?token=${encodeURIComponent(this.token)}&path=${encodeURIComponent(absPath)}`
            : '',
          sandboxInitUrl: absPath
            ? `${this.baseUrl}/sandbox-init?token=${encodeURIComponent(this.token)}&path=${encodeURIComponent(absPath)}`
            : '',
          sandboxUrl,
          theme,
          palette,
          lightPreset,
          accent,
          accentTone: accent,
          corners,
          cornerStyle: corners,
          lang,
          language: lang,
          version: this.version,
        };

        const html =
          wbMod && typeof wbMod.renderWorkbenchHtml === 'function'
            ? await wbMod.renderWorkbenchHtml(ctx)
            : buildFallbackViewerHtml(ctx);
        const bodyBuf = Buffer.from(String(html || ''), 'utf8');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': bodyBuf.length,
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': VIEWER_CSP,
        });
        if (req.method === 'HEAD') res.end();
        else res.end(bodyBuf);
        return;
      }

      return this._sendJson(res, 404, { ok: false, error: 'Route not found' });
    } catch (err) {
      if (!res.headersSent) {
        this._sendJson(res, 500, { ok: false, error: err?.message || 'Internal server error' });
      } else {
        res.destroy();
      }
    }
  }

  // ── CDP Binding RPC Dispatcher (`__agPrismOmniCall`) ──────────────────────
  async handleRpcAction(action, rawParams = {}, rpcCtx = null) {
    const act = String(action || rawParams?.action || 'getServerInfo').trim();
    if (act === 'getServerInfo') {
      await this.start();
      return this.getServerInfo();
    }

    if (act === 'resolvePath') {
      const parsed = parseRawPathInput(rawParams.rawPath ?? rawParams.path ?? '', rawParams.workspaceHint || '');
      if (parsed.blockedUnc) {
        return {
          ok: false,
          blockedUnc: true,
          error: 'Blocked remote UNC path',
          exists: false,
          path: '',
          absPath: '',
          relPath: '',
          line: null,
          endLine: null,
          col: null,
          lineStart: null,
          lineEnd: null,
          isDir: false,
          size: 0,
          ext: '',
        };
      }
      if (!parsed.cleanPath) {
        return {
          ok: false,
          exists: false,
          path: '',
          absPath: '',
          relPath: '',
          line: null,
          endLine: null,
          col: null,
          lineStart: null,
          lineEnd: null,
          isDir: false,
          size: 0,
          ext: '',
        };
      }
      let isSens = isSensitiveFilePath(parsed.cleanPath) || hasUserShortNameOutsideOsTmp(parsed.cleanPath);
      let st = null;
      if (!isSens) {
        try {
          const lst = await fs.promises.lstat(parsed.cleanPath);
          const realP = await realpathNativeCleanAsync(parsed.cleanPath).catch(() => '');
          if (realP && (isSensitiveFilePath(realP) || isBlockedUncPath(realP) || hasWindowsShortNameSegment(realP))) {
            isSens = true;
          } else if (!lst.isSymbolicLink()) {
            st = lst;
          }
        } catch {
          st = null;
        }
      }
      const exists = !isSens && Boolean(st);
      const isDir = !isSens && Boolean(st && st.isDirectory());
      const size = !isSens && st && st.isFile() ? st.size : 0;
      const ext = isDir ? '' : path.extname(parsed.cleanPath).toLowerCase();
      return {
        ok: true,
        exists,
        path: parsed.cleanPath,
        absPath: parsed.cleanPath,
        relPath: parsed.relPath || path.basename(parsed.cleanPath),
        name: path.basename(parsed.cleanPath),
        line: parsed.lineStart,
        endLine: parsed.lineEnd,
        col: parsed.col ?? null,
        lineStart: parsed.lineStart,
        lineEnd: parsed.lineEnd,
        isDir,
        size,
        ext,
        previewKind: isDir ? 'directory' : detectPreviewKind(parsed.cleanPath),
        isSensitive: isSens,
      };
    }

    if (act === 'revealInFolder') {
      const plat = typeof this.execHooks?.platform === 'string' ? this.execHooks.platform : process.platform;
      const rawPathInput = String(rawParams.path ?? rawParams.rawPath ?? '').trim();
      const rawUriInput = String(rawParams.rawUri ?? '').trim();
      const wsHint = String(rawParams.workspaceHint ?? '').trim();
      if ((rawPathInput && isBlockedUncPath(rawPathInput)) || (rawUriInput && isBlockedUncPath(rawUriInput))) {
        return { ok: false, code: 'BLOCKED_UNC', error: 'Blocked remote UNC path' };
      }
      if (isRemotePathInput(rawUriInput, plat) || isRemotePathInput(rawPathInput, plat)) {
        return { ok: false, code: 'REMOTE_PATH', error: 'Cloud or remote file is not stored on local disk' };
      }
      const strippedPath = stripPathDecoration(rawPathInput);
      const isLocalFileUri = /^file:\/\/(?:\/|localhost\/)/i.test(stripPathDecoration(rawUriInput));
      let parsed;
      if (!strippedPath && rawUriInput) {
        parsed = parseRawPathInput(rawUriInput, wsHint);
      } else if (strippedPath && !isAbsolutePathLike(strippedPath, plat) && isLocalFileUri) {
        const uriParsed = parseRawPathInput(rawUriInput, wsHint);
        if (uriParsed.blockedUnc) return { ok: false, code: 'BLOCKED_UNC', error: 'Blocked remote UNC path' };
        parsed = uriParsed.cleanPath ? uriParsed : parseRawPathInput(rawPathInput, wsHint);
      } else {
        if (strippedPath && !isAbsolutePathLike(strippedPath, plat) && isRemotePathInput(wsHint, plat)) {
          return { ok: false, code: 'REMOTE_PATH', error: 'Cloud or remote file is not stored on local disk' };
        }
        parsed = parseRawPathInput(rawPathInput, wsHint);
      }
      if (parsed.blockedUnc) return { ok: false, code: 'BLOCKED_UNC', error: 'Blocked remote UNC path' };
      if (!parsed.cleanPath) return { ok: false, code: 'INVALID_PATH', error: 'Invalid path' };
      if (isSensitiveFilePath(parsed.cleanPath) || hasUserShortNameOutsideOsTmp(parsed.cleanPath)) {
        return { ok: false, code: 'BLOCKED_SENSITIVE', error: 'Access to sensitive path blocked' };
      }
      let realTarget;
      let st;
      try {
        const lst = await fs.promises.lstat(parsed.cleanPath);
        if (lst.isSymbolicLink()) return { ok: false, code: 'SYMLINK_BLOCKED', error: 'Access to symbolic link blocked' };
        realTarget = await realpathNativeCleanAsync(parsed.cleanPath);
        if (isBlockedUncPath(realTarget)) return { ok: false, code: 'BLOCKED_UNC', error: 'Blocked remote UNC target' };
        if (hasWindowsShortNameSegment(realTarget) || isSensitiveFilePath(realTarget)) {
          return { ok: false, code: 'BLOCKED_SENSITIVE', error: 'Access to sensitive target blocked' };
        }
        st = await fs.promises.lstat(realTarget);
        if (st.isSymbolicLink()) return { ok: false, code: 'SYMLINK_BLOCKED', error: 'Access to symbolic link blocked' };
      } catch {
        return { ok: false, code: 'NOT_FOUND', error: 'Target path does not exist' };
      }
      const absPath = parsed.cleanPath;
      const isDir = st.isDirectory();
      if (this.execHooks && typeof this.execHooks.revealInFolder === 'function') {
        await this.execHooks.revealInFolder(absPath, { isDir });
        return { ok: true, absPath, isDir };
      }
      const spawnFn = typeof this.execHooks?.spawnReveal === 'function' ? this.execHooks.spawnReveal : spawn;
      if (spawnFn === spawn && !this.execHooks?.allowInTest && isAutomatedTestRuntime()) {
        return { ok: true, absPath, isDir, skippedInTest: true };
      }
      if (plat === 'win32') {
        // On Windows, libuv wraps unquoted /select,<path with spaces> in outer quotes, breaking explorer.exe.
        // Pass /select,"<path>" verbatim when free of commas, quotes, and trailing backslashes; otherwise open parent dir.
        const { args, opts } = buildWindowsExplorerRevealInvocation(realTarget, isDir);
        const child = spawnFn('explorer.exe', args, opts);
        child?.on?.('error', () => {});
        child?.unref?.();
      } else if (plat === 'darwin') {
        const args = isDir ? [realTarget] : ['-R', realTarget];
        const child = spawnFn('open', args, { detached: true, stdio: 'ignore', shell: false });
        child?.on?.('error', () => {});
        child?.unref?.();
      } else {
        const targetDir = isDir ? realTarget : path.dirname(realTarget);
        const child = spawnFn('xdg-open', [targetDir], { detached: true, stdio: 'ignore', shell: false });
        child?.on?.('error', () => {});
        child?.unref?.();
      }
      return { ok: true, absPath, isDir };
    }

    if (act === 'healWindowFocus') {
      const now = Date.now();
      if (this._lastHealFocusAt > 0 && now >= this._lastHealFocusAt && now - this._lastHealFocusAt < HEAL_FOCUS_COOLDOWN_MS) {
        return { ok: true, healed: false, throttled: true };
      }
      this._lastHealFocusAt = now;
      const reason = String(rawParams.reason || 'manual').slice(0, 64);
      if (typeof this.execHooks?.healWindowFocus === 'function') {
        try {
          const res = await this.execHooks.healWindowFocus({ reason }, rpcCtx);
          return { ok: true, healed: Boolean(res?.healed ?? res === true) };
        } catch (err) {
          return { ok: true, healed: false, error: String(err?.message || err).slice(0, 160) };
        }
      }
      return { ok: true, healed: false };
    }

    if (act === 'openExternal') {
      const rawTarget = String(rawParams.target ?? rawParams.url ?? rawParams.path ?? '').trim();
      if (!rawTarget || /[\x00-\x1f\x7f]/.test(rawTarget)) {
        return { ok: false, blocked: true, error: 'Invalid or unsafe target' };
      }
      if (isBlockedUncPath(rawTarget)) {
        return { ok: false, blocked: true, error: 'Blocked remote UNC path' };
      }

      // 分支 A: 网页或邮件协议白名单 (http / https / mailto)
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawTarget) && !/^[A-Za-z]:[\\/]/.test(rawTarget)) {
        let parsedUrl;
        try { parsedUrl = new URL(rawTarget); } catch {
          return { ok: false, blocked: true, error: 'Malformed URL' };
        }
        const proto = parsedUrl.protocol.toLowerCase();
        if (proto !== 'http:' && proto !== 'https:' && proto !== 'mailto:') {
          return { ok: false, blocked: true, error: `Blocked unsafe protocol: ${proto}` };
        }
        const safeHref = parsedUrl.href;
        if (/[\x00-\x1f\x7f]/.test(safeHref)) return { ok: false, blocked: true, error: 'Invalid or unsafe target' };
        const hooks = this.execHooks;
        if (typeof hooks?.openExternal === 'function') {
          await hooks.openExternal(safeHref, { kind: 'url' });
          return { ok: true, target: safeHref, kind: 'url' };
        }
        const spawnExternal = typeof hooks?.spawnExternal === 'function' ? hooks.spawnExternal : spawn;
        const targetPlatform = typeof hooks?.platform === 'string' ? hooks.platform : process.platform;
        const opts = { detached: true, stdio: 'ignore' };
        const child = targetPlatform === 'win32'
          ? spawnExternal('explorer.exe', [safeHref.replace(/"/g, '%22').replace(/,/g, '%2C')], { ...opts, windowsHide: true })
          : targetPlatform === 'darwin'
            ? spawnExternal('open', ['--', safeHref], opts)
            : spawnExternal('xdg-open', [safeHref], opts);
        child?.on?.('error', () => {});
        child?.unref?.();
        return { ok: true, target: safeHref, kind: 'url' };
      }

      // 分支 B: 已存在且非敏感、非可执行脚本/快捷方式的本地文件（经 realpath 双重校验）
      const parsed = parseRawPathInput(rawTarget, rawParams.workspaceHint || '');
      if (parsed.blockedUnc) return { ok: false, blocked: true, error: 'Blocked remote UNC path' };
      if (!parsed.cleanPath) return { ok: false, error: 'Invalid file path' };
      if (hasNonDriveColonSegment(parsed.cleanPath) || isSensitiveFilePath(parsed.cleanPath)) {
        return { ok: false, blocked: true, error: 'Blocked sensitive file' };
      }
      const lexExt = path.extname(parsed.cleanPath).toLowerCase();
      if (BLOCKED_EXTERNAL_EXEC_EXTS.has(lexExt)) {
        return { ok: false, blocked: true, error: `Blocked executable extension: ${lexExt}` };
      }
      let realTarget;
      let st;
      try {
        const resolved = await resolveSafeFileRealPath(parsed.cleanPath, { allowDir: true });
        realTarget = resolved.realTarget;
        st = resolved.stat;
      } catch (err) {
        return { ok: false, blocked: /blocked|sensitive|unc/i.test(String(err?.message || '')), error: err?.message || 'Target file does not exist' };
      }
      const realExt = path.extname(realTarget).toLowerCase();
      if (hasNonDriveColonSegment(realTarget) || BLOCKED_EXTERNAL_EXEC_EXTS.has(realExt)) {
        return { ok: false, blocked: true, error: `Blocked executable target extension: ${realExt}` };
      }
      if (!st.isFile() && !st.isDirectory()) {
        return { ok: false, error: 'Unsupported target type' };
      }
      if (this.execHooks && typeof this.execHooks.openExternal === 'function') {
        await this.execHooks.openExternal(realTarget, { kind: 'file' });
        return { ok: true, target: realTarget, kind: 'file' };
      }
      if (process.platform === 'win32') {
        const winPath = realTarget.replace(/\//g, '\\');
        const child = spawn('explorer.exe', [winPath], { detached: true, stdio: 'ignore', windowsHide: false });
        child.on('error', () => {});
        child.unref();
      } else if (process.platform === 'darwin') {
        const child = spawn('open', [realTarget], { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
      } else {
        const child = spawn('xdg-open', [realTarget], { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
      }
      return { ok: true, target: realTarget, kind: 'file' };
    }

    if (act === 'readTextSlice') {
      const parsed = parseRawPathInput(rawParams.path ?? rawParams.rawPath ?? '', rawParams.workspaceHint || '');
      if (parsed.blockedUnc) return { ok: false, status: 403, error: 'Blocked remote UNC path' };
      if (!parsed.cleanPath) return { ok: false, error: 'Missing path' };
      try {
        const res = await readSafeFileSlice(parsed.cleanPath, rawParams.offset || 0, rawParams.maxBytes || DEFAULT_HEAD_BYTES);
        const text = res.buffer.toString('utf8');
        return {
          ok: true,
          path: parsed.cleanPath,
          size: res.stat.size,
          text,
          textSlice: text,
          truncated: res.truncated,
          nextOffset: res.nextOffset,
        };
      } catch (err) {
        return { ok: false, status: err?.statusCode || 400, error: err?.message || 'Failed to read text slice' };
      }
    }

    return { ok: false, error: `Unknown Omni RPC action: ${act}` };
  }
}
