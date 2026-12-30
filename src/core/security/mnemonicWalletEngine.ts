import { generateMnemonic, mnemonicToSeed, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import type { NemNetworkId } from '../types.ts';
import { NemCryptoEngine, type GeneratedNemWallet } from './nemCryptoEngine.ts';
import { QuantumVaultEngine } from './quantumVaultEngine.ts';

export interface MnemonicWalletResult {
  wallet: GeneratedNemWallet;
  pqFingerprintHex: string;
  derivationIndex: number;
}

const DERIVE_DOMAIN_BYTES = new TextEncoder().encode('XEMVAULT-NEM-NIS1-PQ-V1');
const FP_DOMAIN_BYTES = new TextEncoder().encode('XEMVAULT-PQ-FINGERPRINT-V1');

function normalizePhrase(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function uint32ToBytesBE(value: number): Uint8Array {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setUint32(0, value >>> 0, false);
  return new Uint8Array(buf);
}

export const MnemonicWalletEngine = {
  generateMnemonicWords(use24 = true): string[] {
    const strength = use24 ? 256 : 128;
    return generateMnemonic(wordlist, strength).split(' ');
  },

  validateMnemonicPhrase(rawPhrase: string): string {
    const normalized = normalizePhrase(rawPhrase);
    const words = normalized ? normalized.split(' ') : [];
    if (words.length !== 12 && words.length !== 24) {
      throw new Error('Frasa pemulihan harus terdiri dari tepat 12 atau 24 kata BIP-39.');
    }
    if (!validateMnemonic(normalized, wordlist)) {
      throw new Error('Frasa pemulihan tidak valid atau checksum tidak cocok.');
    }
    return normalized;
  },

  pickQuizPositions(wordCount: number, count = 3): number[] {
    const safeCount = Math.min(Math.max(1, count), Math.max(1, wordCount));
    const chosen = new Set<number>();
    const rand = new Uint32Array(1);
    while (chosen.size < safeCount) {
      crypto.getRandomValues(rand);
      const pos = (rand[0] % wordCount) + 1;
      chosen.add(pos);
    }
    return Array.from(chosen).sort((a, b) => a - b);
  },

  async deriveWalletFromMnemonic(
    rawPhrase: string,
    passphrase = '',
    network: NemNetworkId = 'MAINNET',
    derivationIndex = 0,
  ): Promise<MnemonicWalletResult> {
    const normalized = this.validateMnemonicPhrase(rawPhrase);
    const seed = await mnemonicToSeed(normalized, passphrase);
    const indexBytes = uint32ToBytesBE(derivationIndex);
    const netBytes = new TextEncoder().encode(network);

    const material = QuantumVaultEngine.sha3_512(DERIVE_DOMAIN_BYTES, netBytes, indexBytes, seed);
    const privBytes = material.slice(0, 32);
    const privHex = NemCryptoEngine.bytesToHex(privBytes);

    try {
      const wallet = NemCryptoEngine.deriveFromPrivateKeyHex(privHex, network);
      const fpBytes = QuantumVaultEngine.sha3_256(FP_DOMAIN_BYTES, material.slice(32, 64), indexBytes);
      const pqFingerprintHex = NemCryptoEngine.bytesToHex(fpBytes).slice(0, 16).toUpperCase();
      return {
        wallet,
        pqFingerprintHex,
        derivationIndex,
      };
    } finally {
      seed.fill(0);
      material.fill(0);
      privBytes.fill(0);
    }
  },
};
