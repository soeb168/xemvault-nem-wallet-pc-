import React, { useEffect, useState } from 'react';
import { Send, QrCode, Shield, CheckCircle2, AlertTriangle, Users } from 'lucide-react';
import { useVault } from '../core/store/vaultStore.tsx';
import { NemAddressValidator } from '../core/security/nemAddressValidator.ts';
import { generateQrDataUrl } from '../core/network/marketAndUtils.ts';
import { CopyInlineButton, ModalSheet, SectionHeader, VaultCard } from '../components/Common.tsx';

export const TransferScreen: React.FC<{ initialTab?: number }> = ({ initialTab = 0 }) => {
  const v = useVault();
  const [tab, setTab] = useState<number>(initialTab);

  // Send state
  const [recipient, setRecipient] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [message, setMessage] = useState('');
  const [sendResult, setSendResult] = useState<{ ok: boolean; msg: string; hash?: string } | null>(null);
  const [showContactPicker, setShowContactPicker] = useState(false);

  // Receive QR state
  const [receiveAmount, setReceiveAmount] = useState('');
  const [receiveQrUrl, setReceiveQrUrl] = useState('');

  // Offline signing state
  const [offRecipient, setOffRecipient] = useState('');
  const [offAmount, setOffAmount] = useState('');
  const [offMsg, setOffMsg] = useState('');
  const [signedDataHex, setSignedDataHex] = useState('');
  const [signedSigHex, setSignedSigHex] = useState('');
  const [offNemTime, setOffNemTime] = useState<number | null>(null);
  const [syncingTime, setSyncingTime] = useState(false);
  const [offResult, setOffResult] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    const addr = v.activeWallet?.address;
    if (!addr) {
      setReceiveQrUrl('');
      return;
    }
    const micro = NemAddressValidator.parseXemToMicro(receiveAmount) || 0;
    const payload = JSON.stringify({
      v: 2,
      type: 2,
      data: { addr, amount: micro, msg: '', name: v.activeWallet?.label || 'XemVault' },
    });
    void generateQrDataUrl(payload, 260).then(setReceiveQrUrl).catch(() => setReceiveQrUrl(''));
  }, [receiveAmount, v.activeWallet]);

  const parsedMicro = NemAddressValidator.parseXemToMicro(amountStr) || 0;
  const msgBytes = new TextEncoder().encode(message).length;
  const msgTooLong = msgBytes > 1024;
  const estFeeMicro = parsedMicro > 0 ? NemAddressValidator.calculateNis1FeeMicro(parsedMicro, message) : 50_000;

  const handleSend = async () => {
    setSendResult(null);
    const res = await v.sendXemTransfer({ recipient, amountXemStr: amountStr, message });
    setSendResult({ ok: res.ok, msg: res.message, hash: res.txHash });
    if (res.ok) {
      setAmountStr('');
      setMessage('');
    }
  };

  return (
    <div className="w-full px-2.5 sm:px-4 py-3 space-y-3.5">
      <SectionHeader title="Transfer XEM" subtitle="Biaya layanan aplikasi 0% — hanya biaya jaringan standar NEM NIS1" />

      <div className="flex gap-1 p-1 bg-vault-card border border-vault-border rounded-xl">
        {[
          { idx: 0, label: 'Kirim', icon: Send },
          { idx: 1, label: 'Terima', icon: QrCode },
          { idx: 2, label: 'Offline Sign', icon: Shield },
        ].map((item) => (
          <button
            key={item.idx}
            type="button"
            onClick={() => setTab(item.idx)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === item.idx ? 'bg-nem-teal text-slate-950' : 'text-vault-text-secondary hover:text-vault-text'
            }`}
          >
            <item.icon className="w-3.5 h-3.5" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 0 && (
        <VaultCard className="space-y-4">
          {!v.activeWallet?.hasEncryptedKey && (
            <div className="p-3 rounded-xl bg-nem-gold-dark/50 border border-nem-gold/40 text-xs text-nem-gold">
              Wallet aktif belum memiliki kunci privat (atau Watch-Only). Buat/impor wallet di Beranda untuk mengirim XEM.
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-vault-text-secondary">Alamat Penerima</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowContactPicker(true)}
                  className="inline-flex items-center gap-1 text-xs text-nem-cyan hover:underline cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" /> Kontak
                </button>
              </div>
            </div>
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="NB3HYY-XEBPMK-... (40 karakter)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-vault-text-secondary">Jumlah (XEM)</label>
              {v.activeWallet && (
                <span className="text-[11px] font-mono text-vault-text-tertiary">
                  Saldo: {NemAddressValidator.formatMicroXem(v.activeWallet.balanceMicro, 4)} XEM
                </span>
              )}
            </div>
            <input
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="0.00"
              className="w-full px-3.5 py-2.5 rounded-xl bg-vault-surface border border-vault-border text-sm font-mono text-vault-text focus:outline-none focus:border-nem-teal"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-vault-text-secondary">Pesan / Memo (Opsional, max 1024 byte)</label>
              <span className={`text-[11px] font-mono ${msgTooLong ? 'text-vault-error' : 'text-vault-text-tertiary'}`}>
                {msgBytes}/1024 byte
              </span>
            </div>
            <input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tulis catatan atau memo bursa…"
              className={`w-full px-3.5 py-2.5 rounded-xl bg-vault-surface border text-sm text-vault-text focus:outline-none ${
                msgTooLong ? 'border-vault-error' : 'border-vault-border focus:border-nem-teal'
              }`}
            />
          </div>

          <div className="p-3 rounded-xl bg-vault-surface border border-vault-border text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Biaya Jaringan NIS1</span>
              <span className="font-mono text-vault-text">{NemAddressValidator.formatMicroXem(estFeeMicro, 6, true)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-vault-text-secondary">Biaya Layanan Aplikasi</span>
              <span className="font-mono text-nem-teal">0 XEM (0%)</span>
            </div>
          </div>

          <button
            type="button"
            disabled={v.isBroadcasting || !v.activeWallet?.hasEncryptedKey || !recipient.trim() || !amountStr.trim() || msgTooLong}
            onClick={handleSend}
            className="w-full py-3 rounded-xl bg-nem-teal text-slate-950 font-bold text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {v.isBroadcasting ? 'Menyiarkan Transaksi…' : 'Tandatangani & Kirim XEM'}
          </button>

          {sendResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                sendResult.ok
                  ? 'bg-nem-teal-dark/40 border-nem-teal/40 text-nem-teal'
                  : 'bg-vault-error-bg border-vault-error/30 text-vault-error'
              }`}
            >
              {sendResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <div className="min-w-0">
                <div>{sendResult.msg}</div>
                {sendResult.hash && <div className="font-mono break-all mt-1">{sendResult.hash}</div>}
              </div>
            </div>
          )}
        </VaultCard>
      )}

      {tab === 1 && (
        <VaultCard className="text-center space-y-4">
          {v.activeWallet ? (
            <>
              <div className="text-sm font-bold text-vault-text">{v.activeWallet.label}</div>
              {receiveQrUrl && (
                <div className="inline-block p-3 bg-white rounded-2xl border border-vault-border">
                  <img src={receiveQrUrl} alt="QR Alamat NEM" className="w-56 h-56 object-contain" />
                </div>
              )}
              <div className="p-3 rounded-xl bg-vault-surface border border-vault-border font-mono text-xs text-nem-teal break-all">
                {NemAddressValidator.formatAddress(v.activeWallet.address)}
              </div>
              <div className="max-w-xs mx-auto">
                <input
                  value={receiveAmount}
                  onChange={(e) => setReceiveAmount(e.target.value)}
                  placeholder="Nominal permintaan (XEM, opsional)"
                  className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-center text-vault-text focus:outline-none focus:border-nem-teal"
                />
              </div>
              <CopyInlineButton value={v.activeWallet.address} label="Salin Alamat NEM" onCopied={v.emitToast} />
            </>
          ) : (
            <div className="text-xs text-vault-text-tertiary py-8">Tambahkan wallet terlebih dahulu untuk menampilkan QR terima.</div>
          )}
        </VaultCard>
      )}

      {tab === 2 && (
        <VaultCard className="space-y-4">
          <div className="text-sm font-bold text-vault-text">Tanda Tangan Offline & Broadcast Terpisah</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              value={offRecipient}
              onChange={(e) => setOffRecipient(e.target.value)}
              placeholder="Alamat penerima"
              className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text"
            />
            <input
              value={offAmount}
              onChange={(e) => setOffAmount(e.target.value)}
              placeholder="Jumlah XEM"
              className="px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs font-mono text-vault-text"
            />
          </div>
          <input
            value={offMsg}
            onChange={(e) => setOffMsg(e.target.value)}
            placeholder="Pesan opsional"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-xs text-vault-text"
          />
          <div className="flex items-center justify-between gap-2 text-[11px] bg-vault-surface border border-vault-border rounded-xl px-3 py-2">
            <span className="text-vault-text-secondary font-mono truncate">
              {offNemTime ? `Waktu Node: ${NemAddressValidator.formatNemTimestamp(offNemTime)}` : 'Waktu Node: gunakan jam perangkat'}
            </span>
            <button
              type="button"
              disabled={syncingTime || !v.activeNode}
              onClick={async () => {
                setSyncingTime(true);
                try {
                  const ts = await v.fetchNetworkTimeSeconds();
                  setOffNemTime(ts);
                  setOffResult(`Waktu node disinkronkan: ${NemAddressValidator.formatNemTimestamp(ts)}`);
                } catch (err) {
                  setOffResult(err instanceof Error ? err.message : 'Gagal mengambil waktu node');
                } finally {
                  setSyncingTime(false);
                }
              }}
              className="text-nem-cyan font-semibold hover:underline shrink-0 cursor-pointer disabled:opacity-50"
            >
              {syncingTime ? 'Menyinkronkan…' : 'Ambil Waktu Node'}
            </button>
          </div>
          <button
            type="button"
            onClick={async () => {
              const res = await v.signTransferOffline({
                recipient: offRecipient,
                amountXemStr: offAmount,
                message: offMsg,
                nemTimestamp: offNemTime ?? undefined,
              });
              if (res.ok && res.signed) {
                setSignedDataHex(res.signed.dataHex);
                setSignedSigHex(res.signed.signatureHex);
                setOffResult('Berhasil ditandatangani offline. Siap disiarkan.');
              } else setOffResult(res.message);
            }}
            className="w-full py-2.5 rounded-xl bg-nem-cyan-dark text-nem-cyan font-semibold text-xs border border-nem-cyan/40 cursor-pointer"
          >
            Buat & Tandatangani Transaksi Offline
          </button>

          <textarea
            rows={3}
            value={signedDataHex}
            onChange={(e) => setSignedDataHex(e.target.value)}
            placeholder="Signed Data Hex"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-[11px] font-mono text-vault-text"
          />
          <textarea
            rows={2}
            value={signedSigHex}
            onChange={(e) => setSignedSigHex(e.target.value)}
            placeholder="Signature Hex (128 karakter)"
            className="w-full px-3 py-2 rounded-xl bg-vault-surface border border-vault-border text-[11px] font-mono text-vault-text"
          />
          <button
            type="button"
            disabled={!signedDataHex.trim() || !signedSigHex.trim() || v.isBroadcasting}
            onClick={async () => {
              const res = await v.broadcastSignedTransaction(signedDataHex, signedSigHex);
              setOffResult(res.txHash ? `${res.message} Hash: ${res.txHash}` : res.message);
            }}
            className="w-full py-2.5 rounded-xl bg-nem-teal text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            Verifikasi Lokal & Broadcast
          </button>
          {offResult && <div className="text-xs font-mono text-nem-teal break-all">{offResult}</div>}
        </VaultCard>
      )}

      <ModalSheet open={showContactPicker} title="Pilih Kontak" onClose={() => setShowContactPicker(false)}>
        <div className="space-y-2">
          {v.contacts.length === 0 ? (
            <div className="text-xs text-vault-text-tertiary text-center py-6">Belum ada kontak tersimpan.</div>
          ) : (
            v.contacts.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setRecipient(c.address);
                  setShowContactPicker(false);
                }}
                className="w-full text-left p-3 rounded-xl bg-vault-card border border-vault-border hover:bg-vault-elevated cursor-pointer"
              >
                <div className="text-sm font-semibold text-vault-text">{c.name}</div>
                <div className="text-xs font-mono text-vault-text-secondary truncate">{c.address}</div>
              </button>
            ))
          )}
        </div>
      </ModalSheet>
    </div>
  );
};
