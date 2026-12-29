// The job cases of the outgoing webhooks (packages/server/test/isolation/jobs.test.ts).
//
// `webhooks.fanout` takes `record.*` events. A, B and C each have an endpoint that wants the very
// same event of the very same record type; `setup` writes B's and C's before their rows are read,
// so a run that saw another tenant's endpoint, or wrote a delivery for it, would change B or C.
// The events of A name A's record, B's and C's ids: each of them makes one delivery in A, for A's
// endpoint only. Whether the record may be read is decided when the call is made, by the record
// store of A's role, which finds no record of B. `produced` asserts the rows of A and returns the
// names of the endpoints they are for, which hold the mark of the tenant.
//
// `webhooks.deliver` sends. A, B and C each have an endpoint that reaches the same receiver, with
// a secret of its own, and a queued delivery about a record of their own. A's jobs name A's
// delivery, B's and C's deliveries and endpoints, and two more deliveries of A name B's and C's
// endpoint. The receiver gets one call: A's record, signed with A's secret. `produced` asserts
// that and returns what was received, body and headers.
//
// `on.webhook.pause` mails the admins of a paused endpoint's workspace. A, B and C each have an
// endpoint; A's events name A's, B's and C's, one with B's tenant beside A's endpoint. Only A's
// owner is mailed, about A's endpoint; no mail goes to B's or C's admins.
//
// `webhooks.cleanup` deletes and ends old deliveries. B and C hold deliveries made 100 days ago,
// which a run of A must leave; A has one old, one without an endpoint and one stuck.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { newWebhookSecret } from '../../src/webhooks/sign.ts';
import { publishedConfig } from '../../src/workflows/principal.ts';
import { inChange } from '../inbox/support.ts';
import { signedWith, startWebhookReceiver, type WebhookReceiver } from '../webhooks/receiver.ts';
import { addEndpoint, deliveriesOf, queueDelivery, seedDeliveries } from '../webhooks/support.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

/** Endpoint id -> its name, of all three tenants. */
const names = new Map<string, string>();
/** The ids the events of A name. */
let recordIds: string[] = [];
/** The deliveries A had before the job of a case ran: the world's own among them. */
let earlier = new Set<string>();
const noteEarlier = async (db: TenantDb): Promise<void> => {
  earlier = new Set((await deliveriesOf(db)).map((d) => d.id));
};
const newDeliveries = async (db: TenantDb) =>
  (await deliveriesOf(db)).filter((d) => !earlier.has(d.id));

async function endpointOf(tenantId: string, mark: string, typeId: string): Promise<void> {
  const name = `${mark} endpoint`;
  const id = await addEndpoint(getTenantDb(tenantId), {
    name,
    events: ['record.updated'],
    typeIds: [typeId],
  });
  names.set(id, name);
}

interface Sent {
  endpointId: string;
  deliveryId: string;
  eventId: string;
  secret: string;
}
/** Tenant id -> its endpoint and its queued delivery. */
const sent = new Map<string, Sent>();
let receiver: WebhookReceiver | null = null;

/** The role of the world that reads every record of the shared type, the same id in A and B. */
async function readingRole(tenantId: string): Promise<string> {
  const published = await publishedConfig(tenantId);
  const role = published?.effective.objects.find((o) => o.kind === 'role' && o.key === 'x_admin');
  if (!role) throw new Error('the world has no role x_admin');
  return role.id;
}

async function deliveryOf(
  tenantId: string,
  mark: string,
  roleId: string,
  record: { typeId: string; recordId: string },
): Promise<void> {
  const db = getTenantDb(tenantId);
  const secret = newWebhookSecret();
  const endpointId = await addEndpoint(db, {
    name: `${mark} receiver`,
    // Wants nothing the other cases write.
    events: ['webhooktest.nothing'],
    roleId,
    secrets: { current: secret },
  });
  const { id, eventId } = await queueDelivery(db, { endpointId, ...record });
  sent.set(tenantId, { endpointId, deliveryId: id, eventId, secret });
}
const sentOf = (tenantId: string): Sent => {
  const found = sent.get(tenantId);
  if (!found) throw new Error(`no delivery was made for tenant ${tenantId}`);
  return found;
};

const deliverJob = (payload: Record<string, string>) => ({
  topic: 'job.webhooks.deliver',
  payload,
});

/** Tenant id -> its endpoint of the pause case. */
const paused = new Map<string, string>();
/** When the pause case wrote its events. */
let pausedSince = 0;

async function pausedEndpoint(tenantId: string, mark: string): Promise<void> {
  const id = await addEndpoint(getTenantDb(tenantId), {
    name: `${mark} paused`,
    events: ['webhooktest.nothing'],
    status: 'paused',
  });
  paused.set(tenantId, id);
}
const pausedOf = (tenantId: string): string => {
  const found = paused.get(tenantId);
  if (!found) throw new Error(`no endpoint was made for tenant ${tenantId}`);
  return found;
};

const DAY_MS = 86_400_000;
/** A's rows of the cleanup case: what must be deleted, and what must end stuck. */
let cleanable: { gone: string[]; stuck: string } = { gone: [], stuck: '' };

/** A delivery made 100 days ago, of a new endpoint of the tenant. */
async function oldDelivery(tenantId: string, mark: string): Promise<string> {
  const db = getTenantDb(tenantId);
  const endpointId = await addEndpoint(db, {
    name: `${mark} old`,
    events: ['webhooktest.nothing'],
  });
  const createdAt = new Date(Date.now() - 100 * DAY_MS);
  const [id] = await seedDeliveries(db, { endpointId, status: 'delivered', createdAt });
  return id as string;
}

const cleanupJob = (payload: Record<string, string>) => ({
  topic: 'job.webhooks.cleanup',
  payload,
});

export const jobs: JobInputs = {
  'on.webhook.pause': {
    setup: async ({ b, c }) => {
      await pausedEndpoint(b.tenantId, b.subdomain);
      await pausedEndpoint(c.tenantId, c.subdomain);
    },
    prepare: async ({ a }) => pausedEndpoint(a.tenantId, a.subdomain),
    events: ({ a, b, c }: JobCaseIds) => {
      pausedSince = Date.now();
      const endpointId = pausedOf(a.tenantId);
      return [
        { topic: 'webhook.pause', payload: { endpointId, reason: 'failing' } },
        {
          topic: 'webhook.pause',
          payload: { endpointId: pausedOf(b.tenantId), reason: 'failing' },
        },
        {
          topic: 'webhook.pause',
          payload: { endpointId: pausedOf(c.tenantId), reason: 'role_gone' },
        },
        // The tenant named in the payload is never the tenant of the job.
        {
          topic: 'webhook.pause',
          payload: { endpointId, reason: 'role_gone', tenantId: b.tenantId, userId: b.ownerId },
        },
      ];
    },
    produced: async ({ a, b, c }) => {
      const mail = await readFakeInboxSince(a.ownerEmail, pausedSince);
      // Control: the two events that name A's endpoint were mailed to A's owner.
      const own = mail.filter((m) => m.text.includes(`${a.subdomain} paused`));
      if (own.length !== 2 || mail.length !== 2) {
        throw new Error(`on.webhook.pause: A's owner got ${own.length} mails of ${mail.length}`);
      }
      for (const other of [b.ownerEmail, `owner.${c.subdomain}@example.test`]) {
        const got = await readFakeInboxSince(other, pausedSince);
        if (got.length > 0) throw new Error(`on.webhook.pause: ${other} got ${got.length} mails`);
      }
      return mail;
    },
  },
  'webhooks.cleanup': {
    setup: async ({ b, c }) => {
      await oldDelivery(b.tenantId, b.subdomain);
      await oldDelivery(c.tenantId, c.subdomain);
    },
    prepare: async ({ a }) => {
      const db = getTenantDb(a.tenantId);
      const old = await oldDelivery(a.tenantId, a.subdomain);
      const [orphan] = await seedDeliveries(db, { endpointId: newId(), status: 'held' });
      const endpointId = await addEndpoint(db, { events: ['webhooktest.nothing'] });
      const nextAt = new Date(Date.now() - 2 * DAY_MS);
      const [stuck] = await seedDeliveries(db, { endpointId, nextAt });
      cleanable = { gone: [old, orphan as string], stuck: stuck as string };
    },
    events: ({ b, c }) => [
      cleanupJob({}),
      cleanupJob({ tenantId: b.tenantId }),
      cleanupJob({ tenantId: c.tenantId }),
    ],
    produced: async ({ a }) => {
      const rows = await deliveriesOf(getTenantDb(a.tenantId));
      const left = rows.filter((d) => cleanable.gone.includes(d.id));
      const stuck = rows.find((d) => d.id === cleanable.stuck);
      if (left.length > 0 || stuck?.status !== 'expired' || stuck.lastCode !== 'stuck') {
        throw new Error(`webhooks.cleanup: A kept ${left.length} rows, stuck is ${stuck?.status}`);
      }
      return null;
    },
  },
  'webhooks.fanout': {
    setup: async ({ a, b, c }) => {
      await endpointOf(b.tenantId, b.subdomain, a.sharedTypeId);
      await endpointOf(c.tenantId, c.subdomain, a.sharedTypeId);
    },
    prepare: async ({ a, b, c }) => {
      await endpointOf(a.tenantId, a.subdomain, a.sharedTypeId);
      recordIds = [a.recordId, b.recordId, c.ownerId];
      await noteEarlier(getTenantDb(a.tenantId));
    },
    events: ({ a, b, c }) => [
      {
        topic: 'record.updated',
        payload: { typeId: a.sharedTypeId, id: a.recordId, version: a.recordVersion },
      },
      {
        topic: 'record.updated',
        payload: { typeId: a.sharedTypeId, id: b.recordId, version: b.recordVersion },
      },
      { topic: 'record.updated', payload: { typeId: a.sharedTypeId, id: c.ownerId, version: 1 } },
      { topic: 'record.updated', payload: { typeId: c.tenantId, id: c.ownerId, version: 1 } },
    ],
    produced: async ({ a }) => {
      const rows = await newDeliveries(getTenantDb(a.tenantId));
      const got = rows.map((d) => d.recordId).sort();
      if (got.join() !== [...recordIds].sort().join()) {
        throw new Error(`webhooks.fanout: A has ${rows.length} deliveries, not one per event`);
      }
      return rows.map((d) => names.get(d.endpointId) ?? `unknown endpoint ${d.endpointId}`);
    },
  },
  'webhooks.deliver': {
    setup: async ({ a, b, c }) => {
      const roleId = await readingRole(a.tenantId);
      const typeId = a.sharedTypeId;
      await deliveryOf(b.tenantId, b.subdomain, roleId, { typeId, recordId: b.recordId });
      await deliveryOf(c.tenantId, c.subdomain, roleId, { typeId, recordId: c.ownerId });
    },
    prepare: async ({ a, b, c }) => {
      receiver = await startWebhookReceiver();
      const roleId = await readingRole(a.tenantId);
      const typeId = a.sharedTypeId;
      const record = { typeId, recordId: a.recordId };
      await noteEarlier(getTenantDb(a.tenantId));
      await deliveryOf(a.tenantId, a.subdomain, roleId, record);
      const db = getTenantDb(a.tenantId);
      // Deliveries of A that name B's and C's endpoint, or B's record: none may be sent.
      await queueDelivery(db, { endpointId: sentOf(b.tenantId).endpointId, ...record });
      await queueDelivery(db, { endpointId: sentOf(c.tenantId).endpointId, ...record });
      const { endpointId } = sentOf(a.tenantId);
      await queueDelivery(db, { endpointId, typeId, recordId: b.recordId });
    },
    events: ({ a, b, c }) => [
      // The job that sends A's delivery is queued with it; this second one of A finds it done.
      deliverJob({ deliveryId: sentOf(a.tenantId).deliveryId }),
      deliverJob({ resume: sentOf(a.tenantId).endpointId }),
      deliverJob({ deliveryId: sentOf(b.tenantId).deliveryId }),
      deliverJob({ deliveryId: sentOf(c.tenantId).deliveryId }),
      deliverJob({ resume: sentOf(b.tenantId).endpointId }),
      deliverJob({ resume: sentOf(c.tenantId).endpointId }),
      deliverJob({ deliveryId: newId(), tenantId: b.tenantId }),
    ],
    produced: async ({ a }) => {
      const received = [...(receiver?.received ?? [])];
      await receiver?.close();
      receiver = null;
      const { eventId, secret } = sentOf(a.tenantId);
      const [got] = received;
      if (received.length !== 1 || !got) {
        throw new Error(`webhooks.deliver: ${received.length} calls were received, not one`);
      }
      const { id, data } = got.json as { id: string; data: { id: string; record: unknown } };
      if (id !== eventId || data.id !== a.recordId || !signedWith(got, secret)) {
        throw new Error("webhooks.deliver: the call is not A's delivery signed with A's secret");
      }
      if (!JSON.stringify(data.record).includes(a.subdomain)) {
        throw new Error("webhooks.deliver: A's own record is not in the call");
      }
      const db = getTenantDb(a.tenantId);
      const ends = (await newDeliveries(db)).map((d) => d.lastCode ?? d.status).sort();
      if (ends.join() !== 'delivered,endpoint_off,endpoint_off,not_visible') {
        throw new Error(`webhooks.deliver: A's deliveries ended ${ends.join()}`);
      }
      // The case of the fan-out counts A's deliveries.
      await inChange(db, (tx) =>
        tx.query('delete from tenant.webhook_deliveries where tenant_id = $1::uuid', [tx.tenantId]),
      );
      return received.map(({ headers, body }) => ({ headers, body }));
    },
  },
};
