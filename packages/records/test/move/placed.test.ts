// TS10BS14a: the record store serves a json type whose records moved to a generated table of their own
// from that table, and answers as before the move (docs/contracts/records.md §1.10; docs/design/part-33.md
// 2.1, 2.9). On the target `moved` (support.ts). Unless a case says otherwise, the rows left in the
// shared table are deleted right after the move, so a path that misses the type's own table finds
// nothing and fails.
import { getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { endReportingPools, reportingStandInEnv, setReportingProbeForTests } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formulaHash, plansOf } from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  type AuditDetailInput,
  applyDeleteRules,
  auditDetailsFor,
  createRecordStore,
  createTotalsMemory,
  type Expr,
  FIELD_TYPES,
  type FieldDef,
  type FieldValue,
  fillNumbers,
  type ListQuery,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  recalcComputed,
  reconcileComputed,
  setRecordOwner,
  type TotalsQuery,
  tsQueryText,
  type Values,
} from '../../src/index.ts';
import { copyBack, digestRange, movePair } from '../../src/move/sql.ts';
import { fieldSql } from '../../src/sql/field-sql.ts';
import { compileRule } from '../../src/store/condition.ts';
import { rowColumns, tableOf } from '../../src/store/get.ts';
import { isMoving, placedType } from '../../src/store/placement.ts';
import { checkMembers } from '../../src/store/rollup/index.ts';
import { columnOfField, rowValues } from '../../src/store/row-values.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';
import {
  buildAll,
  definition,
  horizonPast,
  rollupOf,
  runPass,
  startRollup,
} from '../rollup/support.ts';
import { write } from './sql-support.ts';
import {
  asMigrator,
  cleanUpAfterAll,
  cmp,
  col,
  depsOf,
  emptyShared,
  expr,
  fid,
  fillIndex,
  forceState,
  jsonType,
  moveType,
  newTenant,
  planTable,
  rawRows,
  rules,
  SHARED,
  sampleWith,
  setState,
  storeOf,
  targetOf,
  through,
  USER,
  vals,
  when,
} from './support.ts';

cleanUpAfterAll();

const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
/** The name in `tenant."<name>"`, as `tableOf` writes a table. */
const tableOfNow = (sql: string): string => sql.replace(/^tenant\."|"$/g, '');
const idsOf = (rows: readonly RecordRow[]): string[] => rows.map((r) => r.id);
const listed = async (store: RecordStore, q: ListQuery): Promise<string[]> =>
  idsOf((await store.list(q)).rows).sort();
/** `n` ids in order. */
const orderedIds = (n: number): string[] => Array.from({ length: n }, () => newId()).sort();

/** What a refusal says, as plain data; the answer when there is none. */
async function outcome(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return { answer: (await run()) ?? null };
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    // A database error is a fault of the code under test, never an answer.
    if (e.name === 'PostgresError') throw e;
    return { refused: e.name, ...e };
  }
}

/** Every page of a list, `limit` rows each. */
async function walk(store: RecordStore, q: ListQuery): Promise<RecordRow[]> {
  const rows: RecordRow[] = [];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<RecordStore['list']>> = await store.list({
      ...q,
      ...(cursor ? { cursor } : {}),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null && rows.length < 500);
  return rows;
}

// ---------- the type itself ----------

describe('placedType', () => {
  const type = sampleWith([['note', 'text']]);
  const typed = sampleSchema().types.find((t) => t.storage === 'table') as RecordTypeDef;
  const NOTE = fid(type, 'note');

  it('outside a transaction and without a placement the type is the same object', async () => {
    expect(placedType(type)).toBe(type);
    expect(placedType(typed)).toBe(typed);
    expect(() => isMoving(type.id)).toThrow('no tenant transaction');
    const db = await newTenant();
    const inside = () =>
      db.read(async () => [placedType(type), placedType(typed), isMoving(type.id)] as const);
    const same = async (moving: boolean) => {
      const [a, b, now] = await inside();
      expect(a).toBe(type);
      expect(b).toBe(typed);
      expect(now).toBe(moving);
    };
    await same(false);
    const table = await planTable(db, type, [NOTE]);
    await same(false);
    for (const state of ['copying', 'ready', 'switching']) {
      await setState(db, type, state);
      await same(state === 'switching');
    }

    await setState(db, type, 'moved');
    const [placed, other, moving] = await inside();
    expect(other).toBe(typed);
    expect(moving).toBe(false);
    expect(placed).toEqual(targetOf(type, table, [NOTE]));
    expect(placed.fields.find((f) => f.id === NOTE)).toBe(type.fields.at(-1));
    // Kept for the revision of the placement, and the answer placed again is the answer.
    expect((await inside())[0]).toBe(placed);
    await db.read(async () => expect(placedType(placed)).toBe(placed));
    // What a reader sees, without a hidden field, is placed alike and stays without it.
    await db.read(async () => {
      const visible = { ...type, fields: type.fields.slice(1) };
      expect(placedType(visible)).toEqual({ ...placed, fields: placed.fields.slice(1) });
    });
    // The configured type was not touched, and outside the transaction it is what it was.
    expect(type.storage).toBe('json');
    expect(placedType(type)).toBe(type);

    // A new revision of the placement is another answer.
    await asMigrator(db, (c) =>
      c.query(
        `update tenant.record_type_columns set index_state = index_state where type_id = $1::uuid`,
        [type.id],
      ),
    );
    const [again] = await inside();
    expect(again).not.toBe(placed);
    expect(again).toEqual(placed);
    await setState(db, type, 'reverting');
    const [reverting, , back] = await inside();
    expect(reverting).toEqual(placed);
    expect(back).toBe(true);
  }, 60_000);

  it('the builders and the write mapping see the placed type inside the transaction only', async () => {
    const db = await newTenant();
    const table = await moveType(db, type, { leaveOut: [NOTE] });
    const TEXT = type.fields[0] as FieldDef;
    const LONG = type.fields.find((f) => f.key === 'long_text') as FieldDef;
    const MONEY = type.fields.find((f) => f.key === 'money') as FieldDef;
    expect(fieldSql(type, TEXT.id).sql).toBe(`(r.data->>'${TEXT.id}')`);
    expect(columnOfField(type, TEXT)).toBeNull();
    await db.read(async () => {
      expect(tableOf(type)).toBe(`tenant."${table}"`);
      expect(fieldSql(type, TEXT.id).sql).toBe(`r."${col(type, 'text')}"`);
      expect(fieldSql(type, LONG.id).sql).toBe(`r."${col(type, 'long_text')}"`);
      expect(fieldSql(type, MONEY.id).currencySql).toBe(`r."${col(type, 'money')}_currency"`);
      expect(fieldSql(type, NOTE).sql).toBe(`(r.extra->>'${NOTE}')`);
      expect(rowColumns(type)).not.toMatch(/r\.data/);
      expect(columnOfField(type, TEXT)).toBe(col(type, 'text'));
      expect(columnOfField(placedType(type), TEXT)).toBe(col(type, 'text'));
      // Also in the split layout a moved long text goes to its column.
      const patch = { [LONG.id]: 'long', [NOTE]: 'n', [TEXT.id]: null };
      expect(rowValues(type, patch, true)).toEqual({
        columns: [
          { column: col(type, 'long_text'), cast: 'text', value: 'long' },
          { column: col(type, 'text'), cast: 'text', value: null },
        ],
        // A write takes the key of a field with a live column out of `extra` (TS10BS23).
        json: { [NOTE]: 'n', [LONG.id]: null, [TEXT.id]: null },
        jsonColumn: 'extra',
        long: {},
        cleared: [],
      });
    });
  }, 60_000);
});

// ---------- the same answers ----------

const [ALICE, BOB] = [newId(), newId()];
const [UNIT, UNIT2, COMPANY] = [newId(), newId(), newId()];
const FILES = [newId(), newId()];

/** A type with every field type, a computed field, a unique one and one that gets no column. */
const other = jsonType('other', [['name', 'text']]);
const every = sampleWith(
  [
    ['others', 'multiReference', { targetTypeId: other.id }],
    ['files', 'attachment'],
    ['unit', 'orgUnit'],
    ['company', 'legalEntity'],
    ['double', 'number', { computed: { formula: 'number * 2' } }],
    ['code', 'text', { unique: true }],
    ['loose', 'text'],
    ['loose_number', 'number'],
  ],
  ['number', 'choice', 'email', 'unit'],
);
const LOOSE = [fid(every, 'loose'), fid(every, 'loose_number')];
const RAW = orderedIds(8);
const MADE = orderedIds(4);
const OTHERS = orderedIds(2);

/** The records as they are before the move: raw rows with fixed times, then some through the store. */
async function seedEvery(db: TenantDb): Promise<void> {
  const schema = { types: [every, other] };
  await asMigrator(db, async (c) => {
    for (const id of [UNIT, UNIT2]) {
      await c.query(
        `insert into tenant.org_units (tenant_id, id, parent_id, kind, name)
         values ($1::uuid, $2::uuid, null, 'branch', '{"en":"Unit"}'::jsonb)`,
        [db.tenantId, id],
      );
    }
    await c.query(
      `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency)
       values ($1::uuid, $2::uuid, 'ACME', 'Acme', 'EUR')`,
      [db.tenantId, COMPANY],
    );
    const double = fid(every, 'double');
    await c.query(
      `insert into tenant.computed_fields (tenant_id, field_id, type_id, formula_hash, state)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'ready')`,
      [db.tenantId, double, every.id, formulaHash(plansOf(schema), double)],
    );
    await c.query(
      `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state)
       values ($1::uuid, $2::uuid, $3::uuid, 'active')`,
      [db.tenantId, fid(every, 'code'), every.id],
    );
  });
  const store = storeOf(db, schema.types);
  for (const [i, id] of OTHERS.entries()) {
    await store.create(other.id, { id, values: vals(other, { name: `other ${i}` }) });
  }
  const at = (i: number, ms = 0) =>
    new Date(Date.UTC(2026, i % 3, 3 + i, 4, 5, 6, ms)).toISOString();
  for (const [i, id] of RAW.entries()) {
    const full = {
      text: ['alpha one', 'Älpha two', 'beta', '', 'alpha one', 'z%_', 'Beta', 'gone'][i],
      long_text: `a long text ${i}\nof two lines "quoted" \\ ${'x'.repeat(i)}`,
      number: [1, -2.5, 1e21, 0, 12.25, 3, 1e-7, 9][i],
      money: { amount: (i - 3) * 1050, currency: i % 2 ? 'EUR' : 'USD' },
      date: ['0001-01-01', '2026-02-28', '9999-12-31', '2026-02-01', '2026-03-05'][i % 5],
      date_time: at(i, 7 * i),
      boolean: i % 2 === 0,
      choice: ['todo', 'doing', 'done'][i % 3],
      multi_choice: [['red'], ['red', 'blue'], ['green', 'blue']][i % 3],
      reference: OTHERS[i % 2],
      user: i % 2 ? ALICE : BOB,
      email: `p${i % 3}@example.test`,
      phone: `+3160000000${i}`,
      url: `https://example.test/${i}?q=a%20b`,
      others: i % 2 ? OTHERS : [OTHERS[0]],
      files: i % 2 ? FILES : [FILES[1]],
      unit: i % 3 ? UNIT : UNIT2,
      company: COMPANY,
      double: [2, -5, 2e21, 0, 24.5, 6, 2e-7, 18][i],
      loose: `loose ${i % 2}`,
      loose_number: i * 1.5,
    };
    // Number 5 has only a few values, number 6 none.
    const some = i === 6 ? {} : i === 5 ? { text: full.text, unit: UNIT, loose: 'alone' } : full;
    await insertRawRecord(db, every.id, vals(every, some), {
      id,
      schema,
      ownerId: i % 2 ? USER : ALICE,
      createdBy: USER,
      updatedBy: i % 2 ? null : BOB,
      createdAt: at(i),
      updatedAt: at(i + 1, 123),
      version: i + 1,
      ...(i === 7 ? { deletedAt: at(9) } : {}),
    });
  }
  for (const [i, id] of MADE.slice(0, 2).entries()) {
    const values = vals(every, {
      text: `alpha made ${i}`,
      long_text: `made long ${i}`,
      number: 40 + i,
      money: { amount: 5, currency: 'EUR' },
      choice: 'done',
      others: OTHERS,
      reference: OTHERS[0],
      code: `C-${i}`,
      loose: 'made',
    });
    await store.create(every.id, { id, values });
  }
  await store.update(every.id, MADE[0] as string, {
    expectedVersion: 1,
    values: vals(every, { long_text: 'changed long', number: 41.5, loose: 'changed' }),
  });
  await fillIndex(db, schema);
}

/** Reads everything of the type; hides one field of each place a value can be in. */
const HIDDEN = ['number', 'long_text', 'money', 'loose'].map((key) => fid(every, key));
const POLICIES: Record<string, AccessPolicy> = {
  all: { types: { [every.id]: rules(), [other.id]: rules() } },
  narrowed: {
    types: {
      [every.id]: rules({
        read: when({
          op: 'or',
          args: [
            cmp('eq', 'ownerId', ALICE),
            cmp('gt', fid(every, 'number'), 2),
            cmp('contains', fid(every, 'loose'), 'ALO'),
          ],
        }),
        update: when(cmp('eq', fid(every, 'boolean'), true)),
        actions: { export: when(cmp('startsWith', fid(every, 'text'), 'alp')) },
        hidden: HIDDEN,
      }),
      [other.id]: rules(),
    },
  },
};

/** What every reading method of the store answers about the records, under both policies. */
async function answers(db: TenantDb): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const typeId = every.id;
  const ids = [...RAW, ...MADE, newId()];
  const sample = (key: string, type: string): FieldValue => {
    const known: Record<string, FieldValue> = {
      text: 'alpha one',
      long_text: 'a long text 1',
      number: 12.25,
      money: { amount: -2100, currency: 'EUR' },
      date: '2026-02-28',
      date_time: '2026-02-04T04:05:06.007Z',
      boolean: true,
      choice: 'done',
      multi_choice: ['red', 'blue'],
      reference: OTHERS[0] as string,
      user: ALICE,
      email: 'p1@example.test',
      phone: '+31600000001',
      url: 'https://example.test/1?q=a%20b',
      others: OTHERS,
      files: FILES,
      unit: UNIT,
      company: COMPANY,
      double: 24.5,
      code: 'C-1',
      loose: 'loose 1',
      loose_number: 1.5,
    };
    const value = known[key];
    if (value === undefined) throw new Error(`no sample for ${key} (${type})`);
    return value;
  };
  for (const [name, policy] of Object.entries(POLICIES)) {
    const store = storeOf(db, [every, other], policy);
    const put = async (what: string, run: () => Promise<unknown>) => {
      out[`${name}: ${what}`] = json(await outcome(run));
    };
    const rowsBy = (q: Omit<ListQuery, 'typeId'>) => () => walk(store, { typeId, limit: 3, ...q });
    await put('list', rowsBy({}));
    await put('list export', rowsBy({ action: 'export' }));
    const nodes: [string, unknown][] = [];
    for (const field of every.fields) {
      const info = FIELD_TYPES[field.type];
      const value = sample(field.key, field.type);
      for (const op of info.ops) {
        const right =
          op === 'in'
            ? [{ value }]
            : op === 'hasAny' || op === 'hasAll'
              ? (value as string[]).map((v) => ({ value: v }))
              : {
                  value:
                    op === 'contains' || op === 'startsWith' ? String(value).slice(0, 5) : value,
                };
        nodes.push([`${field.key} ${op}`, { op, left: { field: field.id }, right }]);
      }
      nodes.push([`${field.key} empty`, { op: 'empty', arg: { field: field.id } }]);
      if (!info.sortable) continue;
      for (const dir of ['asc', 'desc'] as const) {
        const sort = [{ field: field.id, dir }];
        await put(`sort ${field.key} ${dir}`, rowsBy({ sort }));
        await put(`sort ${field.key} ${dir} export`, rowsBy({ sort, action: 'export' }));
      }
    }
    for (const [what, root] of nodes) {
      const filter = expr(root) as Expr;
      await put(`filter ${what}`, rowsBy({ filter }));
      await put(`filter ${what} export`, rowsBy({ filter, action: 'export' }));
      await put(`count ${what}`, () =>
        store.totals({ typeId, filter, measures: [{ fn: 'count' }] }),
      );
    }
    const measures: TotalsQuery['measures'] = [{ fn: 'count' }];
    for (const field of every.fields) {
      if (!FIELD_TYPES[field.type].totalable || (name !== 'all' && HIDDEN.includes(field.id)))
        continue;
      measures.push({ fn: 'sum', field: field.id }, { fn: 'avg', field: field.id });
    }
    await put('totals', () => store.totals({ typeId, measures, moneyCounts: true }));
    for (const field of every.fields) {
      const info = FIELD_TYPES[field.type];
      const by = info.groupable ? [{ field: field.id }] : [];
      const periods = info.periods
        ? (['day', 'month'] as const).map((period) => ({ field: field.id, period }))
        : [];
      for (const groupBy of [...by, ...periods]) {
        const thenBy = { field: fid(every, 'choice') };
        const what = `${field.key} ${'period' in groupBy ? groupBy.period : ''}`;
        await put(`totals by ${what}`, () => store.totals({ typeId, groupBy, measures }));
        if (field.key === 'choice') continue;
        await put(`totals by ${what} and choice`, () =>
          store.totals({ typeId, groupBy, thenBy, measures }),
        );
      }
    }
    await put('getMany', () => store.getMany(typeId, ids));
    await put('labels', () => store.labels(typeId, ids));
    // As `records.search`: the index names the candidates, the store reads them.
    await put('search', async () => {
      const found = await db.read((tx) =>
        tx.query<{ id: string }>(
          `select record_id::text as id from tenant.search_index
            where tenant_id = $1::uuid and type_id = $2::uuid and tsv @@ to_tsquery('simple', $3)
            order by record_id`,
          [tx.tenantId, typeId, tsQueryText(['alpha', 'mad'])],
        ),
      );
      return store.getMany(
        typeId,
        found.map((r) => r.id),
      );
    });
    for (const [i, id] of ids.entries()) {
      await put(`get ${i}`, () => store.get(typeId, id));
      await put(`history ${i}`, () => store.history(typeId, id));
      for (const action of ['read', 'update', 'delete', 'export', 'approve']) {
        await put(`allows ${action} ${i}`, () => store.allows(typeId, action, id));
      }
    }
    await put('audit details', () => {
      const changes = Object.fromEntries(every.fields.map((f) => [f.id, [null, 'x']]));
      const entries = ids.map(
        (objectId): AuditDetailInput => ({
          objectKind: 'record',
          objectId,
          detail: { typeId, version: 1, changes },
        }),
      );
      return auditDetailsFor(depsOf(db, [every, other], policy), entries);
    });
  }
  return out;
}

/** Saves on the same records, one after another, and what each answers. */
async function writes(db: TenantDb): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const typeId = every.id;
  const [first, , third, fourth] = MADE as [string, string, string, string];
  for (const [name, policy] of Object.entries(POLICIES)) {
    const store = storeOf(db, [every, other], policy);
    const put = async (what: string, run: () => Promise<unknown>) => {
      out[`${name}: ${what}`] = json(await outcome(run));
    };
    const id = name === 'all' ? third : fourth;
    const save = (what: string, on: string, expectedVersion: number, values: object) =>
      put(what, () =>
        store.update(typeId, on, { expectedVersion, values: vals(every, { ...values }) }),
      );
    await put('create', () =>
      store.create(typeId, {
        id,
        values: vals(every, {
          text: `alpha new ${name}`,
          long_text: 'long',
          number: 7.5,
          money: { amount: 99, currency: 'USD' },
          date: '2026-05-05',
          date_time: '2026-05-05T05:05:05.555Z',
          boolean: true,
          choice: 'doing',
          multi_choice: ['green'],
          reference: OTHERS[1],
          user: ALICE,
          email: 'new@example.test',
          phone: '+31611111111',
          url: 'https://example.test/new',
          others: OTHERS,
          unit: UNIT,
          company: COMPANY,
          code: `N-${name}`,
          loose: 'loose new',
          loose_number: 0.5,
        }),
      }),
    );
    await put('create again', () => store.create(typeId, { id, values: {} }));
    await put('create with a code that is taken', () =>
      store.create(typeId, { values: vals(every, { code: 'c-1' }) }),
    );
    await save('clear', id, 1, { long_text: null, money: null, multi_choice: null, loose: null });
    await save('set', id, 2, {
      long_text: 'again',
      number: 8,
      money: { amount: 1, currency: 'EUR' },
    });
    // A merge, a clash, a stale version, a value of nothing, another caller's record.
    await save('merge', id, 2, { text: 'alpha merged', loose_number: 4 });
    await save('clash', id, 1, { long_text: 'theirs' });
    await save('from no version', id, 99, { text: 'x' });
    await save('a raw row', RAW[2] as string, 3, { long_text: 'raw', date: null, loose: 'r' });
    await save('an empty row', RAW[6] as string, 7, { boolean: true, email: 'e@example.test' });
    await save('a deleted row', RAW[7] as string, 8, { text: 'x' });
    await put('remove', () =>
      store.remove(typeId, id, { expectedVersion: name === 'all' ? 4 : 1 }),
    );
    await put('remove a stale one', () => store.remove(typeId, first, { expectedVersion: 1 }));
  }
  // The code of the record that was removed may be used again.
  await outcome(() =>
    storeOf(db, [every, other]).create(typeId, {
      id: newId(),
      values: vals(every, { code: 'N-all' }),
    }),
  ).then((r) => {
    out['the code of a removed record'] = r !== null && typeof r === 'object' && 'answer' in r;
  });
  return out;
}

/** Without the times of this run: two tenants are written one after the other. */
const withoutNow = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value, (key, v) =>
      ['createdAt', 'updatedAt', 'at'].includes(key) && typeof v === 'string' && v > '2026-07'
        ? 'now'
        : v,
    ),
  );

describe('a moved type and the store', () => {
  it('every method answers the same before and after the move', async () => {
    // Every field type there is, on the type of this case.
    expect(new Set(every.fields.map((f) => f.type))).toEqual(new Set(Object.keys(FIELD_TYPES)));
    const db = await newTenant();
    const twin = await newTenant();
    await seedEvery(db);
    await seedEvery(twin);
    const before = await answers(db);
    const table = await moveType(db, every, { leaveOut: LOOSE });
    expect(await rawRows(db, every, SHARED)).toEqual([]);
    expect(await rawRows(db, every, table)).toHaveLength(10);
    expect(await answers(db)).toEqual(before);

    // The answers say something: each kind of value was found by a filter, and what is hidden is not.
    const rowsIn = (what: string) => (before[what] as { answer?: unknown[] }).answer?.length;
    for (const field of every.fields) {
      expect(
        rowsIn(`all: filter ${field.key} ${FIELD_TYPES[field.type].ops[0]}`),
        field.key,
      ).toBeGreaterThan(0);
    }
    expect(rowsIn('all: list')).toBe(9);
    expect(rowsIn('all: search')).toBe(2);
    expect(rowsIn('narrowed: list')).toBeLessThan(9);
    expect(before['narrowed: filter number eq']).toMatchObject({
      refused: 'ValidationError',
      issues: [{ path: 'filter', code: 'unknown_field' }],
    });

    // The same saves on the moved type and on its twin that never moved, and all reads after them.
    const wrote = withoutNow(await writes(db)) as Record<string, unknown>;
    expect(wrote).toEqual(withoutNow(await writes(twin)));
    expect(wrote).toMatchObject({
      'all: create': { answer: { version: 1 } },
      'all: create again': { issues: [{ code: 'id_taken' }] },
      'all: create with a code that is taken': { issues: [{ code: 'not_unique' }] },
      'all: merge': { answer: { version: 4 } },
      'all: clash': { refused: 'ConflictError' },
      'all: a raw row': { answer: { version: 4 } },
      'all: an empty row': { answer: { version: 8 } },
      'all: a deleted row': { refused: 'NotFoundError' },
      'all: remove': { answer: null },
      'the code of a removed record': true,
    });
    const later = withoutNow(await answers(db)) as Record<string, unknown>;
    const laterTwin = withoutNow(await answers(twin)) as Record<string, unknown>;
    // The last record of `writes` has an id of its own in each tenant.
    const known = new Set([...RAW, ...MADE]);
    const own = (value: unknown): unknown =>
      JSON.parse(
        JSON.stringify(value, (key, v) => (key === 'id' && !known.has(v as string) ? 'own' : v)),
      );
    expect(own(later)).toEqual(own(laterTwin));
    expect(await rawRows(db, every, SHARED)).toEqual([]);
  }, 180_000);

  it('writes go to the generated table and the shared table stays as it was', async () => {
    const type = sampleWith();
    const db = await newTenant();
    const store = storeOf(db, [type]);
    const id = (await store.create(type.id, { values: vals(type, { text: 'one', number: 1 }) })).id;
    const gone = (await store.create(type.id, { values: vals(type, { text: 'two' }) })).id;
    const table = await moveType(db, type, { empty: false });
    const shared = await rawRows(db, type, SHARED);
    expect(shared).toHaveLength(2);

    const made = await store.create(type.id, {
      values: vals(type, {
        text: 'three',
        long_text: 'long',
        money: { amount: 5, currency: 'EUR' },
      }),
    });
    await store.update(type.id, id, {
      expectedVersion: 1,
      values: vals(type, { text: null as never, long_text: 'late', number: 2 }),
    });
    await store.remove(type.id, gone, { expectedVersion: 1 });

    expect(await rawRows(db, type, SHARED)).toEqual(shared);
    const rows = new Map((await rawRows(db, type, table)).map((r) => [r.id, r]));
    expect(rows.size).toBe(3);
    expect(rows.get(made.id)).toMatchObject({
      version: 1,
      created_by: USER,
      [col(type, 'text')]: 'three',
      [col(type, 'long_text')]: 'long',
      [col(type, 'money')]: 5,
      [`${col(type, 'money')}_currency`]: 'EUR',
      extra: {},
    });
    expect(rows.get(id)).toMatchObject({
      version: 2,
      [col(type, 'text')]: null,
      [col(type, 'long_text')]: 'late',
      [col(type, 'number')]: 2,
      extra: {},
    });
    expect(rows.get(gone)).toMatchObject({ version: 2, deleted_at: expect.any(String) });
    // Another type of the tenant stays where it was.
    const plain = jsonType('plain', [['name', 'text']]);
    await storeOf(db, [type, plain]).create(plain.id, { values: vals(plain, { name: 'p' }) });
    expect(await rawRows(db, plain, SHARED)).toHaveLength(1);
  }, 60_000);

  it('a field without a column is read from and written to extra', async () => {
    const type = sampleWith([
      ['loose', 'text'],
      ['late', 'longText'],
      ['price', 'money'],
    ]);
    const leaveOut = ['loose', 'late', 'price'].map((key) => fid(type, key));
    const db = await newTenant();
    const store = storeOf(db, [type]);
    const eur = (amount: number) => ({ amount, currency: 'EUR' });
    const id = (
      await store.create(type.id, {
        values: vals(type, { text: 't', loose: 'a', late: 'long a', price: eur(1) }),
      })
    ).id;
    const table = await moveType(db, type, { leaveOut });
    const read = async () => (await store.get(type.id, id))?.values;
    expect(await read()).toEqual(
      vals(type, { text: 't', loose: 'a', late: 'long a', price: eur(1) }),
    );
    await store.update(type.id, id, {
      expectedVersion: 1,
      values: vals(type, { loose: 'b', late: 'long b', price: null as never }),
    });
    const [row] = await rawRows(db, type, table);
    expect(row).toMatchObject({
      [col(type, 'text')]: 't',
      extra: vals(type, { loose: 'b', late: 'long b' }),
    });
    expect(await read()).toEqual(vals(type, { text: 't', loose: 'b', late: 'long b' }));
    const found = (key: string, value: string) =>
      listed(store, { typeId: type.id, filter: expr(cmp('contains', fid(type, key), value)) });
    expect(await found('loose', 'B')).toEqual([id]);
    expect(await found('late', 'long b')).toEqual([id]);

    // A column that is added or being filled does not hold every value yet: `extra` answers.
    for (const state of ['added', 'filling']) {
      await asMigrator(db, async (c) => {
        // The phase makes the column before its row leaves `requested`.
        await c.query(
          `alter table tenant."${table}" add column if not exists ${col(type, 'loose')} text`,
        );
        await c.query(
          'delete from tenant.record_type_columns where type_id = $1::uuid and field_id = $2::uuid',
          [type.id, fid(type, 'loose')],
        );
        await c.query(
          `insert into tenant.record_type_columns (tenant_id, type_id, field_id, kind, state)
           values ($1::uuid, $2::uuid, $3::uuid, 'text', $4)`,
          [db.tenantId, type.id, fid(type, 'loose'), state],
        );
      });
      expect(await found('loose', 'B'), state).toEqual([id]);
      expect((await read())?.[fid(type, 'loose')], state).toBe('b');
    }
  }, 60_000);

  it('a hidden field stays hidden after the move', async () => {
    const type = sampleWith([['loose', 'text']]);
    const db = await newTenant();
    const values = vals(type, {
      text: 'secret',
      long_text: 'secret long',
      number: 1,
      money: { amount: 7, currency: 'EUR' },
      loose: 'secret loose',
      choice: 'todo',
    });
    const id = (await storeOf(db, [type]).create(type.id, { values })).id;
    await moveType(db, type, { leaveOut: [fid(type, 'loose')] });
    const hidden = ['text', 'long_text', 'money', 'loose'].map((key) => fid(type, key));
    const store = storeOf(db, [type], { types: { [type.id]: rules({ hidden }) } });
    const shown = vals(type, { number: 1, choice: 'todo' });
    expect((await store.get(type.id, id))?.values).toEqual(shown);
    expect((await store.getMany(type.id, [id]))[0]?.values).toEqual(shown);
    expect((await store.list({ typeId: type.id })).rows[0]?.values).toEqual(shown);
    expect(await store.labels(type.id, [id])).toEqual({ [id]: '' });
    expect((await store.history(type.id, id)).entries[0]?.changes).toEqual({
      [fid(type, 'number')]: [null, 1],
      [fid(type, 'choice')]: [null, 'todo'],
    });
    for (const field of hidden) {
      const refused = { issues: [expect.objectContaining({ code: 'unknown_field' })] };
      const filter = expr({ op: 'empty', arg: { field } });
      await expect(store.list({ typeId: type.id, filter })).rejects.toMatchObject(refused);
      await expect(
        store.list({ typeId: type.id, sort: [{ field, dir: 'asc' }] }),
      ).rejects.toMatchObject(refused);
      await expect(
        store.totals({ typeId: type.id, groupBy: { field }, measures: [{ fn: 'count' }] }),
      ).rejects.toMatchObject(refused);
    }
    // A save of the reader neither shows nor changes what is hidden from them.
    const saved = await store.update(type.id, id, {
      expectedVersion: 1,
      values: vals(type, { number: 2, text: 'mine', loose: 'mine' }),
    });
    expect(saved.values).toEqual({ ...shown, [fid(type, 'number')]: 2 });
    expect((await storeOf(db, [type]).get(type.id, id))?.values).toEqual({
      ...values,
      [fid(type, 'number')]: 2,
    });
  }, 60_000);

  it('a type moving back is still read from its own table', async () => {
    const type = sampleWith();
    const db = await newTenant();
    const store = storeOf(db, [type]);
    const id = (await store.create(type.id, { values: vals(type, { text: 'old', number: 1 }) })).id;
    const table = await moveType(db, type, { empty: false });
    // The rows left in the shared table are older than those of the type's own.
    await store.update(type.id, id, { expectedVersion: 1, values: vals(type, { text: 'new' }) });
    const target = targetOf(type, table);
    const digests = () =>
      db.read(async (tx) => digestRange(tx, await movePair(tx, type, target), null, 10));
    await setState(db, type, 'reverting');
    const read = async () => {
      expect((await store.get(type.id, id))?.values[fid(type, 'text')]).toBe('new');
      const filter = expr(cmp('eq', fid(type, 'text'), 'new'));
      expect(await listed(store, { typeId: type.id, filter })).toEqual([id]);
    };
    await read();
    // The two sides of a move are the two tables, whatever the state: the copy back changes the
    // shared table, not the type's own.
    const own = await rawRows(db, type, table);
    const { source, target: there } = await digests();
    expect(source.sum).not.toBe(there.sum);
    const migrator = getTenantDb(db.tenantId, 'migrator');
    const back = await write(migrator, async (tx) =>
      copyBack(tx, await movePair(tx, type, target), null, 10),
    );
    expect(back).toEqual([id]);
    expect(await rawRows(db, type, SHARED)).toEqual([
      expect.objectContaining({ id, version: 2, data: vals(type, { text: 'new', number: 1 }) }),
    ]);
    expect(await rawRows(db, type, table)).toEqual(own);
    const same = await digests();
    expect(same.source).toEqual(same.target);
    await read();
    // Back in the shared table: the configured type again.
    await setState(db, type, 'reverted');
    await read();
    await store.update(type.id, id, {
      expectedVersion: 2,
      values: vals(type, { text: 'new', number: 5 }),
    });
    expect(await rawRows(db, type, table)).toEqual(own);
    expect((await rawRows(db, type, SHARED))[0]).toMatchObject({ version: 3 });
  }, 60_000);

  it('two tenants with one type id each read their own table', async () => {
    const type = sampleWith();
    const [a, b, c] = [await newTenant(), await newTenant(), await newTenant()];
    const id = newId();
    for (const [name, db] of Object.entries({ a, b, c })) {
      await storeOf(db, [type]).create(type.id, { id, values: vals(type, { text: `of ${name}` }) });
    }
    const [tableA, tableB] = [await moveType(a, type), await moveType(b, type)];
    expect(tableA).not.toBe(tableB);
    // The same type object for all three: nothing kept for one tenant answers another.
    const textIn = async (db: TenantDb) =>
      (await storeOf(db, [type]).list({ typeId: type.id })).rows.map(
        (r) => r.values[fid(type, 'text')],
      );
    for (let round = 0; round < 2; round++) {
      expect(await Promise.all([a, b, c].map(textIn))).toEqual([['of a'], ['of b'], ['of c']]);
    }
    await storeOf(a, [type]).update(type.id, id, {
      expectedVersion: 1,
      values: vals(type, { text: 'of a again' }),
    });
    expect(await Promise.all([a, b, c].map(textIn))).toEqual([['of a again'], ['of b'], ['of c']]);
    expect(await rawRows(b, type, tableA)).toEqual([]);
  }, 60_000);

  it('a placement forged to name the table of another tenant shows and changes nothing of that tenant', async () => {
    // TS10BS19, question 6. Only the migrator can write `table_name` (3301), and the name of a table
    // holds the tenant (`rt_m_` and a hash of tenant and type), so no honest path gets here. If one
    // did: the generated table has the forced row policy of every tenant table, so A reads none of
    // B's rows through it and reaches none with a write; what A writes there is A's own.
    const type = sampleWith();
    const [a, b] = [await newTenant(), await newTenant()];
    const [idA, idB] = [newId(), newId()];
    await storeOf(a, [type]).create(type.id, { id: idA, values: vals(type, { text: 'of a' }) });
    await storeOf(b, [type]).create(type.id, { id: idB, values: vals(type, { text: 'of b' }) });
    const [tableA, tableB] = [await moveType(a, type), await moveType(b, type)];
    const ofA = await rawRows(a, type, tableA);
    const ofB = await rawRows(b, type, tableB);
    expect([ofA.length, ofB.length]).toEqual([1, 1]);
    await asMigrator(a, (c) =>
      c.query('update tenant.record_type_placements set table_name = $2 where type_id = $1::uuid', [
        type.id,
        tableB,
      ]),
    );
    /** Every row of `table` the tenant's own role is shown, with no condition at all. */
    const shown = (db: TenantDb, table: string) =>
      db.read((tx) =>
        tx.query(
          `select tenant_id::text as tenant, id::text as id from tenant."${table}" order by id`,
        ),
      );

    const store = storeOf(a, [type]);
    expect(tableOfNow(await a.read(async () => tableOf(type)))).toBe(tableB);
    expect((await store.list({ typeId: type.id })).rows).toEqual([]);
    expect(await store.get(type.id, idB)).toBeNull();
    // Its own records are in its own table, which it no longer reads.
    expect(await store.get(type.id, idA)).toBeNull();
    expect(await shown(a, tableB)).toEqual([]);
    const text = vals(type, { text: 'taken' });
    expect(
      await outcome(() => store.update(type.id, idB, { expectedVersion: 1, values: text })),
    ).toMatchObject({ refused: 'NotFoundError' });
    expect(await outcome(() => store.remove(type.id, idB, { expectedVersion: 1 }))).toMatchObject({
      refused: 'NotFoundError',
    });
    // A write of A lands in the table named, as a row of A: also with the id of B's record.
    const made = await store.create(type.id, { id: idB, values: text });
    expect(made.id).toBe(idB);
    expect(await shown(a, tableB)).toEqual([{ tenant: a.tenantId, id: idB }]);

    // B is as it was, and is shown its own row alone.
    expect(await rawRows(b, type, tableB)).toEqual(ofB);
    expect(await shown(b, tableB)).toEqual([{ tenant: b.tenantId, id: idB }]);
    expect(await shown(b, tableA)).toEqual([]);
    const rowsOfB = (await storeOf(b, [type]).list({ typeId: type.id })).rows;
    expect(rowsOfB.map((r) => [r.id, r.version, r.values[fid(type, 'text')]])).toEqual([
      [idB, 1, 'of b'],
    ]);
    expect(await rawRows(a, type, tableA)).toEqual(ofA);
  }, 60_000);
});

// ---------- rules over links ----------

describe('read rules over links', () => {
  const NAME = 'name';
  /** `deal` points at `client` through both kinds of link field; `client` at `deal` the same way. */
  const dealId = newId();
  const clientId = newId();
  const typeWith = (id: string, key: string, to: string): RecordTypeDef => {
    const made = jsonType(key, [
      [NAME, 'text'],
      ['one', 'reference', { targetTypeId: to }],
      ['many', 'multiReference', { targetTypeId: to }],
    ]);
    return { ...made, id };
  };
  const deal = typeWith(dealId, 'deal', clientId);
  const client = typeWith(clientId, 'client', dealId);
  const types = [deal, client];
  let db: TenantDb;
  let ids: Record<string, string>;

  beforeAll(async () => {
    db = await newTenant();
    const store = storeOf(db, types);
    const make = async (type: RecordTypeDef, name: string, more: Record<string, unknown> = {}) =>
      (await store.create(type.id, { values: vals(type, { name, ...more }) })).id;
    const mine = await make(client, 'mine');
    const theirs = await make(client, 'theirs');
    ids = {
      mine,
      theirs,
      one: await make(deal, 'one', { one: mine }),
      many: await make(deal, 'many', { many: [theirs, mine] }),
      none: await make(deal, 'none', { one: theirs, many: [theirs] }),
      empty: await make(deal, 'empty'),
    };
  }, 60_000);

  const policy = (...fields: string[]): AccessPolicy => ({
    types: {
      [deal.id]: rules({ read: through(...fields.map((key) => fid(deal, key))) }),
      [client.id]: rules({ read: when(cmp('eq', fid(client, NAME), 'mine')) }),
    },
  });
  const seen = (...fields: string[]) =>
    listed(storeOf(db, types, policy(...fields)), { typeId: deal.id });
  const expectAll = async () => {
    const { one, many, none } = ids as Record<'one' | 'many' | 'none', string>;
    expect(await seen('one')).toEqual([one]);
    expect(await seen('many')).toEqual([many]);
    expect(await seen('one', 'many')).toEqual([one, many].sort());
    const store = storeOf(db, types, policy('one', 'many'));
    expect(await store.get(deal.id, one)).toMatchObject({ id: one });
    expect(await store.get(deal.id, none)).toBeNull();
    expect(await store.allows(deal.id, 'read', many)).toBe(true);
    expect(await store.allows(deal.id, 'read', none)).toBe(false);
  };

  it('a reference rule finds a moved target', async () => {
    await expectAll();
    await moveType(db, client);
    await expectAll();
    // A condition on the target reads its column of now, not the row it left.
    const store = storeOf(db, types);
    const { theirs, none, one, many } = ids as Record<string, string>;
    await store.update(client.id, theirs as string, {
      expectedVersion: 1,
      values: vals(client, { name: 'mine' }),
    });
    expect(await seen('one', 'many')).toEqual([none, one, many].sort());
    await store.update(client.id, theirs as string, {
      expectedVersion: 2,
      values: vals(client, { name: 'theirs' }),
    });
    await expectAll();
  }, 60_000);

  it('a read rule of a moved type follows its own link field', async () => {
    await moveType(db, deal);
    await expectAll();
    // Saves decide on the row as it is written: a record cannot be moved out of what may be read.
    const access: AccessPolicy = {
      types: {
        ...policy('one').types,
        [deal.id]: rules({
          read: through(fid(deal, 'one')),
          update: through(fid(deal, 'one')),
        }),
      },
    };
    const store = storeOf(db, types, access);
    const { one, none, theirs } = ids as Record<'one' | 'none' | 'theirs', string>;
    const point = (id: string) =>
      store.update(deal.id, one, { expectedVersion: 1, values: vals(deal, { one: id }) });
    await expect(point(theirs)).rejects.toMatchObject({ name: 'ForbiddenError' });
    await expect(
      store.update(deal.id, none, { expectedVersion: 1, values: vals(deal, { name: 'x' }) }),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
    await expectAll();
  }, 60_000);

  it('a rule compiled before a transaction names in each one the columns and tables of that one', async () => {
    // Compiled once, outside; asked in a transaction of a tenant that moved both and of one that did not.
    const plain = await newTenant();
    const ctx = { ...depsOf(db, types, policy('one')), now: () => new Date() };
    const compiled = compileRule(ctx, deal, policy('one').types[deal.id]?.read);
    const sql = (handle: TenantDb) => handle.read(async () => compiled?.condition?.([]) ?? '');
    expect(await sql(plain)).toMatch(/r\.data->>.* from tenant\.records_v2 /);
    expect(await sql(db)).toMatch(/r\."f_[0-9a-f]{32}".* from tenant\."rt_m_[0-9a-f]{40}" /);
    expect(await sql(db)).not.toMatch(/r\.data|records_v2/);
    expect(await sql(plain)).toMatch(/r\.data->>/);
  }, 60_000);
});

// ---------- system writes ----------

describe('system writes on a moved type', () => {
  it('a delete rule and a number fill write the moved table', async () => {
    const target = jsonType('target', [['name', 'text']]);
    const type = sampleWith([
      ['clears', 'reference', { targetTypeId: target.id }],
      ['many', 'multiReference', { targetTypeId: target.id }],
      ['cascades', 'reference', { targetTypeId: target.id, onDelete: 'cascade' }],
      ['blocks', 'reference', { targetTypeId: target.id, onDelete: 'block' }],
      ['no', 'text'],
    ]);
    const types = [type, target];
    const db = await newTenant();
    const store = storeOf(db, types);
    const [t, u, held] = (await Promise.all(
      ['t', 'u', 'held'].map(
        async (name) => (await store.create(target.id, { values: vals(target, { name }) })).id,
      ),
    )) as [string, string, string];
    const make = async (values: Record<string, unknown>) =>
      (await store.create(type.id, { values: vals(type, values) })).id;
    const clears = await make({ clears: t, many: [u, t], text: 'kept' });
    const cascades = await make({ cascades: t });
    const blocks = await make({ blocks: held });
    const table = await moveType(db, type);
    const rows = async () => new Map((await rawRows(db, type, table)).map((r) => [r.id, r]));

    await expect(store.remove(target.id, held, { expectedVersion: 1 })).rejects.toMatchObject({
      name: 'ReferencedError',
    });
    await store.remove(target.id, t, { expectedVersion: 1 });
    const done = await applyDeleteRules(
      { db, schema: { types } },
      { typeId: target.id, recordId: t, limit: 10 },
    );
    expect(done).toEqual({ handled: 2, more: false });
    expect((await rows()).get(clears)).toMatchObject({
      version: 2,
      deleted_at: null,
      [col(type, 'clears')]: null,
      [col(type, 'many')]: [u],
      [col(type, 'text')]: 'kept',
    });
    expect((await rows()).get(cascades)).toMatchObject({ deleted_at: expect.any(String) });
    // Once the record that blocks is gone from the type's own table, the target may go.
    await store.remove(type.id, blocks, { expectedVersion: 1 });
    await store.remove(target.id, held, { expectedVersion: 1 });

    // The numbers of the records that are there, oldest first.
    const second = await make({ text: 'second' });
    const no = fid(type, 'no');
    const numbered: RecordTypeDef = {
      ...type,
      fields: type.fields.map((f) =>
        f.id === no ? { ...f, autoNumber: { prefix: 'N-', digits: 3 } } : f,
      ),
    };
    const fill = () =>
      fillNumbers({ db, schema: { types: [numbered, target] } }, { fieldId: no, limit: 1 });
    expect(await fill()).toEqual({ handled: 1, more: true });
    expect(await fill()).toEqual({ handled: 1, more: false });
    expect(await fill()).toEqual({ handled: 0, more: false });
    expect((await rows()).get(clears)).toMatchObject({ [col(type, 'no')]: 'N-001', extra: {} });
    expect((await rows()).get(second)).toMatchObject({ [col(type, 'no')]: 'N-002' });
    expect(await rawRows(db, type, SHARED)).toEqual([]);
  }, 60_000);

  it.each([
    ['in columns', []],
    ['in extra', ['company', 'no', 'day']],
  ])(
    'a number fill whose pattern needs a legal entity numbers a moved type and counts the rest (%s)',
    async (_, loose) => {
      const company = newId();
      const type = sampleWith([
        ['company', 'legalEntity', { required: true }],
        ['day', 'date'],
        ['no', 'text'],
      ]);
      const no = fid(type, 'no');
      const numbered: RecordTypeDef = {
        ...type,
        fields: type.fields.map((f) =>
          f.id === no
            ? {
                ...f,
                autoNumber: {
                  pattern: '{ENTITY}-{FY}-{seq:3}',
                  perFieldId: fid(type, 'company'),
                  dateFieldId: fid(type, 'day'),
                },
              }
            : f,
        ),
      };
      const db = await newTenant();
      await asMigrator(db, (c) =>
        c.query(
          `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency)
           values ($1::uuid, $2::uuid, 'ACME', 'Acme', 'EUR')`,
          [db.tenantId, company],
        ),
      );
      const schema = { types: [type] };
      const raw = (values: Values, day: number) =>
        insertRawRecord(db, type.id, values, {
          schema,
          createdAt: `2026-01-0${day}T00:00:00.000Z`,
        });
      const first = await raw(vals(type, { company, day: '2025-06-01' }), 1);
      const without = await raw(vals(type, { text: 'no company' }), 2);
      const second = await raw(vals(type, { company, day: '2026-06-01' }), 3);
      const early = await raw(vals(type, { company, day: '0001-01-01' }), 4);
      await moveType(db, type, { leaveOut: loose.map((key) => fid(type, key)) });
      const fill = (limit: number) =>
        fillNumbers({ db, schema: { types: [numbered] } }, { fieldId: no, limit });
      expect(await fill(1)).toEqual({ handled: 1, more: true });
      const last = await fill(5);
      const store = storeOf(db, [type]);
      const numberOf = async (row: RecordRow) => (await store.get(type.id, row.id))?.values[no];
      expect(await numberOf(first)).toBe('ACME-2025-001');
      expect(await numberOf(second)).toBe('ACME-2026-001');
      expect(await numberOf(without)).toBeUndefined();
      expect(await numberOf(early)).toBeUndefined();
      expect(last).toEqual({ handled: 1, more: false, unnumbered: 2 });
    },
    60_000,
  );

  it('a formula recalculation writes the moved table', async () => {
    const lineId = newId();
    const type = sampleWith([
      // A value from other records and one computed on a save both have a column (`columnsOf`).
      ['total', 'number', { computed: { formula: 'SUM(line.amount)', stored: true } }],
      ['shout', 'text', { computed: { formula: 'text & "!"' } }],
      ['double', 'number', { computed: { formula: 'total * 2' } }],
    ]);
    const line: RecordTypeDef = {
      ...jsonType('line', [
        ['parent', 'reference', { targetTypeId: type.id, indexed: true }],
        ['amount', 'number'],
      ]),
      id: lineId,
    };
    const schema = { types: [type, line] };
    const db = await newTenant();
    const store = storeOf(db, schema.types);
    const ids: string[] = [];
    for (const text of ['a', 'b']) {
      const stale = vals(type, { text, total: 999, shout: 'old', double: 999 });
      const { id } = await insertRawRecord(db, type.id, stale, { schema });
      ids.push(id);
      for (const amount of [1, 2.5]) {
        await store.create(line.id, {
          values: vals(line, { parent: id, amount: text === 'a' ? amount : amount * 10 }),
        });
      }
    }
    const [a, b] = ids as [string, string];
    const table = await moveType(db, type, { schema });
    await moveType(db, line);
    await reconcileComputed({ db, schema });
    // While it is recalculated a read shows the value computed from the row.
    const shout = fid(type, 'shout');
    expect((await store.get(type.id, a))?.values[shout]).toBe('a!');
    let runs = 0;
    while ((await recalcComputed({ db, schema }, { typeId: type.id, limit: 1 })).more) {
      if (++runs > 20) throw new Error('the recalculation does not end');
    }
    const stored = async () =>
      new Map((await rawRows(db, type, table)).map((r) => [r.id as string, r]));
    const row = (text: string, total: number, version = 1) =>
      expect.objectContaining({
        version,
        [col(type, 'text')]: text,
        [col(type, 'total')]: total,
        [col(type, 'shout')]: `${text}!`,
        [col(type, 'double')]: total * 2,
        extra: {},
      });
    expect(await stored()).toEqual(
      new Map([
        [a, row('a', 3.5)],
        [b, row('b', 35)],
      ]),
    );
    // Saves and changed lines go into the same places, and a filter reads them there.
    await store.update(type.id, a, { expectedVersion: 1, values: vals(type, { text: 'c' }) });
    await store.create(line.id, { values: vals(line, { parent: a, amount: 6.5 }) });
    await store.recompute(type.id, [a]);
    expect((await stored()).get(a)).toEqual(row('c', 10, 2));
    for (const [key, value] of [['total', 10] as const, ['double', 20] as const]) {
      const filter = expr(cmp('eq', fid(type, key), value));
      expect(await listed(store, { typeId: type.id, filter }), key).toEqual([a]);
    }
    expect(await rawRows(db, type, SHARED)).toEqual([]);
  }, 60_000);

  it('a new owner and the stored totals read and write the moved table', async () => {
    const type = sampleWith([['loose', 'choice', { options: [{ id: 'a' }, { id: 'b' }] }]]);
    const db = await newTenant();
    const store = storeOf(db, [type]);
    const make = async (number: number, choice: string, loose: string) =>
      (
        await store.create(type.id, {
          values: vals(type, {
            number,
            choice,
            loose,
            date: '2026-03-01',
            money: { amount: number * 100, currency: 'EUR' },
          }),
        })
      ).id;
    const ids = [
      await make(1, 'todo', 'a'),
      await make(2.5, 'todo', 'b'),
      await make(3, 'done', 'a'),
    ];
    await horizonPast(db);
    const F = (key: string) => fid(type, key);
    const rollup = await startRollup(
      db,
      definition(type, {
        dateField: F('date'),
        grain: 'day',
        dims: ['ownerId', F('choice'), F('loose')],
        measures: [F('number'), F('money')],
      }),
    );
    await buildAll(db, rollup, type);
    const right = async () =>
      db.read(async (tx) => checkMembers(tx, await rollupOf(db, rollup), type, 100));
    expect(await right()).toEqual({ ok: true, next: null });
    const totalsOf = async () => {
      const query: TotalsQuery = {
        typeId: type.id,
        groupBy: { field: F('choice') },
        filter: expr(cmp('eq', F('loose'), 'a')),
        measures: [
          { fn: 'count' },
          { fn: 'sum', field: F('number') },
          { fn: 'sum', field: F('money') },
        ],
      };
      const stored = await createRecordStore({ ...depsOf(db, [type]), rollups: true }).totals(
        query,
      );
      const { computedAt, ...answer } = stored;
      expect(computedAt).toEqual(expect.any(String));
      expect(answer).toEqual(await store.totals(query));
      return answer.groups.map((g) => [g.key, g.values[0], g.values[1]]);
    };
    const before = await totalsOf();
    expect(before).toEqual([
      ['todo', 1, 1],
      ['done', 1, 3],
    ]);

    const table = await moveType(db, type, { leaveOut: [F('loose')] });
    // The members made from the shared table are those the records have in their own.
    expect(await right()).toEqual({ ok: true, next: null });
    expect(await totalsOf()).toEqual(before);

    const next = newId();
    const given = await setRecordOwner(depsOf(db, [type]), type.id, ids[0] as string, {
      expectedVersion: 1,
      ownerId: next,
    });
    expect(given).toMatchObject({ ownerId: next, version: 2 });
    await store.update(type.id, ids[2] as string, {
      expectedVersion: 1,
      values: vals(type, { choice: 'todo', number: 4 }),
    });
    await store.remove(type.id, ids[1] as string, { expectedVersion: 1 });
    await make(5, 'done', 'a');
    const owners = (await rawRows(db, type, table)).map((r) => [r.id, r.owner_id]);
    expect(new Map(owners as [string, string][]).get(ids[0] as string)).toBe(next);
    await horizonPast(db);
    expect(await runPass(db, rollup, type)).toBe(4);
    expect(await right()).toEqual({ ok: true, next: null });
    expect(await totalsOf()).toEqual([
      ['todo', 2, 5],
      ['done', 1, 5],
    ]);
    // A rollup made after the move is built from the type's own table.
    const late = await startRollup(
      db,
      definition(type, { dims: ['ownerId'], measures: [F('number')] }),
    );
    await buildAll(db, late, type);
    expect(await rollupOf(db, late)).toMatchObject({ state: 'live', memberCount: 3 });
    expect(await rawRows(db, type, SHARED)).toEqual([]);
  }, 120_000);
});

// ---------- times ----------

describe('lists sorted by a time', () => {
  it('pages sorted by createdAt and by updatedAt are exact on a moved type', async () => {
    const type = sampleWith();
    const db = await newTenant();
    const store = storeOf(db, [type]);
    /** `n` records of one instant, then `n` a microsecond apart, as SQL writes them. */
    const add = (n: number, start: string) =>
      write(db, (tx) =>
        tx.query(
          `insert into ${tableOf(type)} (tenant_id, id, type_id, created_at, updated_at)
           select $1::uuid, x, $2::uuid, t, t + interval '1 day' - 2 * (t - $4::timestamptz)
             from (select x, $4::timestamptz + greatest(n - $5::int, 0) * interval '1 microsecond' as t
                     from unnest($3::uuid[]) with ordinality as u(x, n)) v`,
          [db.tenantId, type.id, Array.from({ length: 2 * n }, () => newId()), start, n],
        ),
      );
    await add(12, '2026-03-04 05:06:07.123456Z');
    const COLUMNS = { createdAt: 'created_at', updatedAt: 'updated_at' } as const;
    const pages = async () => {
      const out: Record<string, string[]> = {};
      for (const [field, column] of Object.entries(COLUMNS)) {
        for (const dir of ['asc', 'desc'] as const) {
          const wanted = await db.read((tx) =>
            tx.query<{ id: string }>(
              `select r.id::text as id from ${tableOf(type)} r
                where r.type_id = $1::uuid order by r.${column} ${dir}, r.id asc`,
              [type.id],
            ),
          );
          for (const limit of [1, 5, 7]) {
            const got = await walk(store, { typeId: type.id, sort: [{ field, dir }], limit });
            expect(idsOf(got), `${field} ${dir} ${limit}`).toEqual(wanted.map((r) => r.id));
          }
          out[`${field} ${dir}`] = wanted.map((r) => r.id);
        }
      }
      return out;
    };
    const before = await pages();
    expect(before['createdAt asc']).toHaveLength(24);
    // A cursor from before the move goes on after it.
    const sort = [{ field: 'createdAt', dir: 'desc' as const }];
    const first = await store.list({ typeId: type.id, sort, limit: 5 });
    const table = await moveType(db, type);
    expect(await pages()).toEqual(before);
    const second = await store.list({
      typeId: type.id,
      sort,
      limit: 5,
      cursor: first.nextCursor as string,
    });
    expect([...idsOf(first.rows), ...idsOf(second.rows)]).toEqual(
      before['createdAt desc']?.slice(0, 10),
    );
    // Records written after the move, of one instant and of the same microseconds.
    await add(9, '2026-03-04 05:06:07.123460Z');
    expect(await rawRows(db, type, table)).toHaveLength(42);
    expect((await pages())['updatedAt desc']).toHaveLength(42);
  }, 120_000);
});

// ---------- the reporting handle ----------

describe('a store on the reporting handle', () => {
  const NAME = `erp_placed_${newId().replaceAll('-', '').slice(-12)}`;
  const names: string[] = [];
  beforeAll(() => {
    for (const [name, value] of Object.entries(reportingStandInEnv('main', NAME))) {
      names.push(name);
      process.env[name] = value;
    }
  });
  afterAll(async () => {
    setReportingProbeForTests(null);
    await endReportingPools();
    for (const name of names) delete process.env[name];
  });

  it('a store on the reporting handle reads the table its own transaction names', async () => {
    const type = sampleWith([['loose', 'text']]);
    const db = await newTenant();
    const main = storeOf(db, [type]);
    const ids: string[] = [];
    for (const [i, text] of ['alpha', 'beta'].entries()) {
      ids.push(
        (await main.create(type.id, { values: vals(type, { text, number: i, loose: 'x' }) })).id,
      );
    }
    await moveType(db, type, { leaveOut: [fid(type, 'loose')], empty: false });
    // From here on the two tables differ, so an answer says which one was read.
    await main.update(type.id, ids[0] as string, {
      expectedVersion: 1,
      values: vals(type, { text: 'gamma', number: 7 }),
    });
    await main.update(type.id, ids[1] as string, {
      expectedVersion: 1,
      values: vals(type, { loose: 'y' }),
    });

    const copy = getTenantDb(db.tenantId, undefined, { copy: 'reporting' });
    const where = await copy.read(async (tx) => {
      const [row] = await tx.query<{ name: string }>(
        `select current_setting('application_name') as name`,
      );
      return [tx.source, row?.name];
    });
    expect(where).toEqual(['reporting', NAME]);

    const F = (key: string) => fid(type, key);
    const policy: AccessPolicy = {
      types: { [type.id]: rules({ read: when(cmp('gte', F('number'), 0)) }) },
    };
    const typeId = type.id;
    const reads: Record<string, (deps: ReturnType<typeof depsOf>) => Promise<unknown>> = {
      list: (d) =>
        createRecordStore(d).list({
          typeId,
          filter: expr(cmp('ne', F('loose'), 'z')),
          sort: [{ field: F('number'), dir: 'desc' }],
          action: 'export',
        }),
      'list by time': (d) =>
        createRecordStore(d).list({ typeId, sort: [{ field: 'updatedAt', dir: 'asc' }] }),
      get: (d) => createRecordStore(d).get(typeId, ids[0] as string),
      getMany: (d) => createRecordStore(d).getMany(typeId, ids),
      labels: (d) => createRecordStore(d).labels(typeId, ids),
      totals: (d) =>
        createRecordStore({
          ...d,
          totals: { memory: createTotalsMemory(), head: () => 1n, version: 1 },
        }).totals({
          typeId,
          groupBy: { field: F('text') },
          measures: [{ fn: 'sum', field: F('number') }],
        }),
      history: (d) => createRecordStore(d).history(typeId, ids[0] as string),
      allows: (d) => createRecordStore(d).allows(typeId, 'update', ids[0] as string),
      'audit details': (d) =>
        auditDetailsFor(d, [
          { objectKind: 'record', objectId: ids[0] as string, detail: { typeId, changes: {} } },
        ]),
    };
    // A read of the copy may run twice. Here the first run finds the type still switching, so in the
    // shared table, and the second one finds it moved: every statement of the second is its own.
    for (const [what, run] of Object.entries(reads)) {
      const expected = json(await run(depsOf(db, [type], policy)));
      await forceState(db, type, 'switching');
      let texts: string[][] = [];
      const twice: TenantDb = {
        ...copy,
        tenantId: db.tenantId,
        read: async (fn) => {
          const noted = async (): ReturnType<typeof fn> => {
            const sent: string[] = [];
            texts.push(sent);
            return copy.read((tx) =>
              fn({
                ...tx,
                query: (text: string, params?: readonly unknown[]) => {
                  sent.push(text);
                  return tx.query(text, params);
                },
              } as TenantReadTx),
            );
          };
          texts = [];
          await forceState(db, type, 'switching');
          await noted();
          await forceState(db, type, 'moved');
          return noted();
        },
      };
      expect(json(await run(depsOf(twice, [type], policy))), what).toEqual(expected);
      const [first, second] = texts.map((sent) => sent.join('\n'));
      expect(first, what).toMatch(/tenant\.records_v2/);
      expect(second, what).toMatch(/tenant\."rt_m_/);
      expect(second, what).not.toMatch(/tenant\.records_v2|r\.data/);
    }
    // The shared rows were there all the time.
    await emptyShared(db, type);
    expect(json(await reads.getMany?.(depsOf(copy, [type], policy)))).toEqual(
      json(await main.getMany(typeId, ids)),
    );
  }, 120_000);
});
