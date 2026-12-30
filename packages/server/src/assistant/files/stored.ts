// Reads one stored file for the assistant: its bytes from the object store, then its content
// through the reader of its kind, or as a document when documents are switched on. Never called
// inside a transaction. Whoever calls it has already decided that the caller may have the file;
// nothing here checks that, logs or stores.
import { createHash } from 'node:crypto';
import { type ObjectRef, type ObjectStore, objectStore } from '../../adapters/object-store.ts';
import { pausedCode, readOnce } from './asked.ts';
import {
  documentFormat,
  mayBePage,
  readAsDocument,
  readingFor,
  startsAsPage,
} from './documents.ts';
import { canRead, type FileCode, type FileContent, readContent } from './readers.ts';
import { TEXT_READ_BYTES } from './text.ts';

/** No object store: production without a bucket. The API answers `files_not_configured`. */
export class FilesNotConfiguredError extends Error {
  constructor() {
    super('files: no object store is configured');
    this.name = 'FilesNotConfiguredError';
  }
}

export function storeOrThrow(): ObjectStore {
  const store = objectStore();
  if (!store) throw new FilesNotConfiguredError();
  return store;
}

export interface StoredFile {
  contentType: string;
  name: string;
  /** Bytes. */
  size: number;
}

export interface StoredReading {
  content: FileContent;
  /** A document, also a web page kept as text, whether or not it could be read. */
  isDocument: boolean;
  /**
   * The bytes that were read; null when none were (no reader for the kind, documents are off, a
   * document that failed too often just now) or none are stored.
   */
  bytes: Uint8Array | null;
  /** False when `bytes` is only the start of the file. */
  complete: boolean;
}

/** A file no byte is given of. */
const without = (code: FileCode, isDocument: boolean): StoredReading => ({
  content: { kind: 'other', code },
  isDocument,
  bytes: null,
  complete: true,
});

/**
 * The content of a stored file for a workspace with these features. It throws only when the store
 * fails, so the caller can try again.
 */
export async function readStored(
  ref: ObjectRef,
  file: StoredFile,
  features: readonly string[],
): Promise<StoredReading> {
  const reading = readingFor(features);
  let format = documentFormat(file);
  if (format && !reading) return without('reading_off', true);
  if (!format && !canRead(file.contentType)) return without('kind_not_readable', false);
  const paused = reading && pausedCode(reading, ref);
  if (paused) return without(paused, true);
  const store = storeOrThrow();
  // Of a text only the start is read: more of it is never kept.
  const startOnly = !format && mayBePage(file.contentType);
  let bytes = startOnly
    ? await store.readRange({ ...ref, from: 0, to: TEXT_READ_BYTES })
    : await store.read(ref);
  let complete = !startOnly || file.size <= TEXT_READ_BYTES;
  if (bytes && startOnly && startsAsPage(bytes, complete)) {
    if (!reading) return without('reading_off', true);
    format = 'html';
    // A page is read whole.
    if (!complete) bytes = await store.read(ref);
    complete = true;
  }
  const isDocument = format !== null;
  if (!bytes) return { content: { kind: 'other', code: 'damaged' }, isDocument, bytes, complete };
  const content = await (format && reading
    ? readOnce(reading, ref, readAsDocument.bind(null, reading, bytes, format))
    : readContent(bytes, file.contentType, file.name, { complete }));
  return { content, isDocument, bytes, complete };
}

/** The hash of the whole stored file, for a file whose row has none; null when it is not stored. */
export async function storedSha256(ref: ObjectRef, reading: StoredReading): Promise<string | null> {
  if (!reading.bytes) return null;
  const whole = reading.complete ? reading.bytes : await storeOrThrow().read(ref);
  return whole && createHash('sha256').update(whole).digest('hex');
}
