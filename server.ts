import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import dnsSync from 'node:dns';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

dnsSync.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

const ALLOWED_EXCHANGE_HOSTS = new Set([
  'api.poloniex.com',
  'api.gateio.ws',
  'coincheck.com',
  'yobit.net',
  'api.bitbns.com',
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

async function assertPublicDnsHost(hostname: string): Promise<void> {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (isBlockedHost(clean)) {
    throw new Error('Alamat jaringan internal atau loopback tidak diizinkan');
  }
  if (net.isIP(clean) !== 0) return;
  const records = await dns.lookup(clean, { all: true, verbatim: true });
  if (!records.length) {
    throw new Error('Hostname tidak dapat diresolusi');
  }
  for (const rec of records) {
    if (isBlockedHost(rec.address)) {
      throw new Error('Hostname mengarah ke alamat jaringan internal atau loopback');
    }
  }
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
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const DESKTOP_MODE = process.env.XEMVAULT_DESKTOP === '1';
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
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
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

  // 3) Lightweight in-memory rate limiter for /api/* routes
  const apiHits = new Map<string, { count: number; resetMs: number }>();
  const sensitiveHits = new Map<string, { count: number; resetMs: number }>();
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

  // 4) Strict Origin, Sec-Fetch-Site, and Electron session-token guard on all /api/* routes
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

    // In Electron desktop mode, require the ephemeral per-launch token injected by main.cjs
    if (DESKTOP_MODE && LOCAL_ACCESS_TOKEN) {
      const providedToken = String(req.headers['x-xemvault-token'] || '').trim();
      if (!safeTokenEqual(providedToken, LOCAL_ACCESS_TOKEN)) {
        res.status(403).json({ error: 'Akses API lokal memerlukan sesi resmi XemVault.' });
        return;
      }
    }

    const clientKey = req.socket.remoteAddress || 'local';
    if (!checkRate(apiHits, clientKey, 240, 60_000)) {
      res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
      return;
    }
    if (req.path.startsWith('/exchange/') || req.path.startsWith('/contact/')) {
      if (!checkRate(sensitiveHits, clientKey, 60, 60_000)) {
        res.status(429).json({ error: 'Batas permintaan tercapai. Tunggu beberapa detik.' });
        return;
      }
    }

    next();
  });

  app.use(express.json({ limit: '512kb' }));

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
      await assertPublicDnsHost(parsedTarget.hostname);

      const startMs = Date.now();
      const timeoutMs = apiPath.startsWith('/heartbeat') || apiPath.startsWith('/chain/height') ? 4000 : 7500;
      const upstream = await fetchWithTimeout(
        targetUrl,
        {
          method: upperMethod,
          headers: {
            Accept: 'application/json',
            ...(upperMethod === 'POST' ? { 'Content-Type': 'application/json' } : {}),
          },
          body: upperMethod === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
          redirect: 'manual',
        },
        timeoutMs,
      );
      const latencyMs = Math.max(1, Date.now() - startMs);
      const text = await readTextLimited(upstream, 2_000_000);
      let parsed: unknown = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = { raw: text.slice(0, 400) };
      }
      res.json({
        ok: upstream.ok,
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

  // 3) Auto-Discover Live NEM Nodes from https://soeb168.github.io/ScanXemVault/
  const SCANXEMVAULT_URL = 'https://soeb168.github.io/ScanXemVault/';
  const SCANXEMVAULT_FALLBACK_NODES: Array<{ url: string; name: string }> = [
    { url: 'https://nem09.symbol-node.com:7891', name: 'nem09.symbol-node.com (SSL)' },
    { url: 'https://nem08.symbol-node.com:7891', name: 'nem08.symbol-node.com (SSL)' },
    { url: 'https://nem10.symbol-node.com:7891', name: 'nem10.symbol-node.com (SSL)' },
    { url: 'https://sakia.nis1.harvestasya.com:7891', name: 'sakia.nis1.harvestasya.com (SSL)' },
    { url: 'https://sika.dusanjp.com:7891', name: 'sika.dusanjp.com (SSL)' },
    { url: 'https://siobeef.tsvr.net:7891', name: 'siobeef.tsvr.net (SSL)' },
    { url: 'https://sn7.dusanjp.com:7891', name: 'sn7.dusanjp.com (SSL)' },
    { url: 'https://symbol.from.nagoya:7891', name: 'symbol.from.nagoya (SSL)' },
    { url: 'https://symbolism.from.nagoya:7891', name: 'symbolism.from.nagoya (SSL)' },
  ];

  app.get('/api/nodes/discover', async (req, res) => {
    const network = String(req.query.network || 'MAINNET').toUpperCase() === 'TESTNET' ? 'TESTNET' : 'MAINNET';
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
          source: 'scanxemvault',
        });
      } catch {
        // Skip invalid or blocked node URL
      }
    };

    if (network === 'MAINNET') {
      const scanSeeds: string[] = [];

      // Step 1: Parse live HTTPS NIS1 node URLs published on https://soeb168.github.io/ScanXemVault/
      try {
        const pageResp = await fetchWithTimeout(
          SCANXEMVAULT_URL,
          { headers: { Accept: 'text/html', 'User-Agent': 'XemVault-Web/1.4.0' }, redirect: 'manual' },
          5500,
        );
        if (pageResp.ok) {
          const html = await readTextLimited(pageResp, 200_000);
          const directMatches = html.match(/https:\/\/[a-zA-Z0-9.-]+:7891/g) || [];
          for (const m of directMatches) {
            if (!scanSeeds.includes(m)) scanSeeds.push(m);
          }

          // Inspect same-origin module script referenced by ScanXemVault index.html
          const scriptMatch = html.match(/<script[^>]+src=["'](\.?\/?assets\/[a-zA-Z0-9._-]+\.js)["']/i);
          if (scriptMatch?.[1]) {
            const scriptUrl = new URL(scriptMatch[1], SCANXEMVAULT_URL);
            if (scriptUrl.origin === 'https://soeb168.github.io' && scriptUrl.pathname.startsWith('/ScanXemVault/')) {
              const jsResp = await fetchWithTimeout(
                scriptUrl.toString(),
                { headers: { Accept: 'application/javascript,text/javascript,*/*', 'User-Agent': 'XemVault-Web/1.4.0' }, redirect: 'manual' },
                6000,
              );
              if (jsResp.ok) {
                const jsText = await readTextLimited(jsResp, 1_500_000);
                const jsMatches = jsText.match(/https?:\/\/[a-zA-Z0-9.-]+:789[01]/g) || [];
                for (const m of jsMatches) {
                  if (!scanSeeds.includes(m)) scanSeeds.push(m);
                }
              }
            }
          }
        }
      } catch {
        // Fallback to verified ScanXemVault seeds below
      }

      for (const sUrl of scanSeeds) {
        try {
          const host = new URL(sUrl).hostname;
          const isTls = sUrl.startsWith('https://');
          addNode(sUrl, isTls ? `${host} (SSL)` : host, isTls ? 'ScanXemVault • TLS' : 'ScanXemVault • Live');
        } catch {
          // ignore
        }
      }

      for (const fb of SCANXEMVAULT_FALLBACK_NODES) {
        addNode(fb.url, fb.name, 'ScanXemVault • TLS');
      }

      // Step 2: Query reachable P2P peers from ScanXemVault's primary HTTPS seed
      const peerSeedUrls = Array.from(discovered.keys()).filter((u) => u.startsWith('https://')).slice(0, 2);
      for (const seed of peerSeedUrls) {
        try {
          const parsedSeed = new URL(seed);
          await assertPublicDnsHost(parsedSeed.hostname);
          const peerResp = await fetchWithTimeout(
            `${seed}/node/peer-list/reachable`,
            { headers: { Accept: 'application/json', 'User-Agent': 'XemVault-Web/1.4.0' }, redirect: 'manual' },
            4500,
          );
          if (!peerResp.ok) continue;
          const peerJson = (await readTextLimited(peerResp, 600_000)) || '{}';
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
              proto === 'https' ? 'ScanXemVault • P2P TLS' : 'ScanXemVault • P2P',
            );
          }
          break;
        } catch {
          // try next seed
        }
      }
    }

    const list = Array.from(discovered.values()).sort((a, b) => Number(b.isTls) - Number(a.isTls));
    res.json({ source: SCANXEMVAULT_URL, nodes: list });
  });

  // 3b) Symbol (XYM) Beta: Live Market Rates, Nodes & Account Sync
  const SYMBOL_MAINNET_MOSAIC_ID = '6BED913FA20223F8';
  const SYMBOL_TESTNET_MOSAIC_ID = '72C0212E67A08BCE';
  const DEFAULT_SYMBOL_NODES: Record<'MAINNET' | 'TESTNET', Array<{ url: string; name: string }>> = {
    MAINNET: [
      { url: 'https://0.xym.stakeme.tokyo:3001', name: 'StakeMe Tokyo (SSL)' },
      { url: 'https://xymtokyo.harvest-node.net:3001', name: 'HarvestNode Tokyo (SSL)' },
      { url: 'https://sn1.msus-symbol.com:3001', name: 'MSUS Symbol (SSL)' },
      { url: 'https://00.harvester.earth:3001', name: 'Harvester Earth (SSL)' },
    ],
    TESTNET: [
      { url: 'https://001-sai-dual.symboltest.net:3001', name: 'Symbol Testnet Dual (SSL)' },
    ],
  };

  app.get('/api/symbol/market', async (_req, res) => {
    try {
      let xymUsdPrice = 0;
      let xymChange24h = 0;
      let xemUsdPrice = 0;
      let xemChange24h = 0;
      let source = '';

      try {
        const cg = await fetchWithTimeout(
          'https://api.coingecko.com/api/v3/simple/price?ids=nem,symbol&vs_currencies=usd&include_24hr_change=true',
          { headers: { Accept: 'application/json', 'User-Agent': 'XemVault/1.4.0' } },
          6500,
        );
        if (cg.ok) {
          const data = (await cg.json()) as {
            symbol?: { usd?: number; usd_24h_change?: number };
            nem?: { usd?: number; usd_24h_change?: number };
          };
          if (data?.symbol?.usd && data.symbol.usd > 0) {
            xymUsdPrice = data.symbol.usd;
            xymChange24h = data.symbol.usd_24h_change ?? 0;
          }
          if (data?.nem?.usd && data.nem.usd > 0) {
            xemUsdPrice = data.nem.usd;
            xemChange24h = data.nem.usd_24h_change ?? 0;
          }
          if (xymUsdPrice > 0 && xemUsdPrice > 0) source = 'CoinGecko';
        }
      } catch {
        // Fallback below
      }

      if (!xymUsdPrice) {
        try {
          const gt = await fetchWithTimeout(
            'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=XYM_USDT',
            { headers: { Accept: 'application/json', 'User-Agent': 'XemVault/1.4.0', Connection: 'close' } },
            6500,
          );
          if (gt.ok) {
            const list = (await gt.json()) as Array<{ last?: string; change_percentage?: string }>;
            const last = Number(list?.[0]?.last ?? 0);
            if (last > 0) {
              xymUsdPrice = last;
              xymChange24h = Number(list?.[0]?.change_percentage ?? 0);
              source = source ? `${source} + Gate.io` : 'Gate.io';
            }
          }
        } catch {
          // ignore
        }
      }

      if (!xemUsdPrice) {
        try {
          const gt = await fetchWithTimeout(
            'https://api.gateio.ws/api/v4/spot/tickers?currency_pair=XEM_USDT',
            { headers: { Accept: 'application/json', 'User-Agent': 'XemVault/1.4.0', Connection: 'close' } },
            6500,
          );
          if (gt.ok) {
            const list = (await gt.json()) as Array<{ last?: string; change_percentage?: string }>;
            const last = Number(list?.[0]?.last ?? 0);
            if (last > 0) {
              xemUsdPrice = last;
              xemChange24h = Number(list?.[0]?.change_percentage ?? 0);
              source = source ? `${source} + Gate.io` : 'Gate.io';
            }
          }
        } catch {
          // ignore
        }
      }

      if (!xymUsdPrice || !xemUsdPrice) {
        res.status(502).json({ error: 'Gagal memuat kurs live XYM / XEM saat ini.' });
        return;
      }

      res.json({
        xymUsdPrice,
        xymChange24h,
        xemUsdPrice,
        xemChange24h,
        xymToXemRate: xymUsdPrice / xemUsdPrice,
        source: source || 'Live Feed',
        fetchedAtMs: Date.now(),
      });
    } catch (err) {
      res.status(500).json({ error: formatFetchError(err) });
    }
  });

  app.get('/api/symbol/nodes', async (req, res) => {
    const network = String(req.query.network || 'MAINNET').toUpperCase() === 'TESTNET' ? 'TESTNET' : 'MAINNET';
    const out = new Map<string, { url: string; name: string; network: 'MAINNET' | 'TESTNET'; isTls: boolean }>();
    for (const def of DEFAULT_SYMBOL_NODES[network]) {
      out.set(def.url, { ...def, network, isTls: def.url.startsWith('https://') });
    }
    if (network === 'MAINNET') {
      try {
        const resp = await fetchWithTimeout(
          'https://nodewatch.symbol.tools/api/symbol/nodes/peer?only_ssl=true&limit=12',
          { headers: { Accept: 'application/json', 'User-Agent': 'XemVault/1.4.0' } },
          5500,
        );
        if (resp.ok) {
          const items = (await resp.json()) as Array<{ endpoint?: string; friendlyName?: string; name?: string }>;
          for (const item of items) {
            if (!item.endpoint || out.size >= 12) continue;
            try {
              const valid = validateNodeUrl(item.endpoint);
              if (!out.has(valid)) {
                const parsed = new URL(valid);
                out.set(valid, {
                  url: valid,
                  name: (item.friendlyName || item.name || parsed.hostname).slice(0, 32),
                  network,
                  isTls: valid.startsWith('https://'),
                });
              }
            } catch {
              // skip invalid node url
            }
          }
        }
      } catch {
        // fall back to default nodes
      }
    }
    res.json({ nodes: Array.from(out.values()) });
  });

  app.post('/api/symbol/account', async (req, res) => {
    try {
      if (!isPlainObject(req.body)) {
        res.status(400).json({ error: 'Payload permintaan harus berupa objek JSON.' });
        return;
      }
      const { address, network: rawNet, nodeUrl } = req.body as {
        address?: unknown;
        network?: unknown;
        nodeUrl?: unknown;
      };
      if (typeof address !== 'string') {
        res.status(400).json({ error: 'Alamat Symbol (XYM) wajib diisi.' });
        return;
      }
      const cleanAddr = address.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!/^[NT][A-Z2-7]{38}$/.test(cleanAddr)) {
        res.status(400).json({ error: 'Alamat Symbol (XYM) tidak valid (harus 39 karakter Base32 diawali N atau T).' });
        return;
      }
      const inferredNet: 'MAINNET' | 'TESTNET' = cleanAddr.startsWith('T') ? 'TESTNET' : 'MAINNET';
      const network: 'MAINNET' | 'TESTNET' =
        rawNet === 'TESTNET' ? 'TESTNET' : rawNet === 'MAINNET' ? 'MAINNET' : inferredNet;
      if (network !== inferredNet) {
        res.status(400).json({ error: `Alamat berawalan ${cleanAddr[0]} termasuk jaringan ${inferredNet}.` });
        return;
      }
      const mosaicId = network === 'TESTNET' ? SYMBOL_TESTNET_MOSAIC_ID : SYMBOL_MAINNET_MOSAIC_ID;

      const candidates: string[] = [];
      if (typeof nodeUrl === 'string' && nodeUrl.trim()) {
        try {
          const validCustom = validateNodeUrl(nodeUrl.trim());
          candidates.push(validCustom);
        } catch (err) {
          res.status(400).json({ error: err instanceof Error ? err.message : 'URL node Symbol tidak valid.' });
          return;
        }
      }
      for (const def of DEFAULT_SYMBOL_NODES[network]) {
        if (!candidates.includes(def.url)) candidates.push(def.url);
      }

      let lastError = 'Tidak ada node Symbol aktif yang merespons.';
      for (const base of candidates.slice(0, 4)) {
        try {
          const parsedBase = new URL(base);
          await assertPublicDnsHost(parsedBase.hostname);
          const startMs = Date.now();
          const accResp = await fetchWithTimeout(
            `${base}/accounts/${encodeURIComponent(cleanAddr)}`,
            { headers: { Accept: 'application/json', 'User-Agent': 'XemVault/1.4.0', Connection: 'close' }, redirect: 'manual' },
            6000,
          );
          const latencyMs = Math.max(1, Date.now() - startMs);
          if (accResp.status === 404) {
            res.json({
              address: cleanAddr,
              network,
              nodeUrl: base,
              latencyMs,
              balanceMicroXym: '0',
              importance: '0',
              height: 0,
              accountFound: false,
              mosaicId,
              transactions: [],
              syncedAtMs: Date.now(),
            });
            return;
          }
          if (!accResp.ok) {
            lastError = `Node ${parsedBase.hostname} mengembalikan HTTP ${accResp.status}`;
            continue;
          }
          const accText = await readTextLimited(accResp, 500_000);
          const accJson = JSON.parse(accText) as {
            account?: {
              importance?: string;
              importanceHeight?: string;
              mosaics?: Array<{ id?: string; amount?: string }>;
            };
          };
          const xymMosaic = (accJson.account?.mosaics || []).find((m) => String(m.id || '').toUpperCase() === mosaicId);
          const balanceMicroXym = String(xymMosaic?.amount || '0');
          const importance = String(accJson.account?.importance || '0');

          let height = 0;
          try {
            const chResp = await fetchWithTimeout(
              `${base}/chain/info`,
              { headers: { Accept: 'application/json', 'User-Agent': 'XemVault/1.4.0', Connection: 'close' }, redirect: 'manual' },
              3500,
            );
            if (chResp.ok) {
              const chJson = (await chResp.json()) as { height?: string };
              height = Number(chJson.height || 0);
            }
          } catch {
            // optional chain height
          }

          let transactions: Array<{ hash: string; type: number; height: string; amountMicro: string; timestamp: string }> = [];
          try {
            const txResp = await fetchWithTimeout(
              `${base}/transactions/confirmed?address=${encodeURIComponent(cleanAddr)}&pageSize=8&order=desc`,
              { headers: { Accept: 'application/json', 'User-Agent': 'XemVault/1.4.0', Connection: 'close' }, redirect: 'manual' },
              4500,
            );
            if (txResp.ok) {
              const txText = await readTextLimited(txResp, 800_000);
              const txJson = JSON.parse(txText) as {
                data?: Array<{
                  meta?: { hash?: string; height?: string; timestamp?: string };
                  transaction?: {
                    type?: number;
                    mosaics?: Array<{ id?: string; amount?: string }>;
                  };
                }>;
              };
              transactions = (txJson.data || []).map((entry) => {
                const txM = (entry.transaction?.mosaics || []).find((m) => String(m.id || '').toUpperCase() === mosaicId);
                return {
                  hash: String(entry.meta?.hash || ''),
                  type: Number(entry.transaction?.type || 0),
                  height: String(entry.meta?.height || '0'),
                  amountMicro: String(txM?.amount || '0'),
                  timestamp: String(entry.meta?.timestamp || '0'),
                };
              });
            }
          } catch {
            // optional tx list
          }

          res.json({
            address: cleanAddr,
            network,
            nodeUrl: base,
            latencyMs,
            balanceMicroXym,
            importance,
            height,
            accountFound: true,
            mosaicId,
            transactions,
            syncedAtMs: Date.now(),
          });
          return;
        } catch (err) {
          lastError = formatFetchError(err);
        }
      }

      res.status(502).json({ error: lastError });
    } catch (err) {
      res.status(500).json({ error: formatFetchError(err) });
    }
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
      await assertPublicDnsHost(normalizedHost);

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
        'User-Agent': 'XemVault/1.4.0',
        Connection: 'close',
      };
      const allowedHeaderNames = new Set([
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
        'content-type',
      ]);
      const allowedContentTypes = new Set([
        'application/json',
        'application/x-www-form-urlencoded',
      ]);
      if (isPlainObject(headers)) {
        for (const [k, v] of Object.entries(headers)) {
          const lk = k.toLowerCase();
          if (!allowedHeaderNames.has(lk) || typeof v !== 'string') continue;
          if (/[\r\n\0]/.test(v) || v.length > 512) continue;
          if (lk === 'content-type') {
            const baseCt = v.split(';')[0].trim().toLowerCase();
            if (!allowedContentTypes.has(baseCt)) continue;
          }
          safeHeaders[k] = v;
        }
      }

      const maxAttempts = upperMethod === 'GET' ? 3 : 1;
      let upstream: Response | null = null;
      let lastErr: unknown = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          upstream = await fetchWithTimeout(
            parsed.toString(),
            {
              method: upperMethod,
              headers: safeHeaders,
              body: upperMethod === 'POST' ? body : undefined,
              redirect: 'manual',
            },
            15000,
          );
          break;
        } catch (fetchErr) {
          lastErr = fetchErr;
          const msg = formatFetchError(fetchErr).toLowerCase();
          const transient =
            msg.includes('fetch failed') ||
            msg.includes('econnreset') ||
            msg.includes('etimedout') ||
            msg.includes('epipe') ||
            msg.includes('und_err_socket') ||
            msg.includes('timeout');
          if (attempt < maxAttempts && transient) {
            await new Promise((r) => setTimeout(r, attempt === 1 ? 350 : 800));
            continue;
          }
          throw fetchErr;
        }
      }
      if (!upstream) {
        throw lastErr instanceof Error ? lastErr : new Error('Exchange unreachable');
      }
      const text = await readTextLimited(upstream, 1_500_000);
      res.status(upstream.status).type('application/json').send(text || '{}');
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
        const txt = (await resp.text()).trim();
        const ip = txt.startsWith('{') ? ((JSON.parse(txt) as { ip?: string }).ip || '').trim() : txt.split(/\r?\n/)[0].trim();
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
          ipv4 = ip;
          break;
        }
        if (ip.includes(':') && !ipv6) {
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
          if (j.ip && j.ip.includes(':')) ipv6 = j.ip;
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

  // 6) GitHub Releases Update Checker
  app.get('/api/update/check', async (req, res) => {
    const currentVersion =
      String(req.query.currentVersion || '1.4.0')
        .replace(/^v/i, '')
        .replace(/[^0-9A-Za-z._-]/g, '')
        .slice(0, 32) || '1.4.0';
    try {
      const resp = await fetchWithTimeout(
        'https://api.github.com/repos/soeb168/xemvault-nem-wallet-pc-/releases/latest',
        {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `XemVault/${currentVersion}`,
          },
          redirect: 'manual',
        },
        7500,
      );
      if (resp.status === 404) {
        res.status(404).json({ error: 'Belum ada rilis resmi di GitHub Releases.' });
        return;
      }
      if (!resp.ok) {
        res.status(resp.status).json({ error: `Gagal memeriksa rilis GitHub (HTTP ${resp.status}).` });
        return;
      }
      const data = await resp.json();
      res.json(data);
    } catch (err) {
      res.status(502).json({ error: err instanceof Error ? err.message : 'GitHub unreachable' });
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
      await assertPublicDnsHost(hookHost);
      // Follow at most 2 redirects while enforcing HTTPS, public DNS, & ALLOWED_CONTACT_HOSTS on every hop
      let currentUrl = parsed.toString();
      let upstream: Response | null = null;
      for (let hop = 0; hop < 3; hop++) {
        upstream = await fetchWithTimeout(
          currentUrl,
          {
            method: hop === 0 ? 'POST' : 'GET',
            headers:
              hop === 0
                ? { 'Content-Type': 'application/json', Accept: 'application/json,text/plain,*/*' }
                : { Accept: 'application/json,text/plain,*/*' },
            body: hop === 0 ? JSON.stringify(isPlainObject(payload) ? payload : {}) : undefined,
            redirect: 'manual',
          },
          10000,
        );
        if (upstream.status >= 300 && upstream.status < 400) {
          const loc = upstream.headers.get('location');
          if (!loc) break;
          const nextParsed = new URL(loc, currentUrl);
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
          await assertPublicDnsHost(nextHost);
          currentUrl = nextParsed.toString();
          continue;
        }
        break;
      }
      if (!upstream) {
        res.status(502).json({ error: 'Tidak ada respons dari webhook.' });
        return;
      }
      const text = (await readTextLimited(upstream, 200_000)).slice(0, 500);
      res.status(upstream.status).json({ ok: upstream.ok, status: upstream.status, body: text });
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
      await assertPublicDnsHost(new URL(valid).hostname);
      const start = Date.now();
      const resp = await fetchWithTimeout(valid, { method: 'GET', redirect: 'manual' }, 5000);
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
