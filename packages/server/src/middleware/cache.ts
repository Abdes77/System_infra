/** A small cache whose entries expire after `ttlMs`. One per app, so tests never share one. */
export interface TtlCache<V> {
  get(key: string): V | undefined;
  set(key: string, value: V): void;
}

export function ttlCache<V>(ttlMs: number, now: () => number = Date.now): TtlCache<V> {
  const entries = new Map<string, { at: number; value: V }>();
  return {
    get(key) {
      const found = entries.get(key);
      if (!found) return undefined;
      if (now() - found.at >= ttlMs) {
        entries.delete(key);
        return undefined;
      }
      return found.value;
    },
    set(key, value) {
      entries.set(key, { at: now(), value });
    },
  };
}
