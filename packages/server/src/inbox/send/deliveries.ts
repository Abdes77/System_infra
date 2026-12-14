// The parts of an outbound message and their delivery statuses (docs/design/part-36.md D11, 4.1;
// autobuild/SPEC.md QINB.11). Ported from the owner's repository
// (`packages/pipeline/src/send/deliveries.ts`, see THIRD_PARTY.md): `recordParts`,
// `applyDeliveryStatus`, `nextOutboundStatus`, `aggregateStatus`, `applyHeldStatuses`.
//
// The three cases of the source's review, as this schema allows them:
//   1. A status can arrive while the send job is still running (the provider answers the send
//      and fires its webhook at once). A `failed` status of a recorded part is kept on the part
//      (`tenant.inbox_message_parts.state` `failed`, its code) and applied to the message when
//      the job's finish calls `applyHeldStatuses`, so a provider's "failed" never overtakes the
//      run that is still sending. A `delivered` or `read` status cannot be kept (a part's state is
//      `sent` or `failed` only, design 4.1, and there is no table of waiting statuses): it is
//      answered `retry`, so the caller (TINBS10's `signals.ts`) has the provider deliver it again.
//   2. A status for an id the channel does not know yet, while a send of that channel is running,
//      is `retry` for the same reason; for an id nobody knows otherwise it is `ignored`.
//   3. A message split into several provider messages records every part, so each part's
//      `failed` counts. The message is `failed` when a part failed before it was delivered;
//      parts are sent in order, so the message is `delivered` (`read`) when its last part is.
// Both writers take a transaction-level advisory lock on (channel, provider id) before looking,
// so a status and the recording of its part cannot miss each other. Every function runs inside
// the caller's write transaction (`commitChange`); none writes an audit row of its own.
import type { TenantWriteTx } from '@erp/db';
import type { DeliveryStatus } from '../channels/contract.ts';
import { safeCode } from './failures.ts';

/** The states of an outbound row of `tenant.inbox_messages`. */
export type OutboundState =
  | 'draft'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed';

/** Statuses only move forward; "failed" never overrides delivered or read. */
const RANK: Partial<Record<string, number>> = {
  queued: 0,
  sending: 1,
  sent: 2,
  delivered: 3,
  read: 4,
};

/** The state a message moves to on `update`, or null when it does not move. */
export function nextOutboundStatus(current: string, update: DeliveryStatus): OutboundState | null {
  const currentRank = RANK[current];
  if (currentRank === undefined) return null; // failed, draft, skipped or inbound: final
  if (update === 'failed') return currentRank < 3 ? 'failed' : null;
  const nextRank = RANK[update];
  return nextRank !== undefined && nextRank > currentRank ? update : null;
}

/**
 * The status a message has from its parts: the lowest status every part reached, unless a part
 * failed before the message counted as delivered.
 */
export function aggregateStatus(parts: readonly DeliveryStatus[]): DeliveryStatus | null {
  if (parts.length === 0) return null;
  if (parts.includes('failed')) return 'failed';
  let lowest: DeliveryStatus = 'read';
  for (const status of parts) {
    if ((RANK[status] ?? 0) < (RANK[lowest] ?? 0)) lowest = status;
  }
  return lowest;
}

async function lockProviderId(
  tx: TenantWriteTx,
  channelId: string,
  externalId: string,
): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `inbox.delivery:${tx.tenantId}:${channelId}:${externalId}`,
  ]);
}

export interface StatusInput {
  readonly status: DeliveryStatus;
  readonly occurredAt: Date;
  /** The provider's code; its text is never kept. */
  readonly error: { readonly code: string } | null;
}

/** A part the channel accepted: its position, the provider's id and when. */
export interface SentPart {
  readonly part: number;
  readonly externalId: string;
  readonly sentAt: string;
}

/**
 * Records the provider messages a send produced (all of them, also when a later part failed),
 * under the same locks the status path takes. A part recorded already keeps its row.
 */
export async function recordParts(
  tx: TenantWriteTx,
  messageId: string,
  channelId: string,
  parts: readonly SentPart[],
): Promise<void> {
  for (const part of parts) {
    await lockProviderId(tx, channelId, part.externalId);
    await tx.query(
      `insert into tenant.inbox_message_parts
         (tenant_id, message_id, part, external_id, state, sent_at)
       values ($1::uuid, $2::uuid, $3, $4, 'sent', $5::timestamptz)
       on conflict (tenant_id, message_id, part) do nothing`,
      [tx.tenantId, messageId, part.part, part.externalId, part.sentAt],
    );
  }
}

/** The time columns and code a state brings. */
function stamps(state: OutboundState, input: StatusInput): { sql: string; params: unknown[] } {
  switch (state) {
    case 'delivered':
      return { sql: ', delivered_at = $4::timestamptz', params: [input.occurredAt.toISOString()] };
    case 'read':
      return { sql: ', read_at = $4::timestamptz', params: [input.occurredAt.toISOString()] };
    case 'failed':
      return {
        sql: ', failed_at = $4::timestamptz, error_code = $5',
        params: [
          input.occurredAt.toISOString(),
          input.error ? safeCode(input.error.code) : 'provider_failed',
        ],
      };
    default:
      return { sql: '', params: [] };
  }
}

async function setState(
  tx: TenantWriteTx,
  messageId: string,
  state: OutboundState,
  input: StatusInput,
): Promise<void> {
  const extra = stamps(state, input);
  await tx.query(
    `update tenant.inbox_messages set state = $3, updated_at = now()${extra.sql}
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [tx.tenantId, messageId, state, ...extra.params],
  );
}

/**
 * Moves the message to the state of its parts, if that is a step forward: `failed` when a part
 * failed; `delivered` or `read` when `last` is (the status of its last part). True when it moved.
 */
async function refreshMessage(
  tx: TenantWriteTx,
  messageId: string,
  input: StatusInput,
  last: DeliveryStatus | null,
): Promise<boolean> {
  const [message] = await tx.query<{ state: string }>(
    `select state from tenant.inbox_messages
      where tenant_id = $1::uuid and message_id = $2::uuid and direction = 'out'
      for update`,
    [tx.tenantId, messageId],
  );
  if (!message) return false;
  const parts = await tx.query<{ state: DeliveryStatus }>(
    `select state from tenant.inbox_message_parts
      where tenant_id = $1::uuid and message_id = $2::uuid`,
    [tx.tenantId, messageId],
  );
  // Parts are sent in order, so the last part's `delivered` (`read`) stands for every part that
  // did not fail.
  const target = aggregateStatus(
    parts.map((p) => (p.state === 'failed' ? 'failed' : (last ?? p.state))),
  );
  if (target === null) return false;
  const next = nextOutboundStatus(message.state, target);
  if (next === null) return false;
  await setState(tx, messageId, next, input);
  return true;
}

/**
 * `applied`: the message (or its part) moved; `held`: a `failed` kept on the part while the send
 * runs, applied by its finish; `retry`: it cannot be applied or kept now, have it delivered
 * again later; `ignored`: it changes nothing.
 */
export type StatusOutcome = 'applied' | 'held' | 'retry' | 'ignored';

/**
 * Applies one provider status of `channelId` (a row of `tenant.inbox_channels`) inside the
 * caller's write transaction of the channel's tenant.
 */
export async function applyDeliveryStatus(
  tx: TenantWriteTx,
  channelId: string,
  externalId: string,
  input: StatusInput,
): Promise<StatusOutcome> {
  await lockProviderId(tx, channelId, externalId);
  const [part] = await tx.query<{
    message_id: string;
    part: number;
    state: DeliveryStatus;
    message_state: string;
    last_part: number;
  }>(
    `select p.message_id, p.part, p.state, m.state as message_state,
            (select max(q.part) from tenant.inbox_message_parts q
              where q.tenant_id = p.tenant_id and q.message_id = p.message_id)::int as last_part
       from tenant.inbox_message_parts p
       join tenant.inbox_messages m
         on m.tenant_id = p.tenant_id and m.message_id = p.message_id
      where p.tenant_id = $1::uuid and m.channel_id = $2::uuid and p.external_id = $3
        and m.direction = 'out'
      limit 1`,
    [tx.tenantId, channelId, externalId],
  );

  if (part) {
    const running = part.message_state === 'queued' || part.message_state === 'sending';
    if (input.status === 'failed') {
      if (part.state === 'failed') return 'ignored';
      if (nextOutboundStatus(part.message_state, 'failed') === null && !running) return 'ignored';
      await tx.query(
        `update tenant.inbox_message_parts set state = 'failed', error_code = $4
          where tenant_id = $1::uuid and message_id = $2::uuid and part = $3`,
        [
          tx.tenantId,
          part.message_id,
          part.part,
          input.error ? safeCode(input.error.code) : 'provider_failed',
        ],
      );
      if (running) return 'held';
      await refreshMessage(tx, part.message_id, input, null);
      return 'applied';
    }
    if (running) return 'retry';
    if (input.status === 'sent' || part.part !== part.last_part) return 'ignored';
    return (await refreshMessage(tx, part.message_id, input, input.status)) ? 'applied' : 'ignored';
  }

  // Messages without parts: replies a person sent from the provider's own app, and messages
  // recorded with their provider id only.
  const [row] = await tx.query<{ message_id: string; state: string }>(
    `select message_id, state from tenant.inbox_messages
      where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'out'
        and external_id = $3
      for update`,
    [tx.tenantId, channelId, externalId],
  );
  if (!row) {
    // A send of the channel under way may be about to record this id.
    const [sending] = await tx.query(
      `select 1 from tenant.inbox_messages
        where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'out'
          and state = 'sending'
        limit 1`,
      [tx.tenantId, channelId],
    );
    return sending ? 'retry' : 'ignored';
  }
  if (row.state === 'queued' || row.state === 'sending') return 'retry';
  const next = nextOutboundStatus(row.state, input.status);
  if (next === null) return 'ignored';
  await setState(tx, row.message_id, next, input);
  return 'applied';
}

/**
 * Applies what the parts of `messageId` kept while its send ran (a `failed` of a part, case 1):
 * the message becomes `failed` with the part's code unless it counts as delivered. Call in the
 * finish of the send, after the message left `sending`. Resolves to 1 when it moved, else 0.
 */
export async function applyHeldStatuses(
  tx: TenantWriteTx,
  messageId: string,
  occurredAt: Date,
): Promise<number> {
  const [failed] = await tx.query<{ error_code: string | null }>(
    `select error_code from tenant.inbox_message_parts
      where tenant_id = $1::uuid and message_id = $2::uuid and state = 'failed'
      order by part limit 1`,
    [tx.tenantId, messageId],
  );
  if (!failed) return 0;
  const moved = await refreshMessage(
    tx,
    messageId,
    { status: 'failed', occurredAt, error: { code: failed.error_code ?? 'provider_failed' } },
    null,
  );
  return moved ? 1 : 0;
}
