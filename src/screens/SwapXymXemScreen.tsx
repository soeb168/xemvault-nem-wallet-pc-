import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  ShieldCheck,
  FlaskConical,
  AlertTriangle,
  CheckCircle2,
  CandlestickChart,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { CopyInlineButton, ModalSheet, VaultCard } from '../components/Common.tsx';

interface SwapMarketRates {
  xymUsdPrice: number;
  xymChange24h: number;
  xemUsdPrice: number;
  xemChange24h: number;
  xymToXemRate: number;
  source: string;
  fetchedAtMs: number;
}

const SLIPPAGE_OPTIONS = [0.5, 1, 2, 3];
const PRESET_AMOUNTS = ['100', '500', '1000', '5000'];

export const SwapXymXemScreen: React.FC<{
  initialSenderXym?: string;
  onBack: () => void;
  onOpenTrading: () => void;
  onNotify: (msg: string) => void;
}> = ({ initialSenderXym = '', onBack, onOpenTrading, onNotify }) => {
  const { activeWallet } = useVault();
  const [rates, setRates] = useState<SwapMarketRates | null>(null);
  const [loadingRates, setLoadingRates] = useState(false);
  const [rateError, setRateError] = useState('');

  const [amountXymStr, setAmountXymStr] = useState('1000');
  const [slippagePct, setSlippagePct] = useState(1);
  const [senderXym, setSenderXym] = useState(initialSenderXym);
  const [recipientXem, setRecipientXem] = useState(activeWallet?.address || '');
  const [formError, setFormError] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);

  useEffect(() => {
    if (activeWallet?.address && !recipientXem) {
      setRecipientXem(activeWallet.address);
    }
  }, [activeWallet, recipientXem]);

  const fetchRates = useCallback(async (silent = false) => {
    if (!silent) {
      setLoadingRates(true);
      setRateError('');
    }
    try {
      const resp = await fetch('/api/symbol/market');
      const data = (await resp.json()) as SwapMarketRates & { error?: string };
      if (!resp.ok || !data.xymToXemRate) {
        throw new Error(data.error || 'Gagal memuat kurs live XYM ke XEM.');
      }
      setRates(data);
    } catch (err) {
      if (!silent) setRateError(err instanceof Error ? err.message : 'Gagal memuat kurs live.');
    } finally {
      if (!silent) setLoadingRates(false);
    }
  }, []);

  useEffect(() => {
    void fetchRates(false);
  }, [fetchRates]);

  const cleanAmount = Number(amountXymStr.replace(/,/g, '.').trim());
  const validAmount = Number.isFinite(cleanAmount) && cleanAmount > 0 ? cleanAmount : 0;
  const rawXemOut = rates && validAmount > 0 ? validAmount * rates.xymToXemRate : 0;
  const estSpreadPct = 0.2;
  const estFeeXem = rawXemOut * (estSpreadPct / 100);
  const netXemOut = Math.max(0, rawXemOut - estFeeXem);
  const minXemOut = netXemOut * (1 - slippagePct / 100);
  const usdEstimate = rates && validAmount > 0 ? validAmount * rates.xymUsdPrice : 0;

  const handleOpenReview = () => {
    setFormError('');
    if (validAmount <= 0) {
      setFormError('Masukkan jumlah XYM yang valid (lebih dari 0).');
      return;
    }
    if (senderXym.trim()) {
      const cleanSym = senderXym.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!/^[NT][A-Z2-7]{38}$/.test(cleanSym)) {
        setFormError('Alamat pengirim Symbol (XYM) tidak valid (39 karakter Base32 diawali N atau T).');
        return;
      }
    }
    const cleanXem = NemAddressValidator.normalizeAddress(recipientXem);
    if (!NemAddressValidator.isValidAddress(cleanXem)) {
      setFormError('Alamat NEM (XEM) tujuan tidak valid (40 karakter Base32 diawali N atau T).');
      return;
    }
    setRecipientXem(cleanXem);
    setReviewOpen(true);
  };

  const quoteSummaryText = [
    `Lihat Estimasi Swap XYM → XEM (BETA)`,
    `Arah: Hanya satu arah XYM ke XEM`,
    `Jumlah XYM: ${validAmount.toLocaleString()} XYM`,
    `Kurs Live (${rates?.source || 'Market'}): 1 XYM = ${rates ? rates.xymToXemRate.toFixed(4) : '—'} XEM`,
    `Estimasi Diterima: ${netXemOut.toFixed(4)} XEM`,
    `Minimum Diterima (Slippage ${slippagePct}%): ${minXemOut.toFixed(4)} XEM`,
    `Nilai USD: $${usdEstimate.toFixed(2)}`,
    `Tujuan XEM: ${recipientXem}`,
  ].join('\n');

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="p-2 rounded-xl bg-vault-card border border-vault-border text-vault-text hover:bg-vault-elevated cursor-pointer"
          aria-label="Kembali"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-extrabold text-vault-text tracking-tight">Swap XYM → XEM</h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-nem-gold-dark border border-nem-gold/40 text-nem-gold text-[10px] font-bold uppercase tracking-wider">
              <FlaskConical className="w-3 h-3" />
              BETA
            </span>
          </div>
          <p className="text-xs text-vault-text-secondary">
            Hanya satu arah: Symbol (XYM) ke NEM (XEM) · Kurs live & kalkulator slippage
          </p>
        </div>
        <button
          type="button"
          disabled={loadingRates}
          onClick={() => void fetchRates(false)}
          className="p-2 rounded-xl bg-vault-card border border-vault-border text-nem-teal hover:bg-vault-elevated disabled:opacity-50 cursor-pointer"
          aria-label="Muat ulang kurs"
        >
          <RefreshCw className={`w-4 h-4 ${loadingRates ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* One-way lock banner */}
      <div className="p-3 rounded-2xl bg-nem-teal-dark/50 border border-nem-teal/35 flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-2 text-xs font-bold text-nem-teal font-mono">
          <span>XYM (Symbol)</span>
          <ArrowRight className="w-4 h-4" />
          <span>XEM (NEM NIS1)</span>
        </div>
        <span className="text-[11px] text-vault-text-secondary font-medium">
          Arah dikunci satu arah (tidak bisa dibalik)
        </span>
      </div>

      {rateError && (
        <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{rateError}</span>
        </div>
      )}

      {/* Live rate strip */}
      <VaultCard className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <span className="text-vault-text-tertiary block">Kurs Konversi Live</span>
          <span className="text-base font-mono font-bold text-nem-teal tabular-nums">
            {rates ? `1 XYM = ${rates.xymToXemRate.toFixed(4)} XEM` : 'Memuat kurs…'}
          </span>
        </div>
        <div>
          <span className="text-vault-text-tertiary block">Harga XYM / USD</span>
          <span className="text-sm font-mono font-semibold text-vault-text tabular-nums">
            {rates ? `$${rates.xymUsdPrice.toFixed(5)}` : '—'}
          </span>
        </div>
        <div>
          <span className="text-vault-text-tertiary block">Harga XEM / USD ({rates?.source || 'Market'})</span>
          <span className="text-sm font-mono font-semibold text-vault-text tabular-nums">
            {rates ? `$${rates.xemUsdPrice.toFixed(5)}` : '—'}
          </span>
        </div>
      </VaultCard>

      {/* Swap Form */}
      <VaultCard className="space-y-4">
        {/* Input XYM */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-vault-text-secondary">Dari: Jumlah XYM (Symbol)</label>
            <div className="flex items-center gap-1">
              {PRESET_AMOUNTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAmountXymStr(p)}
                  className="px-2 py-0.5 rounded-md bg-vault-surface border border-vault-border text-[10px] font-mono text-vault-text-secondary hover:text-nem-teal hover:border-nem-teal/50 cursor-pointer"
                >
                  {Number(p).toLocaleString()}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 p-3 rounded-2xl bg-vault-bg border border-vault-border focus-within:border-nem-teal">
            <input
              type="text"
              inputMode="decimal"
              value={amountXymStr}
              onChange={(e) => {
                setAmountXymStr(e.target.value);
                setFormError('');
              }}
              placeholder="0.00"
              className="flex-1 min-w-0 bg-transparent text-2xl font-mono font-bold text-vault-text focus:outline-none tabular-nums"
            />
            <span className="px-3 py-1.5 rounded-xl bg-nem-teal-dark border border-nem-teal/40 text-xs font-bold text-nem-teal shrink-0">
              XYM
            </span>
          </div>
          {rates && validAmount > 0 && (
            <p className="text-[11px] font-mono text-vault-text-tertiary">≈ ${usdEstimate.toFixed(2)} USD</p>
          )}
        </div>

        {/* One-way separator */}
        <div className="flex items-center justify-center">
          <div className="w-9 h-9 rounded-full bg-nem-teal-dark border border-nem-teal/40 flex items-center justify-center text-nem-teal">
            <ArrowRight className="w-4 h-4 rotate-90" />
          </div>
        </div>

        {/* Output XEM */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-vault-text-secondary">Ke: Estimasi Terima XEM (NEM NIS1)</label>
          <div className="flex items-center gap-2 p-3 rounded-2xl bg-vault-surface border border-nem-teal/30">
            <div className="flex-1 min-w-0 text-2xl font-mono font-bold text-nem-teal tabular-nums truncate">
              {rates && validAmount > 0 ? netXemOut.toFixed(4) : '—'}
            </div>
            <span className="px-3 py-1.5 rounded-xl bg-nem-cyan-dark border border-nem-cyan/40 text-xs font-bold text-nem-cyan shrink-0">
              XEM
            </span>
          </div>
        </div>

        {/* Slippage */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-vault-text-secondary font-medium">Toleransi Slippage</span>
            <span className="font-mono text-vault-text">{slippagePct}%</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {SLIPPAGE_OPTIONS.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => setSlippagePct(pct)}
                className={`py-1.5 rounded-xl text-xs font-mono font-semibold border cursor-pointer ${
                  slippagePct === pct
                    ? 'bg-nem-teal text-slate-950 border-nem-teal'
                    : 'bg-vault-surface border-vault-border text-vault-text-secondary hover:text-vault-text'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        {/* Addresses */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <label className="text-xs text-vault-text-secondary block">Alamat Pengirim XYM (Opsional)</label>
            <input
              value={senderXym}
              onChange={(e) => {
                setSenderXym(e.target.value);
                setFormError('');
              }}
              placeholder="NA... / NB... (39 karakter)"
              className="w-full px-3 py-2 rounded-xl bg-vault-bg border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-vault-text-secondary block">Alamat NEM (XEM) Tujuan</label>
            <input
              value={recipientXem}
              onChange={(e) => {
                setRecipientXem(e.target.value);
                setFormError('');
              }}
              placeholder="NB3HYY... (40 karakter)"
              className="w-full px-3 py-2 rounded-xl bg-vault-bg border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
        </div>

        {/* Breakdown */}
        {rates && validAmount > 0 && (
          <div className="p-3 rounded-xl bg-vault-surface border border-vault-border space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Estimasi Spread / Biaya Routing ({estSpreadPct}%)</span>
              <span className="font-mono text-vault-text">-{estFeeXem.toFixed(4)} XEM</span>
            </div>
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Minimum Diterima (Slippage {slippagePct}%)</span>
              <span className="font-mono font-bold text-nem-teal">{minXemOut.toFixed(4)} XEM</span>
            </div>
          </div>
        )}

        {formError && <p className="text-xs text-vault-error font-medium">{formError}</p>}

        <button
          type="button"
          disabled={!rates}
          onClick={handleOpenReview}
          className="w-full py-3 rounded-2xl bg-nem-teal text-slate-950 font-bold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          Tinjau Estimasi Swap XYM → XEM (BETA)
        </button>
      </VaultCard>

      {/* Honest Beta Safety Note */}
      <div className="p-3.5 rounded-2xl bg-vault-card border border-nem-gold/30 flex items-start gap-2.5 text-xs text-vault-text-secondary">
        <ShieldCheck className="w-4 h-4 text-nem-gold shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-nem-gold">Status BETA:</strong> Kalkulator dan verifikasi alamat memakai kurs pasar
          live secara langsung. Eksekusi bridge otomatis lintas rantai (XYM ke XEM) belum diaktifkan di rilis BETA ini
          agar dana Anda tetap aman tanpa risiko perantara kustodian. Anda juga dapat menukar secara aman melalui menu{' '}
          <strong>Trading Spot API</strong> (bursa resmi seperti Gate.io / Poloniex).
        </p>
      </div>

      {/* Review Modal */}
      <ModalSheet
        open={reviewOpen}
        title="Ringkasan Estimasi Swap (BETA)"
        subtitle="Hanya satu arah XYM ke XEM · Belum memotong dana"
        onClose={() => setReviewOpen(false)}
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-nem-teal-dark/50 border border-nem-teal/35 flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-nem-teal shrink-0 mt-0.5" />
            <div className="space-y-1 text-vault-text">
              <div className="font-bold">Alamat NEM Tujuan Terverifikasi</div>
              <div className="font-mono text-[11px] break-all text-nem-teal">{recipientXem}</div>
            </div>
          </div>

          <div className="space-y-2 p-3.5 rounded-xl bg-vault-card border border-vault-border">
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Kirim</span>
              <span className="font-mono font-bold text-vault-text">{validAmount.toLocaleString()} XYM</span>
            </div>
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Estimasi Terima</span>
              <span className="font-mono font-bold text-nem-teal">{netXemOut.toFixed(4)} XEM</span>
            </div>
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Min. Diterima (Slippage {slippagePct}%)</span>
              <span className="font-mono text-vault-text">{minXemOut.toFixed(4)} XEM</span>
            </div>
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Nilai USD</span>
              <span className="font-mono text-vault-text">${usdEstimate.toFixed(2)}</span>
            </div>
          </div>

          <p className="text-[11px] text-vault-text-secondary leading-relaxed">
            Tidak ada transaksi yang disiarkan di mode BETA ini. Salin ringkasan estimasi atau lanjutkan lewat bursa
            resmi di menu <strong>Trading Spot API</strong>.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <CopyInlineButton value={quoteSummaryText} label="Salin Ringkasan" onCopied={onNotify} />
            <button
              type="button"
              onClick={() => {
                setReviewOpen(false);
                onOpenTrading();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
            >
              <CandlestickChart className="w-3.5 h-3.5" />
              <span>Buka Trading Spot</span>
            </button>
          </div>
        </div>
      </ModalSheet>
    </div>
  );
};
