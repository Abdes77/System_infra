// The commit of one reply turn and the AI's handover (TINB3S06, QINB.46; docs/design/part-36.md D13).
// Ported from the owner's Customer-Support repository (https://github.com/Abdes77/customer-support,
// branch claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/pipeline/src/reply/commit.ts`, owner's own code). Changes: the source's message insert,
// sequence and send event are TINB's `queueOutbound` with its `within` option (docs/DECISIONS.md
// "TINB3 (15 December 2026)", `queueOutbound` drafts): the turn's check, its row of
// `tenant.inbox_ai_turns`, `handled_through_seq` and the actions are written in `queueOutbound`'s
// first transaction; the source's lease owner and turn status are the thread's
// `reply_lease_until` and the turn row's `outcome`; its takeover locks are the thread's pause
// (`handOver`); its observers, dead letters and in-app alerts are not ported (a failed run is in
// `jobs.failures`; the handover notification is TINB3S07's).
// TINB3S07: the turn's check asks `leadPaused` (a hold on any thread of the lead, `../../handoff/
// locks.ts`) and whether the identity opted out; every handover notifies `inbox.handoff`
// (`handoff.ts`, recipients worked out before the change); the turn row's `created_at` is
// `clock_timestamp()` after the thread's row lock (KINB7 orders it against a member's hold).
//
// One transaction: lock the thread row, check again that it is not paused and that
// `handled_through_seq < S`; then move `handled_through_seq` to `S`, clear the lease, insert the
// turn row, apply the actions on this conversation only and write the reply (`auto`: queued,
// author `ai`; `draft`: a draft `{ turnId }`, an older pending AI draft discarded). A turn whose
// check fails writes nothing. The bound `ai_state` is mirrored through the system store after.
// TINB4S06d: a turn the model could not answer (`cannotAnswer`) leaves `handled_through_seq`, may
// carry the fixed notice to the writer (`cannot-answer.ts`) and tells staff (`inbox.unanswered`).
// TINB4S07b: a turn in which the model noted facts of the customer or marked them as not a fit asks
// for an assessment of the lead (`../../leads/job.ts`) in the same change. It names the conversation:
// whether what is said there counts for the lead is the job's to decide.
//
// Crash safety (with the sweeper, `../../sweep.ts`): after `queueOutbound`'s step 1 the row, the
// turn row and `handled_through_seq` are written but no record; the sweeper deletes such a row
// and, with `repairLostTurns` in the same change, puts `handled_through_seq` back below the turn's
// `seq`, marks the turn `failed` and queues `job.inbox.reply`. So a customer is answered once, or
// the conversation stays unanswered for a later run.
import { commitChange, type OutboxEvent, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { type JobContext, jobEvent } from '@erp/jobs';
import { isMoving, RecordTypeMovingError } from '@erp/records';
import { INBOX_REPLY_JOB, leadPaused, mirrorAiState } from '../../handoff/locks.ts';
import { INBOX_LEADS_ASSESS_JOB } from '../../leads/match.ts';
import { queueOutbound } from '../../outbound.ts';
import type { InboxRecords } from '../../records.ts';
import type { GuardCode } from '../guard/guard.ts';
import {
  type CannotAnswerCause,
  NoticeNotDue,
  noticeState,
  SAFETY_NOTICE,
  withNotice,
} from './cannot-answer.ts';
import { markedOnly, type ReplyClaim } from './claim.ts';
import { plainDecision, type TurnDecision } from './generate.ts';
import {
  emergencyTold,
  type HandoffNotice,
  type MeetingNews,
  meetingRecipients,
  notifyHandoff,
  notifyMeeting,
  notifyUnanswered,
  notToldYet,
  staffTold,
  type UnansweredCause,
} from './handoff.ts';
import { MEETING_NAMED } from './meeting.ts';

/** The reply job (`job.ts`); queued by name here, by the sweeper and by a release. */
export { INBOX_REPLY_JOB, mirrorAiState };
/** The event of a committed turn: `{ conversationId, turnId, outcome }` (ids and codes only). */
export const INBOX_AI_TURN = 'inbox.ai.turn';
/** The event of the AI handing a conversation over: `{ conversationId, outcome, codes }`. */
export const INBOX_AI_HANDED_OVER = 'inbox.ai.handed_over';
/** The event of staff told of an unanswered message outside a turn: `{ conversationId, cause }`. */
export const INBOX_AI_UNANSWERED = 'inbox.ai.unanswered';
/** The event of staff told what became of a meeting: `{ conversationId, bookingId, state }`. */
export const INBOX_AI_MEETING = 'inbox.ai.meeting';
/** The event of a turn the sweeper found without its message: `{ conversationId, turnId }`. */
export const INBOX_AI_TURN_REPAIRED = 'inbox.ai.turn.repaired';

/**
 * Among a turn's `guard_codes`: it marked the conversation as not a fit, whatever its outcome (it may
 * have handed over as well). An assessment asks which conversation a mark was made in (`leads/job.ts`).
 */
export const MARKED_NOT_A_FIT = 'marked_not_a_fit';

/** Who wrote the change of a turn's commit (the job's actor). */
type Actor = JobContext['actor'];

/**
 * Every AI handover goes through here (the handoff tool, `end_conversation` `stop_replying`,
 * `mark_not_a_fit`, a failed guard, the reply limit, the last failure): the thread is paused
 * until a member releases it (`'infinity'`, reason `ai`, by nobody; a live hold of a member or of
 * the provider's app keeps its reason and member, F-36), inside the caller's transaction, and
 * the members of `notice` (worked out before the change, `handoffRecipients`) get the
 * notification `inbox.handoff`; without one the caller tells them itself. Answers the event the caller's change adds.
 */
export async function handOver(
  tx: TenantWriteTx,
  input: {
    conversationId: string;
    outcome: string;
    codes: readonly GuardCode[];
    notice?: HandoffNotice | null;
  },
): Promise<OutboxEvent> {
  if (input.notice) await notifyHandoff(tx, input.notice, input.conversationId);
  // A live hold of a member or of the provider's app stays theirs (TINB3S10, F-36): the send-time
  // withhold ignores a hold of reason `ai`, so turning a member's hold into the AI's would let an
  // AI message queued before it leave after the member took over. Only its end becomes 'infinity'.
  await tx.query(
    `update tenant.inbox_threads
        set ai_paused_until = 'infinity',
            ai_paused_reason = case when ai_paused_until > now()
                                     and ai_paused_reason is distinct from 'ai'
                                    then ai_paused_reason else 'ai' end,
            ai_paused_by = case when ai_paused_until > now()
                                 and ai_paused_reason is distinct from 'ai'
                                then ai_paused_by end,
            updated_at = now()
      where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [tx.tenantId, input.conversationId],
  );
  return {
    topic: INBOX_AI_HANDED_OVER,
    payload: {
      conversationId: input.conversationId,
      outcome: input.outcome,
      codes: [...input.codes],
    },
  };
}

/**
 * Thrown by the turn's check inside its change: nothing is written. `overtaken`: the turn outlived its
 * lease and another holds the conversation, which may have taken back what this one's text tells of; or
 * a meeting the text tells of was cancelled meanwhile, by whoever.
 */
export class TurnLost extends Error {
  constructor(readonly reason: 'paused' | 'opted_out' | 'answered' | 'gone' | 'overtaken') {
    super(`turn_lost:${reason}`);
    this.name = 'TurnLost';
  }
}

/**
 * Whether a turn that left the messages unanswered is recorded for `seq` or later. `asked`: only
 * one that stayed silent after hours and whose model answered counts (its row names the model).
 * Otherwise a turn the model could not answer counts too, unless its notice failed or was withheld,
 * so that a later run may still tell the writer.
 */
export async function stayedSilent(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
  seq: number,
  asked: boolean,
): Promise<boolean> {
  const [earlier] = await tx.query(
    `select 1 from tenant.inbox_ai_turns a
      where a.tenant_id = $1::uuid and a.conversation_id = $2::uuid and a.seq >= $3
        and a.task = 'inbox.reply'
        and case when $4::boolean then a.outcome = 'silent' and a.model is not null
                 else a.outcome in ('silent', 'limit', 'after_hours')
                      and not exists (
                        select 1 from tenant.inbox_messages m
                         where m.tenant_id = a.tenant_id and m.message_id = a.message_id
                           and m.state in ('failed', 'skipped')) end
      limit 1`,
    [tx.tenantId, conversationId, seq, asked],
  );
  return earlier !== undefined;
}

/**
 * The turn's check, under the thread's row lock: the thread is there, its lead is not held
 * (`leadPaused`: a hold on any thread of the lead), its identity did not opt out, and nothing
 * answered it through `seq` meanwhile (`handled_through_seq < seq`).
 */
export async function checkTurn(
  tx: TenantWriteTx,
  conversationId: string,
  seq: number,
  silent = false,
  asked = false,
) {
  const [row] = await tx.query<{ handled: number }>(
    `select handled_through_seq as handled
       from tenant.inbox_threads
      where tenant_id = $1::uuid and conversation_id = $2::uuid
      for update`,
    [tx.tenantId, conversationId],
  );
  if (!row) throw new TurnLost('gone');
  if (await leadPaused(tx, conversationId)) throw new TurnLost('paused');
  const [identity] = await tx.query<{ opted_out: boolean }>(
    `select (i.opted_out_at is not null) as opted_out
       from tenant.inbox_threads t
       join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
    [tx.tenantId, conversationId],
  );
  if (identity?.opted_out) throw new TurnLost('opted_out');
  if (Number(row.handled) >= seq) throw new TurnLost('answered');
  // A turn that leaves the messages unanswered (silent after hours, or the model could not answer)
  // is recorded once for them: a later run for the same messages writes nothing, unless it is the
  // first one whose model answered (`asked`).
  if (silent && (await stayedSilent(tx, conversationId, seq, asked))) {
    throw new TurnLost('answered');
  }
}

/** Whether the thread, locked by the caller's change, still bears the claim's lease, over or not. */
async function holdsLease(tx: TenantWriteTx, claim: ReplyClaim): Promise<boolean> {
  const [row] = await tx.query(
    `select 1 from tenant.inbox_threads
      where tenant_id = $1::uuid and conversation_id = $2::uuid
        and reply_lease_until = $3::timestamptz`,
    [tx.tenantId, claim.conversationId, claim.lease],
  );
  return row !== undefined;
}

/** Whether one of the bookings was cancelled since the turn read of it. */
async function isOff(tx: TenantWriteTx, bookingIds: ReadonlySet<string>): Promise<boolean> {
  if (bookingIds.size === 0) return false;
  const [row] = await tx.query(
    `select 1 from tenant.schedule_holds
      where tenant_id = $1::uuid and booking_id = any($2::uuid[]) and state = 'cancelled' limit 1`,
    [tx.tenantId, [...bookingIds]],
  );
  return row !== undefined;
}

/**
 * Inside the change of a turn that has a text: refuses it while the type of the messages is being moved.
 * The record of the text is written after that change, so the store's own refusal comes when staff
 * were told and the conversation was handed over already, for a text nobody gets.
 */
function refuseMoving(records: InboxRecords | null): void {
  const typeId = records?.bindings.inbox_message.typeId;
  if (typeId !== undefined && isMoving(typeId)) throw new RecordTypeMovingError(typeId);
}

export interface CommittedTurn {
  turnId: string;
  messageId: string | null;
  /** Message ids of older AI drafts set `skipped`, whose records are removed after the change. */
  discarded: string[];
  paused: boolean;
}

/** The bookings a text tells the customer of: the live ones, and those it says are cancelled. */
export interface NamedMeetings {
  live: ReadonlySet<string>;
  off: ReadonlySet<string>;
}
const NAMES_NONE: NamedMeetings = { live: new Set(), off: new Set() };

/**
 * Step 7: commits `decision` for `claim` in one transaction (through `queueOutbound`'s `within`
 * when there is a text). Throws `TurnLost` when the check fails, and `NoticeNotDue` when the text
 * is a safety notice that is not due any more, and `RecordTypeMovingError` when there is a text and the
 * messages are being moved (nothing written). `notice`: who hears of a handover
 * (`inbox.handoff`) or of an unanswered message, worked out before. `turnId`: the
 * turn row's id, the caller's (`newId()`) so a failed commit can repair its own turn only. `names`: the
 * meetings the text tells of, kept on its message, also when there are none (`openMeetings` of
 * `./meeting.ts`, `./unsent.ts`).
 */
export async function commitTurn(
  ctx: { db: JobContext['db']; actor: Actor },
  records: InboxRecords,
  claim: ReplyClaim,
  decision: TurnDecision,
  notice: HandoffNotice | null = null,
  turnId: string = newId(),
  names: NamedMeetings = NAMES_NONE,
): Promise<CommittedTurn> {
  const { conversationId, seq } = claim;
  const discarded: string[] = [];
  const events: OutboxEvent[] = [];
  const { cannotAnswer } = decision;
  const draft = claim.aiMode === 'draft' && (decision.author === 'ai' || cannotAnswer !== null);
  const check = async (tx: TenantWriteTx) => {
    await checkTurn(tx, conversationId, seq, !decision.advance, decision.model !== null);
    // Whoever holds the conversation decides what becomes of its meetings (`settleMeetings`).
    if (names.live.size + names.off.size > 0 && !(await holdsLease(tx, claim))) {
      throw new TurnLost('overtaken');
    }
    // Another conversation of the lead has a lease of its own, whose holder may have taken it back.
    if (await isOff(tx, names.live)) throw new TurnLost('overtaken');
    if (decision.safetyNotice && !(await noticeState(tx, conversationId)).due) {
      throw new NoticeNotDue();
    }
    if (decision.text !== null) refuseMoving(records);
  };

  const write = async (tx: TenantWriteTx, messageId: string | null) => {
    events.length = 0;
    discarded.length = 0;
    // Before the messages are marked handled: who was told at once of an emergency in them.
    const toTell = decision.handOver ? await notToldYet(tx, notice, conversationId) : null;
    await tx.query(
      `update tenant.inbox_threads
          set handled_through_seq = case when $3 then greatest(handled_through_seq, $4)
                                         else handled_through_seq end,
              reply_lease_until = case when reply_lease_until = $5::timestamptz then null
                                       else reply_lease_until end,
              updated_at = now()
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId, decision.advance, seq, claim.lease],
    );
    if (draft && messageId !== null && cannotAnswer === null) {
      // An older draft of a turn still waiting is replaced by this one (a notice replaces none).
      const older = await tx.query<{ message_id: string }>(
        `update tenant.inbox_messages set state = 'skipped', payload = null, updated_at = now()
          where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
            and state = 'draft' and payload ? 'turnId' and message_id <> $3::uuid
          returning message_id`,
        [tx.tenantId, conversationId, messageId],
      );
      discarded.push(...older.map((r) => r.message_id));
    }
    if (messageId !== null) {
      await tx.query(
        `update tenant.inbox_messages set names_bookings = $3::uuid[], names_cancelled = $4::uuid[]
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, messageId, [...names.live], [...names.off]],
      );
    }
    await tx.query(
      `insert into tenant.inbox_ai_turns
         (tenant_id, id, conversation_id, seq, task, outcome, tokens, model, prompt_version,
          guard_codes, message_id, created_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'inbox.reply', $5, $6, $7, $8, $9::text[],
               $10::uuid, clock_timestamp())`,
      [
        tx.tenantId,
        turnId,
        conversationId,
        seq,
        decision.outcome,
        decision.tokens,
        decision.model,
        decision.promptVersion,
        [
          ...decision.codes,
          ...(decision.safetyNotice ? [SAFETY_NOTICE] : []),
          ...(decision.namedMeetings?.length ? [MEETING_NAMED] : []),
          ...(decision.notAFit !== null ? [MARKED_NOT_A_FIT] : []),
        ],
        messageId,
      ],
    );
    if (decision.handOver) {
      events.push(
        await handOver(tx, {
          conversationId,
          outcome: decision.outcome,
          codes: decision.codes,
          notice: toTell,
        }),
      );
    } else if (cannotAnswer !== null) {
      await notifyUnanswered(tx, notice, conversationId, cannotAnswer);
    }
    events.push({
      topic: INBOX_AI_TURN,
      payload: { conversationId, turnId, outcome: decision.outcome },
    });
    if (decision.leadFactsNoted || decision.notAFit !== null) {
      events.push(...(await assessmentOf(tx, conversationId, decision.notAFit)));
    }
  };

  let messageId: string | null = null;
  if (decision.text !== null) {
    const queued = await queueOutbound(
      ctx.db,
      ctx.actor,
      {
        conversationId,
        author: decision.author,
        text: decision.text,
        ...(draft ? { draft: { turnId } } : {}),
      },
      records.store,
      {
        within: {
          check,
          apply: (tx, row) => write(tx, row.messageId),
          events: () => [...events],
        },
      },
    );
    messageId = queued.messageId;
  } else {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.reply.commit',
      object: { kind: 'inbox_conversation', id: conversationId },
      authorize: async () => {},
      validate: check,
      apply: (tx) => write(tx, null),
      audit: () => ({ conversationId, seq, outcome: decision.outcome }),
      events: () => [...events],
    });
  }
  const committed = { turnId, messageId, discarded: [...discarded], paused: decision.handOver };
  await afterCommit(records, conversationId, committed);
  return committed;
}

/** The event that asks for an assessment of the conversation's lead; none while it has no lead. */
async function assessmentOf(
  tx: TenantWriteTx,
  conversationId: string,
  notAFit: TurnDecision['notAFit'],
): Promise<OutboxEvent[]> {
  const [row] = await tx.query<{ lead_id: string | null }>(
    `select i.lead_id from tenant.inbox_threads t
       join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
    [tx.tenantId, conversationId],
  );
  if (!row?.lead_id) return [];
  const about = { leadId: row.lead_id, conversationId };
  return [jobEvent(INBOX_LEADS_ASSESS_JOB, notAFit ? { ...about, notAFit } : about)];
}

/** Whether the conversation's identity opted out (read under the thread's row lock). */
async function optedOut(tx: TenantWriteTx, conversationId: string): Promise<boolean> {
  const [row] = await tx.query(
    `select 1 from tenant.inbox_threads t
       join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
        and i.opted_out_at is not null`,
    [tx.tenantId, conversationId],
  );
  return row !== undefined;
}

/**
 * The last attempt of a run failed: one change records the turn `failed` and hands over, when the
 * conversation is still unanswered through `seq` (`handled_through_seq` stays, so a member's
 * release finds it unanswered). Nothing is written when it was answered meanwhile.
 *
 * `cause`: the model could not answer. Then the writer gets the fixed notice in the same change
 * when one is due and no person holds the lead (a draft in `draft` mode), and `notice`'s members get
 * `inbox.unanswered`, which says why, instead of `inbox.handoff`. A notice that cannot be queued
 * never keeps the handover from being written, but for one that waits for a move of the messages: that
 * throws `RecordTypeMovingError` with nothing written. A writer who opted out meanwhile gets nothing and
 * the conversation is not handed over: staff are told.
 */
export async function recordFailure(
  ctx: { db: JobContext['db']; actor: Actor },
  records: InboxRecords | null,
  claim: ReplyClaim,
  notice: HandoffNotice | null = null,
  cause: CannotAnswerCause | null = null,
): Promise<void> {
  const { conversationId, seq } = claim;
  const turnId = newId();
  const check = async (tx: TenantWriteTx, said: boolean) => {
    const [row] = await tx.query<{ handled: number }>(
      `select handled_through_seq as handled from tenant.inbox_threads
        where tenant_id = $1::uuid and conversation_id = $2::uuid for update`,
      [tx.tenantId, conversationId],
    );
    if (!row) throw new TurnLost('gone');
    if (cause !== null && (await optedOut(tx, conversationId))) throw new TurnLost('opted_out');
    if (Number(row.handled) >= seq) throw new TurnLost('answered');
    if (!said) return;
    if (await leadPaused(tx, conversationId, { exceptAi: true })) throw new NoticeNotDue();
    if (!(await noticeState(tx, conversationId)).due) throw new NoticeNotDue();
    refuseMoving(records);
  };
  const write = async (tx: TenantWriteTx, messageId: string | null): Promise<OutboxEvent[]> => {
    await tx.query(
      `insert into tenant.inbox_ai_turns
         (tenant_id, id, conversation_id, seq, task, outcome, guard_codes, message_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'inbox.reply', 'failed', $5::text[], $6::uuid)`,
      [tx.tenantId, turnId, conversationId, seq, messageId ? [SAFETY_NOTICE] : [], messageId],
    );
    await tx.query(
      `update tenant.inbox_threads set reply_lease_until = null, updated_at = now()
        where tenant_id = $1::uuid and conversation_id = $2::uuid
          and reply_lease_until = $3::timestamptz`,
      [tx.tenantId, conversationId, claim.lease],
    );
    const handed = await handOver(tx, {
      conversationId,
      outcome: 'failed',
      codes: [],
      notice: cause === null ? await notToldYet(tx, notice, conversationId) : null,
    });
    if (cause !== null) await notifyUnanswered(tx, notice, conversationId, cause);
    return [
      handed,
      { topic: INBOX_AI_TURN, payload: { conversationId, turnId, outcome: 'failed' } },
    ];
  };

  try {
    const said =
      records !== null &&
      cause !== null &&
      (await queueFailureNotice(ctx, records, claim, cause, turnId, check, write));
    if (!said) {
      await commitChange(ctx.db, {
        actor: ctx.actor,
        action: 'inbox.reply.fail',
        object: { kind: 'inbox_conversation', id: conversationId },
        authorize: async () => {},
        validate: (tx) => check(tx, false),
        apply: (tx) => write(tx, null),
        audit: () => ({ conversationId, seq, outcome: 'failed' }),
        events: (events) => events,
      });
    }
  } catch (error) {
    if (!(error instanceof TurnLost)) throw error;
    if (error.reason === 'opted_out' && cause !== null) {
      await tellUnanswered(ctx, conversationId, cause, notice);
    }
    return;
  }
  if (records) {
    await afterCommit(records, conversationId, {
      turnId,
      messageId: null,
      discarded: [],
      paused: true,
    });
  }
}

/**
 * `recordFailure`'s change with the notice to the writer. True when that change is written; false
 * when none is due or it could not be queued, so the caller writes the change without it.
 */
async function queueFailureNotice(
  ctx: { db: JobContext['db']; actor: Actor },
  records: InboxRecords,
  claim: ReplyClaim,
  cause: CannotAnswerCause,
  turnId: string,
  check: (tx: TenantWriteTx, said: boolean) => Promise<void>,
  write: (tx: TenantWriteTx, messageId: string) => Promise<OutboxEvent[]>,
): Promise<boolean> {
  const { conversationId } = claim;
  let events: OutboxEvent[] = [];
  try {
    const { text } = await withNotice(
      ctx.db,
      conversationId,
      plainDecision('failed', { cannotAnswer: cause }),
    );
    if (text === null) return false;
    await queueOutbound(
      ctx.db,
      ctx.actor,
      {
        conversationId,
        author: 'system',
        text,
        ...(claim.aiMode === 'draft' ? { draft: { turnId } } : {}),
      },
      records.store,
      {
        within: {
          check: (tx) => check(tx, true),
          apply: async (tx, row) => {
            events = await write(tx, row.messageId);
          },
          events: () => events,
        },
      },
    );
    return true;
  } catch (error) {
    if (error instanceof TurnLost) throw error;
    // Refused before anything was written (not due any more, the channel's daily limit), or cut off
    // after the change: then the failure is recorded already.
    const recorded = (await turnOutcome(ctx.db, turnId)) !== null;
    // The writer is told whom to call in danger: that waits for the move, and the failure with it.
    if (!recorded && error instanceof RecordTypeMovingError) throw error;
    return recorded;
  }
}

/** The outcome of the turn `turnId`; null when it is not written. */
export async function turnOutcome(db: JobContext['db'], turnId: string): Promise<string | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ outcome: string }>(
      'select outcome from tenant.inbox_ai_turns where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, turnId],
    ),
  );
  return row?.outcome ?? null;
}

/**
 * Staff are told, in a change of its own, that a message stands unanswered which no turn answers:
 * the writer opted out, before the turn or during it, or a marked message waits beside it. Nothing is
 * written when they were told within the hour, when the lead is held (a person has it, or was told by
 * the AI's handover), or when a member answered the marked message meanwhile.
 */
export async function tellUnanswered(
  ctx: { db: JobContext['db']; actor: Actor },
  conversationId: string,
  cause: UnansweredCause,
  notice: HandoffNotice | null,
): Promise<void> {
  if (!notice || notice.userIds.length === 0) return;
  await tellStaff(ctx, conversationId, cause, {
    told: async (tx) =>
      (cause === 'marked' && !(await markedOnly(tx, conversationId))) ||
      (await staffTold(tx, conversationId, cause)),
    tell: (tx) => notifyUnanswered(tx, notice, conversationId, cause),
  });
}

/**
 * Staff are told at once, in a change of its own, of an emergency the model named in the messages of
 * `claim` before its call broke off or its turn could not be written: by `inbox.handoff`, which no
 * cap holds back, as the handover itself would tell them. The attempt that hands over tells only who
 * was not told here (`notToldYet`). Nothing is written when all of them were, or the lead is held.
 */
export async function tellEmergency(
  ctx: { db: JobContext['db']; actor: Actor },
  claim: ReplyClaim,
  notice: HandoffNotice | null,
): Promise<void> {
  if (!notice || notice.userIds.length === 0) return;
  const { conversationId, seq } = claim;
  const left = (tx: TenantWriteTx) => notToldYet(tx, notice, conversationId);
  await tellStaff(ctx, conversationId, 'unreachable', {
    told: async (tx) => (await left(tx))?.userIds.length === 0,
    tell: async (tx) => {
      const others = await left(tx);
      if (others) await notifyHandoff(tx, others, conversationId, seq);
    },
  });
}

/**
 * Staff are told that a stranger wrote into the conversation (`strangerMailSql`): as of any message
 * that stands unanswered, or, with the `emergencySeq` of messages in which the model found an
 * emergency, at once by `inbox.handoff`. No handover follows that one, so it is raised once an hour: a
 * stranger who goes on is not one email to staff each. It bears the cause `other_sender`, so it is
 * never taken for a notice of the customer's own messages (`notifyHandoff`).
 */
export async function tellStranger(
  ctx: { db: JobContext['db']; actor: Actor },
  conversationId: string,
  emergencySeq: number | null,
  notice: HandoffNotice,
): Promise<void> {
  if (emergencySeq === null) {
    await tellUnanswered(ctx, conversationId, 'other_sender', notice);
    return;
  }
  if (notice.userIds.length === 0) return;
  await tellStaff(ctx, conversationId, 'other_sender', {
    told: (tx) => emergencyTold(tx, conversationId),
    tell: (tx) => notifyHandoff(tx, notice, conversationId, emergencySeq, 'other_sender'),
  });
}

/** Thrown inside the change of `tellMeeting` to write nothing: there is nobody to tell. */
class NobodyTold extends Error {}

/**
 * Staff are told, in a change of its own, what became of a meeting whose turn did not reach the
 * customer (`notifyMeeting`), also while a member holds the lead: they are who has to know. False, and
 * nothing written, when nobody could be told: the sweep asks again and again.
 */
export async function tellMeeting(
  ctx: { db: JobContext['db']; actor: Actor },
  conversationId: string,
  news: MeetingNews,
  notice: HandoffNotice,
): Promise<boolean> {
  return commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'inbox.reply.meeting',
    object: { kind: 'inbox_conversation', id: conversationId },
    authorize: async () => {},
    validate: async (tx) => {
      await tx.query(
        `select 1 from tenant.inbox_threads
          where tenant_id = $1::uuid and conversation_id = $2::uuid for update`,
        [tx.tenantId, conversationId],
      );
    },
    apply: async (tx) => {
      if (!(await notifyMeeting(tx, notice, conversationId, news))) throw new NobodyTold();
      return true;
    },
    audit: (told) => ({ conversationId, ...news, told }),
    events: () => [{ topic: INBOX_AI_MEETING, payload: { conversationId, ...news } }],
  }).catch((error: unknown) => {
    if (error instanceof NobodyTold) return false;
    throw error;
  });
}

/** `tellMeeting` for whom it concerns (`meetingRecipients`); false when nobody could be told. */
export async function tellNews(
  ctx: { db: JobContext['db']; actor: Actor },
  records: InboxRecords,
  conversationId: string,
  news: MeetingNews,
): Promise<boolean> {
  const { requestId } = ctx.actor;
  const notice = await meetingRecipients(ctx.db, records, conversationId, requestId);
  return tellMeeting(ctx, conversationId, news, notice);
}

/** The change of `tellUnanswered`, `tellEmergency` and `tellStranger`, under the thread's row lock. */
async function tellStaff(
  ctx: { db: JobContext['db']; actor: Actor },
  conversationId: string,
  cause: UnansweredCause,
  how: {
    told: (tx: TenantWriteTx) => Promise<boolean>;
    tell: (tx: TenantWriteTx) => Promise<void>;
  },
): Promise<void> {
  try {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.reply.unanswered',
      object: { kind: 'inbox_conversation', id: conversationId },
      authorize: async () => {},
      validate: async (tx) => {
        await tx.query(
          `select 1 from tenant.inbox_threads
            where tenant_id = $1::uuid and conversation_id = $2::uuid for update`,
          [tx.tenantId, conversationId],
        );
        if (await leadPaused(tx, conversationId)) throw new TurnLost('paused');
        if (await how.told(tx)) throw new TurnLost('answered');
      },
      apply: how.tell,
      audit: () => ({ conversationId, cause }),
      events: () => [{ topic: INBOX_AI_UNANSWERED, payload: { conversationId, cause } }],
    });
  } catch (error) {
    if (!(error instanceof TurnLost)) throw error;
  }
}

/**
 * Inside the caller's change (the sweeper's, or the reply job's after a failed `queueOutbound`):
 * for every turn whose message (`message_id` of `messageIds`) has no row any more, the turn is
 * marked `failed` and its thread's `handled_through_seq` is put back below the turn's `seq` when
 * no later turn moved it on; answers the conversation ids to queue `job.inbox.reply` for. A turn
 * already `failed` is left alone, so a repair is done once.
 */
export async function repairLostTurns(
  tx: TenantWriteTx,
  messageIds: readonly string[],
): Promise<{ conversationId: string; turnId: string }[]> {
  if (messageIds.length === 0) return [];
  const turns = await tx.query<{ id: string; conversation_id: string; seq: number }>(
    `update tenant.inbox_ai_turns a set outcome = 'failed'
      where a.tenant_id = $1::uuid and a.message_id = any($2::uuid[]) and a.outcome <> 'failed'
        and not exists (
          select 1 from tenant.inbox_messages m
           where m.tenant_id = a.tenant_id and m.message_id = a.message_id)
      returning a.id, a.conversation_id, a.seq`,
    [tx.tenantId, [...messageIds]],
  );
  for (const turn of turns) {
    await tx.query(
      `update tenant.inbox_threads
          set handled_through_seq = greatest($3::int - 1, 0), updated_at = now()
        where tenant_id = $1::uuid and conversation_id = $2::uuid
          and handled_through_seq = $3::int`,
      [tx.tenantId, turn.conversation_id, Number(turn.seq)],
    );
  }
  return turns.map((t) => ({ conversationId: t.conversation_id, turnId: t.id }));
}

/** The events of a repair: the reply job queued again for each conversation, once. */
export function repairEvents(repaired: readonly { conversationId: string; turnId: string }[]) {
  const out: OutboxEvent[] = [];
  const seen = new Set<string>();
  for (const r of repaired) {
    out.push({ topic: INBOX_AI_TURN_REPAIRED, payload: { ...r } });
    if (seen.has(r.conversationId)) continue;
    seen.add(r.conversationId);
    out.push(jobEvent(INBOX_REPLY_JOB, { conversationId: r.conversationId }));
  }
  return out;
}

/**
 * The reply job's own repair after `queueOutbound` failed past its step 1 (the store refused the
 * record and the row was removed again): the turn of `messageId` is undone as the sweeper would.
 */
export async function repairTurnOf(
  ctx: { db: JobContext['db']; actor: Actor },
  conversationId: string,
  messageId: string,
): Promise<void> {
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'inbox.reply.repair',
    object: { kind: 'inbox_conversation', id: conversationId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => repairLostTurns(tx, [messageId]),
    audit: (repaired) => ({ conversationId, repaired: repaired.length }),
    events: (repaired) => [
      ...repaired.map((r) => ({ topic: INBOX_AI_TURN_REPAIRED, payload: { ...r } })),
      { topic: 'inbox.reply.repair', payload: { conversationId } },
    ],
  });
}

/**
 * After a committed turn, through the inbox's system store: the records of discarded drafts are
 * removed, and the bound `ai_state` shows `paused` or `on`. Best effort: the operational rows
 * already hold the truth; a record that changed meanwhile is tried again a few times.
 */
async function afterCommit(
  records: InboxRecords,
  conversationId: string,
  committed: CommittedTurn,
): Promise<void> {
  const { store, bindings: b } = records;
  for (const id of committed.discarded) {
    try {
      const row = await store.get(b.inbox_message.typeId, id);
      if (row) await store.remove(b.inbox_message.typeId, id, { expectedVersion: row.version });
    } catch {
      // Left for a member: the row is `skipped`, so it is no pending draft any more.
    }
  }
  await mirrorAiState(records, conversationId, committed.paused ? 'paused' : 'on');
}
