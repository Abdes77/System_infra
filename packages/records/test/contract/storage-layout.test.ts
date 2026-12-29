// Frozen contract test: docs/contracts/records.md §1, §3.2, §3.3 and §7 (R35, R36). System values
// are columns, custom values are keyed by field id, short keys cannot change.
import { getTenantDb, type SqlRunner, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { countOrCode, inTenant } from '../../../db/test/contract/support.ts';
import type { FieldDef, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { schemaChangeIssues, schemaIssues } from '../../src/model/index.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';
import cases from './expr-cases.json';
import { STORAGES, sampleType, tableOf, UUID, valuesById } from './support.ts';

const TZ = 'timestamp with time zone';
const SYSTEM = `tenant_id uuid NO, id uuid NO, type_id uuid NO, owner_id uuid YES,
  created_at ${TZ} NO, created_by uuid YES, updated_at ${TZ} NO, updated_by uuid YES,
  version integer NO, deleted_at ${TZ} YES`;
const COLUMNS: Record<string, string> = {
  records: `${SYSTEM}, data jsonb NO`,
  records_v2: `${SYSTEM}, data jsonb NO, data_long jsonb NO`,
  rt_sample: `${SYSTEM}, c_text text YES, c_numeric numeric YES, c_money bigint YES,
    c_money_currency text YES, c_date date YES, c_timestamptz ${TZ} YES, c_boolean boolean YES,
    c_jsonb jsonb YES, c_uuid uuid YES, extra jsonb NO`,
};
const INDEXES = [
  'records_owner_idx',
  'records_type_idx',
  'rt_sample_owner_idx',
  'rt_sample_type_idx',
];
// records_v2 (§1.1, §1.3): the two indexes of `records`, the owner one with `id`, and one by creation
const V2_INDEXES: Record<string, string> = {
  records_v2_type_idx: 'btree (tenant_id, type_id, id) WHERE (deleted_at IS NULL)',
  records_v2_owner_idx: 'btree (tenant_id, type_id, owner_id, id) WHERE (deleted_at IS NULL)',
  records_v2_created_idx: 'btree (tenant_id, type_id, created_at, id) WHERE (deleted_at IS NULL)',
};
const INDEX_DEF = /btree \(tenant_id, type_id, (id|owner_id)\) WHERE \(deleted_at IS NULL\)$/;
// the sample fields in order: short key, type, and the column of the typed table
const SAMPLE = `text text c_text, long_text longText, number number c_numeric, money money c_money,
  date date c_date, date_time dateTime c_timestamptz, boolean boolean c_boolean, choice choice,
  multi_choice multiChoice c_jsonb, reference reference c_uuid, user user, email email,
  phone phone, url url`;
const items = (list: string) => list.split(',').map((item) => item.trim().replace(/\s+/g, ' '));
const { values: fullValues, ...fullSystem } = cases.records.full;
const iso = (x: unknown) => new Date(String(x)).toISOString();

describe.each(tenantDatabases())('record tables in tenant database $id', ({ target }) => {
  const catalog = (text: string) => withConn('migrator', target, (conn) => conn.query(text));

  it.each(Object.keys(COLUMNS))('%s starts with the columns of §1.1, §1.2 (R35)', async (name) => {
    const rows = await catalog(`select column_name || ' ' || data_type || ' ' || is_nullable as c
      from information_schema.columns where table_schema = 'tenant' and table_name = '${name}'
      order by ordinal_position`);
    const want = items(COLUMNS[name] ?? '');
    expect(rows.slice(0, want.length).map((r) => r.c)).toEqual(want);
  });

  it('both tables have the indexes of §1.3', async () => {
    const rows = await catalog(`select indexname, indexdef from pg_indexes
      where schemaname = 'tenant' and indexname like any (array['records%idx', 'rt_sample%idx'])`);
    expect(rows.map((r) => r.indexname).sort()).toEqual(expect.arrayContaining(INDEXES));
    const defs = rows.filter((r) => INDEXES.includes(String(r.indexname))).map((r) => r.indexdef);
    for (const def of defs) expect(def).toMatch(INDEX_DEF);
  });

  it('records_v2 has the three indexes of §1.3, and is split by a hash of tenant_id (§1.1)', async () => {
    const rows = await catalog(`select indexname, indexdef from pg_indexes
      where schemaname = 'tenant' and tablename = 'records_v2' and indexname like '%idx'`);
    const defs = Object.fromEntries(rows.map((r) => [r.indexname, String(r.indexdef)]));
    expect(Object.keys(defs).sort()).toEqual(Object.keys(V2_INDEXES).sort());
    for (const [name, def] of Object.entries(V2_INDEXES)) {
      expect(defs[name], name).toMatch(new RegExp(`USING ${def.replace(/[()]/g, '\\$&')}$`));
    }
    const split =
      await catalog(`select t.partstrat::text as strategy, count(i.inhrelid)::int as parts
      from pg_partitioned_table t join pg_class c on c.oid = t.partrelid
      join pg_namespace n on n.oid = c.relnamespace
      left join pg_inherits i on i.inhparent = c.oid
      where n.nspname = 'tenant' and c.relname = 'records_v2' group by 1`);
    expect(split).toEqual([{ strategy: 'h', parts: 32 }]);
  });
});

describe.each(STORAGES)('a row of the %s sample type', (storage) => {
  const json = storage === 'json' ? 'data' : 'extra';
  let tenant: TestTenant;
  let type: RecordTypeDef;
  const asClient = <T>(fn: (conn: SqlRunner) => Promise<T>) =>
    inTenant('client', tenant.target, tenant.tenantId, fn);
  const stored = async (id: string) => {
    const text = `select to_jsonb(r) as row from ${tableOf(type, 'shared')} r where r.id = $1::uuid`;
    return (await asClient((conn) => conn.query(text, [id])))[0]?.row as Record<string, unknown>;
  };
  beforeAll(async () => {
    // The subject is the shared table of §1.1 and `rt_sample`, not a type that moved (§1.10).
    tenant = await createTestTenant({ placement: 'shared' });
    type = sampleType(storage);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('has system values in columns, custom values under field ids (§1.4, §1.5, R35, R36)', async () => {
    const values = valuesById(type, fullValues);
    const db = getTenantDb(tenant.tenantId);
    const row = await insertRawRecord(db, type.id, values, fullSystem);
    expect(row).toEqual({ ...fullSystem, typeId: type.id, values });
    const raw = await stored(row.id);
    const { id, ownerId, createdAt, createdBy, updatedAt, updatedBy, version } = fullSystem;
    expect([raw.tenant_id, raw.id, raw.type_id, raw.owner_id, raw.version, raw.deleted_at]).toEqual(
      [tenant.tenantId, id, type.id, ownerId, version, null],
    );
    const stamps = [iso(raw.created_at), raw.created_by, iso(raw.updated_at), raw.updated_by];
    expect(stamps).toEqual([createdAt, createdBy, updatedAt, updatedBy]);
    const inJson: Record<string, unknown> = {};
    for (const f of type.fields) {
      const cell = raw[f.column ?? ''];
      const value = values[f.id];
      if (!f.column) inJson[f.id] = value;
      else if (f.type === 'money') {
        expect({ amount: cell, currency: raw[`${f.column}_currency`] }).toEqual(value);
      } else expect(f.type === 'dateTime' ? iso(cell) : cell, f.key).toEqual(value);
    }
    expect(Object.keys(inJson).every((key) => UUID.test(key))).toBe(true);
    expect(Object.keys(inJson).length).toBe(storage === 'json' ? 14 : 6);
    expect(raw[json]).toEqual(inJson);
  });

  it('gets the defaults of §7.2, and deletion is a column (§1.6, R35)', async () => {
    const db = getTenantDb(tenant.tenantId);
    const row = await insertRawRecord(db, type.id, {});
    const none = { ownerId: null, createdBy: null, updatedBy: null, version: 1, values: {} };
    expect(row).toMatchObject({ typeId: type.id, updatedAt: row.createdAt, ...none });
    expect(row.id).toMatch(UUID);
    const deletedAt = '2026-01-02T03:04:05.678Z';
    const raw = await stored((await insertRawRecord(db, type.id, {}, { deletedAt })).id);
    expect([iso(raw.deleted_at), raw[json]]).toEqual([deletedAt, {}]);
  });

  it('refuses a version below 1 and custom values that are no object (§1.1, §1.2)', async () => {
    const insert = (column: string, value: string) => {
      const text = `insert into ${tableOf(type, 'shared')} (tenant_id, id, type_id, ${column})
        values ($1, $2, $2, ${value})`;
      return asClient((conn) => countOrCode(conn, text, [tenant.tenantId, newId()]));
    };
    expect(await insert('version', '0')).toBe('23514');
    expect(await insert(json, `'[]'`)).toBe('23514');
    if (storage === 'table') expect(await insert('c_money', '100')).toBe('23514');
    expect(await insert(json, `'{}'`)).toBeNaN();
  });
});

describe('sampleSchema (§7.1)', () => {
  afterEach(() => vi.unstubAllEnvs());
  const fields = (schema: SchemaView) => schema.types.flatMap((t) => t.fields);
  const shape = (schema: SchemaView) =>
    schema.types.map((t) => [
      [t.key, t.storage, t.table, t.fields.find((f) => f.id === t.labelFieldId)?.key],
      t.fields.map((f) => [f.key, f.type, ...(f.column ? [f.column] : [])].join(' ')),
    ]);

  it('has a json type and a table type on rt_sample, each with the fourteen field types', () => {
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    const schema = sampleSchema();
    const columns = items(SAMPLE);
    expect(shape(schema)).toEqual([
      [['sample_json', 'json', undefined, 'text'], columns.map((c) => c.replace(/ c_\w+$/, ''))],
      [['sample_table', 'table', 'rt_sample', 'text'], columns],
    ]);
    const ids = [...schema.types, ...fields(schema)].map((x) => x.id);
    expect(ids.every((id) => UUID.test(id)) && new Set(ids).size === ids.length).toBe(true);
    expect(fields(schema).some((f) => f.indexed || f.required)).toBe(false);
    expect(schemaIssues(schema)).toEqual([]);
    expect(sampleSchema()).toEqual(schema);
  });

  it('marks every field indexed when SAMPLE_FORCE_INDEXED is 1, nothing else changes (§2.4)', () => {
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '');
    const plain = sampleSchema();
    vi.stubEnv('SAMPLE_FORCE_INDEXED', '1');
    const forced = sampleSchema();
    expect(fields(forced).every((f) => f.indexed === true)).toBe(true);
    const indexed = (type: RecordTypeDef) => type.fields.map((f) => ({ ...f, indexed: true }));
    expect(forced.types).toEqual(plain.types.map((t) => ({ ...t, fields: indexed(t) })));
  });
});

describe('short keys (§3.2, §3.3, R35)', () => {
  const [T1, F1, F2] = ['21', '22', '23'].map((n) => `018f3c00-0000-7000-8000-0000000000${n}`);
  const title = { id: F1, key: 'title', type: 'text' } as FieldDef;
  const note = { id: F2, key: 'note', type: 'longText' } as FieldDef;
  const schema = (type: Partial<RecordTypeDef> = {}, ...fields: FieldDef[]) => {
    const base = { id: T1, key: 'deal', storage: 'json', fields: fields.length ? fields : [title] };
    return { types: [{ ...base, ...type }] } as SchemaView;
  };
  const at = (fieldId?: string) => `types.${T1}${fieldId ? `.fields.${fieldId}` : ''}`;
  const codes = (issues: { path?: string; code: string }[]) =>
    issues.map((i) => `${i.code} ${i.path}`);

  const table = { storage: 'table', table: 'rt_sample' } as const;
  it.each<[string, SchemaView, string[]]>([
    ['the key of a type', schema({ key: 'deals' }), [`key_changed ${at()}`]],
    ['the key of a field', schema({}, { ...title, key: 'name' }), [`key_changed ${at(F1)}`]],
    ['the type of a field', schema({}, { ...title, type: 'number' }), [`type_changed ${at(F1)}`]],
    ['the storage setting', schema(table), [`storage_changed ${at()}`]],
    ['a new field, new flags', schema({}, { ...title, indexed: true, required: true }, note), []],
    ['a removed field', schema({ fields: [] }), []],
  ])('schemaChangeIssues: %s', (_name, after, expected) => {
    expect(codes(schemaChangeIssues(schema(), after))).toEqual(expected);
  });

  it.each<[string, SchemaView, string[]]>([
    ['a sound schema', schema({}, title, note), []],
    ['no short key', schema({}, { ...title, key: 'Deal Title' }), [`invalid_key ${at(F1)}`]],
    ['one key twice', schema({}, title, { ...note, key: 'title' }), [`duplicate_key ${at(F2)}`]],
    ['one id twice', schema({}, title, { ...note, id: title.id }), [`duplicate_id ${at(F1)}`]],
    ['an id that is no UUID', schema({}, { ...title, id: 'title' }), [`invalid_id ${at('title')}`]],
  ])('schemaIssues: %s', (_name, given, expected) => {
    expect(codes(schemaIssues(given))).toEqual(expected);
  });
});
