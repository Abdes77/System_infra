// Frozen contract test: docs/contracts/permissions.md §8 (R9, R10; KPI K2). The permission matrix:
// every case of `matrix-oracle.ts` runs through `buildAccessPolicy` and the record store on both
// storage settings, and what is observed must be what the reference model expects.
import { isDeepStrictEqual } from 'node:util';
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { createRecordStore, NotFoundError, type RecordRow, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import {
  type FieldState,
  type MatrixCase,
  matrixCases,
  type Outcome,
  RECORDS,
  type RecordKey,
  storedValues,
  submitted,
} from './matrix-oracle.ts';
import { actorOf, eq, expr, fieldId, STORAGES, sampleType, USER } from './support.ts';

/** What a refusal is in the words of the oracle; any other error is thrown on. */
function refusal(e: unknown): 'forbidden' | 'not_found' | 'refused' {
  if (e instanceof ForbiddenError) return 'forbidden';
  if (e instanceof NotFoundError) return 'not_found';
  if (e instanceof ValidationError && e.issues.every((i) => i.code === 'unknown_field')) {
    return 'refused';
  }
  throw e;
}
const settle = <T>(run: () => Promise<T>, seen: (result: T) => Outcome): Promise<Outcome> =>
  run().then(seen, refusal);
/** The field after a save: the submitted value, the one stored before, or no value. */
function stateOf(value: unknown, before: unknown, sent: unknown): FieldState | 'another value' {
  if (value === undefined) return 'none';
  if (isDeepStrictEqual(value, sent)) return 'new';
  return isDeepStrictEqual(value, before) ? 'old' : 'another value';
}

it('the matrix has at least 500 cases (§8, K2)', () => {
  const count = STORAGES.reduce((n, storage) => n + matrixCases(sampleType(storage)).length, 0);
  expect(count).toBeGreaterThanOrEqual(500);
});

describe.each(STORAGES)('permission matrix on %s storage', (storage) => {
  const type = sampleType(storage);
  const typeId = type.id;
  let tenant: TestTenant;
  let db: TenantDb;
  // The records the reading cases share; a writing case stores its own.
  const shared = {} as Record<RecordKey, RecordRow>;
  const store = (policy = systemPolicy()): RecordStore =>
    createRecordStore({ db, schema: sampleSchema(), policy, actor: actorOf(USER) });
  const as = (roles: RoleDef[]) => store(buildAccessPolicy(roles, { id: USER }));
  const seed = (record: RecordKey) =>
    insertRawRecord(db, typeId, storedValues(type, record), { ownerId: RECORDS[record].ownerId });

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const record of Object.keys(RECORDS) as RecordKey[]) shared[record] = await seed(record);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  async function observe(c: MatrixCase): Promise<Outcome | string> {
    const field = fieldId(type, c.field ?? 'choice');
    const values = submitted(type, c);
    if (c.action === 'create') {
      const id = newId();
      const outcome = await settle(
        () => as(c.roles).create(typeId, { id, values }),
        (made) => ({
          stored: 'none',
          returned: stateOf(made.values[field], null, values[field]) as FieldState,
        }),
      );
      const row = await store().get(typeId, id);
      if (typeof outcome === 'string') return row === null ? outcome : `${outcome}, yet stored`;
      return { ...outcome, stored: stateOf(row?.values[field], null, values[field]) as FieldState };
    }
    const record = c.record as RecordKey;
    if (c.action === 'get') {
      const get = () => as(c.roles).get(typeId, shared[record].id);
      return settle(get, (row) => (row === null ? 'absent' : { shown: field in row.values }));
    }
    if (c.action === 'filter') {
      const { id } = shared[record];
      const withValue = { op: 'not', arg: { op: 'empty', arg: { field } } } as const;
      const filter = expr({ op: 'and', args: [eq('id', { value: id }), withValue] });
      const list = () => as(c.roles).list({ typeId, filter });
      return settle(list, (page) => ({ listed: page.rows.some((row) => row.id === id) }));
    }
    const before = await seed(record);
    const old = before.values[field];
    if (c.action === 'remove') {
      const remove = () => as(c.roles).remove(typeId, before.id, { expectedVersion: 1 });
      const outcome = await settle(remove, () => 'deleted');
      const row = await store().get(typeId, before.id);
      if (outcome === 'deleted') return row === null ? outcome : 'deleted, yet still stored';
      return isDeepStrictEqual(row, before) ? outcome : `${String(outcome)}, yet changed`;
    }
    const outcome = await settle(
      () => as(c.roles).update(typeId, before.id, { expectedVersion: 1, values }),
      (saved) => ({
        stored: 'old',
        returned: stateOf(saved.values[field], old, values[field]) as FieldState,
      }),
    );
    const row = await store().get(typeId, before.id);
    if (typeof outcome === 'string') {
      return isDeepStrictEqual(row, before) ? outcome : `${outcome}, yet changed`;
    }
    return { ...outcome, stored: stateOf(row?.values[field], old, values[field]) as FieldState };
  }

  it.each(matrixCases(type))('$name (§8)', async (c) => {
    expect(await observe(c)).toEqual(c.expected);
  });
});
