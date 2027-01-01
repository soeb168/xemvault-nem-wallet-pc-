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
  Search,
  Wifi,
  WifiOff,
  ChevronDown,
  Crosshair,
  Slash,
  AlignJustify,
  Brush,
  Type,
  Smile,
  SlidersHorizontal,
  GitBranch,
  ArrowUpRight,
  ArrowDownRight,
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
type ExchangeConnStatus = 'CONNECTING' | 'ONLINE' | 'RETRYING' | 'COOLDOWN' | 'OFFLINE';
type RefreshMode = 'FAST' | 'NORMAL' | 'MANUAL';

const NATIVE_CANDLE_EXCHANGES: ReadonlySet<ExchangeId> = new Set(['POLONIEX', 'GATE_IO', 'BITBNS']);

const INTERVAL_OPTIONS: Array<{ id: CandleInterval; label: string }> = [
  { id: '15m', label: '15mnt' },
  { id: '1h', label: '1j' },
  { id: '4h', label: '4j' },
  { id: '1d', label: '1H' },
];

const BASE_NAMES: Record<string, string> = {
  XEM: 'NEM',
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  TRX: 'TRON',
  SOL: 'Solana',
  XRP: 'Ripple',
  BNB: 'BNB',
  DOGE: 'Dogecoin',
  NEAR: 'NEAR',
  XMR: 'Monero',
};

function computeSma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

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
  pairChangePct?: number;
  onSwitchDepth: () => void;
}> = ({ candles, mode, interval, priceScale, base, quote, pairChangePct = 0, onSwitchDepth }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const closes = useMemo(() => candles.map((c) => c.close), [candles]);
  const ma5 = useMemo(() => computeSma(closes, 5), [closes]);
  const ma10 = useMemo(() => computeSma(closes, 10), [closes]);
  const ma30 = useMemo(() => computeSma(closes, 30), [closes]);

  if (candles.length === 0) {
    return (
      <div className="h-[290px] flex flex-col items-center justify-center text-xs text-slate-400 gap-2 text-center px-4">
        <BarChart2 className="w-6 h-6 opacity-60 text-[#00B578]" />
        <p>Riwayat candlestick belum tersedia dari API publik bursa ini.</p>
        <button
          type="button"
          onClick={onSwitchDepth}
          className="px-3 py-1.5 rounded-md bg-[#00B578]/15 border border-[#00B578]/40 text-[#00B578] text-xs font-semibold cursor-pointer"
        >
          Lihat Grafik Kedalaman
        </button>
      </div>
    );
  }

  const W = 720;
  const H = 310;
  const padL = 8;
  const padR = 72;
  const padT = 36;
  const volH = 54;
  const padB = 22;
  const plotW = W - padL - padR;
  const priceH = H - padT - padB - volH - 12;

  const minLow = Math.min(...candles.map((c) => c.low));
  const maxHigh = Math.max(...candles.map((c) => c.high));
  const span = Math.max(maxHigh - minLow, maxHigh * 0.002, 1e-9);
  const lo = Math.max(0, minLow - span * 0.08);
  const hi = maxHigh + span * 0.08;
  const ySpan = Math.max(hi - lo, 1e-9);
  const maxVol = Math.max(...candles.map((c) => c.volume), 1e-9);

  const stepX = plotW / Math.max(candles.length, 1);
  const bodyW = Math.max(2.5, Math.min(10, stepX * 0.6));
  const toX = (i: number) => padL + i * stepX + stepX / 2;
  const toY = (p: number) => padT + priceH - ((p - lo) / ySpan) * priceH;
  const volTop = padT + priceH + 10;
  const toVolH = (v: number) => (v / maxVol) * volH;

  const buildMaPath = (series: Array<number | null>) => {
    let d = '';
    for (let i = 0; i < series.length; i++) {
      const val = series[i];
      if (val === null || !Number.isFinite(val)) continue;
      d += `${d ? ' L ' : 'M '}${toX(i).toFixed(1)} ${toY(val).toFixed(1)}`;
    }
    return d;
  };

  const activeIdx = hoverIdx !== null ? hoverIdx : candles.length - 1;
  const activeCandle = candles[activeIdx] || candles[candles.length - 1];
  const lastCandle = candles[candles.length - 1];
  const firstCandle = candles[0];
  const trendUp = lastCandle.close >= firstCandle.open;
  const linePath = candles.map((c, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(c.close).toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${toX(candles.length - 1).toFixed(1)} ${(padT + priceH).toFixed(1)} L ${toX(0).toFixed(1)} ${(padT + priceH).toFixed(1)} Z`;
  const lastY = toY(lastCandle.close);
  const candleChgPct =
    activeCandle.open > 0 ? ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100 : 0;

  const ma5Val = ma5[activeIdx];
  const ma10Val = ma10[activeIdx];
  const ma30Val = ma30[activeIdx];

  return (
    <div className="relative select-none bg-[#0B0D11]">
      {/* Poloniex OHLC + MA Legend Overlay */}
      <div className="px-2.5 pt-2 pb-1 flex flex-col gap-0.5 text-[10px] font-mono leading-tight pointer-events-none">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="text-slate-300 font-semibold font-sans">{base}/{quote}</span>
          <span className={pairChangePct >= 0 ? 'text-[#00B578]' : 'text-[#E64855]'}>
            {pairChangePct >= 0 ? '+' : ''}
            {formatMarketNumber(pairChangePct, 2, 2)}%
          </span>
          <span className="text-slate-400">
            O<span className="text-[#00B578] ml-0.5">{formatMarketPrice(activeCandle.open, priceScale)}</span>
          </span>
          <span className="text-slate-400">
            H<span className="text-[#00B578] ml-0.5">{formatMarketPrice(activeCandle.high, priceScale)}</span>
          </span>
          <span className="text-slate-400">
            L<span className="text-[#E64855] ml-0.5">{formatMarketPrice(activeCandle.low, priceScale)}</span>
          </span>
          <span className="text-slate-400">
            C<span className={candleChgPct >= 0 ? 'text-[#00B578] ml-0.5' : 'text-[#E64855] ml-0.5'}>
              {formatMarketPrice(activeCandle.close, priceScale)}
            </span>
          </span>
          <span className={candleChgPct >= 0 ? 'text-[#00B578]' : 'text-[#E64855]'}>
            ({candleChgPct >= 0 ? '+' : ''}
            {candleChgPct.toFixed(2)}%)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px]">
          <span className="text-slate-500">
            MA 5 close <span className="text-[#3B82F6] font-semibold">{ma5Val ? formatMarketPrice(ma5Val, priceScale) : '—'}</span>
          </span>
          <span className="text-slate-500">
            MA 10 close <span className="text-[#22D3EE] font-semibold">{ma10Val ? formatMarketPrice(ma10Val, priceScale) : '—'}</span>
          </span>
          <span className="text-slate-500">
            MA 30 close <span className="text-[#8B5CF6] font-semibold">{ma30Val ? formatMarketPrice(ma30Val, priceScale) : '—'}</span>
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-[270px] sm:h-[310px] block"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * W;
          const idx = Math.max(0, Math.min(candles.length - 1, Math.floor((relX - padL) / stepX)));
          setHoverIdx(idx);
        }}
      >
        <defs>
          <linearGradient id="poloPriceLineFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={trendUp ? '#00B578' : '#E64855'} stopOpacity="0.28" />
            <stop offset="100%" stopColor={trendUp ? '#00B578' : '#E64855'} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal & Vertical Gridlines matching Poloniex */}
        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((frac) => {
          const p = lo + frac * ySpan;
          const y = toY(p);
          return (
            <g key={`hy-${frac}`}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#1B2029" strokeWidth="1" />
              <text x={W - padR + 6} y={y + 3} fontSize="9.5" fill="#7D8696" fontFamily="monospace">
                {formatMarketPrice(p, priceScale)}
              </text>
            </g>
          );
        })}
        {[0.15, 0.35, 0.55, 0.75, 0.92].map((frac) => {
          const x = padL + frac * plotW;
          return <line key={`vx-${frac}`} x1={x} x2={x} y1={padT} y2={volTop + volH} stroke="#161B23" strokeWidth="1" />;
        })}

        {/* Divider line before Volume */}
        <line x1={padL} x2={W - padR} y1={volTop - 2} y2={volTop - 2} stroke="#1E232D" strokeWidth="1" />

        {/* Volume SMA label */}
        <text x={padL + 4} y={volTop + 10} fontSize="9.5" fill="#64748B" fontFamily="monospace">
          Volume SMA{' '}
          <tspan fill="#00B578" fontWeight="600">
            {formatMarketQty(activeCandle.volume)}
          </tspan>
        </text>

        {/* Candles or Line */}
        {mode === 'CANDLE' ? (
          candles.map((c, i) => {
            const x = toX(i);
            const up = c.close >= c.open;
            const color = up ? '#00B578' : '#E64855';
            const yHigh = toY(c.high);
            const yLow = toY(c.low);
            const yOpen = toY(c.open);
            const yClose = toY(c.close);
            const top = Math.min(yOpen, yClose);
            const height = Math.max(1.5, Math.abs(yClose - yOpen));
            return (
              <g key={`${c.timeMs}-${i}`}>
                <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.2" />
                <rect x={x - bodyW / 2} y={top} width={bodyW} height={height} fill={color} rx="0.5" />
              </g>
            );
          })
        ) : (
          <g>
            <path d={areaPath} fill="url(#poloPriceLineFill)" />
            <path d={linePath} fill="none" stroke={trendUp ? '#00B578' : '#E64855'} strokeWidth="1.8" />
          </g>
        )}

        {/* Moving Averages (MA 5 / MA 10 / MA 30) */}
        <path d={buildMaPath(ma30)} fill="none" stroke="#8B5CF6" strokeWidth="1.2" strokeOpacity="0.85" />
        <path d={buildMaPath(ma10)} fill="none" stroke="#22D3EE" strokeWidth="1.2" strokeOpacity="0.85" />
        <path d={buildMaPath(ma5)} fill="none" stroke="#3B82F6" strokeWidth="1.2" strokeOpacity="0.9" />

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
              fill={up ? 'rgba(0,181,120,0.45)' : 'rgba(230,72,85,0.45)'}
              rx="0.5"
            />
          );
        })}

        {/* Last Price Dashed Line & Right Axis Pill */}
        <line
          x1={padL}
          x2={W - padR}
          y1={lastY}
          y2={lastY}
          stroke={trendUp ? '#00B578' : '#E64855'}
          strokeDasharray="3 3"
          strokeOpacity="0.75"
        />
        <rect
          x={W - padR + 2}
          y={lastY - 9}
          width={padR - 5}
          height={18}
          rx="3"
          fill={trendUp ? '#00B578' : '#E64855'}
        />
        <text
          x={W - padR + 6}
          y={lastY + 3.5}
          fontSize="9.5"
          fontWeight="bold"
          fill="#FFFFFF"
          fontFamily="monospace"
        >
          {formatMarketPrice(lastCandle.close, priceScale)}
        </text>

        {/* Time Axis Labels */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const idx = Math.min(candles.length - 1, Math.round(frac * (candles.length - 1)));
          const x = toX(idx);
          return (
            <text
              key={`tx-${frac}`}
              x={x}
              y={H - 5}
              fontSize="9.5"
              textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
              fill="#64748B"
              fontFamily="monospace"
            >
              {formatCandleAxisTime(candles[idx].timeMs, interval)}
            </text>
          );
        })}

        {/* Hover Crosshair */}
        {hoverIdx !== null && activeCandle && (
          <line
            x1={toX(hoverIdx)}
            x2={toX(hoverIdx)}
            y1={padT}
            y2={volTop + volH}
            stroke="rgba(148,163,184,0.45)"
            strokeDasharray="2 2"
          />
        )}
      </svg>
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
  const [chartMode, setChartMode] = useState<ChartMode>('CANDLE');
  const [interval, setIntervalState] = useState<CandleInterval>('1h');
  const [bookTab, setBookTab] = useState<'BOOK' | 'TRADES'>('BOOK');
  const [bookSideFilter, setBookSideFilter] = useState<'BOTH' | 'BIDS' | 'ASKS'>('BOTH');
  const [bottomTab, setBottomTab] = useState<'ORDERS' | 'BALANCES' | 'TRADES' | 'API'>('ORDERS');
  const [customPairInput, setCustomPairInput] = useState('');
  const [refreshMode, setRefreshMode] = useState<RefreshMode>('FAST');
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number>(0);
  const [lastAccountUpdatedMs, setLastAccountUpdatedMs] = useState<number>(0);
  const [connStatus, setConnStatus] = useState<ExchangeConnStatus>('CONNECTING');
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [isStaleData, setIsStaleData] = useState<boolean>(false);
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number>(0);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState<number>(0);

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
  const [ticketTab, setTicketTab] = useState<'LIMIT' | 'MARKET' | 'TPSL'>('LIMIT');
  const [priceInput, setPriceInput] = useState('');
  const [qtyInput, setQtyInput] = useState('');
  const [sliderPct, setSliderPct] = useState(0);
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [tickDecimals, setTickDecimals] = useState<number>(5);
  const [submitting, setSubmitting] = useState(false);

  const marketReqIdRef = useRef(0);
  const marketInFlightRef = useRef(false);
  const accountInFlightRef = useRef(false);
  const pollTickRef = useRef(0);
  const lastTradesRef = useRef<ExchangeTrade[]>([]);
  const rateLimitCooldownUntilRef = useRef(0);
  const hadDataRef = useRef(false);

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
    setPriceInput('');
    setQtyInput('');
    setErrorMsg(null);
    setLastUpdatedMs(0);
    setLastAccountUpdatedMs(0);
    setLatencyMs(0);
    setIsStaleData(false);
    setConnStatus(v.isBrowserOnline ? 'CONNECTING' : 'OFFLINE');
    hadDataRef.current = false;
    lastTradesRef.current = [];
    pollTickRef.current = 0;
    marketInFlightRef.current = false;
  };

  const handleSelectSymbol = (nextSymbol: string) => {
    if (nextSymbol === symbol) return;
    setSymbol(nextSymbol);
    setTicker(null);
    setOrderBook(null);
    setTrades([]);
    setCandles([]);
    setTradeLimits(null);
    setOpenOrders([]);
    setPriceInput('');
    setQtyInput('');
    setErrorMsg(null);
    setLastUpdatedMs(0);
    setIsStaleData(false);
    setConnStatus(v.isBrowserOnline ? 'CONNECTING' : 'OFFLINE');
    hadDataRef.current = false;
    lastTradesRef.current = [];
    pollTickRef.current = 0;
    marketInFlightRef.current = false;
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
    async (silent = false, includeCandles = true) => {
      if (!v.isBrowserOnline) {
        setConnStatus('OFFLINE');
        if (!silent) setErrorMsg('Koneksi internet perangkat sedang offline.');
        return;
      }
      if (silent && marketInFlightRef.current) return;

      const reqId = ++marketReqIdRef.current;
      marketInFlightRef.current = true;
      if (!silent) {
        setLoadingMarket(true);
        setConnStatus(hadDataRef.current ? 'RETRYING' : 'CONNECTING');
        setErrorMsg(null);
      }

      try {
        // Avoid Web Crypto decrypt overhead on public market endpoints (only Bitbns supports optional key fallback)
        const creds = exchange === 'BITBNS' ? await loadDecryptedCreds() : null;
        const hasNativeCandles = NATIVE_CANDLE_EXCHANGES.has(exchange);

        const tickerPromise = ExchangeTradingClient.fetchTicker(exchange, symbol, creds);
        const obPromise = ExchangeTradingClient.fetchOrderBook(exchange, symbol, creds);
        const limPromise = ExchangeTradingClient.fetchTradeLimits(exchange, symbol);
        const tradesPromise = ExchangeTradingClient.fetchRecentTrades(exchange, symbol);
        const candlePromise =
          includeCandles && hasNativeCandles
            ? ExchangeTradingClient.fetchCandles(exchange, symbol, interval, lastTradesRef.current)
            : null;

        const [tickerRes, obRes, limRes, tradesRes, candleRes] = await Promise.allSettled([
          tickerPromise,
          obPromise,
          limPromise,
          tradesPromise,
          candlePromise ? candlePromise : Promise.resolve(null),
        ]);

        if (reqId !== marketReqIdRef.current) return;

        const nextTrades = tradesRes.status === 'fulfilled' ? tradesRes.value : lastTradesRef.current;
        if (tradesRes.status === 'fulfilled') {
          lastTradesRef.current = tradesRes.value;
          setTrades(tradesRes.value);
        }
        if (tickerRes.status === 'fulfilled') setTicker(tickerRes.value);
        if (obRes.status === 'fulfilled') setOrderBook(obRes.value);
        if (limRes.status === 'fulfilled' && limRes.value) setTradeLimits(limRes.value);

        if (hasNativeCandles) {
          if (candleRes.status === 'fulfilled' && Array.isArray(candleRes.value)) {
            setCandles(candleRes.value);
          }
        } else if (includeCandles || tradesRes.status === 'fulfilled') {
          const fallbackCandles = await ExchangeTradingClient.fetchCandles(
            exchange,
            symbol,
            interval,
            nextTrades,
          );
          if (reqId !== marketReqIdRef.current) return;
          setCandles(fallbackCandles);
        }

        const measuredLatency = ExchangeTradingClient.getLastLatencyMs(exchange);
        if (measuredLatency > 0) setLatencyMs(measuredLatency);
        const cacheState = ExchangeTradingClient.getLastCacheState(exchange);
        setIsStaleData(cacheState === 'STALE');

        const rejectedReasons = [tickerRes, obRes, tradesRes]
          .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
          .map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason)));
        const hit429 = rejectedReasons.some((m) => m.includes('429'));
        if (hit429) {
          const until = Date.now() + 12_000;
          rateLimitCooldownUntilRef.current = until;
          setCooldownUntilMs(until);
          setConnStatus('COOLDOWN');
        }

        const anyCoreOk = tickerRes.status === 'fulfilled' || obRes.status === 'fulfilled';
        if (anyCoreOk) {
          hadDataRef.current = true;
          if (!hit429) {
            rateLimitCooldownUntilRef.current = 0;
            setCooldownUntilMs(0);
            setConnStatus(cacheState === 'STALE' ? 'RETRYING' : 'ONLINE');
          }
          setLastUpdatedMs(Date.now());
        } else if (!hit429) {
          // If we already have valid data on screen, stay in calm RETRYING mode instead of jarring OFFLINE
          setConnStatus(hadDataRef.current ? 'RETRYING' : 'OFFLINE');
        }

        if (!anyCoreOk) {
          if (!hadDataRef.current) {
            const msg =
              tickerRes.status === 'rejected' && tickerRes.reason instanceof Error
                ? tickerRes.reason.message
                : obRes.status === 'rejected' && obRes.reason instanceof Error
                  ? obRes.reason.message
                  : 'Sedang menyambung ke server bursa…';
            setErrorMsg(msg);
          } else {
            setErrorMsg(null);
          }
        } else if (hit429) {
          setErrorMsg(
            rejectedReasons.find((m) => m.includes('429')) ||
              'Batas permintaan bursa tercapai. Menunggu cooldown otomatis 12 detik.',
          );
        } else if (cacheState === 'STALE') {
          setErrorMsg(null);
        } else if (tickerRes.status === 'rejected' && !silent && !hadDataRef.current) {
          setErrorMsg(tickerRes.reason instanceof Error ? tickerRes.reason.message : 'Ticker belum tersedia');
        } else if (obRes.status === 'rejected' && !silent && !hadDataRef.current) {
          setErrorMsg(obRes.reason instanceof Error ? obRes.reason.message : 'Order book belum tersedia');
        } else {
          setErrorMsg(null);
        }
      } catch (err) {
        if (reqId !== marketReqIdRef.current) return;
        const msg = err instanceof Error ? err.message : 'Sedang menyambung ulang ke bursa…';
        if (msg.includes('429')) {
          const until = Date.now() + 12_000;
          rateLimitCooldownUntilRef.current = until;
          setCooldownUntilMs(until);
          setConnStatus('COOLDOWN');
          setErrorMsg(msg);
        } else {
          setConnStatus(hadDataRef.current ? 'RETRYING' : 'OFFLINE');
          if (!hadDataRef.current && !silent) setErrorMsg(msg);
        }
      } finally {
        if (reqId === marketReqIdRef.current) {
          marketInFlightRef.current = false;
          if (!silent) setLoadingMarket(false);
        }
      }
    },
    [exchange, interval, loadDecryptedCreds, symbol, v.isBrowserOnline],
  );

  const refreshAccount = useCallback(
    async (silent = false) => {
      if (!v.isBrowserOnline) return;
      if (silent && accountInFlightRef.current) return;
      const creds = await loadDecryptedCreds();
      if (!creds) return;
      accountInFlightRef.current = true;
      if (!silent) {
        setLoadingAccount(true);
        setErrorMsg(null);
      }
      try {
        const [bals, ords] = await Promise.all([
          ExchangeTradingClient.fetchBalances(exchange, creds),
          ExchangeTradingClient.fetchOpenOrders(exchange, creds, symbol),
        ]);
        setBalances(bals);
        setOpenOrders(ords);
        setLastAccountUpdatedMs(Date.now());
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal memuat saldo exchange';
        if (!silent) setErrorMsg(msg);
        if (ExchangeTradingClient.isIpWhitelistError(msg)) void refreshPublicIp();
      } finally {
        accountInFlightRef.current = false;
        if (!silent) setLoadingAccount(false);
      }
    },
    [exchange, loadDecryptedCreds, refreshPublicIp, symbol, v.isBrowserOnline],
  );

  useEffect(() => {
    void refreshMarket(false, true);
    void refreshPublicIp();
  }, [refreshMarket, refreshPublicIp]);

  // Automatically load exchange balances & open orders whenever API credentials are connected
  useEffect(() => {
    if (!isConnected || !v.isBrowserOnline) return;
    void refreshAccount(true);
  }, [isConnected, exchange, symbol, v.isBrowserOnline, refreshAccount]);

  // Countdown tick for 429 cooldown and automatic reconnect right after expiry
  useEffect(() => {
    if (cooldownUntilMs <= 0) {
      setCooldownRemainingSec(0);
      return;
    }
    const updateCountdown = () => {
      const rem = Math.max(0, Math.ceil((cooldownUntilMs - Date.now()) / 1000));
      setCooldownRemainingSec(rem);
      if (rem === 0) {
        rateLimitCooldownUntilRef.current = 0;
        setCooldownUntilMs(0);
        if (v.isBrowserOnline) {
          void refreshMarket(true, false);
        }
      }
    };
    updateCountdown();
    const t = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(t);
  }, [cooldownUntilMs, refreshMarket, v.isBrowserOnline]);

  // Smooth responsive live polling (4s fast / 10s normal / manual), prevents ECONNRESET churn
  useEffect(() => {
    if (refreshMode === 'MANUAL') return;
    const periodMs = refreshMode === 'FAST' ? 4_000 : 10_000;
    const timer = window.setInterval(() => {
      if (document.hidden || !v.isBrowserOnline) return;
      if (Date.now() < rateLimitCooldownUntilRef.current) return;
      pollTickRef.current += 1;
      const shouldRefreshCandles =
        refreshMode === 'FAST' ? pollTickRef.current % 4 === 0 : pollTickRef.current % 2 === 0;
      void refreshMarket(true, shouldRefreshCandles);
    }, periodMs);
    return () => window.clearInterval(timer);
  }, [refreshMode, refreshMarket, v.isBrowserOnline]);

  // Keep private account balances & open orders live every 15s when connected
  useEffect(() => {
    if (!isConnected || refreshMode === 'MANUAL') return;
    const timer = window.setInterval(() => {
      if (!document.hidden && v.isBrowserOnline && Date.now() >= rateLimitCooldownUntilRef.current) {
        void refreshAccount(true);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [isConnected, refreshMode, refreshAccount, v.isBrowserOnline]);

  // Instant reconnect when browser regains internet or tab becomes active again
  useEffect(() => {
    const handleReconnect = () => {
      if (document.hidden) return;
      if (navigator.onLine) {
        void refreshMarket(true, true);
        if (isConnected) void refreshAccount(true);
      } else {
        setConnStatus('OFFLINE');
      }
    };
    const handleOffline = () => setConnStatus('OFFLINE');
    window.addEventListener('online', handleReconnect);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleReconnect);
    return () => {
      window.removeEventListener('online', handleReconnect);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleReconnect);
    };
  }, [isConnected, refreshAccount, refreshMarket]);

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
    window.setTimeout(() => {
      void refreshAccount();
    }, 50);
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
      await Promise.all([refreshAccount(true), refreshMarket(true, false)]);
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
    const displayAsks = metrics.asksAscending.slice(0, bookSideFilter === 'ASKS' ? 16 : 9);
    const displayBids = metrics.bidsDescending.slice(0, bookSideFilter === 'BIDS' ? 16 : 9);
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
      totalBidQty: metrics.totalBidQty,
      totalAskQty: metrics.totalAskQty,
    };
  }, [orderBook, ticker?.lastPrice, bookSideFilter]);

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

  const pairChangeNum = Number(ticker?.changePercent24h || 0);
  const pairIsDown = pairChangeNum < 0;
  const lastPriceNum = Number(ticker?.lastPrice || orderBookView?.referencePrice || 0);
  const estBaseVol24h =
    ticker && lastPriceNum > 0 ? Number(ticker.quoteVolume24h || 0) / lastPriceNum : 0;
  const displayScale = tradeLimits?.priceScale ?? tickDecimals;

  const availQuote = Number(balances.find((b) => b.currency.toUpperCase() === quoteAsset)?.available || 0);
  const availBase = Number(balances.find((b) => b.currency.toUpperCase() === baseAsset)?.available || 0);
  const activeAvail = orderSide === 'BUY' ? availQuote : availBase;
  const effRefPrice = Number(normalizeOrderDecimal(priceInput, displayScale) || lastPriceNum || 0);
  const maxBuyQty = effRefPrice > 0 && availQuote > 0 ? availQuote / effRefPrice : 0;
  const maxSellQuote = effRefPrice > 0 && availBase > 0 ? availBase * effRefPrice : 0;
  const cleanQtyNum = Number(normalizeOrderDecimal(qtyInput, tradeLimits?.quantityScale ?? 6) || 0);
  const estTotalNum =
    orderType === 'LIMIT' && cleanQtyNum > 0 && effRefPrice > 0 ? cleanQtyNum * effRefPrice : 0;
  const estFeeVal = estTotalNum > 0 ? estTotalNum * 0.002 : 0;

  return (
    <div className="w-full px-1.5 sm:px-3 py-2 space-y-2 bg-[#0B0D11] text-slate-100 rounded-2xl">
      {/* Compact Exchange Switcher (All 6 Exchanges Preserved) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {EXCHANGE_ORDER.map((ex) => {
            const exCreds = getCredFields(ex);
            const connected = Boolean(v.preferences[exCreds.keyField] && v.preferences[exCreds.secretField]);
            const active = exchange === ex;
            return (
              <button
                key={ex}
                type="button"
                onClick={() => handleSelectExchange(ex)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer flex items-center gap-1.5 transition-colors border ${
                  active
                    ? 'bg-[#1B1F27] border-[#00B578]/60 text-white'
                    : 'bg-transparent border-transparent text-slate-400 hover:text-white hover:bg-[#161A22]'
                }`}
              >
                <span>{EXCHANGE_META[ex].label}</span>
                {connected && (
                  <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-[#00B578]' : 'bg-[#00B578]/70'}`} />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setRefreshMode((prev) => (prev === 'FAST' ? 'NORMAL' : prev === 'NORMAL' ? 'MANUAL' : 'FAST'))
            }
            className="px-2 py-1 rounded-md bg-[#161A22] border border-[#222731] text-[10px] font-mono text-slate-300 hover:border-[#00B578]/50 flex items-center gap-1 cursor-pointer"
            title="Ubah kecepatan auto-refresh: Live 4d / Live 10d / Manual"
          >
            <Activity className="w-3 h-3 text-[#00B578]" />
            <span>{refreshMode === 'FAST' ? 'Live 4d' : refreshMode === 'NORMAL' ? 'Live 10d' : 'Manual'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowApiModal(true)}
            className={`px-2.5 py-1 rounded-md border text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
              isConnected
                ? 'bg-[#00B578]/15 border-[#00B578]/40 text-[#00B578]'
                : 'bg-[#161A22] border-[#222731] text-slate-300 hover:border-[#00B578]/50'
            }`}
            aria-label={`Atur API Key ${meta.label}`}
          >
            <Key className="w-3 h-3" />
            <span className="hidden sm:inline">{isConnected ? 'API Aktif' : 'API Key'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void refreshMarket(false, true);
              if (isConnected) void refreshAccount(false);
            }}
            className="p-1.5 rounded-md bg-[#161A22] border border-[#222731] text-slate-300 hover:text-white cursor-pointer"
            aria-label="Muat ulang"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMarket ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Poloniex Top Ticker Header Bar */}
      <div className="bg-[#12151B] border border-[#222731] rounded-lg px-3 py-2.5 flex flex-wrap items-center gap-x-6 gap-y-2.5 relative">
        {/* Coin Icon + Pair Dropdown */}
        <div className="relative flex items-center gap-2.5 shrink-0">
          {baseAsset === 'XEM' ? (
            <img
              src="/assets/img_xem_balance_logo.png"
              alt="XEM"
              className="w-7 h-7 rounded-full object-contain bg-[#1B1F27] p-0.5 border border-[#2A313E]"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-[#1B1F27] border border-[#2A313E] flex items-center justify-center text-[10px] font-bold text-[#00B578]">
              {baseAsset.slice(0, 3)}
            </div>
          )}
          <button
            type="button"
            onClick={() => setPairMenuOpen((o) => !o)}
            className="text-left group cursor-pointer"
          >
            <div className="flex items-center gap-1">
              <span className="text-base font-extrabold text-white tracking-tight">
                {baseAsset}/{quoteAsset}
              </span>
              <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-white" />
            </div>
            <div className="text-[11px] text-slate-400 leading-none">
              {BASE_NAMES[baseAsset] || meta.label}
            </div>
          </button>

          {pairMenuOpen && (
            <div className="absolute left-0 top-11 z-40 w-64 rounded-xl bg-[#161A22] border border-[#2A313E] shadow-2xl p-2.5 space-y-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = customPairInput.trim().toUpperCase().replace(/[/-]/g, '_');
                  if (/^[A-Z0-9]{2,10}_[A-Z0-9]{2,10}$/.test(clean)) {
                    handleSelectSymbol(clean);
                    setCustomPairInput('');
                    setPairMenuOpen(false);
                  } else if (clean) {
                    v.emitToast('Format pair tidak valid. Contoh: XEM_USDT');
                  }
                }}
                className="relative"
              >
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={customPairInput}
                  onChange={(e) => setCustomPairInput(e.target.value)}
                  placeholder="Cari pair (cth: XEM_BTC)"
                  autoFocus
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0B0D11] border border-[#2A313E] text-xs font-mono text-white focus:outline-none focus:border-[#00B578]"
                />
              </form>
              <div className="flex flex-wrap gap-1">
                {meta.quickPairs.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      handleSelectSymbol(p);
                      setPairMenuOpen(false);
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer border ${
                      symbol === p
                        ? 'bg-[#00B578]/20 border-[#00B578]/50 text-[#00B578]'
                        : 'bg-[#0B0D11] border-[#222731] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {p.replace('_', '/')}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Big Bold Live Price */}
        <div className="shrink-0 pr-2">
          <div
            className={`text-lg sm:text-xl font-mono font-extrabold tabular-nums leading-tight ${
              pairIsDown ? 'text-[#E64855]' : 'text-[#00B578]'
            }`}
          >
            {ticker ? formatMarketPrice(ticker.lastPrice, displayScale) : loadingMarket ? '…' : '—'}
          </div>
          <div className="text-[10px] font-mono text-slate-400">
            {quoteAsset === 'USDT' || quoteAsset === 'USD'
              ? `$${lastPriceNum > 0 ? lastPriceNum.toFixed(lastPriceNum < 0.01 ? 4 : 2) : '0.00'}`
              : `${quoteAsset} Spot`}
          </div>
        </div>

        {/* Inline 24h Market Stats */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] flex-1 min-w-[200px]">
          <div>
            <div className="text-[10px] text-slate-500">Perubahan 24 jam</div>
            <div className={`font-mono font-bold tabular-nums ${pairIsDown ? 'text-[#E64855]' : 'text-[#00B578]'}`}>
              {ticker ? `${pairChangeNum >= 0 ? '' : ''}${formatMarketNumber(pairChangeNum, 2, 2)}%` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Tinggi 24 jam</div>
            <div className="font-mono font-semibold text-slate-100 tabular-nums">
              {ticker ? formatMarketPrice(ticker.high24h, displayScale) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Rendah 24 jam</div>
            <div className="font-mono font-semibold text-slate-100 tabular-nums">
              {ticker ? formatMarketPrice(ticker.low24h, displayScale) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Volume 24 jam({baseAsset})</div>
            <div className="font-mono font-semibold text-slate-100 tabular-nums">
              {estBaseVol24h > 0 ? formatMarketQty(estBaseVol24h) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500">Volume 24 jam({quoteAsset})</div>
            <div className="font-mono font-semibold text-slate-100 tabular-nums">
              {ticker ? formatMarketNumber(ticker.quoteVolume24h, 4, 0) : '—'}
            </div>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3 py-2 rounded-lg bg-[#E64855]/10 border border-[#E64855]/35 text-xs text-[#F87171] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="leading-snug">{errorMsg}</span>
          </div>
          {exchange === 'BITBNS' && (
            <button
              type="button"
              onClick={() => setShowApiModal(true)}
              className="px-2.5 py-1 rounded bg-[#1B1F27] border border-[#E64855]/40 text-[11px] font-semibold text-white cursor-pointer"
            >
              Periksa API Bitbns
            </button>
          )}
        </div>
      )}

      {/* Main 3-Column Poloniex Spot Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-1.5">
        {/* Column 1: Grafik (Left) */}
        <div className="lg:col-span-6 bg-[#12151B] border border-[#222731] rounded-lg flex flex-col overflow-hidden">
          <div className="px-3 pt-2 border-b border-[#222731] flex items-center justify-between gap-2">
            <span className="pb-2 text-xs font-semibold text-white border-b-2 border-[#00B578]">Grafik</span>
            <div className="pb-1.5 flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setChartMode('CANDLE')}
                className={`px-2 py-0.5 rounded cursor-pointer font-semibold ${
                  chartMode === 'CANDLE' ? 'text-white bg-[#1B1F27]' : 'text-slate-400 hover:text-white'
                }`}
              >
                TradingView
              </button>
              <button
                type="button"
                onClick={() => setChartMode('DEPTH')}
                className={`px-2 py-0.5 rounded cursor-pointer font-semibold ${
                  chartMode === 'DEPTH' ? 'text-white bg-[#1B1F27]' : 'text-slate-400 hover:text-white'
                }`}
              >
                Kedalaman
              </button>
            </div>
          </div>

          {/* Timeframe Bar matching Poloniex */}
          <div className="px-2.5 py-1.5 border-b border-[#1B2029] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setChartMode('LINE')}
                className={`px-1.5 py-0.5 rounded cursor-pointer font-medium ${
                  chartMode === 'LINE' ? 'text-[#00B578] bg-[#00B578]/10' : 'text-slate-400 hover:text-white'
                }`}
              >
                Garis
              </button>
              {INTERVAL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setIntervalState(opt.id);
                    if (chartMode === 'DEPTH') setChartMode('CANDLE');
                  }}
                  className={`px-1.5 py-0.5 rounded cursor-pointer font-medium ${
                    chartMode !== 'DEPTH' && interval === opt.id
                      ? 'text-white bg-[#1F2530]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono text-slate-500 hidden sm:inline">
              {meta.label} · {connStatus === 'ONLINE' ? `${latencyMs}ms` : connStatus}
            </span>
          </div>

          {/* Chart Body with Slim Left Drawing-Tool Icon Rail */}
          <div className="flex flex-1 min-h-[320px] bg-[#0B0D11]">
            <div className="hidden sm:flex flex-col items-center gap-3.5 py-3 px-2 border-r border-[#1B2029] bg-[#12151B] text-slate-500 shrink-0">
              <Crosshair className="w-4 h-4 hover:text-slate-200 cursor-pointer" />
              <Slash className="w-4 h-4 hover:text-slate-200 cursor-pointer" />
              <AlignJustify className="w-4 h-4 hover:text-slate-200 cursor-pointer" />
              <GitBranch className="w-4 h-4 hover:text-slate-200 cursor-pointer" />
              <Brush className="w-4 h-4 hover:text-slate-200 cursor-pointer" />
              <Type className="w-4 h-4 hover:text-slate-200 cursor-pointer" />
              <Smile className="w-4 h-4 hover:text-slate-200 cursor-pointer" />
              <SlidersHorizontal className="w-4 h-4 hover:text-slate-200 cursor-pointer mt-auto" />
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-center">
              {chartMode === 'DEPTH' ? (
                orderBook ? (
                  <div className="p-2">
                    <DepthChartSvg
                      orderBook={orderBook}
                      priceScale={displayScale}
                      base={baseAsset}
                      quote={quoteAsset}
                    />
                  </div>
                ) : (
                  <div className="h-[300px] flex items-center justify-center text-xs text-slate-500">
                    {loadingMarket ? 'Memuat grafik kedalaman…' : 'Belum ada data order book.'}
                  </div>
                )
              ) : (
                <CandleOrLineChartSvg
                  candles={candles}
                  mode={chartMode}
                  interval={interval}
                  priceScale={displayScale}
                  base={baseAsset}
                  quote={quoteAsset}
                  pairChangePct={pairChangeNum}
                  onSwitchDepth={() => setChartMode('DEPTH')}
                />
              )}
            </div>
          </div>
        </div>

        {/* Column 2: Buku Pesanan | Perdagangan Pasar */}
        <div className="lg:col-span-3 bg-[#12151B] border border-[#222731] rounded-lg flex flex-col overflow-hidden">
          <div className="px-3 pt-2 border-b border-[#222731] flex items-center gap-4 text-xs">
            <button
              type="button"
              onClick={() => setBookTab('BOOK')}
              className={`pb-2 font-semibold border-b-2 cursor-pointer transition-colors ${
                bookTab === 'BOOK' ? 'text-white border-[#00B578]' : 'text-slate-400 border-transparent hover:text-white'
              }`}
            >
              Buku Pesanan
            </button>
            <button
              type="button"
              onClick={() => setBookTab('TRADES')}
              className={`pb-2 font-semibold border-b-2 cursor-pointer transition-colors ${
                bookTab === 'TRADES' ? 'text-white border-[#00B578]' : 'text-slate-400 border-transparent hover:text-white'
              }`}
            >
              Perdagangan Pasar
            </button>
          </div>

          {bookTab === 'BOOK' ? (
            <div className="p-2.5 flex-1 flex flex-col space-y-1.5">
              {/* Filter Icons + Tick Selector */}
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-1">
                  {([
                    { id: 'BOTH' as const, title: 'Semua order' },
                    { id: 'ASKS' as const, title: 'Hanya Jual' },
                    { id: 'BIDS' as const, title: 'Hanya Beli' },
                  ]).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setBookSideFilter(f.id)}
                      title={f.title}
                      className={`p-1 rounded border cursor-pointer ${
                        bookSideFilter === f.id
                          ? 'bg-[#1F2530] border-[#333B4B]'
                          : 'bg-transparent border-transparent hover:bg-[#1B1F27]'
                      }`}
                    >
                      <div className="w-3.5 h-3.5 flex flex-col justify-between">
                        <span className={`h-[3px] rounded-xs w-full ${f.id === 'BIDS' ? 'bg-slate-600' : 'bg-[#E64855]'}`} />
                        <span className={`h-[3px] rounded-xs w-full ${f.id === 'ASKS' ? 'bg-[#E64855]' : f.id === 'BIDS' ? 'bg-[#00B578]' : 'bg-slate-500'}`} />
                        <span className={`h-[3px] rounded-xs w-full ${f.id === 'ASKS' ? 'bg-slate-600' : 'bg-[#00B578]'}`} />
                      </div>
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Presisi harga"
                  value={tickDecimals}
                  onChange={(e) => setTickDecimals(Number(e.target.value))}
                  className="bg-[#1B1F27] border border-[#2A313E] rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-200 focus:outline-none"
                >
                  <option value={5}>0.00001</option>
                  <option value={4}>0.0001</option>
                  <option value={6}>0.000001</option>
                  <option value={8}>0.00000001</option>
                </select>
              </div>

              {orderBookView ? (
                <div className="space-y-0.5 text-[11px] font-mono tabular-nums flex-1 flex flex-col">
                  <div className="grid grid-cols-3 text-[10px] text-slate-500 pb-1">
                    <span>Harga({quoteAsset})</span>
                    <span className="text-right">Jumlah({baseAsset})</span>
                    <span className="text-right">Total({quoteAsset})</span>
                  </div>

                  {/* Red Asks */}
                  {bookSideFilter !== 'BIDS' && (
                    <div className="space-y-[1px]">
                      {orderBookView.asks.slice(-8).map((a, i) => {
                        const pct = Math.min(100, (a.cum / orderBookView.maxCum) * 100);
                        return (
                          <button
                            key={`a-${i}`}
                            type="button"
                            onClick={() => {
                              setOrderType('LIMIT');
                              setTicketTab('LIMIT');
                              setPriceInput(formatMarketNumber(a.price, displayScale, 0));
                            }}
                            className="relative w-full grid grid-cols-3 px-1 py-[2.5px] overflow-hidden hover:bg-[#1B1F27] cursor-pointer text-left"
                          >
                            <span
                              className="absolute right-0 top-0 bottom-0 bg-[#E64855]/16 pointer-events-none"
                              style={{ width: `${pct.toFixed(1)}%` }}
                            />
                            <span className="relative text-[#E64855] font-semibold truncate">
                              {formatMarketPrice(a.price, displayScale)}
                            </span>
                            <span className="relative text-right text-slate-100 truncate">{formatMarketQty(a.qty)}</span>
                            <span className="relative text-right text-slate-400 truncate">
                              {formatMarketNumber(a.total, 4, 2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Center Live Price with Arrow & More */}
                  <div className="my-1.5 py-1.5 px-1.5 rounded bg-[#0B0D11] border border-[#1E232D] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      <span
                        className={`text-sm font-extrabold tabular-nums truncate ${
                          pairIsDown ? 'text-[#E64855]' : 'text-[#00B578]'
                        }`}
                      >
                        {formatMarketPrice(orderBookView.referencePrice, displayScale)}
                      </span>
                      {pairIsDown ? (
                        <ArrowDownRight className="w-3.5 h-3.5 text-[#E64855] shrink-0" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#00B578] shrink-0" />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setChartMode('DEPTH')}
                      className="text-[10px] font-sans font-semibold text-[#00B578] hover:underline cursor-pointer shrink-0"
                    >
                      More
                    </button>
                  </div>

                  {/* Green Bids */}
                  {bookSideFilter !== 'ASKS' && (
                    <div className="space-y-[1px]">
                      {orderBookView.bids.slice(0, 8).map((b, i) => {
                        const pct = Math.min(100, (b.cum / orderBookView.maxCum) * 100);
                        return (
                          <button
                            key={`b-${i}`}
                            type="button"
                            onClick={() => {
                              setOrderType('LIMIT');
                              setTicketTab('LIMIT');
                              setPriceInput(formatMarketNumber(b.price, displayScale, 0));
                            }}
                            className="relative w-full grid grid-cols-3 px-1 py-[2.5px] overflow-hidden hover:bg-[#1B1F27] cursor-pointer text-left"
                          >
                            <span
                              className="absolute right-0 top-0 bottom-0 bg-[#00B578]/16 pointer-events-none"
                              style={{ width: `${pct.toFixed(1)}%` }}
                            />
                            <span className="relative text-[#00B578] font-semibold truncate">
                              {formatMarketPrice(b.price, displayScale)}
                            </span>
                            <span className="relative text-right text-slate-100 truncate">{formatMarketQty(b.qty)}</span>
                            <span className="relative text-right text-slate-400 truncate">
                              {formatMarketNumber(b.total, 4, 2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Bid / Ask Ratio Bar */}
                  {(() => {
                    const totalDepth = orderBookView.totalBidQty + orderBookView.totalAskQty;
                    const bidPct = totalDepth > 0 ? (orderBookView.totalBidQty / totalDepth) * 100 : 50;
                    return (
                      <div className="pt-2 mt-auto space-y-1">
                        <div className="flex justify-between text-[10px]">
                          <span className="text-[#00B578] font-semibold">B {bidPct.toFixed(0)}%</span>
                          <span className="text-slate-500">Spread {formatSpreadPercent(orderBookView.spreadPct)}</span>
                          <span className="text-[#E64855] font-semibold">J {(100 - bidPct).toFixed(0)}%</span>
                        </div>
                        <div className="h-1 w-full rounded-full overflow-hidden flex bg-[#1B1F27]">
                          <div className="bg-[#00B578] h-full transition-all" style={{ width: `${bidPct.toFixed(1)}%` }} />
                          <div className="bg-[#E64855] h-full flex-1" />
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="text-xs text-slate-500 py-14 text-center">
                  {loadingMarket ? 'Memuat buku pesanan…' : 'Buku pesanan belum tersedia.'}
                </div>
              )}
            </div>
          ) : trades.length > 0 ? (
            <div className="p-2.5 max-h-[380px] overflow-y-auto text-[11px] font-mono tabular-nums">
              <div className="grid grid-cols-3 text-[10px] text-slate-500 pb-1 border-b border-[#1E232D] sticky top-0 bg-[#12151B]">
                <span>Harga({quoteAsset})</span>
                <span className="text-right">Jumlah</span>
                <span className="text-right">Waktu</span>
              </div>
              <div className="divide-y divide-[#1B2029]">
                {trades.slice(0, 28).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setOrderType('LIMIT');
                      setTicketTab('LIMIT');
                      setPriceInput(formatMarketNumber(Number(t.price), displayScale, 0));
                    }}
                    className="w-full grid grid-cols-3 py-1 hover:bg-[#1B1F27] cursor-pointer text-left"
                  >
                    <span className={t.side === 'BUY' ? 'text-[#00B578] font-semibold' : 'text-[#E64855] font-semibold'}>
                      {formatMarketPrice(t.price, displayScale)}
                    </span>
                    <span className="text-right text-slate-200">{formatMarketQty(t.quantity)}</span>
                    <span className="text-right text-slate-500">{formatTradeTime(t.timeMs)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-14 text-center">
              {loadingMarket ? 'Memuat transaksi pasar…' : 'Belum ada data transaksi terbaru.'}
            </div>
          )}
        </div>

        {/* Column 3: Poloniex Beli / Jual Order Ticket */}
        <div className="lg:col-span-3 bg-[#12151B] border border-[#222731] rounded-lg p-3 flex flex-col space-y-3">
          {/* Pill Segmented Toggle: Beli / Jual */}
          <div className="grid grid-cols-2 bg-[#1B1F27] rounded-full p-0.5">
            <button
              type="button"
              onClick={() => setOrderSide('BUY')}
              className={`py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                orderSide === 'BUY' ? 'bg-[#00B578] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Beli
            </button>
            <button
              type="button"
              onClick={() => setOrderSide('SELL')}
              className={`py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                orderSide === 'SELL' ? 'bg-[#E64855] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Jual
            </button>
          </div>

          {/* Underline Tabs: Limit | Market | TP/SL */}
          <div className="flex items-center gap-4 border-b border-[#222731] text-xs">
            <button
              type="button"
              onClick={() => {
                setTicketTab('LIMIT');
                setOrderType('LIMIT');
              }}
              className={`pb-2 font-semibold border-b-2 cursor-pointer ${
                ticketTab === 'LIMIT' ? 'text-white border-white' : 'text-slate-400 border-transparent hover:text-white'
              }`}
            >
              Limit
            </button>
            {meta.supportsMarketWithoutPrice && (
              <button
                type="button"
                onClick={() => {
                  setTicketTab('MARKET');
                  setOrderType('MARKET');
                }}
                className={`pb-2 font-semibold border-b-2 cursor-pointer ${
                  ticketTab === 'MARKET' ? 'text-white border-white' : 'text-slate-400 border-transparent hover:text-white'
                }`}
              >
                Market
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setTicketTab('TPSL');
                setOrderType('LIMIT');
              }}
              className={`pb-2 font-semibold border-b-2 cursor-pointer ${
                ticketTab === 'TPSL' ? 'text-white border-white' : 'text-slate-400 border-transparent hover:text-white'
              }`}
            >
              TP/SL
            </button>
          </div>

          {ticketTab === 'TPSL' && (
            <div className="px-2.5 py-2 rounded-lg bg-[#1B1F27] border border-[#2A313E] text-[10px] text-slate-300 leading-relaxed">
              Mode referensi TP/SL: pesanan akan dikirim sebagai Limit Order pada harga pemicu yang Anda isi.
            </div>
          )}

          {/* Price Input with Inline Unit Suffix */}
          {(orderType === 'LIMIT' || !meta.supportsMarketWithoutPrice) ? (
            <div className="relative">
              <input
                type="text"
                inputMode="decimal"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder={ticker ? formatMarketPrice(ticker.lastPrice, displayScale) : 'Harga'}
                className="w-full pl-3.5 pr-16 py-2.5 rounded-lg bg-[#1B1F27] border border-[#2A313E] text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00B578]"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                {quoteAsset}
              </span>
            </div>
          ) : (
            <div className="px-3.5 py-2.5 rounded-lg bg-[#1B1F27] border border-dashed border-[#2A313E] text-xs text-slate-400 flex items-center justify-between">
              <span>Harga Pasar Terbaik</span>
              <span className="font-semibold text-slate-300">{quoteAsset}</span>
            </div>
          )}

          {/* Amount Input with Inline Unit Suffix */}
          {(() => {
            const isQuoteMarketBuy = meta.marketBuyUsesQuote && orderType === 'MARKET' && orderSide === 'BUY';
            const unitLabel = isQuoteMarketBuy ? quoteAsset : baseAsset;
            return (
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  value={qtyInput}
                  onChange={(e) => {
                    setQtyInput(e.target.value);
                    setSliderPct(0);
                  }}
                  placeholder={isQuoteMarketBuy ? 'Nominal' : 'Jumlah'}
                  className="w-full pl-3.5 pr-16 py-2.5 rounded-lg bg-[#1B1F27] border border-[#2A313E] text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00B578]"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                  {unitLabel}
                </span>
              </div>
            );
          })()}

          {/* Interactive 0% - 25% - 50% - 75% - 100% Slider */}
          <div className="space-y-1.5 pt-0.5">
            <input
              type="range"
              min={0}
              max={100}
              step={25}
              value={sliderPct}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSliderPct(next);
                if (next > 0) applyQuickPercent(next / 100);
                else setQtyInput('');
              }}
              aria-label="Persentase saldo"
              className="w-full h-1 rounded-full appearance-none bg-[#2A313E] accent-[#00B578] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] font-mono text-slate-500">
              {[0, 25, 50, 75, 100].map((mark) => (
                <button
                  key={mark}
                  type="button"
                  onClick={() => {
                    setSliderPct(mark);
                    if (mark > 0) applyQuickPercent(mark / 100);
                    else setQtyInput('');
                  }}
                  className={`cursor-pointer hover:text-white ${sliderPct === mark ? 'text-white font-bold' : ''}`}
                >
                  {mark}%
                </button>
              ))}
            </div>
          </div>

          {/* Total Input (Editable bidirectional) */}
          <div className="relative">
            <input
              type="text"
              inputMode="decimal"
              value={estTotalNum > 0 ? formatMarketNumber(estTotalNum, 4, 0) : ''}
              onChange={(e) => {
                const rawTotal = Number(normalizeOrderDecimal(e.target.value, 6) || 0);
                if (rawTotal > 0 && effRefPrice > 0) {
                  setQtyInput(formatMarketNumber(rawTotal / effRefPrice, tradeLimits?.quantityScale ?? 4, 0));
                } else {
                  setQtyInput('');
                }
              }}
              placeholder="Total"
              className="w-full pl-3.5 pr-16 py-2.5 rounded-lg bg-[#1B1F27] border border-[#2A313E] text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00B578]"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
              {quoteAsset}
            </span>
          </div>

          {/* Summary Rows matching Poloniex */}
          <div className="space-y-1.5 text-[11px] pt-1 border-t border-[#1E232D]">
            <div className="flex items-center justify-between text-slate-400">
              <span>Tersedia</span>
              <span className="font-mono text-white">
                {isConnected
                  ? `${formatMarketNumber(activeAvail, 4, 0)} ${orderSide === 'BUY' ? quoteAsset : baseAsset}`
                  : '--'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>{orderSide === 'BUY' ? 'Beli Maks.' : 'Jual Maks.'}</span>
              <span className="font-mono text-slate-200">
                {isConnected
                  ? orderSide === 'BUY'
                    ? maxBuyQty > 0
                      ? `${formatMarketQty(maxBuyQty)} ${baseAsset}`
                      : '--'
                    : maxSellQuote > 0
                      ? `${formatMarketNumber(maxSellQuote, 4, 0)} ${quoteAsset}`
                      : '--'
                  : '--'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Perkiraan Biaya Trading</span>
              <span className="font-mono text-slate-200">
                {estFeeVal > 0 ? `${formatMarketNumber(estFeeVal, 5, 2)} ${quoteAsset}` : '--'}
              </span>
            </div>
          </div>

          {/* Primary Action Button */}
          <div className="mt-auto pt-2 space-y-2">
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmitOrder}
              className={`w-full py-2.5 rounded-full font-bold text-xs cursor-pointer disabled:opacity-50 transition-opacity hover:opacity-95 ${
                isConnected
                  ? orderSide === 'BUY'
                    ? 'bg-[#00B578] text-white'
                    : 'bg-[#E64855] text-white'
                  : 'bg-white text-slate-950'
              }`}
            >
              {isConnected
                ? submitting
                  ? 'Mengirim…'
                  : `${orderSide === 'BUY' ? s.buy : s.sell} ${baseAsset}`
                : `Hubungkan API ${meta.label}`}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Live Connection & Quick Ticker Strip (Matches Poloniex Footer) */}
      <div className="bg-[#12151B] border border-[#222731] rounded-lg px-3 py-1.5 flex items-center gap-4 text-[11px] overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0 pr-3 border-r border-[#222731]">
          {connStatus === 'OFFLINE' ? (
            <WifiOff className="w-3.5 h-3.5 text-[#E64855]" />
          ) : (
            <Wifi className={`w-3.5 h-3.5 ${connStatus === 'ONLINE' ? 'text-[#00B578]' : 'text-amber-400'}`} />
          )}
          <span
            className={`font-semibold whitespace-nowrap ${
              connStatus === 'ONLINE'
                ? 'text-[#00B578]'
                : connStatus === 'OFFLINE'
                  ? 'text-[#E64855]'
                  : 'text-amber-400'
            }`}
          >
            {connStatus === 'ONLINE'
              ? `Koneksi stabil${latencyMs > 0 ? ` · ${latencyMs}ms` : ''}`
              : connStatus === 'COOLDOWN'
                ? `Cooldown (${cooldownRemainingSec}d)`
                : connStatus === 'OFFLINE'
                  ? 'Offline'
                  : 'Menghubungkan…'}
          </span>
        </div>

        <div className="flex items-center gap-4 font-mono whitespace-nowrap">
          {meta.quickPairs.map((p) => {
            const isSel = symbol === p;
            return (
              <button
                key={`strip-${p}`}
                type="button"
                onClick={() => handleSelectSymbol(p)}
                className={`inline-flex items-center gap-1.5 cursor-pointer hover:text-white ${
                  isSel ? 'text-white font-bold' : 'text-slate-400'
                }`}
              >
                <span>{p.replace('_', '/')}</span>
                {isSel && ticker && (
                  <span className={pairIsDown ? 'text-[#E64855]' : 'text-[#00B578]'}>
                    {pairChangeNum >= 0 ? '+' : ''}
                    {formatMarketNumber(pairChangeNum, 2, 2)}%
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Tabbed Account & Market Panel (Matches Standard Exchange Terminals) */}
      <VaultCard className="p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-vault-border pb-2">
          <div className="flex items-center gap-1 overflow-x-auto">
            {[
              { id: 'ORDERS' as const, label: `Order Terbuka (${openOrders.length})` },
              { id: 'BALANCES' as const, label: `Saldo Aset (${balances.length})` },
              { id: 'TRADES' as const, label: `Transaksi Pasar (${trades.length})` },
              { id: 'API' as const, label: 'IP Whitelist & API' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBottomTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  bottomTab === t.id
                    ? 'bg-nem-teal-dark text-nem-teal border border-nem-teal/40'
                    : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated border border-transparent'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {isConnected && (bottomTab === 'ORDERS' || bottomTab === 'BALANCES') && (
            <button
              type="button"
              onClick={() => void refreshAccount()}
              className="text-xs font-semibold text-nem-cyan hover:underline cursor-pointer shrink-0"
            >
              {loadingAccount ? 'Memuat…' : 'Muat Saldo & Order'}
            </button>
          )}
        </div>

        {bottomTab === 'ORDERS' && (
          !isConnected ? (
            <div className="py-6 text-center space-y-2">
              <p className="text-xs text-vault-text-secondary">
                Hubungkan API Key {meta.label} untuk melihat dan membatalkan order terbuka Anda.
              </p>
              <button
                type="button"
                onClick={() => setShowApiModal(true)}
                className="px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold cursor-pointer"
              >
                Atur API Key {meta.label}
              </button>
            </div>
          ) : openOrders.length === 0 ? (
            <div className="py-6 text-center text-xs text-vault-text-tertiary">
              Tidak ada order terbuka untuk {symbol}.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="text-[10px] text-vault-text-tertiary border-b border-vault-border text-left">
                    <th className="py-1.5 pr-3">Pair</th>
                    <th className="py-1.5 pr-3">Sisi</th>
                    <th className="py-1.5 pr-3">Tipe</th>
                    <th className="py-1.5 pr-3 text-right">Harga</th>
                    <th className="py-1.5 pr-3 text-right">Jumlah</th>
                    <th className="py-1.5 pr-3">Status</th>
                    <th className="py-1.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-vault-border/40">
                  {openOrders.map((o) => (
                    <tr key={o.orderId} className="hover:bg-vault-elevated/40">
                      <td className="py-2 pr-3 font-semibold text-vault-text">{o.symbol}</td>
                      <td className={`py-2 pr-3 font-bold ${o.side === 'BUY' ? 'text-nem-teal' : 'text-vault-error'}`}>
                        {o.side}
                      </td>
                      <td className="py-2 pr-3 text-vault-text-secondary">{o.type}</td>
                      <td className="py-2 pr-3 text-right text-vault-text">{formatMarketPrice(o.price, tradeLimits?.priceScale)}</td>
                      <td className="py-2 pr-3 text-right text-vault-text">{formatMarketQty(o.quantity)}</td>
                      <td className="py-2 pr-3 text-vault-text-tertiary">{o.status}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            const creds = await loadDecryptedCreds();
                            if (!creds) return;
                            try {
                              await ExchangeTradingClient.cancelOrder(exchange, creds, o.orderId, o.symbol);
                              v.emitToast('Order dibatalkan');
                              await Promise.all([refreshAccount(true), refreshMarket(true, false)]);
                            } catch (err) {
                              setErrorMsg(err instanceof Error ? err.message : 'Gagal membatalkan order');
                            }
                          }}
                          className="text-vault-error hover:underline font-semibold cursor-pointer"
                        >
                          Batal
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {bottomTab === 'BALANCES' && (
          !isConnected ? (
            <div className="py-6 text-center space-y-2">
              <p className="text-xs text-vault-text-secondary">
                Hubungkan API Key {meta.label} untuk memuat saldo spot Anda.
              </p>
              <button
                type="button"
                onClick={() => setShowApiModal(true)}
                className="px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold cursor-pointer"
              >
                Atur API Key {meta.label}
              </button>
            </div>
          ) : balances.length === 0 ? (
            <div className="py-6 text-center text-xs text-vault-text-tertiary">
              Klik &ldquo;Muat Saldo &amp; Order&rdquo; untuk membaca saldo dari {meta.label}.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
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
          )
        )}

        {bottomTab === 'TRADES' && (
          trades.length > 0 ? (
            <div className="max-h-60 overflow-y-auto">
              <div className="grid grid-cols-3 text-[10px] font-mono text-vault-text-tertiary pb-1.5 border-b border-vault-border sticky top-0 bg-vault-card">
                <span>Harga ({quoteAsset})</span>
                <span className="text-right">Jumlah ({baseAsset})</span>
                <span className="text-right">Waktu</span>
              </div>
              <div className="divide-y divide-vault-border/40 text-xs font-mono tabular-nums">
                {trades.slice(0, 30).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setOrderType('LIMIT');
                      const safeScale = tradeLimits?.priceScale ?? (Number(t.price) < 0.0001 ? 8 : 6);
                      setPriceInput(formatMarketNumber(Number(t.price), safeScale, 0));
                    }}
                    className="w-full grid grid-cols-3 py-1 hover:bg-vault-elevated/60 cursor-pointer text-left"
                    title="Klik untuk mengisi harga limit"
                  >
                    <span className={t.side === 'BUY' ? 'text-nem-teal font-semibold' : 'text-vault-error font-semibold'}>
                      {formatMarketPrice(t.price, tradeLimits?.priceScale)}
                    </span>
                    <span className="text-right text-vault-text">{formatMarketQty(t.quantity)}</span>
                    <span className="text-right text-vault-text-tertiary">{formatTradeTime(t.timeMs)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-vault-text-tertiary">
              {loadingMarket ? 'Memuat riwayat transaksi…' : 'Belum ada data transaksi terbaru dari API publik.'}
            </div>
          )
        )}

        {bottomTab === 'API' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-3">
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
            </div>

            <div className="p-3 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-vault-text">
                  {isConnected ? `API Key ${meta.label} Aktif` : `Hubungkan Akun ${meta.label}`}
                </div>
                <p className="text-[11px] text-vault-text-secondary leading-snug mt-0.5">
                  {meta.apiHint} Terenkripsi lokal AES-256-GCM.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowApiModal(true)}
                className="px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold cursor-pointer shrink-0"
              >
                {isConnected ? 'Kelola API' : 'Atur API Key'}
              </button>
            </div>
          </div>
        )}
      </VaultCard>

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
