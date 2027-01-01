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
//   5-6. The decision (`generate.ts`): without a model call with nothing to answer; else one
//      model turn within `REPLY_MODEL_BUDGET_MS`, then the guard. After hours only an emergency
//      the model found is answered; else the result is the one the business set (TINB4S06b).
//   7. Commit (`commit.ts`). An aborted or failed model call gives the lease back, writes nothing
//      else and throws (the queue retries); the last attempt records `failed` and hands over
//      (after hours: gives the result the business set).
//      A record that is refused because its type is being moved, the message's or one a tool of steps
//      5-6 writes, is no failure on any attempt (TS10B): nothing is recorded or handed over, and the run
//      answers `again` after `REPLY_MOVING_WAIT_SECONDS`. What its tools did stays, and the next run or
//      the sweep sees to it as to that of any earlier attempt; of an emergency and of a meeting the turn
//      cancelled staff are told at once, as in every attempt that fails, and once. A meeting that is to
//      be taken back while the bookings are being moved keeps no answer back: the run comes back for it.
// TINB4S06d: when the model could not answer (the AI limit; the call failed on the last
// attempt) the writer gets the fixed safety notice, at most once an hour per conversation
// (`cannot-answer.ts`), staff are told why the message stands unanswered (`inbox.unanswered`), and
// the messages stay unanswered for a later run. Staff are told too of the messages of a writer who
// opted out, whom the AI never answers, but not of a message that is only a stop or start word; and
// of a message still unanswered when its writer opted out (the ingest marks it handled with the word).
// TINB4S08b: of the website chats only the first few an hour are told one by one, and of all other
// channels together the first thirty (TINB4S08c; `handoff.ts`), but an emergency the model named is never
// held back: when its call breaks off after that, or its turn cannot be written, staff are told of it at
// once, by the handover's notice, and the attempt that hands over does not tell them again.
// TINB3S07: an event `job.inbox.reply { conversationId, optOut, seq }` (the ingest's, after a stop
// or start word changed the identity) is answered once with the catalog confirmation instead
// (`answerOptOut` of `../../handoff/opt-out.ts`); a handover tells the members (`inbox.handoff`,
// recipients worked out before the commit, `handoff.ts`).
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
// (`meeting.ts`): in the text it sends the customer, or, when it sends none (a draft, the reply limit,
// a failure, whose fixed notice names nothing), in the members' notification. The members told that a
// message stands unanswered, or at once of an emergency, hear of the booking the same way: the attempt
// that booked it may have died before its reply.
// TINB4S08e: a meeting is never left that nobody was told of. What a turn books is told by the text it
// commits, or by the notice of its handover; else it is taken back (`settleMeetings`): before the commit
// when the text does not name it, when the turn is lost, and after a last attempt that told nobody. A
// take-back that fails is told to staff, and so is a meeting the turn cancelled at the customer's word
// without its text reaching them. A run that is repeated finds both in what is stored (`openMeetings`
// of `meeting.ts`), also when its gate does not hold any more (`leftOver`).
// TINB4S08i: whoever holds the lease decides about the lead's meetings. `leftOver` takes it, also for the
// sweep, which calls it when no run comes any more; a turn that outlived its lease leaves them to the next
// holder and writes no text that tells of one (`TurnLost` `overtaken`). What a text tells of is kept on its
// message (`names`), so that staff hear of a meeting whose message never arrives (`unsent.ts`).
// Bundle 4: a conversation the AI leaves alone only because a waiting message is marked `automated` (a
// forged sender) is told to staff too (`toldOfMarked`).
// TINB4S08f: what somebody else than the thread's person wrote into an email thread (`strangerMailSql`
// of `../../leads-resolve.ts`) is answered by nobody but staff, who are told. When the customer's own
// mail waits beside it the turn answers that alone, and is not told of the other (`waitingStrangers`).
import { platformApi, type TenantDb, type TenantRuntime } from '@erp/db';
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
import { readScheduleBinding } from '../../../schedule/binding.ts';
import type { ChannelKind } from '../../channels/contract.ts';
import { answerOptOut, optOutRequestOf, optOutWordOf } from '../../handoff/opt-out.ts';
import { INBOX_MESSAGE_STORED } from '../../ingest.ts';
import { readLeadBinding } from '../../leads/binding.ts';
import { type InboxLeadSettings, readLeadSettings } from '../../leads/settings.ts';
import { type InboxRecords, inboxRecords } from '../../records.ts';
import { describeSituation } from '../prompt/situation.ts';
import { type InboxAiSettings, readAiSettings } from '../settings.ts';
import { type CannotAnswerCause, NoticeNotDue, withNotice, withoutWord } from './cannot-answer.ts';
import {
  claimTurn,
  debounceSeconds,
  holdLease,
  leftByStopWord,
  markedOnly,
  optedOutWaiting,
  REPLY_LEASE_SECONDS,
  type ReplyClaim,
  type ReplyGate,
  readGate,
  releaseLease,
  replyHooks,
  type WaitingStrangers,
  waitingStrangers,
} from './claim.ts';
import {
  commitTurn,
  INBOX_REPLY_JOB,
  mirrorAiState,
  recordFailure,
  repairTurnOf,
  stayedSilent,
  TurnLost,
  tellEmergency,
  tellNews,
  tellStranger,
  tellUnanswered,
  turnOutcome,
} from './commit.ts';
import { decideTurn, plainDecision, readContext, type TurnDecision } from './generate.ts';
import {
  type HandoffNotice,
  handoffRecipients,
  staffTold,
  type UnansweredCause,
} from './handoff.ts';
import {
  type LiveMeeting,
  liveMeeting,
  meetingForCustomer,
  openMeetings,
  runMeetings,
  takeBack,
} from './meeting.ts';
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

/** The message id of the event, or null. */
function messageOf(payload: unknown): string | null {
  const id = (payload as { messageId?: unknown } | null)?.messageId;
  return typeof id === 'string' && UUID.test(id) ? id : null;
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
  // The first attempt of a run left nothing behind yet. One that comes back after a move counts as a
  // first one again: it is known by the age of its event.
  const age = ctx.event ? replyHooks.now().getTime() - ctx.event.createdAt.getTime() : 0;
  const repeated = ctx.attempt > 1 || age >= REPLY_MOVING_WAIT_SECONDS * 1000;
  if (!settings.enabled && !repeated) return;
  // A tenant that has no runtime row or is not active gets nothing, not even a confirmation.
  const runtime = await activeRuntime(ctx.tenantId);
  if (!runtime) return;
  const { features } = runtime;
  if (!settings.enabled) return leftOver(ctx, conversationId, features);
  // The turn runs on this same route, read from this row, not from the runtime reader's 30 s cache.
  const route = routeOf(features);
  // The one answer to an opt-out change, without a model call.
  const optOut = optOutRequestOf(ctx.event?.payload);
  if (optOut) {
    if (
      optOut.unanswered &&
      stepsModelReady(route) &&
      (await leftByStopWord(ctx.db, conversationId)) &&
      !(await toldWhyUnanswered(ctx.db, conversationId))
    ) {
      await tellOptedOut(ctx, await ownRecords(ctx), conversationId);
    }
    await answerOptOut(ctx, conversationId, optOut);
    return;
  }
  // No real model: no turn at all (the stand-in's text is never sent to a customer).
  if (!stepsModelReady(route)) {
    return repeated ? leftOver(ctx, conversationId, features) : undefined;
  }
  const gate = await readGate(ctx.db, conversationId);
  if (!gate) {
    if (await ctx.db.read((tx) => markedOnly(tx, conversationId))) {
      await toldOfMarked(ctx, conversationId);
      // Anybody may send such a mail, any number of them: only a repeated run looks for more.
      return repeated ? leftOver(ctx, conversationId, features) : undefined;
    }
    const waiting = await optedOutWaiting(ctx.db, conversationId, messageOf(ctx.event?.payload));
    if (waiting.length > 0) {
      const own = await ownRecords(ctx);
      if (await moreThanWords(own, waiting, settings)) await tellOptedOut(ctx, own, conversationId);
    }
    return leftOver(ctx, conversationId, features);
  }
  // 2. The debounce.
  const wait = debounceSeconds(gate, settings, replyHooks.now());
  if (wait !== null) return { again: { afterSeconds: wait } };
  // 3. A reply that could not be stored asks no model: each call counts against the daily limit.
  // The types only a tool writes are not asked about: most turns write none of them.
  let records: InboxRecords | null = null;
  let loadError: unknown;
  try {
    records = await ownRecords(ctx);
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
  if (claimed.kind === 'gone') return leftOver(ctx, conversationId, features);
  const { claim, handledThroughSeq } = claimed;

  // Who wrote what waits. Outside the turn's own failure handling below, which hands over.
  let strangers: WaitingStrangers;
  try {
    strangers = await waitingStrangers(ctx.db, conversationId, handledThroughSeq, claim.seq);
    if (strangers.only) {
      await leaveToStaff(ctx, gate, claim, settings, features, strangers);
      return repeated ? leftOver(ctx, conversationId, features) : undefined;
    }
    if (strangers.ids.size > 0) await toldOfStranger(ctx, await ownRecords(ctx), claim, false);
  } catch (error) {
    // The last attempt leaves its lease where staff heard of nothing: the sweep finds it (`deadTurns`).
    const told = () => ctx.db.read((tx) => staffTold(tx, conversationId, 'other_sender'));
    if (!ctx.lastAttempt || (await told())) await releaseLease(ctx, claim);
    throw error;
  }

  let decision: TurnDecision;
  /** Set while the model is asked: what fails then is the model's answer. */
  let cause: CannotAnswerCause | null = null;
  /** The model named an emergency in this run. */
  let emergency = false;
  const meetings = runMeetings();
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
        unanswered: claim.seq - handledThroughSeq - strangers.ids.size,
        answeredBefore: gate.botReplies > 0,
        strangers,
        settings,
        // Knowledge in replies (TKNW2S01): on or off by the same runtime row as the route.
        knowledge: features.includes('knowledge.core'),
        // The published playbook with the workspace's own sections (TKNW2S07), by the same row.
        playbooks: features.includes('knowledge.playbooks'),
      });
      if (!context) {
        await releaseLease(ctx, claim);
        return leftOver(ctx, conversationId, features);
      }
      // After hours the messages a silent turn left unanswered are not asked about again, unless
      // that turn could not reach the model.
      const { afterHours } = context.situation ?? describeSituation(context.input);
      const asked =
        afterHours !== 'none' &&
        (await ctx.db.read((tx) => stayedSilent(tx, conversationId, claim.seq, true)));
      const target = await presenceTarget(ctx.db, conversationId);
      // A business that stays silent shows no typing for the seconds the model is asked.
      const presence: InboxAiSettings =
        afterHours === 'stay_silent'
          ? { ...settings, conversation: { ...settings.conversation, typingIndicator: false } }
          : settings;
      if (target) await showPresence(ctx, target, presence, 'on');
      // 5-6. The decision; the model, if asked, within its budget and the run's signal.
      const signal = modelSignal(ctx);
      const leads = await assessedLeads(ctx.db, runtime);
      cause = 'unreachable';
      decision = await decideTurn(
        ctx.tenantId,
        context,
        claim.aiMode,
        signal,
        route,
        { db: ctx.db, features },
        {
          leads,
          lastAttempt: ctx.lastAttempt,
          asked,
          onEmergency: () => {
            emergency = true;
          },
          meetings,
        },
      );
      cause = decision.cannotAnswer;
      if (target && decision.outcome !== 'replied') {
        await showPresence(ctx, target, presence, 'off');
      }
    }
  } catch (error) {
    if (emergency) await emergencyNow(ctx, records, claim, features);
    await cancelledNow(ctx, records, conversationId, meetings.cancelled);
    return giveUp(ctx, records, claim, cause, features, error);
  }

  // 7. The commit; who hears of it, and what a writer the model could not answer hears, is read
  // first, with no transaction open.
  let turnId = newId();
  let notice: HandoffNotice | null = null;
  const { cancelled } = meetings;
  /** What the text tells the customer: the live bookings, and, when it is the model's, the cancelled. */
  const names = {
    live: new Set(decision.namedMeetings),
    off: decision.namedMeetings === undefined ? new Set<string>() : cancelled,
  };
  /** The live bookings the customer hears of by the text, or staff by the notice. */
  const heard = new Set(names.live);
  /** A meeting stands that cannot be taken back yet, because the bookings are being moved. */
  let moving: RecordTypeMovingError | null = null;
  const settle = async (
    rest: { heard?: ReadonlySet<string>; made?: ReadonlySet<string> } = {},
  ): Promise<void> => {
    try {
      await settleMeetings(ctx, records, conversationId, features, {
        ...rest,
        lease: claim.lease,
        // The model's own text says what it cancelled: while that text is on its way, nobody is told.
        // Its turn row is not written yet, so what is stored still reads as a cancel without a word.
        ...(decision.namedMeetings === undefined || rest.made
          ? { cancelled }
          : { said: cancelled }),
      });
    } catch (error) {
      // The customer does not wait for it: the turn goes on, and the run comes back for the meeting.
      if (!(error instanceof RecordTypeMovingError)) throw error;
      moving = error;
    }
  };
  try {
    if (cause !== null) {
      notice = await unansweredNotice(ctx, records, conversationId, cause, features);
      if (notice?.bookingId && notice.userIds.length > 0) heard.add(notice.bookingId);
      await settle({ heard });
      const said = await withNotice(ctx.db, conversationId, decision);
      try {
        await commitTurn(ctx, records, claim, said, notice, turnId);
      } catch (error) {
        if (!(error instanceof NoticeNotDue)) throw error;
        // Another run wrote the notice meanwhile, or the AI was turned off: nothing is said.
        turnId = newId();
        await commitTurn(ctx, records, claim, withoutWord(decision), notice, turnId);
      }
    } else {
      if (decision.handOver) {
        // After the decision, so after the cancel of a booking the turn made.
        const meeting = await meetingOf(ctx, records, conversationId, features);
        const told = meeting?.forCustomer && decision.text !== null && claim.aiMode === 'auto';
        if (meeting && told) {
          decision = { ...decision, text: `${decision.text}\n\n${meetingForCustomer(meeting)}` };
        }
        notice = await noticeOf(ctx, records, conversationId, told ? null : meeting);
        if (meeting && (told || (notice && notice.userIds.length > 0))) {
          for (const { bookingId } of [meeting, ...(meeting.others ?? [])]) {
            heard.add(bookingId);
            if (told) names.live.add(bookingId);
          }
        }
      }
      await settle({ heard });
      await commitTurn(ctx, records, claim, decision, notice, turnId, names);
    }
    // A notice may have been held back, or gone to nobody.
    if (notice?.bookingId) await settle();
    if (moving !== null) return againAfterMove(moving);
  } catch (error) {
    if (error instanceof TurnLost && error.reason === 'overtaken') {
      // The other turn, or the sweep, sees to what this one booked; what it cancelled it alone knows.
      if (emergency) await emergencyNow(ctx, records, claim, features);
      await cancelledNow(ctx, records, conversationId, cancelled);
      await releaseLease(ctx, claim);
      // The sweep answers nobody: the run comes back, and ends at its gates when a turn answered.
      return (await leftOver(ctx, conversationId, features)) ?? { again: { afterSeconds: 1 } };
    }
    if (error instanceof TurnLost) {
      // Lost the race (a member paused it, the customer opted out, another turn answered):
      // nothing of the turn is written, so what it booked is taken back; the lease is given back for
      // the next message.
      let left: unknown;
      try {
        await settle({ made: meetings.made });
      } catch (failure) {
        left = failure;
      }
      await releaseLease(ctx, claim);
      if (error.reason === 'paused') await mirrorAiState(records, conversationId, 'paused');
      if (error.reason === 'opted_out') {
        if (emergency) await emergencyNow(ctx, records, claim, features);
        else if (cause !== null) {
          // Read anew: the booking of the first notice may be the one that was just taken back.
          notice = await unansweredNotice(ctx, records, conversationId, cause, features);
          await tellUnanswered(ctx, conversationId, cause, notice);
        }
      }
      // A meeting nobody could be told of: the run is repeated for it.
      if (left !== undefined) throw left;
      return moving === null ? undefined : againAfterMove(moving);
    }
    await undoQueued(ctx, conversationId, turnId);
    if (emergency) await emergencyNow(ctx, records, claim, features);
    await cancelledNow(ctx, records, conversationId, cancelled);
    return giveUp(ctx, records, claim, cause, features, error, turnId);
  }
}

/**
 * What a run answers that ends with `error`: later again (`REPLY_MOVING_WAIT_SECONDS`) when a record
 * was refused because its type is being moved, be it the reply's own or one a tool of the turn
 * writes (a booking); every other error is thrown on.
 */
function againAfterMove(error: unknown): JobResult {
  if (!(error instanceof RecordTypeMovingError)) throw error;
  return { again: { afterSeconds: Math.max(error.retryAfterSeconds, REPLY_MOVING_WAIT_SECONDS) } };
}

/**
 * Sees to the meetings of the lead that nobody was told the truth of (`openMeetings`): what a turn of
 * this conversation booked is taken back, and staff are told of it when that does not work; of what the
 * AI cancelled they are told. `heard`: the bookings this run's text or notice tells of. `made`: what
 * this run booked, when its turn was lost: a turn that was faster did not know of it unless its row or
 * a notice says so. `cancelled`: what this run cancelled. `said`: what this run cancelled and its own
 * text, which is written next, tells the customer of. `lease`: the run's own; while another run holds
 * the conversation, what became of the lead's meetings is that one's to see to, and only what this run
 * cancelled is told. Throws when a meeting stands that could neither be taken back nor told, and
 * `RecordTypeMovingError`, last, when one cannot be taken back because the bookings are being moved: that
 * one is not told, because the next run (`leftOver`), or the sweep, takes it back.
 */
async function settleMeetings(
  ctx: JobContext,
  records: InboxRecords,
  conversationId: string,
  features: readonly string[],
  run: {
    heard?: ReadonlySet<string>;
    made?: ReadonlySet<string>;
    cancelled?: ReadonlySet<string>;
    said?: ReadonlySet<string>;
    lease?: string;
  } = {},
): Promise<void> {
  const { db } = ctx;
  const open = await openMeetings(db, conversationId);
  const theirs = open.lease !== null && open.lease !== run.lease;
  const lost = [...(run.made ?? [])].filter((id) => !open.known.has(id));
  let moving: RecordTypeMovingError | null = null;
  for (const bookingId of theirs ? [] : new Set([...open.untold, ...lost])) {
    if (run.heard?.has(bookingId)) continue;
    let failure: unknown = new Error('inbox.reply: the schedule is not available');
    try {
      const turn = { db, features, conversationId, now: replyHooks.now() };
      if ((await takeBack(turn, bookingId)) !== 'unavailable') continue;
    } catch (error) {
      if (error instanceof RecordTypeMovingError) {
        moving = error;
        continue;
      }
      failure = error;
    }
    if (!(await tellNews(ctx, records, conversationId, { bookingId, state: 'stands' }))) {
      throw failure;
    }
  }
  for (const bookingId of new Set([...(theirs ? [] : open.off), ...(run.cancelled ?? [])])) {
    if (run.said?.has(bookingId)) continue;
    await tellNews(ctx, records, conversationId, { bookingId, state: 'cancelled' });
  }
  if (moving !== null) throw moving;
}

/** Whether the bookings are being moved: none can be taken back until that is over. */
async function bookingsMove(db: TenantDb): Promise<boolean> {
  const { bindings } = await readScheduleBinding(db);
  if (bindings === null) return false;
  return db.read(async () => isMoving(bindings.schedule_booking.typeId));
}

/**
 * What an earlier attempt left behind that was cut off, for a run that makes no turn any more, and for
 * the sweep (`../../sweep.ts`), when no run comes. While the lease of a turn is live it may still be
 * under way: the run comes back when that ends. Else it takes the lease, so that no turn starts and
 * names a meeting that is being taken back, and reads anew. `answer`: the caller is no run of the reply
 * job. Of a meeting that is taken back nobody is told, so the customer whose message that turn was for
 * gets a new run; one whose message was answered since, or that a member holds, ends at its gates.
 * While the bookings are being moved nothing is taken back, and nothing written: the run comes back, and
 * the sweep comes by itself, without queueing the customer a new run each time.
 */
export async function leftOver(
  ctx: JobContext,
  conversationId: string,
  features: readonly string[],
  { answer = false } = {},
): Promise<JobResult> {
  const open = await openMeetings(ctx.db, conversationId);
  if (open.untold.length + open.off.length === 0) return;
  if (open.leaseSeconds !== null) return { again: { afterSeconds: open.leaseSeconds } };
  if (open.untold.length > 0 && (await bookingsMove(ctx.db))) {
    return { again: { afterSeconds: REPLY_MOVING_WAIT_SECONDS } };
  }
  const records = await ownRecords(ctx);
  const lease = await holdLease(ctx, conversationId, { answer: answer && open.untold.length > 0 });
  if (lease === null) return { again: { afterSeconds: REPLY_LEASE_SECONDS } };
  try {
    await settleMeetings(ctx, records, conversationId, features, lease);
  } finally {
    await releaseLease(ctx, lease);
  }
}

/**
 * Staff are told that the customer's messages stand unanswered which a run took and died with for good
 * (`deadTurns` of `./claim.ts`), as they are when the model could not answer (a run that told them of
 * this conversation within the hour stands for it). No turn starts from here: what killed that run could
 * kill the next. The lease it left is given back once they were told, so nobody is told twice; when the
 * notice fails it is found again.
 */
export async function leftUnanswered(ctx: JobContext, conversationId: string): Promise<void> {
  if (!(await readGate(ctx.db, conversationId))) return;
  const records = await ownRecords(ctx);
  const lease = await holdLease(ctx, conversationId);
  // A run of the customer's next message has it.
  if (lease === null) return;
  // One may have answered before the lease was taken, or a member taken over: then nothing waits.
  if (!(await readGate(ctx.db, conversationId))) return releaseLease(ctx, lease);
  const notice = await handoffRecipients(ctx.db, records, conversationId, ctx.actor.requestId);
  await tellUnanswered(ctx, conversationId, 'unreachable', notice);
  await releaseLease(ctx, lease);
}

/** Staff are told at once of a meeting an attempt cancelled that then failed. */
async function cancelledNow(
  ctx: JobContext,
  records: InboxRecords | null,
  conversationId: string,
  cancelled: ReadonlySet<string>,
): Promise<void> {
  if (!records) return;
  try {
    for (const bookingId of cancelled) {
      await tellNews(ctx, records, conversationId, { bookingId, state: 'cancelled' });
    }
  } catch {
    // The run's own failure is what the caller sees; its next attempt finds the meeting (`leftOver`).
  }
}

/** The inbox's records of the run's tenant, through its system store. */
const ownRecords = (ctx: JobContext): Promise<InboxRecords> =>
  inboxRecords(ctx.tenantId, { requestId: ctx.idempotencyKey });

/**
 * Whether one of the messages is more than a stop or start word (`optOutWordOf`), which waits for no
 * answer. One without a text, or whose record cannot be read, is.
 */
async function moreThanWords(
  records: InboxRecords,
  messageIds: readonly string[],
  settings: InboxAiSettings,
): Promise<boolean> {
  const { typeId, fields } = records.bindings.inbox_message;
  const found = await records.store.getMany(typeId, [...messageIds]);
  return messageIds.some((id) => {
    const row = found.find((r) => r.id === id);
    const body = row?.values[fields.body];
    if (row?.values[fields.kind] !== 'text' || typeof body !== 'string') return true;
    return optOutWordOf(body, settings.optOut) === null;
  });
}

/** Whether staff heard within the hour that the model could not answer this conversation. */
const toldWhyUnanswered = (db: TenantDb, conversationId: string): Promise<boolean> =>
  db.read(
    async (tx) =>
      (await staffTold(tx, conversationId, 'limit')) ||
      (await staffTold(tx, conversationId, 'account')) ||
      (await staffTold(tx, conversationId, 'unreachable')),
  );

/** Staff are told that a message of a writer who opted out stands unanswered. */
async function tellOptedOut(
  ctx: JobContext,
  records: InboxRecords,
  conversationId: string,
): Promise<void> {
  const notice = await unansweredNotice(ctx, records, conversationId, 'opted_out');
  await tellUnanswered(ctx, conversationId, 'opted_out', notice);
}

/**
 * Staff are told of a conversation the AI leaves alone only because a waiting message is marked
 * `automated` (the receiving server calls its sender forged): it stays unanswered and unread, once an
 * hour and conversation, and within the cap of its channels (`handoff.ts`). The AI is not paused, so
 * nobody's forgery silences it for the person: it goes on once a member answered, and in their other
 * conversations. Who hears of it is read anew by a later attempt when it cannot be read now: no
 * handover and no notice to the writer stands for it.
 */
async function toldOfMarked(ctx: JobContext, conversationId: string): Promise<void> {
  if (await ctx.db.read((tx) => staffTold(tx, conversationId, 'marked'))) return;
  const records = await ownRecords(ctx);
  const notice = await handoffRecipients(ctx.db, records, conversationId, ctx.actor.requestId);
  await tellUnanswered(ctx, conversationId, 'marked', notice);
}

/** The time a model call of the run may take: its budget, and the run's own signal. */
const modelSignal = (ctx: JobContext): AbortSignal =>
  AbortSignal.any([
    ctx.signal,
    AbortSignal.timeout(replyHooks.modelBudgetMs ?? REPLY_MODEL_BUDGET_MS),
  ]);

/** Staff are told that a stranger wrote into the conversation (`tellStranger`), before the messages count as handled. */
async function toldOfStranger(
  ctx: JobContext,
  records: InboxRecords,
  { conversationId, seq }: ReplyClaim,
  emergency: boolean,
): Promise<void> {
  const notice = await handoffRecipients(ctx.db, records, conversationId, ctx.actor.requestId);
  await tellStranger(ctx, conversationId, emergency ? seq : null, notice);
}

/**
 * The turn of a claim in which only strangers wrote (`waitingStrangers`; TINB4S08f): nothing is written
 * to the customer, nothing held, handed over or done in their name, and staff are told. The model is
 * asked as after hours: only for an emergency, whatever else it writes or calls is dropped, and it gets
 * no tool of a provider. The messages then count as handled, so the customer's next one is answered as
 * always. A model that fails is asked again by the next attempt, staff being told at the first; the
 * last one, or the AI limit, ends it.
 */
async function leaveToStaff(
  ctx: JobContext,
  gate: ReplyGate,
  claim: ReplyClaim,
  settings: InboxAiSettings,
  features: readonly string[],
  strangers: WaitingStrangers,
): Promise<void> {
  const records = await ownRecords(ctx);
  const context = await readContext(ctx.db, records, {
    conversationId: claim.conversationId,
    channelKind: gate.channelKind as ChannelKind,
    unanswered: strangers.ids.size,
    strangers,
    settings,
  });
  let emergency = false;
  let failure: unknown;
  let decision = plainDecision('silent');
  if (context) {
    try {
      const { tokens, model, promptVersion } = await decideTurn(
        ctx.tenantId,
        {
          ...context,
          situation: { ...describeSituation(context.input), afterHours: 'stay_silent' },
        },
        claim.aiMode,
        modelSignal(ctx),
        routeOf(features),
        { db: ctx.db, features },
        {
          lastAttempt: ctx.lastAttempt,
          onEmergency: () => {
            emergency = true;
          },
        },
      );
      decision = plainDecision('silent', { tokens, model, promptVersion });
    } catch (error) {
      failure = error;
    }
  }
  await toldOfStranger(ctx, records, claim, emergency);
  if (failure !== undefined && !emergency) throw failure;
  // Like any turn whose conversation or lead cannot be read: the messages wait for a later run.
  if (!context) return releaseLease(ctx, claim);
  try {
    await commitTurn(ctx, records, claim, decision);
  } catch (error) {
    if (!(error instanceof TurnLost)) throw error;
    await releaseLease(ctx, claim);
  }
}

/** The tenant's runtime row when it is `active` (read now, not from a cache); else null. */
export async function activeRuntime(tenantId: string): Promise<TenantRuntime | null> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime !== null && runtime.status === 'active' ? runtime : null;
}

/**
 * The qualification settings when the tenant's leads are assessed (TINB4S06): the feature on in the
 * runtime row this run read, and a stored lead binding that still fits. Only then has the turn
 * `update_lead_fields`; else null.
 */
async function assessedLeads(
  db: TenantDb,
  runtime: TenantRuntime,
): Promise<InboxLeadSettings | null> {
  if (!runtime.features.includes('inbox.ai.leads')) return null;
  if ((await readLeadBinding(db)).binding === null) return null;
  return (await readLeadSettings(db)).settings;
}

/**
 * A failed run: the lease back, and on the last attempt the turn `failed` and handed over. `cause`:
 * the model could not answer, so the writer and staff hear of it (`recordFailure`); not when the
 * turn `turnId` that says so is written already (cut off after its change). Throws `error`, which the
 * queue sees.
 *
 * A record refused because its type is being moved is no failure on any attempt: only the lease goes
 * back, and the turn runs again later (`againAfterMove`). The same when it is the notice to the writer
 * of a last attempt that could not be stored: the failure is recorded by the run that can say so.
 */
async function giveUp(
  ctx: JobContext,
  records: InboxRecords | null,
  claim: ReplyClaim,
  cause: CannotAnswerCause | null,
  features: readonly string[],
  error: unknown,
  turnId: string | null = null,
): Promise<JobResult> {
  const { conversationId } = claim;
  let moving = error instanceof RecordTypeMovingError ? error : null;
  if (moving === null) {
    try {
      await recordGivenUp(ctx, records, claim, cause, features, turnId);
    } catch (failure) {
      // The lease runs out by itself, and the sweep finds what the last attempt could not write
      // (`deadTurns`); the queue's failure is what the caller sees.
      if (failure instanceof RecordTypeMovingError) moving = failure;
    }
  }
  if (moving !== null) {
    try {
      await releaseLease(ctx, claim);
    } catch {
      // It runs out by itself, and the run comes back after that.
    }
    return againAfterMove(moving);
  }
  if (!ctx.lastAttempt || !records) throw error;
  try {
    // No later attempt sees to a meeting whose notice was not due, or held back.
    await settleMeetings(ctx, records, conversationId, features, { lease: claim.lease });
  } catch {
    // Neither the schedule nor the notices can be written: the queue's failure is what is left. A
    // booking whose type is being moved is taken back by the sweep (`leftConversations`).
  }
  throw error;
}

/** `giveUp`'s own writes. The last attempt's lease goes last: until staff are told, it says that nobody is. */
async function recordGivenUp(
  ctx: JobContext,
  records: InboxRecords | null,
  claim: ReplyClaim,
  cause: CannotAnswerCause | null,
  features: readonly string[],
  turnId: string | null,
): Promise<void> {
  const { conversationId } = claim;
  if (!ctx.lastAttempt) return releaseLease(ctx, claim);
  if (cause !== null && turnId !== null) {
    const outcome = await turnOutcome(ctx.db, turnId);
    if (outcome !== null && outcome !== 'failed') return releaseLease(ctx, claim);
  }
  let notice: HandoffNotice | null = null;
  if (records) {
    notice =
      cause === null
        ? await noticeOf(
            ctx,
            records,
            conversationId,
            await meetingOf(ctx, records, conversationId, features),
          )
        : await unansweredNotice(ctx, records, conversationId, cause, features);
  }
  await recordFailure(ctx, records, claim, notice, cause);
  await releaseLease(ctx, claim);
}

/**
 * Staff are told now of the emergency the model named, whatever comes of the message: a later attempt
 * may reach no model and know of none, and the cap of its channels could hold its notice back.
 */
async function emergencyNow(
  ctx: JobContext,
  records: InboxRecords | null,
  claim: ReplyClaim,
  features: readonly string[],
): Promise<void> {
  const { conversationId } = claim;
  try {
    const meeting = records && (await meetingOf(ctx, records, conversationId, features));
    await tellEmergency(ctx, claim, await noticeOf(ctx, records, conversationId, meeting));
  } catch {
    // The run's own failure is what the caller sees; an attempt that hands over tells them.
  }
}

/** The lead's live booking, read now; null when there is none or it cannot be read. */
const meetingOf = (
  ctx: JobContext,
  records: InboxRecords,
  conversationId: string,
  features: readonly string[],
): Promise<LiveMeeting | null> =>
  liveMeeting(records, { db: ctx.db, features, conversationId, now: replyHooks.now() });

/**
 * Who hears of a handover of `conversationId` (`inbox.handoff`), and of which live booking; none
 * when it cannot be read.
 */
async function noticeOf(
  ctx: JobContext,
  records: InboxRecords | null,
  conversationId: string,
  meeting: LiveMeeting | null = null,
): Promise<HandoffNotice | null> {
  if (!records) return null;
  try {
    const notice = await handoffRecipients(ctx.db, records, conversationId, ctx.actor.requestId);
    return meeting === null ? notice : { ...notice, bookingId: meeting.bookingId };
  } catch {
    // A handover never waits for its notice: the bound `ai_state` and the hold still show it.
    return null;
  }
}

/**
 * Who hears that a message stands unanswered, and with `features` of which live booking of the lead;
 * null when staff were told within the hour.
 */
async function unansweredNotice(
  ctx: JobContext,
  records: InboxRecords,
  conversationId: string,
  cause: UnansweredCause,
  features: readonly string[] | null = null,
): Promise<HandoffNotice | null> {
  if (await ctx.db.read((tx) => staffTold(tx, conversationId, cause))) return null;
  const meeting = features && (await meetingOf(ctx, records, conversationId, features));
  return noticeOf(ctx, records, conversationId, meeting);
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
