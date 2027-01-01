// The resumable gzip-member writer (design part 11, 2.14): one file of the ops store written
// across many ticks, never held in memory and no byte written twice.
//
// `append(bytes)` feeds the bytes to the open gzip member; `checkpoint()` closes that member
// (gzip members concatenate: `gunzip` and Node's zlib read them as one stream) and answers the
// cursor, plain JSON the operation keeps; `openWriter(store, key, cursor)` continues exactly where
// that checkpoint left the file, so bytes appended after it by a writer that died are written
// once, by the next one. `finish()` completes the file; `abort()` removes what was written.
//
// - S3: compressed bytes go up as multipart parts of at least 5 MiB. During `append` a part of
//   PART_BYTES leaves as soon as PART_BYTES + MIN_PART_BYTES are held, so at least MIN_PART_BYTES
//   stay. At `checkpoint` what is held goes up as one more part when it is at least 5 MiB; a
//   remainder under 5 MiB is kept as the pending object `<key>.pending` and joined at the next
//   checkpoint. The pending object is rewritten only when no part left since the last checkpoint,
//   so the new one starts with the old one's bytes: the cursor before (its length and SHA-256)
//   still reads true from it, and a writer that dies after a checkpoint the operation did not
//   keep yet costs nothing. `finish` uploads the last part and completes the upload (a file that
//   never reached 5 MiB is one `put`); `finish` and `abort` then abort every other unfinished
//   upload of the key, which a writer that died may have started without any cursor knowing it.
// - Local: `<key>.pending` grows by every write; a resume first cuts it to the checkpoint's
//   length, and `finish` puts a copy of it, read through and found whole, in place of the key.
//
// The SHA-256 of the whole file is taken at `finish` by reading the finished object back in
// bounded slices (HASH_SLICE_BYTES), so neither the writer nor the cursor holds the file.
import { createHash } from 'node:crypto';
import { createGzip, type Gzip } from 'node:zlib';
import {
  checkOpsKey,
  type OpsPart,
  type OpsStore,
  OpsStoreError,
  PENDING_SUFFIX,
} from './ops-store.ts';

/** S3's smallest part but the last (5 MiB). */
export const MIN_PART_BYTES = 5 * 1024 * 1024;
/** The size of a part sent while appending (8 MiB: up to 80 GB in S3's 10,000 parts). */
export const PART_BYTES = 8 * 1024 * 1024;
/** The slice the finished file is read back in to hash it. */
export const HASH_SLICE_BYTES = 8 * 1024 * 1024;
/** The bytes the local stand-in collects before writing them to its pending file. */
const LOCAL_FLUSH_BYTES = 1024 * 1024;
const MAX_PARTS = 10_000;

export interface WriterPart {
  /** Part number, 1 to 10,000. */
  n: number;
  etag: string;
  /** Bytes of the part. */
  size: number;
}

/** Where a checkpoint left a file: plain JSON, kept in the operation's `cursor`. */
export interface WriterCursor {
  v: 1;
  store: 's3' | 'local';
  key: string;
  /** Bytes of the file written up to the checkpoint (parts and pending together). */
  bytes: number;
  /** Bytes appended up to the checkpoint, before compression. */
  rawBytes: number;
  /** Gzip members closed. */
  members: number;
  /** S3: the multipart upload, once the first part left. */
  uploadId: string | null;
  /** S3: the parts uploaded, in order. */
  parts: WriterPart[];
  /** The bytes of `<key>.pending` that belong to the file (S3: those after the parts). */
  pendingBytes: number;
  /** S3: SHA-256 hex of those pending bytes, checked when a writer resumes. */
  pendingSha256: string | null;
}

export interface FinishedFile {
  /** Bytes of the finished file. */
  bytes: number;
  /** SHA-256 hex of the finished file. */
  sha256: string;
}

export interface OpsWriter {
  readonly key: string;
  /** Adds bytes to the open gzip member. */
  append(bytes: Uint8Array): Promise<void>;
  /** Closes the open member (when bytes were appended since the last one) and answers the cursor. */
  checkpoint(): Promise<WriterCursor>;
  /** Closes the last member, completes the file and answers its size and SHA-256. */
  finish(): Promise<FinishedFile>;
  /**
   * Removes the pending object and aborts the upload (S3: and every other unfinished upload of
   * the key). Also allowed after a failed call; refused after `finish` or `abort`.
   */
  abort(): Promise<void>;
}

const HEX_SHA256 = /^[0-9a-f]{64}$/;
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The cursor when it is one of `key` on `store`; a TypeError for anything else. */
function checkCursor(cursor: unknown, store: OpsStore, key: string): WriterCursor {
  const c = cursor as Partial<WriterCursor> | null;
  const bad = (what: string): TypeError => new TypeError(`writer: the cursor's ${what} is wrong`);
  if (!c || typeof c !== 'object' || c.v !== 1) throw bad('version');
  if (c.store !== store.kind) throw bad('store');
  if (c.key !== key) throw bad('key');
  if (!count(c.bytes) || !count(c.rawBytes) || !count(c.members)) throw bad('counts');
  if (!count(c.pendingBytes)) throw bad('pending length');
  if (!Array.isArray(c.parts) || c.parts.length > MAX_PARTS) throw bad('parts');
  let partBytes = 0;
  c.parts.forEach((p, i) => {
    if (!p || p.n !== i + 1 || typeof p.etag !== 'string' || !p.etag || !count(p.size)) {
      throw bad('parts');
    }
    if (p.size < MIN_PART_BYTES) throw bad('parts');
    partBytes += p.size;
  });
  if (c.parts.length > 0 ? typeof c.uploadId !== 'string' || !c.uploadId : c.uploadId !== null) {
    throw bad('upload');
  }
  if (store.kind === 'local' && c.parts.length > 0) throw bad('parts');
  if (partBytes + c.pendingBytes !== c.bytes) throw bad('counts');
  if (c.pendingBytes > 0 && store.kind === 's3') {
    if (typeof c.pendingSha256 !== 'string' || !HEX_SHA256.test(c.pendingSha256)) {
      throw bad('pending hash');
    }
  } else if (c.pendingSha256 !== null) {
    throw bad('pending hash');
  }
  return {
    v: 1,
    store: c.store,
    key,
    bytes: c.bytes,
    rawBytes: c.rawBytes,
    members: c.members,
    uploadId: c.uploadId ?? null,
    parts: c.parts.map((p) => ({ n: p.n, etag: p.etag, size: p.size })),
    pendingBytes: c.pendingBytes,
    pendingSha256: c.pendingSha256 ?? null,
  };
}

/**
 * The SHA-256 and size of a finished object, read back in bounded slices. Also what a runner uses
 * for a file whose `finish` completed before its cursor said so (retained.ts).
 */
export async function hashBack(store: OpsStore, key: string): Promise<FinishedFile> {
  const stat = await store.stat(key);
  if (!stat) throw new OpsStoreError('store_failed', 'the finished file is missing');
  const hash = createHash('sha256');
  let at = 0;
  while (at < stat.size) {
    const slice = await store.readRange(key, at, Math.min(stat.size, at + HASH_SLICE_BYTES));
    if (!slice || slice.byteLength === 0) {
      throw new OpsStoreError('store_failed', 'the finished file is short');
    }
    hash.update(slice);
    at += slice.byteLength;
  }
  return { bytes: stat.size, sha256: hash.digest('hex') };
}

/** A gzip member being written: its output is collected as it comes. */
class Member {
  private readonly gzip: Gzip = createGzip();
  private chunks: Buffer[] = [];
  private failure: Error | null = null;
  private readonly ended: Promise<void>;
  held = 0;

  constructor() {
    this.gzip.on('data', (chunk: Buffer) => {
      this.chunks.push(chunk);
      this.held += chunk.byteLength;
    });
    this.ended = new Promise((resolve, reject) => {
      this.gzip.once('end', resolve);
      this.gzip.once('error', (e) => {
        this.failure = e;
        reject(e);
      });
    });
    // A failure is reported by the next call; the promise itself must never be unhandled.
    this.ended.catch(() => {});
  }

  write(bytes: Uint8Array): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      this.gzip.write(bytes, (e) => (e ? reject(e) : resolve()));
    });
  }

  /** Ends the member; every output byte has been collected when this resolves. */
  async end(): Promise<void> {
    this.gzip.end();
    await this.ended;
  }

  /** Takes the output collected so far. */
  take(): Buffer[] {
    const out = this.chunks;
    this.chunks = [];
    this.held = 0;
    return out;
  }
}

/** A queue of bytes from which the first `n` can be taken as one buffer. */
class Held {
  private chunks: Buffer[] = [];
  size = 0;

  push(chunks: Buffer[]): void {
    for (const c of chunks) {
      if (c.byteLength === 0) continue;
      this.chunks.push(c);
      this.size += c.byteLength;
    }
  }

  take(n: number): Buffer {
    const out: Buffer[] = [];
    let need = Math.min(n, this.size);
    const total = need;
    while (need > 0) {
      const first = this.chunks[0] as Buffer;
      if (first.byteLength <= need) {
        out.push(first);
        this.chunks.shift();
        need -= first.byteLength;
      } else {
        out.push(first.subarray(0, need));
        this.chunks[0] = first.subarray(need);
        need = 0;
      }
    }
    this.size -= total;
    return Buffer.concat(out, total);
  }

  all(): Buffer {
    return this.take(this.size);
  }
}

/**
 * A writer of `key` on `store`: a new file without `cursor`, else the file exactly as that
 * cursor's checkpoint left it. The key must be a finished file's key of the ops store.
 */
export async function openWriter(
  store: OpsStore,
  key: string,
  cursor?: WriterCursor,
): Promise<OpsWriter> {
  checkOpsKey(key);
  const pendingKey = `${key}${PENDING_SUFFIX}`;
  const state: WriterCursor =
    cursor === undefined
      ? {
          v: 1,
          store: store.kind,
          key,
          bytes: 0,
          rawBytes: 0,
          members: 0,
          uploadId: null,
          parts: [],
          pendingBytes: 0,
          pendingSha256: null,
        }
      : checkCursor(cursor, store, key);

  // What the writer holds of the file beyond the checkpointed state.
  const held = new Held();
  let member: Member | null = null;
  let rawSince = 0;
  let closed = false;
  // Set by `finish` and `abort`: after them not even `abort` runs.
  let ended = false;
  let busy = false;

  if (store.kind === 'local') {
    // A fresh file starts empty; a resume cuts what a writer that died wrote after the checkpoint.
    await store.resetPending(key, state.pendingBytes);
  } else if (state.pendingBytes > 0) {
    const pending = await store.readRange(pendingKey, 0, state.pendingBytes);
    if (
      !pending ||
      pending.byteLength !== state.pendingBytes ||
      sha256Of(pending) !== state.pendingSha256
    ) {
      throw new OpsStoreError('resume_failed', 'the pending object does not match the cursor');
    }
    held.push([Buffer.from(pending)]);
  }
  // Bytes of `held` that are the pending object already (S3), written at the last checkpoint.
  let heldFromPending = held.size;
  // Local: where the next byte goes in the pending file.
  let localEnd = state.pendingBytes;
  // S3: parts sent since the checkpoint (not in `state.parts` until the next checkpoint).
  let partsSince: WriterPart[] = [];

  const run = async <T>(work: () => Promise<T>, afterFailure = false): Promise<T> => {
    if (ended || (closed && !afterFailure)) {
      throw new OpsStoreError('closed', 'the writer is finished or aborted');
    }
    if (busy) throw new OpsStoreError('closed', 'the writer is busy with another call');
    busy = true;
    try {
      return await work();
    } catch (e) {
      // A failed call leaves the writer unusable: resume from the last cursor.
      closed = true;
      throw e;
    } finally {
      busy = false;
    }
  };

  const allParts = (): WriterPart[] => [...state.parts, ...partsSince];

  const sendPart = async (bytes: Buffer): Promise<void> => {
    if (store.kind !== 's3') return;
    const n = allParts().length + 1;
    if (n > MAX_PARTS) throw new OpsStoreError('store_failed', 'the file has too many parts');
    state.uploadId ??= await store.createMultipart(key);
    const etag = await store.uploadPart(key, state.uploadId, n, bytes);
    partsSince.push({ n, etag, size: bytes.byteLength });
    heldFromPending = Math.max(0, heldFromPending - bytes.byteLength);
  };

  /** Moves the member's output on: local to the pending file, S3 into parts once enough is held. */
  const flush = async (final: boolean): Promise<void> => {
    if (member) held.push(member.take());
    if (store.kind === 'local') {
      if (held.size === 0 || (!final && held.size < LOCAL_FLUSH_BYTES)) return;
      const bytes = held.all();
      await store.writePending(key, localEnd, bytes);
      localEnd += bytes.byteLength;
      return;
    }
    while (held.size >= PART_BYTES + MIN_PART_BYTES) await sendPart(held.take(PART_BYTES));
  };

  const closeMember = async (): Promise<void> => {
    if (!member) return;
    await member.end();
    await flush(false);
    member = null;
    state.members += 1;
    state.rawBytes += rawSince;
    rawSince = 0;
  };

  return {
    key,
    append(bytes) {
      return run(async () => {
        if (!(bytes instanceof Uint8Array)) throw new TypeError('writer: append takes bytes');
        if (bytes.byteLength === 0) return;
        member ??= new Member();
        await member.write(bytes);
        rawSince += bytes.byteLength;
        await flush(false);
      });
    },
    checkpoint() {
      return run(async () => {
        await closeMember();
        if (store.kind === 'local') {
          await flush(true);
          state.pendingBytes = localEnd;
          state.bytes = localEnd;
        } else {
          if (held.size >= MIN_PART_BYTES) {
            // The pending object is left as it is: the cursor before this one may still need it.
            await sendPart(held.all());
            state.pendingBytes = 0;
            state.pendingSha256 = null;
          } else if (held.size > heldFromPending) {
            // No part left since the last checkpoint, so this starts with the old pending bytes.
            const bytes = held.all();
            if (bytes.byteLength > 0) await store.put(pendingKey, bytes);
            held.push([bytes]);
            heldFromPending = bytes.byteLength;
            state.pendingBytes = bytes.byteLength;
            state.pendingSha256 = bytes.byteLength > 0 ? sha256Of(bytes) : null;
          }
          state.parts = allParts();
          partsSince = [];
          state.bytes = state.parts.reduce((sum, p) => sum + p.size, 0) + state.pendingBytes;
        }
        return structuredClone(state);
      });
    },
    finish() {
      return run(async () => {
        // A file with no member at all still is a gzip file: one empty member.
        if (!member && state.members === 0) member = new Member();
        await closeMember();
        if (store.kind === 'local') {
          await flush(true);
          await store.promotePending(key, localEnd, state.rawBytes);
        } else {
          const parts = allParts();
          if (parts.length === 0) {
            await store.put(key, held.all());
          } else {
            if (held.size > 0) await sendPart(held.all());
            await store.completeMultipart(
              key,
              state.uploadId as string,
              allParts().map((p) => ({ partNumber: p.n, etag: p.etag }) satisfies OpsPart),
            );
          }
          await store.remove(pendingKey);
          // Uploads a writer that died (or whose checkpoint was not kept) started: no cursor
          // knows them, so they are aborted here rather than left to grow the bucket.
          await store.abortOtherUploads(key, parts.length === 0 ? null : state.uploadId);
        }
        closed = true;
        ended = true;
        return hashBack(store, key);
      });
    },
    abort() {
      // Also after a failed call, so a writer whose append failed can still clean up.
      return run(async () => {
        closed = true;
        ended = true;
        if (store.kind === 's3') {
          if (state.uploadId) await store.abortMultipart(key, state.uploadId);
          await store.abortOtherUploads(key, null);
        }
        await store.remove(pendingKey);
      }, true);
    },
  };
}
