// Driver `s3` of the store of the nightly copies (SPEC Q1.10, docs/design/part-01.md section
// 2.9): Amazon S3 in Stockholm with Object Lock. Spec `s3://<bucket>`. The key rules, the
// retain-until date and the errors live in store.mjs; this driver only talks to S3.
//
// - put: HeadObject first, an existing key is KEY_EXISTS before any byte is sent; then one upload
//   with Object Lock mode COMPLIANCE until the key's retain-until date, storage class STANDARD_IA,
//   `IfNoneMatch: '*'` (S3 answers 412 when the key appeared meanwhile) and the tag `copy=daily`
//   or `copy=monthly`, which the bucket's lifecycle rules filter on. Object Lock needs a checksum
//   on the upload; the SDK sends a CRC32 checksum by default.
// - remove: always DELETE_REFUSED, nothing is sent. The job never deletes; the bucket does, by
//   lifecycle rules (tools/backup/aws/backup.yml), and the job's credentials cannot.
// - Every S3 error is passed on as a StoreError whose message holds no URL, host or credential.
//
// Options (through openStore): `region` (default BACKUP_REGION, else eu-north-1), `client`
// (`{ send(command) }`, default an S3Client of the region) and `upload(params)` (default the
// Upload of @aws-sdk/lib-storage, which switches to a multipart upload for large dumps).
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { parseKey, StoreError } from './store.mjs';

export const DEFAULT_REGION = 'eu-north-1';
export const LOCK_MODE = 'COMPLIANCE';
export const STORAGE_CLASS = 'STANDARD_IA';

// A bucket name as S3 allows it (lower case, digits, dots and hyphens, 3 to 63 characters).
const BUCKET = /^\/\/([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])\/?$/;

/** The bucket of a spec `s3://<bucket>`; anything else is BAD_SPEC. */
export function bucketOf(spec) {
  const text = String(spec ?? '');
  const m = text.startsWith('s3:') ? BUCKET.exec(text.slice(3)) : null;
  if (!m) throw new StoreError('BAD_SPEC', 'store spec must be s3://<bucket>');
  return m[1];
}

const URLS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi;
const HOSTS = /\b[\w.-]+\.amazonaws\.com(?:\.cn)?(?::\d+)?\S*/gi;
const ACCESS_KEYS = /\b(?:AKIA|ASIA|AROA|AIDA)[A-Z0-9]{12,}\b/g;
const SIGNED =
  /\b(?:Credential|Signature|SignedHeaders|X-Amz-[A-Za-z-]+|AWSAccessKeyId|Authorization|x-amz-security-token)\s*[=:]\s*\S+/gi;

/** A text without URLs, AWS hosts, access key ids or signature parts, at most `max` characters. */
export function cleanText(text, max = 300) {
  const out = String(text ?? '')
    .replace(URLS, '<url>')
    .replace(HOSTS, '<host>')
    .replace(SIGNED, '<secret>')
    .replace(ACCESS_KEYS, '<key-id>');
  return out.length > max ? `${out.slice(0, max)}...` : out;
}

const statusOf = (e) => e?.$metadata?.httpStatusCode;
const nameOf = (e) => (typeof e?.name === 'string' && /^\w{1,64}$/.test(e.name) ? e.name : 'Error');

/** S3 says the object is not there (HeadObject answers a bare 404). */
const isMissing = (e) => ['NotFound', 'NoSuchKey'].includes(nameOf(e)) || statusOf(e) === 404;

/** A conditional write lost: the key exists (412) or a concurrent change won (409). */
const isTaken = (e) =>
  ['PreconditionFailed', 'ConditionalRequestConflict'].includes(nameOf(e)) ||
  statusOf(e) === 412 ||
  statusOf(e) === 409;

/** A StoreError with a clean message and nothing else of the original error (no cause, no request). */
export function s3Failure(e, what, code = 'S3_FAILED') {
  const status = statusOf(e);
  const detail = cleanText(e instanceof Error ? e.message : String(e));
  const out = new StoreError(
    code,
    `s3 ${what} failed: ${nameOf(e)}${status ? ` (HTTP ${status})` : ''}${detail ? `: ${detail}` : ''}`,
  );
  out.stack = `${out.name}: ${out.message}`;
  return out;
}

/** The driver: `(location, options) => { put, read, get, head, list, remove }`. */
export function s3Driver(location, options = {}) {
  const bucket = bucketOf(`s3:${location}`);
  const region = options.region || process.env.BACKUP_REGION || DEFAULT_REGION;
  const client = options.client ?? new S3Client({ region });
  const upload = options.upload ?? ((params) => new Upload({ client, params }).done());

  async function head(key) {
    let res;
    try {
      res = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    } catch (e) {
      if (isMissing(e)) return null;
      throw s3Failure(e, `head of ${key}`);
    }
    // The date is only returned to a caller allowed to read the retention; without it the store
    // treats the copy as retained for ever.
    const until = res?.ObjectLockRetainUntilDate ? new Date(res.ObjectLockRetainUntilDate) : null;
    return {
      size: Number(res?.ContentLength ?? 0),
      retainUntil: until && !Number.isNaN(until.getTime()) ? until : null,
    };
  }

  async function getBody(key) {
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res?.Body) throw new Error('the answer has no body');
      return res.Body;
    } catch (e) {
      if (isMissing(e)) throw new StoreError('NOT_FOUND', `${key} is not in the store`);
      throw s3Failure(e, `read of ${key}`);
    }
  }

  return {
    async put(key, source, { retainUntil }) {
      const { kind } = parseKey(key);
      if (!(retainUntil instanceof Date) || Number.isNaN(retainUntil.getTime())) {
        throw new StoreError('BAD_KEY', `${key} has no retain-until date`);
      }
      // Asked first, so an existing key is refused before anything is uploaded.
      if (await head(key)) throw new StoreError('KEY_EXISTS', `${key} exists already`);
      const fromFile = 'file' in source;
      const size = fromFile ? (await stat(source.file)).size : Buffer.byteLength(source.body);
      const body = fromFile ? createReadStream(source.file) : source.body;
      try {
        await upload({
          Bucket: bucket,
          Key: key,
          Body: body,
          ObjectLockMode: LOCK_MODE,
          ObjectLockRetainUntilDate: retainUntil,
          StorageClass: STORAGE_CLASS,
          IfNoneMatch: '*',
          Tagging: `copy=${kind}`,
        });
      } catch (e) {
        if (isTaken(e)) throw new StoreError('KEY_EXISTS', `${key} exists already`);
        throw s3Failure(e, `upload of ${key}`);
      } finally {
        if (fromFile) body.destroy();
      }
      return { size };
    },

    async read(key) {
      const body = await getBody(key);
      try {
        return Buffer.from(await body.transformToByteArray());
      } catch (e) {
        throw s3Failure(e, `read of ${key}`);
      }
    },

    async get(key, toFile) {
      const body = await getBody(key);
      try {
        await pipeline(body, createWriteStream(toFile, { mode: 0o600 }));
      } catch (e) {
        throw s3Failure(e, `download of ${key}`);
      }
      await chmod(toFile, 0o600);
    },

    head,

    async list(prefix = '') {
      const keys = [];
      let token;
      do {
        let res;
        try {
          res = await client.send(
            new ListObjectsV2Command({
              Bucket: bucket,
              ...(prefix ? { Prefix: prefix } : {}),
              ...(token ? { ContinuationToken: token } : {}),
            }),
          );
        } catch (e) {
          throw s3Failure(e, 'list');
        }
        for (const item of res?.Contents ?? []) {
          if (typeof item?.Key === 'string') keys.push(item.Key);
        }
        token = res?.IsTruncated ? res.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },

    async remove(key) {
      throw new StoreError(
        'DELETE_REFUSED',
        `${key} is not deleted: the s3 store never deletes; the bucket's lifecycle rules do`,
      );
    },
  };
}
