import { sha512 } from '@noble/hashes/sha2.js';
import type { ExchangeBalance, ExchangeId, ExchangeOrder, ExchangeOrderBook, ExchangeTicker } from '../types.ts';
import { NemCryptoEngine } from '../security/nemCryptoEngine.ts';

export interface ExchangeCredentials {
  apiKey: string;
  apiSecret: string;
}

export interface ExchangeTradeLimits {
  symbol: string;
  priceScale: number;
  quantityScale: number;
  minAmount: number;
  minQuantity: number;
  amountScale: number;
}

export type CandleInterval = '15m' | '1h' | '4h' | '1d';

export interface ExchangeCandle {
  timeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ExchangeTrade {
  id: string;
  price: number;
  quantity: number;
  side: 'BUY' | 'SELL';
  timeMs: number;
}

/**
 * Formats numbers in market style with space thousands separator and comma decimal:
 * e.g. 1000.1 -> "1 000,1", 12345.678 -> "12 345,68"
 */
export function formatMarketNumber(raw: number | string, maxDecimals = 2, minDecimals = 0): string {
  const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/\s+/g, '').replace(',', '.'));
  if (!Number.isFinite(num)) return '0';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  const fixed = abs.toFixed(Math.max(0, Math.min(8, maxDecimals)));
  let [intPart, fracPart = ''] = fixed.split('.');
  if (fracPart.length > minDecimals) {
    let trimmed = fracPart.replace(/0+$/, '');
    if (trimmed.length < minDecimals) {
      trimmed = fracPart.slice(0, minDecimals);
    }
    fracPart = trimmed;
  }
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return fracPart.length > 0 ? `${sign}${groupedInt},${fracPart}` : `${sign}${groupedInt}`;
}

export function formatMarketPrice(raw: number | string, priceScale?: number): string {
  const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/\s+/g, '').replace(',', '.'));
  if (!Number.isFinite(num) || num === 0) return '0';
  const abs = Math.abs(num);
  if (abs < 0.0001) return formatMarketNumber(num, Math.max(priceScale ?? 8, 6), 2);
  if (abs < 0.01) return formatMarketNumber(num, Math.max(priceScale ?? 6, 5), 2);
  if (abs < 1) return formatMarketNumber(num, Math.min(priceScale ?? 5, 5), 2);
  if (abs < 100) return formatMarketNumber(num, Math.min(priceScale ?? 3, 3), 1);
  return formatMarketNumber(num, Math.min(priceScale ?? 2, 2), 1);
}

export function formatMarketQty(raw: number | string): string {
  const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/\s+/g, '').replace(',', '.'));
  if (!Number.isFinite(num) || num === 0) return '0';
  const abs = Math.abs(num);
  if (abs >= 1000) return formatMarketNumber(num, 1, 0);
  if (abs >= 1) return formatMarketNumber(num, 2, 0);
  return formatMarketNumber(num, 5, 1);
}

/**
 * Formats spread percentage with adaptive precision so tight BTC/USDT markets
 * never falsely display "0,00%" while matching real exchange terminals.
 */
export function formatSpreadPercent(spreadPct: number): string {
  if (!Number.isFinite(spreadPct) || spreadPct <= 0) return '0,00%';
  if (spreadPct < 0.01) return `${formatMarketNumber(spreadPct, 4, 4)}%`;
  if (spreadPct < 1) return `${formatMarketNumber(spreadPct, 3, 2)}%`;
  return `${formatMarketNumber(spreadPct, 2, 2)}%`;
}

export interface NormalizedOrderLevel {
  price: number;
  quantity: number;
  cum: number;
  total: number;
}

export interface OrderBookMetrics {
  asksAscending: NormalizedOrderLevel[];
  bidsDescending: NormalizedOrderLevel[];
  bestAsk: number;
  bestBid: number;
  midPrice: number;
  spread: number;
  spreadPct: number;
  isCrossed: boolean;
  totalAskQty: number;
  totalBidQty: number;
  maxCum: number;
}

function aggregateAndSortLevels(
  entries: Array<{ price: string | number; quantity: string | number }>,
  direction: 'ASC' | 'DESC',
  maxLevels: number,
): Array<{ price: number; quantity: number }> {
  const buckets = new Map<number, number>();
  for (const item of entries) {
    const price = Number(item.price);
    const qty = Number(item.quantity);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
    buckets.set(price, (buckets.get(price) || 0) + qty);
  }
  const list = Array.from(buckets.entries()).map(([price, quantity]) => ({ price, quantity }));
  list.sort((a, b) => (direction === 'ASC' ? a.price - b.price : b.price - a.price));
  return list.slice(0, maxLevels);
}

/**
 * Normalizes any exchange order book so asks are strictly ascending (bestAsk at index 0)
 * and bids are strictly descending (bestBid at index 0), with duplicate prices aggregated.
 */
export function normalizeOrderBook(orderBook: ExchangeOrderBook, maxLevels = 20): ExchangeOrderBook {
  const asks = aggregateAndSortLevels(orderBook.asks || [], 'ASC', maxLevels);
  const bids = aggregateAndSortLevels(orderBook.bids || [], 'DESC', maxLevels);
  return {
    asks: asks.map((x) => ({ price: formatPlainPrice(x.price), quantity: formatPlainPrice(x.quantity) })),
    bids: bids.map((x) => ({ price: formatPlainPrice(x.price), quantity: formatPlainPrice(x.quantity) })),
  };
}

function formatPlainPrice(num: number): string {
  if (!Number.isFinite(num) || num === 0) return '0';
  const abs = Math.abs(num);
  if (abs >= 1) return String(num);
  return num.toFixed(10).replace(/0+$/, '').replace(/\.$/, '') || '0';
}

/**
 * Single source of truth for Order Book & Depth Chart spread calculations across all 6 exchanges.
 */
export function computeOrderBookMetrics(
  orderBook: ExchangeOrderBook | null | undefined,
  maxLevels = 20,
  fallbackPrice = 0,
): OrderBookMetrics {
  const asksRaw = aggregateAndSortLevels(orderBook?.asks || [], 'ASC', maxLevels);
  const bidsRaw = aggregateAndSortLevels(orderBook?.bids || [], 'DESC', maxLevels);

  let askCum = 0;
  const asksAscending: NormalizedOrderLevel[] = asksRaw.map((a) => {
    askCum += a.quantity;
    return { price: a.price, quantity: a.quantity, cum: askCum, total: a.price * a.quantity };
  });

  let bidCum = 0;
  const bidsDescending: NormalizedOrderLevel[] = bidsRaw.map((b) => {
    bidCum += b.quantity;
    return { price: b.price, quantity: b.quantity, cum: bidCum, total: b.price * b.quantity };
  });

  const bestAsk = asksAscending[0]?.price ?? 0;
  const bestBid = bidsDescending[0]?.price ?? 0;
  const isCrossed = bestAsk > 0 && bestBid > 0 && bestAsk < bestBid;
  const midPrice =
    bestAsk > 0 && bestBid > 0 ? (bestAsk + bestBid) / 2 : bestAsk || bestBid || (fallbackPrice > 0 ? fallbackPrice : 0);
  const spread = bestAsk > 0 && bestBid > 0 && !isCrossed ? bestAsk - bestBid : 0;
  const spreadPct = midPrice > 0 ? (spread / midPrice) * 100 : 0;
  const maxCum = Math.max(askCum, bidCum, 1e-9);

  return {
    asksAscending,
    bidsDescending,
    bestAsk,
    bestBid,
    midPrice,
    spread,
    spreadPct,
    isCrossed,
    totalAskQty: askCum,
    totalBidQty: bidCum,
    maxCum,
  };
}

export interface ExchangeMeta {
  id: ExchangeId;
  label: string;
  subtitle: string;
  defaultPair: string;
  quickPairs: string[];
  supportsMarketWithoutPrice: boolean;
  marketBuyUsesQuote: boolean;
  apiHint: string;
}

export const EXCHANGE_ORDER: ExchangeId[] = [
  'POLONIEX',
  'GATE_IO',
  'COINCHECK',
  'YOBIT',
  'BITBNS',
  'ZAIF',
];

export const EXCHANGE_META: Record<ExchangeId, ExchangeMeta> = {
  POLONIEX: {
    id: 'POLONIEX',
    label: 'Poloniex',
    subtitle: 'Poloniex v3',
    defaultPair: 'XEM_USDT',
    quickPairs: ['XEM_USDT', 'BTC_USDT', 'ETH_USDT', 'XEM_BTC'],
    supportsMarketWithoutPrice: true,
    marketBuyUsesQuote: true,
    apiHint: 'Aktifkan Read & Spot Trade saja. Jangan aktifkan izin Withdraw.',
  },
  GATE_IO: {
    id: 'GATE_IO',
    label: 'Gate.io',
    subtitle: 'Gate.io v4',
    defaultPair: 'XEM_USDT',
    quickPairs: ['XEM_USDT', 'BTC_USDT', 'ETH_USDT', 'XEM_BTC'],
    supportsMarketWithoutPrice: true,
    marketBuyUsesQuote: false,
    apiHint: 'Aktifkan Read & Spot Trade saja. Jangan aktifkan izin Withdraw.',
  },
  COINCHECK: {
    id: 'COINCHECK',
    label: 'Coincheck',
    subtitle: 'Coincheck REST',
    defaultPair: 'BTC_JPY',
    quickPairs: ['BTC_JPY', 'XEM_JPY', 'ETH_JPY'],
    supportsMarketWithoutPrice: true,
    marketBuyUsesQuote: true,
    apiHint: 'Gunakan Access Key & Secret Key dengan izin Balance & Order saja.',
  },
  YOBIT: {
    id: 'YOBIT',
    label: 'YoBit',
    subtitle: 'YoBit v3 / TAPI',
    defaultPair: 'XEM_BTC',
    quickPairs: ['XEM_BTC', 'XEM_USD', 'BTC_USD'],
    supportsMarketWithoutPrice: false,
    marketBuyUsesQuote: false,
    apiHint: 'Aktifkan izin info & trade pada API Key YoBit. Nonaktifkan withdraw.',
  },
  BITBNS: {
    id: 'BITBNS',
    label: 'Bitbns',
    subtitle: 'Bitbns v1',
    defaultPair: 'XEM_INR',
    quickPairs: ['XEM_INR', 'BTC_INR', 'ETH_INR', 'USDT_INR'],
    supportsMarketWithoutPrice: false,
    marketBuyUsesQuote: false,
    apiHint: 'Gunakan API Key & Secret Bitbns dengan izin Trade saja (tanpa Withdraw).',
  },
  ZAIF: {
    id: 'ZAIF',
    label: 'Zaif',
    subtitle: 'Zaif v1 / TAPI',
    defaultPair: 'XEM_JPY',
    quickPairs: ['XEM_JPY', 'BTC_JPY', 'ETH_JPY'],
    supportsMarketWithoutPrice: false,
    marketBuyUsesQuote: false,
    apiHint: 'Aktifkan izin info & trade pada API Key Zaif. Nonaktifkan withdraw.',
  },
};

/**
 * Normalizes user decimal input (replaces comma decimal separator with dot,
 * strips whitespace, prevents scientific notation / trailing dot) and optionally
 * truncates to the exchange's allowed decimal scale.
 */
export function normalizeOrderDecimal(raw: string, maxDecimals?: number): string {
  const cleaned = raw.trim().replace(/,/g, '.').replace(/\s+/g, '');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return '';
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return '';
  let [intPart, fracPart = ''] = cleaned.split('.');
  intPart = intPart.replace(/^0+(?=\d)/, '') || '0';
  if (typeof maxDecimals === 'number' && maxDecimals >= 0) {
    fracPart = fracPart.slice(0, maxDecimals);
  }
  fracPart = fracPart.replace(/0+$/, '');
  return fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
}

export function buildExchangeOrderPayload(params: {
  exchange: ExchangeId;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'LIMIT' | 'MARKET';
  price: string | null;
  quantityOrAmount: string;
  limits?: ExchangeTradeLimits | null;
}): { payload: Record<string, string>; unitLabel: string } {
  const { exchange, symbol, side, type, price, quantityOrAmount, limits } = params;
  const [base, quote] = symbol.split('_');
  const isQuoteMarketBuy = EXCHANGE_META[exchange].marketBuyUsesQuote && type === 'MARKET' && side === 'BUY';

  const qtyScale = isQuoteMarketBuy ? limits?.amountScale ?? 2 : limits?.quantityScale ?? 6;
  const priceScale = limits?.priceScale ?? 6;

  const cleanQty = normalizeOrderDecimal(quantityOrAmount, qtyScale);
  if (!cleanQty) {
    throw new Error(
      isQuoteMarketBuy
        ? `Nominal beli (${quote}) tidak valid. Gunakan angka positif (misal: 5 atau 10.5).`
        : `Jumlah (${base}) tidak valid. Gunakan angka positif (misal: 100 atau 50.5).`,
    );
  }

  const numQty = Number(cleanQty);

  if (exchange === 'POLONIEX') {
    if (isQuoteMarketBuy) {
      const minAmt = limits?.minAmount && limits.minAmount > 0 ? limits.minAmount : 1;
      if (numQty < minAmt) {
        throw new Error(
          `Minimum Market Buy Poloniex untuk ${symbol} adalah ${minAmt} ${quote}. (Anda memasukkan ${cleanQty} ${quote}).`,
        );
      }
      return {
        payload: { symbol, side, type, amount: cleanQty },
        unitLabel: quote,
      };
    }

    const minQty = limits?.minQuantity && limits.minQuantity > 0 ? limits.minQuantity : 0;
    if (minQty > 0 && numQty < minQty) {
      throw new Error(`Jumlah minimum ${symbol} di Poloniex adalah ${minQty} ${base}.`);
    }

    if (type === 'LIMIT') {
      const cleanPrice = normalizeOrderDecimal(price || '', priceScale);
      if (!cleanPrice) {
        throw new Error(`Harga limit (${quote}) tidak valid. Gunakan angka positif dengan titik desimal.`);
      }
      const notional = Number(cleanPrice) * numQty;
      const minAmt = limits?.minAmount && limits.minAmount > 0 ? limits.minAmount : 1;
      if (notional < minAmt) {
        throw new Error(
          `Total nilai order (${notional.toFixed(4)} ${quote}) di bawah minimum Poloniex (${minAmt} ${quote}).`,
        );
      }
      return {
        payload: { symbol, side, type, price: cleanPrice, quantity: cleanQty },
        unitLabel: base,
      };
    }

    return {
      payload: { symbol, side, type, quantity: cleanQty },
      unitLabel: base,
    };
  }

  if (exchange === 'GATE_IO') {
    if (type === 'LIMIT') {
      const cleanPrice = normalizeOrderDecimal(price || '', priceScale);
      if (!cleanPrice) {
        throw new Error(`Harga limit (${quote}) tidak valid.`);
      }
      const minAmt = limits?.minAmount && limits.minAmount > 0 ? limits.minAmount : 0;
      if (minAmt > 0 && Number(cleanPrice) * numQty < minAmt) {
        throw new Error(`Total nilai order di bawah minimum Gate.io (${minAmt} ${quote}).`);
      }
      return {
        payload: {
          currency_pair: symbol,
          side: side.toLowerCase(),
          type: 'limit',
          amount: cleanQty,
          price: cleanPrice,
          time_in_force: 'gtc',
        },
        unitLabel: base,
      };
    }
    return {
      payload: {
        currency_pair: symbol,
        side: side.toLowerCase(),
        type: 'market',
        amount: cleanQty,
        time_in_force: 'ioc',
      },
      unitLabel: base,
    };
  }

  if (exchange === 'COINCHECK') {
    const pairLower = symbol.toLowerCase();
    if (type === 'MARKET') {
      if (side === 'BUY') {
        return {
          payload: {
            pair: pairLower,
            order_type: 'market_buy',
            market_buy_amount: cleanQty,
          },
          unitLabel: quote,
        };
      }
      return {
        payload: {
          pair: pairLower,
          order_type: 'market_sell',
          amount: cleanQty,
        },
        unitLabel: base,
      };
    }
    const cleanPrice = normalizeOrderDecimal(price || '', priceScale);
    if (!cleanPrice) {
      throw new Error(`Harga limit (${quote}) Coincheck tidak valid.`);
    }
    return {
      payload: {
        pair: pairLower,
        order_type: side === 'BUY' ? 'buy' : 'sell',
        rate: cleanPrice,
        amount: cleanQty,
      },
      unitLabel: base,
    };
  }

  if (exchange === 'YOBIT') {
    const cleanPrice = normalizeOrderDecimal(price || '', priceScale);
    if (!cleanPrice) {
      throw new Error(`YoBit mewajibkan harga limit (${quote}) yang valid untuk semua order.`);
    }
    return {
      payload: {
        pair: symbol.toLowerCase(),
        type: side === 'BUY' ? 'buy' : 'sell',
        rate: cleanPrice,
        amount: cleanQty,
      },
      unitLabel: base,
    };
  }

  if (exchange === 'BITBNS') {
    const cleanPrice = normalizeOrderDecimal(price || '', priceScale);
    if (!cleanPrice) {
      throw new Error(`Bitbns v1 mewajibkan harga limit (${quote}) yang valid untuk semua order.`);
    }
    return {
      payload: {
        quantity: cleanQty,
        rate: cleanPrice,
      },
      unitLabel: base,
    };
  }

  // ZAIF
  const cleanPrice = normalizeOrderDecimal(price || '', priceScale);
  if (!cleanPrice) {
    throw new Error(`Zaif mewajibkan harga limit (${quote}) yang valid untuk semua order.`);
  }
  return {
    payload: {
      currency_pair: symbol.toLowerCase(),
      action: side === 'BUY' ? 'bid' : 'ask',
      price: cleanPrice,
      amount: cleanQty,
    },
    unitLabel: base,
  };
}

const BASE_URLS: Record<ExchangeId, string> = {
  POLONIEX: 'https://api.poloniex.com',
  GATE_IO: 'https://api.gateio.ws',
  COINCHECK: 'https://coincheck.com',
  YOBIT: 'https://yobit.net',
  BITBNS: 'https://api.bitbns.com',
  ZAIF: 'https://api.zaif.jp',
};

let lastTapiNonce = 0;

function nextTapiNonce(): string {
  const nowSec = Math.floor(Date.now() / 1000);
  lastTapiNonce = Math.max(nowSec, lastTapiNonce + 1);
  // Keep strictly below signed 32-bit max for YoBit compatibility
  if (lastTapiNonce >= 2_147_483_645) {
    lastTapiNonce = nowSec;
  }
  return String(lastTapiNonce);
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function toBase64Utf8(str: string): string {
  return toB64(new TextEncoder().encode(str));
}

async function hmacSign(algorithm: 'SHA-256' | 'SHA-512', secret: string, payload: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret) as unknown as BufferSource,
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload) as unknown as BufferSource);
  return new Uint8Array(sig);
}

async function hmacSignHex(algorithm: 'SHA-256' | 'SHA-512', secret: string, payload: string): Promise<string> {
  return NemCryptoEngine.bytesToHex(await hmacSign(algorithm, secret, payload));
}

async function signPoloniexV3(
  method: string,
  path: string,
  queryParams: Record<string, string>,
  bodyJson: string | null,
  timestampMs: string,
  secret: string,
): Promise<string> {
  const all: Record<string, string> = { ...queryParams };
  if (bodyJson) all.requestBody = bodyJson;
  all.signTimestamp = timestampMs;
  const paramString = Object.keys(all)
    .sort()
    .map((k) => `${k}=${all[k]}`)
    .join('&');
  const payload = `${method.toUpperCase()}\n${path}\n${paramString}`;
  const sig = await hmacSign('SHA-256', secret, payload);
  return toB64(sig);
}

async function signGateIoV4(
  method: string,
  path: string,
  queryString: string,
  bodyJson: string,
  timestampSec: string,
  secret: string,
): Promise<string> {
  const bodyHash = NemCryptoEngine.bytesToHex(sha512(new TextEncoder().encode(bodyJson)));
  const payload = `${method.toUpperCase()}\n${path}\n${queryString}\n${bodyHash}\n${timestampSec}`;
  return hmacSignHex('SHA-512', secret, payload);
}

let lastCoincheckNonce = 0;

function nextCoincheckNonce(): string {
  const nowMs = Date.now();
  lastCoincheckNonce = Math.max(nowMs, lastCoincheckNonce + 1);
  return String(lastCoincheckNonce);
}

async function coincheckSignedHeaders(
  fullUrl: string,
  body: string,
  creds: ExchangeCredentials,
): Promise<Record<string, string>> {
  const nonce = nextCoincheckNonce();
  const signature = await hmacSignHex('SHA-256', creds.apiSecret, `${nonce}${fullUrl}${body}`);
  return {
    'ACCESS-KEY': creds.apiKey,
    'ACCESS-NONCE': nonce,
    'ACCESS-SIGNATURE': signature,
    ...(body ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function tapiPost(
  exchange: 'YOBIT' | 'ZAIF',
  creds: ExchangeCredentials,
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  const form = new URLSearchParams();
  form.set('nonce', nextTapiNonce());
  for (const [k, v] of Object.entries(params)) {
    form.set(k, v);
  }
  const body = form.toString();
  const sign = await hmacSignHex('SHA-512', creds.apiSecret, body);
  const url = `${BASE_URLS[exchange]}/tapi`;
  const data = (await proxyFetch(
    url,
    'POST',
    {
      Key: creds.apiKey,
      Sign: sign,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  )) as Record<string, unknown>;
  return data || {};
}

function sanitizeCredValue(raw: string): string {
  return raw.replace(/[\r\n\t\s]+/g, '').trim();
}

function buildBitbnsAuthHint(detail: string): string {
  const lower = detail.toLowerCase();
  if (lower.includes('invalid api key') || lower.includes('403') || lower.includes('unauth')) {
    return `${detail} — Pastikan API Key & Secret Bitbns disalin tanpa spasi, izin Read/Trade aktif, tidak diblokir IP Whitelist (cek IP publik di atas), atau buat ulang API Key di Bitbns.`;
  }
  return detail;
}

async function bitbnsSignedPost(
  path: string,
  creds: ExchangeCredentials,
  innerBody: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const apiKey = sanitizeCredValue(creds.apiKey);
  const apiSecret = sanitizeCredValue(creds.apiSecret);
  if (!apiKey || !apiSecret) {
    throw new Error('API Key / Secret Bitbns kosong. Simpan ulang kredensial API Bitbns.');
  }
  const bodyJson = JSON.stringify(innerBody);
  const payloadObj = {
    timeStamp_nonce: String(Date.now()),
    body: bodyJson,
  };
  const payloadCompact = JSON.stringify(payloadObj);
  const payloadB64 = toBase64Utf8(payloadCompact);
  const signature = await hmacSignHex('SHA-512', apiSecret, payloadB64);
  try {
    const data = (await proxyFetch(
      `${BASE_URLS.BITBNS}${path}`,
      'POST',
      {
        'X-BITBNS-APIKEY': apiKey,
        'X-BITBNS-PAYLOAD': payloadB64,
        'X-BITBNS-SIGNATURE': signature,
        'Content-Type': 'application/json',
      },
      bodyJson,
    )) as Record<string, unknown>;
    return data || {};
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(buildBitbnsAuthHint(msg));
  }
}

function normalizePair(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/[/-]/g, '_');
  if (!/^[A-Z0-9]{2,10}_[A-Z0-9]{2,10}$/.test(clean)) {
    throw new Error('Format pair harus seperti XEM_USDT');
  }
  return clean;
}

const inFlightPublicGets = new Map<string, Promise<unknown>>();
const tradeLimitsCache = new Map<string, { value: ExchangeTradeLimits | null; expiresAtMs: number }>();
const TRADE_LIMITS_TTL_MS = 10 * 60_000;
const exchangeLatencyByHost = new Map<string, number>();

async function proxyFetch(url: string, method = 'GET', headers: Record<string, string> = {}, body?: string) {
  const upper = method.toUpperCase();
  const isPublicGet = upper === 'GET' && Object.keys(headers).length === 0;
  if (isPublicGet) {
    const existing = inFlightPublicGets.get(url);
    if (existing) return existing;
  }

  let hostKey = '';
  try {
    hostKey = new URL(url).hostname.toLowerCase();
  } catch {
    hostKey = '';
  }

  const run = async () => {
    const maxAttempts = upper === 'GET' ? 3 : 1;
    const timeoutMs = upper === 'GET' ? 11_000 : 15_000;
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      const t0 = performance.now();
      try {
        const resp = await fetch('/api/exchange/proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, method: upper, headers, body }),
          signal: ctrl.signal,
        });
        const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
        const cacheHdr = (resp.headers.get('X-XemVault-Cache') || 'LIVE').toUpperCase();
        const text = await resp.text();
        if (!resp.ok) {
          if (attempt < maxAttempts && upper === 'GET' && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
            const waitMs = (attempt === 1 ? 260 : 680) + Math.floor(Math.random() * 140);
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
          if (attempt === 1 && upper === 'GET' && resp.status === 429) {
            const retryAfterRaw = Number(resp.headers.get('Retry-After') || 2);
            const waitMs = Math.max(900, Math.min(3000, (Number.isFinite(retryAfterRaw) ? retryAfterRaw : 2) * 1000));
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
          let detail = text.slice(0, 180);
          if (/^\s*<!doctype|^\s*<html/i.test(text)) {
            detail =
              resp.status === 403
                ? 'Akses ditolak sementara oleh perlindungan WAF/Cloudflare bursa (coba jaringan lain atau beberapa saat lagi).'
                : `Respons HTML tidak terduga (HTTP ${resp.status})`;
          } else {
            try {
              const parsed = JSON.parse(text) as { error?: string; message?: string; msg?: string; data?: string };
              if (typeof parsed?.error === 'string' && parsed.error) detail = parsed.error;
              else if (typeof parsed?.message === 'string' && parsed.message) detail = parsed.message;
              else if (typeof parsed?.msg === 'string' && parsed.msg) detail = parsed.msg;
              else if (typeof parsed?.data === 'string' && parsed.data) detail = parsed.data;
            } catch {
              // keep trimmed plain-text snippet
            }
          }
          if (/econnreset|socket hang up|epipe|etimedout|timeout/i.test(detail)) {
            throw new Error(
              'Koneksi ke server bursa sedang sibuk sementara. Dompet otomatis menyambung ulang — dana Anda tetap aman.',
            );
          }
          throw new Error(`Exchange HTTP ${resp.status}: ${detail}`);
        }
        if (hostKey) {
          exchangeLatencyByHost.set(hostKey, elapsedMs);
          if (cacheHdr === 'STALE' || cacheHdr === 'HIT' || cacheHdr === 'COALESCED' || cacheHdr === 'LIVE') {
            exchangeCacheStateByHost.set(hostKey, cacheHdr);
          }
        }
        return text ? JSON.parse(text) : null;
      } catch (err) {
        const rawErr =
          err instanceof Error && err.name === 'AbortError'
            ? new Error('Koneksi ke bursa agak lambat. Sistem sedang mencoba ulang secara otomatis.')
            : err instanceof Error
              ? err
              : new Error(String(err));
        lastError = rawErr;
        if (
          attempt < maxAttempts &&
          upper === 'GET' &&
          /fetch failed|network|timeout|lambat|sibuk|econnreset|socket hang up|epipe/i.test(lastError.message)
        ) {
          const waitMs = (attempt === 1 ? 260 : 680) + Math.floor(Math.random() * 140);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw lastError;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError || new Error('Koneksi bursa sedang disambungkan ulang otomatis.');
  };

  if (isPublicGet) {
    const p = run().finally(() => {
      inFlightPublicGets.delete(url);
    });
    inFlightPublicGets.set(url, p);
    return p;
  }
  return run();
}

const exchangeCacheStateByHost = new Map<string, 'LIVE' | 'HIT' | 'COALESCED' | 'STALE'>();

export const ExchangeTradingClient = {
  getLastLatencyMs(exchange: ExchangeId): number {
    try {
      const host = new URL(BASE_URLS[exchange]).hostname.toLowerCase();
      return exchangeLatencyByHost.get(host) || 0;
    } catch {
      return 0;
    }
  },

  getLastCacheState(exchange: ExchangeId): 'LIVE' | 'HIT' | 'COALESCED' | 'STALE' {
    try {
      const host = new URL(BASE_URLS[exchange]).hostname.toLowerCase();
      return exchangeCacheStateByHost.get(host) || 'LIVE';
    } catch {
      return 'LIVE';
    }
  },

  isIpWhitelistError(raw?: string | null): boolean {
    if (!raw) return false;
    const lower = raw.toLowerCase();
    return (
      lower.includes('illegal') ||
      lower.includes('whitelist') ||
      lower.includes('400006') ||
      lower.includes('ip not') ||
      lower.includes('invalid ip') ||
      lower.includes('ip address')
    );
  },

  async fetchPublicIp(): Promise<{ ipv4: string | null; ipv6: string | null }> {
    const resp = await fetch('/api/public-ip');
    const data = (await resp.json()) as { ipv4?: string | null; ipv6?: string | null; error?: string };
    if (!resp.ok) throw new Error(data.error || 'Gagal memuat IP publik');
    return { ipv4: data.ipv4 ?? null, ipv6: data.ipv6 ?? null };
  },

  async fetchTicker(
    exchange: ExchangeId,
    rawSymbol: string,
    creds?: ExchangeCredentials | null,
  ): Promise<ExchangeTicker> {
    const symbol = normalizePair(rawSymbol);
    const pairLower = symbol.toLowerCase();
    const [base] = symbol.split('_');

    if (exchange === 'POLONIEX') {
      const obj = (await proxyFetch(`${BASE_URLS.POLONIEX}/markets/${symbol}/ticker24h`)) as Record<string, string>;
      const close = obj.close || '0';
      const open = Number(obj.open || 0);
      const closeNum = Number(close || 0);
      const chg = open > 0 ? (((closeNum - open) / open) * 100).toFixed(2) : '0.00';
      return {
        exchange,
        symbol,
        lastPrice: close,
        high24h: obj.high || '0',
        low24h: obj.low || '0',
        changePercent24h: chg,
        quoteVolume24h: obj.amount || '0',
        bestBid: obj.bid || undefined,
        bestAsk: obj.ask || undefined,
      };
    }

    if (exchange === 'GATE_IO') {
      const list = (await proxyFetch(
        `${BASE_URLS.GATE_IO}/api/v4/spot/tickers?currency_pair=${symbol}`,
      )) as Array<Record<string, string>>;
      const obj = list?.[0];
      if (!obj) throw new Error(`Pasangan ${symbol} tidak ditemukan di Gate.io`);
      return {
        exchange,
        symbol,
        lastPrice: obj.last || '0',
        high24h: obj.high_24h || '0',
        low24h: obj.low_24h || '0',
        changePercent24h: obj.change_percentage || '0.00',
        quoteVolume24h: obj.quote_volume || '0',
        bestBid: obj.highest_bid || undefined,
        bestAsk: obj.lowest_ask || undefined,
      };
    }

    if (exchange === 'COINCHECK') {
      const obj = (await proxyFetch(`${BASE_URLS.COINCHECK}/api/ticker?pair=${pairLower}`)) as Record<string, unknown>;
      if (!obj || obj.last === undefined) {
        throw new Error(`Pasangan ${symbol} tidak tersedia di ticker Coincheck`);
      }
      return {
        exchange,
        symbol,
        lastPrice: String(obj.last ?? '0'),
        high24h: String(obj.high ?? '0'),
        low24h: String(obj.low ?? '0'),
        changePercent24h: '0.00',
        quoteVolume24h: String(obj.volume ?? '0'),
        bestBid: obj.bid !== undefined ? String(obj.bid) : undefined,
        bestAsk: obj.ask !== undefined ? String(obj.ask) : undefined,
      };
    }

    if (exchange === 'YOBIT') {
      const root = (await proxyFetch(`${BASE_URLS.YOBIT}/api/3/ticker/${pairLower}`)) as Record<
        string,
        Record<string, unknown>
      >;
      const obj = root?.[pairLower];
      if (!obj) throw new Error(`Pasangan ${symbol} tidak ditemukan di YoBit`);
      const last = Number(obj.last ?? 0);
      const avg = Number(obj.avg ?? last);
      const chg = avg > 0 ? (((last - avg) / avg) * 100).toFixed(2) : '0.00';
      return {
        exchange,
        symbol,
        lastPrice: String(obj.last ?? '0'),
        high24h: String(obj.high ?? '0'),
        low24h: String(obj.low ?? '0'),
        changePercent24h: chg,
        quoteVolume24h: String(obj.vol ?? '0'),
        bestBid: obj.buy !== undefined ? String(obj.buy) : undefined,
        bestAsk: obj.sell !== undefined ? String(obj.sell) : undefined,
      };
    }

    if (exchange === 'BITBNS') {
      const apiKey = creds?.apiKey ? sanitizeCredValue(creds.apiKey) : '';
      let root: Record<string, Record<string, unknown>> | null = null;
      // Primary: public keyless Bitbns ticker feed so invalid/expired API keys never block market viewing
      try {
        root = (await proxyFetch('https://bitbns.com/order/getTickerWithVolume')) as Record<
          string,
          Record<string, unknown>
        >;
      } catch {
        // Fallback to keyed trade v1 endpoint only if an API key is provided
        if (apiKey) {
          try {
            root = (await proxyFetch(`${BASE_URLS.BITBNS}/api/trade/v1/tickers`, 'GET', {
              'X-BITBNS-APIKEY': apiKey,
            })) as Record<string, Record<string, unknown>>;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            throw new Error(buildBitbnsAuthHint(msg));
          }
        }
      }
      if (!root) {
        throw new Error('Gagal memuat ticker publik Bitbns. Coba muat ulang beberapa saat lagi.');
      }
      const obj = root?.[base] || root?.[base.toUpperCase()];
      if (!obj) throw new Error(`Aset ${base} tidak ditemukan di Bitbns`);
      const volObj = obj.volume as { volume?: unknown; max?: unknown; min?: unknown } | undefined;
      const last = Number(obj.last_traded_price ?? 0);
      const yesPrice = Number(obj.yes_price ?? last);
      const chg = yesPrice > 0 ? (((last - yesPrice) / yesPrice) * 100).toFixed(2) : '0.00';
      return {
        exchange,
        symbol,
        lastPrice: String(obj.last_traded_price ?? '0'),
        high24h: String(volObj?.max ?? obj.lowest_sell_ask ?? obj.lowest_sell_bid ?? '0'),
        low24h: String(volObj?.min ?? obj.highest_buy_bid ?? '0'),
        changePercent24h: chg,
        quoteVolume24h: String(volObj?.volume ?? '0'),
        bestBid: obj.highest_buy_bid !== undefined ? String(obj.highest_buy_bid) : undefined,
        bestAsk:
          obj.lowest_sell_bid !== undefined
            ? String(obj.lowest_sell_bid)
            : obj.lowest_sell_ask !== undefined
              ? String(obj.lowest_sell_ask)
              : undefined,
      };
    }

    // ZAIF
    const obj = (await proxyFetch(`${BASE_URLS.ZAIF}/api/1/ticker/${pairLower}`)) as Record<string, unknown>;
    if (!obj || obj.last === undefined) throw new Error(`Pasangan ${symbol} tidak ditemukan di Zaif`);
    const last = Number(obj.last ?? 0);
    const vwap = Number(obj.vwap ?? last);
    const chg = vwap > 0 ? (((last - vwap) / vwap) * 100).toFixed(2) : '0.00';
    return {
      exchange,
      symbol,
      lastPrice: String(obj.last ?? '0'),
      high24h: String(obj.high ?? '0'),
      low24h: String(obj.low ?? '0'),
      changePercent24h: chg,
      quoteVolume24h: String(obj.volume ?? '0'),
      bestBid: obj.bid !== undefined ? String(obj.bid) : undefined,
      bestAsk: obj.ask !== undefined ? String(obj.ask) : undefined,
    };
  },

  async fetchTradeLimits(exchange: ExchangeId, rawSymbol: string): Promise<ExchangeTradeLimits | null> {
    const symbol = normalizePair(rawSymbol);
    const cacheKey = `${exchange}:${symbol}`;
    const cached = tradeLimitsCache.get(cacheKey);
    if (cached && cached.expiresAtMs > Date.now()) {
      return cached.value;
    }
    try {
      let result: ExchangeTradeLimits | null = null;
      if (exchange === 'POLONIEX') {
        const res = (await proxyFetch(`${BASE_URLS.POLONIEX}/markets/${symbol}`)) as Array<{
          symbol?: string;
          symbolTradeLimit?: {
            priceScale?: number;
            quantityScale?: number;
            amountScale?: number;
            minAmount?: string;
            minQuantity?: string;
          };
        }>;
        const entry = Array.isArray(res) ? res[0] : (res as unknown as typeof res[0]);
        const lim = entry?.symbolTradeLimit;
        if (!lim) return null;
        result = {
          symbol,
          priceScale: Number.isFinite(lim.priceScale) ? Number(lim.priceScale) : 6,
          quantityScale: Number.isFinite(lim.quantityScale) ? Number(lim.quantityScale) : 6,
          amountScale: Number.isFinite(lim.amountScale) ? Number(lim.amountScale) : 2,
          minAmount: Number(lim.minAmount || 1) || 1,
          minQuantity: Number(lim.minQuantity || 0) || 0,
        };
      } else if (exchange === 'GATE_IO') {
        const obj = (await proxyFetch(`${BASE_URLS.GATE_IO}/api/v4/spot/currency_pairs/${symbol}`)) as {
          amount_precision?: number;
          precision?: number;
          min_quote_amount?: string;
          min_base_amount?: string;
        };
        if (!obj) return null;
        result = {
          symbol,
          priceScale: Number.isFinite(obj.precision) ? Number(obj.precision) : 6,
          quantityScale: Number.isFinite(obj.amount_precision) ? Number(obj.amount_precision) : 4,
          amountScale: Number.isFinite(obj.precision) ? Number(obj.precision) : 4,
          minAmount: Number(obj.min_quote_amount || 1) || 1,
          minQuantity: Number(obj.min_base_amount || 0) || 0,
        };
      } else {
        // Sensible defaults for JPY/INR/BTC/USD markets on Coincheck, YoBit, Bitbns, Zaif
        const [, quote] = symbol.split('_');
        if (quote === 'JPY') {
          result = { symbol, priceScale: 2, quantityScale: 4, amountScale: 0, minAmount: 500, minQuantity: 0 };
        } else if (quote === 'INR') {
          result = { symbol, priceScale: 2, quantityScale: 4, amountScale: 2, minAmount: 100, minQuantity: 0 };
        } else {
          result = { symbol, priceScale: 8, quantityScale: 4, amountScale: 8, minAmount: 0, minQuantity: 0 };
        }
      }
      tradeLimitsCache.set(cacheKey, { value: result, expiresAtMs: Date.now() + TRADE_LIMITS_TTL_MS });
      return result;
    } catch {
      return null;
    }
  },

  async fetchOrderBook(
    exchange: ExchangeId,
    rawSymbol: string,
    creds?: ExchangeCredentials | null,
  ): Promise<ExchangeOrderBook> {
    const symbol = normalizePair(rawSymbol);
    const pairLower = symbol.toLowerCase();
    const [base] = symbol.split('_');

    if (exchange === 'POLONIEX') {
      const obj = (await proxyFetch(`${BASE_URLS.POLONIEX}/markets/${symbol}/orderBook?limit=20`)) as {
        asks?: string[];
        bids?: string[];
      };
      const parseFlat = (arr: string[] = []) => {
        const out = [];
        for (let i = 0; i + 1 < arr.length; i += 2) {
          out.push({ price: String(arr[i]), quantity: String(arr[i + 1]) });
        }
        return out;
      };
      return normalizeOrderBook({ asks: parseFlat(obj.asks), bids: parseFlat(obj.bids) }, 20);
    }

    if (exchange === 'GATE_IO') {
      const obj = (await proxyFetch(
        `${BASE_URLS.GATE_IO}/api/v4/spot/order_book?currency_pair=${symbol}&limit=20`,
      )) as {
        asks?: string[][];
        bids?: string[][];
      };
      return normalizeOrderBook({
        asks: (obj.asks || []).filter((x) => x.length >= 2).map((x) => ({ price: x[0], quantity: x[1] })),
        bids: (obj.bids || []).filter((x) => x.length >= 2).map((x) => ({ price: x[0], quantity: x[1] })),
      }, 20);
    }

    if (exchange === 'COINCHECK') {
      const obj = (await proxyFetch(`${BASE_URLS.COINCHECK}/api/order_books?pair=${pairLower}`)) as {
        asks?: Array<[string | number, string | number]>;
        bids?: Array<[string | number, string | number]>;
      };
      return normalizeOrderBook({
        asks: (obj.asks || []).map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
        bids: (obj.bids || []).map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
      }, 20);
    }

    if (exchange === 'YOBIT') {
      const root = (await proxyFetch(`${BASE_URLS.YOBIT}/api/3/depth/${pairLower}?limit=20`)) as Record<
        string,
        { asks?: Array<[number | string, number | string]>; bids?: Array<[number | string, number | string]> }
      >;
      const obj = root?.[pairLower] || {};
      return normalizeOrderBook({
        asks: (obj.asks || []).map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
        bids: (obj.bids || []).map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
      }, 20);
    }

    if (exchange === 'BITBNS') {
      const [, quote] = symbol.split('_');
      // Primary: public keyless Bitbns orderbook (fixes HTTP 403 invalid api key on Kedalaman/Depth)
      try {
        const pub = (await proxyFetch(
          `https://bitbns.com/exchangeData/orderbook/?coin=${encodeURIComponent(base)}&market=${encodeURIComponent(quote || 'INR')}`,
        )) as {
          bids?: Array<[number | string, number | string]>;
          asks?: Array<[number | string, number | string]>;
        };
        const bids = Array.isArray(pub?.bids) ? pub.bids : [];
        const asks = Array.isArray(pub?.asks) ? pub.asks : [];
        if (bids.length > 0 || asks.length > 0) {
          return normalizeOrderBook({
            asks: asks.map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
            bids: bids.map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
          }, 20);
        }
      } catch {
        // Fallback to keyed v1 endpoint below if API key exists
      }
      const apiKey = creds?.apiKey ? sanitizeCredValue(creds.apiKey) : '';
      if (!apiKey) {
        return { asks: [], bids: [] };
      }
      try {
        const bitbnsHeaders: Record<string, string> = { 'X-BITBNS-APIKEY': apiKey };
        const [sells, buys] = await Promise.all([
          proxyFetch(`${BASE_URLS.BITBNS}/api/trade/v1/orderbook/sell/${base}`, 'GET', bitbnsHeaders) as Promise<{
            data?: Array<{ rate?: number | string; btc?: number | string }>;
          }>,
          proxyFetch(`${BASE_URLS.BITBNS}/api/trade/v1/orderbook/buy/${base}`, 'GET', bitbnsHeaders) as Promise<{
            data?: Array<{ rate?: number | string; btc?: number | string }>;
          }>,
        ]);
        return normalizeOrderBook({
          asks: (sells?.data || []).map((x) => ({
            price: String(x.rate ?? '0'),
            quantity: String(x.btc ?? '0'),
          })),
          bids: (buys?.data || []).map((x) => ({
            price: String(x.rate ?? '0'),
            quantity: String(x.btc ?? '0'),
          })),
        }, 20);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(buildBitbnsAuthHint(msg));
      }
    }

    // ZAIF
    const obj = (await proxyFetch(`${BASE_URLS.ZAIF}/api/1/depth/${pairLower}`)) as {
      asks?: Array<[number | string, number | string]>;
      bids?: Array<[number | string, number | string]>;
    };
    return normalizeOrderBook({
      asks: (obj.asks || []).map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
      bids: (obj.bids || []).map((x) => ({ price: String(x[0]), quantity: String(x[1]) })),
    }, 20);
  },

  async fetchRecentTrades(exchange: ExchangeId, rawSymbol: string): Promise<ExchangeTrade[]> {
    const symbol = normalizePair(rawSymbol);
    const pairLower = symbol.toLowerCase();
    try {
      if (exchange === 'POLONIEX') {
        const list = (await proxyFetch(`${BASE_URLS.POLONIEX}/markets/${symbol}/trades?limit=25`)) as Array<{
          id?: string;
          price?: string;
          quantity?: string;
          takerSide?: string;
          ts?: number;
        }>;
        return (list || []).map((t, idx) => ({
          id: String(t.id || idx),
          price: Number(t.price || 0),
          quantity: Number(t.quantity || 0),
          side: String(t.takerSide || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
          timeMs: Number(t.ts || Date.now()),
        }));
      }
      if (exchange === 'GATE_IO') {
        const list = (await proxyFetch(
          `${BASE_URLS.GATE_IO}/api/v4/spot/trades?currency_pair=${symbol}&limit=25`,
        )) as Array<{ id?: string; price?: string; amount?: string; side?: string; create_time?: string }>;
        return (list || []).map((t, idx) => ({
          id: String(t.id || idx),
          price: Number(t.price || 0),
          quantity: Number(t.amount || 0),
          side: String(t.side || '').toLowerCase() === 'sell' ? 'SELL' : 'BUY',
          timeMs: Number(t.create_time || 0) * 1000 || Date.now(),
        }));
      }
      if (exchange === 'COINCHECK') {
        const res = (await proxyFetch(`${BASE_URLS.COINCHECK}/api/trades?pair=${pairLower}&limit=25`)) as {
          data?: Array<{ id?: number; rate?: string; amount?: string; order_type?: string; created_at?: string }>;
        };
        return (res?.data || []).map((t, idx) => ({
          id: String(t.id || idx),
          price: Number(t.rate || 0),
          quantity: Number(t.amount || 0),
          side: String(t.order_type || '').toLowerCase() === 'sell' ? 'SELL' : 'BUY',
          timeMs: t.created_at ? Date.parse(t.created_at) : Date.now(),
        }));
      }
      if (exchange === 'YOBIT') {
        const root = (await proxyFetch(`${BASE_URLS.YOBIT}/api/3/trades/${pairLower}?limit=25`)) as Record<
          string,
          Array<{ tid?: number; price?: number; amount?: number; type?: string; timestamp?: number }>
        >;
        return (root?.[pairLower] || []).map((t, idx) => ({
          id: String(t.tid || idx),
          price: Number(t.price || 0),
          quantity: Number(t.amount || 0),
          side: String(t.type || '').toLowerCase() === 'ask' ? 'SELL' : 'BUY',
          timeMs: Number(t.timestamp || 0) * 1000 || Date.now(),
        }));
      }
      if (exchange === 'ZAIF') {
        const list = (await proxyFetch(`${BASE_URLS.ZAIF}/api/1/trades/${pairLower}`)) as Array<{
          tid?: number;
          price?: number;
          amount?: number;
          trade_type?: string;
          date?: number;
        }>;
        return (list || []).slice(0, 25).map((t, idx) => ({
          id: String(t.tid || idx),
          price: Number(t.price || 0),
          quantity: Number(t.amount || 0),
          side: String(t.trade_type || '').toLowerCase() === 'ask' ? 'SELL' : 'BUY',
          timeMs: Number(t.date || 0) * 1000 || Date.now(),
        }));
      }
      if (exchange === 'BITBNS') {
        const [base, quote] = symbol.split('_');
        const list = (await proxyFetch(
          `https://bitbns.com/exchangeData/tradedetails/?coin=${encodeURIComponent(base)}&market=${encodeURIComponent(quote || 'INR')}`,
        )) as Array<{
          tradeId?: string | number;
          price?: string | number;
          base_volume?: string | number;
          timestamp?: number;
          type?: string;
        }>;
        if (!Array.isArray(list)) return [];
        return list
          .filter((t) => Number(t.price || 0) > 0)
          .slice(0, 25)
          .map((t, idx) => ({
            id: String(t.tradeId || idx),
            price: Number(t.price || 0),
            quantity: Number(t.base_volume || 0),
            side: String(t.type || '').toLowerCase() === 'sell' ? 'SELL' : 'BUY',
            timeMs: Number(t.timestamp || Date.now()),
          }));
      }
      return [];
    } catch {
      return [];
    }
  },

  async fetchCandles(
    exchange: ExchangeId,
    rawSymbol: string,
    interval: CandleInterval = '1h',
    fallbackTrades: ExchangeTrade[] = [],
  ): Promise<ExchangeCandle[]> {
    const symbol = normalizePair(rawSymbol);
    try {
      if (exchange === 'POLONIEX') {
        const map: Record<CandleInterval, string> = {
          '15m': 'MINUTE_15',
          '1h': 'HOUR_1',
          '4h': 'HOUR_4',
          '1d': 'DAY_1',
        };
        const raw = (await proxyFetch(
          `${BASE_URLS.POLONIEX}/markets/${symbol}/candles?interval=${map[interval]}&limit=48`,
        )) as Array<Array<string | number>>;
        return (raw || [])
          .map((c) => ({
            low: Number(c[0]),
            high: Number(c[1]),
            open: Number(c[2]),
            close: Number(c[3]),
            volume: Number(c[5] ?? c[4] ?? 0),
            timeMs: Number(c[12] ?? c[9] ?? 0),
          }))
          .filter((c) => c.timeMs > 0 && Number.isFinite(c.close) && c.close > 0)
          .sort((a, b) => a.timeMs - b.timeMs);
      }

      if (exchange === 'GATE_IO') {
        const raw = (await proxyFetch(
          `${BASE_URLS.GATE_IO}/api/v4/spot/candlesticks?currency_pair=${symbol}&interval=${interval}&limit=48`,
        )) as Array<string[]>;
        return (raw || [])
          .map((c) => ({
            timeMs: Number(c[0]) * 1000,
            volume: Number(c[6] ?? c[1] ?? 0),
            close: Number(c[2]),
            high: Number(c[3]),
            low: Number(c[4]),
            open: Number(c[5]),
          }))
          .filter((c) => c.timeMs > 0 && Number.isFinite(c.close) && c.close > 0)
          .sort((a, b) => a.timeMs - b.timeMs);
      }

      if (exchange === 'BITBNS') {
        const [base, quote] = symbol.split('_');
        const resMap: Record<CandleInterval, string> = {
          '15m': '15',
          '1h': '60',
          '4h': '240',
          '1d': 'D',
        };
        const raw = (await proxyFetch(
          `https://bitbns.com/exchangeData/ohlc/?coin=${encodeURIComponent(base)}&market=${encodeURIComponent(quote || 'INR')}&resolution=${resMap[interval]}`,
        )) as Array<{
          status?: number;
          data?: Array<{
            timestamp?: string | number;
            open?: number | string;
            high?: number | string;
            low?: number | string;
            close?: number | string;
            vol?: number | string;
          }>;
        }>;
        const points = Array.isArray(raw) && Array.isArray(raw[0]?.data) ? raw[0].data : [];
        const bucketMs =
          interval === '15m' ? 15 * 60_000 : interval === '4h' ? 4 * 3600_000 : interval === '1d' ? 86400_000 : 3600_000;
        const buckets = new Map<number, ExchangeCandle>();
        const sorted = points
          .map((p) => {
            const ts = typeof p.timestamp === 'number' ? p.timestamp : Date.parse(String(p.timestamp || ''));
            return {
              timeMs: ts,
              open: Number(p.open),
              high: Number(p.high),
              low: Number(p.low),
              close: Number(p.close),
              volume: Number(p.vol ?? 0),
            };
          })
          .filter((p) => Number.isFinite(p.timeMs) && p.timeMs > 0 && Number.isFinite(p.close) && p.close > 0)
          .sort((a, b) => a.timeMs - b.timeMs);

        for (const p of sorted) {
          const bKey = Math.floor(p.timeMs / bucketMs) * bucketMs;
          const cur = buckets.get(bKey);
          if (!cur) {
            buckets.set(bKey, {
              timeMs: bKey,
              open: p.open > 0 ? p.open : p.close,
              high: p.high > 0 ? p.high : p.close,
              low: p.low > 0 ? p.low : p.close,
              close: p.close,
              volume: Number.isFinite(p.volume) ? p.volume : 0,
            });
          } else {
            cur.high = Math.max(cur.high, p.high > 0 ? p.high : p.close);
            cur.low = Math.min(cur.low, p.low > 0 ? p.low : p.close);
            cur.close = p.close;
            cur.volume += Number.isFinite(p.volume) ? p.volume : 0;
          }
        }
        const aggregated = Array.from(buckets.values()).sort((a, b) => a.timeMs - b.timeMs).slice(-48);
        if (aggregated.length > 0) return aggregated;
      }

      // Build real OHLC buckets from actual live exchange trade executions when exchange lacks a kline route
      if (fallbackTrades.length >= 2) {
        const sorted = [...fallbackTrades].sort((a, b) => a.timeMs - b.timeMs);
        const bucketMs =
          interval === '15m' ? 15 * 60_000 : interval === '4h' ? 4 * 3600_000 : interval === '1d' ? 86400_000 : 3600_000;
        const map = new Map<number, ExchangeCandle>();
        for (const t of sorted) {
          if (!Number.isFinite(t.price) || t.price <= 0) continue;
          const bucket = Math.floor(t.timeMs / bucketMs) * bucketMs;
          const cur = map.get(bucket);
          if (!cur) {
            map.set(bucket, {
              timeMs: bucket,
              open: t.price,
              high: t.price,
              low: t.price,
              close: t.price,
              volume: t.quantity,
            });
          } else {
            cur.high = Math.max(cur.high, t.price);
            cur.low = Math.min(cur.low, t.price);
            cur.close = t.price;
            cur.volume += t.quantity;
          }
        }
        return Array.from(map.values()).sort((a, b) => a.timeMs - b.timeMs);
      }

      return [];
    } catch {
      return [];
    }
  },

  async fetchBalances(exchange: ExchangeId, creds: ExchangeCredentials): Promise<ExchangeBalance[]> {
    if (exchange === 'POLONIEX') {
      const path = '/accounts/balances';
      const ts = String(Date.now());
      const sig = await signPoloniexV3('GET', path, {}, null, ts, creds.apiSecret);
      const accounts = (await proxyFetch(`${BASE_URLS.POLONIEX}${path}`, 'GET', {
        key: creds.apiKey,
        signTimestamp: ts,
        signature: sig,
      })) as Array<{ balances?: Array<{ currency: string; available: string; hold: string }> }>;
      const out: ExchangeBalance[] = [];
      for (const acc of accounts || []) {
        for (const b of acc.balances || []) {
          if (Number(b.available) > 0 || Number(b.hold) > 0) {
            out.push({ currency: b.currency, available: b.available, locked: b.hold });
          }
        }
      }
      return out.sort((a, b) => Number(b.available) - Number(a.available));
    }

    if (exchange === 'GATE_IO') {
      const path = '/api/v4/spot/accounts';
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = await signGateIoV4('GET', path, '', '', ts, creds.apiSecret);
      const list = (await proxyFetch(`${BASE_URLS.GATE_IO}${path}`, 'GET', {
        KEY: creds.apiKey,
        Timestamp: ts,
        SIGN: sig,
      })) as Array<{ currency: string; available: string; locked: string }>;
      return (list || [])
        .filter((b) => Number(b.available) > 0 || Number(b.locked) > 0)
        .sort((a, b) => Number(b.available) - Number(a.available));
    }

    if (exchange === 'COINCHECK') {
      const url = `${BASE_URLS.COINCHECK}/api/accounts/balance`;
      const headers = await coincheckSignedHeaders(url, '', creds);
      const obj = (await proxyFetch(url, 'GET', headers)) as Record<string, unknown>;
      if (obj?.success === false) {
        throw new Error(String(obj.error || 'Gagal memuat saldo Coincheck'));
      }
      const out: ExchangeBalance[] = [];
      for (const [k, v] of Object.entries(obj || {})) {
        if (k === 'success' || k.includes('_reserved') || k.includes('_lend') || k.includes('_tsumitate')) continue;
        const avail = Number(v);
        const locked = Number(obj?.[`${k}_reserved`] ?? 0);
        if (Number.isFinite(avail) && (avail > 0 || locked > 0)) {
          out.push({ currency: k.toUpperCase(), available: String(v), locked: String(locked) });
        }
      }
      return out.sort((a, b) => Number(b.available) - Number(a.available));
    }

    if (exchange === 'YOBIT' || exchange === 'ZAIF') {
      const method = exchange === 'YOBIT' ? 'getInfo' : 'get_info';
      const data = await tapiPost(exchange, creds, { method });
      if (Number(data.success) !== 1) {
        throw new Error(String(data.error || `Gagal memuat saldo ${EXCHANGE_META[exchange].label}`));
      }
      const ret = (data.return || {}) as { funds?: Record<string, number | string> };
      const out: ExchangeBalance[] = [];
      for (const [cur, amt] of Object.entries(ret.funds || {})) {
        if (Number(amt) > 0) {
          out.push({ currency: cur.toUpperCase(), available: String(amt), locked: '0' });
        }
      }
      return out.sort((a, b) => Number(b.available) - Number(a.available));
    }

    // BITBNS
    const res = await bitbnsSignedPost('/api/trade/v1/currentCoinBalance/EVERYTHING', creds, {});
    if (res.status === 0) {
      throw new Error(buildBitbnsAuthHint(String(res.error || res.data || 'Gagal memuat saldo Bitbns')));
    }
    const map = (res.data || {}) as Record<string, unknown>;
    const out: ExchangeBalance[] = [];
    for (const [k, v] of Object.entries(map)) {
      if (k.toLowerCase().startsWith('availableorder')) {
        const suffix = k.slice('availableorder'.length);
        const cur = suffix.toUpperCase();
        const avail = Number(v);
        const locked = Number(
          map[`inorder${suffix}`] ?? map[`inorder${cur.toLowerCase()}`] ?? map[`inorder${cur}`] ?? 0,
        );
        if (Number.isFinite(avail) && (avail > 0 || locked > 0)) {
          out.push({ currency: cur, available: String(v), locked: String(locked) });
        }
      }
    }
    return out.sort((a, b) => Number(b.available) - Number(a.available));
  },

  async fetchOpenOrders(exchange: ExchangeId, creds: ExchangeCredentials, rawSymbol: string): Promise<ExchangeOrder[]> {
    const symbol = normalizePair(rawSymbol);
    const pairLower = symbol.toLowerCase();
    const [base] = symbol.split('_');

    if (exchange === 'POLONIEX') {
      const path = '/orders';
      const ts = String(Date.now());
      const sig = await signPoloniexV3('GET', path, { symbol }, null, ts, creds.apiSecret);
      const list = (await proxyFetch(`${BASE_URLS.POLONIEX}${path}?symbol=${symbol}`, 'GET', {
        key: creds.apiKey,
        signTimestamp: ts,
        signature: sig,
      })) as Array<Record<string, string>>;
      return (list || []).map((o) => ({
        orderId: o.id || '',
        symbol: o.symbol || symbol,
        side: o.side || '',
        type: o.type || '',
        price: o.price || 'MARKET',
        quantity: o.quantity || o.amount || '0',
        status: o.state || 'NEW',
      }));
    }

    if (exchange === 'GATE_IO') {
      const path = '/api/v4/spot/orders';
      const qs = `currency_pair=${symbol}&status=open`;
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = await signGateIoV4('GET', path, qs, '', ts, creds.apiSecret);
      const list = (await proxyFetch(`${BASE_URLS.GATE_IO}${path}?${qs}`, 'GET', {
        KEY: creds.apiKey,
        Timestamp: ts,
        SIGN: sig,
      })) as Array<Record<string, string>>;
      return (list || []).map((o) => ({
        orderId: o.id || '',
        symbol: o.currency_pair || symbol,
        side: (o.side || '').toUpperCase(),
        type: (o.type || '').toUpperCase(),
        price: o.price || 'MARKET',
        quantity: o.amount || '0',
        status: (o.status || 'OPEN').toUpperCase(),
      }));
    }

    if (exchange === 'COINCHECK') {
      const url = `${BASE_URLS.COINCHECK}/api/exchange/orders/opens`;
      const headers = await coincheckSignedHeaders(url, '', creds);
      const obj = (await proxyFetch(url, 'GET', headers)) as {
        success?: boolean;
        error?: string;
        orders?: Array<Record<string, unknown>>;
      };
      if (obj?.success === false) {
        throw new Error(obj.error || 'Gagal memuat order terbuka Coincheck');
      }
      return (obj.orders || []).map((o) => ({
        orderId: String(o.id ?? ''),
        symbol: String(o.pair ?? symbol).toUpperCase(),
        side: String(o.order_type ?? '').toUpperCase().includes('BUY') ? 'BUY' : 'SELL',
        type: String(o.order_type ?? '').toUpperCase().includes('MARKET') ? 'MARKET' : 'LIMIT',
        price: o.rate ? String(o.rate) : 'MARKET',
        quantity: String(o.pending_amount ?? o.amount ?? '0'),
        status: 'OPEN',
      }));
    }

    if (exchange === 'YOBIT') {
      const data = await tapiPost('YOBIT', creds, { method: 'ActiveOrders', pair: pairLower });
      if (Number(data.success) !== 1) {
        const err = String(data.error || '');
        if (err.toLowerCase().includes('no orders')) return [];
        throw new Error(err || 'Gagal memuat order terbuka YoBit');
      }
      const map = (data.return || {}) as Record<string, Record<string, unknown>>;
      return Object.entries(map).map(([id, o]) => ({
        orderId: id,
        symbol: String(o.pair ?? symbol).toUpperCase(),
        side: String(o.type ?? '').toUpperCase(),
        type: 'LIMIT',
        price: String(o.rate ?? '0'),
        quantity: String(o.amount ?? '0'),
        status: 'OPEN',
      }));
    }

    if (exchange === 'ZAIF') {
      const data = await tapiPost('ZAIF', creds, { method: 'active_orders', currency_pair: pairLower });
      if (Number(data.success) !== 1) {
        throw new Error(String(data.error || 'Gagal memuat order terbuka Zaif'));
      }
      const map = (data.return || {}) as Record<string, Record<string, unknown>>;
      return Object.entries(map).map(([id, o]) => ({
        orderId: id,
        symbol: String(o.currency_pair ?? symbol).toUpperCase(),
        side: String(o.action ?? '').toLowerCase() === 'bid' ? 'BUY' : 'SELL',
        type: 'LIMIT',
        price: String(o.price ?? '0'),
        quantity: String(o.amount ?? '0'),
        status: 'OPEN',
      }));
    }

    // BITBNS
    const res = await bitbnsSignedPost(`/api/trade/v1/listOpenOrders/${base}`, creds, {});
    if (res.status === 0) {
      return [];
    }
    const list = (res.data || []) as Array<Record<string, unknown>>;
    return list.map((o) => ({
      orderId: String(o.entry_id ?? o.id ?? ''),
      symbol,
      side: Number(o.type) === 0 ? 'BUY' : 'SELL',
      type: 'LIMIT',
      price: String(o.rate ?? '0'),
      quantity: String(o.btc ?? o.quantity ?? '0'),
      status: 'OPEN',
    }));
  },

  async placeOrder(
    exchange: ExchangeId,
    creds: ExchangeCredentials,
    rawSymbol: string,
    side: 'BUY' | 'SELL',
    type: 'LIMIT' | 'MARKET',
    price: string | null,
    quantity: string,
    limits?: ExchangeTradeLimits | null,
  ): Promise<string> {
    const symbol = normalizePair(rawSymbol);
    const [base] = symbol.split('_');
    const { payload } = buildExchangeOrderPayload({
      exchange,
      symbol,
      side,
      type,
      price,
      quantityOrAmount: quantity,
      limits,
    });

    if (exchange === 'POLONIEX') {
      const bodyJson = JSON.stringify(payload);
      const path = '/orders';
      const ts = String(Date.now());
      const sig = await signPoloniexV3('POST', path, {}, bodyJson, ts, creds.apiSecret);
      try {
        const res = (await proxyFetch(
          `${BASE_URLS.POLONIEX}${path}`,
          'POST',
          { key: creds.apiKey, signTimestamp: ts, signature: sig, 'Content-Type': 'application/json' },
          bodyJson,
        )) as { id?: string };
        return res?.id || 'OK';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('24104')) {
          const [, quote] = symbol.split('_');
          const hint =
            type === 'MARKET' && side === 'BUY'
              ? `Untuk Market Buy di Poloniex, masukkan nominal dalam ${quote} (misal min. ${limits?.minAmount ?? 1} ${quote}, maks. ${limits?.amountScale ?? 2} desimal).`
              : `Pastikan jumlah ${base} memenuhi minimum (${limits?.minQuantity ?? 0}) & maks. ${limits?.quantityScale ?? 6} desimal, serta total ≥ ${limits?.minAmount ?? 1} ${quote}.`;
          throw new Error(`${msg} — ${hint}`);
        }
        throw err;
      }
    }

    if (exchange === 'GATE_IO') {
      const bodyJson = JSON.stringify(payload);
      const path = '/api/v4/spot/orders';
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = await signGateIoV4('POST', path, '', bodyJson, ts, creds.apiSecret);
      const res = (await proxyFetch(
        `${BASE_URLS.GATE_IO}${path}`,
        'POST',
        { KEY: creds.apiKey, Timestamp: ts, SIGN: sig, 'Content-Type': 'application/json' },
        bodyJson,
      )) as { id?: string };
      return res?.id || 'OK';
    }

    if (exchange === 'COINCHECK') {
      const url = `${BASE_URLS.COINCHECK}/api/exchange/orders`;
      const bodyJson = JSON.stringify(payload);
      const headers = await coincheckSignedHeaders(url, bodyJson, creds);
      const res = (await proxyFetch(url, 'POST', headers, bodyJson)) as {
        success?: boolean;
        error?: string;
        id?: string | number;
      };
      if (res?.success === false) {
        throw new Error(res.error || 'Gagal mengirim order Coincheck');
      }
      return res?.id !== undefined ? String(res.id) : 'OK';
    }

    if (exchange === 'YOBIT') {
      const data = await tapiPost('YOBIT', creds, { method: 'Trade', ...payload });
      if (Number(data.success) !== 1) {
        throw new Error(String(data.error || 'Gagal mengirim order YoBit'));
      }
      const ret = (data.return || {}) as { order_id?: string | number };
      return ret.order_id !== undefined ? String(ret.order_id) : 'OK';
    }

    if (exchange === 'ZAIF') {
      const data = await tapiPost('ZAIF', creds, { method: 'trade', ...payload });
      if (Number(data.success) !== 1) {
        throw new Error(String(data.error || 'Gagal mengirim order Zaif'));
      }
      const ret = (data.return || {}) as { order_id?: string | number };
      return ret.order_id !== undefined ? String(ret.order_id) : 'OK';
    }

    // BITBNS
    const endpoint = side === 'BUY' ? `/api/trade/v1/placeBuyOrder/${base}` : `/api/trade/v1/placeSellOrder/${base}`;
    const res = await bitbnsSignedPost(endpoint, creds, {
      quantity: Number(payload.quantity),
      rate: Number(payload.rate),
    });
    if (res.status === 0) {
      throw new Error(String(res.error || res.data || 'Gagal mengirim order Bitbns'));
    }
    return String(res.id ?? 'OK');
  },

  async cancelOrder(exchange: ExchangeId, creds: ExchangeCredentials, orderId: string, rawSymbol: string): Promise<boolean> {
    const symbol = normalizePair(rawSymbol);
    const [base] = symbol.split('_');
    const safeId = orderId.trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(safeId)) throw new Error('ID order tidak valid');

    if (exchange === 'POLONIEX') {
      const path = `/orders/${safeId}`;
      const ts = String(Date.now());
      const sig = await signPoloniexV3('DELETE', path, {}, null, ts, creds.apiSecret);
      await proxyFetch(`${BASE_URLS.POLONIEX}${path}`, 'DELETE', { key: creds.apiKey, signTimestamp: ts, signature: sig });
      return true;
    }

    if (exchange === 'GATE_IO') {
      const path = `/api/v4/spot/orders/${safeId}`;
      const qs = `currency_pair=${symbol}`;
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = await signGateIoV4('DELETE', path, qs, '', ts, creds.apiSecret);
      await proxyFetch(`${BASE_URLS.GATE_IO}${path}?${qs}`, 'DELETE', { KEY: creds.apiKey, Timestamp: ts, SIGN: sig });
      return true;
    }

    if (exchange === 'COINCHECK') {
      const url = `${BASE_URLS.COINCHECK}/api/exchange/orders/${safeId}`;
      const headers = await coincheckSignedHeaders(url, '', creds);
      const res = (await proxyFetch(url, 'DELETE', headers)) as { success?: boolean; error?: string };
      if (res?.success === false) {
        throw new Error(res.error || 'Gagal membatalkan order Coincheck');
      }
      return true;
    }

    if (exchange === 'YOBIT') {
      const data = await tapiPost('YOBIT', creds, { method: 'CancelOrder', order_id: safeId });
      if (Number(data.success) !== 1) {
        throw new Error(String(data.error || 'Gagal membatalkan order YoBit'));
      }
      return true;
    }

    if (exchange === 'ZAIF') {
      const data = await tapiPost('ZAIF', creds, { method: 'cancel_order', order_id: safeId });
      if (Number(data.success) !== 1) {
        throw new Error(String(data.error || 'Gagal membatalkan order Zaif'));
      }
      return true;
    }

    // BITBNS
    const res = await bitbnsSignedPost(`/api/trade/v1/cancelOrder/${base}`, creds, { entry_id: safeId });
    if (res.status === 0) {
      throw new Error(String(res.error || res.data || 'Gagal membatalkan order Bitbns'));
    }
    return true;
  },
};
