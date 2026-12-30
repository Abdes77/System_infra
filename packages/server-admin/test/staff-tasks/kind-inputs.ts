// One input for each kind of staff task of the product (T12HS07b): the table every kind has a row in.
// `kinds.test.ts` runs its cases over it, and the isolation tests may import it: this file registers no
// test. `input` plants in the tenant what the task needs and answers the task's input, which names
// something of that tenant and of no other; it runs with the tenant's own side at hand (role `client`
// or `admin`, and the addresses of `erp_dispatch`).
import { authDb, commitChange, failEvent, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { jobsQueueOf } from '../../src/procedures/jobs.ts';

export interface KindInput {
  /** What the tenant's log says of it: `staff_access.<access>`. */
  access: string;
  input(tenantId: string): Promise<unknown>;
}

/** An open failure of an event of the tenant that failed for good. */
async function failure(tenantId: string): Promise<{ id: string }> {
  const [tenant] = await authDb('admin').query<{ database: string }>(
    'select database_id as database from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  const db = getTenantDb(tenantId);
  const outboxId = await commitChange(db, {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'kindtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic: 'kindtest.made', payload: {} }),
    audit: () => ({}),
    events: () => [{ topic: 'kindtest.noise', payload: {} }],
  });
  await failEvent(db, outboxId);
  const id = newId();
  const queue = await jobsQueueOf(tenant?.database ?? 'main');
  await queue.failures.add({
    id,
    queue: 'interactive',
    job: 'kindtest.job',
    tenantId,
    outboxId,
    attempts: 5,
    code: 'internal',
    message: 'it failed',
  });
  return { id };
}

export const KIND_INPUTS: Readonly<Record<string, KindInput>> = {
  'jobs.retry': { access: 'job_retry', input: failure },
  'jobs.discard': { access: 'job_discard', input: failure },
};
