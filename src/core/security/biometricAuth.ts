export interface BiometricAvailability {
  available: boolean;
  restrictedByFrame: boolean;
  reason?: string;
}

export interface BiometricRegistrationResult {
  ok: boolean;
  credentialIdBase64?: string;
  restrictedByFrame?: boolean;
  message: string;
}

export interface BiometricVerificationResult {
  ok: boolean;
  cancelled?: boolean;
  restrictedByFrame?: boolean;
  message: string;
}

interface PolicyCapableDocument extends Document {
  permissionsPolicy?: {
    allowsFeature?: (feature: string) => boolean;
  };
  featurePolicy?: {
    allowsFeature?: (feature: string) => boolean;
  };
}

const RESTRICTED_MESSAGE =
  'Akses sensor sidik jari dibatasi oleh bingkai preview browser. Gunakan password/pola di sini, atau buka aplikasi di tab baru agar sensor sidik jari aktif.';

function isPolicyBlocked(feature: 'publickey-credentials-create' | 'publickey-credentials-get'): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as PolicyCapableDocument;
  const policy = doc.permissionsPolicy || doc.featurePolicy;
  if (!policy || typeof policy.allowsFeature !== 'function') return false;
  try {
    return policy.allowsFeature(feature) === false;
  } catch {
    return false;
  }
}

function isSecurityRestrictionError(err: unknown): boolean {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  return (
    name === 'SecurityError' ||
    lower.includes('permissions policy') ||
    lower.includes('feature policy') ||
    lower.includes('publickey-credentials') ||
    lower.includes('not enabled in this document')
  );
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function formatWebAuthnError(
  err: unknown,
  mode: 'register' | 'verify',
): { message: string; cancelled: boolean; restrictedByFrame: boolean } {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();

  if (name === 'AbortError' || lower.includes('abort')) {
    return { message: 'Verifikasi sidik jari dibatalkan.', cancelled: true, restrictedByFrame: false };
  }
  if (isSecurityRestrictionError(err)) {
    return {
      message: RESTRICTED_MESSAGE,
      cancelled: false,
      restrictedByFrame: true,
    };
  }
  if (name === 'NotAllowedError') {
    return {
      message:
        mode === 'register'
          ? 'Pendaftaran sidik jari dibatalkan atau ditolak oleh perangkat.'
          : 'Verifikasi sidik jari dibatalkan atau tidak cocok. Coba lagi atau gunakan password/pola.',
      cancelled: true,
      restrictedByFrame: false,
    };
  }
  if (name === 'InvalidStateError') {
    return {
      message: 'Kredensial sidik jari sudah terdaftar pada perangkat ini.',
      cancelled: false,
      restrictedByFrame: false,
    };
  }
  if (name === 'NotSupportedError') {
    return {
      message: 'Browser atau perangkat ini tidak mendukung autentikasi sidik jari (WebAuthn platform).',
      cancelled: false,
      restrictedByFrame: false,
    };
  }
  return {
    message: raw || (mode === 'register' ? 'Gagal mendaftarkan sidik jari.' : 'Gagal memverifikasi sidik jari.'),
    cancelled: false,
    restrictedByFrame: false,
  };
}

export const BiometricAuth = {
  isApiSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.PublicKeyCredential !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.credentials) &&
      typeof navigator.credentials.create === 'function' &&
      typeof navigator.credentials.get === 'function'
    );
  },

  isPolicyAllowed(mode: 'create' | 'get' | 'both' = 'both'): boolean {
    if (mode === 'create') return !isPolicyBlocked('publickey-credentials-create');
    if (mode === 'get') return !isPolicyBlocked('publickey-credentials-get');
    return !isPolicyBlocked('publickey-credentials-create') && !isPolicyBlocked('publickey-credentials-get');
  },

  async getAvailability(mode: 'create' | 'get' | 'both' = 'both'): Promise<BiometricAvailability> {
    if (!this.isApiSupported()) {
      return {
        available: false,
        restrictedByFrame: false,
        reason: 'Browser ini belum mendukung autentikasi sidik jari (WebAuthn). Gunakan password atau pola.',
      };
    }
    if (!this.isPolicyAllowed(mode)) {
      return {
        available: false,
        restrictedByFrame: true,
        reason: RESTRICTED_MESSAGE,
      };
    }
    try {
      const ok = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!ok) {
        return {
          available: false,
          restrictedByFrame: false,
          reason: 'Sensor sidik jari / biometrik perangkat tidak terdeteksi di browser ini.',
        };
      }
      return { available: true, restrictedByFrame: false };
    } catch (err) {
      if (isSecurityRestrictionError(err)) {
        return { available: false, restrictedByFrame: true, reason: RESTRICTED_MESSAGE };
      }
      return {
        available: false,
        restrictedByFrame: false,
        reason: 'Sensor sidik jari / biometrik perangkat tidak terdeteksi di browser ini.',
      };
    }
  },

  async isPlatformAvailable(): Promise<boolean> {
    const status = await this.getAvailability('both');
    return status.available;
  },

  async registerFingerprint(label = 'Pemilik XemVault'): Promise<BiometricRegistrationResult> {
    const status = await this.getAvailability('create');
    if (!status.available) {
      return {
        ok: false,
        restrictedByFrame: status.restrictedByFrame,
        message: status.reason || 'Sensor sidik jari / biometrik perangkat tidak terdeteksi di browser ini.',
      };
    }

    try {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const userId = new Uint8Array(16);
      crypto.getRandomValues(userId);

      const cred = (await navigator.credentials.create({
        publicKey: {
          challenge: challenge as unknown as BufferSource,
          rp: { name: 'XemVault' },
          user: {
            id: userId as unknown as BufferSource,
            name: 'xemvault-owner',
            displayName: label,
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 }, // ES256
            { type: 'public-key', alg: -257 }, // RS256
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred',
          },
          timeout: 60_000,
          attestation: 'none',
        },
      })) as PublicKeyCredential | null;

      if (!cred || !cred.rawId || cred.rawId.byteLength === 0) {
        return { ok: false, message: 'Gagal memperoleh kredensial sidik jari dari perangkat.' };
      }

      return {
        ok: true,
        credentialIdBase64: toB64(new Uint8Array(cred.rawId)),
        message: 'Sidik jari berhasil didaftarkan untuk otorisasi dompet & pengiriman.',
      };
    } catch (err) {
      const formatted = formatWebAuthnError(err, 'register');
      return { ok: false, restrictedByFrame: formatted.restrictedByFrame, message: formatted.message };
    }
  },

  async verifyFingerprint(credentialIdBase64: string): Promise<BiometricVerificationResult> {
    if (!credentialIdBase64) {
      return { ok: false, message: 'Sidik jari belum didaftarkan di Pengaturan.' };
    }
    if (!this.isApiSupported()) {
      return {
        ok: false,
        message: 'Browser ini tidak mendukung autentikasi sidik jari. Gunakan password atau pola.',
      };
    }
    if (!this.isPolicyAllowed('get')) {
      return {
        ok: false,
        restrictedByFrame: true,
        message: RESTRICTED_MESSAGE,
      };
    }

    try {
      const expectedId = fromB64(credentialIdBase64);
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);

      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: challenge as unknown as BufferSource,
          allowCredentials: [
            {
              type: 'public-key',
              id: expectedId as unknown as BufferSource,
              transports: ['internal'],
            },
          ],
          userVerification: 'required',
          timeout: 60_000,
        },
      })) as PublicKeyCredential | null;

      if (!assertion || !assertion.rawId) {
        return { ok: false, message: 'Tidak ada respons sidik jari dari perangkat.' };
      }

      const returnedId = new Uint8Array(assertion.rawId);
      if (!constantTimeEqual(returnedId, expectedId)) {
        return { ok: false, message: 'Kredensial sidik jari tidak cocok dengan pemilik dompet.' };
      }

      const resp = assertion.response as AuthenticatorAssertionResponse | undefined;
      if (resp && resp.authenticatorData && resp.authenticatorData.byteLength >= 33) {
        const flags = new Uint8Array(resp.authenticatorData)[32];
        const userPresent = (flags & 0x01) !== 0;
        const userVerified = (flags & 0x04) !== 0;
        if (!userPresent || !userVerified) {
          return { ok: false, message: 'Verifikasi biometrik pemilik tidak terpenuhi oleh perangkat.' };
        }
      }

      return { ok: true, message: 'Sidik jari pemilik terverifikasi.' };
    } catch (err) {
      const formatted = formatWebAuthnError(err, 'verify');
      return {
        ok: false,
        cancelled: formatted.cancelled,
        restrictedByFrame: formatted.restrictedByFrame,
        message: formatted.message,
      };
    }
  },
};
