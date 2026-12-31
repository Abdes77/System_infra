// The table shape of design part 40, 14.1, with the kind `document` it gained in TIMPU2.
// `@erp/intake` declares the same three types; neither package imports the other until TIMPS.
// `readSource` never returns `document`: that is the kind of the tables taken from what
// `@erp/intake-docs` reads.

/** One cell as text, exactly as read; `null` is an empty cell. */
export type Cell = string | null;

/** Every row has exactly `columns.length` cells; column names are unique and never empty. */
export interface SourceTable {
  name: string;
  columns: string[];
  rows: Cell[][];
}

export interface SourceBundle {
  kind: 'csv' | 'xlsx' | 'vcard' | 'json' | 'zip' | 'document';
  tables: SourceTable[];
}
