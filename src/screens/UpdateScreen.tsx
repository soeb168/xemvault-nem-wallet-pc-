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
  Clock,
  HardDrive,
  Gauge,
  Loader2,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { APP_VERSION, type AppUpdateAsset, type UpdateProcessStep } from '../core/types.ts';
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

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0,0 dtk';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1).replace('.', ',')} dtk`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${min} mnt ${rem} dtk`;
}

function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '—';
  if (bps < 1024) return `${Math.round(bps)} B/dtk`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/dtk`;
  return `${(bps / (1024 * 1024)).toFixed(2)} MB/dtk`;
}

function estimateDownloadDuration(bytes: number, mbps: number): string {
  if (!bytes || bytes <= 0) return '';
  const bytesPerSec = (mbps * 1_000_000) / 8;
  const sec = Math.max(1, Math.round(bytes / bytesPerSec));
  if (sec < 60) return `~${sec} dtk`;
  return `~${Math.round(sec / 60)} mnt`;
}

export const UpdateScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    updateInfo,
    updateProgress,
    isCheckingUpdate,
    updateError,
    checkForAppUpdate,
    emitToast,
  } = useVault();

  const [reloadingWeb, setReloadingWeb] = useState(false);
  const [applyProgress, setApplyProgress] = useState<{
    percent: number;
    elapsedMs: number;
    bytesReceived: number;
    speedBps: number;
    cachesCleared: number;
    currentLabel: string;
    steps: UpdateProcessStep[];
  } | null>(null);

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
    if (reloadingWeb) return;
    setReloadingWeb(true);
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const getElapsed = () =>
      Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs));

    const makeSteps = (activeIdx: number, details: Record<string, string> = {}): UpdateProcessStep[] => [
      {
        id: 'fetch',
        label: 'Mengunduh berkas aplikasi web terbaru',
        status: activeIdx > 0 ? 'done' : activeIdx === 0 ? 'active' : 'pending',
        detail: details.fetch,
      },
      {
        id: 'cache',
        label: 'Membersihkan cache lama (kunci wallet aman)',
        status: activeIdx > 1 ? 'done' : activeIdx === 1 ? 'active' : 'pending',
        detail: details.cache,
      },
      {
        id: 'sw',
        label: 'Memperbarui registrasi Service Worker',
        status: activeIdx > 2 ? 'done' : activeIdx === 2 ? 'active' : 'pending',
        detail: details.sw,
      },
      {
        id: 'reload',
        label: 'Menerapkan & memuat ulang versi terbaru',
        status: activeIdx > 3 ? 'done' : activeIdx === 3 ? 'active' : 'pending',
        detail: details.reload,
      },
    ];

    let bytesReceived = 0;
    let cachesCleared = 0;

    setApplyProgress({
      percent: 10,
      elapsedMs: 0,
      bytesReceived: 0,
      speedBps: 0,
      cachesCleared: 0,
      currentLabel: 'Mengunduh indeks aplikasi web terbaru…',
      steps: makeSteps(0),
    });

    const tick = window.setInterval(() => {
      setApplyProgress((prev) => (prev ? { ...prev, elapsedMs: getElapsed() } : prev));
    }, 100);

    try {
      // 1) Stream-fetch latest index.html to measure real data bytes & transfer speed
      const probeUrl = new URL(window.location.origin + '/');
      probeUrl.searchParams.set('_update_check', String(Date.now()));
      const resp = await fetch(probeUrl.toString(), { cache: 'no-store' });
      if (resp.body && typeof resp.body.getReader === 'function') {
        const reader = resp.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            bytesReceived += value.byteLength;
            const el = getElapsed();
            setApplyProgress({
              percent: 32,
              elapsedMs: el,
              bytesReceived,
              speedBps: Math.round((bytesReceived * 1000) / Math.max(1, el)),
              cachesCleared: 0,
              currentLabel: `Mengunduh data aplikasi (${formatBytes(bytesReceived) || `${bytesReceived} B`})…`,
              steps: makeSteps(0, { fetch: `${bytesReceived} B diterima` }),
            });
          }
        }
      } else {
        const txt = await resp.text();
        bytesReceived = new TextEncoder().encode(txt).byteLength;
      }

      const fetchDoneMs = getElapsed();
      setApplyProgress({
        percent: 55,
        elapsedMs: fetchDoneMs,
        bytesReceived,
        speedBps: Math.round((bytesReceived * 1000) / Math.max(1, fetchDoneMs)),
        cachesCleared: 0,
        currentLabel: 'Membersihkan cache lama tanpa menyentuh wallet terenkripsi…',
        steps: makeSteps(1, { fetch: `${formatBytes(bytesReceived) || `${bytesReceived} B`} (${formatDuration(fetchDoneMs)})` }),
      });

      // 2) Only clear CacheStorage caches; never touch encrypted localStorage/IndexedDB wallets
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        cachesCleared = keys.length;
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }

      const cacheDoneMs = getElapsed();
      setApplyProgress({
        percent: 78,
        elapsedMs: cacheDoneMs,
        bytesReceived,
        speedBps: Math.round((bytesReceived * 1000) / Math.max(1, cacheDoneMs)),
        cachesCleared,
        currentLabel: 'Memeriksa pembaruan Service Worker…',
        steps: makeSteps(2, {
          fetch: `${formatBytes(bytesReceived) || `${bytesReceived} B`}`,
          cache: `${cachesCleared} cache dibersihkan`,
        }),
      });

      // 3) Trigger SW update if registered
      let swCount = 0;
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        swCount = regs.length;
        await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
      }

      const totalMs = getElapsed();
      setApplyProgress({
        percent: 100,
        elapsedMs: totalMs,
        bytesReceived,
        speedBps: Math.round((bytesReceived * 1000) / Math.max(1, totalMs)),
        cachesCleared,
        currentLabel: `Selesai diproses dalam ${formatDuration(totalMs)}. Memuat ulang…`,
        steps: makeSteps(4, {
          fetch: `${formatBytes(bytesReceived) || `${bytesReceived} B`}`,
          cache: `${cachesCleared} cache`,
          sw: swCount > 0 ? `${swCount} worker diperbarui` : 'Mode langsung',
          reload: `Total ${formatDuration(totalMs)}`,
        }),
      });

      window.clearInterval(tick);
      emitToast(`Update selesai (${formatDuration(totalMs)}). Memuat ulang…`);

      window.setTimeout(() => {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('_refresh', String(Date.now()));
        window.location.replace(nextUrl.toString());
      }, 650);
    } catch {
      window.clearInterval(tick);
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

  // Show active applying process if reloading web, otherwise show update-check progress
  const activeMonitor = applyProgress
    ? {
        title: reloadingWeb ? 'Proses Pembaruan Aplikasi Web' : 'Pembaruan Web Selesai',
        percent: applyProgress.percent,
        elapsedMs: applyProgress.elapsedMs,
        bytesReceived: applyProgress.bytesReceived,
        speedBps: applyProgress.speedBps,
        label: applyProgress.currentLabel,
        steps: applyProgress.steps,
        isRunning: applyProgress.percent < 100,
        isError: false,
      }
    : updateProgress
      ? {
          title:
            updateProgress.phase === 'checking'
              ? 'Proses Pemeriksaan Update Otomatis'
              : updateProgress.phase === 'error'
                ? 'Ringkasan Pemeriksaan (Gagal)'
                : 'Ringkasan Pemeriksaan Update Terakhir',
          percent: updateProgress.percent,
          elapsedMs: updateProgress.elapsedMs,
          bytesReceived: updateProgress.bytesReceived,
          speedBps: updateProgress.speedBps,
          label: updateProgress.currentLabel,
          steps: updateProgress.steps,
          isRunning: updateProgress.phase === 'checking',
          isError: updateProgress.phase === 'error',
        }
      : null;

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
            subtitle="Auto-update dengan pemantauan durasi waktu, progres data, & verifikasi rilis resmi XemVault"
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
                isCheckingUpdate || reloadingWeb
                  ? 'bg-nem-cyan-dark/60 border-nem-cyan/40 text-nem-cyan'
                  : hasUpdate
                    ? 'bg-nem-gold-dark/60 border-nem-gold/40 text-nem-gold'
                    : updateInfo
                      ? 'bg-nem-teal-dark/60 border-nem-teal/40 text-nem-teal'
                      : 'bg-vault-error-bg border-vault-error/40 text-vault-error'
              }`}
            >
              {isCheckingUpdate || reloadingWeb ? (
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
                  {reloadingWeb
                    ? 'Sedang Memperbarui Aplikasi…'
                    : isCheckingUpdate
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
                {reloadingWeb
                  ? 'Mengunduh berkas terbaru, membersihkan cache lama, dan menjaga kunci terenkripsi lokal tetap aman…'
                  : isCheckingUpdate
                    ? 'Menghubungi repositori rilis resmi XemVault & memantau progres transfer data secara langsung…'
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
                  {updateInfo.responseTimeMs ? ` • Durasi ${formatDuration(updateInfo.responseTimeMs)}` : ''}
                  {updateInfo.payloadBytes ? ` • ${formatBytes(updateInfo.payloadBytes) || `${updateInfo.payloadBytes} B`}` : ''}
                  {updateInfo.stale ? ' • Cache cadangan' : updateInfo.cached ? ' • Cache cepat' : ''}
                </p>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            disabled={isCheckingUpdate || reloadingWeb}
            onClick={() => {
              setApplyProgress(null);
              void checkForAppUpdate(false, true);
            }}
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

      {/* Live Elapsed Time & Data Transfer Progress Monitor */}
      {activeMonitor && (
        <VaultCard className={`space-y-3 ${activeMonitor.isError ? 'border-vault-error/40' : 'border-nem-cyan/35'}`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              {activeMonitor.isRunning ? (
                <Loader2 className="w-4 h-4 text-nem-cyan animate-spin shrink-0" />
              ) : activeMonitor.isError ? (
                <AlertTriangle className="w-4 h-4 text-vault-error shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-nem-teal shrink-0" />
              )}
              <p className="text-sm font-bold text-vault-text truncate">{activeMonitor.title}</p>
            </div>
            <span className="text-xs font-mono font-bold text-nem-teal tabular-nums">
              {activeMonitor.percent}%
            </span>
          </div>

          <div className="h-2.5 w-full rounded-full bg-vault-elevated border border-vault-border overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                activeMonitor.isError
                  ? 'bg-vault-error'
                  : activeMonitor.isRunning
                    ? 'bg-nem-cyan'
                    : 'bg-nem-teal'
              }`}
              style={{ width: `${Math.max(4, Math.min(100, activeMonitor.percent))}%` }}
            />
          </div>

          <p className="text-xs text-vault-text-secondary">{activeMonitor.label}</p>

          {/* Real Duration, Data Bytes & Speed Metrics */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
              <div className="flex items-center gap-1 text-[10px] text-vault-text-tertiary">
                <Clock className="w-3 h-3 text-nem-gold" />
                <span>Lama Proses</span>
              </div>
              <div className="text-xs font-mono font-bold text-vault-text tabular-nums mt-0.5">
                {formatDuration(activeMonitor.elapsedMs)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
              <div className="flex items-center gap-1 text-[10px] text-vault-text-tertiary">
                <HardDrive className="w-3 h-3 text-nem-cyan" />
                <span>Data Diproses</span>
              </div>
              <div className="text-xs font-mono font-bold text-vault-text tabular-nums mt-0.5">
                {activeMonitor.bytesReceived > 0
                  ? formatBytes(activeMonitor.bytesReceived) || `${activeMonitor.bytesReceived} B`
                  : '0 B'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
              <div className="flex items-center gap-1 text-[10px] text-vault-text-tertiary">
                <Gauge className="w-3 h-3 text-nem-teal" />
                <span>Kecepatan</span>
              </div>
              <div className="text-xs font-mono font-bold text-vault-text tabular-nums mt-0.5">
                {formatSpeed(activeMonitor.speedBps)}
              </div>
            </div>
          </div>

          {/* Step-by-Step Timeline */}
          <div className="space-y-1.5 pt-2 border-t border-vault-border">
            {activeMonitor.steps.map((step) => (
              <div key={step.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {step.status === 'done' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-nem-teal shrink-0" />
                  ) : step.status === 'active' ? (
                    <Loader2 className="w-3.5 h-3.5 text-nem-cyan animate-spin shrink-0" />
                  ) : step.status === 'error' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-vault-error shrink-0" />
                  ) : (
                    <span className="w-3.5 h-3.5 rounded-full border border-vault-muted shrink-0" />
                  )}
                  <span
                    className={`truncate ${
                      step.status === 'pending' ? 'text-vault-text-tertiary' : 'text-vault-text font-medium'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-vault-text-tertiary shrink-0">
                  {step.detail || (step.durationMs ? formatDuration(step.durationMs) : '')}
                </span>
              </div>
            ))}
          </div>
        </VaultCard>
      )}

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
              const etaFast = asset.sizeBytes > 0 ? estimateDownloadDuration(asset.sizeBytes, 20) : '';
              const etaSlow = asset.sizeBytes > 0 ? estimateDownloadDuration(asset.sizeBytes, 5) : '';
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
                      {etaFast && etaSlow && (
                        <p className="text-[10px] font-mono text-vault-text-tertiary">
                          Estimasi: {etaFast} (20 Mbps) · {etaSlow} (5 Mbps)
                        </p>
                      )}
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
