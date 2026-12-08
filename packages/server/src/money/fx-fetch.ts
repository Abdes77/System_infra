// The hourly fetch of reference rates (docs/design/part-14.md D15 and 4.1 "Fetch"): one entry of
// the cron list, `money-rates-fetch`, keeps `platform.fx_rates` current for the whole
// installation, never per tenant. The cron route calls `run(tenantId, budget)` once per tenant per
// minute, so a run with nothing to do costs nothing: `run` ignores `tenantId` (it reaches no
// query, log line or stored value) and returns at once, in this order, when
//   1. this process started a fetch less than five minutes ago;
//   2. the process memory says the cursor `money.rates.fetch` already held the current UTC hour
//      (`YYYY-MM-DDTHH`): no database call for the rest of that hour;
//   3. `budget.remainingMs()` is below 12,000;
//   4. the adapter is `null` (`FX_SOURCE=off`); an adapter that cannot be built (an invalid
//      `FX_SOURCE`) is logged `fx.fetch_failed` at most once per hour per process;
//   5. the cursor holds the current hour (one read; its answer is remembered).
// Otherwise it sets the cursor to the current hour before any download (a failure leaves the
// next hour to try again), downloads `latest()` when the latest stored day is at most four days
// back and `recent()` otherwise, and stores one `fx_rates_put` per day, oldest first. A feed rate
// that differs from the stored rate of the same day is logged `fx.mismatch` and left out.
//
// The process memory. It is module-level (`fxFetchMemory()` makes a fresh one); every function
// here takes an optional `memory` in its options, so a test (T14RS05 among them) or a second
// caller starts from a clean memory with `{ memory: fxFetchMemory() }` and never sees what an
// earlier run of the process remembered.
import { type FxRateItem, type PlatformApi, PlatformApiError, platformApi } from '@erp/db';
import { type FxAdapter, type FxDay, fxAdapter } from '../adapters/fx.ts';
import { scrubError } from '../adapters/scrub.ts';
import type { Budget, CronJob } from '../cron.ts';

export const FX_FETCH_CURSOR = 'money.rates.fetch';
export const FX_FETCH_JOB = 'money-rates-fetch';
const PROVIDER = 'ecb';
/** A process does not start a second fetch within this time of the first. */
export const FX_FETCH_PAUSE_MS = 5 * 60 * 1000;
/** A run with less budget left does not start a fetch. */
export const FX_FETCH_MIN_BUDGET_MS = 12_000;
/** The latest stored day at most this many days back: `latest()` is enough. */
const LATEST_WITHIN_DAYS = 4;
/** Days more than this many days back are never stored by the fetch (the function refuses them). */
const KEEP_DAYS = 120;
const DAY_MS = 86_400_000;

/** What one process remembers between runs. */
export interface FxFetchMemory {
  /** When this process last started a fetch (ms since the epoch, by the clock given). */
  startedAt: number | null;
  /** The hour the cursor was last seen holding (or was set to) by this process. */
  cursorHour: string | null;
  /** The hour an adapter that could not be built was last logged. */
  failedHour: string | null;
}

/** A fresh, empty process memory. */
export function fxFetchMemory(): FxFetchMemory {
  return { startedAt: null, cursorHour: null, failedHour: null };
}

const processMemory = fxFetchMemory();

export interface FxFetchOptions {
  /** The clock; default the real time. The hour and the day are UTC. */
  now?: () => Date;
  /**
   * The rate adapter; default `fxAdapter(process.env, { now })`, resolved at each run. `null`
   * fetches nothing.
   */
  adapter?: FxAdapter | null;
  /** The platform functions; default `platformApi()`. */
  platform?: PlatformApi;
  /** The process memory; default the module's own. */
  memory?: FxFetchMemory;
}

export interface FxFetchResult {
  /** The days stored by a put (a refused day is not counted). */
  days: number;
  /** The rows inserted. */
  inserted: number;
}

const hourOf = (d: Date): string => d.toISOString().slice(0, 13);
const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** A decimal text without trailing zeros of its fraction (`1.50` and `1.5` compare equal). */
const trimRate = (rate: string): string =>
  rate.includes('.') ? rate.replace(/0+$/, '').replace(/\.$/, '') : rate;

const logFailed = (data: Record<string, unknown>) => console.error('fx.fetch_failed', data);

interface Resolved {
  now: () => Date;
  memory: FxFetchMemory;
}

/**
 * The adapter of the options, or the one `FX_SOURCE` chooses. `undefined` when it cannot be
 * built: the error is logged at most once per hour per process.
 */
function resolveAdapter(opts: FxFetchOptions, r: Resolved): FxAdapter | null | undefined {
  if (opts.adapter !== undefined) return opts.adapter;
  try {
    return fxAdapter(process.env, { now: r.now });
  } catch (error) {
    const hour = hourOf(r.now());
    if (r.memory.failedHour !== hour) {
      r.memory.failedHour = hour;
      logFailed({ error: scrubError(error) });
    }
    return undefined;
  }
}

/** True when the cursor holds the current hour (one read; the answer is remembered). */
async function cursorHoldsHour(platform: PlatformApi, memory: FxFetchMemory, hour: string) {
  if (memory.cursorHour === hour) return true;
  const cursor = (await platform.job_cursor_get(FX_FETCH_CURSOR)) ?? '';
  memory.cursorHour = cursor;
  return cursor === hour;
}

/**
 * Fetches the reference rates and stores the missing days, unless the adapter is `null` or the
 * cursor holds the current hour (then `null`). Never throws: a failure is logged
 * `fx.fetch_failed` and answered with `null`.
 */
export async function fetchReferenceRates(
  opts: FxFetchOptions = {},
): Promise<FxFetchResult | null> {
  const r: Resolved = { now: opts.now ?? (() => new Date()), memory: opts.memory ?? processMemory };
  const adapter = resolveAdapter(opts, r);
  if (!adapter) return null;
  const platform = opts.platform ?? platformApi();
  try {
    if (await cursorHoldsHour(platform, r.memory, hourOf(r.now()))) return null;
  } catch (error) {
    logFailed({ error: scrubError(error) });
    return null;
  }
  return fetchNow(adapter, platform, r);
}

async function fetchNow(
  adapter: FxAdapter,
  platform: PlatformApi,
  r: Resolved,
): Promise<FxFetchResult | null> {
  const started = r.now();
  const hour = hourOf(started);
  const today = dayOf(started);
  r.memory.startedAt = started.getTime();
  try {
    // The cursor first: a failure below leaves the next hour to try again, not the next minute.
    await platform.job_cursor_set(FX_FETCH_CURSOR, hour);
    r.memory.cursorHour = hour;

    const latestRows = await platform.fx_rates_on(PROVIDER, today);
    const latestDay = latestRows[0]?.day;
    const feed =
      latestDay !== undefined && daysBetween(latestDay, today) <= LATEST_WITHIN_DAYS
        ? await adapter.latest()
        : await adapter.recent();

    const oldest = shiftDay(today, -KEEP_DAYS);
    const days = feed
      .filter((d) => d.day >= oldest)
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

    let stored = 0;
    let inserted = 0;
    for (const day of days) {
      const items = await itemsOf(day, platform);
      if (items.length === 0) continue;
      try {
        inserted += await platform.fx_rates_put(PROVIDER, items);
        stored++;
      } catch (error) {
        if (!(error instanceof PlatformApiError && error.code === 'INVALID_BATCH')) throw error;
        logFailed({ day: day.day, error: error.code });
      }
    }
    const result = { days: stored, inserted };
    console.info('fx.fetch', result);
    return result;
  } catch (error) {
    logFailed({ error: scrubError(error) });
    return null;
  }
}

/** The items of a feed day, without the rates that differ from those stored for that day. */
async function itemsOf(day: FxDay, platform: PlatformApi): Promise<FxRateItem[]> {
  const rows = await platform.fx_rates_on(PROVIDER, day.day);
  const stored = new Map<string, string>();
  for (const row of rows) if (row.day === day.day) stored.set(row.currency, row.rate);
  const items: FxRateItem[] = [];
  for (const { currency, rate } of day.rates) {
    const have = stored.get(currency);
    if (have !== undefined && trimRate(have) !== trimRate(rate)) {
      console.error('fx.mismatch', { day: day.day, currency, stored: have, feed: rate });
      continue;
    }
    items.push({ day: day.day, currency, rate });
  }
  return items;
}

/** The cron entry `money-rates-fetch`: at most one fetch an hour for the whole installation. */
export function fxFetchJob(opts: FxFetchOptions = {}): CronJob {
  return {
    name: FX_FETCH_JOB,
    // The tenant id is ignored on purpose: the rates are the same for every tenant.
    async run(_tenantId: string, budget: Budget) {
      const r: Resolved = {
        now: opts.now ?? (() => new Date()),
        memory: opts.memory ?? processMemory,
      };
      const now = r.now();
      const { startedAt } = r.memory;
      if (startedAt !== null && now.getTime() - startedAt < FX_FETCH_PAUSE_MS) return;
      const hour = hourOf(now);
      if (r.memory.cursorHour === hour) return;
      if (budget.remainingMs() < FX_FETCH_MIN_BUDGET_MS) return;
      const adapter = resolveAdapter(opts, r);
      if (!adapter) return;
      const platform = opts.platform ?? platformApi();
      try {
        if (await cursorHoldsHour(platform, r.memory, hour)) return;
      } catch (error) {
        logFailed({ error: scrubError(error) });
        return;
      }
      await fetchNow(adapter, platform, r);
    },
  };
}
