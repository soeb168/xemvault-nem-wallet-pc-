import React, { useState } from 'react';
import { ShieldAlert, ChevronDown, ChevronUp, Wallet, Lock, NotebookPen, Flame, Copy, EyeOff } from 'lucide-react';
import { VaultCard } from './Common.tsx';

export const OfflineBackupBanner: React.FC<{
  onOpenWallets?: () => void;
  compact?: boolean;
}> = ({ onOpenWallets, compact = false }) => {
  const [showIdeas, setShowIdeas] = useState(false);

  return (
    <VaultCard className="border-nem-gold/40 bg-nem-gold-dark/25 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-nem-gold-dark border border-nem-gold/40 text-nem-gold flex items-center justify-center shrink-0 mt-0.5">
          <ShieldAlert className="w-4.5 h-4.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs font-extrabold text-nem-gold uppercase tracking-wide">
              Peringatan Keamanan: Simpan Kata Pemulihan Offline
            </p>
            <div className="flex items-center gap-1.5">
              {onOpenWallets && (
                <button
                  type="button"
                  onClick={onOpenWallets}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-nem-gold text-slate-950 text-[10px] font-bold hover:opacity-90 cursor-pointer"
                >
                  <Wallet className="w-3 h-3" />
                  <span>Kelola</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowIdeas((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-vault-surface border border-nem-gold/30 text-nem-gold text-[10px] font-semibold hover:bg-vault-elevated cursor-pointer"
              >
                <span>{showIdeas ? 'Tutup Tips' : 'Ide Simpan Aman'}</span>
                {showIdeas ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>
            </div>
          </div>
          <p className={`${compact ? 'text-[11px]' : 'text-xs'} text-vault-text-secondary leading-relaxed`}>
            Selalu catat <strong className="text-vault-text">12/24 kata pemulihan (seed phrase)</strong> dan{' '}
            <strong className="text-vault-text">kunci privat</strong> secara <strong className="text-nem-gold">offline</strong>.
            Jangan pernah memfoto, menyimpan di cloud/chat/email, atau membagikannya kepada siapa pun—termasuk tim XemVault.
          </p>
        </div>
      </div>

      {showIdeas && (
        <div className="pt-2.5 border-t border-nem-gold/25 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex items-start gap-2">
            <NotebookPen className="w-4 h-4 text-nem-teal shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-vault-text">Tulis di Kertas Tebal + Plastik Ziplock</p>
              <p className="text-vault-text-secondary">
                Catat berurutan dengan pena tahan air, lalu simpan di brankas atau laci terkunci yang kering.
              </p>
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex items-start gap-2">
            <Flame className="w-4 h-4 text-nem-gold shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-vault-text">Pelat Logam / Baja Tahan Api & Air</p>
              <p className="text-vault-text-secondary">
                Ideal untuk penyimpanan jangka panjang agar tidak rusak akibat lembap, rayap, atau kebakaran.
              </p>
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex items-start gap-2">
            <Copy className="w-4 h-4 text-nem-cyan shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-vault-text">Pisahkan di 2 Lokasi Aman</p>
              <p className="text-vault-text-secondary">
                Simpan dua salinan terpisah (mis. rumah & lokasi tepercaya keluarga) untuk mencegah kehilangan tunggal.
              </p>
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex items-start gap-2">
            <EyeOff className="w-4 h-4 text-vault-error shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-vault-text">Hindari Screenshot & Penyimpanan Online</p>
              <p className="text-vault-text-secondary">
                Jangan simpan di galeri HP, Google Drive, Notes online, atau WhatsApp/Telegram.
              </p>
            </div>
          </div>
          <div className="sm:col-span-2 p-2.5 rounded-xl bg-vault-surface border border-nem-teal/30 flex items-center gap-2">
            <Lock className="w-4 h-4 text-nem-teal shrink-0" />
            <p className="text-vault-text-secondary">
              Uji ulang kata pemulihan Anda secara berkala di tempat privat untuk memastikan tulisan masih terbaca jelas dan lengkap.
            </p>
          </div>
        </div>
      )}
    </VaultCard>
  );
};
