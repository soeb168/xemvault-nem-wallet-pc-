import React, { useEffect, useRef, useState } from 'react';
import {
  Wallet,
  Server,
  CandlestickChart,
  ArrowLeftRight,
  Compass,
  ShieldCheck,
  Settings,
  Lock,
  AlertTriangle,
  Mail,
  Activity,
  Download,
} from 'lucide-react';
import { useVault } from './core/store/vaultStore.tsx';
import { APP_VERSION } from './core/types.ts';
import { getLocalizedStrings } from './core/i18n/localizedStrings.ts';
import { WalletScreen } from './screens/WalletScreen.tsx';
import { NodesScreen } from './screens/NodesScreen.tsx';
import { TradingScreen } from './screens/TradingScreen.tsx';
import { TransferScreen } from './screens/TransferScreen.tsx';
import { NemHubScreen } from './screens/NemHubScreen.tsx';
import { WalletsScreen } from './screens/WalletsScreen.tsx';
import { SecurityAuditScreen } from './screens/SecurityAuditScreen.tsx';
import { PayoutScreen } from './screens/PayoutScreen.tsx';
import { SettingsScreen } from './screens/SettingsScreen.tsx';
import { UpdateScreen } from './screens/UpdateScreen.tsx';
import { WalletLockGate } from './components/WalletLockGate.tsx';
import { ToastBar } from './components/Common.tsx';
import { NemOfficialAttribution } from './components/NemOfficialAttribution.tsx';

type MainTab = 'wallet' | 'nodes' | 'trading' | 'transfer' | 'ecosystem';
type SubScreen = null | 'wallets' | 'settings' | 'contact' | 'audit' | 'payout' | 'update';

export const App: React.FC = () => {
  const {
    preferences,
    activeNode,
    networkNodes,
    onlineNodeCount,
    syncStatus,
    auditReport,
    updateInfo,
    toastMessage,
    isHydrated,
    isBrowserOnline,
    storageIntegrityWarning,
    emitToast,
    dismissToast,
  } = useVault();
  const s = getLocalizedStrings(preferences.languageCode);

  const [tab, setTab] = useState<MainTab>('wallet');
  const [transferSub, setTransferSub] = useState<number>(0);
  const [subScreen, setSubScreen] = useState<SubScreen>(null);
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const lockInitRef = useRef(false);
  const [isBlurred, setIsBlurred] = useState(false);
  const [routeBadgeKey, setRouteBadgeKey] = useState(0);
  const [showRouteBadge, setShowRouteBadge] = useState(false);

  // Initialize lock strictly after encrypted local storage finishes hydrating
  useEffect(() => {
    if (!isHydrated || lockInitRef.current) return;
    lockInitRef.current = true;
    if (preferences.walletLockEnabled) {
      setIsLocked(true);
    }
  }, [isHydrated, preferences.walletLockEnabled]);

  // Show reassuring live security badge briefly every time the user switches menu/screen
  useEffect(() => {
    setRouteBadgeKey((k) => k + 1);
    setShowRouteBadge(true);
    const t = window.setTimeout(() => setShowRouteBadge(false), 2400);
    return () => window.clearTimeout(t);
  }, [tab, subScreen]);

  const isSafe = !auditReport || auditReport.failCount === 0;
  const securityLabel = auditReport
    ? isSafe
      ? `Aman · Skor ${auditReport.score}/100`
      : `Perlu Cek · Skor ${auditReport.score}/100`
    : 'Memeriksa keamanan…';
  const isScanning = syncStatus.kind === 'scanning';
  const isOnline = isBrowserOnline && Boolean(activeNode?.online);
  const onlineBadgeLabel = !isBrowserOnline
    ? 'Offline · Tidak Ada Internet'
    : isScanning
      ? 'Memindai Node…'
      : isOnline
        ? `Online · ${activeNode?.latencyMs || 0}ms`
        : 'Offline · Node Terputus';

  // Apply whole-wallet display scale class (Full / Sedang / Kecil) to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('layout-full', 'layout-medium', 'layout-compact');
    if (preferences.layoutWidth === 'MEDIUM') {
      root.classList.add('layout-medium');
    } else if (preferences.layoutWidth === 'COMPACT') {
      root.classList.add('layout-compact');
    } else {
      root.classList.add('layout-full');
    }
  }, [preferences.layoutWidth]);

  // Keep lock state consistent when lock is disabled in Settings
  useEffect(() => {
    if (!preferences.walletLockEnabled && isLocked) {
      setIsLocked(false);
    }
  }, [preferences.walletLockEnabled, isLocked]);

  // Screen shield blur & optional auto-lock with 30s grace period so brief tab switches or file dialogs don't kick users out
  useEffect(() => {
    let lockTimer: number | null = null;
    const clearLockTimer = () => {
      if (lockTimer !== null) {
        window.clearTimeout(lockTimer);
        lockTimer = null;
      }
    };
    const onBlur = () => {
      if (preferences.screenShieldEnabled) setIsBlurred(true);
    };
    const onFocus = () => {
      clearLockTimer();
      setIsBlurred(false);
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (preferences.screenShieldEnabled) setIsBlurred(true);
        if (preferences.walletLockEnabled && preferences.autoLockOnBackground) {
          clearLockTimer();
          lockTimer = window.setTimeout(() => {
            if (document.hidden) setIsLocked(true);
          }, 30_000);
        }
      } else {
        clearLockTimer();
        setIsBlurred(false);
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearLockTimer();
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [preferences.screenShieldEnabled, preferences.walletLockEnabled, preferences.autoLockOnBackground]);

  const navigateTab = (next: MainTab, nextTransferSub?: number) => {
    setSubScreen(null);
    setTab(next);
    if (next === 'transfer' && typeof nextTransferSub === 'number') {
      setTransferSub(nextTransferSub);
    }
  };

  if (!isHydrated) {
    return (
      <div className="min-h-screen bg-vault-bg text-vault-text flex flex-col items-center justify-center p-6 space-y-3">
        <div className="w-16 h-16 rounded-2xl bg-nem-teal-dark border border-nem-teal/40 flex items-center justify-center">
          <img src="/assets/xem_vault_icon_256.png" alt="XemVault" className="w-12 h-12 rounded-xl object-contain" />
        </div>
        <p className="text-sm font-bold text-vault-text">Membuka Brankas Terenkripsi…</p>
        <p className="text-xs text-vault-text-secondary text-center max-w-xs">
          Memverifikasi integritas penyimpanan lokal AES-256-GCM
        </p>
      </div>
    );
  }

  if (isLocked && preferences.walletLockEnabled) {
    return (
      <>
        <WalletLockGate prefs={preferences} onUnlocked={() => setIsLocked(false)} />
        <ToastBar message={toastMessage} onClose={dismissToast} />
      </>
    );
  }

  const navItems: Array<{ id: MainTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'wallet', label: s.navHome || 'Beranda', icon: Wallet },
    { id: 'nodes', label: s.navNodes || 'Node', icon: Server },
    { id: 'trading', label: s.navTrading || 'Trading', icon: CandlestickChart },
    { id: 'transfer', label: s.navSend || 'Kirim / Terima', icon: ArrowLeftRight },
    { id: 'ecosystem', label: s.navFeatures || 'Fitur', icon: Compass },
  ];

  const renderContent = () => {
    if (subScreen === 'wallets') {
      return (
        <div className="w-full px-2.5 sm:px-4 py-3">
          <WalletsScreen onBack={() => setSubScreen(null)} />
        </div>
      );
    }
    if (subScreen === 'audit') {
      return (
        <div className="w-full px-2.5 sm:px-4 py-3">
          <SecurityAuditScreen onBack={() => setSubScreen(null)} />
        </div>
      );
    }
    if (subScreen === 'payout') {
      return (
        <div className="w-full px-2.5 sm:px-4 py-3">
          <PayoutScreen onBack={() => setSubScreen(null)} />
        </div>
      );
    }
    if (subScreen === 'update') {
      return (
        <div className="w-full px-2.5 sm:px-4 py-3">
          <UpdateScreen onBack={() => setSubScreen(null)} />
        </div>
      );
    }
    if (subScreen === 'settings' || subScreen === 'contact') {
      return (
        <div className="w-full px-2.5 sm:px-4 py-3">
          <SettingsScreen
            key={subScreen}
            initialModal={subScreen === 'contact' ? 'contact' : null}
            onBack={() => setSubScreen(null)}
            onOpenUpdate={() => setSubScreen('update')}
          />
        </div>
      );
    }

    switch (tab) {
      case 'nodes':
        return <NodesScreen />;
      case 'trading':
        return <TradingScreen />;
      case 'transfer':
        return <TransferScreen initialTab={transferSub} />;
      case 'ecosystem':
        return <NemHubScreen onOpenPayout={() => setSubScreen('payout')} />;
      default:
        return (
          <WalletScreen
            onNavigateTab={navigateTab}
            onOpenSubScreen={(sub) => setSubScreen(sub)}
            onLockNow={() => {
              if (preferences.walletLockEnabled) setIsLocked(true);
            }}
          />
        );
    }
  };

  const isCompactLayout = preferences.layoutWidth === 'COMPACT';
  const isMediumLayout = preferences.layoutWidth === 'MEDIUM';
  const shellWidthClass = isCompactLayout
    ? 'max-w-[430px] mx-auto border-x border-vault-border shadow-2xl'
    : isMediumLayout
      ? 'max-w-5xl mx-auto border-x border-vault-border shadow-2xl'
      : 'w-full';

  return (
    <div className={`min-h-screen bg-vault-bg text-vault-text ${isBlurred ? 'screen-shield-blur' : ''}`}>
      <div className={`min-h-screen flex bg-vault-bg ${shellWidthClass}`}>
      {/* Desktop Left Navigation Rail */}
      <aside
        className={`${
          isCompactLayout ? 'hidden' : 'hidden md:flex'
        } flex-col ${isMediumLayout ? 'w-52' : 'w-60'} shrink-0 bg-vault-surface border-r border-vault-border p-3.5 sticky top-0 h-screen overflow-y-auto`}
      >
        <div className="flex items-center gap-3 px-2 py-2 mb-6">
          <div className="w-10 h-10 rounded-xl bg-nem-teal-dark/60 border border-nem-teal/30 flex items-center justify-center shrink-0 overflow-hidden">
            <img src="/assets/xem_vault_icon_256.png" alt="XemVault" className="w-9 h-9 object-contain" />
          </div>
          <div className="min-w-0">
            <p className="text-base font-extrabold tracking-tight text-vault-text leading-tight">XemVault</p>
            <p className="text-[11px] text-nem-teal font-mono">
              {preferences.selectedNetwork} • v{APP_VERSION}
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = !subScreen && tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-nem-teal/15 text-nem-teal font-semibold border border-nem-teal/30'
                    : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-vault-border space-y-1">
            <button
              type="button"
              onClick={() => setSubScreen('payout')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                subScreen === 'payout'
                  ? 'bg-nem-teal/15 text-nem-teal font-semibold border border-nem-teal/30'
                  : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated border border-transparent'
              }`}
            >
              <Activity className="w-4 h-4 shrink-0" />
              <span className="truncate">Supernode & Payout</span>
            </button>
            <button
              type="button"
              onClick={() => setSubScreen('contact')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                subScreen === 'contact'
                  ? 'bg-nem-teal/15 text-nem-teal font-semibold border border-nem-teal/30'
                  : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated border border-transparent'
              }`}
            >
              <Mail className="w-4 h-4 shrink-0" />
              <span className="truncate">Hubungi Kami</span>
            </button>
            <button
              type="button"
              onClick={() => setSubScreen('audit')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                subScreen === 'audit'
                  ? 'bg-nem-teal/15 text-nem-teal font-semibold border border-nem-teal/30'
                  : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated border border-transparent'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span className="truncate">Uji & Audit Dompet</span>
            </button>
            <button
              type="button"
              onClick={() => setSubScreen('update')}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                subScreen === 'update'
                  ? 'bg-nem-teal/15 text-nem-teal font-semibold border border-nem-teal/30'
                  : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated border border-transparent'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Download className="w-4 h-4 shrink-0" />
                <span className="truncate">Update Aplikasi</span>
              </span>
              {updateInfo?.hasUpdate && (
                <span className="px-1.5 py-0.5 rounded-md bg-nem-gold/20 border border-nem-gold/40 text-[10px] font-bold text-nem-gold shrink-0">
                  Baru
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubScreen('settings')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                subScreen === 'settings'
                  ? 'bg-nem-teal/15 text-nem-teal font-semibold border border-nem-teal/30'
                  : 'text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated border border-transparent'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="truncate">Pengaturan</span>
            </button>
            {preferences.walletLockEnabled && (
              <button
                type="button"
                onClick={() => setIsLocked(true)}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-vault-text-secondary hover:text-nem-gold hover:bg-vault-elevated cursor-pointer"
              >
                <Lock className="w-4 h-4 shrink-0" />
                <span className="truncate">Kunci Vault</span>
              </button>
            )}
          </div>

          <div className="pt-3">
            <NemOfficialAttribution sidebar />
          </div>
        </nav>

        <div className="pt-3 border-t border-vault-border px-2 text-[11px] text-vault-text-tertiary space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <span className="relative flex h-2 w-2 shrink-0">
                {isOnline && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-nem-teal opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    !isBrowserOnline
                      ? 'bg-vault-error'
                      : isScanning
                        ? 'bg-nem-gold'
                        : isOnline
                          ? 'bg-nem-teal'
                          : 'bg-vault-error'
                  }`}
                />
              </span>
              <span className={isOnline ? 'text-nem-teal' : isScanning && isBrowserOnline ? 'text-nem-gold' : 'text-vault-error'}>
                {isOnline ? 'ONLINE' : isScanning && isBrowserOnline ? 'MEMINDAI' : 'OFFLINE'}
              </span>
            </span>
            <span className="font-mono tabular-nums text-[10px] text-vault-text-tertiary">
              {onlineNodeCount}/{networkNodes.length} node
            </span>
          </div>
          <p className="truncate font-medium text-vault-text-secondary">
            {activeNode?.name || 'Memindai node…'}
          </p>
          <p className="font-mono tabular-nums">
            {isOnline && activeNode
              ? `${activeNode.latencyMs}ms • #${activeNode.blockHeight}`
              : !isBrowserOnline
                ? 'Periksa koneksi internet'
                : 'Offline / Menunggu'}
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className={`flex-1 min-w-0 ${isCompactLayout ? 'pb-20' : 'pb-20 md:pb-8'}`}>
        <div className="w-full">
          {/* Live Online & Security Verified bar shown on every screen */}
          <div
            key={routeBadgeKey}
            className={`sticky top-0 z-30 flex items-center justify-center flex-wrap gap-2 px-3 pt-2 pointer-events-none transition-opacity duration-300 ${
              showRouteBadge ? 'opacity-100' : 'opacity-90'
            }`}
          >
            <button
              type="button"
              onClick={() => navigateTab('nodes')}
              className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border backdrop-blur-md shadow-sm cursor-pointer transition-colors ${
                isOnline
                  ? 'bg-nem-teal-dark/95 border-nem-teal/50 text-nem-teal'
                  : isScanning && isBrowserOnline
                    ? 'bg-nem-gold-dark/95 border-nem-gold/50 text-nem-gold'
                    : 'bg-vault-error-bg/95 border-vault-error/50 text-vault-error'
              }`}
              title="Status koneksi jaringan & node aktif (klik untuk buka daftar Node)"
            >
              <span className="relative flex h-2 w-2 shrink-0">
                {isOnline && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-nem-teal opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isOnline ? 'bg-nem-teal' : isScanning && isBrowserOnline ? 'bg-nem-gold' : 'bg-vault-error'
                  }`}
                />
              </span>
              <span>{onlineBadgeLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => setSubScreen('audit')}
              className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold border backdrop-blur-md shadow-sm cursor-pointer transition-colors ${
                isSafe
                  ? 'bg-nem-teal-dark/90 border-nem-teal/40 text-nem-teal'
                  : 'bg-nem-gold-dark/90 border-nem-gold/40 text-nem-gold'
              }`}
            >
              {isSafe ? <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
              <span>{securityLabel}</span>
            </button>
            {updateInfo?.hasUpdate && (
              <button
                type="button"
                onClick={() => setSubScreen('update')}
                className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border bg-nem-gold-dark/95 border-nem-gold/50 text-nem-gold backdrop-blur-md shadow-sm cursor-pointer hover:opacity-90"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Update v{updateInfo.latestVersion}</span>
              </button>
            )}
          </div>
          {storageIntegrityWarning && (
            <div className="mx-3 mt-2 p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/40 text-xs text-vault-error flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{storageIntegrityWarning}</span>
            </div>
          )}
          {renderContent()}
        </div>
      </main>
      </div>

      {/* Mobile / Compact Bottom Navigation */}
      <nav
        className={`${
          isCompactLayout ? 'flex max-w-[430px] border-x border-vault-border' : 'md:hidden flex'
        } fixed bottom-0 left-1/2 -translate-x-1/2 w-full z-40 bg-vault-surface/95 backdrop-blur border-t border-vault-border px-2 py-1.5 items-center justify-around`}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = !subScreen && tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-1.5 py-1.5 rounded-xl text-[10px] leading-tight text-center font-medium transition-colors cursor-pointer min-w-0 flex-1 ${
                active ? 'text-nem-teal' : 'text-vault-text-tertiary'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="max-w-full truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <ToastBar message={toastMessage} onClose={dismissToast} />
    </div>
  );
};

export default App;
