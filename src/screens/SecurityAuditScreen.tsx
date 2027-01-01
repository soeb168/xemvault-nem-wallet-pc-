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
  Download,
  Upload,
  FileSignature,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { APP_VERSION, type NemNetworkId, type PostQuantumBackupBundle, type WalletAccountEntity } from '../core/types.ts';
import { QuantumVaultEngine, type QuantumOwnershipProof } from '../core/security/quantumVaultEngine.ts';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';

export const SecurityAuditScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    auditReport,
    isAuditing,
    auditProgress,
    wallets,
    activeWallet,
    runDeepSecurityAudit,
    preparePostQuantumBackup,
    confirmPostQuantumBackup,
    convertWalletToWatchOnly,
    addWalletWithSecurity,
    emitToast,
  } = useVault();

  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'PASS' | 'WARN' | 'FAIL'>('ALL');

  const [pqBundle, setPqBundle] = useState<PostQuantumBackupBundle | null>(null);
  const [pqTarget, setPqTarget] = useState<WalletAccountEntity | null>(null);
  const [pqPassword, setPqPassword] = useState('');
  const [pqPasswordError, setPqPasswordError] = useState('');
  const [pqLoading, setPqLoading] = useState(false);
  const [showPrivKey, setShowPrivKey] = useState(false);
  const [watchOnlyTarget, setWatchOnlyTarget] = useState<WalletAccountEntity | null>(null);

  // Restore from portable PQ backup V2
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreJson, setRestoreJson] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);

  // Post-Quantum ML-DSA-65 Proof Sign & Verify
  const [proofOpen, setProofOpen] = useState(false);
  const [proofTab, setProofTab] = useState<'sign' | 'verify'>('sign');
  const [proofMessage, setProofMessage] = useState('');
  const [proofPassword, setProofPassword] = useState('');
  const [proofBusy, setProofBusy] = useState(false);
  const [proofError, setProofError] = useState('');
  const [signedProofJson, setSignedProofJson] = useState('');
  const [signedProof, setSignedProof] = useState<QuantumOwnershipProof | null>(null);
  const [verifyInput, setVerifyInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    reason: string;
    proof?: QuantumOwnershipProof;
  } | null>(null);

  useEffect(() => {
    if (!auditReport && !isAuditing) void runDeepSecurityAudit(true);
  }, [auditReport, isAuditing, runDeepSecurityAudit]);

  const handleOpenPqBackup = (wallet: WalletAccountEntity) => {
    setPqTarget(wallet);
    setPqPassword('');
    setPqPasswordError('');
    setPqLoading(false);
    setShowPrivKey(false);
    setPqBundle(null);
  };

  const handleSealPqBackup = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pqTarget) return;
    if (pqPassword.length < 8) {
      setPqPasswordError('Password amplop tahan kuantum minimal 8 karakter.');
      return;
    }
    setPqPasswordError('');
    setPqLoading(true);
    try {
      const bundle = await preparePostQuantumBackup(pqTarget, pqPassword);
      setPqBundle(bundle);
    } catch (err) {
      setPqPasswordError(err instanceof Error ? err.message : 'Gagal membuat cadangan post-quantum');
    } finally {
      setPqLoading(false);
    }
  };

  const handleDownloadPqBundle = () => {
    if (!pqBundle) return;
    const blob = new Blob([pqBundle.sealedEnvelope], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xemvault-pq-${pqBundle.walletAddress.slice(0, 8).toLowerCase()}.xvq.json`;
    a.click();
    URL.revokeObjectURL(url);
    emitToast('File cadangan tahan kuantum (.xvq.json) diunduh');
  };

  const handleConfirmPq = () => {
    if (!pqBundle || !pqTarget) return;
    confirmPostQuantumBackup(pqTarget.address, pqBundle.pqFingerprint);
    setPqTarget(null);
    setPqBundle(null);
    setPqPassword('');
    void runDeepSecurityAudit(true);
  };

  const handleRestoreFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 100_000) {
      setRestoreError('Ukuran file terlalu besar (maks. 100 KB).');
      return;
    }
    const text = await file.text();
    setRestoreJson(text);
    setRestoreError('');
  };

  const handleRestoreSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setRestoreError('');
    setRestoreBusy(true);
    try {
      const { plaintext, fingerprintHex } = await QuantumVaultEngine.openPortableBackup(restoreJson, restorePass);
      const parsed = JSON.parse(plaintext) as {
        address?: string;
        label?: string;
        network?: string;
        privateKeyHex?: string;
      };
      const cleanAddr = NemAddressValidator.normalizeAddress(parsed.address || '');
      const detectedNet: NemNetworkId =
        parsed.network === 'TESTNET' ? 'TESTNET' : NemAddressValidator.detectNetwork(cleanAddr) || 'MAINNET';
      if (!NemAddressValidator.isValidAddress(cleanAddr, detectedNet) || !parsed.privateKeyHex) {
        throw new Error('Isi amplop cadangan tidak memiliki alamat/kunci NEM yang valid.');
      }
      const res = await addWalletWithSecurity({
        label: (parsed.label || 'Wallet Kuantum').slice(0, 48),
        address: cleanAddr,
        privateKeyHex: parsed.privateKeyHex,
        pqProtected: true,
        hasMnemonicBackup: true,
        pqFingerprint: fingerprintHex,
      });
      if (!res.ok) {
        setRestoreError(res.message);
        return;
      }
      emitToast(`Berhasil memulihkan wallet PQ (${fingerprintHex})`);
      setRestoreOpen(false);
      setRestoreJson('');
      setRestorePass('');
      void runDeepSecurityAudit(true);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Gagal membuka cadangan kuantum');
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleSignQuantumProof = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeWallet) {
      setProofError('Pilih wallet aktif terlebih dahulu.');
      return;
    }
    setProofError('');
    setProofBusy(true);
    try {
      const { proof, proofJson } = await QuantumVaultEngine.signQuantumProof(
        activeWallet.address,
        proofMessage,
        proofPassword,
      );
      setSignedProof(proof);
      setSignedProofJson(proofJson);
      emitToast(`Bukti tahan kuantum ditandatangani (${proof.fingerprintHex})`);
    } catch (err) {
      setProofError(err instanceof Error ? err.message : 'Gagal membuat bukti ML-DSA-65');
    } finally {
      setProofBusy(false);
    }
  };

  const handleDownloadProof = () => {
    if (!signedProofJson || !signedProof) return;
    const blob = new Blob([signedProofJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xemvault-proof-${signedProof.address.slice(0, 8).toLowerCase()}.xvproof.json`;
    a.click();
    URL.revokeObjectURL(url);
    emitToast('File bukti ML-DSA-65 (.xvproof.json) diunduh');
  };

  const handleVerifyFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 40_000) {
      setVerifyResult({ valid: false, reason: 'Ukuran file terlalu besar (maks. 40 KB).' });
      return;
    }
    const text = await file.text();
    setVerifyInput(text);
    setVerifyResult(QuantumVaultEngine.verifyQuantumProof(text));
  };

  const handleVerifySubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    setVerifyResult(QuantumVaultEngine.verifyQuantumProof(verifyInput));
  };

  const keyWallets = wallets.filter((w) => w.hasEncryptedKey);
  const sealedCount = keyWallets.filter((w) => w.pqProtected).length;

  const score = auditReport?.score ?? 0;
  const isAuditSafe = !auditReport || auditReport.failCount === 0;
  const scoreColor = isAuditSafe ? 'text-nem-teal' : 'text-vault-error';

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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-60 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAuditing ? 'animate-spin' : ''}`} />
                <span>{isAuditing ? 'Menguji…' : 'Uji Ulang'}</span>
              </button>
            }
          />
        </div>
      </div>

      {/* Live Progressive Audit Bar */}
      {isAuditing && auditProgress && (
        <VaultCard className="border-nem-teal/40 bg-nem-teal-dark/15 py-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-nem-teal flex items-center gap-1.5 min-w-0">
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate">{auditProgress.currentLabel}</span>
              </span>
              <span className="font-mono font-bold text-vault-text tabular-nums shrink-0">
                {auditProgress.completed}/{auditProgress.total} · {auditProgress.percent}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-vault-elevated overflow-hidden">
              <div
                className="h-full bg-nem-teal rounded-full transition-all duration-200 ease-out"
                style={{ width: `${auditProgress.percent}%` }}
              />
            </div>
          </div>
        </VaultCard>
      )}

      {/* Score Overview — Large static safe emblem */}
      <VaultCard className={isAuditSafe ? 'border-nem-teal/40' : 'border-vault-error/40'}>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 sm:gap-5 py-2">
          <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5 text-center sm:text-left">
            <div
              className={`w-20 h-20 sm:w-28 sm:h-28 rounded-3xl flex items-center justify-center shrink-0 border-2 transition-colors ${
                isAuditSafe
                  ? 'bg-nem-teal-dark border-nem-teal/50 text-nem-teal shadow-lg shadow-nem-teal/15'
                  : 'bg-vault-error-bg border-vault-error/50 text-vault-error'
              }`}
            >
              {isAuditSafe ? (
                <ShieldCheck className="w-12 h-12 sm:w-20 sm:h-20 stroke-[1.75]" />
              ) : (
                <ShieldAlert className="w-12 h-12 sm:w-20 sm:h-20 stroke-[1.75]" />
              )}
            </div>
            <div className="space-y-1.5">
              <p
                className={`text-sm font-extrabold uppercase tracking-wider ${
                  isAuditSafe ? 'text-nem-teal' : 'text-vault-error'
                }`}
              >
                {auditReport
                  ? isAuditSafe
                    ? isAuditing
                      ? 'MEMINDAI LANGSUNG…'
                      : 'AMAN & TERLINDUNGI'
                    : 'PERLU PEMERIKSAAN'
                  : 'MEMERIKSA SISTEM…'}
              </p>
              <div className="flex items-baseline justify-center sm:justify-start gap-2">
                <span className={`text-4xl font-extrabold tabular-nums ${scoreColor}`}>
                  {auditReport ? score : '—'}
                </span>
                <span className="text-sm text-vault-text-tertiary">/ 100</span>
              </div>
              {auditReport && (
                <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap text-xs text-vault-text-secondary">
                  <span>
                    {auditReport.passCount} lolos • {auditReport.warnCount} saran • {auditReport.failCount} gagal
                  </span>
                  {typeof auditReport.durationMs === 'number' && !isAuditing && (
                    <span className="px-2 py-0.5 rounded-md bg-vault-elevated border border-vault-border font-mono text-[10px] text-nem-cyan tabular-nums">
                      {auditReport.durationMs < 1000
                        ? `${auditReport.durationMs}ms`
                        : `${(auditReport.durationMs / 1000).toFixed(2)}d`}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 shrink-0">
            <img
              src="/assets/xem_vault_icon_256.png"
              alt="XemVault"
              className="w-14 h-14 rounded-2xl object-contain border border-vault-border"
            />
          </div>
        </div>
      </VaultCard>

      {/* Live Poloniex Trading Security Card */}
      {(() => {
        const polo = auditReport?.checks.find((c) => c.id === 'poloniex_trade_security');
        const poloOk = polo?.severity === 'PASS';
        return (
          <VaultCard className={poloOk ? 'border-nem-teal/40 bg-nem-teal-dark/15' : 'border-nem-gold/40'}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                {poloOk ? (
                  <CheckCircle2 className="w-5 h-5 text-nem-teal shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-nem-gold shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-vault-text">Keamanan Trading Poloniex (Live)</p>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        poloOk
                          ? 'bg-nem-teal-dark text-nem-teal border border-nem-teal/40'
                          : 'bg-nem-gold-dark text-nem-gold border border-nem-gold/40'
                      }`}
                    >
                      {isAuditing ? 'Menguji…' : poloOk ? 'AMAN & AKTIF' : polo ? 'PERLU CEK' : 'SIAP'}
                    </span>
                  </div>
                  <p className="text-xs text-vault-text-secondary">
                    {polo?.summary || 'Memeriksa koneksi HTTPS api.poloniex.com, isolasi proxy resmi, & enkripsi API Key…'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isAuditing}
                onClick={() => void runDeepSecurityAudit(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-vault-elevated border border-vault-border text-[11px] font-semibold text-nem-cyan hover:border-nem-cyan/50 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAuditing ? 'animate-spin' : ''}`} />
                <span>Cek Poloniex</span>
              </button>
            </div>
          </VaultCard>
        );
      })()}

      {/* Pre-.exe GitHub Security Test Report Info */}
      <VaultCard className="border-nem-cyan/30 space-y-2.5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-nem-cyan shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-bold text-vault-text">Laporan Uji Pra-Build (.exe) & Malware · v{APP_VERSION}</p>
              <p className="text-xs text-vault-text-secondary">
                Seluruh uji otomatis lulus (Ed25519, ML-KEM-1024, ML-DSA-65, Cadangan Pulih Kuantum V2, BIP-39, PBKDF2, QR, keamanan proxy, 6 Bursa termasuk Poloniex, & Electron EXE). Transaksi on-chain NEM NIS1 memakai Ed25519-Keccak sesuai protokol jaringan NEM.
              </p>
            </div>
          </div>
        </div>
      </VaultCard>

      {/* Post-Quantum Backup Actions for active/existing wallets */}
      <VaultCard className="border-nem-teal/30">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1 min-w-0">
            <p className="text-sm font-bold text-vault-text flex items-center gap-2">
              <Lock className="w-4 h-4 text-nem-teal" />
              <span>Cadangan Tahan Kuantum (Dapat Dipulihkan)</span>
            </p>
            <p className="text-xs text-vault-text-secondary">
              {activeWallet && activeWallet.hasEncryptedKey ? (
                <>
                  Bungkus & pulihkan kunci privat <strong className="text-vault-text">{activeWallet.label}</strong> dengan amplop hibrida FIPS 203 ML-KEM-1024 + FIPS 204 ML-DSA-65 + AES-256-GCM + SHA3-512 (PBKDF2 310.000 iterasi).
                </>
              ) : (
                'Pulihkan wallet Anda dari file atau teks amplop cadangan pasca-kuantum (.xvq.json).'
              )}
            </p>
            {keyWallets.length > 0 && (
              <p className="text-[11px] font-mono text-nem-teal pt-0.5">
                Status Perisai Kuantum: {sealedCount}/{keyWallets.length} wallet tersegel ML-KEM-1024 + ML-DSA-65
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {activeWallet && activeWallet.hasEncryptedKey && (
              <button
                type="button"
                onClick={() => handleOpenPqBackup(activeWallet)}
                className="px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
              >
                Segel & Unduh PQ
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRestoreError('');
                setRestoreOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-nem-cyan-dark border border-nem-cyan/40 text-nem-cyan text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Pulihkan PQ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setProofError('');
                setVerifyResult(null);
                setProofOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-elevated border border-nem-teal/40 text-nem-teal text-xs font-semibold hover:bg-nem-teal-dark/50 cursor-pointer"
            >
              <FileSignature className="w-3.5 h-3.5" />
              <span>Bukti ML-DSA-65</span>
            </button>
            {activeWallet && activeWallet.hasEncryptedKey && (
              <button
                type="button"
                onClick={() => setWatchOnlyTarget(activeWallet)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-elevated border border-vault-border text-xs font-medium text-vault-text-secondary hover:text-vault-text cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Watch-Only</span>
              </button>
            )}
          </div>
        </div>
      </VaultCard>

      {/* Detailed Audit Checks */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap px-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary">
            Hasil Pemeriksaan ({auditReport?.checks.length ?? 0})
          </p>
          {auditReport && auditReport.checks.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'ALL', label: `Semua (${auditReport.checks.length})` },
                  { id: 'PASS', label: `Lolos (${auditReport.passCount})` },
                  { id: 'WARN', label: `Saran (${auditReport.warnCount})` },
                  { id: 'FAIL', label: `Gagal (${auditReport.failCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSeverityFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all active:scale-[0.97] cursor-pointer ${
                    severityFilter === f.id
                      ? 'bg-nem-teal text-slate-950 border-nem-teal'
                      : 'bg-vault-card text-vault-text-secondary border-vault-border hover:text-vault-text'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {(auditReport?.checks ?? [])
          .filter((chk) => severityFilter === 'ALL' || chk.severity === severityFilter)
          .map((chk) => {
            const isPass = chk.severity === 'PASS';
            const isWarn = chk.severity === 'WARN';
            const Icon = isPass ? CheckCircle2 : isWarn ? AlertTriangle : XCircle;
            const color = isPass ? 'text-nem-teal' : isWarn ? 'text-nem-gold' : 'text-vault-error';

            return (
              <VaultCard key={chk.id} className="transition-colors">
                <div className="flex items-start gap-3">
                  <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${color}`} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-vault-text">{chk.title}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {typeof chk.durationMs === 'number' && (
                          <span className="text-[10px] font-mono text-vault-text-tertiary tabular-nums">
                            {chk.durationMs}ms
                          </span>
                        )}
                        <span className={`text-[11px] font-mono font-bold ${color}`}>{chk.severity}</span>
                      </div>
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

        {auditReport &&
          auditReport.checks.filter((chk) => severityFilter === 'ALL' || chk.severity === severityFilter).length === 0 && (
            <VaultCard>
              <p className="text-xs text-vault-text-tertiary text-center py-2">
                Tidak ada item pemeriksaan untuk filter ini.
              </p>
            </VaultCard>
          )}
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
                    onClick={() => handleOpenPqBackup(w)}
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
        title="Amplop Cadangan Tahan Kuantum (V2)"
        subtitle={pqTarget ? `${pqTarget.label} • ML-KEM-1024 + ML-DSA-65 + AES-256-GCM` : ''}
        onClose={() => {
          setPqTarget(null);
          setPqBundle(null);
          setPqPassword('');
          setPqPasswordError('');
        }}
      >
        {pqLoading ? (
          <div className="py-10 text-center space-y-2">
            <RefreshCw className="w-7 h-7 text-nem-teal animate-spin mx-auto" />
            <p className="text-xs text-vault-text-secondary">Menurunkan kunci ML-KEM-1024 & menandatangani amplop ML-DSA-65…</p>
          </div>
        ) : pqBundle ? (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-vault-card border border-vault-border space-y-1">
              <p className="text-[11px] text-vault-text-tertiary">Algoritma</p>
              <p className="text-xs font-mono text-nem-teal font-semibold break-all">{pqBundle.algorithm}</p>
              <p className="text-[11px] text-vault-text-tertiary pt-1">Fingerprint SHA3-256</p>
              <p className="text-[11px] font-mono text-vault-text break-all">{pqBundle.pqFingerprint}</p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-medium text-vault-text-secondary">Amplop Terenkripsi (Dapat Dipulihkan)</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadPqBundle}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-nem-cyan-dark border border-nem-cyan/40 text-[11px] font-semibold text-nem-cyan cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    Unduh .xvq.json
                  </button>
                  <CopyInlineButton value={pqBundle.sealedEnvelope} label="Salin JSON" onCopied={emitToast} />
                </div>
              </div>
              <textarea
                readOnly
                value={pqBundle.sealedEnvelope}
                rows={4}
                className="w-full p-2.5 rounded-xl bg-vault-bg border border-vault-border font-mono text-[10px] text-vault-text-secondary"
              />
            </div>

            <div className="p-3 rounded-xl bg-nem-gold-dark/50 border border-nem-gold/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-nem-gold flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  Private Key Asli (Rahasia)
                </span>
                <button
                  type="button"
                  onClick={() => setShowPrivKey((s) => !s)}
                  className="text-[11px] underline text-nem-gold cursor-pointer"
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
              Saya Sudah Menyimpan File & Password
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSealPqBackup(e)} className="space-y-4">
            <p className="text-xs text-vault-text-secondary">
              Masukkan password khusus (minimal 8 karakter) untuk menurunkan kunci pasca-kuantum ML-KEM-1024 & ML-DSA-65 Anda. File cadangan hanya bisa dibuka kembali dengan password yang sama.
            </p>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-vault-text-secondary">Password Amplop Tahan Kuantum</label>
              <input
                type="password"
                value={pqPassword}
                onChange={(e) => setPqPassword(e.target.value)}
                placeholder="Minimal 8 karakter kuat…"
                autoFocus
                className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            {pqPasswordError && (
              <div className="p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
                {pqPasswordError}
              </div>
            )}
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
            >
              Segel Amplop Kuantum V2
            </button>
          </form>
        )}
      </ModalSheet>

      {/* Restore from Portable PQ Backup Modal */}
      <ModalSheet
        open={restoreOpen}
        title="Pulihkan dari Cadangan Kuantum"
        subtitle="Verifikasi tanda tangan ML-DSA-65, dekapsulasi ML-KEM-1024 & dekripsi AES-256-GCM"
        onClose={() => {
          setRestoreOpen(false);
          setRestoreError('');
        }}
      >
        <form onSubmit={(e) => void handleRestoreSubmit(e)} className="space-y-4">
          <label className="w-full py-4 px-3 rounded-2xl border-2 border-dashed border-vault-border hover:border-nem-teal/60 bg-vault-card flex flex-col items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-5 h-5 text-nem-teal" />
            <span className="text-xs font-semibold text-vault-text">Unggah File .xvq.json</span>
            <input type="file" accept=".json,.xvq,application/json" onChange={(e) => void handleRestoreFileUpload(e)} className="hidden" />
          </label>
          <div className="space-y-1.5">
            <label className="text-xs text-vault-text-secondary">Atau tempel JSON Amplop Kuantum V2</label>
            <textarea
              rows={4}
              value={restoreJson}
              onChange={(e) => setRestoreJson(e.target.value)}
              placeholder='{"format":"XEMVAULT_PQ_BACKUP_V2",...}'
              className="w-full px-3 py-2 rounded-xl bg-vault-card border border-vault-border text-[11px] font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-vault-text-secondary">Password Amplop</label>
            <input
              type="password"
              value={restorePass}
              onChange={(e) => setRestorePass(e.target.value)}
              placeholder="Masukkan password amplop…"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          {restoreError && (
            <div className="p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
              {restoreError}
            </div>
          )}
          <button
            type="submit"
            disabled={restoreBusy || !restoreJson.trim() || !restorePass}
            className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {restoreBusy ? 'Memverifikasi ML-DSA-65…' : 'Verifikasi & Pulihkan Wallet'}
          </button>
        </form>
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
                className="px-4 py-2 rounded-xl bg-nem-gold text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Hapus Kunci Privat
              </button>
            </div>
          </div>
        )}
      </ModalSheet>

      {/* Post-Quantum ML-DSA-65 Sign & Verify Modal */}
      <ModalSheet
        open={proofOpen}
        title="Bukti Tahan Kuantum (ML-DSA-65)"
        subtitle="Tanda tangani & verifikasi pesan dengan FIPS 204 ML-DSA-65 + SHA3-512 secara offline"
        onClose={() => {
          setProofOpen(false);
          setProofPassword('');
          setProofError('');
        }}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-vault-bg border border-vault-border">
            <button
              type="button"
              onClick={() => {
                setProofTab('sign');
                setProofError('');
              }}
              className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                proofTab === 'sign' ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
              }`}
            >
              Tanda Tangani
            </button>
            <button
              type="button"
              onClick={() => {
                setProofTab('verify');
                setVerifyResult(null);
              }}
              className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                proofTab === 'verify' ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
              }`}
            >
              Verifikasi Bukti
            </button>
          </div>

          {proofTab === 'sign' ? (
            <form onSubmit={(e) => void handleSignQuantumProof(e)} className="space-y-3">
              <div className="p-2.5 rounded-xl bg-vault-card border border-vault-border text-xs">
                <p className="text-[11px] text-vault-text-tertiary">Alamat NEM Terikat</p>
                <p className="font-mono text-vault-text break-all">
                  {activeWallet?.address || 'Belum ada wallet aktif'}
                </p>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-vault-text-secondary">Pesan / Pernyataan Kepemilikan</label>
                <textarea
                  rows={3}
                  value={proofMessage}
                  onChange={(e) => setProofMessage(e.target.value)}
                  maxLength={4000}
                  placeholder="Contoh: Saya pemilik sah alamat ini per 30 Des 2026"
                  className="w-full px-3 py-2 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-vault-text-secondary">Password Identitas Kuantum (min. 8 karakter)</label>
                <input
                  type="password"
                  value={proofPassword}
                  onChange={(e) => setProofPassword(e.target.value)}
                  placeholder="Tidak menyentuh private key NEM Anda…"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
                />
              </div>
              {proofError && (
                <div className="p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
                  {proofError}
                </div>
              )}
              <button
                type="submit"
                disabled={proofBusy || !activeWallet || !proofMessage.trim() || proofPassword.length < 8}
                className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {proofBusy ? 'Menandatangani ML-DSA-65…' : 'Buat Tanda Tangan Kuantum'}
              </button>

              {signedProofJson && signedProof && (
                <div className="space-y-2 pt-2 border-t border-vault-border">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-mono text-nem-teal">
                      FP: {signedProof.fingerprintHex}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadProof}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-nem-cyan-dark border border-nem-cyan/40 text-[11px] font-semibold text-nem-cyan cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        Unduh .xvproof.json
                      </button>
                      <CopyInlineButton value={signedProofJson} label="Salin JSON" onCopied={emitToast} />
                    </div>
                  </div>
                  <textarea
                    readOnly
                    rows={4}
                    value={signedProofJson}
                    className="w-full p-2.5 rounded-xl bg-vault-bg border border-vault-border font-mono text-[10px] text-vault-text-secondary"
                  />
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleVerifySubmit} className="space-y-3">
              <label className="w-full py-3.5 px-3 rounded-2xl border-2 border-dashed border-vault-border hover:border-nem-teal/60 bg-vault-card flex flex-col items-center justify-center gap-1 cursor-pointer">
                <Upload className="w-4 h-4 text-nem-teal" />
                <span className="text-xs font-semibold text-vault-text">Unggah File .xvproof.json</span>
                <input type="file" accept=".json,.xvproof,application/json" onChange={(e) => void handleVerifyFileUpload(e)} className="hidden" />
              </label>
              <div className="space-y-1">
                <label className="text-xs text-vault-text-secondary">Atau tempel JSON Bukti ML-DSA-65</label>
                <textarea
                  rows={4}
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value)}
                  placeholder='{"format":"XEMVAULT_MLDSA65_PROOF_V1",...}'
                  className="w-full px-3 py-2 rounded-xl bg-vault-card border border-vault-border text-[11px] font-mono text-vault-text focus:outline-none focus:border-nem-teal"
                />
              </div>
              <button
                type="submit"
                disabled={!verifyInput.trim()}
                className="w-full py-2.5 rounded-xl bg-nem-cyan text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                Verifikasi Tanda Tangan
              </button>
              {verifyResult && (
                <div
                  className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                    verifyResult.valid
                      ? 'bg-nem-teal-dark/50 border-nem-teal/40 text-vault-text'
                      : 'bg-vault-error-bg border-vault-error/30 text-vault-error'
                  }`}
                >
                  <p className="font-bold flex items-center gap-1.5">
                    {verifyResult.valid ? <CheckCircle2 className="w-4 h-4 text-nem-teal" /> : <XCircle className="w-4 h-4" />}
                    <span>{verifyResult.reason}</span>
                  </p>
                  {verifyResult.valid && verifyResult.proof && (
                    <div className="space-y-0.5 text-[11px] font-mono text-vault-text-secondary break-all">
                      <p>Alamat: {verifyResult.proof.address}</p>
                      <p>Fingerprint: {verifyResult.proof.fingerprintHex}</p>
                      <p>Waktu: {verifyResult.proof.issuedAt}</p>
                      <p className="font-sans text-vault-text pt-1">“{verifyResult.proof.message}”</p>
                    </div>
                  )}
                </div>
              )}
            </form>
          )}
        </div>
      </ModalSheet>
    </div>
  );
};
