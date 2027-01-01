// The quotas (docs/design/part-06.md 2.12 and 4.2, track T06C): a ceiling on a stored amount
// (records, file bytes, AI tokens of the month), set per plan or tenant as a limit key, measured
// without a scan per request. The amount is read from `platform.usage_daily` through
// `platform_api.usage_now` and kept 60 seconds per process, plus what this process wrote since
// (`noteLocalUsage`, called after each successful usage write of a request): the additions are
// dropped when the entry is read again from the database. A quota of period `now` is measured
// against the newest day's value of its metric (`records` and `storage_bytes` are written by the
// daily sweep and by the job `limits.measure`), one of period `month` against the sum of the UTC
// month (`ai_tokens`). A quota without a value is no quota. `checkQuota` refuses in `enforce` mode
// and for a tenant with `limits.enforce_quotas` 1 (`amountsHold`), and only counts `over.<key>`
// otherwise (`observe`, `mode.ts`). The one exception is
// `ai.tokens_month` of a tenant whose use above it is billed (`QuotaContext.billedBeyond`): neither
// refused nor counted. This file imports nothing of `billing/`: the portal may load it.
import { ERRORS } from '@erp/api-contract';
import { FAIR_USE, fairUseOf, isLimitValue } from '@erp/config';
import { platformApi, type UsageItem, type UsageNow } from '@erp/db';
import { ORPCError } from '@orpc/server';
import { ttlCache } from '../middleware/cache.ts';
import type { UsageCounters } from '../usage.ts';
import { limitsMode, over } from './mode.ts';

/** `now`: the newest day's value of the metric; `month`: its sum over the UTC calendar month. */
export type QuotaPeriod = 'now' | 'month';

export interface QuotaDefinition {
  /** The limit key (`records.count`), in the plan's limits and a tenant override. */
  key: string;
  /** The metric of `platform.usage_daily` it is measured against (`records`). */
  metric: string;
  period: QuotaPeriod;
}

const QUOTAS = new Map<string, QuotaDefinition>();

/**
 * Defines a quota of this process. The same definition again is a no-op; another definition for a
 * key already defined throws, so two parts cannot measure one key differently.
 */
export function defineQuota(def: QuotaDefinition): QuotaDefinition {
  const known = QUOTAS.get(def.key);
  if (known) {
    if (known.metric === def.metric && known.period === def.period) return known;
    throw new Error(`quota "${def.key}" is already defined with another metric or period`);
  }
  if (def.period !== 'now' && def.period !== 'month') {
    throw new Error(`quota "${def.key}": the period must be "now" or "month"`);
  }
  const frozen = Object.freeze({ key: def.key, metric: def.metric, period: def.period });
  QUOTAS.set(def.key, frozen);
  return frozen;
}

/** The quota of a key, when one is defined. */
export const quotaByKey = (key: string): QuotaDefinition | undefined => QUOTAS.get(key);

/** The quotas of this file, which come first in every list. */
const FIRST: readonly string[] = ['records.count', 'storage.bytes', 'ai.tokens_month'];

/**
 * Every quota defined in this process, in one order whatever file was loaded first: those of this
 * file, then the others by key.
 */
export const definedQuotas = (): QuotaDefinition[] => {
  const rank = (q: QuotaDefinition): number => {
    const at = FIRST.indexOf(q.key);
    return at < 0 ? FIRST.length : at;
  };
  return [...QUOTAS.values()].sort((a, b) => rank(a) - rank(b) || (a.key < b.key ? -1 : 1));
};

// The three quotas of track T06C. Later parts call `defineQuota` from their own files.
export const RECORDS_COUNT = defineQuota({
  key: 'records.count',
  metric: 'records',
  period: 'now',
});
export const STORAGE_BYTES = defineQuota({
  key: 'storage.bytes',
  metric: 'storage_bytes',
  period: 'now',
});
export const AI_TOKENS_MONTH = defineQuota({
  key: 'ai.tokens_month',
  metric: 'ai_tokens',
  period: 'month',
});

/**
 * The limit of a quota key in a tenant's limits (plan, then override), read as `fairUseOf` reads
 * its keys: a whole number of 0 or more counts (0 allows nothing more); anything else takes the
 * key's default of `FAIR_USE`, and a key without a default there is no quota (`null`).
 */
export function quotaLimit(limits: Readonly<Record<string, number>>, key: string): number | null {
  const own = Object.hasOwn(limits, key) ? limits[key] : undefined;
  if (isLimitValue(own)) return own;
  const fallback = Object.values(FAIR_USE).find((entry) => entry.key === key)?.default;
  return fallback ?? null;
}

/** One metric of a tenant as a quota reads it: the newest day's value and the month's sum. */
export interface MeasuredMetric {
  latest: number;
  /** `YYYY-MM-DD` (UTC) of `latest`; null when the metric has no row within the last 35 days. */
  latestDay: string | null;
  monthSum: number;
}

/** What `usage_now` gave, plus what this process wrote since, by metric. */
export type MeasuredUsage = Readonly<Record<string, MeasuredMetric>>;

/** Reads the usage of a tenant from the database; the default is `platform_api.usage_now`. */
export type UsageNowReader = (tenantId: string) => Promise<UsageNow[]>;

/** The 60-second usage of tenants in one process. */
export interface QuotaUsageCache {
  /** The tenant's measured usage: from the database at most every 60 seconds, plus local writes. */
  usageNow(tenantId: string): Promise<MeasuredUsage>;
  /**
   * Adds the items a usage write of this process stored to the tenant's cached entry (when it has
   * one), for the metrics of a defined quota; items written with `set` replace a daily value and
   * are left to the next read.
   */
  note(tenantId: string, items: readonly UsageItem[]): void;
}

/** How long a tenant's usage is kept before it is read again from the database. */
export const QUOTA_USAGE_TTL_MS = 60_000;
/**
 * How long one reading may take before all who wait for it are told it failed. Without it one that
 * never ends would hold every later question of its tenant in this process.
 */
export const QUOTA_READ_LIMIT_MS = 5_000;

interface Entry {
  /** The UTC month (`YYYY-MM`) of the clock when the entry was read. */
  month: string;
  /** What `usage_now` gave, by metric. */
  stored: Map<string, UsageNow>;
  /** What this process wrote since the read: metric -> UTC day -> amount. */
  local: Map<string, Map<string, number>>;
}

const monthOf = (at: number): string => new Date(at).toISOString().slice(0, 7);

/** The usage of an entry with its local additions, for the month of the entry. */
function measured(entry: Entry): MeasuredUsage {
  const out: Record<string, MeasuredMetric> = {};
  const metrics = new Set([...entry.stored.keys(), ...entry.local.keys()]);
  for (const metric of metrics) {
    const stored = entry.stored.get(metric);
    const local = entry.local.get(metric) ?? new Map<string, number>();
    let latestDay: string | null = stored?.latestDay ?? null;
    for (const day of local.keys()) if (latestDay === null || day > latestDay) latestDay = day;
    const storedLatest = stored && stored.latestDay === latestDay ? stored.latest : 0;
    const localLatest = latestDay === null ? 0 : (local.get(latestDay) ?? 0);
    let localMonth = 0;
    for (const [day, value] of local) if (day.startsWith(entry.month)) localMonth += value;
    out[metric] = {
      latest: storedLatest + localLatest,
      latestDay,
      monthSum: (stored?.monthSum ?? 0) + localMonth,
    };
  }
  return out;
}

/** `reading`, or an error after `ms`. */
function withinLimit<T>(reading: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('quota: reading the usage took too long')), ms);
  });
  return Promise.race([reading, late]).finally(() => clearTimeout(timer));
}

/**
 * A usage cache with its own reader and clock (tests inject both). An entry is read again after
 * `ttlMs`, and at once when the UTC month of the clock is no longer the month it was read in, so a
 * month quota never counts the last month's sum in a new month.
 */
export function quotaUsageCache(
  options: { read?: UsageNowReader; now?: () => number; ttlMs?: number; readLimitMs?: number } = {},
): QuotaUsageCache {
  const read = options.read ?? ((tenantId) => platformApi().usage_now(tenantId));
  const now = options.now ?? Date.now;
  const entries = ttlCache<Entry>(options.ttlMs ?? QUOTA_USAGE_TTL_MS, now);
  // One reading at a time per tenant and month, shared by all who ask meanwhile (jobs in parallel):
  // a slower second one would put an older figure over what this process wrote since.
  const readings = new Map<string, Promise<Entry>>();
  const readEntry = (tenantId: string): Promise<Entry> => {
    const month = monthOf(now());
    const key = `${tenantId}|${month}`;
    const running = readings.get(key);
    if (running) return running;
    const reading = (async () => {
      // A reading that answers after its limit is left unread: it never reaches the entries.
      const rows = await withinLimit(read(tenantId), options.readLimitMs ?? QUOTA_READ_LIMIT_MS);
      const entry: Entry = {
        month,
        stored: new Map(rows.map((r) => [r.metric, r])),
        local: new Map(),
      };
      entries.set(tenantId, entry);
      return entry;
    })().finally(() => readings.delete(key));
    readings.set(key, reading);
    return reading;
  };
  const current = (tenantId: string): Entry | undefined => {
    const entry = entries.get(tenantId);
    return entry && entry.month === monthOf(now()) ? entry : undefined;
  };
  return {
    async usageNow(tenantId) {
      return measured(current(tenantId) ?? (await readEntry(tenantId)));
    },
    note(tenantId, items) {
      const entry = current(tenantId);
      if (!entry) return;
      const metrics = new Set(definedQuotas().map((q) => q.metric));
      for (const item of items) {
        if (item.tenantId !== tenantId || item.set || !metrics.has(item.metric)) continue;
        if (!Number.isFinite(item.value)) continue;
        const days = entry.local.get(item.metric) ?? new Map<string, number>();
        days.set(item.day, (days.get(item.day) ?? 0) + item.value);
        entry.local.set(item.metric, days);
      }
    },
  };
}

let processCache = quotaUsageCache();

/** The usage cache of this process. */
export const quotaUsage = (): QuotaUsageCache => processCache;

/** Replaces the usage cache of this process (tests); returns the one it replaced. */
export function setQuotaUsage(cache: QuotaUsageCache): QuotaUsageCache {
  const was = processCache;
  processCache = cache;
  return was;
}

/** The tenant's measured usage in this process (60 seconds, plus local writes). */
export function usageNow(tenantId: string): Promise<MeasuredUsage> {
  return processCache.usageNow(tenantId);
}

/** After a successful usage write of this process: adds what it stored to the tenant's entry. */
export function noteLocalUsage(tenantId: string, items: readonly UsageItem[]): void {
  processCache.note(tenantId, items);
}

/** The amount a quota is measured against in a tenant's usage. */
export function usedOf(usage: MeasuredUsage, quota: QuotaDefinition): number {
  const metric = usage[quota.metric];
  if (!metric) return 0;
  return quota.period === 'month' ? metric.monthSum : metric.latest;
}

/** Where a quota is checked: the tenant, its limits and, in a request, the request's counters. */
export interface QuotaContext {
  tenantId: string;
  limits: Readonly<Record<string, number>>;
  /** The request's counters: `over.<key>` is written with the request's usage. */
  usage?: UsageCounters | undefined;
  /** The usage cache; default the process's. */
  cache?: QuotaUsageCache | undefined;
  /**
   * Whether the tenant's use above `ai.tokens_month` is billed (`billedBeyondOf` of
   * `billing/beyond.ts`). Asked only once that limit is reached; without it the quota refuses.
   */
  billedBeyond?: (() => Promise<boolean>) | undefined;
  /**
   * The tenant's live records now, counted no further than `atMost` (`liveRecordsOf` of
   * `limits/record-count.ts`). Asked only for `records.count`, only when the limit refuses and is at
   * most `EXACT_RECORDS_MAX`. Every site that asks for that quota passes it (the check
   * `quota-count`).
   */
  count?: ((atMost: number) => Promise<number>) | undefined;
  /**
   * Whether the call only repeats a create that was carried out (`commandRan` of
   * `limits/record-count.ts`), which adds nothing. Asked only for `records.count`, once its limit is
   * reached and refuses; without it the quota refuses.
   */
  repeats?: (() => Promise<boolean>) | undefined;
}

/** The largest limit of records that is held against the number of the moment. */
export const EXACT_RECORDS_MAX = 5_000;

/**
 * Whether the amounts of a tenant (the quotas and the ceilings) refuse: in `enforce`, and in every
 * mode with `limits.enforce_quotas` 1. Rates and the cap on database work ask `limitsMode` alone.
 */
export const amountsHold = (limits: Readonly<Record<string, number>>): boolean =>
  limitsMode(limits) === 'enforce' || fairUseOf(limits).limitsEnforceQuotas === 1;

/** The data of `QUOTA_EXCEEDED`. */
export interface QuotaRefusal {
  key: string;
  used: number;
  limit: number;
}

/**
 * What a limit that is reached does, the one rule of the quotas and the ceilings: `observe` counts
 * `over.<key>` and lets the call pass (`null`); `enforce`, or a tenant whose amounts hold
 * (`amountsHold`), answers the refusal.
 */
async function reached(ctx: QuotaContext, refusal: QuotaRefusal): Promise<QuotaRefusal | null> {
  if (amountsHold(ctx.limits)) return refusal;
  if (ctx.usage) void over({ usage: ctx.usage, tenantId: ctx.tenantId }, refusal.key);
  else await over({ tenantId: ctx.tenantId }, refusal.key);
  return null;
}

/**
 * Whether one more may be added under the ceiling `key` when the caller counted `used` itself (from
 * its own rows, not the measured usage): `null` when the key has no limit or `used` is under it.
 * At or above it `observe` counts `over.<key>` and answers `null`; `enforce` answers the refusal.
 * The caller makes the count and its write wait for each other.
 */
export async function ceilingRefusal(
  ctx: QuotaContext,
  key: string,
  used: number,
): Promise<QuotaRefusal | null> {
  const limit = quotaLimit(ctx.limits, key);
  if (limit === null || used < limit) return null;
  return reached(ctx, { key, used, limit });
}

/**
 * Whether adding `add` to quota `key` would pass its limit: `null` when the quota has no value or
 * `used + add - 1 < limit`, and at `ai.tokens_month` when the use beyond it is billed
 * (`ctx.billedBeyond`), in both modes and uncounted. Otherwise `observe` counts `over.<key>` and answers `null`; `enforce`
 * answers the refusal. An unknown key throws: a site naming a quota nobody defined is a bug.
 * A limit of `records.count` that refuses and is at most `EXACT_RECORDS_MAX` is held against the
 * records there are now (`ctx.count`, never further than the limit plus one), not against the last
 * measure; a count that fails fails the call. A create that was carried out before (`ctx.repeats`)
 * is not refused. The number is of the moment it is read: calls that run at the same time do not see
 * what the others are adding, so single creates may end above the limit by at most one less than
 * there are, and the next one is refused. The job of an import asks again at each record
 * (`limits/record-room.ts`).
 */
export async function quotaRefusal(
  ctx: QuotaContext,
  key: string,
  add = 1,
): Promise<QuotaRefusal | null> {
  const quota = QUOTAS.get(key);
  if (!quota) throw new Error(`quota "${key}" is not defined`);
  const limit = quotaLimit(ctx.limits, key);
  if (limit === null) return null;
  const exact =
    key === RECORDS_COUNT.key && limit <= EXACT_RECORDS_MAX && amountsHold(ctx.limits)
      ? ctx.count
      : undefined;
  const used = exact
    ? await exact(limit + 1)
    : usedOf(await (ctx.cache ?? processCache).usageNow(ctx.tenantId), quota);
  if (used + add - 1 < limit) return null;
  if (key === AI_TOKENS_MONTH.key && (await ctx.billedBeyond?.())) return null;
  if (key === RECORDS_COUNT.key && amountsHold(ctx.limits) && (await ctx.repeats?.())) return null;
  return reached(ctx, { key, used, limit });
}

/** `QUOTA_EXCEEDED` as an error of a procedure, for the oRPC handler to answer (402). */
export function quotaExceededError(refusal: QuotaRefusal): ORPCError<'QUOTA_EXCEEDED', unknown> {
  const { status, message } = ERRORS.QUOTA_EXCEEDED;
  return new ORPCError('QUOTA_EXCEEDED', {
    defined: true,
    status,
    message,
    data: { key: refusal.key, used: refusal.used, limit: refusal.limit },
  });
}

/**
 * Resolves when the quota `key` has no value, `used + add - 1 < limit` or the use beyond the limit
 * is billed (`ctx.billedBeyond`, only `ai.tokens_month`); otherwise `observe`
 * calls `over(key)` and resolves, `enforce` throws `QUOTA_EXCEEDED` `{ key, used, limit }`. An
 * import checks its row count with `add = rows` before it starts.
 */
export async function checkQuota(ctx: QuotaContext, key: string, add = 1): Promise<void> {
  const refusal = await quotaRefusal(ctx, key, add);
  if (refusal) throw quotaExceededError(refusal);
}
