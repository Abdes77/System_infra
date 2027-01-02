/** A small cache whose entries expire after `ttlMs`. One per app, so tests never share one. */
export interface TtlCache<V> {
  get(key: string): V | undefined;
  /** Keeps `value` for `ttlMs`, or for the cache's own time when it is absent. */
  set(key: string, value: V, ttlMs?: number): void;
  /** Drops the entry of `key`, if any. */
  delete(key: string): void;
}

/** With `max`, a cache of more entries than that drops the one set longest ago. */
export function ttlCache<V>(
  ttlMs: number,
  now: () => number = Date.now,
  max = Number.POSITIVE_INFINITY,
): TtlCache<V> {
  const entries = new Map<string, { at: number; ttlMs: number; value: V }>();
  return {
    get(key) {
      const found = entries.get(key);
      if (!found) return undefined;
      if (now() - found.at >= found.ttlMs) {
        entries.delete(key);
        return undefined;
      }
      return found.value;
    },
    set(key, value, ownTtlMs = ttlMs) {
      // Taken out first: a `Map` keeps the place of a key it has, and the first is the oldest.
      entries.delete(key);
      entries.set(key, { at: now(), ttlMs: ownTtlMs, value });
      for (const oldest of entries.keys()) {
        if (entries.size <= max) break;
        entries.delete(oldest);
      }
    },
    delete(key) {
      entries.delete(key);
    },
  };
}

/**
 * Whoever asks for a key while it is being made waits for the same one. What fails does so for those who
 * waited; the next to ask begins again. With `maxMs`, nobody joins what was begun that long ago: what
 * is kept from its question on is then no older for those who waited.
 */
export function onceAtATime<V>(
  maxMs = Number.POSITIVE_INFINITY,
  now: () => number = Date.now,
): (key: string, make: () => Promise<V>) => Promise<V> {
  const making = new Map<string, { begun: number; made: Promise<V> }>();
  return (key, make) => {
    const running = making.get(key);
    if (running !== undefined && now() - running.begun < maxMs) return running.made;
    const mine = {
      begun: now(),
      made: make().finally(() => {
        if (making.get(key) === mine) making.delete(key);
      }),
    };
    making.set(key, mine);
    return mine.made;
  };
}
