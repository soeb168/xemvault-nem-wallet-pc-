import React, { useEffect, useState } from 'react';
import { QrCode, ShieldAlert, Eye, EyeOff, Lock, RotateCcw } from 'lucide-react';
import type { WalletAccountEntity } from '../core/types.ts';
import { KeystoreVault } from '../core/security/keystoreVault.ts';
import { NemQrParser } from '../core/security/nemQrParser.ts';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { generateQrDataUrl } from '../core/network/marketAndUtils.ts';
import { CopyInlineButton, ModalSheet } from './Common.tsx';

type EncryptMode = 'pin6' | 'password';

interface ExportWalletQrModalProps {
  wallet: WalletAccountEntity | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const ExportWalletQrModal: React.FC<ExportWalletQrModalProps> = ({
  wallet,
  onClose,
  onNotify,
}) => {
  const [mode, setMode] = useState<EncryptMode>('pin6');
  const [secret, setSecret] = useState('');
  const [confirmSecret, setConfirmSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrPayloadJson, setQrPayloadJson] = useState<string | null>(null);

  const resetAll = () => {
    setSecret('');
    setConfirmSecret('');
    setShowSecret(false);
    setError(null);
    setBusy(false);
    setQrDataUrl(null);
    setQrPayloadJson(null);
  };

  useEffect(() => {
    if (!wallet) {
      resetAll();
    }
  }, [wallet]);

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handleModeChange = (next: EncryptMode) => {
    setMode(next);
    setSecret('');
    setConfirmSecret('');
    setError(null);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wallet || !wallet.encryptedPrivateKey) return;
    setError(null);

    if (mode === 'pin6') {
      if (!/^\d{6}$/.test(secret)) {
        setError('PIN harus tepat 6 digit angka.');
        return;
      }
    } else if (secret.length < 6) {
      setError('Password enkripsi barcode minimal 6 karakter.');
      return;
    }

    if (secret !== confirmSecret) {
      setError(mode === 'pin6' ? 'Konfirmasi PIN tidak cocok.' : 'Konfirmasi password tidak cocok.');
      return;
    }

    setBusy(true);
    try {
      const privHex = await KeystoreVault.decrypt(wallet.encryptedPrivateKey);
      const payloadJson = await NemQrParser.encryptNanoWalletQr({
        walletName: wallet.label,
        privateKeyHex: privHex,
        network: wallet.network,
        password: secret,
      });
      const dataUrl = await generateQrDataUrl(payloadJson, 320);
      setQrPayloadJson(payloadJson);
      setQrDataUrl(dataUrl);
      setSecret('');
      setConfirmSecret('');
      onNotify('Barcode QR wallet terenkripsi berhasil dibuat.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat barcode QR wallet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalSheet
      open={Boolean(wallet)}
      title="Barcode QR — Scan untuk Impor Wallet ke HP"
      subtitle={
        wallet
          ? `${wallet.label} · ${NemAddressValidator.shortenAddress(wallet.address)} (${wallet.network})`
          : undefined
      }
      onClose={handleClose}
      maxWidthClass="max-w-md"
    >
      {wallet && !qrDataUrl && (
        <form onSubmit={handleGenerate} className="space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-vault-error-bg/60 border border-vault-error/30 text-xs text-vault-text">
            <ShieldAlert className="w-4 h-4 text-vault-error shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Barcode ini berisi <strong>private key terenkripsi</strong> (format NanoWallet QR{' '}
              <span className="font-mono">type 3</span>, AES-256-CBC). Jangan bagikan gambar QR maupun
              PIN/password ke siapa pun.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-vault-bg border border-vault-border">
            <button
              type="button"
              onClick={() => handleModeChange('pin6')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                mode === 'pin6'
                  ? 'bg-nem-teal text-slate-950'
                  : 'text-vault-text-secondary hover:text-vault-text'
              }`}
            >
              PIN 6 Digit (HP)
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('password')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                mode === 'password'
                  ? 'bg-nem-teal text-slate-950'
                  : 'text-vault-text-secondary hover:text-vault-text'
              }`}
            >
              Password Kuat
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-vault-text-secondary block">
              {mode === 'pin6' ? 'PIN 6 Digit Enkripsi Barcode' : 'Password Enkripsi Barcode (min. 6 karakter)'}
            </label>
            <div className="relative">
              <input
                type={showSecret ? 'text' : 'password'}
                inputMode={mode === 'pin6' ? 'numeric' : 'text'}
                maxLength={mode === 'pin6' ? 6 : 128}
                value={secret}
                onChange={(e) => {
                  const val = mode === 'pin6' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value;
                  setSecret(val);
                  if (error) setError(null);
                }}
                placeholder={mode === 'pin6' ? 'Contoh: 482910' : 'Masukkan password enkripsi…'}
                autoComplete="new-password"
                className="w-full px-3 py-2.5 pr-10 rounded-xl bg-vault-bg border border-vault-border text-sm text-vault-text font-mono focus:outline-none focus:border-nem-teal"
              />
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-vault-text-secondary hover:text-vault-text cursor-pointer"
                aria-label={showSecret ? 'Sembunyikan' : 'Tampilkan'}
              >
                {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-vault-text-secondary block">
              {mode === 'pin6' ? 'Ulangi PIN 6 Digit' : 'Ulangi Password'}
            </label>
            <input
              type={showSecret ? 'text' : 'password'}
              inputMode={mode === 'pin6' ? 'numeric' : 'text'}
              maxLength={mode === 'pin6' ? 6 : 128}
              value={confirmSecret}
              onChange={(e) => {
                const val = mode === 'pin6' ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value;
                setConfirmSecret(val);
                if (error) setError(null);
              }}
              placeholder={mode === 'pin6' ? 'Ketik ulang 6 digit PIN' : 'Ketik ulang password'}
              autoComplete="new-password"
              className="w-full px-3 py-2.5 rounded-xl bg-vault-bg border border-vault-border text-sm text-vault-text font-mono focus:outline-none focus:border-nem-teal"
            />
          </div>

          {error && <p className="text-xs text-vault-error font-medium">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl bg-vault-card border border-vault-border text-xs font-medium text-vault-text cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-nem-teal text-slate-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{busy ? 'Mengenkripsi…' : 'Buat Barcode QR'}</span>
            </button>
          </div>
        </form>
      )}

      {wallet && qrDataUrl && qrPayloadJson && (
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-3 p-4 rounded-2xl bg-white border border-vault-border">
            <img
              src={qrDataUrl}
              alt={`Barcode QR Wallet ${wallet.label}`}
              className="w-64 h-64 object-contain"
            />
          </div>

          <div className="p-3 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text-secondary space-y-1">
            <p className="font-semibold text-vault-text flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-nem-teal" />
              <span>Khusus scan untuk impor wallet ke HP</span>
            </p>
            <p>
              Barcode ini dibuat <strong>hanya untuk di-scan oleh aplikasi XemVault di HP</strong> guna
              mengimpor wallet ini ke HP. Buka menu <strong>Impor Wallet PC / Scan Barcode</strong> di HP,
              arahkan kamera langsung ke barcode ini, lalu masukkan PIN/password yang baru saja Anda buat.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <CopyInlineButton value={qrPayloadJson} label="Salin JSON QR" onCopied={onNotify} />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-vault-border">
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1.5 text-xs text-vault-text-secondary hover:text-vault-text cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Buat Ulang</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl bg-vault-card border border-vault-border text-xs font-semibold text-vault-text cursor-pointer"
            >
              Tutup & Bersihkan
            </button>
          </div>
        </div>
      )}
    </ModalSheet>
  );
};
