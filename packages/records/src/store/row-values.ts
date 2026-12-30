// The one mapping from values to their places on a record row, for every write of the record
// store (records.md §1.4, §1.5): a typed column, `extra`, `data` or `data_long`. Values only ever
// become parameters; the only words of a schema that enter SQL text are column names that match
// the identifier pattern. Every function here works on the type as the running tenant transaction
// places it (`placedType`), so a write asks them inside its transaction.
import { FIELD_TYPES, type FieldDef, type RecordTypeDef, type ValuesPatch } from '../contract.ts';
import { isLongText } from '../sql/field-sql.ts';
import { isFilling, madeAs, movedPlacement, placedType } from './placement.ts';

const IDENT = /^[a-z][a-z0-9_]{0,62}$/;
const CASTS: Readonly<Record<string, string>> = {
  text: 'text',
  numeric: 'numeric',
  date: 'date',
  timestamptz: 'timestamptz',
  boolean: 'boolean',
  jsonb: 'jsonb',
  uuid: 'uuid',
};
/** The casts a computed value may have besides money (design part-07 2.20). */
const COMPUTED_CASTS: ReadonlySet<string> = new Set([
  'text',
  'numeric',
  'date',
  'timestamptz',
  'boolean',
]);

/** One typed column of a write, with the SQL cast of its parameter. */
export interface ColumnPart {
  column: string;
  cast: string;
  value: unknown;
}

/** A values patch by the places it goes to. */
export interface RowValues {
  columns: ColumnPart[];
  /**
   * What lives in `jsonColumn`; a `null` clears a key. On a moved type every field with a column is in
   * here too: its value while the column is `filling` or is of another kind (`madeAs`), else `null`, so
   * that no write leaves an older value of it in `extra`. A new row takes `newRowValues`.
   */
  json: Record<string, unknown>;
  jsonColumn: 'data' | 'extra';
  /** Split layout: the long-text values, which go to `data_long`. */
  long: Record<string, unknown>;
  /** Split layout: the long-text fields that are cleared. */
  cleared: string[];
}

/** The column of `field`, a field of the placed type `type`, or null when it has none. */
function columnIn(type: RecordTypeDef, field: FieldDef): string | null {
  if (type.storage !== 'table' || field.column === undefined) return null;
  if (!IDENT.test(field.column)) throw new Error(`field ${field.key} names no valid column`);
  return field.column;
}

/**
 * The column that holds the value of `field`, or null when it has none. `field` may be the configured
 * one, which names no column on a moved type: the field of the placed type decides.
 */
export function columnOfField(configured: RecordTypeDef, field: FieldDef): string | null {
  const type = placedType(configured);
  return columnIn(type, type.fields.find((f) => f.id === field.id) ?? field);
}

function fieldById(fields: ReadonlyMap<string, FieldDef>, type: RecordTypeDef, id: string) {
  const field = fields.get(id);
  if (!field) throw new Error(`type ${type.key} has no field ${id}`);
  return field;
}

/** The writes that empty the column of `made`, the field as its column was made. */
function emptied(made: FieldDef, column: string): ColumnPart[] {
  const { kind } = FIELD_TYPES[made.type];
  if (kind !== 'money') return [{ column, cast: CASTS[kind] as string, value: null }];
  return [
    { column, cast: 'bigint', value: null },
    { column: `${column}_currency`, cast: 'text', value: null },
  ];
}

/**
 * A values patch as writes on the row: `columns` for typed columns, `json` for what lives in
 * `data` or `extra`. In the split layout (`split`) the long-text values of a `json` type go to
 * `long` instead, and a `null` of one is listed in `cleared` (design part-02 2.20).
 *
 * `computed` is true for the writes of computed values, which differ in one rule: a computed
 * value that has a column is money or of `COMPUTED_CASTS`; a `jsonb` or `uuid` column is refused.
 */
export function rowValues(
  configured: RecordTypeDef,
  patch: ValuesPatch,
  split: boolean,
  computed = false,
): RowValues {
  const type = placedType(configured);
  const columns: ColumnPart[] = [];
  const json: Record<string, unknown> = {};
  const long: Record<string, unknown> = {};
  const cleared: string[] = [];
  const moved = movedPlacement(configured.id) !== undefined;
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  for (const [id, value] of Object.entries(patch)) {
    const field = fieldById(fields, type, id);
    const column = columnIn(type, field);
    const made = madeAs(field);
    // The second place of a value of a moved type, for every write of the store (records.md §1.10).
    if (moved && column !== null) json[id] = made || isFilling(field) ? value : null;
    if (made && column !== null) {
      // Its value is in `extra` alone; what the column still holds is of before this save.
      columns.push(...emptied(made, column));
    } else if (split && isLongText(type, field)) {
      if (value === null) cleared.push(id);
      else long[id] = value;
    } else if (column === null) {
      json[id] = value;
    } else if (field.type === 'money') {
      const money = value as { amount: number; currency: string } | null;
      columns.push({ column, cast: 'bigint', value: money ? money.amount : null });
      columns.push({
        column: `${column}_currency`,
        cast: 'text',
        value: money ? money.currency : null,
      });
    } else {
      const kind = FIELD_TYPES[field.type].kind;
      const cast = !computed || COMPUTED_CASTS.has(kind) ? CASTS[kind] : undefined;
      if (cast === undefined) throw new Error(`field ${field.key} has no computed type`);
      columns.push({
        column,
        cast,
        value: cast === 'jsonb' && value !== null ? JSON.stringify(value) : value,
      });
    }
  }
  return { columns, json, jsonColumn: type.storage === 'json' ? 'data' : 'extra', long, cleared };
}

/**
 * `rowValues` for a row that is inserted: there is no older value in `extra` to take away, and a
 * `null` would stay there as a key.
 */
export function newRowValues(
  configured: RecordTypeDef,
  values: ValuesPatch,
  split: boolean,
): RowValues {
  const row = rowValues(configured, values, split);
  if (movedPlacement(configured.id)) {
    for (const field of placedType(configured).fields) {
      if (field.column !== undefined && row.json[field.id] === null) delete row.json[field.id];
    }
  }
  return row;
}

/** `SET` items `<column> = $n::<cast>`; the values are pushed onto `params` in the same order. */
export function columnSets(columns: ColumnPart[], params: unknown[]): string[] {
  return columns.map((c) => {
    params.push(c.value);
    return `${c.column} = $${params.length}::${c.cast}`;
  });
}

/**
 * The `SET` items of the computed values of the column-backed `fields` over the JSON element `e.x`
 * of a statement that updates many rows: the element's `v` holds what `valuesOf` answers for a
 * row's patch, in the order of `sets`. A field the patch does not name is `null`.
 */
export function elementSets(
  type: RecordTypeDef,
  fields: FieldDef[],
): { sets: string[]; valuesOf(patch: ValuesPatch): unknown[] } {
  const columnsOf = (patch: ValuesPatch): ColumnPart[] => {
    const own = fields.map((f) => [f.id, Object.hasOwn(patch, f.id) ? patch[f.id] : null]);
    return rowValues(type, Object.fromEntries(own) as ValuesPatch, false, true).columns;
  };
  return {
    sets: columnsOf({}).map((c, i) => `${c.column} = (e.x -> 'v' ->> ${i})::${c.cast}`),
    valuesOf: (patch) => columnsOf(patch).map((c) => c.value),
  };
}
