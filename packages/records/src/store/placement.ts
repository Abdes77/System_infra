// Where the records of a type live for the running tenant transaction (docs/contracts/records.md
// §1.10; docs/design/part-33.md 2.1, 2.9). The configuration of a type never changes when its records
// move to a table of their own; the placement the transaction read is laid over the configured type
// here, and nowhere else: every SQL builder of the record store asks `placedType` first.
import { currentTenantStorage, currentTypePlacement, type TypePlacement } from '@erp/db';
import {
  type ColumnKind,
  FIELD_TYPES,
  type FieldDef,
  type FieldTypeKey,
  type RecordTypeDef,
  RecordTypeMovingError,
} from '../contract.ts';

/** The placement of a type for the running tenant transaction; undefined outside one too. */
function placementHere(typeId: string): TypePlacement | undefined {
  try {
    return currentTypePlacement(typeId);
  } catch {
    // No tenant transaction runs: pure uses of `fieldSql` and the refusal passes of a query, whose
    // text never reaches a database.
    return undefined;
  }
}

/** The placement of a type whose records are in its own table: `moved` or `reverting`. */
export type MovedPlacement = TypePlacement & Required<Pick<TypePlacement, 'table' | 'columns'>>;

function movedOf(typeId: string, placement: TypePlacement | undefined): MovedPlacement | undefined {
  if (placement?.state !== 'moved' && placement?.state !== 'reverting') return undefined;
  if (placement.table === undefined || placement.columns === undefined) {
    // Never the shared table instead: it holds the records as they were before the move.
    throw new Error(`the placement of record type ${typeId} names no table`);
  }
  return placement as MovedPlacement;
}

/**
 * The placement of the type when its records are in its own table for the running tenant
 * transaction; undefined otherwise, and outside a transaction.
 */
export const movedPlacement = (typeId: string): MovedPlacement | undefined =>
  movedOf(typeId, placementHere(typeId));

/** Every moved type of the running tenant transaction, by type id; throws outside one. */
export function movedPlacements(): Map<string, MovedPlacement> {
  const out = new Map<string, MovedPlacement>();
  for (const [typeId, placement] of Object.entries(currentTenantStorage().types)) {
    const moved = movedOf(typeId, placement);
    if (moved) out.set(typeId, moved);
  }
  return out;
}

/**
 * Marks a placed field whose column is `filling`: not every record has its value there yet, the others
 * have it in `extra`. A symbol, so no configuration can carry it.
 */
const FILLING = Symbol('filling');

/** True for a field of a placed type that is written to its column and to `extra` alike. */
export const isFilling = (field: FieldDef): boolean =>
  (field as FieldDef & { [FILLING]?: true })[FILLING] === true;

/** The field type a column is read as when the configuration has no field of its kind. */
export const TYPE_OF_KIND: Readonly<Record<ColumnKind, FieldTypeKey>> = {
  text: 'text',
  numeric: 'number',
  money: 'money',
  date: 'date',
  timestamptz: 'dateTime',
  boolean: 'boolean',
  jsonb: 'multiChoice',
  uuid: 'reference',
};

/** The type of the column of a placed field, where it is another than that of the field. */
const MADE_AS = Symbol('madeAs');

/**
 * The field as the column of its placed type was made: with a type of the column's kind when the field
 * took one of another kind since, which it may once no record holds a value. Such a field is saved in
 * `extra`, and every save empties the column; a value that is there all the same, because the type was
 * copied into its table after the change, is still read.
 */
export const madeAs = (field: FieldDef): FieldDef | undefined =>
  (field as FieldDef & { [MADE_AS]?: FieldDef })[MADE_AS];

/** True when `kind`, that of a column, is the kind of the values of `field`. */
export const isOfKind = (field: FieldDef, kind: ColumnKind): boolean =>
  FIELD_TYPES[field.type].kind === kind;

/**
 * The placed types already built. By placement first: that object is made for one tenant, type and
 * `rev` and never changes, so a new revision and another tenant never find an older answer. Then by
 * the type it was asked for: the type of a schema, or the one a reader sees, without hidden fields.
 */
const built = new WeakMap<TypePlacement, WeakMap<RecordTypeDef, RecordTypeDef>>();

/**
 * The type as its records are stored for the running tenant transaction. A `json` type whose
 * placement is `moved` or `reverting` is a `table` type here: its table is the generated one, each
 * field with a `live` column has that column, one whose column is `filling` has it too and is marked
 * (`isFilling`), one whose column is of another kind than its values is marked too (`madeAs`), and
 * every other field is in `extra`. In every other case, and outside a tenant
 * transaction, it is the very object given. Asking again with the answer gives the answer.
 */
export function placedType(type: RecordTypeDef): RecordTypeDef {
  if (type.storage !== 'json') return type;
  const placement = movedPlacement(type.id);
  if (!placement) return type;
  const { table, columns } = placement;
  let byType = built.get(placement);
  if (!byType) {
    byType = new WeakMap();
    built.set(placement, byType);
  }
  let placed = byType.get(type);
  if (!placed) {
    const fields = type.fields.map((field): FieldDef => {
      const row = Object.hasOwn(columns, field.id) ? columns[field.id] : undefined;
      if (row?.state !== 'live' && row?.state !== 'filling') return field;
      if (!isOfKind(field, row.kind)) {
        const own: FieldDef = { id: field.id, key: field.key, type: TYPE_OF_KIND[row.kind] };
        const other = { ...field, column: row.column, [MADE_AS]: own };
        return other;
      }
      if (row.state === 'live') return { ...field, column: row.column };
      const filling = { ...field, column: row.column, [FILLING]: true };
      return filling;
    });
    placed = { ...type, storage: 'table', table, fields };
    byType.set(type, placed);
  }
  return placed;
}

/**
 * True while the records of the type are on their way, into their own table (`switching`) or back
 * (`reverting`): reads go on, writes must wait. Only inside a tenant transaction; throws outside
 * one, where the answer would be a guess.
 */
export function isMoving(typeId: string): boolean {
  const state = currentTypePlacement(typeId)?.state;
  return state === 'switching' || state === 'reverting';
}

/**
 * Refuses a write of a record of `type` while the records of the type are on their way
 * (records.md §6.1; design part 33, "Writes in the window"). Every function that writes a record
 * row calls it before it writes anything.
 */
export function refuseWhileMoving(type: RecordTypeDef): void {
  if (isMoving(type.id)) throw new RecordTypeMovingError(type.id);
}
