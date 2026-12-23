// The reader of each kind but `zip`, for a whole file and for one entry of a zip alike.
import { readCsv } from './csv.ts';
import type { Detected } from './detect.ts';
import { readJson } from './json.ts';
import { type Budget, ReadStop } from './limits.ts';
import type { Notices } from './notices.ts';
import type { SourceTable } from './table.ts';
import { readVcard } from './vcard.ts';
import { readWorkbook } from './xlsx.ts';

/** What the tables of a file are named after: nothing but its name, or its path in a zip. */
export interface Place {
  /** Of the table of a CSV file or a JSON array. */
  name: string;
  /** Of the table of a vCard file in a zip; alone it is `cards`. */
  vcard?: string;
  /** Before the name of each sheet of a workbook and each key of a JSON object. */
  prefix: string;
}

/**
 * The tables of a file that `detect` has looked at; none when it holds nothing to read. Throws a
 * `ReadStop` for a broken limit or for content that is no table, and an `EntryFault` for a workbook
 * that cannot be read.
 */
export async function readFound(
  found: Exclude<Detected, { kind: 'zip' }>,
  bytes: Uint8Array,
  place: Place,
  budget: Budget,
  notices: Notices,
): Promise<SourceTable[]> {
  switch (found.kind) {
    case 'csv': {
      const table = await readCsv(found.text, place.name, budget, notices);
      return table ? [table] : [];
    }
    case 'vcard':
      return [await readVcard(bytes, found.text, budget, notices, place.vcard)];
    case 'json':
      if (!found.json) throw new ReadStop('corrupt');
      return readJson(found.json, place.name, found.text, budget, notices, place.prefix);
    case 'xlsx':
      return readWorkbook(found.archive, budget, notices, place.prefix);
  }
}
