import { sha3_256, sha3_512 } from '@noble/hashes/sha3.js';
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { NemCryptoEngine } from './nemCryptoEngine.ts';

export interface PqEnvelope {
  algorithm: string;
  encapsulationB64: string;
  ivB64: string;
  ciphertextB64: string;
  sealB64: string;
}

export interface PortablePqBackupBundle {
  format: 'XEMVAULT_PQ_BACKUP_V2';
  version: 2;
  algorithm: string;
  fingerprintHex: string;
  saltB64: string;
  iterations: number;
  envelope: PqEnvelope;
}

export interface QuantumOwnershipProof {
  format: 'XEMVAULT_MLDSA65_PROOF_V1';
  version: 1;
  algorithm: 'ML-DSA-65+SHA3-512';
  address: string;
  message: string;
  messageHashHex: string;
  issuedAt: string;
  fingerprintHex: string;
  publicKeyB64: string;
  signatureB64: string;
}

export interface QuantumSelfTestResult {
  kyberRoundTripPassed: boolean;
  kyberTamperRejected: boolean;
  dilithiumSignVerifyPassed: boolean;
  dilithiumForgeryRejected: boolean;
  portableBackupPassed: boolean;
  proofSignVerifyPassed: boolean;
  detail: string;
}

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

function b64Encode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function b64Decode(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export const PQ_ALGO_TAG = 'MLKEM1024+MLDSA65+AES256GCM+SHA3';
export const PQ_PORTABLE_BACKUP_TAG = 'MLKEM1024+MLDSA65+AES256GCM+SHA3-512+PBKDF2';
export const PQ_PROOF_TAG = 'ML-DSA-65+SHA3-512';
const PQ_DEFAULT_ITERATIONS = 310_000;
const ML_KEM1024_CT_BYTES = 1568;
const ML_DSA65_PK_BYTES = 1952;
const ML_DSA65_SIG_BYTES = 3309;
const KEM_DOMAIN = new TextEncoder().encode('XEMVAULT-MLKEM1024-SEED-V2');
const DSA_DOMAIN = new TextEncoder().encode('XEMVAULT-MLDSA65-SEED-V2');
const PROOF_DOMAIN = new TextEncoder().encode('XEMVAULT-MLDSA65-PROOF-V1');

async function deriveMasterBytesFromPassword(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const passBytes = new TextEncoder().encode(password);
  try {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      passBytes as unknown as BufferSource,
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: salt as unknown as BufferSource,
        iterations,
      },
      keyMaterial,
      512,
    );
    return new Uint8Array(bits);
  } finally {
    passBytes.fill(0);
  }
}

export const QuantumVaultEngine = {
  sha3_256(...inputs: Uint8Array[]): Uint8Array {
    return sha3_256(concat(...inputs));
  },

  sha3_512(...inputs: Uint8Array[]): Uint8Array {
    return sha3_512(concat(...inputs));
  },

  serializeEnvelope(env: PqEnvelope): string {
    return [env.algorithm, env.encapsulationB64, env.ivB64, env.ciphertextB64, env.sealB64].join('|');
  },

  async deriveHybridKeypairsFromPassword(
    password: string,
    salt: Uint8Array,
    iterations = PQ_DEFAULT_ITERATIONS,
  ): Promise<{
    kyb: { publicKey: Uint8Array; secretKey: Uint8Array };
    dil: { publicKey: Uint8Array; secretKey: Uint8Array };
    fingerprintHex: string;
  }> {
    const master = await deriveMasterBytesFromPassword(password, salt, iterations);
    const kemSeed = this.sha3_512(KEM_DOMAIN, salt, master);
    const dsaSeed = this.sha3_512(DSA_DOMAIN, salt, master).slice(0, 32);
    try {
      const kyb = ml_kem1024.keygen(kemSeed);
      const dil = ml_dsa65.keygen(dsaSeed);
      const fpBytes = this.sha3_256(kyb.publicKey, dil.publicKey);
      const fingerprintHex = NemCryptoEngine.bytesToHex(fpBytes).slice(0, 16).toUpperCase();
      return { kyb, dil, fingerprintHex };
    } finally {
      master.fill(0);
      kemSeed.fill(0);
      dsaSeed.fill(0);
    }
  },

  /**
   * Seals a plaintext payload into a portable, password-protected, FULLY RESTORABLE
   * post-quantum backup bundle (FIPS 203 ML-KEM-1024 + FIPS 204 ML-DSA-65 + AES-256-GCM + SHA3-512).
   */
  async sealPortableBackup(
    plaintext: string,
    password: string,
    iterations = PQ_DEFAULT_ITERATIONS,
  ): Promise<{ fingerprintHex: string; bundleJson: string; bundle: PortablePqBackupBundle }> {
    if (!password || password.length < 8) {
      throw new Error('Password amplop tahan kuantum minimal 8 karakter.');
    }
    const safeIterations = Math.min(1_000_000, Math.max(100_000, Math.floor(iterations)));
    const salt = new Uint8Array(32);
    crypto.getRandomValues(salt);
    const { kyb, dil, fingerprintHex } = await this.deriveHybridKeypairsFromPassword(password, salt, safeIterations);
    try {
      const envelope = await this.sealHybrid(plaintext, kyb.publicKey, dil.secretKey);
      const bundle: PortablePqBackupBundle = {
        format: 'XEMVAULT_PQ_BACKUP_V2',
        version: 2,
        algorithm: PQ_PORTABLE_BACKUP_TAG,
        fingerprintHex,
        saltB64: b64Encode(salt),
        iterations: safeIterations,
        envelope,
      };
      return {
        fingerprintHex,
        bundle,
        bundleJson: JSON.stringify(bundle),
      };
    } finally {
      kyb.secretKey.fill(0);
      dil.secretKey.fill(0);
    }
  },

  /**
   * Opens and authenticates a portable post-quantum backup bundle.
   * Re-derives ML-KEM-1024 + ML-DSA-65 keypairs from password + salt, verifies fingerprint,
   * verifies ML-DSA-65 signature, decapsulates ML-KEM-1024 secret, and decrypts AES-256-GCM.
   */
  async openPortableBackup(bundleJson: string, password: string): Promise<{ plaintext: string; fingerprintHex: string }> {
    if (!password) throw new Error('Password cadangan wajib diisi.');
    if (!bundleJson || bundleJson.length > 100_000) {
      throw new Error('Format atau ukuran cadangan kuantum tidak valid.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(bundleJson.trim());
    } catch {
      throw new Error('File/teks cadangan kuantum bukan JSON yang valid.');
    }
    if (!isPlainObject(parsed)) {
      throw new Error('Struktur cadangan kuantum tidak valid.');
    }
    const format = parsed.format;
    const version = parsed.version;
    const algorithm = parsed.algorithm;
    const fingerprintHex = typeof parsed.fingerprintHex === 'string' ? parsed.fingerprintHex.toUpperCase() : '';
    const saltB64 = typeof parsed.saltB64 === 'string' ? parsed.saltB64 : '';
    const iterations = Number(parsed.iterations ?? 0);
    const envRaw = parsed.envelope;

    if (
      format !== 'XEMVAULT_PQ_BACKUP_V2' ||
      version !== 2 ||
      algorithm !== PQ_PORTABLE_BACKUP_TAG ||
      !fingerprintHex ||
      !saltB64 ||
      !Number.isInteger(iterations) ||
      iterations < 100_000 ||
      iterations > 1_000_000 ||
      !isPlainObject(envRaw)
    ) {
      throw new Error('Metadata amplop cadangan pasca-kuantum tidak cocok atau rusak.');
    }

    const salt = b64Decode(saltB64);
    if (salt.length !== 32) {
      throw new Error('Panjang salt cadangan kuantum tidak valid.');
    }

    const envelope: PqEnvelope = {
      algorithm: String(envRaw.algorithm ?? ''),
      encapsulationB64: String(envRaw.encapsulationB64 ?? ''),
      ivB64: String(envRaw.ivB64 ?? ''),
      ciphertextB64: String(envRaw.ciphertextB64 ?? ''),
      sealB64: String(envRaw.sealB64 ?? ''),
    };

    const { kyb, dil, fingerprintHex: derivedFp } = await this.deriveHybridKeypairsFromPassword(
      password,
      salt,
      iterations,
    );
    try {
      if (derivedFp !== fingerprintHex) {
        throw new Error('Password salah — fingerprint kunci pasca-kuantum tidak cocok.');
      }
      const plaintext = await this.openHybrid(envelope, kyb.secretKey, dil.publicKey);
      return { plaintext, fingerprintHex: derivedFp };
    } finally {
      kyb.secretKey.fill(0);
      dil.secretKey.fill(0);
    }
  },

  async sealWithFreshHybridBundle(plaintext: string): Promise<{ fingerprintHex: string; envelope: PqEnvelope }> {
    const kyb = ml_kem1024.keygen();
    const dil = ml_dsa65.keygen();
    const fpBytes = this.sha3_256(kyb.publicKey, dil.publicKey);
    const fingerprintHex = NemCryptoEngine.bytesToHex(fpBytes).slice(0, 16).toUpperCase();
    const envelope = await this.sealHybrid(plaintext, kyb.publicKey, dil.secretKey);
    kyb.secretKey.fill(0);
    dil.secretKey.fill(0);
    return { fingerprintHex, envelope };
  },

  async sealHybrid(plaintext: string, mlKemPublicKey: Uint8Array, mlDsaSecretKey: Uint8Array): Promise<PqEnvelope> {
    const plainBytes = new TextEncoder().encode(plaintext);
    const { cipherText: encapsulation, sharedSecret } = ml_kem1024.encapsulate(mlKemPublicKey);
    const aad = new TextEncoder().encode(PQ_ALGO_TAG);
    const aesKeyBytes = this.sha3_256(aad, sharedSecret);
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);

    try {
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        aesKeyBytes as unknown as BufferSource,
        'AES-GCM',
        false,
        ['encrypt'],
      );
      const ctBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: aad as unknown as BufferSource },
        cryptoKey,
        plainBytes as unknown as BufferSource,
      );
      const ciphertext = new Uint8Array(ctBuf);
      const signedPayload = this.sha3_512(encapsulation, iv, ciphertext);
      const signature = ml_dsa65.sign(signedPayload, mlDsaSecretKey);

      return {
        algorithm: PQ_ALGO_TAG,
        encapsulationB64: b64Encode(encapsulation),
        ivB64: b64Encode(iv),
        ciphertextB64: b64Encode(ciphertext),
        sealB64: b64Encode(signature),
      };
    } finally {
      plainBytes.fill(0);
      sharedSecret.fill(0);
      aesKeyBytes.fill(0);
    }
  },

  async openHybrid(envelope: PqEnvelope, mlKemSecretKey: Uint8Array, mlDsaPublicKey: Uint8Array): Promise<string> {
    if (envelope.algorithm !== PQ_ALGO_TAG) {
      throw new Error('Algoritma envelope PQ tidak dikenali');
    }
    const encapsulation = b64Decode(envelope.encapsulationB64);
    const iv = b64Decode(envelope.ivB64);
    const ciphertext = b64Decode(envelope.ciphertextB64);
    const seal = b64Decode(envelope.sealB64);

    if (
      iv.length !== 12 ||
      ciphertext.length < 16 ||
      encapsulation.length !== ML_KEM1024_CT_BYTES ||
      seal.length !== ML_DSA65_SIG_BYTES
    ) {
      throw new Error('Panjang parameter kriptografi envelope PQ tidak valid');
    }

    const signedPayload = this.sha3_512(encapsulation, iv, ciphertext);
    const valid = ml_dsa65.verify(seal, signedPayload, mlDsaPublicKey);
    if (!valid) {
      throw new Error('Verifikasi tanda tangan pasca-kuantum ML-DSA-65 gagal — data mungkin dimodifikasi!');
    }

    const sharedSecret = ml_kem1024.decapsulate(encapsulation, mlKemSecretKey);
    const aad = new TextEncoder().encode(PQ_ALGO_TAG);
    const aesKeyBytes = this.sha3_256(aad, sharedSecret);
    try {
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        aesKeyBytes as unknown as BufferSource,
        'AES-GCM',
        false,
        ['decrypt'],
      );
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: aad as unknown as BufferSource },
        cryptoKey,
        ciphertext as unknown as BufferSource,
      );
      const plainView = new Uint8Array(plainBuf);
      try {
        return new TextDecoder().decode(plainView);
      } finally {
        plainView.fill(0);
      }
    } finally {
      sharedSecret.fill(0);
      aesKeyBytes.fill(0);
    }
  },

  /**
   * Signs a verifiable post-quantum proof / message using FIPS 204 ML-DSA-65 + SHA3-512.
   * Derives a domain-separated identity keypair from the user's password + NEM address.
   * Never touches, decrypts, or exports the NEM private key.
   */
  async signQuantumProof(
    address: string,
    message: string,
    password: string,
    iterations = PQ_DEFAULT_ITERATIONS,
  ): Promise<{ proof: QuantumOwnershipProof; proofJson: string }> {
    const cleanAddress = address.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanMessage = message.trim();
    if (!cleanAddress || cleanAddress.length < 20) {
      throw new Error('Alamat NEM tidak valid untuk bukti tahan kuantum.');
    }
    if (!cleanMessage || cleanMessage.length > 4000) {
      throw new Error('Pesan wajib diisi (maksimal 4000 karakter).');
    }
    if (!password || password.length < 8) {
      throw new Error('Password identitas kuantum minimal 8 karakter.');
    }
    const safeIterations = Math.min(1_000_000, Math.max(100_000, Math.floor(iterations)));
    const salt = this.sha3_256(PROOF_DOMAIN, new TextEncoder().encode(cleanAddress));
    const master = await deriveMasterBytesFromPassword(password, salt, safeIterations);
    const dsaSeed = this.sha3_512(PROOF_DOMAIN, salt, master).slice(0, 32);
    const issuedAt = new Date().toISOString();
    const messageHashHex = NemCryptoEngine.bytesToHex(
      this.sha3_512(new TextEncoder().encode(cleanMessage)),
    ).toUpperCase();
    const canonical = new TextEncoder().encode(
      `XEMVAULT_MLDSA65_PROOF_V1|1|${PQ_PROOF_TAG}|${cleanAddress}|${messageHashHex}|${issuedAt}`,
    );
    try {
      const dil = ml_dsa65.keygen(dsaSeed);
      try {
        const signature = ml_dsa65.sign(this.sha3_512(canonical), dil.secretKey);
        const fingerprintHex = NemCryptoEngine.bytesToHex(this.sha3_256(dil.publicKey))
          .slice(0, 16)
          .toUpperCase();
        const proof: QuantumOwnershipProof = {
          format: 'XEMVAULT_MLDSA65_PROOF_V1',
          version: 1,
          algorithm: PQ_PROOF_TAG,
          address: cleanAddress,
          message: cleanMessage,
          messageHashHex,
          issuedAt,
          fingerprintHex,
          publicKeyB64: b64Encode(dil.publicKey),
          signatureB64: b64Encode(signature),
        };
        return { proof, proofJson: JSON.stringify(proof, null, 2) };
      } finally {
        dil.secretKey.fill(0);
      }
    } finally {
      master.fill(0);
      dsaSeed.fill(0);
    }
  },

  /**
   * Verifies a signed FIPS 204 ML-DSA-65 proof JSON offline.
   * Rejects any tampering to address, message, hash, timestamp, public key, or signature.
   */
  verifyQuantumProof(proofJson: string): { valid: boolean; reason: string; proof?: QuantumOwnershipProof } {
    if (!proofJson || proofJson.length > 40_000) {
      return { valid: false, reason: 'Ukuran data bukti tidak valid.' };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(proofJson.trim());
    } catch {
      return { valid: false, reason: 'Teks bukti bukan JSON yang valid.' };
    }
    if (!isPlainObject(parsed)) {
      return { valid: false, reason: 'Struktur bukti tidak valid.' };
    }
    if (
      parsed.format !== 'XEMVAULT_MLDSA65_PROOF_V1' ||
      parsed.version !== 1 ||
      parsed.algorithm !== PQ_PROOF_TAG ||
      typeof parsed.address !== 'string' ||
      typeof parsed.message !== 'string' ||
      typeof parsed.messageHashHex !== 'string' ||
      typeof parsed.issuedAt !== 'string' ||
      typeof parsed.fingerprintHex !== 'string' ||
      typeof parsed.publicKeyB64 !== 'string' ||
      typeof parsed.signatureB64 !== 'string'
    ) {
      return { valid: false, reason: 'Metadata bukti ML-DSA-65 tidak lengkap atau tidak cocok.' };
    }

    const expectedHash = NemCryptoEngine.bytesToHex(
      this.sha3_512(new TextEncoder().encode(parsed.message)),
    ).toUpperCase();
    if (expectedHash !== parsed.messageHashHex.toUpperCase()) {
      return { valid: false, reason: 'Hash SHA3-512 pesan tidak cocok — pesan telah diubah!' };
    }

    let pubKey: Uint8Array;
    let sig: Uint8Array;
    try {
      pubKey = b64Decode(parsed.publicKeyB64);
      sig = b64Decode(parsed.signatureB64);
    } catch {
      return { valid: false, reason: 'Encoding base64 kunci publik/tanda tangan rusak.' };
    }
    if (pubKey.length !== ML_DSA65_PK_BYTES || sig.length !== ML_DSA65_SIG_BYTES) {
      return { valid: false, reason: 'Panjang kunci publik atau tanda tangan ML-DSA-65 tidak valid.' };
    }

    const expectedFp = NemCryptoEngine.bytesToHex(this.sha3_256(pubKey)).slice(0, 16).toUpperCase();
    if (expectedFp !== parsed.fingerprintHex.toUpperCase()) {
      return { valid: false, reason: 'Fingerprint SHA3-256 kunci publik tidak cocok.' };
    }

    const canonical = new TextEncoder().encode(
      `XEMVAULT_MLDSA65_PROOF_V1|1|${PQ_PROOF_TAG}|${parsed.address}|${expectedHash}|${parsed.issuedAt}`,
    );
    const ok = ml_dsa65.verify(sig, this.sha3_512(canonical), pubKey);
    if (!ok) {
      return { valid: false, reason: 'Tanda tangan pasca-kuantum ML-DSA-65 TIDAK valid atau dimodifikasi!' };
    }

    return {
      valid: true,
      reason: 'Tanda tangan FIPS 204 ML-DSA-65 + SHA3-512 terverifikasi asli.',
      proof: {
        format: 'XEMVAULT_MLDSA65_PROOF_V1',
        version: 1,
        algorithm: PQ_PROOF_TAG,
        address: parsed.address,
        message: parsed.message,
        messageHashHex: expectedHash,
        issuedAt: parsed.issuedAt,
        fingerprintHex: expectedFp,
        publicKeyB64: parsed.publicKeyB64,
        signatureB64: parsed.signatureB64,
      },
    };
  },

  async runSelfTest(onStage?: (label: string) => void): Promise<QuantumSelfTestResult> {
    const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));
    try {
      onStage?.('ML-KEM-1024 & ML-DSA-65');
      await yieldToUi();
      const kyb = ml_kem1024.keygen();
      await yieldToUi();
      const dil = ml_dsa65.keygen();
      await yieldToUi();
      const sample = `xemvault-pq-selftest-${crypto.getRandomValues(new Uint32Array(1))[0]}`;
      const env = await this.sealHybrid(sample, kyb.publicKey, dil.secretKey);

      let roundTripOk = false;
      try {
        const recovered = await this.openHybrid(env, kyb.secretKey, dil.publicKey);
        roundTripOk = recovered === sample;
      } catch {
        roundTripOk = false;
      }

      await yieldToUi();
      const ctBytes = b64Decode(env.ciphertextB64);
      ctBytes[0] ^= 0xff;
      const tamperedEnv: PqEnvelope = { ...env, ciphertextB64: b64Encode(ctBytes) };
      let tamperRejected = false;
      try {
        await this.openHybrid(tamperedEnv, kyb.secretKey, dil.publicKey);
      } catch {
        tamperRejected = true;
      }

      await yieldToUi();
      const msg = this.sha3_512(new TextEncoder().encode(sample));
      const sig = ml_dsa65.sign(msg, dil.secretKey);
      const sigOk = ml_dsa65.verify(sig, msg, dil.publicKey);
      const altered = new Uint8Array(msg);
      altered[0] ^= 0x01;
      const forgeryRejected = !ml_dsa65.verify(sig, altered, dil.publicKey);

      // Test restorable portable backup round-trip + wrong password rejection
      onStage?.('Cadangan Pulih PQ V2');
      await yieldToUi();
      let portableOk = false;
      try {
        const sealed = await this.sealPortableBackup(sample, 'PqSelfTest#2026', 100_000);
        await yieldToUi();
        const opened = await this.openPortableBackup(sealed.bundleJson, 'PqSelfTest#2026');
        await yieldToUi();
        let wrongPwRejected = false;
        try {
          await this.openPortableBackup(sealed.bundleJson, 'WrongPassword#999');
        } catch {
          wrongPwRejected = true;
        }
        portableOk = opened.plaintext === sample && opened.fingerprintHex === sealed.fingerprintHex && wrongPwRejected;
      } catch {
        portableOk = false;
      }

      // Test post-quantum ownership proof sign/verify + tamper rejection
      onStage?.('Bukti Kepemilikan ML-DSA-65');
      await yieldToUi();
      let proofOk = false;
      try {
        const signed = await this.signQuantumProof(
          'NB3HYYXEBPMK3UI76BKQ7MCXK7B6YPGC3OZ3LZMD',
          sample,
          'PqProofTest#2026',
          100_000,
        );
        await yieldToUi();
        const goodVerify = this.verifyQuantumProof(signed.proofJson);
        const tamperedObj = { ...signed.proof, message: `${sample}-tampered` };
        const badVerify = this.verifyQuantumProof(JSON.stringify(tamperedObj));
        proofOk = goodVerify.valid && !badVerify.valid;
      } catch {
        proofOk = false;
      }

      kyb.secretKey.fill(0);
      dil.secretKey.fill(0);

      return {
        kyberRoundTripPassed: roundTripOk,
        kyberTamperRejected: tamperRejected,
        dilithiumSignVerifyPassed: sigOk,
        dilithiumForgeryRejected: forgeryRejected,
        portableBackupPassed: portableOk,
        proofSignVerifyPassed: proofOk,
        detail: 'FIPS 203 ML-KEM-1024 + FIPS 204 ML-DSA-65 + AES-256-GCM + SHA3-512 + PBKDF2 terverifikasi',
      };
    } catch (err) {
      return {
        kyberRoundTripPassed: false,
        kyberTamperRejected: false,
        dilithiumSignVerifyPassed: false,
        dilithiumForgeryRejected: false,
        portableBackupPassed: false,
        proofSignVerifyPassed: false,
        detail: err instanceof Error ? err.message : 'Gagal menjalankan uji pasca-kuantum',
      };
    }
  },
};
