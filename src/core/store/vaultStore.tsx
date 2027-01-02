import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_VERSION,
  DEFAULT_CONTACT_SHEET_URL,
  DEFAULT_SERVICE_FEE_ADDRESS,
  NEM_DEFAULT_MAINNET_URL,
  NEM_SEED_NODES,
  type AppUpdateCheckResult,
  type ContactEntity,
  type HarvestRecordEntity,
  type MarketState,
  type NemNetworkId,
  type NodeEntity,
  type PayoutRuleEntity,
  type PostQuantumBackupBundle,
  type SecurityAuditReport,
  type ThemeMode,
  type TransactionEntity,
  type TransactionStatus,
  type UpdateProcessStep,
  type UpdateProgressSnapshot,
  type VaultPreferences,
  type WalletAccountEntity,
} from '../types.ts';
import { WorldCatalog } from '../i18n/worldCatalog.ts';
import { NemAddressValidator } from '../security/nemAddressValidator.ts';
import { NemCryptoEngine, type SignedNemTransaction } from '../security/nemCryptoEngine.ts';
import { KeystoreVault } from '../security/keystoreVault.ts';
import { QuantumVaultEngine, PQ_ALGO_TAG, PQ_PORTABLE_BACKUP_TAG } from '../security/quantumVaultEngine.ts';
import { WalletSecurityAuditor } from '../security/walletSecurityAuditor.ts';
import { WalletLockManager } from '../security/walletLockManager.ts';
import { NemNisClient, formatCalmSendError, isTimestampRejection } from '../network/nemNisClient.ts';
import { checkLatestGithubRelease, fetchLiveMarketPrices } from '../network/marketAndUtils.ts';
import { TxSoundNotifier, bindAudioAutoUnlock } from '../audio/txSoundNotifier.ts';

const STORAGE_KEY = 'xemvault_state_v1';

const DEFAULT_PREFS: VaultPreferences = {
  autoNodeEnabled: true,
  autoFollowSupernode: true,
  selectedNetwork: 'MAINNET',
  activeNodeUrl: NEM_DEFAULT_MAINNET_URL,
  defaultNodeUrl: NEM_DEFAULT_MAINNET_URL,
  syncIntervalSeconds: 60,
  lastGlobalSyncMs: 0,
  highSpeedParallelSync: true,
  serviceFeeEnabled: false,
  serviceFeeAddress: DEFAULT_SERVICE_FEE_ADDRESS,
  serviceFeeMode: 'PERCENT',
  serviceFeePercent: 0.25,
  serviceFeeFixedMicro: 500_000,
  serviceFeeMinMicro: 100_000,
  serviceFeeMaxMicro: 25_000_000,
  verifiedFeeReceivedMicro: 0,
  verifiedFeeTxCount: 0,
  lastFeeSyncMs: 0,
  languageCode: WorldCatalog.resolveDeviceLanguageCode(),
  followDeviceLanguage: true,
  fiatCurrencyCode: 'IDR',
  themeMode: 'DARK',
  layoutWidth: 'FULL',
  screenShieldEnabled: true,
  txNotificationsEnabled: true,
  txNotificationSoundEnabled: true,
  autoCheckUpdatesEnabled: true,
  contactSheetUrl: DEFAULT_CONTACT_SHEET_URL,
  walletLockEnabled: false,
  walletLockType: 'NONE',
  lockPasswordHash: '',
  lockPasswordSalt: '',
  lockPatternHash: '',
  lockPatternSalt: '',
  lockBiometricEnabled: false,
  lockBiometricCredId: '',
  autoLockOnBackground: false,
  cachedXemUsdPrice: 0,
  cachedXemChange24h: 0,
  cachedFxRatesJson: '',
  lastPriceSyncMs: 0,
  poloniexApiKeyEnc: '',
  poloniexApiSecretEnc: '',
  gateIoApiKeyEnc: '',
  gateIoApiSecretEnc: '',
  coincheckApiKeyEnc: '',
  coincheckApiSecretEnc: '',
  yobitApiKeyEnc: '',
  yobitApiSecretEnc: '',
  bitbnsApiKeyEnc: '',
  bitbnsApiSecretEnc: '',
  zaifApiKeyEnc: '',
  zaifApiSecretEnc: '',
};

function buildSeedNodes(): NodeEntity[] {
  return NEM_SEED_NODES.map((s) => ({
    url: s.url,
    name: s.name,
    region: s.region,
    network: s.network,
    isCustom: false,
    isDefault: Boolean(s.isDefaultSeed),
    isTls: s.url.startsWith('https://'),
    online: false,
    latencyMs: 0,
    blockHeight: 0,
    nodeVersion: 'NIS1',
    lastCheckedMs: 0,
    statusMessage: 'Belum dipindai',
  }));
}

interface PersistedState {
  preferences: VaultPreferences;
  nodes: NodeEntity[];
  wallets: WalletAccountEntity[];
  transactions: TransactionEntity[];
  harvests: HarvestRecordEntity[];
  payoutRules: PayoutRuleEntity[];
  contacts: ContactEntity[];
}

function buildDefaultState(): PersistedState {
  return {
    preferences: DEFAULT_PREFS,
    nodes: buildSeedNodes(),
    wallets: [],
    transactions: [],
    harvests: [],
    payoutRules: [],
    contacts: [],
  };
}

function parsePersistedJson(rawJson: string): PersistedState {
  const parsed = JSON.parse(rawJson) as Partial<PersistedState>;
  const existingNodes = parsed.nodes?.length ? parsed.nodes : [];
  const existingUrls = new Set(existingNodes.map((n) => n.url));
  const mergedSeeds = buildSeedNodes().filter((s) => !existingUrls.has(s.url));
  const nodes = existingNodes.length ? [...existingNodes, ...mergedSeeds] : buildSeedNodes();
  const mergedPrefs: VaultPreferences = { ...DEFAULT_PREFS, ...(parsed.preferences || {}) };
  // Migrate any legacy BIOMETRIC lock preference cleanly to Password/Pattern/None
  const rawLockType = (mergedPrefs as unknown as { walletLockType?: string }).walletLockType;
  if (rawLockType === 'BIOMETRIC') {
    const hasPw = Boolean(mergedPrefs.lockPasswordHash && mergedPrefs.lockPasswordSalt);
    const hasPat = Boolean(mergedPrefs.lockPatternHash && mergedPrefs.lockPatternSalt);
    mergedPrefs.walletLockType = hasPw ? 'PASSWORD' : hasPat ? 'PATTERN' : 'NONE';
    mergedPrefs.walletLockEnabled = hasPw || hasPat;
  }
  mergedPrefs.lockBiometricEnabled = false;
  mergedPrefs.lockBiometricCredId = '';
  mergedPrefs.autoCheckUpdatesEnabled = true;

  return {
    preferences: mergedPrefs,
    nodes,
    wallets: parsed.wallets || [],
    transactions: parsed.transactions || [],
    harvests: parsed.harvests || [],
    payoutRules: parsed.payoutRules || [],
    contacts: (parsed.contacts || []).map((c) => ({
      ...c,
      memo: NemAddressValidator.sanitizeContactMemo(c.memo),
    })),
  };
}

async function loadPersistedStateAsync(): Promise<{
  state: PersistedState;
  wasMigrated: boolean;
  integrityError: string | null;
}> {
  await KeystoreVault.init();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { state: buildDefaultState(), wasMigrated: false, integrityError: null };
    }
    if (KeystoreVault.isSealedEnvelope(raw)) {
      const json = await KeystoreVault.openEnvelope(raw);
      return { state: parsePersistedJson(json), wasMigrated: false, integrityError: null };
    }
    // Seamless one-time migration from legacy plaintext JSON to AES-256-GCM sealed envelope
    const migrated = parsePersistedJson(raw);
    const sealed = await KeystoreVault.sealEnvelope(JSON.stringify(migrated));
    localStorage.setItem(STORAGE_KEY, sealed);
    return { state: migrated, wasMigrated: true, integrityError: null };
  } catch {
    return {
      state: buildDefaultState(),
      wasMigrated: false,
      integrityError: 'Data penyimpanan lokal gagal diverifikasi (kemungkinan rusak atau dimodifikasi).',
    };
  }
}

export type SyncStatus =
  | { kind: 'idle' }
  | { kind: 'scanning'; label: string }
  | { kind: 'synced'; message: string }
  | { kind: 'error'; message: string };

interface VaultContextValue {
  preferences: VaultPreferences;
  nodes: NodeEntity[];
  networkNodes: NodeEntity[];
  activeNode: NodeEntity | null;
  wallets: WalletAccountEntity[];
  activeWallet: WalletAccountEntity | null;
  transactions: TransactionEntity[];
  harvests: HarvestRecordEntity[];
  payoutRules: PayoutRuleEntity[];
  contacts: ContactEntity[];
  syncStatus: SyncStatus;
  market: MarketState;
  auditReport: SecurityAuditReport | null;
  isAuditing: boolean;
  auditProgress: { completed: number; total: number; currentLabel: string; percent: number } | null;
  isBroadcasting: boolean;
  isCheckingUpdate: boolean;
  updateProgress: UpdateProgressSnapshot | null;
  updateInfo: AppUpdateCheckResult | null;
  updateError: string | null;
  isRefreshingActivity: boolean;
  lastActivitySyncMs: number;
  activitySyncLatencyMs: number;
  toastMessage: string | null;
  isHydrated: boolean;
  isBrowserOnline: boolean;
  onlineNodeCount: number;
  storageEncrypted: boolean;
  storageIntegrityWarning: string | null;
  emitToast: (msg: string) => void;
  dismissToast: () => void;
  dismissFailedTransaction: (txHash: string) => void;
  wipeAllLocalData: () => Promise<void>;

  // Actions
  scanNodesAndSync: (silent?: boolean) => Promise<void>;
  refreshActivityNow: (silent?: boolean) => Promise<void>;
  discoverNodesFromNemscan: () => Promise<void>;
  refreshMarketPrices: (silent?: boolean) => Promise<void>;
  selectNetwork: (network: NemNetworkId) => void;
  toggleAutoNode: (enabled: boolean) => void;
  toggleAutoFollowSupernode: (enabled: boolean) => void;
  autoJoinBestSupernode: (silent?: boolean) => Promise<{ ok: boolean; message: string }>;
  selectNode: (url: string) => void;
  addCustomNode: (name: string, url: string, network: NemNetworkId) => Promise<{ ok: boolean; message: string }>;
  deleteCustomNode: (url: string) => void;

  addWalletWithSecurity: (params: {
    label: string;
    address: string;
    privateKeyHex: string | null;
    pqProtected?: boolean;
    hasMnemonicBackup?: boolean;
    pqFingerprint?: string;
    derivationIndex?: number;
  }) => Promise<{ ok: boolean; message: string }>;
  switchWallet: (address: string) => void;
  renameWallet: (address: string, newLabel: string) => { ok: boolean; message: string };
  deleteWallet: (address: string) => void;
  convertWalletToWatchOnly: (address: string) => void;

  sendXemTransfer: (params: {
    recipient: string;
    amountXemStr: string;
    message: string;
  }) => Promise<{ ok: boolean; message: string; txHash?: string }>;
  signTransferOffline: (params: {
    recipient: string;
    amountXemStr: string;
    message: string;
    nemTimestamp?: number;
  }) => Promise<{ ok: boolean; message: string; signed?: SignedNemTransaction }>;
  broadcastSignedTransaction: (dataHex: string, signatureHex: string) => Promise<{ ok: boolean; message: string; txHash?: string }>;
  fetchNetworkTimeSeconds: (preferredNodeUrl?: string) => Promise<number>;

  saveContact: (id: number, name: string, address: string, note: string, memo?: string) => { ok: boolean; message: string };
  deleteContact: (id: number) => void;

  addPayoutRule: (
    nodeUrl: string,
    nodeName: string,
    payoutAddress: string,
    minXem: number,
    endpointUrl: string,
  ) => { ok: boolean; message: string; id?: number };
  togglePayoutAutoSync: (id: number, enabled: boolean) => void;
  deletePayoutRule: (id: number) => void;
  syncPayoutRulesNow: (targetRuleId?: number, silent?: boolean) => Promise<void>;
  toggleParallelSync: (enabled: boolean) => void;
  setSyncIntervalSeconds: (sec: number) => void;

  runDeepSecurityAudit: (silent?: boolean) => Promise<SecurityAuditReport>;
  preparePostQuantumBackup: (wallet: WalletAccountEntity, backupPassword?: string) => Promise<PostQuantumBackupBundle>;
  confirmPostQuantumBackup: (address: string, pqFingerprint: string) => void;

  updatePrefs: (patch: Partial<VaultPreferences>) => void;
  setThemeMode: (mode: ThemeMode) => void;
  setLanguage: (code: string) => void;
  setFiatCurrency: (code: string) => void;
  enablePasswordLock: (password: string, currentSecret?: string) => Promise<{ ok: boolean; message: string }>;
  enablePatternLock: (dots: number[], currentSecret?: string) => Promise<{ ok: boolean; message: string }>;
  disableWalletLock: (currentSecret?: string) => Promise<{ ok: boolean; message: string }>;
  checkForAppUpdate: (silent?: boolean, forceRefresh?: boolean) => Promise<void>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export const VaultProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedState>(buildDefaultState);
  const [isHydrated, setIsHydrated] = useState(false);
  const [storageEncrypted, setStorageEncrypted] = useState(false);
  const [storageIntegrityWarning, setStorageIntegrityWarning] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({ kind: 'idle' });
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [auditReport, setAuditReport] = useState<SecurityAuditReport | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditProgress, setAuditProgress] = useState<{
    completed: number;
    total: number;
    currentLabel: string;
    percent: number;
  } | null>(null);
  const auditRunIdRef = useRef(0);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressSnapshot | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateCheckResult | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [isRefreshingActivity, setIsRefreshingActivity] = useState(false);
  const [lastActivitySyncMs, setLastActivitySyncMs] = useState(0);
  const [activitySyncLatencyMs, setActivitySyncLatencyMs] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [market, setMarket] = useState<MarketState>({
    xemUsdPrice: 0,
    change24hPercent: 0,
    priceSource: '—',
    fxRates: { USD: 1.0 },
    isLoading: false,
    lastUpdatedMs: 0,
  });

  const stateRef = useRef(state);
  stateRef.current = state;
  const toastTimerRef = useRef<number | null>(null);
  const writeSeqRef = useRef(0);
  const skipNextPersistRef = useRef(false);
  const integrityBlockedRef = useRef(false);
  const seenTxHashesRef = useRef<Map<string, Set<string>>>(new Map());
  const scanInFlightRef = useRef(false);
  const activityInFlightRef = useRef(false);
  const heartbeatInFlightRef = useRef(false);

  // Bind Web Audio auto-unlock once on user interaction
  useEffect(() => {
    bindAudioAutoUnlock();
  }, []);

  // Track browser network connectivity (online / offline) live
  useEffect(() => {
    const onOnline = () => {
      setIsBrowserOnline(true);
    };
    const onOffline = () => setIsBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Hydrate & decrypt sealed local vault storage once on boot
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await loadPersistedStateAsync();
      if (cancelled) return;
      skipNextPersistRef.current = true;
      // Never allow background sync/market writes to overwrite a sealed wallet envelope that failed decryption
      integrityBlockedRef.current = Boolean(result.integrityError);
      // Pre-seed seen tx hashes from cached history so boot never replays old transaction sounds
      const seedMap = new Map<string, Set<string>>();
      for (const tx of result.state.transactions) {
        let set = seedMap.get(tx.walletAddress);
        if (!set) {
          set = new Set<string>();
          seedMap.set(tx.walletAddress, set);
        }
        set.add(tx.txHash);
      }
      seenTxHashesRef.current = seedMap;
      setState(result.state);
      setStorageIntegrityWarning(result.integrityError);
      setStorageEncrypted(!result.integrityError);
      if (result.state.preferences.cachedXemUsdPrice > 0) {
        let fx: Record<string, number> = { USD: 1.0 };
        try {
          if (result.state.preferences.cachedFxRatesJson) {
            fx = { USD: 1.0, ...(JSON.parse(result.state.preferences.cachedFxRatesJson) as Record<string, number>) };
          }
        } catch {
          // ignore
        }
        setMarket({
          xemUsdPrice: result.state.preferences.cachedXemUsdPrice,
          change24hPercent: result.state.preferences.cachedXemChange24h || 0,
          priceSource: 'Cache',
          fxRates: fx,
          isLoading: false,
          lastUpdatedMs: result.state.preferences.lastPriceSyncMs || 0,
        });
      }
      setIsHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist every state change as an authenticated AES-256-GCM encrypted envelope
  useEffect(() => {
    if (!isHydrated) return;
    if (integrityBlockedRef.current) return;
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    const seq = ++writeSeqRef.current;
    const snapshot = JSON.stringify(state);
    void (async () => {
      try {
        const sealed = await KeystoreVault.sealEnvelope(snapshot);
        if (seq !== writeSeqRef.current) return;
        localStorage.setItem(STORAGE_KEY, sealed);
        setStorageEncrypted(true);
      } catch {
        // storage quota or Web Crypto error
      }
    })();
  }, [isHydrated, state]);

  // Apply theme class to <html>
  useEffect(() => {
    const mode = state.preferences.themeMode;
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
    const useDark = mode === 'DARK' || (mode === 'SYSTEM' && prefersDark);
    document.documentElement.classList.toggle('dark', useDark);
  }, [state.preferences.themeMode]);

  // Apply RTL direction based on language
  useEffect(() => {
    const lang = WorldCatalog.findLanguage(state.preferences.languageCode);
    document.documentElement.dir = lang.isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = lang.code;
  }, [state.preferences.languageCode]);

  const emitToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const dismissToast = useCallback(() => setToastMessage(null), []);

  const updatePrefs = useCallback((patch: Partial<VaultPreferences>) => {
    setState((prev) => ({ ...prev, preferences: { ...prev.preferences, ...patch } }));
  }, []);

  const dismissFailedTransaction = useCallback((txHash: string) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => !(t.txHash === txHash && t.status === 'FAILED')),
    }));
  }, []);

  const networkNodes = useMemo(
    () => state.nodes.filter((n) => n.network === state.preferences.selectedNetwork),
    [state.nodes, state.preferences.selectedNetwork],
  );

  const onlineNodeCount = useMemo(
    () => networkNodes.filter((n) => n.online).length,
    [networkNodes],
  );

  const activeNode = useMemo(() => {
    return (
      state.nodes.find((n) => n.url === state.preferences.activeNodeUrl) ||
      networkNodes.find((n) => n.isDefault) ||
      networkNodes[0] ||
      null
    );
  }, [state.nodes, state.preferences.activeNodeUrl, networkNodes]);

  const activeWallet = useMemo(() => {
    return state.wallets.find((w) => w.isActive) || state.wallets[0] || null;
  }, [state.wallets]);

  const activeTransactions = useMemo(() => {
    if (!activeWallet) return [];
    const rank = (s?: TransactionStatus) => (s === 'SENDING' ? 3 : s === 'PENDING' ? 2 : s === 'FAILED' ? 1 : 0);
    return state.transactions
      .filter((t) => t.walletAddress === activeWallet.address)
      .sort((a, b) => {
        const ra = rank(a.status);
        const rb = rank(b.status);
        if (ra !== rb) return rb - ra;
        if (b.nemTimestamp !== a.nemTimestamp) return b.nemTimestamp - a.nemTimestamp;
        return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
      });
  }, [state.transactions, activeWallet]);

  const activeHarvests = useMemo(() => {
    if (!activeWallet) return [];
    return state.harvests
      .filter((h) => h.walletAddress === activeWallet.address)
      .sort((a, b) => b.height - a.height);
  }, [state.harvests, activeWallet]);

  const refreshMarketPrices = useCallback(
    async (silent = false) => {
      setMarket((m) => ({ ...m, isLoading: true }));
      try {
        const snap = await fetchLiveMarketPrices();
        setMarket(snap);
        setState((prev) => ({
          ...prev,
          preferences: {
            ...prev.preferences,
            cachedXemUsdPrice: snap.xemUsdPrice,
            cachedXemChange24h: snap.change24hPercent,
            cachedFxRatesJson: JSON.stringify(snap.fxRates),
            lastPriceSyncMs: snap.lastUpdatedMs,
          },
        }));
        if (!silent) emitToast(`Harga XEM diperbarui dari ${snap.priceSource}`);
      } catch (err) {
        setMarket((m) => ({ ...m, isLoading: false }));
        if (!silent) emitToast(err instanceof Error ? err.message : 'Gagal memuat harga XEM');
      }
    },
    [emitToast],
  );

  const syncWalletFromNode = useCallback(async (nodeUrl: string, wallet: WalletAccountEntity, _allowFailover = true) => {
    const normHash = (h?: string) => (h || '').trim().toLowerCase();
    const isRealTxHash = (h?: string) => /^[0-9a-f]{64}$/i.test((h || '').trim());
    const matchesTxFingerprint = (a: TransactionEntity, b: TransactionEntity) => {
      if (a.amountMicro !== b.amountMicro) return false;
      if (a.senderAddress && b.senderAddress && a.senderAddress !== b.senderAddress) return false;
      if (a.recipientAddress && b.recipientAddress && a.recipientAddress !== b.recipientAddress) return false;
      if (!a.recipientAddress || !b.recipientAddress) return false;
      return Math.abs((a.nemTimestamp || 0) - (b.nemTimestamp || 0)) <= 120;
    };

    const syncStartMs = Date.now();
    try {
      const [accRes, txList, unconfirmedList, harvList] = await Promise.all([
        NemNisClient.getAccount(nodeUrl, wallet.address),
        NemNisClient.getTransfers(nodeUrl, wallet.address).catch(() => []),
        NemNisClient.getUnconfirmedTransactions(nodeUrl, wallet.address).catch(() => []),
        NemNisClient.getHarvests(nodeUrl, wallet.address).catch(() => []),
      ]);
      const syncLatency = Math.max(1, Date.now() - syncStartMs);
      setLastActivitySyncMs(Date.now());
      setActivitySyncLatencyMs(syncLatency);

      const updatedWallet: WalletAccountEntity = {
        ...wallet,
        balanceMicro: accRes.account?.balance ?? wallet.balanceMicro,
        vestedBalanceMicro: accRes.account?.vestedBalance ?? wallet.vestedBalanceMicro,
        importance: accRes.account?.importance ?? wallet.importance,
        harvestedBlocks: accRes.account?.harvestedBlocks ?? wallet.harvestedBlocks,
        remoteHarvestStatus: accRes.meta?.remoteStatus || 'INACTIVE',
        publicKey: accRes.account?.publicKey || wallet.publicKey,
        lastSyncedMs: Date.now(),
      };

      const mapPair = (
        pair: { meta?: { id?: number; height?: number; hash?: { data?: string } }; transaction?: typeof txList[number]['transaction'] },
        status: TransactionStatus,
        statusNote: string,
      ): TransactionEntity | null => {
        const tx = pair.transaction;
        if (!tx) return null;
        const inner = tx.otherTrans || tx;
        const senderPub = inner.signer || tx.signer || '';
        let senderAddr = '';
        try {
          if (senderPub && senderPub.length === 64) {
            senderAddr = NemCryptoEngine.deriveAddressFromPublicKeyHex(senderPub, wallet.network);
          }
        } catch {
          // ignore
        }
        const recipientAddr = NemAddressValidator.normalizeAddress(inner.recipient || '');
        const isOut = senderAddr === wallet.address;
        const isIn = recipientAddr === wallet.address;
        const direction: 'IN' | 'OUT' | 'SELF' = isOut && isIn ? 'SELF' : isOut ? 'OUT' : 'IN';
        const counterparty = direction === 'OUT' ? recipientAddr : senderAddr || recipientAddr;
        const msgRaw =
          inner.message?.type === 1
            ? NemAddressValidator.decodeNemPlainMessage(inner.message?.payload)
            : inner.message?.payload
              ? '(pesan terenkripsi)'
              : '';
        const fallbackHash = normHash(pair.meta?.hash?.data) || `${tx.timeStamp ?? Date.now()}-${senderAddr.slice(0, 6)}-${inner.amount ?? 0}`;
        const hasConfirmedHeight = Boolean(pair.meta?.height && pair.meta.height > 0);
        const resolvedStatus: TransactionStatus = hasConfirmedHeight ? 'CONFIRMED' : status;
        return {
          txHash: fallbackHash,
          walletAddress: wallet.address,
          direction,
          counterparty,
          amountMicro: inner.amount ?? 0,
          feeMicro: tx.fee ?? inner.fee ?? 0,
          message: msgRaw,
          blockHeight: resolvedStatus === 'CONFIRMED' ? (pair.meta?.height ?? 0) : 0,
          nemTimestamp: tx.timeStamp ?? 0,
          senderAddress: senderAddr,
          recipientAddress: recipientAddr,
          signerPublicKey: senderPub,
          txType: tx.type ?? 257,
          deadline: tx.deadline ?? 0,
          status: resolvedStatus,
          statusNote:
            resolvedStatus === 'CONFIRMED'
              ? pair.meta?.height
                ? `Terkonfirmasi Blok #${pair.meta.height}`
                : 'Terkonfirmasi on-chain'
              : statusNote,
        };
      };

      const confirmedTxs: TransactionEntity[] = txList
        .map((pair) => mapPair(pair, 'CONFIRMED', pair.meta?.height ? `Terkonfirmasi Blok #${pair.meta.height}` : 'Terkonfirmasi on-chain'))
        .filter((x): x is TransactionEntity => Boolean(x));

      const confirmedHashSet = new Set(confirmedTxs.map((t) => normHash(t.txHash)));

      // Directly verify any locally PENDING/SENDING real hashes against /transaction/get
      // so transactions already confirmed on-chain never stay stuck as "Menunggu Konfirmasi"
      const prevWalletTxs = stateRef.current.transactions.filter((t) => t.walletAddress === wallet.address);
      const localPendingCandidates = prevWalletTxs.filter(
        (t) =>
          (t.status === 'PENDING' || t.status === 'SENDING') &&
          isRealTxHash(t.txHash) &&
          !confirmedHashSet.has(normHash(t.txHash)),
      );

      if (localPendingCandidates.length > 0) {
        const directResults = await Promise.all(
          localPendingCandidates.slice(0, 6).map(async (p) => {
            try {
              const pair = await NemNisClient.getTransactionByHash(nodeUrl, p.txHash);
              if (pair?.meta?.height && pair.meta.height > 0 && pair.transaction) {
                return mapPair(pair, 'CONFIRMED', `Terkonfirmasi Blok #${pair.meta.height}`);
              }
            } catch {
              // ignore if not found on this node yet
            }
            return null;
          }),
        );
        for (const resolved of directResults) {
          if (resolved && !confirmedHashSet.has(normHash(resolved.txHash))) {
            confirmedTxs.unshift(resolved);
            confirmedHashSet.add(normHash(resolved.txHash));
          }
        }
      }

      const unconfirmedTxs: TransactionEntity[] = unconfirmedList
        .map((pair) => mapPair(pair, 'PENDING', 'Di mempool · Menunggu konfirmasi blok'))
        .filter(
          (x): x is TransactionEntity =>
            Boolean(x) &&
            !confirmedHashSet.has(normHash(x!.txHash)) &&
            !confirmedTxs.some((c) => matchesTxFingerprint(c, x!)),
        );

      const nodeAllHashes = new Set<string>([
        ...confirmedTxs.map((t) => normHash(t.txHash)),
        ...unconfirmedTxs.map((t) => normHash(t.txHash)),
      ]);

      const mappedHarvests: HarvestRecordEntity[] = harvList.map((h) => ({
        harvestId: h.id,
        walletAddress: wallet.address,
        height: h.height,
        totalFeeMicro: h.totalFee,
        nemTimestamp: h.timeStamp,
        blockHash: h.hash?.data || '',
        syncedFromNodeUrl: nodeUrl,
      }));

      // Check if any locally pending transaction just became confirmed on-chain (by hash or fingerprint)
      const justConfirmed = prevWalletTxs.filter(
        (t) =>
          (t.status === 'PENDING' || t.status === 'SENDING') &&
          (confirmedHashSet.has(normHash(t.txHash)) || confirmedTxs.some((c) => matchesTxFingerprint(c, t))),
      );

      // Detect genuinely new incoming/outgoing transactions for sound & toast alerts
      const prevSeen = seenTxHashesRef.current.get(wallet.address);
      const isFirstSyncForWallet = !prevSeen || prevSeen.size === 0;
      const nextSeen = new Set<string>(prevSeen || []);
      const newlyIn: TransactionEntity[] = [];
      const newlyOut: TransactionEntity[] = [];

      for (const tx of confirmedTxs) {
        const key = normHash(tx.txHash);
        if (!nextSeen.has(key)) {
          if (!isFirstSyncForWallet) {
            if (tx.direction === 'IN') newlyIn.push(tx);
            else if (tx.direction === 'OUT') newlyOut.push(tx);
          }
          nextSeen.add(key);
        }
      }
      seenTxHashesRef.current.set(wallet.address, nextSeen);

      if (justConfirmed.length > 0 && stateRef.current.preferences.txNotificationsEnabled) {
        const first =
          confirmedTxs.find((t) => normHash(t.txHash) === normHash(justConfirmed[0].txHash)) ||
          confirmedTxs.find((t) => matchesTxFingerprint(t, justConfirmed[0]));
        emitToast(
          first?.blockHeight
            ? `Transaksi terkonfirmasi di Blok #${first.blockHeight}!`
            : 'Transaksi telah terkonfirmasi on-chain!',
        );
      } else if (!isFirstSyncForWallet && (newlyIn.length > 0 || newlyOut.length > 0)) {
        const prefs = stateRef.current.preferences;
        if (prefs.txNotificationsEnabled) {
          if (newlyIn.length > 0) {
            if (prefs.txNotificationSoundEnabled) TxSoundNotifier.playCoinIn();
            const totalIn = newlyIn.reduce((acc, t) => acc + t.amountMicro, 0);
            emitToast(`Koin Masuk: +${NemAddressValidator.formatMicroXem(totalIn, 4)} XEM`);
          } else if (newlyOut.length > 0) {
            if (prefs.txNotificationSoundEnabled) TxSoundNotifier.playCoinOut();
            const totalOut = newlyOut.reduce((acc, t) => acc + t.amountMicro, 0);
            emitToast(`Koin Keluar: -${NemAddressValidator.formatMicroXem(totalOut, 4)} XEM`);
          }
        }
      }

      const nowMs = Date.now();
      // Keep unmatched local PENDING for max 2 hours (and never if already matched by hash, height, or fingerprint)
      const MAX_LOCAL_PENDING_AGE_MS = 2 * 60 * 60 * 1000;
      const MAX_LOCAL_SENDING_AGE_MS = 2 * 60 * 1000;

      setState((prev) => {
        const otherTxs = prev.transactions.filter((t) => t.walletAddress !== wallet.address);
        const existingLocalTxs = prev.transactions.filter((t) => t.walletAddress === wallet.address);

        const preservedPending = existingLocalTxs.filter((t) => {
          if (t.status !== 'SENDING' && t.status !== 'PENDING') return false;
          if (t.blockHeight > 0) return false;
          const age = nowMs - (t.createdAtMs ?? nowMs);
          if (t.status === 'SENDING' && age >= MAX_LOCAL_SENDING_AGE_MS) return false;
          if (t.status === 'PENDING' && age >= MAX_LOCAL_PENDING_AGE_MS) return false;
          if (nodeAllHashes.has(normHash(t.txHash))) return false;
          if (confirmedTxs.some((c) => matchesTxFingerprint(c, t))) return false;
          if (unconfirmedTxs.some((u) => matchesTxFingerprint(u, t))) return false;
          return true;
        });

        const preservedFailed = existingLocalTxs
          .filter((t) => t.status === 'FAILED')
          .sort((a, b) => (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0))
          .slice(0, 10);

        const otherHarv = prev.harvests.filter((h) => h.walletAddress !== wallet.address);
        return {
          ...prev,
          wallets: prev.wallets.map((w) => (w.address === wallet.address ? updatedWallet : w)),
          transactions: [...otherTxs, ...preservedPending, ...unconfirmedTxs, ...preservedFailed, ...confirmedTxs],
          harvests: [...otherHarv, ...mappedHarvests],
        };
      });
    } catch {
      if (_allowFailover) {
        const backupNode = stateRef.current.nodes
          .filter((n) => n.network === wallet.network && n.online && n.url !== nodeUrl)
          .sort((a, b) => a.latencyMs - b.latencyMs)[0];
        if (backupNode) {
          await syncWalletFromNode(backupNode.url, wallet, false);
        }
      }
    }
  }, [emitToast]);

  const refreshActivityNow = useCallback(
    async (silent = false) => {
      if (activityInFlightRef.current) return;
      const current = stateRef.current;
      const targetNet = current.preferences.selectedNetwork;
      const wallet = current.wallets.find((w) => w.isActive) || current.wallets[0];
      if (!wallet) {
        if (!silent) emitToast('Tambahkan wallet terlebih dahulu untuk mengecek aktivitas on-chain.');
        return;
      }
      const candidates = current.nodes
        .filter((n) => n.network === targetNet)
        .sort((a, b) => {
          if (a.url === current.preferences.activeNodeUrl && a.online) return -1;
          if (b.url === current.preferences.activeNodeUrl && b.online) return 1;
          if (a.online !== b.online) return Number(b.online) - Number(a.online);
          if (a.isTls !== b.isTls) return Number(b.isTls) - Number(a.isTls);
          return a.latencyMs - b.latencyMs;
        });
      const nodeUrl = candidates[0]?.url || current.preferences.activeNodeUrl;
      if (!nodeUrl) return;

      activityInFlightRef.current = true;
      setIsRefreshingActivity(true);
      try {
        await syncWalletFromNode(nodeUrl, wallet, true);
        if (!silent) emitToast('Aktivitas on-chain diperbarui');
      } finally {
        activityInFlightRef.current = false;
        setIsRefreshingActivity(false);
      }
    },
    [emitToast, syncWalletFromNode],
  );

  const scanNodesAndSync = useCallback(
    async (silent = false) => {
      const current = stateRef.current;
      const targetNet = current.preferences.selectedNetwork;
      const targets = current.nodes.filter((n) => n.network === targetNet);
      if (!silent) setSyncStatus({ kind: 'scanning', label: 'Memindai node NIS1 & sinkronisasi blok…' });

      let firstOnlinePromoted = false;
      const wallet = current.wallets.find((w) => w.isActive) || current.wallets[0];

      // Progressively activate the fastest responding online TLS node immediately without waiting for slow timeouts
      const probeResults = await Promise.all(
        targets.map(async (n) => {
          const r = await NemNisClient.probeNode(n.url);
          if (r.online && !firstOnlinePromoted) {
            firstOnlinePromoted = true;
            const hitTime = Date.now();
            setState((prev) => ({
              ...prev,
              nodes: prev.nodes.map((node) =>
                node.url === r.url
                  ? {
                      ...node,
                      online: true,
                      latencyMs: r.latencyMs,
                      blockHeight: r.blockHeight,
                      nodeVersion: r.nodeVersion,
                      lastCheckedMs: hitTime,
                      statusMessage: r.statusMessage,
                      isTls: r.isTls,
                    }
                  : node,
              ),
              preferences: prev.preferences.autoNodeEnabled
                ? { ...prev.preferences, activeNodeUrl: r.url }
                : prev.preferences,
            }));
            setSyncStatus({ kind: 'synced', message: `Terhubung · ${r.latencyMs}ms` });
            if (wallet && current.preferences.autoNodeEnabled) {
              void syncWalletFromNode(r.url, wallet, false);
            }
          }
          return r;
        }),
      );
      const now = Date.now();
      const mapByUrl = new Map(probeResults.map((r) => [r.url, r]));

      let chosenUrl = current.preferences.activeNodeUrl;
      const onlineOnes = probeResults.filter((r) => r.online);
      if (onlineOnes.length > 0 && current.preferences.autoNodeEnabled) {
        onlineOnes.sort((a, b) => {
          if (a.isTls !== b.isTls) return Number(b.isTls) - Number(a.isTls);
          if (b.blockHeight !== a.blockHeight) return b.blockHeight - a.blockHeight;
          return a.latencyMs - b.latencyMs;
        });
        chosenUrl = onlineOnes[0].url;
      }

      let autoRuleToCheck: number | null = null;
      const shouldAutoFollow = Boolean(current.preferences.autoFollowSupernode);
      const bestProbe = onlineOnes[0];

      setState((prev) => {
        const nextNodes = prev.nodes.map((n) => {
          const r = mapByUrl.get(n.url);
          if (!r) return n;
          return {
            ...n,
            online: r.online,
            latencyMs: r.latencyMs,
            blockHeight: r.blockHeight,
            nodeVersion: r.nodeVersion,
            lastCheckedMs: now,
            statusMessage: r.statusMessage,
            isTls: r.isTls,
          };
        });

        let nextRules = prev.payoutRules;
        const walletForRule = prev.wallets.find((w) => w.isActive) || prev.wallets[0];
        if (shouldAutoFollow && bestProbe && walletForRule) {
          const matchedNode = nextNodes.find((n) => n.url === bestProbe.url);
          const cleanName = `${matchedNode?.name || bestProbe.nodeIdentityName || new URL(bestProbe.url).hostname} (Auto)`;
          const heightTxt = bestProbe.blockHeight > 0 ? ` · Blok #${bestProbe.blockHeight.toLocaleString()}` : '';
          const statusLabel = `Online · ${bestProbe.latencyMs}ms${heightTxt}`;
          const existingAuto = prev.payoutRules.find((r) => r.isAutoFollowed);
          if (existingAuto) {
            autoRuleToCheck = existingAuto.id;
            nextRules = prev.payoutRules.map((r) =>
              r.id === existingAuto.id
                ? {
                    ...r,
                    nodeUrl: bestProbe.url,
                    nodeName: cleanName,
                    payoutAddress: walletForRule.address,
                    autoSyncEnabled: true,
                    lastPingCode: 200,
                    lastPingLatencyMs: bestProbe.latencyMs,
                    lastCheckedMs: now,
                    statusLabel,
                  }
                : r,
            );
          } else {
            const nextId = (prev.payoutRules.reduce((m, r) => Math.max(m, r.id), 0) || 0) + 1;
            autoRuleToCheck = nextId;
            nextRules = [
              {
                id: nextId,
                nodeUrl: bestProbe.url,
                nodeName: cleanName,
                payoutAddress: walletForRule.address,
                minThresholdMicro: 10_000_000,
                syncIntervalMinutes: 15,
                payoutEndpointUrl: '',
                autoSyncEnabled: true,
                lastPingCode: 200,
                lastPingLatencyMs: bestProbe.latencyMs,
                lastCheckedMs: now,
                statusLabel,
                trackedRewardMicro: 0,
                isAutoFollowed: true,
              },
              ...prev.payoutRules,
            ];
          }
        }

        return {
          ...prev,
          nodes: nextNodes,
          payoutRules: nextRules,
          preferences: {
            ...prev.preferences,
            activeNodeUrl: chosenUrl,
            lastGlobalSyncMs: now,
          },
        };
      });

      if (wallet && onlineOnes.length > 0) {
        await syncWalletFromNode(chosenUrl, wallet);
      }

      if (autoRuleToCheck && bestProbe && wallet) {
        try {
          const harvests = await NemNisClient.getHarvests(bestProbe.url, wallet.address);
          const totalFee = harvests.reduce((sum, h) => sum + Math.max(0, Number(h.totalFee || 0)), 0);
          const targetId = autoRuleToCheck;
          setState((prev) => ({
            ...prev,
            payoutRules: prev.payoutRules.map((r) => (r.id === targetId ? { ...r, trackedRewardMicro: totalFee } : r)),
          }));
        } catch {
          // keep previous trackedRewardMicro
        }
      }

      if (onlineOnes.length > 0) {
        const msg = `${onlineOnes.length}/${targets.length} node aktif`;
        setSyncStatus({ kind: 'synced', message: msg });
        if (!silent) emitToast(`Sinkron selesai — ${msg}`);
      } else {
        setSyncStatus({ kind: 'error', message: 'Tidak ada node online yang merespon' });
        if (!silent) emitToast('Tidak ada node online yang merespon saat ini');
      }
    },
    [emitToast, syncWalletFromNode],
  );

  const discoverNodesFromNemscan = useCallback(async () => {
    const net = stateRef.current.preferences.selectedNetwork;
    setSyncStatus({ kind: 'scanning', label: 'Mencari node live dari nemscan.io…' });
    try {
      const found = await NemNisClient.discoverNodes(net);
      if (!found.length) {
        emitToast('Belum ada node baru ditemukan dari nemscan.io.');
        setSyncStatus({ kind: 'idle' });
        return;
      }
      setState((prev) => {
        const existingUrls = new Set(prev.nodes.map((n) => n.url));
        const additions: NodeEntity[] = found
          .filter((d) => !existingUrls.has(d.url))
          .map((d) => ({
            url: d.url,
            name: d.name,
            region: d.region,
            network: d.network,
            isCustom: false,
            isDefault: false,
            isTls: d.isTls,
            online: false,
            latencyMs: 0,
            blockHeight: 0,
            nodeVersion: 'NIS1',
            lastCheckedMs: 0,
            statusMessage: 'Baru ditemukan',
          }));
        return { ...prev, nodes: [...prev.nodes, ...additions] };
      });
      emitToast(`${found.length} node diperiksa dari nemscan.io`);
      await scanNodesAndSync(true);
    } catch (err) {
      emitToast(err instanceof Error ? err.message : 'Gagal mencari node dari nemscan.io');
      setSyncStatus({ kind: 'idle' });
    }
  }, [emitToast, scanNodesAndSync]);

  const selectNetwork = useCallback((network: NemNetworkId) => {
    setState((prev) => {
      const firstNode = prev.nodes.find((n) => n.network === network);
      return {
        ...prev,
        preferences: {
          ...prev.preferences,
          selectedNetwork: network,
          activeNodeUrl: firstNode?.url || prev.preferences.activeNodeUrl,
        },
      };
    });
  }, []);

  const toggleAutoNode = useCallback((enabled: boolean) => {
    updatePrefs({ autoNodeEnabled: enabled });
  }, [updatePrefs]);

  const autoJoinBestSupernode = useCallback(async (silent = false) => {
    const current = stateRef.current;
    const net = current.preferences.selectedNetwork;
    const wallet = current.wallets.find((w) => w.isActive) || current.wallets[0];
    let onlineNodes = current.nodes
      .filter((n) => n.network === net && n.online)
      .sort((a, b) => {
        if (a.isTls !== b.isTls) return Number(b.isTls) - Number(a.isTls);
        if (b.blockHeight !== a.blockHeight) return b.blockHeight - a.blockHeight;
        return (a.latencyMs || 99999) - (b.latencyMs || 99999);
      });

    if (!onlineNodes.length) {
      await scanNodesAndSync(true);
      const refreshed = stateRef.current;
      onlineNodes = refreshed.nodes
        .filter((n) => n.network === refreshed.preferences.selectedNetwork && n.online)
        .sort((a, b) => {
          if (a.isTls !== b.isTls) return Number(b.isTls) - Number(a.isTls);
          if (b.blockHeight !== a.blockHeight) return b.blockHeight - a.blockHeight;
          return (a.latencyMs || 99999) - (b.latencyMs || 99999);
        });
    }

    const best = onlineNodes[0];
    if (!best) {
      const msg = 'Belum ada supernode online yang merespon saat ini.';
      if (!silent) emitToast(msg);
      return { ok: false, message: msg };
    }

    const now = Date.now();
    const labelName = `${best.name} (Auto)`;
    const heightTxt = best.blockHeight > 0 ? ` · Blok #${best.blockHeight.toLocaleString()}` : '';
    const statusLabel = `Online · ${best.latencyMs}ms${heightTxt}`;
    let trackedRewardMicro = 0;

    if (wallet) {
      try {
        const harvests = await NemNisClient.getHarvests(best.url, wallet.address);
        trackedRewardMicro = harvests.reduce((sum, h) => sum + Math.max(0, Number(h.totalFee || 0)), 0);
      } catch {
        // leave reward as 0 if harvest history cannot be loaded right now
      }
    }

    setState((prev) => {
      const nextPrefs = {
        ...prev.preferences,
        autoFollowSupernode: true,
        autoNodeEnabled: true,
        activeNodeUrl: best.url,
      };
      const w = prev.wallets.find((x) => x.isActive) || prev.wallets[0];
      if (!w) {
        return { ...prev, preferences: nextPrefs };
      }
      const existingAuto = prev.payoutRules.find((r) => r.isAutoFollowed);
      let nextRules = prev.payoutRules;
      if (existingAuto) {
        nextRules = prev.payoutRules.map((r) =>
          r.id === existingAuto.id
            ? {
                ...r,
                nodeUrl: best.url,
                nodeName: labelName,
                payoutAddress: w.address,
                autoSyncEnabled: true,
                lastPingCode: 200,
                lastPingLatencyMs: best.latencyMs,
                lastCheckedMs: now,
                statusLabel,
                trackedRewardMicro: trackedRewardMicro || r.trackedRewardMicro,
              }
            : r,
        );
      } else {
        const nextId = (prev.payoutRules.reduce((m, r) => Math.max(m, r.id), 0) || 0) + 1;
        nextRules = [
          {
            id: nextId,
            nodeUrl: best.url,
            nodeName: labelName,
            payoutAddress: w.address,
            minThresholdMicro: 10_000_000,
            syncIntervalMinutes: 15,
            payoutEndpointUrl: '',
            autoSyncEnabled: true,
            lastPingCode: 200,
            lastPingLatencyMs: best.latencyMs,
            lastCheckedMs: now,
            statusLabel,
            trackedRewardMicro,
            isAutoFollowed: true,
          },
          ...prev.payoutRules,
        ];
      }
      return { ...prev, preferences: nextPrefs, payoutRules: nextRules };
    });

    const msg = `Auto ikut supernode: ${best.name} (${best.latencyMs}ms)`;
    if (!silent) emitToast(msg);
    return { ok: true, message: msg };
  }, [emitToast, scanNodesAndSync]);

  const toggleAutoFollowSupernode = useCallback((enabled: boolean) => {
    updatePrefs({ autoFollowSupernode: enabled, ...(enabled ? { autoNodeEnabled: true } : {}) });
    if (enabled) {
      emitToast('Auto Ikut Supernode diaktifkan — mencari node terbaik…');
      void autoJoinBestSupernode(false);
    } else {
      emitToast('Auto Ikut Supernode dijeda');
    }
  }, [autoJoinBestSupernode, emitToast, updatePrefs]);

  const selectNode = useCallback((url: string) => {
    updatePrefs({ activeNodeUrl: url, autoNodeEnabled: false });
    emitToast('Node aktif diubah secara manual');
  }, [emitToast, updatePrefs]);

  const addCustomNode = useCallback(async (name: string, rawUrl: string, network: NemNetworkId) => {
    try {
      const validUrl = NemAddressValidator.validateNodeUrl(rawUrl);
      const node: NodeEntity = {
        url: validUrl,
        name: name.trim() || new URL(validUrl).hostname,
        region: 'Custom Node',
        network,
        isCustom: true,
        isDefault: false,
        isTls: NemAddressValidator.isSecureHttps(validUrl),
        online: false,
        latencyMs: 0,
        blockHeight: 0,
        nodeVersion: 'NIS1',
        lastCheckedMs: 0,
        statusMessage: 'Belum dipindai',
      };
      setState((prev) => ({
        ...prev,
        nodes: [...prev.nodes.filter((n) => n.url !== validUrl), node],
      }));
      const probe = await NemNisClient.probeNode(validUrl);
      setState((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.url === validUrl ? { ...n, ...probe } : n)),
      }));
      return { ok: true, message: probe.online ? `Node ditambahkan & aktif (${probe.latencyMs}ms)` : 'Node ditambahkan (belum online)' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'URL node tidak valid' };
    }
  }, []);

  const deleteCustomNode = useCallback((url: string) => {
    setState((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => !(n.url === url && n.isCustom)),
    }));
    emitToast('Node kustom dihapus');
  }, [emitToast]);

  const addWalletWithSecurity = useCallback(
    async (params: {
      label: string;
      address: string;
      privateKeyHex: string | null;
      pqProtected?: boolean;
      hasMnemonicBackup?: boolean;
      pqFingerprint?: string;
      derivationIndex?: number;
    }) => {
      try {
        const cleanAddr = NemAddressValidator.normalizeAddress(params.address);
        const network = NemAddressValidator.detectNetwork(cleanAddr);
        if (!network) return { ok: false, message: 'Alamat NEM tidak valid (40 karakter Base32 diawali N/T).' };
        let encKey: string | null = null;
        let pubKey: string | null = null;
        if (params.privateKeyHex) {
          const derived = NemCryptoEngine.deriveFromPrivateKeyHex(params.privateKeyHex, network);
          if (derived.address !== cleanAddr) {
            return { ok: false, message: 'Private key tidak cocok dengan alamat NEM.' };
          }
          pubKey = derived.publicKeyHex;
          encKey = await KeystoreVault.encrypt(NemCryptoEngine.normalizePrivateKeyHex(params.privateKeyHex));
        }

        const wallet: WalletAccountEntity = {
          address: cleanAddr,
          label: params.label.trim() || `Wallet ${cleanAddr.slice(0, 6)}`,
          network,
          hasEncryptedKey: Boolean(encKey),
          encryptedPrivateKey: encKey,
          publicKey: pubKey,
          balanceMicro: 0,
          vestedBalanceMicro: 0,
          importance: 0,
          harvestedBlocks: 0,
          remoteHarvestStatus: 'INACTIVE',
          lastSyncedMs: 0,
          isActive: true,
          pqProtected: Boolean(params.pqProtected),
          hasMnemonicBackup: Boolean(params.hasMnemonicBackup),
          pqFingerprint: params.pqFingerprint || '',
          derivationIndex: params.derivationIndex || 0,
        };

        setState((prev) => ({
          ...prev,
          wallets: [...prev.wallets.filter((w) => w.address !== cleanAddr).map((w) => ({ ...w, isActive: false })), wallet],
          preferences: { ...prev.preferences, selectedNetwork: network },
        }));

        const node = activeNode || stateRef.current.nodes.find((n) => n.network === network);
        if (node) void syncWalletFromNode(node.url, wallet);
        return { ok: true, message: `Wallet "${wallet.label}" berhasil ditambahkan.` };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Gagal menambahkan wallet' };
      }
    },
    [activeNode, syncWalletFromNode],
  );

  const switchWallet = useCallback(
    (address: string) => {
      const target = stateRef.current.wallets.find((w) => w.address === address);
      if (!target) return;
      setState((prev) => ({
        ...prev,
        wallets: prev.wallets.map((w) => ({ ...w, isActive: w.address === address })),
        preferences: { ...prev.preferences, selectedNetwork: target.network },
      }));
      const node = stateRef.current.nodes.find((n) => n.url === stateRef.current.preferences.activeNodeUrl && n.online) ||
        stateRef.current.nodes.find((n) => n.network === target.network);
      if (node) void syncWalletFromNode(node.url, target);
    },
    [syncWalletFromNode],
  );

  const renameWallet = useCallback((address: string, newLabel: string) => {
    const clean = newLabel.trim();
    if (!clean) return { ok: false, message: 'Nama wallet tidak boleh kosong.' };
    setState((prev) => ({
      ...prev,
      wallets: prev.wallets.map((w) => (w.address === address ? { ...w, label: clean } : w)),
    }));
    emitToast('Nama wallet diperbarui');
    return { ok: true, message: 'Nama wallet diperbarui' };
  }, [emitToast]);

  const deleteWallet = useCallback((address: string) => {
    setState((prev) => {
      const remaining = prev.wallets.filter((w) => w.address !== address);
      if (remaining.length > 0 && !remaining.some((w) => w.isActive)) {
        remaining[0] = { ...remaining[0], isActive: true };
      }
      return {
        ...prev,
        wallets: remaining,
        transactions: prev.transactions.filter((t) => t.walletAddress !== address),
        harvests: prev.harvests.filter((h) => h.walletAddress !== address),
      };
    });
    emitToast('Wallet dihapus dari perangkat');
  }, [emitToast]);

  const convertWalletToWatchOnly = useCallback((address: string) => {
    setState((prev) => ({
      ...prev,
      wallets: prev.wallets.map((w) =>
        w.address === address ? { ...w, hasEncryptedKey: false, encryptedPrivateKey: null } : w,
      ),
    }));
    emitToast('Wallet diubah menjadi Watch-Only (kunci privat dihapus)');
  }, [emitToast]);

  const fetchNetworkTimeSeconds = useCallback(async (preferredNodeUrl?: string): Promise<number> => {
    const current = stateRef.current;
    const targetNet = current.preferences.selectedNetwork;
    const candidateUrls: string[] = [];
    const pushUnique = (u?: string) => {
      if (u && !candidateUrls.includes(u)) candidateUrls.push(u);
    };
    pushUnique(preferredNodeUrl);
    pushUnique(activeNode?.url);
    for (const n of current.nodes
      .filter((x) => x.network === targetNet && x.online)
      .sort((a, b) => (a.latencyMs || 99999) - (b.latencyMs || 99999))) {
      pushUnique(n.url);
      if (candidateUrls.length >= 4) break;
    }

    const samples: number[] = [];
    for (const url of candidateUrls) {
      try {
        const ts = await NemNisClient.getNetworkTimeSeconds(url, 4);
        if (Number.isFinite(ts) && ts > 0) {
          samples.push(ts);
          // Prefer exact target node timestamp when available; otherwise gather up to 2 nodes
          if (preferredNodeUrl && url === preferredNodeUrl) return ts;
          if (samples.length >= 2) break;
        }
      } catch {
        // try next online node
      }
    }
    if (samples.length > 0) {
      return Math.min(...samples);
    }
    return Math.max(1, Math.floor(Date.now() / 1000) - 1427587585 - 5);
  }, [activeNode]);

  const sendXemTransfer = useCallback(
    async (params: { recipient: string; amountXemStr: string; message: string }) => {
      if (!activeWallet || !activeWallet.encryptedPrivateKey) {
        return { ok: false, message: 'Wallet aktif tidak memiliki kunci privat (watch-only).' };
      }
      const targetNet = activeWallet.network;
      const node =
        activeNode && activeNode.online
          ? activeNode
          : stateRef.current.nodes
              .filter((n) => n.network === targetNet && n.online)
              .sort((a, b) => (a.latencyMs || 99999) - (b.latencyMs || 99999))[0] || activeNode;
      if (!node) {
        return { ok: false, message: formatCalmSendError('Tidak ada node NIS1 aktif.') };
      }

      const recipientNorm = NemAddressValidator.normalizeAddress(params.recipient);
      const recipientNet = NemAddressValidator.detectNetwork(recipientNorm);
      if (!recipientNet || recipientNet !== activeWallet.network) {
        return {
          ok: false,
          message: `Tenang, saldo XEM Anda aman. Alamat penerima tidak valid untuk jaringan ${activeWallet.network}.`,
        };
      }

      const micro = NemAddressValidator.parseXemToMicro(params.amountXemStr);
      if (!micro) {
        return { ok: false, message: 'Tenang, saldo XEM Anda aman. Jumlah XEM belum valid.' };
      }

      const tempHash = `sending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const fallbackNemTs = Math.floor(Date.now() / 1000) - 1427587585 - 5;
      const feeEstMicro = NemAddressValidator.calculateNis1FeeMicro(micro, params.message);
      const direction: 'OUT' | 'SELF' = recipientNorm === activeWallet.address ? 'SELF' : 'OUT';
      const nowMs = Date.now();

      const pendingEntry: TransactionEntity = {
        txHash: tempHash,
        walletAddress: activeWallet.address,
        direction,
        counterparty: recipientNorm,
        amountMicro: micro,
        feeMicro: feeEstMicro,
        message: params.message,
        blockHeight: 0,
        nemTimestamp: fallbackNemTs,
        senderAddress: activeWallet.address,
        recipientAddress: recipientNorm,
        signerPublicKey: activeWallet.publicKey || '',
        txType: 257,
        deadline: fallbackNemTs + 3600,
        status: 'SENDING',
        statusNote: 'Menyinkronkan waktu node & menyiapkan transaksi…',
        createdAtMs: nowMs,
      };

      // Immediately record send activity in on-chain activity log
      setState((prev) => ({
        ...prev,
        transactions: [pendingEntry, ...prev.transactions],
      }));

      setIsBroadcasting(true);
      try {
        const privHex = await KeystoreVault.decrypt(activeWallet.encryptedPrivateKey);
        const feeMicro = NemAddressValidator.calculateNis1FeeMicro(micro, params.message);

        const alternateOnlineNodes = stateRef.current.nodes
          .filter((n) => n.network === targetNet && n.online && n.url !== node.url)
          .sort((a, b) => (a.latencyMs || 99999) - (b.latencyMs || 99999));

        const attemptBroadcast = async (targetNodeUrl: string, extraOffsetSec: number) => {
          let nemTs: number;
          try {
            nemTs = await NemNisClient.getNetworkTimeSeconds(targetNodeUrl, 4 + extraOffsetSec);
          } catch {
            nemTs = await fetchNetworkTimeSeconds(targetNodeUrl);
          }
          const signed = NemCryptoEngine.buildAndSignTransfer({
            privateKeyHex: privHex,
            network: activeWallet.network,
            recipientAddress: recipientNorm,
            amountMicro: micro,
            plainMessage: params.message,
            feeMicro,
            nemTimestamp: nemTs,
          });
          const res = await NemNisClient.announceTransaction(targetNodeUrl, signed.dataHex, signed.signatureHex);
          return { nemTs, signed, res, usedNodeUrl: targetNodeUrl };
        };

        let attempt = await attemptBroadcast(node.url, 0);

        // Auto-recover silently once if the node clock drifted (timestamp future/past/deadline error)
        if (attempt.res.code !== 1 && isTimestampRejection(attempt.res.message)) {
          setState((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) =>
              t.txHash === tempHash ? { ...t, statusNote: 'Menyesuaikan ulang waktu node & mencoba kembali…' } : t,
            ),
          }));
          const retryNodeUrl = alternateOnlineNodes[0]?.url || node.url;
          const retryOffset = attempt.res.message?.toUpperCase().includes('TOO_FAR_IN_PAST') ? 0 : 12;
          attempt = await attemptBroadcast(retryNodeUrl, retryOffset);
        }

        const { nemTs, signed, res, usedNodeUrl } = attempt;
        if (res.code !== 1) {
          const errMsg = formatCalmSendError(res.message, res.code ?? 0);
          setState((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) =>
              t.txHash === tempHash
                ? {
                    ...t,
                    feeMicro,
                    nemTimestamp: nemTs,
                    deadline: signed.deadline,
                    signerPublicKey: signed.publicKeyHex,
                    status: 'FAILED',
                    statusNote: errMsg,
                  }
                : t,
            ),
          }));
          return { ok: false, message: errMsg };
        }
        const txHash = res.transactionHash?.data || tempHash;
        if (txHash) {
          let seen = seenTxHashesRef.current.get(activeWallet.address);
          if (!seen) {
            seen = new Set<string>();
            seenTxHashesRef.current.set(activeWallet.address, seen);
          }
          seen.add(txHash);
        }
        // Promote immediately to PENDING with real TXID
        setState((prev) => ({
          ...prev,
          transactions: prev.transactions.map((t) =>
            t.txHash === tempHash
              ? {
                  ...t,
                  txHash,
                  feeMicro,
                  nemTimestamp: nemTs,
                  deadline: signed.deadline,
                  signerPublicKey: signed.publicKeyHex,
                  status: 'PENDING',
                  statusNote: 'Terkirim · Menunggu konfirmasi blok',
                  createdAtMs: Date.now(),
                }
              : t,
          ),
        }));
        const prefs = stateRef.current.preferences;
        if (prefs.txNotificationsEnabled && prefs.txNotificationSoundEnabled) {
          TxSoundNotifier.playCoinOut();
        }
        emitToast(`Terkirim: -${params.amountXemStr} XEM tercatat di Aktivitas On-Chain`);
        void syncWalletFromNode(usedNodeUrl, activeWallet);
        return { ok: true, message: 'Transaksi berhasil disiarkan & tercatat di Aktivitas On-Chain!', txHash };
      } catch (err) {
        const rawErr = err instanceof Error ? err.message : 'Gagal mengirim transaksi.';
        const errMsg = formatCalmSendError(rawErr);
        setState((prev) => ({
          ...prev,
          transactions: prev.transactions.map((t) =>
            t.txHash === tempHash
              ? { ...t, status: 'FAILED', statusNote: errMsg }
              : t,
          ),
        }));
        return { ok: false, message: errMsg };
      } finally {
        setIsBroadcasting(false);
      }
    },
    [activeNode, activeWallet, emitToast, fetchNetworkTimeSeconds, syncWalletFromNode],
  );

  const signTransferOffline = useCallback(
    async (params: { recipient: string; amountXemStr: string; message: string; nemTimestamp?: number }) => {
      if (!activeWallet || !activeWallet.encryptedPrivateKey) {
        return { ok: false, message: 'Wallet aktif watch-only — tidak dapat menandatangani.' };
      }
      const micro = NemAddressValidator.parseXemToMicro(params.amountXemStr);
      if (!micro) return { ok: false, message: 'Jumlah XEM tidak valid.' };
      try {
        const privHex = await KeystoreVault.decrypt(activeWallet.encryptedPrivateKey);
        const ts = params.nemTimestamp && params.nemTimestamp > 0 ? params.nemTimestamp : Math.floor(Date.now() / 1000) - 1427587585;
        const feeMicro = NemAddressValidator.calculateNis1FeeMicro(micro, params.message);
        const signed = NemCryptoEngine.buildAndSignTransfer({
          privateKeyHex: privHex,
          network: activeWallet.network,
          recipientAddress: params.recipient,
          amountMicro: micro,
          plainMessage: params.message,
          feeMicro,
          nemTimestamp: ts,
        });
        return { ok: true, message: 'Transaksi ditandatangani secara offline!', signed };
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : 'Gagal tanda tangan offline.' };
      }
    },
    [activeWallet],
  );

  const broadcastSignedTransaction = useCallback(
    async (dataHex: string, signatureHex: string) => {
      const targetNet = activeWallet?.network || stateRef.current.preferences.selectedNetwork;
      const node =
        activeNode && activeNode.online
          ? activeNode
          : stateRef.current.nodes
              .filter((n) => n.network === targetNet && n.online)
              .sort((a, b) => (a.latencyMs || 99999) - (b.latencyMs || 99999))[0] || activeNode;
      if (!node) return { ok: false, message: 'Pilih node aktif terlebih dahulu.' };
      setIsBroadcasting(true);
      let tempHash: string | null = null;
      try {
        const summary = NemCryptoEngine.verifySignedTransfer(dataHex, signatureHex);
        if (!summary.signatureValid) {
          return { ok: false, message: 'Tanda tangan transaksi tidak valid! Broadcast dibatalkan.' };
        }
        let senderAddr = '';
        try {
          senderAddr = NemCryptoEngine.deriveAddressFromPublicKeyHex(summary.signerPublicKeyHex, summary.network);
        } catch {
          senderAddr = activeWallet?.address || '';
        }
        const recipNorm = NemAddressValidator.normalizeAddress(summary.recipientAddress);
        const walletOwner = activeWallet?.address || senderAddr;
        if (walletOwner) {
          tempHash = `sending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const pendingEntry: TransactionEntity = {
            txHash: tempHash,
            walletAddress: walletOwner,
            direction: recipNorm === senderAddr ? 'SELF' : 'OUT',
            counterparty: recipNorm,
            amountMicro: summary.amountMicro,
            feeMicro: summary.feeMicro,
            message: summary.plainMessage,
            blockHeight: 0,
            nemTimestamp: summary.nemTimestamp,
            senderAddress: senderAddr,
            recipientAddress: recipNorm,
            signerPublicKey: summary.signerPublicKeyHex,
            txType: 257,
            deadline: summary.deadline,
            status: 'SENDING',
            statusNote: 'Menyiarkan transaksi offline ke node NIS1…',
            createdAtMs: Date.now(),
          };
          setState((prev) => ({
            ...prev,
            transactions: [pendingEntry, ...prev.transactions],
          }));
        }

        const res = await NemNisClient.announceTransaction(node.url, dataHex, signatureHex);
        if (res.code !== 1) {
          const errMsg = formatCalmSendError(res.message, res.code ?? 0);
          if (tempHash) {
            const targetHash = tempHash;
            setState((prev) => ({
              ...prev,
              transactions: prev.transactions.map((t) =>
                t.txHash === targetHash ? { ...t, status: 'FAILED', statusNote: errMsg } : t,
              ),
            }));
          }
          return { ok: false, message: errMsg };
        }
        const txHash = res.transactionHash?.data || tempHash || '';
        if (txHash && walletOwner) {
          let seen = seenTxHashesRef.current.get(walletOwner);
          if (!seen) {
            seen = new Set<string>();
            seenTxHashesRef.current.set(walletOwner, seen);
          }
          seen.add(txHash);
        }
        if (tempHash) {
          const targetHash = tempHash;
          setState((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) =>
              t.txHash === targetHash
                ? {
                    ...t,
                    txHash,
                    status: 'PENDING',
                    statusNote: 'Terkirim · Menunggu konfirmasi blok',
                    createdAtMs: Date.now(),
                  }
                : t,
            ),
          }));
        }
        const prefs = stateRef.current.preferences;
        if (prefs.txNotificationsEnabled && prefs.txNotificationSoundEnabled) {
          TxSoundNotifier.playCoinOut();
        }
        emitToast('Signed TX berhasil disiarkan & tercatat di Aktivitas On-Chain!');
        if (activeWallet) void syncWalletFromNode(node.url, activeWallet);
        return { ok: true, message: 'Berhasil disiarkan & tercatat di Aktivitas On-Chain!', txHash };
      } catch (err) {
        const errMsg = formatCalmSendError(err instanceof Error ? err.message : 'Gagal broadcast.');
        if (tempHash) {
          const targetHash = tempHash;
          setState((prev) => ({
            ...prev,
            transactions: prev.transactions.map((t) =>
              t.txHash === targetHash ? { ...t, status: 'FAILED', statusNote: errMsg } : t,
            ),
          }));
        }
        return { ok: false, message: errMsg };
      } finally {
        setIsBroadcasting(false);
      }
    },
    [activeNode, activeWallet, emitToast, syncWalletFromNode],
  );

  const saveContact = useCallback((id: number, name: string, rawAddr: string, note: string, memo?: string) => {
    const cleanName = name.trim().slice(0, 60);
    const cleanNote = note.trim().slice(0, 160);
    const cleanMemo = memo !== undefined ? NemAddressValidator.sanitizeContactMemo(memo) : undefined;
    const cleanAddr = NemAddressValidator.normalizeAddress(rawAddr);
    const net = NemAddressValidator.detectNetwork(cleanAddr);
    if (!cleanName) return { ok: false, message: 'Nama kontak wajib diisi.' };
    if (!net) return { ok: false, message: 'Alamat NEM tidak valid (40 karakter Base32).' };
    let updatedExisting = id > 0;
    setState((prev) => {
      if (id > 0) {
        return {
          ...prev,
          contacts: prev.contacts.map((c) =>
            c.id === id
              ? {
                  ...c,
                  name: cleanName,
                  address: cleanAddr,
                  network: net,
                  note: cleanNote,
                  memo: cleanMemo !== undefined ? cleanMemo : (c.memo || ''),
                }
              : c,
          ),
        };
      }
      const existing = prev.contacts.find((c) => NemAddressValidator.normalizeAddress(c.address) === cleanAddr);
      if (existing) {
        updatedExisting = true;
        return {
          ...prev,
          contacts: prev.contacts.map((c) =>
            c.id === existing.id
              ? {
                  ...c,
                  name: cleanName,
                  network: net,
                  note: cleanNote || c.note,
                  memo: cleanMemo !== undefined && cleanMemo !== '' ? cleanMemo : (c.memo || ''),
                }
              : c,
          ),
        };
      }
      const nextId = (prev.contacts.reduce((m, c) => Math.max(m, c.id), 0) || 0) + 1;
      return {
        ...prev,
        contacts: [
          ...prev.contacts,
          {
            id: nextId,
            name: cleanName,
            address: cleanAddr,
            network: net,
            note: cleanNote,
            memo: cleanMemo || '',
            createdAtMs: Date.now(),
          },
        ],
      };
    });
    emitToast(updatedExisting ? `Kontak "${cleanName}" diperbarui` : `Kontak "${cleanName}"${cleanMemo ? ' + memo' : ''} disimpan`);
    return { ok: true, message: updatedExisting ? 'Kontak diperbarui' : 'Kontak tersimpan' };
  }, [emitToast]);

  const deleteContact = useCallback((id: number) => {
    setState((prev) => ({ ...prev, contacts: prev.contacts.filter((c) => c.id !== id) }));
    emitToast('Kontak dihapus');
  }, [emitToast]);

  const addPayoutRule = useCallback(
    (nodeUrl: string, nodeName: string, payoutAddress: string, minXem: number, endpointUrl: string) => {
      const cleanAddr = NemAddressValidator.normalizeAddress(payoutAddress);
      if (!NemAddressValidator.detectNetwork(cleanAddr)) {
        const msg = 'Alamat payout NEM tidak valid (40 karakter Base32).';
        emitToast(msg);
        return { ok: false, message: msg };
      }

      let safeNodeUrl = '';
      try {
        safeNodeUrl = NemAddressValidator.validateNodeUrl(nodeUrl);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'URL supernode NIS1 tidak valid.';
        emitToast(msg);
        return { ok: false, message: msg };
      }

      let safeEndpointUrl = '';
      if (endpointUrl.trim()) {
        try {
          safeEndpointUrl = NemAddressValidator.validateNodeUrl(endpointUrl.trim());
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'URL endpoint payout tidak valid.';
          emitToast(msg);
          return { ok: false, message: msg };
        }
      }

      const nextId = (stateRef.current.payoutRules.reduce((m, r) => Math.max(m, r.id), 0) || 0) + 1;
      const rule: PayoutRuleEntity = {
        id: nextId,
        nodeUrl: safeNodeUrl,
        nodeName: nodeName.trim() || new URL(safeNodeUrl).hostname,
        payoutAddress: cleanAddr,
        minThresholdMicro: Math.max(100_000, Math.round((Number.isFinite(minXem) ? minXem : 1) * 1_000_000)),
        syncIntervalMinutes: 15,
        payoutEndpointUrl: safeEndpointUrl,
        autoSyncEnabled: true,
        lastPingCode: 0,
        lastPingLatencyMs: 0,
        lastCheckedMs: 0,
        statusLabel: 'Memeriksa…',
        trackedRewardMicro: 0,
      };
      setState((prev) => ({ ...prev, payoutRules: [...prev.payoutRules, rule] }));
      emitToast('Aturan monitor supernode & payout ditambahkan');
      return { ok: true, message: 'Aturan berhasil ditambahkan', id: nextId };
    },
    [emitToast],
  );

  const togglePayoutAutoSync = useCallback((id: number, enabled: boolean) => {
    setState((prev) => ({
      ...prev,
      payoutRules: prev.payoutRules.map((r) => (r.id === id ? { ...r, autoSyncEnabled: enabled } : r)),
    }));
  }, []);

  const deletePayoutRule = useCallback((id: number) => {
    setState((prev) => ({ ...prev, payoutRules: prev.payoutRules.filter((r) => r.id !== id) }));
    emitToast('Aturan payout dihapus');
  }, [emitToast]);

  const syncPayoutRulesNow = useCallback(
    async (targetRuleId?: number, silent = false) => {
      const current = stateRef.current;
      const rules =
        typeof targetRuleId === 'number'
          ? current.payoutRules.filter((r) => r.id === targetRuleId)
          : current.payoutRules;
      if (!rules.length) {
        if (!silent) emitToast('Belum ada aturan supernode/payout untuk disinkronkan.');
        return;
      }

      const fallbackNode =
        current.nodes.find((n) => n.url === current.preferences.activeNodeUrl && n.online)?.url ||
        current.nodes.find((n) => n.network === current.preferences.selectedNetwork && n.online)?.url ||
        '';

      const results = await Promise.all(
        rules.map(async (r): Promise<PayoutRuleEntity> => {
          const checkedAt = Date.now();
          let pingCode = 0;
          let latencyMs = 0;
          let statusLabel = 'Offline / Tidak terjangkau';
          let trackedRewardMicro = r.trackedRewardMicro;

          try {
            if (r.payoutEndpointUrl) {
              const ping = await NemNisClient.pingPayoutEndpoint(r.payoutEndpointUrl);
              pingCode = ping.code;
              latencyMs = ping.latencyMs;
              statusLabel =
                ping.code >= 200 && ping.code < 400
                  ? `Online (${ping.latencyMs}ms · HTTP ${ping.code})`
                  : `HTTP ${ping.code} (${ping.latencyMs}ms)`;
            } else {
              const probe = await NemNisClient.probeNode(r.nodeUrl);
              latencyMs = probe.latencyMs;
              if (probe.online) {
                pingCode = 200;
                const heightTxt = probe.blockHeight > 0 ? ` · Blok #${probe.blockHeight.toLocaleString()}` : '';
                statusLabel = `Online · ${probe.latencyMs}ms${heightTxt}`;
              } else {
                pingCode = 0;
                statusLabel = probe.statusMessage ? `Offline (${probe.statusMessage})` : 'Offline';
              }
            }
          } catch (err) {
            pingCode = 0;
            statusLabel = err instanceof Error ? err.message.slice(0, 48) : 'Tidak terjangkau';
          }

          // Fetch real harvested block fees for payout address (supernode node first, fallback active node)
          const harvestNode = pingCode >= 200 && pingCode < 400 && !r.payoutEndpointUrl ? r.nodeUrl : fallbackNode || r.nodeUrl;
          if (harvestNode && NemAddressValidator.detectNetwork(r.payoutAddress)) {
            try {
              const harvests = await NemNisClient.getHarvests(harvestNode, r.payoutAddress);
              trackedRewardMicro = harvests.reduce((sum, h) => sum + Math.max(0, Number(h.totalFee || 0)), 0);
            } catch {
              // keep previous trackedRewardMicro when harvest endpoint is temporarily unreachable
            }
          }

          return {
            ...r,
            lastPingCode: pingCode,
            lastPingLatencyMs: latencyMs,
            lastCheckedMs: checkedAt,
            statusLabel,
            trackedRewardMicro,
          };
        }),
      );

      const resultById = new Map(results.map((r) => [r.id, r]));
      setState((prev) => ({
        ...prev,
        payoutRules: prev.payoutRules.map((r) => resultById.get(r.id) || r),
      }));

      if (!silent) {
        const onlineCount = results.filter((r) => r.lastPingCode >= 200 && r.lastPingCode < 400).length;
        emitToast(`Supernode diperiksa: ${onlineCount}/${results.length} online`);
      }
    },
    [emitToast],
  );

  const toggleParallelSync = useCallback((enabled: boolean) => updatePrefs({ highSpeedParallelSync: enabled }), [updatePrefs]);
  const setSyncIntervalSeconds = useCallback((sec: number) => updatePrefs({ syncIntervalSeconds: Math.max(15, Math.min(3600, sec)) }), [updatePrefs]);

  const runDeepSecurityAudit = useCallback(
    async (silent = false) => {
      const runId = ++auditRunIdRef.current;
      setIsAuditing(true);
      setAuditProgress({
        completed: 0,
        total: 12,
        currentLabel: 'Memulai pemindaian keamanan…',
        percent: 5,
      });
      try {
        const current = stateRef.current;
        const report = await WalletSecurityAuditor.runDeepAudit(
          current.preferences,
          current.nodes,
          current.wallets,
          activeNode,
          (progress) => {
            if (auditRunIdRef.current !== runId) return;
            const percent = Math.min(100, Math.max(5, Math.round((progress.completed / Math.max(1, progress.total)) * 100)));
            setAuditReport(progress.partialReport);
            setAuditProgress({
              completed: progress.completed,
              total: progress.total,
              currentLabel: progress.currentLabel,
              percent,
            });
          },
        );
        if (auditRunIdRef.current === runId) {
          setAuditReport(report);
          if (!silent) {
            const elapsedSec = ((report.durationMs ?? 0) / 1000).toFixed(2);
            emitToast(`Audit selesai dalam ${elapsedSec}d — Skor ${report.score}/100`);
          }
        }
        return report;
      } finally {
        if (auditRunIdRef.current === runId) {
          setIsAuditing(false);
          setAuditProgress(null);
        }
      }
    },
    [activeNode, emitToast],
  );

  const preparePostQuantumBackup = useCallback(async (wallet: WalletAccountEntity, backupPassword?: string): Promise<PostQuantumBackupBundle> => {
    if (!wallet.encryptedPrivateKey) throw new Error('Wallet ini tidak memiliki private key (watch-only).');
    const privHex = await KeystoreVault.decrypt(wallet.encryptedPrivateKey);
    const payloadJson = JSON.stringify({
      address: wallet.address,
      label: wallet.label,
      network: wallet.network,
      privateKeyHex: privHex,
      createdAt: new Date().toISOString(),
    });
    if (backupPassword && backupPassword.trim().length > 0) {
      const { fingerprintHex, bundleJson } = await QuantumVaultEngine.sealPortableBackup(payloadJson, backupPassword);
      return {
        walletLabel: wallet.label,
        walletAddress: wallet.address,
        network: wallet.network,
        pqFingerprint: fingerprintHex,
        algorithm: PQ_PORTABLE_BACKUP_TAG,
        sealedEnvelope: bundleJson,
        privateKeyHex: privHex,
      };
    }
    const { fingerprintHex, envelope } = await QuantumVaultEngine.sealWithFreshHybridBundle(payloadJson);
    return {
      walletLabel: wallet.label,
      walletAddress: wallet.address,
      network: wallet.network,
      pqFingerprint: fingerprintHex,
      algorithm: PQ_ALGO_TAG,
      sealedEnvelope: QuantumVaultEngine.serializeEnvelope(envelope),
      privateKeyHex: privHex,
    };
  }, []);

  const confirmPostQuantumBackup = useCallback((address: string, pqFingerprint: string) => {
    setState((prev) => ({
      ...prev,
      wallets: prev.wallets.map((w) =>
        w.address === address
          ? { ...w, pqProtected: true, hasMnemonicBackup: true, pqFingerprint: pqFingerprint || w.pqFingerprint }
          : w,
      ),
    }));
    emitToast('Wallet disegel ML-KEM-1024 + ML-DSA-65 & cadangan terkonfirmasi');
  }, [emitToast]);

  const setThemeMode = useCallback((mode: ThemeMode) => updatePrefs({ themeMode: mode }), [updatePrefs]);
  const setLanguage = useCallback((code: string) => {
    if (code === 'SYSTEM') {
      updatePrefs({ languageCode: WorldCatalog.resolveDeviceLanguageCode(), followDeviceLanguage: true });
    } else {
      updatePrefs({ languageCode: code, followDeviceLanguage: false });
    }
  }, [updatePrefs]);
  const setFiatCurrency = useCallback((code: string) => updatePrefs({ fiatCurrencyCode: code.toUpperCase() }), [updatePrefs]);

  const verifyCurrentLockIfEnabled = useCallback(async (currentSecret?: string): Promise<{ ok: boolean; message?: string }> => {
    const p = stateRef.current.preferences;
    const hasPasswordLock = Boolean(p.lockPasswordHash && p.lockPasswordSalt);
    const hasPatternLock = Boolean(p.lockPatternHash && p.lockPatternSalt);
    const lockActive = p.walletLockEnabled && (hasPasswordLock || hasPatternLock);
    if (!lockActive) return { ok: true };

    const activeIsPattern = p.walletLockType === 'PATTERN' ? hasPatternLock : !hasPasswordLock && hasPatternLock;
    const secret = (currentSecret || '').trim();
    if (!secret) {
      return {
        ok: false,
        message: activeIsPattern
          ? 'Konfirmasi pola lama terlebih dahulu sebelum mengubah atau menonaktifkan kunci.'
          : 'Konfirmasi password lama terlebih dahulu sebelum membuat password baru atau mengubah kunci.',
      };
    }

    const matched = activeIsPattern
      ? await WalletLockManager.verifySecret(secret, p.lockPatternHash, p.lockPatternSalt)
      : await WalletLockManager.verifySecret(currentSecret || '', p.lockPasswordHash, p.lockPasswordSalt);

    if (!matched) {
      return {
        ok: false,
        message: activeIsPattern
          ? 'Pola lama tidak cocok. Perubahan kunci dibatalkan.'
          : 'Password lama salah. Perubahan kunci dibatalkan.',
      };
    }
    return { ok: true };
  }, []);

  const enablePasswordLock = useCallback(async (password: string, currentSecret?: string) => {
    try {
      const checkOld = await verifyCurrentLockIfEnabled(currentSecret);
      if (!checkOld.ok) {
        return { ok: false, message: checkOld.message || 'Konfirmasi kunci lama wajib dilakukan.' };
      }
      WalletLockManager.validatePasswordStrength(password);
      const hashed = await WalletLockManager.hashSecret(password);
      const isChanging = stateRef.current.preferences.walletLockEnabled;
      updatePrefs({
        walletLockEnabled: true,
        walletLockType: 'PASSWORD',
        lockPasswordHash: hashed.hashBase64,
        lockPasswordSalt: hashed.saltBase64,
        lockPatternHash: '',
        lockPatternSalt: '',
        lockBiometricEnabled: false,
        lockBiometricCredId: '',
      });
      return {
        ok: true,
        message: isChanging
          ? 'Password baru berhasil disimpan (PBKDF2-HMAC-SHA256 100k iterasi)'
          : 'Kunci Password aktif (PBKDF2-HMAC-SHA256 100k iterasi)',
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Gagal mengaktifkan password' };
    }
  }, [updatePrefs, verifyCurrentLockIfEnabled]);

  const enablePatternLock = useCallback(async (dots: number[], currentSecret?: string) => {
    try {
      const checkOld = await verifyCurrentLockIfEnabled(currentSecret);
      if (!checkOld.ok) {
        return { ok: false, message: checkOld.message || 'Konfirmasi kunci lama wajib dilakukan.' };
      }
      const encoded = WalletLockManager.validatePattern(dots);
      const hashed = await WalletLockManager.hashSecret(encoded);
      updatePrefs({
        walletLockEnabled: true,
        walletLockType: 'PATTERN',
        lockPasswordHash: '',
        lockPasswordSalt: '',
        lockPatternHash: hashed.hashBase64,
        lockPatternSalt: hashed.saltBase64,
        lockBiometricEnabled: false,
        lockBiometricCredId: '',
      });
      return { ok: true, message: 'Kunci Pola 3×3 aktif!' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : 'Gagal mengaktifkan pola' };
    }
  }, [updatePrefs, verifyCurrentLockIfEnabled]);

  const disableWalletLock = useCallback(async (currentSecret?: string) => {
    const checkOld = await verifyCurrentLockIfEnabled(currentSecret);
    if (!checkOld.ok) {
      return { ok: false, message: checkOld.message || 'Konfirmasi kunci lama wajib dilakukan.' };
    }
    updatePrefs({
      walletLockEnabled: false,
      walletLockType: 'NONE',
      lockPasswordHash: '',
      lockPasswordSalt: '',
      lockPatternHash: '',
      lockPatternSalt: '',
      lockBiometricEnabled: false,
      lockBiometricCredId: '',
    });
    emitToast('Kunci aplikasi dinonaktifkan');
    return { ok: true, message: 'Kunci aplikasi dinonaktifkan' };
  }, [emitToast, updatePrefs, verifyCurrentLockIfEnabled]);

  const checkForAppUpdate = useCallback(
    async (silent = false, forceRefresh = false) => {
      const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const getElapsed = () =>
        Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs));

      const makeSteps = (
        activeIndex: number,
        overrides: Partial<Record<string, Partial<UpdateProcessStep>>> = {},
      ): UpdateProcessStep[] => {
        const base: Array<{ id: string; label: string }> = [
          { id: 'connect', label: 'Menghubungi server rilis resmi (TLS)' },
          { id: 'download', label: 'Mengunduh metadata rilis & paket' },
          { id: 'verify', label: 'Memverifikasi versi, URL & checksum' },
        ];
        return base.map((item, idx) => {
          const status: UpdateProcessStep['status'] =
            idx < activeIndex ? 'done' : idx === activeIndex ? 'active' : 'pending';
          return { ...item, status, ...overrides[item.id] };
        });
      };

      setIsCheckingUpdate(true);
      setUpdateError(null);
      setUpdateProgress({
        phase: 'checking',
        percent: 12,
        elapsedMs: 0,
        bytesReceived: 0,
        totalBytes: 0,
        speedBps: 0,
        currentLabel: 'Menghubungi server rilis resmi…',
        steps: makeSteps(0),
      });

      const tickTimer = window.setInterval(() => {
        setUpdateProgress((prev) => {
          if (!prev || prev.phase !== 'checking') return prev;
          const elapsed = getElapsed();
          const smoothPct = Math.min(88, Math.max(prev.percent, Math.round(12 + Math.min(72, elapsed / 45))));
          return { ...prev, elapsedMs: elapsed, percent: smoothPct };
        });
      }, 100);

      try {
        const res = await checkLatestGithubRelease(APP_VERSION, forceRefresh, (info) => {
          setUpdateProgress((prev) => {
            if (!prev) return prev;
            if (info.stage === 'connect') {
              return {
                ...prev,
                elapsedMs: info.elapsedMs,
                percent: Math.max(prev.percent, 18),
                currentLabel: 'Menghubungi server rilis resmi…',
                steps: makeSteps(0),
              };
            }
            if (info.stage === 'download') {
              return {
                ...prev,
                elapsedMs: info.elapsedMs,
                bytesReceived: info.bytesReceived,
                totalBytes: info.totalBytes,
                speedBps: info.speedBps,
                percent: Math.max(prev.percent, 62),
                currentLabel: `Menerima data rilis (${info.bytesReceived} B)…`,
                steps: makeSteps(1, {
                  connect: { status: 'done', detail: 'TLS terhubung' },
                  download: {
                    status: 'active',
                    detail: `${info.bytesReceived} B diterima`,
                    durationMs: info.elapsedMs,
                  },
                }),
              };
            }
            return {
              ...prev,
              elapsedMs: info.elapsedMs,
              bytesReceived: info.bytesReceived,
              totalBytes: info.totalBytes,
              speedBps: info.speedBps,
              percent: Math.max(prev.percent, 90),
              currentLabel: 'Memverifikasi integritas & perbandingan versi…',
              steps: makeSteps(2, {
                connect: { status: 'done', detail: 'TLS terhubung' },
                download: {
                  status: 'done',
                  detail: `${info.bytesReceived} B`,
                  durationMs: info.elapsedMs,
                },
                verify: { status: 'active', detail: `v${APP_VERSION} vs rilis terbaru` },
              }),
            };
          });
        });

        window.clearInterval(tickTimer);
        const totalElapsed = Math.max(getElapsed(), res.responseTimeMs || 0);
        const totalBytes = res.payloadBytes || 0;
        const speedBps = Math.round((totalBytes * 1000) / Math.max(1, totalElapsed));

        setUpdateInfo(res);
        setUpdateProgress({
          phase: 'done',
          percent: 100,
          elapsedMs: totalElapsed,
          bytesReceived: totalBytes,
          totalBytes,
          speedBps,
          currentLabel: res.hasUpdate
            ? `Update v${res.latestVersion} siap dipasang`
            : `Sudah versi terbaru (v${res.latestVersion})`,
          steps: [
            { id: 'connect', label: 'Menghubungi server rilis resmi (TLS)', status: 'done', detail: res.cached ? 'Cache cepat' : 'Langsung' },
            { id: 'download', label: 'Mengunduh metadata rilis & paket', status: 'done', detail: `${totalBytes} B`, durationMs: totalElapsed },
            {
              id: 'verify',
              label: 'Memverifikasi versi, URL & checksum',
              status: 'done',
              detail: res.hasUpdate ? `Baru: v${res.latestVersion}` : `Terbaru: v${res.latestVersion}`,
            },
          ],
        });
        if (!silent) {
          emitToast(
            res.hasUpdate
              ? `Update tersedia: v${res.latestVersion}`
              : `Aplikasi sudah rilis terbaru (v${APP_VERSION})`,
          );
        }
      } catch (err) {
        window.clearInterval(tickTimer);
        const msg = err instanceof Error ? err.message : 'Gagal memeriksa update';
        const totalElapsed = getElapsed();
        setUpdateError(msg);
        setUpdateProgress({
          phase: 'error',
          percent: 100,
          elapsedMs: totalElapsed,
          bytesReceived: 0,
          totalBytes: 0,
          speedBps: 0,
          currentLabel: msg,
          steps: [
            { id: 'connect', label: 'Menghubungi server rilis resmi (TLS)', status: 'error', detail: 'Gagal', durationMs: totalElapsed },
            { id: 'download', label: 'Mengunduh metadata rilis & paket', status: 'pending' },
            { id: 'verify', label: 'Memverifikasi versi, URL & checksum', status: 'pending' },
          ],
        });
        if (!silent) emitToast(msg);
      } finally {
        window.clearInterval(tickTimer);
        setIsCheckingUpdate(false);
      }
    },
    [emitToast],
  );

  const wipeAllLocalData = useCallback(async () => {
    writeSeqRef.current++;
    skipNextPersistRef.current = true;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    await KeystoreVault.resetKeystore();
    await KeystoreVault.init();
    integrityBlockedRef.current = false;
    seenTxHashesRef.current.clear();
    setState(buildDefaultState());
    setStorageIntegrityWarning(null);
    setStorageEncrypted(true);
    setAuditReport(null);
    emitToast('Seluruh data penyimpanan lokal & kunci enkripsi telah dihapus bersih.');
  }, [emitToast]);

  // Initial boot sync (wait until encrypted local storage has been hydrated)
  const bootedRef = useRef(false);
  useEffect(() => {
    if (!isHydrated || bootedRef.current) return;
    bootedRef.current = true;
    void refreshMarketPrices(true);
    void scanNodesAndSync(true);
    void runDeepSecurityAudit(true);
    if (stateRef.current.preferences.autoCheckUpdatesEnabled) {
      void checkForAppUpdate(true);
    }
  }, [isHydrated, checkForAppUpdate, refreshMarketPrices, runDeepSecurityAudit, scanNodesAndSync]);

  // Periodic background auto-update check (every 30 minutes when enabled)
  useEffect(() => {
    if (!isHydrated || !state.preferences.autoCheckUpdatesEnabled) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && stateRef.current.preferences.autoCheckUpdatesEnabled) {
        void checkForAppUpdate(true);
      }
    }, 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [isHydrated, state.preferences.autoCheckUpdatesEnabled, checkForAppUpdate]);

  // Always-online keep-alive heartbeat (20s): updates active node latency/block height and auto-fails over immediately on drop
  useEffect(() => {
    if (!isHydrated) return;

    const runKeepAlive = async () => {
      if (document.hidden || heartbeatInFlightRef.current || scanInFlightRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const current = stateRef.current;
      const targetNet = current.preferences.selectedNetwork;
      const active =
        current.nodes.find((n) => n.url === current.preferences.activeNodeUrl && n.network === targetNet) ||
        current.nodes.find((n) => n.network === targetNet && n.online);

      if (!active || !active.online) {
        // No healthy active node — immediately scan and reconnect to best online node
        scanInFlightRef.current = true;
        try {
          await scanNodesAndSync(true);
        } finally {
          scanInFlightRef.current = false;
        }
        return;
      }

      heartbeatInFlightRef.current = true;
      try {
        const probe = await NemNisClient.probeNode(active.url);
        const now = Date.now();
        if (probe.online) {
          setState((prev) => ({
            ...prev,
            nodes: prev.nodes.map((n) =>
              n.url === active.url
                ? {
                    ...n,
                    online: true,
                    latencyMs: probe.latencyMs,
                    blockHeight: probe.blockHeight || n.blockHeight,
                    nodeVersion: probe.nodeVersion || n.nodeVersion,
                    lastCheckedMs: now,
                    statusMessage: 'Aktif',
                    isTls: probe.isTls,
                  }
                : n,
            ),
          }));
        } else {
          // Active node dropped — mark offline and auto-failover immediately
          setState((prev) => ({
            ...prev,
            nodes: prev.nodes.map((n) =>
              n.url === active.url
                ? { ...n, online: false, lastCheckedMs: now, statusMessage: probe.statusMessage || 'Offline' }
                : n,
            ),
          }));
          if (!scanInFlightRef.current) {
            scanInFlightRef.current = true;
            try {
              await scanNodesAndSync(true);
            } finally {
              scanInFlightRef.current = false;
            }
          }
        }
      } catch {
        if (!scanInFlightRef.current) {
          scanInFlightRef.current = true;
          try {
            await scanNodesAndSync(true);
          } finally {
            scanInFlightRef.current = false;
          }
        }
      } finally {
        heartbeatInFlightRef.current = false;
      }
    };

    const onBrowserOnline = () => {
      void refreshMarketPrices(true);
      void runKeepAlive();
    };
    const onVisible = () => {
      if (document.hidden) return;
      const current = stateRef.current;
      const active = current.nodes.find((n) => n.url === current.preferences.activeNodeUrl);
      const stale = !active || !active.online || Date.now() - (active.lastCheckedMs || 0) > 15_000;
      if (stale) {
        void runKeepAlive();
      }
    };

    const timer = window.setInterval(() => {
      void runKeepAlive();
    }, 15_000);
    window.addEventListener('online', onBrowserOnline);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onBrowserOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isHydrated, refreshMarketPrices, scanNodesAndSync]);

  // Periodic background wallet & supernode payout auto-sync (auto-reconnects if offline)
  useEffect(() => {
    if (!isHydrated) return;
    const intervalSec = Math.max(30, Math.min(3600, state.preferences.syncIntervalSeconds || 60));
    const timer = window.setInterval(() => {
      const current = stateRef.current;
      const wallet = current.wallets.find((w) => w.isActive) || current.wallets[0];
      const node =
        current.nodes.find((n) => n.url === current.preferences.activeNodeUrl && n.online) ||
        current.nodes.find((n) => n.network === current.preferences.selectedNetwork && n.online);
      if (wallet && node) {
        void syncWalletFromNode(node.url, wallet);
      } else if (!scanInFlightRef.current && (typeof navigator === 'undefined' || navigator.onLine)) {
        scanInFlightRef.current = true;
        void scanNodesAndSync(true).finally(() => {
          scanInFlightRef.current = false;
        });
      }
      const now = Date.now();
      for (const rule of current.payoutRules) {
        if (!rule.autoSyncEnabled) continue;
        const minWaitMs = Math.max(intervalSec, 60) * 1000;
        if (!rule.lastCheckedMs || now - rule.lastCheckedMs >= minWaitMs) {
          void syncPayoutRulesNow(rule.id, true);
        }
      }
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [isHydrated, state.preferences.syncIntervalSeconds, syncWalletFromNode, syncPayoutRulesNow, scanNodesAndSync]);

  // Fast confirmation & live On-Chain Activity polling:
  // 4s when a transaction is PENDING/SENDING, 12s while tab is visible & online
  const hasPendingTx = useMemo(
    () =>
      Boolean(
        activeWallet &&
          state.transactions.some(
            (t) => t.walletAddress === activeWallet.address && (t.status === 'PENDING' || t.status === 'SENDING'),
          ),
      ),
    [activeWallet, state.transactions],
  );
  useEffect(() => {
    if (!isHydrated) return;
    const pollMs = hasPendingTx ? 4_000 : 12_000;
    const timer = window.setInterval(() => {
      if (document.hidden || activityInFlightRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const current = stateRef.current;
      const wallet = current.wallets.find((w) => w.isActive) || current.wallets[0];
      const node =
        current.nodes.find((n) => n.url === current.preferences.activeNodeUrl && n.online) ||
        current.nodes.find((n) => n.network === current.preferences.selectedNetwork && n.online);
      if (wallet && node) {
        void refreshActivityNow(true);
      }
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [isHydrated, hasPendingTx, refreshActivityNow]);

  const value: VaultContextValue = {
    preferences: state.preferences,
    nodes: state.nodes,
    networkNodes,
    activeNode,
    wallets: state.wallets,
    activeWallet,
    transactions: activeTransactions,
    harvests: activeHarvests,
    payoutRules: state.payoutRules,
    contacts: state.contacts,
    syncStatus,
    market,
    auditReport,
    isAuditing,
    auditProgress,
    isBroadcasting,
    isCheckingUpdate,
    updateProgress,
    updateInfo,
    updateError,
    isRefreshingActivity,
    lastActivitySyncMs,
    activitySyncLatencyMs,
    toastMessage,
    isHydrated,
    isBrowserOnline,
    onlineNodeCount,
    storageEncrypted,
    storageIntegrityWarning,
    emitToast,
    dismissToast,
    dismissFailedTransaction,
    wipeAllLocalData,
    scanNodesAndSync,
    refreshActivityNow,
    discoverNodesFromNemscan,
    refreshMarketPrices,
    selectNetwork,
    toggleAutoNode,
    toggleAutoFollowSupernode,
    autoJoinBestSupernode,
    selectNode,
    addCustomNode,
    deleteCustomNode,
    addWalletWithSecurity,
    switchWallet,
    renameWallet,
    deleteWallet,
    convertWalletToWatchOnly,
    sendXemTransfer,
    signTransferOffline,
    broadcastSignedTransaction,
    fetchNetworkTimeSeconds,
    saveContact,
    deleteContact,
    addPayoutRule,
    togglePayoutAutoSync,
    deletePayoutRule,
    syncPayoutRulesNow,
    toggleParallelSync,
    setSyncIntervalSeconds,
    runDeepSecurityAudit,
    preparePostQuantumBackup,
    confirmPostQuantumBackup,
    updatePrefs,
    setThemeMode,
    setLanguage,
    setFiatCurrency,
    enablePasswordLock,
    enablePatternLock,
    disableWalletLock,
    checkForAppUpdate,
  };

  return <VaultContext.Provider value={value}>{children}</VaultContext.Provider>;
};

export function useVault(): VaultContextValue {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error('useVault must be used within VaultProvider');
  return ctx;
}
