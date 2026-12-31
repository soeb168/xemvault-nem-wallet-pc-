import React, { useEffect, useState } from 'react';
import {
  ShieldPlus,
  RotateCcw,
  QrCode,
  KeyRound,
  Eye,
  ArrowLeft,
  RefreshCw,
  Camera,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { NemNetworkId } from '../core/types.ts';
import { NemCryptoEngine, type GeneratedNemWallet } from '../core/security/nemCryptoEngine.ts';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { MnemonicWalletEngine, type MnemonicWalletResult } from '../core/security/mnemonicWalletEngine.ts';
import { NemQrParser, type ParsedNemQr } from '../core/security/nemQrParser.ts';
import { CopyInlineButton, ModalSheet } from './Common.tsx';
import { QrCameraScanner } from './QrCameraScanner.tsx';

type Step = 'choose' | 'create_pq' | 'restore_mnemonic' | 'import_qr' | 'decrypt_qr' | 'create_quick' | 'watch_only';

export const AddWalletModal: React.FC<{
  open: boolean;
  defaultNetwork: NemNetworkId;
  initialStep?: Step;
  onClose: () => void;
  onSubmit: (params: {
    label: string;
    address: string;
    privateKeyHex: string | null;
    pqProtected?: boolean;
    hasMnemonicBackup?: boolean;
    pqFingerprint?: string;
    derivationIndex?: number;
  }) => Promise<{ ok: boolean; message: string }>;
  onNotify: (msg: string) => void;
}> = ({ open, defaultNetwork, initialStep = 'choose', onClose, onSubmit, onNotify }) => {
  const [step, setStep] = useState<Step>(initialStep);
  const [network, setNetwork] = useState<NemNetworkId>(defaultNetwork);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Create PQ Mnemonic state
  const [use24, setUse24] = useState(true);
  const [mnemonicWords, setMnemonicWords] = useState<string[]>([]);
  const [passphrase, setPassphrase] = useState('');
  const [pqStep, setPqStep] = useState<1 | 2 | 3>(1);
  const [quizPositions, setQuizPositions] = useState<number[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, string>>({});
  const [derivedPq, setDerivedPq] = useState<MnemonicWalletResult | null>(null);

  // Restore mnemonic state
  const [restorePhrase, setRestorePhrase] = useState('');
  const [restorePass, setRestorePass] = useState('');

  // Quick keypair state
  const [quickWallet, setQuickWallet] = useState<GeneratedNemWallet | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  // QR import state
  const [qrText, setQrText] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pendingEncQr, setPendingEncQr] = useState<Extract<ParsedNemQr, { kind: 'encrypted_pc' }> | null>(null);
  const [qrPassword, setQrPassword] = useState('');

  // Watch-only state
  const [watchAddr, setWatchAddr] = useState('');

  const resetAll = () => {
    setStep('choose');
    setError('');
    setLabel('');
    setPassphrase('');
    setRestorePhrase('');
    setRestorePass('');
    setQrText('');
    setCameraOpen(false);
    setQrPassword('');
    setPendingEncQr(null);
    setWatchAddr('');
    setPqStep(1);
    setSavedConfirmed(false);
  };

  useEffect(() => {
    if (open) {
      setStep(initialStep);
      setNetwork(defaultNetwork);
      setError('');
      setCameraOpen(false);
    } else {
      setCameraOpen(false);
    }
  }, [open, initialStep, defaultNetwork]);

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const startCreatePq = (twentyFour = use24) => {
    setUse24(twentyFour);
    const words = MnemonicWalletEngine.generateMnemonicWords(twentyFour);
    setMnemonicWords(words);
    setQuizPositions(MnemonicWalletEngine.pickQuizPositions(words.length, 3));
    setQuizAnswers({});
    setDerivedPq(null);
    setPqStep(1);
    setError('');
    setStep('create_pq');
  };

  const verifyQuizAndCreatePq = async () => {
    setError('');
    for (const pos of quizPositions) {
      const expected = mnemonicWords[pos - 1]?.toLowerCase();
      const got = (quizAnswers[pos] || '').trim().toLowerCase();
      if (got !== expected) {
        setError(`Kata ke-${pos} tidak cocok. Periksa kembali catatan frasa pemulihan Anda.`);
        return;
      }
    }
    setBusy(true);
    try {
      const derived = await MnemonicWalletEngine.deriveWalletFromMnemonic(mnemonicWords.join(' '), passphrase, network, 0);
      setDerivedPq(derived);
      setPqStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat wallet');
    } finally {
      setBusy(false);
    }
  };

  const finishCreatePq = async () => {
    if (!derivedPq) return;
    setBusy(true);
    const res = await onSubmit({
      label: label.trim() || 'Wallet Kuantum XEM',
      address: derivedPq.wallet.address,
      privateKeyHex: derivedPq.wallet.privateKeyHex,
      pqProtected: true,
      hasMnemonicBackup: true,
      pqFingerprint: derivedPq.pqFingerprintHex,
      derivationIndex: 0,
    });
    setBusy(false);
    if (res.ok) {
      onNotify(res.message);
      handleClose();
    } else {
      setError(res.message);
    }
  };

  const handleRestoreMnemonic = async () => {
    setError('');
    setBusy(true);
    try {
      const derived = await MnemonicWalletEngine.deriveWalletFromMnemonic(restorePhrase, restorePass, network, 0);
      const res = await onSubmit({
        label: label.trim() || 'Wallet Pemulihan',
        address: derived.wallet.address,
        privateKeyHex: derived.wallet.privateKeyHex,
        pqProtected: true,
        hasMnemonicBackup: true,
        pqFingerprint: derived.pqFingerprintHex,
        derivationIndex: 0,
      });
      if (res.ok) {
        onNotify(res.message);
        handleClose();
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Frasa kata tidak valid');
    } finally {
      setBusy(false);
    }
  };

  const handleParseQrContent = async (raw: string) => {
    setError('');
    const parsed = NemQrParser.parse(raw);
    if (parsed.kind === 'invalid') {
      setError(parsed.reason);
      return;
    }
    if (parsed.kind === 'address') {
      const res = await onSubmit({
        label: label.trim() || parsed.label || `Watch ${parsed.address.slice(0, 6)}`,
        address: parsed.address,
        privateKeyHex: null,
      });
      if (res.ok) {
        onNotify(res.message);
        handleClose();
      } else setError(res.message);
      return;
    }
    if (parsed.kind === 'plain_key') {
      const wallet = NemCryptoEngine.deriveFromPrivateKeyHex(parsed.privateKeyHex, parsed.network);
      const res = await onSubmit({
        label: label.trim() || parsed.label || 'Wallet Import',
        address: wallet.address,
        privateKeyHex: wallet.privateKeyHex,
      });
      if (res.ok) {
        onNotify(res.message);
        handleClose();
      } else setError(res.message);
      return;
    }
    setPendingEncQr(parsed);
    setLabel(parsed.walletName);
    setNetwork(parsed.suggestedNetwork);
    setStep('decrypt_qr');
  };

  const handleDecryptPcQr = async () => {
    if (!pendingEncQr) return;
    setError('');
    setBusy(true);
    try {
      const privHex = await NemQrParser.decryptNanoWalletQr(
        pendingEncQr.encryptedPrivKeyHex,
        pendingEncQr.saltHex,
        qrPassword,
      );
      const wallet = NemCryptoEngine.deriveFromPrivateKeyHex(privHex, network);
      if (pendingEncQr.expectedAddress && wallet.address !== pendingEncQr.expectedAddress) {
        setError('Alamat hasil dekripsi tidak cocok dengan alamat di metadata QR. Periksa pilihan jaringan atau file QR.');
        return;
      }
      const res = await onSubmit({
        label: label.trim() || pendingEncQr.walletName,
        address: wallet.address,
        privateKeyHex: wallet.privateKeyHex,
      });
      if (res.ok) {
        onNotify(res.message);
        handleClose();
      } else setError(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendekripsi QR Wallet PC');
    } finally {
      setBusy(false);
    }
  };

  const startQuickCreate = () => {
    setQuickWallet(NemCryptoEngine.generateNewWallet(network));
    setSavedConfirmed(false);
    setError('');
    setStep('create_quick');
  };

  const finishQuickCreate = async () => {
    if (!quickWallet || !savedConfirmed) return;
    setBusy(true);
    const res = await onSubmit({
      label: label.trim() || 'Wallet XEM Baru',
      address: quickWallet.address,
      privateKeyHex: quickWallet.privateKeyHex,
    });
    setBusy(false);
    if (res.ok) {
      onNotify(res.message);
      handleClose();
    } else setError(res.message);
  };

  const finishWatchOnly = async () => {
    setError('');
    const clean = NemAddressValidator.normalizeAddress(watchAddr);
    if (!NemAddressValidator.isValidAddress(clean)) {
      setError('Masukkan alamat NEM valid (40 karakter Base32 diawali N atau T).');
      return;
    }
    setBusy(true);
    const res = await onSubmit({
      label: label.trim() || `Watch ${clean.slice(0, 6)}`,
      address: clean,
      privateKeyHex: null,
    });
    setBusy(false);
    if (res.ok) {
      onNotify(res.message);
      handleClose();
    } else setError(res.message);
  };

  return (
    <ModalSheet
      open={open}
      title={step === 'choose' ? 'Tambah Wallet NEM' : 'Konfigurasi Wallet NEM'}
      subtitle="Semua kunci dienkripsi lokal di brankas AES-256-GCM browser."
      onClose={handleClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {step !== 'choose' && (
          <button
            type="button"
            onClick={() => {
              setCameraOpen(false);
              setStep('choose');
              setError('');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-vault-text-secondary hover:text-vault-text cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke pilihan metode
          </button>
        )}

        {step === 'choose' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 p-1 bg-vault-card border border-vault-border rounded-xl w-fit">
              {(['MAINNET', 'TESTNET'] as NemNetworkId[]).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setNetwork(n)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    network === n ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => startCreatePq(true)}
              className="w-full text-left p-4 rounded-2xl bg-nem-cyan-dark/70 border border-nem-cyan/40 hover:border-nem-cyan transition-colors flex items-start gap-3.5 cursor-pointer"
            >
              <div className="p-2.5 rounded-xl bg-nem-cyan/15 text-nem-cyan shrink-0">
                <ShieldPlus className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-nem-cyan mb-0.5">Paling Aman • Tahan Kuantum</div>
                <div className="text-sm font-bold text-vault-text">Buat Wallet Baru (Frasa Kata Kuantum)</div>
                <p className="text-xs text-vault-text-secondary mt-0.5">
                  12 / 24 kata BIP-39 + kata sandi tambahan, diverifikasi kuis & dilindungi ML-KEM-1024 + ML-DSA-65
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('restore_mnemonic');
              }}
              className="w-full text-left p-4 rounded-2xl bg-nem-gold-dark/60 border border-nem-gold/40 hover:border-nem-gold transition-colors flex items-start gap-3.5 cursor-pointer"
            >
              <div className="p-2.5 rounded-xl bg-nem-gold/15 text-nem-gold shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-nem-gold mb-0.5">Pemulihan SHA3-512</div>
                <div className="text-sm font-bold text-vault-text">Pulihkan dari Frasa Kata (12/24 Kata)</div>
                <p className="text-xs text-vault-text-secondary mt-0.5">
                  Masukkan frasa pemulihan BIP-39 dan kata sandi opsional Anda
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('import_qr');
              }}
              className="w-full text-left p-4 rounded-2xl bg-nem-teal-dark/60 border border-nem-teal/40 hover:border-nem-teal transition-colors flex items-start gap-3.5 cursor-pointer"
            >
              <div className="p-2.5 rounded-xl bg-nem-teal/15 text-nem-teal shrink-0">
                <QrCode className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-nem-teal mb-0.5">JSON / Private Key</div>
                <div className="text-sm font-bold text-vault-text">Impor JSON QR / Private Key</div>
                <p className="text-xs text-vault-text-secondary mt-0.5">
                  Tempel JSON QR type 3 atau 64-char private key hex (barcode QR utama di PC digunakan untuk scan impor wallet ke HP)
                </p>
              </div>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={startQuickCreate}
                className="p-3.5 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-left flex items-center gap-3 cursor-pointer transition-colors"
              >
                <KeyRound className="w-4 h-4 text-vault-text-secondary shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-vault-text">Buat Keypair Cepat</div>
                  <div className="text-[11px] text-vault-text-tertiary">Ed25519-Keccak 32-byte</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep('watch_only');
                }}
                className="p-3.5 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-left flex items-center gap-3 cursor-pointer transition-colors"
              >
                <Eye className="w-4 h-4 text-vault-text-secondary shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-vault-text">Pantau Alamat (Watch-Only)</div>
                  <div className="text-[11px] text-vault-text-tertiary">Tanpa kunci privat</div>
                </div>
              </button>
            </div>
          </div>
        )}

        {step === 'create_pq' && (
          <div className="space-y-4">
            {pqStep === 1 && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold text-vault-text">1. Catat Frasa Kata Pemulihan</div>
                  <div className="flex items-center gap-1 p-1 bg-vault-card border border-vault-border rounded-lg">
                    <button
                      type="button"
                      onClick={() => startCreatePq(false)}
                      className={`px-2 py-1 text-xs rounded-md font-medium cursor-pointer ${
                        !use24 ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary'
                      }`}
                    >
                      12 Kata
                    </button>
                    <button
                      type="button"
                      onClick={() => startCreatePq(true)}
                      className={`px-2 py-1 text-xs rounded-md font-medium cursor-pointer ${
                        use24 ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary'
                      }`}
                    >
                      24 Kata
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 p-3 bg-vault-card border border-vault-border rounded-2xl">
                  {mnemonicWords.map((w, i) => (
                    <div key={i} className="px-2.5 py-1.5 rounded-lg bg-vault-elevated border border-vault-border text-xs font-mono flex items-center gap-1.5">
                      <span className="text-vault-text-tertiary text-[10px] w-4">{i + 1}.</span>
                      <span className="text-vault-text font-semibold">{w}</span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <CopyInlineButton value={mnemonicWords.join(' ')} label="Salin Frasa" onCopied={onNotify} />
                  <button
                    type="button"
                    onClick={() => startCreatePq(use24)}
                    className="inline-flex items-center gap-1.5 text-xs text-nem-cyan hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Acak Ulang
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-vault-text-secondary">Nama Wallet</label>
                  <input
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Contoh: Brankas Utama XEM"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-vault-text-secondary">Kata Sandi Tambahan (Kata ke-25, Opsional)</label>
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Kosongkan jika tidak dipakai"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setPqStep(2)}
                  className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
                >
                  Saya Sudah Mencatat — Lanjut Kuis Verifikasi
                </button>
              </>
            )}

            {pqStep === 2 && (
              <>
                <div className="text-sm font-bold text-vault-text">2. Kuis Verifikasi Cadangan</div>
                <p className="text-xs text-vault-text-secondary">Masukkan kata sesuai nomor urut berikut untuk memastikan catatan Anda akurat.</p>
                <div className="space-y-3">
                  {quizPositions.map((pos) => (
                    <div key={pos} className="space-y-1">
                      <label className="text-xs font-medium text-vault-text-secondary">Kata ke-{pos}</label>
                      <input
                        value={quizAnswers[pos] || ''}
                        onChange={(e) => setQuizAnswers((prev) => ({ ...prev, [pos]: e.target.value }))}
                        placeholder={`Masukkan kata nomor ${pos}`}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
                      />
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPqStep(1)}
                    className="px-4 py-2.5 rounded-xl bg-vault-elevated border border-vault-border text-sm font-medium text-vault-text cursor-pointer"
                  >
                    Lihat Lagi
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={verifyQuizAndCreatePq}
                    className="flex-1 py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Membuat Kunci…' : 'Verifikasi & Turunkan Wallet'}
                  </button>
                </div>
              </>
            )}

            {pqStep === 3 && derivedPq && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-nem-teal-dark/50 border border-nem-teal/40 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-nem-teal shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-bold text-vault-text">Wallet Tahan Kuantum Siap!</div>
                    <div className="text-xs font-mono text-nem-teal break-all">{derivedPq.wallet.address}</div>
                    <div className="text-xs text-vault-text-secondary font-mono">
                      Fingerprint PQ: {derivedPq.pqFingerprintHex}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={finishCreatePq}
                  className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
                >
                  {busy ? 'Menyimpan…' : 'Simpan & Buka Wallet'}
                </button>
              </div>
            )}
          </div>
        )}

        {step === 'restore_mnemonic' && (
          <div className="space-y-3">
            <div className="text-sm font-bold text-vault-text">Pulihkan dari Frasa BIP-39 (12/24 Kata)</div>
            <div className="space-y-1.5">
              <label className="text-xs text-vault-text-secondary">Nama Wallet</label>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Wallet Pemulihan"
                className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-vault-text-secondary">Frasa Kata (dipisahkan spasi)</label>
              <textarea
                rows={4}
                value={restorePhrase}
                onChange={(e) => setRestorePhrase(e.target.value)}
                placeholder="word1 word2 word3 …"
                className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-vault-text-secondary">Kata Sandi Tambahan (Opsional)</label>
              <input
                type="password"
                value={restorePass}
                onChange={(e) => setRestorePass(e.target.value)}
                placeholder="Passphrase jika dulu dipakai"
                className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            <button
              type="button"
              disabled={busy || !restorePhrase.trim()}
              onClick={handleRestoreMnemonic}
              className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Memulihkan…' : 'Pulihkan Wallet'}
            </button>
          </div>
        )}

        {step === 'import_qr' && (
          <div className="space-y-4">
            <div className="space-y-1">
              <div className="text-sm font-bold text-vault-text">Scan Barcode / Impor JSON Wallet</div>
              <p className="text-xs text-vault-text-secondary">
                Catatan: Fitur barcode <strong>QR ke HP</strong> di XemVault PC dibuat khusus untuk{' '}
                <strong>di-scan oleh aplikasi HP guna mengimpor wallet ke HP</strong>.
              </p>
            </div>

            {cameraOpen ? (
              <QrCameraScanner
                onScan={(decoded) => {
                  setCameraOpen(false);
                  setQrText(decoded);
                  void handleParseQrContent(decoded);
                }}
                onCancel={() => setCameraOpen(false)}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setCameraOpen(true);
                }}
                className="w-full py-5 px-4 rounded-2xl border-2 border-nem-teal/50 hover:border-nem-teal bg-nem-teal-dark/50 flex flex-col items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Camera className="w-6 h-6 text-nem-teal" />
                <span className="text-xs font-bold text-vault-text">Scan Barcode (Kamera)</span>
                <span className="text-[11px] text-vault-text-secondary text-center">
                  Arahkan kamera ke barcode wallet
                </span>
              </button>
            )}

            <div className="space-y-1.5">
              <label className="text-xs text-vault-text-secondary">Atau tempel JSON QR / Private Key Hex / Alamat</label>
              <textarea
                rows={4}
                value={qrText}
                onChange={(e) => setQrText(e.target.value)}
                placeholder='{"v":2,"type":3,"data":{"name":"Wallet PC","priv_key":"..."}} atau 64-char hex'
                className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>

            <button
              type="button"
              disabled={busy || !qrText.trim()}
              onClick={() => handleParseQrContent(qrText)}
              className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              Proses Payload QR
            </button>
          </div>
        )}

        {step === 'decrypt_qr' && pendingEncQr && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-nem-teal-dark/50 border border-nem-teal/30">
              <div className="text-xs text-nem-teal font-semibold">QR Wallet PC Terenkripsi Terdeteksi</div>
              <div className="text-sm font-bold text-vault-text mt-0.5">{pendingEncQr.walletName}</div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-vault-text-secondary">Nama Wallet</label>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-vault-text-secondary">Password / PIN 6 Digit Wallet PC / HP</label>
              <input
                type="password"
                value={qrPassword}
                onChange={(e) => setQrPassword(e.target.value)}
                placeholder="Masukkan password atau PIN 6 digit…"
                className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            <button
              type="button"
              disabled={busy || !qrPassword}
              onClick={handleDecryptPcQr}
              className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Mendekripsi…' : 'Dekripsi & Hubungkan Wallet'}
            </button>
          </div>
        )}

        {step === 'create_quick' && quickWallet && (
          <div className="space-y-3">
            <div className="text-sm font-bold text-vault-text">Keypair NEM NIS1 Baru ({network})</div>
            <div className="space-y-2 p-3.5 rounded-xl bg-vault-card border border-vault-border text-xs font-mono">
              <div>
                <span className="text-vault-text-tertiary block font-sans">Alamat</span>
                <span className="text-nem-teal break-all">{quickWallet.address}</span>
              </div>
              <div className="pt-2 border-t border-vault-border">
                <span className="text-vault-text-tertiary block font-sans">Private Key (RAHASIA)</span>
                <span className="text-vault-text break-all">{quickWallet.privateKeyHex}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <CopyInlineButton value={quickWallet.privateKeyHex} label="Salin Private Key" onCopied={onNotify} />
              <button
                type="button"
                onClick={startQuickCreate}
                className="text-xs text-nem-cyan hover:underline cursor-pointer"
              >
                Acak Baru
              </button>
            </div>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Nama Wallet (opsional)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <label className="flex items-start gap-2.5 text-xs text-vault-text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={savedConfirmed}
                onChange={(e) => setSavedConfirmed(e.target.checked)}
                className="mt-0.5 accent-nem-teal"
              />
              <span>Saya sudah menyimpan private key ini secara offline dan memahami tidak ada fitur lupa password.</span>
            </label>
            <button
              type="button"
              disabled={!savedConfirmed || busy}
              onClick={finishQuickCreate}
              className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              Simpan Wallet
            </button>
          </div>
        )}

        {step === 'watch_only' && (
          <div className="space-y-3">
            <div className="text-sm font-bold text-vault-text">Pantau Alamat (Watch-Only)</div>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Nama label (contoh: Cold Storage)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <input
              value={watchAddr}
              onChange={(e) => setWatchAddr(e.target.value)}
              placeholder="NB3HYY-XEBPMK-... (40 karakter)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <button
              type="button"
              disabled={busy || !watchAddr.trim()}
              onClick={finishWatchOnly}
              className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              Tambahkan Wallet Pantauan
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </ModalSheet>
  );
};
