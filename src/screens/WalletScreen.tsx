import React, { useState } from 'react';
import {
  RefreshCw,
  ArrowUpRight,
  ArrowDownLeft,
  Users,
  ShieldCheck,
  Settings,
  Wallet,
  Lock,
  Plus,
  Pencil,
  Server,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  Globe,
  Search,
  CheckCircle2,
  AlertTriangle,
  UserPlus,
  Clock,
  Loader2,
  XCircle,
  Trash2,
  Eye,
  EyeOff,
  Wifi,
  Zap,
  MessageSquareText,
} from 'lucide-react';
import type { TransactionEntity } from '../core/types.ts';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { WorldCatalog } from '../core/i18n/worldCatalog.ts';
import { getLocalizedStrings } from '../core/i18n/localizedStrings.ts';
import { fetchPublicIp, priceInCurrency } from '../core/network/marketAndUtils.ts';
import { CopyInlineButton, ModalSheet, VaultCard } from '../components/Common.tsx';
import { AddWalletModal } from '../components/AddWalletModal.tsx';
import { OfflineBackupBanner } from '../components/OfflineBackupBanner.tsx';
import { NemOfficialAttribution } from '../components/NemOfficialAttribution.tsx';

export const WalletScreen: React.FC<{
  onNavigateTab: (tab: 'wallet' | 'nodes' | 'trading' | 'transfer' | 'ecosystem', transferSub?: number) => void;
  onOpenSubScreen: (
    sub: 'wallets' | 'settings' | 'audit' | 'payout' | 'contact',
  ) => void;
  onLockNow: () => void;
}> = ({ onNavigateTab, onOpenSubScreen, onLockNow }) => {
  const v = useVault();
  const s = getLocalizedStrings(v.preferences.languageCode);
  const [showAddWallet, setShowAddWallet] = useState(false);
  const [addInitialStep, setAddInitialStep] = useState<'choose' | 'import_qr'>('choose');
  const [showRename, setShowRename] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [showCurrencies, setShowCurrencies] = useState(false);
  const [currencyQuery, setCurrencyQuery] = useState('');
  const [selectedTx, setSelectedTx] = useState<TransactionEntity | null>(null);
  const [showContacts, setShowContacts] = useState(false);
  const [editingContactId, setEditingContactId] = useState(0);
  const [contactName, setContactName] = useState('');
  const [contactAddr, setContactAddr] = useState('');
  const [contactNote, setContactNote] = useState('');
  const [contactMemo, setContactMemo] = useState('');
  const [txFilter, setTxFilter] = useState<'ALL' | 'IN' | 'OUT' | 'PENDING' | 'FAILED'>('ALL');
  const [txQuery, setTxQuery] = useState('');
  const [txLimit, setTxLimit] = useState(15);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [publicIpv4, setPublicIpv4] = useState<string | null>(null);
  const [publicIpv6, setPublicIpv6] = useState<string | null>(null);
  const [ipLoading, setIpLoading] = useState(false);
  const [ipError, setIpError] = useState('');
  const [ipHidden, setIpHidden] = useState(false);

  const loadPublicIp = React.useCallback(async () => {
    setIpLoading(true);
    setIpError('');
    try {
      const ip = await fetchPublicIp();
      setPublicIpv4(ip.ipv4);
      setPublicIpv6(ip.ipv6);
    } catch (err) {
      setIpError(err instanceof Error ? err.message : 'IP tidak tersedia');
    } finally {
      setIpLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadPublicIp();
  }, [loadPublicIp]);

  React.useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const isScanning = v.syncStatus.kind === 'scanning';
  const isOnline = v.isBrowserOnline && Boolean(v.activeNode?.online);
  const pendingCount = v.transactions.filter((t) => t.status === 'SENDING' || t.status === 'PENDING').length;
  const inCount = v.transactions.filter((t) => t.direction === 'IN').length;
  const outCount = v.transactions.filter((t) => t.direction === 'OUT' || t.direction === 'SELF').length;
  const failedCount = v.transactions.filter((t) => t.status === 'FAILED').length;
  const lastSyncAgoSec = v.lastActivitySyncMs > 0 ? Math.max(0, Math.floor((nowTick - v.lastActivitySyncMs) / 1000)) : -1;
  const wallet = v.activeWallet;
  const currency = v.preferences.fiatCurrencyCode;
  const unitPrice = priceInCurrency(v.market, currency);
  const balanceXem = (wallet?.balanceMicro ?? 0) / 1_000_000;
  const fiatValue = balanceXem * unitPrice;
  const isUp = v.market.change24hPercent >= 0;

  const findContactByAddress = (rawAddr?: string) => {
    const clean = NemAddressValidator.normalizeAddress(rawAddr || '');
    if (!clean) return null;
    return v.contacts.find((c) => NemAddressValidator.normalizeAddress(c.address) === clean) || null;
  };

  const allCurrencies = WorldCatalog.getAllCurrencies(Object.keys(v.market.fxRates)).filter(
    (c) =>
      !currencyQuery.trim() ||
      c.code.toLowerCase().includes(currencyQuery.toLowerCase()) ||
      c.name.toLowerCase().includes(currencyQuery.toLowerCase()),
  );

  const openSaveContact = (prefillAddr = '', suggestedLabel = '', suggestedNote = '', suggestedMemo = '') => {
    const clean = NemAddressValidator.normalizeAddress(prefillAddr);
    const existing = clean ? findContactByAddress(clean) : null;
    if (existing) {
      setEditingContactId(existing.id);
      setContactName(existing.name);
      setContactAddr(existing.address);
      setContactNote(existing.note);
      setContactMemo(suggestedMemo || existing.memo || '');
    } else {
      setEditingContactId(0);
      setContactName(suggestedLabel);
      setContactAddr(clean || prefillAddr);
      setContactNote(suggestedNote);
      setContactMemo(suggestedMemo);
    }
    setShowContacts(true);
  };

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/xem_vault_icon_256.png"
            alt="XemVault"
            className="w-9 h-9 rounded-xl object-contain shrink-0"
          />
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-vault-text leading-tight truncate">XemVault</h1>
            <div className="text-xs text-vault-text-secondary">
              {v.preferences.selectedNetwork} · {v.wallets.length} Wallet
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenSubScreen('wallets')}
            title="Kelola Wallet"
            className="p-2 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-vault-text cursor-pointer"
          >
            <Wallet className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setAddInitialStep('choose');
              setShowAddWallet(true);
            }}
            title={s.addWallet}
            className="p-2 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-nem-teal cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
          {v.preferences.walletLockEnabled && (
            <button
              type="button"
              onClick={onLockNow}
              title="Kunci Sekarang"
              className="p-2 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-nem-gold cursor-pointer"
            >
              <Lock className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenSubScreen('audit')}
            title={s.securityAudit}
            className="p-2 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-nem-cyan cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onOpenSubScreen('settings')}
            title={s.settings}
            className="p-2 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-vault-text cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Active Node Strip */}
      <button
        type="button"
        onClick={() => onNavigateTab('nodes')}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-vault-card border border-vault-border hover:bg-vault-elevated transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`p-2 rounded-xl ${
              isOnline ? 'bg-nem-teal-dark text-nem-teal' : isScanning ? 'bg-nem-gold-dark text-nem-gold' : 'bg-vault-error-bg text-vault-error'
            }`}
          >
            <Server className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-vault-text truncate">
              {isScanning ? 'Memindai node NIS1…' : v.activeNode?.name || 'Mencari node…'}
            </div>
            <div className="text-[11px] text-vault-text-secondary">
              {v.activeNode?.isTls ? 'HTTPS/TLS' : 'HTTP'} ·{' '}
              {isOnline && v.activeNode
                ? `${v.activeNode.latencyMs}ms · Blok #${v.activeNode.blockHeight}`
                : !v.isBrowserOnline
                  ? 'Tidak ada internet'
                  : 'Offline'} ·{' '}
              {v.preferences.autoNodeEnabled ? 'Auto' : 'Manual'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
              isOnline
                ? 'bg-nem-teal-dark/90 border-nem-teal/40 text-nem-teal'
                : isScanning && v.isBrowserOnline
                  ? 'bg-nem-gold-dark/90 border-nem-gold/40 text-nem-gold'
                  : 'bg-vault-error-bg border-vault-error/40 text-vault-error'
            }`}
          >
            <span className="relative flex h-1.5 w-1.5">
              {isOnline && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-nem-teal opacity-75" />}
              <span
                className={`relative inline-flex rounded-full h-1.5 w-1.5 ${
                  isOnline ? 'bg-nem-teal' : isScanning && v.isBrowserOnline ? 'bg-nem-gold' : 'bg-vault-error'
                }`}
              />
            </span>
            {isOnline ? 'ONLINE' : isScanning && v.isBrowserOnline ? 'MEMINDAI' : 'OFFLINE'}
          </span>
          <ChevronRight className="w-4 h-4 text-vault-text-tertiary shrink-0" />
        </div>
      </button>

      {/* Public IP & Active Supernode Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl bg-vault-card border border-vault-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 rounded-xl bg-nem-cyan-dark text-nem-cyan shrink-0">
              <Wifi className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-vault-text-tertiary">
                Alamat IP Publik Anda
              </div>
              <div className="text-xs font-mono font-bold text-vault-text truncate tabular-nums">
                {ipLoading
                  ? 'Memuat IP…'
                  : ipError
                    ? 'IP belum tersedia'
                    : ipHidden
                      ? '•••.•••.•••.•••'
                      : publicIpv4 || publicIpv6 || '—'}
              </div>
              {!ipLoading && !ipError && !ipHidden && publicIpv4 && publicIpv6 && (
                <div className="text-[10px] font-mono text-vault-text-tertiary truncate">{publicIpv6}</div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {(publicIpv4 || publicIpv6) && !ipError && (
              <>
                <button
                  type="button"
                  onClick={() => setIpHidden((p) => !p)}
                  aria-label={ipHidden ? 'Tampilkan IP' : 'Sembunyikan IP'}
                  className="p-1.5 rounded-lg bg-vault-surface border border-vault-border text-vault-text-secondary hover:text-vault-text cursor-pointer"
                >
                  {ipHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                <CopyInlineButton
                  value={publicIpv4 || publicIpv6 || ''}
                  label="Salin"
                  onCopied={v.emitToast}
                  className="!px-2 !py-1 !text-[11px]"
                />
              </>
            )}
            <button
              type="button"
              disabled={ipLoading}
              onClick={() => void loadPublicIp()}
              aria-label="Muat ulang IP publik"
              className="p-1.5 rounded-lg bg-vault-surface border border-vault-border text-nem-cyan hover:bg-vault-elevated disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ipLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenSubScreen('payout')}
          className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl border text-left transition-colors cursor-pointer ${
            isOnline && (v.preferences.autoFollowSupernode || v.payoutRules.some((r) => r.lastPingCode >= 200 && r.lastPingCode < 400))
              ? 'bg-nem-teal-dark/30 border-nem-teal/40 hover:bg-nem-teal-dark/45'
              : 'bg-vault-card border-vault-border hover:bg-vault-elevated'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`p-1.5 rounded-xl shrink-0 ${
                isOnline && (v.preferences.autoFollowSupernode || v.payoutRules.some((r) => r.lastPingCode >= 200 && r.lastPingCode < 400))
                  ? 'bg-nem-teal-dark text-nem-teal'
                  : 'bg-vault-elevated text-vault-text-tertiary'
              }`}
            >
              <Zap className={`w-4 h-4 ${isOnline && v.preferences.autoFollowSupernode ? 'animate-pulse' : ''}`} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold flex items-center gap-1.5 flex-wrap">
                {isOnline && (v.preferences.autoFollowSupernode || v.payoutRules.some((r) => r.lastPingCode >= 200 && r.lastPingCode < 400)) ? (
                  <>
                    <span className="text-nem-teal">Terhubung</span>
                    <span className="supernode-text-animated font-extrabold tracking-wider">SUPERNODE</span>
                  </>
                ) : (
                  <span className="text-vault-text-secondary">Status Supernode</span>
                )}
              </div>
              <div className="text-[11px] text-vault-text-secondary truncate">
                {isOnline && v.activeNode
                  ? `${v.activeNode.name} · ${v.activeNode.latencyMs}ms`
                  : 'Ketuk untuk ikut Supernode terbaik'}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-vault-text-tertiary shrink-0" />
        </button>
      </div>

      {/* Hero Balance Card */}
      {wallet ? (
        <div className="relative overflow-hidden rounded-3xl border border-nem-teal/25 bg-vault-surface p-5 sm:p-6">
          <img
            src="/assets/img_vault_bg.jpg"
            alt=""
            className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
          />
          <div className="relative space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img src="/assets/xem_vault_icon_256.png" alt="XemVault" className="w-12 h-12 rounded-xl object-contain shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-vault-text truncate">{wallet.label}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setRenameText(wallet.label);
                        setShowRename(true);
                      }}
                      className="p-1 text-vault-text-secondary hover:text-vault-text cursor-pointer"
                      aria-label="Ubah nama wallet"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs text-vault-text-secondary">
                    {wallet.hasEncryptedKey ? (wallet.pqProtected ? 'Tahan Kuantum' : 'Keystore AES') : 'Watch-Only'} ·{' '}
                    {wallet.network}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap justify-end shrink-0">
                <CopyInlineButton value={wallet.address} label={NemAddressValidator.shortenAddress(wallet.address)} onCopied={v.emitToast} />
              </div>
            </div>

            <div>
              <div className="text-xs text-vault-text-secondary">{s.totalBalance}</div>
              <div className="text-3xl sm:text-4xl font-bold font-mono tabular-nums text-vault-text tracking-tight mt-0.5">
                {NemAddressValidator.formatMicroXem(wallet.balanceMicro, 4)} <span className="text-lg text-nem-teal">XEM</span>
              </div>
              {unitPrice > 0 && (
                <div className="text-sm font-mono tabular-nums text-vault-text-secondary mt-1">
                  ≈ {WorldCatalog.formatFiatAmount(fiatValue, currency)} ({currency})
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-3xl border border-vault-border bg-vault-surface p-6 text-center space-y-4">
          <img
            src="/assets/img_xem_coin_bg.jpg"
            alt=""
            className="absolute inset-0 w-full h-full object-cover opacity-15 pointer-events-none"
          />
          <div className="relative space-y-3">
            <img src="/assets/xem_vault_icon_256.png" alt="XemVault" className="w-20 h-20 mx-auto rounded-2xl object-contain" />
            <h2 className="text-xl font-bold text-vault-text">Selamat Datang di XemVault</h2>
            <p className="text-xs text-vault-text-secondary max-w-md mx-auto">
              Buat wallet NEM (XEM) baru dengan frasa kata 24-kata tahan kuantum atau pulihkan dari frasa/JSON wallet Anda.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setAddInitialStep('choose');
                  setShowAddWallet(true);
                }}
                className="px-5 py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
              >
                {s.addWallet}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('nodes')}
                className="px-4 py-2.5 rounded-xl bg-vault-elevated border border-vault-border text-vault-text font-medium text-sm hover:bg-vault-muted/40 cursor-pointer"
              >
                Jelajahi Node
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live XEM Price Banner */}
      <VaultCard className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-vault-text-secondary flex items-center gap-1.5">
            <span>{s.xemUnitPrice}</span>
            <span aria-hidden="true">·</span>
            <span>{v.market.priceSource}</span>
          </div>
          <div className="flex items-baseline gap-2.5 mt-0.5">
            <span className="text-lg font-bold font-mono tabular-nums text-vault-text">
              {unitPrice > 0 ? WorldCatalog.formatFiatAmount(unitPrice, currency, true) : 'Memuat…'}
            </span>
            {v.market.xemUsdPrice > 0 && (
              <span className={`inline-flex items-center gap-1 text-xs font-mono font-semibold ${isUp ? 'text-nem-teal' : 'text-vault-error'}`}>
                {isUp ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                {isUp ? '+' : ''}
                {v.market.change24hPercent.toFixed(2)}%
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCurrencies(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-elevated border border-vault-border text-xs font-medium text-vault-text hover:bg-vault-muted/40 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-nem-cyan" />
            <span>{currency}</span>
          </button>
          <button
            type="button"
            onClick={() => void v.refreshMarketPrices(false)}
            disabled={v.market.isLoading}
            className="p-2 rounded-xl bg-vault-elevated border border-vault-border text-nem-teal hover:bg-vault-muted/40 cursor-pointer disabled:opacity-50"
            aria-label="Muat ulang harga"
          >
            <RefreshCw className={`w-4 h-4 ${v.market.isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </VaultCard>

      {/* Quick Action Bar */}
      <div className="grid grid-cols-4 gap-2">
        {[
          { label: s.send, icon: ArrowUpRight, color: 'text-nem-teal', bg: 'bg-nem-teal-dark', primary: true, onClick: () => onNavigateTab('transfer', 0) },
          { label: s.receive, icon: ArrowDownLeft, color: 'text-nem-cyan', bg: 'bg-nem-cyan-dark', primary: true, onClick: () => onNavigateTab('transfer', 1) },
          { label: 'Kontak', icon: Users, color: 'text-nem-gold', bg: 'bg-nem-gold-dark', primary: false, onClick: () => openSaveContact('') },
          { label: s.sync, icon: RefreshCw, color: 'text-vault-text', bg: 'bg-vault-elevated', primary: false, onClick: () => void v.scanNodesAndSync(false) },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className={`flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-2xl bg-vault-card border transition-colors cursor-pointer ${
              item.primary
                ? 'border-nem-teal/40 hover:bg-vault-elevated'
                : 'border-vault-border hover:bg-vault-elevated'
            }`}
          >
            <div
              className={`rounded-2xl ${item.bg} flex items-center justify-center ${item.color} ${
                item.primary ? 'w-12 h-12 sm:w-14 sm:h-14' : 'w-9 h-9 rounded-xl'
              }`}
            >
              <item.icon
                className={`${item.primary ? 'w-7 h-7 sm:w-8 sm:h-8 stroke-[2.5]' : 'w-4 h-4'} ${
                  item.label === s.sync && isScanning ? 'animate-spin' : ''
                }`}
              />
            </div>
            <span
              className={`text-vault-text truncate max-w-full ${
                item.primary ? 'text-xs font-bold' : 'text-[11px] font-medium'
              }`}
            >
              {item.label}
            </span>
          </button>
        ))}
      </div>

      {/* Offline Recovery Phrase Security Reminder */}
      <OfflineBackupBanner compact onOpenWallets={() => onOpenSubScreen('wallets')} />

      {/* Prominent Visible Wallet Security Test Card */}
      <VaultCard className="border-nem-teal/35 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-nem-teal-dark text-nem-teal flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-vault-text">Uji Keamanan Dompet (Live)</p>
              <p className="text-[11px] text-vault-text-secondary">
                {v.auditReport
                  ? `Skor ${v.auditReport.score}/100 · ${v.auditReport.passCount} lolos, ${v.auditReport.warnCount} peringatan, ${v.auditReport.failCount} gagal`
                  : 'Menjalankan uji mandiri kriptografi & keamanan…'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={v.isAuditing}
              onClick={() => void v.runDeepSecurityAudit(false)}
              className="px-3 py-1.5 rounded-lg bg-nem-teal text-slate-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {v.isAuditing ? 'Menguji…' : 'Uji Sekarang'}
            </button>
            <button
              type="button"
              onClick={() => onOpenSubScreen('audit')}
              className="px-2.5 py-1.5 rounded-lg bg-vault-elevated border border-vault-border text-xs font-medium text-nem-cyan hover:bg-vault-muted/40 cursor-pointer"
            >
              Detail →
            </button>
          </div>
        </div>

        {v.auditReport && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-vault-border">
            {v.auditReport.checks.slice(0, 4).map((chk) => {
              const ok = chk.severity === 'PASS';
              return (
                <div key={chk.id} className="flex items-center gap-2 text-[11px] text-vault-text-secondary">
                  {ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-nem-teal shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-nem-gold shrink-0" />
                  )}
                  <span className="truncate">{chk.title}</span>
                </div>
              );
            })}
          </div>
        )}
      </VaultCard>

      {/* Account Metrics */}
      {wallet && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { label: 'Vested', val: NemAddressValidator.formatMicroXem(wallet.vestedBalanceMicro, 0) },
            { label: 'Importance', val: NemAddressValidator.formatImportance(wallet.importance) },
            { label: 'Blok Harvest', val: String(wallet.harvestedBlocks) },
            { label: 'Status Harvest', val: wallet.remoteHarvestStatus },
          ].map((m) => (
            <div key={m.label} className="p-3 rounded-2xl bg-vault-card border border-vault-border">
              <div className="text-[11px] text-vault-text-tertiary">{m.label}</div>
              <div className="text-sm font-mono font-semibold tabular-nums text-vault-text mt-0.5 truncate">{m.val}</div>
            </div>
          ))}
        </div>
      )}

      {/* Activity List */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-bold text-vault-text">{s.onChainActivity}</h2>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                isOnline
                  ? 'bg-nem-teal-dark/70 border-nem-teal/35 text-nem-teal'
                  : 'bg-vault-error-bg border-vault-error/35 text-vault-error'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-nem-teal animate-pulse' : 'bg-vault-error'}`} />
              {isOnline ? 'Live Online' : 'Offline'}
            </span>
            {pendingCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-nem-gold-dark/80 border border-nem-gold/40 text-nem-gold">
                <Clock className="w-3 h-3 animate-pulse" />
                {pendingCount} Menunggu
              </span>
            )}
            {lastSyncAgoSec >= 0 && (
              <span className="text-[10px] font-mono text-vault-text-tertiary">
                {lastSyncAgoSec <= 1 ? 'Baru saja' : `${lastSyncAgoSec} dtk lalu`}
                {v.activitySyncLatencyMs > 0 ? ` · ${v.activitySyncLatencyMs}ms` : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={v.isRefreshingActivity}
              onClick={() => void v.refreshActivityNow(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-vault-card border border-vault-border text-[11px] font-semibold text-nem-teal hover:bg-vault-elevated cursor-pointer disabled:opacity-50"
              title="Cek cepat transaksi on-chain terbaru di node aktif"
            >
              <RefreshCw className={`w-3 h-3 ${v.isRefreshingActivity ? 'animate-spin' : ''}`} />
              <span>{v.isRefreshingActivity ? 'Memuat…' : 'Cek Cepat'}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenSubScreen('payout')}
              className="text-xs font-medium text-nem-cyan hover:underline cursor-pointer"
            >
              Monitor {s.payout} →
            </button>
          </div>
        </div>

        {/* Thin non-jumping live refresh indicator */}
        {v.isRefreshingActivity && (
          <div className="h-1 w-full rounded-full bg-vault-elevated overflow-hidden">
            <div className="h-full w-2/3 bg-nem-teal rounded-full animate-pulse" />
          </div>
        )}

        {/* Instant Filter Tabs & Compact Search */}
        {v.transactions.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'ALL', label: `Semua (${v.transactions.length})` },
                  { id: 'IN', label: `Masuk (${inCount})` },
                  { id: 'OUT', label: `Keluar (${outCount})` },
                  ...(pendingCount > 0 ? [{ id: 'PENDING', label: `Menunggu (${pendingCount})` }] : []),
                  ...(failedCount > 0 ? [{ id: 'FAILED', label: `Gagal (${failedCount})` }] : []),
                ] as Array<{ id: 'ALL' | 'IN' | 'OUT' | 'PENDING' | 'FAILED'; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setTxFilter(tab.id);
                    setTxLimit(15);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap transition-colors cursor-pointer ${
                    txFilter === tab.id
                      ? 'bg-nem-teal text-slate-950 border-nem-teal'
                      : 'bg-vault-card text-vault-text-secondary border-vault-border hover:bg-vault-elevated'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="relative flex-1 sm:max-w-xs sm:ml-auto">
              <Search className="w-3.5 h-3.5 text-vault-text-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={txQuery}
                onChange={(e) => {
                  setTxQuery(e.target.value);
                  setTxLimit(15);
                }}
                placeholder="Cari alamat, hash, pesan…"
                aria-label="Cari aktivitas on-chain"
                className="w-full pl-8 pr-3 py-1 rounded-lg bg-vault-card border border-vault-border text-[11px] text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
          </div>
        )}

        {v.transactions.length === 0 ? (
          <VaultCard className="text-center py-8 space-y-1">
            <div className="text-sm font-medium text-vault-text">Belum ada transaksi tercatat</div>
            <p className="text-xs text-vault-text-tertiary">
              {wallet ? 'Tekan Cek Cepat atau Sinkron untuk mengambil riwayat terbaru dari node NIS1.' : 'Tambahkan wallet untuk memantau aktivitas on-chain.'}
            </p>
          </VaultCard>
        ) : (() => {
          const q = txQuery.trim().toLowerCase();
          const filteredTxs = v.transactions.filter((tx) => {
            if (txFilter === 'IN' && tx.direction !== 'IN') return false;
            if (txFilter === 'OUT' && tx.direction !== 'OUT' && tx.direction !== 'SELF') return false;
            if (txFilter === 'PENDING' && tx.status !== 'PENDING' && tx.status !== 'SENDING') return false;
            if (txFilter === 'FAILED' && tx.status !== 'FAILED') return false;
            if (!q) return true;
            const savedCp = findContactByAddress(tx.counterparty);
            return (
              tx.txHash.toLowerCase().includes(q) ||
              tx.counterparty.toLowerCase().includes(q) ||
              (tx.message || '').toLowerCase().includes(q) ||
              (savedCp?.name || '').toLowerCase().includes(q)
            );
          });
          if (filteredTxs.length === 0) {
            return (
              <VaultCard className="text-center py-6 space-y-1">
                <div className="text-xs font-semibold text-vault-text">Tidak ada transaksi sesuai filter</div>
                <button
                  type="button"
                  onClick={() => {
                    setTxFilter('ALL');
                    setTxQuery('');
                  }}
                  className="text-[11px] font-semibold text-nem-teal hover:underline cursor-pointer"
                >
                  Reset Filter
                </button>
              </VaultCard>
            );
          }
          const visibleTxs = filteredTxs.slice(0, txLimit);
          return (
          <div className="space-y-2">
            {visibleTxs.map((tx) => {
              const isIn = tx.direction === 'IN';
              const txStatus = tx.status || 'CONFIRMED';
              const isSending = txStatus === 'SENDING';
              const isPending = txStatus === 'PENDING';
              const isFailed = txStatus === 'FAILED';
              const savedCp = findContactByAddress(tx.counterparty);
              const senderNorm = NemAddressValidator.normalizeAddress(tx.senderAddress || '');
              const canQuickSaveSender =
                isIn &&
                Boolean(senderNorm) &&
                Boolean(NemAddressValidator.detectNetwork(senderNorm)) &&
                senderNorm !== wallet?.address &&
                !findContactByAddress(senderNorm);

              return (
                <div
                  key={tx.txHash}
                  className={`w-full p-3.5 rounded-2xl bg-vault-card border hover:bg-vault-elevated transition-colors flex items-center justify-between gap-3 ${
                    isFailed
                      ? 'border-vault-error/35'
                      : isSending || isPending
                        ? 'border-nem-gold/40'
                        : 'border-vault-border'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedTx(tx)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isFailed
                          ? 'bg-vault-error-bg text-vault-error'
                          : isSending || isPending
                            ? 'bg-nem-gold-dark text-nem-gold'
                            : isIn
                              ? 'bg-nem-teal-dark text-nem-teal'
                              : 'bg-nem-gold-dark text-nem-gold'
                      }`}
                    >
                      {isSending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : isPending ? (
                        <Clock className="w-4 h-4" />
                      ) : isFailed ? (
                        <XCircle className="w-4 h-4" />
                      ) : isIn ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-semibold text-vault-text truncate">
                          {isIn ? 'Terima XEM' : tx.direction === 'SELF' ? 'Self Transfer' : 'Kirim XEM'}
                          {savedCp ? <span className="text-nem-cyan font-medium"> · {savedCp.name}</span> : null}
                        </span>
                        {isSending && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-nem-cyan-dark text-nem-cyan text-[10px] font-semibold">
                            Mengirim…
                          </span>
                        )}
                        {isPending && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-nem-gold-dark text-nem-gold text-[10px] font-semibold">
                            Menunggu Konfirmasi
                          </span>
                        )}
                        {isFailed && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-vault-error-bg text-vault-error text-[10px] font-semibold">
                            Gagal Kirim
                          </span>
                        )}
                        {txStatus === 'CONFIRMED' && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-nem-teal-dark/70 text-nem-teal text-[10px] font-semibold">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Terkonfirmasi
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-vault-text-secondary font-mono truncate">
                        {NemAddressValidator.shortenAddress(tx.counterparty)} ·{' '}
                        {isPending && !tx.blockHeight
                          ? 'Mempool'
                          : isFailed && tx.statusNote
                            ? tx.statusNote
                            : NemAddressValidator.formatNemTimestamp(tx.nemTimestamp)}
                      </div>
                    </div>
                  </button>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedTx(tx)}
                      className={`text-sm font-mono font-bold tabular-nums cursor-pointer ${
                        isFailed ? 'text-vault-error line-through opacity-80' : isIn ? 'text-nem-teal' : 'text-vault-text'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {NemAddressValidator.formatMicroXem(tx.amountMicro, 4)}
                    </button>
                    {isFailed && (
                      <button
                        type="button"
                        onClick={() => v.dismissFailedTransaction(tx.txHash)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-vault-error-bg border border-vault-error/30 text-[10px] font-semibold text-vault-error hover:opacity-90 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Hapus</span>
                      </button>
                    )}
                    {canQuickSaveSender && (
                      <button
                        type="button"
                        onClick={() =>
                          openSaveContact(
                            senderNorm,
                            `Pengirim ${NemAddressValidator.shortenAddress(senderNorm)}`,
                            `Dari transaksi masuk Blok #${tx.blockHeight}`,
                            tx.message && tx.message !== '(pesan terenkripsi)' ? tx.message : '',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-nem-gold-dark/80 border border-nem-gold/30 text-[10px] font-semibold text-nem-gold hover:opacity-90 cursor-pointer"
                      >
                        <UserPlus className="w-3 h-3" />
                        <span>Simpan Pengirim</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredTxs.length > txLimit && (
              <button
                type="button"
                onClick={() => setTxLimit((n) => n + 20)}
                className="w-full py-2 rounded-xl bg-vault-card border border-vault-border text-xs font-semibold text-nem-cyan hover:bg-vault-elevated cursor-pointer"
              >
                Tampilkan lebih banyak ({filteredTxs.length - txLimit} lainnya)
              </button>
            )}
          </div>
          );
        })()}
      </div>

      {/* Modals */}
      <AddWalletModal
        open={showAddWallet}
        defaultNetwork={v.preferences.selectedNetwork}
        initialStep={addInitialStep}
        onClose={() => setShowAddWallet(false)}
        onSubmit={v.addWalletWithSecurity}
        onNotify={v.emitToast}
      />

      <ModalSheet open={showRename} title="Ubah Nama Wallet" onClose={() => setShowRename(false)}>
        <div className="space-y-3">
          <input
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
          />
          <button
            type="button"
            onClick={() => {
              if (wallet) {
                v.renameWallet(wallet.address, renameText);
                setShowRename(false);
              }
            }}
            className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm cursor-pointer"
          >
            Simpan Nama
          </button>
        </div>
      </ModalSheet>

      <ModalSheet open={showCurrencies} title={s.allCurrencies} onClose={() => setShowCurrencies(false)}>
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-vault-text-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={currencyQuery}
              onChange={(e) => setCurrencyQuery(e.target.value)}
              placeholder="Cari USD, IDR, JPY, EUR…"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="max-h-80 overflow-y-auto space-y-1">
            {allCurrencies.map((c) => {
              const ratePrice = priceInCurrency(v.market, c.code);
              const selected = c.code === currency;
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => {
                    v.setFiatCurrency(c.code);
                    setShowCurrencies(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left cursor-pointer ${
                    selected ? 'bg-nem-teal-dark text-nem-teal' : 'hover:bg-vault-elevated text-vault-text'
                  }`}
                >
                  <div>
                    <div className="text-sm font-semibold">{c.code} · {c.symbol}</div>
                    <div className="text-xs text-vault-text-secondary">{c.name}</div>
                  </div>
                  <div className="text-xs font-mono tabular-nums">
                    {ratePrice > 0 ? WorldCatalog.formatFiatAmount(ratePrice, c.code, true) : '—'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </ModalSheet>

      <ModalSheet
        open={Boolean(selectedTx)}
        title="Detail Transaksi On-Chain"
        onClose={() => setSelectedTx(null)}
      >
        {selectedTx && (() => {
          const senderNorm = NemAddressValidator.normalizeAddress(selectedTx.senderAddress || '');
          const senderValid = Boolean(senderNorm) && Boolean(NemAddressValidator.detectNetwork(senderNorm));
          const savedSender = senderValid ? findContactByAddress(senderNorm) : null;
          const recipNorm = NemAddressValidator.normalizeAddress(selectedTx.recipientAddress || '');
          const recipValid = Boolean(recipNorm) && Boolean(NemAddressValidator.detectNetwork(recipNorm));
          const savedRecip = recipValid ? findContactByAddress(recipNorm) : null;
          const txStatus = selectedTx.status || 'CONFIRMED';
          const statusLabel =
            txStatus === 'SENDING'
              ? 'Mengirim ke node NIS1…'
              : txStatus === 'PENDING'
                ? 'Menunggu Konfirmasi (Mempool)'
                : txStatus === 'FAILED'
                  ? 'Gagal Kirim'
                  : selectedTx.blockHeight > 0
                    ? `Terkonfirmasi (Blok #${selectedTx.blockHeight})`
                    : 'Terkonfirmasi';
          return (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-xl bg-vault-card border border-vault-border flex items-center justify-between">
                <span className="text-vault-text-secondary">Jumlah</span>
                <span className="text-base font-mono font-bold text-nem-teal">
                  {NemAddressValidator.formatMicroXem(selectedTx.amountMicro, 6, true)}
                </span>
              </div>
              <div
                className={`p-3 rounded-xl border flex items-start justify-between gap-2 ${
                  txStatus === 'FAILED'
                    ? 'bg-vault-error-bg border-vault-error/35 text-vault-error'
                    : txStatus === 'PENDING' || txStatus === 'SENDING'
                      ? 'bg-nem-gold-dark/50 border-nem-gold/40 text-nem-gold'
                      : 'bg-nem-teal-dark/50 border-nem-teal/40 text-nem-teal'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="font-bold">{statusLabel}</div>
                  {selectedTx.statusNote && <div className="text-[11px] opacity-90">{selectedTx.statusNote}</div>}
                </div>
                {txStatus === 'FAILED' && (
                  <button
                    type="button"
                    onClick={() => {
                      v.dismissFailedTransaction(selectedTx.txHash);
                      setSelectedTx(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-vault-error/15 border border-vault-error/40 text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" /> Hapus
                  </button>
                )}
              </div>
              {[
                { label: 'TXID / Hash', value: selectedTx.txHash },
                {
                  label: savedSender ? `Pengirim (${savedSender.name})` : 'Pengirim',
                  value: selectedTx.senderAddress || '—',
                },
                {
                  label: savedRecip ? `Penerima (${savedRecip.name})` : 'Penerima',
                  value: selectedTx.recipientAddress || '—',
                },
                { label: 'Public Key Signer', value: selectedTx.signerPublicKey || '—' },
                { label: 'Biaya Jaringan', value: NemAddressValidator.formatMicroXem(selectedTx.feeMicro, 6, true) },
                { label: 'Blok', value: selectedTx.blockHeight > 0 ? `#${selectedTx.blockHeight}` : 'Menunggu blok' },
                { label: 'Waktu', value: NemAddressValidator.formatNemTimestamp(selectedTx.nemTimestamp) },
                { label: 'Pesan', value: selectedTx.message || '(tanpa pesan)' },
              ].map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="text-vault-text-tertiary">{row.label}</div>
                  <div className="font-mono text-vault-text break-all bg-vault-card border border-vault-border rounded-lg p-2">
                    {row.value}
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 pt-2">
                <CopyInlineButton value={selectedTx.txHash} label="Salin Hash" onCopied={v.emitToast} />
                {senderValid && (
                  <button
                    type="button"
                    onClick={() => {
                      const blk = selectedTx.blockHeight;
                      setSelectedTx(null);
                      openSaveContact(
                        senderNorm,
                        savedSender?.name || `Pengirim ${NemAddressValidator.shortenAddress(senderNorm)}`,
                        savedSender?.note || `Pengirim TX Blok #${blk}`,
                        selectedTx.message && selectedTx.message !== '(pesan terenkripsi)' ? selectedTx.message : '',
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-nem-gold-dark border border-nem-gold/40 text-nem-gold text-xs font-semibold hover:opacity-90 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{savedSender ? `Edit Kontak Pengirim (${savedSender.name})` : 'Simpan Pengirim sebagai Kontak'}</span>
                  </button>
                )}
                {recipValid && recipNorm !== senderNorm && recipNorm !== wallet?.address && (
                  <button
                    type="button"
                    onClick={() => {
                      const blk = selectedTx.blockHeight;
                      setSelectedTx(null);
                      openSaveContact(
                        recipNorm,
                        savedRecip?.name || `Penerima ${NemAddressValidator.shortenAddress(recipNorm)}`,
                        savedRecip?.note || `Penerima TX Blok #${blk}`,
                        selectedTx.message && selectedTx.message !== '(pesan terenkripsi)' ? selectedTx.message : '',
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-vault-elevated border border-vault-border text-nem-cyan text-xs font-semibold hover:border-nem-cyan/40 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{savedRecip ? `Edit Penerima (${savedRecip.name})` : 'Simpan Penerima'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </ModalSheet>

      <ModalSheet
        open={showContacts}
        title="Kontak Wallet"
        onClose={() => {
          setShowContacts(false);
          setEditingContactId(0);
        }}
      >
        <div className="space-y-4">
          <div className="space-y-2 p-3.5 rounded-xl bg-vault-card border border-vault-border">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-vault-text">
                {editingContactId > 0 ? 'Perbarui Kontak Tersimpan' : 'Simpan Kontak Baru'}
              </div>
              {editingContactId > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingContactId(0);
                    setContactName('');
                    setContactAddr('');
                    setContactNote('');
                    setContactMemo('');
                  }}
                  className="text-[11px] text-vault-text-secondary hover:text-vault-text cursor-pointer"
                >
                  Batal Edit
                </button>
              )}
            </div>
            <input
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              maxLength={60}
              placeholder="Nama kontak (mis: Budi / Bursa Utama)"
              className="w-full px-3 py-2 rounded-lg bg-vault-surface border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <input
              value={contactAddr}
              onChange={(e) => setContactAddr(e.target.value)}
              placeholder="Alamat NEM (N… / T…)"
              className="w-full px-3 py-2 rounded-lg bg-vault-surface border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <input
              value={contactMemo}
              onChange={(e) => setContactMemo(e.target.value)}
              placeholder="Memo transaksi default (otomatis terisi saat kirim)"
              className="w-full px-3 py-2 rounded-lg bg-vault-surface border border-nem-teal/40 text-xs text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <input
              value={contactNote}
              onChange={(e) => setContactNote(e.target.value)}
              maxLength={160}
              placeholder="Catatan opsional"
              className="w-full px-3 py-2 rounded-lg bg-vault-surface border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <button
              type="button"
              onClick={() => {
                const res = v.saveContact(editingContactId, contactName, contactAddr, contactNote, contactMemo);
                if (res.ok) {
                  setEditingContactId(0);
                  setContactName('');
                  setContactAddr('');
                  setContactNote('');
                  setContactMemo('');
                } else v.emitToast(res.message);
              }}
              className="w-full py-2 rounded-lg bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer"
            >
              {editingContactId > 0 ? 'Perbarui Kontak' : 'Simpan Kontak + Memo'}
            </button>
          </div>
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {v.contacts.length === 0 ? (
              <div className="text-xs text-vault-text-tertiary text-center py-4">Belum ada kontak tersimpan.</div>
            ) : (
              v.contacts.map((c) => (
                <div key={c.id} className="p-3 rounded-xl bg-vault-card border border-vault-border flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <div className="text-sm font-semibold text-vault-text truncate">{c.name}</div>
                      {c.memo && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-nem-teal-dark/70 text-nem-teal text-[10px] font-semibold">
                          <MessageSquareText className="w-2.5 h-2.5" /> Memo
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-vault-text-secondary truncate">{c.address}</div>
                    {c.memo && <div className="text-[11px] text-nem-teal truncate mt-0.5">Memo: {c.memo}</div>}
                    {c.note && <div className="text-[11px] text-vault-text-tertiary truncate mt-0.5">{c.note}</div>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <CopyInlineButton value={c.address} label="Salin" onCopied={v.emitToast} />
                    <button
                      type="button"
                      onClick={() => {
                        setEditingContactId(c.id);
                        setContactName(c.name);
                        setContactAddr(c.address);
                        setContactNote(c.note);
                        setContactMemo(c.memo || '');
                      }}
                      className="text-xs text-nem-cyan px-1.5 py-1 hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => v.deleteContact(c.id)}
                      className="text-xs text-vault-error px-1.5 py-1 hover:underline cursor-pointer"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </ModalSheet>

      {/* Appreciation & Core Developer Support */}
      <div className="pt-2">
        <NemOfficialAttribution compact />
      </div>
    </div>
  );
};
