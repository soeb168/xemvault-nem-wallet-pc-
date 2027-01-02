import type { NemNetworkId } from '../types.ts';

export const NEM_EPOCH_UNIX_SECONDS = 1427587585;
export const MICRO_XEM_PER_XEM = 1_000_000;

export function getNetworkMeta(network: NemNetworkId) {
  return network === 'MAINNET'
    ? { id: 'MAINNET' as const, label: 'Mainnet', prefix: 'N', networkId: 104, versionByte: 0x68, txVersion: 0x68000001 }
    : { id: 'TESTNET' as const, label: 'Testnet', prefix: 'T', networkId: -104, versionByte: 0x98, txVersion: 0x98000001 | 0 };
}

const BASE32_REGEX = /^[A-Z2-7]{40}$/;
const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_EVEN_REGEX = /^[0-9a-fA-F]+$/;

export const NemAddressValidator = {
  normalizeAddress(raw: string): string {
    return raw.trim().toUpperCase().replace(/[-\s]/g, '');
  },

  isValidAddress(raw: string, expectedNetwork?: NemNetworkId): boolean {
    const clean = this.normalizeAddress(raw);
    if (!BASE32_REGEX.test(clean)) return false;
    const first = clean[0];
    if (expectedNetwork) {
      return first === getNetworkMeta(expectedNetwork).prefix;
    }
    return first === 'N' || first === 'T';
  },

  detectNetwork(raw: string): NemNetworkId | null {
    const clean = this.normalizeAddress(raw);
    if (!BASE32_REGEX.test(clean)) return null;
    if (clean[0] === 'N') return 'MAINNET';
    if (clean[0] === 'T') return 'TESTNET';
    return null;
  },

  formatAddress(raw: string): string {
    const clean = this.normalizeAddress(raw);
    if (clean.length !== 40) return raw.trim();
    return clean.match(/.{1,6}/g)?.join('-') ?? clean;
  },

  shortenAddress(raw: string): string {
    const clean = this.normalizeAddress(raw);
    return clean.length >= 12 ? `${clean.slice(0, 6)}…${clean.slice(-4)}` : clean;
  },

  isValidPrivateKeyHex(raw: string): boolean {
    const clean = raw.trim().replace(/^0x/i, '');
    return HEX_64_REGEX.test(clean);
  },

  isValidHexPayload(raw: string): boolean {
    const clean = raw.trim().replace(/^0x/i, '');
    return clean.length > 0 && clean.length % 2 === 0 && HEX_EVEN_REGEX.test(clean);
  },

  isSecureHttps(url: string): boolean {
    return url.trim().toLowerCase().startsWith('https://');
  },

  validateNodeUrl(raw: string): string {
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('URL node tidak boleh kosong');
    if (/[\s\x00-\x1f\x7f]/.test(trimmed)) {
      throw new Error('URL node tidak boleh mengandung spasi atau karakter kontrol');
    }
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('javascript:') || lower.startsWith('data:')) {
      throw new Error('Skema URL tidak diizinkan');
    }
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
    if (hasScheme && !lower.startsWith('http://') && !lower.startsWith('https://')) {
      throw new Error('Hanya protokol http:// atau https:// yang didukung');
    }
    const withScheme = hasScheme ? trimmed : `https://${trimmed}`;
    const uri = new URL(withScheme);
    if (uri.protocol !== 'http:' && uri.protocol !== 'https:') {
      throw new Error('Hanya protokol http:// atau https:// yang didukung');
    }
    if (!uri.hostname) throw new Error('Hostname node tidak valid');
    if (uri.username || uri.password) throw new Error('URL node tidak boleh mengandung kredensial user:pass@');
    if (this.isBlockedHost(uri.hostname)) {
      throw new Error('Alamat jaringan internal atau loopback tidak diizinkan');
    }
    const portPart = uri.port ? `:${uri.port}` : '';
    const pathPart = uri.pathname.replace(/\/+$/, '');
    return `${uri.protocol}//${uri.hostname}${portPart}${pathPart}`;
  },

  isBlockedHost(rawHost: string): boolean {
    const lower = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!lower) return true;
    if (
      lower === 'localhost' ||
      lower === 'metadata.google.internal' ||
      lower === '169.254.169.254' ||
      lower === '0.0.0.0' ||
      lower === '::' ||
      lower === '::1' ||
      lower.endsWith('.local') ||
      lower.endsWith('.internal')
    ) {
      return true;
    }
    if (lower.includes(':')) {
      if (lower.startsWith('::ffff:')) return true;
      if (/^(fe8|fe9|fea|feb|fc|fd)/.test(lower)) return true;
      if (lower.replace(/:/g, '').split('').every((c) => c === '0')) return true;
      return false;
    }
    if (lower.startsWith('0x') || /^\d+$/.test(lower)) return true;
    const parts = lower.split('.');
    if (parts.length === 4) {
      if (parts.some((p) => p.length > 1 && p.startsWith('0'))) return true;
      const octets = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
      if (octets.every((n) => n >= 0 && n <= 255)) {
        const [a, b] = octets;
        if (
          a === 127 ||
          a === 10 ||
          a === 0 ||
          (a === 100 && b >= 64 && b <= 127) ||
          (a === 169 && b === 254) ||
          (a === 192 && b === 168) ||
          (a === 172 && b >= 16 && b <= 31)
        ) {
          return true;
        }
      }
    }
    return false;
  },

  parseXemToMicro(raw: string): number | null {
    const cleaned = raw.trim().replace(/,/g, '');
    if (!cleaned || !/^\d+(\.\d{1,6})?$/.test(cleaned)) return null;
    const [whole, frac = ''] = cleaned.split('.');
    const padded = frac.padEnd(6, '0');
    const micro = Number(whole) * MICRO_XEM_PER_XEM + Number(padded);
    if (!Number.isSafeInteger(micro) || micro <= 0 || micro > 9_000_000_000 * MICRO_XEM_PER_XEM) {
      return null;
    }
    return micro;
  },

  calculateNis1FeeMicro(amountMicro: number, plainMessage: string): number {
    const amountXem = Math.floor(amountMicro / MICRO_XEM_PER_XEM);
    const buckets = Math.min(25, Math.max(1, Math.floor(amountXem / 10_000)));
    const amountFeeMicro = buckets * 50_000;
    const msgBytes = new TextEncoder().encode(plainMessage).length;
    const messageFeeMicro = msgBytes === 0 ? 0 : (Math.floor(msgBytes / 32) + 1) * 50_000;
    return amountFeeMicro + messageFeeMicro;
  },

  formatMicroXem(micro: number, maxDecimals = 4, showUnit = false): string {
    const value = (micro || 0) / MICRO_XEM_PER_XEM;
    const formatted = value.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: Math.min(6, Math.max(0, maxDecimals)),
    });
    return showUnit ? `${formatted} XEM` : formatted;
  },

  formatNemTimestamp(nemSeconds: number): string {
    const unixMs = (NEM_EPOCH_UNIX_SECONDS + nemSeconds) * 1000;
    return new Date(unixMs).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  },

  formatUnixMs(unixMs: number): string {
    if (!unixMs || unixMs <= 0) return 'Belum pernah';
    return new Date(unixMs).toLocaleTimeString('en-GB', { hour12: false });
  },

  formatImportance(importance: number): string {
    return `${(importance * 100).toFixed(4)}%`;
  },

  decodeNemPlainMessage(hexPayload?: string | null): string {
    if (!hexPayload) return '';
    const clean = hexPayload.trim();
    if (!clean || clean.length % 2 !== 0 || !HEX_EVEN_REGEX.test(clean)) return '';
    try {
      const bytes = new Uint8Array(clean.length / 2);
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
      }
      return new TextDecoder('utf-8', { fatal: false })
        .decode(bytes)
        .replace(/[\x00-\x1f\x7f]/g, ' ')
        .trim();
    } catch {
      return '';
    }
  },

  sanitizeContactMemo(raw?: string | null): string {
    if (typeof raw !== 'string') return '';
    const cleaned = raw.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim();
    if (!cleaned) return '';
    const encoder = new TextEncoder();
    if (encoder.encode(cleaned).length <= 1024) return cleaned;
    // Truncate safely on Unicode character boundaries to <= 1024 UTF-8 bytes
    let out = '';
    let byteCount = 0;
    for (const ch of cleaned) {
      const chBytes = encoder.encode(ch).length;
      if (byteCount + chBytes > 1024) break;
      out += ch;
      byteCount += chBytes;
    }
    return out.trim();
  },
};
