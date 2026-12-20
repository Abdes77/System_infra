// Delivery statuses from a channel's webhook (docs/design/part-36.md D11; autobuild/SPEC.md
// QINB.12). Ported from the owner's repository (`packages/pipeline/src/ingest/signals.ts`,
// `applyStatuses`, see THIRD_PARTY.md): the route has found the tenant and the channel and proven
// the signature before it calls here, so there is no lookup per status; each status is applied
// with `applyDeliveryStatus` (`send/deliveries.ts`) in its own `commitChange` in the channel's
// tenant, on the outbound message of that channel whose part or row carries the provider id. A
// status moves only forward (`sent` → `delivered` → `read`; `failed` is final and never overrides
// `delivered` or `read`). A status that changes nothing rolls its change back, so it leaves no
// audit row nor event. The source's other signals (a revoked connection, watermarks, provider
// events) come with TINB2, beside this file.
// TINB3S07 (QINB.47, design D13): `applySignals` applies `human_agent_replied`, a reply from the
// provider's own app (the source's `packages/pipeline/src/ingest/signals.ts` `applySignals`, its
// human-reply part, owner's own code): on the channel the route proved, for that channel's
// identity of the signal (and the thread it names, else the identity's latest open one), the lead
// is held (`pauseLead`, reason `provider`, by nobody) and the conversation marked answered, when
// the tenant's `handoff.providerInboxTakeover` is on. An echo that carries the provider id of one
// of our own sends on that channel (an `unverified` one included) is ignored; the source's text
// match of `unverified` echoes and its message row of the reply are TINB2's.
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { readAiSettings } from './ai/settings.ts';
import type { ChannelSignal, DeliveryStatusUpdate } from './channels/contract.ts';
import { mirrorAiStates, pauseLead } from './handoff/locks.ts';
import { inboxRecords } from './records.ts';
import { applyDeliveryStatus, type StatusOutcome } from './send/deliveries.ts';

/** The event of a status that changed a message or one of its parts. */
export const INBOX_MESSAGE_STATUS = 'inbox.message.status';

/** How many statuses ended in each outcome. */
export type StatusCounts = Record<StatusOutcome, number>;

/** Thrown inside the change when the status changes nothing: rolls back, no audit row. */
class NoChange extends Error {
  constructor(readonly outcome: StatusOutcome) {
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
      outcome = error.outcome;
    }
    counts[outcome] += 1;
  }
  return counts;
}

/** The event of a provider's own reply that held a lead: `{ channelId, conversationId }`. */
export const INBOX_PROVIDER_TAKEOVER = 'inbox.provider.takeover';

/** What `applySignals` did with each signal. */
export interface SignalCounts {
  /** `human_agent_replied` signals that held a lead. */
  paused: number;
  /** Signals left alone: another type, an echo of our own send, no thread, the setting off. */
  ignored: number;
}

/** Thrown inside the change when the signal finds nothing to hold: rolls back, no audit row. */
class NoTakeover extends Error {
  constructor() {
    super('inbox: signal holds nothing');
    this.name = 'NoTakeover';
  }
}

/**
 * Applies the conversation signals of `channelId` (a row of `tenant.inbox_channels` of `db`'s
 * tenant, the one the route proved), one `commitChange` each. Only `human_agent_replied` acts
 * here (TINB2 adds the other types beside it); the identity is looked up on this channel only.
 */
export async function applySignals(
  db: TenantDb,
  channelId: string,
  signals: readonly ChannelSignal[],
  options: { requestId?: string } = {},
): Promise<SignalCounts> {
  const counts: SignalCounts = { paused: 0, ignored: 0 };
  const replies = signals.filter(
    (s): s is Extract<ChannelSignal, { type: 'human_agent_replied' }> =>
      s.type === 'human_agent_replied',
  );
  counts.ignored += signals.length - replies.length;
  if (replies.length === 0) return counts;
  const { settings } = await readAiSettings(db);
  if (!settings.handoff.providerInboxTakeover) {
    counts.ignored += replies.length;
    return counts;
  }
  const actor: Actor = {
    userId: null,
    staffId: null,
    requestId: options.requestId ?? 'inbox.signal',
  };
  const held: string[] = [];
  for (const signal of replies) {
    try {
      const conversationId = await commitChange(db, {
        actor,
        action: 'inbox.provider.takeover',
        object: { kind: 'inbox_channel', id: channelId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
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
            [tx.tenantId, channelId, signal.externalMessageId],
          );
          if (ours) throw new NoTakeover();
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
            [tx.tenantId, channelId, signal.identityExternalId, signal.externalThreadId ?? null],
          );
          if (!thread) throw new NoTakeover();
          const pause = await pauseLead(tx, {
            conversationId: thread.conversation_id,
            reason: 'provider',
            by: null,
          });
          await tx.query(
            `update tenant.inbox_threads
                set handled_through_seq = greatest(handled_through_seq, message_seq),
                    updated_at = now()
              where tenant_id = $1::uuid and conversation_id = $2::uuid`,
            [tx.tenantId, thread.conversation_id],
          );
          held.push(...pause.conversationIds);
          return thread.conversation_id;
        },
        audit: (conversationId) => ({ channelId, conversationId }),
        events: (conversationId) => [
          { topic: INBOX_PROVIDER_TAKEOVER, payload: { channelId, conversationId } },
        ],
      });
      if (conversationId) counts.paused += 1;
    } catch (error) {
      if (!(error instanceof NoTakeover)) throw error;
      counts.ignored += 1;
    }
  }
  if (held.length > 0 && settings.enabled) {
    try {
      const records = await inboxRecords(db.tenantId, { requestId: actor.requestId });
      await mirrorAiStates(records, [...new Set(held)], 'paused');
    } catch {
      // Best effort: the thread rows hold the truth.
    }
  }
  return counts;
}
