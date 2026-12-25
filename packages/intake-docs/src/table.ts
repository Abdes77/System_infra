// The table shape of docs/design/part-40.md 14.1, declared here word for word until track TIMPS
// imports it from `@erp/intake` (design part-40-documents 10.1).
//
// Every row has exactly `columns.length` cells. Column names are unique in a table and never empty:
// a reader names an empty header `column_<n>` (n from 1) and a repeated one `<name>_2`, `<name>_3`.
// A reader gives values of a typed format as text in one fixed form: a number as its shortest
// decimal with `.`; a date as `YYYY-MM-DD`; a date with time as `YYYY-MM-DDTHH:mm:ss` (with `Z` or
// an offset only when the source holds one); a boolean as `true` or `false`. Text is kept as it is,
// not trimmed.

/** One cell as text, exactly as read; `null` is an empty cell. */
export type Cell = string | null;
export interface SourceTable {
  name: string;
  columns: string[];
  rows: Cell[][];
}
