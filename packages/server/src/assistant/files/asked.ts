// How often a registered reader is asked for the same document (TAS12S02). Each question starts a
// machine the platform pays for, and a document whose reading failed for a reason that can pass is
// read again at the next call, so a caller who asks in a loop, or many times at once, would start one
// each time. Therefore calls at the same time share one reading, and after `FREE_READINGS` failures in
// a row a document is asked for once in `PAUSE_MS`; until then its last code is the answer.
//
// Kept in the memory of the process and by the reader: a code, a count and a time, and the content
// only while it is being read. Who may have the file was decided before by each caller for himself.
import type { DocumentReading } from '../../adapters/document-reader.ts';
import type { ObjectRef } from '../../adapters/object-store.ts';
import { UNSETTLED_CODES } from './documents.ts';
import type { FileCode, FileContent } from './readers.ts';

/** So many readings in a row may fail before there is a pause. */
export const FREE_READINGS = 3;
export const PAUSE_MS = 60_000;
/** The most documents whose failures are remembered; the one that failed longest ago goes first. */
const MAX_REMEMBERED = 10_000;

interface Asked {
  going: Map<string, Promise<FileContent>>;
  failed: Map<string, { code: FileCode; count: number; at: number }>;
}

const askedOf = new WeakMap<DocumentReading, Asked>();

function asked(reading: DocumentReading): Asked {
  let known = askedOf.get(reading);
  if (!known) {
    known = { going: new Map(), failed: new Map() };
    askedOf.set(reading, known);
  }
  return known;
}

const keyOf = ({ tenantId, fileId }: ObjectRef): string => `${tenantId}/${fileId}`;

/** The last code of a document that failed too often to be read again now; else null. */
export function pausedCode(reading: DocumentReading, ref: ObjectRef): FileCode | null {
  const last = asked(reading).failed.get(keyOf(ref));
  if (!last || last.count < FREE_READINGS) return null;
  return performance.now() - last.at < PAUSE_MS ? last.code : null;
}

/** What `read` gives, or the reading of the same document that is going on. `read` never rejects. */
export function readOnce(
  reading: DocumentReading,
  ref: ObjectRef,
  read: () => Promise<FileContent>,
): Promise<FileContent> {
  const { going, failed } = asked(reading);
  const key = keyOf(ref);
  const same = going.get(key);
  if (same) return same;
  const mine = read()
    .then((content) => {
      const count = (failed.get(key)?.count ?? 0) + 1;
      failed.delete(key);
      if (content.kind === 'other' && UNSETTLED_CODES.includes(content.code)) {
        failed.set(key, { code: content.code, count, at: performance.now() });
        const [oldest] = failed.keys();
        if (failed.size > MAX_REMEMBERED && oldest !== undefined) failed.delete(oldest);
      }
      return content;
    })
    .finally(() => going.delete(key));
  going.set(key, mine);
  return mine;
}
