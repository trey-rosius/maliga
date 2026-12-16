/**
 * Lightweight in-memory Stale-While-Revalidate (SWR) cache for instant tab switching.
 *
 * When a user revisits a portal (Public Ledger, Donor Portal, Org Profile, Field Capture,
 * Trust Ops), cached data renders synchronously on frame 1 (zero skeleton flash), while a
 * background fetch quietly refreshes if the entry is older than `staleMs`.
 */

interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

const store = new Map<string, CacheEntry<unknown>>();

export function getCached<T>(key: string): T | null {
  const entry = store.get(key);
  return entry ? (entry.data as T) : null;
}

export function isCacheFresh(key: string, staleMs = 30_000): boolean {
  const entry = store.get(key);
  if (!entry) return false;
  return Date.now() - entry.updatedAt < staleMs;
}

export function setCached<T>(key: string, data: T): void {
  store.set(key, { data, updatedAt: Date.now() });
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    store.clear();
    return;
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

export function clearClientCache(): void {
  store.clear();
}
