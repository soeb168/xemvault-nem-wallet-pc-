import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Coins,
  Plus,
  QrCode,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  AlertTriangle,
  FlaskConical,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';
import { generateQrDataUrl } from '../core/network/marketAndUtils.ts';

type SymbolNetwork = 'MAINNET' | 'TESTNET';

interface XymWalletEntry {
  address: string;
  label: string;
  network: SymbolNetwork;
  balanceMicroXym: string;
  importance: string;
  height: number;
  nodeUrl: string;
  latencyMs: number;
  accountFound: boolean;
  mosaicId: string;
  transactions: Array<{ hash: string; type: number; height: string; amountMicro: string; timestamp: string }>;
  syncedAtMs: number;
}

interface SymbolMarket {
  xymUsdPrice: number;
  xymChange24h: number;
  xemUsdPrice: number;
  xemToXymRate?: number;
  xymToXemRate: number;
  source: string;
  fetchedAtMs: number;
}

interface SymbolNodeInfo {
  url: string;
  name: string;
  network: SymbolNetwork;
  isTls: boolean;
}

const XYM_STORAGE_KEY = 'xemvault.xym.wallets.v1';

function formatSymbolAddress(addr: string): string {
  const clean = addr.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const parts: string[] = [];
  for (let i = 0; i < clean.length; i += 6) {
    parts.push(clean.slice(i, i + 6));
  }
  return parts.join('-');
}

function formatMicroXym(raw: string): string {
  try {
    const n = BigInt(raw || '0');
    const whole = n / 1_000_000n;
    const frac = (n % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
    const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return frac ? `${wholeStr}.${frac}` : wholeStr;
  } catch {
    return '0';
  }
}

function loadSavedWallets(): XymWalletEntry[] {
  try {
    const raw = localStorage.getItem(XYM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveWallets(list: XymWalletEntry[]) {
  try {
    localStorage.setItem(XYM_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export const XymWalletScreen: React.FC<{
  onBack: () => void;
  onOpenSwap: (senderXymAddr?: string) => void;
  onNotify: (msg: string) => void;
}> = ({ onBack, onOpenSwap, onNotify }) => {
  const [network, setNetwork] = useState<SymbolNetwork>('MAINNET');
  const [wallets, setWallets] = useState<XymWalletEntry[]>(() => loadSavedWallets());
  const [selectedAddr, setSelectedAddr] = useState<string | null>(() => loadSavedWallets()[0]?.address ?? null);
  const [market, setMarket] = useState<SymbolMarket | null>(null);
  const [nodes, setNodes] = useState<SymbolNodeInfo[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');

  // Add wallet modal
  const [addOpen, setAddOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newAddr, setNewAddr] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addErr, setAddErr] = useState('');

  // Receive QR modal
  const [qrOpen, setQrOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState('');

  // Node list modal
  const [nodesOpen, setNodesOpen] = useState(false);

  const visibleWallets = wallets.filter((w) => w.network === network);
  const activeWallet =
    visibleWallets.find((w) => w.address === selectedAddr) || visibleWallets[0] || null;

  const refreshMarket = useCallback(async () => {
    try {
      const resp = await fetch('/api/symbol/market');
      if (!resp.ok) return;
      const data = (await resp.json()) as SymbolMarket;
      if (data.xymUsdPrice > 0) setMarket(data);
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshNodes = useCallback(async (net: SymbolNetwork) => {
    try {
      const resp = await fetch(`/api/symbol/nodes?network=${net}`);
      if (!resp.ok) return;
      const data = (await resp.json()) as { nodes?: SymbolNodeInfo[] };
      if (Array.isArray(data.nodes)) setNodes(data.nodes);
    } catch {
      // ignore
    }
  }, []);

  const syncWalletAccount = useCallback(
    async (addr: string, net: SymbolNetwork, label: string, silent = false) => {
      if (!silent) {
        setSyncing(true);
        setError('');
      }
      try {
        const resp = await fetch('/api/symbol/account', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: addr, network: net }),
        });
        const data = (await resp.json()) as XymWalletEntry & { error?: string };
        if (!resp.ok) {
          throw new Error(data.error || 'Gagal sinkron akun Symbol.');
        }
        const entry: XymWalletEntry = {
          ...data,
          label,
        };
        setWallets((prev) => {
          const exists = prev.some((w) => w.address === entry.address);
          const next = exists ? prev.map((w) => (w.address === entry.address ? entry : w)) : [entry, ...prev];
          saveWallets(next);
          return next;
        });
        if (!silent) onNotify(`Saldo XYM diperbarui (${label})`);
        return entry;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan akun Symbol';
        if (!silent) setError(msg);
        throw err;
      } finally {
        if (!silent) setSyncing(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    void refreshMarket();
    void refreshNodes(network);
  }, [network, refreshMarket, refreshNodes]);

  useEffect(() => {
    if (!qrOpen || !activeWallet) {
      setQrUrl('');
      return;
    }
    const payload = JSON.stringify({
      v: 3,
      type: 2,
      network_id: activeWallet.network === 'TESTNET' ? 152 : 104,
      chain_id: activeWallet.network === 'TESTNET' ? '49D6E1CE276A85B70EAFE52349AACCA389302E7A9754BCF1221E79494FC665A4' : '57F7DA205008026C776CB6AED843393F04CD458E0AA2D9F1D5F31A402072B2D6',
      data: {
        addr: activeWallet.address,
        name: activeWallet.label,
      },
    });
    void generateQrDataUrl(payload, 260).then(setQrUrl).catch(() => setQrUrl(''));
  }, [qrOpen, activeWallet]);

  const handleAddWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddErr('');
    const clean = newAddr.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[NT][A-Z2-7]{38}$/.test(clean)) {
      setAddErr('Alamat Symbol (XYM) harus 39 karakter Base32 diawali N (Mainnet) atau T (Testnet).');
      return;
    }
    const net: SymbolNetwork = clean.startsWith('T') ? 'TESTNET' : 'MAINNET';
    const label = newLabel.trim() || `Wallet XYM ${clean.slice(0, 6)}`;
    setAddBusy(true);
    try {
      await syncWalletAccount(clean, net, label, false);
      setNetwork(net);
      setSelectedAddr(clean);
      setAddOpen(false);
      setNewAddr('');
      setNewLabel('');
    } catch (err) {
      setAddErr(err instanceof Error ? err.message : 'Gagal memverifikasi alamat di node Symbol.');
    } finally {
      setAddBusy(false);
    }
  };

  const handleDeleteWallet = (addr: string) => {
    setWallets((prev) => {
      const next = prev.filter((w) => w.address !== addr);
      saveWallets(next);
      return next;
    });
    if (selectedAddr === addr) setSelectedAddr(null);
    onNotify('Alamat XYM dihapus dari daftar pantau.');
  };

  const xymBalanceFloat = activeWallet ? Number(BigInt(activeWallet.balanceMicroXym || '0')) / 1_000_000 : 0;
  const xymUsdTotal = market ? xymBalanceFloat * market.xymUsdPrice : 0;
  const isUp = (market?.xymChange24h ?? 0) >= 0;

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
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
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg font-extrabold text-vault-text tracking-tight">Wallet XYM (Symbol)</h1>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-nem-gold-dark border border-nem-gold/40 text-nem-gold text-[10px] font-bold uppercase tracking-wider">
              <FlaskConical className="w-3 h-3" />
              BETA
            </span>
          </div>
          <p className="text-xs text-vault-text-secondary">
            Pantau saldo & transaksi Symbol (XYM) on-chain secara real-time (Watch-Only aman)
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAddErr('');
            setAddOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Tambah XYM</span>
        </button>
      </div>

      {/* BETA Security Notice */}
      <div className="p-3 rounded-2xl bg-nem-gold-dark/40 border border-nem-gold/35 flex items-start gap-2.5 text-xs text-vault-text-secondary">
        <ShieldCheck className="w-4 h-4 text-nem-gold shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-nem-gold">Mode BETA (Non-Custodial Watch-Only):</strong> Tidak ada private key Symbol
          yang diminta atau disimpan. Anda dapat memantau saldo langsung dari node HTTPS Symbol, menerima XYM lewat QR,
          dan menghitung estimasi <strong>Swap XYM → XEM</strong>.
        </p>
      </div>

      {/* Network switch + live price strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 p-1 bg-vault-card border border-vault-border rounded-xl">
          {(['MAINNET', 'TESTNET'] as SymbolNetwork[]).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setNetwork(n)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                network === n ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
              }`}
            >
              {n}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {market && (
            <div className="px-3 py-1.5 rounded-xl bg-vault-card border border-vault-border text-xs font-mono flex items-center gap-2">
              <span className="text-vault-text-secondary">XYM:</span>
              <span className="font-bold text-vault-text">${market.xymUsdPrice.toFixed(5)}</span>
              <span className={`inline-flex items-center gap-0.5 ${isUp ? 'text-nem-teal' : 'text-vault-error'}`}>
                {isUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {isUp ? '+' : ''}
                {market.xymChange24h.toFixed(2)}%
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setNodesOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text hover:bg-vault-elevated cursor-pointer"
          >
            <Server className="w-3.5 h-3.5 text-nem-cyan" />
            <span>{nodes.length} Node SSL</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-vault-error-bg border border-vault-error/30 text-xs text-vault-error flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Active Wallet Balance Hero */}
      {activeWallet ? (
        <div className="relative overflow-hidden rounded-3xl border border-nem-teal/30 bg-vault-surface p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-nem-teal-dark border border-nem-teal/40 flex items-center justify-center shrink-0">
                <Coins className="w-6 h-6 text-nem-teal animate-[spin_14s_linear_infinite]" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-vault-text truncate">{activeWallet.label}</div>
                <div className="text-[11px] font-mono text-vault-text-secondary break-all">
                  {formatSymbolAddress(activeWallet.address)}
                </div>
              </div>
            </div>
            <CopyInlineButton value={activeWallet.address} label="Salin Alamat" onCopied={onNotify} />
          </div>

          <div>
            <div className="text-xs text-vault-text-secondary">Saldo Symbol On-Chain ({activeWallet.network})</div>
            <div className="text-3xl sm:text-4xl font-bold font-mono tabular-nums text-vault-text mt-0.5">
              {formatMicroXym(activeWallet.balanceMicroXym)} <span className="text-lg text-nem-teal">XYM</span>
            </div>
            {market && (
              <div className="text-xs font-mono text-vault-text-secondary mt-1">
                ≈ ${xymUsdTotal.toFixed(2)} USD · 1 XYM ≈ {market.xymToXemRate.toFixed(4)} XEM ({market.source})
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-vault-border text-[11px]">
            <div>
              <span className="text-vault-text-tertiary block">Blok Symbol</span>
              <span className="font-mono font-semibold text-vault-text">
                {activeWallet.height > 0 ? `#${activeWallet.height.toLocaleString()}` : '—'}
              </span>
            </div>
            <div>
              <span className="text-vault-text-tertiary block">Latensi Node</span>
              <span className="font-mono font-semibold text-nem-teal">{activeWallet.latencyMs}ms</span>
            </div>
            <div>
              <span className="text-vault-text-tertiary block">Mosaic ID</span>
              <span className="font-mono font-semibold text-vault-text truncate block">{activeWallet.mosaicId}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={syncing}
              onClick={() => void syncWalletAccount(activeWallet.address, activeWallet.network, activeWallet.label)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-vault-card border border-vault-border text-xs font-semibold text-vault-text hover:bg-vault-elevated disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Menyinkron…' : 'Sinkron Live'}</span>
            </button>
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-vault-card border border-nem-cyan/40 text-xs font-semibold text-nem-cyan hover:bg-nem-cyan-dark cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Terima XYM (QR)</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenSwap(activeWallet.address)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold hover:opacity-90 cursor-pointer"
            >
              <span>Swap XYM</span>
              <ArrowRight className="w-3.5 h-3.5" />
              <span>XEM (BETA)</span>
            </button>
          </div>
        </div>
      ) : (
        <VaultCard className="text-center py-10 space-y-3 border-nem-teal/25">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-nem-teal-dark border border-nem-teal/40 flex items-center justify-center">
            <Coins className="w-8 h-8 text-nem-teal" />
          </div>
          <p className="text-sm font-bold text-vault-text">Belum ada alamat Wallet XYM ({network})</p>
          <p className="text-xs text-vault-text-secondary max-w-sm mx-auto">
            Tambahkan alamat publik Symbol (39 karakter Base32 diawali {network === 'TESTNET' ? 'T' : 'N'}) untuk memantau
            saldo & riwayat transaksi secara real-time tanpa memasukkan private key.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setAddErr('');
                setAddOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-nem-teal text-slate-950 text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Alamat XYM</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenSwap()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-vault-card border border-nem-teal/40 text-nem-teal text-xs font-semibold cursor-pointer"
            >
              <span>Buka Swap XYM → XEM</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </VaultCard>
      )}

      {/* Saved XYM wallets list */}
      {visibleWallets.length > 0 && (
        <div className="space-y-2">
          <SectionHeader title="Daftar Alamat XYM" subtitle={`${visibleWallets.length} alamat tersimpan di ${network}`} />
          <div className="space-y-2">
            {visibleWallets.map((w) => {
              const isSelected = activeWallet?.address === w.address;
              return (
                <div
                  key={w.address}
                  className={`p-3 rounded-2xl bg-vault-card border flex items-center justify-between gap-3 ${
                    isSelected ? 'border-nem-teal/60 bg-vault-elevated/60' : 'border-vault-border'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedAddr(w.address)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="text-xs font-bold text-vault-text truncate">{w.label}</div>
                    <div className="text-[11px] font-mono text-vault-text-secondary truncate">
                      {formatSymbolAddress(w.address)}
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-mono font-bold text-nem-teal tabular-nums">
                      {formatMicroXym(w.balanceMicroXym)} XYM
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteWallet(w.address)}
                      className="p-1.5 rounded-lg bg-vault-surface border border-vault-border text-vault-error hover:bg-vault-error-bg cursor-pointer"
                      aria-label="Hapus alamat XYM"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Transactions */}
      {activeWallet && (
        <div className="space-y-2">
          <SectionHeader title="Riwayat Transaksi Symbol" subtitle={`Sinkron dari ${activeWallet.nodeUrl}`} />
          {activeWallet.transactions.length === 0 ? (
            <VaultCard className="text-center py-6 text-xs text-vault-text-tertiary">
              {activeWallet.accountFound
                ? 'Belum ada transaksi terkonfirmasi pada akun ini.'
                : 'Akun belum memiliki aktivitas on-chain pada jaringan ini (saldo 0 XYM).'}
            </VaultCard>
          ) : (
            <div className="space-y-2">
              {activeWallet.transactions.map((tx) => (
                <div
                  key={tx.hash}
                  className="p-3 rounded-2xl bg-vault-card border border-vault-border flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-vault-text truncate">
                      TX #{tx.height} · Tipe {tx.type}
                    </div>
                    <div className="text-[11px] font-mono text-vault-text-secondary truncate">{tx.hash}</div>
                  </div>
                  <div className="text-xs font-mono font-bold text-nem-teal shrink-0">
                    {formatMicroXym(tx.amountMicro)} XYM
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add Wallet Modal */}
      <ModalSheet
        open={addOpen}
        title="Tambah Alamat Wallet XYM (Watch-Only)"
        subtitle="Hanya alamat publik — tidak meminta private key."
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={handleAddWallet} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs text-vault-text-secondary block">Label Wallet</label>
            <input
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Contoh: Symbol Utama"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-bg border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-vault-text-secondary block">Alamat Symbol (39 karakter Base32)</label>
            <input
              value={newAddr}
              onChange={(e) => {
                setNewAddr(e.target.value);
                setAddErr('');
              }}
              placeholder={network === 'TESTNET' ? 'TB...' : 'NA... / NB... / NC... / ND...'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-bg border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          {addErr && <p className="text-xs text-vault-error">{addErr}</p>}
          <button
            type="submit"
            disabled={addBusy || !newAddr.trim()}
            className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {addBusy ? 'Memverifikasi di Node Symbol…' : 'Simpan & Sinkron Saldo'}
          </button>
        </form>
      </ModalSheet>

      {/* Receive QR Modal */}
      <ModalSheet
        open={qrOpen}
        title="Terima XYM (Symbol QR)"
        subtitle={activeWallet ? activeWallet.label : undefined}
        onClose={() => setQrOpen(false)}
        maxWidthClass="max-w-sm"
      >
        {activeWallet && (
          <div className="space-y-3 text-center">
            <div className="p-4 rounded-2xl bg-white border border-vault-border inline-block mx-auto">
              {qrUrl ? <img src={qrUrl} alt="QR Symbol XYM" className="w-56 h-56 object-contain" /> : <div className="w-56 h-56 flex items-center justify-center text-xs text-slate-500">Membuat QR…</div>}
            </div>
            <p className="text-xs font-mono text-vault-text break-all bg-vault-card border border-vault-border rounded-xl p-2.5">
              {formatSymbolAddress(activeWallet.address)}
            </p>
            <CopyInlineButton value={activeWallet.address} label="Salin Alamat XYM" onCopied={onNotify} />
          </div>
        )}
      </ModalSheet>

      {/* Nodes List Modal */}
      <ModalSheet open={nodesOpen} title={`Node Symbol SSL (${network})`} onClose={() => setNodesOpen(false)}>
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {nodes.map((n) => (
            <div key={n.url} className="p-3 rounded-xl bg-vault-card border border-vault-border">
              <div className="text-xs font-bold text-vault-text">{n.name}</div>
              <div className="text-[11px] font-mono text-vault-text-secondary break-all">{n.url}</div>
            </div>
          ))}
        </div>
      </ModalSheet>
    </div>
  );
};
