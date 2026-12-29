// Files from Microsoft's store: why there is none, unpacking within a limit, and reading the table.
// A report and the places file both come this way. What a file claims about its own size is never
// believed: the limit is watched while unpacking, and the sum its packer wrote proves it whole.
import { parse } from 'csv-parse/browser/esm/sync';
import { Gunzip, Inflate, type UnzipFileInfo, unzipSync } from 'fflate';
import { unreadable } from './errors.ts';
import type { WireError } from './wire.ts';

/** The most a file may have unpacked. */
export const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;
/** The most the gate lets through (design 14.1). */
export const MAX_FILE_BYTES = 8_388_608;

export type Unpacked = Uint8Array | 'too_large' | 'unreadable';

// ---------- errors ----------

/** An error of a file: class `unknown`, with the operation's own code. */
export const fileError = (code: string, message: string, field: string | null): WireError => ({
  ...unreadable(field),
  code,
  message,
});

/** The store is not Microsoft Advertising, so its body says nothing: the status decides alone. */
export function storeError(status: number): WireError | null {
  if (status >= 200 && status < 300) return null;
  if (status === 403 || status === 404 || status === 410) {
    const message = 'The address of the file is no longer valid: ask for a new one.';
    return {
      ...fileError('link_expired', message, null),
      class: 'notFound',
      outcome: 'not_applied',
    };
  }
  const message = `Microsoft's file store answered with the HTTP status ${status}.`;
  const error = fileError(`http_${status}`, message, null);
  const mayPass = status === 408 || status === 429 || status >= 500;
  return mayPass ? { ...error, class: 'transient' } : error;
}

// ---------- unpacking ----------

/** One packed byte can become 1,032, so this much at a time gives out at most about 4 MiB. */
const PIECE_BYTES = 4096;

/** fflate has this sum inside but does not give it out, and checks it only when it packs. */
const CRC_TABLE = Int32Array.from({ length: 256 }, (_, byte) => {
  let sum = byte;
  for (let bit = 0; bit < 8; bit += 1) sum = sum & 1 ? (sum >>> 1) ^ 0xedb88320 : sum >>> 1;
  return sum;
});

function outputOf(max: number) {
  const parts: Uint8Array[] = [];
  let total = 0;
  let size = 0;
  let crc = -1;
  return {
    take(part: Uint8Array): void {
      total += part.length;
      if (total > max) return;
      parts.push(part);
      size += part.length;
      for (const byte of part) crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ byte) & 255] as number);
    },
    isFull: () => total > max,
    /** Is all since the last call what the packer had in hand? The next call starts anew. */
    closes(expectedCrc: number, expectedSize: number): boolean {
      const same = ~crc >>> 0 === expectedCrc && size === expectedSize;
      size = 0;
      crc = -1;
      return same;
    },
    joined(): Uint8Array {
      const whole = new Uint8Array(total);
      let at = 0;
      for (const part of parts) {
        whole.set(part, at);
        at += part.length;
      }
      return whole;
    },
  };
}
type Output = ReturnType<typeof outputOf>;

/** Stops after the piece that goes over the limit. */
function unpackInto(output: Output, stream: Inflate | Gunzip, packed: Uint8Array): void {
  for (let at = 0; at < packed.length && !output.isFull(); at += PIECE_BYTES) {
    const next = at + PIECE_BYTES;
    stream.push(packed.subarray(at, next), next >= packed.length);
  }
}

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const FILE_HEADER = 0x04034b50;
const SIZES_BEHIND = 0x08074b50;

/** The one file of a zip. Another number of files is `unreadable`. */
export function unzipSingle(bytes: Uint8Array, max: number): Unpacked {
  try {
    const files: UnzipFileInfo[] = [];
    // Only the list: fflate would believe the claimed size, and pass over what does not fit it.
    unzipSync(bytes, {
      filter: (file) => {
        files.push(file);
        return false;
      },
    });
    const [file] = files;
    const view = viewOf(bytes);
    if (file === undefined || files.length > 1 || view.getUint32(0, true) !== FILE_HEADER) {
      return 'unreadable';
    }
    const start = 30 + view.getUint16(26, true) + view.getUint16(28, true);
    const end = start + file.size;
    // A packer that did not know the sum beforehand writes it behind the file, and says so here.
    const isBehind = (view.getUint16(6, true) & 8) !== 0;
    const behind = isBehind && view.getUint32(end, true) === SIZES_BEHIND ? end + 4 : end;
    const crc = view.getUint32(isBehind ? behind : 14, true);

    const packed = bytes.subarray(start, end);
    const output = outputOf(max);
    if (file.compression === 0) output.take(packed);
    else if (file.compression === 8) {
      unpackInto(output, new Inflate((part) => output.take(part)), packed);
    } else return 'unreadable';
    if (output.isFull()) return 'too_large';
    return output.closes(crc, file.originalSize) ? output.joined() : 'unreadable';
  } catch {
    return 'unreadable';
  }
}

/** A GZip file, also one made of several, one behind the other. */
export function gunzipLimited(bytes: Uint8Array, max: number): Unpacked {
  try {
    const view = viewOf(bytes);
    const output = outputOf(max);
    // The last 8 bytes of each: its sum and its size.
    const endsWell = (end: number) =>
      output.closes(view.getUint32(end - 8, true), view.getUint32(end - 4, true));
    let isWhole = true;
    const stream = new Gunzip((part) => output.take(part));
    stream.onmember = (start) => {
      isWhole = endsWell(start) && isWhole;
    };
    unpackInto(output, stream, bytes);
    if (output.isFull()) return 'too_large';
    return endsWell(bytes.length) && isWhole ? output.joined() : 'unreadable';
  } catch {
    return 'unreadable';
  }
}

// ---------- the table ----------

/** The mark of UTF-8 that some programs put in front. The reader's own option fails on plain bytes. */
const withoutMark = (csv: Uint8Array) =>
  csv[0] === 0xef && csv[1] === 0xbb && csv[2] === 0xbf ? csv.subarray(3) : csv;

/** Our rows have about 100 bytes. A longer one costs the reader time that grows with its square. */
const MAX_ROW_BYTES = 65_536;

/** What ends a row. Left to itself the reader takes the first it meets, and the others for text. */
const ROW_ENDS = ['\r\n', '\n', '\r'];

/**
 * Is there a row longer than one may be? The reader's own limit counts the text in the columns and
 * not the commas: 64 MiB of commas, 64 KiB packed, would keep it busy for a minute. As for the
 * reader, a line break between quotation marks ends no row.
 */
function hasLongRow(csv: Uint8Array): boolean {
  let start = 0;
  let isQuoted = false;
  for (let at = 0; at < csv.length; at += 1) {
    const byte = csv[at];
    if (byte === 0x22) isQuoted = !isQuoted;
    if (!isQuoted && (byte === 0x0a || byte === 0x0d)) start = at + 1;
    else if (at - start >= MAX_ROW_BYTES) return true;
  }
  return false;
}

/**
 * Hands each row to `take`, which names the column it cannot read, or null. The columns are found
 * by name: each asked for must stand there once, others are passed over. A row with another number
 * of values than the head is an error. `field`: the column at fault, null when it is the file.
 */
export function readTable(
  csv: Uint8Array,
  columns: readonly string[],
  take: (value: (column: string) => string) => string | null,
): { ok: true } | { ok: false; field: string | null } {
  if (hasLongRow(csv)) return { ok: false, field: null };
  let field: string | null = null;
  let hasHead = false;
  const stopAt = (column: string | null) => {
    field = column;
    if (column !== null) throw new Error('unreadable');
  };
  try {
    parse<Record<string, string>>(withoutMark(csv), {
      skip_empty_lines: true,
      record_delimiter: ROW_ENDS,
      max_record_size: MAX_ROW_BYTES,
      columns: (head: string[]) => {
        hasHead = true;
        const isOnce = (name: string) => head.indexOf(name) === head.lastIndexOf(name);
        stopAt(columns.find((name) => !head.includes(name) || !isOnce(name)) ?? null);
        return head.map((name) => columns.includes(name) && name);
      },
      on_record: (row) => {
        stopAt(take((column) => row[column] ?? ''));
        return null;
      },
    });
  } catch {
    return { ok: false, field };
  }
  return hasHead ? { ok: true } : { ok: false, field: null };
}
