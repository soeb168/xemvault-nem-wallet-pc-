import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, Delete, Fingerprint, ExternalLink } from 'lucide-react';
import type { VaultPreferences } from '../core/types.ts';
import { WalletLockManager } from '../core/security/walletLockManager.ts';
import { BiometricAuth } from '../core/security/biometricAuth.ts';

export const PatternGrid: React.FC<{
  selected: number[];
  onChange: (dots: number[]) => void;
  disabled?: boolean;
}> = ({ selected, onChange, disabled }) => {
  const toggleDot = (idx: number) => {
    if (disabled) return;
    if (selected.includes(idx)) {
      if (selected[selected.length - 1] === idx) {
        onChange(selected.slice(0, -1));
      }
      return;
    }
    onChange([...selected, idx]);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-4 max-w-[240px] mx-auto p-4 bg-vault-card border border-vault-border rounded-2xl">
        {Array.from({ length: 9 }, (_, i) => {
          const order = selected.indexOf(i);
          const active = order >= 0;
          return (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => toggleDot(i)}
              className={`h-14 w-14 rounded-full flex items-center justify-center font-mono text-sm font-bold transition-all cursor-pointer mx-auto border ${
                active
                  ? 'bg-nem-teal text-slate-950 border-nem-teal scale-105'
                  : 'bg-vault-elevated text-vault-text-tertiary border-vault-border hover:border-nem-teal/60'
              }`}
            >
              {active ? order + 1 : '•'}
            </button>
          );
        })}
      </div>
      {selected.length > 0 && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => onChange([])}
            className="inline-flex items-center gap-1.5 text-xs text-vault-text-secondary hover:text-vault-text cursor-pointer"
          >
            <Delete className="w-3.5 h-3.5" />
            Ulangi Pola ({selected.length} titik)
          </button>
        </div>
      )}
    </div>
  );
};

export const WalletLockGate: React.FC<{
  prefs: VaultPreferences;
  onUnlocked: () => void;
}> = ({ prefs, onUnlocked }) => {
  const [password, setPassword] = useState('');
  const [pattern, setPattern] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntilMs, setLockedUntilMs] = useState(0);
  const [bioRestricted, setBioRestricted] = useState(false);

  const isPattern = prefs.walletLockType === 'PATTERN';
  const hasBiometric = Boolean(prefs.lockBiometricEnabled && prefs.lockBiometricCredId);
  const isBiometricOnly =
    prefs.walletLockType === 'BIOMETRIC' ||
    (!prefs.lockPasswordHash && !prefs.lockPatternHash && hasBiometric);

  useEffect(() => {
    if (!hasBiometric) return;
    let active = true;
    void BiometricAuth.getAvailability('get').then((status) => {
      if (active) setBioRestricted(status.restrictedByFrame);
    });
    return () => {
      active = false;
    };
  }, [hasBiometric]);

  const handleBiometricUnlock = async () => {
    setError('');
    setChecking(true);
    try {
      const res = await BiometricAuth.verifyFingerprint(prefs.lockBiometricCredId);
      if (res.ok) {
        setFailedAttempts(0);
        setLockedUntilMs(0);
        onUnlocked();
      } else {
        if (res.restrictedByFrame) setBioRestricted(true);
        setError(res.message);
      }
    } finally {
      setChecking(false);
    }
  };

  const handleUnlock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const now = Date.now();
    if (lockedUntilMs > now) {
      const waitSec = Math.ceil((lockedUntilMs - now) / 1000);
      setError(`Terlalu banyak percobaan gagal. Coba lagi dalam ${waitSec} detik.`);
      return;
    }
    setError('');
    setChecking(true);
    try {
      const ok = isPattern
        ? await WalletLockManager.verifySecret(
            WalletLockManager.encodePattern(pattern),
            prefs.lockPatternHash,
            prefs.lockPatternSalt,
          )
        : await WalletLockManager.verifySecret(password, prefs.lockPasswordHash, prefs.lockPasswordSalt);
      if (ok) {
        setFailedAttempts(0);
        setLockedUntilMs(0);
        onUnlocked();
      } else {
        const nextFail = failedAttempts + 1;
        setFailedAttempts(nextFail);
        if (nextFail >= 5) {
          setLockedUntilMs(Date.now() + 30_000);
          setFailedAttempts(0);
          setError('Terlalu banyak percobaan gagal. Dikunci sementara selama 30 detik.');
        } else {
          setError(isPattern ? 'Pola tidak cocok. Coba lagi.' : 'Password salah. Coba lagi.');
        }
        setPattern([]);
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-vault-bg flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-vault-surface border border-vault-border rounded-3xl p-6 space-y-6 shadow-2xl">
        <div className="text-center space-y-2">
          <div className="w-20 h-20 mx-auto rounded-2xl bg-nem-teal-dark/50 border border-nem-teal/30 flex items-center justify-center overflow-hidden">
            <img src="/assets/xem_vault_icon_256.png" alt="XemVault" className="w-18 h-18 object-contain" />
          </div>
          <h1 className="text-xl font-bold text-vault-text">XemVault Terkunci</h1>
          <p className="text-xs text-vault-text-secondary">
            {isBiometricOnly
              ? 'Tempelkan sidik jari pemilik untuk membuka brankas wallet.'
              : isPattern
                ? `Masukkan urutan titik pola 3×3${hasBiometric ? ' atau gunakan sidik jari' : ''} untuk membuka brankas wallet.`
                : `Masukkan password wallet${hasBiometric ? ' atau gunakan sidik jari' : ''} untuk melanjutkan.`}
          </p>
        </div>

        {hasBiometric && (
          <div className="space-y-3">
            {bioRestricted ? (
              <div className="p-3 rounded-xl bg-nem-cyan-dark/40 border border-nem-cyan/30 space-y-2 text-xs">
                <p className="text-vault-text-secondary leading-relaxed">
                  Sensor sidik jari dibatasi oleh bingkai preview ini. Gunakan{' '}
                  {isBiometricOnly ? 'tab baru' : isPattern ? 'pola cadangan di bawah' : 'password cadangan di bawah'}, atau
                  buka aplikasi di tab baru.
                </p>
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-nem-cyan/15 border border-nem-cyan/40 text-nem-cyan font-semibold text-[11px] hover:opacity-90"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka di Tab Baru</span>
                </a>
              </div>
            ) : (
              <button
                type="button"
                disabled={checking}
                onClick={() => void handleBiometricUnlock()}
                className="w-full py-3.5 rounded-xl bg-nem-teal text-slate-950 font-bold text-sm hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center justify-center gap-2 cursor-pointer"
              >
                <Fingerprint className="w-5 h-5" />
                <span>{checking ? 'Memindai Sidik Jari…' : 'Buka dengan Sidik Jari'}</span>
              </button>
            )}
            {!isBiometricOnly && (
              <div className="flex items-center gap-2 text-[10px] text-vault-text-tertiary uppercase tracking-wider">
                <span className="h-px flex-1 bg-vault-border" />
                <span>atau gunakan {isPattern ? 'pola' : 'password'}</span>
                <span className="h-px flex-1 bg-vault-border" />
              </div>
            )}
          </div>
        )}

        {isBiometricOnly && error && !bioRestricted && (
          <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
            {error}
          </div>
        )}

        {!isBiometricOnly && (
          <form onSubmit={handleUnlock} className="space-y-4">
            {isPattern ? (
              <PatternGrid selected={pattern} onChange={setPattern} disabled={checking} />
            ) : (
              <div className="space-y-2">
                <label className="text-xs font-medium text-vault-text-secondary block">Password Wallet</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-vault-text-tertiary absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password…"
                    autoFocus={!hasBiometric}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
                  />
                </div>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={checking || (isPattern ? pattern.length < 4 : !password)}
              className={`w-full py-3 rounded-xl font-semibold text-sm hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center justify-center gap-2 cursor-pointer ${
                hasBiometric
                  ? 'bg-vault-card border border-vault-border text-vault-text hover:bg-vault-elevated'
                  : 'bg-nem-teal text-slate-950'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{checking ? 'Memverifikasi…' : 'Buka XemVault'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
