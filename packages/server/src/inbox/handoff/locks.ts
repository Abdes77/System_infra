// Takeover (TINB3S07; autobuild/SPEC.md QINB.47, QINB.53, KINB7; docs/design/part-36.md D13): a
// member who answers a lead holds it, and the AI sends nothing to that lead until the hold runs
// out or a member releases it. Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/handoff/src/takeover/locks.ts` and the
// takeover parts of `packages/handoff/src/domain.ts` and `service.ts`, owner's own code). Changes:
// the source's lock table (one active row per conversation, its activity time, its idle release
// job and its `exemptThroughSeq`) is the thread columns of migration 3620 (`ai_paused_until`,
// `ai_paused_reason`, `ai_paused_by`): a hold is a time (`handoff.autoReleaseMinutes` from now,
// or `'infinity'` until released), so the idle release is the time running out and needs no job;
// a hold is set on every open thread of the conversation's lead (QINB.53), not on one
// conversation; the AI's own handover (`handOver` of `../ai/reply/commit.ts`, reason `ai`) is
// what the source's exemption was for: the send-time withhold ignores a hold of reason `ai`. The
// source's audit rows and takeover events are the caller's change's; `contact` -> `customer`.
//
// Every function here runs inside the caller's change (`commitChange`), so a hold is written in
// the same transaction as what caused it (a member's message row, a provider's reply). A hold
// never leaves the conversation's lead or tenant: the threads it names are those whose identity
// has the lead of the conversation's identity, in the transaction's tenant.
//
// Lock order: `pauseLead` locks every thread of the lead (open or closed) `for update` in
// `conversation_id` order before it writes; the reply job's claim and commit, the send-time
// withhold and the ingest lock one thread each. So a hold and any check of it on the same thread
// serialize on that thread's row, and two holds of one lead never deadlock.
import { type OutboxEvent, type TenantReadTx, type TenantWriteTx, ValidationError } from '@erp/db';
import { jobEvent } from '@erp/jobs';
import { ConflictError } from '@erp/records';
import { defaultAiSettings, parseAiSettings } from '../ai/settings.ts';
import { SCOPE_IDENTITIES_SQL } from '../lead-scope.ts';
import type { InboxRecords } from '../records.ts';

/** The reply job (`../ai/reply/job.ts`); queued by name by a release and by the reply's commit. */
export const INBOX_REPLY_JOB = 'inbox.reply';

/** Who holds a lead: a member (a message or a takeover), the provider's own app, the AI. */
export type PauseReason = 'member' | 'provider' | 'ai';

export interface PauseInput {
  /** A conversation of the lead to hold (a row of `tenant.inbox_threads`). */
  conversationId: string;
  reason: PauseReason;
  /** The member who holds it (reason `member`); null otherwise. */
  by: string | null;
  /** `'released'`: until a member releases it; absent: `handoff.autoReleaseMinutes` from now. */
  until?: 'released';
}

/** A thread's hold, before a `pauseLead` changed it or as it wrote it. */
export interface ThreadHold {
  conversationId: string;
  until: string | null;
  reason: string | null;
  by: string | null;
}

/** The threads a hold changed, and when it was written (after their row locks). */
export interface PauseResult {
  /** The conversation ids whose thread now holds the hold. */
  conversationIds: string[];
  /** Each changed thread's hold before the change (to undo it). */
  before: ThreadHold[];
  /** Each changed thread's hold as the change wrote it. */
  after: ThreadHold[];
  /** The hold's end as the database wrote it (`'infinity'` until released). */
  until: string;
  /** `clock_timestamp()` after the threads' row locks, as `YYYY-MM-DDTHH:MM:SS.ffffffZ`. */
  pausedAt: string;
}

/** A `clock_timestamp()` of fixed width in UTC, so two can be compared as text. */
export const CLOCK_SQL = `to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * The threads of the lead of `conversationId`'s identity, and that conversation itself (its
 * identity may have no lead yet), in the transaction's tenant. Parameters: `$1` the tenant id,
 * `$2` the conversation id. Also read by `inbox.conversations.release` (`../ai/drafts.ts`).
 */
export const LEAD_THREADS_SQL = `with me as (
    select t0.conversation_id, i0.lead_id
      from tenant.inbox_threads t0
      left join tenant.inbox_identities i0
        on i0.tenant_id = t0.tenant_id and i0.id = t0.identity_id
     where t0.tenant_id = $1::uuid and t0.conversation_id = $2::uuid)
  select t.conversation_id, t.state, (t.ai_paused_until > now()) as live,
         t.ai_paused_reason as reason, t.ai_paused_until::text as until, t.ai_paused_by as by
    from tenant.inbox_threads t, me
   where t.tenant_id = $1::uuid
     and (t.conversation_id = me.conversation_id
          or (me.lead_id is not null and t.identity_id in (
                select i.id from tenant.inbox_identities i
                 where i.tenant_id = $1::uuid and i.lead_id = me.lead_id)))`;

/**
 * The minutes a member's or a provider's hold lasts: `handoff.autoReleaseMinutes` of the tenant's
 * AI settings (default 1,440, the spec's 24 hours); null holds until released. Settings that do
 * not parse count as the defaults.
 */
async function holdMinutes(tx: TenantReadTx | TenantWriteTx): Promise<number | null> {
  const [row] = await tx.query<{ ai: unknown }>(
    'select ai from tenant.inbox_settings where tenant_id = $1::uuid',
    [tx.tenantId],
  );
  if (row === undefined) return defaultAiSettings().handoff.autoReleaseMinutes;
  try {
    return parseAiSettings(row.ai).handoff.autoReleaseMinutes;
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return defaultAiSettings().handoff.autoReleaseMinutes;
  }
}

/**
 * Holds the lead of `input.conversationId`, inside the caller's change: every open thread of the
 * lead (and the conversation's own thread, open or not) gets `ai_paused_until` (a live hold that
 * lasts longer is kept), `ai_paused_reason` and `ai_paused_by`. Every thread of the lead is
 * locked first, so a check of the hold on any of them waits for this change.
 */
export async function pauseLead(tx: TenantWriteTx, input: PauseInput): Promise<PauseResult> {
  const locked = await tx.query<{
    conversation_id: string;
    state: string;
    reason: string | null;
    until: string | null;
    by: string | null;
  }>(`${LEAD_THREADS_SQL} order by t.conversation_id for update of t`, [
    tx.tenantId,
    input.conversationId,
  ]);
  const [clock] = await tx.query<{ at: string }>(`select ${CLOCK_SQL} as at`);
  const pausedAt = clock?.at ?? '';
  const ids = locked
    .filter((r) => r.state === 'open' || r.conversation_id === input.conversationId)
    .map((r) => r.conversation_id);
  const minutes = input.until === 'released' ? null : await holdMinutes(tx);
  if (ids.length === 0) {
    return { conversationIds: [], before: [], after: [], until: 'infinity', pausedAt };
  }
  const updated = await tx.query<{
    conversation_id: string;
    until: string;
    reason: string;
    by: string | null;
  }>(
    `update tenant.inbox_threads
        set ai_paused_until = greatest(
              case when ai_paused_until > now() then ai_paused_until end,
              case when $3::int is null then 'infinity'::timestamptz
                   else now() + make_interval(mins => $3::int) end),
            ai_paused_reason = $4, ai_paused_by = $5::uuid, updated_at = now()
      where tenant_id = $1::uuid and conversation_id = any($2::uuid[])
      returning conversation_id, ai_paused_until::text as until, ai_paused_reason as reason,
                ai_paused_by as by`,
    [tx.tenantId, ids, minutes, input.reason, input.reason === 'member' ? input.by : null],
  );
  const own = updated.find((r) => r.conversation_id === input.conversationId) ?? updated[0];
  const hold = (r: {
    conversation_id: string;
    until: string | null;
    reason: string | null;
    by: string | null;
  }): ThreadHold => ({
    conversationId: r.conversation_id,
    until: r.until,
    reason: r.reason,
    by: r.by,
  });
  const changed = new Set(updated.map((r) => r.conversation_id));
  return {
    conversationIds: updated.map((r) => r.conversation_id),
    before: locked.filter((r) => changed.has(r.conversation_id)).map(hold),
    after: updated.map(hold),
    until: own?.until ?? 'infinity',
    pausedAt,
  };
}

/**
 * Clears the hold of the named threads, inside the caller's change, and answers the events the
 * change adds: `job.inbox.reply { conversationId }` for each released thread with a customer
 * message nobody answered (`message_seq > handled_through_seq`). A member's message set
 * `handled_through_seq` when it held the lead, so a release never answers what a member answered.
 */
export async function releaseLead(
  tx: TenantWriteTx,
  conversationIds: readonly string[],
): Promise<{ released: string[]; events: OutboxEvent[] }> {
  if (conversationIds.length === 0) return { released: [], events: [] };
  const rows = await tx.query<{ conversation_id: string; seq: number; handled: number }>(
    `update tenant.inbox_threads
        set ai_paused_until = null, ai_paused_reason = null, ai_paused_by = null,
            updated_at = now()
      where tenant_id = $1::uuid and conversation_id = any($2::uuid[])
      returning conversation_id, message_seq as seq, handled_through_seq as handled`,
    [tx.tenantId, [...conversationIds]],
  );
  const events: OutboxEvent[] = [];
  for (const row of rows) {
    if (Number(row.seq) > Number(row.handled)) {
      events.push(jobEvent(INBOX_REPLY_JOB, { conversationId: row.conversation_id }));
    }
  }
  return { released: rows.map((r) => r.conversation_id), events };
}

/**
 * The live holds that count for a conversation, as `leadPaused` describes them. Parameters: `$1`
 * the tenant id, `$2` the conversation id, `$3` whether a hold of reason `ai` is left out.
 */
const LEAD_HOLDS_SQL = `select l.until from (${LEAD_THREADS_SQL}) l
        where l.live and (not $3::boolean or l.reason is distinct from 'ai')
          and (l.conversation_id = $2::uuid
               or (l.reason is distinct from 'ai' and l.until <> 'infinity')
               or exists (select 1 from tenant.inbox_threads own
                           where own.tenant_id = $1::uuid
                             and own.conversation_id = l.conversation_id
                             and own.identity_id in (${SCOPE_IDENTITIES_SQL})))`;

/**
 * Whether the lead of `conversationId` is held: a thread of the lead (or the conversation's own)
 * has a live `ai_paused_until`. `exceptAi`: a hold of reason `ai` (the AI's own handover) does not
 * count (the send-time withhold). A thread the lead opens after a member's hold is held too.
 *
 * A thread outside the conversation's scope (`../lead-scope.ts`: the lead was joined by what a
 * website visitor typed) holds it only by a person's hold with an end. The AI's own handover
 * there is not counted: a visitor who types V's address and asks for a person would silence V. Nor
 * is a hold without an end, which may be such a handover a member then answered (`pauseLead` keeps
 * the later end): the member's answer held V's open threads themselves, for the member's own time.
 */
export async function leadPaused(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
  options: { exceptAi?: boolean } = {},
): Promise<boolean> {
  const [row] = await tx.query<{ paused: boolean }>(`select exists (${LEAD_HOLDS_SQL}) as paused`, [
    tx.tenantId,
    conversationId,
    options.exceptAi === true,
  ]);
  return row?.paused === true;
}

/**
 * When the lead of `conversationId` is free again: the latest end (ISO, UTC) among the live holds
 * `leadPaused` counts; null when one of them holds until released, or when there is none.
 */
export async function leadPausedUntil(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
): Promise<string | null> {
  const [row] = await tx.query<{ until: string | null }>(
    `select case when max(h.until::timestamptz) = 'infinity' then null
            else to_char(max(h.until::timestamptz) at time zone 'utc',
                         'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end as until
       from (${LEAD_HOLDS_SQL}) h`,
    [tx.tenantId, conversationId, false],
  );
  return row?.until ?? null;
}

/** Sets the conversation's bound `ai_state` to `value` when it holds another (best effort). */
export async function mirrorAiState(
  records: InboxRecords,
  conversationId: string,
  value: 'on' | 'paused' | 'off',
): Promise<void> {
  const { store, bindings: b } = records;
  const field = b.inbox_conversation.fields.ai_state;
  if (!field) return;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const row = await store.get(b.inbox_conversation.typeId, conversationId);
      if (!row || row.values[field] === value) return;
      await store.update(b.inbox_conversation.typeId, conversationId, {
        expectedVersion: row.version,
        values: { [field]: value },
      });
      return;
    } catch (error) {
      if (!(error instanceof ConflictError)) return;
    }
  }
}

/** `mirrorAiState` for each conversation, after the change that held or released them. */
export async function mirrorAiStates(
  records: InboxRecords,
  conversationIds: readonly string[],
  value: 'on' | 'paused' | 'off',
): Promise<void> {
  for (const id of conversationIds) await mirrorAiState(records, id, value);
}
