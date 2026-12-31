// The ops store (design part 11, 2.15): where retained data and tenant exports live, outside the
// database and apart from the tenant's uploaded files (T03's object store keeps those under
// `t/<tenant>/` and removes them at deletion; the ops store's files survive that). Staff only.
//
// - With OPS_S3_BUCKET set: Amazon S3 (region OPS_S3_REGION, default eu-central-1), with the
//   owner's AWS key VANYRE_AWS_ACCESS_KEY_ID and VANYRE_AWS_SECRET_ACCESS_KEY (docs/ACCOUNTS.md;
//   empty uses the host's own credentials). Downloads are presigned `GET` links of 15 minutes.
// - Otherwise, outside production: the local stand-in, the folder OPS_DIR (default .tmp/ops),
//   whose links are HMAC-signed tokens (OPS_SIGNING_SECRET) of the admin route
//   `/api/ops/local/<token>` (ops-local-route.ts).
// - In production without a bucket: null (the operations then fail with `no_store`).
//
// Two key shapes exist for files, checked by a pattern before any input or output:
// `retained/<tenant>/<kind>/<name>.jsonl.gz` (of the kind `documentfiles` alone, tar bundles,
// `<name>.tar.gz`) and `exports/<tenant>/<operation>.r<rule>.tar.gz` (lower-case UUIDs; without
// `.r<rule>` the name an export had before the rule was in it), plus the writer's own
// `<one of those>.pending`. Any other key is a TypeError. No method takes a free prefix:
// `removeExports(tenantId)` builds `exports/<tenant>/` itself, `removeExport` that of one operation.
//
// A third shape is the list of finished deletions (`deleted.ts`): one small object
// `deletions/<tenant>/<operation>.json.gz` each. It is written, read and listed (`listDeletions`)
// only: no link opens it and nothing here removes it.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  copyFile,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  truncate,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  contentDisposition,
  createS3Client,
  DEFAULT_REGION,
  inProduction,
  openLinkToken,
  type S3Like,
  signLinkToken,
} from '@erp/server/adapters';

/** How long a download link of the ops store lasts: 15 minutes (design 2.15). */
export const OPS_LINK_SECONDS = 15 * 60;
/** The path of the local stand-in's download links on the admin host. */
export const OPS_LOCAL_PATH = '/api/ops/local/';
/** The type every ops file is served as (gzip members, a `.jsonl.gz` or a `.tar.gz`). */
export const OPS_CONTENT_TYPE = 'application/gzip';
/** The suffix of the writer's own object next to its key. */
export const PENDING_SUFFIX = '.pending';
/** The domain of the stand-in's link tokens (the files store's is `erp-files-local.v1`). */
const OPS_TOKEN_DOMAIN = 'erp-ops-local.v1';
/** The signing key of the stand-in's links when OPS_SIGNING_SECRET is unset (development). */
const DEV_OPS_SIGNING_SECRET = 'erp-ops-local-development-signing-secret';
const NO_STORE = 'private, no-store';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_ONLY = new RegExp(`^${UUID}$`);
/** The kind of retained file that is a tar bundle; every other kind is JSON lines. */
export const BUNDLE_KIND = 'documentfiles';
const RETAINED_KEY = new RegExp(
  `^retained/${UUID}/(?:${BUNDLE_KIND}/[A-Za-z0-9._-]{1,120}\\.tar|(?!${BUNDLE_KIND}/)[a-z]+/[A-Za-z0-9._-]{1,120}\\.jsonl)\\.gz$`,
);
const EXPORT_KEY = new RegExp(`^exports/${UUID}/${UUID}(?:\\.r[1-9][0-9]{0,8})?\\.tar\\.gz$`);
const DELETIONS_PREFIX = 'deletions/';
const DELETION_KEY = new RegExp(`^${DELETIONS_PREFIX}(${UUID})/(${UUID})\\.json\\.gz$`);
const FILE_NAME = /^[^\p{Cc}/\\]{1,200}$/u;

/** Whether `key` is a key of a finished ops file (not a pending one). */
export function isOpsKey(key: unknown): key is string {
  return typeof key === 'string' && (RETAINED_KEY.test(key) || EXPORT_KEY.test(key));
}

/** Whether `key` is a retained file's key of this tenant: never another tenant's, nor an export's. */
export function isRetainedKeyOf(key: unknown, tenantId: string): key is string {
  return isOpsKey(key) && key.startsWith(`retained/${tenantId.toLowerCase()}/`);
}

/** `key` when it is a finished ops file's key; a TypeError for anything else. */
export function checkOpsKey(key: unknown): string {
  if (!isOpsKey(key)) throw new TypeError('ops-store: not a key of the ops store');
  return key;
}

/** `key` when it is an ops file's key or the writer's `<key>.pending`; a TypeError otherwise. */
export function checkStoredKey(key: unknown): string {
  if (typeof key === 'string' && key.endsWith(PENDING_SUFFIX)) {
    checkOpsKey(key.slice(0, -PENDING_SUFFIX.length));
    return key;
  }
  return checkOpsKey(key);
}

/** The key of a tenant's retained file: `<name>.jsonl.gz`, of a bundle `<name>.tar.gz`. */
export function retainedKey(tenantId: string, kind: string, name: string): string {
  const form = kind === BUNDLE_KIND ? 'tar' : 'jsonl';
  return checkOpsKey(`retained/${tenantId}/${kind}/${name}.${form}.gz`);
}

/**
 * The key of an export's file written by `rule` (`EXPORT_RULE`),
 * `exports/<tenant>/<operation>.r<rule>.tar.gz`: a worker of a release with another rule has another
 * file. Without a rule the name of before it was in it, which such a release may still use.
 */
export function exportKey(tenantId: string, operationId: string, rule?: number): string {
  const ofRule = rule === undefined ? '' : `.r${rule}`;
  return checkOpsKey(`exports/${tenantId}/${operationId}${ofRule}.tar.gz`);
}

/** A finished deletion as the list names it. */
export interface ListedDeletion {
  tenantId: string;
  operationId: string;
}

const deletionOf = (key: unknown): ListedDeletion | null => {
  const m = typeof key === 'string' ? DELETION_KEY.exec(key) : null;
  return m ? { tenantId: m[1] as string, operationId: m[2] as string } : null;
};

/** The key of a deletion's entry `deletions/<tenant>/<operation>.json.gz`. */
export function deletionKey(tenantId: string, operationId: string): string {
  const key = `${DELETIONS_PREFIX}${tenantId}/${operationId}.json.gz`;
  if (!deletionOf(key)) throw new TypeError('ops-store: not a key of the ops store');
  return key;
}

function exportsPrefix(tenantId: unknown): string {
  if (typeof tenantId !== 'string' || !UUID_ONLY.test(tenantId)) {
    throw new TypeError('ops-store: tenantId must be a lower-case uuid');
  }
  return `exports/${tenantId}/`;
}

/** What the name of every file of one export begins with, whatever rule wrote it. */
function exportPrefix(tenantId: unknown, operationId: unknown): string {
  if (typeof operationId !== 'string' || !UUID_ONLY.test(operationId)) {
    throw new TypeError('ops-store: operationId must be a lower-case uuid');
  }
  return `${exportsPrefix(tenantId)}${operationId}.`;
}

function checkFileName(fileName: unknown): string {
  if (typeof fileName !== 'string' || !FILE_NAME.test(fileName)) {
    throw new TypeError('ops-store: fileName must be a plain file name');
  }
  return fileName;
}

export type OpsStoreErrorCode = 'store_failed' | 'resume_failed' | 'closed';

/** An error of the store or the writer; its message never holds a URL, signature or credential. */
export class OpsStoreError extends Error {
  readonly code: OpsStoreErrorCode;
  constructor(code: OpsStoreErrorCode, message: string) {
    super(`ops-store: ${message}`);
    this.name = 'OpsStoreError';
    this.code = code;
  }
}

export interface OpsStat {
  /** Bytes. */
  size: number;
}
export interface OpsSignedGet {
  url: string;
  /** ISO time the link stops working. */
  expiresAt: string;
}
export interface OpsPart {
  partNumber: number;
  etag: string;
}

/** What both stores do. Every key is checked (`checkStoredKey` or `checkOpsKey`) first. */
interface OpsStoreBase {
  /** Writes the entry of a finished deletion (`deletionKey`); the same one again replaces it. */
  putDeletion(entry: ListedDeletion, bytes: Uint8Array): Promise<void>;
  /** An entry's bytes; null when there is none. */
  readDeletion(entry: ListedDeletion): Promise<Uint8Array | null>;
  /** Every entry there is, in the order of its key. */
  listDeletions(): Promise<ListedDeletion[]>;
  /** Writes a small object at once (the writer's pending object, or a small finished file). */
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** Removes an object; a missing one is no error. */
  remove(key: string): Promise<void>;
  stat(key: string): Promise<OpsStat | null>;
  /** The whole object (tests, small files); null when it does not exist. */
  read(key: string): Promise<Uint8Array | null>;
  /** Bytes `from` (inclusive) to `to` (exclusive); short at the end; null when it does not exist. */
  readRange(key: string, from: number, to: number): Promise<Uint8Array | null>;
  /** A download link of a finished file, valid OPS_LINK_SECONDS, saved as `fileName`. */
  signGet(key: string, fileName: string): Promise<OpsSignedGet>;
  /** Removes every export of a tenant (`exports/<tenant>/`), and their unfinished uploads. */
  removeExports(tenantId: string): Promise<void>;
  /**
   * Removes every file of one export, finished or not and whatever rule wrote it, and their
   * unfinished uploads; but not the finished file `keep`.
   */
  removeExport(tenantId: string, operationId: string, keep: string | null): Promise<void>;
}

export interface S3OpsStore extends OpsStoreBase {
  readonly kind: 's3';
  /** Starts a multipart upload of a finished file's key; answers its upload id. */
  createMultipart(key: string): Promise<string>;
  /** Uploads part `partNumber` (1 to 10,000); answers its ETag. */
  uploadPart(key: string, uploadId: string, partNumber: number, bytes: Uint8Array): Promise<string>;
  completeMultipart(key: string, uploadId: string, parts: readonly OpsPart[]): Promise<void>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
  /**
   * Aborts every unfinished upload of exactly `key` but `keep` (null: all of them): the uploads a
   * writer that died, or whose checkpoint was not kept, started and no cursor knows. Answers how
   * many it aborted.
   */
  abortOtherUploads(key: string, keep: string | null): Promise<number>;
}

export interface LocalOpsStore extends OpsStoreBase {
  readonly kind: 'local';
  /** The folder the store writes to. */
  readonly dir: string;
  /**
   * Makes `<key>.pending` exactly `length` bytes long: `0` starts it afresh (created when
   * missing), any other length cuts it to that length and is refused when it is shorter.
   */
  resetPending(key: string, length: number): Promise<void>;
  /** Writes `bytes` into `<key>.pending` at `position` (the writer's own end of it). */
  writePending(key: string, position: number, bytes: Uint8Array): Promise<void>;
  /**
   * Makes `<key>.pending` the finished file `key`. Another writer of the key may have started or cut
   * the pending file meanwhile, so what is put in place is a copy that was read through first: its
   * `length` bytes must unpack to `rawBytes` bytes, else it is `resume_failed` and `key` stays as it was.
   */
  promotePending(key: string, length: number, rawBytes: number): Promise<void>;
  /** The key a valid, unexpired token of this store opens, with its file name; null otherwise. */
  openLink(token: string): { key: string; fileName: string } | null;
}

export type OpsStore = S3OpsStore | LocalOpsStore;

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();
const secondsOf = (now: Date): number => Math.floor(now.getTime() / 1000);

let cachedS3: { config: string; store: S3OpsStore } | null = null;

/** The active ops store: S3 with OPS_S3_BUCKET, the local stand-in outside production, or null. */
export function opsStore(): OpsStore | null {
  const bucket = (process.env.OPS_S3_BUCKET ?? '').trim();
  if (bucket) {
    const region = (process.env.OPS_S3_REGION ?? '').trim() || DEFAULT_REGION;
    const accessKeyId = process.env.VANYRE_AWS_ACCESS_KEY_ID ?? '';
    const secretAccessKey = process.env.VANYRE_AWS_SECRET_ACCESS_KEY ?? '';
    const config = createHash('sha256')
      .update(JSON.stringify([bucket, region, accessKeyId, secretAccessKey]))
      .digest('hex');
    if (cachedS3?.config !== config) {
      const client = createS3Client({ region, accessKeyId, secretAccessKey });
      cachedS3 = { config, store: createS3OpsStore({ bucket, client }) };
    }
    return cachedS3.store;
  }
  return localOpsStore();
}

/** The local stand-in when it is the active store (no bucket, not production); else null. */
export function localOpsStore(): LocalOpsStore | null {
  if ((process.env.OPS_S3_BUCKET ?? '').trim() || inProduction()) return null;
  return createLocalOpsStore({ dir: process.env.OPS_DIR || '.tmp/ops' });
}

// ---------- S3 ----------

export interface S3OpsStoreOptions {
  bucket: string;
  client: S3Like;
  /** Presigns a `GET`; default `getSignedUrl` of @aws-sdk/s3-request-presigner. */
  presign?: (
    command: GetObjectCommand,
    options: Parameters<typeof getSignedUrl>[2],
  ) => Promise<string>;
  /** The clock of the links; default the system clock. */
  now?: () => Date;
}

const statusOf = (e: unknown): number | undefined =>
  (e as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
const nameOf = (e: unknown): string => String((e as { name?: unknown } | null)?.name ?? 'Error');
// A bucket that is not there says nothing about a file.
const isMissing = (e: unknown): boolean =>
  nameOf(e) !== 'NoSuchBucket' &&
  (statusOf(e) === 404 || ['NotFound', 'NoSuchKey'].includes(nameOf(e)));

/** An S3 failure as a store error: the error's name and status only, never its message. */
function s3Failure(action: string, e: unknown): OpsStoreError {
  if (e instanceof OpsStoreError) return e;
  const status = statusOf(e);
  return new OpsStoreError(
    'store_failed',
    `${action} failed: ${nameOf(e).replace(/[^\w.-]/g, '')}${status ? ` (${status})` : ''}`,
  );
}

export function createS3OpsStore(options: S3OpsStoreOptions): S3OpsStore {
  const { bucket, client } = options;
  const now = options.now ?? (() => new Date());
  const presign =
    options.presign ??
    ((command, presignOptions) =>
      getSignedUrl(client as Parameters<typeof getSignedUrl>[0], command, presignOptions));
  const send = async <T>(action: string, command: unknown): Promise<T> => {
    try {
      return (await client.send(command)) as T;
    } catch (e) {
      throw s3Failure(action, e);
    }
  };
  const getBytes = async (key: string, range?: string): Promise<Uint8Array | null> => {
    try {
      const out = (await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }),
      )) as { Body?: { transformToByteArray(): Promise<Uint8Array> } };
      return out.Body ? await out.Body.transformToByteArray() : new Uint8Array(0);
    } catch (e) {
      if (isMissing(e)) return null;
      // A range that starts at or after the end of the object.
      if (range && (statusOf(e) === 416 || nameOf(e) === 'InvalidRange')) {
        return new Uint8Array(0);
      }
      throw s3Failure('read', e);
    }
  };
  /** Aborts the unfinished uploads under `prefix` whose key passes `wanted`; answers how many. */
  const abortUploads = async (
    prefix: string,
    wanted: (key: string, uploadId: string) => boolean,
  ): Promise<number> => {
    let aborted = 0;
    let keyMarker: string | undefined;
    let uploadMarker: string | undefined;
    do {
      const page = await send<{
        Uploads?: { Key?: string; UploadId?: string }[];
        IsTruncated?: boolean;
        NextKeyMarker?: string;
        NextUploadIdMarker?: string;
      }>(
        'list uploads',
        new ListMultipartUploadsCommand({
          Bucket: bucket,
          Prefix: prefix,
          KeyMarker: keyMarker,
          UploadIdMarker: uploadMarker,
        }),
      );
      for (const u of page.Uploads ?? []) {
        const k = u.Key;
        if (typeof k !== 'string' || !u.UploadId || !k.startsWith(prefix)) continue;
        if (!checkedQuietly(k) || !wanted(k, u.UploadId)) continue;
        try {
          await client.send(
            new AbortMultipartUploadCommand({ Bucket: bucket, Key: k, UploadId: u.UploadId }),
          );
          aborted += 1;
        } catch (e) {
          if (!(statusOf(e) === 404 || nameOf(e) === 'NoSuchUpload')) throw s3Failure('abort', e);
        }
      }
      keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
      uploadMarker = page.IsTruncated ? page.NextUploadIdMarker : undefined;
    } while (keyMarker);
    return aborted;
  };
  const checkPart = (uploadId: unknown, partNumber?: unknown): string => {
    if (typeof uploadId !== 'string' || uploadId.length === 0 || uploadId.length > 1024) {
      throw new TypeError('ops-store: uploadId must be a non-empty string');
    }
    if (
      partNumber !== undefined &&
      (!Number.isInteger(partNumber) ||
        (partNumber as number) < 1 ||
        (partNumber as number) > 10_000)
    ) {
      throw new TypeError('ops-store: partNumber must be 1 to 10000');
    }
    return uploadId;
  };

  const putBytes = async (key: string, bytes: Uint8Array): Promise<void> => {
    const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    await send(
      'put',
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: OPS_CONTENT_TYPE,
        ContentLength: body.byteLength,
      }),
    );
  };

  /** Removes the objects under `prefix` that are keys of the store, but `keep`, and their uploads. */
  const removeUnder = async (prefix: string, keep: string | null): Promise<void> => {
    const ours = (k: unknown): k is string =>
      typeof k === 'string' && k.startsWith(prefix) && k !== keep && checkedQuietly(k);
    // Unfinished uploads first, so no part outlives the deletion.
    await abortUploads(prefix, () => true);
    let token: string | undefined;
    do {
      const page = await send<{
        Contents?: { Key?: string }[];
        IsTruncated?: boolean;
        NextContinuationToken?: string;
      }>(
        'list',
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
      );
      const keys = (page.Contents ?? []).map((o) => o.Key).filter(ours);
      if (keys.length > 0) {
        const out = await send<{ Errors?: unknown[] }>(
          'remove',
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
          }),
        );
        if (out.Errors && out.Errors.length > 0) {
          throw new OpsStoreError('store_failed', `remove failed for ${out.Errors.length} keys`);
        }
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  };

  return {
    kind: 's3',
    putDeletion: async (entry, bytes) =>
      putBytes(deletionKey(entry.tenantId, entry.operationId), bytes),
    readDeletion: async (entry) => getBytes(deletionKey(entry.tenantId, entry.operationId)),
    async listDeletions() {
      const out: ListedDeletion[] = [];
      let token: string | undefined;
      do {
        const page = await send<{
          Contents?: { Key?: string }[];
          IsTruncated?: boolean;
          NextContinuationToken?: string;
        }>(
          'list',
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: DELETIONS_PREFIX,
            ContinuationToken: token,
          }),
        );
        for (const o of page.Contents ?? []) {
          const entry = deletionOf(o.Key);
          if (entry) out.push(entry);
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
      return out;
    },
    async createMultipart(key) {
      checkOpsKey(key);
      const out = await send<{ UploadId?: string }>(
        'create upload',
        new CreateMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          ContentType: OPS_CONTENT_TYPE,
        }),
      );
      if (!out.UploadId) throw new OpsStoreError('store_failed', 'create upload gave no id');
      return out.UploadId;
    },
    async uploadPart(key, uploadId, partNumber, bytes) {
      checkOpsKey(key);
      checkPart(uploadId, partNumber);
      const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const out = await send<{ ETag?: string }>(
        'upload part',
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          PartNumber: partNumber,
          Body: body,
          ContentLength: body.byteLength,
        }),
      );
      if (!out.ETag) throw new OpsStoreError('store_failed', 'upload part gave no etag');
      return out.ETag;
    },
    async completeMultipart(key, uploadId, parts) {
      checkOpsKey(key);
      checkPart(uploadId);
      for (const p of parts) checkPart(uploadId, p.partNumber);
      await send(
        'complete upload',
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
          },
        }),
      );
    },
    async abortMultipart(key, uploadId) {
      checkOpsKey(key);
      checkPart(uploadId);
      try {
        await client.send(
          new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }),
        );
      } catch (e) {
        // An upload that is gone already (completed or aborted) leaves nothing to abort.
        if (!(statusOf(e) === 404 || nameOf(e) === 'NoSuchUpload')) throw s3Failure('abort', e);
      }
    },
    async abortOtherUploads(key, keep) {
      checkOpsKey(key);
      if (keep !== null) checkPart(keep);
      return abortUploads(key, (k, id) => k === key && id !== keep);
    },
    async put(key, bytes) {
      checkStoredKey(key);
      await putBytes(key, bytes);
    },
    async remove(key) {
      checkStoredKey(key);
      await send('remove', new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async stat(key) {
      checkStoredKey(key);
      try {
        const out = (await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))) as {
          ContentLength?: number;
        };
        return { size: out.ContentLength ?? 0 };
      } catch (e) {
        if (isMissing(e)) return null;
        throw s3Failure('stat', e);
      }
    },
    read(key) {
      checkStoredKey(key);
      return getBytes(key);
    },
    async readRange(key, from, to) {
      checkStoredKey(key);
      checkRange(from, to);
      if (to === from) return (await this.stat(key)) ? new Uint8Array(0) : null;
      return getBytes(key, `bytes=${from}-${to - 1}`);
    },
    async signGet(key, fileName) {
      checkOpsKey(key);
      checkFileName(fileName);
      const signingDate = now();
      const url = await presign(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentType: OPS_CONTENT_TYPE,
          ResponseContentDisposition: contentDisposition('attachment', fileName),
          ResponseCacheControl: NO_STORE,
        }),
        { expiresIn: OPS_LINK_SECONDS, signingDate },
      );
      return { url, expiresAt: iso(secondsOf(signingDate) + OPS_LINK_SECONDS) };
    },
    async removeExports(tenantId) {
      await removeUnder(exportsPrefix(tenantId), null);
    },
    async removeExport(tenantId, operationId, keep) {
      await removeUnder(exportPrefix(tenantId, operationId), keep);
    },
  };
}

function checkedQuietly(key: string): boolean {
  try {
    checkStoredKey(key);
    return true;
  } catch {
    return false;
  }
}

function checkRange(from: unknown, to: unknown): void {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) {
    throw new TypeError('ops-store: a range is two whole numbers');
  }
  if ((from as number) < 0 || (to as number) < (from as number)) {
    throw new TypeError('ops-store: a range runs from 0 up');
  }
  if ((to as number) - (from as number) > 64 * 1024 * 1024) {
    throw new TypeError('ops-store: a range reads at most 64 MiB');
  }
}

// ---------- the local stand-in ----------

export interface LocalOpsStoreOptions {
  dir: string;
  /** The links' signing key; default OPS_SIGNING_SECRET, else a fixed development value. */
  secret?: string;
  /** The clock of the links; default the system clock. */
  now?: () => Date;
}

const opsSigningKey = (): string => process.env.OPS_SIGNING_SECRET || DEV_OPS_SIGNING_SECRET;
const isAbsent = (e: unknown): boolean => (e as NodeJS.ErrnoException).code === 'ENOENT';

/** The names in a folder in their order; none when it does not exist. */
const namesIn = async (path: string): Promise<string[]> => {
  try {
    return (await readdir(path)).sort();
  } catch (e) {
    if (isAbsent(e)) return [];
    throw e;
  }
};

/** Cuts the gzip file `path` to `length` bytes, on disk; whether those unpack to `rawBytes` bytes. */
async function isWhole(path: string, length: number, rawBytes: number): Promise<boolean> {
  const file = await open(path, 'r+');
  try {
    if ((await file.stat()).size < length) return false;
    await file.truncate(length);
    await file.sync();
  } finally {
    await file.close();
  }
  let unpacked = 0;
  try {
    await pipeline(createReadStream(path), createGunzip(), async (chunks) => {
      for await (const chunk of chunks) unpacked += (chunk as Buffer).byteLength;
    });
  } catch (e) {
    if (String((e as NodeJS.ErrnoException).code).startsWith('Z_')) return false;
    throw e;
  }
  return unpacked === rawBytes;
}

/** The stand-in on folder `dir`: the object of key `k` is the file `<dir>/<k>`. */
export function createLocalOpsStore(options: LocalOpsStoreOptions): LocalOpsStore {
  const { dir } = options;
  const now = options.now ?? (() => new Date());
  const secret = (): string => options.secret ?? opsSigningKey();
  const pathOf = (key: string): string => join(dir, checkStoredKey(key));
  const pendingOf = (key: string): string => join(dir, `${checkOpsKey(key)}${PENDING_SUFFIX}`);

  const putFile = async (path: string, bytes: Uint8Array): Promise<void> => {
    await mkdir(dirname(path), { recursive: true });
    const temp = `${path}.${randomUUID()}.part`;
    await writeFile(temp, bytes);
    await rename(temp, path);
  };

  return {
    kind: 'local',
    dir,
    putDeletion: async (entry, bytes) =>
      putFile(join(dir, deletionKey(entry.tenantId, entry.operationId)), bytes),
    async readDeletion(entry) {
      const path = join(dir, deletionKey(entry.tenantId, entry.operationId));
      try {
        return new Uint8Array(await readFile(path));
      } catch (e) {
        if (isAbsent(e)) return null;
        throw e;
      }
    },
    async listDeletions() {
      const out: ListedDeletion[] = [];
      for (const tenant of await namesIn(join(dir, DELETIONS_PREFIX))) {
        for (const file of await namesIn(join(dir, DELETIONS_PREFIX, tenant))) {
          const entry = deletionOf(`${DELETIONS_PREFIX}${tenant}/${file}`);
          if (entry) out.push(entry);
        }
      }
      return out;
    },
    put: async (key, bytes) => putFile(pathOf(key), bytes),
    async remove(key) {
      await rm(pathOf(key), { force: true });
    },
    async stat(key) {
      try {
        const s = await stat(pathOf(key));
        return s.isFile() ? { size: s.size } : null;
      } catch (e) {
        if (isAbsent(e)) return null;
        throw e;
      }
    },
    async read(key) {
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (e) {
        if (isAbsent(e)) return null;
        throw e;
      }
    },
    async readRange(key, from, to) {
      const path = pathOf(key);
      checkRange(from, to);
      let handle: Awaited<ReturnType<typeof open>>;
      try {
        handle = await open(path, 'r');
      } catch (e) {
        if (isAbsent(e)) return null;
        throw e;
      }
      try {
        const buffer = Buffer.alloc(to - from);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
    },
    async signGet(key, fileName) {
      checkOpsKey(key);
      checkFileName(fileName);
      const expires = secondsOf(now()) + OPS_LINK_SECONDS;
      const token = signLinkToken(secret(), OPS_TOKEN_DOMAIN, { k: key, e: expires, n: fileName });
      return { url: `${OPS_LOCAL_PATH}${token}`, expiresAt: iso(expires) };
    },
    async removeExports(tenantId) {
      await rm(join(dir, exportsPrefix(tenantId)), { recursive: true, force: true });
    },
    async removeExport(tenantId, operationId, keep) {
      const prefix = exportPrefix(tenantId, operationId);
      const folder = exportsPrefix(tenantId);
      for (const name of await namesIn(join(dir, folder))) {
        const key = `${folder}${name}`;
        if (key.startsWith(prefix) && key !== keep && checkedQuietly(key)) {
          await rm(pathOf(key), { force: true });
        }
      }
    },
    async resetPending(key, length) {
      const path = pendingOf(key);
      if (!Number.isSafeInteger(length) || length < 0) {
        throw new TypeError('ops-store: a pending length is a whole number from 0');
      }
      if (length === 0) {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, new Uint8Array(0));
        return;
      }
      let size: number;
      try {
        size = (await stat(path)).size;
      } catch (e) {
        if (isAbsent(e)) throw new OpsStoreError('resume_failed', 'the pending file is missing');
        throw e;
      }
      if (size < length) throw new OpsStoreError('resume_failed', 'the pending file is short');
      await truncate(path, length);
    },
    async writePending(key, position, bytes) {
      const path = pendingOf(key);
      if (!Number.isSafeInteger(position) || position < 0) {
        throw new TypeError('ops-store: a position is a whole number from 0');
      }
      const handle = await open(path, 'r+');
      try {
        let done = 0;
        while (done < bytes.byteLength) {
          const { bytesWritten } = await handle.write(
            bytes,
            done,
            bytes.byteLength - done,
            position + done,
          );
          done += bytesWritten;
        }
        await handle.datasync();
      } finally {
        await handle.close();
      }
    },
    async promotePending(key, length, rawBytes) {
      const pending = pendingOf(key);
      const copy = `${join(dir, key)}.${randomUUID()}.part`;
      try {
        await copyFile(pending, copy);
        if (!(await isWhole(copy, length, rawBytes))) {
          throw new OpsStoreError('resume_failed', 'the pending file is not whole');
        }
        await rename(copy, join(dir, key));
      } catch (e) {
        await rm(copy, { force: true });
        if (isAbsent(e)) throw new OpsStoreError('resume_failed', 'the pending file is missing');
        throw e;
      }
      await rm(pending, { force: true });
    },
    openLink(token) {
      const facts = openLinkToken(secret(), OPS_TOKEN_DOMAIN, token);
      if (!facts) return null;
      const { k: key, e: expires, n: fileName } = facts;
      if (!isOpsKey(key)) return null;
      if (typeof fileName !== 'string' || !FILE_NAME.test(fileName)) return null;
      if (!Number.isInteger(expires) || now().getTime() >= (expires as number) * 1000) return null;
      return { key, fileName };
    },
  };
}
