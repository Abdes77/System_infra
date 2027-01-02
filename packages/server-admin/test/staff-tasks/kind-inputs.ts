// One input for each kind of staff task of the product (T12HS07b): the table every kind has a row in.
// `kinds.test.ts` runs its cases over it, and the isolation tests may import it: this file registers no
// test. `input` plants in the tenant what the task needs and answers the task's input, which names
// something of that tenant and of no other; it runs with the tenant's own side at hand (role `client`
// or `admin`, and the addresses of `erp_dispatch`). It is also the input of the procedure of that name.
//
// The kinds of `experiments.*` need the stand-in kinds of test (`useStandInKinds`) in the process,
// `experiments.undo` what puts them into use too (`useStandInApplies`), and those of the links a local ops store (`stubStores`). Those of `payments.refunds.*` leave the tenant closed.
import { toSchemaView } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import {
  authDb,
  commitChange,
  type DbTarget,
  failEvent,
  getTenantDb,
  type TenantWriteTx,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue } from '@erp/db/queue';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type { RecordTypeDef } from '@erp/records';
import { ACTIVE, setRollupState, storedRollups } from '@erp/records/rollup-maintenance';
import { publishedConfigOf } from '@erp/server';
import {
  type ApplyFns,
  createTenantTest,
  registerTenantApply,
  startTenantTest,
} from '@erp/server/experiments';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { definition, inChange, startRollup } from '../../../records/test/rollup/support.ts';
import { tenantApplies } from '../../../server/src/experiments/tenant-applies.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { applyUpgrade } from '../../src/config/upgrade.ts';
import { exportKeyOf } from '../../src/lifecycle/export.ts';
import { EXPORT_RULE } from '../../src/lifecycle/export-columns.ts';
import { opsStore, retainedKey } from '../../src/lifecycle/ops-store.ts';
import { book, fund } from '../advertising/support.ts';
import { testInput } from '../experiments/stories/input.ts';

export interface KindInput {
  /** What the tenant's log says of it: `staff_access.<access>`. */
  access: string;
  /** The member that names something in the tenant, for an input that names the tenant beside it. */
  names?: 'testId' | 'applyId' | 'rollupId' | 'refundId';
  /** The table of the platform whose row, named by the input, says which tenant it is about. */
  row?: 'tenant_operations' | 'retained_archives';
  /**
   * The procedure answers for each tenant it names and asks for a task also where the runner will refuse it. What
   * its answer says of the one tenant of `input`: the code of a refusal, null when it was done.
   */
  each?(answer: Record<string, unknown>): string | null;
  input(tenantId: string): Promise<unknown>;
}

/** The tenant's own side writes; no person is behind it. */
const actor = () => ({ userId: null, staffId: null, requestId: `req-${newId()}` });

/** The id of the tenant's database. */
async function databaseOf(tenantId: string): Promise<string> {
  const [tenant] = await authDb('admin').query<{ database: string }>(
    'select database_id as database from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  return tenant?.database ?? 'main';
}

/** An open failure of an event of the tenant that failed for good. */
async function failure(tenantId: string): Promise<{ id: string }> {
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
  // As the worker that gave up: the staff side reads a failure and never writes one.
  const queue = await openQueue({ databaseId: await databaseOf(tenantId) });
  try {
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
  } finally {
    await queue.close();
  }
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

/** What an apply of the stand-in kind does: nothing is in use anywhere, so an undo is always done. */
const IN_USE: ApplyFns<TenantWriteTx> = {
  apply: async () => ({ before: null, after: null }),
  undo: async () => 'done',
};
/** Lets the stand-in kind of a tenant be put into use; answers the undo. */
export function useStandInApplies(): () => void {
  const { key } = standIns().tenant;
  registerTenantApply(key, IN_USE);
  return () => void tenantApplies.removeForTests(key);
}
/** What staff put into use for the tenant, without a test. */
async function applied(tenantId: string): Promise<{ tenantId: string; applyId: string }> {
  const applyId = newId();
  const row = {
    ...{ tenant_id: tenantId, id: applyId, kind: standIns().tenant.key, subject: `s ${applyId}` },
    ...{ version: 'ref', before: {}, after: {}, by: 'staff', staff_id: newId(), reason: 'planted' },
  };
  await plant(tenantId, [{ table: 'experiment_applies', row }]);
  return { tenantId, applyId };
}

const platform = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const store = async (key: string): Promise<void> => {
  const ops = opsStore();
  if (!ops) throw new Error('no ops store');
  await ops.put(key, new TextEncoder().encode('the file of a tenant'));
};

/** A finished export of the tenant, with its file. */
export async function finishedExport(tenantId: string): Promise<{ operationId: string }> {
  const operationId = newId();
  const key = exportKeyOf({ id: operationId, tenantId });
  await store(key);
  await platform(
    `insert into platform.tenant_operations (id, tenant_id, kind, state, finished_at, result)
     values ($1::uuid, $2::uuid, 'export', 'done', now(), $3::text::jsonb)`,
    [
      operationId,
      tenantId,
      JSON.stringify({ key, rule: EXPORT_RULE, bytes: 20, fileName: 'tenant-x.tar.gz' }),
    ],
  );
  return { operationId };
}

/** A retained file of the tenant's audit log. */
export async function retainedFile(tenantId: string): Promise<{ archiveId: string }> {
  const archiveId = newId();
  const key = retainedKey(tenantId, 'audit', `2025-03-${archiveId}`);
  await store(key);
  await platform(
    `insert into platform.retained_archives
       (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256, expires_at)
     values ($1::uuid, $2::uuid, 'audit', 'archive', $3, '2025-03-01T00:00:00Z',
             '2025-04-01T00:00:00Z', 1, 20, 'x', '2033-01-01T00:00:00Z')`,
    [archiveId, tenantId, key],
  );
  return { archiveId };
}

/** Writes these rows of the tenant as the owner of its tables. */
async function plant(
  tenantId: string,
  rows: readonly { table: string; row: Record<string, unknown> }[],
): Promise<void> {
  const database = await databaseOf(tenantId);
  const target: DbTarget = database === 'main' ? 'tenant' : `tenant:${database}`;
  await withConn('migrator', target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    for (const { table, row } of rows) {
      const columns = Object.keys(row).join(', ');
      await c.query(
        `insert into tenant.${table} (${columns})
         select ${columns} from jsonb_populate_record(null::tenant.${table}, $1::text::jsonb)`,
        [JSON.stringify(row)],
      );
    }
    await c.query('commit');
  });
}

/** A refund of the tenant that was asked for, of a payment without a session; the tenant is closed. */
async function askedRefund(tenantId: string): Promise<{ tenantId: string; refundId: string }> {
  const made = tenantRows.payment_refunds?.(tenantId);
  const payment = made?.parents?.[0];
  if (!made || !payment) throw new Error('no rows of a refund');
  await plant(tenantId, [payment, { table: 'payment_refunds', row: made.row }]);
  await platform(
    `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
    [tenantId],
  );
  return { tenantId, refundId: String(made.row.id) };
}

/**
 * Advertising money of the tenant: 10.00 that staff put in, which no refund pays back, a charge and a
 * refund that are over. Its collection ended long ago, so Stripe is asked for nothing.
 */
async function money(tenantId: string): Promise<{ tenantId: string }> {
  const db = getTenantDb(tenantId);
  await fund(db, { currency: 'EUR', stoppedAt: new Date('2026-01-01T00:00:00Z') });
  await book(db, `adjust:${newId()}`, 1_000);
  const charge = tenantRows.ads_charges?.(tenantId).row;
  const refund = tenantRows.ads_refunds?.(tenantId).row;
  if (!charge || !refund) throw new Error('no rows of advertising money');
  // A tenant has one charge of each name.
  const name = {
    purpose: 'raise',
    period: `2030-01#${Number.parseInt(newId().slice(-8), 16) + 1}`,
  };
  const over = { ...charge, ...name, currency: 'EUR', state: 'void' };
  await plant(tenantId, [
    { table: 'ads_charges', row: over },
    { table: 'ads_refunds', row: { ...refund, charge_id: charge.id, currency: 'EUR' } },
  ]);
  return { tenantId };
}

const moneyRead = { access: 'config_read', input: money } as const;
const moneyMove = { access: 'config_write' } as const;
const tests = { access: 'tests_read', names: 'testId', input: running } as const;
const testMove = { access: 'tests_write', names: 'testId' } as const;
const totalsMove = { access: 'totals_write', names: 'rollupId' } as const;

/** A template with two versions of its own, which pin the tenant to the first; the target is the second. */
async function upgradable(tenantId: string): Promise<{ templateId: string; version: number }> {
  const staff = { userId: null, staffId: newId(), requestId: `req-${newId()}` };
  const typeId = newId();
  const key = `k_${typeId.replaceAll('-', '').slice(-12)}`;
  const names = { name: { en: key }, pluralName: { en: key } };
  const objects = [
    { id: typeId, kind: 'record_type', key, body: { ...names, storage: 'json' } },
    {
      ...{ id: newId(), kind: 'field', key: 'code' },
      body: { typeId, name: { en: 'Code' }, type: 'text', order: 10 },
    },
  ];
  const templateId = await withConn('admin', 'platform', async (conn) => {
    const { id } = await createTemplate(conn, staff, { key, name: key });
    for (const object of objects) {
      await saveTemplateDraft(conn, staff, id, [{ op: 'add', object } as never]);
      await publishTemplateVersion(conn, staff, id);
    }
    return id;
  });
  const db = getTenantDb(tenantId);
  const published = await getPublished(db);
  await commitVersion(db, actor(), {
    source: published ? 'upgrade' : 'provision',
    expectedVersion: published?.version ?? null,
    pins: [{ templateId, version: 1 }],
    doc: published?.doc ?? { schemaVersion: 1, objects: [] },
  } as Parameters<typeof commitVersion>[2]);
  return { templateId, version: 2 };
}

/** The tenant upgraded to the second version of a template; answers that target and the version it wrote. */
async function upgraded(tenantId: string) {
  const target = await upgradable(tenantId);
  const [done] = await applyUpgrade([tenantId], target, actor());
  if (!done?.ok) throw new Error(`the upgrade of the test failed: ${JSON.stringify(done)}`);
  return { target, version: done.version };
}

/** A finished rollout that upgraded the tenant, its one target. */
async function rolledOut(tenantId: string): Promise<{ rolloutId: string; tenantIds: string[] }> {
  const { target, version } = await upgraded(tenantId);
  const rolloutId = newId();
  await authDb('admin').query(
    `insert into platform.rollouts (id, template_id, target_version, state, created_by, finished_at)
     values ($1::uuid, $2::uuid, $3::int, 'done', $4::uuid, now())`,
    [rolloutId, target.templateId, target.version, newId()],
  );
  await authDb('admin').query(
    `insert into platform.rollout_targets
       (rollout_id, tenant_id, wave, state, from_version, config_version, planned_at, applied_at)
     values ($1::uuid, $2::uuid, 1, 'applied', 1, $3::int, now(), now())`,
    [rolloutId, tenantId, version],
  );
  return { rolloutId, tenantIds: [tenantId] };
}

const codeOf = (entry: unknown): string | null =>
  (entry as { code?: string } | undefined)?.code ?? null;

/**
 * The kinds that leave no row in the log of a tenant (T12HS09a), each with the procedure that asks and its
 * mode. Their cases are in files of their own: `export-delete/count-task.test.ts`, `tenants/create-task.test.ts`,
 * `tenants/reopen-task.test.ts` and `fleet/isolation-task.test.ts`.
 */
export const WITHOUT_ROW: Readonly<Record<string, { procedure: string; mode: 'read' | 'write' }>> =
  {
    'tenants.postedDocuments': { procedure: 'tenants.delete', mode: 'read' },
    'tenants.provision': { procedure: 'tenants.create', mode: 'write' },
    'tenants.reopen': { procedure: 'tenants.reopen', mode: 'write' },
    'isolation.run': { procedure: 'isolation.run', mode: 'write' },
  };

export const KIND_INPUTS: Readonly<Record<string, KindInput>> = {
  'upgrades.plan': {
    access: 'upgrade',
    each: ({ results }) => codeOf((results as unknown[])[0]),
    input: async (tenantId) => ({ tenantIds: [tenantId], target: await upgradable(tenantId) }),
  },
  'upgrades.rollback': {
    access: 'upgrade',
    input: async (tenantId) => {
      await upgraded(tenantId);
      return { tenantId };
    },
  },
  'rollouts.rollback': {
    access: 'upgrade',
    each: ({ refused }) => codeOf((refused as unknown[])[0]),
    input: rolledOut,
  },
  'advertisingFunds.fees.setTenant': {
    ...moneyMove,
    input: async (tenantId) => ({ ...(await money(tenantId)), feeBp: 1_200 }),
  },
  'advertisingFunds.funds.get': moneyRead,
  'advertisingFunds.funds.list': moneyRead,
  'advertisingFunds.funds.adjust': {
    ...moneyMove,
    input: async (tenantId) => ({
      ...(await money(tenantId)),
      mediaMinor: 500,
      reason: 'a staff task',
    }),
  },
  'advertisingFunds.funds.refund': { ...moneyMove, input: money },
  'advertisingFunds.funds.compare': {
    access: 'config_read',
    input: async (tenantId) => {
      const line = { accountId: 'act_1', month: '2026-12', invoicedMinor: 100, currency: 'EUR' };
      return { lines: [{ ...(await money(tenantId)), ...line }] };
    },
  },
  'jobs.retry': { access: 'job_retry', input: failure },
  'jobs.discard': { access: 'job_discard', input: failure },
  'tenants.objectNames': {
    access: 'config_read',
    input: async (tenantId) => ({ tenantId, ids: [(await publishedType(tenantId)).id] }),
  },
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
  'experiments.applies.list': {
    access: 'tests_read',
    input: async (tenantId) => ({ tenantId: (await applied(tenantId)).tenantId }),
  },
  'experiments.decide': {
    ...testMove,
    input: async (tenantId) => ({
      ...(await running(tenantId)),
      use: 'keep',
      rev: 2,
      reason: 'a staff task',
    }),
  },
  'experiments.undo': {
    access: 'tests_write',
    names: 'applyId',
    input: async (tenantId) => ({ ...(await applied(tenantId)), reason: 'a staff task' }),
  },
  'lifecycle.exportLink': { access: 'export', row: 'tenant_operations', input: finishedExport },
  'lifecycle.archiveLink': { access: 'audit_read', row: 'retained_archives', input: retainedFile },
  'payments.refunds.open': {
    access: 'payments_read',
    input: async (tenantId) => ({ tenantId: (await askedRefund(tenantId)).tenantId }),
  },
  // The provider is not asked: the payment has no session, so the order says to go on without it.
  'payments.refunds.cancel': {
    access: 'payments_write',
    names: 'refundId',
    input: async (tenantId) => ({
      ...(await askedRefund(tenantId)),
      reason: 'a staff task',
      withoutProvider: true,
    }),
  },
  'experiments.stop': {
    ...testMove,
    input: async (tenantId) => ({ ...(await running(tenantId)), reason: 'a staff task', rev: 2 }),
  },
};
