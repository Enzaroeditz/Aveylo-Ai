import type { CharacterModelFormat } from './types';

export interface StoredThreeModelPackage {
  id: string;
  name: string;
  format: CharacterModelFormat;
  sizeBytes: number;
  savedAt: number;
  modelBuffer: ArrayBuffer;
  companionFiles: Record<string, ArrayBuffer>;
}

const DB_NAME = 'moshi_3d_models_v1';
const STORE_NAME = 'models';
const ACTIVE_KEY = 'active_model';

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openModelsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open model store'));
  });
}

export async function saveActiveThreeModel(
  pkg: StoredThreeModelPackage
): Promise<void> {
  if (!hasIndexedDb()) return;
  const db = await openModelsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(pkg, ACTIVE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save 3D model'));
    };
  });
}

export async function loadActiveThreeModel(): Promise<StoredThreeModelPackage | null> {
  if (!hasIndexedDb()) return null;
  try {
    const db = await openModelsDb();
    return await new Promise<StoredThreeModelPackage | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredThreeModelPackage | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to read 3D model'));
      };
    });
  } catch {
    return null;
  }
}

export async function clearActiveThreeModel(): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    const db = await openModelsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to clear 3D model'));
      };
    });
  } catch {
    // Ignore storage cleanup error
  }
}
