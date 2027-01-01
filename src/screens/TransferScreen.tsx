import React, { useEffect, useState } from 'react';
import {
  Send,
  QrCode,
  Shield,
  CheckCircle2,
  AlertTriangle,
  Users,
  Clock,
  Loader2,
  XCircle,
  RefreshCw,
  ArrowUpRight,
  Trash2,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Fingerprint,
  ExternalLink,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { WalletLockManager } from '../core/security/walletLockManager.ts';
import { BiometricAuth } from '../core/security/biometricAuth.ts';
import { generateQrDataUrl } from '../core/network/marketAndUtils.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';
import { PatternGrid } from '../components/WalletLockGate.tsx';

export const TransferScreen: React.FC<{ initialTab?: number }> = ({ initialTab = 0 }) => {
  const v = useVault();
  const [tab, setTab] = useState<number>(initialTab);

  // Send state
  const [recipient, setRecipient] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [message, setMessage] = useState('');
  const [sendResult, setSendResult] = useState<{ ok: boolean; msg: string; hash?: string } | null>(null);
  const [showContactPicker, setShowContactPicker] = useState(false);

  // Receive QR state
  const [receiveAmount, setReceiveAmount] = useState('');
  const [receiveQrUrl, setReceiveQrUrl] = useState('');

  // Offline signing state
  const [offRecipient, setOffRecipient] = useState('');
  const [offAmount, setOffAmount] = useState('');
  const [offMsg, setOffMsg] = useState('');
  const [signedDataHex, setSignedDataHex] = useState('');
  const [signedSigHex, setSignedSigHex] = useState('');
  const [offNemTime, setOffNemTime] = useState<number | null>(null);
  const [syncingTime, setSyncingTime] = useState(false);
  const [offResult, setOffResult] = useState('');

  // Owner password / pattern authorization modal state
  const [authModalAction, setAuthModalAction] = useState<null | 'SEND' | 'OFFLINE_SIGN'>(null);
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authPattern, setAuthPattern] = useState<number[]>([]);
  const [authShowPassword, setAuthShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authChecking, setAuthChecking] = useState(false);
  const [authFailedAttempts, setAuthFailedAttempts] = useState(0);
  const [authLockedUntilMs, setAuthLockedUntilMs] = useState(0);
  const [authCooldownSec, setAuthCooldownSec] = useState(0);
  const [authMethod, setAuthMethod] = useState<'SECRET' | 'BIOMETRIC'>('SECRET');
  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);
  const [bioRestricted, setBioRestricted] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const addr = v.activeWallet?.address;
    if (!addr) {
      setReceiveQrUrl('');
      return;
    }
    const micro = NemAddressValidator.parseXemToMicro(receiveAmount) || 0;
    const payload = JSON.stringify({
      v: 2,
      type: 2,
      data: { addr, amount: micro, msg: '', name: v.activeWallet?.label || 'XemVault' },
    });
    void generateQrDataUrl(payload, 260).then(setReceiveQrUrl).catch(() => setReceiveQrUrl(''));
  }, [receiveAmount, v.activeWallet]);

  const parsedMicro = NemAddressValidator.parseXemToMicro(amountStr) || 0;
  const msgBytes = new TextEncoder().encode(message).length;
  const msgTooLong = msgBytes > 1024;
  const estFeeMicro = parsedMicro > 0 ? NemAddressValidator.calculateNis1FeeMicro(parsedMicro, message) : 50_000;

  const hasBiometric = Boolean(v.preferences.lockBiometricEnabled && v.preferences.lockBiometricCredId);
  const hasSecretLock = Boolean(
    v.preferences.walletLockEnabled &&
      ((v.preferences.lockPatternHash && v.preferences.lockPatternSalt) ||
        (v.preferences.lockPasswordHash && v.preferences.lockPasswordSalt)),
  );
  const hasOwnerLock = hasSecretLock || hasBiometric;
  const isPatternLock =
    hasSecretLock &&
    (v.preferences.walletLockType === 'PATTERN' ||
      (!v.preferences.lockPasswordHash && Boolean(v.preferences.lockPatternHash)));
  const isBiometricOnly = hasBiometric && !hasSecretLock;

  useEffect(() => {
    if (!authModalAction) return;
    let active = true;
    void BiometricAuth.getAvailability(hasBiometric ? 'get' : 'create').then((status) => {
      if (!active) return;
      setBioAvailable(status.available);
      setBioRestricted(status.restrictedByFrame);
      if (status.restrictedByFrame && hasSecretLock) {
        setAuthMethod('SECRET');
      }
    });
    return () => {
      active = false;
    };
  }, [authModalAction, hasBiometric, hasSecretLock]);

  // Live countdown when brute-force cooldown is active
  useEffect(() => {
    if (authLockedUntilMs <= 0) {
      setAuthCooldownSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((authLockedUntilMs - Date.now()) / 1000));
      setAuthCooldownSec(rem);
      if (rem === 0) {
        setAuthLockedUntilMs(0);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [authLockedUntilMs]);

  const resetAuthInputs = () => {
    setAuthPassword('');
    setAuthConfirmPassword('');
    setAuthPattern([]);
    setAuthShowPassword(false);
    setAuthError('');
    setAuthMethod(hasBiometric ? 'BIOMETRIC' : 'SECRET');
  };

  const closeAuthModal = () => {
    if (authChecking) return;
    setAuthModalAction(null);
    resetAuthInputs();
  };

  const requestSendAuth = () => {
    setSendResult(null);
    if (!v.activeWallet?.hasEncryptedKey) {
      setSendResult({ ok: false, msg: 'Wallet aktif tidak memiliki kunci privat (watch-only).' });
      return;
    }
    const recipNorm = NemAddressValidator.normalizeAddress(recipient);
    const recipNet = NemAddressValidator.detectNetwork(recipNorm);
    if (!recipNet || recipNet !== v.activeWallet.network) {
      setSendResult({
        ok: false,
        msg: `Alamat penerima tidak valid untuk jaringan ${v.activeWallet.network}.`,
      });
      return;
    }
    const micro = NemAddressValidator.parseXemToMicro(amountStr);
    if (!micro || micro <= 0) {
      setSendResult({ ok: false, msg: 'Jumlah XEM tidak valid.' });
      return;
    }
    if (msgTooLong) {
      setSendResult({ ok: false, msg: 'Pesan/memo melebihi batas 1024 byte.' });
      return;
    }
    resetAuthInputs();
    setAuthModalAction('SEND');
  };

  const requestOfflineSignAuth = () => {
    setOffResult('');
    if (!v.activeWallet?.hasEncryptedKey) {
      setOffResult('Wallet aktif tidak memiliki kunci privat (watch-only).');
      return;
    }
    const recipNorm = NemAddressValidator.normalizeAddress(offRecipient);
    const recipNet = NemAddressValidator.detectNetwork(recipNorm);
    if (!recipNet || recipNet !== v.activeWallet.network) {
      setOffResult(`Alamat penerima tidak valid untuk jaringan ${v.activeWallet.network}.`);
      return;
    }
    const micro = NemAddressValidator.parseXemToMicro(offAmount);
    if (!micro || micro <= 0) {
      setOffResult('Jumlah XEM tidak valid.');
      return;
    }
    resetAuthInputs();
    setAuthModalAction('OFFLINE_SIGN');
  };

  const executeAuthorizedAction = async (action: 'SEND' | 'OFFLINE_SIGN') => {
    if (action === 'SEND') {
      const res = await v.sendXemTransfer({ recipient, amountXemStr: amountStr, message });
      setSendResult({ ok: res.ok, msg: res.message, hash: res.txHash });
      if (res.ok) {
        setAmountStr('');
        setMessage('');
      }
      return;
    }
    const res = await v.signTransferOffline({
      recipient: offRecipient,
      amountXemStr: offAmount,
      message: offMsg,
      nemTimestamp: offNemTime ?? undefined,
    });
    if (res.ok && res.signed) {
      setSignedDataHex(res.signed.dataHex);
      setSignedSigHex(res.signed.signatureHex);
      setOffResult('Berhasil ditandatangani offline. Siap disiarkan.');
    } else {
      setOffResult(res.message);
    }
  };

  const handleConfirmOwnerAuth = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!authModalAction) return;

    const now = Date.now();
    if (authLockedUntilMs > now) {
      const waitSec = Math.ceil((authLockedUntilMs - now) / 1000);
      setAuthError(`Terlalu banyak percobaan gagal. Coba lagi dalam ${waitSec} detik.`);
      return;
    }

    setAuthError('');
    setAuthChecking(true);
    try {
      if (authMethod === 'BIOMETRIC') {
        if (hasBiometric) {
          const res = await BiometricAuth.verifyFingerprint(v.preferences.lockBiometricCredId);
          if (!res.ok) {
            if (res.restrictedByFrame) {
              setBioRestricted(true);
              setBioAvailable(false);
            }
            setAuthError(res.message);
            return;
          }
          setAuthFailedAttempts(0);
          setAuthLockedUntilMs(0);
        } else {
          const reg = await BiometricAuth.registerFingerprint('Pemilik XemVault');
          if (!reg.ok || !reg.credentialIdBase64) {
            if (reg.restrictedByFrame) {
              setBioRestricted(true);
              setBioAvailable(false);
            }
            setAuthError(reg.message);
            return;
          }
          v.enableBiometricLock(reg.credentialIdBase64);
          v.emitToast('Sidik jari pemilik berhasil didaftarkan & diverifikasi.');
        }
      } else if (hasSecretLock) {
        const ok = isPatternLock
          ? await WalletLockManager.verifySecret(
              WalletLockManager.encodePattern(authPattern),
              v.preferences.lockPatternHash,
              v.preferences.lockPatternSalt,
            )
          : await WalletLockManager.verifySecret(
              authPassword,
              v.preferences.lockPasswordHash,
              v.preferences.lockPasswordSalt,
            );
        if (!ok) {
          const nextFail = authFailedAttempts + 1;
          setAuthFailedAttempts(nextFail);
          if (nextFail >= 5) {
            setAuthLockedUntilMs(Date.now() + 30_000);
            setAuthFailedAttempts(0);
            setAuthError('Terlalu banyak percobaan salah. Pengiriman dikunci sementara selama 30 detik.');
          } else {
            const left = 5 - nextFail;
            setAuthError(
              isPatternLock
                ? `Pola pemilik salah. Sisa percobaan: ${left}.`
                : `Password pemilik salah. Sisa percobaan: ${left}.`,
            );
          }
          setAuthPattern([]);
          setAuthPassword('');
          return;
        }
        setAuthFailedAttempts(0);
        setAuthLockedUntilMs(0);
      } else {
        // First-time mandatory owner password creation
        try {
          WalletLockManager.validatePasswordStrength(authPassword);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Password minimal 6 karakter.');
          return;
        }
        if (authPassword !== authConfirmPassword) {
          setAuthError('Konfirmasi password pemilik tidak cocok.');
          return;
        }
        const setupRes = await v.enablePasswordLock(authPassword, hasBiometric);
        if (!setupRes.ok) {
          setAuthError(setupRes.message);
          return;
        }
        v.emitToast('Password pemilik berhasil dibuat & diaktifkan untuk mengamankan pengiriman.');
      }

      const action = authModalAction;
      setAuthModalAction(null);
      resetAuthInputs();
      await executeAuthorizedAction(action);
    } finally {
      setAuthChecking(false);
    }
  };

  const isScanning = v.syncStatus.kind === 'scanning';
  const isOnline = v.isBrowserOnline && Boolean(v.activeNode?.online);
  const recentSendActivities = v.transactions
    .filter((t) => t.direction !== 'IN' || t.status === 'PENDING' || t.status === 'SENDING' || t.status === 'FAILED')
    .slice(0, 6);

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      <SectionHeader title="Transfer XEM" subtitle="Biaya layanan aplikasi 0% — hanya biaya jaringan standar NEM NIS1" />

      {/* Live Online Status Bar */}
      <div
        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl border text-xs ${
          isOnline
            ? 'bg-nem-teal-dark/50 border-nem-teal/40'
            : isScanning && v.isBrowserOnline
              ? 'bg-nem-gold-dark/50 border-nem-gold/40'
              : 'bg-vault-error-bg border-vault-error/40'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            {isOnline && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-nem-teal opacity-75" />}
            <span
              className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                isOnline ? 'bg-nem-teal' : isScanning && v.isBrowserOnline ? 'bg-nem-gold' : 'bg-vault-error'
              }`}
            />
          </span>
          <div className="min-w-0">
            <div
              className={`font-bold flex items-center gap-1.5 flex-wrap ${
                isOnline ? 'text-nem-teal' : isScanning && v.isBrowserOnline ? 'text-nem-gold' : 'text-vault-error'
              }`}
            >
              <span>
                {!v.isBrowserOnline
                  ? 'OFFLINE · Tidak Ada Internet'
                  : isScanning
                    ? 'MEMINDAI NODE NIS1…'
                    : isOnline
                      ? 'ONLINE · Siap Kirim'
                      : 'OFFLINE · Node Terputus'}
              </span>
              {isOnline && v.activeNode && (
                <span className="font-mono text-[10px] opacity-90">
                  {v.activeNode.latencyMs}ms · Blok #{v.activeNode.blockHeight}
                </span>
              )}
            </div>
            <div className="text-[11px] text-vault-text-secondary truncate">
              {v.activeNode?.name || 'Belum ada node aktif'}
              {v.activeNode?.isTls ? ' (HTTPS/TLS)' : ''} · {v.onlineNodeCount}/{v.networkNodes.length} node online
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={isScanning}
          onClick={() => void v.scanNodesAndSync(false)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-vault-surface/80 border border-vault-border text-[11px] font-semibold text-vault-text hover:bg-vault-elevated disabled:opacity-50 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
          <span>Cek</span>
        </button>
      </div>

      <div className="flex gap-1 p-1 bg-vault-card border border-vault-border rounded-xl">
        {[
          { idx: 0, label: 'Kirim', icon: Send },
          { idx: 1, label: 'Terima', icon: QrCode },
          { idx: 2, label: 'Offline Sign', icon: Shield },
        ].map((item) => (
          <button
            key={item.idx}
            type="button"
            onClick={() => setTab(item.idx)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === item.idx ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 0 && (
        <VaultCard className="space-y-4">
          {!v.activeWallet?.hasEncryptedKey && (
            <div className="p-3 rounded-xl bg-nem-gold-dark/50 border border-nem-gold/40 text-xs text-nem-gold">
              Wallet aktif belum memiliki kunci privat (atau Watch-Only). Buat/impor wallet di Beranda untuk mengirim XEM.
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-vault-text-secondary">Alamat Penerima</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowContactPicker(true)}
                  className="inline-flex items-center gap-1 text-xs text-nem-cyan hover:underline cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" /> Kontak
                </button>
              </div>
            </div>
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="NB3HYY-XEBPMK-... (40 karakter)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-vault-text-secondary">Jumlah (XEM)</label>
              {v.activeWallet && (
                <span className="text-[11px] font-mono text-vault-text-tertiary">
                  Saldo: {NemAddressValidator.formatMicroXem(v.activeWallet.balanceMicro, 4)} XEM
                </span>
              )}
            </div>
            <input
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0.00"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-vault-text-secondary">Pesan / Memo (Opsional, max 1024 byte)</label>
              <span className={`text-[11px] font-mono ${msgTooLong ? 'text-vault-error' : 'text-vault-text-tertiary'}`}>
                {msgBytes}/1024 byte
              </span>
            </div>
            <input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tulis catatan atau memo bursa…"
              className={`w-full px-3.5 py-2.5 rounded-xl bg-vault-surface border text-sm text-vault-text focus:outline-none ${
                msgTooLong ? 'border-vault-error' : 'border-vault-border focus:border-nem-teal'
              }`}
            />
          </div>

          <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Biaya Jaringan NIS1</span>
              <span className="font-mono text-vault-text">{NemAddressValidator.formatMicroXem(estFeeMicro, 6, true)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Biaya Layanan Aplikasi</span>
              <span className="font-mono text-nem-teal">0 XEM (0%)</span>
            </div>
          </div>

          <div
            className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
              hasOwnerLock
                ? 'bg-nem-teal-dark/30 border-nem-teal/35 text-nem-teal'
                : 'bg-nem-gold-dark/40 border-nem-gold/40 text-nem-gold'
            }`}
          >
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              {hasOwnerLock ? (
                <>
                  Proteksi Pemilik aktif: setiap pengiriman wajib verifikasi{' '}
                  <strong>
                    {isBiometricOnly
                      ? 'sidik jari pemilik'
                      : `${isPatternLock ? 'pola pemilik 3×3' : 'password pemilik'}${hasBiometric ? ' atau sidik jari' : ''}`}
                  </strong>{' '}
                  sebelum transaksi disiarkan.
                </>
              ) : (
                <>
                  Verifikasi pemilik belum diatur. Saat klik Kirim, Anda bisa memakai{' '}
                  <strong>password pemilik</strong> (min. 6 karakter) atau <strong>sidik jari</strong> perangkat.
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={v.isBroadcasting || !v.activeWallet?.hasEncryptedKey || !recipient.trim() || !amountStr.trim() || msgTooLong}
            onClick={requestSendAuth}
            className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-bold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
          >
            <Lock className="w-4 h-4" />
            <span>{v.isBroadcasting ? 'Menyiarkan Transaksi…' : 'Verifikasi Pemilik & Kirim XEM'}</span>
          </button>

          {sendResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                sendResult.ok
                  ? 'bg-nem-teal-dark/40 border-nem-teal/40 text-nem-teal'
                  : 'bg-vault-error-bg border-vault-error/30 text-vault-error'
              }`}
            >
              {sendResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <div className="min-w-0">
                <div>{sendResult.msg}</div>
                {sendResult.hash && <div className="font-mono break-all mt-1">{sendResult.hash}</div>}
              </div>
            </div>
          )}

          {/* Instant Live On-Chain Activity for Sent Transactions */}
          <div className="pt-3 border-t border-vault-border space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-vault-text flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-nem-teal' : 'bg-vault-error'}`} />
                <span>Aktivitas On-Chain (Status Kirim Live)</span>
              </div>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => void v.scanNodesAndSync(false)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-nem-cyan hover:underline disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${isScanning ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>

            {recentSendActivities.length === 0 ? (
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-[11px] text-vault-text-tertiary text-center">
                Saat Anda mengirim XEM, status transaksi langsung tercatat di sini secara real-time.
              </div>
            ) : (
              <div className="space-y-2">
                {recentSendActivities.map((tx) => {
                  const st = tx.status || 'CONFIRMED';
                  const isSending = st === 'SENDING';
                  const isPending = st === 'PENDING';
                  const isFailed = st === 'FAILED';
                  const cpNorm = NemAddressValidator.normalizeAddress(tx.counterparty || '');
                  const savedCp = cpNorm
                    ? v.contacts.find((c) => NemAddressValidator.normalizeAddress(c.address) === cpNorm)
                    : null;
                  return (
                    <div
                      key={tx.txHash}
                      className={`p-3 rounded-xl bg-vault-surface border flex items-start justify-between gap-3 ${
                        isFailed
                          ? 'border-vault-error/35'
                          : isSending || isPending
                            ? 'border-nem-gold/40'
                            : 'border-vault-border'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            isFailed
                              ? 'bg-vault-error-bg text-vault-error'
                              : isSending || isPending
                                ? 'bg-nem-gold-dark text-nem-gold'
                                : 'bg-nem-teal-dark text-nem-teal'
                          }`}
                        >
                          {isSending ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : isPending ? (
                            <Clock className="w-4 h-4" />
                          ) : isFailed ? (
                            <XCircle className="w-4 h-4" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-vault-text">
                              {tx.direction === 'SELF' ? 'Self Transfer' : 'Kirim XEM'}
                              {savedCp ? ` · ${savedCp.name}` : ''}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                                isFailed
                                  ? 'bg-vault-error-bg text-vault-error'
                                  : isSending
                                    ? 'bg-nem-cyan-dark text-nem-cyan'
                                    : isPending
                                      ? 'bg-nem-gold-dark text-nem-gold'
                                      : 'bg-nem-teal-dark text-nem-teal'
                              }`}
                            >
                              {isSending
                                ? 'Mengirim…'
                                : isPending
                                  ? 'Menunggu Konfirmasi'
                                  : isFailed
                                    ? 'Gagal Kirim'
                                    : `Terkonfirmasi${tx.blockHeight ? ` #${tx.blockHeight}` : ''}`}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-vault-text-secondary truncate">
                            Ke {NemAddressValidator.shortenAddress(tx.counterparty)} ·{' '}
                            {NemAddressValidator.formatNemTimestamp(tx.nemTimestamp)}
                          </div>
                          {tx.statusNote && (
                            <div className={`text-[11px] break-words ${isFailed ? 'text-vault-error' : 'text-vault-text-tertiary'}`}>
                              {tx.statusNote}
                            </div>
                          )}
                          {!tx.txHash.startsWith('sending-') && (
                            <div className="pt-1">
                              <CopyInlineButton
                                value={tx.txHash}
                                label={`TXID: ${tx.txHash.slice(0, 12)}…`}
                                onCopied={v.emitToast}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`text-xs font-mono font-bold tabular-nums ${
                            isFailed ? 'text-vault-error line-through opacity-80' : 'text-vault-text'
                          }`}
                        >
                          -{NemAddressValidator.formatMicroXem(tx.amountMicro, 4)}
                        </span>
                        {isFailed && (
                          <button
                            type="button"
                            onClick={() => v.dismissFailedTransaction(tx.txHash)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-vault-error-bg text-[10px] font-semibold text-vault-error cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </VaultCard>
      )}

      {tab === 1 && (
        <VaultCard className="text-center space-y-4">
          {v.activeWallet ? (
            <>
              <div className="text-sm font-bold text-vault-text">{v.activeWallet.label}</div>
              {receiveQrUrl && (
                <div className="inline-block p-3 bg-white rounded-2xl border border-vault-border">
                  <img src={receiveQrUrl} alt="QR Alamat NEM" className="w-56 h-56 object-contain" />
                </div>
              )}
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border font-mono text-xs text-nem-teal break-all">
                {NemAddressValidator.formatAddress(v.activeWallet.address)}
              </div>
              <div className="max-w-xs mx-auto">
                <input
                  value={receiveAmount}
                  onChange={(e) => setReceiveAmount(e.target.value)}
                  placeholder="Nominal permintaan (XEM, opsional)"
                  className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-center text-vault-text focus:outline-none focus:border-nem-teal"
                />
              </div>
              <CopyInlineButton value={v.activeWallet.address} label="Salin Alamat NEM" onCopied={v.emitToast} />
            </>
          ) : (
            <div className="text-xs text-vault-text-tertiary py-8">Tambahkan wallet terlebih dahulu untuk menampilkan QR terima.</div>
          )}
        </VaultCard>
      )}

      {tab === 2 && (
        <VaultCard className="space-y-4">
          <div className="text-sm font-bold text-vault-text">Tanda Tangan Offline & Broadcast Terpisah</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={offRecipient}
              onChange={(e) => setOffRecipient(e.target.value)}
              placeholder="Alamat penerima"
              className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text"
            />
            <input
              value={offAmount}
              onChange={(e) => setOffAmount(e.target.value)}
              placeholder="Jumlah XEM"
              className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text"
            />
          </div>
          <input
            value={offMsg}
            onChange={(e) => setOffMsg(e.target.value)}
            placeholder="Pesan opsional"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs text-vault-text"
          />
          <div className="flex items-center justify-between gap-2 text-[11px] bg-vault-surface border border-vault-border rounded-xl px-3 py-2">
            <span className="text-vault-text-secondary font-mono truncate">
              {offNemTime ? `Waktu Node: ${NemAddressValidator.formatNemTimestamp(offNemTime)}` : 'Waktu Node: gunakan jam perangkat'}
            </span>
            <button
              type="button"
              disabled={syncingTime || !v.activeNode}
              onClick={async () => {
                setSyncingTime(true);
                try {
                  const ts = await v.fetchNetworkTimeSeconds();
                  setOffNemTime(ts);
                  setOffResult(`Waktu node disinkronkan: ${NemAddressValidator.formatNemTimestamp(ts)}`);
                } catch (err) {
                  setOffResult(err instanceof Error ? err.message : 'Gagal mengambil waktu node');
                } finally {
                  setSyncingTime(false);
                }
              }}
              className="text-nem-cyan font-semibold hover:underline shrink-0 cursor-pointer disabled:opacity-50"
            >
              {syncingTime ? 'Menyinkronkan…' : 'Ambil Waktu Node'}
            </button>
          </div>
          <button
            type="button"
            disabled={!v.activeWallet?.hasEncryptedKey || !offRecipient.trim() || !offAmount.trim()}
            onClick={requestOfflineSignAuth}
            className="w-full py-2.5 rounded-xl bg-nem-cyan-dark text-nem-cyan font-semibold text-xs border border-nem-cyan/40 cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Verifikasi Pemilik &amp; Tandatangani Offline</span>
          </button>

          <textarea
            rows={3}
            value={signedDataHex}
            onChange={(e) => setSignedDataHex(e.target.value)}
            placeholder="Signed Data Hex"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-[11px] font-mono text-vault-text"
          />
          <textarea
            rows={2}
            value={signedSigHex}
            onChange={(e) => setSignedSigHex(e.target.value)}
            placeholder="Signature Hex (128 karakter)"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-[11px] font-mono text-vault-text"
          />
          <button
            type="button"
            disabled={!signedDataHex.trim() || !signedSigHex.trim() || v.isBroadcasting}
            onClick={async () => {
              const res = await v.broadcastSignedTransaction(signedDataHex, signedSigHex);
              setOffResult(res.txHash ? `${res.message} Hash: ${res.txHash}` : res.message);
            }}
            className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            Verifikasi Lokal & Broadcast
          </button>
          {offResult && <div className="text-xs font-mono text-nem-teal break-all">{offResult}</div>}
        </VaultCard>
      )}

      <ModalSheet open={showContactPicker} title="Pilih Kontak" onClose={() => setShowContactPicker(false)}>
        <div className="space-y-2">
          {v.contacts.length === 0 ? (
            <div className="text-xs text-vault-text-tertiary text-center py-6">Belum ada kontak tersimpan.</div>
          ) : (
            v.contacts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setRecipient(c.address);
                  setShowContactPicker(false);
                }}
                className="w-full text-left p-3 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated cursor-pointer"
              >
                <div className="text-sm font-semibold text-vault-text">{c.name}</div>
                <div className="text-xs font-mono text-vault-text-secondary truncate">{c.address}</div>
              </button>
            ))
          )}
        </div>
      </ModalSheet>

      <ModalSheet
        open={authModalAction !== null}
        title={
          authMethod === 'BIOMETRIC'
            ? hasBiometric
              ? 'Konfirmasi Sidik Jari Pemilik'
              : 'Daftarkan & Verifikasi Sidik Jari'
            : hasSecretLock
              ? isPatternLock
                ? 'Konfirmasi Pola Pemilik'
                : 'Konfirmasi Password Pemilik'
              : 'Buat Password Pemilik'
        }
        subtitle={
          authModalAction === 'OFFLINE_SIGN'
            ? 'Otorisasi pemilik diperlukan sebelum menandatangani transaksi offline.'
            : 'Otorisasi pemilik diperlukan sebelum mengirim XEM ke jaringan NIS1.'
        }
        onClose={closeAuthModal}
      >
        <form onSubmit={handleConfirmOwnerAuth} className="space-y-4">
          {authModalAction && (() => {
            const sumRecipient = authModalAction === 'SEND' ? recipient : offRecipient;
            const sumAmountStr = authModalAction === 'SEND' ? amountStr : offAmount;
            const sumMsg = authModalAction === 'SEND' ? message : offMsg;
            const sumMicro = NemAddressValidator.parseXemToMicro(sumAmountStr) || 0;
            const sumFee = sumMicro > 0 ? NemAddressValidator.calculateNis1FeeMicro(sumMicro, sumMsg) : 50_000;
            return (
              <div className="p-3 rounded-xl bg-vault-card border border-vault-border text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-vault-text-tertiary">Penerima</span>
                  <span className="font-mono text-nem-cyan break-all text-right">
                    {NemAddressValidator.shortenAddress(NemAddressValidator.normalizeAddress(sumRecipient))}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-vault-text-tertiary">Jumlah</span>
                  <span className="font-mono font-bold text-vault-text">
                    {NemAddressValidator.formatMicroXem(sumMicro, 6, true)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-vault-text-tertiary">Biaya Jaringan</span>
                  <span className="font-mono text-vault-text-secondary">
                    {NemAddressValidator.formatMicroXem(sumFee, 6, true)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-1.5 border-t border-vault-border">
                  <span className="font-semibold text-vault-text-secondary">Total Debet</span>
                  <span className="font-mono font-bold text-nem-teal">
                    {NemAddressValidator.formatMicroXem(sumMicro + sumFee, 6, true)}
                  </span>
                </div>
                {sumMsg.trim() && (
                  <div className="pt-1 text-[11px] text-vault-text-tertiary break-words">
                    Memo: <span className="text-vault-text-secondary">{sumMsg}</span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Method Switcher: Sidik Jari vs Password / Pola */}
          {!isBiometricOnly && (
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-vault-card border border-vault-border">
              <button
                type="button"
                disabled={authChecking}
                onClick={() => {
                  setAuthMethod('SECRET');
                  setAuthError('');
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  authMethod === 'SECRET' ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{hasSecretLock ? (isPatternLock ? 'Pola 3×3' : 'Password') : 'Password'}</span>
              </button>
              <button
                type="button"
                disabled={authChecking}
                onClick={() => {
                  setAuthMethod('BIOMETRIC');
                  setAuthError('');
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  authMethod === 'BIOMETRIC' ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
                }`}
              >
                <Fingerprint className="w-3.5 h-3.5" />
                <span>Sidik Jari</span>
              </button>
            </div>
          )}

          {authMethod === 'BIOMETRIC' ? (
            <div className="p-4 rounded-xl bg-vault-card border border-vault-border text-center space-y-2.5">
              <div
                className={`w-14 h-14 mx-auto rounded-2xl border flex items-center justify-center ${
                  hasBiometric
                    ? 'bg-nem-teal-dark/50 border-nem-teal/40 text-nem-teal'
                    : bioAvailable === false
                      ? 'bg-vault-error-bg border-vault-error/30 text-vault-error'
                      : 'bg-nem-cyan-dark/40 border-nem-cyan/40 text-nem-cyan'
                }`}
              >
                <Fingerprint className="w-7 h-7" />
              </div>
              <div className="text-xs font-semibold text-vault-text">
                {bioRestricted
                  ? 'Sensor sidik jari dibatasi bingkai preview'
                  : hasBiometric
                    ? 'Tempelkan sidik jari pemilik pada sensor perangkat'
                    : bioAvailable === false
                      ? 'Sensor sidik jari tidak tersedia di browser ini'
                      : bioAvailable === null
                        ? 'Memeriksa sensor sidik jari perangkat…'
                        : 'Daftarkan sidik jari perangkat ini untuk verifikasi cepat'}
              </div>
              <p className="text-[11px] text-vault-text-tertiary leading-relaxed">
                {bioRestricted
                  ? 'Buka aplikasi di tab baru untuk menggunakan sensor sidik jari, atau gunakan password/pola sebagai cadangan.'
                  : hasBiometric
                    ? 'Menggunakan autentikasi biometrik perangkat (Touch ID / Windows Hello / Sidik Jari HP) via WebAuthn.'
                    : bioAvailable === false
                      ? 'Gunakan tab Password / Pola di atas sebagai verifikasi pemilik.'
                      : 'Sekali daftar, sidik jari bisa dipakai untuk membuka dompet dan mengonfirmasi setiap pengiriman XEM.'}
              </p>
              {bioRestricted && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <a
                    href={typeof window !== 'undefined' ? window.location.href : '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-nem-cyan-dark border border-nem-cyan/40 text-nem-cyan text-[11px] font-semibold hover:opacity-90"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka di Tab Baru</span>
                  </a>
                  {!isBiometricOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMethod('SECRET');
                        setAuthError('');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-nem-teal text-slate-950 text-[11px] font-semibold cursor-pointer"
                    >
                      Pakai {isPatternLock ? 'Pola 3×3' : 'Password'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : isPatternLock ? (
            <div className="space-y-2">
              <div className="text-xs text-center text-vault-text-secondary">
                Masukkan urutan titik pola pemilik Anda untuk melanjutkan.
              </div>
              <PatternGrid selected={authPattern} onChange={setAuthPattern} disabled={authChecking || authCooldownSec > 0} />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-vault-text-secondary block">
                  {hasSecretLock ? 'Password Pemilik' : 'Password Pemilik Baru (min. 6 karakter)'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-vault-text-tertiary absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={authShowPassword ? 'text' : 'password'}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder={hasSecretLock ? 'Masukkan password pemilik…' : 'Buat password pemilik…'}
                    autoFocus
                    disabled={authChecking || authCooldownSec > 0}
                    autoComplete={hasSecretLock ? 'current-password' : 'new-password'}
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setAuthShowPassword((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-vault-text-tertiary hover:text-vault-text cursor-pointer"
                    aria-label={authShowPassword ? 'Sembunyikan password' : 'Lihat password'}
                  >
                    {authShowPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {!hasSecretLock && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-vault-text-secondary block">
                    Konfirmasi Password Pemilik
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-vault-text-tertiary absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={authShowPassword ? 'text' : 'password'}
                      value={authConfirmPassword}
                      onChange={(e) => setAuthConfirmPassword(e.target.value)}
                      placeholder="Ulangi password pemilik…"
                      disabled={authChecking}
                      autoComplete="new-password"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal disabled:opacity-50"
                    />
                  </div>
                  <p className="text-[11px] text-vault-text-tertiary leading-relaxed">
                    Password disimpan terenkripsi lokal (PBKDF2-HMAC-SHA256) dan otomatis melindungi pembukaan wallet serta setiap pengiriman berikutnya.
                  </p>
                </div>
              )}
            </div>
          )}

          {authCooldownSec > 0 && authMethod === 'SECRET' && (
            <div className="p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
              Pengiriman dikunci sementara. Silakan coba lagi dalam {authCooldownSec} detik.
            </div>
          )}

          {authError && (authMethod === 'BIOMETRIC' || authCooldownSec === 0) && (
            <div className="p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
              {authError}
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={authChecking}
              onClick={closeAuthModal}
              className="px-4 py-2.5 rounded-xl bg-vault-card border border-vault-border text-xs font-semibold text-vault-text-secondary hover:text-vault-text cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={
                authChecking ||
                (authMethod === 'BIOMETRIC'
                  ? bioRestricted || (!hasBiometric && bioAvailable === false)
                  : authCooldownSec > 0 ||
                    (isPatternLock
                      ? authPattern.length < 4
                      : hasSecretLock
                        ? !authPassword
                        : authPassword.length < 6 || !authConfirmPassword))
              }
              className="flex-1 py-2.5 rounded-xl bg-nem-teal text-slate-950 font-bold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
            >
              {authMethod === 'BIOMETRIC' ? (
                <Fingerprint className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>
                {authChecking
                  ? authMethod === 'BIOMETRIC'
                    ? 'Memindai Sidik Jari…'
                    : 'Memverifikasi…'
                  : authMethod === 'BIOMETRIC'
                    ? hasBiometric
                      ? authModalAction === 'OFFLINE_SIGN'
                        ? 'Pindai & Tandatangani'
                        : 'Pindai Sidik Jari & Kirim'
                      : 'Daftarkan Sidik Jari & Lanjut'
                    : authModalAction === 'OFFLINE_SIGN'
                      ? hasSecretLock
                        ? 'Verifikasi & Tandatangani'
                        : 'Simpan Password & Tandatangani'
                      : hasSecretLock
                        ? 'Verifikasi & Kirim XEM'
                        : 'Simpan Password & Kirim XEM'}
              </span>
            </button>
          </div>
        </form>
      </ModalSheet>
    </div>
  );
};
