import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AtSign,
  Coins,
  Users,
  FileCheck,
  Compass,
  Zap,
  RefreshCw,
  Search,
  Upload,
  ChevronLeft,
  ChevronRight,
  Clock,
  Blocks,
  Activity,
  WifiOff,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRightLeft,
} from 'lucide-react';
import type {
  NemNetworkId,
  NisAccountFullResponse,
  NisBlockResponse,
  NisMosaicAttachment,
  NisNamespaceInfo,
  NisTransaction,
  NisTransactionMetaPair,
} from '../core/types.ts';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemNisClient } from '../core/network/nemNisClient.ts';
import { ApostilleHelper, type ApostilleProof } from '../core/security/apostilleHelper.ts';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { NemCryptoEngine } from '../core/security/nemCryptoEngine.ts';
import { CopyInlineButton, SectionHeader, VaultCard } from '../components/Common.tsx';

type ModuleId = 'namespace' | 'mosaic' | 'multisig' | 'apostille' | 'explorer' | 'harvest';
type ExplorerHistoryItem = { type: 'BLOCK' | 'ADDR' | 'TX' | 'NS'; value: string; label: string };
type ExplorerAccountSub = 'TX' | 'MEMPOOL' | 'HARVEST' | 'ASSETS';
type ExplorerFeedTab = 'BLOCKS' | 'MEMPOOL';

type NisHarvestEntry = {
  id: number;
  height: number;
  totalFee: number;
  timeStamp: number;
  hash?: { data?: string };
};

function getTxTypeName(type?: number): string {
  switch (type) {
    case 257:
      return 'Transfer';
    case 2049:
      return 'Importance Transfer';
    case 4097:
      return 'Multisig Modifikasi';
    case 4098:
      return 'Multisig Signature';
    case 4100:
      return 'Multisig Transaksi';
    case 8193:
      return 'Provision Namespace';
    case 16385:
      return 'Mosaic Definition';
    case 16386:
      return 'Mosaic Supply Change';
    default:
      return type ? `TX Tipe ${type}` : 'Transaksi NIS1';
  }
}

function safeDeriveAddress(pubKeyHex: string | undefined, network: NemNetworkId): string {
  if (!pubKeyHex || pubKeyHex.length !== 64) return '';
  try {
    return NemCryptoEngine.deriveAddressFromPublicKeyHex(pubKeyHex, network);
  } catch {
    return '';
  }
}

function shortenId(str: string, head = 8, tail = 6): string {
  if (!str) return '-';
  if (str.length <= head + tail + 3) return str;
  return `${str.slice(0, head)}…${str.slice(-tail)}`;
}

function getEffectiveTx(tx?: NisTransaction): NisTransaction | undefined {
  if (!tx) return undefined;
  return tx.type === 4100 && tx.otherTrans ? tx.otherTrans : tx;
}

function formatClock(ms: number): string {
  if (!ms) return '--:--:--';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export const NemHubScreen: React.FC<{ onOpenPayout: () => void }> = ({ onOpenPayout }) => {
  const v = useVault();
  const [mod, setMod] = useState<ModuleId>('namespace');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  // Namespace
  const [nsQuery, setNsQuery] = useState('');
  const [nsSearched, setNsSearched] = useState('');
  const [nsResult, setNsResult] = useState<NisNamespaceInfo | null | undefined>(undefined);
  const [ownedNs, setOwnedNs] = useState<NisNamespaceInfo[]>([]);

  // Mosaic
  const [mosNs, setMosNs] = useState('nem');
  const [mosName, setMosName] = useState('xem');
  const [mosSearchedLabel, setMosSearchedLabel] = useState('');
  const [mosSupply, setMosSupply] = useState<number | null>(null);
  const [ownedMosaics, setOwnedMosaics] = useState<NisMosaicAttachment[]>([]);

  // Multisig
  const [msAddr, setMsAddr] = useState('');
  const [msAccount, setMsAccount] = useState<NisAccountFullResponse | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<NisTransactionMetaPair[]>([]);

  // Apostille
  const [apLabel, setApLabel] = useState('');
  const [apText, setApText] = useState('');
  const [apProof, setApProof] = useState<ApostilleProof | null>(null);

  // Explorer & Live Feed
  const [expQuery, setExpQuery] = useState('');
  const [expLoading, setExpLoading] = useState(false);
  const [expAutoRefresh, setExpAutoRefresh] = useState(true);
  const [expFeedTab, setExpFeedTab] = useState<ExplorerFeedTab>('BLOCKS');
  const [expAccountSub, setExpAccountSub] = useState<ExplorerAccountSub>('TX');
  const [expActiveView, setExpActiveView] = useState<'RESULT' | 'FEED'>('FEED');
  const [tipHeight, setTipHeight] = useState<number>(0);
  const [chainScore, setChainScore] = useState<string>('');
  const [expLastSyncMs, setExpLastSyncMs] = useState<number>(0);
  const [expError, setExpError] = useState<string>('');

  const [expAccount, setExpAccount] = useState<NisAccountFullResponse | null>(null);
  const [expAccountTxs, setExpAccountTxs] = useState<NisTransactionMetaPair[]>([]);
  const [expAccountUnc, setExpAccountUnc] = useState<NisTransactionMetaPair[]>([]);
  const [expAccountHarvests, setExpAccountHarvests] = useState<NisHarvestEntry[]>([]);
  const [expAccountNs, setExpAccountNs] = useState<NisNamespaceInfo[]>([]);
  const [expAccountMosaics, setExpAccountMosaics] = useState<NisMosaicAttachment[]>([]);
  const [expBlock, setExpBlock] = useState<NisBlockResponse | null>(null);
  const [expTx, setExpTx] = useState<NisTransactionMetaPair | null>(null);
  const [expNsResult, setExpNsResult] = useState<NisNamespaceInfo | null | undefined>(undefined);
  const [expNsSearched, setExpNsSearched] = useState('');
  const [recentBlocks, setRecentBlocks] = useState<NisBlockResponse[]>([]);
  const [expMempool, setExpMempool] = useState<NisTransactionMetaPair[]>([]);
  const [expHistory, setExpHistory] = useState<ExplorerHistoryItem[]>([]);
  const feedInFlightRef = useRef(false);

  const nodeUrl = v.activeNode?.url || '';
  const activeNetwork: NemNetworkId = v.activeNode?.network || v.preferences.selectedNetwork;

  const pushExpHistory = useCallback((item: ExplorerHistoryItem) => {
    setExpHistory((prev) => {
      const deduped = prev.filter((h) => !(h.type === item.type && h.value === item.value));
      return [item, ...deduped].slice(0, 6);
    });
  }, []);

  const loadForWallet = async () => {
    if (!nodeUrl || !v.activeWallet) return;
    setBusy(true);
    try {
      const [nsRes, mosRes, fullRes, uncRes] = await Promise.allSettled([
        NemNisClient.getAccountNamespaces(nodeUrl, v.activeWallet.address),
        NemNisClient.getOwnedMosaics(nodeUrl, v.activeWallet.address),
        NemNisClient.getAccount(nodeUrl, v.activeWallet.address),
        NemNisClient.getUnconfirmedTransactions(nodeUrl, v.activeWallet.address),
      ]);
      let failed = 0;
      if (nsRes.status === 'fulfilled') setOwnedNs(nsRes.value);
      else failed += 1;
      if (mosRes.status === 'fulfilled') setOwnedMosaics(mosRes.value);
      else failed += 1;
      if (fullRes.status === 'fulfilled') setMsAccount(fullRes.value);
      else failed += 1;
      if (uncRes.status === 'fulfilled') setUnconfirmed(uncRes.value);
      else failed += 1;

      if (failed === 4) {
        setStatus('Node aktif belum merespons data ekosistem. Coba sambungkan ulang node.');
      } else if (failed > 0) {
        setStatus(`Sebagian data ekosistem berhasil dimuat (${4 - failed}/4 modul aktif).`);
      } else {
        setStatus('Data ekosistem disinkronkan dari node aktif.');
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (v.activeWallet && nodeUrl) void loadForWallet();
  }, [v.activeWallet?.address, nodeUrl]);

  const loadLiveFeed = useCallback(
    async (silent = false) => {
      if (!nodeUrl || feedInFlightRef.current) return;
      feedInFlightRef.current = true;
      if (!silent) {
        setBusy(true);
        setExpError('');
      }
      try {
        const mempoolTarget = expAccount?.account?.address || v.activeWallet?.address || '';
        const [blocksRes, scoreRes, memRes] = await Promise.allSettled([
          NemNisClient.getRecentBlocks(nodeUrl, 10),
          NemNisClient.getChainScore(nodeUrl),
          mempoolTarget ? NemNisClient.getUnconfirmedTransactions(nodeUrl, mempoolTarget) : Promise.resolve([]),
        ]);
        if (blocksRes.status === 'fulfilled') {
          setRecentBlocks(blocksRes.value.blocks);
          setTipHeight(blocksRes.value.tipHeight);
          setExpLastSyncMs(Date.now());
          if (!silent) {
            setStatus(`Feed blok terbaru dimuat (tip #${blocksRes.value.tipHeight.toLocaleString()})`);
          }
        } else if (!silent) {
          const msg = blocksRes.reason instanceof Error ? blocksRes.reason.message : 'Gagal memuat blok terbaru';
          setExpError(msg);
          setStatus(msg);
        }
        if (scoreRes.status === 'fulfilled' && scoreRes.value) {
          setChainScore(scoreRes.value);
        }
        if (memRes.status === 'fulfilled') {
          setExpMempool(memRes.value);
        }
      } finally {
        feedInFlightRef.current = false;
        if (!silent) setBusy(false);
      }
    },
    [expAccount?.account?.address, nodeUrl, v.activeWallet?.address],
  );

  const runExplorerSearch = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim();
      if (!nodeUrl || !q) return;
      setExpQuery(q);
      setExpLoading(true);
      setExpError('');
      setStatus('');
      setExpActiveView('RESULT');
      setExpAccount(null);
      setExpAccountTxs([]);
      setExpAccountUnc([]);
      setExpAccountHarvests([]);
      setExpAccountNs([]);
      setExpAccountMosaics([]);
      setExpBlock(null);
      setExpTx(null);
      setExpNsResult(undefined);
      setExpNsSearched('');

      try {
        if (/^\d+$/.test(q)) {
          const height = Number(q);
          if (!Number.isSafeInteger(height) || height <= 0) {
            throw new Error('Tinggi blok harus berupa angka bulat positif.');
          }
          const block = await NemNisClient.getBlockAtHeight(nodeUrl, height);
          setExpBlock(block);
          pushExpHistory({ type: 'BLOCK', value: String(block.height), label: `Blok #${block.height.toLocaleString()}` });
          if (block.height > tipHeight) setTipHeight(block.height);
        } else if (NemAddressValidator.isValidAddress(q)) {
          const addr = NemAddressValidator.normalizeAddress(q);
          const [acc, txs, unc, harvests, ns, mos] = await Promise.all([
            NemNisClient.getAccount(nodeUrl, addr),
            NemNisClient.getTransfers(nodeUrl, addr).catch(() => []),
            NemNisClient.getUnconfirmedTransactions(nodeUrl, addr).catch(() => []),
            NemNisClient.getHarvests(nodeUrl, addr).catch(() => []),
            NemNisClient.getAccountNamespaces(nodeUrl, addr).catch(() => []),
            NemNisClient.getOwnedMosaics(nodeUrl, addr).catch(() => []),
          ]);
          setExpAccount(acc);
          setExpAccountTxs(txs);
          setExpAccountUnc(unc);
          setExpAccountHarvests(harvests);
          setExpAccountNs(ns);
          setExpAccountMosaics(mos);
          setExpAccountSub('TX');
          setExpMempool(unc);
          pushExpHistory({ type: 'ADDR', value: addr, label: shortenId(NemAddressValidator.formatAddress(addr), 7, 5) });
        } else if (/^[0-9a-fA-F]{64}$/.test(q)) {
          const tx = await NemNisClient.getTransactionByHash(nodeUrl, q);
          setExpTx(tx);
          pushExpHistory({ type: 'TX', value: q, label: `TX ${shortenId(q, 6, 4)}` });
        } else if (/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(q)) {
          const nsName = q.toLowerCase();
          setExpNsSearched(nsName);
          if (nsName === 'nem') {
            setExpNsResult({ fqn: 'nem', owner: 'Namespace sistem bawaan NEM NIS1 (tercadang)', height: 1 });
          } else {
            const nsInfo = await NemNisClient.lookupNamespace(nodeUrl, nsName);
            setExpNsResult(nsInfo);
          }
          pushExpHistory({ type: 'NS', value: nsName, label: `NS: ${nsName}` });
        } else {
          throw new Error('Format pencarian tidak dikenali. Masukkan alamat NEM, tinggi blok, hash TX (64 hex), atau nama namespace.');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Data tidak ditemukan di node NIS1.';
        setExpError(msg);
      } finally {
        setExpLoading(false);
      }
    },
    [nodeUrl, pushExpHistory, tipHeight],
  );

  useEffect(() => {
    if (mod === 'explorer' && nodeUrl && recentBlocks.length === 0) {
      void loadLiveFeed(false);
    }
  }, [mod, nodeUrl]);

  // Keep Explorer live feed updated every 15s while Explorer tab is active and visible
  useEffect(() => {
    if (mod !== 'explorer' || !expAutoRefresh || !nodeUrl) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && v.isBrowserOnline) {
        void loadLiveFeed(true);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [mod, expAutoRefresh, nodeUrl, v.isBrowserOnline, loadLiveFeed]);

  const handleApostilleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      setApProof(ApostilleHelper.createFromBytes(file.name, buf));
      setStatus(`Hash SHA-256 dokumen "${file.name}" berhasil dibuat.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Gagal membaca file dokumen.');
    }
  };

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      <SectionHeader
        title="Ekosistem & Fitur NEM"
        subtitle="Namespace, Mosaic, Multisig, Apostille & Explorer"
        trailing={
          <button
            type="button"
            disabled={busy || expLoading || !nodeUrl}
            onClick={() => (mod === 'explorer' ? void loadLiveFeed(false) : void loadForWallet())}
            className="p-2 rounded-xl bg-vault-card border border-vault-border text-nem-teal cursor-pointer disabled:opacity-50"
            aria-label="Segarkan"
          >
            <RefreshCw className={`w-4 h-4 ${busy || expLoading ? 'animate-spin' : ''}`} />
          </button>
        }
      />

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'namespace' as ModuleId, label: 'Namespace', icon: AtSign },
          { id: 'mosaic' as ModuleId, label: 'Mosaic', icon: Coins },
          { id: 'multisig' as ModuleId, label: 'Multisig', icon: Users },
          { id: 'apostille' as ModuleId, label: 'Apostille', icon: FileCheck },
          { id: 'explorer' as ModuleId, label: 'Explorer', icon: Compass },
          { id: 'harvest' as ModuleId, label: 'Supernode & Harvest', icon: Zap },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setMod(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border cursor-pointer ${
              mod === item.id
                ? 'bg-nem-teal-dark border-nem-teal/50 text-nem-teal'
                : 'bg-vault-card border-vault-border text-vault-text-secondary'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {mod !== 'apostille' && (!nodeUrl || !v.activeNode?.online) && (
        <div className="px-3.5 py-2.5 rounded-xl bg-vault-error-bg/80 border border-vault-error/35 flex flex-wrap items-center justify-between gap-2 text-xs text-vault-error">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              {!v.isBrowserOnline
                ? 'Perangkat sedang offline. Fitur live membutuhkan koneksi internet.'
                : 'Node NIS1 belum terhubung. Hubungkan ulang agar pencarian & data ekosistem responsif.'}
            </span>
          </div>
          {v.isBrowserOnline && (
            <button
              type="button"
              onClick={() => void v.scanNodesAndSync(true)}
              className="px-2.5 py-1 rounded-lg bg-vault-bg border border-vault-error/40 text-vault-text font-semibold text-[11px] cursor-pointer"
            >
              Hubungkan Ulang
            </button>
          )}
        </div>
      )}

      {status && <div className="px-3.5 py-2.5 rounded-xl bg-nem-cyan-dark/60 border border-nem-cyan/30 text-xs text-nem-cyan">{status}</div>}

      {mod === 'namespace' && (() => {
        const handleLookupNamespace = async (raw: string) => {
          const q = raw.trim().toLowerCase();
          if (!nodeUrl || !q) return;
          setNsQuery(q);
          setStatus('');
          setNsSearched(q);
          if (q === 'nem') {
            setNsResult({ fqn: 'nem', owner: 'Namespace sistem bawaan NEM NIS1 (tercadang)', height: 1 });
            return;
          }
          setBusy(true);
          setNsResult(undefined);
          try {
            const res = await NemNisClient.lookupNamespace(nodeUrl, q);
            setNsResult(res);
          } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Gagal memeriksa namespace');
          } finally {
            setBusy(false);
          }
        };

        return (
        <VaultCard className="space-y-3">
          <div className="text-sm font-bold text-vault-text">Cek Ketersediaan Namespace</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleLookupNamespace(nsQuery);
            }}
            className="flex gap-2"
          >
            <input
              value={nsQuery}
              onChange={(e) => setNsQuery(e.target.value)}
              placeholder="Contoh: nem atau nama.anda"
              className="flex-1 px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <button
              type="submit"
              disabled={busy || !nodeUrl || !nsQuery.trim()}
              className="px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Mengecek…' : 'Cek'}
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-vault-text-tertiary">Coba cepat:</span>
            {['nem', 'nem.xem', 'xem'].map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={busy || !nodeUrl}
                onClick={() => void handleLookupNamespace(ex)}
                className="px-2 py-0.5 rounded-lg bg-vault-surface border border-vault-border hover:border-nem-teal/50 text-vault-text-secondary hover:text-nem-teal font-mono cursor-pointer disabled:opacity-50"
              >
                {ex}
              </button>
            ))}
          </div>
          {nsResult !== undefined && (
            <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs">
              {nsResult ? (
                <div className="space-y-1">
                  <div className="font-semibold text-nem-gold">
                    {nsResult.fqn === 'nem' ? 'Namespace Sistem Tercadang: nem' : `Sudah Terdaftar: ${nsResult.fqn}`}
                  </div>
                  <div className="font-mono text-vault-text-secondary break-all">Pemilik: {nsResult.owner}</div>
                  <div className="text-vault-text-tertiary">Blok: #{nsResult.height.toLocaleString()}</div>
                </div>
              ) : (
                <div className="font-semibold text-nem-teal">Namespace "{nsSearched}" tersedia!</div>
              )}
            </div>
          )}
          <div className="pt-2 border-t border-vault-border space-y-2">
            <div className="text-xs font-semibold text-vault-text-secondary">Namespace Milik Wallet Aktif ({ownedNs.length})</div>
            {!v.activeWallet ? (
              <div className="text-xs text-vault-text-tertiary">Tambahkan atau pilih wallet aktif untuk melihat namespace.</div>
            ) : ownedNs.length === 0 ? (
              <div className="text-xs text-vault-text-tertiary">Belum ada namespace terdaftar pada wallet aktif ini.</div>
            ) : (
              ownedNs.map((n) => (
                <div key={n.fqn} className="text-xs font-mono text-vault-text p-2 rounded-lg bg-vault-surface border border-vault-border">
                  {n.fqn} · blok #{n.height.toLocaleString()}
                </div>
              ))
            )}
          </div>
        </VaultCard>
        );
      })()}

      {mod === 'mosaic' && (() => {
        const handleLookupMosaic = async (rawNs: string, rawName: string) => {
          const ns = rawNs.trim().toLowerCase();
          const nm = rawName.trim().toLowerCase();
          if (!nodeUrl || !ns || !nm) return;
          setMosNs(ns);
          setMosName(nm);
          setBusy(true);
          setStatus('');
          setMosSupply(null);
          try {
            const res = await NemNisClient.getMosaicSupply(nodeUrl, ns, nm);
            setMosSearchedLabel(`${res.mosaicId?.namespaceId || ns}:${res.mosaicId?.name || nm}`);
            setMosSupply(res.supply);
          } catch (err) {
            setMosSupply(null);
            setStatus(err instanceof Error ? err.message : 'Mosaic tidak ditemukan');
          } finally {
            setBusy(false);
          }
        };

        return (
        <VaultCard className="space-y-3">
          <div className="text-sm font-bold text-vault-text">Cek Supply Mosaic</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleLookupMosaic(mosNs, mosName);
            }}
            className="space-y-2"
          >
            <div className="grid grid-cols-2 gap-2">
              <input
                value={mosNs}
                onChange={(e) => setMosNs(e.target.value)}
                placeholder="Namespace (nem)"
                className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
              />
              <input
                value={mosName}
                onChange={(e) => setMosName(e.target.value)}
                placeholder="Nama (xem)"
                className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !nodeUrl || !mosNs.trim() || !mosName.trim()}
              className="w-full py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Memuat Supply…' : 'Lihat Total Supply'}
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-vault-text-tertiary">Contoh cepat:</span>
            <button
              type="button"
              disabled={busy || !nodeUrl}
              onClick={() => void handleLookupMosaic('nem', 'xem')}
              className="px-2 py-0.5 rounded-lg bg-vault-surface border border-vault-border hover:border-nem-teal/50 text-vault-text-secondary hover:text-nem-teal font-mono cursor-pointer disabled:opacity-50"
            >
              nem:xem
            </button>
          </div>
          {mosSupply !== null && (
            <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-nem-teal">
              Supply {mosSearchedLabel} = {mosSupply.toLocaleString()}
            </div>
          )}
          <div className="pt-2 border-t border-vault-border space-y-2">
            <div className="text-xs font-semibold text-vault-text-secondary">Mosaic Dimiliki ({ownedMosaics.length})</div>
            {!v.activeWallet ? (
              <div className="text-xs text-vault-text-tertiary">Tambahkan atau pilih wallet aktif untuk melihat daftar mosaic.</div>
            ) : ownedMosaics.length === 0 ? (
              <div className="text-xs text-vault-text-tertiary">Belum ada mosaic pada wallet aktif ini.</div>
            ) : (
              ownedMosaics.map((m, i) => (
                <div key={i} className="flex justify-between text-xs font-mono p-2 rounded-lg bg-vault-surface border border-vault-border">
                  <span className="text-vault-text">{m.mosaicId?.namespaceId}:{m.mosaicId?.name}</span>
                  <span className="text-nem-teal">{m.quantity.toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        </VaultCard>
        );
      })()}

      {mod === 'multisig' && (() => {
        const handleInspectMultisig = async (rawAddr: string) => {
          const target = NemAddressValidator.normalizeAddress(rawAddr || v.activeWallet?.address || '');
          if (!nodeUrl || !NemAddressValidator.isValidAddress(target)) {
            setStatus('Alamat NEM tidak valid');
            return;
          }
          setBusy(true);
          setStatus('');
          try {
            const [accRes, uncRes] = await Promise.allSettled([
              NemNisClient.getAccount(nodeUrl, target),
              NemNisClient.getUnconfirmedTransactions(nodeUrl, target),
            ]);
            if (accRes.status === 'fulfilled') {
              setMsAccount(accRes.value);
            } else {
              throw accRes.reason;
            }
            if (uncRes.status === 'fulfilled') {
              setUnconfirmed(uncRes.value);
            }
            setStatus(`Data multisig akun ${NemAddressValidator.formatAddress(target).slice(0, 13)}… dimuat.`);
          } catch (err) {
            setStatus(err instanceof Error ? err.message : 'Gagal memeriksa akun multisig');
          } finally {
            setBusy(false);
          }
        };

        return (
        <VaultCard className="space-y-3">
          <div className="text-sm font-bold text-vault-text">Inspektor Kontrak Multisig</div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleInspectMultisig(msAddr);
            }}
            className="flex gap-2"
          >
            <input
              value={msAddr}
              onChange={(e) => setMsAddr(e.target.value)}
              placeholder="Alamat akun NEM (opsional, default wallet aktif)"
              className="flex-1 px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
            <button
              type="submit"
              disabled={busy || !nodeUrl}
              className="px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Memeriksa…' : 'Periksa'}
            </button>
          </form>
          {v.activeWallet && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                disabled={busy || !nodeUrl}
                onClick={() => {
                  setMsAddr(v.activeWallet!.address);
                  void handleInspectMultisig(v.activeWallet!.address);
                }}
                className="px-2 py-0.5 rounded-lg bg-vault-surface border border-vault-border hover:border-nem-teal/50 text-vault-text-secondary hover:text-nem-teal font-medium cursor-pointer disabled:opacity-50"
              >
                Gunakan Wallet Aktif
              </button>
            </div>
          )}
          {msAccount?.account ? (
            <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs space-y-1.5">
              <div className="font-mono text-vault-text break-all">{msAccount.account.address}</div>
              <div className="text-vault-text-secondary">
                Cosignatories: {msAccount.meta?.cosignatories?.length || 0} · Min Signatures:{' '}
                {msAccount.account.multisigInfo?.minCosignatories || 0}
              </div>
              <div className="text-vault-text-tertiary">Unconfirmed TX: {unconfirmed.length}</div>
              {(msAccount.meta?.cosignatories?.length || 0) > 0 && (
                <div className="pt-1.5 border-t border-vault-border space-y-1">
                  <div className="text-[11px] font-semibold text-vault-text-secondary">Daftar Cosignatory:</div>
                  {msAccount.meta?.cosignatories?.map((c, idx) => (
                    <div key={c.address || idx} className="font-mono text-[11px] text-nem-cyan break-all">
                      {c.address}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs text-vault-text-tertiary">
              Masukkan alamat NEM atau pilih wallet aktif lalu klik "Periksa".
            </div>
          )}
        </VaultCard>
        );
      })()}

      {mod === 'apostille' && (
        <VaultCard className="space-y-3">
          <div className="text-sm font-bold text-vault-text">Notarisasi Apostille (SHA-256)</div>
          <label className="w-full py-4 px-3 rounded-xl border-2 border-dashed border-vault-border hover:border-nem-teal/60 bg-vault-surface flex items-center justify-center gap-2 text-xs text-vault-text cursor-pointer">
            <Upload className="w-4 h-4 text-nem-teal" />
            <span>Pilih File Dokumen untuk Hash SHA-256</span>
            <input type="file" onChange={handleApostilleFile} className="hidden" />
          </label>
          <input
            value={apLabel}
            onChange={(e) => setApLabel(e.target.value)}
            placeholder="Label dokumen"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs text-vault-text"
          />
          <textarea
            rows={3}
            value={apText}
            onChange={(e) => setApText(e.target.value)}
            placeholder="Atau ketik teks kontrak/sertifikat…"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs text-vault-text"
          />
          <button
            type="button"
            disabled={!apText.trim()}
            onClick={() => {
              if (!apText.trim()) {
                setStatus('Isi teks dokumen atau pilih file terlebih dahulu.');
                return;
              }
              setStatus('');
              setApProof(ApostilleHelper.createFromText(apLabel || 'Dokumen Teks', apText));
            }}
            className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
          >
            Buat Bukti Apostille
          </button>
          {apProof && (
            <div className="p-3.5 rounded-xl bg-vault-surface border border-nem-teal/40 space-y-2 text-xs font-mono">
              <div className="text-vault-text font-sans font-semibold">{apProof.label} ({apProof.byteLength} bytes)</div>
              <div className="text-vault-text-secondary break-all">SHA-256: {apProof.sha256Hex}</div>
              <div className="text-nem-teal break-all">Payload NTY: {apProof.payloadHex}</div>
              <CopyInlineButton value={apProof.payloadHex} label="Salin Payload" onCopied={v.emitToast} />
            </div>
          )}
        </VaultCard>
      )}

      {mod === 'explorer' && (() => {
        const isNodeOnline = Boolean(v.isBrowserOnline && v.activeNode?.online);
        const isScanning = v.syncStatus.kind === 'scanning';
        const hasSearchResult = Boolean(expAccount || expBlock || expTx || expNsResult !== undefined);
        const blockTotalFee = expBlock?.transactions?.reduce((s, t) => s + (t.fee || 0), 0) || 0;
        const blockTotalAmount = expBlock?.transactions?.reduce((s, t) => s + (getEffectiveTx(t)?.amount || 0), 0) || 0;
        const blockSignerAddr = safeDeriveAddress(expBlock?.signer, activeNetwork);
        const txEff = getEffectiveTx(expTx?.transaction);
        const txSenderAddr = safeDeriveAddress(txEff?.signer || expTx?.transaction?.signer, activeNetwork);
        const txMessage = NemAddressValidator.decodeNemPlainMessage(txEff?.message?.payload);

        return (
          <div className="space-y-3">
            {/* Live Explorer Network Status Bar */}
            <div
              className={`px-3 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[11px] ${
                isNodeOnline
                  ? 'bg-nem-teal-dark/35 border-nem-teal/35 text-nem-teal'
                  : isScanning
                    ? 'bg-nem-gold-dark/45 border-nem-gold/40 text-nem-gold'
                    : 'bg-vault-error-bg border-vault-error/35 text-vault-error'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {!isNodeOnline && !isScanning ? (
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        isNodeOnline ? 'bg-nem-teal' : 'bg-nem-gold'
                      }`}
                    />
                    <span
                      className={`relative inline-flex rounded-full h-2 w-2 ${
                        isNodeOnline ? 'bg-nem-teal' : 'bg-nem-gold'
                      }`}
                    />
                  </span>
                )}
                <span className="font-bold uppercase tracking-wide">
                  {isNodeOnline ? 'ONLINE' : isScanning ? 'MEMINDAI' : 'OFFLINE'}
                </span>
                <span className="font-semibold text-vault-text truncate max-w-[180px]">
                  {v.activeNode?.name || 'Belum ada node'}
                </span>
                {isNodeOnline && v.activeNode?.latencyMs ? (
                  <span className="font-mono px-1.5 py-0.5 rounded bg-vault-bg/60 border border-current/20">
                    {v.activeNode.latencyMs}ms
                  </span>
                ) : null}
                <span className="px-1.5 py-0.5 rounded bg-vault-bg/50 border border-vault-border text-vault-text-secondary font-mono">
                  {v.activeNode?.isTls ? 'HTTPS/TLS' : 'HTTP'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-vault-text-secondary">
                {tipHeight > 0 && (
                  <span className="text-nem-cyan font-bold">Tip #{tipHeight.toLocaleString()}</span>
                )}
                {chainScore && (
                  <span className="hidden md:inline text-vault-text-tertiary" title={chainScore}>
                    Score {shortenId(chainScore, 6, 4)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setExpAutoRefresh((p) => !p)}
                  className={`px-2 py-0.5 rounded-md border font-sans font-semibold cursor-pointer inline-flex items-center gap-1 ${
                    expAutoRefresh
                      ? 'bg-nem-teal-dark/70 border-nem-teal/40 text-nem-teal'
                      : 'bg-vault-bg/60 border-vault-border text-vault-text-secondary'
                  }`}
                >
                  <Activity className="w-3 h-3" />
                  <span>{expAutoRefresh ? 'Live 15d' : 'Manual'}</span>
                </button>
                {!isNodeOnline && (
                  <button
                    type="button"
                    onClick={() => void v.scanNodesAndSync(true)}
                    className="px-2 py-0.5 rounded-md bg-vault-bg border border-vault-error/40 text-vault-text font-sans font-semibold cursor-pointer"
                  >
                    Hubungkan Ulang
                  </button>
                )}
              </div>
            </div>

            {/* Search Card with Shortcuts & History */}
            <VaultCard className="space-y-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runExplorerSearch(expQuery);
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-vault-text-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={expQuery}
                    onChange={(e) => setExpQuery(e.target.value)}
                    placeholder="Cari alamat NEM, tinggi blok, hash TX (64 hex), atau namespace…"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text focus:outline-none focus:border-nem-teal"
                  />
                </div>
                <button
                  type="submit"
                  disabled={expLoading || !nodeUrl || !expQuery.trim()}
                  className="px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {expLoading ? 'Mencari…' : 'Cari'}
                </button>
              </form>

              {/* Quick Shortcuts */}
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {v.activeWallet && (
                  <button
                    type="button"
                    onClick={() => void runExplorerSearch(v.activeWallet!.address)}
                    className="px-2.5 py-1 rounded-lg bg-vault-surface border border-vault-border hover:border-nem-teal/50 text-vault-text-secondary hover:text-nem-teal font-medium cursor-pointer"
                  >
                    Wallet Aktif
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (tipHeight > 0) void runExplorerSearch(String(tipHeight));
                    else void loadLiveFeed(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-vault-surface border border-vault-border hover:border-nem-cyan/50 text-vault-text-secondary hover:text-nem-cyan font-medium cursor-pointer"
                >
                  Blok Terbaru
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpFeedTab('MEMPOOL');
                    setExpActiveView('FEED');
                    void loadLiveFeed(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-vault-surface border border-vault-border hover:border-nem-gold/50 text-vault-text-secondary hover:text-nem-gold font-medium cursor-pointer"
                >
                  Mempool ({expMempool.length})
                </button>
                <span className="hidden sm:inline text-vault-text-tertiary px-1">·</span>
                <div className="flex items-center gap-1 ml-auto">
                  <button
                    type="button"
                    onClick={() => setExpActiveView('FEED')}
                    className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                      expActiveView === 'FEED'
                        ? 'bg-nem-cyan-dark text-nem-cyan border border-nem-cyan/40'
                        : 'text-vault-text-tertiary hover:text-vault-text'
                    }`}
                  >
                    Live Feed
                  </button>
                  {hasSearchResult && (
                    <button
                      type="button"
                      onClick={() => setExpActiveView('RESULT')}
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                        expActiveView === 'RESULT'
                          ? 'bg-nem-teal-dark text-nem-teal border border-nem-teal/40'
                          : 'text-vault-text-tertiary hover:text-vault-text'
                      }`}
                    >
                      Hasil Pencarian
                    </button>
                  )}
                </div>
              </div>

              {/* Search History / Breadcrumbs */}
              {expHistory.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-vault-border/60 text-[10px]">
                  <span className="text-vault-text-tertiary mr-0.5">Riwayat:</span>
                  {expHistory.map((h) => (
                    <button
                      key={`${h.type}-${h.value}`}
                      type="button"
                      onClick={() => void runExplorerSearch(h.value)}
                      className="px-2 py-0.5 rounded-md bg-vault-elevated border border-vault-border font-mono text-vault-text-secondary hover:text-nem-cyan hover:border-nem-cyan/40 cursor-pointer"
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              )}

              {expError && (
                <div className="p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error">
                  {expError}
                </div>
              )}
            </VaultCard>

            {/* Detailed Inspector Result */}
            {expActiveView === 'RESULT' && (
              <>
                {/* Account Inspector */}
                {expAccount?.account && (() => {
                  const bal = expAccount.account.balance || 0;
                  const vested = expAccount.account.vestedBalance || 0;
                  const unvested = Math.max(0, bal - vested);
                  const impPct = ((expAccount.account.importance || 0) * 100).toFixed(4);
                  const addr = expAccount.account.address || '';
                  const cosigs = expAccount.meta?.cosignatories || [];
                  const cosigOf = expAccount.meta?.cosignatoryOf || [];

                  return (
                    <VaultCard className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-vault-border">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md bg-nem-teal-dark text-nem-teal text-[10px] font-bold">
                              AKUN {activeNetwork}
                            </span>
                            {expAccount.meta?.remoteStatus && (
                              <span className="px-2 py-0.5 rounded-md bg-vault-surface border border-vault-border text-[10px] font-mono text-vault-text-secondary">
                                Harvest: {expAccount.meta.remoteStatus}
                              </span>
                            )}
                            {cosigs.length > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-nem-gold-dark text-nem-gold text-[10px] font-bold">
                                Multisig ({expAccount.account.multisigInfo?.minCosignatories || 0}/{cosigs.length})
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-xs sm:text-sm font-bold text-vault-text break-all">
                            {NemAddressValidator.formatAddress(addr)}
                          </div>
                        </div>
                        <CopyInlineButton value={addr} label="Salin Alamat" onCopied={v.emitToast} />
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                          <div className="text-[10px] text-vault-text-tertiary">Saldo Total</div>
                          <div className="font-mono font-bold text-nem-teal truncate">
                            {NemAddressValidator.formatMicroXem(bal, 4, true)}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                          <div className="text-[10px] text-vault-text-tertiary">Vested / Unvested</div>
                          <div className="font-mono font-semibold text-vault-text truncate">
                            {NemAddressValidator.formatMicroXem(vested, 2)}
                          </div>
                          <div className="text-[10px] font-mono text-vault-text-tertiary truncate">
                            Unv: {NemAddressValidator.formatMicroXem(unvested, 2)}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                          <div className="text-[10px] text-vault-text-tertiary">Importance</div>
                          <div className="font-mono font-bold text-nem-cyan">{impPct}%</div>
                        </div>
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                          <div className="text-[10px] text-vault-text-tertiary">Blok Harvest</div>
                          <div className="font-mono font-bold text-nem-gold">
                            {(expAccount.account.harvestedBlocks || 0).toLocaleString()}
                          </div>
                        </div>
                      </div>

                      {expAccount.account.publicKey && (
                        <div className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                          <div className="min-w-0 flex-1 truncate">
                            <span className="text-vault-text-tertiary mr-1.5">Public Key:</span>
                            <span className="text-vault-text-secondary">{expAccount.account.publicKey}</span>
                          </div>
                          <CopyInlineButton value={expAccount.account.publicKey} label="Salin" onCopied={v.emitToast} />
                        </div>
                      )}

                      {(cosigs.length > 0 || cosigOf.length > 0) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                          {cosigs.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border space-y-1">
                              <div className="font-semibold text-vault-text-secondary">
                                Cosignatories ({cosigs.length})
                              </div>
                              {cosigs.map((c, idx) => (
                                <button
                                  key={c.address || idx}
                                  type="button"
                                  onClick={() => c.address && void runExplorerSearch(c.address)}
                                  className="block font-mono text-nem-cyan hover:underline break-all text-left cursor-pointer"
                                >
                                  {c.address}
                                </button>
                              ))}
                            </div>
                          )}
                          {cosigOf.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border space-y-1">
                              <div className="font-semibold text-vault-text-secondary">
                                Cosignatory Dari ({cosigOf.length})
                              </div>
                              {cosigOf.map((c, idx) => (
                                <button
                                  key={c.address || idx}
                                  type="button"
                                  onClick={() => c.address && void runExplorerSearch(c.address)}
                                  className="block font-mono text-nem-cyan hover:underline break-all text-left cursor-pointer"
                                >
                                  {c.address}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Account Sub-Tabs */}
                      <div className="flex gap-1 overflow-x-auto border-b border-vault-border pb-2">
                        {[
                          { id: 'TX' as ExplorerAccountSub, label: `Riwayat TX (${expAccountTxs.length})` },
                          { id: 'MEMPOOL' as ExplorerAccountSub, label: `Mempool (${expAccountUnc.length})` },
                          { id: 'HARVEST' as ExplorerAccountSub, label: `Harvest (${expAccountHarvests.length})` },
                          { id: 'ASSETS' as ExplorerAccountSub, label: `NS & Mosaic (${expAccountNs.length + expAccountMosaics.length})` },
                        ].map((tabItem) => (
                          <button
                            key={tabItem.id}
                            type="button"
                            onClick={() => setExpAccountSub(tabItem.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                              expAccountSub === tabItem.id
                                ? 'bg-nem-teal-dark text-nem-teal border border-nem-teal/40'
                                : 'text-vault-text-secondary hover:bg-vault-elevated border border-transparent'
                            }`}
                          >
                            {tabItem.label}
                          </button>
                        ))}
                      </div>

                      {expAccountSub === 'TX' && (
                        expAccountTxs.length === 0 ? (
                          <div className="text-xs text-vault-text-tertiary py-4 text-center">Belum ada transaksi tercatat.</div>
                        ) : (
                          <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                            {expAccountTxs.map((pair, idx) => {
                              const eff = getEffectiveTx(pair.transaction);
                              const hash = pair.meta?.hash?.data || '';
                              const sender = safeDeriveAddress(eff?.signer || pair.transaction?.signer, activeNetwork);
                              const recipient = eff?.recipient || '';
                              const isOut = sender === addr && recipient !== addr;
                              const isSelf = sender === addr && recipient === addr;
                              const msg = NemAddressValidator.decodeNemPlainMessage(eff?.message?.payload);
                              return (
                                <button
                                  key={hash || idx}
                                  type="button"
                                  onClick={() => hash && void runExplorerSearch(hash)}
                                  className="w-full p-2.5 rounded-xl bg-vault-surface border border-vault-border hover:border-nem-teal/40 flex items-center justify-between gap-2 text-left cursor-pointer"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div
                                      className={`p-1.5 rounded-lg shrink-0 ${
                                        isSelf
                                          ? 'bg-nem-cyan-dark text-nem-cyan'
                                          : isOut
                                            ? 'bg-vault-error-bg text-vault-error'
                                            : 'bg-nem-teal-dark text-nem-teal'
                                      }`}
                                    >
                                      {isSelf ? (
                                        <ArrowRightLeft className="w-3.5 h-3.5" />
                                      ) : isOut ? (
                                        <ArrowUpRight className="w-3.5 h-3.5" />
                                      ) : (
                                        <ArrowDownLeft className="w-3.5 h-3.5" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-semibold text-vault-text flex items-center gap-1.5">
                                        <span>{getTxTypeName(eff?.type)}</span>
                                        {pair.meta?.height ? (
                                          <span className="font-mono text-[10px] text-nem-cyan">
                                            #{pair.meta.height.toLocaleString()}
                                          </span>
                                        ) : null}
                                      </div>
                                      <div className="text-[10px] font-mono text-vault-text-tertiary truncate">
                                        {isOut ? `Ke ${shortenId(recipient, 7, 5)}` : `Dari ${shortenId(sender, 7, 5)}`}
                                        {msg ? ` · "${shortenId(msg, 18, 0)}"` : ''}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="text-right font-mono shrink-0">
                                    <div className={`text-xs font-bold ${isOut ? 'text-vault-error' : 'text-nem-teal'}`}>
                                      {isSelf ? '' : isOut ? '-' : '+'}
                                      {NemAddressValidator.formatMicroXem(eff?.amount || 0, 4)} XEM
                                    </div>
                                    <div className="text-[10px] text-vault-text-tertiary">
                                      {NemAddressValidator.formatNemTimestamp(eff?.timeStamp || pair.transaction?.timeStamp || 0)}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )
                      )}

                      {expAccountSub === 'MEMPOOL' && (
                        expAccountUnc.length === 0 ? (
                          <div className="text-xs text-vault-text-tertiary py-4 text-center">
                            Tidak ada transaksi unconfirmed (mempool) untuk akun ini.
                          </div>
                        ) : (
                          <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1">
                            {expAccountUnc.map((pair, idx) => {
                              const eff = getEffectiveTx(pair.transaction);
                              const hash = pair.meta?.hash?.data || '';
                              return (
                                <button
                                  key={hash || idx}
                                  type="button"
                                  onClick={() => hash && void runExplorerSearch(hash)}
                                  className="w-full p-2.5 rounded-xl bg-nem-gold-dark/30 border border-nem-gold/35 flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-nem-gold">{getTxTypeName(eff?.type)} · Menunggu Blok</div>
                                    <div className="font-mono text-[10px] text-vault-text-secondary truncate">
                                      {hash ? shortenId(hash, 12, 8) : shortenId(eff?.recipient || '', 8, 6)}
                                    </div>
                                  </div>
                                  <div className="font-mono text-right shrink-0">
                                    <div className="text-vault-text font-bold">
                                      {NemAddressValidator.formatMicroXem(eff?.amount || 0, 4, true)}
                                    </div>
                                    <div className="text-[10px] text-vault-text-tertiary">
                                      Fee {NemAddressValidator.formatMicroXem(eff?.fee || 0, 4)}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )
                      )}

                      {expAccountSub === 'HARVEST' && (
                        expAccountHarvests.length === 0 ? (
                          <div className="text-xs text-vault-text-tertiary py-4 text-center">Belum ada blok yang di-harvest akun ini.</div>
                        ) : (
                          <div className="space-y-1.5 max-h-[280px] overflow-y-auto pr-1">
                            {expAccountHarvests.map((h) => (
                              <button
                                key={h.id || h.height}
                                type="button"
                                onClick={() => void runExplorerSearch(String(h.height))}
                                className="w-full p-2.5 rounded-xl bg-vault-surface border border-vault-border hover:border-nem-cyan/40 flex items-center justify-between text-xs font-mono cursor-pointer"
                              >
                                <span className="text-nem-cyan font-bold">Blok #{h.height.toLocaleString()}</span>
                                <span className="text-nem-teal">+{NemAddressValidator.formatMicroXem(h.totalFee, 4, true)}</span>
                                <span className="text-[10px] text-vault-text-tertiary">
                                  {NemAddressValidator.formatNemTimestamp(h.timeStamp)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )
                      )}

                      {expAccountSub === 'ASSETS' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                          <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border space-y-1.5">
                            <div className="font-semibold text-vault-text-secondary">
                              Namespace ({expAccountNs.length})
                            </div>
                            {expAccountNs.length === 0 ? (
                              <div className="text-vault-text-tertiary text-[11px]">Tidak ada namespace.</div>
                            ) : (
                              expAccountNs.map((n) => (
                                <button
                                  key={n.fqn}
                                  type="button"
                                  onClick={() => void runExplorerSearch(n.fqn)}
                                  className="block w-full text-left font-mono text-[11px] text-nem-cyan hover:underline cursor-pointer"
                                >
                                  {n.fqn} <span className="text-vault-text-tertiary">· #{n.height.toLocaleString()}</span>
                                </button>
                              ))
                            )}
                          </div>
                          <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border space-y-1.5">
                            <div className="font-semibold text-vault-text-secondary">
                              Mosaic Dimiliki ({expAccountMosaics.length})
                            </div>
                            {expAccountMosaics.length === 0 ? (
                              <div className="text-vault-text-tertiary text-[11px]">Tidak ada mosaic.</div>
                            ) : (
                              expAccountMosaics.map((m, i) => (
                                <div key={i} className="flex justify-between font-mono text-[11px]">
                                  <span className="text-vault-text truncate">
                                    {m.mosaicId?.namespaceId}:{m.mosaicId?.name}
                                  </span>
                                  <span className="text-nem-teal shrink-0 ml-2">{m.quantity.toLocaleString()}</span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </VaultCard>
                  );
                })()}

                {/* Block Inspector */}
                {expBlock && (
                  <VaultCard className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-vault-border">
                      <div className="flex items-center gap-2">
                        <Blocks className="w-4 h-4 text-nem-cyan" />
                        <span className="text-sm font-mono font-extrabold text-nem-cyan">
                          Blok #{expBlock.height.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={expBlock.height <= 1 || expLoading}
                          onClick={() => void runExplorerSearch(String(expBlock.height - 1))}
                          className="px-2 py-1 rounded-lg bg-vault-surface border border-vault-border text-[11px] font-mono text-vault-text hover:border-nem-cyan/50 inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-40"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>#{(expBlock.height - 1).toLocaleString()}</span>
                        </button>
                        <button
                          type="button"
                          disabled={(tipHeight > 0 && expBlock.height >= tipHeight) || expLoading}
                          onClick={() => void runExplorerSearch(String(expBlock.height + 1))}
                          className="px-2 py-1 rounded-lg bg-vault-surface border border-vault-border text-[11px] font-mono text-vault-text hover:border-nem-cyan/50 inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-40"
                        >
                          <span>#{(expBlock.height + 1).toLocaleString()}</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                        <div className="text-[10px] text-vault-text-tertiary">Jumlah TX</div>
                        <div className="font-mono font-bold text-vault-text">{expBlock.transactions?.length || 0}</div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                        <div className="text-[10px] text-vault-text-tertiary">Total XEM</div>
                        <div className="font-mono font-bold text-nem-teal truncate">
                          {NemAddressValidator.formatMicroXem(blockTotalAmount, 2, true)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                        <div className="text-[10px] text-vault-text-tertiary">Total Fee</div>
                        <div className="font-mono font-bold text-nem-gold truncate">
                          {NemAddressValidator.formatMicroXem(blockTotalFee, 4, true)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                        <div className="text-[10px] text-vault-text-tertiary">Waktu Blok</div>
                        <div className="font-mono text-[11px] text-vault-text">
                          {NemAddressValidator.formatNemTimestamp(expBlock.timeStamp)}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-[11px] font-mono">
                      {blockSignerAddr && (
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1 truncate">
                            <span className="text-vault-text-tertiary mr-1.5">Harvester / Signer:</span>
                            <button
                              type="button"
                              onClick={() => void runExplorerSearch(blockSignerAddr)}
                              className="text-nem-cyan hover:underline cursor-pointer"
                            >
                              {NemAddressValidator.formatAddress(blockSignerAddr)}
                            </button>
                          </div>
                          <CopyInlineButton value={blockSignerAddr} label="Salin" onCopied={v.emitToast} />
                        </div>
                      )}
                      {expBlock.prevBlockHash?.data && (
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1 break-all">
                            <span className="text-vault-text-tertiary mr-1.5">Prev Block Hash:</span>
                            <span className="text-vault-text-secondary">{expBlock.prevBlockHash.data}</span>
                          </div>
                          <CopyInlineButton value={expBlock.prevBlockHash.data} label="Salin" onCopied={v.emitToast} />
                        </div>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-vault-text-secondary">
                        Daftar Transaksi dalam Blok ({expBlock.transactions?.length || 0})
                      </div>
                      {!expBlock.transactions || expBlock.transactions.length === 0 ? (
                        <div className="text-xs text-vault-text-tertiary py-3 text-center rounded-xl bg-vault-surface border border-vault-border">
                          Blok kosong (tidak ada transaksi di dalamnya).
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                          {expBlock.transactions.map((t, idx) => {
                            const eff = getEffectiveTx(t);
                            const fromAddr = safeDeriveAddress(eff?.signer || t.signer, activeNetwork);
                            const toAddr = eff?.recipient || '';
                            return (
                              <div
                                key={idx}
                                className="p-2.5 rounded-xl bg-vault-surface border border-vault-border text-[11px] font-mono space-y-1"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-sans font-bold text-vault-text">{getTxTypeName(eff?.type)}</span>
                                  <span className="text-nem-teal font-bold">
                                    {NemAddressValidator.formatMicroXem(eff?.amount || 0, 6, true)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-vault-text-secondary">
                                  {fromAddr && (
                                    <button
                                      type="button"
                                      onClick={() => void runExplorerSearch(fromAddr)}
                                      className="hover:text-nem-cyan hover:underline cursor-pointer"
                                    >
                                      Dari: {shortenId(fromAddr, 7, 5)}
                                    </button>
                                  )}
                                  {toAddr && (
                                    <button
                                      type="button"
                                      onClick={() => void runExplorerSearch(toAddr)}
                                      className="hover:text-nem-cyan hover:underline cursor-pointer"
                                    >
                                      Ke: {shortenId(toAddr, 7, 5)}
                                    </button>
                                  )}
                                  <span className="text-vault-text-tertiary">
                                    Fee: {NemAddressValidator.formatMicroXem(eff?.fee || t.fee || 0, 4)}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </VaultCard>
                )}

                {/* Transaction Inspector */}
                {expTx?.transaction && (
                  <VaultCard className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-vault-border">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-nem-teal-dark text-nem-teal text-[10px] font-bold">
                          {expTx.meta?.height ? 'TERKONFIRMASI' : 'MEMPOOL'}
                        </span>
                        <span className="text-sm font-bold text-vault-text">{getTxTypeName(txEff?.type)}</span>
                      </div>
                      {expTx.meta?.height ? (
                        <button
                          type="button"
                          onClick={() => void runExplorerSearch(String(expTx.meta!.height))}
                          className="text-xs font-mono font-bold text-nem-cyan hover:underline cursor-pointer"
                        >
                          Blok #{expTx.meta.height.toLocaleString()} →
                        </button>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                        <div className="text-[10px] text-vault-text-tertiary">Jumlah</div>
                        <div className="font-mono font-bold text-nem-teal">
                          {NemAddressValidator.formatMicroXem(txEff?.amount || 0, 6, true)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                        <div className="text-[10px] text-vault-text-tertiary">Biaya Jaringan</div>
                        <div className="font-mono font-bold text-nem-gold">
                          {NemAddressValidator.formatMicroXem(txEff?.fee || expTx.transaction.fee || 0, 6, true)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border col-span-2 sm:col-span-1">
                        <div className="text-[10px] text-vault-text-tertiary">Waktu Transaksi</div>
                        <div className="font-mono text-[11px] text-vault-text">
                          {NemAddressValidator.formatNemTimestamp(txEff?.timeStamp || expTx.transaction.timeStamp || 0)}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-[11px] font-mono">
                      {expTx.meta?.hash?.data && (
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1 break-all">
                            <span className="text-vault-text-tertiary mr-1.5">TX Hash:</span>
                            <span className="text-vault-text">{expTx.meta.hash.data}</span>
                          </div>
                          <CopyInlineButton value={expTx.meta.hash.data} label="Salin TXID" onCopied={v.emitToast} />
                        </div>
                      )}
                      {txSenderAddr && (
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1 break-all">
                            <span className="text-vault-text-tertiary mr-1.5">Pengirim:</span>
                            <button
                              type="button"
                              onClick={() => void runExplorerSearch(txSenderAddr)}
                              className="text-nem-cyan hover:underline cursor-pointer"
                            >
                              {NemAddressValidator.formatAddress(txSenderAddr)}
                            </button>
                          </div>
                          <CopyInlineButton value={txSenderAddr} label="Salin" onCopied={v.emitToast} />
                        </div>
                      )}
                      {txEff?.recipient && (
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 flex-1 break-all">
                            <span className="text-vault-text-tertiary mr-1.5">Penerima:</span>
                            <button
                              type="button"
                              onClick={() => void runExplorerSearch(txEff.recipient!)}
                              className="text-nem-cyan hover:underline cursor-pointer"
                            >
                              {NemAddressValidator.formatAddress(txEff.recipient)}
                            </button>
                          </div>
                          <CopyInlineButton value={txEff.recipient} label="Salin" onCopied={v.emitToast} />
                        </div>
                      )}
                      {txMessage && (
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border">
                          <span className="text-vault-text-tertiary mr-1.5">Pesan:</span>
                          <span className="text-vault-text break-words font-sans">{txMessage}</span>
                        </div>
                      )}
                      {expTx.transaction.deadline ? (
                        <div className="px-2.5 py-1.5 text-[10px] text-vault-text-tertiary">
                          Deadline: {NemAddressValidator.formatNemTimestamp(expTx.transaction.deadline)}
                        </div>
                      ) : null}
                    </div>
                  </VaultCard>
                )}

                {/* Namespace Inspector */}
                {expNsResult !== undefined && (
                  <VaultCard className="space-y-2 text-xs">
                    {expNsResult ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-nem-gold">
                            {expNsResult.fqn === 'nem'
                              ? 'Namespace Sistem Tercadang: nem'
                              : `Namespace Terdaftar: ${expNsResult.fqn}`}
                          </span>
                          <span className="font-mono text-vault-text-tertiary">
                            Blok #{expNsResult.height.toLocaleString()}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-xl bg-vault-surface border border-vault-border flex flex-wrap items-center justify-between gap-2 font-mono">
                          <div className="min-w-0 flex-1 break-all">
                            <span className="text-vault-text-tertiary mr-1.5">Pemilik:</span>
                            {NemAddressValidator.isValidAddress(expNsResult.owner) ? (
                              <button
                                type="button"
                                onClick={() => void runExplorerSearch(expNsResult.owner)}
                                className="text-nem-cyan hover:underline cursor-pointer"
                              >
                                {expNsResult.owner}
                              </button>
                            ) : (
                              <span className="text-vault-text-secondary">{expNsResult.owner}</span>
                            )}
                          </div>
                          {NemAddressValidator.isValidAddress(expNsResult.owner) && (
                            <CopyInlineButton value={expNsResult.owner} label="Salin" onCopied={v.emitToast} />
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="p-3 rounded-xl bg-nem-teal-dark/30 border border-nem-teal/35 text-nem-teal font-semibold">
                        Namespace &ldquo;{expNsSearched}&rdquo; belum terdaftar dan tersedia!
                      </div>
                    )}
                  </VaultCard>
                )}
              </>
            )}

            {/* Live Feed Card: Recent Blocks & Mempool */}
            <VaultCard className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-vault-border pb-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setExpFeedTab('BLOCKS')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      expFeedTab === 'BLOCKS'
                        ? 'bg-nem-cyan-dark text-nem-cyan border border-nem-cyan/40'
                        : 'text-vault-text-secondary hover:bg-vault-elevated border border-transparent'
                    }`}
                  >
                    Blok Terbaru ({recentBlocks.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpFeedTab('MEMPOOL')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      expFeedTab === 'MEMPOOL'
                        ? 'bg-nem-gold-dark text-nem-gold border border-nem-gold/40'
                        : 'text-vault-text-secondary hover:bg-vault-elevated border border-transparent'
                    }`}
                  >
                    Mempool ({expMempool.length})
                  </button>
                </div>

                <div className="flex items-center gap-2 text-[10px] font-mono text-vault-text-tertiary">
                  {expLastSyncMs > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatClock(expLastSyncMs)}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={busy || !nodeUrl}
                    onClick={() => void loadLiveFeed(false)}
                    className="text-xs font-sans font-semibold text-nem-cyan hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {busy ? 'Memuat…' : 'Muat Live'}
                  </button>
                </div>
              </div>

              {expFeedTab === 'BLOCKS' ? (
                recentBlocks.length === 0 ? (
                  <div className="text-xs text-vault-text-tertiary py-6 text-center">
                    {busy ? 'Menarik 10 blok terbaru dari node NIS1…' : 'Klik "Muat Live" untuk menarik blok terbaru.'}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {recentBlocks.map((b) => {
                      const feeSum = b.transactions?.reduce((s, t) => s + (t.fee || 0), 0) || 0;
                      const signer = safeDeriveAddress(b.signer, activeNetwork);
                      return (
                        <button
                          key={b.height}
                          type="button"
                          onClick={() => void runExplorerSearch(String(b.height))}
                          className="w-full p-2.5 rounded-xl bg-vault-surface border border-vault-border hover:border-nem-cyan/50 grid grid-cols-2 sm:grid-cols-4 items-center gap-2 text-xs font-mono text-left cursor-pointer"
                        >
                          <span className="text-nem-cyan font-bold">#{b.height.toLocaleString()}</span>
                          <span className="text-right sm:text-left text-vault-text">
                            {b.transactions?.length || 0} TX
                            <span className="text-vault-text-tertiary ml-1.5 text-[10px]">
                              ({NemAddressValidator.formatMicroXem(feeSum, 3)} fee)
                            </span>
                          </span>
                          <span className="hidden sm:inline text-[10px] text-vault-text-secondary truncate">
                            {signer ? shortenId(signer, 6, 4) : '—'}
                          </span>
                          <span className="col-span-2 sm:col-span-1 text-[10px] text-vault-text-tertiary sm:text-right">
                            {NemAddressValidator.formatNemTimestamp(b.timeStamp)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : expMempool.length === 0 ? (
                <div className="text-xs text-vault-text-tertiary py-6 text-center">
                  Tidak ada transaksi pending di mempool untuk{' '}
                  {expAccount?.account?.address ? 'akun yang dicari' : 'wallet aktif'}.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {expMempool.map((pair, idx) => {
                    const eff = getEffectiveTx(pair.transaction);
                    const hash = pair.meta?.hash?.data || '';
                    return (
                      <button
                        key={hash || idx}
                        type="button"
                        onClick={() => hash && void runExplorerSearch(hash)}
                        className="w-full p-2.5 rounded-xl bg-nem-gold-dark/30 border border-nem-gold/35 flex items-center justify-between gap-2 text-xs text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-nem-gold">{getTxTypeName(eff?.type)} · Unconfirmed</div>
                          <div className="font-mono text-[10px] text-vault-text-secondary truncate">
                            {hash ? shortenId(hash, 12, 8) : shortenId(eff?.recipient || '', 8, 6)}
                          </div>
                        </div>
                        <div className="font-mono text-right shrink-0">
                          <div className="font-bold text-vault-text">
                            {NemAddressValidator.formatMicroXem(eff?.amount || 0, 4, true)}
                          </div>
                          <div className="text-[10px] text-vault-text-tertiary">
                            Fee {NemAddressValidator.formatMicroXem(eff?.fee || 0, 4)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </VaultCard>
          </div>
        );
      })()}

      {mod === 'harvest' && (() => {
        const onlineRules = v.payoutRules.filter((r) => r.lastPingCode >= 200 && r.lastPingCode < 400).length;
        const totalHarvestFee = v.harvests.reduce((sum, h) => sum + (h.totalFeeMicro || 0), 0);
        return (
          <VaultCard className="space-y-3.5">
            <div className="space-y-1">
              <div className="text-sm font-bold text-vault-text">Supernode & Monitor Harvesting</div>
              <p className="text-xs text-vault-text-secondary">
                Pantau status supernode NIS1 (heartbeat & tinggi blok), reward delegated harvesting, dan endpoint payout Anda.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-vault-surface border border-vault-border flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-vault-text truncate">
                  {v.activeNode?.name || 'Belum ada node aktif'}
                </div>
                <div className="text-[11px] font-mono text-vault-text-tertiary truncate">
                  {v.activeNode?.url || 'Pilih node di tab Node'}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-semibold ${v.activeNode?.online ? 'text-nem-teal' : 'text-nem-gold'}`}>
                  {v.activeNode?.online ? `Online · ${v.activeNode.latencyMs}ms` : 'Offline'}
                </div>
                <div className="text-[11px] font-mono text-vault-text-tertiary">
                  {v.activeNode?.isTls ? 'HTTPS/TLS' : 'HTTP'}
                  {v.activeNode?.blockHeight ? ` · #${v.activeNode.blockHeight.toLocaleString()}` : ''}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border">
                <div className="text-vault-text-tertiary">Blok Harvest</div>
                <div className="text-lg font-mono font-bold text-nem-teal">{v.activeWallet?.harvestedBlocks || 0}</div>
              </div>
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border">
                <div className="text-vault-text-tertiary">Total Reward</div>
                <div className="text-lg font-mono font-bold text-nem-cyan">
                  {NemAddressValidator.formatMicroXem(totalHarvestFee, 2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border">
                <div className="text-vault-text-tertiary">Supernode Online</div>
                <div className="text-lg font-mono font-bold text-nem-gold">
                  {onlineRules}/{v.payoutRules.length}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-vault-surface border border-nem-teal/30 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-vault-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={v.preferences.autoFollowSupernode}
                  onChange={(e) => v.toggleAutoFollowSupernode(e.target.checked)}
                  className="accent-nem-teal"
                />
                <span>Auto Ikut Supernode terbaik</span>
              </label>
              <button
                type="button"
                onClick={() => void v.autoJoinBestSupernode(false)}
                className="text-xs font-semibold text-nem-teal hover:underline cursor-pointer"
              >
                Ikuti Sekarang →
              </button>
            </div>
            <button
              type="button"
              onClick={onOpenPayout}
              className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
            >
              Buka Supernode & Payout Monitor
            </button>
          </VaultCard>
        );
      })()}
    </div>
  );
};
