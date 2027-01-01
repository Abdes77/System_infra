// The permission matrix of stored totals (docs/design/part-32.md 5.3 "K2", track TS9B; KPI K2
// beside the frozen `../contract/matrix.test.ts`). Every case of `part-32-oracle.ts` asks the public
// `store.totals` of a caller whose policy `buildAccessPolicy` made from the case's roles, live and
// with stored totals (`rollups`), on both storage settings and in the layout of the run
// (`RECORDS_TEST_LAYOUT=legacy`): what is answered must be what the reference model expects, and
// `computedAt` must be there exactly where the model says stored totals can answer. One tenant with
// two rollups per type, built once; the cases only read.
import {
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  createRecordStore,
  type ExprNode,
  type RecordStore,
  type RecordTypeDef,
  type TotalsQuery,
} from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildAll,
  definition,
  putRecords,
  record,
  startRollup,
} from '../../../records/test/rollup/support.ts';
import { buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import { getUserRoleIds, setUserRoles } from '../../src/server/index.ts';
import {
  actorOf,
  expr,
  fieldId,
  issuesIn,
  OTHER,
  STORAGES,
  sampleType,
  USER,
} from '../contract/support.ts';
import {
  type Outcome,
  part32Cases,
  part32RoleSets,
  QUERIES,
  type QuerySpec,
  READER,
  rowsOf,
  type Source,
  STORED,
} from './part-32-oracle.ts';

const SYSTEM = new Set(['ownerId', 'createdAt']);
const refOf = (type: RecordTypeDef, key: string) => (SYSTEM.has(key) ? key : fieldId(type, key));

/** The query of a case as the store takes it. */
function queryOf(type: RecordTypeDef, q: QuerySpec): TotalsQuery {
  const { filter: f, groupBy } = q;
  const node = (op: string, right: unknown) =>
    ({ op, left: { field: refOf(type, f?.field ?? '') }, right }) as ExprNode;
  const range = (from: string, op: string, to: string) =>
    ({ op: 'and', args: [node('gte', { value: from }), node(op, { value: to })] }) as ExprNode;
  const root = (): ExprNode => {
    switch (f?.op) {
      case 'in':
        return node(
          'in',
          f.values.map((value) => ({ value })),
        );
      case 'days':
        return range(f.from, 'lte', f.to);
      case 'instants':
        return range(f.from, 'lt', f.to);
      default:
        return node(f?.op ?? '', { value: f?.value });
    }
  };
  return {
    typeId: type.id,
    measures: q.measures.map(({ fn, field }) =>
      field ? { fn, field: fieldId(type, field) } : { fn: 'count' },
    ) as TotalsQuery['measures'],
    ...(groupBy ? { groupBy: { ...groupBy, field: refOf(type, groupBy.field) } } : {}),
    ...(f ? { filter: expr(root()) } : {}),
  };
}

let tenant: TestTenant;
let db: TenantDb;

/** The store of `user` with these roles, live or with stored totals. */
const storeAs = (
  type: RecordTypeDef,
  roles: readonly RoleDef[],
  source: Source,
  user = USER,
): RecordStore =>
  createRecordStore({
    db,
    schema: { types: [type] },
    policy: buildAccessPolicy([...roles], { id: user }),
    actor: actorOf(user),
    rollups: source === 'stored',
  });

/** What the store answers, in the words of the oracle; any other error is thrown on. */
async function observe(
  type: RecordTypeDef,
  roles: readonly RoleDef[],
  q: QuerySpec,
  source: Source,
  user?: string,
): Promise<Outcome | { issues: unknown }> {
  try {
    const { groups, computedAt, ...rest } = await storeAs(type, roles, source, user).totals(
      queryOf(type, q),
    );
    // Nothing else is in an answer: no advice, no count of what the caller may not read.
    expect(rest).toEqual({ truncated: false });
    return { kind: 'totals', groups: groups as never, stored: computedAt !== undefined };
  } catch (e) {
    if (e instanceof ForbiddenError) return { kind: 'forbidden' };
    if (!(e instanceof ValidationError)) throw e;
    const [issue, ...more] = issuesIn(e) as { path: string; code: string }[];
    if (more.length > 0 || issue?.code !== 'unknown_field') return { issues: issuesIn(e) };
    return { kind: 'unknown_field', path: issue.path as 'filter' };
  }
}

beforeAll(async () => {
  tenant = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
  for (const storage of STORAGES) {
    const type = sampleType(storage);
    await putRecords(
      db,
      type,
      rowsOf(storage).map(({ values, ownerId, createdAt, deleted }) =>
        record(values, { createdAt, deleted, system: { owner_id: ownerId } }),
      ),
    );
    for (const { date, grain, dims, measures } of STORED) {
      const def = definition(type, {
        dateField: refOf(type, date),
        grain,
        dims: dims.map((d) => refOf(type, d)),
        measures: measures.map((m) => refOf(type, m)),
      });
      const built = await buildAll(db, await startRollup(db, def), type);
      expect(built.at(-1)?.state).toBe('live');
    }
  }
}, 30_000);
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
});

it('part-32 matrix: has at least 300 cases, and every outcome occurs often (design 5.3)', () => {
  const all = STORAGES.flatMap((s) =>
    part32Cases(sampleType(s), s).map((c) => ({ ...c, title: `${s}: ${c.title}` })),
  );
  expect(new Set(all.map((c) => c.title)).size).toBe(all.length);
  expect(all.length).toBeGreaterThanOrEqual(300);
  const count = (is: (o: Outcome) => boolean) => all.filter((c) => is(c.expected)).length;
  expect(count((o) => o.kind === 'forbidden')).toBeGreaterThan(20);
  expect(count((o) => o.kind === 'unknown_field')).toBeGreaterThan(20);
  expect(count((o) => o.kind === 'totals' && o.stored)).toBeGreaterThan(200);
  // Asked with stored totals, and still computed live.
  const asked = all.filter((c) => c.source === 'stored').map((c) => c.expected);
  expect(asked.filter((o) => o.kind === 'totals' && !o.stored).length).toBeGreaterThan(50);
  // Every filter picks some of the records and not all, for the one who reads everything.
  for (const storage of STORAGES) {
    const total = rowsOf(storage).filter((r) => !r.deleted).length;
    const cases = part32Cases(sampleType(storage), storage).filter((c) => c.set === 'admin');
    for (const { query, expected } of cases.filter((c) => c.query.filter)) {
      const groups = expected.kind === 'totals' ? expected.groups : [];
      const n = groups.reduce((s, g) => s + (g.values[0] as number), 0);
      expect(n, query.name).toBeGreaterThan(0);
      expect(n, query.name).toBeLessThan(total);
    }
  }
});

describe.each(STORAGES)('part-32 matrix on %s storage', (storage) => {
  const type = sampleType(storage);
  const sets = part32RoleSets(type);
  const [count] = QUERIES as [QuerySpec];
  const byChoice = QUERIES.find((q) => q.name === 'by choice') as QuerySpec;
  const total = async (roles: RoleDef[], q: QuerySpec, user?: string) => {
    const [stored, live] = [
      await observe(type, roles, q, 'stored', user),
      await observe(type, roles, q, 'live', user),
    ];
    if (!('kind' in stored) || stored.kind !== 'totals') throw new Error('not answered');
    expect(live).toEqual({ ...stored, stored: false });
    return stored;
  };

  // Each case only reads, so the cases run a few at a time.
  it.concurrent.each(part32Cases(type, storage))(
    '$title',
    async ({ roles, query, source, expected }) => {
      expect(await observe(type, roles, query, source)).toEqual(expected);
    },
  );

  it('two people with "own records" get different totals from the same stored rows', async () => {
    const own = sets['own records'] as RoleDef[];
    for (const q of [count, byChoice]) {
      const [mine, theirs] = [await total(own, q, USER), await total(own, q, OTHER)];
      expect([mine.stored, theirs.stored]).toEqual([true, true]);
      expect(mine.groups).not.toEqual(theirs.groups);
    }
    const n = (user: string) => rowsOf(storage).filter((r) => r.ownerId === user && !r.deleted);
    expect((await total(own, count, USER)).groups[0]?.values).toEqual([n(USER).length]);
    expect((await total(own, count, OTHER)).groups[0]?.values).toEqual([n(OTHER).length]);
  });

  it('a rule on a hidden field that is a dimension is served, and grouping by that field is refused', async () => {
    const blind = sets['rule on a field it hides'] as RoleDef[];
    const todo = rowsOf(storage).filter((r) => r.values.choice === 'todo' && !r.deleted);
    const served = await total(blind, count);
    expect(served).toEqual({
      kind: 'totals',
      groups: [{ key: null, values: [todo.length] }],
      stored: true,
    });
    for (const source of ['live', 'stored'] as const) {
      expect(await observe(type, blind, byChoice, source)).toEqual({
        kind: 'unknown_field',
        path: 'groupBy',
      });
    }
  });

  it('a pair of roles whose rules are on two fields goes the live way, each of them alone is served', async () => {
    expect((await total(sets['own records and clerk'] as RoleDef[], count)).stored).toBe(false);
    expect((await total(sets['own records'] as RoleDef[], count)).stored).toBe(true);
    expect((await total(sets.clerk as RoleDef[], count)).stored).toBe(true);
  });

  it('a person whose role is taken away gets nothing, stored or live', async () => {
    const reader = READER(type);
    const user = actorOf(USER);
    /** The roles the tenant has for the person now. */
    const held = async () => {
      const ids = await getUserRoleIds(db, USER);
      return [reader].filter((r) => ids.includes(r.id));
    };
    await setUserRoles(db, user, USER, [reader.id]);
    expect((await total(await held(), count)).stored).toBe(true);
    await setUserRoles(db, user, USER, []);
    for (const source of ['live', 'stored'] as const) {
      expect(await observe(type, await held(), count, source)).toEqual({ kind: 'forbidden' });
    }
  });
});
