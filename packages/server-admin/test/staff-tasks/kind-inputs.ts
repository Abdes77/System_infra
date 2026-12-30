// One input for each kind of staff task of the product (T12HS07b): the table every kind has a row in.
// `kinds.test.ts` runs its cases over it, and the isolation tests may import it: this file registers no
// test. `input` plants in the tenant what the task needs and answers the task's input, which names
// something of that tenant and of no other; it runs with the tenant's own side at hand (role `client`
// or `admin`, and the addresses of `erp_dispatch`). It is also the input of the procedure of that name.
//
// The kinds of `experiments.*` need the stand-in kinds of test (`useStandInKinds`) in the process.
import { toSchemaView } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { authDb, commitChange, failEvent, getTenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature } from '@erp/db/testing';
import type { RecordTypeDef } from '@erp/records';
import { ACTIVE, setRollupState, storedRollups } from '@erp/records/rollup-maintenance';
import { publishedConfigOf } from '@erp/server';
import { createTenantTest, startTenantTest } from '@erp/server/experiments';
import { definition, inChange, startRollup } from '../../../records/test/rollup/support.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import { jobsQueueOf } from '../../src/procedures/jobs.ts';
import { testInput } from '../experiments/stories/input.ts';

export interface KindInput {
  /** What the tenant's log says of it: `staff_access.<access>`. */
  access: string;
  /** The member that names something in the tenant, for an input that names the tenant beside it. */
  names?: 'testId' | 'rollupId';
  input(tenantId: string): Promise<unknown>;
}

/** The tenant's own side writes; no person is behind it. */
const actor = () => ({ userId: null, staffId: null, requestId: `req-${newId()}` });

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

/** The one record type of a tenant, whose key is `key`, published when it is not yet. */
export async function publishedType(tenantId: string, key = 'x_deal'): Promise<RecordTypeDef> {
  const typeOf = async () => toSchemaView(await publishedConfigOf(tenantId)).types[0];
  const known = await typeOf();
  if (known) return known;
  const names = { name: { en: key }, pluralName: { en: key } };
  const type = {
    id: newId(),
    kind: 'record_type',
    key,
    rev: 1,
    body: { ...names, storage: 'json' },
  };
  await commitVersion(getTenantDb(tenantId), actor(), {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [type] },
  } as Parameters<typeof commitVersion>[2]);
  return (await typeOf()) as RecordTypeDef;
}

/** The tenant's record type, with no stored total switched on: the next definition is a new one. */
async function typeWithoutTotals(tenantId: string): Promise<RecordTypeDef> {
  const type = await publishedType(tenantId);
  await inChange(getTenantDb(tenantId), async (tx) => {
    const active = await storedRollups(tx, { states: ACTIVE });
    const ids = active.map(({ id }) => id);
    if (ids.length > 0) await setRollupState(tx, ids, 'disabled', 'unused');
  });
  return type;
}
/** A stored total of the tenant that is on. */
async function rollup(tenantId: string): Promise<{ tenantId: string; rollupId: string }> {
  const type = await typeWithoutTotals(tenantId);
  return { tenantId, rollupId: await startRollup(getTenantDb(tenantId), definition(type)) };
}

/** A draft of the tenant, whose `rev` is 1. */
async function draft(tenantId: string): Promise<{ tenantId: string; testId: string }> {
  await grantTenantFeature(tenantId, 'experiments.core');
  const input = testInput(standIns().tenant.key);
  return { tenantId, ...(await createTenantTest(getTenantDb(tenantId), actor(), input)) };
}
/** A running test of the tenant, whose `rev` is 2. */
async function running(tenantId: string): Promise<{ tenantId: string; testId: string }> {
  const ref = await draft(tenantId);
  await startTenantTest(getTenantDb(tenantId), actor(), ref.testId, { rev: 1 });
  return ref;
}

const tests = { access: 'tests_read', names: 'testId', input: running } as const;
const testMove = { access: 'tests_write', names: 'testId' } as const;
const totalsMove = { access: 'totals_write', names: 'rollupId' } as const;

export const KIND_INPUTS: Readonly<Record<string, KindInput>> = {
  'jobs.retry': { access: 'job_retry', input: failure },
  'jobs.discard': { access: 'job_discard', input: failure },
  'recordStorage.tenant': { access: 'storage_read', input: async (tenantId) => ({ tenantId }) },
  'totalsRollups.tenant': {
    access: 'totals_read',
    input: async (tenantId) => ({ tenantId: (await rollup(tenantId)).tenantId }),
  },
  'totalsRollups.create': {
    access: 'totals_write',
    input: async (tenantId) => ({
      tenantId,
      typeId: (await typeWithoutTotals(tenantId)).id,
      dateField: 'createdAt',
      dims: ['ownerId'],
      measures: [],
    }),
  },
  'totalsRollups.rebuild': { ...totalsMove, input: rollup },
  'totalsRollups.setEnabled': {
    ...totalsMove,
    input: async (tenantId) => ({ ...(await rollup(tenantId)), enabled: false }),
  },
  'experiments.list': {
    access: 'tests_read',
    input: async (tenantId) => ({ tenantId: (await running(tenantId)).tenantId }),
  },
  'experiments.get': tests,
  'experiments.events': tests,
  'experiments.report': tests,
  'experiments.forecast': { ...tests, input: draft },
  'experiments.create': {
    access: 'tests_write',
    input: async (tenantId) => {
      await grantTenantFeature(tenantId, 'experiments.core');
      return { tenantId, ...testInput(standIns().tenant.key) };
    },
  },
  'experiments.start': {
    ...testMove,
    input: async (tenantId) => ({ ...(await draft(tenantId)), rev: 1 }),
  },
  'experiments.setShares': {
    ...testMove,
    input: async (tenantId) => ({
      ...(await running(tenantId)),
      shares: { a: 8000, b: 2000 },
      rev: 2,
    }),
  },
  'experiments.stop': {
    ...testMove,
    input: async (tenantId) => ({ ...(await running(tenantId)), reason: 'a staff task', rev: 2 }),
  },
};
