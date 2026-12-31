import React, { useState } from 'react';
import { RefreshCw, Radar, Plus, Trash2, Shield, CheckCircle2, Zap } from 'lucide-react';
import type { NemNetworkId } from '../core/types.ts';
import { useVault } from '../core/store/vaultStore.tsx';
import { ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';

export const NodesScreen: React.FC = () => {
  const v = useVault();
  const [showAdd, setShowAdd] = useState(false);
  const [nodeName, setNodeName] = useState('');
  const [nodeUrl, setNodeUrl] = useState('');
  const [nodeNet, setNodeNet] = useState<NemNetworkId>(v.preferences.selectedNetwork);
  const [error, setError] = useState('');

  const isScanning = v.syncStatus.kind === 'scanning';
  const sortedNodes = [...v.networkNodes].sort((a, b) => {
    if (a.online !== b.online) return Number(b.online) - Number(a.online);
    if (a.isTls !== b.isTls) return Number(b.isTls) - Number(a.isTls);
    return (a.latencyMs || 99999) - (b.latencyMs || 99999);
  });

  const handleAdd = async () => {
    setError('');
    const res = await v.addCustomNode(nodeName, nodeUrl, nodeNet);
    if (res.ok) {
      v.emitToast(res.message);
      setNodeName('');
      setNodeUrl('');
      setShowAdd(false);
    } else setError(res.message);
  };

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      <SectionHeader
        title="Node NIS1"
        subtitle="Sumber node: ScanXemVault (https://soeb168.github.io/ScanXemVault/)"
        trailing={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void v.discoverNodesFromScanXemVault()}
              disabled={isScanning}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-nem-cyan-dark text-nem-cyan text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Radar className="w-4 h-4" />
              <span>ScanXemVault</span>
            </button>
            <button
              type="button"
              onClick={() => void v.scanNodesAndSync(false)}
              disabled={isScanning}
              className="p-2 rounded-xl bg-nem-teal text-slate-950 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              aria-label="Pindai ulang semua node"
            >
              <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />

      {/* Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-vault-border bg-vault-card p-4">
        <img src="/assets/img_node_prism.jpg" alt="" className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none" />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-vault-text-secondary">
              {v.networkNodes.filter((n) => n.online).length}/{v.networkNodes.length} online · Blok tertinggi #
              {Math.max(0, ...v.networkNodes.map((n) => n.blockHeight)).toLocaleString()}
            </div>
            <div className="text-sm font-bold text-vault-text mt-0.5">{v.activeNode?.name || 'Belum ada node aktif'}</div>
            <a
              href="https://soeb168.github.io/ScanXemVault/"
              target="_blank"
              rel="noreferrer"
              className="inline-block text-[11px] text-nem-cyan hover:underline mt-0.5"
            >
              Sumber: soeb168.github.io/ScanXemVault ↗
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-vault-text cursor-pointer bg-vault-surface/90 px-3 py-1.5 rounded-xl border border-vault-border">
              <input
                type="checkbox"
                checked={v.preferences.autoNodeEnabled}
                onChange={(e) => v.toggleAutoNode(e.target.checked)}
                className="accent-nem-teal"
              />
              <span>Auto-Select Node</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-nem-teal cursor-pointer bg-nem-teal-dark/70 px-3 py-1.5 rounded-xl border border-nem-teal/40">
              <input
                type="checkbox"
                checked={v.preferences.autoFollowSupernode}
                onChange={(e) => v.toggleAutoFollowSupernode(e.target.checked)}
                className="accent-nem-teal"
              />
              <Zap className="w-3.5 h-3.5" />
              <span>Auto Ikut Supernode</span>
            </label>
            <button
              type="button"
              disabled={isScanning}
              onClick={() => void v.autoJoinBestSupernode(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-nem-teal text-slate-950 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Ikuti Terbaik</span>
            </button>
          </div>
        </div>
      </div>

      {/* Network toggle & Add button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-vault-card border border-vault-border rounded-xl">
          {(['MAINNET', 'TESTNET'] as NemNetworkId[]).map((net) => (
            <button
              key={net}
              type="button"
              onClick={() => v.selectNetwork(net)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                v.preferences.selectedNetwork === net ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary'
              }`}
            >
              {net}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated text-xs font-semibold text-vault-text cursor-pointer"
        >
          <Plus className="w-4 h-4 text-nem-teal" />
          <span>Tambah Node</span>
        </button>
      </div>

      {/* Node list */}
      <div className="space-y-2">
        {sortedNodes.map((n) => {
          const isSelected = n.url === v.preferences.activeNodeUrl;
          return (
            <VaultCard
              key={n.url}
              onClick={() => v.selectNode(n.url)}
              className={`flex items-center justify-between gap-3 ${isSelected ? 'border-nem-teal bg-nem-teal-dark/25' : ''}`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-vault-text truncate">{n.name}</span>
                  {isSelected && <CheckCircle2 className="w-4 h-4 text-nem-teal shrink-0" />}
                  {n.isTls && <Shield className="w-3.5 h-3.5 text-nem-cyan shrink-0" />}
                </div>
                <div className="text-[11px] font-mono text-vault-text-secondary truncate mt-0.5">{n.url}</div>
                <div className="text-[11px] text-vault-text-tertiary mt-0.5">
                  {n.region} · {n.online ? `Blok #${n.blockHeight.toLocaleString()}` : n.statusMessage}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right">
                  <div className={`text-xs font-mono font-bold tabular-nums ${n.online ? 'text-nem-teal' : 'text-vault-error'}`}>
                    {n.online ? `${n.latencyMs}ms` : 'Offline'}
                  </div>
                  <div className="text-[10px] text-vault-text-tertiary">{n.isTls ? 'TLS' : 'HTTP'}</div>
                </div>
                {n.isCustom && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      v.deleteCustomNode(n.url);
                    }}
                    className="p-1.5 text-vault-error hover:bg-vault-error-bg rounded-lg cursor-pointer"
                    aria-label="Hapus node"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </VaultCard>
          );
        })}
      </div>

      <ModalSheet open={showAdd} title="Tambah Node NIS1 Kustom" onClose={() => setShowAdd(false)}>
        <div className="space-y-3">
          <input
            value={nodeName}
            onChange={(e) => setNodeName(e.target.value)}
            placeholder="Nama node (mis: Supernode Saya)"
            className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm text-vault-text focus:outline-none focus:border-nem-teal"
          />
          <input
            value={nodeUrl}
            onChange={(e) => setNodeUrl(e.target.value)}
            placeholder="https://node.contoh.com:7891"
            className="w-full px-3.5 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
          />
          <div className="flex gap-2">
            {(['MAINNET', 'TESTNET'] as NemNetworkId[]).map((net) => (
              <button
                key={net}
                type="button"
                onClick={() => setNodeNet(net)}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                  nodeNet === net ? 'bg-nem-teal text-slate-950 border-nem-teal' : 'bg-vault-card border-vault-border text-vault-text'
                }`}
              >
                {net}
              </button>
            ))}
          </div>
          {error && <div className="text-xs text-vault-error">{error}</div>}
          <button
            type="button"
            onClick={handleAdd}
            className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm cursor-pointer"
          >
            Simpan & Uji Node
          </button>
        </div>
      </ModalSheet>
    </div>
  );
};
