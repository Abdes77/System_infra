// The job cases of the outgoing webhooks (packages/server/test/isolation/jobs.test.ts).
//
// `webhooks.fanout` takes `record.*` events. A, B and C each have an endpoint that wants the very
// same event of the very same record type; `setup` writes B's and C's before their rows are read,
// so a run that saw another tenant's endpoint, or wrote a delivery for it, would change B or C.
// The events of A name A's record, B's and C's ids: each of them makes one delivery in A, for A's
// endpoint only. Whether the record may be read is decided when the call is made, by the record
// store of A's role, which finds no record of B. `produced` asserts the rows of A and returns the
// names of the endpoints they are for, which hold the mark of the tenant.
import { getTenantDb } from '@erp/db';
import { addEndpoint, deliveriesOf } from '../webhooks/support.ts';
import type { JobInputs } from './types.ts';

/** Endpoint id -> its name, of all three tenants. */
const names = new Map<string, string>();
/** The ids the events of A name. */
let recordIds: string[] = [];

async function endpointOf(tenantId: string, mark: string, typeId: string): Promise<void> {
  const name = `${mark} endpoint`;
  const id = await addEndpoint(getTenantDb(tenantId), {
    name,
    events: ['record.updated'],
    typeIds: [typeId],
  });
  names.set(id, name);
}

export const jobs: JobInputs = {
  'webhooks.fanout': {
    setup: async ({ a, b, c }) => {
      await endpointOf(b.tenantId, b.subdomain, a.sharedTypeId);
      await endpointOf(c.tenantId, c.subdomain, a.sharedTypeId);
    },
    prepare: async ({ a, b, c }) => {
      await endpointOf(a.tenantId, a.subdomain, a.sharedTypeId);
      recordIds = [a.recordId, b.recordId, c.ownerId];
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
      const rows = await deliveriesOf(getTenantDb(a.tenantId));
      const got = rows.map((d) => d.recordId).sort();
      if (got.join() !== [...recordIds].sort().join()) {
        throw new Error(`webhooks.fanout: A has ${rows.length} deliveries, not one per event`);
      }
      return rows.map((d) => names.get(d.endpointId) ?? `unknown endpoint ${d.endpointId}`);
    },
  },
};
