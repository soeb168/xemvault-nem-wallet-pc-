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

export interface QuantumSelfTestResult {
  kyberRoundTripPassed: boolean;
  kyberTamperRejected: boolean;
  dilithiumSignVerifyPassed: boolean;
  dilithiumForgeryRejected: boolean;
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

export const PQ_ALGO_TAG = 'MLKEM1024+MLDSA65+AES256GCM+SHA3';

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

  async sealWithFreshHybridBundle(plaintext: string): Promise<{ fingerprintHex: string; envelope: PqEnvelope }> {
    const kyb = ml_kem1024.keygen();
    const dil = ml_dsa65.keygen();
    const fpBytes = this.sha3_256(kyb.publicKey, dil.publicKey);
    const fingerprintHex = NemCryptoEngine.bytesToHex(fpBytes).slice(0, 16).toUpperCase();
    const envelope = await this.sealHybrid(plaintext, kyb.publicKey, dil.secretKey);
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
      return new TextDecoder().decode(plainBuf);
    } finally {
      sharedSecret.fill(0);
      aesKeyBytes.fill(0);
    }
  },

  async runSelfTest(): Promise<QuantumSelfTestResult> {
    try {
      const kyb = ml_kem1024.keygen();
      const dil = ml_dsa65.keygen();
      const sample = `xemvault-pq-selftest-${crypto.getRandomValues(new Uint32Array(1))[0]}`;
      const env = await this.sealHybrid(sample, kyb.publicKey, dil.secretKey);

      let roundTripOk = false;
      try {
        const recovered = await this.openHybrid(env, kyb.secretKey, dil.publicKey);
        roundTripOk = recovered === sample;
      } catch {
        roundTripOk = false;
      }

      const ctBytes = b64Decode(env.ciphertextB64);
      ctBytes[0] ^= 0xff;
      const tamperedEnv: PqEnvelope = { ...env, ciphertextB64: b64Encode(ctBytes) };
      let tamperRejected = false;
      try {
        await this.openHybrid(tamperedEnv, kyb.secretKey, dil.publicKey);
      } catch {
        tamperRejected = true;
      }

      const msg = this.sha3_512(new TextEncoder().encode(sample));
      const sig = ml_dsa65.sign(msg, dil.secretKey);
      const sigOk = ml_dsa65.verify(sig, msg, dil.publicKey);
      const altered = new Uint8Array(msg);
      altered[0] ^= 0x01;
      const forgeryRejected = !ml_dsa65.verify(sig, altered, dil.publicKey);

      return {
        kyberRoundTripPassed: roundTripOk,
        kyberTamperRejected: tamperRejected,
        dilithiumSignVerifyPassed: sigOk,
        dilithiumForgeryRejected: forgeryRejected,
        detail: 'FIPS 203 ML-KEM-1024 + FIPS 204 ML-DSA-65 + AES-256-GCM + SHA3-512 terverifikasi',
      };
    } catch (err) {
      return {
        kyberRoundTripPassed: false,
        kyberTamperRejected: false,
        dilithiumSignVerifyPassed: false,
        dilithiumForgeryRejected: false,
        detail: err instanceof Error ? err.message : 'Gagal menjalankan uji pasca-kuantum',
      };
    }
  },
};
