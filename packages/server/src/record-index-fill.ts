// The job `record-index-fill` of the scheduled route (docs/design/part-01.md §2.3 fork 4, §4.9):
// the background fill of the shared record index. Per tenant and call:
// 1. Once a UTC day (job cursor `record_index.ensure:<tenantId>`, and kept in memory for the
//    process): load the schema and give every flagged, supported field a state row. This is how a
//    field flagged later, on a type nobody writes, is picked up without a release.
// 2. Every call: one query for a not-ready state row; only when there is one, load the schema and
//    fill, within 5 seconds or a third of what the route has left, whichever is less, so the other
//    jobs and tenants still run. The online step `0101_launch_record_index_fill` calls the same
//    two functions of `@erp/records`.
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import {
  ensureRecordIndexFields,
  type FillResult,
  fillRecordIndex,
  type SchemaView,
} from '@erp/records';
import type { Budget, CronJob } from './cron.ts';
import { defaultSchemaOf } from './usage-sweep.ts';

export const RECORD_INDEX_ENSURE_CURSOR = 'record_index.ensure';
/** The most one call may spend on the fill of one tenant. */
export const RECORD_INDEX_FILL_CAP_MS = 5_000;

export interface RecordIndexFillOptions {
  /** The clock of the day of pass 1 and of the 60-second rule; default the real time. */
  now?: () => Date;
  /** The record types of a tenant; default the published configuration (none when it has none). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** The tenant handle; default `getTenantDb`. */
  dbOf?: (tenantId: string) => TenantDb;
  /** The cap of one call; default 5 seconds. */
  capMs?: number;
}

const cursorName = (tenantId: string): string => `${RECORD_INDEX_ENSURE_CURSOR}:${tenantId}`;

/** A budget that ends when `budget` does, or after `min(capMs, a third of what is left)`. */
export function cappedBudget(budget: Budget, capMs: number): Budget {
  const left = budget.remainingMs();
  const floor = left - Math.min(capMs, left / 3);
  return {
    remainingMs: () => Math.max(0, budget.remainingMs() - floor),
    expired: () => budget.expired() || budget.remainingMs() <= floor,
  };
}

/** True when the tenant has a not-ready state row: the one query of a tenant with nothing to fill. */
async function hasOpenField(db: TenantDb): Promise<boolean> {
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.record_index_fields
        where tenant_id = $1::uuid and not ready limit 1`,
      [db.tenantId],
    ),
  );
  return rows.length > 0;
}

export interface RecordIndexFillRun {
  /** True when pass 1 ran in this call. */
  ensured: boolean;
  /** The fill of this call; null when nothing was open. */
  fill: FillResult | null;
}

/** One call for one tenant: pass 1 once a day, then the fill within the cap. */
export async function fillTenantRecordIndex(
  tenantId: string,
  budget: Budget,
  options: RecordIndexFillOptions = {},
  ensuredDays: Map<string, string> = new Map(),
): Promise<RecordIndexFillRun> {
  const now = options.now ?? (() => new Date());
  const db = (options.dbOf ?? getTenantDb)(tenantId);
  const schemaOf = options.schemaOf ?? defaultSchemaOf;
  let schema: SchemaView | null = null;
  let ensured = false;

  const day = now().toISOString().slice(0, 10);
  if (ensuredDays.get(tenantId) !== day) {
    const api = platformApi();
    const name = cursorName(tenantId);
    if ((await api.job_cursor_get(name)) !== day) {
      schema = await schemaOf(tenantId);
      await ensureRecordIndexFields(db, schema);
      await api.job_cursor_set(name, day);
      ensured = true;
    }
    ensuredDays.set(tenantId, day);
  }

  if (!(await hasOpenField(db))) return { ensured, fill: null };
  schema ??= await schemaOf(tenantId);
  const fill = await fillRecordIndex(
    db,
    schema,
    cappedBudget(budget, options.capMs ?? RECORD_INDEX_FILL_CAP_MS),
    options.now ? { now: options.now } : {},
  );
  return { ensured, fill };
}

/** The job of the scheduled route: the route walks the tenants, the job fills one of them. */
export function recordIndexFillJob(options: RecordIndexFillOptions = {}): CronJob {
  // The day of pass 1 per tenant, for this process: a later call that day reads no cursor.
  const ensuredDays = new Map<string, string>();
  return {
    name: 'record-index-fill',
    async run(tenantId, budget) {
      await fillTenantRecordIndex(tenantId, budget, options, ensuredDays);
    },
  };
}
