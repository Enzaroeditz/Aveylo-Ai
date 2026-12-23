import type {
  MemoryCategory,
  MemoryEntry,
  MemoryStoreInterface,
} from '../types/moshi';

const MEMORY_STORAGE_KEY = 'moshi_memories_v1';
const MAX_MEMORIES = 100;
const VALID_CATEGORIES = new Set<MemoryCategory>([
  'preference',
  'fact',
  'contact_note',
  'routine',
]);

function normalizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function normalizeEntry(raw: unknown): MemoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<MemoryEntry>;
  const id = normalizeText(r.id, 80);
  const key = normalizeText(r.key, 80);
  const value = normalizeText(r.value, 400);
  if (!id || !key || !value) return null;

  const category = VALID_CATEGORIES.has(r.category as MemoryCategory)
    ? (r.category as MemoryCategory)
    : 'fact';
  const source = r.source === 'assistant' ? 'assistant' : 'user';
  const createdAt =
    typeof r.createdAt === 'number' && Number.isFinite(r.createdAt)
      ? r.createdAt
      : Date.now();
  const updatedAt =
    typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt)
      ? r.updatedAt
      : createdAt;

  return { id, key, value, category, source, createdAt, updatedAt };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createMemoryStore(storage?: StorageLike | null): MemoryStoreInterface {
  const resolveStorage = (): StorageLike | null => {
    if (storage !== undefined) return storage;
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    return null;
  };

  const readList = (): MemoryEntry[] => {
    const store = resolveStorage();
    if (!store) return [];
    try {
      const raw = store.getItem(MEMORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const clean: MemoryEntry[] = [];
      const seenKeys = new Set<string>();
      for (const item of parsed) {
        const entry = normalizeEntry(item);
        if (!entry) continue;
        const normKey = entry.key.toLowerCase();
        if (seenKeys.has(normKey)) continue;
        seenKeys.add(normKey);
        clean.push(entry);
        if (clean.length >= MAX_MEMORIES) break;
      }
      return clean;
    } catch {
      return [];
    }
  };

  const writeList = (entries: MemoryEntry[]): void => {
    const store = resolveStorage();
    if (!store) return;
    try {
      store.setItem(
        MEMORY_STORAGE_KEY,
        JSON.stringify(entries.slice(0, MAX_MEMORIES))
      );
    } catch (err) {
      console.error('[MOSHI memoryStore] Failed to save memories:', err);
    }
  };

  return {
    getAll() {
      return readList().sort((a, b) => b.updatedAt - a.updatedAt);
    },

    search(query: string) {
      const q = query.trim().toLowerCase();
      const all = readList().sort((a, b) => b.updatedAt - a.updatedAt);
      if (!q) return all;
      const tokens = q.split(/\s+/).filter(Boolean);
      return all.filter((entry) => {
        const haystack = `${entry.key} ${entry.value} ${entry.category}`.toLowerCase();
        return tokens.some((tok) => haystack.includes(tok));
      });
    },

    upsert(input) {
      const key = normalizeText(input.key, 80);
      const value = normalizeText(input.value, 400);
      if (!key || !value) {
        throw new Error('Memory key and value are required.');
      }

      const category = VALID_CATEGORIES.has(input.category as MemoryCategory)
        ? (input.category as MemoryCategory)
        : 'fact';
      const source = input.source === 'assistant' ? 'assistant' : 'user';
      const now = Date.now();
      const list = readList();
      const idx = list.findIndex((e) => e.key.toLowerCase() === key.toLowerCase());

      if (idx >= 0) {
        const updated: MemoryEntry = {
          ...list[idx],
          key,
          value,
          category,
          source,
          updatedAt: now,
        };
        list[idx] = updated;
        writeList(list);
        return updated;
      }

      const created: MemoryEntry = {
        id: `mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
        key,
        value,
        category,
        source,
        createdAt: now,
        updatedAt: now,
      };
      const next = [created, ...list].slice(0, MAX_MEMORIES);
      writeList(next);
      return created;
    },

    update(id, patch) {
      const list = readList();
      const idx = list.findIndex((e) => e.id === id);
      if (idx < 0) return null;

      const current = list[idx];
      const nextKey =
        patch.key !== undefined ? normalizeText(patch.key, 80) : current.key;
      const nextValue =
        patch.value !== undefined ? normalizeText(patch.value, 400) : current.value;
      if (!nextKey || !nextValue) return null;

      const nextCategory =
        patch.category && VALID_CATEGORIES.has(patch.category)
          ? patch.category
          : current.category;

      const updated: MemoryEntry = {
        ...current,
        key: nextKey,
        value: nextValue,
        category: nextCategory,
        updatedAt: Date.now(),
      };
      list[idx] = updated;
      writeList(list);
      return updated;
    },

    remove(id) {
      const list = readList();
      const next = list.filter((e) => e.id !== id);
      if (next.length === list.length) return false;
      writeList(next);
      return true;
    },

    clearAll() {
      const store = resolveStorage();
      if (!store) return;
      try {
        store.removeItem(MEMORY_STORAGE_KEY);
      } catch {
        writeList([]);
      }
    },
  };
}

export const memoryStore = createMemoryStore();
