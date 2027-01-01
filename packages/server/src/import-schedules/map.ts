// How the rows of an outside system become the file of an import, as design part 9, 2.43 asks:
// `importColumns` makes the header of T06C's import and the columns `connectorRows` reads,
// `importCells` its body, and `importTexts` the same rows for a person to look at. The import parses
// the cells again (`readRow` of `../procedures/csv-import.ts`) and reports the ones that fit no value;
// here nothing is judged and nothing fails, so one bad cell costs at most its own row.
import type { ImportDefinition } from '@erp/api-contract';
import type { Json } from '@erp/config';
import type { FieldDef, RecordTypeDef } from '@erp/records';
import type { RowsColumn } from '../datasources/index.ts';
import {
  type Column,
  columnsOf,
  LIST_SEPARATOR,
  neutralise,
  REFERENCE_SEPARATOR,
} from '../procedures/csv-import.ts';

export type ImportMapping = ImportDefinition['mapping'];

/** The column of an import's file that a mapping entry fills; undefined when the field has none. */
export const columnOf = (field: FieldDef, part: 'currency' | undefined): Column | undefined =>
  columnsOf([field]).find((c) => c.part === (part ?? 'value'));

export interface ImportColumns {
  /** The header row of the import: `<key>`, or `<key>_currency`. */
  header: string[];
  /** What `connectorRows` reads, in the same order. */
  columns: RowsColumn[];
  /** The field of each column, in the same order. */
  fields: FieldDef[];
}

/** The columns of a mapping `definitionIssues` found nothing wrong with; throws for another. */
export function importColumns(type: RecordTypeDef, mapping: ImportMapping): ImportColumns {
  const found = mapping.map(({ from, fieldId, part }) => {
    const field = type.fields.find((f) => f.id === fieldId);
    const column = field && columnOf(field, part);
    if (!column) throw new Error('the mapping was not judged');
    return { column, from };
  });
  return {
    header: found.map(({ column }) => column.header),
    columns: found.map(({ column, from }) => ({ key: column.header, type: 'raw', from })),
    fields: found.map(({ column }) => column.field),
  };
}

/** A date and a time of ISO 8601, in the forms outside systems write; group 1 is the date. */
const DATE_TIME =
  /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/**
 * A text without what the database cannot store: NUL characters (`jsonb` and text parameters
 * refuse them) and halves of surrogate pairs (`jsonb` refuses them). One of them would otherwise
 * fail the statement that stores a whole import.
 */
const storable = (text: string): string => text.replaceAll('\u0000', '').replace(/\p{Cs}/gu, '');

/**
 * A value of an outside system as the cell of an import for `field`: null is empty, a text stays
 * as it is but for what cannot be stored, a list becomes the list of a list field, a date with a
 * time its date for a `date` field (as written, no time zone moves it). Anything else is its JSON
 * text, in which such characters are harmless escapes, and the import reports the cell.
 */
export function cellText(value: Json | undefined, field: FieldDef): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const text = storable(value);
    if (field.type !== 'date') return text;
    return DATE_TIME.exec(text.trim())?.[1] ?? text;
  }
  if (typeof value !== 'object') return String(value);
  const separator =
    field.type === 'multiChoice'
      ? LIST_SEPARATOR
      : field.type === 'multiReference'
        ? REFERENCE_SEPARATOR
        : undefined;
  if (separator !== undefined && Array.isArray(value)) {
    const scalar = value.every((item) => item === null || typeof item !== 'object');
    const items = value.filter((i) => i !== null).map((i) => storable(String(i)));
    // An entry that holds the separator would be read as two values it is not.
    if (scalar && !items.some((i) => i.includes(separator))) return items.join(separator);
  }
  return JSON.stringify(value);
}

/** The texts of the rows `connectorRows` gave for the columns of these fields, as the import reads them. */
export const importTexts = (
  rows: readonly (readonly Json[])[],
  fields: readonly FieldDef[],
): string[][] => rows.map((row) => fields.map((field, i) => cellText(row[i], field)));

/**
 * The body of an import of these rows, its texts written like the cells of an export: the import takes
 * one quote off a cell that looks like a formula. A text of blanks alone stays one, so that a row of
 * them is still no row.
 */
export const importCells = (
  rows: readonly (readonly Json[])[],
  fields: readonly FieldDef[],
): string[][] =>
  importTexts(rows, fields).map((row) => row.map((t) => (t.trim() === '' ? t : neutralise(t))));
