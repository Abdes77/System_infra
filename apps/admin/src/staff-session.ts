// Whose session the cache of the staff console is of. Another staff member may sign in in another
// tab: this page learns it from its next `me`. No key of the cache names the staff member, so in the
// tick in which `me` names another one everything read for the one before leaves the cache, also
// what is on screen or still under way, and every save that waits. `Root` hears it in the same tick
// (`staffChanges`) and draws the pages anew before the browser paints.
import type { QueryClient } from '@tanstack/react-query';
import { isPlatformDesignKey } from './design';

let staffId: string | null = null;
let changes = 0;
const listeners = new Set<() => void>();

/** Watches the `me` of `client` from now on. */
export function followStaff(client: QueryClient): void {
  const cache = client.getQueryCache();
  cache.subscribe(({ type, query }) => {
    if (type !== 'updated' || query.queryKey[0] !== 'me') return;
    const now = (query.state.data as { staffId?: string } | undefined)?.staffId;
    if (now === undefined || now === staffId) return;
    const other = staffId !== null;
    staffId = now;
    if (!other) return;
    for (const held of cache.getAll()) {
      if (held !== query && !isPlatformDesignKey(held.queryKey)) cache.remove(held);
    }
    client.getMutationCache().clear();
    changes += 1;
    for (const listener of [...listeners]) listener();
  });
}

/** The session is over: only the platform default design, which needs none, stays. */
export function forgetStaff(client: QueryClient): void {
  staffId = null;
  client.removeQueries({ predicate: (query) => !isPlatformDesignKey(query.queryKey) });
  client.getMutationCache().clear();
}

/** How often the staff member changed under this page; a store for `useSyncExternalStore`. */
export const staffChanges = {
  get: () => changes,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
