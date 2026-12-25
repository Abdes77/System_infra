// Delivery statuses and channel signals from a channel's webhook (docs/design/part-36.md D11;
// autobuild/SPEC.md QINB.12, QINB.28). Ported from the owner's repository
// (`packages/pipeline/src/ingest/signals.ts`: `applyStatuses`, `applySignals`,
// `recordHumanReply`, `applyWatermark`; and the policy handler of
// `packages/channels/messenger-instagram/src/server/events.ts`; see THIRD_PARTY.md): the route has
// found the tenant and the channel and proven the signature before it calls here, so there is no
// lookup per status or signal. Each status and each signal is applied in its own `commitChange` in
// the channel's tenant; one that changes nothing rolls its change back, so it leaves no audit row
// nor event.
//
// - A status (`applyDeliveryStatus` of `send/deliveries.ts`) moves only forward (`sent` →
//   `delivered` → `read`; `failed` is final and never overrides `delivered` or `read`).
// - `delivery_watermark`: every outbound message of the identity on the channel sent at or before
//   the watermark moves forward the same way (one provider id at a time, in a fixed order).
// - `human_agent_replied`: a person answered from Meta's own inbox. The identity's open thread
//   (the named thread on a channel with threads) gets `last_outbound_at` (never backward) and the
//   change writes the event `inbox.thread.human_replied { conversationId, at }` (ids and the time
//   only, never the text). In the same change, when the tenant's `handoff.providerInboxTakeover` is
//   on, the lead is held (TINB3S07, QINB.47, design D13: `pauseLead`, reason `provider`, by nobody),
//   the conversation is marked answered (unless the customer wrote after the reply: a late delivery
//   answers nothing newer) and the event `inbox.provider.takeover` is written, so the AI stays
//   quiet on every channel that reports such a reply. An echo of one of our own sends changes
//   nothing (its provider id is a message or a part we recorded on the channel; an `unverified`
//   one that arrives before our part's id is stored is matched by the text of what we are sending:
//   `ownSendUnderWay`), nor does a reply delivered again (`last_human_reply_at`).
// - `connection_revoked` (`markConnectionRevoked`, also called by the send job for a Graph
//   failure judged `connection_revoked`): the channel `error` with `connection_revoked`, and the
//   administrators notified once (`inbox.channel.error`), when it moves into that error.
// - Messenger's and Instagram's `policy_enforcement`: a `block` sets that channel `error` with
//   `meta_policy_blocked` (an `active` channel only); an `unblock` clears only that error, never a
//   channel stopped for another reason; an event older than the channel is ignored; a `warning` is
//   counted.
// - Every other `provider_event` (a template status, until TINB2S07 keeps it; a quality update; an
//   account update) is counted, not stored.
// Changed from the source: no message row for a person's reply (its text is never kept here), the
// takeover lock is `handoff/locks.ts`; an echo with our `inbox.send:` marker never gets here (the
// adapter drops it: `messenger/webhook.ts`).
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { GET_MANY_IDS_MAX } from '@erp/records';
import { INBOX_CHANNEL_ERROR } from '../notifications/kinds.ts';
import { MAX_RECIPIENTS, notify } from '../notifications/notify.ts';
import { tenantAdmins } from '../tenant-admins.ts';
import { readAiSettings } from './ai/settings.ts';
import {
  CHANNEL_CAPABILITIES,
  type ChannelKind,
  type ChannelSignal,
  type DeliveryStatusUpdate,
} from './channels/contract.ts';
import { mirrorAiStates, pauseLead } from './handoff/locks.ts';
import { fitText } from './messenger/send.ts';
import { classifyGraphError, graphFailureKind } from './meta/errors.ts';
import { InboxBindingError, type InboxRecords, inboxRecords } from './records.ts';
import { applyDeliveryStatus, type StatusOutcome } from './send/deliveries.ts';
import { splitText } from './send/split.ts';

/** The event of a status that changed a message or one of its parts. */
export const INBOX_MESSAGE_STATUS = 'inbox.message.status';

/** How many statuses ended in each outcome. */
export type StatusCounts = Record<StatusOutcome, number>;

/** Thrown inside the change when the status changes nothing: rolls back, no audit row. */
class NoChange extends Error {
  constructor(readonly outcome: StatusOutcome | SignalOutcome) {
    super('inbox: status changes nothing');
    this.name = 'NoChange';
  }
}

/**
 * Applies `statuses` of `channelId` (a row of `tenant.inbox_channels` of `db`'s tenant), one
 * `commitChange` each. `retry` counts the statuses that can be neither applied nor kept now (a
 * send of the message is under way): the caller has the provider deliver them again.
 */
export async function applyStatuses(
  db: TenantDb,
  channelId: string,
  statuses: readonly DeliveryStatusUpdate[],
  options: { requestId?: string } = {},
): Promise<StatusCounts> {
  const counts: StatusCounts = { applied: 0, held: 0, retry: 0, ignored: 0 };
  const actor: Actor = {
    userId: null,
    staffId: null,
    requestId: options.requestId ?? 'inbox.status',
  };
  for (const update of statuses) {
    let outcome: StatusOutcome;
    try {
      outcome = await commitChange(db, {
        actor,
        action: 'inbox.message.status',
        object: { kind: 'inbox_channel', id: channelId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const result = await applyDeliveryStatus(tx, channelId, update.externalMessageId, {
            status: update.status,
            occurredAt: new Date(update.occurredAt),
            error: update.error ? { code: update.error.code } : null,
          });
          if (result !== 'applied' && result !== 'held') throw new NoChange(result);
          return result;
        },
        audit: (result) => ({ channelId, status: update.status, outcome: result }),
        events: (result) => [
          {
            topic: INBOX_MESSAGE_STATUS,
            payload: { channelId, status: update.status, outcome: result },
          },
        ],
      });
    } catch (error) {
      if (!(error instanceof NoChange)) throw error;
      outcome = error.outcome as StatusOutcome;
    }
    counts[outcome] += 1;
  }
  return counts;
}

// ---- signals (TINB2S06) ----

/** The event of a person's reply from the provider's own inbox: `{ conversationId, at }`. */
export const INBOX_THREAD_HUMAN_REPLIED = 'inbox.thread.human_replied';
/** The event of a provider's own reply that held a lead: `{ channelId, conversationId }`. */
export const INBOX_PROVIDER_TAKEOVER = 'inbox.provider.takeover';
/** The event of a channel a signal moved: `{ channelId, status, code }`. */
export const INBOX_CHANNEL_SIGNAL = 'inbox.channel.signal';
/** The channel's `last_error_code` when the provider took our access away. */
export const CONNECTION_REVOKED_CODE = 'connection_revoked';
/** The channel's `last_error_code` while Meta blocks messaging for its account. */
export const META_POLICY_BLOCKED_CODE = 'meta_policy_blocked';

/**
 * `applied`: the signal changed rows; `ignored`: it names nothing of the channel or changes
 * nothing; `counted`: a provider event the inbox does not act on (counted, not stored).
 */
export type SignalOutcome = 'applied' | 'ignored' | 'counted';
export type SignalCounts = Record<SignalOutcome, number> & {
  /** The applied `human_agent_replied` signals that held a lead (TINB3S07). */
  paused: number;
};

/** The channel a signal arrived for: a row of `tenant.inbox_channels` of the db's tenant. */
export interface SignalChannel {
  readonly id: string;
  readonly kind: ChannelKind;
  /** Its account at the provider; a signal naming another account is ignored. */
  readonly externalId: string;
}

const systemActor = (requestId: string | undefined, fallback: string): Actor => ({
  userId: null,
  staffId: null,
  requestId: requestId ?? fallback,
});

/** Runs one change; a `NoChange` thrown inside rolls it back and answers its outcome. */
async function oneChange(run: () => Promise<SignalOutcome>): Promise<SignalOutcome> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof NoChange)) throw error;
    return error.outcome as SignalOutcome;
  }
}

const emptySignalCounts = (): SignalCounts => ({
  applied: 0,
  ignored: 0,
  counted: 0,
  paused: 0,
});

/**
 * Applies `signals` of `channel` (each in its own `commitChange` of `db`'s tenant). A signal of
 * another account than the channel's is ignored. Account-level WhatsApp events go through
 * `applyAccountSignals`.
 */
export async function applySignals(
  db: TenantDb,
  channel: SignalChannel,
  signals: readonly ChannelSignal[],
  options: { requestId?: string } = {},
): Promise<SignalCounts> {
  const counts = emptySignalCounts();
  // The takeover setting is read only for a body that holds a person's reply.
  const { settings } = signals.some((signal) => signal.type === 'human_agent_replied')
    ? await readAiSettings(db)
    : { settings: null };
  const held = new Set<string>();
  for (const signal of signals) {
    let outcome: SignalOutcome;
    if (signal.channel !== channel.kind || signal.externalAccountId !== channel.externalId) {
      outcome = 'ignored';
    } else {
      switch (signal.type) {
        case 'human_agent_replied': {
          const takeover = settings?.handoff.providerInboxTakeover === true;
          const reply = await recordHumanReply(db, channel, signal, { ...options, takeover });
          outcome = reply.outcome;
          if (reply.held.length > 0) counts.paused += 1;
          for (const conversationId of reply.held) held.add(conversationId);
          break;
        }
        case 'delivery_watermark':
          outcome = await applyWatermark(db, channel, signal, options);
          break;
        case 'connection_revoked':
          outcome = (await markConnectionRevoked(db, channel.id, options)) ? 'applied' : 'ignored';
          break;
        case 'provider_event':
          outcome =
            signal.event === 'policy_enforcement' &&
            (channel.kind === 'messenger' || channel.kind === 'instagram')
              ? await applyPolicyEnforcement(db, channel, signal, options)
              : 'counted';
          break;
      }
    }
    counts[outcome] += 1;
  }
  if (held.size > 0 && settings?.enabled) {
    try {
      const requestId = options.requestId ?? 'inbox.signal';
      const records = await inboxRecords(db.tenantId, { requestId });
      await mirrorAiStates(records, [...held], 'paused');
    } catch {
      // Best effort: the thread rows hold the truth.
    }
  }
  return counts;
}

/**
 * Applies the account-level signals of the WhatsApp Business Account `businessAccountId` in
 * `db`'s tenant (the route found the tenant through the account's `whatsapp_account` route): a
 * `connection_revoked` sets every WhatsApp channel of the tenant whose connection holds that
 * account `error`; every `provider_event` is counted (template statuses are kept by TINB2S07).
 */
export async function applyAccountSignals(
  db: TenantDb,
  businessAccountId: string,
  signals: readonly ChannelSignal[],
  options: { requestId?: string } = {},
): Promise<SignalCounts> {
  const counts = emptySignalCounts();
  for (const signal of signals) {
    if (signal.channel !== 'whatsapp' || signal.externalAccountId !== businessAccountId) {
      counts.ignored += 1;
      continue;
    }
    if (signal.type !== 'connection_revoked') {
      counts[signal.type === 'provider_event' ? 'counted' : 'ignored'] += 1;
      continue;
    }
    const channelIds = await whatsappChannelsOfAccount(db, businessAccountId);
    let moved = false;
    for (const channelId of channelIds) {
      if (await markConnectionRevoked(db, channelId, options)) moved = true;
    }
    counts[moved ? 'applied' : 'ignored'] += 1;
  }
  return counts;
}

/** The WhatsApp channels of `db`'s tenant whose connection holds the business account. */
export async function whatsappChannelsOfAccount(
  db: TenantDb,
  businessAccountId: string,
): Promise<string[]> {
  const found = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select c.id from tenant.inbox_channels c
         join tenant.integration_connections k
           on k.tenant_id = c.tenant_id and k.id = c.connection_id
        where c.tenant_id = $1::uuid and c.kind = 'whatsapp'
          and k.connector = 'whatsapp_cloud'
          and k.settings ->> 'businessAccountId' = $2
        order by c.id`,
      [tx.tenantId, businessAccountId],
    ),
  );
  return found.map((row) => row.id);
}

/** Whether a send failure's code (`meta_<code>` or `meta_<code>_<subcode>`) means a revoked token. */
export function revokesConnection(kind: ChannelKind, code: string): boolean {
  if (kind !== 'whatsapp' && kind !== 'messenger' && kind !== 'instagram') return false;
  const match = /^meta_(\d{1,9})(?:_(\d{1,12}))?$/.exec(code);
  if (match === null) return false;
  const classification = classifyGraphError({
    code: Number(match[1]),
    httpStatus: 400,
    subcode: match[2] === undefined ? null : Number(match[2]),
  });
  return graphFailureKind(classification) === 'connection_revoked';
}

/**
 * Tells the administrators that a channel went into an error (`inbox.channel.error`), in the change
 * that marks it. `notify` takes `MAX_RECIPIENTS` at a time and throws for more, which would undo the
 * mark too, so a workspace with more is told in groups (TINB4S08f). The signals, the reconcile of the
 * routes and the poll of the mailboxes all tell them here.
 */
export async function notifyChannelError(
  tx: TenantWriteTx,
  admins: readonly string[],
  subject: { channelId: string; code: string },
): Promise<void> {
  const userIds = [...new Set(admins)];
  for (let from = 0; from < userIds.length; from += MAX_RECIPIENTS) {
    await notify(tx, {
      kind: INBOX_CHANNEL_ERROR.key,
      userIds: userIds.slice(from, from + MAX_RECIPIENTS),
      subject,
    });
  }
}

/** The channel row a signal changes, locked. */
async function lockChannel(
  tx: TenantWriteTx,
  channelId: string,
): Promise<{ status: string; last_error_code: string | null; created_at: Date } | undefined> {
  const [row] = await tx.query<{
    status: string;
    last_error_code: string | null;
    created_at: Date;
  }>(
    `select status, last_error_code, created_at from tenant.inbox_channels
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, channelId],
  );
  return row;
}

/**
 * Sets the channel `error` with `code` and notifies the administrators (`inbox.channel.error`)
 * when it moves into that error; `from`: the states it may leave. False when nothing changed.
 */
async function setChannelError(
  db: TenantDb,
  channelId: string,
  code: string,
  input: { from: readonly string[]; notBefore?: Date; requestId?: string; fallback: string },
): Promise<boolean> {
  // A channel in that error already needs no change (and no lookup of the administrators).
  const [current] = await db.read((tx) =>
    tx.query<{ status: string; last_error_code: string | null }>(
      `select status, last_error_code from tenant.inbox_channels
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, channelId],
    ),
  );
  if (!current || !input.from.includes(current.status)) return false;
  if (current.status === 'error' && current.last_error_code === code) return false;
  const admins = (await tenantAdmins(db.tenantId)).map((admin) => admin.userId);
  const outcome = await oneChange(() =>
    commitChange(db, {
      actor: systemActor(input.requestId, input.fallback),
      action: 'inbox.channel.signal',
      object: { kind: 'inbox_channel', id: channelId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx): Promise<SignalOutcome> => {
        const row = await lockChannel(tx, channelId);
        if (!row || !input.from.includes(row.status)) throw new NoChange('ignored');
        if (row.status === 'error' && row.last_error_code === code) throw new NoChange('ignored');
        if (input.notBefore !== undefined && row.created_at > input.notBefore) {
          throw new NoChange('ignored');
        }
        await tx.query(
          `update tenant.inbox_channels
              set status = 'error', last_error_code = $3, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, channelId, code],
        );
        await notifyChannelError(tx, admins, { channelId, code });
        return 'applied';
      },
      audit: () => ({ channelId, status: 'error', code }),
      events: () => [
        { topic: INBOX_CHANNEL_SIGNAL, payload: { channelId, status: 'error', code } },
      ],
    }),
  );
  return outcome === 'applied';
}

/**
 * The provider took our access away (a revoked or expired token, the app removed from the
 * account): the channel `error` with `connection_revoked` (from `active` or another error), the
 * administrators notified once. A `paused` or `disabled` channel is an administrator's state and
 * stays. True when the channel moved.
 */
export function markConnectionRevoked(
  db: TenantDb,
  channelId: string,
  options: { requestId?: string } = {},
): Promise<boolean> {
  return setChannelError(db, channelId, CONNECTION_REVOKED_CODE, {
    from: ['active', 'error'],
    requestId: options.requestId,
    fallback: 'inbox.signal',
  });
}

type ProviderEvent = Extract<ChannelSignal, { type: 'provider_event' }>;

/** Messenger's and Instagram's `policy_enforcement` on the channel's own account. */
async function applyPolicyEnforcement(
  db: TenantDb,
  channel: SignalChannel,
  signal: ProviderEvent,
  options: { requestId?: string },
): Promise<SignalOutcome> {
  const action = signal.data.action;
  const at = new Date(signal.occurredAt);
  if (action === 'block') {
    const moved = await setChannelError(db, channel.id, META_POLICY_BLOCKED_CODE, {
      from: ['active'],
      notBefore: at,
      requestId: options.requestId,
      fallback: 'inbox.signal',
    });
    return moved ? 'applied' : 'ignored';
  }
  if (action !== 'unblock') return 'counted';
  return oneChange(() =>
    commitChange(db, {
      actor: systemActor(options.requestId, 'inbox.signal'),
      action: 'inbox.channel.signal',
      object: { kind: 'inbox_channel', id: channel.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx): Promise<SignalOutcome> => {
        const row = await lockChannel(tx, channel.id);
        // Only the error a block set is cleared, and never by an event older than the channel.
        if (
          row?.status !== 'error' ||
          row.last_error_code !== META_POLICY_BLOCKED_CODE ||
          row.created_at > at
        ) {
          throw new NoChange('ignored');
        }
        await tx.query(
          `update tenant.inbox_channels
              set status = 'active', last_error_code = null, updated_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, channel.id],
        );
        return 'applied';
      },
      audit: () => ({ channelId: channel.id, status: 'active', code: null }),
      events: () => [
        {
          topic: INBOX_CHANNEL_SIGNAL,
          payload: { channelId: channel.id, status: 'active', code: null },
        },
      ],
    }),
  );
}

type HumanReply = Extract<ChannelSignal, { type: 'human_agent_replied' }>;

/** What `recordHumanReply` did: its outcome and the conversations it now holds. */
interface HumanReplyResult {
  outcome: SignalOutcome;
  held: string[];
}

/**
 * A person answered from the provider's own inbox: the identity's open thread on the channel (the
 * named one, open or not, on a channel with threads) gets `last_outbound_at`, never moved
 * backward, and the event `inbox.thread.human_replied { conversationId, at }`. With `takeover`
 * the same change holds the lead (`pauseLead`, reason `provider`) and marks the conversation
 * answered, when the customer wrote nothing after it. Nothing for an echo of our own send, an
 * unknown identity or thread, or a reply delivered again.
 */
async function recordHumanReply(
  db: TenantDb,
  channel: SignalChannel,
  signal: HumanReply,
  options: { requestId?: string; takeover: boolean },
): Promise<HumanReplyResult> {
  const at = new Date(signal.occurredAt).toISOString();
  if (
    signal.attribution === 'unverified' &&
    (await ownSendUnderWay(db, channel, signal, options))
  ) {
    return { outcome: 'ignored', held: [] };
  }
  let held: string[] = [];
  const outcome = await oneChange(() =>
    commitChange(db, {
      actor: systemActor(options.requestId, 'inbox.signal'),
      action: options.takeover ? 'inbox.provider.takeover' : 'inbox.thread.human_reply',
      object: { kind: 'inbox_channel', id: channel.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx): Promise<{ conversationId: string }> => {
        // An echo of a message we sent ourselves (its provider id) is no person's reply.
        const [ours] = await tx.query(
          `select 1 from tenant.inbox_messages
            where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'out'
              and external_id = $3
           union all
           select 1 from tenant.inbox_message_parts p
             join tenant.inbox_messages m
               on m.tenant_id = p.tenant_id and m.message_id = p.message_id
            where p.tenant_id = $1::uuid and m.channel_id = $2::uuid and p.external_id = $3
           limit 1`,
          [tx.tenantId, channel.id, signal.externalMessageId],
        );
        if (ours) throw new NoChange('ignored');
        const [thread] = await tx.query<{ conversation_id: string }>(
          `select t.conversation_id
             from tenant.inbox_identities i
             join tenant.inbox_threads t
               on t.tenant_id = i.tenant_id and t.identity_id = i.id and t.channel_id = i.channel_id
            where i.tenant_id = $1::uuid and i.channel_id = $2::uuid and i.external_id = $3
              and (case when $4::text is null then t.state = 'open'
                        else t.external_thread_id = $4::text end)
            order by t.last_message_at desc nulls last, t.conversation_id
            limit 1`,
          [tx.tenantId, channel.id, signal.identityExternalId, signal.externalThreadId ?? null],
        );
        if (!thread) throw new NoChange('ignored');
        const conversationId = thread.conversation_id;
        // The hold first: it locks every thread of the lead in one order (`handoff/locks.ts`), this
        // one included, so the thread is never locked alone before them.
        const pause = options.takeover
          ? await pauseLead(tx, { conversationId, reason: 'provider', by: null })
          : null;
        const [row] = await tx.query<{ seen: boolean }>(
          `select coalesce(last_human_reply_at >= $3::timestamptz, false) as seen
             from tenant.inbox_threads
            where tenant_id = $1::uuid and conversation_id = $2::uuid
            for update`,
          [tx.tenantId, conversationId, at],
        );
        // The same reply delivered again finds its own time (one older than a reply already seen
        // adds nothing to it): nothing to do, the hold rolls back.
        if (!row || row.seen) throw new NoChange('ignored');
        await tx.query(
          `update tenant.inbox_threads
              set last_outbound_at = greatest(coalesce(last_outbound_at, $3::timestamptz),
                                              $3::timestamptz),
                  last_human_reply_at = $3::timestamptz,
                  handled_through_seq = case when $4::boolean
                                              and coalesce(last_inbound_at <= $3::timestamptz, true)
                                             then greatest(handled_through_seq, message_seq)
                                             else handled_through_seq end,
                  updated_at = now()
            where tenant_id = $1::uuid and conversation_id = $2::uuid`,
          [tx.tenantId, conversationId, at, options.takeover],
        );
        held = pause?.conversationIds ?? [];
        return { conversationId };
      },
      audit: (done) => ({ channelId: channel.id, conversationId: done.conversationId }),
      events: (done) => {
        const { conversationId } = done;
        const replied = { topic: INBOX_THREAD_HUMAN_REPLIED, payload: { conversationId, at } };
        if (!options.takeover) return [replied];
        const payload = { channelId: channel.id, conversationId };
        return [replied, { topic: INBOX_PROVIDER_TAKEOVER, payload }];
      },
    }).then((): SignalOutcome => 'applied'),
  );
  return { outcome, held: outcome === 'applied' ? held : [] };
}

/**
 * Whether an `unverified` echo is a part of ours the provider took and whose id is not stored yet:
 * its text is a part of a message of that identity's conversations on the channel that is on its
 * way (`queued` counts too: a send whose answer was lost is queued again). Read before the change,
 * through the inbox's system store; a part stored in between is found by its id there.
 */
async function ownSendUnderWay(
  db: TenantDb,
  channel: SignalChannel,
  signal: HumanReply,
  options: { requestId?: string },
): Promise<boolean> {
  if (signal.text === null) return false;
  const pending = await db.read((tx) =>
    tx.query<{ message_id: string }>(
      `select m.message_id from tenant.inbox_identities i
         join tenant.inbox_threads t
           on t.tenant_id = i.tenant_id and t.identity_id = i.id and t.channel_id = i.channel_id
         join tenant.inbox_messages m
           on m.tenant_id = t.tenant_id and m.conversation_id = t.conversation_id
        where i.tenant_id = $1::uuid and i.channel_id = $2::uuid and i.external_id = $3
          and m.direction = 'out' and m.state in ('queued', 'sending')
        order by m.created_at desc limit ${GET_MANY_IDS_MAX}`,
      [tx.tenantId, channel.id, signal.identityExternalId],
    ),
  );
  if (pending.length === 0) return false;
  let records: InboxRecords;
  try {
    records = await inboxRecords(db.tenantId, { requestId: options.requestId ?? 'inbox.signal' });
  } catch (error) {
    // Without a binding that fits, the send job sends nothing either.
    if (error instanceof InboxBindingError) return false;
    throw error;
  }
  const { store, bindings } = records;
  const rows = await store.getMany(
    bindings.inbox_message.typeId,
    pending.map((row) => row.message_id),
  );
  const oneLine = (text: string) => text.replace(/\s+/gu, ' ').trim();
  const echoed = oneLine(signal.text);
  const { kind } = channel;
  return rows.some((row) => {
    const body = row.values[bindings.inbox_message.fields.body];
    if (typeof body !== 'string') return false;
    // As the send job splits it and the adapter fits it.
    return splitText(body.trim(), CHANNEL_CAPABILITIES[kind].maxTextLength).some(
      (part) =>
        oneLine(kind === 'messenger' || kind === 'instagram' ? fitText(part, kind) : part) ===
        echoed,
    );
  });
}

type Watermark = Extract<ChannelSignal, { type: 'delivery_watermark' }>;

/** The most provider ids one watermark moves. */
export const WATERMARK_BATCH = 200;

/**
 * Every outbound message of the identity on the channel sent at or before the watermark moves to
 * its status (`delivered` or `read`), forward only, through the path of a status for one
 * provider id: each recorded part, and each message stored without parts. One change.
 */
async function applyWatermark(
  db: TenantDb,
  channel: SignalChannel,
  signal: Watermark,
  options: { requestId?: string },
): Promise<SignalOutcome> {
  const behind = signal.status === 'read' ? ['sent', 'delivered'] : ['sent'];
  const watermark = new Date(signal.watermark).toISOString();
  const occurredAt = new Date(signal.occurredAt);
  return oneChange(() =>
    commitChange(db, {
      actor: systemActor(options.requestId, 'inbox.status'),
      action: 'inbox.message.status',
      object: { kind: 'inbox_channel', id: channel.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx): Promise<number> => {
        const found = await tx.query<{ external_id: string }>(
          `with own as (
             select t.conversation_id from tenant.inbox_threads t
               join tenant.inbox_identities i
                 on i.tenant_id = t.tenant_id and i.id = t.identity_id
              where t.tenant_id = $1::uuid and t.channel_id = $2::uuid
                and i.channel_id = $2::uuid and i.external_id = $3
           )
           select p.external_id from tenant.inbox_message_parts p
             join tenant.inbox_messages m
               on m.tenant_id = p.tenant_id and m.message_id = p.message_id
            where p.tenant_id = $1::uuid and m.channel_id = $2::uuid and m.direction = 'out'
              and m.state = any($4::text[]) and p.state = 'sent' and p.external_id is not null
              and p.sent_at <= $5::timestamptz
              and m.conversation_id in (select conversation_id from own)
              -- Only the last part moves its message (applyDeliveryStatus): an earlier part
              -- would take a place of the batch and change nothing.
              and p.part = (select max(q.part) from tenant.inbox_message_parts q
                             where q.tenant_id = p.tenant_id and q.message_id = p.message_id)
           union
           select m.external_id from tenant.inbox_messages m
            where m.tenant_id = $1::uuid and m.channel_id = $2::uuid and m.direction = 'out'
              and m.state = any($4::text[]) and m.external_id is not null
              and m.sent_at <= $5::timestamptz
              and not exists (select 1 from tenant.inbox_message_parts q
                               where q.tenant_id = m.tenant_id and q.message_id = m.message_id)
              and m.conversation_id in (select conversation_id from own)
           order by 1
           limit ${WATERMARK_BATCH}`,
          [tx.tenantId, channel.id, signal.identityExternalId, behind, watermark],
        );
        let changed = 0;
        // One provider id at a time, in a fixed order: each takes an advisory lock.
        for (const row of found) {
          const outcome = await applyDeliveryStatus(tx, channel.id, row.external_id, {
            status: signal.status,
            occurredAt,
            error: null,
          });
          if (outcome === 'applied') changed += 1;
        }
        if (changed === 0) throw new NoChange('ignored');
        return changed;
      },
      audit: (changed) => ({ channelId: channel.id, status: signal.status, changed }),
      events: (changed) => [
        {
          topic: INBOX_MESSAGE_STATUS,
          payload: { channelId: channel.id, status: signal.status, outcome: 'applied', changed },
        },
      ],
    }).then((): SignalOutcome => 'applied'),
  );
}
