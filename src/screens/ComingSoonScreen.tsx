import React from 'react';
import {
  ArrowLeft,
  Bitcoin,
  Dices,
  Coins,
  ArrowRight,
  Coffee,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { SectionHeader, VaultCard } from '../components/Common.tsx';

export type ComingSoonFeatureId = 'btc-wallet' | 'casino' | 'xym-wallet' | 'swap-xym-xem';

interface FeatureConfig {
  id: ComingSoonFeatureId;
  title: string;
  subtitle: string;
  heading: string;
  description: string;
  highlights: string[];
  securityNote: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColor: string;
  iconBg: string;
}

export const COMING_SOON_FEATURES: Record<ComingSoonFeatureId, FeatureConfig> = {
  'btc-wallet': {
    id: 'btc-wallet',
    title: 'Wallet BTC',
    subtitle: 'Dompet Bitcoin non-custodial terintegrasi',
    heading: 'Wallet BTC — Akan datang',
    description:
      'Fitur penyimpanan, terima, kirim, dan pemantauan saldo Bitcoin (BTC) non-custodial sedang disiapkan dalam satu brankas XemVault.',
    highlights: [
      'Dukungan alamat SegWit (bech32 / bc1) & Legacy',
      'Kunci privat terenkripsi lokal AES-256-GCM',
      'Estimasi biaya jaringan (sat/vB) transparan',
    ],
    securityNote: 'Tidak ada kunci privat yang dikirim ke server; seluruh penandatanganan berjalan lokal di perangkat Anda.',
    icon: Bitcoin,
    iconColor: 'text-nem-gold',
    iconBg: 'bg-nem-gold-dark border-nem-gold/40',
  },
  casino: {
    id: 'casino',
    title: 'Kasino XEM',
    subtitle: 'Hiburan komunitas ekosistem NEM',
    heading: 'Kasino XEM — Akan datang',
    description:
      'Area hiburan interaktif bertema NEM sedang dirancang untuk pembaruan mendatang. Saat ini belum ada aktivitas taruhan atau transaksi aktif di menu ini.',
    highlights: [
      'Status saat ini: pratinjau saja (tidak ada deposit / taruhan)',
      'Rencana mekanisme acak yang dapat diverifikasi (provably fair)',
      'Dilengkapi pengingat bermain bijak & batas waktu',
    ],
    securityNote: 'Saldo XEM utama Anda tetap terpisah dan aman. Menu ini tidak memiliki akses ke kunci privat dompet.',
    icon: Dices,
    iconColor: 'text-nem-cyan',
    iconBg: 'bg-nem-cyan-dark border-nem-cyan/40',
  },
  'xym-wallet': {
    id: 'xym-wallet',
    title: 'Wallet XYM',
    subtitle: 'Dompet Symbol (XYM) generasi baru NEM',
    heading: 'Wallet XYM — Akan datang',
    description:
      'Manajemen aset Symbol (XYM), pemantauan node, riwayat transaksi, dan pengelolaan mosaik Symbol sedang disiapkan untuk rilis berikutnya.',
    highlights: [
      'Dukungan penuh jaringan Symbol Mainnet & Testnet',
      'Sinkronisasi cepat dengan node HTTPS/TLS tepercaya',
      'Terintegrasi dengan kunci dompet & pelindung layar',
    ],
    securityNote: 'Semua kredensial pemulihan Symbol nantinya disimpan terenkripsi di perangkat Anda sendiri.',
    icon: Coins,
    iconColor: 'text-nem-teal',
    iconBg: 'bg-nem-teal-dark border-nem-teal/40',
  },
  'swap-xym-xem': {
    id: 'swap-xym-xem',
    title: 'Swap XYM ke XEM',
    subtitle: 'Penukaran satu arah Symbol (XYM) ke NEM (XEM)',
    heading: 'Swap XYM ke XEM — Akan datang',
    description:
      'Fitur penukaran satu arah hanya dari Symbol (XYM) ke NEM (XEM) dengan tampilan kurs serta biaya yang jelas sebelum konfirmasi.',
    highlights: [
      'Hanya satu arah: XYM ke XEM (bukan dua arah / tidak dari XEM ke XYM)',
      'Perbandingan kurs langsung & estimasi jumlah XEM yang diterima',
      'Peringatan slippage, biaya jaringan & verifikasi alamat NEM tujuan otomatis',
    ],
    securityNote: 'Pastikan hanya menggunakan jalur swap resmi saat fitur ini aktif. Saat ini belum ada dana yang diproses.',
    icon: ArrowRight,
    iconColor: 'text-nem-teal',
    iconBg: 'bg-nem-teal-dark border-nem-teal/40',
  },
};

export const ComingSoonScreen: React.FC<{
  feature: ComingSoonFeatureId;
  onBack: () => void;
  onOpenDonate?: () => void;
}> = ({ feature, onBack, onOpenDonate }) => {
  const cfg = COMING_SOON_FEATURES[feature];
  const Icon = cfg.icon;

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
          <SectionHeader title={cfg.title} subtitle={cfg.subtitle} />
        </div>
      </div>

      <VaultCard className="text-center py-10 px-5 space-y-4 border-nem-teal/25">
        <div className={`w-20 h-20 mx-auto rounded-3xl border flex items-center justify-center ${cfg.iconBg}`}>
          <Icon className={`w-10 h-10 ${cfg.iconColor}`} />
        </div>
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-nem-gold-dark border border-nem-gold/40 text-nem-gold text-xs font-bold tracking-wide uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Akan datang</span>
          </span>
          <h3 className="text-xl font-extrabold text-vault-text pt-1">{cfg.heading}</h3>
          {feature === 'swap-xym-xem' && (
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-vault-surface border border-nem-teal/35 text-xs font-mono font-bold text-nem-teal">
              <span>XYM</span>
              <ArrowRight className="w-3.5 h-3.5" />
              <span>XEM</span>
              <span className="text-[10px] font-sans font-semibold text-vault-text-secondary">(Satu Arah)</span>
            </div>
          )}
          <p className="text-xs text-vault-text-secondary max-w-md mx-auto leading-relaxed">{cfg.description}</p>
        </div>

        <div className="text-left max-w-md mx-auto pt-3 border-t border-vault-border space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-vault-text-tertiary">
            Rencana Fitur
          </p>
          <ul className="space-y-1.5 text-xs text-vault-text-secondary list-disc list-inside">
            {cfg.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </div>

        <div className="max-w-md mx-auto p-3 rounded-xl bg-vault-surface border border-vault-border flex items-start gap-2.5 text-left">
          <ShieldCheck className="w-4 h-4 text-nem-teal shrink-0 mt-0.5" />
          <p className="text-[11px] text-vault-text-secondary leading-relaxed">{cfg.securityNote}</p>
        </div>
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
