import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Globe,
  Coins,
  Palette,
  Shield,
  Bell,
  Lock,
  Users,
  RefreshCw,
  Info,
  Mail,
  Coffee,
  ToggleLeft,
  ToggleRight,
  ChevronRight,
  Trash2,
  Plus,
  ExternalLink,
  Monitor,
  HardDrive,
  Volume2,
  Download,
  Eye,
  EyeOff,
} from 'lucide-react';
import { WalletLockManager } from '../core/security/walletLockManager.ts';
import { TxSoundNotifier } from '../core/audio/txSoundNotifier.ts';
import { useVault } from '../core/store/vaultStore.tsx';
import { APP_VERSION, type LayoutWidth, type ThemeMode } from '../core/types.ts';
import { WorldCatalog } from '../core/i18n/worldCatalog.ts';
import { SupportDonationConfig } from '../core/security/supportDonationConfig.ts';
import { KeystoreVault } from '../core/security/keystoreVault.ts';
import { APPS_SCRIPT_SNIPPET, submitContactSheet } from '../core/network/marketAndUtils.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';
import { PatternGrid } from '../components/WalletLockGate.tsx';
import { NemOfficialAttribution } from '../components/NemOfficialAttribution.tsx';

export const SettingsScreen: React.FC<{
  onBack: () => void;
  initialModal?: null | 'contact';
  onOpenUpdate?: () => void;
}> = ({ onBack, initialModal = null, onOpenUpdate }) => {
  const {
    preferences,
    contacts,
    updateInfo,
    updateError,
    isCheckingUpdate,
    updatePrefs,
    setThemeMode,
    setLanguage,
    setFiatCurrency,
    enablePasswordLock,
    enablePatternLock,
    disableWalletLock,
    saveContact,
    deleteContact,
    checkForAppUpdate,
    storageEncrypted,
    wipeAllLocalData,
    emitToast,
  } = useVault();

  const [modal, setModal] = useState<
    null | 'lang' | 'currency' | 'lock' | 'contacts' | 'about' | 'contact' | 'donate' | 'wipe'
  >(initialModal);

  // Language/Currency search
  const [search, setSearch] = useState('');

  // Lock form
  const [lockTab, setLockTab] = useState<'PASSWORD' | 'PATTERN'>('PASSWORD');
  const [currentPassword, setCurrentPassword] = useState('');
  const [currentPattern, setCurrentPattern] = useState<number[]>([]);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [newPattern, setNewPattern] = useState<number[]>([]);
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [lockError, setLockError] = useState('');
  const [lockSaving, setLockSaving] = useState(false);
  const [lockFailedAttempts, setLockFailedAttempts] = useState(0);
  const [lockCooldownUntilMs, setLockCooldownUntilMs] = useState(0);

  const hasExistingPassword = Boolean(preferences.lockPasswordHash && preferences.lockPasswordSalt);
  const hasExistingPattern = Boolean(preferences.lockPatternHash && preferences.lockPatternSalt);
  const isLockActive = preferences.walletLockEnabled && (hasExistingPassword || hasExistingPattern);
  const activeLockIsPattern =
    preferences.walletLockType === 'PATTERN' ? hasExistingPattern : !hasExistingPassword && hasExistingPattern;

  const resetLockForm = () => {
    setCurrentPassword('');
    setCurrentPattern([]);
    setNewPassword('');
    setConfirmNewPassword('');
    setNewPattern([]);
    setShowCurrentPw(false);
    setShowNewPw(false);
    setLockError('');
    setLockSaving(false);
  };

  // Contact book form
  const [cName, setCName] = useState('');
  const [cAddr, setCAddr] = useState('');
  const [cNote, setCNote] = useState('');

  // Contact Us webhook form
  const [webhookUrl, setWebhookUrl] = useState(preferences.contactSheetUrl);
  const [senderName, setSenderName] = useState('');
  const [senderContact, setSenderContact] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [contactBrowserUrl, setContactBrowserUrl] = useState<string | null>(null);

  const activeLang = WorldCatalog.findLanguage(preferences.languageCode);
  const filteredLanguages = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return WorldCatalog.languages;
    return WorldCatalog.languages.filter(
      (l) =>
        l.nativeName.toLowerCase().includes(q) ||
        l.englishName.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q),
    );
  }, [search]);

  const allCurrencies = useMemo(() => {
    let extra: string[] = [];
    try {
      if (preferences.cachedFxRatesJson) {
        extra = Object.keys(JSON.parse(preferences.cachedFxRatesJson) as Record<string, unknown>);
      }
    } catch {
      extra = [];
    }
    return WorldCatalog.getAllCurrencies(extra);
  }, [preferences.cachedFxRatesJson]);
  const filteredCurrencies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allCurrencies;
    return allCurrencies.filter(
      (c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [allCurrencies, search]);

  const getCurrentSecretForVerify = (): string =>
    activeLockIsPattern ? WalletLockManager.encodePattern(currentPattern) : currentPassword;

  const registerLockFailure = (message: string) => {
    const nextFail = lockFailedAttempts + 1;
    if (nextFail >= 5) {
      setLockCooldownUntilMs(Date.now() + 30_000);
      setLockFailedAttempts(0);
      setLockError('Terlalu banyak percobaan gagal. Tunggu 30 detik sebelum mencoba lagi.');
    } else {
      setLockFailedAttempts(nextFail);
      setLockError(message);
    }
    setCurrentPattern([]);
  };

  const handleSaveLock = async () => {
    const now = Date.now();
    if (lockCooldownUntilMs > now) {
      const waitSec = Math.ceil((lockCooldownUntilMs - now) / 1000);
      setLockError(`Terlalu banyak percobaan gagal. Coba lagi dalam ${waitSec} detik.`);
      return;
    }
    setLockError('');

    const currentSecret = isLockActive ? getCurrentSecretForVerify() : undefined;
    if (isLockActive && !currentSecret?.trim()) {
      setLockError(
        activeLockIsPattern
          ? 'Konfirmasi pola lama wajib diisi terlebih dahulu.'
          : 'Konfirmasi password lama wajib diisi terlebih dahulu.',
      );
      return;
    }

    if (lockTab === 'PASSWORD') {
      if (newPassword !== confirmNewPassword) {
        setLockError('Konfirmasi password baru tidak cocok.');
        return;
      }
      setLockSaving(true);
      try {
        const res = await enablePasswordLock(newPassword, currentSecret);
        if (res.ok) {
          setLockFailedAttempts(0);
          setLockCooldownUntilMs(0);
          emitToast(res.message);
          resetLockForm();
          setModal(null);
        } else if (res.message.toLowerCase().includes('lama')) {
          registerLockFailure(res.message);
        } else {
          setLockError(res.message);
        }
      } finally {
        setLockSaving(false);
      }
    } else {
      setLockSaving(true);
      try {
        const res = await enablePatternLock(newPattern, currentSecret);
        if (res.ok) {
          setLockFailedAttempts(0);
          setLockCooldownUntilMs(0);
          emitToast(res.message);
          resetLockForm();
          setModal(null);
        } else if (res.message.toLowerCase().includes('lama')) {
          registerLockFailure(res.message);
        } else {
          setLockError(res.message);
        }
      } finally {
        setLockSaving(false);
      }
    }
  };

  const handleDisableLock = async () => {
    const now = Date.now();
    if (lockCooldownUntilMs > now) {
      const waitSec = Math.ceil((lockCooldownUntilMs - now) / 1000);
      setLockError(`Terlalu banyak percobaan gagal. Coba lagi dalam ${waitSec} detik.`);
      return;
    }
    setLockError('');
    const currentSecret = isLockActive ? getCurrentSecretForVerify() : undefined;
    if (isLockActive && !currentSecret?.trim()) {
      setLockError(
        activeLockIsPattern
          ? 'Konfirmasi pola lama wajib diisi untuk menonaktifkan kunci.'
          : 'Konfirmasi password lama wajib diisi untuk menonaktifkan kunci.',
      );
      return;
    }
    setLockSaving(true);
    try {
      const res = await disableWalletLock(currentSecret);
      if (res.ok) {
        setLockFailedAttempts(0);
        setLockCooldownUntilMs(0);
        resetLockForm();
        setModal(null);
      } else {
        registerLockFailure(res.message);
      }
    } finally {
      setLockSaving(false);
    }
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const res = saveContact(0, cName, cAddr, cNote);
    if (res.ok) {
      setCName('');
      setCAddr('');
      setCNote('');
    } else {
      emitToast(res.message);
    }
  };

  const handleSubmitContactUs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingMsg(true);
    setContactBrowserUrl(null);
    try {
      updatePrefs({ contactSheetUrl: webhookUrl.trim() });
      const res = await submitContactSheet({
        webhookUrl,
        senderName,
        senderContact,
        message: msgBody,
        languageCode: preferences.languageCode,
        network: preferences.selectedNetwork,
        appVersion: APP_VERSION,
      });
      emitToast(res.message);
      if (res.kind === 'browser' && res.url) {
        setContactBrowserUrl(res.url);
      } else if (res.kind === 'sent') {
        setSenderName('');
        setSenderContact('');
        setMsgBody('');
        setModal(null);
      }
    } catch (err) {
      emitToast(err instanceof Error ? err.message : 'Gagal mengirim pesan');
    } finally {
      setSendingMsg(false);
    }
  };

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
          <SectionHeader title="Pengaturan" subtitle={`XemVault Web v${APP_VERSION} • NIS1 Wallet`} />
        </div>
      </div>

      {/* Voluntary Traktir Kopi Banner */}
      <VaultCard
        onClick={() => setModal('donate')}
        className="p-0 overflow-hidden border-nem-gold/40 relative"
      >
        <div className="flex items-center gap-4 p-4">
          <img
            src="/assets/warm_coffee.jpg"
            alt="Traktir Kopi"
            className="w-16 h-16 rounded-xl object-cover border border-nem-gold/30 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-vault-text flex items-center gap-1.5">
              <Coffee className="w-4 h-4 text-nem-gold" />
              <span>Traktir Kopi (Opsional)</span>
            </p>
            <p className="text-xs text-vault-text-secondary mt-0.5">
              XemVault gratis & tanpa iklan. Dukung pengembangan lewat USDT (BEP-20) atau XEM Mainnet.
            </p>
          </div>
          <ChevronRight className="w-5 h-5 text-vault-text-tertiary shrink-0" />
        </div>
      </VaultCard>

      {/* Regional & Appearance */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary px-1">
          Bahasa, Mata Uang & Tampilan
        </p>

        <VaultCard
          onClick={() => {
            setSearch('');
            setModal('lang');
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Globe className="w-5 h-5 text-nem-teal shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-vault-text">Bahasa Aplikasi</p>
                <p className="text-xs text-vault-text-secondary truncate">
                  {activeLang.nativeName} ({preferences.followDeviceLanguage ? 'Otomatis' : activeLang.code})
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-vault-text-tertiary shrink-0" />
          </div>
        </VaultCard>

        <VaultCard
          onClick={() => {
            setSearch('');
            setModal('currency');
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Coins className="w-5 h-5 text-nem-gold shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-vault-text">Mata Uang Fiat</p>
                <p className="text-xs text-vault-text-secondary">{preferences.fiatCurrencyCode}</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-vault-text-tertiary shrink-0" />
          </div>
        </VaultCard>

        <VaultCard>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <Palette className="w-5 h-5 text-nem-cyan shrink-0" />
              <div>
                <p className="text-sm font-semibold text-vault-text">Tema Warna</p>
                <p className="text-xs text-vault-text-secondary">Obsidian Dark / Pearl Light</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {(['DARK', 'LIGHT', 'SYSTEM'] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setThemeMode(mode)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    preferences.themeMode === mode
                      ? 'bg-nem-teal text-slate-950 border-nem-teal font-semibold'
                      : 'bg-vault-elevated text-vault-text-secondary border-vault-border'
                  }`}
                >
                  {mode === 'DARK' ? 'Gelap' : mode === 'LIGHT' ? 'Terang' : 'Sistem'}
                </button>
              ))}
            </div>
          </div>
        </VaultCard>

        <VaultCard>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <Monitor className="w-5 h-5 text-nem-teal shrink-0" />
              <div>
                <p className="text-sm font-semibold text-vault-text">Ukuran Layar Dompet</p>
                <p className="text-xs text-vault-text-secondary">
                  {preferences.layoutWidth === 'FULL'
                    ? 'Penuh — seluruh layar dompet mengikuti lebar monitor (100%)'
                    : preferences.layoutWidth === 'MEDIUM'
                      ? 'Sedang — seluruh layar dompet terpusat & teks lebih ringkas'
                      : 'Kecil — seluruh layar dompet seukuran ponsel (ringkas)'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {([
                { id: 'FULL', label: 'Full' },
                { id: 'MEDIUM', label: 'Sedang' },
                { id: 'COMPACT', label: 'Kecil' },
              ] as Array<{ id: LayoutWidth; label: string }>).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updatePrefs({ layoutWidth: opt.id })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    preferences.layoutWidth === opt.id
                      ? 'bg-nem-teal text-slate-950 border-nem-teal font-semibold'
                      : 'bg-vault-elevated text-vault-text-secondary border-vault-border'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </VaultCard>
      </div>

      {/* Security & Privacy */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary px-1">
          Keamanan & Privasi
        </p>

        <VaultCard
          onClick={() => {
            resetLockForm();
            setLockTab(activeLockIsPattern ? 'PATTERN' : 'PASSWORD');
            setModal('lock');
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Lock className="w-5 h-5 text-nem-teal shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-vault-text">Kunci Aplikasi</p>
                <p className="text-xs text-vault-text-secondary">
                  {preferences.walletLockEnabled
                    ? `Aktif (${preferences.walletLockType === 'PATTERN' ? 'Pola 3×3' : 'Password PBKDF2'})`
                    : 'Nonaktif'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-vault-text-tertiary shrink-0" />
          </div>
        </VaultCard>

        <VaultCard>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Shield className="w-5 h-5 text-nem-cyan shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-vault-text">Pelindung Layar (Screen Shield)</p>
                <p className="text-xs text-vault-text-secondary">
                  Kaburkan konten sensitif saat tab tidak fokus
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updatePrefs({ screenShieldEnabled: !preferences.screenShieldEnabled })}
              className="text-nem-teal cursor-pointer shrink-0"
              aria-label="Toggle screen shield"
            >
              {preferences.screenShieldEnabled ? (
                <ToggleRight className="w-8 h-8" />
              ) : (
                <ToggleLeft className="w-8 h-8 text-vault-text-tertiary" />
              )}
            </button>
          </div>
        </VaultCard>

        <VaultCard>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Bell className="w-5 h-5 text-nem-gold shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-vault-text">Notifikasi Transaksi</p>
                <p className="text-xs text-vault-text-secondary">Tampilkan pemberitahuan aktivitas dompet</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updatePrefs({ txNotificationsEnabled: !preferences.txNotificationsEnabled })}
              className="text-nem-teal cursor-pointer shrink-0"
              aria-label="Toggle notifications"
            >
              {preferences.txNotificationsEnabled ? (
                <ToggleRight className="w-8 h-8" />
              ) : (
                <ToggleLeft className="w-8 h-8 text-vault-text-tertiary" />
              )}
            </button>
          </div>
        </VaultCard>

        <VaultCard>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Volume2 className="w-5 h-5 text-nem-teal shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-vault-text">Suara Notifikasi Koin (Masuk / Keluar)</p>
                  <p className="text-xs text-vault-text-secondary">
                    Bunyi berbeda saat menerima atau mengirim koin XEM
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  updatePrefs({ txNotificationSoundEnabled: !preferences.txNotificationSoundEnabled })
                }
                className="text-nem-teal cursor-pointer shrink-0"
                aria-label="Toggle notification sound"
              >
                {preferences.txNotificationSoundEnabled ? (
                  <ToggleRight className="w-8 h-8" />
                ) : (
                  <ToggleLeft className="w-8 h-8 text-vault-text-tertiary" />
                )}
              </button>
            </div>
            <div className="flex items-center gap-2 pt-2 border-t border-vault-border">
              <button
                type="button"
                onClick={() => {
                  TxSoundNotifier.playCoinIn();
                  emitToast('Tes suara Koin Masuk (+XEM)');
                }}
                className="px-3 py-1.5 rounded-lg bg-nem-teal-dark border border-nem-teal/40 text-nem-teal text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                Tes Suara Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  TxSoundNotifier.playCoinOut();
                  emitToast('Tes suara Koin Keluar (-XEM)');
                }}
                className="px-3 py-1.5 rounded-lg bg-nem-gold-dark border border-nem-gold/40 text-nem-gold text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                Tes Suara Keluar
              </button>
            </div>
          </div>
        </VaultCard>

        <VaultCard>
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <HardDrive className="w-5 h-5 text-nem-teal shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-vault-text">Brankas Penyimpanan Lokal</p>
                  <p className="text-xs text-vault-text-secondary">
                    {storageEncrypted ? 'Terenkripsi penuh AES-256-GCM' : 'Menunggu enkripsi'} ·{' '}
                    {KeystoreVault.getStorageBackendLabel()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal('wipe')}
                className="px-2.5 py-1.5 rounded-lg bg-vault-error-bg text-vault-error border border-vault-error/30 text-[11px] font-semibold cursor-pointer shrink-0"
              >
                Hapus Data
              </button>
            </div>
            <p className="text-[11px] text-vault-text-tertiary leading-relaxed pt-2 border-t border-vault-border">
              Kunci privat, kontak, riwayat, API key bursa, dan pengaturan disimpan terenkripsi lokal di perangkat Anda
              (bukan di server luar).
            </p>
          </div>
        </VaultCard>
      </div>

      {/* Contacts, Update & About */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary px-1">
          Lainnya
        </p>

        <VaultCard onClick={() => setModal('contacts')}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Users className="w-5 h-5 text-nem-teal" />
              <div>
                <p className="text-sm font-semibold text-vault-text">Buku Kontak NEM</p>
                <p className="text-xs text-vault-text-secondary">{contacts.length} kontak tersimpan</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-vault-text-tertiary" />
          </div>
        </VaultCard>

        <VaultCard className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <RefreshCw className={`w-5 h-5 text-nem-cyan shrink-0 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-semibold text-vault-text">Auto-Update Otomatis & Rilis</p>
                  <span className="px-2 py-0.5 rounded-md bg-nem-teal-dark border border-nem-teal/40 text-[10px] font-mono font-bold text-nem-teal">
                    v{APP_VERSION}
                  </span>
                </div>
                <p className="text-xs text-vault-text-secondary mt-0.5">
                  Langsung aktif otomatis tanpa perlu pengaturan tambahan — cukup tekan Update atau Cek Sekarang.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-2.5 border-t border-vault-border space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs min-w-0">
                {updateInfo ? (
                  <span className={updateInfo.hasUpdate ? 'text-nem-gold font-semibold' : 'text-nem-teal font-semibold'}>
                    {updateInfo.hasUpdate
                      ? `Tersedia pembaruan v${updateInfo.latestVersion}`
                      : `Aplikasi sudah rilis terbaru (v${APP_VERSION})`}
                  </span>
                ) : updateError ? (
                  <span className="text-nem-gold">{updateError}</span>
                ) : (
                  <span className="text-vault-text-secondary">Siap memeriksa & memperbarui langsung</span>
                )}
                {updateInfo?.checkedAtMs ? (
                  <span className="text-[11px] font-mono text-vault-text-tertiary ml-2">
                    ({new Date(updateInfo.checkedAtMs).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })})
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isCheckingUpdate}
                  onClick={() => void checkForAppUpdate(false, true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-nem-cyan-dark border border-nem-cyan/40 text-nem-cyan text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                  {isCheckingUpdate ? 'Memeriksa…' : 'Cek Sekarang'}
                </button>
                {onOpenUpdate && (
                  <button
                    type="button"
                    onClick={onOpenUpdate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-nem-teal text-slate-950 text-xs font-bold cursor-pointer hover:opacity-90"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Update Langsung
                  </button>
                )}
              </div>
            </div>

            {updateInfo && (
              <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border space-y-2">
                {updateInfo.releaseTitle && (
                  <p className="text-xs font-bold text-vault-text">{updateInfo.releaseTitle}</p>
                )}
                {updateInfo.releaseNotes && (
                  <p className="text-[11px] text-vault-text-secondary whitespace-pre-line line-clamp-4 leading-relaxed">
                    {updateInfo.releaseNotes.slice(0, 500)}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {updateInfo.apkDownloadUrl &&
                    (updateInfo.apkDownloadUrl.startsWith('https://github.com/') ||
                      updateInfo.apkDownloadUrl.startsWith('https://release-assets.githubusercontent.com/')) && (
                      <a
                        href={updateInfo.apkDownloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-nem-teal text-slate-950 text-xs font-bold"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Unduh Rilis v{updateInfo.latestVersion}
                      </a>
                    )}
                  {updateInfo.releasePageUrl && updateInfo.releasePageUrl.startsWith('https://github.com/') && (
                    <a
                      href={updateInfo.releasePageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-vault-elevated border border-vault-border text-nem-cyan text-xs font-semibold"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Buka Rilis GitHub
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </VaultCard>

        <VaultCard onClick={() => setModal('contact')}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Mail className="w-5 h-5 text-nem-gold" />
              <div>
                <p className="text-sm font-semibold text-vault-text">Hubungi Kami</p>
                <p className="text-xs text-vault-text-secondary">Kirim pesan, saran, atau laporan bug ke pemilik dompet</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-vault-text-tertiary" />
          </div>
        </VaultCard>

        <VaultCard onClick={() => setModal('about')}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Info className="w-5 h-5 text-vault-text-secondary" />
              <div>
                <p className="text-sm font-semibold text-vault-text">Tentang NEM & XemVault</p>
                <p className="text-xs text-vault-text-secondary">Sumber dev resmi NEM (XEM) GitHub & nem.io</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-vault-text-tertiary" />
          </div>
        </VaultCard>
      </div>

      {/* Language Modal */}
      <ModalSheet open={modal === 'lang'} title="Pilih Bahasa" onClose={() => setModal(null)}>
        <div className="space-y-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari bahasa…"
            className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
          />
          <button
            type="button"
            onClick={() => {
              setLanguage('SYSTEM');
              setModal(null);
            }}
            className="w-full text-left px-3 py-2.5 rounded-xl bg-vault-elevated border border-vault-border text-xs font-semibold text-nem-teal cursor-pointer"
          >
            🌐 Ikuti Bahasa Perangkat (Otomatis)
          </button>
          <div className="max-h-72 overflow-y-auto space-y-1">
            {filteredLanguages.map((lang) => (
              <button
                key={lang.code}
                type="button"
                onClick={() => {
                  setLanguage(lang.code);
                  setModal(null);
                }}
                className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between text-sm cursor-pointer ${
                  preferences.languageCode === lang.code && !preferences.followDeviceLanguage
                    ? 'bg-nem-teal/15 text-nem-teal font-semibold'
                    : 'hover:bg-vault-elevated text-vault-text'
                }`}
              >
                <span>{lang.nativeName}</span>
                <span className="text-[11px] font-mono text-vault-text-tertiary">{lang.code}</span>
              </button>
            ))}
          </div>
        </div>
      </ModalSheet>

      {/* Currency Modal */}
      <ModalSheet open={modal === 'currency'} title="Pilih Mata Uang Fiat" onClose={() => setModal(null)}>
        <div className="space-y-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari USD, IDR, JPY, EUR…"
            className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
          />
          <div className="max-h-72 overflow-y-auto space-y-1">
            {filteredCurrencies.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => {
                  setFiatCurrency(c.code);
                  setModal(null);
                }}
                className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between text-sm cursor-pointer ${
                  preferences.fiatCurrencyCode === c.code
                    ? 'bg-nem-teal/15 text-nem-teal font-semibold'
                    : 'hover:bg-vault-elevated text-vault-text'
                }`}
              >
                <span>
                  {c.symbol} {c.name}
                </span>
                <span className="text-xs font-mono text-vault-text-tertiary">{c.code}</span>
              </button>
            ))}
          </div>
        </div>
      </ModalSheet>

      {/* Wallet Lock Modal */}
      <ModalSheet
        open={modal === 'lock'}
        title="Pengaturan Kunci Aplikasi"
        subtitle="Password di-hash dengan PBKDF2-HMAC-SHA256 (100.000 iterasi)."
        onClose={() => {
          resetLockForm();
          setModal(null);
        }}
      >
        <div className="space-y-4">
          {isLockActive && (
            <div className="p-3 rounded-xl bg-nem-gold-dark/25 border border-nem-gold/40 space-y-2.5">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-nem-gold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    Wajib Konfirmasi {activeLockIsPattern ? 'Pola Lama' : 'Password Lama'}
                  </span>
                </p>
                <p className="text-[11px] text-vault-text-secondary">
                  Demi keamanan, verifikasi {activeLockIsPattern ? 'pola' : 'password'} saat ini wajib sebelum membuat
                  password baru, mengganti metode kunci, atau menonaktifkan kunci.
                </p>
              </div>
              {activeLockIsPattern ? (
                <PatternGrid
                  selected={currentPattern}
                  onChange={setCurrentPattern}
                  disabled={lockSaving}
                />
              ) : (
                <div className="relative">
                  <input
                    type={showCurrentPw ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Masukkan password lama Anda…"
                    autoComplete="current-password"
                    className="w-full pl-3 pr-10 py-2.5 rounded-xl bg-vault-bg border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-gold"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((s) => !s)}
                    className="p-1.5 text-vault-text-tertiary hover:text-vault-text absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label={showCurrentPw ? 'Sembunyikan password lama' : 'Tampilkan password lama'}
                  >
                    {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {(['PASSWORD', 'PATTERN'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setLockTab(tab);
                  setLockError('');
                }}
                className={`py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                  lockTab === tab
                    ? 'bg-nem-teal text-slate-950 border-nem-teal'
                    : 'bg-vault-card text-vault-text-secondary border-vault-border'
                }`}
              >
                {tab === 'PASSWORD' ? 'Password Baru' : 'Pola 3×3 Baru'}
              </button>
            ))}
          </div>

          {lockTab === 'PASSWORD' ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs text-vault-text-secondary block">Password Baru (min. 6 karakter)</label>
                <div className="relative">
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Masukkan password kuat…"
                    autoComplete="new-password"
                    className="w-full pl-3 pr-10 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((s) => !s)}
                    className="p-1.5 text-vault-text-tertiary hover:text-vault-text absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    aria-label={showNewPw ? 'Sembunyikan password baru' : 'Tampilkan password baru'}
                  >
                    {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-vault-text-secondary block">Ulangi Password Baru</label>
                <input
                  type={showNewPw ? 'text' : 'password'}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Ketik ulang password baru…"
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-vault-text-secondary text-center">Pilih minimal 4 titik berurutan:</p>
              <PatternGrid selected={newPattern} onChange={setNewPattern} disabled={lockSaving} />
            </div>
          )}

          {lockError && (
            <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
              {lockError}
            </div>
          )}

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-vault-card border border-vault-border cursor-pointer">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-vault-text">Kunci otomatis saat pindah tab</p>
              <p className="text-[11px] text-vault-text-secondary">
                Jika aktif, dompet mengunci setelah 30 detik di latar belakang. Nonaktif mencegah keluar tiba-tiba.
              </p>
            </div>
            <input
              type="checkbox"
              checked={preferences.autoLockOnBackground}
              onChange={(e) => updatePrefs({ autoLockOnBackground: e.target.checked })}
              className="accent-nem-teal w-4 h-4 shrink-0"
            />
          </label>

          <div className="flex items-center justify-between gap-2 pt-2 flex-wrap">
            {isLockActive ? (
              <button
                type="button"
                disabled={lockSaving || (activeLockIsPattern ? currentPattern.length < 4 : !currentPassword)}
                onClick={() => void handleDisableLock()}
                className="px-3.5 py-2.5 rounded-xl bg-vault-error-bg text-vault-error text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Nonaktifkan Kunci
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={
                lockSaving ||
                (isLockActive && (activeLockIsPattern ? currentPattern.length < 4 : !currentPassword)) ||
                (lockTab === 'PASSWORD'
                  ? newPassword.length < 6 || confirmNewPassword.length === 0
                  : newPattern.length < 4)
              }
              onClick={() => void handleSaveLock()}
              className="px-4 py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {lockSaving ? 'Memverifikasi…' : 'Simpan Kunci'}
            </button>
          </div>
        </div>
      </ModalSheet>

      {/* Contacts Modal */}
      <ModalSheet open={modal === 'contacts'} title="Buku Kontak NEM" onClose={() => setModal(null)}>
        <div className="space-y-4">
          <form onSubmit={handleAddContact} className="space-y-2.5 p-3 rounded-xl bg-vault-card border border-vault-border">
            <input
              type="text"
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              placeholder="Nama kontak"
              required
              className="w-full px-3 py-2 rounded-lg bg-vault-bg border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <input
              type="text"
              value={cAddr}
              onChange={(e) => setCAddr(e.target.value)}
              placeholder="Alamat NEM (N… / T…)"
              required
              className="w-full px-3 py-2 rounded-lg bg-vault-bg border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={cNote}
                onChange={(e) => setCNote(e.target.value)}
                placeholder="Catatan (opsional)"
                className="flex-1 px-3 py-2 rounded-lg bg-vault-bg border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-nem-teal text-slate-950 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Simpan
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {contacts.length === 0 ? (
              <p className="text-xs text-vault-text-tertiary text-center py-4">Belum ada kontak tersimpan.</p>
            ) : (
              contacts.map((c) => (
                <div
                  key={c.id}
                  className="p-3 rounded-xl bg-vault-card border border-vault-border flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-vault-text truncate">{c.name}</p>
                    <p className="text-[11px] font-mono text-vault-text-secondary break-all">{c.address}</p>
                    {c.note && <p className="text-[11px] text-vault-text-tertiary mt-0.5">{c.note}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteContact(c.id)}
                    className="p-1.5 rounded-lg text-vault-error hover:bg-vault-error-bg cursor-pointer shrink-0"
                    aria-label="Hapus kontak"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </ModalSheet>

      {/* About Modal */}
      <ModalSheet open={modal === 'about'} title="Tentang XemVault" onClose={() => setModal(null)}>
        <div className="space-y-3 text-xs text-vault-text-secondary leading-relaxed">
          <div className="flex items-center gap-3 p-3 rounded-xl bg-vault-card border border-vault-border">
            <img src="/assets/xem_vault_icon_256.png" alt="XemVault" className="w-12 h-12 rounded-xl object-contain" />
            <div>
              <p className="text-sm font-bold text-vault-text">XemVault Web v{APP_VERSION}</p>
              <p className="text-[11px] text-nem-teal">NEM (XEM) NIS1 Non-Custodial Wallet</p>
            </div>
          </div>
          <p>
            XemVault adalah dompet NEM (XEM) non-custodial yang menjalankan kriptografi Ed25519-Keccak,
            BIP-39 mnemonic, dan pengamanan amplop cadangan pasca-kuantum (FIPS 203 ML-KEM-1024 + FIPS 204 ML-DSA-65)
            langsung di perangkat Anda.
          </p>
          <p>
            Kunci privat dienkripsi dengan AES-256-GCM melalui Web Crypto API dan tidak pernah dikirim ke server mana pun.
            Server proxy internal hanya meneruskan permintaan baca/siar ke node NIS1 dan bursa yang diizinkan.
          </p>
          <NemOfficialAttribution compact />
          {updateInfo?.releasePageUrl && updateInfo.releasePageUrl.startsWith('https://github.com/') && (
            <a
              href={updateInfo.releasePageUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-nem-teal font-semibold hover:underline"
            >
              <span>Buka Rilis GitHub</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </ModalSheet>

      {/* Contact Us Modal */}
      <ModalSheet
        open={modal === 'contact'}
        title="Hubungi Kami"
        subtitle="Kirim pesan langsung kepada pemilik dompet XemVault."
        onClose={() => setModal(null)}
      >
        <form onSubmit={handleSubmitContactUs} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              placeholder="Nama Anda"
              className="px-3 py-2 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <input
              type="text"
              value={senderContact}
              onChange={(e) => setSenderContact(e.target.value)}
              placeholder="Email / Telegram"
              className="px-3 py-2 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <textarea
            value={msgBody}
            onChange={(e) => setMsgBody(e.target.value)}
            placeholder="Tulis pesan, pertanyaan, atau laporan bug…"
            rows={4}
            required
            className="w-full px-3 py-2 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
          />
          {!webhookUrl.trim() && (
            <p className="text-[11px] text-nem-gold bg-nem-gold-dark/30 border border-nem-gold/30 rounded-xl px-3 py-2">
              Alamat penerima pesan belum diatur oleh pemilik. Silakan atur pada bagian Pengaturan Lanjutan di bawah atau hubungi lewat GitHub.
            </p>
          )}
          <button
            type="submit"
            disabled={sendingMsg || !webhookUrl.trim()}
            className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs disabled:opacity-50 cursor-pointer"
          >
            {sendingMsg ? 'Mengirim…' : 'Kirim Pesan'}
          </button>

          {contactBrowserUrl && contactBrowserUrl.startsWith('https://docs.google.com/') && (
            <a
              href={contactBrowserUrl}
              target="_blank"
              rel="noreferrer"
              className="w-full py-2 px-3 rounded-xl bg-nem-cyan-dark border border-nem-cyan/40 text-nem-cyan text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-vault-elevated"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka Formulir Pesan di Tab Baru</span>
            </a>
          )}

          <details className="pt-2 border-t border-vault-border">
            <summary className="text-[11px] font-medium text-vault-text-tertiary cursor-pointer">
              Pengaturan penerima pesan (lanjutan · khusus pemilik)
            </summary>
            <div className="mt-2 space-y-2">
              <div className="space-y-1">
                <label className="text-[11px] text-vault-text-secondary block">URL Penerima Pesan (HTTPS)</label>
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/…/exec"
                  className="w-full px-3 py-2 rounded-xl bg-vault-card border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
                />
              </div>
              <pre className="p-2.5 rounded-lg bg-vault-bg border border-vault-border text-[10px] font-mono text-vault-text-secondary overflow-x-auto">
                {APPS_SCRIPT_SNIPPET}
              </pre>
              <CopyInlineButton value={APPS_SCRIPT_SNIPPET} label="Salin Snippet" onCopied={emitToast} />
            </div>
          </details>
        </form>
      </ModalSheet>

      {/* Voluntary Coffee Donation Modal */}
      <ModalSheet
        open={modal === 'donate'}
        title="Traktir Kopi (Sukarela)"
        subtitle="100% opsional — semua fitur XemVault tetap gratis selamanya."
        onClose={() => setModal(null)}
      >
        <div className="space-y-4">
          <div className="relative rounded-2xl overflow-hidden border border-nem-gold/30 h-28">
            <img src="/assets/warm_coffee.jpg" alt="Kopi hangat" className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent flex items-end p-3">
              <p className="text-xs font-medium text-white">
                Terima kasih telah mendukung pengembangan open-source XemVault!
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-vault-card border border-vault-border space-y-2 text-center">
              <p className="text-xs font-bold text-vault-text">{SupportDonationConfig.USDT_NETWORK_LABEL}</p>
              <img
                src="/assets/qr_usdt_bep20.png"
                alt="QR USDT BEP-20"
                className="w-32 h-32 mx-auto rounded-lg bg-white p-1"
              />
              <p className="font-mono text-[10px] text-vault-text-secondary break-all">
                {SupportDonationConfig.USDT_BEP20_ADDRESS}
              </p>
              <CopyInlineButton
                value={SupportDonationConfig.USDT_BEP20_ADDRESS}
                label="Salin USDT"
                onCopied={emitToast}
              />
            </div>

            <div className="p-3 rounded-xl bg-vault-card border border-vault-border space-y-2 text-center">
              <p className="text-xs font-bold text-vault-text">{SupportDonationConfig.XEM_NETWORK_LABEL}</p>
              <img
                src="/assets/qr_xem_mainnet.png"
                alt="QR XEM Mainnet"
                className="w-32 h-32 mx-auto rounded-lg bg-white p-1"
              />
              <p className="font-mono text-[10px] text-vault-text-secondary break-all">
                {SupportDonationConfig.XEM_MAINNET_ADDRESS}
              </p>
              <CopyInlineButton
                value={SupportDonationConfig.XEM_MAINNET_ADDRESS}
                label="Salin XEM"
                onCopied={emitToast}
              />
            </div>
          </div>
        </div>
      </ModalSheet>

      {/* Confirm Wipe Local Storage Modal */}
      <ModalSheet
        open={modal === 'wipe'}
        title="Hapus Semua Data Lokal?"
        subtitle="Tindakan ini menghapus seluruh wallet, kontak, riwayat, API key bursa, dan kunci enkripsi dari perangkat ini."
        onClose={() => setModal(null)}
      >
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error leading-relaxed">
            Pastikan Anda sudah mencadangkan <strong>frasa pemulihan 24-kata</strong> atau <strong>private key</strong> Anda
            sebelum menghapus. Data yang dihapus tidak bisa dipulihkan tanpa cadangan.
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setModal(null)}
              className="px-4 py-2 rounded-xl bg-vault-card border border-vault-border text-xs font-semibold text-vault-text cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                void wipeAllLocalData();
                setModal(null);
              }}
              className="px-4 py-2 rounded-xl bg-vault-error text-white text-xs font-semibold cursor-pointer"
            >
              Ya, Hapus Bersih
            </button>
          </div>
        </div>
      </ModalSheet>
    </div>
  );
};
