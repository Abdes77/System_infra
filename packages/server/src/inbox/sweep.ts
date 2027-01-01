// The schedule `inbox.sweep` (docs/design/part-36.md D3, D11; autobuild/SPEC.md QINB.14): nothing
// of the inbox stays half-way. Not all of it repairs a crash: when nothing failed, staff hear from the
// sweep alone of a meeting whose message never left (TINB4S08i below; `mayWait` in `jobs.ts`).
// Ported from the owner's repository
// (`packages/pipeline/src/sweeper.ts`, `sweepBusiness`, see THIRD_PARTY.md): the source's two
// recoveries (an inbound message whose event was never emitted is emitted again; an outbound
// message still `queued` long after it was stored gets a new send event), each bounded to a
// batch of 200 and found by its age, become four rules on `tenant.inbox_messages` of the run's
// tenant, read by `updated_at` (the table's index `(tenant_id, state, updated_at)`):
//   - `in`, `staged`, older than 5 minutes: a new `inbox.message.staged` event. The ingest
//     (`ingest.ts`) reads the row again and finishes a half-done one from the ids and command ids
//     stored on it, so nothing is created twice. None while the tenant's offer leaves out a kind of
//     record a message becomes (`stagedSlice`).
//   - `out`, `queued`, older than 5 minutes, whose message record exists (the inbox's system
//     store answers it): a new `job.inbox.send` event. A message a gate of the send job holds back
//     (the mailbox's limit, a paused channel) has a job that waits: its `updated_at` is the time
//     that job comes back (`releaseClaim`), so it is taken for lost only 5 minutes after it. One
//     that waits for an earlier message of its conversation (`pendingPredecessorSql`) is left alone:
//     its job looks again every few seconds, and a second one would do so beside it.
//   - `out`, `queued`, older than 5 minutes, whose record does not exist (the process died
//     between the row and the record of `queueOutbound`, or a member deleted the record): the
//     row is deleted.
//   - `out`, `sending`, older than 15 minutes (the run that claimed it died): back to `queued`
//     with a new `job.inbox.send` event. The per-part keys `inbox.send:<message_id>:<part>` and
//     the stored parts of `send/job.ts` keep a part from being sent twice.
// A `draft` row is never sent: drafts wait for a member's approval (TINB3), as the source's
// sweeper never sends a draft either.
//
// TINB3S06, the reply job's crash repair (`ai/reply/commit.ts`): when a deleted `queued` row is
// one an AI turn names (`inbox_ai_turns.message_id`), the same change marks the turn `failed`,
// puts its thread's `handled_through_seq` back below the turn's `seq` (when no later turn moved
// it on) and queues `job.inbox.reply`; a `draft` row an AI turn names that has no record, older
// than 5 minutes, is deleted and repaired the same way. Any other draft is never touched. The source's lease release, held statuses and
// stuck-work alerts are not ported (this platform has no turn lease; held statuses are TINBS18's;
// a failed job is in `jobs.failures`).
//
// TINB4S04, the merges of leads (`leads/merge.ts`), on `tenant.inbox_merge_suggestions`:
//   - `merging`, not updated for 5 minutes (the run that worked on it died): a new
//     `job.inbox.leads.merge` event, which resumes it from its cursor. Not while it waits for a lead
//     write of an assessment (`waitsForWriteSql`): that write comes first (below), which can take as
//     long as the account is shut; the first sweep after it ended resumes the merge.
//   - `open`, one that merges without a member (`autoMergeableSql`), older than 5 minutes, when a
//     lead binding is stored: the same event. Its own may be lost, when the ingest was cut off after
//     it wrote the suggestion. One that cannot be merged now (a lead that is won) is asked again
//     after twice the time each round, at most a day, so such rows neither fill the slice nor write
//     an event every 5 minutes for ever.
//
// TINB4S07a, the lead writes of an assessment (`leads/write.ts`), on
// `tenant.inbox_lead_assessments`: a write that is stored and not confirmed (`writing_seq`), not
// updated for 5 minutes (the run that made it died): a new `job.inbox.leads.assess` event, whose run
// finishes it under its stored command id. TINB4S07b: only while such a run can finish it, that is
// while the tenant has `inbox.ai.leads`, a model on its route and a lead binding that fits the row's
// type. Otherwise the stored write is dropped, or confirmed when its record version exists already
// (`settleWrite`), and the next assessment starts anew. While the account is not open such a write stays
// as it is: the runner would drop the job (`leads/jobs.ts`), so each sweep would only add one more event
// for nothing. The first sweep after the account opened queues it.
//
// TINB4S08i, the meetings of the reply turns (`sweepMeetings`), after the change below and each in one of
// its own: a meeting whose message never reached the customer is told to staff (`ai/reply/unsent.ts`),
// and one a run booked or cancelled that died for good is seen to as a repeated run would (`leftOver` of
// `ai/reply/job.ts`), and the customer that run left without an answer gets a new one: at most
// `SWEEP_MEETINGS` of each. TINB4S09, there too: of a customer's message whose last reply run died and had
// booked nothing, staff are told by the notice for unanswered messages (`leftUnanswered`).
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
import { registerRecordReaction } from '../assistant/reactions.ts';
import { roomForRecords } from '../limits/record-room.ts';
import { deadTurns } from './ai/reply/claim.ts';
import { repairEvents, repairLostTurns } from './ai/reply/commit.ts';
import { leftOver, leftUnanswered } from './ai/reply/job.ts';
import { leftConversations } from './ai/reply/meeting.ts';
import { tellUnsentMeetings } from './ai/reply/unsent.ts';
import { INBOX_TYPE_KEYS, readBinding, typeIdsOf } from './binding.ts';
import { readLeadBinding } from './leads/binding.ts';
import type { AssessState } from './leads/job.ts';
import {
  autoMergeableSql,
  INBOX_LEADS_ASSESS_JOB,
  INBOX_LEADS_MERGE_JOB,
  LEAD_WRITE_AFTER_SECONDS,
  waitsForWriteSql,
} from './leads/match.ts';
import { settleWrite } from './leads/write.ts';
import { INBOX_MESSAGE_RELEASED, INBOX_SEND_JOB } from './outbound.ts';
import { InboxBindingError, inboxRecords } from './records.ts';
import { pendingPredecessorSql } from './send/job.ts';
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
/** A merge of two leads nobody worked on for so long is queued again. */
export const MERGE_AFTER_SECONDS = 300;
/** The longest an open merge without a member waits until it is asked again. */
export const MERGE_AGAIN_MAX_SECONDS = 86_400;
/** The most rows of one slice in one run. */
export const SWEEP_BATCH = 200;
/** The most messages whose meeting staff are told of in one run, and conversations looked at for one. */
export const SWEEP_MEETINGS = 25;
/** The event of a run that acted on rows: `{ staged, queued, deleted, resent, merges, leadWrites, leadDrops }` (counts). */
export const INBOX_SWEPT = 'inbox.swept';
/** When a run that left rows waiting runs again. */
const AGAIN_AFTER_SECONDS = 1;

// The assistant asks before it saves a conversation, a message or a lead: the inbox works from
// these records (this sweep, the ingest, the replies), and its own procedures change them with a
// question. The binding counts as stored, also while it is stale: it may be bound again.
registerRecordReaction('inbox', async (ctx, typeId) => {
  const { stored } = await readBinding(ctx.db, ctx.schema);
  return stored !== null && Object.values(typeIdsOf(stored)).includes(typeId);
});

export interface SweepOptions {
  /** The record types of the tenant; default its published configuration (`inboxRecords`). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /**
   * The feature keys the tenant has now; the registered job passes `tenantFeatures`. Without it the
   * features are unknown, and no meeting is seen to that a cut-off run left.
   */
  featuresOf?: (tenantId: string) => Promise<readonly string[]>;
  /**
   * Whether the assessments of the tenant run now; the registered job passes `assessState`. Without it
   * they are taken to run, and no write is dropped for a missing feature or model.
   */
  assessStateOf?: (tenantId: string) => Promise<AssessState>;
}

/** What one run did, by slice (the ids it acted on). */
export interface SweepOutcome {
  staged: string[];
  queued: string[];
  deleted: string[];
  resent: string[];
  /** The AI turns whose message was deleted: marked `failed`, their reply queued again. */
  repaired: { conversationId: string; turnId: string }[];
  /** The merge suggestions whose job was queued again. */
  merges: string[];
  /** The leads whose assessment job was queued again. */
  leadWrites: string[];
  /** The leads whose stored write was dropped: no run can finish it now. */
  leadDrops: string[];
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
  const result = await sweepRows(ctx, options);
  try {
    await sweepMeetings(ctx, options);
  } catch (error) {
    // Rows that still wait are not held up until the queue's retry: the run that follows at once
    // meets the same meeting, and the last one of them fails for it.
    if (!result) throw error;
  }
  return result;
}

/**
 * The meetings nobody was told the truth of (TINB4S08i), at most `SWEEP_MEETINGS` messages: staff are
 * told of a meeting whose message never reached the customer (`tellUnsentMeetings`). And what the reply
 * job does with a meeting of a run that was cut off (`leftOver`) is done for one whose last attempt
 * died, in at most as many conversations: without `featuresOf` it is not known whether the tenant has a
 * schedule, so nothing is done then. And staff are told of messages a run that died left unanswered
 * (`leftUnanswered`), in as many.
 */
async function sweepMeetings(ctx: JobContext, options: SweepOptions): Promise<void> {
  const { schemaOf } = options;
  const records = () =>
    inboxRecords(ctx.tenantId, {
      requestId: ctx.idempotencyKey,
      ...(schemaOf ? { schemaOf } : {}),
    });
  // One that can be neither taken back nor told of keeps no other from being seen to.
  let failure: unknown;
  try {
    await tellUnsentMeetings(ctx, records, { limit: SWEEP_MEETINGS });
  } catch (error) {
    // Without the inbox's own binding no conversation can be read.
    if (error instanceof InboxBindingError) return;
    failure = error;
  }
  const left = await leftConversations(ctx.db, SWEEP_MEETINGS);
  const features = left.length > 0 ? await options.featuresOf?.(ctx.tenantId) : undefined;
  if (features !== undefined) {
    for (const conversationId of left) {
      if (ctx.signal.aborted) break;
      try {
        await leftOver(ctx, conversationId, features, { answer: true });
      } catch (error) {
        if (error instanceof InboxBindingError) break;
        failure ??= error;
      }
    }
  }
  // After them: what `leftOver` saw to gets a run of its own, and its lease is given back.
  for (const conversationId of await deadTurns(ctx.db, SWEEP_MEETINGS)) {
    if (ctx.signal.aborted) break;
    if (left.includes(conversationId)) continue;
    try {
      await leftUnanswered(ctx, conversationId);
    } catch (error) {
      if (error instanceof InboxBindingError) break;
      failure ??= error;
    }
  }
  if (failure !== undefined) throw failure;
}

/** The four rules on the message rows, the merges and the lead writes, in one change. */
async function sweepRows(ctx: JobContext, options: SweepOptions): Promise<JobResult> {
  const staged = await stagedSlice(ctx, options);
  const queued = await queuedSlice(ctx, options);
  const sending = await candidates(ctx.db, 'sending');
  const drafts = await lostDrafts(ctx, options);
  const { merging, open, writes } = await leadSlices(ctx, options);
  const more = [staged, queued, sending, drafts, merging, open, writes].some((s) => s.more);

  const { withRecord, without } = queued;
  const planned =
    staged.rows.length +
    withRecord.length +
    without.length +
    sending.rows.length +
    drafts.without.length +
    merging.ids.length +
    open.ids.length +
    writes.again.length +
    writes.dropped.length;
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
      const draftsDeleted = await tx.query<{ message_id: string }>(
        `delete from tenant.inbox_messages m
          where m.tenant_id = $1::uuid and m.message_id = any($2::uuid[]) and m.direction = 'out'
            and m.state = 'draft' and m.updated_at <= now() - make_interval(secs => $3)
            and exists (select 1 from tenant.inbox_ai_turns a
                         where a.tenant_id = m.tenant_id and a.message_id = m.message_id)
          returning m.message_id`,
        [tx.tenantId, drafts.without, QUEUED_AFTER_SECONDS],
      );
      const gone = [...ids(deleted), ...ids(draftsDeleted)];
      const merges: string[] = [];
      for (const [state, slice] of [
        ['merging', merging.ids],
        ['open', open.ids],
      ] as const) {
        if (slice.length === 0) continue;
        const again = await tx.query<{ id: string }>(
          `update tenant.inbox_merge_suggestions m set updated_at = now()
            where m.tenant_id = $1::uuid and m.id = any($2::uuid[]) and ${STALE_MERGES[state]}
            returning m.id`,
          [tx.tenantId, slice],
        );
        merges.push(...again.map((r) => r.id));
      }
      const written = await tx.query<{ lead_id: string }>(
        `update tenant.inbox_lead_assessments set updated_at = now()
          where tenant_id = $1::uuid and lead_id = any($2::uuid[]) and ${STALE_LEAD_WRITE}
          returning lead_id`,
        [tx.tenantId, writes.again],
      );
      const dropped = await tx.query<{ lead_id: string }>(
        `update tenant.inbox_lead_assessments
            set writing_seq = null, command_id = null, pending_values = null,
                pending_base_version = null, updated_at = now()
          where tenant_id = $1::uuid and lead_id = any($2::uuid[]) and ${STALE_LEAD_WRITE}
          returning lead_id`,
        [tx.tenantId, writes.dropped],
      );
      return {
        staged: ids(touched),
        queued: ids(requeued),
        deleted: gone,
        resent: ids(resent),
        repaired: await repairLostTurns(tx, gone),
        merges,
        leadWrites: written.map((r) => r.lead_id),
        leadDrops: dropped.map((r) => r.lead_id),
      };
    },
    audit: (done) => ({
      staged: done.staged,
      queued: done.queued,
      deleted: done.deleted,
      resent: done.resent,
      repaired: done.repaired.map((r) => r.turnId),
      merges: done.merges,
      leadWrites: done.leadWrites,
      leadDrops: done.leadDrops,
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
      ...repairEvents(done.repaired),
      ...done.merges.map((suggestionId) => jobEvent(INBOX_LEADS_MERGE_JOB, { suggestionId })),
      ...done.leadWrites.map((leadId) => jobEvent(INBOX_LEADS_ASSESS_JOB, { leadId })),
      {
        topic: INBOX_SWEPT,
        payload: {
          staged: done.staged.length,
          queued: done.queued.length,
          deleted: done.deleted.length,
          resent: done.resent.length,
          merges: done.merges.length,
          leadWrites: done.leadWrites.length,
          leadDrops: done.leadDrops.length,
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
      `select me.message_id, me.type_id from tenant.inbox_messages me
        where me.tenant_id = $1::uuid and me.state = $2 and me.direction = $3
          and me.updated_at <= now() - make_interval(secs => $4)
          and ($6::uuid is null or me.type_id = $6::uuid)
          ${slice === 'queued' ? `and not ${pendingPredecessorSql('me')}` : ''}
        order by me.updated_at, me.message_id
        limit $5`,
      [tx.tenantId, slice, direction, after, SWEEP_BATCH + 1, typeId],
    ),
  );
  return {
    rows: found.slice(0, SWEEP_BATCH).map((r) => ({ messageId: r.message_id, typeId: r.type_id })),
    more: found.length > SWEEP_BATCH,
  };
}

/** Which merge suggestions wait too long, by state (the row is `m`). */
const STALE_MERGES: Record<'merging' | 'open', string> = {
  merging: `m.state = 'merging'
    and m.updated_at <= now() - make_interval(secs => ${MERGE_AFTER_SECONDS})
    and not ${waitsForWriteSql('m')}`,
  open: `${autoMergeableSql('m')}
    and m.updated_at <= now() - least(make_interval(secs => ${MERGE_AGAIN_MAX_SECONDS}),
          greatest(make_interval(secs => ${MERGE_AFTER_SECONDS}), m.updated_at - m.created_at))
    and exists (select 1 from tenant.inbox_settings s
                 where s.tenant_id = m.tenant_id and s.lead_binding <> '{}'::jsonb)`,
};

/**
 * The merges and the lead writes that wait too long. None that a job would go on with while the
 * tenant's offer leaves out a kind of record the inbox writes (`InboxRecords.offered`): those jobs
 * then leave them as they are (`leads/job.ts`, `leads/merge.ts`), and the first sweep after the
 * tenant has the kinds starts them. Without a usable binding they are as they were.
 */
async function leadSlices(ctx: JobContext, options: SweepOptions) {
  const merging = await staleMerges(ctx.db, 'merging');
  const open = await staleMerges(ctx.db, 'open');
  const writes = await staleLeadWrites(ctx, options);
  if (merging.ids.length + open.ids.length + writes.again.length === 0) {
    return { merging, open, writes };
  }
  try {
    const { offered } = await inboxRecords(ctx.tenantId, {
      requestId: ctx.idempotencyKey,
      ...(options.schemaOf ? { schemaOf: options.schemaOf } : {}),
    });
    if (offered) return { merging, open, writes };
  } catch (error) {
    if (error instanceof InboxBindingError) return { merging, open, writes };
    throw error;
  }
  const none = { ids: [], more: false };
  return { merging: none, open: none, writes: { ...writes, again: [], more: false } };
}

/** The merge suggestions of a slice, the longest waiting first, at most `SWEEP_BATCH`. */
async function staleMerges(
  db: TenantDb,
  state: 'merging' | 'open',
): Promise<{ ids: string[]; more: boolean }> {
  const found = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select m.id from tenant.inbox_merge_suggestions m
        where m.tenant_id = $1::uuid and ${STALE_MERGES[state]}
        order by m.updated_at, m.id
        limit $2`,
      [tx.tenantId, SWEEP_BATCH + 1],
    ),
  );
  return { ids: found.slice(0, SWEEP_BATCH).map((r) => r.id), more: found.length > SWEEP_BATCH };
}

/** Which record writes of assessments wait too long. */
const STALE_LEAD_WRITE = `writing_seq is not null
  and updated_at <= now() - make_interval(secs => ${LEAD_WRITE_AFTER_SECONDS})`;

/**
 * The leads with such a write, the longest waiting first, at most `SWEEP_BATCH`: those whose job runs
 * `again`, and those whose write is `dropped`, because no run of it can finish it (the feature is off,
 * no model is ready on the tenant's route, or no binding fits the type it was made for). Of the
 * latter, one that is on the record already is confirmed here and is not stale any more.
 */
async function staleLeadWrites(
  ctx: JobContext,
  options: SweepOptions,
): Promise<{ again: string[]; dropped: string[]; more: boolean }> {
  const found = await ctx.db.read((tx) =>
    tx.query<{ lead_id: string; type_id: string }>(
      `select lead_id, type_id from tenant.inbox_lead_assessments
        where tenant_id = $1::uuid and ${STALE_LEAD_WRITE}
        order by updated_at, lead_id
        limit $2`,
      [tx.tenantId, SWEEP_BATCH + 1],
    ),
  );
  if (found.length === 0) return { again: [], dropped: [], more: false };
  const { schemaOf } = options;
  const state = (await options.assessStateOf?.(ctx.tenantId)) ?? 'runs';
  // The runner would drop the job; the write is good for when the account is open again.
  if (state === 'shut') return { again: [], dropped: [], more: false };
  const { binding, stored } = await readLeadBinding(ctx.db, await schemaOf?.(ctx.tenantId));
  const stale = found.slice(0, SWEEP_BATCH);
  const goesOn = (r: { type_id: string }) => state === 'runs' && r.type_id === binding?.typeId;
  const dropped = stale.filter((r) => !goesOn(r)).map((r) => r.lead_id);
  if (dropped.length > 0 && stored) {
    try {
      const records = await inboxRecords(ctx.tenantId, {
        requestId: ctx.idempotencyKey,
        ...(schemaOf ? { schemaOf } : {}),
      });
      if (records.bindings.lead.typeId === stored.typeId) {
        for (const leadId of dropped) {
          await settleWrite(ctx.db, records, stored, leadId, {
            make: false,
            contactFacts: false,
            actor: ctx.actor,
            ...(schemaOf ? { schemaOf } : {}),
          });
        }
      }
    } catch (error) {
      // Without the inbox's own binding no record can be read.
      if (!(error instanceof InboxBindingError)) throw error;
    }
  }
  return {
    again: stale.filter(goesOn).map((r) => r.lead_id),
    dropped,
    more: found.length > SWEEP_BATCH,
  };
}

/**
 * The drafts an AI turn names that are older than `QUEUED_AFTER_SECONDS` and have no message
 * record (the reply job died between `queueOutbound`'s row and its record), at most
 * `SWEEP_BATCH`; the records are checked through the inbox's system store. A draft no turn names
 * is never read here. The drafts waiting for a member's approval have their records and never
 * move, so they are read page by page (oldest first) until `SWEEP_BATCH` lost ones are found or
 * none is left: `more` only when a full batch of lost drafts is found, which this run deletes
 * (review of TINB3S06: a slice of the oldest drafts alone would hold its places for ever, hide
 * a lost draft behind them and make every run answer `again`).
 */
async function lostDrafts(
  ctx: JobContext,
  options: SweepOptions,
): Promise<{ without: string[]; more: boolean }> {
  type Row = { message_id: string; type_id: string; at: string };
  const page = (after: Row | null) =>
    ctx.db.read((tx) =>
      tx.query<Row>(
        `select m.message_id, m.type_id, m.updated_at::text as at from tenant.inbox_messages m
          where m.tenant_id = $1::uuid and m.state = 'draft' and m.direction = 'out'
            and m.updated_at <= now() - make_interval(secs => $2)
            and exists (select 1 from tenant.inbox_ai_turns a
                         where a.tenant_id = m.tenant_id and a.message_id = m.message_id)
            and ($3::timestamptz is null
                 or (m.updated_at, m.message_id) > ($3::timestamptz, $4::uuid))
          order by m.updated_at, m.message_id
          limit $5`,
        [
          tx.tenantId,
          QUEUED_AFTER_SECONDS,
          after?.at ?? null,
          after?.message_id ?? null,
          SWEEP_BATCH,
        ],
      ),
    );
  let found = await page(null);
  if (found.length === 0) return { without: [], more: false };
  let records: Awaited<ReturnType<typeof inboxRecords>>;
  try {
    records = await inboxRecords(ctx.tenantId, {
      requestId: ctx.idempotencyKey,
      ...(options.schemaOf ? { schemaOf: options.schemaOf } : {}),
    });
  } catch (error) {
    if (error instanceof InboxBindingError) return { without: [], more: false };
    throw error;
  }
  const typeId = records.bindings.inbox_message.typeId;
  const without: string[] = [];
  for (;;) {
    const ours = found.filter((r) => r.type_id === typeId).map((r) => r.message_id);
    if (ours.length > 0) {
      const kept = new Set((await records.store.getMany(typeId, ours)).map((r) => r.id));
      for (const id of ours) {
        if (kept.has(id)) continue;
        without.push(id);
        if (without.length >= SWEEP_BATCH) return { without, more: true };
      }
    }
    const last = found.at(-1);
    if (found.length < SWEEP_BATCH || !last) return { without, more: false };
    found = await page(last);
  }
}

/**
 * The staged slice: none while the tenant's offer leaves out a kind of record a message becomes
 * (`InboxRecords.offered`), or while its limit of records has no room for all a message may become
 * (a lead, a conversation, the message); then only the messages that have their record already. The
 * ingest would leave the others as they are, so an event every five minutes would change nothing for
 * ever; the first sweep after the tenant has the kinds, or the room, starts them.
 * Without a usable binding the slice is as it was: the ingest's failure says so.
 */
async function stagedSlice(
  ctx: JobContext,
  options: SweepOptions,
): Promise<{ rows: Candidate[]; more: boolean }> {
  const found = await candidates(ctx.db, 'staged');
  if (found.rows.length === 0) return found;
  try {
    const { store, bindings, offered } = await inboxRecords(ctx.tenantId, {
      requestId: ctx.idempotencyKey,
      ...(options.schemaOf ? { schemaOf: options.schemaOf } : {}),
    });
    if (!offered) return { rows: [], more: false };
    if (await roomForRecords(ctx.tenantId, INBOX_TYPE_KEYS.length)) return found;
    // A message whose record was saved before its run was cut off needs no room.
    const ids = found.rows.map((row) => row.messageId);
    const saved = await store.getMany(bindings.inbox_message.typeId, ids);
    const savedIds = new Set(saved.map((record) => record.id));
    return { rows: found.rows.filter((row) => savedIds.has(row.messageId)), more: false };
  } catch (error) {
    if (error instanceof InboxBindingError) return found;
    throw error;
  }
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
