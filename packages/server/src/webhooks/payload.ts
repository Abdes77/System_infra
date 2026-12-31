// The body of an outgoing webhook (docs/design/part-09.md 2.17, 4.3):
// `{ id: <event id>, type: <topic>, createdAt: <ISO>, data }`. `data` is made by the event's own
// definition (events.ts) when the call is made, with the record store and the policy of the
// endpoint's role, so it holds what that role may see now and nothing else. It is never stored,
// logged or put into an event or an audit row.
import { type Json, outboxRow, type TenantDb } from '@erp/db';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { publishedConfig, type RunPrincipal } from '../workflows/principal.ts';
import { webhookEvent } from './events.ts';
import { webhooksReact } from './reaction.ts';

// It reads the record of a `record.*` event again for the call that is made of it.
registerRecordReaction('webhooks', webhooksReact);

/** What of a delivery's row makes its payload. */
export interface DeliverySubject {
  endpointId: string;
  /** The outbox id of the event: `id` of the body and the header `webhook-id`. */
  eventId: string;
  topic: string;
  typeId: string | null;
  recordId: string | null;
}

/** An event as its definition reads it. */
export interface DeliveredEvent {
  id: string;
  topic: string;
  payload: Json;
}

/** The text that is signed and sent. */
export const webhookBody = (
  event: { id: string; topic: string; createdAt: Date },
  data: Json,
): string =>
  JSON.stringify({
    id: event.id,
    type: event.topic,
    createdAt: event.createdAt.toISOString(),
    data,
  });

/**
 * The event of a delivery. Its outbox row is swept some time after it was handled; a `record.*`
 * event is then made again from the ids in the delivery's row, any other event is gone (null). So
 * is one of a topic this process does not know.
 */
export async function eventOfDelivery(
  db: TenantDb,
  delivery: DeliverySubject,
): Promise<DeliveredEvent | null> {
  const { eventId: id, topic, typeId, recordId } = delivery;
  if (!webhookEvent(topic)) return null;
  const row = await db.read((tx) => outboxRow(tx, id));
  if (row) return { id, topic, payload: row.payload };
  if (!topic.startsWith('record.') || typeId === null || recordId === null) return null;
  return { id, topic, payload: { typeId, id: recordId } };
}

/**
 * Whether the endpoint already received this record at the address it has had since `urlSince`: a
 * delivery about the record whose last `2xx` was claimed at or after that time.
 */
async function receivedBefore(
  db: TenantDb,
  delivery: DeliverySubject,
  urlSince: string,
): Promise<boolean> {
  if (delivery.typeId === null || delivery.recordId === null) return false;
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.webhook_deliveries
        where tenant_id = $1::uuid and endpoint_id = $2::uuid and record_id = $3::uuid
          and type_id = $4::uuid and delivered_at is not null
          and delivered_at >= $5::timestamptz
        limit 1`,
      [tx.tenantId, delivery.endpointId, delivery.recordId, delivery.typeId, urlSince],
    ),
  );
  return rows.length > 0;
}

/**
 * The `data` of the call as `principal` (the endpoint's role) may see it now; null when it may
 * not. `urlSince` is the endpoint's `url_since` the answer holds for: the call may be made only to
 * the address of that time.
 */
export async function webhookData(
  db: TenantDb,
  delivery: DeliverySubject,
  urlSince: string,
  event: DeliveredEvent,
  principal: Pick<RunPrincipal, 'store' | 'policy'>,
): Promise<Json | null> {
  const def = webhookEvent(event.topic);
  if (!def) return null;
  const published = await publishedConfig(db.tenantId);
  return def.payload({
    store: principal.store,
    policy: principal.policy,
    typeKeyOf: (typeId) =>
      published?.effective.objects.find((o) => o.kind === 'record_type' && o.id === typeId)?.key ??
      null,
    deliveredBefore: () => receivedBefore(db, delivery, urlSince),
    event,
  });
}
