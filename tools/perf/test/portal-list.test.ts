// The portal list harness (KP7): the schema view, the customer role's policy, the statements that
// write and remove the customer records, and the log row. It runs on a few records of a test
// tenant, never on the K3 data set.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { createRecordStore } from '../../../packages/records/src/index.ts';
import { tableOf } from '../../../packages/records/src/store/get.ts';
import { systemPolicy } from '../../../packages/records/src/system.ts';
import { type PerfState, schemaOf } from '../model.ts';
import { kp7Row, resultOfRun } from '../portal-list.mjs';
import {
  type CustomerType,
  customerStatements,
  portalPolicy,
  portalSchema,
  type Statement,
} from '../portal-list-run.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const stateOf = (bigTenantId: string): PerfState => ({
  bigTenantId,
  smallTenantIds: [],
  typeId: newId(),
  fields: {
    status: newId(),
    category: newId(),
    amount: newId(),
    price: newId(),
    day: newId(),
    moment: newId(),
    title: newId(),
    assignee: newId(),
  },
  statusOptions: ['status_1'],
  categoryOptions: ['category_1'],
  unusedCategory: 'category_archived',
  userIds: Array.from({ length: 3 }, () => newId()),
  bigRecords: 2_000_000,
  smallTenants: 0,
  perSmallTenant: 0,
  seededAt: new Date().toISOString(),
});
const customerType = (): CustomerType => ({ typeId: newId(), titleId: newId() });

describe('the schema view and the policy', () => {
  const state = stateOf(newId());
  const customer = customerType();

  it('presents assignee as a reference to perf_customer and changes nothing else', () => {
    const [item, second] = portalSchema(state, customer).types;
    const base = schemaOf(state).types[0];
    expect(item?.fields).toEqual(
      base?.fields.map((f) =>
        f.id === state.fields.assignee
          ? { ...f, type: 'reference', targetTypeId: customer.typeId }
          : f,
      ),
    );
    expect(second).toMatchObject({ id: customer.typeId, key: 'perf_customer' });
  });

  it('reads the own customer and the items linked to it, and writes nothing', () => {
    const portalRecord = state.userIds[1] as string;
    const policy = portalPolicy(state, customer, newId(), portalRecord);
    expect(policy.types[customer.typeId]?.read).toMatchObject({
      allow: true,
      when: { root: { op: 'eq', left: { field: 'id' }, right: { value: portalRecord } } },
    });
    expect(policy.types[state.typeId]?.read).toMatchObject({
      allow: true,
      via: [{ field: state.fields.assignee }],
    });
    for (const type of [state.typeId, customer.typeId]) {
      for (const action of ['create', 'update', 'delete'] as const) {
        expect(policy.types[type]?.[action]?.allow).toBe(false);
      }
    }
  });

  it('refuses a table that is no record table', () => {
    expect(() => customerStatements(state, customer, 'tenant.records; drop')).toThrow(
      /not a record table/,
    );
  });
});

describe('the customer records on a tenant', () => {
  let state: PerfState;
  beforeAll(async () => {
    state = stateOf((await createTestTenant()).tenantId);
  });
  afterAll(async () => {
    await purgeTenant(state.bigTenantId);
  });

  // One transaction of the migrator, as `runStatements` runs them on the perf database.
  const run = (statements: readonly Statement[]) =>
    withConn('migrator', 'tenant', async (conn) => {
      await conn.query('begin');
      for (const s of statements) await conn.query(s.text, s.params);
      await conn.query('commit');
    });

  it('writes them, lets the portal user list only their own items, and removes them', async () => {
    const customer = customerType();
    const schema = portalSchema(state, customer);
    const table = await getTenantDb(state.bigTenantId, 'migrator').read(async () =>
      tableOf(schema.types[1] as (typeof schema.types)[number]),
    );
    const db = getTenantDb(state.bigTenantId, 'client');
    const actor = { userId: newId(), staffId: null, requestId: 'test' };
    const open = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const count = async (typeId: string) => (await open.list({ typeId, limit: 50 })).rows.length;

    // A killed run's records of the same ids are cleared before writing.
    await run(customerStatements(state, customerType(), table).write);
    const statements = customerStatements(state, customer, table);
    for (const first of [statements.write[0], statements.remove[0]]) {
      expect(first?.text).toContain("set_config('app.tenant_id'");
      expect(first?.params).toEqual([state.bigTenantId]);
    }
    await run(statements.write);
    expect(await count(customer.typeId)).toBe(3);

    const [mine, other] = state.userIds as [string, string];
    for (const assignee of [mine, other]) {
      await open.create(state.typeId, {
        values: { [state.fields.assignee]: assignee, [state.fields.day]: '2026-01-01' },
      });
    }
    const portal = createRecordStore({
      db,
      schema,
      policy: portalPolicy(state, customer, actor.userId, mine),
      actor,
    });
    const items = await portal.list({ typeId: state.typeId, limit: 50 });
    expect(items.rows.map((r) => r.values[state.fields.assignee])).toEqual([mine]);
    const customers = await portal.list({ typeId: customer.typeId, limit: 50 });
    expect(customers.rows.map((r) => r.id)).toEqual([mine]);

    await run(statements.remove);
    expect(await count(customer.typeId)).toBe(0);
    expect(await count(state.typeId)).toBe(2);
  });
});

describe('the log row', () => {
  const result = { records: 2_000_000, customers: 50, page1P95Ms: 41.2, latePageP95Ms: 55 };

  it('takes the slower page and says whether the target is met', () => {
    expect(kp7Row('2026-12-23', 'T20BS08', result)).toBe(
      '| 2026-12-23 | T20BS08 | KP7 | p95 55 ms (page 1 41.2 ms, late page 55 ms) | target 300 ms met; report only; 2000000 records, one of 50 customers |',
    );
    expect(kp7Row('2026-12-23', 'x', { ...result, page1P95Ms: 300.1 })).toContain(
      '| p95 300.1 ms (page 1 300.1 ms, late page 55 ms) | target 300 ms missed;',
    );
  });

  it('reads the result line, and nothing from a run without one', () => {
    expect(resultOfRun(`KP7: x\nKP7_RESULT ${JSON.stringify(result)}\n`)).toEqual(result);
    expect(resultOfRun('KP7: x\n')).toBeNull();
    expect(resultOfRun('KP7_RESULT {"records":1}\n')).toBeNull();
    expect(resultOfRun('KP7_RESULT nonsense\n')).toBeNull();
  });
});
