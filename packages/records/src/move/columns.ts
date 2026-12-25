// Which fields of a record type get which kind of column when the type gets its own table
// (docs/design/part-33.md 2.4, 2.5). Pure: the order of the answer is the order of the fields.
import {
  type ColumnKind,
  FIELD_TYPES,
  type FieldTypeKey,
  type RecordTypeDef,
} from '../contract.ts';
import { INDEX_FIELD_TYPES, TEXT_INDEX_TYPES } from '../store/index-entries.ts';
import { TYPE_MOVE_MAX_COLUMNS } from './constants.ts';

export interface MoveColumn {
  fieldId: string;
  kind: ColumnKind;
  /** When indexed, the column also gets the index on its whole value up to 500 characters. */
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
 * The types with a second index, on the whole value: every text the shared index keeps, and a
 * choice. A lookup of a value that many records share is then answered from the index alone. The
 * index leaves out a value of more than 500 characters, so a `url` or a computed text of any length
 * is saved (docs/DECISIONS.md, TS10BS13a). `longText` is never indexed.
 */
const WHOLE_INDEXED: ReadonlySet<FieldTypeKey> = new Set<FieldTypeKey>([
  ...TEXT_INDEX_TYPES,
  'choice',
]);

/**
 * The types whose `indexed` flag gives an index: those the shared index serves today, and money. The
 * index of a text column holds the md5 of the value, whose length never depends on the text's.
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
      text: WHOLE_INDEXED.has(field.type),
      indexed: field.indexed === true && INDEXABLE.has(field.type),
    });
  }
  return columns;
}
