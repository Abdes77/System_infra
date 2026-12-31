// Reads one stored file for the assistant: its bytes from the object store, then its content
// through the reader of its kind. Never called inside a transaction. Whoever calls it has already
// decided that the caller may have the file; nothing here checks that, logs or stores.
import { createHash } from 'node:crypto';
import { type ObjectRef, type ObjectStore, objectStore } from '../../adapters/object-store.ts';
import { normalizeContentType } from '../../files/detect.ts';
import { canRead, type FileContent, readContent } from './readers.ts';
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
  /** The bytes that were read; null when none were (no reader for the kind) or none are stored. */
  bytes: Uint8Array | null;
  /** False when `bytes` is only the start of the file. */
  complete: boolean;
}

/** The kinds read from their start alone: more text than this is never kept. */
const START_ONLY: ReadonlySet<string> = new Set(['text/plain', 'text/csv']);

/** The content of a stored file. It throws only when the store fails, so the caller can try again. */
export async function readStored(ref: ObjectRef, file: StoredFile): Promise<StoredReading> {
  if (!canRead(file.contentType)) {
    return { content: { kind: 'other', code: 'kind_not_readable' }, bytes: null, complete: true };
  }
  const store = storeOrThrow();
  const startOnly = START_ONLY.has(normalizeContentType(file.contentType));
  const bytes = startOnly
    ? await store.readRange({ ...ref, from: 0, to: TEXT_READ_BYTES })
    : await store.read(ref);
  const complete = !startOnly || file.size <= TEXT_READ_BYTES;
  if (!bytes) return { content: { kind: 'other', code: 'damaged' }, bytes, complete };
  const content = await readContent(bytes, file.contentType, file.name, { complete });
  return { content, bytes, complete };
}

/** The hash of the whole stored file, for a file whose row has none; null when it is not stored. */
export async function storedSha256(ref: ObjectRef, reading: StoredReading): Promise<string | null> {
  if (!reading.bytes) return null;
  const whole = reading.complete ? reading.bytes : await storeOrThrow().read(ref);
  return whole && createHash('sha256').update(whole).digest('hex');
}
