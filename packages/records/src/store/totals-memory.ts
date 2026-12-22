// The totals memory of the record store (docs/design/part-06.md 2.6, 4.1 "packages/records";
// permissions.md §5.2): totals kept for at most `ttlMs` (60 s), per key. The key is built by
// `store/totals.ts`, where the read rule is applied (tenant, type, configuration version, and the
// hash of the query, the compiled read condition with its parameters, the cap and the hidden
// fields), so a total is given only to a caller whose key is equal. This file knows nothing of
// keys: it keeps results, drops stale ones and joins equal requests in flight.
//
// - An entry lives at most `ttlMs` after it was written.
// - It is dropped when the tenant's `head` (the highest change tick the process knows) moved since
//   it was written and the entry is `minMs` (5 s) old or more: a change by someone else shows in
//   the totals within about 5 s once the feed's heads saw it.
// - Beyond `max` entries the oldest goes (`Map` keeps insertion order; a rewrite moves to the end).
// - `run` answers from memory, else joins a computation of the same key already in flight, else
//   computes. A computation that fails is not kept, and every waiter gets its error.
// - `forget(prefix)` drops every entry whose key starts with `prefix`, and keeps nothing of the
//   computations of such keys in flight: the store calls it with the tenant's prefix after a write
//   through it, so a write in this process shows in the next total at once.
import type { TotalsHead, TotalsMemory, TotalsResult } from '../contract.ts';

/** How long an entry lives at most, in milliseconds. */
export const TOTALS_MEMORY_TTL_MS = 60_000;
/** The age after which an entry is dropped once the tenant's head moved, in milliseconds. */
export const TOTALS_MEMORY_MIN_MS = 5_000;
/** The most entries kept; beyond it the oldest goes. */
export const TOTALS_MEMORY_MAX = 2_000;

export interface TotalsMemoryOptions {
  /** How long an entry lives at most; default `TOTALS_MEMORY_TTL_MS`. */
  ttlMs?: number;
  /** The age after which a moved head drops an entry; default `TOTALS_MEMORY_MIN_MS`. */
  minMs?: number;
  /** The most entries kept; default `TOTALS_MEMORY_MAX`. */
  max?: number;
  /** The clock in milliseconds; default `Date.now`. */
  now?: () => number;
}

interface Entry {
  head: TotalsHead;
  at: number;
  result: TotalsResult;
}

export function createTotalsMemory(options: TotalsMemoryOptions = {}): TotalsMemory {
  const ttlMs = options.ttlMs ?? TOTALS_MEMORY_TTL_MS;
  const minMs = options.minMs ?? TOTALS_MEMORY_MIN_MS;
  const max = Math.max(1, options.max ?? TOTALS_MEMORY_MAX);
  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<TotalsResult>>();
  /** Computations in flight that a `forget` or `clear` came after: their result is not kept. */
  const discarded = new WeakSet<Promise<TotalsResult>>();

  const read = (key: string, head: TotalsHead): TotalsResult | undefined => {
    const entry = entries.get(key);
    if (!entry) return undefined;
    const age = now() - entry.at;
    // A clock that went back counts as an old entry: it is not trusted.
    const stale = age < 0 || age >= ttlMs || (entry.head !== head && age >= minMs);
    if (stale) {
      entries.delete(key);
      return undefined;
    }
    return entry.result;
  };

  const write = (key: string, head: TotalsHead, result: TotalsResult): void => {
    entries.delete(key);
    entries.set(key, { head, at: now(), result });
    while (entries.size > max) {
      const oldest = entries.keys().next();
      if (oldest.done) break;
      entries.delete(oldest.value);
    }
  };

  const forget = (prefix: string): void => {
    for (const key of [...entries.keys()]) if (key.startsWith(prefix)) entries.delete(key);
    for (const [key, inFlight] of [...pending]) {
      if (!key.startsWith(prefix)) continue;
      // Its waiters still get its result; a request from now on computes again.
      discarded.add(inFlight);
      pending.delete(key);
    }
  };

  return {
    read,
    write,
    run(key, head, compute) {
      const kept = read(key, head);
      if (kept !== undefined) return Promise.resolve(kept);
      const inFlight = pending.get(key);
      if (inFlight) return inFlight;
      // Started in a later microtask, so a `compute` that throws at once rejects the promise
      // instead of escaping, and the promise is in `pending` before it can settle.
      const started: Promise<TotalsResult> = Promise.resolve()
        .then(compute)
        .then((result) => {
          if (!discarded.has(started)) write(key, head, result);
          return result;
        });
      pending.set(key, started);
      const settled = () => {
        if (pending.get(key) === started) pending.delete(key);
      };
      started.then(settled, settled);
      return started;
    },
    forget,
    clear: () => forget(''),
    get size() {
      return entries.size;
    },
  };
}
