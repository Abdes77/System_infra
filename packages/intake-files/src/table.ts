// The table shape of design part 40, 14.1, word for word. `@erp/intake` declares the same three
// types; neither package imports the other until TIMPS.

/** One cell as text, exactly as read; `null` is an empty cell. */
export type Cell = string | null;

/** Every row has exactly `columns.length` cells; column names are unique and never empty. */
export interface SourceTable {
  name: string;
  columns: string[];
  rows: Cell[][];
}

export interface SourceBundle {
  kind: 'csv' | 'xlsx' | 'vcard' | 'json' | 'zip';
  tables: SourceTable[];
}
