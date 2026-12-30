import { sha3_256 } from '@noble/hashes/sha3.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { NemNetworkId } from '../types.ts';
import { NemAddressValidator } from './nemAddressValidator.ts';
import { NemCryptoEngine } from './nemCryptoEngine.ts';

export type ParsedNemQr =
  | { kind: 'address'; address: string; label?: string; network: NemNetworkId }
  | { kind: 'plain_key'; privateKeyHex: string; label?: string; network: NemNetworkId }
  | {
      kind: 'encrypted_pc';
      walletName: string;
      encryptedPrivKeyHex: string;
      saltHex: string;
      suggestedNetwork: NemNetworkId;
      expectedAddress?: string;
    }
  | { kind: 'invalid'; reason: string };

function decodePayloadBytes(raw: string): Uint8Array {
  const clean = raw.trim().replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const noPrefix = clean.replace(/^0x/i, '');
  if (noPrefix.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(noPrefix)) {
    return NemCryptoEngine.hexToBytes(noPrefix);
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

async function tryAesCbcDecrypt(keyBytes: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array): Promise<string | null> {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes as unknown as BufferSource,
      'AES-CBC',
      false,
      ['decrypt'],
    );
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-CBC', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource,
    );
    const text = new TextDecoder().decode(plain).trim().replace(/^0x/i, '');
    return NemAddressValidator.isValidPrivateKeyHex(text) ? text : null;
  } catch {
    return null;
  }
}

async function pbkdf2Key(password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  const km = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as unknown as BufferSource, iterations: rounds },
    km,
    256,
  );
  return new Uint8Array(bits);
}

export const NemQrParser = {
  parse(rawContent: string): ParsedNemQr {
    if (rawContent.length > 16_384) {
      return { kind: 'invalid', reason: 'Ukuran payload QR terlalu besar (maks. 16 KB).' };
    }
    const trimmed = rawContent.trim().replace(/^\uFEFF/, '');
    if (!trimmed) return { kind: 'invalid', reason: 'Kode QR kosong.' };

    const sanitizeText = (val: unknown, fallback = ''): string =>
      typeof val === 'string'
        ? val.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 64)
        : fallback;

    if (trimmed.startsWith('{')) {
      try {
        const parsedJson: unknown = JSON.parse(trimmed);
        if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
          return { kind: 'invalid', reason: 'Format JSON QR harus berupa objek.' };
        }
        const root = parsedJson as Record<string, unknown>;
        const type = Number(root.type ?? -1);
        const maybeData = root.data;
        const data: Record<string, unknown> =
          maybeData && typeof maybeData === 'object' && !Array.isArray(maybeData)
            ? (maybeData as Record<string, unknown>)
            : root;
        const netIdRaw = Number(root.network_id ?? data.network_id ?? data.networkId ?? 0);
        const netFromId: NemNetworkId | null = netIdRaw === -104 || netIdRaw === 152 ? 'TESTNET' : netIdRaw === 104 ? 'MAINNET' : null;

        const hasPriv =
          Object.prototype.hasOwnProperty.call(data, 'priv_key') ||
          Object.prototype.hasOwnProperty.call(data, 'enc_priv') ||
          Object.prototype.hasOwnProperty.call(data, 'encryptedPrivateKey');
        if (
          type === 1 ||
          type === 2 ||
          (type === -1 &&
            (Object.prototype.hasOwnProperty.call(data, 'addr') ||
              Object.prototype.hasOwnProperty.call(data, 'address')) &&
            !hasPriv)
        ) {
          const rawAddr = String(data.addr ?? data.address ?? '');
          const addr = NemAddressValidator.normalizeAddress(rawAddr);
          const label = sanitizeText(data.name ?? data.label) || undefined;
          const net = NemAddressValidator.detectNetwork(addr);
          if (!net) return { kind: 'invalid', reason: 'Alamat NEM di dalam QR tidak valid.' };
          return { kind: 'address', address: addr, label, network: net };
        }

        if (type === 3 || hasPriv) {
          const walletName = sanitizeText(data.name ?? data.label, 'Wallet XEM PC') || 'Wallet XEM PC';
          const privKey = String(data.priv_key ?? data.enc_priv ?? data.encryptedPrivateKey ?? '').trim();
          const salt = String(data.salt ?? data.iv ?? '').trim();
          const rawExpected = String(data.addr ?? data.address ?? '');
          const normExpected = rawExpected ? NemAddressValidator.normalizeAddress(rawExpected) : '';
          const expectedAddress = normExpected && NemAddressValidator.isValidAddress(normExpected) ? normExpected : undefined;
          const suggestedNetwork: NemNetworkId =
            (expectedAddress && NemAddressValidator.detectNetwork(expectedAddress)) || netFromId || 'MAINNET';

          if (!privKey) return { kind: 'invalid', reason: 'Data priv_key pada QR Wallet PC tidak ditemukan.' };
          if (!salt && NemAddressValidator.isValidPrivateKeyHex(privKey)) {
            return {
              kind: 'plain_key',
              privateKeyHex: privKey.replace(/^0x/i, ''),
              label: walletName,
              network: suggestedNetwork,
            };
          }
          return {
            kind: 'encrypted_pc',
            walletName,
            encryptedPrivKeyHex: privKey,
            saltHex: salt,
            suggestedNetwork,
            expectedAddress,
          };
        }

        return {
          kind: 'invalid',
          reason: `Tipe QR NEM (${type}) tidak didukung. Gunakan QR Export Wallet PC (type 3), QR Alamat (type 2), atau alamat N…/T….`,
        };
      } catch {
        return { kind: 'invalid', reason: 'Format JSON QR tidak dapat dibaca.' };
      }
    }

    const normAddr = NemAddressValidator.normalizeAddress(trimmed);
    const detectedNet = NemAddressValidator.detectNetwork(normAddr);
    if (detectedNet) {
      return { kind: 'address', address: normAddr, network: detectedNet };
    }

    if (NemAddressValidator.isValidPrivateKeyHex(trimmed)) {
      return { kind: 'plain_key', privateKeyHex: trimmed.replace(/^0x/i, ''), network: 'MAINNET' };
    }

    return { kind: 'invalid', reason: 'Kode QR bukan format Wallet NEM / XEM PC yang dikenal.' };
  },

  async decryptNanoWalletQr(encryptedPrivKeyRaw: string, saltHex: string, password: string): Promise<string> {
    if (!password) throw new Error('Password Wallet PC wajib diisi.');
    const combined = decodePayloadBytes(encryptedPrivKeyRaw);
    if (combined.length <= 16) throw new Error('Data terenkripsi terlalu pendek atau tidak valid.');
    let saltBytes: Uint8Array = new Uint8Array(0);
    try {
      saltBytes = decodePayloadBytes(saltHex);
    } catch {
      saltBytes = new Uint8Array(0);
    }
    const passBytes = new TextEncoder().encode(password);

    const ivCandidates: Array<[Uint8Array, Uint8Array]> = [[combined.slice(0, 16), combined.slice(16)]];
    if (saltBytes.length === 16 && combined.length >= 32) {
      ivCandidates.push([saltBytes, combined]);
    }

    const candidateKeys: Uint8Array[] = [];
    // 1. Keccak-256 x 20
    let k: Uint8Array = new Uint8Array(passBytes);
    for (let i = 0; i < 20; i++) k = NemCryptoEngine.keccak256(k);
    candidateKeys.push(k);

    // 2. Keccak-256(pass || salt) x 20
    if (saltBytes.length > 0) {
      let ks = concatBytes(passBytes, saltBytes);
      for (let i = 0; i < 20; i++) ks = NemCryptoEngine.keccak256(ks);
      candidateKeys.push(ks);
    }

    // 3. SHA3-256 x 20
    let s3: Uint8Array = new Uint8Array(passBytes);
    for (let i = 0; i < 20; i++) s3 = sha3_256(s3);
    candidateKeys.push(s3);

    // 4. SHA-256 x 20
    let s2: Uint8Array = new Uint8Array(passBytes);
    for (let i = 0; i < 20; i++) s2 = sha256(s2);
    candidateKeys.push(s2);

    // 5. Single Keccak-256(password)
    candidateKeys.push(NemCryptoEngine.keccak256(passBytes));

    // 6. PBKDF2-HMAC-SHA256 fallback
    if (saltBytes.length > 0) {
      candidateKeys.push(await pbkdf2Key(password, saltBytes, 1000));
      candidateKeys.push(await pbkdf2Key(password, saltBytes, 2048));
    }

    try {
      for (const [iv, ct] of ivCandidates) {
        if (ct.length === 0 || ct.length % 16 !== 0) continue;
        for (const keyBytes of candidateKeys) {
          const res = await tryAesCbcDecrypt(keyBytes, iv, ct);
          if (res) return res;
        }
      }
      throw new Error(
        'Password tidak cocok atau format enkripsi QR PC berbeda. Pastikan password sama dengan Wallet XEM (NanoWallet) PC Anda.',
      );
    } finally {
      passBytes.fill(0);
      saltBytes.fill(0);
      candidateKeys.forEach((arr) => arr.fill(0));
    }
  },

  async encryptNanoWalletQr(params: {
    walletName: string;
    privateKeyHex: string;
    network: NemNetworkId;
    password: string;
  }): Promise<string> {
    if (params.password.length < 6) {
      throw new Error('Password enkripsi barcode minimal 6 karakter.');
    }
    const cleanPriv = NemCryptoEngine.normalizePrivateKeyHex(params.privateKeyHex);
    const derived = NemCryptoEngine.deriveFromPrivateKeyHex(cleanPriv, params.network);
    const passBytes = new TextEncoder().encode(params.password);
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const iv = new Uint8Array(16);
    crypto.getRandomValues(iv);

    // Derive 32-byte key via Keccak-256(pass || salt) x 20 (NanoWallet-compatible)
    let keyBytes = concatBytes(passBytes, salt);
    for (let i = 0; i < 20; i++) keyBytes = NemCryptoEngine.keccak256(keyBytes);

    try {
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyBytes as unknown as BufferSource,
        'AES-CBC',
        false,
        ['encrypt'],
      );
      const plainBytes = new TextEncoder().encode(cleanPriv);
      const ctBuf = await crypto.subtle.encrypt(
        { name: 'AES-CBC', iv: iv as unknown as BufferSource },
        cryptoKey,
        plainBytes as unknown as BufferSource,
      );
      const combined = concatBytes(iv, new Uint8Array(ctBuf));
      const payload = {
        v: 2,
        type: 3,
        data: {
          name: params.walletName.trim() || 'XemVault Wallet',
          addr: derived.address,
          network_id: params.network === 'TESTNET' ? -104 : 104,
          priv_key: NemCryptoEngine.bytesToHex(combined),
          salt: NemCryptoEngine.bytesToHex(salt),
        },
      };
      plainBytes.fill(0);
      return JSON.stringify(payload);
    } finally {
      passBytes.fill(0);
      keyBytes.fill(0);
    }
  },
};
