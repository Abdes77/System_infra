// Option ids with dots in the record store (docs/contracts/records.md §3.2, T18LS04a), on `json`
// and `table` storage: an option id is a value and never a path, so records are created, filtered,
// sorted, totalled, ruled and numbered by the whole id. Each case has a tenant of its own.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type ExprNode,
  type FieldDef,
  type RecordRuleDef,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { schemaIssues } from '../../src/model/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';

type Storage = 'json' | 'table';
const actor = { userId: newId(), staffId: null, requestId: 'test.option-dots' };

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});
async function world(): Promise<{ tenant: TestTenant; db: TenantDb }> {
  const tenant = await createTestTenant();
  tenants.push(tenant);
  return { tenant, db: getTenantDb(tenant.tenantId) };
}

const fieldOf = (type: RecordTypeDef, key: string): string =>
  (type.fields.find((f) => f.key === key) as FieldDef).id;

/** The sample type of `storage` with these options on `choice` and `multi_choice`. */
function schemaWith(
  storage: Storage,
  options: string[],
  more: { fields?: FieldDef[]; rules?: RecordRuleDef[] } = {},
): { schema: SchemaView; type: RecordTypeDef } {
  const types = sampleSchema().types.map((t): RecordTypeDef => {
    if (t.storage !== storage) return t;
    const fields = t.fields.map((f) =>
      f.options ? { ...f, options: options.map((id) => ({ id })) } : f,
    );
    return {
      ...t,
      fields: [...fields, ...(more.fields ?? [])],
      ...(more.rules ? { rules: more.rules } : {}),
    };
  });
  const schema = { types };
  expect(schemaIssues(schema)).toEqual([]);
  return { schema, type: types.find((t) => t.storage === storage) as RecordTypeDef };
}

/** The operands of a list operator. */
const anyOf = (...ids: string[]) => ids.map((value) => ({ value }));

async function issuesOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e instanceof ValidationError ? e.issues : e;
  }
  return 'no error was thrown';
}

describe.each(['json', 'table'] as const)('dotted option ids on %s storage', (storage) => {
  // Not in alphabetical order, so that an order by text and an order by option differ. `bs` is a
  // prefix of the others: a reader of paths would mix them up.
  const LINES = ['pl.revenue', 'bs.assets.cash', 'bs', 'bs.assets.tangible'];

  async function filled() {
    const { db } = await world();
    const { schema, type } = schemaWith(storage, LINES);
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const [text, line, many, number] = ['text', 'choice', 'multi_choice', 'number'].map((k) =>
      fieldOf(type, k),
    ) as [string, string, string, string];
    const rows: [string, string | null, string[] | null, number][] = [
      ['one', 'bs.assets.cash', ['bs.assets.cash', 'pl.revenue'], 1],
      ['two', 'bs', ['bs'], 2],
      ['three', 'bs.assets.cash', ['bs.assets.tangible'], 4],
      ['four', 'pl.revenue', null, 8],
      ['five', null, null, 16],
      ['six', 'bs.assets.tangible', ['bs', 'bs.assets.cash'], 32],
    ];
    const ids: string[] = [];
    for (const [t, l, m, n] of rows) {
      const values = { [text]: t, [line]: l, [many]: m, [number]: n };
      ids.push((await store.create(type.id, { values })).id);
    }
    const names = async (root: ExprNode) =>
      (await store.list({ typeId: type.id, filter: { v: 1, root } })).rows
        .map((r) => r.values[text])
        .sort();
    return { store, type, text, line, many, number, ids, names };
  }

  it('stores the id whole, changes it and refuses an id that is no option', async () => {
    const { store, type, line, many, ids } = await filled();
    const [first] = ids as [string];
    const row = await store.get(type.id, first);
    expect(row?.values[line]).toBe('bs.assets.cash');
    // A multiple choice is stored in the order of the options.
    expect(row?.values[many]).toEqual(['pl.revenue', 'bs.assets.cash']);
    const changed = await store.update(type.id, first, {
      expectedVersion: row?.version as number,
      values: { [line]: 'bs.assets.tangible' },
    });
    expect(changed.values[line]).toBe('bs.assets.tangible');
    for (const id of ['bs.assets', 'assets.cash', 'cash', 'bs.assets.cash.x']) {
      expect(await issuesOf(store.create(type.id, { values: { [line]: id } }))).toEqual([
        { path: line, code: 'unknown_option' },
      ]);
      expect(await issuesOf(store.create(type.id, { values: { [many]: ['bs', id] } }))).toEqual([
        { path: many, code: 'unknown_option' },
      ]);
    }
  });

  it('lists with a filter on the whole id', async () => {
    const { line, many, names } = await filled();
    const left = { field: line };
    expect(await names({ op: 'eq', left, right: { value: 'bs.assets.cash' } })).toEqual([
      'one',
      'three',
    ]);
    expect(await names({ op: 'eq', left, right: { value: 'bs' } })).toEqual(['two']);
    expect(await names({ op: 'eq', left, right: { value: 'bs.assets' } })).toEqual([]);
    expect(
      await names({ op: 'in', left, right: anyOf('pl.revenue', 'bs.assets.tangible') }),
    ).toEqual(['four', 'six']);
    expect(
      await names({ op: 'hasAny', left: { field: many }, right: anyOf('bs.assets.cash') }),
    ).toEqual(['one', 'six']);
    expect(
      await names({
        op: 'hasAll',
        left: { field: many },
        right: anyOf('bs.assets.cash', 'bs'),
      }),
    ).toEqual(['six']);
  });

  it('sorts by the order of the options, page after page', async () => {
    const { store, type, text, line } = await filled();
    const seen: unknown[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.list({
        typeId: type.id,
        sort: [
          { field: line, dir: 'asc' },
          { field: text, dir: 'asc' },
        ],
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      seen.push(...page.rows.map((r) => r.values[text]));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(['four', 'one', 'three', 'two', 'six', 'five']);
  });

  it('totals grouped by the field: one group per id, in the order of the options', async () => {
    const { store, type, line, number } = await filled();
    const measures = [{ fn: 'count' as const }, { fn: 'sum' as const, field: number }];
    const groups = [
      { key: 'pl.revenue', values: [1, 8] },
      { key: 'bs.assets.cash', values: [2, 5] },
      { key: 'bs', values: [1, 2] },
      { key: 'bs.assets.tangible', values: [1, 32] },
      { key: null, values: [1, 16] },
    ];
    expect(await store.totals({ typeId: type.id, groupBy: { field: line }, measures })).toEqual({
      groups,
      truncated: false,
    });
  });

  it('a rule compares with the whole id', async () => {
    const { db } = await world();
    const rule = { id: newId(), check: 'choice <> "bs.assets.cash"', message: { en: 'No' } };
    const { schema, type } = schemaWith(storage, LINES, { rules: [rule] });
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const line = fieldOf(type, 'choice');
    const make = (id: string) => store.create(type.id, { values: { [line]: id } });
    expect(await issuesOf(make('bs.assets.cash'))).toMatchObject([
      { code: 'rule_failed', ruleId: rule.id },
    ]);
    expect((await make('bs.assets.tangible')).values[line]).toBe('bs.assets.tangible');
    expect((await make('bs')).values[line]).toBe('bs');
  });

  it('a number pattern counts one series per dotted option and one for none', async () => {
    const { tenant, db } = await world();
    const longest = `z.${'y'.repeat(62)}`;
    const inv: FieldDef = {
      id: newId(),
      key: 'inv',
      type: 'text',
      autoNumber: {
        pattern: '{YYYY}{MM}-{seq:3}',
        dateFieldId: fieldOf(schemaWith(storage, ['a']).type, 'date'),
        perFieldId: fieldOf(schemaWith(storage, ['a']).type, 'choice'),
      },
    };
    const { schema, type } = schemaWith(storage, ['a.b', 'a.c', 'a', longest], { fields: [inv] });
    const store = createRecordStore({ db, schema, policy: systemPolicy(), actor });
    const [date, line] = [fieldOf(type, 'date'), fieldOf(type, 'choice')];
    const make = async (id: string | null) =>
      (await store.create(type.id, { values: { [date]: '2026-05-05', [line]: id } })).values[
        inv.id
      ];
    // Three series, each from 1, whatever the others did in between.
    expect(await make('a.b')).toBe('202605-001');
    expect(await make('a.c')).toBe('202605-001');
    expect(await make(null)).toBe('202605-001');
    expect(await make('a.b')).toBe('202605-002');
    expect(await make('a.b')).toBe('202605-003');
    expect(await make('a.c')).toBe('202605-002');
    expect(await make(null)).toBe('202605-002');
    // The part before the dot is an option of its own, and the longest id fits the scope.
    expect(await make('a')).toBe('202605-001');
    expect(await make(longest)).toBe('202605-001');

    const rows = await withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const found = await c.query<{ scope: string; n: number }>(
        `select scope, next_value::int as n from tenant.record_counter_scopes
          where field_id = $1::uuid`,
        [inv.id],
      );
      await c.query('commit');
      return found;
    });
    expect(Object.fromEntries(rows.map((r) => [r.scope, r.n]))).toEqual({
      '2026-05|a.b': 4,
      '2026-05|a.c': 3,
      '2026-05|': 3,
      '2026-05|a': 2,
      [`2026-05|${longest}`]: 2,
    });
  });
});
