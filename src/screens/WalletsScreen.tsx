import React, { useState } from 'react';
import {
  ArrowLeft,
  Plus,
  ShieldCheck,
  Eye,
  Trash2,
  Pencil,
  Check,
  X,
  Wallet,
  QrCode,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import type { WalletAccountEntity } from '../core/types.ts';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { priceInCurrency } from '../core/network/marketAndUtils.ts';
import { WorldCatalog } from '../core/i18n/worldCatalog.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';
import { AddWalletModal } from '../components/AddWalletModal.tsx';
import { ExportWalletQrModal } from '../components/ExportWalletQrModal.tsx';
import { OfflineBackupBanner } from '../components/OfflineBackupBanner.tsx';

export const WalletsScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    wallets,
    activeWallet,
    preferences,
    market,
    switchWallet,
    renameWallet,
    deleteWallet,
    addWalletWithSecurity,
    emitToast,
  } = useVault();

  const [addOpen, setAddOpen] = useState(false);
  const [addInitialStep, setAddInitialStep] = useState<'choose' | 'import_qr'>('choose');
  const [editingAddr, setEditingAddr] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [confirmDeleteAddr, setConfirmDeleteAddr] = useState<string | null>(null);
  const [exportQrWallet, setExportQrWallet] = useState<WalletAccountEntity | null>(null);

  const totalMicro = wallets.reduce((sum, w) => sum + w.balanceMicro, 0);
  const fiatPrice = priceInCurrency(market, preferences.fiatCurrencyCode);
  const totalFiat = fiatPrice > 0 ? (totalMicro / 1_000_000) * fiatPrice : 0;

  const startRename = (addr: string, current: string) => {
    setEditingAddr(addr);
    setEditLabel(current);
  };

  const commitRename = () => {
    if (!editingAddr) return;
    const res = renameWallet(editingAddr, editLabel);
    if (res.ok) setEditingAddr(null);
    else emitToast(res.message);
  };

  const targetDelete = wallets.find((w) => w.address === confirmDeleteAddr) || null;

  return (
    <div className="space-y-5">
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
            title="Manajemen Wallet"
            subtitle={`${wallets.length} wallet tersimpan di perangkat ini`}
            trailing={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target =
                      (activeWallet?.hasEncryptedKey && activeWallet?.encryptedPrivateKey ? activeWallet : null) ||
                      wallets.find((w) => w.hasEncryptedKey && w.encryptedPrivateKey) ||
                      null;
                    if (target) {
                      setExportQrWallet(target);
                    } else {
                      emitToast('Belum ada wallet terenkripsi untuk dibuatkan barcode QR impor ke HP.');
                    }
                  }}
                  title="Tampilkan barcode QR untuk scan & impor wallet ke HP"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-card border border-nem-teal/40 text-nem-teal font-semibold text-xs hover:bg-nem-teal-dark cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  <span>QR ke HP</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddInitialStep('choose');
                    setAddOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah</span>
                </button>
              </div>
            }
          />
        </div>
      </div>

      {/* Combined portfolio summary */}
      <VaultCard className="relative overflow-hidden">
        <div className="space-y-1">
          <p className="text-xs font-medium text-vault-text-secondary">Total Saldo Gabungan ({wallets.length} wallet)</p>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-3xl font-extrabold text-vault-text tabular-nums">
              {NemAddressValidator.formatMicroXem(totalMicro)}
            </span>
            <span className="text-sm font-bold text-nem-teal">XEM</span>
          </div>
          {totalFiat > 0 && (
            <p className="text-xs text-vault-text-secondary tabular-nums">
              ≈ {WorldCatalog.formatFiatAmount(totalFiat, preferences.fiatCurrencyCode)}
            </p>
          )}
        </div>
      </VaultCard>

      <OfflineBackupBanner />

      {wallets.length === 0 ? (
        <VaultCard className="text-center py-10 space-y-3">
          <Wallet className="w-10 h-10 text-vault-text-tertiary mx-auto" />
          <p className="text-sm font-semibold text-vault-text">Belum ada wallet tersimpan</p>
          <p className="text-xs text-vault-text-secondary max-w-xs mx-auto">
            Buat wallet baru dengan perlindungan Quantum ML-KEM-1024 + ML-DSA-65, pulihkan dari frasa mnemonic, atau impor NanoWallet QR.
          </p>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat / Impor Wallet</span>
          </button>
        </VaultCard>
      ) : (
        <div className="space-y-3">
          {wallets.map((w) => {
            const isActive = activeWallet?.address === w.address;
            const isEditing = editingAddr === w.address;
            const wFiat = fiatPrice > 0 ? (w.balanceMicro / 1_000_000) * fiatPrice : 0;

            return (
              <VaultCard
                key={w.address}
                className={isActive ? 'border-nem-teal/60 bg-vault-elevated/60' : ''}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      {isEditing ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-vault-bg border border-nem-teal text-sm text-vault-text focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={commitRename}
                            className="p-1.5 rounded-lg bg-nem-teal text-slate-950 cursor-pointer"
                            aria-label="Simpan"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingAddr(null)}
                            className="p-1.5 rounded-lg bg-vault-card border border-vault-border text-vault-text-secondary cursor-pointer"
                            aria-label="Batal"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-base font-bold text-vault-text truncate">{w.label}</span>
                          {isActive && (
                            <span className="text-[11px] font-semibold text-nem-teal">• Aktif</span>
                          )}
                          <span className="text-[11px] font-mono text-vault-text-tertiary">{w.network}</span>
                        </div>
                      )}

                      <p className="font-mono text-xs text-vault-text-secondary break-all">
                        {NemAddressValidator.formatAddress(w.address)}
                      </p>

                      <div className="flex items-center gap-3 text-[11px] pt-0.5 flex-wrap">
                        {w.hasEncryptedKey ? (
                          <span className="inline-flex items-center gap-1 text-nem-teal">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>{w.pqProtected ? 'Quantum Protected' : 'Kunci Terenkripsi'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-nem-gold">
                            <Eye className="w-3.5 h-3.5" />
                            <span>Watch-Only</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-base font-bold text-vault-text tabular-nums">
                        {NemAddressValidator.formatMicroXem(w.balanceMicro)} XEM
                      </p>
                      {wFiat > 0 && (
                        <p className="text-[11px] text-vault-text-secondary tabular-nums">
                          {WorldCatalog.formatFiatAmount(wFiat, preferences.fiatCurrencyCode)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-vault-border flex-wrap">
                    <div className="flex items-center gap-2">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            switchWallet(w.address);
                            emitToast(`Wallet aktif diganti ke ${w.label}`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-nem-teal text-slate-950 text-xs font-semibold hover:opacity-90 cursor-pointer"
                        >
                          Jadikan Aktif
                        </button>
                      )}
                      <CopyInlineButton value={w.address} label="Salin Alamat" onCopied={emitToast} />
                      {w.hasEncryptedKey && w.encryptedPrivateKey && (
                        <button
                          type="button"
                          onClick={() => setExportQrWallet(w)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-vault-card border border-nem-teal/40 text-nem-teal text-xs font-semibold hover:bg-nem-teal-dark cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR ke HP</span>
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => startRename(w.address, w.label)}
                        className="p-2 rounded-lg bg-vault-card border border-vault-border text-vault-text-secondary hover:text-vault-text cursor-pointer"
                        aria-label="Ubah nama"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAddr(w.address)}
                        className="p-2 rounded-lg bg-vault-card border border-vault-border text-vault-error hover:bg-vault-error-bg cursor-pointer"
                        aria-label="Hapus wallet"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </VaultCard>
            );
          })}
        </div>
      )}

      <AddWalletModal
        open={addOpen}
        defaultNetwork={preferences.selectedNetwork}
        initialStep={addInitialStep}
        onClose={() => setAddOpen(false)}
        onSubmit={addWalletWithSecurity}
        onNotify={emitToast}
      />

      <ExportWalletQrModal
        wallet={exportQrWallet}
        onClose={() => setExportQrWallet(null)}
        onNotify={emitToast}
      />

      <ModalSheet
        open={Boolean(targetDelete)}
        title="Hapus Wallet dari Perangkat?"
        subtitle="Tindakan ini tidak dapat dibatalkan."
        onClose={() => setConfirmDeleteAddr(null)}
        maxWidthClass="max-w-sm"
      >
        {targetDelete && (
          <div className="space-y-4">
            <p className="text-xs text-vault-text-secondary">
              Pastikan Anda sudah mencadangkan frasa mnemonic atau private key untuk{' '}
              <strong className="text-vault-text">{targetDelete.label}</strong> (
              <span className="font-mono">{NemAddressValidator.shortenAddress(targetDelete.address)}</span>).
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteAddr(null)}
                className="px-4 py-2 rounded-xl bg-vault-card border border-vault-border text-xs font-medium text-vault-text cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  deleteWallet(targetDelete.address);
                  setConfirmDeleteAddr(null);
                }}
                className="px-4 py-2 rounded-xl bg-vault-error text-white text-xs font-semibold cursor-pointer"
              >
                Hapus Permanen
              </button>
            </div>
          </div>
        )}
      </ModalSheet>
    </div>
  );
};
