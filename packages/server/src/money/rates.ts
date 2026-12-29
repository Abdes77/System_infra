// The rate source (docs/design/part-14.md D7, D8, 4.2 "Rate source", section 10 "Money"): one
// function answers "the rate from X to Y on day D for this tenant" for every caller of part 14 and
// for the parts after it. The candidates are the tenant's manual rate of the pair, its manual rate
// of the reversed pair (inverted) and, for rate type `spot` only, the ECB reference rate of that
// day (direct when one side is EUR, otherwise crossed through EUR with both rates of one day).
// `pickRate` of `@erp/money` chooses; its answer is used unchanged. Rates stay strings throughout:
// read as `trim_scale(rate)::text`, computed by `@erp/money` in `BigInt`, never a JS number.
//
// Manual rates are read through the tenant handle (`getTenantDb(tenantId)` or `deps.db`), one
// statement for both directions of the pair, and are never cached. Reference rates are public
// data read through the platform function `fx_rates_on`; their rows are cached in the process for
// ten minutes per asked day, keyed `ecb|<day>` only: no tenant id, no manual rate, nothing read
// through a tenant handle enters the cache. The process-wide cache serves `platformApi`; a source
// built with an injected `deps.platform` uses a cache of that platform object alone, so tests with
// a fake platform never see rows another test cached.
import {
  type FxRateRow,
  getTenantDb,
  type PlatformApi,
  platformApi,
  type TenantDb,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import {
  crossRate,
  invertRate,
  isStale,
  pickRate,
  type Rate,
  type RateCandidate,
} from '@erp/money';

export interface RateQuery {
  from: string;
  to: string;
  /** `YYYY-MM-DD`. */
  day: string;
  /** Default `spot`. */
  rateType?: string;
}
export interface RateAnswer {
  rate: Rate;
  day: string;
  source: 'same' | 'manual' | 'ecb';
  stale: boolean;
}
export interface RateSource {
  rateOn(q: RateQuery): Promise<RateAnswer | null>;
}
export interface RateSourceDeps {
  platform?: PlatformApi;
  db?: TenantDb;
  now?: () => Date;
}

const PROVIDER = 'ecb';
const REFERENCE_BASE = 'EUR';
const SPOT = 'spot';
/** How long the reference rows of one asked day are kept. */
export const REFERENCE_CACHE_TTL_MS = 10 * 60 * 1000;
/** The most asked days one cache keeps; the oldest entry goes first. */
export const REFERENCE_CACHE_MAX_KEYS = 300;

const CODE_FORM = /^[A-Z]{3}$/;
const DAY_FORM = /^\d{4}-\d{2}-\d{2}$/;
/** The column check of `tenant.exchange_rates.rate_type`. */
const RATE_TYPE_FORM = /^[a-z][a-z0-9_]{0,19}$/;

// ---------- the reference-rate cache ----------

interface CacheEntry {
  at: number;
  rows: readonly FxRateRow[];
}
type ReferenceCache = Map<string, CacheEntry>;

/** The process-wide cache of `platformApi`'s reference rows. */
const sharedCache: ReferenceCache = new Map();
/** One cache per injected platform object (a fake in tests). */
let injectedCaches = new WeakMap<PlatformApi, ReferenceCache>();

function cacheFor(platform: PlatformApi | undefined): ReferenceCache {
  if (platform === undefined) return sharedCache;
  let cache = injectedCaches.get(platform);
  if (!cache) {
    cache = new Map();
    injectedCaches.set(platform, cache);
  }
  return cache;
}

const cacheKey = (day: string): string => `${PROVIDER}|${day}`;

/** Test only: empties the process-wide cache and forgets every injected platform's cache. */
export function clearReferenceRateCache(): void {
  sharedCache.clear();
  injectedCaches = new WeakMap();
}

/**
 * Test only: the entries of the process-wide cache, or of the cache of an injected platform, as
 * plain copies (key, rows), oldest first.
 */
export function referenceRateCacheEntries(
  platform?: PlatformApi,
): { key: string; rows: FxRateRow[] }[] {
  const cache = platform === undefined ? sharedCache : injectedCaches.get(platform);
  if (!cache) return [];
  return [...cache.entries()].map(([key, entry]) => ({
    key,
    rows: entry.rows.map((row) => ({ ...row })),
  }));
}

/** The reference rows of an asked day, from the cache while fresh; a failed call is not kept. */
async function referenceRows(
  platform: PlatformApi | undefined,
  day: string,
  now: () => Date,
): Promise<readonly FxRateRow[]> {
  const cache = cacheFor(platform);
  const key = cacheKey(day);
  const hit = cache.get(key);
  const time = now().getTime();
  if (hit && time - hit.at < REFERENCE_CACHE_TTL_MS && time >= hit.at) return hit.rows;
  const fetched = await (platform ?? platformApi()).fx_rates_on(PROVIDER, day);
  const rows: readonly FxRateRow[] = Object.freeze(
    fetched.map((row) =>
      Object.freeze({ day: row.day, base: row.base, currency: row.currency, rate: row.rate }),
    ),
  );
  cache.delete(key);
  cache.set(key, { at: time, rows });
  while (cache.size > REFERENCE_CACHE_MAX_KEYS) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return rows;
}

// ---------- candidates ----------

/** `fn()`, or `null` when the result is not a rate (`@erp/money` throws `RangeError`). */
function rateOrNull(fn: () => Rate): Rate | null {
  try {
    return fn();
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** The reference candidate of the pair from the rows of one returned day, or none. */
function referenceCandidate(
  rows: readonly FxRateRow[],
  from: string,
  to: string,
): RateCandidate | null {
  const euro = rows.filter((row) => row.base === REFERENCE_BASE);
  // `fx_rates_on` answers one day; should it ever answer more, only the latest day counts, so a
  // cross rate never mixes the rates of two days.
  let day: string | null = null;
  for (const row of euro) if (day === null || row.day > day) day = row.day;
  if (day === null) return null;
  const perEuro = new Map<string, Rate>();
  for (const row of euro) if (row.day === day) perEuro.set(row.currency, row.rate);
  let rate: Rate | null = null;
  if (from === REFERENCE_BASE) {
    const quote = perEuro.get(to);
    rate = quote === undefined ? null : quote;
  } else if (to === REFERENCE_BASE) {
    const base = perEuro.get(from);
    rate = base === undefined ? null : rateOrNull(() => invertRate(base));
  } else {
    const base = perEuro.get(from);
    const quote = perEuro.get(to);
    rate =
      base === undefined || quote === undefined ? null : rateOrNull(() => crossRate(base, quote));
  }
  return rate === null ? null : { rate, day, source: 'ecb', reversed: false };
}

/**
 * The ECB reference rate of the pair on a day, from the shared cache; null without one or when it
 * is more than 7 days older.
 */
export async function referenceRateOn(
  platform: PlatformApi,
  from: string,
  to: string,
  day: string,
  now: () => Date = () => new Date(),
): Promise<Rate | null> {
  if (from === to) return '1';
  const rows = await referenceRows(platform, day, now);
  const candidate = referenceCandidate(rows, from, to);
  return candidate === null || isStale(candidate.day, day) ? null : candidate.rate;
}

type ManualRow = {
  base: string;
  quote: string;
  day: string;
  rate: string;
};

/** The tenant's latest manual row on or before the day for each direction of the pair. */
async function manualCandidates(db: TenantDb, q: Required<RateQuery>): Promise<RateCandidate[]> {
  const rows = await db.read((tx) =>
    tx.query<ManualRow>(
      `select distinct on (base, quote) base, quote, day::text as day,
              trim_scale(rate)::text as rate
         from tenant.exchange_rates
        where tenant_id = $1::uuid and rate_type = $2 and day <= $5::date
          and ((base = $3 and quote = $4) or (base = $4 and quote = $3))
        order by base, quote, day desc`,
      [tx.tenantId, q.rateType, q.from, q.to, q.day],
    ),
  );
  const candidates: RateCandidate[] = [];
  for (const row of rows) {
    if (row.base === q.from && row.quote === q.to) {
      candidates.push({ rate: row.rate, day: row.day, source: 'manual', reversed: false });
    } else if (row.base === q.to && row.quote === q.from) {
      const reversed = rateOrNull(() => invertRate(row.rate));
      if (reversed !== null) {
        candidates.push({ rate: reversed, day: row.day, source: 'manual', reversed: true });
      }
    }
  }
  return candidates;
}

// ---------- the query ----------

/** A real calendar day `YYYY-MM-DD` (checked in UTC). */
export function isRealDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_FORM.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function checkedQuery(q: RateQuery): Required<RateQuery> {
  const query = (q ?? {}) as Partial<RateQuery>;
  const rateType = query.rateType === undefined ? SPOT : query.rateType;
  const issues: ValidationIssue[] = [];
  const code = (value: unknown): boolean => typeof value === 'string' && CODE_FORM.test(value);
  if (!code(query.from)) issues.push({ path: 'from', code: 'invalid_value' });
  if (!code(query.to)) issues.push({ path: 'to', code: 'invalid_value' });
  if (!isRealDay(query.day)) issues.push({ path: 'day', code: 'invalid_value' });
  if (typeof rateType !== 'string' || !RATE_TYPE_FORM.test(rateType)) {
    issues.push({ path: 'rateType', code: 'invalid_value' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return { from: query.from as string, to: query.to as string, day: query.day as string, rateType };
}

/**
 * The rate source of one tenant. `deps.db` replaces `getTenantDb(tenantId)` (taken at the first
 * manual read) and must be a handle of that tenant (else this throws), `deps.platform` replaces
 * `platformApi` with a cache of its own, and `deps.now` is the clock of the cache.
 */
export function rateSourceFor(tenantId: string, deps: RateSourceDeps = {}): RateSource {
  // A handle of another tenant would answer that tenant's manual rates as this tenant's: refused
  // before anything is read (design 5, item 3: every tenant read is the asked tenant's).
  if (deps.db !== undefined && deps.db.tenantId !== tenantId) {
    throw new Error('rateSourceFor: the tenant handle is not of the asked tenant');
  }
  const now = deps.now ?? (() => new Date());
  let db: TenantDb | undefined = deps.db;
  const tenantDb = (): TenantDb => {
    db ??= getTenantDb(tenantId);
    return db;
  };
  return {
    async rateOn(q: RateQuery): Promise<RateAnswer | null> {
      const query = checkedQuery(q);
      if (query.from === query.to) {
        return { rate: '1', day: query.day, source: 'same', stale: false };
      }
      const [manual, reference] = await Promise.all([
        manualCandidates(tenantDb(), query),
        query.rateType === SPOT
          ? referenceRows(deps.platform, query.day, now).then((rows) =>
              referenceCandidate(rows, query.from, query.to),
            )
          : Promise.resolve(null),
      ]);
      const candidates = reference === null ? manual : [...manual, reference];
      const picked = pickRate(candidates, query.day);
      if (picked === null) return null;
      const source: RateAnswer['source'] = picked.source;
      return {
        rate: picked.rate,
        day: picked.day,
        source,
        stale: isStale(picked.day, query.day),
      };
    },
  };
}
