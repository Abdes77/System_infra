// Which fields of a record type get which kind of column when the type gets its own table
// (docs/design/part-33.md 2.4, 2.5). Pure: the order of the answer is the order of the fields.
import {
  type ColumnKind,
  FIELD_TYPES,
  type FieldTypeKey,
  type RecordTypeDef,
} from '../contract.ts';
import { INDEX_FIELD_TYPES } from '../store/index-entries.ts';
import { TYPE_MOVE_MAX_COLUMNS } from './constants.ts';

export interface MoveColumn {
  fieldId: string;
  kind: ColumnKind;
  /** The column also gets the index that serves sorting by the whole text. */
  text: boolean;
  /** The column gets the index of its kind. */
  indexed: boolean;
}

/** The column kinds of a generated table. */
const KINDS: ReadonlySet<ColumnKind> = new Set<ColumnKind>([
  'text',
  'numeric',
  'money',
  'date',
  'timestamptz',
  'boolean',
  'jsonb',
  'uuid',
]);

/**
 * The text types with a second index, for sorting by the whole text. `url` and `longText` are not
 * among them: an index row of PostgreSQL takes at most 2,704 bytes, a value of those types may be
 * larger, and a save would then fail.
 */
const SORT_INDEXED: ReadonlySet<FieldTypeKey> = new Set<FieldTypeKey>(['text', 'email', 'phone']);

/**
 * The types whose `indexed` flag gives an index: those the shared index serves today, and money. The
 * index of a text column holds its first 200 characters (TS10BS13), so a `url` is safe here.
 * `longText` never gets one.
 */
const INDEXABLE: ReadonlySet<FieldTypeKey> = new Set<FieldTypeKey>([...INDEX_FIELD_TYPES, 'money']);

/** The columns of the type: the first `TYPE_MOVE_MAX_COLUMNS` fields with a stored value. */
export function columnsOf(type: RecordTypeDef): MoveColumn[] {
  const columns: MoveColumn[] = [];
  for (const field of type.fields) {
    if (columns.length >= TYPE_MOVE_MAX_COLUMNS) break;
    const kind = Object.hasOwn(FIELD_TYPES, field.type) ? FIELD_TYPES[field.type].kind : null;
    if (kind === null || !KINDS.has(kind)) continue;
    if (field.computed && !field.computed.stored) continue;
    columns.push({
      fieldId: field.id,
      kind,
      text: SORT_INDEXED.has(field.type),
      indexed: field.indexed === true && INDEXABLE.has(field.type),
    });
  }
  return columns;
}
