// The job `inbox.send` (docs/design/part-36.md D10, D11; autobuild/SPEC.md QINB.11, KPI KINB3):
// one outbound message leaves through its channel, each part exactly once, also when a run is cut
// off between parts, retried by the queue, or queued again by the sweeper (TINBS12) with a new
// event. Ported from the owner's repository (`packages/pipeline/src/send/job.ts`: `claimSend`,
// `hasPendingPredecessor`, `checkGates` (the channel-status and limit gates only), `sendPart`,
// `markSent`, `markSendFailed`, `runSend`, `sendJob`; and the email channel's
// `createEmailSendThrottle`, see THIRD_PARTY.md). The source's messaging window is `window.ts`
// (TINB2S07), checked before each part; its template fallback is not ported (a closed window fails
// the message); its dead letters are the queue's `jobs.failures` and its alerts are notifications.
//
// The order of one run; every step can run again without harm:
//   1. Read the row again (the event names only a message id): only `queued` or `sending` goes on.
//   2. An earlier outbound message of the conversation still on its way (queued in the last 15
//      minutes) keeps this one back: the run returns `again` (order, the source's invariant I4).
//   3. Claim, in a `commitChange(ctx.db, …)`: `queued` → `sending`, or a `sending` whose claim is
//      older than `CLAIM_SECONDS` (its run died). A younger claim belongs to a run under way: this
//      run returns `again` when that claim runs out.
//   4. Prepare (`prepare.ts`): the record again, the recipient, the parts; the suppression list.
//   5. The gates: the channel's status (`disabled` fails, `paused` and `unverified` wait) and, for email written
//      by the AI or the system, the sends per hour and per day of the mailbox.
//   6. The parts in order. A part with a row in `tenant.inbox_message_parts` went out before and
//      is not sent again; before any other the messaging window is checked again (`partWindow`:
//      the thread's `last_inbound_at` read now; a closed window fails the message
//      `inbox_window_closed`, the parts sent before it kept), and it is sent with the key
//      `inbox.send:<message_id>:<part>` (from the stored message id, never `ctx.idempotencyKey`,
//      which a re-queue changes), and its provider id is stored in its own `commitChange` before
//      the next part is sent.
//   7. The conversation's and the lead's `last_message_at`, `last_message_preview` and the lead's
//      `last_channel`, through the inbox's system store (`inboxRecords`).
//   8. The run's one `ctx.commit`: the parts, the row `sent` (its `external_id` the first part's
//      provider id: an email's Message-ID), the thread's `last_outbound_at` and
//      `last_message_at`, the lead's `inbox_lead_state.last_message_at`, the event
//      `inbox.message.sent`; or the row `failed` with its code and the event
//      `inbox.message.failed`.
// A passing failure (the channel says a retry may help) puts the row back to `queued` and throws,
// so the queue runs the job again with the same keys; on the last attempt, and for a lasting
// failure, the row ends `failed` with the code. Any other error leaves the claim to run out, so a
// run that died mid-send is never doubled by a retry that starts at once.
//
// The duplicate window: a channel that takes an idempotency key (the test transport, the chat
// providers of TINB2) drops a part sent again with the same key. SMTP has no idempotency key, so
// an email can be sent twice: when the server accepted it and the run dies before the part's
// provider id is stored (step 6), or when one send outlives its claim (`CLAIM_SECONDS`, six times
// a run's 20 seconds); the copy carries the same Message-ID, which mail programs use to show it
// once. An email is one part, so that window is one message wide.
//
// TINB3S07 (QINB.47, QINB.48, KINB7), the send-time withhold, between steps 5 and 6: a message
// authored `ai` with no part sent yet and no `author_user` (a draft a member approved is the
// member's) is not sent when, in one change that locks the thread row, the lead has a live hold
// whose reason is not `ai` (`leadPaused` of `../handoff/locks.ts`; the AI's own handover keeps its
// last message) or the identity opted out: the row ends `skipped` with the code `takeover` or
// `opted_out` and nothing leaves. A member's hold and this check serialize on the thread row, so
// an AI message is either cleared before the hold committed or withheld. Members' and `system`
// messages are never withheld, but for the text of a turn the model could not answer
// (TINB4S06d, `isUnansweredText`), which is withheld as an AI message is.
//
// TINB4S08i: when a message of the AI that tells of a meeting ends `skipped` or `failed`, the members are
// told what became of the meeting (`tellUnsentMeetings` of `../ai/reply/unsent.ts`), in a change of its own.
//
// The channel's secrets are opened in this job only, just before the parts are sent, and never
// leave it: no code, event, audit row or log holds a secret, an address or a message's text.
// A channel whose row names a connection (WhatsApp, Messenger, Instagram; TINB2S04) opens no
// secret here: its adapter gets a `ConnectorTransport` bound to `callConnector` with that
// connection, the source `inbox` and the tenant's feature keys, and passes each part's key
// `inbox.send:<message_id>:<part>` as the call's idempotency key; the connection's token is opened
// by `callConnector` for the outgoing-call gate only, and each call is one `tenant.connector_calls`
// row.
import {
  type Actor,
  commitChange,
  type OutboxEvent,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { defineJob, type JobContext, type JobDef, type JobResult, jobByName } from '@erp/jobs';
import {
  ConflictError,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type SchemaView,
  type ValuesPatch,
} from '@erp/records';
import { SecretsUnavailableError } from '../../connectors/secret-box.ts';
import { keptWritesFirst, writePastMove } from '../../hosting/past-move.ts';
import { waitsForDatabase } from '../../hosting/waits.ts';
import { isUnansweredText } from '../ai/reply/cannot-answer.ts';
import { tellUnsentMeetings } from '../ai/reply/unsent.ts';
import type { InboxBindings } from '../binding.ts';
import { connectorTransport } from '../channels/connector-transport.ts';
import {
  CHANNEL_CAPABILITIES,
  type ChannelAdapter,
  type ChannelContext,
  type ChannelKind,
  type OutboundMessage,
  type SendResult,
} from '../channels/contract.ts';
import { channelAdapter } from '../channels/registry.ts';
import { openChannelSecrets } from '../channels/secrets.ts';
import type { TestChannelTransport } from '../channels/test/transport.ts';
import { CLOCK_SQL, leadPaused } from '../handoff/locks.ts';
import { leadPeople } from '../lead-scope.ts';
import { UNPROVEN_KEY_CHANNELS } from '../leads-resolve.ts';
import { INBOX_SEND_JOB } from '../outbound.ts';
import { type InboxRecords, inboxRecords } from '../records.ts';
import { markConnectionRevoked, revokesConnection } from '../signals.ts';
import { applyHeldStatuses, recordParts, type SentPart } from './deliveries.ts';
import { type SendFailureInfo, SendRetryError, safeCode } from './failures.ts';
import {
  prepareSend,
  type SendChannel,
  type SendPlan,
  type SendTargetInfo,
  type SentTarget,
} from './prepare.ts';
import { partWindow } from './window.ts';

export { INBOX_SEND_JOB };

/** The event of a message sent: `{ messageId, conversationId, parts }`. */
export const INBOX_MESSAGE_SENT = 'inbox.message.sent';
/** The event of a message that failed for good: `{ messageId, conversationId, code }`. */
export const INBOX_MESSAGE_FAILED = 'inbox.message.failed';
/** The event of an AI message withheld at send: `{ messageId, conversationId, code }`. */
export const INBOX_MESSAGE_WITHHELD = 'inbox.message.withheld';
/** The event of an AI message the withhold let go: `{ messageId, conversationId }`. */
export const INBOX_MESSAGE_CLEARED = 'inbox.message.cleared';

/** How long a claim (`sending`) is left to the run that made it before another run sends. */
export const CLAIM_SECONDS = 120;
/** The wait before a message held back by an earlier one is tried again. */
export const ORDER_WAIT_SECONDS = 2;
/** An earlier message queued longer ago than this no longer holds the later ones back. */
export const STUCK_PREDECESSOR_MINUTES = 15;
/** The wait before a message of a `paused` or `unverified` channel is tried again. */
export const PAUSED_RECHECK_SECONDS = 300;
/** A message waits for a `paused` or `unverified` channel this long after it was queued, then fails. */
export const PAUSED_GIVE_UP_HOURS = 24;
/** The most emails the AI and the system send from one mailbox in an hour (UTC). */
export const EMAIL_MAX_SENDS_PER_HOUR = 60;
/** The most emails the AI and the system send from one mailbox in a day (UTC). */
export const EMAIL_MAX_SENDS_PER_DAY = 400;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The most characters of a conversation's or a lead's `last_message_preview`. */
const PREVIEW_MAX = 200;

/**
 * The named test seams of this job. `testTransport`: the test channel's transport (TINBS09) the
 * job sends through when set. `afterSend`: called when the channel accepted a part, before its
 * provider id is stored (the duplicate window). `afterPart`: called after the part's provider id
 * is stored. A test sets a hook to throw to cut a run off there. `beforeWithhold` and
 * `afterWithhold`: called just before and just after the send-time withhold's change of an AI
 * message (KINB7 cuts its races there). Null outside tests.
 */
export const sendHooks: {
  testTransport: TestChannelTransport | null;
  afterSend: ((part: number, messageId: string) => unknown) | null;
  afterPart: ((part: number, messageId: string) => unknown) | null;
  beforeWithhold: ((messageId: string) => unknown) | null;
  afterWithhold: ((messageId: string) => unknown) | null;
  /** In place of the wait of a run that takes over a claim, for a test of many crashes and no move. */
  takeOver: (() => Promise<void>) | null;
} = {
  testTransport: null,
  afterSend: null,
  afterPart: null,
  beforeWithhold: null,
  afterWithhold: null,
  takeOver: null,
};

export interface SendOptions {
  /** The record types of the tenant; default its published configuration (`inboxRecords`). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/** The code of a sending that was cut off between parts: some went out, the rest did not. */
export const SEND_CUT_OFF = 'inbox_send_cut_off';

/** The run was cut off between parts: nothing more is sent; the claim runs out. */
class RunCutOff extends Error {
  readonly code = SEND_CUT_OFF;
  constructor() {
    super('inbox.send: run cut off');
    this.name = 'RunCutOff';
  }
}

/** A part's provider id could not be stored: no later part is sent; the claim runs out. */
class PartNotStored extends Error {
  readonly code = 'inbox_send_part_not_stored';
  constructor() {
    super('inbox.send: a part was sent and its id not stored');
    this.name = 'PartNotStored';
  }
}

/** Whether a part after `index` has still to be sent (no stored provider id). */
function hasUnsentAfter(index: number, count: number, stored: Map<number, SentPart>): boolean {
  for (let next = index + 1; next < count; next += 1) if (!stored.has(next)) return true;
  return false;
}

/** Thrown inside a change to roll it back when the row is no longer in the expected state. */
class NotClaimed extends Error {
  constructor() {
    super('inbox.send: the message is not claimed by this run');
    this.name = 'NotClaimed';
  }
}

/** The outbound row as the run reads it first. */
interface OutboundRow {
  state: string;
  conversationId: string;
  channelId: string;
}

/** The registered job definition (`registerInboxJobs`). */
export function sendJob(options: SendOptions = {}): JobDef {
  return (
    jobByName(INBOX_SEND_JOB) ??
    defineJob({
      name: INBOX_SEND_JOB,
      queue: 'interactive',
      feature: 'inbox.core',
      handler: (ctx) => runSend(ctx, options),
    })
  );
}

/** The handler of `inbox.send` for the event `job.inbox.send { messageId }`. */
export async function runSend(ctx: JobContext, options: SendOptions = {}): Promise<JobResult> {
  const messageId = messageIdOf(ctx.event?.payload);
  if (!messageId) return;
  // 1. The row, read again.
  const row = await readRow(ctx.db, messageId);
  if (!row || (row.state !== 'queued' && row.state !== 'sending')) return;

  // 2. The conversation's earlier messages first.
  if (await hasPendingPredecessor(ctx.db, messageId, row.conversationId)) {
    return { again: { afterSeconds: ORDER_WAIT_SECONDS } };
  }
  // A stale or missing binding throws here (`inbox_binding_stale`, `inbox_not_bound`): the row
  // stays as it is for a later run.
  const records = await inboxRecords(ctx.tenantId, {
    requestId: ctx.idempotencyKey,
    ...(options.schemaOf ? { schemaOf: options.schemaOf } : {}),
  });

  // 3. The claim.
  const claim = await claimSend(ctx.db, ctx.actor, messageId);
  if (claim.kind === 'busy') return { again: { afterSeconds: claim.afterSeconds } };
  if (claim.kind === 'done') return;
  // The run before this one may keep the id of a part it sent until the workspace has moved
  // (`storePart`): it is stored first, so the part is not sent again.
  if (claim.tookOver) await (sendHooks.takeOver ?? keptWritesFirst)();

  // 4. The plan.
  const plan = await prepareSend(ctx.db, records, messageId, adapterOf);
  if (plan.kind === 'done') return;
  const failed = async (code: string, sent: readonly SentPart[] = []): Promise<void> => {
    await markSendFailed(ctx, messageId, row, code, sent);
    await tellUnsent(ctx, records, messageId);
  };
  if (plan.kind === 'fail') return failed(plan.code);

  // 5. The gates.
  const gate = await checkGates(ctx.db, messageId, plan);
  if (gate.kind === 'fail') return failed(gate.code);
  if (gate.kind === 'hold') {
    // This run's continuation is the message's job: the sweep leaves the row alone until then.
    await releaseClaim(ctx.db, ctx.actor, messageId, null, gate.afterSeconds);
    return { again: { afterSeconds: gate.afterSeconds } };
  }

  // 6. The parts.
  const channel = await channelContextOf(ctx.db, ctx.actor, plan.channel);
  if (channel === null) return failed('secrets_unavailable');
  const stored = await storedParts(ctx.db, messageId);
  // The send-time withhold: an AI message, or the text in its place, before its first part.
  if (
    plan.authorUser === null &&
    stored.size === 0 &&
    (plan.author === 'ai' ||
      (plan.author === 'system' && (await isUnansweredText(ctx.db, messageId))))
  ) {
    await sendHooks.beforeWithhold?.(messageId);
    const withheld = await withhold(ctx.db, ctx.actor, messageId, plan.conversationId);
    await sendHooks.afterWithhold?.(messageId);
    if (withheld) return tellUnsent(ctx, records, messageId);
  }
  const sent: SentPart[] = [];
  let failure: SendFailureInfo | null = null;
  for (let index = 0; index < plan.parts.length; index += 1) {
    const before = stored.get(index);
    if (before) {
      sent.push(before);
      continue;
    }
    checkCut(ctx);
    const message = plan.parts[index] as OutboundMessage;
    // The window again before each part: it may have closed while the earlier parts went out.
    const window = await partWindow(ctx.db, {
      conversationId: plan.conversationId,
      kind: plan.channel.kind,
      capabilities: plan.adapter.capabilities,
      author: plan.author,
      message: message.kind === 'template' ? 'template' : 'text',
    });
    if (!window.ok) {
      failure = { code: window.code, retryable: false, retryAfterSeconds: null };
      break;
    }
    const result = await sendPart(
      plan.adapter,
      channel,
      {
        ...plan.target,
        window: window.window,
        standardWindowOpen: window.standardWindowOpen,
        // The tag only for a member's message (`messagingTypeFor`); never for the AI's.
        sentByHuman: plan.author === 'member',
      },
      message,
      index,
      messageId,
    );
    if (!result.ok) {
      failure = {
        code: safeCode(result.error.code),
        retryable: result.error.retryable,
        retryAfterSeconds: result.error.retryAfterSeconds,
      };
      break;
    }
    const part: SentPart = {
      part: index,
      externalId: result.externalMessageId,
      sentAt: result.sentAt,
    };
    await sendHooks.afterSend?.(index, messageId);
    const kept = await storePart(ctx.db, ctx.actor, messageId, plan.channel.id, part);
    sent.push(part);
    // No next part leaves before this one's id is stored: the run stops and its claim runs out,
    // so at most this one part is in the duplicate window. A last part is recorded by the finish.
    if (!kept && hasUnsentAfter(index, plan.parts.length, stored)) throw new PartNotStored();
    await sendHooks.afterPart?.(index, messageId);
  }
  if (failure) {
    // A revoked token (Graph code 190 and the other auth codes, `inbox/meta/errors.ts`): the
    // channel `error` with `connection_revoked` and the administrators told once (TINB2S06).
    if (revokesConnection(plan.channel.kind, failure.code)) {
      await markConnectionRevoked(ctx.db, plan.channel.id, { requestId: ctx.actor.requestId });
    }
    if (failure.retryable && !ctx.lastAttempt) {
      await releaseClaim(ctx.db, ctx.actor, messageId, failure.code);
      throw new SendRetryError(failure);
    }
    return failed(failure.code, sent);
  }

  // 7. The records.
  const at = new Date().toISOString();
  await touchRecords(ctx, records, plan, at);
  // 8. The finish.
  if (!(await markSent(ctx, messageId, plan, sent, at))) await tellUnsent(ctx, records, messageId);
}

/**
 * Staff are told of the meeting a message that will not arrive told the customer of (`tellUnsentMeetings`).
 * The message has its end already, and a run that is repeated stops at its row: what fails here is the
 * sweep's.
 */
async function tellUnsent(ctx: JobContext, records: InboxRecords, messageId: string) {
  try {
    await tellUnsentMeetings(ctx, async () => records, { messageId });
  } catch {
    // See above.
  }
}

/** The tenant's feature keys that are on now (`callConnector` refuses a connector that is off). */
export async function tenantFeatures(tenantId: string): Promise<readonly string[]> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime?.features ?? [];
}

/**
 * The channel as its adapter takes it, with its secrets opened (the reply job's typing indicator
 * and read receipt use it too, TINB3S06); null when the secrets cannot be opened. A channel with a
 * connection gets a transport through `callConnector`, never a token (TINB2S04).
 */
export async function channelContextOf(
  db: TenantDb,
  actor: Actor,
  channel: SendChannel,
): Promise<ChannelContext | null> {
  const { tenantId } = db;
  let credentials: unknown = {};
  if (channel.connectionId) {
    // A channel with a connection sends through `callConnector`: the adapter gets a transport,
    // never a token, and each part's call carries the part's key and the source `inbox`.
    credentials = connectorTransport(db, actor, {
      connectionId: channel.connectionId,
      features: await tenantFeatures(tenantId),
    });
  } else if (channel.secretBox !== null && channel.secretBox !== undefined) {
    try {
      credentials = openChannelSecrets(tenantId, channel);
    } catch (error) {
      if (!(error instanceof SecretsUnavailableError)) throw error;
      return null;
    }
  }
  return {
    channelId: channel.id,
    tenantId,
    kind: channel.kind,
    externalId: channel.externalId,
    credentials,
    settings: channel.settings,
  };
}

/**
 * The test channel's transport, when a test set one, else the registered adapter. Also the
 * adapter of the reply job's typing indicator and read receipt (TINB3S06).
 */
export function adapterOf(kind: ChannelKind): ChannelAdapter | null {
  const transport = sendHooks.testTransport;
  if (kind === 'test' && transport) {
    return {
      kind: 'test',
      capabilities: CHANNEL_CAPABILITIES.test,
      send: (ch, parts, idempotencyKey) =>
        transport.deliver({
          channelId: ch.channelId,
          conversationId: parts.conversationId,
          recipientExternalId: parts.recipientExternalId,
          message: parts.message,
          idempotencyKey,
          sentByHuman: parts.sentByHuman,
        }),
      sendTyping: (_ch, parts, state) =>
        transport.signal({
          type: state === 'on' ? 'typing_on' : 'typing_off',
          conversationId: parts.conversationId,
          externalMessageId: null,
          at: new Date().toISOString(),
        }),
      markRead: (_ch, parts, externalMessageId) =>
        transport.signal({
          type: 'read',
          conversationId: parts.conversationId,
          externalMessageId,
          at: new Date().toISOString(),
        }),
    };
  }
  try {
    return channelAdapter(kind);
  } catch {
    return null;
  }
}

function messageIdOf(payload: unknown): string | null {
  const id = (payload as { messageId?: unknown } | null | undefined)?.messageId;
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

function checkCut(ctx: JobContext): void {
  if (ctx.signal.aborted) throw new RunCutOff();
}

async function readRow(db: TenantDb, messageId: string): Promise<OutboundRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ state: string; conversation_id: string; channel_id: string }>(
      `select state, conversation_id, channel_id from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid and direction = 'out'`,
      [tx.tenantId, messageId],
    ),
  );
  return row
    ? { state: row.state, conversationId: row.conversation_id, channelId: row.channel_id }
    : null;
}

/**
 * An SQL condition: an earlier outbound message of the conversation of the row `me` is still on its way
 * (`queued` or `sending`), so the job of `me` looks again and again and leaves the row as it is. One
 * queued more than `STUCK_PREDECESSOR_MINUTES` ago no longer counts: the sweeper sees to it, and the
 * messages after it are not kept back for ever.
 */
export const pendingPredecessorSql = (me: string): string => `exists (
  select 1 from tenant.inbox_messages m
   where m.tenant_id = ${me}.tenant_id and m.conversation_id = ${me}.conversation_id
     and m.direction = 'out' and m.state in ('queued', 'sending') and m.message_id <> ${me}.message_id
     and (m.created_at, m.message_id) < (${me}.created_at, ${me}.message_id)
     and m.created_at > now() - make_interval(mins => ${STUCK_PREDECESSOR_MINUTES}))`;

/** Whether the message waits for an earlier one of its conversation (`pendingPredecessorSql`). */
async function hasPendingPredecessor(
  db: TenantDb,
  messageId: string,
  conversationId: string,
): Promise<boolean> {
  const [earlier] = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.inbox_messages me
        where me.tenant_id = $1::uuid and me.message_id = $2::uuid and me.conversation_id = $3::uuid
          and ${pendingPredecessorSql('me')}`,
      [tx.tenantId, messageId, conversationId],
    ),
  );
  return earlier !== undefined;
}

/**
 * The send-time withhold of an AI message (see the top of this file), in one change that locks
 * the thread row: answers the code (`takeover`, `opted_out`) when the row was set `skipped`, or
 * null when it may be sent. Both outcomes commit an audit row with `checkedAt`, the
 * `clock_timestamp()` after the lock (KINB7 orders it against a member's hold).
 */
async function withhold(
  db: TenantDb,
  actor: Actor,
  messageId: string,
  conversationId: string,
): Promise<'takeover' | 'opted_out' | null> {
  const result = await commitChange(db, {
    actor,
    action: 'inbox.message.withhold',
    object: { kind: 'inbox_message', id: messageId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [thread] = await tx.query<{ opted_out: boolean | null }>(
        `select (i.opted_out_at is not null) as opted_out
           from tenant.inbox_threads t
           left join tenant.inbox_identities i
             on i.tenant_id = t.tenant_id and i.id = t.identity_id
          where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid
          for update of t`,
        [tx.tenantId, conversationId],
      );
      // Read after the lock was granted, in a statement of its own.
      const [clock] = await tx.query<{ at: string }>(`select ${CLOCK_SQL} as at`);
      const checkedAt = clock?.at ?? '';
      let code: 'takeover' | 'opted_out' | null = null;
      if (thread && (await leadPaused(tx, conversationId, { exceptAi: true }))) code = 'takeover';
      else if (thread?.opted_out) code = 'opted_out';
      if (code !== null) {
        await tx.query(
          `update tenant.inbox_messages
              set state = 'skipped', error_code = $3, updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid and state = 'sending'`,
          [tx.tenantId, messageId, code],
        );
      }
      return { code, checkedAt };
    },
    audit: (r) => ({ conversationId, outcome: r.code ?? 'send', checkedAt: r.checkedAt }),
    events: (r): OutboxEvent[] => [
      r.code === null
        ? { topic: INBOX_MESSAGE_CLEARED, payload: { messageId, conversationId } }
        : { topic: INBOX_MESSAGE_WITHHELD, payload: { messageId, conversationId, code: r.code } },
    ],
  });
  return result.code;
}

type ClaimResult =
  /** `tookOver`: from a run that never gave its claim back. */
  | { kind: 'claimed'; tookOver: boolean }
  | { kind: 'busy'; afterSeconds: number }
  | { kind: 'done'; reason: string };

/**
 * Claims the message for this run: `queued` → `sending`, or a `sending` whose claim ran out (its
 * run died), with `attempts` + 1 and `updated_at` now (the claim's time). Another run's younger
 * claim answers `busy` with the seconds it has left.
 */
async function claimSend(db: TenantDb, actor: Actor, messageId: string): Promise<ClaimResult> {
  const claimed = await commitChange(db, {
    actor,
    action: 'inbox.message.claim',
    object: { kind: 'inbox_message', id: messageId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query<{ was: string }>(
        `with was as (
           select state from tenant.inbox_messages
            where tenant_id = $1::uuid and message_id = $2::uuid and direction = 'out'
              and (state = 'queued'
                   or (state = 'sending' and updated_at <= now() - make_interval(secs => $3)))
              for update)
         update tenant.inbox_messages m
            set state = 'sending', attempts = attempts + 1, updated_at = now()
           from was
          where m.tenant_id = $1::uuid and m.message_id = $2::uuid
          returning was.state as was`,
        [tx.tenantId, messageId, CLAIM_SECONDS],
      );
      const [row] = rows;
      if (!row) throw new NotClaimed();
      return row.was;
    },
    audit: () => ({}),
    events: () => [{ topic: 'inbox.message.claimed', payload: { messageId } }],
  }).catch((error: unknown) => {
    if (error instanceof NotClaimed) return null;
    throw error;
  });
  if (claimed !== null) return { kind: 'claimed', tookOver: claimed === 'sending' };
  const [current] = await db.read((tx) =>
    tx.query<{ state: string; secs_left: number }>(
      `select state,
              ceil(extract(epoch from (updated_at + make_interval(secs => $3) - now())))::int
                as secs_left
         from tenant.inbox_messages
        where tenant_id = $1::uuid and message_id = $2::uuid`,
      [tx.tenantId, messageId, CLAIM_SECONDS],
    ),
  );
  if (current?.state === 'sending') {
    return { kind: 'busy', afterSeconds: Math.max(1, Number(current.secs_left)) };
  }
  return { kind: 'done', reason: current ? `state_${current.state}` : 'not_found' };
}

/**
 * Gives the claim back (`sending` → `queued`), so the queue's retry or a later run claims it at
 * once; `code` keeps the passing failure's code on the row until the message is sent.
 */
async function releaseClaim(
  db: TenantDb,
  actor: Actor,
  messageId: string,
  code: string | null,
  waitSeconds = 0,
): Promise<void> {
  await commitChange(db, {
    actor,
    action: 'inbox.message.release_claim',
    object: { kind: 'inbox_message', id: messageId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `update tenant.inbox_messages
            set state = 'queued', error_code = coalesce($3, error_code),
                updated_at = now() + make_interval(secs => $4)
          where tenant_id = $1::uuid and message_id = $2::uuid and state = 'sending'`,
        [tx.tenantId, messageId, code, waitSeconds],
      );
    },
    audit: () => ({ code }),
    events: () => [{ topic: 'inbox.message.unclaimed', payload: { messageId } }],
  });
}

type GateVerdict =
  | { kind: 'send' }
  | { kind: 'hold'; afterSeconds: number }
  | { kind: 'fail'; code: 'channel_disabled' | 'channel_paused' | 'channel_unverified' };

/**
 * The gates of a claimed message: the channel's status (`disabled` fails; `paused` holds, and so
 * does `unverified`, a mailbox nobody proved to be the tenant's (TINB2S16): up to
 * `PAUSED_GIVE_UP_HOURS` after the message was queued; `active` and `error` send, since a
 * mailbox in `error` may work again and its send reports its own code) and the email limit.
 */
async function checkGates(
  db: TenantDb,
  messageId: string,
  plan: Extract<SendPlan, { kind: 'send' }>,
): Promise<GateVerdict> {
  const status = plan.channel.status;
  if (status === 'disabled') return { kind: 'fail', code: 'channel_disabled' };
  if (status === 'paused' || status === 'unverified') {
    const queued = plan.queuedAt ? Date.parse(plan.queuedAt) : Date.now();
    if (Date.now() - queued >= PAUSED_GIVE_UP_HOURS * 3600_000) {
      return { kind: 'fail', code: `channel_${status}` };
    }
    return { kind: 'hold', afterSeconds: PAUSED_RECHECK_SECONDS };
  }
  if (plan.channel.kind === 'email') {
    const verdict = await createEmailSendThrottle().acquire(db, {
      channelId: plan.channel.id,
      messageId,
      author: plan.author,
    });
    if (!verdict.ok) return { kind: 'hold', afterSeconds: verdict.retryAfterSeconds };
  }
  return { kind: 'send' };
}

/**
 * Per-mailbox sending limits (`EMAIL_MAX_SENDS_PER_HOUR`, `EMAIL_MAX_SENDS_PER_DAY`, windows of
 * the UTC hour and day). The AI's and the system's emails wait for the next window; a member's
 * reply always goes out, and is counted. The source counts in a table of its own; here the
 * mailbox's outbound rows are the count: the sent ones of the window and every claim under way
 * (`sending`), so two runs that claim at once each count the other and never pass the limit
 * together.
 */
export function createEmailSendThrottle() {
  return {
    channel: 'email' as const,
    async acquire(
      db: TenantDb,
      input: { channelId: string; messageId: string; author: 'member' | 'ai' | 'system' },
    ): Promise<{ ok: true } | { ok: false; retryAfterSeconds: number; reason: string }> {
      if (input.author === 'member') return { ok: true };
      const [count] = await db.read((tx) =>
        tx.query<{ hour: number; day: number; hour_left: number; day_left: number }>(
          `with w as (
             select date_trunc('hour', now() at time zone 'utc') at time zone 'utc' as hour_start,
                    date_trunc('day', now() at time zone 'utc') at time zone 'utc' as day_start)
           select count(*) filter (where coalesce(m.sent_at, m.updated_at) >= w.hour_start)::int
                    as hour,
                  count(m.message_id)::int as day,
                  ceil(extract(epoch from (w.hour_start + interval '1 hour' - now())))::int
                    as hour_left,
                  ceil(extract(epoch from (w.day_start + interval '1 day' - now())))::int
                    as day_left
             from w
             left join tenant.inbox_messages m
               on m.tenant_id = $1::uuid and m.channel_id = $2::uuid and m.direction = 'out'
              and m.message_id <> $3::uuid
              and m.state in ('sending', 'sent', 'delivered', 'read')
              and coalesce(m.sent_at, m.updated_at) >= w.day_start
            group by w.hour_start, w.day_start`,
          [tx.tenantId, input.channelId, input.messageId],
        ),
      );
      const hour = Number(count?.hour ?? 0);
      const day = Number(count?.day ?? 0);
      if (hour >= EMAIL_MAX_SENDS_PER_HOUR) {
        return {
          ok: false,
          retryAfterSeconds: Math.max(1, Number(count?.hour_left ?? 60)),
          reason: 'hourly_limit',
        };
      }
      if (day >= EMAIL_MAX_SENDS_PER_DAY) {
        return {
          ok: false,
          retryAfterSeconds: Math.max(1, Number(count?.day_left ?? 3600)),
          reason: 'daily_limit',
        };
      }
      return { ok: true };
    },
  };
}

/** The parts of the message that went out before (stored provider ids), by position. */
export async function storedParts(db: TenantDb, messageId: string): Promise<Map<number, SentPart>> {
  const rows = await db.read((tx) =>
    tx.query<{ part: number; external_id: string; sent_at: Date | null }>(
      `select part, external_id, sent_at from tenant.inbox_message_parts
        where tenant_id = $1::uuid and message_id = $2::uuid and external_id is not null`,
      [tx.tenantId, messageId],
    ),
  );
  const out = new Map<number, SentPart>();
  for (const row of rows) {
    out.set(row.part, {
      part: row.part,
      externalId: row.external_id,
      sentAt: (row.sent_at ? new Date(row.sent_at) : new Date()).toISOString(),
    });
  }
  return out;
}

/**
 * Sends one part through the channel's adapter with the key `inbox.send:<message_id>:<part>`.
 * What the adapter throws is a passing failure (the contract's rule), kept as a code only; but not
 * that the database lets the tenant in later: the message did not leave then (`callConnector`).
 */
export async function sendPart(
  adapter: ChannelAdapter,
  channel: ChannelContext,
  target: SendTargetInfo,
  part: OutboundMessage,
  index: number,
  messageId: string,
): Promise<SendResult> {
  const idempotencyKey = `${INBOX_SEND_JOB}:${messageId}:${index}`;
  try {
    return await adapter.send(channel, { ...target, message: part }, idempotencyKey);
  } catch (error) {
    if (waitsForDatabase(error)) throw error;
    return {
      ok: false,
      error: {
        code: 'send_failed',
        message: '',
        retryable: true,
        retryAfterSeconds: null,
        windowClosed: false,
      },
    };
  }
}

/**
 * Stores a part's provider id before the next part is sent, and renews the claim. Resolves to
 * false when that failed: the part went out, so it is not failed here; the run sends no later
 * part (`PartNotStored`), and a last part is recorded by the finish with the others. When the database
 * lets the tenant in later, the run ends with that and the id is written by itself as soon as it does;
 * whoever takes over the claim of this run waits for it (`keptWritesFirst`).
 */
async function storePart(
  db: TenantDb,
  actor: Actor,
  messageId: string,
  channelId: string,
  part: SentPart,
): Promise<boolean> {
  const store = (served: TenantDb) =>
    commitChange(served, {
      actor,
      action: 'inbox.message.part',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await recordParts(tx, messageId, channelId, [part]);
        await tx.query(
          `update tenant.inbox_messages set updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid and state = 'sending'`,
          [tx.tenantId, messageId],
        );
      },
      audit: () => ({ part: part.part }),
      events: () => [{ topic: 'inbox.message.part', payload: { messageId, part: part.part } }],
    });
  try {
    await store(db);
    return true;
  } catch (error) {
    if (waitsForDatabase(error)) {
      writePastMove(db.tenantId, 'the id of a message part that went out', store);
      throw error;
    }
    // See above: the caller stops before the next part.
    return false;
  }
}

/**
 * Step 7: the conversation's and the lead's latest message, through the inbox's system store. A
 * value only moves forward in time, so a repeat changes nothing; a record a member deleted is
 * left alone. On the last attempt an error here does not keep the message from counting as sent.
 */
export async function touchRecords(
  ctx: Pick<JobContext, 'db' | 'lastAttempt'>,
  records: { store: RecordStore; bindings: InboxBindings },
  plan: SentTarget,
  at: string,
): Promise<void> {
  const { store, bindings } = records;
  const preview = cut(plan.text.replace(/\s+/gu, ' ').trim(), PREVIEW_MAX);
  try {
    const c = bindings.inbox_conversation.fields;
    await updateLatest(store, bindings.inbox_conversation.typeId, plan.conversationId, (row) => {
      const values: Record<string, unknown> = {};
      if (isLatest(row.values[c.last_message_at], at)) {
        setIfChanged(values, row, c.last_message_at, at);
        setIfChanged(values, row, c.last_message_preview, preview);
      }
      return values;
    });
    // An answer to a website visitor is nothing of a proven person's record (`leadPeople`).
    const typed = UNPROVEN_KEY_CHANNELS.includes(plan.channel.kind);
    if (plan.leadId && !(typed && (await leadPeople(ctx.db, plan.leadId)).proven)) {
      const l = bindings.lead.fields;
      await updateLatest(store, bindings.lead.typeId, plan.leadId, (row) => {
        const values: Record<string, unknown> = {};
        if (isLatest(row.values[l.last_message_at], at)) {
          setIfChanged(values, row, l.last_message_at, at);
          setIfChanged(values, row, l.last_message_preview, preview);
          setIfChanged(values, row, l.last_channel, plan.channel.kind);
        }
        return values;
      });
    }
  } catch (error) {
    if (!ctx.lastAttempt || waitsForDatabase(error)) throw error;
  }
}

/** Reads, patches and writes a record with its version; a conflict is read again. */
async function updateLatest(
  store: RecordStore,
  typeId: string,
  id: string,
  patchOf: (row: RecordRow) => Record<string, unknown>,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const row = await store.get(typeId, id);
    if (!row) return;
    const patch = patchOf(row);
    if (Object.keys(patch).length === 0) return;
    try {
      await store.update(typeId, id, {
        expectedVersion: row.version,
        values: patch as ValuesPatch,
      });
      return;
    } catch (error) {
      if (error instanceof NotFoundError) return;
      if (!(error instanceof ConflictError) || attempt >= 4) throw error;
    }
  }
}

function isLatest(current: unknown, at: string): boolean {
  if (typeof current !== 'string') return true;
  const stored = Date.parse(current);
  return Number.isNaN(stored) || Date.parse(at) >= stored;
}

function setIfChanged(
  values: Record<string, unknown>,
  row: RecordRow,
  field: string,
  value: unknown,
): void {
  if (value === undefined || value === null || value === '') return;
  if (JSON.stringify(row.values[field]) !== JSON.stringify(value)) values[field] = value;
}

/** `text` cut to at most `max` UTF-16 units, never inside a character; trimmed at the end. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = '';
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trimEnd();
}

/**
 * Step 8, sent: in the run's one `ctx.commit`, the parts, the row `sent` with the first part's
 * provider id, the thread's and the lead's times, and what the parts kept while the run sent
 * (`applyHeldStatuses`). A row that is no longer `from` is left as it is: this run's `sending`, or
 * `queued` when no run holds the message (`unsent.ts`: every part went out in a run that died). False
 * when the provider said meanwhile that it did not deliver it.
 */
export async function markSent(
  ctx: Pick<JobContext, 'actor' | 'commit'>,
  messageId: string,
  plan: SentTarget,
  sent: readonly SentPart[],
  at: string,
  from: 'sending' | 'queued' = 'sending',
): Promise<boolean> {
  const first = sent[0];
  if (!first) throw new Error('inbox.send: a sent message has at least one part');
  try {
    return await ctx.commit({
      actor: ctx.actor,
      action: 'inbox.message.sent',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await recordParts(tx, messageId, plan.channel.id, sent);
        const updated = await tx.query(
          `update tenant.inbox_messages
              set state = 'sent', external_id = $3, sent_at = $4::timestamptz, error_code = null,
                  updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid and state = $5
            returning message_id`,
          [tx.tenantId, messageId, first.externalId, first.sentAt, from],
        );
        if (updated.length === 0) throw new NotClaimed();
        await touchThread(tx, plan, at);
        return (await applyHeldStatuses(tx, messageId, new Date(at))) === 0;
      },
      audit: () => ({ conversationId: plan.conversationId, parts: sent.length }),
      events: () => [
        {
          topic: INBOX_MESSAGE_SENT,
          payload: { messageId, conversationId: plan.conversationId, parts: sent.length },
        },
      ],
    });
  } catch (error) {
    if (!(error instanceof NotClaimed)) throw error;
    return true;
  }
}

/** The thread's `last_outbound_at` and `last_message_at`; the lead's `last_message_at`. */
async function touchThread(tx: TenantWriteTx, plan: SentTarget, at: string): Promise<void> {
  await tx.query(
    `update tenant.inbox_threads
        set last_outbound_at = greatest(last_outbound_at, $3::timestamptz),
            last_message_at = greatest(last_message_at, $3::timestamptz),
            updated_at = now()
      where tenant_id = $1::uuid and conversation_id = $2::uuid`,
    [tx.tenantId, plan.conversationId, at],
  );
  if (plan.leadId && plan.leadTypeId) {
    await tx.query(
      `insert into tenant.inbox_lead_state (tenant_id, lead_id, type_id, last_message_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz)
       on conflict (tenant_id, lead_id) do update
         set last_message_at = greatest(tenant.inbox_lead_state.last_message_at,
                                        excluded.last_message_at),
             updated_at = now()`,
      [tx.tenantId, plan.leadId, plan.leadTypeId, at],
    );
  }
}

/**
 * Step 8, failed for good: in the run's one `ctx.commit`, the parts that went out before the
 * failure (their statuses still count) and the row `failed` with `code`, from `queued` or
 * `sending`, and the event `inbox.message.failed` (ids and the code only).
 */
export async function markSendFailed(
  ctx: JobContext,
  messageId: string,
  row: OutboundRow,
  code: string,
  sent: readonly SentPart[],
): Promise<void> {
  const errorCode = safeCode(code);
  try {
    await ctx.commit({
      actor: ctx.actor,
      action: 'inbox.message.fail',
      object: { kind: 'inbox_message', id: messageId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        if (sent.length > 0) await recordParts(tx, messageId, row.channelId, sent);
        const updated = await tx.query(
          `update tenant.inbox_messages
              set state = 'failed', error_code = $3, failed_at = now(), updated_at = now()
            where tenant_id = $1::uuid and message_id = $2::uuid
              and state in ('queued', 'sending')
            returning message_id`,
          [tx.tenantId, messageId, errorCode],
        );
        if (updated.length === 0) throw new NotClaimed();
      },
      audit: () => ({ conversationId: row.conversationId, code: errorCode }),
      events: () => [
        {
          topic: INBOX_MESSAGE_FAILED,
          payload: { messageId, conversationId: row.conversationId, code: errorCode },
        },
      ],
    });
  } catch (error) {
    if (!(error instanceof NotClaimed)) throw error;
  }
}
