import { sha256 } from '@noble/hashes/sha2.js';
import { NemCryptoEngine } from './nemCryptoEngine.ts';

export interface ApostilleProof {
  label: string;
  sha256Hex: string;
  payloadHex: string;
  byteLength: number;
}

const APOSTILLE_PUBLIC_SHA256_PREFIX = 'fe4e545901';

export const ApostilleHelper = {
  createFromText(label: string, content: string): ApostilleProof {
    const bytes = new TextEncoder().encode(content);
    return this.createFromBytes(label.trim() || 'Teks Dokumen', bytes);
  },

  createFromBytes(label: string, bytes: Uint8Array): ApostilleProof {
    const hex = NemCryptoEngine.bytesToHex(sha256(bytes));
    return {
      label: label.trim() || 'Dokumen',
      sha256Hex: hex,
      payloadHex: APOSTILLE_PUBLIC_SHA256_PREFIX + hex,
      byteLength: bytes.length,
    };
  },
};
