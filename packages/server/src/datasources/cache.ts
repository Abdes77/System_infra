// The rows of data sources kept in this process (docs/design/part-09.md 2.40): only answers with
// rows, only small ones, for as long as the data source says. Equal reads at the same moment share
// one call. The key is the caller's and holds everything the rows depend on, the tenant first; who
// may read them is judged before the cache is asked, on every call.
import type { Json } from '@erp/config';
import { ttlCache } from '../middleware/cache.ts';

/** The most bytes the rows of one entry take as JSON; larger ones are not kept. */
const MAX_ENTRY_BYTES = 262_144;
/** The most entries of the process, of all tenants together. */
const MAX_ENTRIES = 200;

/** What a data source kind gives (`DataSourceKind.rows`). */
export type LoadedRows = { rows: Json[][]; truncated: boolean } | { error: string };
export type RowsAnswer =
  | { rows: Json[][]; truncated: boolean; fetchedAt: string; cached: boolean }
  | { error: string };

type Fetched = { rows: Json[][]; truncated: boolean; fetchedAt: string };
/**
 * What is kept: the rows as their JSON text, which takes as much memory as its limit says. As
 * arrays, 256 KB of short cells take five times that, and one tenant can fill all 200 entries.
 */
type Kept = { json: string; truncated: boolean; fetchedAt: string };

export interface RowsCache {
  /**
   * The rows of `key` from memory, or of `load`, kept for `seconds`. A read that joins the call of
   * an equal one gets what that one gets. `key` null: always `load`, nothing shared or kept.
   */
  read(key: string | null, seconds: number, load: () => Promise<LoadedRows>): Promise<RowsAnswer>;
}

/** A cache with its own clock (tests inject one). */
export function rowsCache(options: { now?: () => number } = {}): RowsCache {
  const now = options.now ?? Date.now;
  const kept = ttlCache<Kept>(0, now, MAX_ENTRIES);
  const running = new Map<string, Promise<Fetched | { error: string }>>();

  const fetched = async (load: () => Promise<LoadedRows>) => {
    const res = await load();
    if ('error' in res) return { error: res.error };
    const { rows, truncated } = res;
    return { rows, truncated, fetchedAt: new Date(now()).toISOString() };
  };
  const loadAndKeep = async (key: string, seconds: number, load: () => Promise<LoadedRows>) => {
    try {
      const res = await fetched(load);
      if ('error' in res) return res;
      const { rows, truncated, fetchedAt } = res;
      const json = JSON.stringify(rows);
      if (Buffer.byteLength(json) <= MAX_ENTRY_BYTES) {
        kept.set(key, { json, truncated, fetchedAt }, seconds * 1000);
      }
      return res;
    } finally {
      running.delete(key);
    }
  };
  const fresh = (res: Fetched | { error: string }): RowsAnswer =>
    'error' in res ? res : { ...res, cached: false };

  return {
    async read(key, seconds, load) {
      if (key === null) return fresh(await fetched(load));
      const found = kept.get(key);
      if (found) {
        const { json, truncated, fetchedAt } = found;
        return { rows: JSON.parse(json) as Json[][], truncated, fetchedAt, cached: true };
      }
      let call = running.get(key);
      if (!call) {
        call = loadAndKeep(key, seconds, load);
        running.set(key, call);
      }
      return fresh(await call);
    },
  };
}

let processCache = rowsCache();

/** The rows kept in this process. */
export const sourceRows = (): RowsCache => processCache;

/** Replaces the cache of this process (tests); returns the one it replaced. */
export function setSourceRows(cache: RowsCache): RowsCache {
  const was = processCache;
  processCache = cache;
  return was;
}
