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

/** The size of a LineBuffer's chunks. */
export const LINE_CHUNK_BYTES = 1024 * 1024;

/**
 * The lines of one archive entry, collected row by row as bytes: the same bytes as `jsonLines` of
 * those rows. A row is let go as soon as it was added, and the memory is used again after `reset`,
 * so what a run of entries holds is the bytes of its largest entry and never its rows. (Rows and
 * strings held for a whole entry outlive the short collections of the heap and stay as garbage
 * until the next full one: that was hundreds of megabytes in an export slice, T11FS15ab.)
 */
export class LineBuffer {
  /** Chunks of LINE_CHUNK_BYTES, kept for the next entry; the first `used` hold bytes of this one. */
  private readonly chunks: Buffer[] = [];
  private used = 0;
  /** Bytes written into the last used chunk. */
  private filled = 0;
  private readonly done: Buffer[] = [];
  /** Rows added since the last reset. */
  rows = 0;

  /** Adds the line of one row. */
  add(row: Row): void {
    const text = jsonText(row);
    const size = Buffer.byteLength(text, 'utf8') + 1;
    let into: Buffer;
    if (size > LINE_CHUNK_BYTES) {
      // A line longer than a chunk is a piece of its own, not kept after the entry.
      this.closeChunk();
      into = Buffer.allocUnsafeSlow(size);
      this.done.push(into);
    } else {
      if (this.filled === 0 || this.filled + size > LINE_CHUNK_BYTES) {
        this.closeChunk();
        this.chunks[this.used] ??= Buffer.allocUnsafeSlow(LINE_CHUNK_BYTES);
        this.used += 1;
      }
      const chunk = this.chunks[this.used - 1] as Buffer;
      into = chunk.subarray(this.filled, this.filled + size);
      this.filled += size;
    }
    into.write(text, 0, size - 1, 'utf8');
    into[size - 1] = 0x0a;
    this.rows += 1;
  }

  /** The bytes of the lines, in order, in pieces; they are valid until `reset`. */
  pieces(): Buffer[] {
    this.closeChunk();
    return [...this.done];
  }

  /** Empties the buffer and keeps its chunks for the next entry. */
  reset(): void {
    this.done.length = 0;
    this.used = 0;
    this.filled = 0;
    this.rows = 0;
  }

  /** Ends the chunk being filled: its bytes are a piece. */
  private closeChunk(): void {
    if (this.filled === 0) return;
    this.done.push((this.chunks[this.used - 1] as Buffer).subarray(0, this.filled));
    this.filled = 0;
  }
}
