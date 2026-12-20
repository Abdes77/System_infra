// @erp/records/testing: helpers for tests and tools (docs/contracts/records.md §7).
import { commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RawRecordOptions,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
  type Values,
} from './contract.ts';
import { indexTableOf, jsonRecordTable, tableOf } from './store/get.ts';
import { indexColumnOf, maintainIndex } from './store/index-entries.ts';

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

const NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;
const json = (value: unknown) => JSON.stringify(value);
const stamp = (value: string) => new Date(value).toISOString();

const legacyRun = (): boolean => process.env.RECORDS_TEST_LAYOUT === 'legacy';

/**
 * The table of the `json` types in the layout of this test run: `tenant.records_v2` unless
 * `RECORDS_TEST_LAYOUT=legacy`. For test SQL outside a tenant transaction; with a handle use
 * `recordTablesOf(db)`, which follows the tenant's own state.
 */
export const testRecordTable = (): string => (legacyRun() ? 'tenant.records' : 'tenant.records_v2');

/** The index table in the layout of this test run (see `testRecordTable`). */
export const testIndexTable = (): string =>
  legacyRun() ? 'tenant.record_index' : 'tenant.record_index_v2';

/**
 * The record tables of the tenant of `db` as its storage state names them now: the table of the
 * `json` types and the index table (`tenant.records` and `tenant.record_index` in `legacy` and
 * `copying`, `tenant.records_v2` and `tenant.record_index_v2` in `split`). Read in a read
 * transaction of `db`, so it follows the tenant's state, not the environment of the run. For
 * tests that name a record table in SQL text outside the store; a typed type keeps its own table.
 */
export async function recordTablesOf(db: TenantDb): Promise<{ records: string; index: string }> {
  return db.read(async () => ({ records: jsonRecordTable(), index: indexTableOf() }));
}

/**
 * records.md §7.2: writes one row as it is given, without the store, to the table of the tenant's
 * storage state. With `SAMPLE_FORCE_INDEXED=1` and no `opts.schema` (so a sample type, every field
 * flagged `indexed`), the same `commitChange` also writes the row's index entries of the
 * supported fields, as the store's write path does (none for a deleted row), and their state rows
 * with `ready` true, so the frozen read suites run through the index (records.md, Deviations
 * §7.2).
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

  const fieldById = new Map(type.fields.map((f) => [f.id, f]));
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

  const inJson: Values = {};
  for (const [fieldId, value] of Object.entries(values)) {
    const field = fieldById.get(fieldId);
    if (!field) throw new Error(`insertRawRecord: type ${type.key} has no field ${fieldId}`);
    if (type.storage === 'json' || !field.column) {
      inJson[fieldId] = value;
      continue;
    }
    if (!NAME_RE.test(field.column)) throw new Error(`insertRawRecord: bad column ${field.column}`);
    if (field.type === 'money') {
      const money = value as { amount: number; currency: string };
      add(field.column, '::bigint', money.amount);
      add(`${field.column}_currency`, '', money.currency);
    } else if (FIELD_TYPES[field.type].kind === 'jsonb') {
      add(field.column, '::jsonb', json(value));
    } else {
      add(field.column, '', value);
    }
  }
  if (type.storage === 'json') {
    add('data', '::jsonb', json(inJson));
  } else {
    if (!type.table || !NAME_RE.test(type.table)) throw new Error('insertRawRecord: bad table');
    add('extra', '::jsonb', json(inJson));
  }

  return commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'record.raw_insert' },
    action: 'record.raw_insert',
    object: { kind: 'record', id: row.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // The table of the tenant's layout (records.md §7.2), named inside this transaction.
      const text = `insert into ${tableOf(type)} (${columns.join(', ')}) values (${marks.join(', ')})`;
      await tx.query(text, params);
      if (forceIndexed) {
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
