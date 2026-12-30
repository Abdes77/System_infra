// The field type `legalEntity` as data and in the store (step T14FS01; design part 14, 4.5;
// records.md §2.1, §2.2, §3.2): its row of the type table, its value rule (as `user`), the settings
// the schema rule refuses on it, a configuration `field` body, its formula type, and on both
// storage settings writing, filtering, grouping, the record index (`v_id`) and what is refused.
import { getTenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  effectiveConfig,
  stackIssues,
  toSchemaView,
} from '../../../config/src/index.ts';
import {
  FIELD_TYPE_KEYS,
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type SchemaView,
} from '../../src/contract.ts';
import { formulaEnv, fromFValue, toFValue } from '../../src/formula/index.ts';
import {
  createRecordStore,
  type Expr,
  fillRecordIndex,
  type RecordRow,
  type RecordStore,
} from '../../src/index.ts';
import { normalizeValue, schemaIssues, validateValues } from '../../src/model/index.ts';
import { INDEX_FIELD_TYPES, indexColumnOf } from '../../src/store/index-entries.ts';
import { indexPlanCounts, resetIndexPlanCounts } from '../../src/store/index-plan.ts';
import { SEARCH_FIELD_TYPES, searchText } from '../../src/store/search.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf, sampleSchema } from '../../src/testing.ts';
import { asOwner, errorOf, STORAGES, typeIn, UNIT_COLUMN } from '../org-unit-field/fixture.ts';

const TYPE_ID = '0190a5e0-0000-7000-8000-00000000e001';
const FIELD_ID = '0190a5e0-0000-7000-8000-00000000f001';
const ENTITY = '0190a5e0-0000-7000-8000-0000000000bb';
const field = (type: FieldTypeKey, more: Partial<FieldDef> = {}): FieldDef => ({
  id: FIELD_ID,
  key: 'company',
  type,
  ...more,
});
const schemaOf = (...fields: FieldDef[]): SchemaView => ({
  types: [{ id: TYPE_ID, key: 'thing', storage: 'json', fields }],
});

describe('the type table (§2.1)', () => {
  it('lists legalEntity last of eighteen, with the row of user and orgUnit', () => {
    expect(FIELD_TYPE_KEYS.at(-1)).toBe('legalEntity');
    expect(FIELD_TYPE_KEYS).toHaveLength(18);
    expect(FIELD_TYPES.legalEntity).toEqual({
      kind: 'uuid',
      class: 'id',
      ops: ['eq', 'ne', 'in'],
      sortable: false,
      groupable: true,
      periods: false,
      totalable: false,
    });
    expect(FIELD_TYPES.legalEntity).toEqual(FIELD_TYPES.user);
    expect(FIELD_TYPES.legalEntity).toEqual(FIELD_TYPES.orgUnit);
  });
});

describe('the value rule (§2.2)', () => {
  const company = field('legalEntity');
  it.each([
    [ENTITY, { ok: true, value: ENTITY }],
    [`  ${ENTITY.toUpperCase()} `, { ok: true, value: ENTITY }],
    ['', { ok: true, value: null }],
    ['   ', { ok: true, value: null }],
    [null, { ok: true, value: null }],
    [undefined, { ok: true, value: null }],
    ['DE01', { ok: false, code: 'invalid_format' }],
    [`${ENTITY}0`, { ok: false, code: 'invalid_format' }],
    [42, { ok: false, code: 'invalid_type' }],
    [[ENTITY], { ok: false, code: 'invalid_type' }],
    [{ id: ENTITY }, { ok: false, code: 'invalid_type' }],
  ])('%j gives %j, as for user', (input, want) => {
    expect(normalizeValue(company, input)).toEqual(want);
    expect(normalizeValue(company, input)).toEqual(normalizeValue(field('user'), input));
  });

  it.each(['create', 'update'] as const)('validates the values of a %s', (mode) => {
    const type = schemaOf(company).types[0];
    if (!type) throw new Error('no type');
    expect(validateValues(type, { [FIELD_ID]: ENTITY.toUpperCase() }, mode)).toEqual({
      values: { [FIELD_ID]: ENTITY },
      issues: [],
    });
    for (const [input, code] of [
      ['x', 'invalid_format'],
      [42, 'invalid_type'],
    ]) {
      expect(validateValues(type, { [FIELD_ID]: input }, mode).issues).toEqual([
        { path: FIELD_ID, code },
      ]);
    }
  });
});

describe('the schema rule (§3.2)', () => {
  const at = `types.${TYPE_ID}.fields.${FIELD_ID}`;
  it('is sound alone, required and indexed', () => {
    expect(schemaIssues(schemaOf(field('legalEntity')))).toEqual([]);
    expect(schemaIssues(schemaOf(field('legalEntity', { required: true, indexed: true })))).toEqual(
      [],
    );
  });

  it.each<[string, Partial<FieldDef>, string]>([
    ['unique', { unique: true }, 'invalid_setting'],
    ['autoNumber', { autoNumber: { prefix: 'E-' } }, 'invalid_setting'],
    ['onDelete', { onDelete: 'block' }, 'invalid_setting'],
    ['orgUnitDefault', { orgUnitDefault: 'creator' }, 'invalid_setting'],
    ['targetTypeId', { targetTypeId: TYPE_ID }, 'invalid_target'],
    ['options', { options: [{ id: 'a' }] }, 'invalid_options'],
  ])('refuses %s on it', (_setting, more, code) => {
    expect(schemaIssues(schemaOf(field('legalEntity', more)))).toEqual([{ path: at, code }]);
  });

  it('takes a number pattern counted per legalEntity field, and refuses another wrong type', () => {
    const number: FieldDef = {
      id: '0190a5e0-0000-7000-8000-00000000f002',
      key: 'number',
      type: 'text',
      autoNumber: { pattern: 'INV-{seq:5}', perFieldId: FIELD_ID },
    };
    const path = `types.${TYPE_ID}.fields.${number.id}.autoNumber`;
    // Counted per `reference` or `legalEntity` field nothing is wrong (T14NS01).
    expect(schemaIssues(schemaOf(field('reference'), number))).toEqual([]);
    expect(schemaIssues(schemaOf(field('legalEntity'), number))).toEqual([]);
    expect(schemaIssues(schemaOf(field('orgUnit'), number))).toEqual([
      { path, code: 'invalid_setting' },
    ]);
  });
});

describe('a configuration field body (configuration.md §2.3)', () => {
  const docOf = (more: object = {}): ConfigDoc =>
    ({
      schemaVersion: 1,
      objects: [
        {
          id: TYPE_ID,
          kind: 'record_type',
          key: 'x_thing',
          rev: 1,
          body: { name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' },
        },
        {
          id: FIELD_ID,
          kind: 'field',
          key: 'x_company',
          rev: 1,
          body: {
            typeId: TYPE_ID,
            type: 'legalEntity',
            name: { en: 'Company' },
            order: 10,
            ...more,
          },
        },
      ],
    }) as ConfigDoc;

  it('may name the type, which reaches the schema of the store', () => {
    const stack = { layers: [], doc: docOf({ required: true, indexed: true }) };
    expect(stackIssues(stack)).toEqual([]);
    expect(toSchemaView(effectiveConfig(stack)).types[0]?.fields).toEqual([
      { id: FIELD_ID, key: 'x_company', type: 'legalEntity', required: true, indexed: true },
    ]);
  });

  it.each([
    ['unique', { unique: true }, 'invalid_setting'],
    ['autoNumber', { autoNumber: {} }, 'invalid_setting'],
    ['onDelete', { onDelete: 'clear' }, 'invalid_setting'],
    ['orgUnitDefault', { orgUnitDefault: 'creator' }, 'invalid_setting'],
    ['targetTypeId', { targetTypeId: TYPE_ID }, 'invalid_target'],
  ])('is refused with %s', (_setting, more, code) => {
    const issues = stackIssues({ layers: [], doc: docOf(more) });
    expect(JSON.stringify(issues)).toContain(code);
  });
});

describe('formulas, search and the record index', () => {
  it('is read and written like a user id', () => {
    const company = field('legalEntity');
    expect(toFValue(company, ENTITY)).toBe(ENTITY);
    expect(toFValue(company, undefined)).toBeNull();
    expect(fromFValue(company, ENTITY)).toBe(ENTITY);
    expect(fromFValue(company, '')).toBeUndefined();
    expect(formulaEnv(schemaOf(company), TYPE_ID).field('company')).toMatchObject({ type: 'user' });
  });

  it('is kept in v_id, and never in the search index', () => {
    expect(INDEX_FIELD_TYPES).toContain('legalEntity');
    expect(indexColumnOf({ type: 'legalEntity' })).toBe('v_id');
    expect(SEARCH_FIELD_TYPES).not.toContain('legalEntity');
    const type = schemaOf(field('legalEntity')).types[0];
    if (!type) throw new Error('no type');
    expect(searchText(type, { [FIELD_ID]: ENTITY })).toBe('');
  });
});

/** Fixed per storage for the run. */
const COMPANY = { json: newId(), table: newId() };

/**
 * The sample schema, without `indexed` flags, plus one indexed `legalEntity` field on each type: in
 * the JSON column of the `json` type, in the typed column `c_uuid` of the `table` type (the sample
 * field that had the column keeps its values in the JSON column).
 */
function entitySchema(): SchemaView {
  return {
    types: sampleSchema().types.map((t) => ({
      ...t,
      fields: [
        ...t.fields.map(({ indexed: _indexed, column, ...f }) =>
          column === undefined || column === UNIT_COLUMN ? f : { ...f, column },
        ),
        {
          id: COMPANY[t.storage],
          key: 'company',
          type: 'legalEntity' as const,
          indexed: true,
          ...(t.storage === 'table' ? { column: UNIT_COLUMN } : {}),
        },
      ],
    })),
  };
}

/** A new legal entity of `tenant`; its id. */
async function entityIn(tenant: TestTenant, code: string): Promise<string> {
  const id = newId();
  await asOwner(
    tenant,
    `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency)
     values ($1::uuid, $2::uuid, $3, $3, 'EUR')`,
    [tenant.tenantId, id, code],
  );
  return id;
}

describe.each(STORAGES)('a legalEntity field in the store on %s storage', (storage) => {
  const schema = entitySchema();
  const type = typeIn(schema, storage);
  const F = COMPANY[storage];
  let tenant: TestTenant;
  let store: RecordStore;
  let a = '';
  let b = '';
  let c = '';
  /** Two records of A, one of B, one of C and one without a company. */
  let rows: RecordRow[] = [];

  const idsOf = (list: RecordRow[]) => list.map((r) => r.id).sort();
  const rowIds = (...at: number[]) => idsOf(at.map((i) => rows[i] as RecordRow));
  const compare = (op: 'eq' | 'ne', value: string): Expr => ({
    v: 1,
    root: { op, left: { field: F }, right: { value } },
  });
  const oneOf = (...values: string[]): Expr => ({
    v: 1,
    root: { op: 'in', left: { field: F }, right: values.map((value) => ({ value })) },
  });
  const listed = async (filter: Expr) =>
    idsOf((await store.list({ typeId: type.id, filter })).rows);
  const issuesOf = async (fn: () => Promise<unknown>) => {
    const error = await errorOf(fn);
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).issues;
  };

  /** A tenant with the entities and the records of the cases, as `tenant`, `store` and `rows`. */
  const prepare = async (placement?: 'shared') => {
    tenant = await createTestTenant({ placement });
    rows = [];
    store = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema,
      policy: systemPolicy(),
      actor: { userId: newId(), staffId: null, requestId: 'test.entity-type' },
      actorOrgUnitId: null,
    });
    a = await entityIn(tenant, 'A1');
    b = await entityIn(tenant, 'B1');
    c = await entityIn(tenant, 'C1');
    for (const company of [a, a, b, c, null]) {
      rows.push(await store.create(type.id, { values: company ? { [F]: company } : {} }));
    }
  };
  /** Runs `run` in a tenant whose types are all in the shared record table: their index is the subject. */
  const inSharedTable = async (run: () => Promise<void>) => {
    const own = { tenant, store, a, b, c, rows };
    try {
      await prepare('shared');
      await run();
    } finally {
      if (tenant !== own.tenant) await purgeTenant(tenant.tenantId);
      ({ tenant, store, a, b, c, rows } = own);
    }
  };

  beforeAll(() => prepare(), 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('stores the lower-case id on create and update, and clears it', async () => {
    const made = await store.create(type.id, { values: { [F]: ` ${a.toUpperCase()} ` } });
    expect(made.values[F]).toBe(a);
    const moved = await store.update(type.id, made.id, {
      expectedVersion: made.version,
      values: { [F]: b.toUpperCase() },
    });
    expect(moved.values[F]).toBe(b);
    expect((await store.get(type.id, made.id))?.values[F]).toBe(b);
    const cleared = await store.update(type.id, made.id, {
      expectedVersion: moved.version,
      values: { [F]: null },
    });
    expect(cleared.values).not.toHaveProperty(F);
    await store.remove(type.id, made.id, { expectedVersion: cleared.version });
  });

  it.each([
    ['A1', 'invalid_format'],
    [7, 'invalid_type'],
  ])('refuses %j on create and update with %s', async (value, code) => {
    const values = { [F]: value };
    expect(await issuesOf(() => store.create(type.id, { values }))).toEqual([{ path: F, code }]);
    const row = rows[0] as RecordRow;
    expect(
      await issuesOf(() => store.update(type.id, row.id, { expectedVersion: row.version, values })),
    ).toEqual([{ path: F, code }]);
    expect((await store.get(type.id, row.id))?.version).toBe(row.version);
  });

  it('keeps one index entry per record with a value, in v_id only', () =>
    inSharedTable(async () => {
      const { index } = await recordTablesOf(getTenantDb(tenant.tenantId));
      const entries = await asOwner<{ record_id: string; v_id: string; others: number }>(
        tenant,
        `select i.record_id::text as record_id, i.v_id::text as v_id,
              num_nonnulls(i.v_num, i.v_date, i.v_time, i.v_text)::int as others
         from ${index} i where i.type_id = $1::uuid and i.field_id = $2::uuid
          and i.record_id = any($3::uuid[]) order by i.record_id::text`,
        [type.id, F, rows.map((r) => r.id)],
      );
      const want = rows
        .filter((r) => r.values[F] !== undefined)
        .map((r) => ({ record_id: r.id, v_id: r.values[F], others: 0 }))
        .sort((x, y) => (x.record_id < y.record_id ? -1 : 1));
      expect(entries).toEqual(want);
      expect(want).toHaveLength(4);
    }));

  it('filters with eq, ne and in', async () => {
    expect(await listed(compare('eq', a))).toEqual(rowIds(0, 1));
    // `ne` is the opposite of `eq`, so a record without a value is `ne` too (§4.4, §4.5).
    expect(await listed(compare('ne', a))).toEqual(rowIds(2, 3, 4));
    expect(await listed(oneOf(a, c, newId()))).toEqual(rowIds(0, 1, 3));
    expect(await listed({ v: 1, root: { op: 'empty', arg: { field: F } } })).toEqual(rowIds(4));
  });

  it('gives the same rows through the index once the field is ready', () =>
    inSharedTable(async () => {
      // The fill marks the field ready (pass 2), with a clock past its 60-second rule.
      const budget = { remainingMs: () => 60_000, expired: () => false };
      const now = () => new Date(Date.now() + 5 * 60_000);
      let done = false;
      for (let i = 0; i < 10 && !done; i++) {
        done = (await fillRecordIndex(getTenantDb(tenant.tenantId), schema, budget, { now })).done;
      }
      expect(done).toBe(true);
      resetIndexPlanCounts();
      expect(await listed(compare('eq', a))).toEqual(rowIds(0, 1));
      expect(await listed(oneOf(b, c))).toEqual(rowIds(2, 3));
      expect(indexPlanCounts().lookup).toBe(2);
      expect(indexPlanCounts().scan).toBe(0);
    }));

  it('groups by it', async () => {
    const { groups } = await store.totals({
      typeId: type.id,
      groupBy: { field: F },
      measures: [{ fn: 'count' }],
    });
    const counts = new Map(groups.map((g) => [g.key, g.values[0]]));
    expect(counts).toEqual(
      new Map([
        [a, 2],
        [b, 1],
        [c, 1],
        [null, 1],
      ]),
    );
  });

  it('refuses sort, sum, a period and a text search on it', async () => {
    const count = [{ fn: 'count' as const }];
    expect(
      await issuesOf(() => store.list({ typeId: type.id, sort: [{ field: F, dir: 'asc' }] })),
    ).toEqual([{ path: 'sort', code: 'not_sortable' }]);
    expect(
      await issuesOf(() => store.totals({ typeId: type.id, measures: [{ fn: 'sum', field: F }] })),
    ).toEqual([{ path: 'measures', code: 'not_totalable' }]);
    expect(
      await issuesOf(() =>
        store.totals({ typeId: type.id, groupBy: { field: F, period: 'month' }, measures: count }),
      ),
    ).toEqual([{ path: 'groupBy', code: 'not_groupable' }]);
    const contains: Expr = {
      v: 1,
      root: { op: 'contains', left: { field: F }, right: { value: a.slice(0, 8) } },
    };
    const [issue] = await issuesOf(() => store.list({ typeId: type.id, filter: contains }));
    expect(issue).toMatchObject({ path: 'filter', code: 'operator_not_allowed' });
  });
});
