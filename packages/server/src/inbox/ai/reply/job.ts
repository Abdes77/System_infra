// The job `inbox.reply` (TINB3S06, QINB.46, QINB.53; docs/design/part-36.md D12, D13, 13 L6): a new
// customer message is answered by the AI, or drafted, once, in its own tenant, never after a
// member took over, never with the model called inside a transaction. Ported from the owner's
// Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/pipeline/src/reply/job.ts`, owner's own code). Changes: an `@erp/jobs` job (queue
// `interactive`, feature `inbox.ai.reply`) on the event `inbox.message.stored` and on its own topic
// `job.inbox.reply { conversationId }` instead of the source's Inngest function with debounce,
// concurrency key, step memo and `onFailure`; the debounce is a retry-after (`again`); the
// requested turns (follow-ups, check-ins) are not ported (follow-ups are TCH's; QINB.47's release
// is TINB3S07's); a run's last failure records the turn `failed` and hands over instead of the
// source's dead letter and in-app alert.
//
// One run:
//   1. Read again: only the thread row of the event's conversation id in the run's tenant is
//      trusted. The gates are reads only (`claim.ts`); a failed gate ends the run with nothing
//      written and no model call.
//   2. Debounce (`claim.ts`): `again` while more customer messages may follow.
//   3. A moving type: when the type of the inbox messages or of the conversations is being moved,
//      `again` after `REPLY_MOVING_WAIT_SECONDS` with no lease, no model call and nothing written.
//      Else the claim: the lease, in one `commitChange`; a lease held answers `again` at its end.
//   4. Context (`generate.ts`), no transaction open; read receipt and typing (`presence.ts`).
//   5-6. The decision (`generate.ts`): without a model call after hours or with nothing to
//      answer; else one model turn within `REPLY_MODEL_BUDGET_MS`, then the guard.
//   7. Commit (`commit.ts`). An aborted or failed model call gives the lease back, writes nothing
//      else and throws (the queue retries); the last attempt records `failed` and hands over. A
//      message whose record type started to move during the turn is no failure: `again` after
//      `REPLY_MOVING_WAIT_SECONDS`, on any attempt; so is a tool's record in steps 5-6.
// TINB3S07: an event `job.inbox.reply { conversationId, optOut, seq }` (the ingest's, after a stop
// or start word changed the identity) is answered once with the catalog confirmation instead
// (`answerOptOut` of `../../handoff/opt-out.ts`); a handover or the AI limit (day or month) tells the
// members (`inbox.handoff`, recipients worked out before the commit, `handoff.ts`).
// Every write is `commitChange(ctx.db, …)` (and `queueOutbound(ctx.db, …)`): the runner records
// the event done when the handler returns, so a run that answers `again` or throws is run again.
// TINB3S09 (the open points of the reviews of S02 and S06): a tenant without a runtime row, or not
// `active`, gets no turn and no answer; without a real model (no `ANTHROPIC_API_KEY` with
// `AI_MODEL`, no test model installed) the job makes no turn and writes no reply, so the adapter's
// stand-in text never reaches a customer; a failed `queueOutbound` repairs only the run's own turn.
// T13C's third closing merge: the real model is the one of the tenant's route (`routeOf` of its
// features): a tenant with `ai.route_eu` and no eu route configured gets no turn, never one on the
// default route. The turn runs on the route of that same row (passed to `decideTurn`), never on one
// read again from the runtime reader's cache (inbox route review).
// TKNW2S01: whether knowledge is on for the turn (`knowledge.core`) is read from that same row too.
// TKNW2S07: so is whether the playbook of the tenant's trade is (`knowledge.playbooks`).
// TSCH2S05b: the features of that same row, with the run's connection, are what the tool providers of
// the turn get (`../tools/providers.ts`).
// TSCH2S06b: a handover, of whatever cause, names the lead's live booking as it is read then
// (`meeting.ts`): in the text it sends the customer, or, when it sends none (a draft, a failure, the
// reply limit), in the members' notification.
import { commitChange, platformApi, type TenantRuntime } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  defineJob,
  type JobContext,
  type JobDef,
  type JobResult,
  jobByName,
  onEvent,
} from '@erp/jobs';
import { isMoving, RecordTypeMovingError } from '@erp/records';
import { stepsModelReady } from '../../../adapters/model.ts';
import { routeOf } from '../../../ai/route.ts';
import { INBOX_HANDOFF } from '../../../notifications/kinds.ts';
import type { ChannelKind } from '../../channels/contract.ts';
import { answerOptOut, optOutRequestOf } from '../../handoff/opt-out.ts';
import { INBOX_MESSAGE_STORED } from '../../ingest.ts';
import { type InboxRecords, inboxRecords } from '../../records.ts';
import { readAiSettings } from '../settings.ts';
import {
  claimTurn,
  debounceSeconds,
  markedOnly,
  REPLY_LEASE_SECONDS,
  type ReplyClaim,
  readGate,
  releaseLease,
  replyHooks,
} from './claim.ts';
import {
  commitTurn,
  INBOX_REPLY_JOB,
  mirrorAiState,
  recordFailure,
  repairTurnOf,
  TurnLost,
} from './commit.ts';
import { decideTurn, plainDecision, readContext, type TurnDecision } from './generate.ts';
import {
  aiLimitDedupeKey,
  type HandoffNotice,
  handoffRecipients,
  notifyHandoff,
} from './handoff.ts';
import { liveMeeting, meetingForCustomer } from './meeting.ts';
import { presenceTarget, showPresence } from './presence.ts';

export { handOver } from './commit.ts';
export { INBOX_REPLY_JOB, REPLY_LEASE_SECONDS, replyHooks };

/** The most time one model call of a turn may take; inside the run's 20 s and the 60 s lease. */
export const REPLY_MODEL_BUDGET_MS = 15_000;

/**
 * The wait of a turn whose message or conversation type is being moved, or whose record (the
 * message's, or one a tool of the turn writes) was refused for that. Longer than the error's own 5
 * seconds: a refusal comes after a model call, so every such run costs one call of the tenant's
 * daily AI limit, and a type that moves back can take minutes. Past that limit a turn ends without
 * an answer (`limit`), so runs 5 seconds apart would leave customers unanswered.
 */
export const REPLY_MOVING_WAIT_SECONDS = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The conversation id of the event; null for an event that is no customer message's. */
function conversationOf(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as { conversationId?: unknown; direction?: unknown };
  if (p.direction !== undefined && p.direction !== 'in') return null;
  return typeof p.conversationId === 'string' && UUID.test(p.conversationId)
    ? p.conversationId
    : null;
}

/** Registers `inbox.reply` and its event; a second call changes nothing. */
export function replyJob(): JobDef {
  const known = jobByName(INBOX_REPLY_JOB);
  if (known) return known;
  const job = defineJob({
    name: INBOX_REPLY_JOB,
    queue: 'interactive',
    feature: 'inbox.ai.reply',
    handler: (ctx) => runReply(ctx),
  });
  onEvent(INBOX_MESSAGE_STORED, job);
  return job;
}

/** The handler of `inbox.reply`: one turn of one conversation, as the top of this file says. */
export async function runReply(ctx: JobContext): Promise<JobResult> {
  const conversationId = conversationOf(ctx.event?.payload);
  if (!conversationId) return;
  // 1. The gates, reads only.
  const { settings } = await readAiSettings(ctx.db);
  if (!settings.enabled) return;
  // A tenant that has no runtime row or is not active gets nothing, not even a confirmation.
  const runtime = await activeRuntime(ctx.tenantId);
  if (!runtime) return;
  // The one answer to an opt-out change, without a model call.
  const optOut = optOutRequestOf(ctx.event?.payload);
  if (optOut) {
    await answerOptOut(ctx, conversationId, optOut);
    return;
  }
  // No real model: no turn at all (the stand-in's text is never sent to a customer). The turn
  // runs on this same route, read from this row, not from the runtime reader's 30 s cache.
  const route = routeOf(runtime.features);
  if (!stepsModelReady(route)) return;
  const gate = await readGate(ctx.db, conversationId);
  if (!gate) {
    await toldOfMarked(ctx, conversationId);
    return;
  }
  // 2. The debounce.
  const wait = debounceSeconds(gate, settings, replyHooks.now());
  if (wait !== null) return { again: { afterSeconds: wait } };
  // 3. A reply that could not be stored asks no model: each call counts against the daily limit.
  // The types only a tool writes are not asked about: most turns write none of them.
  let records: InboxRecords | null = null;
  let loadError: unknown;
  try {
    records = await inboxRecords(ctx.tenantId, { requestId: ctx.idempotencyKey });
  } catch (error) {
    // Thrown after the claim, where a failed turn is recorded.
    loadError = error;
  }
  if (records) {
    const { inbox_message, inbox_conversation } = records.bindings;
    const moving = await ctx.db.read(
      async () => isMoving(inbox_message.typeId) || isMoving(inbox_conversation.typeId),
    );
    if (moving) return { again: { afterSeconds: REPLY_MOVING_WAIT_SECONDS } };
  }
  // The claim.
  const claimed = await claimTurn(ctx, conversationId);
  if (claimed.kind === 'held') return { again: { afterSeconds: claimed.afterSeconds } };
  if (claimed.kind === 'gone') return;
  const claim = claimed.claim;

  let decision: TurnDecision;
  try {
    if (!records) throw loadError;
    if (gate.botReplies >= settings.conversation.maxBotReplies) {
      // The longest conversation the AI may hold: handed over once, without a model call.
      decision = plainDecision('handoff', { handOver: true });
    } else {
      // 4. The context, with no transaction open.
      const context = await readContext(ctx.db, records, {
        conversationId,
        channelKind: gate.channelKind as ChannelKind,
        unanswered: claim.seq - gate.handledThroughSeq,
        settings,
        // Knowledge in replies (TKNW2S01): on or off by the same runtime row as the route.
        knowledge: runtime.features.includes('knowledge.core'),
        // The published playbook with the workspace's own sections (TKNW2S07), by the same row.
        playbooks: runtime.features.includes('knowledge.playbooks'),
      });
      if (!context) {
        await releaseLease(ctx, claim);
        return;
      }
      const target = await presenceTarget(ctx.db, conversationId);
      if (target) await showPresence(ctx, target, settings, 'on');
      // 5-6. The decision; the model, if asked, within its budget and the run's signal.
      const budget = replyHooks.modelBudgetMs ?? REPLY_MODEL_BUDGET_MS;
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(budget)]);
      decision = await decideTurn(ctx.tenantId, context, claim.aiMode, signal, route, {
        db: ctx.db,
        features: runtime.features,
      });
      if (target && decision.outcome !== 'replied') {
        await showPresence(ctx, target, settings, 'off');
      }
    }
  } catch (error) {
    await giveUp(ctx, records, claim, runtime.features, error);
    return againAfterMove(error);
  }

  // 7. The commit; who hears of a handover is read first, with no transaction open.
  const turnId = newId();
  try {
    let bookingId: string | null = null;
    if (decision.handOver) {
      // After the decision, so after the cancel of a booking the turn made.
      const meeting = await meetingOf(ctx, records, conversationId, runtime.features);
      if (meeting?.forCustomer && decision.text !== null && claim.aiMode === 'auto') {
        const text = `${decision.text}\n\n${meetingForCustomer(meeting)}`;
        decision = { ...decision, text };
      } else {
        bookingId = meeting?.bookingId ?? null;
      }
    }
    const notice =
      decision.handOver || (decision.outcome === 'limit' && !(await limitNoticed(ctx)))
        ? await noticeOf(ctx, records, conversationId, bookingId)
        : null;
    await commitTurn(ctx, records, claim, decision, notice, turnId);
  } catch (error) {
    if (error instanceof TurnLost) {
      // Lost the race (a member paused it, the customer opted out, another turn answered):
      // nothing of the turn is written; the lease is given back for the next message.
      await releaseLease(ctx, claim);
      if (error.reason === 'paused') await mirrorAiState(records, conversationId, 'paused');
      return;
    }
    await undoQueued(ctx, conversationId, turnId);
    await giveUp(ctx, records, claim, runtime.features, error);
    return againAfterMove(error);
  }
}

/**
 * What a turn given up on `error` answers: later again (`REPLY_MOVING_WAIT_SECONDS`) when a record
 * was refused because its type is being moved, be it the reply's own or one a tool of the turn
 * writes (a booking); every other error is thrown on.
 */
function againAfterMove(error: unknown): JobResult {
  if (!(error instanceof RecordTypeMovingError)) throw error;
  return { again: { afterSeconds: Math.max(error.retryAfterSeconds, REPLY_MOVING_WAIT_SECONDS) } };
}

/** The event of members told that the AI leaves a conversation to them. */
export const INBOX_REPLY_LEFT = 'inbox.reply.left';

/**
 * A conversation the AI leaves alone only because a waiting message is marked `automated` (the
 * receiving server calls its sender forged): it stays unanswered and unread, and the members who hear
 * of a handover are told, once a UTC day and conversation. The AI is not paused, so nobody's forgery
 * silences it for the person: it goes on once a member answered, and in their other conversations.
 */
async function toldOfMarked(ctx: JobContext, conversationId: string): Promise<void> {
  if (!(await markedOnly(ctx.db, conversationId))) return;
  const day = replyHooks.now().toISOString().slice(0, 10);
  const dedupeKey = `${INBOX_HANDOFF.key}:marked:${conversationId}:${day}`;
  const [told] = await ctx.db.read((tx) =>
    tx.query(
      `select 1 from tenant.notifications
        where tenant_id = $1::uuid and kind = $2 and dedupe_key = $3 limit 1`,
      [tx.tenantId, INBOX_HANDOFF.key, dedupeKey],
    ),
  );
  if (told) return;
  const records = await inboxRecords(ctx.tenantId, { requestId: ctx.idempotencyKey });
  const notice = await handoffRecipients(ctx.db, records, conversationId, ctx.actor.requestId);
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: INBOX_REPLY_LEFT,
    object: { kind: 'inbox_conversation', id: conversationId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => notifyHandoff(tx, notice, conversationId, dedupeKey),
    audit: () => ({ conversationId, reason: 'automated' }),
    events: () => [{ topic: INBOX_REPLY_LEFT, payload: { conversationId } }],
  });
}

/** The tenant's runtime row when it is `active` (read now, not from a cache); else null. */
async function activeRuntime(tenantId: string): Promise<TenantRuntime | null> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime !== null && runtime.status === 'active' ? runtime : null;
}

/**
 * A failed run: the lease back, and on the last attempt the turn `failed` and handed over. A
 * message whose record type is being moved (`RecordTypeMovingError`) is no failure on any
 * attempt: only the lease goes back, and the turn runs again later without using one.
 */
async function giveUp(
  ctx: JobContext,
  records: InboxRecords | null,
  claim: ReplyClaim,
  features: readonly string[],
  error: unknown,
): Promise<void> {
  const { conversationId } = claim;
  try {
    await releaseLease(ctx, claim);
    if (ctx.lastAttempt && !(error instanceof RecordTypeMovingError)) {
      const meeting = records && (await meetingOf(ctx, records, conversationId, features));
      const notice =
        records && (await noticeOf(ctx, records, conversationId, meeting?.bookingId ?? null));
      await recordFailure(ctx, records, claim, notice);
    }
  } catch {
    // The lease runs out by itself; the queue's failure is what the caller sees.
  }
}

/** The lead's live booking, read now; null when there is none or it cannot be read. */
const meetingOf = (
  ctx: JobContext,
  records: InboxRecords,
  conversationId: string,
  features: readonly string[],
) => liveMeeting(records, { db: ctx.db, features, conversationId, now: replyHooks.now() });

/** Whether today's (UTC) AI-limit notice was sent in this tenant: at most one a day. */
async function limitNoticed(ctx: JobContext): Promise<boolean> {
  const [row] = await ctx.db.read((tx) =>
    tx.query(
      `select 1 from tenant.notifications
        where tenant_id = $1::uuid and kind = $2 and dedupe_key = $3 limit 1`,
      [tx.tenantId, INBOX_HANDOFF.key, aiLimitDedupeKey(replyHooks.now())],
    ),
  );
  return row !== undefined;
}

/**
 * Who hears of a handover of `conversationId` (`inbox.handoff`), and of which live booking; none
 * when it cannot be read.
 */
async function noticeOf(
  ctx: JobContext,
  records: InboxRecords,
  conversationId: string,
  bookingId: string | null,
): Promise<HandoffNotice | null> {
  try {
    const notice = await handoffRecipients(ctx.db, records, conversationId, ctx.actor.requestId);
    return bookingId === null ? notice : { ...notice, bookingId };
  } catch {
    // A handover never waits for its notice: the bound `ai_state` and the hold still show it.
    return null;
  }
}

/**
 * `queueOutbound` failed after its step 1 (its store refused the record, and it removed the row
 * again): this run's turn (`turnId`), and no other, is undone as the sweeper would, so the run's
 * retry finds the conversation unanswered. Another turn of the conversation that lost its row is
 * the sweeper's. A failure before step 1 wrote nothing and needs nothing.
 */
async function undoQueued(ctx: JobContext, conversationId: string, turnId: string) {
  try {
    const rows = await ctx.db.read((tx) =>
      tx.query<{ message_id: string }>(
        `select a.message_id from tenant.inbox_ai_turns a
          where a.tenant_id = $1::uuid and a.conversation_id = $2::uuid and a.id = $3::uuid
            and a.message_id is not null and a.outcome <> 'failed'
            and not exists (
              select 1 from tenant.inbox_messages m
               where m.tenant_id = a.tenant_id and m.message_id = a.message_id)`,
        [tx.tenantId, conversationId, turnId],
      ),
    );
    for (const row of rows) await repairTurnOf(ctx, conversationId, row.message_id);
  } catch {
    // Left to the sweeper.
  }
}
