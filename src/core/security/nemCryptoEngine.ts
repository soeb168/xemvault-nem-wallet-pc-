import { keccak_256, keccak_512 } from '@noble/hashes/sha3.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import type { NemNetworkId } from '../types.ts';
import { NemAddressValidator, getNetworkMeta } from './nemAddressValidator.ts';

export interface GeneratedNemWallet {
  network: NemNetworkId;
  privateKeyHex: string;
  publicKeyHex: string;
  address: string;
}

export interface SignedNemTransaction {
  dataHex: string;
  signatureHex: string;
  publicKeyHex: string;
  feeMicro: number;
  nemTimestamp: number;
  deadline: number;
}

export interface ParsedTransferSummary {
  network: NemNetworkId;
  signerPublicKeyHex: string;
  recipientAddress: string;
  amountMicro: number;
  feeMicro: number;
  nemTimestamp: number;
  deadline: number;
  plainMessage: string;
  signatureValid: boolean;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const MAINNET_VERSION = 0x68;
const TESTNET_VERSION = 0x98;
const TX_TYPE_TRANSFER = 0x0101;

// RFC 8032 Ed25519 field & curve constants
function mod(a: bigint, m: bigint): bigint {
  const r = a % m;
  return r >= 0n ? r : r + m;
}

function modPow(base: bigint, exp: bigint, m: bigint): bigint {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

function modInverse(a: bigint, m: bigint): bigint {
  return modPow(mod(a, m), m - 2n, m);
}

const P = (1n << 255n) - 19n;
const L = (1n << 252n) + 27742317777372353535851937790883648493n;
const D = mod(-121665n * modInverse(121666n, P), P);
const BY = mod(4n * modInverse(5n, P), P);
const BX = 15112221349535400772501151409588531511454012693041857206046113283949847762202n;
const SQRT_M1 = modPow(2n, (P - 1n) / 4n, P);

interface ExtPoint {
  x: bigint;
  y: bigint;
  z: bigint;
  t: bigint;
}

const IDENTITY_POINT: ExtPoint = { x: 0n, y: 1n, z: 1n, t: 0n };
const BASE_POINT: ExtPoint = { x: BX, y: BY, z: 1n, t: mod(BX * BY, P) };

function pointAdd(p1: ExtPoint, p2: ExtPoint): ExtPoint {
  const a = mod((p1.y - p1.x) * (p2.y - p2.x), P);
  const b = mod((p1.y + p1.x) * (p2.y + p2.x), P);
  const c = mod(2n * p1.t * p2.t * D, P);
  const d = mod(2n * p1.z * p2.z, P);
  const e = mod(b - a, P);
  const f = mod(d - c, P);
  const g = mod(d + c, P);
  const h = mod(b + a, P);
  return {
    x: mod(e * f, P),
    y: mod(g * h, P),
    z: mod(f * g, P),
    t: mod(e * h, P),
  };
}

function scalarMult(point: ExtPoint, scalar: bigint): ExtPoint {
  let result = IDENTITY_POINT;
  let addend = point;
  let k = scalar;
  while (k > 0n) {
    if (k & 1n) result = pointAdd(result, addend);
    addend = pointAdd(addend, addend);
    k >>= 1n;
  }
  return result;
}

function bytesToBigIntLE(bytes: Uint8Array): bigint {
  let result = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    result = (result << 8n) | BigInt(bytes[i]);
  }
  return result;
}

function bigIntToBytesLE32(value: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = value;
  for (let i = 0; i < 32; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

function encodePoint(point: ExtPoint): Uint8Array {
  const zInv = modInverse(point.z, P);
  const x = mod(point.x * zInv, P);
  const y = mod(point.y * zInv, P);
  const out = bigIntToBytesLE32(y);
  if (x & 1n) out[31] |= 0x80;
  return out;
}

function decodePoint(encoded: Uint8Array): ExtPoint | null {
  if (encoded.length !== 32) return null;
  const yCopy = new Uint8Array(encoded);
  const xSign = (yCopy[31] >> 7) & 1;
  yCopy[31] &= 0x7f;
  const y = bytesToBigIntLE(yCopy);
  if (y >= P) return null;

  const y2 = mod(y * y, P);
  const u = mod(y2 - 1n, P);
  const v = mod(D * y2 + 1n, P);
  const v3 = mod(v * v * v, P);
  const v7 = mod(v3 * v3 * v, P);
  const exp = (P - 5n) / 8n;
  let x = mod(u * v3 * modPow(mod(u * v7, P), exp, P), P);
  const check = mod(v * x * x, P);
  if (check !== u) {
    if (check === mod(-u, P)) {
      x = mod(x * SQRT_M1, P);
    } else {
      return null;
    }
  }
  if (x === 0n && xSign === 1) return null;
  if (Number(x & 1n) !== xSign) x = P - x;
  return { x, y, z: 1n, t: mod(x * y, P) };
}

function encodeBase32(data: Uint8Array): string {
  let buffer = 0;
  let bitsLeft = 0;
  let out = '';
  for (const b of data) {
    buffer = (buffer << 8) | b;
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      out += BASE32_ALPHABET[(buffer >> (bitsLeft - 5)) & 0x1f];
      bitsLeft -= 5;
    }
  }
  if (bitsLeft > 0) {
    out += BASE32_ALPHABET[(buffer << (5 - bitsLeft)) & 0x1f];
  }
  return out;
}

function decodeBase32(encoded: string): Uint8Array | null {
  let buffer = 0;
  let bitsLeft = 0;
  const out: number[] = [];
  for (const c of encoded) {
    const idx = BASE32_ALPHABET.indexOf(c);
    if (idx < 0) return null;
    buffer = (buffer << 5) | idx;
    bitsLeft += 5;
    if (bitsLeft >= 8) {
      out.push((buffer >> (bitsLeft - 8)) & 0xff);
      bitsLeft -= 8;
    }
  }
  return new Uint8Array(out);
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function publicKeyToAddress(pubKey: Uint8Array, network: NemNetworkId): string {
  const pubHash = keccak_256(pubKey);
  const rmd = ripemd160(pubHash);
  const versionByte = network === 'MAINNET' ? MAINNET_VERSION : TESTNET_VERSION;
  const versioned = new Uint8Array(21);
  versioned[0] = versionByte;
  versioned.set(rmd, 1);
  const checksum = keccak_256(versioned).slice(0, 4);
  const rawAddress = new Uint8Array(25);
  rawAddress.set(versioned, 0);
  rawAddress.set(checksum, 21);
  return encodeBase32(rawAddress);
}

function deriveFromPrivateKeyBytes(privBytes: Uint8Array, network: NemNetworkId): GeneratedNemWallet {
  if (privBytes.length !== 32) throw new Error('Private key harus 32 byte');
  const reversed = new Uint8Array(privBytes).reverse();
  const hash512 = keccak_512(reversed);
  const scalarBytes = hash512.slice(0, 32);
  scalarBytes[0] &= 0xf8;
  scalarBytes[31] = (scalarBytes[31] & 0x3f) | 0x40;
  const scalar = bytesToBigIntLE(scalarBytes);
  const pubKey = encodePoint(scalarMult(BASE_POINT, scalar));
  const address = publicKeyToAddress(pubKey, network);
  const res: GeneratedNemWallet = {
    network,
    privateKeyHex: NemCryptoEngine.bytesToHex(privBytes),
    publicKeyHex: NemCryptoEngine.bytesToHex(pubKey),
    address,
  };
  reversed.fill(0);
  hash512.fill(0);
  scalarBytes.fill(0);
  return res;
}

function signWithKeyBytes(privBytes: Uint8Array, pubBytes: Uint8Array, message: Uint8Array): Uint8Array {
  const reversed = new Uint8Array(privBytes).reverse();
  const h = keccak_512(reversed);
  reversed.fill(0);

  const aBytes = h.slice(0, 32);
  aBytes[0] &= 0xf8;
  aBytes[31] = (aBytes[31] & 0x3f) | 0x40;
  const a = bytesToBigIntLE(aBytes);
  aBytes.fill(0);

  const prefix = h.slice(32, 64);
  h.fill(0);

  const rHash = keccak_512(concatBytes(prefix, message));
  prefix.fill(0);
  const r = mod(bytesToBigIntLE(rHash), L);
  rHash.fill(0);

  const rEncoded = encodePoint(scalarMult(BASE_POINT, r));
  const kHash = keccak_512(concatBytes(rEncoded, pubBytes, message));
  const k = mod(bytesToBigIntLE(kHash), L);
  kHash.fill(0);

  const s = mod(r + k * a, L);
  const sEncoded = bigIntToBytesLE32(s);

  const sig = new Uint8Array(64);
  sig.set(rEncoded, 0);
  sig.set(sEncoded, 32);
  sEncoded.fill(0);
  return sig;
}

export const NemCryptoEngine = {
  normalizePrivateKeyHex(rawHex: string): string {
    const clean = rawHex.trim().replace(/^0x/i, '');
    return clean.length === 66 && clean.startsWith('00') ? clean.slice(2) : clean;
  },

  hexToBytes(hex: string): Uint8Array {
    const clean = hex.trim().replace(/^0x/i, '');
    if (clean.length % 2 !== 0) throw new Error('Hex tidak genap');
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  },

  bytesToHex(bytes: Uint8Array): string {
    let out = '';
    for (const b of bytes) out += b.toString(16).padStart(2, '0');
    return out;
  },

  keccak256(input: Uint8Array): Uint8Array {
    return keccak_256(input);
  },

  keccak512(input: Uint8Array): Uint8Array {
    return keccak_512(input);
  },

  generateNewWallet(network: NemNetworkId): GeneratedNemWallet {
    const privBytes = new Uint8Array(32);
    crypto.getRandomValues(privBytes);
    try {
      return deriveFromPrivateKeyBytes(privBytes, network);
    } finally {
      privBytes.fill(0);
    }
  },

  deriveFromPrivateKeyHex(rawHex: string, network: NemNetworkId): GeneratedNemWallet {
    const clean = this.normalizePrivateKeyHex(rawHex);
    if (!NemAddressValidator.isValidPrivateKeyHex(clean)) {
      throw new Error('Private key hex harus tepat 64 karakter heksadesimal');
    }
    const privBytes = this.hexToBytes(clean);
    try {
      return deriveFromPrivateKeyBytes(privBytes, network);
    } finally {
      privBytes.fill(0);
    }
  },

  deriveAddressFromPublicKeyHex(pubKeyHex: string, network: NemNetworkId): string {
    const pubBytes = this.hexToBytes(pubKeyHex.trim());
    if (pubBytes.length !== 32) throw new Error('Public key harus 32 byte');
    return publicKeyToAddress(pubBytes, network);
  },

  isValidAddressChecksum(rawAddress: string): boolean {
    const clean = NemAddressValidator.normalizeAddress(rawAddress);
    if (!NemAddressValidator.isValidAddress(clean)) return false;
    const raw = decodeBase32(clean);
    if (!raw || raw.length !== 25) return false;
    const expectedVersion = clean[0] === 'N' ? MAINNET_VERSION : clean[0] === 'T' ? TESTNET_VERSION : -1;
    if (raw[0] !== expectedVersion) return false;
    const checksum = keccak_256(raw.slice(0, 21)).slice(0, 4);
    for (let i = 0; i < 4; i++) {
      if (checksum[i] !== raw[21 + i]) return false;
    }
    return true;
  },

  verifyNemSignature(publicKeyBytes: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
    if (publicKeyBytes.length !== 32 || signature.length !== 64) return false;
    const rBytes = signature.slice(0, 32);
    const sBytes = signature.slice(32, 64);
    const s = bytesToBigIntLE(sBytes);
    if (s < 0n || s >= L) return false;
    const aPoint = decodePoint(publicKeyBytes);
    const rPoint = decodePoint(rBytes);
    if (!aPoint || !rPoint) return false;
    const k = mod(bytesToBigIntLE(keccak_512(concatBytes(rBytes, publicKeyBytes, message))), L);
    const lhs = encodePoint(scalarMult(BASE_POINT, s));
    const rhs = encodePoint(pointAdd(rPoint, scalarMult(aPoint, k)));
    return lhs.every((b, idx) => b === rhs[idx]);
  },

  buildAndSignTransfer(params: {
    privateKeyHex: string;
    network: NemNetworkId;
    recipientAddress: string;
    amountMicro: number;
    plainMessage: string;
    feeMicro: number;
    nemTimestamp: number;
    deadlineSeconds?: number;
  }): SignedNemTransaction {
    const {
      privateKeyHex,
      network,
      recipientAddress,
      amountMicro,
      plainMessage,
      feeMicro,
      nemTimestamp,
      deadlineSeconds = 3600,
    } = params;
    const cleanRecipient = NemAddressValidator.normalizeAddress(recipientAddress);
    const meta = getNetworkMeta(network);
    if (!NemAddressValidator.isValidAddress(cleanRecipient, network)) {
      throw new Error(`Alamat penerima tidak valid untuk jaringan ${meta.label}`);
    }
    if (!this.isValidAddressChecksum(cleanRecipient)) {
      throw new Error('Checksum alamat penerima tidak cocok — periksa kembali setiap huruf alamat tujuan');
    }
    if (amountMicro <= 0) throw new Error('Jumlah XEM harus lebih dari 0');
    const minFee = NemAddressValidator.calculateNis1FeeMicro(amountMicro, plainMessage);
    if (feeMicro < minFee) {
      throw new Error(`Biaya jaringan kurang dari minimum NIS1 (${NemAddressValidator.formatMicroXem(minFee, 6, true)})`);
    }
    if (nemTimestamp <= 0) throw new Error('Timestamp NEM tidak valid');

    const msgBytes = new TextEncoder().encode(plainMessage);
    if (msgBytes.length > 1024) throw new Error('Pesan transaksi maksimal 1024 byte');

    const privBytes = this.hexToBytes(this.normalizePrivateKeyHex(privateKeyHex));
    try {
      const wallet = deriveFromPrivateKeyBytes(privBytes, network);
      const pubBytes = this.hexToBytes(wallet.publicKeyHex);
      const recipientBytes = new TextEncoder().encode(cleanRecipient);
      const deadline = nemTimestamp + Math.min(86_400, Math.max(60, deadlineSeconds));
      const msgFieldLen = msgBytes.length === 0 ? 0 : 8 + msgBytes.length;

      const totalSize = 4 + 4 + 4 + 4 + 32 + 8 + 4 + 4 + 40 + 8 + 4 + msgFieldLen;
      const buf = new ArrayBuffer(totalSize);
      const view = new DataView(buf);
      const bytes = new Uint8Array(buf);
      let off = 0;

      view.setInt32(off, TX_TYPE_TRANSFER, true); off += 4;
      view.setInt32(off, meta.txVersion, true); off += 4;
      view.setUint32(off, nemTimestamp >>> 0, true); off += 4;
      view.setInt32(off, 32, true); off += 4;
      bytes.set(pubBytes, off); off += 32;
      view.setBigInt64(off, BigInt(feeMicro), true); off += 8;
      view.setUint32(off, deadline >>> 0, true); off += 4;
      view.setInt32(off, 40, true); off += 4;
      bytes.set(recipientBytes, off); off += 40;
      view.setBigInt64(off, BigInt(amountMicro), true); off += 8;
      view.setInt32(off, msgFieldLen, true); off += 4;
      if (msgBytes.length > 0) {
        view.setInt32(off, 1, true); off += 4;
        view.setInt32(off, msgBytes.length, true); off += 4;
        bytes.set(msgBytes, off);
      }

      const sig = signWithKeyBytes(privBytes, pubBytes, bytes);
      return {
        dataHex: this.bytesToHex(bytes),
        signatureHex: this.bytesToHex(sig),
        publicKeyHex: wallet.publicKeyHex,
        feeMicro,
        nemTimestamp,
        deadline,
      };
    } finally {
      privBytes.fill(0);
    }
  },

  verifySignedTransfer(dataHex: string, signatureHex: string): ParsedTransferSummary {
    const cleanData = dataHex.trim().replace(/^0x/i, '');
    const cleanSig = signatureHex.trim().replace(/^0x/i, '');
    if (!NemAddressValidator.isValidHexPayload(cleanData)) throw new Error('Data transaksi hex tidak valid');
    if (!NemAddressValidator.isValidHexPayload(cleanSig)) throw new Error('Signature hex tidak valid');
    const txBytes = this.hexToBytes(cleanData);
    const sigBytes = this.hexToBytes(cleanSig);
    if (sigBytes.length !== 64) throw new Error('Panjang signature harus tepat 64 byte (128 hex)');
    if (txBytes.length < 116) throw new Error('Payload transaksi terlalu pendek untuk NIS1 Transfer');

    const view = new DataView(txBytes.buffer, txBytes.byteOffset, txBytes.byteLength);
    let off = 0;
    const txType = view.getInt32(off, true); off += 4;
    if (txType !== TX_TYPE_TRANSFER) throw new Error('Hanya transaksi Transfer NIS1 (0x0101) yang didukung');
    const version = view.getInt32(off, true); off += 4;
    const network: NemNetworkId =
      version === 0x68000001 || version === 0x68000002
        ? 'MAINNET'
        : version === (0x98000001 | 0) || version === (0x98000002 | 0)
          ? 'TESTNET'
          : (() => {
              throw new Error('Versi jaringan transaksi tidak dikenali');
            })();
    const timeStamp = view.getUint32(off, true); off += 4;
    const signerLen = view.getInt32(off, true); off += 4;
    if (signerLen !== 32 || off + 32 > txBytes.length) throw new Error('Public key pengirim tidak valid');
    const signerBytes = txBytes.slice(off, off + 32); off += 32;
    const feeMicro = Number(view.getBigInt64(off, true)); off += 8;
    if (feeMicro < 0) throw new Error('Biaya transaksi tidak boleh negatif');
    const deadline = view.getUint32(off, true); off += 4;
    const recipientLen = view.getInt32(off, true); off += 4;
    if (recipientLen !== 40 || off + 40 > txBytes.length) throw new Error('Alamat penerima tidak valid');
    const recipientAddress = new TextDecoder('ascii').decode(txBytes.slice(off, off + 40)); off += 40;
    const amountMicro = Number(view.getBigInt64(off, true)); off += 8;
    if (amountMicro <= 0) throw new Error('Jumlah transaksi harus lebih dari 0');
    const msgFieldLen = view.getInt32(off, true); off += 4;
    if (msgFieldLen < 0 || off + msgFieldLen > txBytes.length) throw new Error('Panjang pesan tidak valid');
    let plainMessage = '';
    if (msgFieldLen > 0) {
      if (msgFieldLen < 8) throw new Error('Format pesan transaksi tidak valid');
      const msgType = view.getInt32(off, true); off += 4;
      const payloadLen = view.getInt32(off, true); off += 4;
      if (payloadLen < 0 || payloadLen !== msgFieldLen - 8 || off + payloadLen > txBytes.length) {
        throw new Error('Panjang payload pesan tidak cocok');
      }
      const payload = txBytes.slice(off, off + payloadLen); off += payloadLen;
      plainMessage = msgType === 1 ? new TextDecoder().decode(payload) : '(pesan terenkripsi/hex)';
    }
    if (off !== txBytes.length) throw new Error('Terdapat byte tambahan mencurigakan di akhir payload transaksi');
    const signatureValid = this.verifyNemSignature(signerBytes, txBytes, sigBytes);
    return {
      network,
      signerPublicKeyHex: this.bytesToHex(signerBytes),
      recipientAddress,
      amountMicro,
      feeMicro,
      nemTimestamp: timeStamp,
      deadline,
      plainMessage,
      signatureValid,
    };
  },
};
