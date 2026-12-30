import React, { useState } from 'react';
import {
  ArrowLeft,
  Plus,
  RefreshCw,
  Trash2,
  Activity,
  ToggleLeft,
  ToggleRight,
} from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';

export const PayoutScreen: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    payoutRules,
    preferences,
    activeNode,
    activeWallet,
    addPayoutRule,
    togglePayoutAutoSync,
    deletePayoutRule,
    syncPayoutRulesNow,
    toggleParallelSync,
    setSyncIntervalSeconds,
    emitToast,
  } = useVault();

  const [addOpen, setAddOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [nodeUrl, setNodeUrl] = useState(activeNode?.url || '');
  const [nodeName, setNodeName] = useState(activeNode?.name || '');
  const [payoutAddr, setPayoutAddr] = useState(activeWallet?.address || '');
  const [minXem, setMinXem] = useState('10');
  const [endpointUrl, setEndpointUrl] = useState('');

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncPayoutRulesNow();
    } finally {
      setSyncing(false);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAddr = NemAddressValidator.normalizeAddress(payoutAddr);
    if (!NemAddressValidator.detectNetwork(cleanAddr)) {
      emitToast('Alamat payout NEM tidak valid.');
      return;
    }
    const min = Math.max(0.1, Number.parseFloat(minXem) || 1);
    addPayoutRule(
      nodeUrl.trim() || activeNode?.url || '',
      nodeName.trim() || activeNode?.name || 'Node Payout',
      cleanAddr,
      min,
      endpointUrl.trim(),
    );
    setAddOpen(false);
    setEndpointUrl('');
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
            title="Otomasi Payout & Sync"
            subtitle="Pantau endpoint node supernode & interval sinkronisasi"
            trailing={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void handleSync()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-vault-elevated border border-vault-border text-xs font-medium text-vault-text hover:border-nem-teal/50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>Ping</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNodeUrl(activeNode?.url || '');
                    setNodeName(activeNode?.name || '');
                    setPayoutAddr(activeWallet?.address || '');
                    setAddOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-nem-teal text-slate-950 font-semibold text-xs hover:opacity-90 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Aturan</span>
                </button>
              </div>
            }
          />
        </div>
      </div>

      {/* Sync Engine Preferences */}
      <VaultCard className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-vault-text">Sinkronisasi Paralel Cepat</p>
            <p className="text-xs text-vault-text-secondary">
              Pindai semua node NIS1 secara serentak untuk menemukan latensi terendah.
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

        <div className="pt-3 border-t border-vault-border space-y-2">
          <div className="flex items-center justify-between text-xs">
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
      </VaultCard>

      {/* Rules list */}
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-vault-text-tertiary px-1">
          Aturan Monitor Payout ({payoutRules.length})
        </p>

        {payoutRules.length === 0 ? (
          <VaultCard className="text-center py-8 space-y-2">
            <Activity className="w-8 h-8 text-vault-text-tertiary mx-auto" />
            <p className="text-sm font-medium text-vault-text">Belum ada aturan payout</p>
            <p className="text-xs text-vault-text-secondary max-w-xs mx-auto">
              Tambahkan node atau endpoint payout harvesting untuk memantau status online dan latensinya.
            </p>
          </VaultCard>
        ) : (
          payoutRules.map((r) => (
            <VaultCard key={r.id}>
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-vault-text truncate">{r.nodeName}</p>
                    <p className="text-[11px] font-mono text-vault-text-tertiary truncate">
                      {r.payoutEndpointUrl || r.nodeUrl}
                    </p>
                    <p className="text-xs text-vault-text-secondary mt-1">
                      Tujuan: <span className="font-mono">{NemAddressValidator.shortenAddress(r.payoutAddress)}</span>
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <span
                      className={`text-xs font-semibold ${
                        r.lastPingCode >= 200 && r.lastPingCode < 400
                          ? 'text-nem-teal'
                          : r.lastCheckedMs > 0
                            ? 'text-nem-amber'
                            : 'text-vault-text-tertiary'
                      }`}
                    >
                      {r.statusLabel}
                    </span>
                    <p className="text-[11px] text-vault-text-tertiary tabular-nums">
                      Min {NemAddressValidator.formatMicroXem(r.minThresholdMicro)} XEM
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-vault-border">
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
            </VaultCard>
          ))
        )}
      </div>

      <ModalSheet
        open={addOpen}
        title="Tambah Aturan Payout"
        subtitle="Pantau endpoint node atau URL supernode Anda"
        onClose={() => setAddOpen(false)}
      >
        <form onSubmit={handleAdd} className="space-y-3.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-vault-text-secondary block">Nama Node / Label</label>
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
              onChange={(e) => setNodeUrl(e.target.value)}
              placeholder="https://arasio.tsvr.net:7891"
              required
              className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-vault-text-secondary block">Alamat Payout XEM</label>
            <input
              type="text"
              value={payoutAddr}
              onChange={(e) => setPayoutAddr(e.target.value)}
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
              <label className="text-xs font-medium text-vault-text-secondary block">Endpoint Ping (Opsional)</label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2.5 rounded-xl bg-vault-card border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-semibold text-sm hover:opacity-90 cursor-pointer"
          >
            Simpan Aturan
          </button>
        </form>
      </ModalSheet>
    </div>
  );
};
