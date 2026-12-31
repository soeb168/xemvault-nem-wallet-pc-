import React, { useState } from 'react';
import { Lock, ShieldCheck, Delete } from 'lucide-react';
import type { VaultPreferences } from '../core/types.ts';
import { WalletLockManager } from '../core/security/walletLockManager.ts';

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

  const isPattern = prefs.walletLockType === 'PATTERN';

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
            {isPattern
              ? 'Masukkan urutan titik pola 3×3 Anda untuk membuka brankas wallet.'
              : 'Masukkan password wallet Anda (PBKDF2-HMAC-SHA256) untuk melanjutkan.'}
          </p>
        </div>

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
                  autoFocus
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
            className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{checking ? 'Memverifikasi…' : 'Buka XemVault'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
