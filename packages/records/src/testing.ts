// @erp/records/testing: helpers for tests and tools (docs/contracts/records.md §7).
import { commitChange, fieldColumn, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { movedSampleTable, testRecordPlacement } from '@erp/db/testing';
import type {
  FieldDef,
  FieldTypeKey,
  RawRecordOptions,
  RecordRow,
  RecordTypeDef,
  SchemaView,
  Values,
} from './contract.ts';
import { indexTableOf, tableOf } from './store/get.ts';
import { indexColumnOf, maintainIndex } from './store/index-entries.ts';
import { movedPlacement } from './store/placement.ts';
import { rowValues } from './store/row-values.ts';

const FIELDS: [key: string, type: FieldTypeKey, column?: string][] = [
  ['text', 'text', 'c_text'],
  ['long_text', 'longText'],
  ['number', 'number', 'c_numeric'],
  ['money', 'money', 'c_money'],
  ['date', 'date', 'c_date'],
  ['date_time', 'dateTime', 'c_timestamptz'],
  ['boolean', 'boolean', 'c_boolean'],
  ['choice', 'choice'],
  ['multi_choice', 'multiChoice', 'c_jsonb'],
  ['reference', 'reference', 'c_uuid'],
  ['user', 'user'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['url', 'url'],
];

// Fixed ids: `…0100` and `…0200` are the types, `…01nn` and `…02nn` their fields.
const sampleId = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const JSON_TYPE_ID = sampleId(0x100);
const TABLE_TYPE_ID = sampleId(0x200);
const OPTIONS: Record<string, string[]> = {
  choice: ['todo', 'doing', 'done'],
  multi_choice: ['red', 'green', 'blue'],
};

function sampleType(storage: 'json' | 'table', indexed: boolean): RecordTypeDef {
  const base = storage === 'json' ? 0x100 : 0x200;
  const fields = FIELDS.map(([key, type, column], i): FieldDef => {
    const options = OPTIONS[key];
    return {
      id: sampleId(base + 1 + i),
      key,
      type,
      ...(indexed ? { indexed: true } : {}),
      ...(storage === 'table' && column ? { column } : {}),
      ...(options ? { options: options.map((id) => ({ id })) } : {}),
      ...(type === 'reference' ? { targetTypeId: JSON_TYPE_ID } : {}),
    };
  });
  return {
    id: storage === 'json' ? JSON_TYPE_ID : TABLE_TYPE_ID,
    key: storage === 'json' ? 'sample_json' : 'sample_table',
    storage,
    ...(storage === 'table' ? { table: 'rt_sample' } : {}),
    labelFieldId: fields[0]?.id as string,
    fields,
  };
}

/** records.md §7.1: one `json` type and one `table` type on `rt_sample`, fourteen fields each. */
export function sampleSchema(): SchemaView {
  const indexed = process.env.SAMPLE_FORCE_INDEXED === '1';
  return { types: [sampleType('json', indexed), sampleType('table', indexed)] };
}

const stamp = (value: string) => new Date(value).toISOString();

const legacyRun = (): boolean => process.env.RECORDS_TEST_LAYOUT === 'legacy';

/** True when the json type `typeId` of a test tenant is in a generated table in this run. */
const movedInRun = (typeId: string): boolean =>
  typeId === JSON_TYPE_ID && testRecordPlacement() === 'moved';

/**
 * The table of the json type `typeId` (default: the sample one) in this test run:
 * `tenant.records_v2` unless `RECORDS_TEST_LAYOUT=legacy`, and for the sample type the generated
 * table of the run with `RECORDS_TEST_PLACEMENT=moved`. For test SQL outside a tenant transaction;
 * with a handle use `recordTablesOf(db)`, which follows the tenant's own state, also that of a
 * tenant made with `placement: 'shared'`.
 */
export const testRecordTable = (typeId: string = JSON_TYPE_ID): string => {
  if (movedInRun(typeId)) return `tenant.${movedSampleTable(typeId)}`;
  return legacyRun() ? 'tenant.records' : 'tenant.records_v2';
};

/**
 * The column of `testRecordTable(typeId)` with the values that have no column of their own: `extra`
 * in a generated table, else `data`. In the generated table of a run only the fourteen fields of
 * the sample type have a column, so there it holds every value of another field.
 */
export const testJsonColumn = (typeId: string = JSON_TYPE_ID): 'data' | 'extra' =>
  movedInRun(typeId) ? 'extra' : 'data';

const SAMPLE_FIELD_IDS: ReadonlySet<string> = new Set(FIELDS.map((_, i) => sampleId(0x101 + i)));

/**
 * SQL of the value of a field as text in a row of `testRecordTable(typeId)`: its column in a
 * generated table when it has one, else its key in `testJsonColumn(typeId)`. For the types that are
 * one column; not for money.
 */
export const testFieldText = (fieldId: string, typeId: string = JSON_TYPE_ID): string =>
  movedInRun(typeId) && SAMPLE_FIELD_IDS.has(fieldId)
    ? `${fieldColumn(fieldId)}::text`
    : `${testJsonColumn(typeId)} ->> '${fieldId}'`;

/**
 * The id for a json type a test makes itself and whose records should live where this run places
 * them: that of the sample type in a run with `RECORDS_TEST_PLACEMENT=moved`, whose placement every
 * test tenant has, else a new one. The type may have any fields; at most one such type a tenant.
 */
export const testJsonTypeId = (): string =>
  testRecordPlacement() === 'moved' ? JSON_TYPE_ID : newId();

/** The index table in the layout of this test run (see `testRecordTable`). */
export const testIndexTable = (): string =>
  legacyRun() ? 'tenant.record_index' : 'tenant.record_index_v2';

/**
 * The record tables of the tenant of `db` as its storage state names them now: the table of the
 * json type `typeId` (default: the sample one) and the index table (`tenant.records` and
 * `tenant.record_index` in `legacy` and `copying`, `tenant.records_v2` and
 * `tenant.record_index_v2` in `split`; a type that moved has its generated table). Read in a read
 * transaction of `db`, so it follows the tenant's state, not the environment of the run. For
 * tests that name a record table in SQL text outside the store; a typed type keeps its own table.
 */
export async function recordTablesOf(
  db: TenantDb,
  typeId: string = JSON_TYPE_ID,
): Promise<{ records: string; index: string }> {
  const type = { ...sampleType('json', false), id: typeId };
  return db.read(async () => ({
    records: tableOf(type).replaceAll('"', ''),
    index: indexTableOf(),
  }));
}

/**
 * records.md §7.2: writes one row as it is given, without the store, to the table of the tenant's
 * storage state, or to the type's own table once it moved (§1.10). With `SAMPLE_FORCE_INDEXED=1` and no `opts.schema` (so a sample type, every field
 * flagged `indexed`), the same `commitChange` also writes the row's index entries of the
 * supported fields, as the store's write path does (none for a deleted row), and their state rows
 * with `ready` true, so the frozen read suites run through the index (records.md, Deviations
 * §7.2). A moved type has the indexes of its own table instead.
 */
export async function insertRawRecord(
  db: TenantDb,
  typeId: string,
  values: Values,
  opts: RawRecordOptions = {},
): Promise<RecordRow> {
  const forceIndexed = process.env.SAMPLE_FORCE_INDEXED === '1' && opts.schema === undefined;
  const schema = opts.schema ?? sampleSchema();
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) throw new Error(`insertRawRecord: no record type ${typeId}`);
  const createdAt = stamp(opts.createdAt ?? new Date().toISOString());
  const row: RecordRow = {
    id: opts.id ?? newId(),
    typeId,
    ownerId: opts.ownerId ?? null,
    createdAt,
    createdBy: opts.createdBy ?? null,
    updatedAt: opts.updatedAt === undefined ? createdAt : stamp(opts.updatedAt),
    updatedBy: opts.updatedBy ?? null,
    version: opts.version ?? 1,
    values,
  };
  const deletedAt = opts.deletedAt == null ? null : stamp(opts.deletedAt);

  for (const fieldId of Object.keys(values)) {
    if (!type.fields.some((f) => f.id === fieldId)) {
      throw new Error(`insertRawRecord: type ${type.key} has no field ${fieldId}`);
    }
  }
  const columns: string[] = [];
  const marks: string[] = [];
  const params: unknown[] = [];
  const add = (column: string, cast: string, value: unknown) => {
    params.push(value);
    columns.push(column);
    marks.push(`$${params.length}${cast}`);
  };
  add('tenant_id', '::uuid', db.tenantId);
  add('id', '::uuid', row.id);
  add('type_id', '::uuid', typeId);
  add('owner_id', '::uuid', row.ownerId);
  add('created_at', '::timestamptz', row.createdAt);
  add('created_by', '::uuid', row.createdBy);
  add('updated_at', '::timestamptz', row.updatedAt);
  add('updated_by', '::uuid', row.updatedBy);
  add('version', '::int', row.version);
  add('deleted_at', '::timestamptz', deletedAt);

  return commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'record.raw_insert' },
    action: 'record.raw_insert',
    object: { kind: 'record', id: row.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // The places of the values and the table (records.md §7.2) are those of this transaction.
      // A long text goes to `data` with the rest, never to `data_long` (`split` false).
      const placed = rowValues(type, values, false);
      for (const c of placed.columns) add(c.column, `::${c.cast}`, c.value);
      add(placed.jsonColumn, '::jsonb', JSON.stringify(placed.json));
      const text = `insert into ${tableOf(type)} (${columns.join(', ')}) values (${marks.join(', ')})`;
      await tx.query(text, params);
      if (forceIndexed && !movedPlacement(typeId)) {
        const kept = type.fields.filter((f) => indexColumnOf(f) !== null).map((f) => f.id);
        await tx.query(
          `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
           select $1::uuid, $2::uuid, f.id, true, now() from unnest($3::uuid[]) as f(id)
           on conflict (tenant_id, type_id, field_id)
           do update set ready = true,
                         ready_at = coalesce(tenant.record_index_fields.ready_at, excluded.ready_at)`,
          [db.tenantId, typeId, kept],
        );
        await maintainIndex(tx, type, row.id);
      }
      return row;
    },
    audit: (r) => ({ typeId: r.typeId }),
    events: (r) => [{ topic: 'record.raw_inserted', payload: { typeId: r.typeId, id: r.id } }],
  });
}
