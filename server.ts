import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import dnsSync from 'node:dns';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

dnsSync.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RAW_PORT = Number(process.env.PORT || 3000);
const PORT = Number.isInteger(RAW_PORT) && RAW_PORT >= 1 && RAW_PORT <= 65535 ? RAW_PORT : 3000;
const DESKTOP_MODE = process.env.XEMVAULT_DESKTOP === '1';
const HOST = DESKTOP_MODE ? '127.0.0.1' : '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';
const SERVER_VERSION = '2.7.0';

const ALLOWED_EXCHANGE_HOSTS = new Set([
  'api.poloniex.com',
  'api.gateio.ws',
  'coincheck.com',
  'yobit.net',
  'api.bitbns.com',
  'bitbns.com',
  'api.zaif.jp',
]);
const ALLOWED_CONTACT_HOSTS = new Set(['script.google.com', 'script.googleusercontent.com']);

function isPrivateOrLoopbackIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  if (parts.some((p) => p.length > 1 && p.startsWith('0'))) return true;
  const octets = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (octets.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = octets;
  return (
    a === 127 ||
    a === 10 ||
    a === 0 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && octets[2] === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 172 && b >= 16 && b <= 31)
  );
}

function isBlockedHost(rawHost: string): boolean {
  const lower = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === 'metadata.google.internal' ||
    lower === '169.254.169.254' ||
    lower === '0.0.0.0' ||
    lower === '::' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (lower.includes(':')) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower)?.[1];
    if (mapped) return isPrivateOrLoopbackIpv4(mapped);
    if (lower.startsWith('::ffff:')) return true;
    if (/^(fe8|fe9|fea|feb|fc|fd|ff)/.test(lower)) return true;
    if (lower.replace(/:/g, '').split('').every((c) => c === '0')) return true;
    if (/^0+(:0+)*:0*1$/.test(lower)) return true;
    return false;
  }
  if (lower.startsWith('0x') || /^\d+$/.test(lower)) return true;
  return isPrivateOrLoopbackIpv4(lower);
}

function validateNodeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('URL node tidak valid');
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  const withScheme = hasScheme ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http:// atau https:// yang didukung');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL node tidak boleh mengandung kredensial');
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new Error('Alamat jaringan internal atau loopback tidak diizinkan');
  }
  const port = parsed.port ? `:${parsed.port}` : '';
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.hostname}${port}${pathname}`;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) return 'Koneksi gagal';
  if (err.name === 'AbortError') return 'Timeout koneksi ke server tujuan';
  const cause = err.cause as { code?: string; message?: string } | undefined;
  const code = cause?.code || '';
  const detail = cause?.message && cause.message !== err.message ? cause.message : '';
  if (code || detail) {
    return `${err.message} (${[code, detail].filter(Boolean).join(': ')})`;
  }
  return err.message;
}

const dnsPublicIpCache = new Map<string, { ips: Array<{ address: string; family: 4 | 6 }>; expiresAtMs: number }>();

async function resolvePublicIps(hostname: string): Promise<Array<{ address: string; family: 4 | 6 }>> {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (isBlockedHost(clean)) {
    throw new Error('Alamat jaringan internal atau loopback tidak diizinkan');
  }
  const ipKind = net.isIP(clean);
  if (ipKind !== 0) {
    return [{ address: clean, family: ipKind === 6 ? 6 : 4 }];
  }
  const cachedDns = dnsPublicIpCache.get(clean);
  if (cachedDns && cachedDns.expiresAtMs > Date.now() && cachedDns.ips.length > 0) {
    return cachedDns.ips;
  }
  const records = await dns.lookup(clean, { all: true, verbatim: true });
  if (!records.length) {
    throw new Error('Hostname tidak dapat diresolusi');
  }
  for (const rec of records) {
    if (isBlockedHost(rec.address)) {
      throw new Error('Hostname mengarah ke alamat jaringan internal atau loopback');
    }
  }
  // Sort IPv4 first to avoid broken IPv6 routes on some cloud/ISP networks
  const resolved = records
    .map((r) => ({ address: r.address, family: (r.family === 6 ? 6 : 4) as 4 | 6 }))
    .sort((a, b) => a.family - b.family);
  if (dnsPublicIpCache.size > 200) {
    const now = Date.now();
    for (const [k, v] of dnsPublicIpCache) {
      if (now >= v.expiresAtMs) dnsPublicIpCache.delete(k);
    }
  }
  dnsPublicIpCache.set(clean, { ips: resolved, expiresAtMs: Date.now() + 60_000 });
  return resolved;
}

async function assertPublicDnsHost(hostname: string): Promise<void> {
  await resolvePublicIps(hostname);
}

interface ExchangeHttpResult {
  status: number;
  text: string;
}

class ExchangeRequestError extends Error {
  code?: string;
  requestSent: boolean;
  constructor(message: string, opts: { code?: string; requestSent: boolean }) {
    super(message);
    this.name = 'ExchangeRequestError';
    this.code = opts.code;
    this.requestSent = opts.requestSent;
  }
}

function exchangeHttpsRequest(params: {
  url: URL;
  targetIp: { address: string; family: 4 | 6 };
  method: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxBytes: number;
}): Promise<ExchangeHttpResult> {
  const { url, targetIp, method, headers, body, timeoutMs, maxBytes } = params;
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const reqHeaders: Record<string, string> = { ...headers, Host: hostname };
  const bodyBuf = method === 'POST' && body !== undefined ? Buffer.from(body, 'utf8') : null;
  if (bodyBuf) {
    reqHeaders['Content-Length'] = String(bodyBuf.byteLength);
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let requestSent = false;
    const finishErr = (err: Error, code?: string) => {
      if (settled) return;
      settled = true;
      reject(new ExchangeRequestError(err.message, { code, requestSent }));
    };

    const req = https.request(
      {
        protocol: 'https:',
        hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method,
        headers: reqHeaders,
        servername: hostname,
        rejectUnauthorized: true,
        agent: false, // Fresh TLS socket per attempt avoids stale keep-alive ECONNRESET
        timeout: timeoutMs,
        lookup: (_host, opts, cb) => {
          // Pin directly to the already SSRF-verified public IP (blocks DNS rebinding)
          if (isBlockedHost(targetIp.address)) {
            cb(new Error('Alamat jaringan internal atau loopback tidak diizinkan'), '', 4);
            return;
          }
          if (opts && typeof opts === 'object' && opts.all) {
            cb(null, [{ address: targetIp.address, family: targetIp.family }] as unknown as string, targetIp.family);
            return;
          }
          cb(null, targetIp.address, targetIp.family);
        },
      },
      (res) => {
        requestSent = true;
        const chunks: Buffer[] = [];
        let total = 0;

        res.on('data', (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > maxBytes) {
            res.destroy();
            req.destroy();
            finishErr(new Error('Respons server melebihi batas ukuran aman'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({
            status: res.statusCode || 502,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });

        res.on('aborted', () => {
          finishErr(new Error('read ECONNRESET (response aborted)'), 'ECONNRESET');
        });

        res.on('error', (resErr: NodeJS.ErrnoException) => {
          finishErr(resErr, resErr.code);
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error('Timeout koneksi ke server tujuan'));
    });

    req.on('error', (reqErr: NodeJS.ErrnoException) => {
      const code = reqErr.code;
      const msg = code && !reqErr.message.includes(code) ? `${reqErr.message} (${code})` : reqErr.message;
      finishErr(new Error(msg), code);
    });

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

interface PinnedHttpResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
}

function pinnedHttpRequest(params: {
  url: URL;
  targetIp: { address: string; family: 4 | 6 };
  method: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxBytes: number;
  discardBody?: boolean;
}): Promise<PinnedHttpResult> {
  const { url, targetIp, method, headers = {}, body, timeoutMs, maxBytes, discardBody = false } = params;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return Promise.reject(new Error('Protokol tujuan tidak didukung'));
  }
  const isHttps = url.protocol === 'https:';
  const defaultPort = isHttps ? 443 : 80;
  const port = url.port ? Number(url.port) : defaultPort;
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const formattedHost = net.isIPv6(hostname) ? `[${hostname}]` : hostname;
  const hostHeader = url.port && Number(url.port) !== defaultPort ? `${formattedHost}:${port}` : formattedHost;
  const reqHeaders: Record<string, string> = { ...headers, Host: hostHeader };
  const bodyBuf = method === 'POST' && body !== undefined ? Buffer.from(body, 'utf8') : null;
  if (bodyBuf) {
    reqHeaders['Content-Length'] = String(bodyBuf.byteLength);
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishErr = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const transport = isHttps ? https : http;
    const requestOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname,
      port,
      path: `${url.pathname}${url.search}`,
      method,
      headers: reqHeaders,
      ...(isHttps ? { rejectUnauthorized: true, ...(net.isIP(hostname) === 0 ? { servername: hostname } : {}) } : {}),
      agent: false,
      timeout: timeoutMs,
      lookup: (_host, opts, cb) => {
        // Pin directly to the already SSRF-verified public IP (blocks DNS rebinding TOCTOU)
        if (isBlockedHost(targetIp.address)) {
          cb(new Error('Alamat jaringan internal atau loopback tidak diizinkan'), '', 4);
          return;
        }
        if (opts && typeof opts === 'object' && opts.all) {
          cb(null, [{ address: targetIp.address, family: targetIp.family }] as unknown as string, targetIp.family);
          return;
        }
        cb(null, targetIp.address, targetIp.family);
      },
    };

    const req = transport.request(requestOptions, (res) => {
      if (discardBody) {
        res.resume();
        res.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({ status: res.statusCode || 502, headers: res.headers, text: '' });
        });
        res.on('error', (resErr) => finishErr(resErr));
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      res.on('data', (chunk: Buffer) => {
        total += chunk.byteLength;
        if (total > maxBytes) {
          res.destroy();
          req.destroy();
          finishErr(new Error('Respons server melebihi batas ukuran aman'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (settled) return;
        settled = true;
        resolve({
          status: res.statusCode || 502,
          headers: res.headers,
          text: Buffer.concat(chunks).toString('utf8'),
        });
      });
      res.on('aborted', () => finishErr(new Error('Koneksi ke server terputus sebelum selesai')));
      res.on('error', (resErr) => finishErr(resErr));
    });

    req.on('timeout', () => {
      req.destroy(new Error('Timeout koneksi ke server tujuan'));
    });
    req.on('error', (reqErr) => {
      finishErr(reqErr);
    });

    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

async function readTextLimited(resp: Response, maxBytes = 2_000_000): Promise<string> {
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          throw new Error('Respons server melebihi batas ukuran aman');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const EXCHANGE_AUTH_HEADER_NAMES = new Set([
  'key',
  'signtimestamp',
  'signature',
  'timestamp',
  'sign',
  'access-key',
  'access-nonce',
  'access-signature',
  'x-bitbns-apikey',
  'x-bitbns-payload',
  'x-bitbns-signature',
]);

function getPublicMarketCacheTtlMs(url: URL, method: string, hasAuthHeaders: boolean): number {
  if (method !== 'GET' || hasAuthHeaders) return 0;
  const lowerPath = url.pathname.toLowerCase();
  if (lowerPath.includes('orderbook') || lowerPath.includes('order_book') || lowerPath.includes('/depth')) {
    return 1500;
  }
  if (lowerPath.includes('candle') || lowerPath.includes('/ohlc')) {
    return 10_000;
  }
  if (lowerPath.includes('ticker') || lowerPath.includes('/trades') || lowerPath.includes('tradedetails')) {
    return 2000;
  }
  // Trade limits & market metadata rarely change
  if (/^\/markets\/[a-z0-9_]+$/i.test(url.pathname) || /^\/api\/v4\/spot\/currency_pairs\/[a-z0-9_]+$/i.test(url.pathname)) {
    return 300_000;
  }
  return 0;
}

function getRetryAfterSeconds(bucket: Map<string, { count: number; resetMs: number }>, key: string): number {
  const entry = bucket.get(key);
  if (!entry) return 5;
  return Math.max(1, Math.min(60, Math.ceil((entry.resetMs - Date.now()) / 1000)));
}

const LOCAL_ACCESS_TOKEN = (process.env.XEMVAULT_LOCAL_TOKEN || '').trim();
const EXPECTED_LOOPBACK_HOST = `127.0.0.1:${PORT}`;

function safeTokenEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getEffectiveHost(req: express.Request): string {
  const fwd = req.headers['x-forwarded-host'];
  if (!DESKTOP_MODE && typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().toLowerCase();
  }
  return String(req.headers.host || '').trim().toLowerCase();
}

function isSameOriginHeader(originHeader: string, expectedHost: string): boolean {
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    // 1) Baseline security headers
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
    );
    const csp = DESKTOP_MODE
      ? "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
      : "object-src 'none'; base-uri 'self'; form-action 'self'";
    res.setHeader('Content-Security-Policy', csp);

    // 2) DNS-rebinding & loopback host guard on desktop fixed port (127.0.0.1:47891)
    if (DESKTOP_MODE) {
      const host = String(req.headers.host || '').trim().toLowerCase();
      if (host !== EXPECTED_LOOPBACK_HOST) {
        res.status(403).json({ error: 'Host lokal tidak diizinkan.' });
        return;
      }
    }

    next();
  });

  // 3) Lightweight in-memory rate limiters & public market micro-cache (prevents HTTP 429 during live polling)
  const apiHits = new Map<string, { count: number; resetMs: number }>();
  const exchangePublicHits = new Map<string, { count: number; resetMs: number }>();
  const exchangePrivateHits = new Map<string, { count: number; resetMs: number }>();
  const contactHits = new Map<string, { count: number; resetMs: number }>();
  const exchangePublicCache = new Map<
    string,
    { status: number; text: string; expiresAtMs: number; staleUntilMs: number }
  >();
  const exchangeInFlight = new Map<string, Promise<ExchangeHttpResult>>();
  const MAX_CACHE_ENTRIES = 250;

  const checkRate = (bucket: Map<string, { count: number; resetMs: number }>, key: string, max: number, windowMs: number) => {
    const now = Date.now();
    const cur = bucket.get(key);
    if (!cur || now >= cur.resetMs) {
      bucket.set(key, { count: 1, resetMs: now + windowMs });
      if (bucket.size > 500) {
        for (const [k, v] of bucket) {
          if (now >= v.resetMs) bucket.delete(k);
        }
      }
      return true;
    }
    cur.count += 1;
    return cur.count <= max;
  };

  // 4) Strict Origin, Sec-Fetch-Site, and fail-closed Electron session-token guard on all /api/* routes
  app.use('/api', (req, res, next) => {
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
    if (secFetchSite === 'cross-site') {
      res.status(403).json({ error: 'Permintaan lintas situs ke API lokal ditolak.' });
      return;
    }

    const originHeader = req.headers.origin;
    if (typeof originHeader === 'string' && originHeader.trim()) {
      const expectedHost = getEffectiveHost(req);
      if (!expectedHost || !isSameOriginHeader(originHeader.trim(), expectedHost)) {
        res.status(403).json({ error: 'Origin permintaan tidak cocok dengan server.' });
        return;
      }
    }

    // In Electron desktop mode, strictly require the ephemeral per-launch token (fail-closed)
    if (DESKTOP_MODE) {
      const providedToken = String(req.headers['x-xemvault-token'] || '').trim();
      if (!LOCAL_ACCESS_TOKEN || !safeTokenEqual(providedToken, LOCAL_ACCESS_TOKEN)) {
        res.status(403).json({ error: 'Akses API lokal memerlukan sesi resmi XemVault.' });
        return;
      }
    }

    const clientKey = req.socket.remoteAddress || 'local';
    if (!checkRate(apiHits, clientKey, 600, 60_000)) {
      const retrySec = getRetryAfterSeconds(apiHits, clientKey);
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({ error: `Terlalu banyak permintaan. Coba lagi dalam ${retrySec} detik.` });
      return;
    }
    if (req.path.startsWith('/contact/')) {
      if (!checkRate(contactHits, clientKey, 20, 60_000)) {
        const retrySec = getRetryAfterSeconds(contactHits, clientKey);
        res.setHeader('Retry-After', String(retrySec));
        res.status(429).json({ error: `Batas kirim pesan tercapai. Tunggu ${retrySec} detik.` });
        return;
      }
    }

    next();
  });

  app.use(express.json({ limit: '512kb' }));
  app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
      res.status(err.type === 'entity.too.large' ? 413 : 400).json({
        error: err.type === 'entity.too.large' ? 'Ukuran payload melebihi batas aman.' : 'Format JSON permintaan tidak valid.',
      });
      return;
    }
    next(err);
  });

  // 1) Live Market Price & World FX Rates
  app.get('/api/market/prices', async (_req, res) => {
    try {
      let xemUsdPrice = 0;
      let change24hPercent = 0;
      let source = '';

      // CoinGecko primary
      try {
        const cg = await fetchWithTimeout(
          'https://api.coingecko.com/api/v3/simple/price?ids=nem&vs_currencies=usd&include_24hr_change=true',
          { headers: { Accept: 'application/json' } },
          5500,
        );
        if (cg.ok) {
          const data = (await cg.json()) as { nem?: { usd?: number; usd_24h_change?: number } };
          if (data?.nem?.usd && data.nem.usd > 0) {
            xemUsdPrice = data.nem.usd;
            change24hPercent = data.nem.usd_24h_change ?? 0;
            source = 'CoinGecko';
          }
        }
      } catch {
        // Fallback below
      }

      // Gate.io fallback
      if (!xemUsdPrice) {
        try {
          const gt = await fetchWithTimeout(
            'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=XEM_USDT',
            { headers: { Accept: 'application/json' } },
            5500,
          );
          if (gt.ok) {
            const list = (await gt.json()) as Array<{ last?: string; change_percentage?: string }>;
            const last = Number(list?.[0]?.last ?? 0);
            if (last > 0) {
              xemUsdPrice = last;
              change24hPercent = Number(list?.[0]?.change_percentage ?? 0);
              source = 'Gate.io';
            }
          }
        } catch {
          // Fallback below
        }
      }

      // Poloniex fallback
      if (!xemUsdPrice) {
        try {
          const pl = await fetchWithTimeout(
            'https://api.poloniex.com/markets/XEM_USDT/ticker24h',
            { headers: { Accept: 'application/json' } },
            5500,
          );
          if (pl.ok) {
            const obj = (await pl.json()) as { close?: string; open?: string };
            const close = Number(obj?.close ?? 0);
            const open = Number(obj?.open ?? close);
            if (close > 0) {
              xemUsdPrice = close;
              change24hPercent = open > 0 ? ((close - open) / open) * 100 : 0;
              source = 'Poloniex';
            }
          }
        } catch {
          // No price source reachable
        }
      }

      const fxRates: Record<string, number> = { USD: 1.0 };
      try {
        const fx = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD', { headers: { Accept: 'application/json' } }, 5500);
        if (fx.ok) {
          const json = (await fx.json()) as { rates?: Record<string, number> };
          if (json?.rates) {
            for (const [k, v] of Object.entries(json.rates)) {
              if (typeof v === 'number' && v > 0) {
                fxRates[k.toUpperCase()] = v;
              }
            }
          }
        }
      } catch {
        // Keep USD=1 fallback
      }

      if (!xemUsdPrice) {
        res.status(502).json({ error: 'Gagal memuat harga live XEM dari CoinGecko, Gate.io, maupun Poloniex' });
        return;
      }

      res.json({
        xemUsdPrice,
        change24hPercent,
        source,
        usdFxRates: fxRates,
        fetchedAtMs: Date.now(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Market error' });
    }
  });

  // 2) NEM NIS1 Node Proxy (CORS bypass + strict SSRF & DNS rebinding guard)
  app.post('/api/nis/proxy', async (req, res) => {
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Payload permintaan harus berupa objek JSON' });
        return;
      }
      const { baseUrl, path: apiPath, method = 'GET', body } = req.body as {
        baseUrl?: unknown;
        path?: unknown;
        method?: unknown;
        body?: unknown;
      };
      if (
        typeof baseUrl !== 'string' ||
        typeof apiPath !== 'string' ||
        typeof method !== 'string' ||
        !baseUrl ||
        !apiPath ||
        !apiPath.startsWith('/') ||
        apiPath.startsWith('//') ||
        apiPath.includes('\\') ||
        apiPath.includes('@') ||
        apiPath.includes('..') ||
        /%2e/i.test(apiPath) ||
        /[\x00-\x1f\x7f\r\n]/.test(apiPath)
      ) {
        res.status(400).json({ error: 'Parameter baseUrl dan path wajib valid' });
        return;
      }
      const allowedMethods = new Set(['GET', 'POST']);
      const upperMethod = method.toUpperCase();
      if (!allowedMethods.has(upperMethod)) {
        res.status(400).json({ error: 'Metode HTTP tidak diizinkan' });
        return;
      }
      const safeBase = validateNodeUrl(baseUrl);
      const parsedBase = new URL(safeBase);
      const targetUrl = `${safeBase}${apiPath}`;
      // Verify combined URL didn't escape original node origin
      const parsedTarget = new URL(targetUrl);
      if (parsedTarget.origin !== parsedBase.origin || isBlockedHost(parsedTarget.hostname)) {
        res.status(403).json({ error: 'Host tidak diizinkan' });
        return;
      }
      const targetIps = await resolvePublicIps(parsedTarget.hostname);
      const startMs = Date.now();
      const timeoutMs =
        apiPath.startsWith('/heartbeat') || apiPath.startsWith('/chain/height')
          ? 3800
          : apiPath.startsWith('/account/transfers') || apiPath.startsWith('/account/unconfirmedTransactions')
            ? 5500
            : 7000;
      const canRetryNis = upperMethod === 'GET';
      const maxNisAttempts = canRetryNis ? Math.min(2, Math.max(1, targetIps.length + 1)) : 1;
      let upstream: PinnedHttpResult | null = null;
      let lastNisErr: unknown = null;
      for (let attempt = 1; attempt <= maxNisAttempts; attempt++) {
        const ip = targetIps[(attempt - 1) % targetIps.length];
        try {
          upstream = await pinnedHttpRequest({
            url: parsedTarget,
            targetIp: ip,
            method: upperMethod,
            headers: {
              Accept: 'application/json',
              ...(upperMethod === 'POST' ? { 'Content-Type': 'application/json' } : {}),
            },
            body: upperMethod === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
            timeoutMs,
            maxBytes: 2_000_000,
          });
          break;
        } catch (nisErr) {
          lastNisErr = nisErr;
          if (attempt < maxNisAttempts) {
            await new Promise((r) => setTimeout(r, 180));
            continue;
          }
        }
      }
      if (!upstream) {
        throw lastNisErr instanceof Error ? lastNisErr : new Error('Node unreachable');
      }
      const latencyMs = Math.max(1, Date.now() - startMs);
      const text = upstream.text;
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = { raw: text.slice(0, 400) };
      }
      res.json({
        ok: upstream.status >= 200 && upstream.status < 300,
        status: upstream.status,
        latencyMs,
        data: parsed,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        status: 0,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'Node unreachable',
      });
    }
  });

  // 3) Auto-Discover Live NEM Nodes from https://nemscan.io/
  const NEMSCAN_URL = 'https://nemscan.io/';
  const NEMSCAN_NODES_API = 'https://nemscan.io/api/nodes';
  const NEMSCAN_NODES_PAGE = 'https://nemscan.io/nodes';
  const NEMSCAN_FALLBACK_NODES: Array<{ url: string; name: string }> = [
    { url: 'https://nem09.symbol-node.com:7891', name: 'nem09.symbol-node.com (SSL)' },
    { url: 'https://nem08.symbol-node.com:7891', name: 'nem08.symbol-node.com (SSL)' },
    { url: 'https://nem10.symbol-node.com:7891', name: 'nem10.symbol-node.com (SSL)' },
    { url: 'https://1n.dusanjp.com:7891', name: '1n.dusanjp.com (SSL)' },
    { url: 'https://2n.dusanjp.com:7891', name: '2n.dusanjp.com (SSL)' },
    { url: 'https://luna2.dusanjp.com:7891', name: 'luna2.dusanjp.com (SSL)' },
    { url: 'https://arasio.tsvr.net:7891', name: 'arasio.tsvr.net (SSL)' },
    { url: 'https://gomasio.tsvr.net:7891', name: 'gomasio.tsvr.net (SSL)' },
    { url: 'https://awaodori.kasanetalk.net:7891', name: 'awaodori.kasanetalk.net (SSL)' },
  ];

  app.get('/api/nodes/discover', async (req, res) => {
    const rawNet = typeof req.query.network === 'string' ? req.query.network : 'MAINNET';
    const network = rawNet.toUpperCase() === 'TESTNET' ? 'TESTNET' : 'MAINNET';
    const discovered = new Map<
      string,
      { url: string; name: string; region: string; network: string; isTls: boolean; source: string }
    >();

    const addNode = (rawUrl: string, name: string, region: string) => {
      if (discovered.size >= 30) return;
      try {
        const valid = validateNodeUrl(rawUrl);
        if (discovered.has(valid)) return;
        const parsed = new URL(valid);
        const isTls = valid.startsWith('https://');
        discovered.set(valid, {
          url: valid,
          name: (name || parsed.hostname).slice(0, 36),
          region,
          network,
          isTls,
          source: 'nemscan',
        });
      } catch {
        // Skip invalid or blocked node URL
      }
    };

    if (network === 'MAINNET') {
      const scanSeeds: string[] = [];

      // Step 1: Parse live HTTPS/HTTP NIS1 node URLs published on https://nemscan.io/
      for (const targetUrl of [NEMSCAN_NODES_API, NEMSCAN_NODES_PAGE]) {
        if (scanSeeds.length > 0) break;
        try {
          const pageResp = await fetchWithTimeout(
            targetUrl,
            { headers: { Accept: 'text/html,text/plain,*/*', 'User-Agent': `XemVault-Web/${SERVER_VERSION}` }, redirect: 'manual' },
            6500,
          );
          if (!pageResp.ok) continue;
          const html = await readTextLimited(pageResp, 1_500_000);
          const attrMatches = html.match(/data-node-endpoint=["'](https?:\/\/[a-zA-Z0-9.-]+:789[01])["']/gi) || [];
          for (const attr of attrMatches) {
            const urlMatch = /(https?:\/\/[a-zA-Z0-9.-]+:789[01])/i.exec(attr);
            if (urlMatch?.[1] && !scanSeeds.includes(urlMatch[1])) {
              scanSeeds.push(urlMatch[1]);
            }
          }
          if (scanSeeds.length === 0) {
            const directMatches = html.match(/https?:\/\/[a-zA-Z0-9.-]+:789[01]/g) || [];
            for (const m of directMatches) {
              if (!scanSeeds.includes(m)) scanSeeds.push(m);
            }
          }
        } catch {
          // Fallback to next nemscan.io endpoint or verified seeds below
        }
      }

      // Prioritize HTTPS (:7891) TLS nodes first before adding HTTP (:7890)
      const sortedSeeds = [...scanSeeds].sort((a, b) => Number(b.startsWith('https://')) - Number(a.startsWith('https://')));
      for (const sUrl of sortedSeeds) {
        if (discovered.size >= 30) break;
        try {
          const host = new URL(sUrl).hostname;
          const isTls = sUrl.startsWith('https://');
          addNode(sUrl, isTls ? `${host} (SSL)` : host, isTls ? 'nemscan.io • TLS' : 'nemscan.io • Live');
        } catch {
          // ignore
        }
      }

      for (const fb of NEMSCAN_FALLBACK_NODES) {
        addNode(fb.url, fb.name, 'nemscan.io • TLS');
      }

      // Step 2: Query reachable P2P peers from nemscan.io's primary HTTPS seed
      const peerSeedUrls = Array.from(discovered.keys()).filter((u) => u.startsWith('https://')).slice(0, 2);
      for (const seed of peerSeedUrls) {
        if (discovered.size >= 30) break;
        try {
          const peerUrl = new URL(`${seed}/node/peer-list/reachable`);
          const peerIps = await resolvePublicIps(peerUrl.hostname);
          const peerResp = await pinnedHttpRequest({
            url: peerUrl,
            targetIp: peerIps[0],
            method: 'GET',
            headers: { Accept: 'application/json', 'User-Agent': `XemVault-Web/${SERVER_VERSION}` },
            timeoutMs: 4500,
            maxBytes: 600_000,
          });
          if (peerResp.status < 200 || peerResp.status >= 300) continue;
          const peerJson = peerResp.text || '{}';
          const parsedPeers = JSON.parse(peerJson) as {
            data?: Array<{
              endpoint?: { host?: string; port?: number; protocol?: string };
              identity?: { name?: string };
            }>;
          };
          for (const peer of parsedPeers.data || []) {
            if (discovered.size >= 30) break;
            const host = String(peer.endpoint?.host || '').trim().toLowerCase();
            const port = Number(peer.endpoint?.port || 0);
            if (!host || !/^[a-z0-9.-]+$/.test(host) || (port !== 7890 && port !== 7891)) continue;
            const proto = peer.endpoint?.protocol === 'https' || port === 7891 ? 'https' : 'http';
            const peerName = String(peer.identity?.name || host).trim();
            addNode(
              `${proto}://${host}:${port}`,
              proto === 'https' ? `${peerName.slice(0, 26)} (SSL)` : peerName.slice(0, 30),
              proto === 'https' ? 'nemscan.io • P2P TLS' : 'nemscan.io • P2P',
            );
          }
          break;
        } catch {
          // try next seed
        }
      }
    }

    const list = Array.from(discovered.values()).sort((a, b) => Number(b.isTls) - Number(a.isTls));
    res.json({ source: NEMSCAN_URL, nodes: list });
  });

  // 4) Strict Exchange REST Proxy (allowlisted official exchanges only)
  app.post('/api/exchange/proxy', async (req, res) => {
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Payload permintaan harus berupa objek JSON' });
        return;
      }
      const { url, method = 'GET', headers = {}, body } = req.body as {
        url?: unknown;
        method?: unknown;
        headers?: unknown;
        body?: unknown;
      };
      if (
        typeof url !== 'string' ||
        typeof method !== 'string' ||
        !url ||
        /[\\\x00-\x1f\x7f\r\n]/.test(url) ||
        url.includes('..') ||
        /%2e/i.test(url)
      ) {
        res.status(400).json({ error: 'URL wajib diisi dan valid' });
        return;
      }
      let parsed: URL;
      try {
        parsed = new URL(url.trim());
      } catch {
        res.status(400).json({ error: 'Format URL tidak valid' });
        return;
      }
      const normalizedHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
      if (
        parsed.protocol !== 'https:' ||
        isBlockedHost(normalizedHost) ||
        !ALLOWED_EXCHANGE_HOSTS.has(normalizedHost)
      ) {
        res.status(403).json({
          error:
            'Host exchange tidak termasuk allowlist resmi (Poloniex / Gate.io / Coincheck / YoBit / Bitbns / Zaif)',
        });
        return;
      }
      if (
        parsed.pathname.includes('..') ||
        /%2e/i.test(parsed.pathname) ||
        parsed.username ||
        parsed.password ||
        (parsed.port && parsed.port !== '443')
      ) {
        res.status(403).json({ error: 'Path, port, atau kredensial URL tidak diizinkan' });
        return;
      }
      const publicIps = await resolvePublicIps(normalizedHost);

      const upperMethod = method.toUpperCase();
      if (!['GET', 'POST', 'DELETE'].includes(upperMethod)) {
        res.status(400).json({ error: 'Metode tidak didukung' });
        return;
      }
      if (body !== undefined && typeof body !== 'string') {
        res.status(400).json({ error: 'Body exchange harus berupa string' });
        return;
      }

      const safeHeaders: Record<string, string> = {
        Accept: 'application/json',
        'Accept-Encoding': 'identity',
        'User-Agent': `XemVault/${SERVER_VERSION}`,
        Connection: 'close',
      };
      const allowedHeaderNames = new Set([
        ...EXCHANGE_AUTH_HEADER_NAMES,
        'content-type',
      ]);
      const allowedContentTypes = new Set([
        'application/json',
        'application/x-www-form-urlencoded',
      ]);
      let hasAuthHeaders = false;
      if (isPlainObject(headers)) {
        for (const [k, v] of Object.entries(headers)) {
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
          const lk = k.toLowerCase();
          if (!allowedHeaderNames.has(lk) || typeof v !== 'string') continue;
          if (/[\r\n\0]/.test(v) || v.length > 512) continue;
          if (lk === 'content-type') {
            const baseCt = v.split(';')[0].trim().toLowerCase();
            if (!allowedContentTypes.has(baseCt)) continue;
          } else if (EXCHANGE_AUTH_HEADER_NAMES.has(lk)) {
            hasAuthHeaders = true;
          }
          safeHeaders[k] = v;
        }
      }

      // Check short-TTL cache for unsigned public market GET requests (keep stale snapshot up to 10 min for zero-panic failover)
      const cacheTtlMs = getPublicMarketCacheTtlMs(parsed, upperMethod, hasAuthHeaders);
      const cacheKey = cacheTtlMs > 0 ? parsed.toString() : '';
      const staleSnapshot = cacheKey ? exchangePublicCache.get(cacheKey) : undefined;
      if (cacheKey && staleSnapshot) {
        if (staleSnapshot.expiresAtMs > Date.now()) {
          res.setHeader('X-XemVault-Cache', 'HIT');
          res.status(staleSnapshot.status).type('application/json').send(staleSnapshot.text || '{}');
          return;
        }
        if (Date.now() >= staleSnapshot.staleUntilMs) {
          exchangePublicCache.delete(cacheKey);
        }
      }

      // Separate fair rate limits for public market reads vs private signed trading actions
      const clientKey = req.socket.remoteAddress || 'local';
      const isPublicRead = upperMethod === 'GET' && !hasAuthHeaders;
      if (isPublicRead) {
        if (!checkRate(exchangePublicHits, clientKey, 180, 60_000)) {
          const retrySec = getRetryAfterSeconds(exchangePublicHits, clientKey);
          res.setHeader('Retry-After', String(retrySec));
          res.status(429).json({ error: `Batas permintaan pasar tercapai. Tunggu ${retrySec} detik.` });
          return;
        }
      } else if (!checkRate(exchangePrivateHits, clientKey, 90, 60_000)) {
        const retrySec = getRetryAfterSeconds(exchangePrivateHits, clientKey);
        res.setHeader('Retry-After', String(retrySec));
        res.status(429).json({ error: `Batas permintaan trading tercapai. Tunggu ${retrySec} detik.` });
        return;
      }

      const executeUpstream = async (): Promise<{ result: ExchangeHttpResult; cacheTag: 'LIVE' | 'STALE' }> => {
        // Rotate across validated public IPs with fast jittered backoff on ECONNRESET / transient 502-504
        const maxAttempts = upperMethod === 'GET' ? Math.max(3, Math.min(4, publicIps.length + 1)) : 2;
        const perAttemptTimeoutMs = upperMethod === 'GET' ? 6500 : 12_000;
        let result: ExchangeHttpResult | null = null;
        let lastErr: unknown = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const targetIp = publicIps[(attempt - 1) % publicIps.length];
          try {
            const candidate = await exchangeHttpsRequest({
              url: parsed,
              targetIp,
              method: upperMethod,
              headers: safeHeaders,
              body: upperMethod === 'POST' ? body : undefined,
              timeoutMs: perAttemptTimeoutMs,
              maxBytes: 1_500_000,
            });
            // Retry safe GET requests when exchange edge returns transient 502/503/504
            if (
              upperMethod === 'GET' &&
              attempt < maxAttempts &&
              (candidate.status === 502 || candidate.status === 503 || candidate.status === 504)
            ) {
              const jitter = Math.floor(Math.random() * 120);
              const delayMs = (attempt === 1 ? 180 : attempt === 2 ? 420 : 850) + jitter;
              await new Promise((r) => setTimeout(r, delayMs));
              continue;
            }
            result = candidate;
            break;
          } catch (fetchErr) {
            lastErr = fetchErr;
            const isExErr = fetchErr instanceof ExchangeRequestError;
            // Never retry non-idempotent POST/DELETE once the upstream response has started
            if (upperMethod !== 'GET' && isExErr && fetchErr.requestSent) {
              throw fetchErr;
            }
            const code = isExErr ? String(fetchErr.code || '').toLowerCase() : '';
            const msg = formatFetchError(fetchErr).toLowerCase();
            const transient =
              ['econnreset', 'etimedout', 'epipe', 'econnaborted', 'eai_again', 'und_err_socket'].includes(code) ||
              msg.includes('fetch failed') ||
              msg.includes('econnreset') ||
              msg.includes('socket hang up') ||
              msg.includes('econnrefused') ||
              msg.includes('etimedout') ||
              msg.includes('epipe') ||
              msg.includes('aborted') ||
              msg.includes('timeout');
            if (attempt < maxAttempts && transient) {
              const jitter = Math.floor(Math.random() * 120);
              const delayMs = (attempt === 1 ? 180 : attempt === 2 ? 420 : 850) + jitter;
              await new Promise((r) => setTimeout(r, delayMs));
              continue;
            }
            // Fall back to recent stale public snapshot if exchange momentarily reset the connection
            if (cacheKey && staleSnapshot && staleSnapshot.staleUntilMs > Date.now() && staleSnapshot.text) {
              return {
                result: { status: staleSnapshot.status, text: staleSnapshot.text },
                cacheTag: 'STALE',
              };
            }
            throw fetchErr;
          }
        }
        if (!result) {
          if (cacheKey && staleSnapshot && staleSnapshot.staleUntilMs > Date.now() && staleSnapshot.text) {
            return {
              result: { status: staleSnapshot.status, text: staleSnapshot.text },
              cacheTag: 'STALE',
            };
          }
          throw lastErr instanceof Error ? lastErr : new Error('Exchange unreachable');
        }
        // Serve stale good snapshot if upstream returned 502/503/504 after all GET retries
        if (
          cacheKey &&
          staleSnapshot &&
          staleSnapshot.staleUntilMs > Date.now() &&
          staleSnapshot.text &&
          (result.status === 502 || result.status === 503 || result.status === 504)
        ) {
          return {
            result: { status: staleSnapshot.status, text: staleSnapshot.text },
            cacheTag: 'STALE',
          };
        }
        if (cacheKey && result.status === 200 && result.text) {
          const now = Date.now();
          if (exchangePublicCache.size >= MAX_CACHE_ENTRIES) {
            for (const [k, v] of exchangePublicCache) {
              if (now >= v.staleUntilMs) exchangePublicCache.delete(k);
            }
            if (exchangePublicCache.size >= MAX_CACHE_ENTRIES) {
              const oldest = exchangePublicCache.keys().next().value;
              if (oldest) exchangePublicCache.delete(oldest);
            }
          }
          exchangePublicCache.set(cacheKey, {
            status: result.status,
            text: result.text,
            expiresAtMs: now + cacheTtlMs,
            staleUntilMs: now + 600_000, // 10 min stale-if-error shield
          });
        }
        return { result, cacheTag: 'LIVE' };
      };

      let result: ExchangeHttpResult;
      let cacheTag: 'LIVE' | 'COALESCED' | 'STALE' = 'LIVE';
      if (cacheKey) {
        const pending = exchangeInFlight.get(cacheKey);
        if (pending) {
          result = await pending;
          cacheTag = 'COALESCED';
        } else {
          const reqPromise = executeUpstream()
            .then((out) => {
              cacheTag = out.cacheTag;
              return out.result;
            })
            .finally(() => {
              exchangeInFlight.delete(cacheKey);
            });
          exchangeInFlight.set(cacheKey, reqPromise);
          result = await reqPromise;
        }
      } else {
        const out = await executeUpstream();
        result = out.result;
        cacheTag = out.cacheTag;
      }

      res.setHeader('X-XemVault-Cache', cacheTag);
      if (result.status === 429) {
        res.setHeader('Retry-After', '5');
      }
      res.status(result.status).type('application/json').send(result.text || '{}');
    } catch (err) {
      res.status(502).json({ error: formatFetchError(err) });
    }
  });

  // 5) Public IP Lookup for IP Whitelist helper
  app.get('/api/public-ip', async (_req, res) => {
    const endpoints = [
      'https://api.ipify.org?format=json',
      'https://checkip.amazonaws.com',
      'https://api64.ipify.org?format=json',
    ];
    let ipv4: string | null = null;
    let ipv6: string | null = null;
    for (const ep of endpoints) {
      try {
        const resp = await fetchWithTimeout(ep, { headers: { Accept: 'application/json,text/plain' } }, 4500);
        if (!resp.ok) continue;
        const txt = (await readTextLimited(resp, 4096)).trim();
        const ip = txt.startsWith('{') ? ((JSON.parse(txt) as { ip?: string }).ip || '').trim() : txt.split(/\r?\n/)[0].trim();
        if (net.isIPv4(ip)) {
          ipv4 = ip;
          break;
        }
        if (net.isIPv6(ip) && !ipv6) {
          ipv6 = ip;
        }
      } catch {
        // try next
      }
    }
    if (!ipv6) {
      try {
        const r6 = await fetchWithTimeout('https://api6.ipify.org?format=json', {}, 3000);
        if (r6.ok) {
          const j = (await r6.json()) as { ip?: string };
          if (typeof j.ip === 'string' && net.isIPv6(j.ip.trim())) ipv6 = j.ip.trim();
        }
      } catch {
        // ignore
      }
    }
    if (!ipv4 && !ipv6) {
      res.status(502).json({ error: 'Gagal memuat alamat IP publik' });
      return;
    }
    res.json({ ipv4, ipv6: ipv6 && ipv6 !== ipv4 ? ipv6 : null });
  });

  // 6) GitHub Releases Update Checker (with micro-cache & stale-if-error shield)
  const GITHUB_REPO = 'soeb168/xemvault-nem-wallet-pc-';
  const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
  let updateReleaseCache: {
    data: Record<string, unknown>;
    expiresAtMs: number;
    staleUntilMs: number;
  } | null = null;

  const sanitizeReleasePayload = (raw: Record<string, unknown>): Record<string, unknown> => {
    const htmlUrl =
      typeof raw.html_url === 'string' && raw.html_url.startsWith('https://github.com/')
        ? raw.html_url
        : `${GITHUB_RELEASES_URL}/latest`;
    const rawAssets = Array.isArray(raw.assets) ? raw.assets : [];
    const assets = rawAssets
      .filter((a): a is Record<string, unknown> => isPlainObject(a))
      .map((a) => ({
        name: typeof a.name === 'string' ? a.name.slice(0, 140) : '',
        size: typeof a.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
        browser_download_url:
          typeof a.browser_download_url === 'string' ? a.browser_download_url.trim() : '',
      }))
      .filter(
        (a) =>
          a.name &&
          (a.browser_download_url.startsWith('https://github.com/') ||
            a.browser_download_url.startsWith('https://objects.githubusercontent.com/') ||
            a.browser_download_url.startsWith('https://release-assets.githubusercontent.com/')),
      );
    return {
      tag_name: typeof raw.tag_name === 'string' ? raw.tag_name : '',
      name: typeof raw.name === 'string' ? raw.name : '',
      body: typeof raw.body === 'string' ? raw.body.slice(0, 4000) : '',
      published_at: typeof raw.published_at === 'string' ? raw.published_at : '',
      html_url: htmlUrl,
      assets,
    };
  };

  app.get('/api/update/check', async (req, res) => {
    const checkStartMs = Date.now();
    const rawCurrentVersion = typeof req.query.currentVersion === 'string' ? req.query.currentVersion : SERVER_VERSION;
    const currentVersion =
      rawCurrentVersion
        .replace(/^v/i, '')
        .replace(/[^0-9A-Za-z._-]/g, '')
        .slice(0, 32) || SERVER_VERSION;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const now = Date.now();

    if (!forceRefresh && updateReleaseCache && now < updateReleaseCache.expiresAtMs) {
      const cachedBytes = Buffer.byteLength(JSON.stringify(updateReleaseCache.data), 'utf8');
      res.json({
        ...updateReleaseCache.data,
        cached: true,
        stale: false,
        responseTimeMs: Math.max(1, Date.now() - checkStartMs),
        payloadBytes: cachedBytes,
      });
      return;
    }

    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `XemVault/${currentVersion}`,
    };

    try {
      let resp = await fetchWithTimeout(
        `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
        { headers, redirect: 'manual' },
        7500,
      );

      let parsedRaw: Record<string, unknown> | null = null;
      let rawPayloadBytes = 0;
      if (resp.status === 404) {
        const listResp = await fetchWithTimeout(
          `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=1`,
          { headers, redirect: 'manual' },
          7500,
        );
        if (listResp.ok) {
          const listText = await readTextLimited(listResp, 250_000);
          rawPayloadBytes = Buffer.byteLength(listText, 'utf8');
          const list = JSON.parse(listText) as unknown;
          if (Array.isArray(list) && list.length > 0 && isPlainObject(list[0])) {
            parsedRaw = list[0];
          }
        }
        if (!parsedRaw) {
          const payload = {
            tag_name: `v${SERVER_VERSION}`,
            name: `XemVault v${SERVER_VERSION}`,
            body: 'Anda sedang menjalankan rilis resmi terbaru XemVault.',
            published_at: '',
            html_url: `https://github.com/${GITHUB_REPO}/releases`,
            assets: [],
            upToDate: true,
            noReleaseYet: true,
            cached: false,
            stale: false,
            responseTimeMs: Math.max(1, Date.now() - checkStartMs),
          };
          res.json({ ...payload, payloadBytes: Buffer.byteLength(JSON.stringify(payload), 'utf8') });
          return;
        }
      } else if (!resp.ok) {
        if (updateReleaseCache && now < updateReleaseCache.staleUntilMs) {
          const cachedBytes = Buffer.byteLength(JSON.stringify(updateReleaseCache.data), 'utf8');
          res.json({
            ...updateReleaseCache.data,
            cached: true,
            stale: true,
            responseTimeMs: Math.max(1, Date.now() - checkStartMs),
            payloadBytes: cachedBytes,
          });
          return;
        }
        const msg =
          resp.status === 403 || resp.status === 429
            ? 'Batas pemeriksaan GitHub tercapai sementara. Coba lagi beberapa menit lagi.'
            : `Gagal memeriksa rilis GitHub (HTTP ${resp.status}).`;
        res.status(resp.status).json({ error: msg });
        return;
      } else {
        const rawText = await readTextLimited(resp, 250_000);
        rawPayloadBytes = Buffer.byteLength(rawText, 'utf8');
        const obj = JSON.parse(rawText) as unknown;
        if (isPlainObject(obj)) {
          parsedRaw = obj;
        }
      }

      if (!parsedRaw || typeof parsedRaw.tag_name !== 'string' || !parsedRaw.tag_name.trim()) {
        if (updateReleaseCache && now < updateReleaseCache.staleUntilMs) {
          const cachedBytes = Buffer.byteLength(JSON.stringify(updateReleaseCache.data), 'utf8');
          res.json({
            ...updateReleaseCache.data,
            cached: true,
            stale: true,
            responseTimeMs: Math.max(1, Date.now() - checkStartMs),
            payloadBytes: cachedBytes,
          });
          return;
        }
        res.status(502).json({ error: 'Format data rilis GitHub tidak valid.' });
        return;
      }

      const sanitized = sanitizeReleasePayload(parsedRaw);
      updateReleaseCache = {
        data: sanitized,
        expiresAtMs: now + 2 * 60_000,
        staleUntilMs: now + 24 * 60 * 60_000,
      };
      res.json({
        ...sanitized,
        cached: false,
        stale: false,
        responseTimeMs: Math.max(1, Date.now() - checkStartMs),
        payloadBytes: rawPayloadBytes || Buffer.byteLength(JSON.stringify(sanitized), 'utf8'),
      });
    } catch (err) {
      if (updateReleaseCache && now < updateReleaseCache.staleUntilMs) {
        const cachedBytes = Buffer.byteLength(JSON.stringify(updateReleaseCache.data), 'utf8');
        res.json({
          ...updateReleaseCache.data,
          cached: true,
          stale: true,
          responseTimeMs: Math.max(1, Date.now() - checkStartMs),
          payloadBytes: cachedBytes,
        });
        return;
      }
      res.status(502).json({ error: err instanceof Error ? err.message : 'Server pembaruan tidak dapat dijangkau' });
    }
  });

  // 7) Safe Contact Sheet Webhook Forwarder (Google Apps Script HTTPS only)
  app.post('/api/contact/submit', async (req, res) => {
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Payload permintaan harus berupa objek JSON.' });
        return;
      }
      const { webhookUrl, payload } = req.body as { webhookUrl?: unknown; payload?: unknown };
      if (typeof webhookUrl !== 'string' || !webhookUrl) {
        res.status(400).json({ error: 'URL webhook tidak boleh kosong.' });
        return;
      }
      let parsed: URL;
      try {
        parsed = new URL(webhookUrl.trim());
      } catch {
        res.status(400).json({ error: 'Format URL webhook tidak valid.' });
        return;
      }
      const hookHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
      if (parsed.protocol !== 'https:' || isBlockedHost(hookHost)) {
        res.status(403).json({ error: 'URL webhook wajib HTTPS publik yang valid.' });
        return;
      }
      if (
        parsed.username ||
        parsed.password ||
        (parsed.port && parsed.port !== '443')
      ) {
        res.status(403).json({ error: 'Port atau kredensial URL webhook tidak diizinkan.' });
        return;
      }
      if (!ALLOWED_CONTACT_HOSTS.has(hookHost)) {
        res.status(403).json({ error: 'Gunakan URL Web App Google Apps Script resmi (script.google.com).' });
        return;
      }
      let currentParsed = parsed;
      let currentIps = await resolvePublicIps(hookHost);
      // Follow at most 2 redirects while enforcing HTTPS, IP-pinned DNS, & ALLOWED_CONTACT_HOSTS on every hop
      let upstream: PinnedHttpResult | null = null;
      for (let hop = 0; hop < 3; hop++) {
        upstream = await pinnedHttpRequest({
          url: currentParsed,
          targetIp: currentIps[0],
          method: hop === 0 ? 'POST' : 'GET',
          headers:
            hop === 0
              ? { 'Content-Type': 'application/json', Accept: 'application/json,text/plain,*/*' }
              : { Accept: 'application/json,text/plain,*/*' },
          body: hop === 0 ? JSON.stringify(isPlainObject(payload) ? payload : {}) : undefined,
          timeoutMs: 10000,
          maxBytes: 200_000,
        });
        if (upstream.status >= 300 && upstream.status < 400) {
          const rawLoc = upstream.headers.location;
          const loc = Array.isArray(rawLoc) ? rawLoc[0] : rawLoc;
          if (!loc) break;
          const nextParsed = new URL(loc, currentParsed.toString());
          const nextHost = nextParsed.hostname.toLowerCase().replace(/\.+$/, '');
          if (
            nextParsed.protocol !== 'https:' ||
            nextParsed.username ||
            nextParsed.password ||
            (nextParsed.port && nextParsed.port !== '443') ||
            isBlockedHost(nextHost) ||
            !ALLOWED_CONTACT_HOSTS.has(nextHost)
          ) {
            res.status(403).json({ error: 'Redirect webhook di luar domain resmi ditolak.' });
            return;
          }
          currentIps = await resolvePublicIps(nextHost);
          currentParsed = nextParsed;
          continue;
        }
        break;
      }
      if (!upstream) {
        res.status(502).json({ error: 'Tidak ada respons dari webhook.' });
        return;
      }
      const text = upstream.text.slice(0, 500);
      res.status(upstream.status).json({ ok: upstream.status >= 200 && upstream.status < 300, status: upstream.status, body: text });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal mengirim pesan' });
    }
  });

  // 8) Payout Endpoint Ping
  app.post('/api/payout/ping', async (req, res) => {
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Payload permintaan harus berupa objek JSON' });
        return;
      }
      const { url } = req.body as { url?: unknown };
      if (typeof url !== 'string' || !url) {
        res.status(400).json({ error: 'URL tidak boleh kosong' });
        return;
      }
      const valid = validateNodeUrl(url);
      const parsedTarget = new URL(valid);
      const targetIps = await resolvePublicIps(parsedTarget.hostname);
      const start = Date.now();
      const resp = await pinnedHttpRequest({
        url: parsedTarget,
        targetIp: targetIps[0],
        method: 'GET',
        headers: { Accept: 'application/json,text/plain,*/*', Connection: 'close' },
        timeoutMs: 5000,
        maxBytes: 1024,
        discardBody: true,
      });
      res.json({ code: resp.status, latencyMs: Math.max(1, Date.now() - start) });
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'Endpoint unreachable' });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.DIST_DIR
      ? path.resolve(process.env.DIST_DIR)
      : path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res, next) => {
        if (req.method !== 'GET' || req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    console.log(`XemVault server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
