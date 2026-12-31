import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw,
  Key,
  Globe,
  AlertTriangle,
  Trash2,
  BarChart2,
  Layers,
  TrendingUp,
  Clock,
  Activity,
} from 'lucide-react';
import type {
  ExchangeBalance,
  ExchangeId,
  ExchangeOrder,
  ExchangeOrderBook,
  ExchangeTicker,
  VaultPreferences,
} from '../core/types.ts';
import {
  EXCHANGE_META,
  EXCHANGE_ORDER,
  ExchangeTradingClient,
  computeOrderBookMetrics,
  formatMarketNumber,
  formatMarketPrice,
  formatMarketQty,
  formatSpreadPercent,
  normalizeOrderDecimal,
  type CandleInterval,
  type ExchangeCandle,
  type ExchangeTrade,
  type ExchangeTradeLimits,
} from '../core/network/exchangeTradingClient.ts';
import { KeystoreVault } from '../core/security/keystoreVault.ts';
import { useVault } from '../core/store/vaultStore.tsx';
import { getLocalizedStrings } from '../core/i18n/localizedStrings.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';

type ChartMode = 'DEPTH' | 'CANDLE' | 'LINE';

const INTERVAL_OPTIONS: Array<{ id: CandleInterval; label: string }> = [
  { id: '15m', label: '15m' },
  { id: '1h', label: '1j' },
  { id: '4h', label: '4j' },
  { id: '1d', label: '1h' },
];

function getCredFields(exchange: ExchangeId): {
  keyField: keyof VaultPreferences;
  secretField: keyof VaultPreferences;
} {
  switch (exchange) {
    case 'POLONIEX':
      return { keyField: 'poloniexApiKeyEnc', secretField: 'poloniexApiSecretEnc' };
    case 'GATE_IO':
      return { keyField: 'gateIoApiKeyEnc', secretField: 'gateIoApiSecretEnc' };
    case 'COINCHECK':
      return { keyField: 'coincheckApiKeyEnc', secretField: 'coincheckApiSecretEnc' };
    case 'YOBIT':
      return { keyField: 'yobitApiKeyEnc', secretField: 'yobitApiSecretEnc' };
    case 'BITBNS':
      return { keyField: 'bitbnsApiKeyEnc', secretField: 'bitbnsApiSecretEnc' };
    case 'ZAIF':
      return { keyField: 'zaifApiKeyEnc', secretField: 'zaifApiSecretEnc' };
  }
}

function formatTradeTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--:--:--';
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatCandleAxisTime(ms: number, interval: CandleInterval): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  if (interval === '1d') {
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function sanitizeCredInput(raw: string): string {
  return raw.replace(/[\r\n\t\s]+/g, '').trim();
}

interface DepthPoint {
  price: number;
  cumQty: number;
  cumQuote: number;
  side: 'BID' | 'ASK';
}

const DepthChartSvg: React.FC<{
  orderBook: ExchangeOrderBook;
  priceScale?: number;
  base: string;
  quote: string;
}> = ({ orderBook, priceScale, base, quote }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const computed = useMemo(() => {
    const metrics = computeOrderBookMetrics(orderBook, 20);
    if (metrics.bidsDescending.length === 0 && metrics.asksAscending.length === 0) return null;

    const bidPoints: DepthPoint[] = [...metrics.bidsDescending]
      .map((b) => ({ price: b.price, cumQty: b.cum, cumQuote: b.total, side: 'BID' as const }))
      .reverse(); // ascending price from left to center

    const askPoints: DepthPoint[] = metrics.asksAscending.map((a) => ({
      price: a.price,
      cumQty: a.cum,
      cumQuote: a.total,
      side: 'ASK' as const,
    }));

    const allPoints = [...bidPoints, ...askPoints];
    const minPrice = allPoints[0].price;
    const maxPrice = allPoints[allPoints.length - 1].price;

    return {
      bidPoints,
      askPoints,
      allPoints,
      minPrice,
      maxPrice,
      midPrice: metrics.midPrice,
      spread: metrics.spread,
      spreadPct: metrics.spreadPct,
      maxCum: metrics.maxCum,
      totalBidQty: metrics.totalBidQty,
      totalAskQty: metrics.totalAskQty,
    };
  }, [orderBook]);

  if (!computed) {
    return (
      <div className="h-[240px] flex flex-col items-center justify-center text-xs text-vault-text-tertiary gap-1">
        <Layers className="w-5 h-5 opacity-60" />
        <span>Data kedalaman order book belum tersedia untuk pasangan ini.</span>
      </div>
    );
  }

  const W = 680;
  const H = 240;
  const padL = 12;
  const padR = 58;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const priceRange = Math.max(computed.maxPrice - computed.minPrice, computed.midPrice * 0.0005, 1e-9);

  const toX = (price: number) => padL + ((price - computed.minPrice) / priceRange) * plotW;
  const toY = (cum: number) => padT + plotH - (cum / computed.maxCum) * plotH;

  // Build step-area SVG paths matching real exchange depth charts
  const buildStepPath = (pts: DepthPoint[], side: 'BID' | 'ASK') => {
    if (pts.length === 0) return { line: '', area: '' };
    const baselineY = padT + plotH;
    let line = '';
    if (side === 'BID') {
      pts.forEach((p, idx) => {
        const x = toX(p.price);
        const y = toY(p.cumQty);
        if (idx === 0) line += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
        else {
          const prevY = toY(pts[idx - 1].cumQty);
          line += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
        }
      });
      const firstX = toX(pts[0].price);
      const lastX = toX(pts[pts.length - 1].price);
      const area = `${line} L ${lastX.toFixed(1)} ${baselineY.toFixed(1)} L ${firstX.toFixed(1)} ${baselineY.toFixed(1)} Z`;
      return { line, area };
    }
    pts.forEach((p, idx) => {
      const x = toX(p.price);
      const y = toY(p.cumQty);
      if (idx === 0) line += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      else {
        const prevY = toY(pts[idx - 1].cumQty);
        line += ` L ${x.toFixed(1)} ${prevY.toFixed(1)} L ${x.toFixed(1)} ${y.toFixed(1)}`;
      }
    });
    const firstX = toX(pts[0].price);
    const lastX = toX(pts[pts.length - 1].price);
    const area = `${line} L ${lastX.toFixed(1)} ${baselineY.toFixed(1)} L ${firstX.toFixed(1)} ${baselineY.toFixed(1)} Z`;
    return { line, area };
  };

  const bidPath = buildStepPath(computed.bidPoints, 'BID');
  const askPath = buildStepPath(computed.askPoints, 'ASK');
  const midX = toX(computed.midPrice);
  const hovered = hoverIdx !== null ? computed.allPoints[hoverIdx] : null;
  const bidRatio =
    computed.totalBidQty + computed.totalAskQty > 0
      ? (computed.totalBidQty / (computed.totalBidQty + computed.totalAskQty)) * 100
      : 50;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex items-center gap-3">
          <span className="text-nem-teal">
            Bid Total: {formatMarketQty(computed.totalBidQty)} {base}
          </span>
          <span className="text-vault-error">
            Ask Total: {formatMarketQty(computed.totalAskQty)} {base}
          </span>
        </div>
        <span className="text-vault-text-secondary">
          Spread: {formatMarketPrice(computed.spread, priceScale)} {quote} ({formatSpreadPercent(computed.spreadPct)})
        </span>
      </div>

      {/* Buy/Sell Depth Ratio Bar */}
      <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-vault-surface">
        <div className="bg-nem-teal h-full transition-all" style={{ width: `${bidRatio.toFixed(1)}%` }} />
        <div className="bg-vault-error h-full flex-1" />
      </div>

      <div className="relative select-none">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-[220px] sm:h-[250px] block"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * W;
            const targetPrice = computed.minPrice + ((relX - padL) / plotW) * priceRange;
            let bestI = 0;
            let bestDist = Infinity;
            computed.allPoints.forEach((pt, idx) => {
              const dist = Math.abs(pt.price - targetPrice);
              if (dist < bestDist) {
                bestDist = dist;
                bestI = idx;
              }
            });
            setHoverIdx(bestI);
          }}
        >
          <defs>
            <linearGradient id="depthBidFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.03" />
            </linearGradient>
            <linearGradient id="depthAskFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid */}
          {[0.25, 0.5, 0.75, 1].map((frac) => {
            const y = padT + plotH - frac * plotH;
            return (
              <g key={frac}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="rgba(148,163,184,0.14)" strokeDasharray="3 3" />
                <text x={W - padR + 6} y={y + 3} fontSize="10" fill="rgba(148,163,184,0.75)" fontFamily="monospace">
                  {formatMarketQty(computed.maxCum * frac)}
                </text>
              </g>
            );
          })}

          {/* Mid-price Vertical Line */}
          <line
            x1={midX}
            x2={midX}
            y1={padT}
            y2={padT + plotH}
            stroke="rgba(56,189,248,0.45)"
            strokeDasharray="4 3"
          />

          {/* Bid & Ask Areas */}
          {bidPath.area && <path d={bidPath.area} fill="url(#depthBidFill)" />}
          {bidPath.line && <path d={bidPath.line} fill="none" stroke="#14b8a6" strokeWidth="2" />}
          {askPath.area && <path d={askPath.area} fill="url(#depthAskFill)" />}
          {askPath.line && <path d={askPath.line} fill="none" stroke="#ef4444" strokeWidth="2" />}

          {/* X Axis Labels */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const val = computed.minPrice + frac * priceRange;
            const x = padL + frac * plotW;
            return (
              <text
                key={frac}
                x={x}
                y={H - 8}
                fontSize="10"
                textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                fill="rgba(148,163,184,0.75)"
                fontFamily="monospace"
              >
                {formatMarketPrice(val, priceScale)}
              </text>
            );
          })}

          {/* Hover Marker */}
          {hovered && (
            <g>
              <line
                x1={toX(hovered.price)}
                x2={toX(hovered.price)}
                y1={padT}
                y2={padT + plotH}
                stroke={hovered.side === 'BID' ? '#14b8a6' : '#ef4444'}
                strokeWidth="1"
                strokeDasharray="2 2"
              />
              <circle
                cx={toX(hovered.price)}
                cy={toY(hovered.cumQty)}
                r="4"
                fill={hovered.side === 'BID' ? '#14b8a6' : '#ef4444'}
                stroke="#0b0f14"
                strokeWidth="1.5"
              />
            </g>
          )}
        </svg>

        {hovered && (
          <div className="absolute top-2 left-3 px-2.5 py-1.5 rounded-lg bg-vault-bg/95 border border-vault-border text-[11px] font-mono shadow-lg pointer-events-none space-y-0.5">
            <div className={hovered.side === 'BID' ? 'text-nem-teal font-bold' : 'text-vault-error font-bold'}>
              {hovered.side === 'BID' ? 'Order Beli (Bid)' : 'Order Jual (Ask)'}
            </div>
            <div className="text-vault-text">
              Harga: {formatMarketPrice(hovered.price, priceScale)} {quote}
            </div>
            <div className="text-vault-text-secondary">
              Akumulasi: {formatMarketQty(hovered.cumQty)} {base}
            </div>
            <div className="text-vault-text-tertiary">
              Nilai: {formatMarketNumber(hovered.cumQuote, 2, 1)} {quote}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const CandleOrLineChartSvg: React.FC<{
  candles: ExchangeCandle[];
  mode: 'CANDLE' | 'LINE';
  interval: CandleInterval;
  priceScale?: number;
  base: string;
  quote: string;
  onSwitchDepth: () => void;
}> = ({ candles, mode, interval, priceScale, base, quote, onSwitchDepth }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (candles.length === 0) {
    return (
      <div className="h-[240px] flex flex-col items-center justify-center text-xs text-vault-text-tertiary gap-2 text-center px-4">
        <BarChart2 className="w-6 h-6 opacity-60" />
        <p>Riwayat candlestick belum tersedia dari API publik bursa ini.</p>
        <button
          type="button"
          onClick={onSwitchDepth}
          className="px-3 py-1.5 rounded-lg bg-nem-teal-dark border border-nem-teal/40 text-nem-teal text-xs font-semibold cursor-pointer"
        >
          Lihat Grafik Kedalaman
        </button>
      </div>
    );
  }

  const W = 680;
  const H = 250;
  const padL = 8;
  const padR = 74;
  const padT = 18;
  const volH = 42;
  const padB = 24;
  const plotW = W - padL - padR;
  const priceH = H - padT - padB - volH - 6;

  const minLow = Math.min(...candles.map((c) => c.low));
  const maxHigh = Math.max(...candles.map((c) => c.high));
  const span = Math.max(maxHigh - minLow, maxHigh * 0.002, 1e-9);
  const lo = Math.max(0, minLow - span * 0.08);
  const hi = maxHigh + span * 0.08;
  const ySpan = Math.max(hi - lo, 1e-9);
  const maxVol = Math.max(...candles.map((c) => c.volume), 1e-9);

  const stepX = plotW / Math.max(candles.length, 1);
  const bodyW = Math.max(3, Math.min(11, stepX * 0.62));
  const toX = (i: number) => padL + i * stepX + stepX / 2;
  const toY = (p: number) => padT + priceH - ((p - lo) / ySpan) * priceH;
  const volTop = padT + priceH + 6;
  const toVolH = (v: number) => (v / maxVol) * volH;

  const lastCandle = candles[candles.length - 1];
  const firstCandle = candles[0];
  const trendUp = lastCandle.close >= firstCandle.open;
  const linePath = candles.map((c, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(c.close).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${toX(candles.length - 1).toFixed(1)} ${(padT + priceH).toFixed(1)} L ${toX(0).toFixed(1)} ${(padT + priceH).toFixed(1)} Z`;
  const hovered = hoverIdx !== null ? candles[hoverIdx] : null;
  const lastY = toY(lastCandle.close);

  return (
    <div className="relative select-none">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-[230px] sm:h-[260px] block"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * W;
          const idx = Math.max(0, Math.min(candles.length - 1, Math.floor((relX - padL) / stepX)));
          setHoverIdx(idx);
        }}
      >
        <defs>
          <linearGradient id="priceLineFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={trendUp ? '#14b8a6' : '#ef4444'} stopOpacity="0.32" />
            <stop offset="100%" stopColor={trendUp ? '#14b8a6' : '#ef4444'} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Price Grid Lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const p = lo + frac * ySpan;
          const y = toY(p);
          return (
            <g key={frac}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="rgba(148,163,184,0.13)" strokeDasharray="3 3" />
              <text x={W - padR + 5} y={y + 3} fontSize="10" fill="rgba(148,163,184,0.75)" fontFamily="monospace">
                {formatMarketPrice(p, priceScale)}
              </text>
            </g>
          );
        })}

        {/* Candles or Line */}
        {mode === 'CANDLE' ? (
          candles.map((c, i) => {
            const x = toX(i);
            const up = c.close >= c.open;
            const color = up ? '#14b8a6' : '#ef4444';
            const yHigh = toY(c.high);
            const yLow = toY(c.low);
            const yOpen = toY(c.open);
            const yClose = toY(c.close);
            const top = Math.min(yOpen, yClose);
            const height = Math.max(1.5, Math.abs(yClose - yOpen));
            return (
              <g key={`${c.timeMs}-${i}`}>
                <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.2" />
                <rect x={x - bodyW / 2} y={top} width={bodyW} height={height} fill={color} rx="0.8" />
              </g>
            );
          })
        ) : (
          <g>
            <path d={areaPath} fill="url(#priceLineFill)" />
            <path d={linePath} fill="none" stroke={trendUp ? '#14b8a6' : '#ef4444'} strokeWidth="2" />
          </g>
        )}

        {/* Volume Histogram */}
        {candles.map((c, i) => {
          const x = toX(i);
          const up = c.close >= c.open;
          const vh = Math.max(1, toVolH(c.volume));
          return (
            <rect
              key={`v-${c.timeMs}-${i}`}
              x={x - bodyW / 2}
              y={volTop + volH - vh}
              width={bodyW}
              height={vh}
              fill={up ? 'rgba(20,184,166,0.35)' : 'rgba(239,68,68,0.35)'}
              rx="0.5"
            />
          );
        })}

        {/* Last Price Dashed Line & Tag */}
        <line
          x1={padL}
          x2={W - padR}
          y1={lastY}
          y2={lastY}
          stroke={trendUp ? '#14b8a6' : '#ef4444'}
          strokeDasharray="4 3"
          strokeOpacity="0.7"
        />
        <rect
          x={W - padR + 1}
          y={lastY - 8}
          width={padR - 4}
          height={16}
          rx="3"
          fill={trendUp ? '#14b8a6' : '#ef4444'}
        />
        <text
          x={W - padR + 5}
          y={lastY + 3.5}
          fontSize="9.5"
          fontWeight="bold"
          fill="#0b0f14"
          fontFamily="monospace"
        >
          {formatMarketPrice(lastCandle.close, priceScale)}
        </text>

        {/* Time Axis Labels */}
        {[0, 0.33, 0.66, 1].map((frac) => {
          const idx = Math.min(candles.length - 1, Math.round(frac * (candles.length - 1)));
          const x = toX(idx);
          return (
            <text
              key={frac}
              x={x}
              y={H - 6}
              fontSize="10"
              textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
              fill="rgba(148,163,184,0.75)"
              fontFamily="monospace"
            >
              {formatCandleAxisTime(candles[idx].timeMs, interval)}
            </text>
          );
        })}

        {/* Hover Crosshair */}
        {hoverIdx !== null && hovered && (
          <line
            x1={toX(hoverIdx)}
            x2={toX(hoverIdx)}
            y1={padT}
            y2={volTop + volH}
            stroke="rgba(56,189,248,0.55)"
            strokeDasharray="2 2"
          />
        )}
      </svg>

      {hovered && (
        <div className="absolute top-2 left-3 px-2.5 py-1.5 rounded-lg bg-vault-bg/95 border border-vault-border text-[11px] font-mono shadow-lg pointer-events-none flex flex-wrap gap-x-3 gap-y-0.5">
          <span className="text-vault-text-tertiary">{formatCandleAxisTime(hovered.timeMs, interval)}</span>
          <span className="text-vault-text">O: {formatMarketPrice(hovered.open, priceScale)}</span>
          <span className="text-nem-teal">H: {formatMarketPrice(hovered.high, priceScale)}</span>
          <span className="text-vault-error">L: {formatMarketPrice(hovered.low, priceScale)}</span>
          <span className="text-vault-text font-bold">C: {formatMarketPrice(hovered.close, priceScale)}</span>
          <span className="text-nem-cyan">
            Vol: {formatMarketQty(hovered.volume)} {base} ({quote})
          </span>
        </div>
      )}
    </div>
  );
};

export const TradingScreen: React.FC = () => {
  const v = useVault();
  const s = getLocalizedStrings(v.preferences.languageCode);

  const [exchange, setExchange] = useState<ExchangeId>('POLONIEX');
  const [symbol, setSymbol] = useState(EXCHANGE_META.POLONIEX.defaultPair);
  const [ticker, setTicker] = useState<ExchangeTicker | null>(null);
  const [orderBook, setOrderBook] = useState<ExchangeOrderBook | null>(null);
  const [trades, setTrades] = useState<ExchangeTrade[]>([]);
  const [candles, setCandles] = useState<ExchangeCandle[]>([]);
  const [chartMode, setChartMode] = useState<ChartMode>('DEPTH');
  const [interval, setIntervalState] = useState<CandleInterval>('1h');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number>(0);

  const [tradeLimits, setTradeLimits] = useState<ExchangeTradeLimits | null>(null);
  const [balances, setBalances] = useState<ExchangeBalance[]>([]);
  const [openOrders, setOpenOrders] = useState<ExchangeOrder[]>([]);
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [loadingAccount, setLoadingAccount] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [publicIpv4, setPublicIpv4] = useState<string | null>(null);
  const [publicIpv6, setPublicIpv6] = useState<string | null>(null);
  const [loadingIp, setLoadingIp] = useState(false);

  const [showApiModal, setShowApiModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiSecretInput, setApiSecretInput] = useState('');

  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'LIMIT' | 'MARKET'>('LIMIT');
  const [priceInput, setPriceInput] = useState('');
  const [qtyInput, setQtyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const marketReqIdRef = useRef(0);
  const rateLimitCooldownUntilRef = useRef(0);

  const meta = EXCHANGE_META[exchange];
  const { keyField, secretField } = getCredFields(exchange);
  const isConnected = Boolean(v.preferences[keyField] && v.preferences[secretField]);
  const [baseAsset, quoteAsset] = symbol.split('_');

  const handleSelectExchange = (ex: ExchangeId) => {
    setExchange(ex);
    setSymbol(EXCHANGE_META[ex].defaultPair);
    if (!EXCHANGE_META[ex].supportsMarketWithoutPrice) {
      setOrderType('LIMIT');
    }
    setTicker(null);
    setOrderBook(null);
    setTrades([]);
    setCandles([]);
    setTradeLimits(null);
    setBalances([]);
    setOpenOrders([]);
    setErrorMsg(null);
  };

  const refreshPublicIp = useCallback(async () => {
    setLoadingIp(true);
    try {
      const ip = await ExchangeTradingClient.fetchPublicIp();
      setPublicIpv4(ip.ipv4);
      setPublicIpv6(ip.ipv6);
    } catch {
      // ignore
    } finally {
      setLoadingIp(false);
    }
  }, []);

  const loadDecryptedCreds = useCallback(async () => {
    const kEnc = String(v.preferences[keyField] || '');
    const sEnc = String(v.preferences[secretField] || '');
    if (!kEnc || !sEnc) return null;
    try {
      return {
        apiKey: sanitizeCredInput(await KeystoreVault.decrypt(kEnc)),
        apiSecret: sanitizeCredInput(await KeystoreVault.decrypt(sEnc)),
      };
    } catch {
      return null;
    }
  }, [keyField, secretField, v.preferences]);

  const refreshMarket = useCallback(
    async (silent = false) => {
      const reqId = ++marketReqIdRef.current;
      if (!silent) {
        setLoadingMarket(true);
        setErrorMsg(null);
      }
      try {
        const creds = await loadDecryptedCreds();
        const [tickerRes, obRes, limRes, tradesRes] = await Promise.allSettled([
          ExchangeTradingClient.fetchTicker(exchange, symbol, creds),
          ExchangeTradingClient.fetchOrderBook(exchange, symbol, creds),
          ExchangeTradingClient.fetchTradeLimits(exchange, symbol),
          ExchangeTradingClient.fetchRecentTrades(exchange, symbol),
        ]);

        if (reqId !== marketReqIdRef.current) return;

        const nextTrades = tradesRes.status === 'fulfilled' ? tradesRes.value : [];
        if (tradesRes.status === 'fulfilled') setTrades(nextTrades);
        if (tickerRes.status === 'fulfilled') setTicker(tickerRes.value);
        if (obRes.status === 'fulfilled') setOrderBook(obRes.value);
        if (limRes.status === 'fulfilled') setTradeLimits(limRes.value);

        const candleData = await ExchangeTradingClient.fetchCandles(exchange, symbol, interval, nextTrades);
        if (reqId !== marketReqIdRef.current) return;
        setCandles(candleData);

        const rejectedReasons = [tickerRes, obRes, tradesRes]
          .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
          .map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason)));
        const hit429 = rejectedReasons.some((m) => m.includes('429'));
        if (hit429) {
          rateLimitCooldownUntilRef.current = Date.now() + 15_000;
        }

        if (tickerRes.status === 'rejected' && obRes.status === 'rejected') {
          const msg =
            tickerRes.reason instanceof Error ? tickerRes.reason.message : 'Gagal memuat data pasar';
          setErrorMsg(msg);
        } else if (hit429) {
          setErrorMsg(rejectedReasons.find((m) => m.includes('429')) || 'Batas permintaan bursa tercapai. Auto-refresh dijeda 15 detik.');
        } else if (tickerRes.status === 'rejected' && !silent) {
          setErrorMsg(tickerRes.reason instanceof Error ? tickerRes.reason.message : 'Ticker belum tersedia');
        } else if (obRes.status === 'rejected' && !silent) {
          setErrorMsg(obRes.reason instanceof Error ? obRes.reason.message : 'Order book belum tersedia');
        } else {
          setErrorMsg(null);
        }
        setLastUpdatedMs(Date.now());
      } catch (err) {
        if (reqId !== marketReqIdRef.current) return;
        const msg = err instanceof Error ? err.message : 'Gagal memuat data pasar';
        if (msg.includes('429')) {
          rateLimitCooldownUntilRef.current = Date.now() + 15_000;
        }
        if (!silent || msg.includes('429')) setErrorMsg(msg);
      } finally {
        if (reqId === marketReqIdRef.current && !silent) setLoadingMarket(false);
      }
    },
    [exchange, interval, loadDecryptedCreds, symbol],
  );

  const refreshAccount = useCallback(async () => {
    const creds = await loadDecryptedCreds();
    if (!creds) return;
    setLoadingAccount(true);
    setErrorMsg(null);
    try {
      const bals = await ExchangeTradingClient.fetchBalances(exchange, creds);
      setBalances(bals);
      const ords = await ExchangeTradingClient.fetchOpenOrders(exchange, creds, symbol);
      setOpenOrders(ords);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat saldo exchange';
      setErrorMsg(msg);
      if (ExchangeTradingClient.isIpWhitelistError(msg)) void refreshPublicIp();
    } finally {
      setLoadingAccount(false);
    }
  }, [exchange, loadDecryptedCreds, refreshPublicIp, symbol]);

  useEffect(() => {
    void refreshMarket(false);
    void refreshPublicIp();
  }, [refreshMarket, refreshPublicIp]);

  // Real-time periodic auto-refresh every 10s (respects 429 cooldown backoff)
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && Date.now() >= rateLimitCooldownUntilRef.current) {
        void refreshMarket(true);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, refreshMarket]);

  const saveApiKeys = async () => {
    const cleanKey = sanitizeCredInput(apiKeyInput);
    const cleanSecret = sanitizeCredInput(apiSecretInput);
    if (cleanKey.length < 6 || cleanSecret.length < 10) {
      v.emitToast('API Key atau Secret terlalu pendek.');
      return;
    }
    const encK = await KeystoreVault.encrypt(cleanKey);
    const encS = await KeystoreVault.encrypt(cleanSecret);
    v.updatePrefs({ [keyField]: encK, [secretField]: encS } as Partial<VaultPreferences>);
    setApiKeyInput('');
    setApiSecretInput('');
    setShowApiModal(false);
    v.emitToast(`API ${meta.label} disimpan terenkripsi AES-256-GCM`);
  };

  const clearApiKeys = () => {
    v.updatePrefs({ [keyField]: '', [secretField]: '' } as Partial<VaultPreferences>);
    setBalances([]);
    setOpenOrders([]);
    v.emitToast(`Kredensial API ${meta.label} dihapus.`);
  };

  const handleSubmitOrder = async () => {
    const creds = await loadDecryptedCreds();
    if (!creds) {
      setShowApiModal(true);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const effectivePrice =
        orderType === 'LIMIT' || !meta.supportsMarketWithoutPrice ? priceInput : null;
      const id = await ExchangeTradingClient.placeOrder(
        exchange,
        creds,
        symbol,
        orderSide,
        orderType,
        effectivePrice,
        qtyInput,
        tradeLimits,
      );
      v.emitToast(`Order ${orderSide} ${meta.label} berhasil (ID: ${id})`);
      setQtyInput('');
      await refreshAccount();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim order';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const orderBookView = useMemo(() => {
    if (!orderBook) return null;
    const metrics = computeOrderBookMetrics(orderBook, 20, Number(ticker?.lastPrice || 0));
    const displayAsks = metrics.asksAscending.slice(0, 12);
    const displayBids = metrics.bidsDescending.slice(0, 12);
    if (displayAsks.length === 0 && displayBids.length === 0) return null;

    const maxDisplayCum = Math.max(
      displayAsks[displayAsks.length - 1]?.cum ?? 0,
      displayBids[displayBids.length - 1]?.cum ?? 0,
      1e-9,
    );

    const lastNum = Number(ticker?.lastPrice || 0);
    const referencePrice = lastNum > 0 ? lastNum : metrics.midPrice;

    return {
      asks: [...displayAsks].reverse().map((a) => ({ price: a.price, qty: a.quantity, cum: a.cum, total: a.total })),
      bids: displayBids.map((b) => ({ price: b.price, qty: b.quantity, cum: b.cum, total: b.total })),
      maxCum: maxDisplayCum,
      bestAsk: metrics.bestAsk,
      bestBid: metrics.bestBid,
      mid: metrics.midPrice,
      referencePrice,
      spread: metrics.spread,
      spreadPct: metrics.spreadPct,
      isCrossed: metrics.isCrossed,
    };
  }, [orderBook, ticker?.lastPrice]);

  const applyQuickPercent = (pct: number) => {
    const quoteBal = Number(balances.find((b) => b.currency.toUpperCase() === quoteAsset)?.available || 0);
    const baseBal = Number(balances.find((b) => b.currency.toUpperCase() === baseAsset)?.available || 0);
    const refPrice = Number(normalizeOrderDecimal(priceInput, tradeLimits?.priceScale ?? 6) || ticker?.lastPrice || 0);
    const isQuoteMarketBuy = meta.marketBuyUsesQuote && orderType === 'MARKET' && orderSide === 'BUY';

    if (orderSide === 'BUY') {
      if (quoteBal <= 0) {
        v.emitToast(`Saldo ${quoteAsset} tidak tersedia. Muat saldo akun terlebih dahulu.`);
        return;
      }
      if (isQuoteMarketBuy) {
        const amt = quoteBal * pct;
        setQtyInput(formatMarketNumber(amt, tradeLimits?.amountScale ?? 2, 0));
      } else if (refPrice > 0) {
        const qty = (quoteBal * pct) / refPrice;
        setQtyInput(formatMarketNumber(qty, tradeLimits?.quantityScale ?? 4, 0));
      } else {
        v.emitToast('Isi harga limit terlebih dahulu untuk menghitung jumlah beli.');
      }
    } else {
      if (baseBal <= 0) {
        v.emitToast(`Saldo ${baseAsset} tidak tersedia. Muat saldo akun terlebih dahulu.`);
        return;
      }
      const qty = baseBal * pct;
      setQtyInput(formatMarketNumber(qty, tradeLimits?.quantityScale ?? 4, 0));
    }
  };

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      <SectionHeader
        title={s.spotTradingTitle}
        subtitle="Terminal Pasar Real-Time · Format Desimal 1 000,1"
        trailing={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`px-2.5 py-2 rounded-xl border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                autoRefresh
                  ? 'bg-nem-teal-dark border-nem-teal/40 text-nem-teal'
                  : 'bg-vault-card border-vault-border text-vault-text-secondary'
              }`}
              title="Auto-refresh data pasar tiap 10 detik"
            >
              <Activity className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{autoRefresh ? 'Live 10d' : 'Manual'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowApiModal(true)}
              className={`p-2 rounded-xl border cursor-pointer ${
                isConnected
                  ? 'bg-nem-teal-dark border-nem-teal/40 text-nem-teal'
                  : 'bg-nem-gold-dark border-nem-gold/40 text-nem-gold'
              }`}
              aria-label={`Atur API Key ${meta.label}`}
            >
              <Key className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                void refreshMarket(false);
                if (isConnected) void refreshAccount();
              }}
              className="p-2 rounded-xl bg-vault-card border border-vault-border text-nem-cyan hover:bg-vault-elevated cursor-pointer"
              aria-label="Muat ulang"
            >
              <RefreshCw className={`w-4 h-4 ${loadingMarket ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />

      {/* Exchange Selector (6 Exchanges) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-vault-card border border-vault-border rounded-xl">
        {EXCHANGE_ORDER.map((ex) => {
          const exCreds = getCredFields(ex);
          const connected = Boolean(v.preferences[exCreds.keyField] && v.preferences[exCreds.secretField]);
          return (
            <button
              key={ex}
              type="button"
              onClick={() => handleSelectExchange(ex)}
              className={`px-2 py-2 rounded-lg text-xs font-semibold cursor-pointer flex items-center justify-center gap-1 transition-colors ${
                exchange === ex
                  ? 'bg-nem-teal text-slate-950'
                  : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated'
              }`}
            >
              <span className="truncate">{EXCHANGE_META[ex].label}</span>
              {connected && (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    exchange === ex ? 'bg-slate-950' : 'bg-nem-teal'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Quick Pairs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {meta.quickPairs.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setSymbol(p)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-medium border cursor-pointer ${
                symbol === p
                  ? 'bg-nem-cyan-dark text-nem-cyan border-nem-cyan/50'
                  : 'bg-vault-card text-vault-text-secondary border-vault-border hover:text-vault-text'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono text-vault-text-tertiary">
          <span>{meta.subtitle}</span>
          {lastUpdatedMs > 0 && (
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {formatTradeTime(lastUpdatedMs)}
            </span>
          )}
        </div>
      </div>

      {/* Live Market Ticker Header */}
      {ticker && (
        <VaultCard className="grid grid-cols-2 sm:grid-cols-6 gap-3 items-center">
          <div className="col-span-2 sm:col-span-1">
            <div className="text-[11px] text-vault-text-tertiary">Harga Terakhir ({quoteAsset})</div>
            <div
              className={`text-lg font-mono font-bold tabular-nums ${
                Number(ticker.changePercent24h) >= 0 ? 'text-nem-teal' : 'text-vault-error'
              }`}
            >
              {formatMarketPrice(ticker.lastPrice, tradeLimits?.priceScale)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Perubahan 24j</div>
            <div
              className={`text-sm font-mono font-bold tabular-nums ${
                Number(ticker.changePercent24h) >= 0 ? 'text-nem-teal' : 'text-vault-error'
              }`}
            >
              {Number(ticker.changePercent24h) >= 0 ? '+' : ''}
              {formatMarketNumber(ticker.changePercent24h, 2, 2)}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Bid / Ask Terbaik</div>
            <div className="text-[11px] font-mono tabular-nums text-vault-text truncate">
              <span className="text-nem-teal">
                {formatMarketPrice(orderBookView?.bestBid || ticker.bestBid || 0, tradeLimits?.priceScale)}
              </span>
              <span className="text-vault-text-tertiary"> / </span>
              <span className="text-vault-error">
                {formatMarketPrice(orderBookView?.bestAsk || ticker.bestAsk || 0, tradeLimits?.priceScale)}
              </span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Tertinggi 24j</div>
            <div className="text-xs font-mono tabular-nums text-vault-text">
              {formatMarketPrice(ticker.high24h, tradeLimits?.priceScale)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Terendah 24j</div>
            <div className="text-xs font-mono tabular-nums text-vault-text">
              {formatMarketPrice(ticker.low24h, tradeLimits?.priceScale)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Volume 24j</div>
            <div className="text-xs font-mono tabular-nums text-vault-text truncate">
              {formatMarketNumber(ticker.quoteVolume24h, 1, 0)} {quoteAsset}
            </div>
          </div>
        </VaultCard>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
          {exchange === 'BITBNS' && (
            <button
              type="button"
              onClick={() => setShowApiModal(true)}
              className="px-2.5 py-1 rounded-lg bg-vault-bg border border-vault-error/40 text-[11px] font-semibold text-vault-text cursor-pointer shrink-0"
            >
              Periksa API Bitbns
            </button>
          )}
        </div>
      )}

      {/* Main Market Terminal Grid: Charts + Trades (Left) & Order Book (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <div className="lg:col-span-8 space-y-3.5">
          {/* Interactive Chart Card */}
          <VaultCard className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 bg-vault-elevated rounded-xl">
                <button
                  type="button"
                  onClick={() => setChartMode('DEPTH')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    chartMode === 'DEPTH'
                      ? 'bg-nem-teal text-slate-950'
                      : 'text-vault-text-secondary hover:text-vault-text'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  Kedalaman
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('CANDLE')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    chartMode === 'CANDLE'
                      ? 'bg-nem-teal text-slate-950'
                      : 'text-vault-text-secondary hover:text-vault-text'
                  }`}
                >
                  <BarChart2 className="w-3.5 h-3.5" />
                  Candlestick
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('LINE')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                    chartMode === 'LINE'
                      ? 'bg-nem-teal text-slate-950'
                      : 'text-vault-text-secondary hover:text-vault-text'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  Garis
                </button>
              </div>

              {chartMode !== 'DEPTH' && (
                <div className="flex items-center gap-1">
                  {INTERVAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setIntervalState(opt.id)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer ${
                        interval === opt.id
                          ? 'bg-nem-cyan-dark text-nem-cyan border-nem-cyan/40'
                          : 'bg-vault-surface text-vault-text-secondary border-vault-border hover:text-vault-text'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {chartMode === 'DEPTH' ? (
              orderBook ? (
                <DepthChartSvg
                  orderBook={orderBook}
                  priceScale={tradeLimits?.priceScale}
                  base={baseAsset}
                  quote={quoteAsset}
                />
              ) : (
                <div className="h-[240px] flex items-center justify-center text-xs text-vault-text-tertiary">
                  {loadingMarket ? 'Memuat grafik kedalaman…' : 'Belum ada data order book.'}
                </div>
              )
            ) : (
              <CandleOrLineChartSvg
                candles={candles}
                mode={chartMode}
                interval={interval}
                priceScale={tradeLimits?.priceScale}
                base={baseAsset}
                quote={quoteAsset}
                onSwitchDepth={() => setChartMode('DEPTH')}
              />
            )}
          </VaultCard>

          {/* Recent Trades Feed */}
          <VaultCard className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-vault-text">Transaksi Pasar Terbaru ({symbol})</span>
              <span className="text-[10px] font-mono text-vault-text-tertiary">{trades.length} transaksi</span>
            </div>
            {trades.length > 0 ? (
              <div className="max-h-56 overflow-y-auto">
                <div className="grid grid-cols-3 text-[10px] font-mono text-vault-text-tertiary pb-1.5 border-b border-vault-border sticky top-0 bg-vault-card">
                  <span>Harga ({quoteAsset})</span>
                  <span className="text-right">Jumlah ({baseAsset})</span>
                  <span className="text-right">Waktu</span>
                </div>
                <div className="divide-y divide-vault-border/40 text-xs font-mono tabular-nums">
                  {trades.slice(0, 20).map((t) => (
                    <div key={t.id} className="grid grid-cols-3 py-1 hover:bg-vault-elevated/50">
                      <span className={t.side === 'BUY' ? 'text-nem-teal font-semibold' : 'text-vault-error font-semibold'}>
                        {formatMarketPrice(t.price, tradeLimits?.priceScale)}
                      </span>
                      <span className="text-right text-vault-text">{formatMarketQty(t.quantity)}</span>
                      <span className="text-right text-vault-text-tertiary">{formatTradeTime(t.timeMs)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-xs text-vault-text-tertiary py-5 text-center">
                {loadingMarket ? 'Memuat riwayat transaksi…' : 'Belum ada data transaksi terbaru dari API publik.'}
              </div>
            )}
          </VaultCard>
        </div>

        {/* Order Book Panel (Right Column) */}
        <VaultCard className="lg:col-span-4 space-y-2 flex flex-col">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-vault-text">Order Book ({symbol})</span>
            <span className="text-[10px] text-vault-text-tertiary">Klik harga untuk isi limit</span>
          </div>

          {orderBookView ? (
            <div className="space-y-1.5 text-[11px] font-mono tabular-nums flex-1">
              <div className="grid grid-cols-3 text-[10px] text-vault-text-tertiary px-1 pb-1 border-b border-vault-border">
                <span>Harga</span>
                <span className="text-right">Jumlah</span>
                <span className="text-right">Total ({quoteAsset})</span>
              </div>

              {/* Asks */}
              <div className="space-y-0.5">
                {orderBookView.asks.map((a, i) => {
                  const pct = Math.min(100, (a.cum / orderBookView.maxCum) * 100);
                  return (
                    <button
                      key={`a-${i}`}
                      type="button"
                      onClick={() => {
                        setOrderType('LIMIT');
                        const safeScale = tradeLimits?.priceScale ?? (a.price < 0.0001 ? 8 : 6);
                        setPriceInput(formatMarketNumber(a.price, safeScale, 0));
                      }}
                      className="relative w-full grid grid-cols-3 px-1 py-0.5 rounded overflow-hidden hover:ring-1 hover:ring-vault-error/40 cursor-pointer text-left"
                    >
                      <span
                        className="absolute right-0 top-0 bottom-0 bg-vault-error/15 pointer-events-none"
                        style={{ width: `${pct.toFixed(1)}%` }}
                      />
                      <span className="relative text-vault-error font-semibold">
                        {formatMarketPrice(a.price, tradeLimits?.priceScale)}
                      </span>
                      <span className="relative text-right text-vault-text">{formatMarketQty(a.qty)}</span>
                      <span className="relative text-right text-vault-text-tertiary">
                        {formatMarketNumber(a.total, 1, 0)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Last Price & Exact Spread Banner (matches Depth Chart & real exchange terminal) */}
              <div className="my-1.5 py-2 px-2 rounded-lg bg-vault-surface border border-vault-border flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span
                    className={`text-sm font-bold tabular-nums ${
                      ticker && Number(ticker.changePercent24h) < 0 ? 'text-vault-error' : 'text-nem-teal'
                    }`}
                  >
                    {formatMarketPrice(orderBookView.referencePrice, tradeLimits?.priceScale)}
                  </span>
                  <div className="text-[9px] text-vault-text-tertiary">
                    {ticker && Number(ticker.lastPrice) > 0 ? 'Harga Terakhir' : 'Harga Tengah'}
                  </div>
                </div>
                <div className="text-right min-w-0">
                  <div className="text-[10px] font-semibold text-vault-text-secondary tabular-nums">
                    Spread {formatSpreadPercent(orderBookView.spreadPct)}
                  </div>
                  <div className="text-[9px] text-vault-text-tertiary tabular-nums">
                    {formatMarketPrice(orderBookView.spread, tradeLimits?.priceScale)} {quoteAsset}
                  </div>
                </div>
              </div>

              {/* Bids */}
              <div className="space-y-0.5">
                {orderBookView.bids.map((b, i) => {
                  const pct = Math.min(100, (b.cum / orderBookView.maxCum) * 100);
                  return (
                    <button
                      key={`b-${i}`}
                      type="button"
                      onClick={() => {
                        setOrderType('LIMIT');
                        const safeScale = tradeLimits?.priceScale ?? (b.price < 0.0001 ? 8 : 6);
                        setPriceInput(formatMarketNumber(b.price, safeScale, 0));
                      }}
                      className="relative w-full grid grid-cols-3 px-1 py-0.5 rounded overflow-hidden hover:ring-1 hover:ring-nem-teal/40 cursor-pointer text-left"
                    >
                      <span
                        className="absolute right-0 top-0 bottom-0 bg-nem-teal/15 pointer-events-none"
                        style={{ width: `${pct.toFixed(1)}%` }}
                      />
                      <span className="relative text-nem-teal font-semibold">
                        {formatMarketPrice(b.price, tradeLimits?.priceScale)}
                      </span>
                      <span className="relative text-right text-vault-text">{formatMarketQty(b.qty)}</span>
                      <span className="relative text-right text-vault-text-tertiary">
                        {formatMarketNumber(b.total, 1, 0)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-xs text-vault-text-tertiary py-12 text-center">
              {loadingMarket ? 'Memuat order book…' : 'Order book belum tersedia.'}
            </div>
          )}
        </VaultCard>
      </div>

      {/* Order Ticket & Public IP */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <VaultCard className="space-y-3">
          <div className="flex gap-1 p-1 bg-vault-elevated rounded-xl">
            <button
              type="button"
              onClick={() => setOrderSide('BUY')}
              className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                orderSide === 'BUY' ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary'
              }`}
            >
              {s.buy} {baseAsset}
            </button>
            <button
              type="button"
              onClick={() => setOrderSide('SELL')}
              className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                orderSide === 'SELL' ? 'bg-vault-error text-white' : 'text-vault-text-secondary'
              }`}
            >
              {s.sell} {baseAsset}
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(meta.supportsMarketWithoutPrice ? (['LIMIT', 'MARKET'] as const) : (['LIMIT'] as const)).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrderType(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  orderType === t
                    ? 'border-nem-cyan text-nem-cyan bg-nem-cyan-dark/40'
                    : 'border-vault-border text-vault-text-secondary'
                }`}
              >
                {t}
              </button>
            ))}
            {!meta.supportsMarketWithoutPrice && (
              <span className="text-[11px] text-vault-text-tertiary">
                {meta.label} hanya mendukung Limit Order via REST API
              </span>
            )}
          </div>

          {(orderType === 'LIMIT' || !meta.supportsMarketWithoutPrice) && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-vault-text-tertiary">
                <span>Harga Limit ({quoteAsset})</span>
                <span>Contoh: 1 000,1 · Maks. {tradeLimits?.priceScale ?? 6} des.</span>
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder={
                  ticker
                    ? `Misal: ${formatMarketPrice(ticker.lastPrice, tradeLimits?.priceScale)}`
                    : `Harga (${quoteAsset})`
                }
                className="w-full px-3 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
          )}

          {(() => {
            const isQuoteMarketBuy = meta.marketBuyUsesQuote && orderType === 'MARKET' && orderSide === 'BUY';
            const scale = isQuoteMarketBuy ? tradeLimits?.amountScale ?? 2 : tradeLimits?.quantityScale ?? 6;
            const minAmt = tradeLimits?.minAmount ?? 0;
            const minQty = tradeLimits?.minQuantity ?? 0;
            const cleanQty = Number(normalizeOrderDecimal(qtyInput, scale) || 0);
            const cleanPrice = Number(normalizeOrderDecimal(priceInput, tradeLimits?.priceScale ?? 6) || 0);
            const estTotal = orderType === 'LIMIT' && cleanQty > 0 && cleanPrice > 0 ? cleanQty * cleanPrice : 0;

            return (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-vault-text-tertiary">
                  <span>{isQuoteMarketBuy ? `Total Beli (${quoteAsset})` : `Jumlah (${baseAsset})`}</span>
                  <span>
                    {isQuoteMarketBuy
                      ? `${minAmt > 0 ? `Min. ${formatMarketNumber(minAmt, 2, 0)} ${quoteAsset} · ` : ''}Maks. ${scale} des.`
                      : `${minQty > 0 ? `Min. ${formatMarketNumber(minQty, 2, 0)} ${baseAsset} · ` : ''}Maks. ${scale} des.`}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                  placeholder={
                    isQuoteMarketBuy
                      ? `Nominal dalam ${quoteAsset}`
                      : `Jumlah (${baseAsset}), misal: 1 000,1`
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
                />

                {/* Quick Percent Selector */}
                <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                  {[0.25, 0.5, 0.75, 1].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyQuickPercent(pct)}
                      className="py-1 rounded-lg bg-vault-elevated border border-vault-border text-[11px] font-mono text-vault-text-secondary hover:text-nem-teal hover:border-nem-teal/40 cursor-pointer"
                    >
                      {Math.round(pct * 100)}%
                    </button>
                  ))}
                </div>

                {isQuoteMarketBuy && (
                  <p className="text-[11px] text-nem-gold leading-snug">
                    {meta.label} Market Buy memakai nominal <strong>{quoteAsset}</strong> (bukan {baseAsset})
                    {minAmt > 0 ? `. Minimal ${formatMarketNumber(minAmt, 2, 0)} ${quoteAsset}.` : '.'}
                  </p>
                )}
                {estTotal > 0 && (
                  <p className="text-[11px] font-mono text-vault-text-secondary">
                    Estimasi total: <strong>{formatMarketNumber(estTotal, 4, 1)} {quoteAsset}</strong>{' '}
                    {minAmt > 0 && estTotal < minAmt && (
                      <span className="text-vault-error">
                        (di bawah min. {formatMarketNumber(minAmt, 2, 0)} {quoteAsset})
                      </span>
                    )}
                  </p>
                )}
              </div>
            );
          })()}

          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmitOrder}
            className={`w-full py-2.5 rounded-xl font-bold text-sm cursor-pointer disabled:opacity-50 ${
              orderSide === 'BUY' ? 'bg-nem-teal text-slate-950' : 'bg-vault-error text-white'
            }`}
          >
            {isConnected
              ? submitting
                ? 'Mengirim…'
                : `${orderSide === 'BUY' ? s.buy : s.sell} ${symbol}`
              : `Hubungkan API Key ${meta.label}`}
          </button>
        </VaultCard>

        <div className="space-y-3.5">
          {/* Public IP Whitelist Box */}
          <VaultCard className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-xl bg-nem-cyan-dark text-nem-cyan shrink-0">
                <Globe className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-vault-text">Alamat IP Whitelist API</div>
                <div className="text-xs font-mono text-vault-text-secondary truncate">
                  {publicIpv4 || publicIpv6 || (loadingIp ? 'Mendeteksi IP…' : 'Belum terdeteksi')}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {(publicIpv4 || publicIpv6) && (
                <CopyInlineButton value={publicIpv4 || publicIpv6 || ''} label="Salin IP" onCopied={v.emitToast} />
              )}
              <button
                type="button"
                onClick={() => void refreshPublicIp()}
                className="p-1.5 rounded-lg bg-vault-elevated border border-vault-border text-vault-text-secondary hover:text-vault-text cursor-pointer"
                aria-label="Deteksi ulang IP publik"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingIp ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </VaultCard>

          {/* Balances & Open Orders */}
          {isConnected ? (
            <VaultCard className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-vault-text">Saldo & Order Terbuka ({meta.label})</div>
                <button
                  type="button"
                  onClick={() => void refreshAccount()}
                  className="text-xs text-nem-cyan hover:underline cursor-pointer"
                >
                  {loadingAccount ? 'Memuat…' : 'Muat Saldo'}
                </button>
              </div>
              {balances.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {balances.map((b) => (
                    <div key={b.currency} className="p-2.5 rounded-xl bg-vault-surface border border-vault-border text-xs">
                      <div className="font-bold text-vault-text">{b.currency}</div>
                      <div className="font-mono text-nem-teal truncate">
                        {formatMarketNumber(b.available, 4, 1)}
                      </div>
                      {Number(b.locked) > 0 && (
                        <div className="text-[10px] font-mono text-vault-text-tertiary truncate">
                          Terkunci: {formatMarketNumber(b.locked, 4, 1)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-vault-text-tertiary">
                  Klik &ldquo;Muat Saldo&rdquo; untuk membaca saldo &amp; order terbuka dari {meta.label}.
                </p>
              )}
              {openOrders.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-vault-border">
                  {openOrders.map((o) => (
                    <div
                      key={o.orderId}
                      className="flex items-center justify-between text-xs p-2 rounded-lg bg-vault-surface border border-vault-border"
                    >
                      <span className="font-mono text-vault-text">
                        <span className={o.side === 'BUY' ? 'text-nem-teal font-bold' : 'text-vault-error font-bold'}>
                          {o.side}
                        </span>{' '}
                        {formatMarketQty(o.quantity)} @ {formatMarketPrice(o.price, tradeLimits?.priceScale)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          const creds = await loadDecryptedCreds();
                          if (!creds) return;
                          try {
                            await ExchangeTradingClient.cancelOrder(exchange, creds, o.orderId, o.symbol);
                            v.emitToast('Order dibatalkan');
                            await refreshAccount();
                          } catch (err) {
                            setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan order');
                          }
                        }}
                        className="text-vault-error hover:underline cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </VaultCard>
          ) : (
            <VaultCard className="space-y-2">
              <div className="text-sm font-bold text-vault-text">Hubungkan Akun {meta.label}</div>
              <p className="text-xs text-vault-text-secondary leading-relaxed">
                {meta.apiHint} Kredensial dienkripsi lokal AES-256-GCM dan tidak pernah disimpan di server luar.
              </p>
              <button
                type="button"
                onClick={() => setShowApiModal(true)}
                className="px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold cursor-pointer"
              >
                Atur API Key {meta.label}
              </button>
            </VaultCard>
          )}
        </div>
      </div>

      <ModalSheet
        open={showApiModal}
        title={`API Key ${meta.label}`}
        subtitle={meta.apiHint}
        onClose={() => setShowApiModal(false)}
      >
        <div className="space-y-3">
          {exchange === 'BITBNS' && (
            <div className="p-2.5 rounded-xl bg-nem-gold-dark/60 border border-nem-gold/40 text-[11px] text-vault-text leading-relaxed">
              <strong>Tips Bitbns (atasi HTTP 403 Invalid API Key):</strong> pastikan API Key &amp; Secret disalin
              tanpa spasi/baris baru, izin <em>Read / Trade</em> aktif, dan tambahkan IP publik{' '}
              <span className="font-mono text-nem-cyan">{publicIpv4 || publicIpv6 || 'perangkat Anda'}</span> ke IP
              Whitelist Bitbns bila diaktifkan.
            </div>
          )}
          <input
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="API Key"
            className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
          />
          <input
            type="password"
            value={apiSecretInput}
            onChange={(e) => setApiSecretInput(e.target.value)}
            placeholder="API Secret"
            className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={saveApiKeys}
              className="flex-1 py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm cursor-pointer"
            >
              Simpan Terenkripsi
            </button>
            {isConnected && (
              <button
                type="button"
                onClick={clearApiKeys}
                className="px-3 py-2.5 rounded-xl bg-vault-error-bg text-vault-error border border-vault-error/30 cursor-pointer"
                aria-label="Hapus API Key"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </ModalSheet>
    </div>
  );
};
