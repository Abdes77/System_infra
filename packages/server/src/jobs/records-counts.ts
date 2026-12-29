// The job `records.counts` (docs/design/part-02.md 2.17 and section 4, "Jobs"): every ten minutes,
// for every active tenant, the live record count of each `json` record type is counted in one read
// and kept in `tenant.record_counts`, which the guard of `list` and `totals`, the staff procedure
// `recordStorage.tenant` and usage read. The table is written only when a count changed or its
// last write is more than an hour old (docs/DECISIONS.md, T02BS11), so a quiet tenant gets at
// most one audit row an hour.
import { defineJob, defineSchedule, type JobContext, jobByName } from '@erp/jobs';
import { countLiveByType, type LiveCount } from '@erp/records';

export const RECORD_COUNTS_JOB = 'records.counts';
export const RECORD_COUNTS_SCHEDULE = 'records.counts';
/** How often the schedule runs the job for each tenant. */
export const RECORD_COUNTS_EVERY_SECONDS = 600;
/** The oldest a confirmed count may stand in the table before it is written again. */
export const RECORD_COUNTS_MAX_AGE_MS = 60 * 60 * 1000;
export const RECORD_COUNTS_ACTION = 'record_counts.refresh';
export const RECORD_COUNTS_TOPIC = 'record_counts.refreshed';

interface StoredCount {
  type_id: string;
  live_count: string;
  counted_at: Date;
}

/** True when `counts` differ from the stored rows (a type more, less or with another count). */
function differs(counts: readonly LiveCount[], stored: readonly StoredCount[]): boolean {
  if (counts.length !== stored.length) return true;
  const byType = new Map(stored.map((s) => [s.type_id, Number(s.live_count)]));
  return counts.some((c) => byType.get(c.typeId) !== c.count);
}

/**
 * The handler of `records.counts`: counts in one read, then writes the table through one
 * `ctx.commit` only when a count differs from it or its oldest row is more than an hour old.
 * The write upserts every counted type with `counted_at` = the time of this run and deletes the
 * rows of types that have no live record any more. Every statement names the running tenant, and
 * the row policy of the table holds it to that tenant.
 */
export async function refreshRecordCounts(ctx: JobContext): Promise<void> {
  const now = new Date();
  const { counts, stored } = await ctx.db.read(async (tx) => ({
    counts: await countLiveByType(tx),
    stored: await tx.query<StoredCount & Record<string, unknown>>(
      `select c.type_id::text as type_id, c.live_count::text as live_count, c.counted_at
         from tenant.record_counts c
        where c.tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  }));
  const oldest = Math.min(...stored.map((s) => new Date(s.counted_at).getTime()));
  const stale = stored.length > 0 && now.getTime() - oldest > RECORD_COUNTS_MAX_AGE_MS;
  if (!differs(counts, stored) && !stale) return;

  const typeIds = counts.map((c) => c.typeId);
  await ctx.commit({
    actor: ctx.actor,
    action: RECORD_COUNTS_ACTION,
    object: { kind: 'record_counts', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      if (counts.length > 0) {
        await tx.query(
          `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
           select $1::uuid, t.type_id, t.n, $4::timestamptz
             from unnest($2::uuid[], $3::bigint[]) as t(type_id, n)
           on conflict (tenant_id, type_id)
           do update set live_count = excluded.live_count, counted_at = excluded.counted_at`,
          [tx.tenantId, typeIds, counts.map((c) => String(c.count)), now.toISOString()],
        );
      }
      await tx.query(
        `delete from tenant.record_counts
          where tenant_id = $1::uuid and not (type_id = any($2::uuid[]))`,
        [tx.tenantId, typeIds],
      );
      return counts.length;
    },
    audit: (types) => ({ types }),
    events: (types) => [{ topic: RECORD_COUNTS_TOPIC, payload: { types } }],
  });
}

/** Defines `records.counts` and its schedule, unless this process knows the job already. */
export function registerRecordCountsJob(): void {
  if (jobByName(RECORD_COUNTS_JOB)) return;
  const job = defineJob({
    name: RECORD_COUNTS_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => refreshRecordCounts(ctx),
  });
  defineSchedule({
    name: RECORD_COUNTS_SCHEDULE,
    job,
    everySeconds: RECORD_COUNTS_EVERY_SECONDS,
    mayWait: true,
  });
}
