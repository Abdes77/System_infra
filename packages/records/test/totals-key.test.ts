// The key of the totals memory (`totalsKey`, design part-06 2.6): two totals share a remembered
// answer only when everything that changes the answer is equal. The keys are caught by a memory
// that answers without computing, so no statement reaches a database.
//
// The guard: every member of `TotalsQuery` (read from `src/contract.ts`) needs a variant here, so
// a new member of the query is red until it is shown to be in the key.
import { readFileSync } from 'node:fs';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  createRecordStore,
  type TotalsMemory,
  type TotalsQuery,
  type TypePolicy,
} from '../src/index.ts';
import { readAccess, type StoreContext } from '../src/store/get.ts';
import { totalsKey } from '../src/store/totals.ts';
import { sampleSchema } from '../src/testing.ts';

const schema = sampleSchema();
const [type, otherType] = (['json', 'table'] as const).map((storage) => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} sample type`);
  return found;
}) as [(typeof schema.types)[number], (typeof schema.types)[number]];
const f = (key: string, of = type): string => {
  const field = of.fields.find((x) => x.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};

const TENANT = newId();
const USER = newId();
const NOW = new Date('2026-12-24T10:00:00.000Z');
const ALLOW = { allow: true } as const;
const policy = (over: Partial<TypePolicy> = {}): AccessPolicy => {
  const rule = {
    read: ALLOW,
    create: ALLOW,
    update: ALLOW,
    delete: ALLOW,
    hidden: [],
    readonly: [],
    ...over,
  };
  return { types: { [type.id]: rule, [otherType.id]: rule } };
};

interface Caller {
  tenantId?: string;
  userId?: string;
  policy?: AccessPolicy;
  now?: Date;
  version?: number;
}
/** The key `store.totals` asks the memory for. */
async function keyOf(q: TotalsQuery, caller: Caller = {}): Promise<string> {
  let asked = '';
  const memory = {
    run: async (key: string) => {
      asked = key;
      return { groups: [], truncated: false };
    },
    forget: () => {},
  } as unknown as TotalsMemory;
  const db = {
    tenantId: caller.tenantId ?? TENANT,
    read: () => Promise.reject(new Error('no database in this test')),
  } as unknown as TenantDb;
  await createRecordStore({
    db,
    schema,
    policy: caller.policy ?? policy(),
    actor: { userId: caller.userId ?? USER, staffId: null, requestId: 'test.totals-key' },
    now: () => caller.now ?? NOW,
    totals: { memory, head: () => 1n, version: caller.version ?? 1 },
  }).totals(q);
  expect(asked).not.toBe('');
  return asked;
}

const numberIs = (value: number): TotalsQuery['filter'] => ({
  v: 1,
  root: { op: 'eq', left: { field: f('number') }, right: { value } },
});
const isVar = (field: string, name: string): NonNullable<TotalsQuery['filter']> =>
  ({ v: 1, root: { op: 'eq', left: { field }, right: { var: name } } }) as never;

const BASE: TotalsQuery = { typeId: type.id, measures: [{ fn: 'count' }] };
const byText: TotalsQuery = { ...BASE, groupBy: { field: f('text') } };
const today: TotalsQuery = { ...BASE, filter: isVar(f('date'), 'today') };
const inVars: TotalsQuery = { ...BASE, filter: isVar(f('text'), 'vars.name') };
const inPage: TotalsQuery = { ...BASE, filter: isVar(f('text'), 'page.name') };

/** Per member of the query: pairs of queries that differ only in it and total differently. */
const VARIANTS: Record<string, [TotalsQuery, TotalsQuery][]> = {
  typeId: [[BASE, { ...BASE, typeId: otherType.id }]],
  filter: [
    [BASE, { ...BASE, filter: numberIs(1) }],
    [
      { ...BASE, filter: numberIs(1) },
      { ...BASE, filter: numberIs(2) },
    ],
  ],
  groupBy: [
    [BASE, byText],
    [byText, { ...BASE, groupBy: { field: f('choice') } }],
    [
      { ...BASE, groupBy: { field: f('date'), period: 'month' } },
      { ...BASE, groupBy: { field: f('date'), period: 'year' } },
    ],
    [
      { ...BASE, groupBy: { field: f('date_time'), period: 'month' } },
      { ...BASE, groupBy: { field: f('date_time'), period: 'year' } },
    ],
  ],
  thenBy: [
    [byText, { ...byText, thenBy: { field: f('choice') } }],
    [
      { ...byText, thenBy: { field: f('date') } },
      { ...byText, thenBy: { field: f('date'), period: 'month' } },
    ],
    // The one pair whose period is only in the second key, not in the columns.
    [
      { ...byText, thenBy: { field: f('date'), period: 'month' } },
      { ...byText, thenBy: { field: f('date'), period: 'year' } },
    ],
    [
      { ...byText, thenBy: { field: f('date_time'), period: 'month' } },
      { ...byText, thenBy: { field: f('date_time'), period: 'year' } },
    ],
  ],
  measures: [
    [BASE, { ...BASE, measures: [{ fn: 'sum', field: f('number') }] }],
    [
      { ...BASE, measures: [{ fn: 'sum', field: f('number') }] },
      { ...BASE, measures: [{ fn: 'avg', field: f('number') }] },
    ],
    [
      { ...BASE, measures: [{ fn: 'count' }, { fn: 'sum', field: f('number') }] },
      { ...BASE, measures: [{ fn: 'sum', field: f('number') }, { fn: 'count' }] },
    ],
  ],
  scope: [
    [
      { ...inPage, scope: { page: { name: 'one' } } },
      { ...inPage, scope: { page: { name: 'two' } } },
    ],
    [
      { ...inVars, scope: { vars: { name: 'one' } } },
      { ...inVars, scope: { vars: { name: 'two' } } },
    ],
    [
      { ...today, scope: { today: '2026-12-24' } },
      { ...today, scope: { today: '2026-12-25' } },
    ],
  ],
  exactCount: [[BASE, { ...BASE, exactCount: true }]],
  moneyCounts: [
    [
      { ...BASE, measures: [{ fn: 'sum', field: f('money') }] },
      { ...BASE, measures: [{ fn: 'sum', field: f('money') }], moneyCounts: true },
    ],
  ],
};

describe('the key of the totals memory', () => {
  const source = readFileSync(new URL('../src/contract.ts', import.meta.url), 'utf8');
  const membersOf = (name: string) => {
    const body =
      new RegExp(`export interface ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(source)?.[1] ?? '';
    return [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => String(m[1])).sort();
  };

  it('has a variant for every member of TotalsQuery', () => {
    expect(membersOf('TotalsQuery')).toContain('thenBy');
    expect(Object.keys(VARIANTS).sort()).toEqual(membersOf('TotalsQuery'));
  });

  it('has a variant for every member of the scope of a query', () => {
    const picked = /export type QueryScope = Pick<Scope, ([^>]*)>/.exec(source)?.[1] ?? '';
    const members = [...picked.matchAll(/'(\w+)'/g)].map((m) => String(m[1])).sort();
    const varied = (VARIANTS.scope ?? []).flatMap(([q]) => Object.keys(q.scope ?? {})).sort();
    expect(members).toContain('page');
    expect(varied).toEqual(members);
  });

  it('knows the only option of a total: `fresh`, which never takes from the memory', () => {
    // Another option that changes the answer belongs in the key, with a case here.
    expect(membersOf('TotalsOptions')).toEqual(['fresh']);
  });

  it.each(Object.entries(VARIANTS))('differs with %s', async (_member, pairs) => {
    for (const [one, two] of pairs) {
      expect(await keyOf(one)).toBe(await keyOf(structuredClone(one)));
      expect(await keyOf(one), JSON.stringify(two)).not.toBe(await keyOf(two));
    }
  });

  it('differs with the tenant, the version, the read rule and the hidden fields', async () => {
    const own = policy({ read: { allow: true, when: isVar('ownerId', 'user.id') } });
    const base = await keyOf(BASE);
    expect(await keyOf(BASE, { userId: newId() })).toBe(base);
    expect(await keyOf(BASE, { tenantId: newId() })).not.toBe(base);
    expect(await keyOf(BASE, { version: 2 })).not.toBe(base);
    expect(await keyOf(BASE, { policy: policy({ hidden: [f('money')] }) })).not.toBe(base);
    expect(await keyOf(BASE, { policy: own })).not.toBe(base);
    expect(await keyOf(BASE, { policy: own, userId: newId() })).not.toBe(
      await keyOf(BASE, { policy: own }),
    );
  });

  it('differs with the moment when the query names it, and only then', async () => {
    const now = { ...BASE, filter: isVar(f('date_time'), 'now') };
    const later = { now: new Date(NOW.getTime() + 1) };
    expect(await keyOf(now, later)).not.toBe(await keyOf(now));
    expect(await keyOf(BASE, later)).toBe(await keyOf(BASE));
  });

  it('holds every part of the statement, one added later too', () => {
    const ctx = { db: {}, schema, policy: policy(), actor: { userId: USER }, now: () => NOW };
    const access = readAccess(ctx as unknown as StoreContext, type);
    const parts = { measures: [], key: null, key2: null, params: [], where: [], columns: [] };
    const key = (p: object) => totalsKey(TENANT, type, access, p as typeof parts, false, 1);
    expect(key({ ...parts, added: 1 })).not.toBe(key(parts));
    expect(key({ ...parts, added: 1 })).not.toBe(key({ ...parts, added: 2 }));
  });
});
