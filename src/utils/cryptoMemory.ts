/**
 * Real Web Crypto API (AES-GCM 256-bit) encrypted local storage layer for ISHA AI.
 * Keeps a device-bound random key inside IndexedDB (never hardcoded in source).
 * Falls back transparently to plain localStorage if Web Crypto / IndexedDB is blocked.
 */

const KEY_DB_NAME = 'isha_keystore_v1';
const KEY_STORE_NAME = 'keys';
const MASTER_KEY_ID = 'local_aes_gcm_key';
const ENC_PREFIX = 'ISHA_ENC_V1:';

let cachedKey: CryptoKey | null = null;

function isWebCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.crypto?.subtle) &&
    typeof window.indexedDB !== 'undefined'
  );
}

function openKeyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(KEY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE_NAME)) {
        db.createObjectStore(KEY_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

async function getOrCreateDeviceKey(): Promise<CryptoKey | null> {
  if (!isWebCryptoAvailable()) return null;
  if (cachedKey) return cachedKey;

  try {
    const db = await openKeyDb();
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE_NAME, 'readonly');
      const getReq = tx.objectStore(KEY_STORE_NAME).get(MASTER_KEY_ID);
      getReq.onsuccess = () => resolve(getReq.result as CryptoKey | undefined);
      getReq.onerror = () => reject(getReq.error);
    });

    if (existing) {
      cachedKey = existing;
      db.close();
      return existing;
    }

    const generated = await window.crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // non-extractable device-bound key
      ['encrypt', 'decrypt']
    );

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KEY_STORE_NAME, 'readwrite');
      const putReq = tx.objectStore(KEY_STORE_NAME).put(generated, MASTER_KEY_ID);
      putReq.onsuccess = () => resolve();
      putReq.onerror = () => reject(putReq.error);
    });

    db.close();
    cachedKey = generated;
    return generated;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function getEncryptionStatus(): Promise<{
  supported: boolean;
  active: boolean;
  algorithm: string;
}> {
  if (!isWebCryptoAvailable()) {
    return { supported: false, active: false, algorithm: 'Plain localStorage (Web Crypto unavailable)' };
  }
  const key = await getOrCreateDeviceKey();
  return {
    supported: true,
    active: Boolean(key),
    algorithm: key ? 'AES-256-GCM (non-extractable IndexedDB key)' : 'Fallback localStorage',
  };
}

export async function saveSecureItem(storageKey: string, value: unknown, encrypt: boolean): Promise<boolean> {
  const json = JSON.stringify(value);
  if (!encrypt) {
    window.localStorage.setItem(storageKey, json);
    return false;
  }
  const key = await getOrCreateDeviceKey();
  if (!key) {
    window.localStorage.setItem(storageKey, json);
    return false;
  }
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(json);
  const cipher = new Uint8Array(
    await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
  );
  const payload = `${ENC_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(cipher)}`;
  window.localStorage.setItem(storageKey, payload);
  return true;
}

export async function loadSecureItem<T>(storageKey: string): Promise<{ data: T | null; encrypted: boolean }> {
  const raw = window.localStorage.getItem(storageKey);
  if (!raw) return { data: null, encrypted: false };

  if (!raw.startsWith(ENC_PREFIX)) {
    try {
      return { data: JSON.parse(raw) as T, encrypted: false };
    } catch {
      return { data: null, encrypted: false };
    }
  }

  try {
    const key = await getOrCreateDeviceKey();
    if (!key) return { data: null, encrypted: true };
    const body = raw.slice(ENC_PREFIX.length);
    const sep = body.indexOf(':');
    if (sep <= 0) return { data: null, encrypted: true };
    const iv = base64ToBytes(body.slice(0, sep));
    const cipher = base64ToBytes(body.slice(sep + 1));
    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource
    );
    const json = new TextDecoder().decode(decrypted);
    return { data: JSON.parse(json) as T, encrypted: true };
  } catch {
    return { data: null, encrypted: true };
  }
}

export function removeSecureItem(storageKey: string): void {
  window.localStorage.removeItem(storageKey);
}
