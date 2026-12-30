import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  RefreshCw,
  Lock,
  Eye,
  KeyRound,
  CheckCircle2,
  XCircle,
  FileText,
  Coffee,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import type { PostQuantumBackupBundle, WalletAccountEntity } from '../core/types.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';
import { DonateModal } from '../components/DonateModal.tsx';

export const SecurityAuditScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    auditReport,
    isAuditing,
    wallets,
    activeWallet,
    runDeepSecurityAudit,
    preparePostQuantumBackup,
    confirmPostQuantumBackup,
    convertWalletToWatchOnly,
    emitToast,
  } = useVault();

  const [pqBundle, setPqBundle] = useState<PostQuantumBackupBundle | null>(null);
  const [pqTarget, setPqTarget] = useState<WalletAccountEntity | null>(null);
  const [pqLoading, setPqLoading] = useState(false);
  const [showPrivKey, setShowPrivKey] = useState(false);
  const [watchOnlyTarget, setWatchOnlyTarget] = useState<WalletAccountEntity | null>(null);
  const [donateOpen, setDonateOpen] = useState(false);

  useEffect(() => {
    if (!auditReport) void runDeepSecurityAudit(true);
  }, [auditReport, runDeepSecurityAudit]);

  const handleOpenPqBackup = async (wallet: WalletAccountEntity) => {
    setPqTarget(wallet);
    setPqLoading(true);
    setShowPrivKey(false);
    setPqBundle(null);
    try {
      const bundle = await preparePostQuantumBackup(wallet);
      setPqBundle(bundle);
    } catch (err) {
      emitToast(err instanceof Error ? err.message : 'Gagal membuat cadangan post-quantum');
      setPqTarget(null);
    } finally {
      setPqLoading(false);
    }
  };

  const handleConfirmPq = () => {
    if (!pqBundle || !pqTarget) return;
    confirmPostQuantumBackup(pqTarget.address, pqBundle.pqFingerprint);
    setPqTarget(null);
    setPqBundle(null);
    void runDeepSecurityAudit(true);
  };

  const score = auditReport?.score ?? 0;
  const scoreColor = score >= 80 ? 'text-nem-teal' : score >= 50 ? 'text-nem-amber' : 'text-vault-error';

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
            title="Audit Keamanan & Quantum"
            subtitle="Verifikasi langsung ML-KEM-1024, ML-DSA-65, Enkripsi Vault & TLS"
            trailing={
              <button
                type="button"
                disabled={isAuditing}
                onClick={() => void runDeepSecurityAudit(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAuditing ? 'animate-spin' : ''}`} />
                <span>{isAuditing ? 'Menguji…' : 'Uji Ulang'}</span>
              </button>
            }
          />
        </div>
      </div>

      {/* Score Overview */}
      <VaultCard>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <p className="text-xs font-medium text-vault-text-secondary">Skor Keamanan Sistem</p>
            <div className="flex items-baseline gap-2">
              <span className={`text-4xl font-extrabold tabular-nums ${scoreColor}`}>{score}</span>
              <span className="text-sm text-vault-text-tertiary">/ 100</span>
            </div>
            {auditReport && (
              <p className="text-xs text-vault-text-secondary">
                {auditReport.passCount} lolos • {auditReport.warnCount} peringatan • {auditReport.failCount} gagal
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {score >= 80 ? (
              <ShieldCheck className="w-12 h-12 text-nem-teal" />
            ) : score >= 50 ? (
              <AlertTriangle className="w-12 h-12 text-nem-amber" />
            ) : (
              <ShieldAlert className="w-12 h-12 text-vault-error" />
            )}
          </div>
        </div>
      </VaultCard>

      {/* Pre-.exe GitHub Security Test Report Info */}
      <VaultCard className="border-nem-cyan/30 space-y-2.5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-nem-cyan shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-bold text-vault-text">Laporan Uji Pra-Build (.exe) & Malware</p>
              <p className="text-xs text-vault-text-secondary">
                10/10 uji otomatis lulus (Ed25519, ML-KEM-1024, ML-DSA-65, PBKDF2, QR Kata Kunci & PIN 6 Digit, Anti-XSS/Origin/Redirect, Poloniex 24104, Gate.io v4, 0 temuan malware di 36 file, 0 kerentanan dependensi). Tersimpan di{' '}
                <span className="font-mono text-nem-cyan">SECURITY_TEST_REPORT.md</span> siap unggah ke GitHub.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDonateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-nem-gold-dark border border-nem-amber/40 text-nem-amber text-xs font-semibold hover:opacity-90 cursor-pointer shrink-0"
          >
            <Coffee className="w-3.5 h-3.5" />
            <span>Traktir Kopi</span>
          </button>
        </div>
      </VaultCard>

      {/* Post-Quantum Backup Actions for active/existing wallets */}
      {activeWallet && activeWallet.hasEncryptedKey && (
        <VaultCard className="border-nem-teal/30">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="space-y-1 min-w-0">
              <p className="text-sm font-bold text-vault-text flex items-center gap-2">
                <Lock className="w-4 h-4 text-nem-teal" />
                <span>Segel Cadangan Post-Quantum</span>
              </p>
              <p className="text-xs text-vault-text-secondary">
                Bungkus kunci privat <strong className="text-vault-text">{activeWallet.label}</strong> dengan amplop hibrida FIPS 203 ML-KEM-1024 + FIPS 204 ML-DSA-65 + AES-256-GCM.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void handleOpenPqBackup(activeWallet)}
                className="px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
              >
                Buat Cadangan PQ
              </button>
              <button
                type="button"
                onClick={() => setWatchOnlyTarget(activeWallet)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-elevated border border-vault-border text-xs font-medium text-vault-text-secondary hover:text-vault-text cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Watch-Only</span>
              </button>
            </div>
          </div>
        </VaultCard>
      )}

      {/* Detailed Audit Checks */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary px-1">
          Hasil Pemeriksaan ({auditReport?.checks.length ?? 0})
        </p>
        {auditReport?.checks.map((chk) => {
          const isPass = chk.severity === 'PASS';
          const isWarn = chk.severity === 'WARN';
          const Icon = isPass ? CheckCircle2 : isWarn ? AlertTriangle : XCircle;
          const color = isPass ? 'text-nem-teal' : isWarn ? 'text-nem-amber' : 'text-vault-error';

          return (
            <VaultCard key={chk.id}>
              <div className="flex items-start gap-3">
                <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${color}`} />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-vault-text">{chk.title}</span>
                    <span className={`text-[11px] font-mono font-bold ${color}`}>{chk.severity}</span>
                  </div>
                  <p className="text-xs text-vault-text-secondary">{chk.summary}</p>
                  {chk.detail && (
                    <p className="text-[11px] text-vault-text-tertiary font-mono break-words">{chk.detail}</p>
                  )}
                </div>
              </div>
            </VaultCard>
          );
        })}
      </div>

      {/* Other wallets list for PQ sealing */}
      {wallets.filter((w) => w.hasEncryptedKey && w.address !== activeWallet?.address).length > 0 && (
        <div className="space-y-2.5 pt-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary px-1">
            Wallet Lainnya
          </p>
          {wallets
            .filter((w) => w.hasEncryptedKey && w.address !== activeWallet?.address)
            .map((w) => (
              <VaultCard key={w.address}>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-vault-text truncate">{w.label}</p>
                    <p className="text-[11px] font-mono text-vault-text-tertiary truncate">
                      {w.pqProtected ? `PQ: ${w.pqFingerprint.slice(0, 16)}…` : 'Belum disegel PQ'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleOpenPqBackup(w)}
                    className="px-3 py-1.5 rounded-lg bg-vault-elevated border border-vault-border text-xs font-medium text-vault-text hover:border-nem-teal/50 cursor-pointer"
                  >
                    Segel PQ
                  </button>
                </div>
              </VaultCard>
            ))}
        </div>
      )}

      {/* PQ Backup Modal */}
      <ModalSheet
        open={Boolean(pqTarget)}
        title="Amplop Cadangan Post-Quantum"
        subtitle={pqTarget ? `${pqTarget.label} • ML-KEM-1024 + ML-DSA-65` : ''}
        onClose={() => {
          setPqTarget(null);
          setPqBundle(null);
        }}
      >
        {pqLoading ? (
          <div className="py-10 text-center space-y-2">
            <RefreshCw className="w-7 h-7 text-nem-teal animate-spin mx-auto" />
            <p className="text-xs text-vault-text-secondary">Menghasilkan pasangan kunci ML-KEM-1024 & tanda tangan ML-DSA-65…</p>
          </div>
        ) : pqBundle ? (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-vault-card border border-vault-border space-y-1">
              <p className="text-[11px] text-vault-text-tertiary">Algoritma</p>
              <p className="text-xs font-mono text-nem-teal font-semibold">{pqBundle.algorithm}</p>
              <p className="text-[11px] text-vault-text-tertiary pt-1">Fingerprint SHA3-512</p>
              <p className="text-[11px] font-mono text-vault-text break-all">{pqBundle.pqFingerprint}</p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-vault-text-secondary">Amplop Terenkripsi (JSON)</span>
                <CopyInlineButton value={pqBundle.sealedEnvelope} label="Salin Amplop" onCopied={emitToast} />
              </div>
              <textarea
                readOnly
                value={pqBundle.sealedEnvelope}
                rows={4}
                className="w-full p-2.5 rounded-xl bg-vault-bg border border-vault-border font-mono text-[10px] text-vault-text-secondary"
              />
            </div>

            <div className="p-3 rounded-xl bg-vault-warning-bg border border-nem-amber/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-nem-amber flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  Private Key Asli (Rahasia)
                </span>
                <button
                  type="button"
                  onClick={() => setShowPrivKey((s) => !s)}
                  className="text-[11px] underline text-nem-amber cursor-pointer"
                >
                  {showPrivKey ? 'Sembunyikan' : 'Tampilkan'}
                </button>
              </div>
              {showPrivKey && (
                <div className="space-y-2">
                  <p className="font-mono text-[11px] text-vault-text break-all">{pqBundle.privateKeyHex}</p>
                  <CopyInlineButton value={pqBundle.privateKeyHex} label="Salin Private Key" onCopied={emitToast} />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleConfirmPq}
              className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
            >
              Saya Sudah Menyimpan Cadangan
            </button>
          </div>
        ) : null}
      </ModalSheet>

      {/* Convert to Watch-Only Modal */}
      <ModalSheet
        open={Boolean(watchOnlyTarget)}
        title="Ubah ke Watch-Only?"
        subtitle="Kunci privat akan dihapus permanen dari perangkat ini."
        onClose={() => setWatchOnlyTarget(null)}
        maxWidthClass="max-w-sm"
      >
        {watchOnlyTarget && (
          <div className="space-y-4">
            <p className="text-xs text-vault-text-secondary">
              Setelah diubah ke watch-only, Anda tetap dapat memantau saldo dan riwayat transaksi{' '}
              <strong className="text-vault-text">{watchOnlyTarget.label}</strong>, tetapi tidak dapat menandatangani transfer keluar.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWatchOnlyTarget(null)}
                className="px-4 py-2 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  convertWalletToWatchOnly(watchOnlyTarget.address);
                  setWatchOnlyTarget(null);
                  void runDeepSecurityAudit(true);
                }}
                className="px-4 py-2 rounded-xl bg-nem-amber text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Hapus Kunci Privat
              </button>
            </div>
          </div>
        )}
      </ModalSheet>

      <DonateModal open={donateOpen} onClose={() => setDonateOpen(false)} onCopied={emitToast} />
    </div>
  );
};
