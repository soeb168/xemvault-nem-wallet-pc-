import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Plus,
  RefreshCw,
  Trash2,
  Activity,
  ToggleLeft,
  ToggleRight,
  Server,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Zap,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';

function formatRelativeCheck(ms: number): string {
  if (!ms) return 'Belum diperiksa';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  return new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export const PayoutScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    payoutRules,
    networkNodes,
    preferences,
    activeNode,
    activeWallet,
    addPayoutRule,
    togglePayoutAutoSync,
    deletePayoutRule,
    syncPayoutRulesNow,
    toggleParallelSync,
    toggleAutoFollowSupernode,
    autoJoinBestSupernode,
    setSyncIntervalSeconds,
    discoverNodesFromNemscan,
  } = useVault();

  const [addOpen, setAddOpen] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [joiningAuto, setJoiningAuto] = useState(false);
  const [refreshingNodes, setRefreshingNodes] = useState(false);
  const [nodeUrl, setNodeUrl] = useState(activeNode?.url || '');
  const [nodeName, setNodeName] = useState(activeNode?.name || '');
  const [payoutAddr, setPayoutAddr] = useState(activeWallet?.address || '');
  const [minXem, setMinXem] = useState('10');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [formError, setFormError] = useState('');

  const sortedNodes = useMemo(
    () =>
      [...networkNodes].sort((a, b) => {
        if (a.online !== b.online) return Number(b.online) - Number(a.online);
        if (a.isTls !== b.isTls) return Number(b.isTls) - Number(a.isTls);
        return (a.latencyMs || 99999) - (b.latencyMs || 99999);
      }),
    [networkNodes],
  );

  const onlineRuleCount = payoutRules.filter((r) => r.lastPingCode >= 200 && r.lastPingCode < 400).length;
  const totalRewardMicro = payoutRules.reduce((sum, r) => sum + (r.trackedRewardMicro || 0), 0);

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      await syncPayoutRulesNow();
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncOne = async (id: number) => {
    setSyncingId(id);
    try {
      await syncPayoutRulesNow(id);
    } finally {
      setSyncingId(null);
    }
  };

  const handleRefreshNemscan = async () => {
    setRefreshingNodes(true);
    try {
      await discoverNodesFromNemscan();
    } finally {
      setRefreshingNodes(false);
    }
  };

  const handleAutoJoinNow = async () => {
    setJoiningAuto(true);
    try {
      await autoJoinBestSupernode(false);
    } finally {
      setJoiningAuto(false);
    }
  };

  const handlePickNode = (url: string) => {
    const chosen = sortedNodes.find((n) => n.url === url);
    if (!chosen) return;
    setNodeUrl(chosen.url);
    setNodeName(chosen.name);
    setFormError('');
  };

  const openAddModal = () => {
    setNodeUrl(activeNode?.url || sortedNodes[0]?.url || 'https://nem09.symbol-node.com:7891');
    setNodeName(activeNode?.name || sortedNodes[0]?.name || 'Supernode Utama');
    setPayoutAddr(activeWallet?.address || '');
    setEndpointUrl('');
    setFormError('');
    setAddOpen(true);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const cleanAddr = NemAddressValidator.normalizeAddress(payoutAddr);
    if (!NemAddressValidator.detectNetwork(cleanAddr)) {
      setFormError('Alamat payout NEM tidak valid (harus 40 karakter Base32 diawali N atau T).');
      return;
    }
    const targetUrl = nodeUrl.trim() || activeNode?.url || '';
    const min = Math.max(0.1, Number.parseFloat(minXem) || 1);
    const result = addPayoutRule(
      targetUrl,
      nodeName.trim() || activeNode?.name || 'Supernode Payout',
      cleanAddr,
      min,
      endpointUrl.trim(),
    );
    if (!result.ok) {
      setFormError(result.message);
      return;
    }
    setAddOpen(false);
    setEndpointUrl('');
    if (result.id) {
      setSyncingId(result.id);
      void syncPayoutRulesNow(result.id, false).finally(() => setSyncingId(null));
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
          <SectionHeader
            title="Supernode & Payout Monitor"
            subtitle="Pantau status node NIS1, reward harvesting & endpoint payout"
            trailing={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={syncingAll || payoutRules.length === 0}
                  onClick={() => void handleSyncAll()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-elevated border border-vault-border text-xs font-medium text-vault-text hover:border-nem-teal/50 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                  <span>Ping Semua</span>
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Supernode</span>
                </button>
              </div>
            }
          />
        </div>
      </div>

      {/* Animated SUPERNODE Joined Status Banner */}
      {(onlineRuleCount > 0 || (activeNode?.online && preferences.autoFollowSupernode)) && (
        <div className="p-4 rounded-2xl bg-nem-teal-dark/35 border border-nem-teal/45 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-10 h-10 rounded-xl bg-nem-teal-dark border border-nem-teal/40 flex items-center justify-center shrink-0">
              <span className="animate-ping absolute inline-flex h-7 w-7 rounded-full bg-nem-teal/25" />
              <Zap className="relative w-5 h-5 text-nem-teal" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-nem-teal">Berhasil Terhubung &amp; Mengikuti</span>
                <span className="supernode-text-animated text-sm sm:text-base font-extrabold tracking-widest">
                  SUPERNODE
                </span>
              </div>
              <div className="text-[11px] text-vault-text-secondary truncate mt-0.5">
                {activeNode?.name || payoutRules.find((r) => r.lastPingCode >= 200 && r.lastPingCode < 400)?.nodeName || 'Node NIS1 Aktif'}
                {activeNode?.online ? ` · ${activeNode.latencyMs}ms · Blok #${activeNode.blockHeight.toLocaleString()}` : ''}
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-nem-teal-dark border border-nem-teal/40 text-[11px] font-bold text-nem-teal shrink-0">
            <span className="w-2 h-2 rounded-full bg-nem-teal animate-pulse" />
            AKTIF
          </span>
        </div>
      )}

      {/* Supernode Overview Stats */}
      <div className="grid grid-cols-3 gap-2.5">
        <VaultCard className="space-y-1">
          <p className="text-[11px] text-vault-text-tertiary">Total Supernode</p>
          <p className="text-xl font-bold font-mono tabular-nums text-vault-text">{payoutRules.length}</p>
        </VaultCard>
        <VaultCard className="space-y-1">
          <p className="text-[11px] text-vault-text-tertiary">Online</p>
          <p className={`text-xl font-bold font-mono tabular-nums ${onlineRuleCount > 0 ? 'text-nem-teal' : 'text-vault-text-secondary'}`}>
            {onlineRuleCount}/{payoutRules.length}
          </p>
        </VaultCard>
        <VaultCard className="space-y-1">
          <p className="text-[11px] text-vault-text-tertiary">Reward Terlacak</p>
          <p className="text-xl font-bold font-mono tabular-nums text-nem-cyan">
            {NemAddressValidator.formatMicroXem(totalRewardMicro, 2)} <span className="text-xs font-normal">XEM</span>
          </p>
        </VaultCard>
      </div>

      {/* Auto Ikut Supernode Card */}
      <VaultCard className={`space-y-3 ${preferences.autoFollowSupernode ? 'border-nem-teal/40' : ''}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Zap className="w-4 h-4 text-nem-teal shrink-0" />
              <p className="text-sm font-bold text-vault-text">
                Auto Ikut{' '}
                {preferences.autoFollowSupernode && activeNode?.online ? (
                  <span className="supernode-text-animated font-extrabold tracking-wide">SUPERNODE</span>
                ) : (
                  'Supernode'
                )}
              </p>
              <span
                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md border ${
                  preferences.autoFollowSupernode
                    ? 'bg-nem-teal-dark/70 border-nem-teal/40 text-nem-teal'
                    : 'bg-vault-surface border-vault-border text-vault-text-tertiary'
                }`}
              >
                {preferences.autoFollowSupernode ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>
            <p className="text-xs text-vault-text-secondary">
              Otomatis memilih, mengikuti, dan memantau supernode HTTPS/TLS terbaik & tercepat dari nemscan.io saat node sebelumnya melambat atau offline.
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggleAutoFollowSupernode(!preferences.autoFollowSupernode)}
            className="text-nem-teal cursor-pointer shrink-0"
            aria-label="Toggle Auto Ikut Supernode"
          >
            {preferences.autoFollowSupernode ? (
              <ToggleRight className="w-9 h-9" />
            ) : (
              <ToggleLeft className="w-9 h-9 text-vault-text-tertiary" />
            )}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-vault-border">
          <div className="text-[11px] text-vault-text-secondary min-w-0 truncate">
            Supernode aktif:{' '}
            <span className="font-semibold text-vault-text">{activeNode?.name || 'Belum ada'}</span>
            {activeNode?.online ? (
              <span className="font-mono text-nem-teal"> · {activeNode.latencyMs}ms</span>
            ) : null}
          </div>
          <button
            type="button"
            disabled={joiningAuto}
            onClick={() => void handleAutoJoinNow()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-nem-teal text-slate-950 text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            <Zap className={`w-3.5 h-3.5 ${joiningAuto ? 'animate-pulse' : ''}`} />
            <span>{joiningAuto ? 'Mencari…' : 'Ikuti Supernode Terbaik'}</span>
          </button>
        </div>
      </VaultCard>

      {/* Sync Engine Preferences */}
      <VaultCard className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-vault-text">Sinkronisasi Paralel Cepat</p>
            <p className="text-xs text-vault-text-secondary">
              Pindai semua node NIS1 secara serentak untuk menemukan latensi terendah & tinggi blok terbaru.
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggleParallelSync(!preferences.highSpeedParallelSync)}
            className="text-nem-teal cursor-pointer shrink-0"
            aria-label="Toggle parallel sync"
          >
            {preferences.highSpeedParallelSync ? (
              <ToggleRight className="w-9 h-9" />
            ) : (
              <ToggleLeft className="w-9 h-9 text-vault-text-tertiary" />
            )}
          </button>
        </div>

        <div className="pt-3 border-t border-vault-border flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center gap-3 text-xs">
              <span className="text-vault-text-secondary">Interval Auto-Sync</span>
              <span className="font-mono font-semibold text-vault-text">{preferences.syncIntervalSeconds} detik</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[30, 60, 120, 300, 600].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSyncIntervalSeconds(sec)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer ${
                    preferences.syncIntervalSeconds === sec
                      ? 'bg-nem-teal text-slate-950 border-nem-teal font-semibold'
                      : 'bg-vault-elevated text-vault-text-secondary border-vault-border hover:text-vault-text'
                  }`}
                >
                  {sec >= 60 ? `${sec / 60}m` : `${sec}d`}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={refreshingNodes}
            onClick={() => void handleRefreshNemscan()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-medium text-nem-cyan hover:border-nem-cyan/50 cursor-pointer disabled:opacity-50"
          >
            <Server className={`w-3.5 h-3.5 ${refreshingNodes ? 'animate-pulse' : ''}`} />
            <span>{refreshingNodes ? 'Memuat Node…' : 'Muat Node nemscan.io'}</span>
          </button>
        </div>
      </VaultCard>

      {/* Rules list */}
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary px-1">
          Daftar Monitor Supernode & Payout ({payoutRules.length})
        </p>

        {payoutRules.length === 0 ? (
          <VaultCard className="text-center py-8 space-y-3">
            <Activity className="w-8 h-8 text-vault-text-tertiary mx-auto" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-vault-text">Belum ada supernode yang dipantau</p>
              <p className="text-xs text-vault-text-secondary max-w-sm mx-auto">
                Tambahkan node NIS1 dari nemscan.io atau endpoint payout harvesting untuk memantau status online, tinggi blok, dan akumulasi reward XEM.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Supernode Pertama</span>
            </button>
          </VaultCard>
        ) : (
          payoutRules.map((r) => {
            const isOnline = r.lastPingCode >= 200 && r.lastPingCode < 400;
            const isTls = (r.payoutEndpointUrl || r.nodeUrl).toLowerCase().startsWith('https://');
            const progressPct =
              r.minThresholdMicro > 0
                ? Math.min(100, Math.round(((r.trackedRewardMicro || 0) / r.minThresholdMicro) * 100))
                : 0;
            const isRowSyncing = syncingAll || syncingId === r.id;

            return (
              <VaultCard key={r.id} className={isOnline ? 'border-nem-teal/30' : r.lastCheckedMs > 0 ? 'border-nem-gold/30' : ''}>
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-vault-text truncate">{r.nodeName}</p>
                        {r.isAutoFollowed && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md border bg-nem-cyan-dark/60 border-nem-cyan/40 text-nem-cyan">
                            <Zap className="w-2.5 h-2.5" />
                            AUTO
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${
                            isTls
                              ? 'bg-nem-teal-dark/60 border-nem-teal/30 text-nem-teal'
                              : 'bg-nem-gold-dark/60 border-nem-gold/30 text-nem-gold'
                          }`}
                        >
                          {isTls ? <ShieldCheck className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          {isTls ? 'HTTPS/TLS' : 'HTTP'}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-vault-text-tertiary truncate">
                        Node: {r.nodeUrl}
                      </p>
                      {r.payoutEndpointUrl && (
                        <p className="text-[11px] font-mono text-nem-cyan truncate">
                          Endpoint: {r.payoutEndpointUrl}
                        </p>
                      )}
                      <p className="text-xs text-vault-text-secondary">
                        Alamat Payout: <span className="font-mono">{NemAddressValidator.shortenAddress(r.payoutAddress)}</span>
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          isOnline ? 'text-nem-teal' : r.lastCheckedMs > 0 ? 'text-nem-gold' : 'text-vault-text-tertiary'
                        }`}
                      >
                        {isOnline && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        <span>{r.statusLabel}</span>
                      </div>
                      <p className="text-[11px] text-vault-text-tertiary inline-flex items-center gap-1 justify-end w-full">
                        <Clock className="w-3 h-3" />
                        <span>{formatRelativeCheck(r.lastCheckedMs)}</span>
                      </p>
                    </div>
                  </div>

                  {/* Harvest reward progress toward minimum payout threshold */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-vault-text-secondary">
                        Reward Harvest:{' '}
                        <span className="font-mono font-semibold text-nem-cyan">
                          {NemAddressValidator.formatMicroXem(r.trackedRewardMicro || 0, 4)} XEM
                        </span>
                      </span>
                      <span className="text-vault-text-tertiary font-mono tabular-nums">
                        Ambang {NemAddressValidator.formatMicroXem(r.minThresholdMicro, 2)} XEM ({progressPct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-vault-surface overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${progressPct >= 100 ? 'bg-nem-teal' : 'bg-nem-cyan'}`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-vault-border">
                    <button
                      type="button"
                      onClick={() => togglePayoutAutoSync(r.id, !r.autoSyncEnabled)}
                      className="inline-flex items-center gap-2 text-xs text-vault-text-secondary hover:text-vault-text cursor-pointer"
                    >
                      {r.autoSyncEnabled ? (
                        <ToggleRight className="w-6 h-6 text-nem-teal" />
                      ) : (
                        <ToggleLeft className="w-6 h-6 text-vault-text-tertiary" />
                      )}
                      <span>{r.autoSyncEnabled ? 'Auto-sync aktif' : 'Dijeda'}</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isRowSyncing}
                        onClick={() => void handleSyncOne(r.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-vault-surface border border-vault-border text-[11px] font-medium text-vault-text hover:border-nem-teal/50 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${isRowSyncing ? 'animate-spin' : ''}`} />
                        <span>Cek</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deletePayoutRule(r.id)}
                        className="p-1.5 rounded-lg text-vault-error hover:bg-vault-error-bg cursor-pointer"
                        aria-label="Hapus aturan"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </VaultCard>
            );
          })
        )}
      </div>

      <ModalSheet
        open={addOpen}
        title="Tambah Monitor Supernode"
        subtitle="Pilih node dari nemscan.io atau masukkan URL supernode NIS1 Anda"
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={handleAdd} className="space-y-3.5">
          {sortedNodes.length > 0 && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-vault-text-secondary block">
                Pilih Cepat dari nemscan.io ({sortedNodes.length} node)
              </label>
              <select
                value={sortedNodes.some((n) => n.url === nodeUrl) ? nodeUrl : ''}
                onChange={(e) => handlePickNode(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-xs text-vault-text focus:outline-none focus:border-nem-teal"
              >
                <option value="">-- Pilih node aktif --</option>
                {sortedNodes.map((n) => (
                  <option key={n.url} value={n.url}>
                    {n.online ? '🟢' : '⚪'} {n.name} ({n.isTls ? 'SSL' : 'HTTP'}
                    {n.online && n.latencyMs > 0 ? ` · ${n.latencyMs}ms` : ''})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-medium text-vault-text-secondary block">Nama Supernode / Label</label>
            <input
              type="text"
              value={nodeName}
              onChange={(e) => setNodeName(e.target.value)}
              placeholder="Supernode Utama"
              required
              className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-vault-text-secondary block">URL Node NIS1</label>
            <input
              type="url"
              value={nodeUrl}
              onChange={(e) => {
                setNodeUrl(e.target.value);
                setFormError('');
              }}
              placeholder="https://nem09.symbol-node.com:7891"
              required
              className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-vault-text-secondary block">Alamat Payout XEM</label>
            <input
              type="text"
              value={payoutAddr}
              onChange={(e) => {
                setPayoutAddr(e.target.value);
                setFormError('');
              }}
              placeholder="NB3H..."
              required
              className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-vault-text-secondary block">Ambang Min (XEM)</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={minXem}
                onChange={(e) => setMinXem(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-vault-text-secondary block">Endpoint Payout (Opsional)</label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => {
                  setEndpointUrl(e.target.value);
                  setFormError('');
                }}
                placeholder="https://..."
                className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
          </div>

          {formError && (
            <div className="p-2.5 rounded-xl bg-vault-error-bg border border-vault-error/40 text-xs text-vault-error">
              {formError}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
          >
            Simpan & Cek Supernode
          </button>
        </form>
      </ModalSheet>
    </div>
  );
};
