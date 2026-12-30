export interface HashedSecret {
  hashBase64: string;
  saltBase64: string;
}

const ITERATIONS = 100_000;
const SALT_BYTES = 16;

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

async function pbkdf2(secret: string, salt: Uint8Array): Promise<Uint8Array> {
  const keyMat = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as unknown as BufferSource, iterations: ITERATIONS },
    keyMat,
    256,
  );
  return new Uint8Array(bits);
}

export const WalletLockManager = {
  MIN_PASSWORD_LENGTH: 6,
  MIN_PATTERN_DOTS: 4,

  validatePasswordStrength(password: string): string {
    if (password.length < this.MIN_PASSWORD_LENGTH) {
      throw new Error(`Password minimal ${this.MIN_PASSWORD_LENGTH} karakter.`);
    }
    if (!/\S/.test(password)) {
      throw new Error('Password tidak boleh hanya berisi spasi.');
    }
    return password;
  },

  validatePattern(patternDots: number[]): string {
    const unique = Array.from(new Set(patternDots));
    if (unique.length < this.MIN_PATTERN_DOTS) {
      throw new Error(`Pola minimal menghubungkan ${this.MIN_PATTERN_DOTS} titik.`);
    }
    if (unique.some((d) => d < 0 || d > 8)) {
      throw new Error('Indeks titik pola tidak valid.');
    }
    return unique.join('-');
  },

  encodePattern(patternDots: number[]): string {
    return patternDots.join('-');
  },

  async hashSecret(secret: string): Promise<HashedSecret> {
    const salt = new Uint8Array(SALT_BYTES);
    crypto.getRandomValues(salt);
    const hash = await pbkdf2(secret, salt);
    return { hashBase64: toB64(hash), saltBase64: toB64(salt) };
  },

  async verifySecret(candidate: string, expectedHashBase64: string, saltBase64: string): Promise<boolean> {
    if (!candidate || !expectedHashBase64 || !saltBase64) return false;
    try {
      const expectedHash = fromB64(expectedHashBase64);
      const salt = fromB64(saltBase64);
      if (salt.length < SALT_BYTES || expectedHash.length < 32) return false;
      const candidateHash = await pbkdf2(candidate, salt);
      return constantTimeEqual(candidateHash, expectedHash);
    } catch {
      return false;
    }
  },
};
