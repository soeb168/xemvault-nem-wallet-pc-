import React, { useEffect, useState } from 'react';
import { AtSign, Coins, Users, FileCheck, Compass, Zap, RefreshCw, Search, Upload } from 'lucide-react';
import type {
  NisAccountFullResponse,
  NisBlockResponse,
  NisMosaicAttachment,
  NisNamespaceInfo,
  NisTransactionMetaPair,
} from '../core/types.ts';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemNisClient } from '../core/network/nemNisClient.ts';
import { ApostilleHelper, type ApostilleProof } from '../core/security/apostilleHelper.ts';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { CopyInlineButton, SectionHeader, VaultCard } from '../components/Common.tsx';

type ModuleId = 'namespace' | 'mosaic' | 'multisig' | 'apostille' | 'explorer' | 'harvest';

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
  const [expAccount, setExpAccount] = useState<NisAccountFullResponse | null>(null);
  const [expBlock, setExpBlock] = useState<NisBlockResponse | null>(null);
  const [expTx, setExpTx] = useState<NisTransactionMetaPair | null>(null);
  const [recentBlocks, setRecentBlocks] = useState<NisBlockResponse[]>([]);

  const nodeUrl = v.activeNode?.url || '';

  const loadForWallet = async () => {
    if (!nodeUrl || !v.activeWallet) return;
    setBusy(true);
    try {
      const [ns, mos, full, unc] = await Promise.all([
        NemNisClient.getAccountNamespaces(nodeUrl, v.activeWallet.address),
        NemNisClient.getOwnedMosaics(nodeUrl, v.activeWallet.address),
        NemNisClient.getAccount(nodeUrl, v.activeWallet.address).catch(() => null),
        NemNisClient.getUnconfirmedTransactions(nodeUrl, v.activeWallet.address),
      ]);
      setOwnedNs(ns);
      setOwnedMosaics(mos);
      setMsAccount(full);
      setUnconfirmed(unc);
      setStatus('Data ekosistem disinkronkan dari node aktif.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Gagal menyinkronkan data ekosistem dari node aktif.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (v.activeWallet && nodeUrl) void loadForWallet();
  }, [v.activeWallet?.address, nodeUrl]);

  const loadLiveBlocks = async () => {
    if (!nodeUrl) return;
    setBusy(true);
    try {
      const res = await NemNisClient.getRecentBlocks(nodeUrl, 6);
      setRecentBlocks(res.blocks);
      setStatus(`Feed blok terbaru dimuat (tip #${res.tipHeight.toLocaleString()})`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Gagal memuat blok terbaru');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (mod === 'explorer' && nodeUrl && recentBlocks.length === 0) {
      void loadLiveBlocks();
    }
  }, [mod, nodeUrl]);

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
            disabled={busy || !nodeUrl}
            onClick={() => (mod === 'explorer' ? void loadLiveBlocks() : void loadForWallet())}
            className="p-2 rounded-xl bg-vault-card border border-vault-border text-nem-teal cursor-pointer disabled:opacity-50"
            aria-label="Segarkan"
          >
            <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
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

      {status && <div className="px-3.5 py-2.5 rounded-xl bg-nem-cyan-dark/60 border border-nem-cyan/30 text-xs text-nem-cyan">{status}</div>}

      {mod === 'namespace' && (
        <VaultCard className="space-y-3">
          <div className="text-sm font-bold text-vault-text">Cek Ketersediaan Namespace</div>
          <div className="flex gap-2">
            <input
              value={nsQuery}
              onChange={(e) => setNsQuery(e.target.value)}
              placeholder="Contoh: x atau nama.anda"
              className="flex-1 px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-sm text-vault-text"
            />
            <button
              type="button"
              disabled={busy || !nodeUrl || !nsQuery.trim()}
              onClick={async () => {
                const q = nsQuery.trim().toLowerCase();
                if (!nodeUrl || !q) return;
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
              }}
              className="px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Mengecek…' : 'Cek'}
            </button>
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
      )}

      {mod === 'mosaic' && (
        <VaultCard className="space-y-3">
          <div className="text-sm font-bold text-vault-text">Cek Supply Mosaic</div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={mosNs}
              onChange={(e) => setMosNs(e.target.value)}
              placeholder="Namespace (nem)"
              className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-sm text-vault-text"
            />
            <input
              value={mosName}
              onChange={(e) => setMosName(e.target.value)}
              placeholder="Nama (xem)"
              className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-sm text-vault-text"
            />
          </div>
          <button
            type="button"
            disabled={busy || !nodeUrl || !mosNs.trim() || !mosName.trim()}
            onClick={async () => {
              if (!nodeUrl || !mosNs.trim() || !mosName.trim()) return;
              const ns = mosNs.trim().toLowerCase();
              const nm = mosName.trim().toLowerCase();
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
            }}
            className="w-full py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Memuat Supply…' : 'Lihat Total Supply'}
          </button>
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
      )}

      {mod === 'multisig' && (
        <VaultCard className="space-y-3">
          <div className="text-sm font-bold text-vault-text">Inspektor Kontrak Multisig</div>
          <div className="flex gap-2">
            <input
              value={msAddr}
              onChange={(e) => setMsAddr(e.target.value)}
              placeholder="Alamat akun NEM (opsional, default wallet aktif)"
              className="flex-1 px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text"
            />
            <button
              type="button"
              disabled={busy || !nodeUrl}
              onClick={async () => {
                const target = NemAddressValidator.normalizeAddress(msAddr || v.activeWallet?.address || '');
                if (!nodeUrl || !NemAddressValidator.isValidAddress(target)) {
                  setStatus('Alamat NEM tidak valid');
                  return;
                }
                setBusy(true);
                setStatus('');
                try {
                  const [acc, unc] = await Promise.all([
                    NemNisClient.getAccount(nodeUrl, target),
                    NemNisClient.getUnconfirmedTransactions(nodeUrl, target),
                  ]);
                  setMsAccount(acc);
                  setUnconfirmed(unc);
                  setStatus(`Data multisig akun ${NemAddressValidator.formatAddress(target).slice(0, 13)}… dimuat.`);
                } catch (err) {
                  setStatus(err instanceof Error ? err.message : 'Gagal memeriksa akun multisig');
                } finally {
                  setBusy(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Memeriksa…' : 'Periksa'}
            </button>
          </div>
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
      )}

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

      {mod === 'explorer' && (
        <div className="space-y-3">
          <VaultCard className="space-y-3">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-vault-text-tertiary absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={expQuery}
                  onChange={(e) => setExpQuery(e.target.value)}
                  placeholder="Alamat NEM, tinggi blok, atau hash TX…"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text"
                />
              </div>
              <button
                type="button"
                disabled={busy || !nodeUrl || !expQuery.trim()}
                onClick={async () => {
                  const q = expQuery.trim();
                  if (!nodeUrl || !q) return;
                  setBusy(true);
                  setStatus('');
                  setExpAccount(null);
                  setExpBlock(null);
                  setExpTx(null);
                  try {
                    if (/^\d+$/.test(q)) {
                      setExpBlock(await NemNisClient.getBlockAtHeight(nodeUrl, Number(q)));
                    } else if (NemAddressValidator.isValidAddress(q)) {
                      setExpAccount(await NemNisClient.getAccount(nodeUrl, NemAddressValidator.normalizeAddress(q)));
                    } else {
                      setExpTx(await NemNisClient.getTransactionByHash(nodeUrl, q));
                    }
                  } catch (err) {
                    setStatus(err instanceof Error ? err.message : 'Data tidak ditemukan');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Mencari…' : 'Cari'}
              </button>
            </div>
            {expAccount?.account && (
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono space-y-1">
                <div className="text-vault-text break-all">{expAccount.account.address}</div>
                <div className="text-nem-teal">
                  Saldo: {NemAddressValidator.formatMicroXem(expAccount.account.balance || 0, 4, true)}
                </div>
                <div className="text-vault-text-tertiary">
                  Vested: {NemAddressValidator.formatMicroXem(expAccount.account.vestedBalance || 0, 4, true)} · Blok Harvest: {expAccount.account.harvestedBlocks || 0}
                </div>
              </div>
            )}
            {expBlock && (
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono space-y-1">
                <div className="text-nem-cyan font-bold">Blok #{expBlock.height.toLocaleString()}</div>
                <div className="text-vault-text-secondary">
                  TX: {expBlock.transactions?.length || 0} · {NemAddressValidator.formatNemTimestamp(expBlock.timeStamp)}
                </div>
                {expBlock.prevBlockHash?.data && (
                  <div className="text-vault-text-tertiary break-all">Prev Hash: {expBlock.prevBlockHash.data}</div>
                )}
              </div>
            )}
            {expTx?.transaction && (
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono space-y-1">
                <div className="text-nem-teal font-bold">TX Blok #{expTx.meta?.height?.toLocaleString() ?? '-'}</div>
                {expTx.meta?.hash?.data && (
                  <div className="text-vault-text-tertiary break-all">Hash: {expTx.meta.hash.data}</div>
                )}
                {expTx.transaction.recipient && (
                  <div className="text-vault-text-secondary break-all">Penerima: {expTx.transaction.recipient}</div>
                )}
                <div className="text-vault-text-secondary">
                  Jumlah: {NemAddressValidator.formatMicroXem(expTx.transaction.amount || 0, 6, true)} · Biaya:{' '}
                  {NemAddressValidator.formatMicroXem(expTx.transaction.fee || 0, 6, true)}
                </div>
              </div>
            )}
          </VaultCard>

          <VaultCard className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-vault-text">Feed Blok Terbaru</div>
              <button
                type="button"
                disabled={busy || !nodeUrl}
                onClick={() => void loadLiveBlocks()}
                className="text-xs text-nem-cyan hover:underline cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Memuat…' : 'Muat Live'}
              </button>
            </div>
            {recentBlocks.length === 0 ? (
              <div className="text-xs text-vault-text-tertiary py-4 text-center">Klik "Muat Live" untuk menarik blok terbaru.</div>
            ) : (
              recentBlocks.map((b) => (
                <div key={b.height} className="flex justify-between text-xs p-2.5 rounded-lg bg-vault-surface border border-vault-border font-mono">
                  <span className="text-nem-cyan">#{b.height.toLocaleString()}</span>
                  <span className="text-vault-text-secondary">{b.transactions?.length || 0} tx</span>
                  <span className="text-vault-text-tertiary">{NemAddressValidator.formatNemTimestamp(b.timeStamp)}</span>
                </div>
              ))
            )}
          </VaultCard>
        </div>
      )}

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
