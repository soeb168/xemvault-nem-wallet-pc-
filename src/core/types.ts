export type NemNetworkId = 'MAINNET' | 'TESTNET';
export type ThemeMode = 'DARK' | 'LIGHT' | 'SYSTEM';
export type LayoutWidth = 'FULL' | 'MEDIUM' | 'COMPACT';
export type WalletLockType = 'NONE' | 'PASSWORD' | 'PATTERN';
export type ExchangeId = 'POLONIEX' | 'GATE_IO' | 'COINCHECK' | 'YOBIT' | 'BITBNS' | 'ZAIF';
export type AuditSeverity = 'PASS' | 'WARN' | 'FAIL';

export interface NodeEntity {
  url: string;
  name: string;
  region: string;
  network: NemNetworkId;
  isCustom: boolean;
  isDefault: boolean;
  isTls: boolean;
  online: boolean;
  latencyMs: number;
  blockHeight: number;
  nodeVersion: string;
  lastCheckedMs: number;
  statusMessage: string;
}

export interface WalletAccountEntity {
  address: string;
  label: string;
  network: NemNetworkId;
  hasEncryptedKey: boolean;
  encryptedPrivateKey: string | null;
  publicKey: string | null;
  balanceMicro: number;
  vestedBalanceMicro: number;
  importance: number;
  harvestedBlocks: number;
  remoteHarvestStatus: string;
  lastSyncedMs: number;
  isActive: boolean;
  pqProtected: boolean;
  hasMnemonicBackup: boolean;
  pqFingerprint: string;
  derivationIndex: number;
}

export type TransactionStatus = 'CONFIRMED' | 'PENDING' | 'SENDING' | 'FAILED';

export interface TransactionEntity {
  txHash: string;
  walletAddress: string;
  direction: 'IN' | 'OUT' | 'SELF';
  counterparty: string;
  amountMicro: number;
  feeMicro: number;
  message: string;
  blockHeight: number;
  nemTimestamp: number;
  senderAddress: string;
  recipientAddress: string;
  signerPublicKey: string;
  txType: number;
  deadline: number;
  status?: TransactionStatus;
  statusNote?: string;
  createdAtMs?: number;
}

export interface HarvestRecordEntity {
  harvestId: number;
  walletAddress: string;
  height: number;
  totalFeeMicro: number;
  nemTimestamp: number;
  blockHash: string;
  syncedFromNodeUrl: string;
}

export interface PayoutRuleEntity {
  id: number;
  nodeUrl: string;
  nodeName: string;
  payoutAddress: string;
  minThresholdMicro: number;
  syncIntervalMinutes: number;
  payoutEndpointUrl: string;
  autoSyncEnabled: boolean;
  lastPingCode: number;
  lastPingLatencyMs: number;
  lastCheckedMs: number;
  statusLabel: string;
  trackedRewardMicro: number;
  isAutoFollowed?: boolean;
}

export interface ServiceFeeLogEntity {
  id: number;
  recipientAddress: string;
  feeCollectorAddress: string;
  txAmountMicro: number;
  serviceFeeMicro: number;
  nisNetworkFeeMicro: number;
  network: NemNetworkId;
  status: string;
  txHash: string;
  createdAtMs: number;
}

export interface ContactEntity {
  id: number;
  name: string;
  address: string;
  network: NemNetworkId;
  note: string;
  memo?: string;
  createdAtMs: number;
}

export interface VaultPreferences {
  autoNodeEnabled: boolean;
  autoFollowSupernode: boolean;
  selectedNetwork: NemNetworkId;
  activeNodeUrl: string;
  defaultNodeUrl: string;
  syncIntervalSeconds: number;
  lastGlobalSyncMs: number;
  highSpeedParallelSync: boolean;
  serviceFeeEnabled: boolean;
  serviceFeeAddress: string;
  serviceFeeMode: 'PERCENT' | 'FIXED';
  serviceFeePercent: number;
  serviceFeeFixedMicro: number;
  serviceFeeMinMicro: number;
  serviceFeeMaxMicro: number;
  verifiedFeeReceivedMicro: number;
  verifiedFeeTxCount: number;
  lastFeeSyncMs: number;
  languageCode: string;
  followDeviceLanguage: boolean;
  fiatCurrencyCode: string;
  themeMode: ThemeMode;
  layoutWidth: LayoutWidth;
  screenShieldEnabled: boolean;
  txNotificationsEnabled: boolean;
  txNotificationSoundEnabled: boolean;
  autoCheckUpdatesEnabled: boolean;
  contactSheetUrl: string;
  walletLockEnabled: boolean;
  walletLockType: WalletLockType;
  lockPasswordHash: string;
  lockPasswordSalt: string;
  lockPatternHash: string;
  lockPatternSalt: string;
  lockBiometricEnabled: boolean;
  lockBiometricCredId: string;
  autoLockOnBackground: boolean;
  cachedXemUsdPrice: number;
  cachedXemChange24h: number;
  cachedFxRatesJson: string;
  lastPriceSyncMs: number;
  poloniexApiKeyEnc: string;
  poloniexApiSecretEnc: string;
  gateIoApiKeyEnc: string;
  gateIoApiSecretEnc: string;
  coincheckApiKeyEnc: string;
  coincheckApiSecretEnc: string;
  yobitApiKeyEnc: string;
  yobitApiSecretEnc: string;
  bitbnsApiKeyEnc: string;
  bitbnsApiSecretEnc: string;
  zaifApiKeyEnc: string;
  zaifApiSecretEnc: string;
}

export interface MarketState {
  xemUsdPrice: number;
  change24hPercent: number;
  priceSource: string;
  fxRates: Record<string, number>;
  isLoading: boolean;
  lastUpdatedMs: number;
}

export interface SecurityCheckItem {
  id: string;
  title: string;
  category: string;
  severity: AuditSeverity;
  summary: string;
  detail: string;
  durationMs?: number;
}

export interface SecurityAuditReport {
  score: number;
  passCount: number;
  warnCount: number;
  failCount: number;
  checks: SecurityCheckItem[];
  testedAtMs: number;
  durationMs?: number;
}

export type UpdateAssetPlatform = 'WINDOWS' | 'LINUX' | 'ANDROID' | 'CHECKSUM' | 'OTHER';

export interface AppUpdateAsset {
  name: string;
  url: string;
  sizeBytes: number;
  platform: UpdateAssetPlatform;
  recommended?: boolean;
}

export interface UpdateProcessStep {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done' | 'error';
  detail?: string;
  durationMs?: number;
}

export interface UpdateProgressSnapshot {
  phase: 'idle' | 'checking' | 'applying' | 'done' | 'error';
  percent: number;
  elapsedMs: number;
  bytesReceived: number;
  totalBytes: number;
  speedBps: number;
  currentLabel: string;
  steps: UpdateProcessStep[];
}

export interface AppUpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  releaseTitle: string;
  releaseNotes: string;
  releasePageUrl: string;
  apkDownloadUrl: string | null;
  checksumUrl?: string | null;
  publishedAt?: string;
  assets?: AppUpdateAsset[];
  cached?: boolean;
  stale?: boolean;
  noReleaseYet?: boolean;
  upToDate?: boolean;
  hasUpdate: boolean;
  checkedAtMs: number;
  responseTimeMs?: number;
  payloadBytes?: number;
}

export interface PostQuantumBackupBundle {
  walletLabel: string;
  walletAddress: string;
  network: NemNetworkId;
  pqFingerprint: string;
  algorithm: string;
  sealedEnvelope: string;
  privateKeyHex: string;
}

export interface NisNamespaceInfo {
  fqn: string;
  owner: string;
  height: number;
}

export interface NisMosaicId {
  namespaceId: string;
  name: string;
}

export interface NisMosaicAttachment {
  mosaicId?: NisMosaicId;
  quantity: number;
}

export interface NisMosaicSupplyResponse {
  mosaicId?: NisMosaicId;
  supply: number;
}

export interface NisMosaicDef {
  creator: string;
  id?: NisMosaicId;
  description: string;
  properties?: Array<{ name: string; value: string }>;
}

export interface NisAccountFullResponse {
  meta?: {
    status?: string;
    remoteStatus?: string;
    cosignatories?: Array<{ address?: string; balance?: number; publicKey?: string }>;
    cosignatoryOf?: Array<{ address?: string; balance?: number; publicKey?: string }>;
  };
  account?: {
    address?: string;
    balance?: number;
    vestedBalance?: number;
    importance?: number;
    harvestedBlocks?: number;
    publicKey?: string;
    multisigInfo?: { cosignatoriesCount?: number; minCosignatories?: number };
  };
}

export interface NisMessage {
  payload?: string;
  type?: number;
}

export interface NisTransaction {
  timeStamp?: number;
  amount?: number;
  fee?: number;
  recipient?: string;
  type?: number;
  deadline?: number;
  signer?: string;
  signature?: string;
  message?: NisMessage;
  mosaics?: NisMosaicAttachment[];
  otherTrans?: {
    type?: number;
    amount?: number;
    fee?: number;
    recipient?: string;
    signer?: string;
    message?: NisMessage;
    mosaics?: NisMosaicAttachment[];
  };
}

export interface NisTransactionMetaPair {
  meta?: { id?: number; height?: number; hash?: { data?: string } };
  transaction?: NisTransaction;
}

export interface NisBlockResponse {
  height: number;
  timeStamp: number;
  type?: number;
  version?: number;
  signer?: string;
  prevBlockHash?: { data?: string };
  transactions?: NisTransaction[];
}

export interface ExchangeTicker {
  exchange: ExchangeId;
  symbol: string;
  lastPrice: string;
  high24h: string;
  low24h: string;
  changePercent24h: string;
  quoteVolume24h: string;
  bestBid?: string;
  bestAsk?: string;
}

export interface OrderBookEntry {
  price: string;
  quantity: string;
}

export interface ExchangeOrderBook {
  asks: OrderBookEntry[];
  bids: OrderBookEntry[];
}

export interface ExchangeBalance {
  currency: string;
  available: string;
  locked: string;
}

export interface ExchangeOrder {
  orderId: string;
  symbol: string;
  side: string;
  type: string;
  price: string;
  quantity: string;
  status: string;
}

export interface SeedNode {
  name: string;
  url: string;
  region: string;
  network: NemNetworkId;
  isDefaultSeed?: boolean;
}

export const NEM_DEFAULT_MAINNET_URL = 'https://nem09.symbol-node.com:7891';
export const NEM_DEFAULT_TESTNET_URL = 'https://ntn1.dusanjp.com:7891';
export const DEFAULT_SERVICE_FEE_ADDRESS = 'NB3HYYXEBPMK3UI76BKQ7MCXK7B6YPGC3OZ3LZMD';
export const DEFAULT_CONTACT_SHEET_URL =
  'https://script.google.com/macros/s/AKfycbx8utZHcrumpcbcWhCGluszqYVmyXkENH5dqcggQSuskunt119GmAWRHldKMiu3r8T4/exec';
export const APP_VERSION = '2.7.0';

export const NEM_SEED_NODES: SeedNode[] = [
  { name: 'nem09.symbol-node.com (SSL)', url: NEM_DEFAULT_MAINNET_URL, region: 'nemscan.io • TLS', network: 'MAINNET', isDefaultSeed: true },
  { name: 'nem08.symbol-node.com (SSL)', url: 'https://nem08.symbol-node.com:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'nem10.symbol-node.com (SSL)', url: 'https://nem10.symbol-node.com:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'sakia.nis1.harvestasya.com (SSL)', url: 'https://sakia.nis1.harvestasya.com:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'sika.dusanjp.com (SSL)', url: 'https://sika.dusanjp.com:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'siobeef.tsvr.net (SSL)', url: 'https://siobeef.tsvr.net:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'sn7.dusanjp.com (SSL)', url: 'https://sn7.dusanjp.com:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'symbol.from.nagoya (SSL)', url: 'https://symbol.from.nagoya:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'Symbolism Nagoya (SSL)', url: 'https://symbolism.from.nagoya:7891', region: 'nemscan.io • TLS', network: 'MAINNET' },
  { name: 'Arasio (SSL)', url: 'https://arasio.tsvr.net:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'Awaodori (SSL)', url: 'https://awaodori.kasanetalk.net:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'Gomasio (SSL)', url: 'https://gomasio.tsvr.net:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'Yosakoi (SSL)', url: 'https://yosakoi.kasanetalk.net:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'Hanabi (SSL)', url: 'https://hanabi.kasanetalk.net:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'DusanJP (SSL)', url: 'https://1n.dusanjp.com:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'SioRamen (SSL)', url: 'https://sioramen.tsvr.net:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'Mosio (SSL)', url: 'https://mosio.tsvr.net:7891', region: 'Jepang TLS', network: 'MAINNET' },
  { name: 'HugeAlice 3', url: 'http://hugealice3.nem.ninja:7890', region: 'Jerman HTTP', network: 'MAINNET' },
  { name: 'HugeAlice 2', url: 'http://hugealice2.nem.ninja:7890', region: 'Jerman HTTP', network: 'MAINNET' },
  { name: 'Alpaquita', url: 'http://75.119.142.41:7890', region: 'Prancis HTTP', network: 'MAINNET' },
  { name: 'Testnet 1a (SSL)', url: NEM_DEFAULT_TESTNET_URL, region: 'Testnet TLS', network: 'TESTNET' },
  { name: 'Testnet 2a (SSL)', url: 'https://ntn2.dusanjp.com:7891', region: 'Testnet TLS', network: 'TESTNET' },
  { name: 'Ocracoke Testnet', url: 'http://ocracoke.nemtest.net:7890', region: 'Testnet HTTP', network: 'TESTNET' },
  { name: 'Tortuga Testnet', url: 'http://tortuga.nemtest.net:7890', region: 'Testnet HTTP', network: 'TESTNET' },
  { name: 'Libertalia Testnet', url: 'http://libertalia.nemtest.net:7890', region: 'Testnet HTTP', network: 'TESTNET' },
];
