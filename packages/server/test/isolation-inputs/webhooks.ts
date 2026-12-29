// Isolation inputs of `webhooks.*` (T09ES04): every procedure that takes the id of an endpoint, a
// delivery, a role or a record type swaps in B's, which A's tenant does not hold: `NOT_FOUND`, or
// `VALIDATION` for a role and a type, and B's endpoints, secrets and deliveries stay as they are.
// The world gives each tenant an active endpoint with a `failed` delivery and a paused one with a
// `held` delivery. The valid calls run in this order: `update` finds version 1, `redeliver` the
// first endpoint still active, `resume` the second one still paused; `remove` comes last. The test
// call goes to the egress fake of `.env.test`.
import { newId } from '@erp/db/id';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const byEndpoint = (
  extra: (t: TenantIds) => Record<string, unknown> = () => ({}),
): ProcedureEntry => ({
  input: (t) => ({ id: t.webhookEndpointId, ...extra(t) }),
  swap: { webhookEndpointId: 'webhookEndpointId' },
});

export const procedures: ProcedureInputs = {
  'webhooks.events': { input: () => undefined, swap: {} },
  'webhooks.list': { input: () => undefined, swap: {} },
  // The valid call adds a third endpoint of the tenant, as its own role, for its own type.
  'webhooks.create': {
    input: (t) => ({
      id: newId(),
      name: `${t.subdomain} added endpoint`,
      url: `https://added.${t.subdomain}.example.test/in`,
      events: ['record.created'],
      typeIds: [t.typeId],
      roleId: t.roleId,
    }),
    swap: { roleId: 'roleId', typeId: 'typeId' },
  },
  'webhooks.update': byEndpoint((t) => ({
    expectedVersion: 1,
    name: `${t.subdomain} renamed endpoint`,
    url: `https://moved.${t.subdomain}.example.test/in`,
  })),
  'webhooks.rotateSecret': byEndpoint(),
  'webhooks.test': byEndpoint(),
  'webhooks.deliveries': {
    input: (t) => ({ endpointId: t.webhookEndpointId, limit: 5 }),
    swap: { webhookEndpointId: 'webhookEndpointId' },
  },
  'webhooks.redeliver': {
    input: (t) => ({ deliveryId: t.webhookDeliveryId }),
    swap: { webhookDeliveryId: 'webhookDeliveryId' },
  },
  'webhooks.resume': {
    input: (t) => ({ id: t.webhookPausedEndpointId }),
    swap: { webhookPausedEndpointId: 'webhookPausedEndpointId' },
  },
  'webhooks.remove': byEndpoint(),
};
