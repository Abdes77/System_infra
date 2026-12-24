// The job `webhooks.cleanup` (docs/design/part-09.md section 5): a schedule runs it daily per
// tenant, queue `bulk`, job feature `core` (always on, so a tenant whose `webhooks.core` was
// switched off still sheds old rows). One run does, in this order:
//   1. deletes deliveries made more than 90 days ago, and those whose endpoint is gone, at most
//      1,000 in one commit; a full slice returns `again`;
//   2. ends the stuck ones as `expired`, `stuck`, so that `webhooks.redeliver` can take them: a
//      `queued` delivery whose `next_at` is more than 24 hours past and that no job will take up:
//      it names none, or its event is gone, processed, or failed for good. One whose event is
//      still open is left alone however old, because a backlog may wait longer than a day.
// The candidates of rule 2 are read 200 at a time behind a cursor of this run, so those left alone
// are passed over once; after 15 seconds the run stops and the next day's goes on. Rows are taken
// `for update skip locked` (one a job holds waits for the next run), and no endpoint is locked, so
// the run cannot wait in a circle with a job, which locks the endpoint first. A transaction that
// finds nothing is given up: a workspace with nothing to clean gets no audit row.
import { type Json, outboxRow, type TenantWriteTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { clockOf, moveTo } from '../webhooks/deliver.ts';

export const WEBHOOKS_CLEANUP_JOB = 'webhooks.cleanup';
/** The most rows one run deletes. */
export const WEBHOOKS_CLEANUP_SLICE = 1000;
/** Deliveries made more than this many days ago are deleted. */
export const WEBHOOK_DELIVERY_RETENTION_DAYS = 90;
/** A queued delivery this many hours past its time, with no job left, is stuck. */
export const WEBHOOK_STUCK_HOURS = 24;
/** The most candidates for `stuck` one transaction looks at. */
export const WEBHOOK_STUCK_BATCH = 200;
/** After this long the run looks at no more candidates. */
const RUN_LIMIT_MS = 15_000;
/** `attempts` of an event whose job failed for good (`failEvent` of `@erp/db`). */
const EVENT_FAILED_ATTEMPTS = 10;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Undoes a transaction that found nothing to change. */
class NothingToWrite extends Error {
  constructor() {
    super('nothing to write');
    this.name = 'NothingToWrite';
  }
}

/** One commit of the cleanup: `apply` answers how many rows it changed; none writes nothing. */
async function commitCleanup(
  ctx: JobContext,
  what: 'deleted' | 'stuck',
  apply: (tx: TenantWriteTx) => Promise<number>,
): Promise<number> {
  try {
    return await ctx.commit<number>({
      actor: ctx.actor,
      action: 'webhook.cleanup',
      object: { kind: 'webhook_delivery', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      async apply(tx) {
        const count = await apply(tx);
        if (count === 0) throw new NothingToWrite();
        return count;
      },
      audit: (count): Json => ({ [what]: count }),
      events: (count) => [{ topic: 'webhook.cleanup', payload: { [what]: count } }],
    });
  } catch (error) {
    if (error instanceof NothingToWrite) return 0;
    throw error;
  }
}

/** Deletes one slice: the old rows first, then those without an endpoint. */
async function deleteSlice(tx: TenantWriteTx, cutoff: Date): Promise<number> {
  // By address (`ctid`) in an array its subquery builds once, as `workflows.cleanup` does.
  const old = await tx.query(
    `delete from tenant.webhook_deliveries
      where tenant_id = $1::uuid
        and ctid = any(array(select ctid from tenant.webhook_deliveries
                              where tenant_id = $1::uuid and created_at < $2::timestamptz
                              limit $3 for update skip locked))
      returning 1`,
    [tx.tenantId, cutoff, WEBHOOKS_CLEANUP_SLICE],
  );
  const left = WEBHOOKS_CLEANUP_SLICE - old.length;
  if (left === 0) return old.length;
  const orphans = await tx.query(
    `delete from tenant.webhook_deliveries
      where tenant_id = $1::uuid
        and ctid = any(array(
          select d.ctid from tenant.webhook_deliveries d
           where d.tenant_id = $1::uuid
             and not exists (select 1 from tenant.webhook_endpoints e
                              where e.tenant_id = $1::uuid and e.id = d.endpoint_id)
           limit $2 for update of d skip locked))
      returning 1`,
    [tx.tenantId, left],
  );
  return old.length + orphans.length;
}

/** Where the last batch of candidates ended; the time as text keeps its microseconds. */
interface Cursor {
  due: string;
  id: string;
}
/** Before every candidate. A plain comparison lets each batch start at its place in the index. */
const FIRST: Cursor = { due: '-infinity', id: '00000000-0000-0000-0000-000000000000' };

interface Candidate extends Record<string, unknown> {
  row_id: string;
  due: string;
  job_id: string | null;
}

/** Whether no job will take up a delivery that names `jobId`. */
async function noLiveJob(tx: TenantWriteTx, jobId: string | null): Promise<boolean> {
  if (jobId === null) return true;
  const event = await outboxRow(tx, jobId);
  return event === null || event.processedAt !== null || event.attempts >= EVENT_FAILED_ATTEMPTS;
}

/** Ends the stuck deliveries, batch after batch, until none is left or the run's time is up. */
async function expireStuck(ctx: JobContext, before: Date, until: number): Promise<void> {
  let after = FIRST;
  let more = true;
  while (more && Date.now() < until && !ctx.signal.aborted) {
    await commitCleanup(ctx, 'stuck', async (tx) => {
      const rows: Candidate[] = await tx.query<Candidate>(
        `select id::text as row_id, next_at::text as due, outbox_id::text as job_id
           from tenant.webhook_deliveries
          where tenant_id = $1::uuid and status = 'queued' and next_at < $2::timestamptz
            and (next_at, id) > ($3::timestamptz, $4::uuid)
          order by next_at, id limit $5 for update skip locked`,
        [tx.tenantId, before, after.due, after.id, WEBHOOK_STUCK_BATCH],
      );
      const last = rows.at(-1);
      if (last) after = { due: last.due, id: last.row_id };
      more = rows.length === WEBHOOK_STUCK_BATCH;
      const stuck: string[] = [];
      for (const row of rows) {
        if (await noLiveJob(tx, row.job_id)) stuck.push(row.row_id);
      }
      if (stuck.length === 0) return 0;
      await moveTo(tx, stuck, { status: 'expired', code: 'stuck' }, await clockOf(tx));
      return stuck.length;
    });
  }
}

/**
 * One run of `webhooks.cleanup` at `now` (default: the current time; the tests' clock): one slice
 * of deletions, `again` when it was full, else the stuck deliveries.
 */
export async function webhooksCleanupRun(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const until = Date.now() + RUN_LIMIT_MS;
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - WEBHOOK_DELIVERY_RETENTION_DAYS * DAY_MS);
  const deleted = await commitCleanup(ctx, 'deleted', (tx) => deleteSlice(tx, cutoff));
  if (deleted >= WEBHOOKS_CLEANUP_SLICE) return { again: { afterSeconds: 60 } };
  await expireStuck(ctx, new Date(now.getTime() - WEBHOOK_STUCK_HOURS * HOUR_MS), until);
  return undefined;
}

/** Defines `webhooks.cleanup` and its daily schedule, unless this process knows it already. */
export function registerWebhooksCleanupJob(): void {
  if (jobByName(WEBHOOKS_CLEANUP_JOB)) return;
  const job = defineJob({
    name: WEBHOOKS_CLEANUP_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => webhooksCleanupRun(ctx),
  });
  defineSchedule({ name: WEBHOOKS_CLEANUP_JOB, job, everySeconds: 86400 });
}
