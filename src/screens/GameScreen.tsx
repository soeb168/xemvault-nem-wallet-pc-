import React, { useState } from 'react';
import { ArrowLeft, Gamepad2, Coffee, Sparkles } from 'lucide-react';
import { SectionHeader, VaultCard } from '../components/Common.tsx';

export const GameScreen: React.FC<{
  onBack: () => void;
  onOpenDonate?: () => void;
}> = ({ onBack, onOpenDonate }) => {
  const [hover, setHover] = useState(false);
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
          <SectionHeader title="Game" subtitle="Hiburan & ekosistem komunitas XemVault" />
        </div>
      </div>

      <VaultCard
        className="text-center py-14 px-6 space-y-4 border-nem-cyan/30"
        onClick={() => setHover((h) => !h)}
      >
        <div
          className={`w-20 h-20 mx-auto rounded-3xl bg-nem-cyan-dark/60 border border-nem-cyan/40 flex items-center justify-center transition-transform ${
            hover ? 'scale-105' : ''
          }`}
        >
          <Gamepad2 className="w-10 h-10 text-nem-cyan" />
        </div>
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-nem-gold-dark border border-nem-gold/40 text-nem-gold text-xs font-bold tracking-wide uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Akan datang</span>
          </span>
          <h3 className="text-xl font-extrabold text-vault-text pt-1">Menu Game — Akan datang</h3>
          <p className="text-xs text-vault-text-secondary max-w-md mx-auto leading-relaxed">
            Fitur mini-game komunitas dan tantangan interaktif NEM sedang disiapkan untuk pembaruan mendatang.
          </p>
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
