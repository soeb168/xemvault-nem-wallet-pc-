import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Key, Globe, AlertTriangle, Trash2 } from 'lucide-react';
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
  type ExchangeTradeLimits,
  normalizeOrderDecimal,
} from '../core/network/exchangeTradingClient.ts';
import { KeystoreVault } from '../core/security/keystoreVault.ts';
import { useVault } from '../core/store/vaultStore.tsx';
import { getLocalizedStrings } from '../core/i18n/localizedStrings.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';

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

export const TradingScreen: React.FC = () => {
  const v = useVault();
  const s = getLocalizedStrings(v.preferences.languageCode);

  const [exchange, setExchange] = useState<ExchangeId>('POLONIEX');
  const [symbol, setSymbol] = useState(EXCHANGE_META.POLONIEX.defaultPair);
  const [ticker, setTicker] = useState<ExchangeTicker | null>(null);
  const [orderBook, setOrderBook] = useState<ExchangeOrderBook | null>(null);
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

  const meta = EXCHANGE_META[exchange];
  const { keyField, secretField } = getCredFields(exchange);
  const isConnected = Boolean(v.preferences[keyField] && v.preferences[secretField]);

  const handleSelectExchange = (ex: ExchangeId) => {
    setExchange(ex);
    setSymbol(EXCHANGE_META[ex].defaultPair);
    if (!EXCHANGE_META[ex].supportsMarketWithoutPrice) {
      setOrderType('LIMIT');
    }
    setTicker(null);
    setOrderBook(null);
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

  const refreshMarket = useCallback(async () => {
    setLoadingMarket(true);
    setErrorMsg(null);
    try {
      const [t, ob, lim] = await Promise.all([
        ExchangeTradingClient.fetchTicker(exchange, symbol),
        ExchangeTradingClient.fetchOrderBook(exchange, symbol),
        ExchangeTradingClient.fetchTradeLimits(exchange, symbol),
      ]);
      setTicker(t);
      setOrderBook(ob);
      setTradeLimits(lim);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data pasar');
    } finally {
      setLoadingMarket(false);
    }
  }, [exchange, symbol]);

  const loadDecryptedCreds = useCallback(async () => {
    const kEnc = String(v.preferences[keyField] || '');
    const sEnc = String(v.preferences[secretField] || '');
    if (!kEnc || !sEnc) return null;
    try {
      return { apiKey: await KeystoreVault.decrypt(kEnc), apiSecret: await KeystoreVault.decrypt(sEnc) };
    } catch {
      return null;
    }
  }, [keyField, secretField, v.preferences]);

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
    void refreshMarket();
    void refreshPublicIp();
  }, [refreshMarket, refreshPublicIp]);

  const saveApiKeys = async () => {
    if (apiKeyInput.trim().length < 6 || apiSecretInput.trim().length < 10) {
      v.emitToast('API Key atau Secret terlalu pendek.');
      return;
    }
    const encK = await KeystoreVault.encrypt(apiKeyInput.trim());
    const encS = await KeystoreVault.encrypt(apiSecretInput.trim());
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

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      <SectionHeader
        title={s.spotTradingTitle}
        subtitle="Poloniex · Gate.io · Coincheck · YoBit · Bitbns · Zaif"
        trailing={
          <div className="flex items-center gap-2">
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
                void refreshMarket();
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
        <span className="text-[11px] font-mono text-vault-text-tertiary">{meta.subtitle}</span>
      </div>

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
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingIp ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </VaultCard>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Ticker Card */}
      {ticker && (
        <VaultCard className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Harga Terakhir</div>
            <div className="text-base font-mono font-bold tabular-nums text-vault-text">{ticker.lastPrice}</div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Perubahan 24j</div>
            <div
              className={`text-base font-mono font-bold tabular-nums ${
                Number(ticker.changePercent24h) >= 0 ? 'text-nem-teal' : 'text-vault-error'
              }`}
            >
              {Number(ticker.changePercent24h) >= 0 ? '+' : ''}
              {ticker.changePercent24h}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">High / Low 24j</div>
            <div className="text-xs font-mono tabular-nums text-vault-text">
              {ticker.high24h} / {ticker.low24h}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-vault-text-tertiary">Volume</div>
            <div className="text-xs font-mono tabular-nums text-vault-text truncate">{ticker.quoteVolume24h}</div>
          </div>
        </VaultCard>
      )}

      {/* Order Ticket & Order Book */}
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
              {s.buy}
            </button>
            <button
              type="button"
              onClick={() => setOrderSide('SELL')}
              className={`flex-1 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                orderSide === 'SELL' ? 'bg-vault-error text-white' : 'text-vault-text-secondary'
              }`}
            >
              {s.sell}
            </button>
          </div>

          <div className="flex gap-2">
            {(meta.supportsMarketWithoutPrice ? (['LIMIT', 'MARKET'] as const) : (['LIMIT'] as const)).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrderType(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  orderType === t ? 'border-nem-cyan text-nem-cyan bg-nem-cyan-dark/40' : 'border-vault-border text-vault-text-secondary'
                }`}
              >
                {t}
              </button>
            ))}
            {!meta.supportsMarketWithoutPrice && (
              <span className="self-center text-[11px] text-vault-text-tertiary">
                {meta.label} hanya mendukung Limit Order via REST API
              </span>
            )}
          </div>

          {(orderType === 'LIMIT' || !meta.supportsMarketWithoutPrice) && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-vault-text-tertiary">
                <span>Harga Limit ({symbol.split('_')[1]})</span>
                <span>Maks. {tradeLimits?.priceScale ?? 6} desimal</span>
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder={ticker ? `Misal: ${ticker.lastPrice}` : `Harga (${symbol.split('_')[1]})`}
                className="w-full px-3 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
          )}

          {(() => {
            const [base, quote] = symbol.split('_');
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
                  <span>{isQuoteMarketBuy ? `Total Beli (${quote})` : `Jumlah (${base})`}</span>
                  <span>
                    {isQuoteMarketBuy
                      ? `${minAmt > 0 ? `Min. ${minAmt} ${quote} · ` : ''}Maks. ${scale} des.`
                      : `${minQty > 0 ? `Min. ${minQty} ${base} · ` : ''}Maks. ${scale} des.`}
                  </span>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                  placeholder={
                    isQuoteMarketBuy
                      ? `Nominal dalam ${quote}${minAmt > 0 ? ` (misal: ${minAmt})` : ''}`
                      : `Jumlah (${base})`
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
                />
                {isQuoteMarketBuy && (
                  <p className="text-[11px] text-nem-amber leading-snug">
                    {meta.label} Market Buy memakai nominal <strong>{quote}</strong> (bukan {base})
                    {minAmt > 0 ? `. Minimal ${minAmt} ${quote}.` : '.'}
                  </p>
                )}
                {estTotal > 0 && (
                  <p className="text-[11px] font-mono text-vault-text-secondary">
                    Estimasi total: {estTotal.toFixed(4)} {quote}{' '}
                    {minAmt > 0 && estTotal < minAmt && (
                      <span className="text-vault-error">(di bawah min. {minAmt} {quote})</span>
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

        <VaultCard className="space-y-2">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-vault-text">Order Book ({symbol})</span>
            <span className="text-[10px] text-vault-text-tertiary">Klik harga untuk isi limit</span>
          </div>
          {orderBook ? (
            <div className="space-y-3 text-xs font-mono tabular-nums">
              <div className="space-y-1">
                {orderBook.asks.slice(0, 5).reverse().map((a, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setOrderType('LIMIT');
                      setPriceInput(a.price);
                    }}
                    className="w-full flex justify-between text-vault-error hover:bg-vault-elevated rounded px-1 py-0.5 cursor-pointer"
                  >
                    <span>{a.price}</span>
                    <span className="text-vault-text-secondary">{a.quantity}</span>
                  </button>
                ))}
              </div>
              <div className="border-t border-vault-border pt-2 space-y-1">
                {orderBook.bids.slice(0, 5).map((b, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setOrderType('LIMIT');
                      setPriceInput(b.price);
                    }}
                    className="w-full flex justify-between text-nem-teal hover:bg-vault-elevated rounded px-1 py-0.5 cursor-pointer"
                  >
                    <span>{b.price}</span>
                    <span className="text-vault-text-secondary">{b.quantity}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-xs text-vault-text-tertiary py-8 text-center">Memuat order book…</div>
          )}
        </VaultCard>
      </div>

      {/* Balances & Open Orders */}
      {isConnected && (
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
          {balances.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {balances.map((b) => (
                <div key={b.currency} className="p-2.5 rounded-xl bg-vault-surface border border-vault-border text-xs">
                  <div className="font-bold text-vault-text">{b.currency}</div>
                  <div className="font-mono text-nem-teal truncate">{b.available}</div>
                </div>
              ))}
            </div>
          )}
          {openOrders.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-vault-border">
              {openOrders.map((o) => (
                <div key={o.orderId} className="flex items-center justify-between text-xs p-2 rounded-lg bg-vault-surface border border-vault-border">
                  <span className="font-mono text-vault-text">
                    {o.side} {o.quantity} @ {o.price}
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
      )}

      <ModalSheet
        open={showApiModal}
        title={`API Key ${meta.label}`}
        subtitle={meta.apiHint}
        onClose={() => setShowApiModal(false)}
      >
        <div className="space-y-3">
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
