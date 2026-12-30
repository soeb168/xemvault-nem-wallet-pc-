const MASTER_KEY_STORAGE = 'xemvault_web_master_key_v1';
const IDB_NAME = 'xemvault_secure_keystore_v1';
const IDB_STORE = 'master_keys';
const IDB_KEY_ID = 'aes_gcm_primary';
const ENVELOPE_PREFIX = 'xv-enc-v1:';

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

let cachedKeyPromise: Promise<CryptoKey> | null = null;
let keyStorageBackend: 'INDEXEDDB_NON_EXTRACTABLE' | 'LOCAL_STORAGE_FALLBACK' | 'MEMORY_ONLY' =
  'MEMORY_ONLY';

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function idbGetKey(): Promise<CryptoKey | null> {
  const db = await openKeyDb();
  try {
    return await new Promise<CryptoKey | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY_ID);
      req.onsuccess = () => resolve((req.result as CryptoKey | undefined) || null);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
  } finally {
    db.close();
  }
}

async function idbPutKey(key: CryptoKey): Promise<void> {
  const db = await openKeyDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(key, IDB_KEY_ID);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('IndexedDB write failed'));
    });
  } finally {
    db.close();
  }
}

async function idbClearKeys(): Promise<void> {
  if (!hasIndexedDb()) return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(IDB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function loadOrCreateMasterKey(): Promise<CryptoKey> {
  // Primary: Non-extractable AES-256-GCM CryptoKey inside IndexedDB.
  // JavaScript/XSS cannot call crypto.subtle.exportKey() to read the raw key bytes.
  if (hasIndexedDb()) {
    try {
      const existing = await idbGetKey();
      if (existing) {
        keyStorageBackend = 'INDEXEDDB_NON_EXTRACTABLE';
        return existing;
      }

      // Seamless migration if a legacy raw base64 master key existed in localStorage
      const legacyRawB64 = typeof localStorage !== 'undefined' ? localStorage.getItem(MASTER_KEY_STORAGE) : null;
      let key: CryptoKey;
      if (legacyRawB64) {
        const raw = fromB64(legacyRawB64);
        try {
          // Import as non-extractable so raw key can no longer be exported from JS
          key = await crypto.subtle.importKey(
            'raw',
            raw as unknown as BufferSource,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt'],
          );
        } finally {
          raw.fill(0);
        }
        await idbPutKey(key);
        // Remove raw plaintext base64 master key from localStorage after migration succeeds
        try {
          localStorage.removeItem(MASTER_KEY_STORAGE);
        } catch {
          // ignore
        }
      } else {
        key = await crypto.subtle.generateKey(
          { name: 'AES-GCM', length: 256 },
          false, // non-extractable!
          ['encrypt', 'decrypt'],
        );
        await idbPutKey(key);
      }
      keyStorageBackend = 'INDEXEDDB_NON_EXTRACTABLE';
      return key;
    } catch {
      // Fallback below if IndexedDB is blocked (e.g., strict private browsing)
    }
  }

  // Fallback for restricted browser contexts without IndexedDB
  if (typeof localStorage !== 'undefined') {
    let rawB64 = localStorage.getItem(MASTER_KEY_STORAGE);
    let raw: Uint8Array;
    if (!rawB64) {
      const gen = new Uint8Array(32);
      crypto.getRandomValues(gen);
      raw = gen;
      localStorage.setItem(MASTER_KEY_STORAGE, toB64(raw));
    } else {
      raw = fromB64(rawB64);
    }
    try {
      const key = await crypto.subtle.importKey(
        'raw',
        raw as unknown as BufferSource,
        'AES-GCM',
        false,
        ['encrypt', 'decrypt'],
      );
      keyStorageBackend = 'LOCAL_STORAGE_FALLBACK';
      return key;
    } finally {
      raw.fill(0);
    }
  }

  // Ephemeral in-memory fallback (e.g., CLI unit tests)
  keyStorageBackend = 'MEMORY_ONLY';
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function getMasterKey(): Promise<CryptoKey> {
  if (!cachedKeyPromise) {
    cachedKeyPromise = loadOrCreateMasterKey();
  }
  return cachedKeyPromise;
}

/**
 * Browser Web Crypto AES-256-GCM Vault matching KeystoreVault contract.
 * - Uses a non-extractable CryptoKey stored in IndexedDB so raw key bytes cannot be exported.
 * - Automatically migrates and removes legacy base64 keys from localStorage.
 * - Each encryption uses a fresh unique 96-bit random IV and GCM authentication tag.
 */
export const KeystoreVault = {
  getStorageBackendLabel(): string {
    if (keyStorageBackend === 'INDEXEDDB_NON_EXTRACTABLE') {
      return 'IndexedDB Non-Extractable Key (AES-256-GCM)';
    }
    if (keyStorageBackend === 'LOCAL_STORAGE_FALLBACK') {
      return 'Fallback Local Storage (AES-256-GCM)';
    }
    return 'Memori Sementara (AES-256-GCM)';
  },

  isNonExtractableActive(): boolean {
    return keyStorageBackend === 'INDEXEDDB_NON_EXTRACTABLE';
  },

  async init(): Promise<void> {
    await getMasterKey();
  },

  async encrypt(plaintext: string): Promise<string> {
    const key = await getMasterKey();
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const data = new TextEncoder().encode(plaintext);
    try {
      const ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as unknown as BufferSource },
        key,
        data as unknown as BufferSource,
      );
      return `${toB64(iv)}:${toB64(new Uint8Array(ct))}`;
    } finally {
      data.fill(0);
    }
  },

  async decrypt(payload: string): Promise<string> {
    const parts = payload.split(':');
    if (parts.length !== 2) throw new Error('Format ciphertext tidak valid');
    const iv = fromB64(parts[0]);
    const ct = fromB64(parts[1]);
    if (iv.length !== 12 || ct.length < 16) {
      throw new Error('Panjang IV atau tag autentikasi AES-GCM tidak valid');
    }
    const key = await getMasterKey();
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ct as unknown as BufferSource,
    );
    return new TextDecoder().decode(plainBuf);
  },

  /**
   * Seals an entire local storage JSON blob into an authenticated AES-256-GCM envelope.
   */
  async sealEnvelope(plaintext: string): Promise<string> {
    const ct = await this.encrypt(plaintext);
    return `${ENVELOPE_PREFIX}${ct}`;
  },

  isSealedEnvelope(raw: string): boolean {
    return raw.startsWith(ENVELOPE_PREFIX);
  },

  /**
   * Opens and verifies authenticity of a sealed local storage envelope.
   * Throws if tampered with or corrupted.
   */
  async openEnvelope(raw: string): Promise<string> {
    if (!this.isSealedEnvelope(raw)) {
      throw new Error('Amplop penyimpanan lokal tidak valid');
    }
    return this.decrypt(raw.slice(ENVELOPE_PREFIX.length));
  },

  /**
   * Completely wipes the local keystore (IndexedDB & fallback localStorage key).
   */
  async resetKeystore(): Promise<void> {
    cachedKeyPromise = null;
    keyStorageBackend = 'MEMORY_ONLY';
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(MASTER_KEY_STORAGE);
      } catch {
        // ignore
      }
    }
    await idbClearKeys();
  },
};
