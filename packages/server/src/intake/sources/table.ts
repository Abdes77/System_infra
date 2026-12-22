// The table shape of docs/design/part-40.md section 14.1, word for word. The intake
// package of track TIMPK declares the same three; TIMPVW imports them from it and removes these.

/** One cell as text, exactly as read; `null` is an empty cell. */
export type Cell = string | null;
export interface SourceTable {
  name: string;
  columns: string[];
  rows: Cell[][];
}
export interface SourceBundle {
  kind: 'csv' | 'xlsx' | 'vcard' | 'json' | 'zip';
  tables: SourceTable[];
}
