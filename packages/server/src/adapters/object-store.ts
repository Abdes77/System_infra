// Object storage of uploaded files (design part 3, D12, D13, D16, section 4.5). For a tenant's
// file callers never pass a key: the adapter builds `t/<tenant id>/<file id>` from two ids it
// checks are lower-case UUIDs, so no caller can reach another tenant's prefix or a path outside it.
//
// One method takes a key: `readShared` (design part 39, section 9.2) reads the platform's own
// files under `p/finder/`, which belong to no tenant (the catalogue of places). It cannot reach a
// tenant's file: `sharedKey` lets through only `p/finder/` and plain parts after it, every
// tenant's key starts with `t/`, and the key is used exactly as it was checked; the stand-in also
// refuses a link that leads out of `p/finder/`. Shared files are only read here: nothing in this
// file writes, lists, links to or deletes one (the import program writes them, with credentials
// of its own), and no route answers one.
//
// - With FILES_S3_BUCKET set: Amazon S3. Uploads are presigned `PUT` links that sign the exact
//   `Content-Length`, `Content-Type`, `x-amz-checksum-sha256` and `If-None-Match: *` (S3 refuses
//   a second write to the key); downloads are presigned `GET` links that override the answer's
//   type, disposition and `Cache-Control: private, no-store`.
// - Otherwise, outside production: the local stand-in, a folder (FILES_DIR, default
//   .tmp/objects) whose links are HMAC-signed routes of `routes/files-local.ts`.
// - In production without a bucket: `null` (attachments answer `files_not_configured`).
//
// A presigned S3 link cannot carry `X-Content-Type-Options`; so every type that is not shown
// inline is sent as a download of `application/octet-stream` (docs/DECISIONS.md, T03S14).
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import {
  mkdir,
  open,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/** The largest attachment (25 MB); the stand-in upload route's body limit. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
/** The largest shared file, as stored (4 MiB). */
export const MAX_SHARED_BYTES = 4 * 1024 * 1024;
/** The longest a link may last: 7 days, the limit of an S3 presigned link. */
export const MAX_LINK_SECONDS = 7 * 24 * 60 * 60;
/** The types a download link may show in the browser; every other type is a download. */
export const INLINE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
];
export const DEFAULT_REGION = 'eu-central-1';
const DOWNLOAD_TYPE = 'application/octet-stream';
const NO_STORE = 'private, no-store';
/** The signing key of the stand-in's links when FILES_SIGNING_SECRET is unset (development). */
const DEV_SIGNING_SECRET = 'erp-files-local-development-signing-secret';

export interface ObjectRef {
  tenantId: string;
  fileId: string;
}
export interface SignUploadInput extends ObjectRef {
  contentType: string;
  /** Bytes, 1 to MAX_ATTACHMENT_BYTES. */
  size: number;
  /** SHA-256 of the bytes, 64 lower-case hex digits. */
  sha256: string;
  expiresInS: number;
}
export interface SignedUpload {
  url: string;
  method: 'PUT';
  /** Headers the upload must send exactly as given (the browser adds `Content-Length`). */
  headers: Record<string, string>;
  /** ISO time the link stops working. */
  expiresAt: string;
}
export interface SignDownloadInput extends ObjectRef {
  /** The name the browser saves the file under. */
  fileName: string;
  contentType: string;
  /** Shown in the browser; honoured only for INLINE_TYPES. */
  inline: boolean;
  expiresInS: number;
}
export interface SignedDownload {
  url: string;
  expiresAt: string;
}
export interface ObjectStat {
  size: number;
  contentType: string;
  /** SHA-256 hex when the store knows it. */
  sha256?: string;
}
export interface ReadRangeInput extends ObjectRef {
  /** First byte, inclusive. */
  from: number;
  /** End, exclusive (as `Uint8Array.slice`); the answer is shorter at the end of the object. */
  to: number;
}
export interface WriteInput extends ObjectRef {
  contentType: string;
  bytes: Uint8Array;
  /** Ends a write under way, and the store client's further tries (S3; the stand-in writes at once). */
  signal?: AbortSignal;
}

export interface ObjectStore {
  readonly kind: 's3' | 'local';
  signUpload(input: SignUploadInput): Promise<SignedUpload>;
  /**
   * Size and type of the object; null when it does not exist. S3 answers this without a reason: null too when the
   * bucket is not there or something else answered 404. Only the null of a read proves that an object is gone.
   */
  stat(ref: ObjectRef): Promise<ObjectStat | null>;
  /** Bytes `from` to `to` (exclusive); null when the object does not exist. */
  readRange(input: ReadRangeInput): Promise<Uint8Array | null>;
  /** Every byte of the object; null when it does not exist. */
  read(ref: ObjectRef): Promise<Uint8Array | null>;
  /**
   * Every byte of a shared file of the platform, under `p/finder/` alone; null when it does not
   * exist. Never a tenant's file: a key of another form is refused before anything is asked of
   * the store. At most MAX_SHARED_BYTES; a larger file is `store_failed`.
   */
  readShared(key: string): Promise<Uint8Array | null>;
  /** Writes (or replaces) the object from the server (logos). */
  write(input: WriteInput): Promise<void>;
  signDownload(input: SignDownloadInput): Promise<SignedDownload>;
  /** Deletes the object; a missing object is no error. */
  remove(ref: ObjectRef): Promise<void>;
  /** Deletes every object of the tenant. */
  removeTenant(tenantId: string): Promise<void>;
}

export type ObjectStoreErrorCode = 'bad_input' | 'exists' | 'store_failed';

/** An error of the store; its message never holds a URL, key, signature or credential. */
export class ObjectStoreError extends Error {
  readonly code: ObjectStoreErrorCode;
  constructor(code: ObjectStoreErrorCode, message: string) {
    super(`object-store: ${message}`);
    this.name = 'ObjectStoreError';
    this.code = code;
  }
}

// ---------- checks ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX_SHA256 = /^[0-9a-f]{64}$/;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;

const bad = (message: string): ObjectStoreError => new ObjectStoreError('bad_input', message);

function checkId(name: string, id: unknown): string {
  if (typeof id !== 'string' || !UUID.test(id)) throw bad(`${name} must be a lower-case uuid`);
  return id;
}

/** The key of one object, `t/<tenant id>/<file id>`; refuses ids that are not lower-case UUIDs. */
export function objectKey(ref: ObjectRef): string {
  return `t/${checkId('tenantId', ref.tenantId)}/${checkId('fileId', ref.fileId)}`;
}

const SHARED_KEY = /^p\/finder(?:\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}){1,6}$/;
const MAX_SHARED_KEY = 300;

/**
 * The key of one shared file, exactly as given: `p/finder/` and 1 to 6 plain parts. An allow
 * list; everything else is refused, with a message that does not repeat it.
 */
export function sharedKey(key: unknown): string {
  if (
    typeof key !== 'string' ||
    key.length > MAX_SHARED_KEY ||
    !SHARED_KEY.test(key) ||
    key.includes('..')
  ) {
    throw bad('a shared key must be p/finder/ and 1 to 6 plain parts');
  }
  return key;
}

const tenantPrefix = (tenantId: string): string => `t/${checkId('tenantId', tenantId)}/`;

function checkType(contentType: unknown): string {
  if (typeof contentType !== 'string' || !MEDIA_TYPE.test(contentType)) {
    throw bad('contentType must be a plain media type (type/subtype, lower case)');
  }
  return contentType;
}
function checkExpiry(expiresInS: unknown): number {
  if (!Number.isInteger(expiresInS) || (expiresInS as number) < 1) {
    throw bad('expiresInS must be a positive whole number');
  }
  if ((expiresInS as number) > MAX_LINK_SECONDS) throw bad('expiresInS is at most 7 days');
  return expiresInS as number;
}
function checkUpload(input: SignUploadInput): void {
  objectKey(input);
  checkType(input.contentType);
  if (!Number.isInteger(input.size) || input.size < 1 || input.size > MAX_ATTACHMENT_BYTES) {
    throw bad(`size must be 1 to ${MAX_ATTACHMENT_BYTES} bytes`);
  }
  if (typeof input.sha256 !== 'string' || !HEX_SHA256.test(input.sha256)) {
    throw bad('sha256 must be 64 lower-case hex digits');
  }
  checkExpiry(input.expiresInS);
}
function checkRange(input: ReadRangeInput): void {
  objectKey(input);
  const { from, to } = input;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from) {
    throw bad('readRange needs whole numbers 0 <= from < to');
  }
}

const sharedTooLarge = (): ObjectStoreError =>
  new ObjectStoreError('store_failed', `a shared file is larger than ${MAX_SHARED_BYTES} bytes`);

/** The bytes of a shared file, within the limit. */
function checkShared(bytes: Uint8Array | null): Uint8Array | null {
  if (bytes && bytes.byteLength > MAX_SHARED_BYTES) throw sharedTooLarge();
  return bytes;
}

/** The download facts of a link: inline only when asked and only for INLINE_TYPES. */
export function downloadHeaders(input: SignDownloadInput): {
  contentType: string;
  disposition: string;
} {
  objectKey(input);
  const type = checkType(input.contentType);
  checkExpiry(input.expiresInS);
  const inline = input.inline === true && INLINE_TYPES.includes(type);
  return {
    contentType: inline ? type : DOWNLOAD_TYPE,
    disposition: contentDisposition(inline ? 'inline' : 'attachment', input.fileName),
  };
}

/**
 * A `Content-Disposition` value (RFC 6266): a plain ASCII `filename` for old clients and the
 * full name as `filename*` (RFC 8187). Control characters, quotes and path separators are
 * replaced, so the value can never end the header or name a folder.
 */
export function contentDisposition(kind: 'inline' | 'attachment', fileName: string): string {
  const clean = String(fileName ?? '')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are removed on purpose
    .replace(/[\u0000-\u001f\u007f-\u009f/\\]/g, '_')
    .trim();
  // By whole characters: half of one cannot be encoded.
  const name = Array.from(clean).slice(0, 200).join('') || 'file';
  const ascii = name.replace(/[^\x20-\x7e]|["%;]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const hexSha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const expiryOf = (expiresInS: number): number => Math.floor(Date.now() / 1000) + expiresInS;
const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

// ---------- choice of the store ----------

let cachedS3: { config: string; store: ObjectStore; client: S3Client } | null = null;

/** The active object store: S3 with FILES_S3_BUCKET, the local stand-in outside production, or null. */
export function objectStore(): ObjectStore | null {
  const bucket = (process.env.FILES_S3_BUCKET ?? '').trim();
  if (bucket) {
    const region = (process.env.FILES_S3_REGION ?? '').trim() || DEFAULT_REGION;
    const accessKeyId = process.env.FILES_S3_ACCESS_KEY_ID ?? '';
    const secretAccessKey = process.env.FILES_S3_SECRET_ACCESS_KEY ?? '';
    const config = createHash('sha256')
      .update(JSON.stringify([bucket, region, accessKeyId, secretAccessKey]))
      .digest('hex');
    if (cachedS3?.config !== config) {
      const client = createS3Client({ region, accessKeyId, secretAccessKey });
      cachedS3 = { config, client, store: createS3ObjectStore({ bucket, client }) };
    }
    return cachedS3.store;
  }
  return localObjectStore();
}

/** The S3 client of the active store (the scan reads object tags with it); null without a bucket. */
export function s3Client(): S3Like | null {
  return objectStore()?.kind === 's3' && cachedS3 ? cachedS3.client : null;
}

export interface S3ClientSettings {
  region: string;
  /** The access key; empty (either part) uses the host's own AWS credentials. */
  accessKeyId?: string;
  secretAccessKey?: string;
}

/**
 * An S3 client as the stores use it (the files store and the staff ops store): the given key or
 * the host's credentials, and only the checksums S3 requires (an upload's SHA-256 is signed by
 * hand where one is wanted).
 */
export function createS3Client(settings: S3ClientSettings): S3Client {
  const { region, accessKeyId, secretAccessKey } = settings;
  return new S3Client({
    region,
    ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

/** Whether the process runs in production (the host's NODE_ENV, or APP_ENV). */
export function inProduction(): boolean {
  return (
    (process.env.NODE_ENV ?? '').trim().toLowerCase() === 'production' ||
    (process.env.APP_ENV ?? '').trim().toLowerCase() === 'production'
  );
}

/** The local stand-in when it is the active store (no bucket, not production); else null. */
export function localObjectStore(): LocalObjectStore | null {
  if ((process.env.FILES_S3_BUCKET ?? '').trim() || inProduction()) return null;
  return createLocalObjectStore(process.env.FILES_DIR || '.tmp/objects');
}

// ---------- S3 ----------

/** The part of an S3 client the store uses (a fake in tests). */
export interface S3Like {
  send(command: unknown, options?: { abortSignal?: AbortSignal }): Promise<unknown>;
}
export interface S3StoreOptions {
  bucket: string;
  client: S3Like;
  /** Presigns a command; default `getSignedUrl` of @aws-sdk/s3-request-presigner. */
  presign?: (
    command: PutObjectCommand | GetObjectCommand,
    options: Parameters<typeof getSignedUrl>[2],
  ) => Promise<string>;
}

const statusOf = (e: unknown): number | undefined =>
  (e as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
const nameOf = (e: unknown): string => String((e as { name?: unknown } | null)?.name ?? 'Error');
/**
 * A read whose object is not there: S3 says so by name. Any other 404 (no such bucket, a proxy's page, an
 * answer without a body) says nothing of the object: a failure.
 */
const notThere = (e: unknown): boolean => nameOf(e) === 'NoSuchKey';
/**
 * A HEAD that answered 404. It has no body and so no name: a missing object, a missing bucket and a wrong
 * address look alike. Its null is no proof that an object is lost; `read` has to say that.
 */
const headMissing = (e: unknown): boolean =>
  statusOf(e) === 404 || ['NotFound', 'NoSuchKey'].includes(nameOf(e));

/** An S3 failure as a store error: the error's name and status only, never its message. */
function s3Failure(action: string, e: unknown): ObjectStoreError {
  if (e instanceof ObjectStoreError) return e;
  const status = statusOf(e);
  return new ObjectStoreError(
    'store_failed',
    `${action} failed: ${nameOf(e).replace(/[^\w.-]/g, '')}${status ? ` (${status})` : ''}`,
  );
}

export function createS3ObjectStore(options: S3StoreOptions): ObjectStore {
  const { bucket, client } = options;
  const presign =
    options.presign ??
    ((command, presignOptions) => getSignedUrl(client as S3Client, command, presignOptions));
  const send = async <T>(action: string, command: unknown, signal?: AbortSignal): Promise<T> => {
    try {
      return (await (signal
        ? client.send(command, { abortSignal: signal })
        : client.send(command))) as T;
    } catch (e) {
      throw s3Failure(action, e);
    }
  };
  /** `key` is an answer of `objectKey` or `sharedKey`, never a caller's text. */
  const getBytes = async (key: string, range?: string): Promise<Uint8Array | null> => {
    try {
      const out = (await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }),
      )) as { Body?: { transformToByteArray(): Promise<Uint8Array> } };
      return out.Body ? await out.Body.transformToByteArray() : new Uint8Array(0);
    } catch (e) {
      if (notThere(e)) return null;
      // A range that starts at or after the end of the object.
      if (range && (statusOf(e) === 416 || nameOf(e) === 'InvalidRange')) {
        return new Uint8Array(0);
      }
      throw s3Failure('read', e);
    }
  };

  return {
    kind: 's3',
    async signUpload(input) {
      checkUpload(input);
      const checksum = Buffer.from(input.sha256, 'hex').toString('base64');
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey(input),
        ContentType: input.contentType,
        ContentLength: input.size,
        ChecksumSHA256: checksum,
        IfNoneMatch: '*',
      });
      const url = await presign(command, {
        expiresIn: input.expiresInS,
        signableHeaders: new Set([
          'content-length',
          'content-type',
          'if-none-match',
          'x-amz-checksum-sha256',
        ]),
        // Kept as headers the browser must send, not moved into the query string.
        unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
      });
      return {
        url,
        method: 'PUT',
        headers: {
          'content-type': input.contentType,
          'if-none-match': '*',
          'x-amz-checksum-sha256': checksum,
        },
        expiresAt: iso(expiryOf(input.expiresInS)),
      };
    },
    async stat(ref) {
      try {
        const out = (await client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: objectKey(ref), ChecksumMode: 'ENABLED' }),
        )) as { ContentLength?: number; ContentType?: string; ChecksumSHA256?: string };
        const sha = out.ChecksumSHA256
          ? Buffer.from(out.ChecksumSHA256, 'base64').toString('hex')
          : undefined;
        return {
          size: out.ContentLength ?? 0,
          contentType: out.ContentType ?? DOWNLOAD_TYPE,
          ...(sha && HEX_SHA256.test(sha) ? { sha256: sha } : {}),
        };
      } catch (e) {
        if (headMissing(e)) return null;
        throw s3Failure('stat', e);
      }
    },
    async readRange(input) {
      checkRange(input);
      return getBytes(objectKey(input), `bytes=${input.from}-${input.to - 1}`);
    },
    read(ref) {
      return getBytes(objectKey(ref));
    },
    async readShared(key) {
      // One byte more than allowed, so a file that is too large shows without being read whole.
      return checkShared(await getBytes(sharedKey(key), `bytes=0-${MAX_SHARED_BYTES}`));
    },
    async write(input) {
      const key = objectKey(input);
      const contentType = checkType(input.contentType);
      const bytes = Buffer.from(input.bytes);
      await send(
        'write',
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: bytes,
          ContentType: contentType,
          ContentLength: bytes.byteLength,
          ChecksumSHA256: createHash('sha256').update(bytes).digest('base64'),
        }),
        input.signal,
      );
    },
    async signDownload(input) {
      const { contentType, disposition } = downloadHeaders(input);
      const url = await presign(
        new GetObjectCommand({
          Bucket: bucket,
          Key: objectKey(input),
          ResponseContentType: contentType,
          ResponseContentDisposition: disposition,
          ResponseCacheControl: NO_STORE,
        }),
        { expiresIn: input.expiresInS },
      );
      return { url, expiresAt: iso(expiryOf(input.expiresInS)) };
    },
    async remove(ref) {
      await send('remove', new DeleteObjectCommand({ Bucket: bucket, Key: objectKey(ref) }));
    },
    async removeTenant(tenantId) {
      const prefix = tenantPrefix(tenantId);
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
        const keys = (page.Contents ?? [])
          .map((o) => o.Key)
          .filter((k): k is string => typeof k === 'string' && k.startsWith(prefix));
        if (keys.length > 0) {
          const out = await send<{ Errors?: unknown[] }>(
            'remove',
            new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
            }),
          );
          if (out.Errors && out.Errors.length > 0) {
            throw new ObjectStoreError(
              'store_failed',
              `remove failed for ${out.Errors.length} keys`,
            );
          }
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
    },
  };
}

// ---------- the local stand-in ----------

/** What a link of the stand-in says; the token carries these facts and their HMAC. */
export interface LocalLinkFacts {
  purpose: 'upload' | 'download';
  tenantId: string;
  fileId: string;
  contentType: string;
  /** Upload: the exact size. */
  size?: number;
  /** Upload: the SHA-256 hex of the bytes. */
  sha256?: string;
  /** Download: the `Content-Disposition` of the answer. */
  disposition?: string;
  /** Seconds since 1970 (UTC) the link stops working. */
  expires: number;
}

const signingKey = (): string => process.env.FILES_SIGNING_SECRET || DEV_SIGNING_SECRET;
/** The domain of the files store's link tokens (part of what its HMAC covers). */
const FILES_TOKEN_DOMAIN = 'erp-files-local.v1';
const b64url = (data: Buffer | string): string => Buffer.from(data).toString('base64url');
const macOf = (secret: string, domain: string, payload: string): string =>
  b64url(createHmac('sha256', secret).update(`${domain}.${payload}`).digest());

/**
 * A link token of a local stand-in: `<facts as base64url JSON>.<HMAC-SHA-256 with `secret` of
 * the text `<domain>.<facts part>`, base64url>`. The domain keeps the tokens of one store from
 * opening another (`erp-files-local.v1` for the files store, `erp-ops-local.v1` for the staff
 * ops store), even under the same secret.
 */
export function signLinkToken(
  secret: string,
  domain: string,
  facts: Record<string, unknown>,
): string {
  const payload = b64url(JSON.stringify(facts));
  return `${payload}.${macOf(secret, domain, payload)}`;
}

/**
 * The facts of a token whose signature holds for `secret` and `domain`; null for anything else
 * (no string, longer than 4,096 characters, not two parts, another signature, no JSON object).
 * The signature is compared as text in constant time, so no other spelling of it is accepted.
 * Expiry and the meaning of the facts are the caller's to check.
 */
export function openLinkToken(
  secret: string,
  domain: string,
  token: unknown,
): Record<string, unknown> | null {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload = '', mac = ''] = parts;
  const expected = Buffer.from(macOf(secret, domain, payload));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  return raw as Record<string, unknown>;
}

/** `<facts as base64url JSON>.<HMAC-SHA-256 of that text, base64url>`. */
export function signLocalToken(facts: LocalLinkFacts): string {
  return signLinkToken(signingKey(), FILES_TOKEN_DOMAIN, {
    p: facts.purpose,
    t: facts.tenantId,
    f: facts.fileId,
    c: facts.contentType,
    s: facts.size,
    h: facts.sha256,
    d: facts.disposition,
    e: facts.expires,
  });
}

/**
 * The facts of a token of `purpose` whose signature holds and which has not expired; null for
 * anything else. The signature is compared as text, so no other spelling of it is accepted.
 */
export function readLocalToken(
  token: string,
  purpose: LocalLinkFacts['purpose'],
): LocalLinkFacts | null {
  const raw = openLinkToken(signingKey(), FILES_TOKEN_DOMAIN, token);
  if (!raw) return null;
  const facts: LocalLinkFacts = {
    purpose: raw.p as LocalLinkFacts['purpose'],
    tenantId: raw.t as string,
    fileId: raw.f as string,
    contentType: raw.c as string,
    expires: raw.e as number,
    ...(raw.s !== undefined ? { size: raw.s as number } : {}),
    ...(raw.h !== undefined ? { sha256: raw.h as string } : {}),
    ...(raw.d !== undefined ? { disposition: raw.d as string } : {}),
  };
  if (facts.purpose !== purpose) return null;
  if (typeof facts.tenantId !== 'string' || !UUID.test(facts.tenantId)) return null;
  if (typeof facts.fileId !== 'string' || !UUID.test(facts.fileId)) return null;
  if (typeof facts.contentType !== 'string' || !MEDIA_TYPE.test(facts.contentType)) return null;
  if (!Number.isInteger(facts.expires) || Date.now() >= facts.expires * 1000) return null;
  if (purpose === 'upload') {
    if (!Number.isInteger(facts.size) || (facts.size as number) < 1) return null;
    if ((facts.size as number) > MAX_ATTACHMENT_BYTES) return null;
    if (typeof facts.sha256 !== 'string' || !HEX_SHA256.test(facts.sha256)) return null;
  } else if (typeof facts.disposition !== 'string') {
    return null;
  }
  return facts;
}

export const LOCAL_UPLOAD_PATH = '/api/files/local/upload/';
export const LOCAL_DOWNLOAD_PATH = '/api/files/local/download/';

interface LocalMeta {
  contentType: string;
  size: number;
  sha256: string;
}

export interface LocalObjectStore extends ObjectStore {
  readonly kind: 'local';
  /** The folder the store writes to. */
  readonly dir: string;
  /** Writes an uploaded object once; a second write of the same key is `exists`. */
  writeOnce(input: WriteInput): Promise<void>;
}

/** The stand-in on folder `dir`: object `t/<tenant>/<file>` and its facts in `<file>.json`. */
export function createLocalObjectStore(dir: string): LocalObjectStore {
  const dataPath = (ref: ObjectRef): string => join(dir, objectKey(ref));
  const metaPath = (ref: ObjectRef): string => `${dataPath(ref)}.json`;
  const writeAtomic = async (path: string, data: Uint8Array | string): Promise<void> => {
    const temp = `${path}.${randomUUID()}.part`;
    await writeFile(temp, data);
    await rename(temp, path);
  };
  const readMeta = async (ref: ObjectRef): Promise<LocalMeta | null> => {
    try {
      return JSON.parse(await readFile(metaPath(ref), 'utf8')) as LocalMeta;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  };
  const exists = async (path: string): Promise<boolean> => {
    try {
      await stat(path);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw e;
    }
  };
  /**
   * The file at `path` (of a checked key); null for a folder. Refused: a link that leads out of
   * `<dir>/p/finder/`, and a file with a second name, which may be a tenant's (a hard link does
   * not show when links are resolved).
   */
  const readSharedFile = async (path: string): Promise<Uint8Array | null> => {
    const real = await realpath(path);
    if (!real.startsWith(join(await realpath(dir), 'p', 'finder') + sep)) {
      throw new ObjectStoreError('store_failed', 'a shared file leads out of its folder');
    }
    // The resolved name, and no link in its place since; a pipe must not wait for a writer.
    const handle = await open(
      real,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const facts = await handle.stat();
      if (facts.isDirectory()) return null;
      if (!facts.isFile() || facts.nlink > 1) {
        throw new ObjectStoreError('store_failed', 'a shared file is not a plain file');
      }
      if (facts.size > MAX_SHARED_BYTES) throw sharedTooLarge();
      return new Uint8Array(await handle.readFile());
    } finally {
      await handle.close();
    }
  };
  const metaOf = (input: WriteInput): string =>
    JSON.stringify({
      contentType: checkType(input.contentType),
      size: input.bytes.byteLength,
      sha256: hexSha256(input.bytes),
    } satisfies LocalMeta);

  return {
    kind: 'local',
    dir,
    async signUpload(input) {
      checkUpload(input);
      const expires = expiryOf(input.expiresInS);
      const token = signLocalToken({
        purpose: 'upload',
        tenantId: input.tenantId,
        fileId: input.fileId,
        contentType: input.contentType,
        size: input.size,
        sha256: input.sha256,
        expires,
      });
      return {
        url: `${LOCAL_UPLOAD_PATH}${token}`,
        method: 'PUT',
        headers: { 'content-type': input.contentType },
        expiresAt: iso(expires),
      };
    },
    async stat(ref) {
      const meta = await readMeta(ref);
      if (!meta || !(await exists(dataPath(ref)))) return null;
      return { size: meta.size, contentType: meta.contentType, sha256: meta.sha256 };
    },
    async readRange(input) {
      checkRange(input);
      let handle: Awaited<ReturnType<typeof open>>;
      try {
        handle = await open(dataPath(input), 'r');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
      try {
        const buffer = Buffer.alloc(input.to - input.from);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, input.from);
        return new Uint8Array(buffer.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
    },
    async read(ref) {
      try {
        return new Uint8Array(await readFile(dataPath(ref)));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async readShared(key) {
      const path = join(dir, sharedKey(key));
      try {
        return checkShared(await readSharedFile(path));
      } catch (e) {
        if (e instanceof ObjectStoreError) throw e;
        const code = (e as NodeJS.ErrnoException).code ?? 'Error';
        // ENOTDIR: a part of the key is a file; S3 has no object there either.
        if (code === 'ENOENT' || code === 'ENOTDIR') return null;
        throw new ObjectStoreError('store_failed', `read failed: ${code}`);
      }
    },
    async write(input) {
      const meta = metaOf(input);
      await mkdir(dirname(dataPath(input)), { recursive: true });
      await writeAtomic(metaPath(input), meta);
      await writeAtomic(dataPath(input), input.bytes);
    },
    async writeOnce(input) {
      const meta = metaOf(input);
      await mkdir(dirname(dataPath(input)), { recursive: true });
      // The facts file is created exclusively: it is the claim of the one upload of the key.
      try {
        await writeFile(metaPath(input), meta, { flag: 'wx' });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new ObjectStoreError('exists', 'the object was uploaded already');
        }
        throw e;
      }
      try {
        await writeAtomic(dataPath(input), input.bytes);
      } catch (e) {
        await unlink(metaPath(input)).catch(() => {});
        throw e;
      }
    },
    async signDownload(input) {
      const { contentType, disposition } = downloadHeaders(input);
      const expires = expiryOf(input.expiresInS);
      const token = signLocalToken({
        purpose: 'download',
        tenantId: input.tenantId,
        fileId: input.fileId,
        contentType,
        disposition,
        expires,
      });
      return { url: `${LOCAL_DOWNLOAD_PATH}${token}`, expiresAt: iso(expires) };
    },
    async remove(ref) {
      await rm(dataPath(ref), { force: true });
      await rm(metaPath(ref), { force: true });
    },
    async removeTenant(tenantId) {
      await rm(join(dir, tenantPrefix(tenantId)), { recursive: true, force: true });
    },
  };
}
