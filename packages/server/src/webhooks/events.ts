// The events a workspace can send to its own addresses (docs/design/part-09.md 2.17, 4.3). An
// event is an outbox topic with a feature, a label, the record it is about and the function that
// makes its payload. A module adds its own with one call of `defineWebhookEvent`; the fan-out
// (../jobs/webhooks-fanout.ts) subscribes to the topic of every event that can be subscribed to.
//
// A payload is made when the call is made, with the record store of the endpoint's role: a record
// the role may not read, or a field hidden from it, never leaves the workspace. `null` means the
// role may not see what happened, and the delivery is skipped. A deleted record cannot be read
// any more, so its event tells the type and the id only, and only when the role reads every
// record of the type, or when this address already received the record (it knows the id).
import type { FeatureKey } from '@erp/config';
import type { Json } from '@erp/db';
import { jobByName, onEvent } from '@erp/jobs';
import { type AccessPolicy, ForbiddenError, NotFoundError, type RecordStore } from '@erp/records';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { webhooksReact } from './reaction.ts';

// The topics subscribed to below are known when the code runs only; the record events are among them.
registerRecordReaction('webhooks', webhooksReact);

/** The job that turns an event into delivery rows. */
export const WEBHOOKS_FANOUT_JOB = 'webhooks.fanout';

/** What a payload function works with: nothing else is read. */
export interface WebhookPayloadContext {
  /** The record store of the endpoint's role. */
  store: RecordStore;
  /** The policy of the endpoint's role. */
  policy: AccessPolicy;
  /** The key of a record type of the published configuration; null for a type it does not have. */
  typeKeyOf(typeId: string): string | null;
  /** Whether this endpoint, at its present URL, already received this record. */
  deliveredBefore(): Promise<boolean>;
  event: { id: string; topic: string; payload: Json };
}

export interface WebhookEventDef {
  /** The exact outbox topic. */
  topic: string;
  /** The event is sent only while the workspace has this feature. */
  feature: FeatureKey;
  /** The key of its name in `locales/en.json` (`webhookText`). */
  labelKey: string;
  /** false: never offered for subscription. Default true. */
  subscribable?: boolean;
  /** The record the event is about, or null; the fan-out filters an endpoint's types with it. */
  subject(payload: Json): { typeId: string; recordId: string } | null;
  /** The `data` of the call; null: the role may not see it, nothing is sent. */
  payload(ctx: WebhookPayloadContext): Promise<Json | null>;
}

const events = new Map<string, WebhookEventDef>();

/**
 * Adds an event. A topic defined twice throws, and so does one that is not exact. When the
 * fan-out is registered already, it takes the new topic at once.
 */
export function defineWebhookEvent(def: WebhookEventDef): void {
  const topic = def?.topic;
  if (typeof topic !== 'string' || topic === '' || topic.includes('*')) {
    throw new Error(`webhook event "${String(topic)}": the topic must be exact`);
  }
  if (events.has(topic)) throw new Error(`webhook event "${topic}" is already defined`);
  events.set(topic, def);
  const job = jobByName(WEBHOOKS_FANOUT_JOB);
  if (job && def.subscribable !== false) onEvent(topic, job);
}

/** Every event, in the order of definition. */
export const webhookEvents = (): readonly WebhookEventDef[] => [...events.values()];

export const webhookEvent = (topic: string): WebhookEventDef | undefined => events.get(topic);

/** Tests only: takes out an event a test defined, so the next file finds the registry as it was. */
export function removeWebhookEventForTests(topic: string): void {
  events.delete(topic);
}

// ---------- the platform's own events ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const membersOf = (payload: Json): Record<string, unknown> =>
  typeof payload === 'object' && payload !== null && !Array.isArray(payload) ? payload : {};

/** The record of a `record.*` event, whose payload names it as `typeId` and `id`. */
function recordOf(payload: Json): { typeId: string; recordId: string } | null {
  const { typeId, id } = membersOf(payload);
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return null;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  return { typeId, recordId: id };
}

/** Created, updated: the record as the role reads it now. */
async function savedRecord(ctx: WebhookPayloadContext): Promise<Json | null> {
  const subject = recordOf(ctx.event.payload);
  if (!subject) return null;
  const { typeId, recordId } = subject;
  try {
    const record = await ctx.store.get(typeId, recordId);
    if (!record) return null;
    return {
      typeId,
      typeKey: ctx.typeKeyOf(typeId),
      id: recordId,
      version: record.version,
      record: record as unknown as Json,
    };
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return null;
    throw error;
  }
}

/** Deleted: which record, when the role read every record of the type or the receiver knows it. */
async function deletedRecord(ctx: WebhookPayloadContext): Promise<Json | null> {
  const subject = recordOf(ctx.event.payload);
  if (!subject) return null;
  const { typeId, recordId } = subject;
  const typeKey = ctx.typeKeyOf(typeId);
  // A type that is no longer in the configuration: the store refuses its records too.
  if (typeKey === null) return null;
  const read = (ctx.policy.types[typeId] ?? ctx.policy.all)?.read;
  if (read?.allow !== true) return null;
  const everyRecord = read.when === undefined && read.via === undefined;
  if (!everyRecord && !(await ctx.deliveredBefore())) return null;
  return { typeId, typeKey, id: recordId };
}

defineWebhookEvent({
  topic: 'record.created',
  feature: 'core',
  labelKey: 'event.record.created',
  subject: recordOf,
  payload: savedRecord,
});
defineWebhookEvent({
  topic: 'record.updated',
  feature: 'core',
  labelKey: 'event.record.updated',
  subject: recordOf,
  payload: savedRecord,
});
defineWebhookEvent({
  topic: 'record.deleted',
  feature: 'core',
  labelKey: 'event.record.deleted',
  subject: recordOf,
  payload: deletedRecord,
});
// Sent by `webhooks.test` only, to the one endpoint it names.
defineWebhookEvent({
  topic: 'webhook.test',
  feature: 'webhooks.core',
  labelKey: 'event.webhook.test',
  subscribable: false,
  subject: () => null,
  payload: async ({ event }) => {
    const { endpointId, name } = membersOf(event.payload);
    if (typeof endpointId !== 'string' || typeof name !== 'string') return null;
    return { endpointId, name };
  },
});
