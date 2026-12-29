// The preview matrix (design part 4, section 5, K2 case 1; permissions.md §2.10): a preview as
// roles reads with `intersectPolicies(<own policy>, <policy of the roles>)`. For ordered pairs of
// role sets of the frozen permission matrix (A: the previewer's own roles, B: the roles viewed)
// and every case of it, the case runs through the record store under the intersection, and what
// is observed must be what the frozen oracle expects for A and for B together: allowed when both
// allow, a field shown or writable only when both show or write it (hidden and read-only fields
// are the unions). Under `readOnlyPolicy` of the intersection every write is refused and changes
// nothing. The expectations come from `matrix-oracle.ts` alone; this file has no model of its own.
//
// `KF9_FULL=1` runs every ordered pair (`pnpm kpi:k2` sets it); without it a fixed sample runs.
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
import {
  type AccessPolicy,
  createRecordStore,
  NotFoundError,
  type RecordRow,
  type RecordStore,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAccessPolicy, intersectPolicies, readOnlyPolicy } from '../src/index.ts';
import {
  type FieldState,
  type MatrixCase,
  matrixCases,
  type Outcome,
  RECORDS,
  type RecordKey,
  roleSets,
  storedValues,
  submitted,
} from './contract/matrix-oracle.ts';
import { actorOf, eq, expr, fieldId, STORAGES, sampleType, USER } from './contract/support.ts';

const FULL = process.env.KF9_FULL === '1';
/** The pairs `pnpm verify` runs: a set with itself, a wider own set, a wider viewed set, two mixes. */
const SAMPLE: readonly [string, string][] = [
  ['viewer', 'viewer'],
  ['admin', 'viewer'],
  ['sales', 'admin'],
  ['viewer and sales', 'clerk'],
  ['sales and clerk', 'viewer and clerk'],
];
const FULL_MIN_CASES = 2000;

type Action = MatrixCase['action'];
/** The refusals of each action, in the order the store decides them (permissions.md §3, §4). */
const REFUSALS: Record<Action, readonly string[]> = {
  get: ['forbidden', 'absent'],
  filter: ['forbidden', 'refused'],
  remove: ['not_found', 'forbidden'],
  update: ['not_found', 'forbidden'],
  create: ['forbidden'],
};
const RANK: Record<FieldState, number> = { none: 0, old: 1, new: 2 };
const least = (x: FieldState, y: FieldState): FieldState => (RANK[x] <= RANK[y] ? x : y);

/**
 * "Both allow" of the oracle's expectations for A and for B: the first refusal either side
 * meets; else a field is shown, listed, stored and returned only as far as both sides let it.
 */
function bothAllow(action: Action, a: Outcome, b: Outcome): Outcome {
  for (const refusal of REFUSALS[action]) if (a === refusal || b === refusal) return refusal;
  if (typeof a === 'object' && typeof b === 'object') {
    if ('shown' in a && 'shown' in b) return { shown: a.shown && b.shown };
    if ('listed' in a && 'listed' in b) return { listed: a.listed && b.listed };
    if ('stored' in a && 'stored' in b) {
      return { stored: least(a.stored, b.stored), returned: least(a.returned, b.returned) };
    }
  }
  if (a === 'deleted' && b === 'deleted') return 'deleted';
  throw new Error(`preview matrix: no "both allow" for ${JSON.stringify([action, a, b])}`);
}

/** What a write under the read-only policy must give: refused, as unreadable or forbidden. */
const readOnlyOutcome = (both: Outcome): Outcome =>
  both === 'not_found' ? 'not_found' : 'forbidden';

/** A case of one storage setting under one ordered pair of role sets. */
interface PairCase {
  name: string;
  own: MatrixCase;
  viewed: MatrixCase;
  expected: Outcome;
}

const shapeOf = (c: MatrixCase): string =>
  [c.action, c.record ?? '', c.field ?? '', c.choice ?? ''].join('|');

function pairsOf(names: string[]): [string, string][] {
  if (!FULL) return [...SAMPLE];
  return names.flatMap((a) => names.map((b): [string, string] => [a, b]));
}

function pairCases(storage: (typeof STORAGES)[number]): PairCase[] {
  const type = sampleType(storage);
  const sets = Object.keys(roleSets(type));
  const cases = matrixCases(type);
  const bySet = new Map<string, Map<string, MatrixCase>>();
  for (const c of cases) {
    const set = sets.find((s) => c.name.startsWith(`${s}: `)) as string;
    const shapes = bySet.get(set) ?? new Map<string, MatrixCase>();
    shapes.set(shapeOf(c), c);
    bySet.set(set, shapes);
  }
  const out: PairCase[] = [];
  for (const [a, b] of pairsOf(sets)) {
    const own = bySet.get(a);
    const viewed = bySet.get(b);
    if (!own || !viewed) throw new Error(`preview matrix: no role set ${a} or ${b}`);
    for (const [shape, ca] of own) {
      const cb = viewed.get(shape) as MatrixCase;
      out.push({
        name: `${a} as ${b}: ${ca.name.slice(a.length + 2)}`,
        own: ca,
        viewed: cb,
        expected: bothAllow(ca.action, ca.expected, cb.expected),
      });
    }
  }
  return out;
}

/** A case that reads the shared records; every other one writes a row of its own. */
const reads = ({ own: { action } }: PairCase) => action === 'get' || action === 'filter';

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
function stateOf(value: unknown, before: unknown, sent: unknown): FieldState | 'another value' {
  if (value === undefined) return 'none';
  if (isDeepStrictEqual(value, sent)) return 'new';
  return isDeepStrictEqual(value, before) ? 'old' : 'another value';
}

describe('the preview matrix', () => {
  const counts = STORAGES.map((storage) => pairCases(storage).length);
  const total = counts.reduce((n, c) => n + c, 0);

  it(FULL ? 'runs every ordered pair, at least 2000 cases' : 'runs the fixed sample', () => {
    const type = sampleType('json');
    const sets = Object.keys(roleSets(type)).length;
    const perSet = matrixCases(type).length / sets;
    const pairs = FULL ? sets * sets : SAMPLE.length;
    expect(counts).toEqual(STORAGES.map(() => pairs * perSet));
    if (FULL) expect(total).toBeGreaterThanOrEqual(FULL_MIN_CASES);
    else {
      expect(SAMPLE.length).toBeGreaterThanOrEqual(3);
      expect(SAMPLE.some(([a, b]) => a === b)).toBe(true);
    }
  });

  it('rests on a matrix whose conditions read no field that a role locks', () => {
    // "Both allow" of two outcomes is exact when no condition reads a hidden or read-only
    // field: then a value one side drops on save is one the other side's conditions ignore, and
    // no action is refused for reading a field the other side hides (permissions.md §2.10).
    for (const storage of STORAGES) {
      const type = sampleType(storage);
      const read = [fieldId(type, 'choice')];
      for (const roles of Object.values(roleSets(type))) {
        for (const role of roles) {
          const marks = role.rules[type.id]?.fields ?? {};
          for (const id of read) expect(marks[id], `${storage} ${role.id}`).toBeUndefined();
        }
      }
    }
  });
});

describe.each(STORAGES)('preview matrix on %s storage', (storage) => {
  const type = sampleType(storage);
  const typeId = type.id;
  let tenant: TestTenant;
  let db: TenantDb;
  const shared = {} as Record<RecordKey, RecordRow>;
  const store = (policy: AccessPolicy = systemPolicy()): RecordStore =>
    createRecordStore({ db, schema: sampleSchema(), policy, actor: actorOf(USER) });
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

  /**
   * One case of the matrix through the store with `policy`, observed as the frozen matrix does.
   * A write runs on a row of its own; with `onShared` (writes that must be refused) on the shared
   * row of the case, which then must stay as it is.
   */
  async function observe(
    c: MatrixCase,
    policy: AccessPolicy,
    onShared = false,
  ): Promise<Outcome | string> {
    const field = fieldId(type, c.field ?? 'choice');
    const values = submitted(type, c);
    const as = store(policy);
    if (c.action === 'create') {
      const id = newId();
      const outcome = await settle(
        () => as.create(typeId, { id, values }),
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
      const get = () => as.get(typeId, shared[record].id);
      return settle(get, (row) => (row === null ? 'absent' : { shown: field in row.values }));
    }
    if (c.action === 'filter') {
      const { id } = shared[record];
      const withValue = { op: 'not', arg: { op: 'empty', arg: { field } } } as const;
      const filter = expr({ op: 'and', args: [eq('id', { value: id }), withValue] });
      return settle(
        () => as.list({ typeId, filter }),
        (page) => ({ listed: page.rows.some((row) => row.id === id) }),
      );
    }
    const before = onShared ? shared[record] : await seed(record);
    const old = before.values[field];
    if (c.action === 'remove') {
      const remove = () => as.remove(typeId, before.id, { expectedVersion: 1 });
      const outcome = await settle(remove, () => 'deleted');
      const row = await store().get(typeId, before.id);
      if (outcome === 'deleted') return row === null ? outcome : 'deleted, yet still stored';
      return isDeepStrictEqual(row, before) ? outcome : `${String(outcome)}, yet changed`;
    }
    const outcome = await settle(
      () => as.update(typeId, before.id, { expectedVersion: 1, values }),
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

  // Each case writes only a row of its own, so the cases run a few at a time. The reading cases
  // come first, while the tenant holds the shared rows only: until the table is analysed, a
  // `filter` costs the square of the tenant's rows (up to 0.9 s with the writing cases' rows).
  const cases = pairCases(storage);
  const readingFirst = [...cases.filter(reads), ...cases.filter((c) => !reads(c))];
  it.concurrent.for(readingFirst)('$name', async (c, { expect }) => {
    const policy = intersectPolicies(
      buildAccessPolicy(c.own.roles, { id: USER }),
      buildAccessPolicy(c.viewed.roles, { id: USER }),
    );
    expect(await observe(c.own, policy)).toEqual(c.expected);
    if (reads(c)) return;
    expect(await observe(c.own, readOnlyPolicy(policy), true), 'read-only').toEqual(
      readOnlyOutcome(c.expected),
    );
  });
});
