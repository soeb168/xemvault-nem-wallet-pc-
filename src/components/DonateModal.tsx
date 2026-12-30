import React from 'react';
import { SupportDonationConfig } from '../core/security/supportDonationConfig.ts';
import { CopyInlineButton, ModalSheet } from './Common.tsx';

export const DonateModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCopied: (msg: string) => void;
}> = ({ open, onClose, onCopied }) => (
  <ModalSheet
    open={open}
    title="Traktir Kopi (Sukarela)"
    subtitle="100% opsional — semua fitur XemVault tetap gratis selamanya."
    onClose={onClose}
  >
    <div className="space-y-4">
      <div className="relative rounded-2xl overflow-hidden border border-nem-amber/30 h-28">
        <img src="/assets/warm_coffee.jpg" alt="Kopi hangat" className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent flex items-end p-3">
          <p className="text-xs font-medium text-white">
            Terima kasih telah mendukung pengembangan open-source XemVault!
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-3 rounded-xl bg-vault-card border border-vault-border space-y-2 text-center">
          <p className="text-xs font-bold text-vault-text">{SupportDonationConfig.USDT_NETWORK_LABEL}</p>
          <img
            src="/assets/qr_usdt_bep20.png"
            alt="QR USDT BEP-20"
            className="w-32 h-32 mx-auto rounded-lg bg-white p-1"
          />
          <p className="font-mono text-[10px] text-vault-text-secondary break-all">
            {SupportDonationConfig.USDT_BEP20_ADDRESS}
          </p>
          <CopyInlineButton
            value={SupportDonationConfig.USDT_BEP20_ADDRESS}
            label="Salin USDT"
            onCopied={onCopied}
          />
        </div>

        <div className="p-3 rounded-xl bg-vault-card border border-vault-border space-y-2 text-center">
          <p className="text-xs font-bold text-vault-text">{SupportDonationConfig.XEM_NETWORK_LABEL}</p>
          <img
            src="/assets/qr_xem_mainnet.png"
            alt="QR XEM Mainnet"
            className="w-32 h-32 mx-auto rounded-lg bg-white p-1"
          />
          <p className="font-mono text-[10px] text-vault-text-secondary break-all">
            {SupportDonationConfig.XEM_MAINNET_ADDRESS}
          </p>
          <CopyInlineButton
            value={SupportDonationConfig.XEM_MAINNET_ADDRESS}
            label="Salin XEM"
            onCopied={onCopied}
          />
        </div>
      </div>
    </div>
  </ModalSheet>
);
