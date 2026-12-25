// The table shape of design part 40, 14.1: what `@erp/intake-files` reads and this package
// understands. Each of the two packages declares these three types itself until TIMPS.

/** One cell as text, exactly as read; `null` is an empty cell. */
export type Cell = string | null;
export interface SourceTable {
  name: string;
  columns: string[];
  rows: Cell[][];
}
export interface SourceBundle {
  kind: 'csv' | 'xlsx' | 'vcard' | 'json' | 'zip' | 'document';
  tables: SourceTable[];
}

/**
 * Throws a `TypeError` naming the first broken rule of the table shape. The message holds the
 * table's name and indexes, never the text of a cell.
 */
export function assertTable(table: SourceTable): void {
  const { columns, rows } = table;
  const fail = (rule: string): never => {
    throw new TypeError(`table "${table.name}": ${rule}`);
  };
  // Indexed loops: `forEach` would pass over the holes of a sparse array.
  for (let c = 0; c < columns.length; c++) {
    const name = columns[c];
    if (typeof name !== 'string' || name.trim() === '') fail(`column ${c} has an empty name`);
  }
  const seen = new Set<string>();
  for (let c = 0; c < columns.length; c++) {
    const name = columns[c] as string;
    if (seen.has(name)) fail(`column ${c} repeats the name of an earlier column`);
    seen.add(name);
  }
  for (let r = 0; r < rows.length; r++) {
    const length = rows[r]?.length ?? 0;
    if (length !== columns.length) {
      fail(`row ${r} has ${length} cells, expected ${columns.length}`);
    }
  }
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] as Cell[];
    for (let c = 0; c < columns.length; c++) {
      const cell = row[c];
      if (cell !== null && typeof cell !== 'string') {
        fail(`row ${r}, column ${c} is neither text nor null`);
      }
    }
  }
}
