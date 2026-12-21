// JSON lines of database rows (track T11F): the one place that turns rows into the lines of an
// archive entry or a retained file, shared by the export (`procedures/export.ts`, T11FS07's export
// runner) and the lifecycle work that writes rows out.
import type { Row } from '@erp/db';

/** JSON text of a row: big integers as strings, binary columns as base64. */
export function jsonText(row: Row): string {
  return JSON.stringify(row, function (this: Record<string, unknown>, key, value: unknown) {
    const original = this[key];
    if (original instanceof Uint8Array) return Buffer.from(original).toString('base64');
    return typeof value === 'bigint' ? value.toString() : value;
  });
}

/** The rows as JSON lines, each ended by a line feed, in UTF-8. */
export const jsonLines = (rows: Row[]): Buffer =>
  Buffer.from(rows.map((row) => `${jsonText(row)}\n`).join(''), 'utf8');
