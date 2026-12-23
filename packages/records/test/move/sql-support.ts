// What the tests of the move SQL share: the json sample type and the same type on `rt_sample`,
// rows written as given, and both tables read as text without the code under test.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { RecordTypeDef, Values } from '../../src/index.ts';
import { type MovePair, movePair } from '../../src/move/sql.ts';
import { rowColumns, tableOf } from '../../src/store/get.ts';
import { sampleSchema } from '../../src/testing.ts';

export const ACTOR: Actor = { userId: newId(), staffId: null, requestId: 'test.move-sql' };

const sample = (storage: 'json' | 'table'): RecordTypeDef => {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
};
const COLUMNS = new Map(sample('table').fields.map((f) => [f.key, f.column]));

/** The json sample type, and the same ids on `rt_sample` with the columns of the table sample type. */
export const SOURCE: RecordTypeDef = sample('json');
export const TARGET: RecordTypeDef = {
  ...SOURCE,
  storage: 'table',
  table: 'rt_sample',
  fields: SOURCE.fields.map((f) => {
    const column = COLUMNS.get(f.key);
    return column ? { ...f, column } : f;
  }),
};
export const TYPE_ID = SOURCE.id;
/** A second type on the same two tables. */
export const OTHER_TYPE_ID = sample('table').id;

export const fid = (key: string): string => {
  const field = SOURCE.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
/** Values by the short keys of the sample fields. */
export const vals = (byKey: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(byKey).map(([key, value]) => [fid(key), value])) as Values;

/** `n` ids in order. */
export const orderedIds = (n: number): string[] => Array.from({ length: n }, () => newId()).sort();

/** One write transaction of the tenant. */
export function write<T>(db: TenantDb, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> {
  return commitChange(db, {
    actor: ACTOR,
    action: 'record.raw_insert',
    object: { kind: 'record', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'record.raw_inserted', payload: { typeId: TYPE_ID } }],
  });
}
export const moving = <T>(
  db: TenantDb,
  fn: (tx: TenantWriteTx, pair: MovePair) => Promise<T>,
): Promise<T> => write(db, async (tx) => fn(tx, await movePair(tx, SOURCE, TARGET)));
export const reading = <T>(
  db: TenantDb,
  fn: (tx: TenantReadTx, pair: MovePair) => Promise<T>,
): Promise<T> => db.read(async (tx) => fn(tx, await movePair(tx, SOURCE, TARGET)));

/** Sets the JSON of a source row as text, so a number keeps the form it is written in. */
export const setData = (db: TenantDb, id: string, data: string, long = '{}'): Promise<unknown> =>
  write(db, (tx) =>
    tx.query(
      `update ${tableOf(SOURCE)} r set data = $3::jsonb, data_long = $4::jsonb
        where r.tenant_id = $1::uuid and r.id = $2::uuid`,
      [tx.tenantId, id, data, long],
    ),
  );

export interface TextRow {
  id: string;
  vals: string;
  /** What the table keeps as JSON: `data` and `data_long`, or `extra`. */
  json: string;
  [column: string]: string | null;
}
const SYSTEM = [
  'tenant_id',
  'id',
  'type_id',
  'owner_id',
  'created_at',
  'created_by',
  'updated_at',
  'updated_by',
  'version',
  'deleted_at',
];

/** Every row of `typeId` in the table of `type`: system columns, all values and the JSON as text. */
export function rowsOf(db: TenantDb, type: RecordTypeDef, typeId = TYPE_ID): Promise<TextRow[]> {
  const [values, json] =
    type.storage === 'json'
      ? ['(r.data || r.data_long)::text', `r.data::text || ' ' || r.data_long::text`]
      : [`(select x.vals::text from (select ${rowColumns(type)}) x)`, 'r.extra::text'];
  const text = (table: string) =>
    `select ${SYSTEM.map((c) => `r.${c}::text as ${c}`).join(', ')}, ${values} as vals, ${json} as json
       from ${table} r where r.tenant_id = $1::uuid and r.type_id = $2::uuid order by r.id`;
  return db.read((tx) => tx.query<TextRow>(text(tableOf(type)), [tx.tenantId, typeId]));
}
/** The rows without the JSON, which differs between the two tables by design. */
export const sameOnBoth = (rows: TextRow[]) => rows.map(({ json: _, ...row }) => row);
