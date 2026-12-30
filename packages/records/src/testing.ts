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
import { newRowValues } from './store/row-values.ts';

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

/** The type `typeId` of `schema`, which a raw row is written with. */
function rawTypeOf(typeId: string, schema: SchemaView): RecordTypeDef {
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) throw new Error(`insertRawRecord: no record type ${typeId}`);
  return type;
}

/** One raw row as it is given: what the helpers answer, and when it was deleted. */
interface RawRow {
  row: RecordRow;
  deletedAt: string | null;
}

function rawRow(type: RecordTypeDef, values: Values, opts: RawRecordOptions): RawRow {
  for (const fieldId of Object.keys(values)) {
    if (!type.fields.some((f) => f.id === fieldId)) {
      throw new Error(`insertRawRecord: type ${type.key} has no field ${fieldId}`);
    }
  }
  const createdAt = stamp(opts.createdAt ?? new Date().toISOString());
  const row: RecordRow = {
    id: opts.id ?? newId(),
    typeId: type.id,
    ownerId: opts.ownerId ?? null,
    createdAt,
    createdBy: opts.createdBy ?? null,
    updatedAt: opts.updatedAt === undefined ? createdAt : stamp(opts.updatedAt),
    updatedBy: opts.updatedBy ?? null,
    version: opts.version ?? 1,
    values,
  };
  return { row, deletedAt: opts.deletedAt == null ? null : stamp(opts.deletedAt) };
}

/** The index entries of raw rows just written, and the state rows of the type's fields (§7.2). */
async function writeRawEntries(
  tx: Parameters<typeof maintainIndex>[0],
  db: TenantDb,
  type: RecordTypeDef,
  ids: readonly string[],
): Promise<void> {
  const kept = type.fields.filter((f) => indexColumnOf(f) !== null).map((f) => f.id);
  await tx.query(
    `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
     select $1::uuid, $2::uuid, f.id, true, now() from unnest($3::uuid[]) as f(id)
     on conflict (tenant_id, type_id, field_id)
     do update set ready = true,
                   ready_at = coalesce(tenant.record_index_fields.ready_at, excluded.ready_at)`,
    [db.tenantId, type.id, kept],
  );
  for (const id of ids) await maintainIndex(tx, type, id);
}

/**
 * Writes raw rows and, with `forceIndexed`, their index entries. For inside a transaction: the
 * places of the values and the table (records.md §7.2) are those of the tenant's state in it. One
 * statement per set of columns, which follows from the fields of a row where fields have columns.
 */
async function writeRawRows(
  tx: Parameters<typeof maintainIndex>[0],
  db: TenantDb,
  type: RecordTypeDef,
  rows: readonly RawRow[],
  forceIndexed: boolean,
): Promise<void> {
  const statements = new Map<string, { params: unknown[]; rows: string[] }>();
  for (const { row, deletedAt } of rows) {
    const cells: [column: string, cast: string, value: unknown][] = [
      ['tenant_id', 'uuid', db.tenantId],
      ['id', 'uuid', row.id],
      ['type_id', 'uuid', type.id],
      ['owner_id', 'uuid', row.ownerId],
      ['created_at', 'timestamptz', row.createdAt],
      ['created_by', 'uuid', row.createdBy],
      ['updated_at', 'timestamptz', row.updatedAt],
      ['updated_by', 'uuid', row.updatedBy],
      ['version', 'int', row.version],
      ['deleted_at', 'timestamptz', deletedAt],
    ];
    // A long text goes to `data` with the rest, never to `data_long` (`split` false).
    const placed = newRowValues(type, row.values, false);
    for (const c of placed.columns) cells.push([c.column, c.cast, c.value]);
    cells.push([placed.jsonColumn, 'jsonb', JSON.stringify(placed.json)]);
    const columns = cells.map(([column]) => column).join(', ');
    const statement = statements.get(columns) ?? { params: [], rows: [] };
    statements.set(columns, statement);
    const marks = cells.map(([, cast, value]) => `$${statement.params.push(value)}::${cast}`);
    statement.rows.push(`(${marks.join(', ')})`);
  }
  for (const [columns, statement] of statements) {
    const into = `insert into ${tableOf(type)} (${columns})`;
    await tx.query(`${into} values ${statement.rows.join(', ')}`, statement.params);
  }
  // A moved type has the indexes of its own table instead.
  if (forceIndexed && !movedPlacement(type.id)) {
    await writeRawEntries(
      tx,
      db,
      type,
      rows.map(({ row }) => row.id),
    );
  }
}

/**
 * records.md §7.2: writes one row as it is given, without the store, to the table of the tenant's
 * storage state, or to the type's own table once it moved (§1.10). With `SAMPLE_FORCE_INDEXED=1`
 * and no `opts.schema` (so a sample type, every field flagged `indexed`), the same `commitChange`
 * also writes the row's index entries of the supported fields, as the store's write path does (none
 * for a deleted row), and their state rows with `ready` true, so the frozen read suites run through
 * the index (records.md, Deviations §7.2). A moved type has the indexes of its own table instead.
 */
export async function insertRawRecord(
  db: TenantDb,
  typeId: string,
  values: Values,
  opts: RawRecordOptions = {},
): Promise<RecordRow> {
  const forceIndexed = process.env.SAMPLE_FORCE_INDEXED === '1' && opts.schema === undefined;
  const type = rawTypeOf(typeId, opts.schema ?? sampleSchema());
  const raw = rawRow(type, values, opts);
  return commitChange(db, {
    actor: { userId: null, staffId: null, requestId: 'record.raw_insert' },
    action: 'record.raw_insert',
    object: { kind: 'record', id: raw.row.id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await writeRawRows(tx, db, type, [raw], forceIndexed);
      return raw.row;
    },
    audit: (r) => ({ typeId: r.typeId }),
    events: (r) => [{ topic: 'record.raw_inserted', payload: { typeId: r.typeId, id: r.id } }],
  });
}

/** How many rows one change of `insertRawRecords` writes. */
const RAW_BATCH = 500;

/**
 * The rows `insertRawRecord` writes for the same items, answered in their order, for a test that
 * needs many records to be there, not a write of each: one change per 500 rows, with one audit
 * row and one event for all of them, and a statement per set of columns, instead of a whole
 * transaction per row. It writes the index entries where `insertRawRecord` does
 * (`SAMPLE_FORCE_INDEXED=1` and no `schema`).
 */
export async function insertRawRecords(
  db: TenantDb,
  typeId: string,
  items: readonly { values: Values; opts?: Omit<RawRecordOptions, 'schema'> }[],
  schema?: SchemaView,
): Promise<RecordRow[]> {
  const forceIndexed = process.env.SAMPLE_FORCE_INDEXED === '1' && schema === undefined;
  const type = rawTypeOf(typeId, schema ?? sampleSchema());
  const out: RecordRow[] = [];
  for (let start = 0; start < items.length; start += RAW_BATCH) {
    const batch = items
      .slice(start, start + RAW_BATCH)
      .map(({ values, opts = {} }) => rawRow(type, values, opts));
    await commitChange(db, {
      actor: { userId: null, staffId: null, requestId: 'record.raw_insert' },
      action: 'record.raw_insert',
      object: { kind: 'record_type', id: typeId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => writeRawRows(tx, db, type, batch, forceIndexed),
      audit: () => ({ typeId, count: batch.length }),
      events: () => [{ topic: 'record.raw_inserted', payload: { typeId, count: batch.length } }],
    });
    out.push(...batch.map(({ row }) => row));
  }
  return out;
}
