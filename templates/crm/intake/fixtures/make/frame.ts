// What every maker uses: a row with its cells and the values expected of it, side by side, a
// table made of such rows, and the written form of an export.

import type { Cell, IntakeValue, RowIssue } from '../../../../../packages/intake/src/index.ts';
import { utf8 } from '../../../../../packages/intake-files/test/make/bytes.ts';
import type { ExpectedRow, ExportColumn, ExportTable, VendorExport } from '../types.ts';
import { nth, STAFF } from './people.ts';

/** One row while it is made. The cells are named by their header; one not named is empty. */
export interface Draft {
  sourceId: string | null;
  cells: Record<string, Cell>;
  values: Record<string, IntakeValue | undefined>;
  issues: ExpectedRow['issues'];
  limit?: ExpectedRow['limit'];
}

/** A row from what is known of the person or thing; a value that is `undefined` is none. */
export const draft = (
  sourceId: string | null,
  cells: Draft['cells'],
  values: Draft['values'],
): Draft => ({ sourceId, cells, values, issues: [] });

/** The headers of a table with what each fills; `own`: a column of the customer's own. */
export const columnsOf = (columns: Record<string, ExportColumn['to'] | 'own'>): ExportColumn[] =>
  Object.entries(columns).map(([header, to]) =>
    to === 'own' ? { header, to: null, own: true } : { header, to },
  );

export const link = (object: string, key: string): IntakeValue => ({ reference: { object, key } });
export const option = (optionId: string): IntakeValue => ({ option: { optionId } });
export const newOption = (word: string): IntakeValue => ({ option: { newOption: word } });

/** The owner of a record: the field of the template and the system's own owner. */
export const ownedBy = (field: string, i: number): Draft['values'] => {
  const user: IntakeValue = { user: { by: 'email', key: nth(STAFF, i).email } };
  return { [field]: user, ownerId: user };
};

/** The rows named get no cell in `header`, so no value and no issue of `keys` either. */
export function blank(rows: Draft[], at: number[], header: string, ...keys: string[]): void {
  for (const n of at) {
    const row = rowAt(rows, n);
    row.cells[header] = null;
    for (const key of keys) row.values[key] = undefined;
    row.issues = row.issues.filter(({ to }) => !keys.includes(to));
  }
}

/** One cell that cannot be read: each of its keys gets the issue in place of a value. */
export function unreadable(
  rows: Draft[],
  at: number,
  header: string,
  cell: string,
  code: RowIssue['code'],
  ...keys: string[]
): void {
  const row = rowAt(rows, at);
  row.cells[header] = cell;
  for (const key of keys) {
    row.values[key] = undefined;
    row.issues.push({ to: key, code });
  }
}

/**
 * What the status word of a lead gives: `status` the option of the template that means it, or the
 * issue of a word that no option means, for the inbox works with these options and an import adds
 * none; `old_status` always the word itself.
 */
export function leadStatus(
  options: Record<string, string>,
  word: string,
): { value: (field: string) => IntakeValue; issues: Record<string, RowIssue['code']> } {
  const optionId = options[word];
  return {
    value: (field) =>
      field === 'status' && optionId !== undefined ? option(optionId) : newOption(word),
    issues: optionId === undefined ? { status: 'unknown_option' } : {},
  };
}

export function rowAt(rows: Draft[], at: number): Draft {
  const row = rows[at];
  if (!row) throw new Error(`no row ${at}`);
  return row;
}

/** The required fields of each type, written down here so that the test can compare them. */
const REQUIRED: Record<string, string[]> = {
  company: ['name'],
  contact: ['last_name'],
  deal: ['name', 'stage'],
  lead: ['name'],
  note: ['body'],
  task: ['title'],
};

/** A table that gives records. */
export function recordTable(
  about: { file: string; name: string; profileTable: string; type: string },
  columns: ExportColumn[],
  drafts: Draft[],
): ExportTable {
  const required = REQUIRED[about.type];
  if (!required) throw new Error(`no required fields are known of ${about.type}`);
  return {
    ...about,
    columns,
    rows: drafts.map(({ cells }) => cellsOf(columns, cells)),
    expected: drafts.map(({ sourceId, values, issues, limit }) => {
      const given = Object.entries(values).filter(
        (entry): entry is [string, IntakeValue] => entry[1] !== undefined,
      );
      const kept: ExpectedRow['values'] = Object.fromEntries(given);
      return {
        sourceId,
        values: kept,
        issues,
        missingRequired: required.filter((key) => !Object.hasOwn(kept, key)),
        ...(limit && { limit }),
      };
    }),
  };
}

/** A table that gives none: left out by the profile, or of no profile (`profileTable: null`). */
export const otherTable = (
  about: { file: string; name: string; profileTable: string | null },
  headers: string[],
  rows: Cell[][],
): ExportTable => ({
  ...about,
  type: null,
  columns: headers.map((header) => ({ header, to: null })),
  rows,
  expected: [],
});

function cellsOf(columns: ExportColumn[], cells: Draft['cells']): Cell[] {
  const headers = columns.map(({ header }) => header);
  const stray = Object.keys(cells).find((header) => !headers.includes(header));
  if (stray !== undefined) throw new Error(`a cell for ${stray}, which is no column`);
  return headers.map((header) => cells[header] ?? null);
}

/** Texts that are there, joined as an address is. */
export const joinedAddress = (...parts: (string | null)[]): string | undefined =>
  parts.filter((part) => part !== null).join(', ') || undefined;

/** RFC 4180: rows end in CRLF; only a cell that needs quotes gets them. */
export function csv({ columns, rows }: ExportTable, separator = ','): string {
  const quoted = (cell: Cell) => {
    const text = cell ?? '';
    return /["\r\n]/.test(text) || text.includes(separator)
      ? `"${text.replaceAll('"', '""')}"`
      : text;
  };
  return [columns.map(({ header }) => header), ...rows]
    .map((row) => `${row.map(quoted).join(separator)}\r\n`)
    .join('');
}

/** The files of an export as committed, their paths from the folder of the fixtures. */
export function writtenFiles(made: VendorExport): { path: string; content: Uint8Array }[] {
  const expected = made.tables.flatMap(({ name, expected: rows }) =>
    rows.map((row, r) => `${JSON.stringify({ table: name, row: r + 1, ...row })}\n`),
  );
  return [
    ...made.files.map(({ name, content }) => ({ path: `files/${made.id}/${name}`, content })),
    { path: `expected/${made.id}.jsonl`, content: utf8(expected.join('')) },
  ];
}
