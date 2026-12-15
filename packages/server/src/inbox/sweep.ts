// The schedule `inbox.sweep` (docs/design/part-36.md D3, D11; autobuild/SPEC.md QINB.14): nothing
// of the inbox stays half-way. Ported from the owner's repository
// (`packages/pipeline/src/sweeper.ts`, `sweepBusiness`, see THIRD_PARTY.md): the source's two
// recoveries (an inbound message whose event was never emitted is emitted again; an outbound
// message still `queued` long after it was stored gets a new send event), each bounded to a
// batch of 200 and found by its age, become four rules on `tenant.inbox_messages` of the run's
// tenant, read by `updated_at` (the table's index `(tenant_id, state, updated_at)`):
//   - `in`, `staged`, older than 5 minutes: a new `inbox.message.staged` event. The ingest
//     (`ingest.ts`) reads the row again and finishes a half-done one from the ids and command ids
//     stored on it, so nothing is created twice.
//   - `out`, `queued`, older than 5 minutes, whose message record exists (the inbox's system
//     store answers it): a new `job.inbox.send` event.
//   - `out`, `queued`, older than 5 minutes, whose record does not exist (the process died
//     between the row and the record of `queueOutbound`, or a member deleted the record): the
//     row is deleted.
//   - `out`, `sending`, older than 15 minutes (the run that claimed it died): back to `queued`
//     with a new `job.inbox.send` event. The per-part keys `inbox.send:<message_id>:<part>` and
//     the stored parts of `send/job.ts` keep a part from being sent twice.
// A `draft` row is never read nor touched: drafts wait for a member's approval (TINB3), as the
// source's sweeper never sends a draft either. The source's lease release, held statuses and
// stuck-work alerts are not ported (this platform has no turn lease; held statuses are TINBS18's;
// a failed job is in `jobs.failures`).
//
// Every row the run acts on gets `updated_at` now (or is gone), so it is acted on again at the
// earliest one sweep later. The record check runs before any write, with no transaction open;
// the writes are the run's one `ctx.commit`, each slice re-checked there by state and age, so a
// row that moved on meanwhile (sent, stored, a draft approved) is left alone. Each slice holds at
// most `SWEEP_BATCH` rows; the run answers `again` when one had more. Only ids are written to the
// audit row and the events.
import type { TenantDb } from '@erp/db';
import { type JobContext, type JobResult, jobEvent } from '@erp/jobs';
import type { SchemaView } from '@erp/records';
import { INBOX_MESSAGE_RELEASED, INBOX_SEND_JOB } from './outbound.ts';
import { InboxBindingError, inboxRecords } from './records.ts';
import { INBOX_MESSAGE_STAGED } from './stage.ts';

export const INBOX_SWEEP_JOB = 'inbox.sweep';
/** How often the sweep runs for every tenant with `inbox.core`. */
export const SWEEP_EVERY_SECONDS = 300;
/** A `staged` inbound row older than this gets a new ingest event. */
export const STAGED_AFTER_SECONDS = 300;
/** A `queued` outbound row older than this is queued again (or deleted without its record). */
export const QUEUED_AFTER_SECONDS = 300;
/** A `sending` outbound row older than this is queued again. */
export const SENDING_AFTER_SECONDS = 900;
/** The most rows of one slice in one run. */
export const SWEEP_BATCH = 200;
/** The event of a run that acted on rows: `{ staged, queued, deleted, resent }` (counts). */
export const INBOX_SWEPT = 'inbox.swept';
/** When a run that left rows waiting runs again. */
const AGAIN_AFTER_SECONDS = 1;

export interface SweepOptions {
  /** The record types of the tenant; default its published configuration (`inboxRecords`). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/** What one run did, by slice (the ids it acted on). */
export interface SweepOutcome {
  staged: string[];
  queued: string[];
  deleted: string[];
  resent: string[];
}

type Slice = 'staged' | 'queued' | 'sending';

/** Which rows a slice reads, and after how many seconds. */
const SLICES: Record<Slice, { direction: 'in' | 'out'; after: number }> = {
  staged: { direction: 'in', after: STAGED_AFTER_SECONDS },
  queued: { direction: 'out', after: QUEUED_AFTER_SECONDS },
  sending: { direction: 'out', after: SENDING_AFTER_SECONDS },
};

interface Candidate {
  messageId: string;
  typeId: string;
}

/** The handler of the schedule `inbox.sweep`. */
export async function sweepInbox(ctx: JobContext, options: SweepOptions = {}): Promise<JobResult> {
  const staged = await candidates(ctx.db, 'staged');
  const queued = await queuedSlice(ctx, options);
  const sending = await candidates(ctx.db, 'sending');
  const more = staged.more || queued.more || sending.more;

  const { withRecord, without } = queued;
  const planned = staged.rows.length + withRecord.length + without.length + sending.rows.length;
  if (planned === 0) return more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;

  await ctx.commit({
    actor: ctx.actor,
    action: INBOX_SWEEP_JOB,
    object: { kind: 'inbox_sweep', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx): Promise<SweepOutcome> => {
      const ids = (rows: { message_id: string }[]) => rows.map((r) => r.message_id);
      const touched = await tx.query<{ message_id: string }>(
        `update tenant.inbox_messages set updated_at = now()
          where tenant_id = $1::uuid and message_id = any($2::uuid[]) and direction = 'in'
            and state = 'staged' and updated_at <= now() - make_interval(secs => $3)
          returning message_id`,
        [tx.tenantId, staged.rows.map((r) => r.messageId), STAGED_AFTER_SECONDS],
      );
      const requeued = await tx.query<{ message_id: string }>(
        `update tenant.inbox_messages set updated_at = now()
          where tenant_id = $1::uuid and message_id = any($2::uuid[]) and direction = 'out'
            and state = 'queued' and updated_at <= now() - make_interval(secs => $3)
          returning message_id`,
        [tx.tenantId, withRecord, QUEUED_AFTER_SECONDS],
      );
      const deleted = await tx.query<{ message_id: string }>(
        `delete from tenant.inbox_messages
          where tenant_id = $1::uuid and message_id = any($2::uuid[]) and direction = 'out'
            and state = 'queued' and updated_at <= now() - make_interval(secs => $3)
          returning message_id`,
        [tx.tenantId, without, QUEUED_AFTER_SECONDS],
      );
      const resent = await tx.query<{ message_id: string }>(
        `update tenant.inbox_messages set state = 'queued', updated_at = now()
          where tenant_id = $1::uuid and message_id = any($2::uuid[]) and direction = 'out'
            and state = 'sending' and updated_at <= now() - make_interval(secs => $3)
          returning message_id`,
        [tx.tenantId, sending.rows.map((r) => r.messageId), SENDING_AFTER_SECONDS],
      );
      return {
        staged: ids(touched),
        queued: ids(requeued),
        deleted: ids(deleted),
        resent: ids(resent),
      };
    },
    audit: (done) => ({
      staged: done.staged,
      queued: done.queued,
      deleted: done.deleted,
      resent: done.resent,
    }),
    events: (done) => [
      ...done.staged.map((messageId) => ({ topic: INBOX_MESSAGE_STAGED, payload: { messageId } })),
      ...[...done.queued, ...done.resent].map((messageId) =>
        jobEvent(INBOX_SEND_JOB, { messageId }),
      ),
      ...done.deleted.map((messageId) => ({
        topic: INBOX_MESSAGE_RELEASED,
        payload: { messageId },
      })),
      {
        topic: INBOX_SWEPT,
        payload: {
          staged: done.staged.length,
          queued: done.queued.length,
          deleted: done.deleted.length,
          resent: done.resent.length,
        },
      },
    ],
  });
  return more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;
}

/**
 * The oldest rows of a slice, at most `SWEEP_BATCH`, and whether more are waiting; with `typeId`,
 * only the rows of that record type.
 */
async function candidates(
  db: TenantDb,
  slice: Slice,
  typeId: string | null = null,
): Promise<{ rows: Candidate[]; more: boolean }> {
  const { direction, after } = SLICES[slice];
  const found = await db.read((tx) =>
    tx.query<{ message_id: string; type_id: string }>(
      `select message_id, type_id from tenant.inbox_messages
        where tenant_id = $1::uuid and state = $2 and direction = $3
          and updated_at <= now() - make_interval(secs => $4)
          and ($6::uuid is null or type_id = $6::uuid)
        order by updated_at, message_id
        limit $5`,
      [tx.tenantId, slice, direction, after, SWEEP_BATCH + 1, typeId],
    ),
  );
  return {
    rows: found.slice(0, SWEEP_BATCH).map((r) => ({ messageId: r.message_id, typeId: r.type_id })),
    more: found.length > SWEEP_BATCH,
  };
}

/**
 * The queued slice: the rows of the tenant's bound message type only, split into those whose
 * message record exists and those whose record does not, as the inbox's system store answers.
 * A row of a type the tenant no longer binds as its message type, and every row of a tenant
 * without a usable binding, is in neither list: the send job could not send it either, so it
 * waits for a binding. Such rows are left out of the read itself (TINBS12 review): left in, they
 * never move, so 200 of them would hold the slice's places for ever and make every run answer
 * `again` at once.
 */
async function queuedSlice(
  ctx: JobContext,
  options: SweepOptions,
): Promise<{ withRecord: string[]; without: string[]; more: boolean }> {
  const none = { withRecord: [], without: [], more: false };
  // The binding is read only when some queued row is old enough.
  const probe = await candidates(ctx.db, 'queued');
  if (probe.rows.length === 0) return none;
  let records: Awaited<ReturnType<typeof inboxRecords>>;
  try {
    records = await inboxRecords(ctx.tenantId, {
      requestId: ctx.idempotencyKey,
      ...(options.schemaOf ? { schemaOf: options.schemaOf } : {}),
    });
  } catch (error) {
    if (error instanceof InboxBindingError) return none;
    throw error;
  }
  const typeId = records.bindings.inbox_message.typeId;
  const { rows, more } = await candidates(ctx.db, 'queued', typeId);
  if (rows.length === 0) return { ...none, more };
  const ours = rows.map((r) => r.messageId);
  const found = new Set((await records.store.getMany(typeId, ours)).map((r) => r.id));
  return {
    withRecord: ours.filter((id) => found.has(id)),
    without: ours.filter((id) => !found.has(id)),
    more,
  };
}
