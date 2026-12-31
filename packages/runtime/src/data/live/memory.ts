// What is kept in memory beside the query cache (TUI17), for the inbox and the meetings: typed
// text, filters, attempts without an answer. One store per query client, so a new client starts
// empty; its values are kept by tenant, user and name. New rights leave it alone (what was typed
// survives them); `clearRuntimeCache()` empties it, and another user in the same client does
// (`followOwner`). Never the browser's storage.
import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { onClientLeft, onRuntimeCacheCleared, tenureOf } from '../cache.ts';

let stores = new WeakMap<QueryClient, Map<string, unknown>>();
const listeners = new Set<() => void>();
const changed = (): void => {
  for (const listener of [...listeners]) listener();
};
onRuntimeCacheCleared(() => {
  stores = new WeakMap();
  changed();
});
onClientLeft((client) => {
  if (stores.delete(client)) changed();
});

export interface Memory {
  get<T>(name: string): T | undefined;
  /** Keeps `value` (never changed in place: a new value is a new object); undefined forgets it. */
  set<T>(name: string, value: T | undefined): void;
}

/**
 * What one member of one tenant keeps in `client`. Once the client is another user's, nothing is put
 * into it any more: an answer that comes late is the earlier user's.
 */
export function memoryOf(client: QueryClient, tenantId: string, userId: string): Memory {
  const tenure = tenureOf(client);
  const keyOf = (name: string): string => JSON.stringify([tenantId, userId, name]);
  return {
    get: <T>(name: string) => stores.get(client)?.get(keyOf(name)) as T | undefined,
    set(name, value) {
      if (tenureOf(client) !== tenure) return;
      const store = stores.get(client) ?? new Map<string, unknown>();
      stores.set(client, store);
      if (value === undefined) store.delete(keyOf(name));
      else store.set(keyOf(name), value);
      changed();
    },
  };
}

/** The value kept under `name`; the component renders again only when that value changes. */
export function useMemory<T>(memory: Memory, name: string): T | undefined {
  return useSyncExternalStore(onMemory, () => memory.get<T>(name));
}

/** Whether something kept in `client`, of any tenant and user, meets `test`. */
export function isKept(
  client: QueryClient,
  test: (name: string, value: unknown, of: { tenantId: string; userId: string }) => boolean,
): boolean {
  for (const [key, value] of stores.get(client) ?? []) {
    const [tenantId = '', userId = '', name = ''] = JSON.parse(key) as string[];
    if (test(name, value, { tenantId, userId })) return true;
  }
  return false;
}

/** Calls `listener` after each change of what is kept; returns the way to take it back. */
export function onMemory(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
