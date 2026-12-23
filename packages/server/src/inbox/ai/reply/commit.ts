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
// (`handoff.ts`, recipients worked out before the change), and so does the daily AI limit, once a
// day; the turn row's `created_at` is `clock_timestamp()` after the thread's row lock (KINB7
// orders it against a member's hold).
//
// One transaction: lock the thread row, check again that it is not paused and that
// `handled_through_seq < S`; then move `handled_through_seq` to `S`, clear the lease, insert the
// turn row, apply the actions on this conversation only and write the reply (`auto`: queued,
// author `ai`; `draft`: a draft `{ turnId }`, an older pending AI draft discarded). A turn whose
// check fails writes nothing. The bound `ai_state` is mirrored through the system store after.
//
// Crash safety (with the sweeper, `../../sweep.ts`): after `queueOutbound`'s step 1 the row, the
// turn row and `handled_through_seq` are written but no record; the sweeper deletes such a row
// and, with `repairLostTurns` in the same change, puts `handled_through_seq` back below the turn's
// `seq`, marks the turn `failed` and queues `job.inbox.reply`. So a customer is answered once, or
// the conversation stays unanswered for a later run.
import { commitChange, type OutboxEvent, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { type JobContext, jobEvent } from '@erp/jobs';
import { INBOX_REPLY_JOB, leadPaused, mirrorAiState } from '../../handoff/locks.ts';
import { queueOutbound } from '../../outbound.ts';
import type { InboxRecords } from '../../records.ts';
import type { GuardCode } from '../guard/guard.ts';
import { type ReplyClaim, replyHooks } from './claim.ts';
import type { TurnDecision } from './generate.ts';
import { aiLimitDedupeKey, type HandoffNotice, notifyHandoff } from './handoff.ts';

/** The reply job (`job.ts`); queued by name here, by the sweeper and by a release. */
export { INBOX_REPLY_JOB, mirrorAiState };
/** The event of a committed turn: `{ conversationId, turnId, outcome }` (ids and codes only). */
export const INBOX_AI_TURN = 'inbox.ai.turn';
/** The event of the AI handing a conversation over: `{ conversationId, outcome, codes }`. */
export const INBOX_AI_HANDED_OVER = 'inbox.ai.handed_over';
/** The event of a turn the sweeper found without its message: `{ conversationId, turnId }`. */
export const INBOX_AI_TURN_REPAIRED = 'inbox.ai.turn.repaired';

/** Who wrote the change of a turn's commit (the job's actor). */
type Actor = JobContext['actor'];

/**
 * Every AI handover goes through here (the handoff tool, `end_conversation` `stop_replying`,
 * `mark_not_a_fit`, a failed guard, the reply limit, the last failure): the thread is paused
 * until a member releases it (`'infinity'`, reason `ai`, by nobody; a live hold of a member or of
 * the provider's app keeps its reason and member, F-36), inside the caller's transaction, and
 * the members of `notice` (worked out before the change, `handoffRecipients`) get the
 * notification `inbox.handoff`. Answers the event the caller's change adds.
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

/** Thrown by the turn's check inside its change: nothing is written. */
export class TurnLost extends Error {
  constructor(readonly reason: 'paused' | 'opted_out' | 'answered' | 'gone') {
    super(`turn_lost:${reason}`);
    this.name = 'TurnLost';
  }
}

/**
 * Whether a turn that stayed silent and left the messages unanswered (after hours) is recorded for
 * `seq` or later. `asked`: only one whose model answered counts (its row names the model), not one
 * that stayed silent because the model could not be asked.
 */
export async function stayedSilent(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
  seq: number,
  asked: boolean,
): Promise<boolean> {
  const [earlier] = await tx.query(
    `select 1 from tenant.inbox_ai_turns
      where tenant_id = $1::uuid and conversation_id = $2::uuid and seq >= $3
        and outcome = 'silent' and (model is not null or not $4::boolean)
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
  // A turn that stays silent and leaves the messages unanswered (after hours) is recorded once
  // for them: a later run for the same messages writes nothing, unless it is the first one whose
  // model answered (`asked`).
  if (silent && (await stayedSilent(tx, conversationId, seq, asked))) {
    throw new TurnLost('answered');
  }
}

export interface CommittedTurn {
  turnId: string;
  messageId: string | null;
  /** Message ids of older AI drafts set `skipped`, whose records are removed after the change. */
  discarded: string[];
  paused: boolean;
}

/**
 * Step 7: commits `decision` for `claim` in one transaction (through `queueOutbound`'s `within`
 * when there is a text). Throws `TurnLost` when the check fails (nothing written). `notice`: who
 * hears of a handover or of the daily AI limit (`inbox.handoff`), worked out before. `turnId`: the
 * turn row's id, the caller's (`newId()`) so a failed commit can repair its own turn only.
 */
export async function commitTurn(
  ctx: { db: JobContext['db']; actor: Actor },
  records: InboxRecords,
  claim: ReplyClaim,
  decision: TurnDecision,
  notice: HandoffNotice | null = null,
  turnId: string = newId(),
): Promise<CommittedTurn> {
  const { conversationId, seq } = claim;
  const discarded: string[] = [];
  const events: OutboxEvent[] = [];
  const draft = claim.aiMode === 'draft' && decision.author === 'ai';
  const check = (tx: TenantWriteTx) =>
    checkTurn(tx, conversationId, seq, !decision.advance, decision.model !== null);

  const write = async (tx: TenantWriteTx, messageId: string | null) => {
    events.length = 0;
    discarded.length = 0;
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
    if (draft && messageId !== null) {
      // An older AI draft still waiting is replaced by this one.
      const older = await tx.query<{ message_id: string }>(
        `update tenant.inbox_messages set state = 'skipped', payload = null, updated_at = now()
          where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'out'
            and state = 'draft' and payload ? 'turnId' and message_id <> $3::uuid
          returning message_id`,
        [tx.tenantId, conversationId, messageId],
      );
      discarded.push(...older.map((r) => r.message_id));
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
        decision.codes,
        messageId,
      ],
    );
    if (decision.handOver) {
      events.push(
        await handOver(tx, {
          conversationId,
          outcome: decision.outcome,
          codes: decision.codes,
          notice,
        }),
      );
    } else if (decision.outcome === 'limit' && notice) {
      // The tenant's daily AI limit: the members hear of it once a UTC day.
      await notifyHandoff(tx, notice, conversationId, aiLimitDedupeKey(replyHooks.now()));
    }
    events.push({
      topic: INBOX_AI_TURN,
      payload: { conversationId, turnId, outcome: decision.outcome },
    });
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

/**
 * The last attempt of a run failed: one change records the turn `failed` and hands over, when the
 * conversation is still unanswered through `seq` (`handled_through_seq` stays, so a member's
 * release finds it unanswered). Nothing is written when it was answered meanwhile.
 */
export async function recordFailure(
  ctx: { db: JobContext['db']; actor: Actor },
  records: InboxRecords | null,
  claim: ReplyClaim,
  notice: HandoffNotice | null = null,
): Promise<void> {
  const { conversationId, seq } = claim;
  const turnId = newId();
  try {
    await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.reply.fail',
      object: { kind: 'inbox_conversation', id: conversationId },
      authorize: async () => {},
      validate: async (tx) => {
        const [row] = await tx.query<{ handled: number }>(
          `select handled_through_seq as handled from tenant.inbox_threads
            where tenant_id = $1::uuid and conversation_id = $2::uuid for update`,
          [tx.tenantId, conversationId],
        );
        if (!row) throw new TurnLost('gone');
        if (Number(row.handled) >= seq) throw new TurnLost('answered');
      },
      apply: async (tx) => {
        await tx.query(
          `insert into tenant.inbox_ai_turns (tenant_id, id, conversation_id, seq, task, outcome)
           values ($1::uuid, $2::uuid, $3::uuid, $4, 'inbox.reply', 'failed')`,
          [tx.tenantId, turnId, conversationId, seq],
        );
        await tx.query(
          `update tenant.inbox_threads set reply_lease_until = null, updated_at = now()
            where tenant_id = $1::uuid and conversation_id = $2::uuid
              and reply_lease_until = $3::timestamptz`,
          [tx.tenantId, conversationId, claim.lease],
        );
        return handOver(tx, { conversationId, outcome: 'failed', codes: [], notice });
      },
      audit: () => ({ conversationId, seq, outcome: 'failed' }),
      events: (handed) => [
        handed,
        { topic: INBOX_AI_TURN, payload: { conversationId, turnId, outcome: 'failed' } },
      ],
    });
  } catch (error) {
    if (error instanceof TurnLost) return;
    throw error;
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
