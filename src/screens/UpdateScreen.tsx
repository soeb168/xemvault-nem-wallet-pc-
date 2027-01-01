import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Monitor,
  Smartphone,
  Terminal,
  FileText,
  RotateCcw,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { APP_VERSION, type AppUpdateAsset } from '../core/types.ts';
import { detectClientPlatform, formatBytes } from '../core/network/marketAndUtils.ts';
import { SectionHeader, VaultCard } from '../components/Common.tsx';

function platformMeta(platform: AppUpdateAsset['platform']): {
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  switch (platform) {
    case 'WINDOWS':
      return { label: 'Windows', Icon: Monitor };
    case 'LINUX':
      return { label: 'Linux', Icon: Terminal };
    case 'ANDROID':
      return { label: 'Android', Icon: Smartphone };
    case 'CHECKSUM':
      return { label: 'SHA-256', Icon: ShieldCheck };
    default:
      return { label: 'File Rilis', Icon: FileText };
  }
}

export const UpdateScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    updateInfo,
    isCheckingUpdate,
    updateError,
    checkForAppUpdate,
    emitToast,
  } = useVault();
  const [reloadingWeb, setReloadingWeb] = useState(false);
  const autoCheckedRef = useRef(false);
  const clientPlatform = detectClientPlatform();

  // Immediately check for latest official release when opening the Update menu (zero setup required)
  useEffect(() => {
    if (autoCheckedRef.current) return;
    autoCheckedRef.current = true;
    void checkForAppUpdate(true, false);
  }, [checkForAppUpdate]);

  const assets = updateInfo?.assets || [];
  const recommendedAsset = assets.find((a) => a.recommended) || null;
  const installerAssets = assets.filter((a) => a.platform !== 'CHECKSUM');
  const checksumAsset = assets.find((a) => a.platform === 'CHECKSUM') || null;

  const handleReloadLatestWeb = async () => {
    setReloadingWeb(true);
    try {
      // Only clear CacheStorage / Service Worker caches; never touch encrypted localStorage/IndexedDB wallets
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
      }
      emitToast('Memuat ulang aplikasi web versi terbaru…');
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('_refresh', String(Date.now()));
      window.location.replace(nextUrl.toString());
    } catch {
      window.location.reload();
    }
  };

  const formattedPublishedDate = (() => {
    if (!updateInfo?.publishedAt) return '';
    try {
      return new Date(updateInfo.publishedAt).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  })();

  const hasUpdate = Boolean(updateInfo?.hasUpdate);

  return (
    <div className="space-y-4">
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
            title="Update Aplikasi"
            subtitle="Pemeriksaan & unduhan rilis resmi XemVault langsung otomatis tanpa konfigurasi"
          />
        </div>
      </div>

      {/* Main Status Card */}
      <VaultCard
        className={`space-y-4 ${
          hasUpdate
            ? 'border-nem-gold/50 bg-nem-gold-dark/15'
            : updateInfo
              ? 'border-nem-teal/40'
              : updateError
                ? 'border-vault-error/40'
                : ''
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-12 h-12 rounded-2xl border flex items-center justify-center shrink-0 ${
                isCheckingUpdate
                  ? 'bg-nem-cyan-dark/60 border-nem-cyan/40 text-nem-cyan'
                  : hasUpdate
                    ? 'bg-nem-gold-dark/60 border-nem-gold/40 text-nem-gold'
                    : updateInfo
                      ? 'bg-nem-teal-dark/60 border-nem-teal/40 text-nem-teal'
                      : 'bg-vault-error-bg border-vault-error/40 text-vault-error'
              }`}
            >
              {isCheckingUpdate ? (
                <RefreshCw className="w-6 h-6 animate-spin" />
              ) : hasUpdate ? (
                <Download className="w-6 h-6" />
              ) : updateInfo ? (
                <CheckCircle2 className="w-6 h-6" />
              ) : (
                <AlertTriangle className="w-6 h-6" />
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-vault-text">
                  {isCheckingUpdate
                    ? 'Memeriksa rilis terbaru…'
                    : hasUpdate
                      ? `Update Baru Tersedia: v${updateInfo?.latestVersion}`
                      : updateInfo
                        ? 'Aplikasi Sudah Versi Terbaru'
                        : updateError
                          ? 'Gagal Memeriksa Update'
                          : 'Siap Memeriksa Pembaruan'}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-vault-elevated border border-vault-border text-[11px] font-mono font-semibold text-vault-text-secondary">
                  Terpasang v{APP_VERSION}
                </span>
              </div>

              <p className="text-xs text-vault-text-secondary leading-relaxed">
                {isCheckingUpdate
                  ? 'Menghubungi repositori rilis resmi XemVault secara otomatis…'
                  : hasUpdate
                    ? `Versi v${updateInfo?.latestVersion} tersedia${formattedPublishedDate ? ` (dirilis ${formattedPublishedDate})` : ''}. Semua saldo & kunci terenkripsi lokal tetap aman saat memperbarui.`
                    : updateInfo
                      ? `Anda sudah menjalankan rilis terbaru v${updateInfo.latestVersion}${formattedPublishedDate ? ` (${formattedPublishedDate})` : ''}.`
                      : updateError || 'Tekan "Cek Ulang Sekarang" untuk memeriksa rilis terbaru.'}
              </p>

              {updateInfo?.checkedAtMs ? (
                <p className="text-[11px] font-mono text-vault-text-tertiary">
                  Terakhir diperiksa:{' '}
                  {new Date(updateInfo.checkedAtMs).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                  {updateInfo.stale ? ' • Data tersimpan (cache sementara)' : ''}
                </p>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            disabled={isCheckingUpdate}
            onClick={() => void checkForAppUpdate(false, true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-nem-cyan-dark border border-nem-cyan/40 text-nem-cyan text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
            <span>{isCheckingUpdate ? 'Memeriksa…' : 'Cek Ulang Sekarang'}</span>
          </button>
        </div>

        {/* Direct One-Click Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-vault-border">
          {recommendedAsset ? (
            <a
              href={recommendedAsset.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold hover:opacity-90"
            >
              <Download className="w-4 h-4" />
              <span>
                {hasUpdate ? 'Update Sekarang' : 'Unduh Installer'} v{updateInfo?.latestVersion} (
                {platformMeta(recommendedAsset.platform).label}
                {recommendedAsset.sizeBytes > 0 ? ` • ${formatBytes(recommendedAsset.sizeBytes)}` : ''})
              </span>
            </a>
          ) : (
            <button
              type="button"
              disabled={reloadingWeb}
              onClick={() => void handleReloadLatestWeb()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold hover:opacity-90 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className={`w-4 h-4 ${reloadingWeb ? 'animate-spin' : ''}`} />
              <span>{reloadingWeb ? 'Memperbarui…' : 'Update & Muat Ulang Sekarang'}</span>
            </button>
          )}

          {recommendedAsset && (
            <button
              type="button"
              disabled={reloadingWeb}
              onClick={() => void handleReloadLatestWeb()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-vault-elevated border border-vault-border text-vault-text text-xs font-semibold hover:border-nem-teal/50 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${reloadingWeb ? 'animate-spin' : ''}`} />
              <span>{reloadingWeb ? 'Memuat ulang…' : 'Muat Ulang Versi Web'}</span>
            </button>
          )}

          {updateInfo?.releasePageUrl && updateInfo.releasePageUrl.startsWith('https://github.com/') && (
            <a
              href={updateInfo.releasePageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-nem-cyan text-xs font-semibold hover:border-nem-cyan/40"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Catatan Rilis GitHub</span>
            </a>
          )}
        </div>
      </VaultCard>

      {/* Release Notes */}
      {updateInfo && (updateInfo.releaseTitle || updateInfo.releaseNotes) && (
        <VaultCard className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-vault-text">
              {updateInfo.releaseTitle || `XemVault v${updateInfo.latestVersion}`}
            </p>
            {formattedPublishedDate && (
              <span className="text-[11px] font-mono text-vault-text-tertiary shrink-0">
                {formattedPublishedDate}
              </span>
            )}
          </div>
          {updateInfo.releaseNotes && (
            <p className="text-xs text-vault-text-secondary whitespace-pre-line leading-relaxed max-h-56 overflow-y-auto">
              {updateInfo.releaseNotes}
            </p>
          )}
        </VaultCard>
      )}

      {/* All Official Downloads */}
      {installerAssets.length > 0 && (
        <VaultCard className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-vault-text">Paket Unduhan Resmi (v{updateInfo?.latestVersion})</p>
              <p className="text-xs text-vault-text-secondary">
                {clientPlatform === 'WINDOWS'
                  ? 'Perangkat terdeteksi: Windows — file setup ditandai rekomendasi.'
                  : clientPlatform === 'LINUX'
                    ? 'Perangkat terdeteksi: Linux — AppImage / DEB siap diunduh.'
                    : clientPlatform === 'ANDROID'
                      ? 'Perangkat terdeteksi: Android — gunakan versi web atau APK bila tersedia.'
                      : 'Pilih paket sesuai sistem operasi perangkat Anda.'}
              </p>
            </div>
            {checksumAsset && (
              <a
                href={checksumAsset.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-vault-elevated border border-vault-border text-[11px] font-mono font-semibold text-nem-teal hover:border-nem-teal/40 shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>SHA256</span>
              </a>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {installerAssets.map((asset) => {
              const { label, Icon } = platformMeta(asset.platform);
              return (
                <a
                  key={asset.name}
                  href={asset.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                    asset.recommended
                      ? 'bg-nem-teal-dark/35 border-nem-teal/50 hover:bg-nem-teal-dark/50'
                      : 'bg-vault-surface border-vault-border hover:border-nem-cyan/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        asset.recommended
                          ? 'bg-nem-teal/20 text-nem-teal'
                          : 'bg-vault-elevated text-vault-text-secondary'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-vault-text truncate">{asset.name}</p>
                      </div>
                      <p className="text-[11px] text-vault-text-tertiary">
                        {label}
                        {asset.sizeBytes > 0 ? ` • ${formatBytes(asset.sizeBytes)}` : ''}
                        {asset.recommended ? ' • Direkomendasikan' : ''}
                      </p>
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-nem-teal shrink-0" />
                </a>
              );
            })}
          </div>
        </VaultCard>
      )}

      <VaultCard className="border-nem-teal/25">
        <div className="flex items-start gap-2.5 text-xs text-vault-text-secondary">
          <CheckCircle2 className="w-4 h-4 text-nem-teal shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Auto-update aktif otomatis saat aplikasi dibuka dan diperiksa berkala tanpa perlu pengaturan apa pun. Data wallet & kunci terenkripsi lokal Anda tidak akan terhapus saat memperbarui.
          </p>
        </div>
      </VaultCard>
    </div>
  );
};
