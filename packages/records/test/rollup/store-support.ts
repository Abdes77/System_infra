// What the tests of the public `store.totals` with stored totals share (track TS9B): a store with a
// policy, conditions and refusals as plain data, and the answers with and without stored totals.
import type { TenantDb, TenantReadTx } from '@erp/db';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { expect } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type ExprNode,
  type RecordStore,
  type RecordStoreDeps,
  type RecordTypeDef,
  type TotalsOptions,
  type TotalsQuery,
  type TotalsResult,
  type TypePolicy,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';

/** Two people; A asks when a test names nobody. */
export const [A, B] = [newId(), newId()];

// ---------- policies, queries ----------

export const ALLOW: AccessRule = { allow: true };
export const when = (root: unknown): AccessRule => ({
  allow: true,
  when: { v: 1, root: root as ExprNode },
});
export const op = (name: string, field: string, right: unknown) => ({
  op: name,
  left: { field },
  right,
});
export const eq = (field: string, value: unknown) => op('eq', field, { value });
export const OWN = op('eq', 'ownerId', { var: 'user.id' });
export const cond = (root: unknown) => ({ v: 1, root }) as TotalsQuery['filter'];

export const policyFor = (type: RecordTypeDef, over: Partial<TypePolicy> = {}): AccessPolicy => ({
  types: {
    [type.id]: {
      read: ALLOW,
      create: ALLOW,
      update: ALLOW,
      delete: ALLOW,
      hidden: [],
      readonly: [],
      ...over,
    },
  },
});

export type Query = Omit<TotalsQuery, 'typeId'>;
export type Deps = Partial<Omit<RecordStoreDeps, 'actor'>> & { user?: string | null };

export function storeOf(db: TenantDb, type: RecordTypeDef, deps: Deps = {}): RecordStore {
  const { user = A, ...rest } = deps;
  return createRecordStore({
    db,
    schema: { types: [type] },
    policy: systemPolicy(),
    actor: { userId: user, staffId: null, requestId: 'test.store-answer' },
    ...rest,
  });
}

/** What a caller gets with stored totals and without, in that order. */
export async function both(
  db: TenantDb,
  type: RecordTypeDef,
  q: Query,
  deps: Deps = {},
  options?: TotalsOptions,
): Promise<[TotalsResult, TotalsResult]> {
  const query = { typeId: type.id, ...q };
  const stored = await storeOf(db, type, { ...deps, rollups: true }).totals(query, options);
  const live = await storeOf(db, type, deps).totals(query, options);
  expect(live).not.toHaveProperty('computedAt');
  expect(live).not.toHaveProperty('advice');
  return [stored, live];
}

export const COUNT: Query = { measures: [{ fn: 'count' }] };
/** The groups as `[key, ...values]`. */
export const lines = (r: TotalsResult) => r.groups.map((g) => [g.key, ...g.values]);
export const countOf = (r: TotalsResult) => r.groups[0]?.values[0];

/** The answer from stored totals, which must be the caller's own live answer. */
export async function served(...args: Parameters<typeof both>): Promise<TotalsResult> {
  const [{ computedAt, ...stored }, live] = await both(...args);
  expect(computedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  expect(stored).toEqual(live);
  return live;
}

/** The answer computed live although a rollup exists. */
export async function wentLive(...args: Parameters<typeof both>): Promise<TotalsResult> {
  const [stored, live] = await both(...args);
  expect(stored).toEqual(live);
  return live;
}

/** The error `run` rejects with, as plain data. */
export async function refusalOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (e) {
    if (e instanceof ValidationError) return { name: e.name, message: e.message, issues: e.issues };
    if (e instanceof Error) return { name: e.name, message: e.message };
    throw e;
  }
  return 'no error was thrown';
}

/** `db` whose statements over the stored rows go through `around`. */
export const aroundStored = (
  db: TenantDb,
  around: (
    tx: TenantReadTx,
    run: () => Promise<unknown>,
    sql: { text: string; params?: unknown[] },
  ) => Promise<unknown>,
): TenantDb => ({
  ...db,
  tenantId: db.tenantId,
  read: (fn) =>
    db.read((tx) =>
      fn({
        ...tx,
        query: ((text: string, params?: unknown[]) => {
          const run = () => tx.query(text, params);
          return text.includes('tenant.totals_rollup_rows')
            ? around(tx, run, { text, params })
            : run();
        }) as TenantReadTx['query'],
      } as TenantReadTx),
    ),
});
