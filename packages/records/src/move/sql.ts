// The statements that carry the records of a type from the shared table to a table with columns,
// compare the two and carry them back (docs/design/part-33.md 2.7). They work on any two record
// tables: the source is the json type, the target the same type, with the same ids, as a table
// type whose fields name their columns. Every function runs in a transaction of the tenant and
// every statement on records names the tenant ($1) and the type ($2). When they run, and what is
// saved between two of them, is not decided here.
//
// What becomes SQL text is a field id `fieldSql` checked as a UUID, a column it checked as an
// identifier, a table `tableOf` checked, or a name from the catalog. Ids of records, limits and
// the keys to take out of the JSON are parameters.
import { fieldColumn, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { FIELD_TYPES, type FieldDef, type RecordTypeDef } from '../contract.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { jsonRecordTable, rowColumns, tableOf, UUID } from '../store/get.ts';

/** The two sides of a move. Made by `movePair` in the transaction that uses it. */
export interface MovePair {
  readonly source: RecordTypeDef;
  readonly target: RecordTypeDef;
  /** `systemColumns` of the two tables. */
  readonly system: readonly string[];
  /**
   * Fields that took a type of another kind since their column was made: every value stays in `extra`
   * and the column is written empty. The target has the column all the same, so a value left in it
   * shows in every digest.
   */
  readonly kept: ReadonlySet<string>;
}
export type MoveSide = 'source' | 'target';

/** The rows of one side: how many, and the sum of their digests as a decimal string. */
export interface SideDigest {
  rows: number;
  sum: string;
}
export interface RangeDigest {
  /** The last id of the range, on either side: the next cursor. Null when no row follows. */
  last: string | null;
  source: SideDigest;
  target: SideDigest;
}
/** The digest of one record on each side; null on a side that does not have it. */
export interface RowDigest {
  id: string;
  source: string | null;
  target: string | null;
}
export interface UnfitField {
  recordId: string;
  fieldId: string;
}

const NIL = '00000000-0000-0000-0000-000000000000';
const quoted = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/**
 * The table of one side. The source is always the shared table: once the type is `moved` or
 * `reverting`, `tableOf` of the json type gives the target's table (records.md §1.10), and copying
 * back would write the target over itself.
 */
const sideTable = (pair: Pick<MovePair, 'target'>, side: MoveSide): string =>
  side === 'source' ? jsonRecordTable() : tableOf(pair.target);

const placedFields = (type: RecordTypeDef): FieldDef[] => type.fields.filter((f) => f.column);

/** The quoted columns of the target's fields, two for money. */
function fieldColumns(target: RecordTypeDef): string[] {
  return placedFields(target).flatMap((field) => {
    // A column of a table type is `r."<name>"`; `fieldSql` has checked the name.
    const f = fieldSql(target, field.id);
    return [f.sql, ...(f.currencySql ? [f.currencySql] : [])].map((sql) => sql.slice('r.'.length));
  });
}

/**
 * The columns both tables have but the values: `data`, `data_long`, `extra` and the columns of the
 * target's fields. From the catalog, so a column a later migration adds to both tables is copied
 * and compared without a change here.
 */
export async function systemColumns(
  tx: TenantReadTx,
  source: RecordTypeDef,
  target: RecordTypeDef,
): Promise<string[]> {
  if (source.storage !== 'json' || target.storage !== 'table' || source.id !== target.id) {
    throw new Error('a move needs a json type and the same type as a table type');
  }
  if (!UUID.test(source.id)) throw new Error('a move needs a type id that is a UUID');
  const values = new Set(['"data"', '"data_long"', '"extra"', ...fieldColumns(target)]);
  const rows = await tx.query<{ name: string }>(
    `select t.attname::text as name
       from pg_catalog.pg_attribute t
       join pg_catalog.pg_attribute s on s.attrelid = $1::text::regclass and s.attname = t.attname
      where t.attrelid = $2::text::regclass
        and t.attnum > 0 and not t.attisdropped and t.attgenerated = ''
        and s.attnum > 0 and not s.attisdropped and s.attgenerated = ''
      order by t.attnum`,
    [jsonRecordTable(), tableOf(target)],
  );
  return rows.map((r) => r.name).filter((name) => !values.has(quoted(name)));
}

/** The pair the other functions take. */
export async function movePair(
  tx: TenantReadTx,
  source: RecordTypeDef,
  target: RecordTypeDef,
  kept: ReadonlySet<string> = new Set(),
): Promise<MovePair> {
  return { source, target, system: await systemColumns(tx, source, target), kept };
}

/** The ids of the fields whose values go into their column. */
const columnKeys = (pair: MovePair): string[] =>
  placedFields(pair.target)
    .map((f) => f.id)
    .filter((id) => !pair.kept.has(id));

// ---------- parts of statements ----------

/** The rows of the type over the alias `r`, of either table. */
const OF_TYPE = 'r.tenant_id = $1::uuid and r.type_id = $2::uuid';
/** Which rows of the type a statement reads: its `from` clause over a table, the rows as `r`. */
type Rows = (table: string) => string;
/** The next rows after a cursor (null: from the start), by the primary key `(tenant_id, id)`. */
const nextRows =
  (after: number, limit: number): Rows =>
  (table) =>
    `from ${table} r where ${OF_TYPE}
        and r.id > coalesce($${after}::uuid, '${NIL}'::uuid) order by r.id limit $${limit}::int`;
/**
 * The rows of the ids that the query `ids` gives, each id once. Each is looked up by the primary
 * key; `offset 0` keeps that a loop. On a table without statistics, as a new one is, the planner
 * took `id = any(…)` as a filter and read every row of the tenant for each range.
 */
const rowsOfIds =
  (ids: string): Rows =>
  (table) =>
    `from (${ids}) i cross join lateral (
        select * from ${table} r where ${OF_TYPE} and r.id = i.id offset 0) r`;
/** The ids of an array parameter, each once. */
const idList = (n: number): string => `select distinct u.id from unnest($${n}::uuid[]) as u(id)`;

/** Only the split layout has `data_long` (records.md §1.1). */
const hasDataLong = (tx: TenantReadTx): boolean => tx.storage.records === 'split';
/** All values of a source row, those of removed fields too; a key in `data_long` wins (§1.4). */
const sourceValues = (tx: TenantReadTx): string =>
  hasDataLong(tx) ? '(r.data || r.data_long)' : 'r.data';

/**
 * Source rows with all their values in `data`, for a CTE named `batch`. `fieldSql` of the json type
 * reads them as it reads the table; the CTE is `materialized`, so the values of a row are put
 * together once and not once per field.
 */
function batchSql(tx: TenantReadTx, pair: MovePair, rows: Rows): string {
  const system = pair.system.map((c) => `r.${quoted(c)}`).join(', ');
  const long = hasDataLong(tx) ? ', r.data_long' : '';
  return `select ${system}, ${sourceValues(tx)} as data${long}
       ${rows(sideTable(pair, 'source'))}`;
}

/** Where the values of a row stand as JSON before they go into columns. */
interface ValueSource {
  /** The JSON of a row, keyed by field id. */
  json: 'r.data' | 'r.extra';
  /** The type whose `fieldSql` reads that JSON. */
  type: RecordTypeDef;
}
/** The rows of `batch`: all values in `data`. */
const sharedValues = (pair: MovePair): ValueSource => ({ json: 'r.data', type: pair.source });
/** `extra` of the generated table alone: the type without a column, as `fieldSql` reads it there. */
const extraValues = (pair: MovePair): ValueSource => ({
  json: 'r.extra',
  type: {
    ...pair.target,
    fields: pair.target.fields.map(({ column: _, ...field }): FieldDef => field),
  },
});

/** The field columns of a row of `from`, in the order of `fieldColumns`; empty for a `kept` field. */
function castFields(pair: MovePair, guarded: boolean, from = sharedValues(pair)): string[] {
  return placedFields(pair.target).flatMap((field) => {
    const f = fieldSql(from.type, field.id);
    const kind = FIELD_TYPES[f.type].kind;
    if (pair.kept.has(field.id)) {
      return kind === 'money' ? ['null::bigint', 'null::text'] : [`null::${kind}`];
    }
    let sql = f.sql;
    if (guarded && kind !== 'text' && kind !== 'jsonb') {
      // `fieldSql` refuses a field id that is not a UUID, so the id is safe as a literal.
      const [raw, type] =
        kind === 'money'
          ? [`${from.json}->'${field.id}'->>'amount'`, 'bigint']
          : [`${from.json}->>'${field.id}'`, kind];
      sql = `case when pg_input_is_valid(${raw}, '${type}') then ${f.sql} end`;
    }
    // In `extra` a key may hold the JSON `null`, which is no value.
    if (kind === 'jsonb' && from.json === 'r.extra') sql = `nullif(${sql}, 'null')`;
    return f.currencySql ? [sql, f.currencySql] : [sql];
  });
}

/** Rows of one side as `x`: `row_id`, the system columns as `s0`, `s1`, … and the values `vals`. */
function sideSql(tx: TenantReadTx, pair: MovePair, side: MoveSide, rows: Rows): string {
  const system = pair.system.map((c, i) => `r.${quoted(c)} as s${i}`).join(', ');
  const values = side === 'source' ? `${sourceValues(tx)} as vals` : rowColumns(pair.target);
  return `(select r.id as row_id, ${system}, ${values}
       ${rows(sideTable(pair, side))}) x`;
}

/** `row_id` and `digest` of rows of one side. `row(…)::text` tells an empty text from no value. */
function digestSql(tx: TenantReadTx, pair: MovePair, side: MoveSide, rows: Rows): string {
  const system = pair.system.map((_, i) => `x.s${i}::text`).join(', ');
  return `select x.row_id,
         ('x' || left(md5(row(${system}, x.vals::text)::text), 16))::bit(64)::bigint::numeric as digest
    from ${sideSql(tx, pair, side, rows)}`;
}

/**
 * `ids`: the first ids after the cursor ($3) of both sides together, as many as the limit ($4).
 * `source` and `target`: the digests of exactly these ids.
 */
const rangeSql = (tx: TenantReadTx, pair: MovePair): string =>
  digestsSql(tx, pair, nextRows(3, 4), 'order by u.id limit $4::int');
/** Every id after the cursor ($3) up to the last one ($4). */
const UP_TO = `r.id > coalesce($3::uuid, '${NIL}'::uuid) and r.id <= $4::uuid`;
/** The same as `rangeSql` for the ids of `UP_TO`. */
const upToSql = (tx: TenantReadTx, pair: MovePair): string =>
  digestsSql(
    tx,
    pair,
    (table) => `from ${table} r where ${OF_TYPE}
        and ${UP_TO}`,
  );

function digestsSql(tx: TenantReadTx, pair: MovePair, rows: Rows, end = ''): string {
  const ids = (side: MoveSide) => `(select r.id ${rows(sideTable(pair, side))})`;
  const inRange = rowsOfIds('select n.id from ids n');
  return `with ids as materialized (
    select u.id from (${ids('source')} union ${ids('target')}) u ${end}
  ), source as materialized (${digestSql(tx, pair, 'source', inRange)}
  ), target as materialized (${digestSql(tx, pair, 'target', inRange)})`;
}

const idsOf = (rows: { id: string }[]): string[] => rows.map((r) => r.id);

// ---------- source to target ----------

/** Writes the source rows `rows` selects; `$3` are the ids of the fields that go into a column. */
async function copyRows(
  tx: TenantWriteTx,
  pair: MovePair,
  rows: Rows,
  params: unknown[],
): Promise<string[]> {
  const system = pair.system.map(quoted);
  const columns = [...system, ...fieldColumns(pair.target), 'extra'];
  const values = [
    ...system.map((c) => `r.${c}`),
    ...castFields(pair, false),
    'r.data - $3::text[]',
  ];
  const text = `with batch as materialized (
    ${batchSql(tx, pair, rows)}
  ), written as (
    insert into ${sideTable(pair, 'target')} as t (${columns.join(', ')})
    select ${values.join(', ')} from batch r
    ${upsert(columns)}
    returning t.id
  )
  select w.id::text as id from written w order by w.id`;
  const keys = columnKeys(pair);
  return idsOf(
    await tx.query<{ id: string }>(text, [tx.tenantId, pair.source.id, keys, ...params]),
  );
}

/** Every column again, for a row of the same type; a record of another type is never taken over. */
const upsert = (columns: string[]): string =>
  `on conflict (tenant_id, id) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}
     where t.type_id = excluded.type_id`;

/**
 * Copies the next `limit` source rows after the cursor, soft-deleted ones too, over what the
 * target has. Values without a column stay in `extra`, those of removed fields and of `kept` ones too.
 * A value that does not cast fails the statement; `findUnfit` with the same arguments names it. The
 * ids written, in order: the last one is the next cursor, none means the end.
 */
export function copyAfter(
  tx: TenantWriteTx,
  pair: MovePair,
  after: string | null,
  limit: number,
): Promise<string[]> {
  return copyRows(tx, pair, nextRows(4, 5), [after, limit]);
}

/** Copies the source rows among `ids`, as `copyAfter` does. */
export function copyIds(
  tx: TenantWriteTx,
  pair: MovePair,
  ids: readonly string[],
): Promise<string[]> {
  return copyRows(tx, pair, rowsOfIds(idList(4)), [ids]);
}

/** Deletes the target rows among `ids` whose source row is gone; the ids deleted. */
export async function deleteGone(
  tx: TenantWriteTx,
  pair: MovePair,
  ids: readonly string[],
): Promise<string[]> {
  // The source row is looked for by a subselect on the primary key, never by an anti join.
  // `exists (select from gone)` is asked once: with nothing gone the delete reads no row.
  const text = `with gone as materialized (
    select r.id ${rowsOfIds(idList(3))(sideTable(pair, 'target'))}
     where (select true from ${sideTable(pair, 'source')} s
             where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.id = r.id) is null
  ), deleted as (
    delete from ${sideTable(pair, 'target')} r
     where ${OF_TYPE} and exists (select from gone) and r.id = any(array(select g.id from gone g))
    returning r.id
  )
  select d.id::text as id from deleted d order by d.id`;
  return idsOf(await tx.query<{ id: string }>(text, [tx.tenantId, pair.source.id, ids]));
}

/**
 * The first field, by record id and then in the order of the fields, whose value would not come
 * back unchanged through its column, among the `limit` source rows after the cursor: not a valid
 * input for the column, money without an amount or a currency, or a value that reads back
 * differently. Null when all fit.
 */
export function findUnfit(
  tx: TenantReadTx,
  pair: MovePair,
  after: string | null,
  limit: number,
): Promise<UnfitField | null> {
  return unfitIn(tx, pair, nextRows(4, 5), [after, limit]);
}

/** `findUnfit` among the source rows of `ids`: names the value that made `copyIds` fail. */
export function findUnfitIds(
  tx: TenantReadTx,
  pair: MovePair,
  ids: readonly string[],
): Promise<UnfitField | null> {
  return unfitIn(tx, pair, rowsOfIds(idList(4)), [ids]);
}

/** The look of the two above over the source rows `rows` selects; `$3` are the field ids. */
async function unfitIn(
  tx: TenantReadTx,
  pair: MovePair,
  rows: Rows,
  more: unknown[],
): Promise<UnfitField | null> {
  const columns = fieldColumns(pair.target);
  const keys = columnKeys(pair);
  if (keys.length === 0) return null;
  const row = [
    ...pair.system.map((c) => `r.${quoted(c)}`),
    ...castFields(pair, true).map((sql, i) => `${sql} as ${columns[i]}`),
    `'{}'::jsonb as extra`,
    'r.data as stored',
  ];
  // `r` in `read` is the row the copy would write, read as the target table is read.
  const text = `with batch as materialized (
    ${batchSql(tx, pair, rows)}
  ), read as materialized (
    select r.stored, r.id as row_id, ${rowColumns(pair.target)}
      from (select ${row.join(', ')} from batch r) r
  )
  select x.id as "recordId", v.key as "fieldId"
    from read x cross join lateral jsonb_each(x.stored) v
   where v.key = any($3::text[]) and (x.vals->v.key)::text is distinct from v.value::text
   order by x.row_id, array_position($3::text[], v.key)
   limit 1`;
  const params = [tx.tenantId, pair.source.id, keys, ...more];
  return (await tx.query<UnfitField & Record<string, unknown>>(text, params))[0] ?? null;
}

// ---------- `extra` to the columns of the same row ----------
//
// The backfill of fields added after the move. Here the target of the pair has a column for the fields
// that are filled and for no other, and its source is not read. `r` is always the row of the generated
// table itself, never a copy of it: a save that commits between the look and the update is then what
// the update works on.

/** The next ids of the type in its generated table after the cursor, soft-deleted ones too. */
export async function nextIds(
  tx: TenantReadTx,
  pair: MovePair,
  after: string | null,
  limit: number,
): Promise<string[]> {
  const text = `select r.id::text as id ${nextRows(3, 4)(sideTable(pair, 'target'))}`;
  return idsOf(await tx.query<{ id: string }>(text, [tx.tenantId, pair.target.id, after, limit]));
}

/**
 * Sets the columns of the pair from `extra` where they differ, in the rows after the cursor up to `last`;
 * how many rows. A row without the key keeps its column: a save may have put the value there alone.
 * `version` and the times stay. By a range and not by a list of ids, as `emptyTarget` of copy.ts.
 */
export async function fillColumns(
  tx: TenantWriteTx,
  pair: MovePair,
  after: string | null,
  last: string,
): Promise<number> {
  const values = castFields(pair, true, extraValues(pair));
  // One per column, so money has it twice; `fieldSql` has checked the ids as UUIDs.
  const parts = placedFields(pair.target).flatMap((field) => {
    const held = `r.extra ? '${field.id}'`;
    return FIELD_TYPES[field.type].kind === 'money' ? [held, held] : [held];
  });
  const columns = fieldColumns(pair.target);
  const sets = columns.map(
    (c, i) => `${c} = case when ${parts[i]} then ${values[i]} else r.${c} end`,
  );
  const differs = columns.map((c, i) => `(${parts[i]} and r.${c} is distinct from ${values[i]})`);
  const rows = await tx.query(
    `update ${sideTable(pair, 'target')} r set ${sets.join(', ')}
      where ${OF_TYPE} and ${UP_TO}
        and (${differs.join(' or ')})
     returning r.id`,
    [tx.tenantId, pair.target.id, after, last],
  );
  return rows.length;
}

/**
 * Each field of the pair with a value in `extra` that would not come back unchanged through its column
 * (as `findUnfit` says it), with the first such record among `ids`.
 */
export function unfitExtra(
  tx: TenantReadTx,
  pair: MovePair,
  ids: readonly string[],
): Promise<UnfitField[]> {
  const columns = fieldColumns(pair.target);
  const row = [
    ...pair.system.map((c) => `r.${quoted(c)}`),
    ...castFields(pair, true, extraValues(pair)).map((sql, i) => `${sql} as ${columns[i]}`),
    `'{}'::jsonb as extra`,
    'r.extra as stored',
  ];
  const text = `with read as materialized (
    select r.stored, r.id as row_id, ${rowColumns(pair.target)}
      from (select ${row.join(', ')} ${rowsOfIds(idList(4))(sideTable(pair, 'target'))}) r
  )
  select distinct on (v.key) x.id as "recordId", v.key as "fieldId"
    from read x cross join lateral jsonb_each(x.stored) v
   where v.key = any($3::text[]) and v.value <> 'null'::jsonb
     and (x.vals->v.key)::text is distinct from v.value::text
   order by v.key, x.row_id`;
  const keys = columnKeys(pair);
  return tx.query<UnfitField & Record<string, unknown>>(text, [
    tx.tenantId,
    pair.target.id,
    keys,
    ids,
  ]);
}

/**
 * Takes the keys of `fieldIds`, whose columns are live, out of `extra` in the rows of such a range; how
 * many had one. A key stays where its column is empty: it is then the only place of a value, saved since
 * the field took a type of another kind, whatever type the run that strips was given.
 */
export async function stripKeys(
  tx: TenantWriteTx,
  pair: MovePair,
  fieldIds: readonly string[],
  after: string | null,
  last: string,
): Promise<number> {
  const taken = fieldIds.map((id) => {
    // It becomes part of the text, as the column made of it.
    if (!UUID.test(id)) throw new Error('a field id that is not a UUID');
    const held = `(r.${quoted(fieldColumn(id))} is not null or r.extra->'${id}' = 'null'::jsonb)`;
    return `case when r.extra ? '${id}' and ${held} then '${id}' end`;
  });
  const rows = await tx.query(
    `update ${sideTable(pair, 'target')} r
        set extra = r.extra - array_remove(array[${taken.join(', ')}]::text[], null)
      where ${OF_TYPE} and ${UP_TO} and r.extra ?| $5::text[]
        and (${taken.map((sql) => `${sql} is not null`).join(' or ')})
     returning r.id`,
    [tx.tenantId, pair.target.id, after, last, fieldIds],
  );
  return rows.length;
}

// ---------- comparing ----------

/**
 * The count and the sum of the digests on each side, over the first `limit` ids after the cursor of
 * both sides together: a row only the target has is seen too. Equal rows give equal sums in any
 * order.
 */
export async function digestRange(
  tx: TenantReadTx,
  pair: MovePair,
  after: string | null,
  limit: number,
): Promise<RangeDigest> {
  const sum = (side: MoveSide) => `(select jsonb_build_object('rows', count(*),
           'sum', coalesce(sum(d.digest), 0)::text) from ${side} d) as ${side}`;
  const text = `${rangeSql(tx, pair)}
  select (select i.id::text from ids i order by i.id desc limit 1) as last,
         ${sum('source')}, ${sum('target')}`;
  const params = [tx.tenantId, pair.source.id, after, limit];
  const [row] = await tx.query<RangeDigest & Record<string, unknown>>(text, params);
  if (!row) throw new Error('digestRange: no answer');
  return row;
}

/**
 * The ids of the range of `digestRange` that differ or are on one side only, in order. With `last`,
 * the one `digestRange` answered, all ids up to it: counted anew, the range of this later statement
 * would end earlier once a record was made inside it, and the ids behind would go unread.
 */
export async function differingIds(
  tx: TenantReadTx,
  pair: MovePair,
  after: string | null,
  limit: number,
  last: string | null = null,
): Promise<string[]> {
  const text = `${last === null ? rangeSql(tx, pair) : upToSql(tx, pair)}
  select i.id::text as id
    from ids i left join source s on s.row_id = i.id left join target t on t.row_id = i.id
   where s.digest is distinct from t.digest
   order by i.id`;
  const params = [tx.tenantId, pair.source.id, after, last ?? limit];
  return idsOf(await tx.query<{ id: string }>(text, params));
}

/** The digest of each of `ids` on both sides, in order of the ids, each once. */
export async function digestIds(
  tx: TenantReadTx,
  pair: MovePair,
  ids: readonly string[],
): Promise<RowDigest[]> {
  const listed = rowsOfIds(idList(3));
  const text = `with source as materialized (${digestSql(tx, pair, 'source', listed)}
  ), target as materialized (${digestSql(tx, pair, 'target', listed)})
  select i.id::text as id, s.digest::text as source, t.digest::text as target
    from (${idList(3)}) i
    left join source s on s.row_id = i.id left join target t on t.row_id = i.id
   order by i.id`;
  return tx.query<RowDigest & Record<string, unknown>>(text, [tx.tenantId, pair.source.id, ids]);
}

/** All rows of the type on one side, and those not soft-deleted. */
export async function countRows(
  tx: TenantReadTx,
  pair: MovePair,
  side: MoveSide,
): Promise<{ all: number; live: number }> {
  const [row] = await tx.query<{ all: number; live: number }>(
    `select count(*)::int as "all", (count(*) filter (where r.deleted_at is null))::int as live
       from ${sideTable(pair, side)} r where ${OF_TYPE}`,
    [tx.tenantId, pair.source.id],
  );
  return row ?? { all: 0, live: 0 };
}

// ---------- target to source ----------

/**
 * Copies the next `limit` target rows after the cursor back over what the source has: the values
 * in `data`, `data_long` empty (a key left there would win the read), every system column as it
 * is. The ids written, as `copyAfter` answers them.
 */
export async function copyBack(
  tx: TenantWriteTx,
  pair: MovePair,
  after: string | null,
  limit: number,
): Promise<string[]> {
  const long = hasDataLong(tx);
  const columns = [...pair.system.map(quoted), 'data', ...(long ? ['data_long'] : [])];
  const values = [
    ...pair.system.map((_, i) => `x.s${i}`),
    'x.vals',
    ...(long ? [`'{}'::jsonb`] : []),
  ];
  const text = `with written as (
    insert into ${sideTable(pair, 'source')} as t (${columns.join(', ')})
    select ${values.join(', ')} from ${sideSql(tx, pair, 'target', nextRows(3, 4))}
    ${upsert(columns)}
    returning t.id
  )
  select w.id::text as id from written w order by w.id`;
  const params = [tx.tenantId, pair.source.id, after, limit];
  return idsOf(await tx.query<{ id: string }>(text, params));
}
