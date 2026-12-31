import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Dices,
  Shuffle,
  Sparkles,
  ShieldCheck,
  ExternalLink,
  Gift,
  History,
  Coffee,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import { SupportDonationConfig } from '../core/security/supportDonationConfig.ts';
import { CopyInlineButton, SectionHeader, VaultCard } from '../components/Common.tsx';

const MAX_NUMBER = 36;
const PICK_COUNT = 5;
const HISTORY_KEY = 'xemvault_lottery_beta_history_v1';

interface LotteryRound {
  id: string;
  roundNumber: number;
  picked: number[];
  drawn: number[];
  matches: number[];
  verifyHash: string;
  timestampMs: number;
}

function drawSecureUniqueNumbers(count: number, max: number): number[] {
  const picked = new Set<number>();
  const range = max;
  const limit = Math.floor(0x100000000 / range) * range;
  const buf = new Uint32Array(1);
  while (picked.size < count) {
    crypto.getRandomValues(buf);
    const val = buf[0];
    if (val >= limit) continue; // rejection sampling avoids modulo bias
    picked.add((val % range) + 1);
  }
  return Array.from(picked).sort((a, b) => a - b);
}

async function computeRoundHash(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function loadHistory(): LotteryRound[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x) =>
          x &&
          typeof x.id === 'string' &&
          Array.isArray(x.picked) &&
          Array.isArray(x.drawn) &&
          Array.isArray(x.matches),
      )
      .slice(0, 12);
  } catch {
    return [];
  }
}

export const CasinoLotteryScreen: React.FC<{
  onBack: () => void;
  onOpenDonate?: () => void;
  onNotify?: (msg: string) => void;
}> = ({ onBack, onOpenDonate, onNotify }) => {
  const [selected, setSelected] = useState<number[]>(() => drawSecureUniqueNumbers(PICK_COUNT, MAX_NUMBER));
  const [drawing, setDrawing] = useState(false);
  const [previewDraw, setPreviewDraw] = useState<number[]>([]);
  const [latestRound, setLatestRound] = useState<LotteryRound | null>(null);
  const [history, setHistory] = useState<LotteryRound[]>(() => loadHistory());
  const drawIntervalRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const prizeWallet = SupportDonationConfig.LOTTERY_PRIZE_WALLET_ADDRESS.trim();
  const githubUrl = SupportDonationConfig.LOTTERY_GITHUB_URL;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (drawIntervalRef.current !== null) {
        window.clearInterval(drawIntervalRef.current);
        drawIntervalRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  const toggleNumber = (n: number) => {
    if (drawing) return;
    setSelected((prev) => {
      if (prev.includes(n)) return prev.filter((x) => x !== n);
      if (prev.length >= PICK_COUNT) return prev;
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  const handleAutoPick = () => {
    if (drawing) return;
    setSelected(drawSecureUniqueNumbers(PICK_COUNT, MAX_NUMBER));
  };

  const handleDraw = () => {
    if (drawing) return;
    if (selected.length !== PICK_COUNT) {
      onNotify?.(`Pilih tepat ${PICK_COUNT} angka keberuntungan terlebih dahulu.`);
      return;
    }

    setDrawing(true);
    let ticks = 0;
    const maxTicks = 12;
    if (drawIntervalRef.current !== null) {
      window.clearInterval(drawIntervalRef.current);
    }
    drawIntervalRef.current = window.setInterval(() => {
      if (!mountedRef.current) {
        if (drawIntervalRef.current !== null) {
          window.clearInterval(drawIntervalRef.current);
          drawIntervalRef.current = null;
        }
        return;
      }
      ticks += 1;
      setPreviewDraw(drawSecureUniqueNumbers(PICK_COUNT, MAX_NUMBER));
      if (ticks >= maxTicks) {
        if (drawIntervalRef.current !== null) {
          window.clearInterval(drawIntervalRef.current);
          drawIntervalRef.current = null;
        }
        const finalDraw = drawSecureUniqueNumbers(PICK_COUNT, MAX_NUMBER);
        const matches = selected.filter((n) => finalDraw.includes(n));
        const ts = Date.now();
        const nextNum = (history[0]?.roundNumber || 0) + 1;
        const hashInput = `XEMVAULT_LOTTERY_BETA|R${nextNum}|${ts}|P:${selected.join(',')}|D:${finalDraw.join(',')}`;
        void computeRoundHash(hashInput).then((hash) => {
          if (!mountedRef.current) return;
          const round: LotteryRound = {
            id: `${ts}-${nextNum}`,
            roundNumber: nextNum,
            picked: [...selected],
            drawn: finalDraw,
            matches,
            verifyHash: hash,
            timestampMs: ts,
          };
          setPreviewDraw(finalDraw);
          setLatestRound(round);
          setHistory((prev) => [round, ...prev].slice(0, 12));
          setDrawing(false);
        });
      }
    }, 90);
  };

  const clearHistory = () => {
    setHistory([]);
    setLatestRound(null);
    setPreviewDraw([]);
    onNotify?.('Riwayat undian BETA dibersihkan.');
  };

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
          <SectionHeader
            title="Kasino XEM — Lotere (BETA)"
            subtitle="Permainan lotere acak transparan · permainan lain menyusul"
            trailing={
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-nem-gold-dark border border-nem-gold/40 text-nem-gold text-[10px] font-extrabold uppercase tracking-wider">
                <Sparkles className="w-3 h-3" />
                <span>BETA</span>
              </span>
            }
          />
        </div>
      </div>

      {/* Prize-Giver Wallet & GitHub BETA Banner */}
      <VaultCard className="border-nem-gold/35 bg-nem-gold-dark/20 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-nem-gold-dark border border-nem-gold/40 text-nem-gold flex items-center justify-center shrink-0">
              <Gift className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm font-extrabold text-vault-text">
                  Dompet Pemberi Hadiah Lotere
                </p>
                <span className="px-2 py-0.5 rounded-md bg-nem-gold text-slate-950 text-[10px] font-extrabold uppercase">
                  BETA
                </span>
              </div>
              <p className="text-xs text-vault-text-secondary leading-relaxed">
                Permainan lotere ini sedang dalam tahap <strong className="text-nem-gold">BETA</strong> dan nantinya akan terhubung ke repositori GitHub pemilik. Hadiah akan dikelola langsung melalui alamat dompet pemberi hadiah resmi yang akan dimasukkan pemilik.
              </p>
            </div>
          </div>
          <a
            href={githubUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-vault-card border border-vault-border text-nem-cyan text-xs font-semibold hover:bg-vault-elevated shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>GitHub Pemilik</span>
          </a>
        </div>

        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex items-center justify-between gap-2 flex-wrap">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-vault-text-tertiary">
              Alamat Dompet Pemberi Hadiah (NEM Mainnet · BETA)
            </p>
            <p className="text-xs font-mono text-vault-text break-all mt-0.5">
              {prizeWallet || 'Belum diisi — akan ditambahkan oleh pemilik dompet pemberi hadiah.'}
            </p>
          </div>
          {prizeWallet && (
            <CopyInlineButton value={prizeWallet} label="Salin" onCopied={(m) => onNotify?.(m)} />
          )}
        </div>
      </VaultCard>

      {/* Main Interactive Lottery Draw Game */}
      <VaultCard className="space-y-4 border-nem-teal/35">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Dices className="w-5 h-5 text-nem-cyan" />
            <div>
              <h3 className="text-sm font-extrabold text-vault-text">
                Lotere Acak {PICK_COUNT} Angka (1–{MAX_NUMBER}) — BETA
              </h3>
              <p className="text-[11px] text-vault-text-secondary">
                Pilih {PICK_COUNT} angka keberuntungan atau gunakan acak otomatis. Mode simulasi aman tanpa memotong saldo XEM.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleAutoPick}
            disabled={drawing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-vault-surface border border-nem-cyan/40 text-nem-cyan text-xs font-semibold hover:bg-vault-elevated disabled:opacity-50 cursor-pointer"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Acak Otomatis</span>
          </button>
        </div>

        {/* Selected numbers summary */}
        <div className="p-3 rounded-xl bg-vault-surface border border-vault-border flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-vault-text-secondary">Angka Pilihan ({selected.length}/{PICK_COUNT}):</span>
            {Array.from({ length: PICK_COUNT }).map((_, i) => {
              const num = selected[i];
              return (
                <div
                  key={i}
                  className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-extrabold font-mono border ${
                    num
                      ? 'bg-nem-teal-dark border-nem-teal text-nem-teal'
                      : 'bg-vault-card border-dashed border-vault-border text-vault-text-tertiary'
                  }`}
                >
                  {num ?? '?'}
                </div>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleDraw}
            disabled={drawing || selected.length !== PICK_COUNT}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-extrabold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Dices className={`w-4 h-4 ${drawing ? 'animate-spin' : ''}`} />
            <span>{drawing ? 'Mengacak Angka…' : 'Putar Undian Lotere (BETA)'}</span>
          </button>
        </div>

        {/* Number Picker Grid */}
        <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
          {Array.from({ length: MAX_NUMBER }, (_, idx) => idx + 1).map((n) => {
            const isSel = selected.includes(n);
            const isDrawn = previewDraw.includes(n) && !drawing;
            const isMatch = isSel && isDrawn;
            return (
              <button
                key={n}
                type="button"
                disabled={drawing || (!isSel && selected.length >= PICK_COUNT)}
                onClick={() => toggleNumber(n)}
                className={`h-9 rounded-xl text-xs font-mono font-bold border transition-colors cursor-pointer disabled:opacity-45 ${
                  isMatch
                    ? 'bg-nem-gold text-slate-950 border-nem-gold shadow-sm'
                    : isSel
                      ? 'bg-nem-teal text-slate-950 border-nem-teal'
                      : isDrawn
                        ? 'bg-nem-cyan-dark text-nem-cyan border-nem-cyan'
                        : 'bg-vault-surface text-vault-text border-vault-border hover:bg-vault-elevated'
                }`}
              >
                {String(n).padStart(2, '0')}
              </button>
            );
          })}
        </div>

        {/* Drawn Results Box */}
        {(drawing || previewDraw.length > 0) && (
          <div className="p-3.5 rounded-2xl bg-vault-bg border border-nem-cyan/35 space-y-2.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-nem-cyan">
              {drawing ? 'Mengundi angka acak kriptografis…' : `Hasil Undian Putaran #${latestRound?.roundNumber ?? '-'} (BETA)`}
            </p>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              {previewDraw.map((num, idx) => {
                const matched = !drawing && selected.includes(num);
                return (
                  <div
                    key={`${num}-${idx}`}
                    className={`w-11 h-11 rounded-full flex items-center justify-center text-base font-extrabold font-mono border-2 transition-transform ${
                      drawing
                        ? 'bg-vault-elevated border-nem-cyan/60 text-vault-text animate-pulse'
                        : matched
                          ? 'bg-nem-gold border-nem-gold text-slate-950 scale-105'
                          : 'bg-nem-cyan-dark border-nem-cyan text-nem-cyan'
                    }`}
                  >
                    {String(num).padStart(2, '0')}
                  </div>
                );
              })}
            </div>
            {!drawing && latestRound && (
              <div className="space-y-1">
                <p className={`text-sm font-extrabold ${latestRound.matches.length > 0 ? 'text-nem-gold' : 'text-vault-text-secondary'}`}>
                  {latestRound.matches.length === PICK_COUNT
                    ? 'JACKPOT! 5/5 angka cocok!'
                    : latestRound.matches.length > 0
                      ? `${latestRound.matches.length}/${PICK_COUNT} angka cocok: ${latestRound.matches.join(', ')}`
                      : `0/${PICK_COUNT} angka cocok — coba putar lagi!`}
                </p>
                <p className="text-[10px] font-mono text-vault-text-tertiary break-all">
                  SHA-256 Bukti Acak: {latestRound.verifyHash.slice(0, 32)}…
                </p>
              </div>
            )}
          </div>
        )}
      </VaultCard>

      {/* Upcoming Casino Games Teaser */}
      <VaultCard className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-bold text-vault-text">Permainan Kasino Lainnya</p>
          <span className="text-[10px] font-bold uppercase text-nem-gold">Menyusul · BETA</span>
        </div>
        <p className="text-[11px] text-vault-text-secondary leading-relaxed">
          Untuk tahap BETA ini baru tersedia permainan <strong className="text-vault-text">Lotere Acak</strong>. Permainan tambahan seperti Dadu Acak & Roda Keberuntungan akan menyusul pada pembaruan berikutnya melalui GitHub pemilik.
        </p>
      </VaultCard>

      {/* Draw History */}
      {history.length > 0 && (
        <VaultCard className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-nem-teal" />
              <p className="text-xs font-bold text-vault-text">Riwayat Undian Lokal (BETA)</p>
            </div>
            <button
              type="button"
              onClick={clearHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-vault-surface border border-vault-border text-[10px] font-semibold text-vault-text-secondary hover:text-vault-error cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Bersihkan</span>
            </button>
          </div>
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {history.map((r) => (
              <div
                key={r.id}
                className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex items-center justify-between gap-2 flex-wrap text-[11px]"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap font-mono">
                    <span className="font-bold text-vault-text">#{r.roundNumber}</span>
                    <span className="text-vault-text-secondary">Pilih: {r.picked.join(', ')}</span>
                    <span className="text-nem-cyan">Hasil: {r.drawn.join(', ')}</span>
                  </div>
                  <p className="text-[10px] font-mono text-vault-text-tertiary truncate">
                    Hash: {r.verifyHash.slice(0, 24)}… · {new Date(r.timestampMs).toLocaleTimeString()}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold text-[10px] shrink-0 ${
                    r.matches.length > 0
                      ? 'bg-nem-gold-dark text-nem-gold border border-nem-gold/40'
                      : 'bg-vault-card text-vault-text-tertiary border border-vault-border'
                  }`}
                >
                  {r.matches.length > 0 && <CheckCircle2 className="w-3 h-3" />}
                  {r.matches.length}/{PICK_COUNT} Cocok
                </span>
              </div>
            ))}
          </div>
        </VaultCard>
      )}

      {/* Safety Note */}
      <VaultCard className="flex items-start gap-2.5 border-nem-teal/25">
        <ShieldCheck className="w-4 h-4 text-nem-teal shrink-0 mt-0.5" />
        <p className="text-[11px] text-vault-text-secondary leading-relaxed">
          <strong className="text-vault-text">Keamanan Dompet:</strong> Permainan Lotere (BETA) ini berjalan sepenuhnya di perangkat Anda menggunakan generator acak kriptografis (<span className="font-mono">crypto.getRandomValues</span>) dengan hash verifikasi SHA-256. Menu ini tidak mengakses kunci privat dan tidak memotong saldo XEM Anda.
        </p>
      </VaultCard>

      {onOpenDonate && (
        <VaultCard
          onClick={onOpenDonate}
          className="flex items-center gap-3 border-nem-gold/30 hover:border-nem-gold/60"
        >
          <img
            src="/assets/warm_coffee.jpg"
            alt="Traktir Kopi"
            className="w-12 h-12 rounded-xl object-cover shrink-0 border border-nem-gold/30"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-vault-text flex items-center gap-1.5">
              <Coffee className="w-3.5 h-3.5 text-nem-gold" />
              <span>Dukung XemVault — Traktir Kopi (Sukarela)</span>
            </p>
            <p className="text-[11px] text-vault-text-secondary">
              Gratis selamanya & tanpa iklan · USDT (BEP-20) & XEM Mainnet
            </p>
          </div>
        </VaultCard>
      )}
    </div>
  );
};
