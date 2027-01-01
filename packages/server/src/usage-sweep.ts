// The daily usage sweep (docs/ARCHITECTURE.md section 12): once a UTC day, every tenant's seats,
// record count and stored bytes are written to `usage_daily` as `seats`, `records`, `storage_bytes`. It only
// counts and returns no record data. A tenant swept today is remembered with a job cursor per
// tenant, so a second sweep the same day, or a call that continues after a cut-short one, never
// repeats work; the values are written with `set`, so a repeat could not add up either.
import { ConfigConflictError, type EffectiveConfig, effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import { getTenantDb, platformApi, sweepLocalTenants } from '@erp/db';
import { createRecordStore, type SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { countSeats } from './auth/members.ts';
import type { Budget, CronJob } from './cron.ts';
import { KEEPS_BYTES } from './files/stored.ts';

export const USAGE_SWEEP_CURSOR = 'usage.sweep';
const PAGE = 100;

export interface UsageSweepOptions {
  /** The clock; default the real time. The day is the UTC day of this instant. */
  now?: () => Date;
  /** The record types of a tenant; default the published configuration (none when it has none). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** The seats of a tenant; default `countSeats`. */
  seatsOf?: (tenantId: string) => Promise<number>;
}

export interface UsageSweepResult {
  /** The tenants written in this call. */
  swept: number;
  /** True when every active tenant has been swept today. */
  done: boolean;
}

const cursorName = (tenantId: string): string => `${USAGE_SWEEP_CURSOR}:${tenantId}`;

/** The published configuration of a tenant, layers included; empty when it has none. */
export async function publishedConfigOf(tenantId: string): Promise<EffectiveConfig> {
  try {
    return effectiveConfig(await loadConfigInput(tenantId));
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') {
      return { objects: [] };
    }
    throw error;
  }
}

/** The record types of the published configuration of a tenant; none when it has none. */
export async function defaultSchemaOf(tenantId: string): Promise<SchemaView> {
  return toSchemaView(await publishedConfigOf(tenantId));
}

/** The number of live records of the tenant, over all its record types. */
export async function countRecords(tenantId: string, schema: SchemaView): Promise<number> {
  const store = createRecordStore({
    db: getTenantDb(tenantId),
    schema,
    policy: systemPolicy(),
    actor: { userId: null, staffId: null, requestId: 'usage-sweep' },
  });
  let total = 0;
  for (const type of schema.types) {
    const result = await store.totals({
      typeId: type.id,
      measures: [{ fn: 'count' }],
      exactCount: true,
    });
    const value = result.groups[0]?.values[0];
    if (typeof value === 'number') total += value;
  }
  return total;
}

/** The bytes the tenant stores: file rows that keep their bytes and whose upload finished. */
async function storageBytes(tenantId: string): Promise<number> {
  const [row] = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ bytes: string | number }>(
      `select coalesce(sum(size), 0)::bigint as bytes from tenant.file_objects
        where tenant_id = $1::uuid and ${KEEPS_BYTES} and status <> 'uploading'`,
      [tx.tenantId],
    ),
  );
  return Number(row?.bytes ?? 0);
}

/** What `measureTenantUsage` counted and wrote for one tenant. */
export interface MeasuredTenantUsage {
  /** `YYYY-MM-DD` (UTC) the values were written for. */
  day: string;
  seats: number;
  records: number;
  storageBytes: number;
}

/**
 * Counts the tenant's seats, live records and stored bytes and writes them for today (the UTC day
 * of `options.now`) as `seats`, `records` and `storage_bytes` with `set`, without the daily cursor.
 * The daily sweep and the job `limits.measure` both measure through this, so the two never count
 * differently (docs/DECISIONS.md, T06C plan).
 */
export async function measureTenantUsage(
  tenantId: string,
  options: UsageSweepOptions = {},
): Promise<MeasuredTenantUsage> {
  const at = (options.now ?? (() => new Date()))();
  const day = at.toISOString().slice(0, 10);
  const seats = await (options.seatsOf ?? ((id) => countSeats(id)))(tenantId);
  const records = await countRecords(
    tenantId,
    await (options.schemaOf ?? defaultSchemaOf)(tenantId),
  );
  const storage = await storageBytes(tenantId);
  await platformApi().usage_add([
    { tenantId, day, metric: 'seats', value: seats, set: true },
    { tenantId, day, metric: 'records', value: records, set: true },
    { tenantId, day, metric: 'storage_bytes', value: storage, set: true },
  ]);
  return { day, seats, records, storageBytes: storage };
}

/** Writes the three metrics of one tenant for today unless that was done; true when it wrote. */
export async function sweepTenantUsage(
  tenantId: string,
  options: UsageSweepOptions = {},
): Promise<boolean> {
  const at = (options.now ?? (() => new Date()))();
  const day = at.toISOString().slice(0, 10);
  const api = platformApi();
  const name = cursorName(tenantId);
  if ((await api.job_cursor_get(name)) === day) return false;
  await measureTenantUsage(tenantId, { ...options, now: () => at });
  await api.job_cursor_set(name, day);
  return true;
}

/**
 * Sweeps the active tenants of this deployment's region not yet swept today, in id order, and
 * stops when the budget is used up (after at least one tenant, so a tiny budget still
 * progresses). The next call continues with the tenants still missing. `only` limits the walk to some tenants (tests).
 */
export async function sweepUsage(
  budget: Budget,
  options: UsageSweepOptions & { only?: ReadonlySet<string> } = {},
): Promise<UsageSweepResult> {
  let after: string | null = null;
  let swept = 0;
  for (;;) {
    const ids = await sweepLocalTenants(after, PAGE);
    if (ids.length === 0) return { swept, done: true };
    for (const id of ids) {
      after = id;
      if (options.only && !options.only.has(id)) continue;
      if (swept > 0 && budget.expired()) return { swept, done: false };
      if (await sweepTenantUsage(id, options)) swept++;
    }
  }
}

/** The job of the scheduled route: the route walks the tenants, the job sweeps one of them. */
export function usageSweepJob(options: UsageSweepOptions = {}): CronJob {
  return {
    name: 'usage-sweep',
    async run(tenantId) {
      await sweepTenantUsage(tenantId, options);
    },
  };
}
