import React from 'react';
import { ExternalLink, HeartHandshake } from 'lucide-react';

const NEM_OFFICIAL_LINKS = [
  { label: 'GitHub NemProject', href: 'https://github.com/NemProject' },
  { label: 'Web Resmi nem.io', href: 'https://nem.io/' },
  { label: 'Dokumentasi Dev', href: 'https://nemproject.github.io/nem-docs/' },
];

export const NemOfficialAttribution: React.FC<{
  compact?: boolean;
  sidebar?: boolean;
}> = ({ compact = false, sidebar = false }) => {
  if (sidebar) {
    return (
      <div className="rounded-xl bg-vault-card border border-vault-border p-2.5 space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center shrink-0">
            <div className="w-7 h-7 rounded-lg bg-nem-teal-dark/60 border border-nem-teal/30 flex items-center justify-center overflow-hidden">
              <img
                src="/assets/xem_vault_icon_256.png"
                alt="XemVault"
                className="w-6 h-6 object-contain"
              />
            </div>
            <div className="w-7 h-7 -ml-1.5 rounded-lg bg-vault-elevated border border-vault-border flex items-center justify-center overflow-hidden shadow-sm">
              <img
                src="/assets/img_xem_balance_logo.png"
                alt="NEM (XEM)"
                className="w-5 h-5 object-contain"
              />
            </div>
          </div>
          <p className="text-[10px] font-bold text-vault-text leading-tight min-w-0">
            Terima Kasih &amp; Dukung Pengembang Inti NEM
          </p>
        </div>

        <p className="text-[10px] text-vault-text-secondary leading-snug">
          Terima kasih tulus kepada pengembang XemVault serta seluruh pengembang inti NEM (XEM) NIS1. Kami selalu mendukung dedikasi pengembang inti melalui protokol resmi NemProject.
        </p>

        <div className="flex flex-col gap-1 pt-1.5 border-t border-vault-border/70">
          {NEM_OFFICIAL_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-1 px-2 py-1 rounded-lg bg-vault-surface border border-vault-border text-[10px] font-medium text-nem-teal hover:border-nem-teal/50 hover:bg-vault-elevated transition-colors"
            >
              <span className="truncate">{link.label}</span>
              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
            </a>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl bg-vault-card border border-nem-teal/25 ${
        compact ? 'p-3' : 'p-4'
      } space-y-2.5`}
    >
      <div className="flex items-start gap-3">
        <div className="flex items-center shrink-0">
          <div className="w-10 h-10 rounded-xl bg-nem-teal-dark/60 border border-nem-teal/30 flex items-center justify-center overflow-hidden">
            <img
              src="/assets/xem_vault_icon_256.png"
              alt="XemVault"
              className="w-9 h-9 object-contain"
            />
          </div>
          <div className="w-10 h-10 -ml-2.5 rounded-xl bg-vault-elevated border border-vault-border flex items-center justify-center overflow-hidden shadow-sm">
            <img
              src="/assets/img_xem_balance_logo.png"
              alt="NEM (XEM)"
              className="w-7 h-7 object-contain"
            />
          </div>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-bold text-vault-text leading-snug flex items-center gap-1.5 flex-wrap">
            <HeartHandshake className="w-3.5 h-3.5 text-nem-teal shrink-0" />
            <span>Terima Kasih kepada Pengembang &amp; Dukungan Pengembang Inti NEM</span>
          </p>
          <p className="text-[11px] text-vault-text-secondary leading-relaxed">
            Terima kasih sebesar-besarnya kepada pengembang XemVault serta seluruh pengembang inti NEM (XEM) NIS1 atas karya open-source, keamanan, dan keandalan jaringan. Kami selalu mendukung pengembang inti NEM dan mengikuti dokumentasi resmi GitHub NemProject serta situs resmi NEM.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-vault-border/70">
        {NEM_OFFICIAL_LINKS.map((link) => (
          <a
            key={link.href}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-vault-surface border border-vault-border text-[11px] font-medium text-nem-teal hover:border-nem-teal/50 hover:bg-vault-elevated transition-colors"
          >
            <span>{link.label}</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
        ))}
      </div>
    </div>
  );
};
