// The gates, the debounce and the claim of one reply turn (TINB3S06, QINB.46; docs/design/part-36.md
// D13). Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/pipeline/src/reply/claim.ts`, owner's own
// code). Changes: the source's turn plan and its Inngest sleep (`planTurn`) are not ported: the
// debounce is a retry-after of the job (`{ again: { afterSeconds } }` of `@erp/jobs`, docs/DECISIONS.md
// "TINB3 (15 December 2026)"); the source's turn row created at the claim, its lease owner and its
// registered guards are replaced by the thread's `reply_lease_until` (migration 3620), taken in one
// `commitChange` with the gates checked again under the thread's row lock; the turn row is written
// only when the turn commits (`commit.ts`). The source's business status, segment and connection
// checks are the channel's `ai_mode` and `status` here; its takeover lock is `ai_paused_until`.
// TINB3S07: a hold is the lead's (`leadPaused` of `../../handoff/locks.ts`: a live hold on any
// thread of the lead stops the turn, so a thread the lead opens after a member's hold is held).
//
// Only the thread row of the event's conversation id in the run's tenant is trusted: every read
// and write here is of `tenant.inbox_threads` and the rows it names, in `ctx.db`'s tenant.
import { commitChange, type TenantDb, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { type JobContext, jobEvent } from '@erp/jobs';
import { INBOX_REPLY_JOB, leadPaused } from '../../handoff/locks.ts';
import { strangerMailSql } from '../../leads-resolve.ts';
import type { InboxAiSettings } from '../settings.ts';
import { SAFETY_NOTICE } from './cannot-answer.ts';

/** How long a claim holds the conversation (the model's 15 s and the commit fit well inside). */
export const REPLY_LEASE_SECONDS = 60;

/** The event of a claim: the lease and the sequence number the turn answers. */
export const INBOX_REPLY_CLAIMED = 'inbox.reply.claimed';
/** The event of a lease given back without a turn (a failed model call, a lost race). */
export const INBOX_REPLY_RELEASED = 'inbox.reply.released';

/**
 * The named test seams of the reply job: `now`, the clock of the debounce and of the turn's
 * prompt (a test moves it past the wait instead of waiting); `modelBudgetMs`, the most time one
 * model call may take (`REPLY_MODEL_BUDGET_MS` of `job.ts` unless a test shortens it).
 */
export const replyHooks: { now: () => Date; modelBudgetMs: number | null } = {
  now: () => new Date(),
  modelBudgetMs: null,
};

/** The waiting messages of a turn that somebody else than the thread's person wrote. */
export interface WaitingStrangers {
  /** Their message ids; empty in almost every turn. */
  readonly ids: ReadonlySet<string>;
  /** Whether nothing else waits: the turn has nobody to answer. */
  readonly only: boolean;
  /** The last message that was looked at: the claim's `seq`. */
  readonly through: number;
}

/**
 * Which of the messages after `handled` through `seq` of the conversation a stranger wrote into it
 * (`strangerMailSql`). Asked once per turn, under its claim: what the turn does with a waiting message
 * follows from this answer alone.
 */
export async function waitingStrangers(
  db: TenantDb,
  conversationId: string,
  handled: number,
  seq: number,
): Promise<WaitingStrangers> {
  const found = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select m.message_id as id from tenant.inbox_messages m
        where m.tenant_id = $1::uuid and m.conversation_id = $2::uuid
          and m.seq > $3 and m.seq <= $4 and ${strangerMailSql('m')}`,
      [tx.tenantId, conversationId, handled, seq],
    ),
  );
  return {
    ids: new Set(found.map((m) => m.id)),
    only: found.length >= seq - handled,
    through: seq,
  };
}

/** What the gates read of one conversation, in the run's tenant. */
export interface ReplyGate {
  conversationId: string;
  channelId: string;
  channelKind: string;
  aiMode: 'draft' | 'auto';
  messageSeq: number;
  handledThroughSeq: number;
  lastInboundAt: Date | null;
  /** When the oldest unanswered customer message was received; null when none is found. */
  firstUnansweredAt: Date | null;
  /** The AI's outbound messages of the conversation that are not `failed` or `skipped`. */
  botReplies: number;
}

/** What the AI does on a channel of this `ai_mode`: answer, write drafts, or nothing (null). */
export const replyModeOf = (aiMode: string): 'draft' | 'auto' | null =>
  aiMode === 'draft' || aiMode === 'auto' ? aiMode : null;

type GateRow = {
  channel_id: string;
  channel_kind: string;
  ai_mode: string;
  channel_status: string;
  state: string;
  paused: boolean;
  opted_out: boolean;
  blocked: boolean;
  message_seq: number;
  handled_through_seq: number;
  last_inbound_at: Date | null;
  marked: boolean;
};

/** The gates' read of the thread, its channel and its identity (`for update` in the claim). */
const GATE_SQL = `select t.channel_id, c.kind as channel_kind, c.ai_mode, c.status as channel_status,
         t.state, (t.ai_paused_until is not null and t.ai_paused_until > now()) as paused,
         (i.opted_out_at is not null) as opted_out, coalesce(i.blocked, false) as blocked,
         t.message_seq, t.handled_through_seq, t.last_inbound_at,
         exists (select 1 from tenant.inbox_messages m
                  where m.tenant_id = t.tenant_id and m.conversation_id = t.conversation_id
                    and m.direction = 'in' and m.automated is not null
                    and m.seq > t.handled_through_seq) as marked
    from tenant.inbox_threads t
    join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
    left join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
   where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`;

/**
 * Whether a gate row lets a turn start (everything but the reply limit and the lease). The one place
 * every automatic turn passes, on every channel: a waiting message its adapter marked `automated`
 * (a forged sender) lets none start until a person answered (`toldOfMarked` of `./job.ts`).
 */
const gatesHold = (row: GateRow | undefined): row is GateRow => otherGatesHold(row) && !row.marked;

/** Every gate but the mark. */
function otherGatesHold(row: GateRow | undefined): row is GateRow {
  return (
    row !== undefined &&
    replyModeOf(row.ai_mode) !== null &&
    row.channel_status === 'active' &&
    row.state === 'open' &&
    !row.paused &&
    !row.opted_out &&
    !row.blocked &&
    Number(row.handled_through_seq) < Number(row.message_seq)
  );
}

/**
 * Step 1, reads only: the gates of a turn for `conversationId`. Null when one fails (the run
 * ends with nothing written): no thread of that id in this tenant, the channel's `ai_mode` `off`
 * or the channel not `active`, the thread not `open`, paused, its identity opted out or blocked, a
 * waiting message marked `automated`, or nothing unanswered (`handled_through_seq >= message_seq`).
 * The tenant's AI being on is the caller's check (`readAiSettings`).
 */
export async function readGate(db: TenantDb, conversationId: string): Promise<ReplyGate | null> {
  return db.read(async (tx) => {
    const [row] = await tx.query<GateRow>(GATE_SQL, [tx.tenantId, conversationId]);
    if (!gatesHold(row) || (await leadPaused(tx, conversationId))) return null;
    const unanswered = Number(row.message_seq) - Number(row.handled_through_seq);
    const [first] = await tx.query<{ at: Date }>(
      `select coalesce(received_at, created_at) as at from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'in'
          and state = 'stored'
        order by coalesce(received_at, created_at) desc, message_id desc
        offset $3 limit 1`,
      [tx.tenantId, conversationId, Math.max(0, unanswered - 1)],
    );
    // The AI's messages are the ones its turns queued or drafted (`inbox_ai_turns.message_id`);
    // the fixed notice of a turn the model could not answer is none (`cannot-answer.ts`).
    const [replies] = await tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.inbox_ai_turns a
         join tenant.inbox_messages m on m.tenant_id = a.tenant_id and m.message_id = a.message_id
        where a.tenant_id = $1::uuid and a.conversation_id = $2::uuid and m.direction = 'out'
          and m.state not in ('failed', 'skipped') and not ($3 = any(a.guard_codes))`,
      [tx.tenantId, conversationId, SAFETY_NOTICE],
    );
    return {
      conversationId,
      channelId: row.channel_id,
      channelKind: row.channel_kind,
      aiMode: row.ai_mode as 'draft' | 'auto',
      messageSeq: Number(row.message_seq),
      handledThroughSeq: Number(row.handled_through_seq),
      lastInboundAt: row.last_inbound_at ? new Date(row.last_inbound_at) : null,
      firstUnansweredAt: first?.at ? new Date(first.at) : null,
      botReplies: Number(replies?.n ?? 0),
    };
  });
}

/** The most unanswered messages of an opted-out writer that are read for more than a stop word. */
const OPTED_OUT_READ = 20;

/**
 * The messages of a writer who opted out that wait here unanswered, newest first: every other gate
 * holds, so the opt-out alone keeps the AI from answering (beside a mark `automated`, whose notice is
 * for a writer the AI would answer: `markedOnly`). Only `messageId` (the run's event names
 * it) when it is one of them. They may be stop words (a repeated one; the first is marked handled
 * by the ingest): the caller reads them.
 */
export async function optedOutWaiting(
  db: TenantDb,
  conversationId: string,
  messageId: string | null,
): Promise<string[]> {
  return db.read(async (tx) => {
    const [row] = await tx.query<GateRow>(GATE_SQL, [tx.tenantId, conversationId]);
    if (!row?.opted_out || !otherGatesHold({ ...row, opted_out: false })) return [];
    if (await leadPaused(tx, conversationId)) return [];
    const unanswered = Number(row.message_seq) - Number(row.handled_through_seq);
    const waiting = await tx.query<{ id: string }>(
      `select message_id as id from tenant.inbox_messages
        where tenant_id = $1::uuid and conversation_id = $2::uuid and direction = 'in'
          and state = 'stored'
        order by coalesce(received_at, created_at) desc, message_id desc
        limit $3`,
      [tx.tenantId, conversationId, Math.min(unanswered, OPTED_OUT_READ)],
    );
    const ids = waiting.map((m) => m.id);
    return messageId !== null && ids.includes(messageId) ? [messageId] : ids;
  });
}

/**
 * Whether staff may be told of the messages a stop word left unanswered: the AI is on in the
 * conversation and nobody holds the lead. A start word that followed at once changes nothing: it
 * marks them handled as the stop word did.
 */
export async function leftByStopWord(db: TenantDb, conversationId: string): Promise<boolean> {
  return db.read(async (tx) => {
    const [row] = await tx.query<GateRow>(GATE_SQL, [tx.tenantId, conversationId]);
    const open = row && { ...row, opted_out: false, handled_through_seq: -1 };
    if (!otherGatesHold(open)) return false;
    return !(await leadPaused(tx, conversationId));
  });
}

/**
 * Whether a message marked `automated` is all that keeps the AI from answering `conversationId`:
 * nobody else is on it, so a person has to be told.
 */
export async function markedOnly(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
): Promise<boolean> {
  const [row] = await tx.query<GateRow>(GATE_SQL, [tx.tenantId, conversationId]);
  return otherGatesHold(row) && row.marked && !(await leadPaused(tx, conversationId));
}

/** The lease of a run at work is no older than this: its last attempt is over by then. */
const DEAD_LEASE_AFTER = '10 minutes';
/** How far back a lease nobody gave back is looked for. */
const DEAD_LEASE_FOR = '1 day';

/**
 * The conversations whose last run died with its lease (every run that ends gives it back) and left
 * the customer's messages unanswered, at most `limit`: all that waits came before that lease ended, so
 * no later message has a run of its own, and the AI alone is on the conversation. A mark, a hold on
 * another conversation of the lead and a turn under way are for `leftUnanswered` of `./job.ts` to ask.
 */
export async function deadTurns(db: TenantDb, limit: number): Promise<string[]> {
  const found = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select t.conversation_id as id from tenant.inbox_threads t
         join tenant.inbox_channels c on c.tenant_id = t.tenant_id and c.id = t.channel_id
         left join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where t.tenant_id = $1::uuid
          and t.reply_lease_until < now() - $2::interval
          and t.reply_lease_until > now() - $3::interval
          and t.handled_through_seq < t.message_seq
          and coalesce(t.last_inbound_at <= t.reply_lease_until, true)
          and t.state = 'open' and c.status = 'active' and c.ai_mode in ('draft', 'auto')
          and not coalesce(t.ai_paused_until > now(), false)
          and i.opted_out_at is null and not coalesce(i.blocked, false)
        -- Those that stay (the lead is held elsewhere) never hold the places of the others for long.
        order by hashtextextended(t.conversation_id::text, extract(epoch from now())::bigint)
        limit $4`,
      [tx.tenantId, DEAD_LEASE_AFTER, DEAD_LEASE_FOR, limit],
    ),
  );
  return found.map((row) => row.id);
}

/**
 * Step 2, the debounce: the seconds to wait before the turn, or null to go on. While the last
 * customer message is younger than `conversation.replyWaitSeconds`, more may follow: wait for the
 * rest of it, but never past `conversation.maxWaitSeconds` after the oldest unanswered message.
 */
export function debounceSeconds(
  gate: ReplyGate,
  settings: InboxAiSettings,
  now: Date,
): number | null {
  if (gate.lastInboundAt === null) return null;
  const at = now.getTime();
  const waitLeft =
    gate.lastInboundAt.getTime() + settings.conversation.replyWaitSeconds * 1000 - at;
  if (waitLeft <= 0) return null;
  const first = (gate.firstUnansweredAt ?? gate.lastInboundAt).getTime();
  const maxLeft = first + settings.conversation.maxWaitSeconds * 1000 - at;
  if (maxLeft <= 0) return null;
  return Math.max(1, Math.ceil(Math.min(waitLeft, maxLeft) / 1000));
}

/** A claim the turn holds: the sequence number it answers and its lease. */
export interface ReplyClaim {
  conversationId: string;
  /** `message_seq` when the claim was taken: the turn answers through it. */
  seq: number;
  /** The lease's end, as the database wrote it (exact, to give it back only if still ours). */
  lease: string;
  aiMode: 'draft' | 'auto';
}

/** What gives a claim's lease back. */
export type Lease = Pick<ReplyClaim, 'conversationId' | 'seq' | 'lease'>;

export type ClaimResult =
  /** `handledThroughSeq`: how far the thread was answered then: what is after it is the turn's. */
  | { kind: 'claimed'; claim: ReplyClaim; handledThroughSeq: number }
  | { kind: 'held'; afterSeconds: number }
  | { kind: 'gone' };

/** Thrown inside the claim's change to write nothing: the gates no longer hold, or a lease. */
class NoClaim extends Error {
  constructor(readonly result: Exclude<ClaimResult, { kind: 'claimed' }>) {
    super('no_claim');
    this.name = 'NoClaim';
  }
}

/**
 * Step 3, the claim: one `commitChange` that locks the thread row, checks the gates again and
 * sets `reply_lease_until = now() + REPLY_LEASE_SECONDS` only where no live lease is held; it
 * reads `message_seq` as the turn's `S`, and `handled_through_seq` beside it: the gate's own reading may be
 * from before another run answered. A live lease answers `held` with the seconds to its end;
 * a gate that failed meanwhile answers `gone`. Either way nothing is written.
 */
export async function claimTurn(ctx: JobContext, conversationId: string): Promise<ClaimResult> {
  try {
    let handledThroughSeq = 0;
    const claim = await commitChange(ctx.db, {
      actor: ctx.actor,
      action: 'inbox.reply.claim',
      object: { kind: 'inbox_conversation', id: conversationId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx): Promise<ReplyClaim> => {
        const [row] = await tx.query<GateRow>(`${GATE_SQL} for update of t`, [
          tx.tenantId,
          conversationId,
        ]);
        if (!gatesHold(row) || (await leadPaused(tx, conversationId))) {
          throw new NoClaim({ kind: 'gone' });
        }
        const [lease] = await tx.query<{ left: number | null }>(
          `select extract(epoch from (reply_lease_until - now()))::float8 as left
             from tenant.inbox_threads
            where tenant_id = $1::uuid and conversation_id = $2::uuid
              and reply_lease_until is not null and reply_lease_until > now()`,
          [tx.tenantId, conversationId],
        );
        if (lease) {
          throw new NoClaim({
            kind: 'held',
            afterSeconds: Math.max(1, Math.ceil(Number(lease.left ?? REPLY_LEASE_SECONDS))),
          });
        }
        const [taken] = await tx.query<{ lease: string; seq: number }>(
          `update tenant.inbox_threads
              set reply_lease_until = now() + make_interval(secs => $3), updated_at = now()
            where tenant_id = $1::uuid and conversation_id = $2::uuid
            returning reply_lease_until::text as lease, message_seq as seq`,
          [tx.tenantId, conversationId, REPLY_LEASE_SECONDS],
        );
        if (!taken) throw new NoClaim({ kind: 'gone' });
        handledThroughSeq = Number(row.handled_through_seq);
        return {
          conversationId,
          seq: Number(taken.seq),
          lease: taken.lease,
          aiMode: row.ai_mode as 'draft' | 'auto',
        };
      },
      audit: (c) => ({ conversationId, seq: c.seq }),
      events: (c) => [{ topic: INBOX_REPLY_CLAIMED, payload: { conversationId, seq: c.seq } }],
    });
    return { kind: 'claimed', claim, handledThroughSeq };
  } catch (error) {
    if (error instanceof NoClaim) return error.result;
    throw error;
  }
}

/**
 * Takes the lease of `conversationId` for a run that makes no turn, to see to what one left behind
 * (`leftOver` of `./job.ts`): no turn starts meanwhile, and one that outlived its own lease writes
 * nothing of a meeting any more. Null when a turn holds it, or there is no such thread. `answer`: a run
 * of the reply job is queued with it, which comes back until the lease is given back.
 */
export async function holdLease(
  ctx: JobContext,
  conversationId: string,
  { answer = false } = {},
): Promise<Lease | null> {
  const held = await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'inbox.reply.claim',
    object: { kind: 'inbox_conversation', id: conversationId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx): Promise<Lease> => {
      const [taken] = await tx.query<{ lease: string; seq: number }>(
        `update tenant.inbox_threads
            set reply_lease_until = now() + make_interval(secs => $3), updated_at = now()
          where tenant_id = $1::uuid and conversation_id = $2::uuid
            and (reply_lease_until is null or reply_lease_until <= now())
          returning reply_lease_until::text as lease, message_seq as seq`,
        [tx.tenantId, conversationId, REPLY_LEASE_SECONDS],
      );
      if (!taken) throw new NoClaim({ kind: 'gone' });
      return { conversationId, seq: Number(taken.seq), lease: taken.lease };
    },
    audit: (c) => ({ conversationId, seq: c.seq }),
    events: (c) => [
      { topic: INBOX_REPLY_CLAIMED, payload: { conversationId, seq: c.seq } },
      ...(answer ? [jobEvent(INBOX_REPLY_JOB, { conversationId })] : []),
    ],
  }).catch((error: unknown) => {
    if (error instanceof NoClaim) return null;
    throw error;
  });
  return held;
}

/**
 * Gives the lease back when it is still this claim's (another run may hold a newer one after
 * this one ran out); nothing else is written. Used when the turn ends without a commit.
 */
export async function releaseLease(ctx: JobContext, claim: Lease): Promise<void> {
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'inbox.reply.release',
    object: { kind: 'inbox_conversation', id: claim.conversationId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `update tenant.inbox_threads set reply_lease_until = null, updated_at = now()
          where tenant_id = $1::uuid and conversation_id = $2::uuid
            and reply_lease_until = $3::timestamptz`,
        [tx.tenantId, claim.conversationId, claim.lease],
      );
    },
    audit: () => ({ conversationId: claim.conversationId, seq: claim.seq }),
    events: () => [
      {
        topic: INBOX_REPLY_RELEASED,
        payload: { conversationId: claim.conversationId, seq: claim.seq },
      },
    ],
  });
}
