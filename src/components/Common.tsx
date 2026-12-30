import React from 'react';
import { X, Copy, Check } from 'lucide-react';
import { copyTextToClipboard } from '../core/network/marketAndUtils.ts';

export const VaultCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}> = ({ children, className = '', onClick }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      type={onClick ? 'button' : undefined}
      className={`w-full text-left bg-vault-card border border-vault-border rounded-2xl p-4 transition-colors ${
        onClick ? 'hover:bg-vault-elevated cursor-pointer' : ''
      } ${className}`}
    >
      {children}
    </Tag>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  trailing?: React.ReactNode;
}> = ({ title, subtitle, trailing }) => (
  <div className="flex items-start justify-between gap-4">
    <div className="min-w-0">
      <h2 className="text-xl font-bold tracking-tight text-vault-text">{title}</h2>
      {subtitle && <p className="text-xs text-vault-text-secondary mt-0.5">{subtitle}</p>}
    </div>
    {trailing && <div className="shrink-0">{trailing}</div>}
  </div>
);

export const CopyInlineButton: React.FC<{
  value: string;
  label?: string;
  onCopied?: (msg: string) => void;
  className?: string;
}> = ({ value, label = 'Salin', onCopied, className = '' }) => {
  const [copied, setCopied] = React.useState(false);
  const handle = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopied(true);
      onCopied?.('Disalin ke clipboard');
      setTimeout(() => setCopied(false), 1800);
    }
  };
  return (
    <button
      type="button"
      onClick={handle}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-vault-elevated hover:bg-vault-muted/40 text-vault-text border border-vault-border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-nem-teal" /> : <Copy className="w-3.5 h-3.5" />}
      <span>{copied ? 'Tersalin' : label}</span>
    </button>
  );
};

export const ModalSheet: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}> = ({ open, title, subtitle, onClose, children, maxWidthClass = 'max-w-lg' }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[90vh] flex flex-col bg-vault-surface border border-vault-border rounded-2xl shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-vault-border shrink-0">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-vault-text truncate">{title}</h3>
            {subtitle && <p className="text-xs text-vault-text-secondary mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="p-2 -m-1 rounded-xl text-vault-text-secondary hover:text-vault-text hover:bg-vault-elevated transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};

export const ToastBar: React.FC<{ message: string | null; onClose: () => void }> = ({ message, onClose }) => {
  if (!message) return null;
  return (
    <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] max-w-md w-[calc(100%-2rem)]">
      <div className="flex items-center justify-between gap-3 bg-vault-elevated border border-nem-teal/40 text-vault-text px-4 py-3 rounded-xl shadow-xl text-sm">
        <span className="truncate">{message}</span>
        <button
          type="button"
          onClick={onClose}
          className="text-vault-text-secondary hover:text-vault-text cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
