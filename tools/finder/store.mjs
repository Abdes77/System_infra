// The import's store of the catalogue's files (design part 39, 9.2): put, look at, read and remove,
// in a folder or in the bucket. The app only reads there (TLFCS07); this is the only code that
// writes. It has a key of its own (`FINDER_S3_*`, limited to p/finder/*) and never reads the app's
// `FILES_S3_*`, which open every tenant's files.
//
// Errors of the bucket hold the action, the error's name and the status, nothing else of the
// original (no message, no cause): neither key, host, bucket nor credential.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

const DEFAULT_REGION = 'eu-central-1';
const MAX_BYTES = 4 * 1024 * 1024;
const LOT = 1000;
const TRIES = 3;
const WAIT_MS = 100;

const ALL = 'p/finder/';
const ROOT = `${ALL}places`;
/**
 * Says to which database the files belong (bucket-owner.mjs). The one key besides the releases; it lies
 * outside the folder of every release, so `removeRelease` never comes by it.
 */
export const DATABASE_FILE = 'p/finder/database.json';
const RELEASE_SHAPE = '20\\d\\d-\\d\\d-\\d\\d\\.\\d{1,3}';
const RELEASE = new RegExp(`^${RELEASE_SHAPE}$`);
const WHOLE = '(0|[1-9]\\d{0,4})';
// What the key functions of packages/server/src/finder/catalogue/format.ts build, checked again
// here: the index, the numbered parts of the three lists and the squares (zoom, x, y, part).
const KEY = new RegExp(
  `^${ROOT}/${RELEASE_SHAPE}/[A-Z]{2}/` +
    `(?:index|(?:index|regions|postal)-[1-9]\\d{0,14}` +
    `|(8|9|1[0-4])-${WHOLE}-${WHOLE}(?:-[1-9]\\d{0,5})?)\\.json\\.gz$`,
);

/** Where the app keeps the files of tenants; here only to prove that the key does not reach them. */
const TENANTS = 't/';
/** Put there once by hand (docs/HUMAN_TODO.md, 39.TLFC-1); no tenant's: those lie in `t/<uuid>/`. */
const CANARY = `${TENANTS}finder-canary`;
/** What the canary holds, so that also a write the bucket took by mistake leaves the right one. */
const CANARY_BYTES = 'x';
/** Never written by anybody: what a key that may delete is asked with. */
const NEVER_THERE = `${TENANTS}finder-never`;

const refuse = (what) => {
  throw new Error(`finder store: ${what}`);
};

function checkKey(key) {
  if (key === DATABASE_FILE) return;
  const found = typeof key === 'string' ? KEY.exec(key) : null;
  if (!found) refuse(`not a key of the catalogue: ${JSON.stringify(key)}`);
  const [, zoom, x, y] = found;
  if (zoom && (Number(x) >= 2 ** Number(zoom) || Number(y) >= 2 ** Number(zoom))) {
    refuse(`not a key of the catalogue: ${JSON.stringify(key)}`);
  }
}

/** The prefix of one release's files; refuses anything that is not a release name. */
function releasePrefix(release) {
  if (typeof release !== 'string' || !RELEASE.test(release)) {
    refuse(`not a release: ${JSON.stringify(release)}`);
  }
  return `${ROOT}/${release}/`;
}

const hexSha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function checkPut(key, bytes, sha256) {
  checkKey(key);
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_BYTES) {
    refuse('a file is bytes, at most 4 MiB');
  }
  if (sha256 !== hexSha256(bytes)) refuse('the SHA-256 is not the one of the bytes');
}

/**
 * The store of the import. With `FINDER_S3_BUCKET` the bucket, else (never in production) the
 * folder `FILES_DIR` or `.tmp/objects`, in the layout the app's local store reads.
 *
 * `proveLimits` asks the bucket whether the key it was given reaches a tenant's file (its name, its old
 * versions, its bytes, writing, deleting), and throws unless every answer is a refusal; for a folder
 * there is nothing to ask. `runImport` and `cleanReleases` call it before all else. `isEmpty`: no file
 * of the catalogue is there, whatever its name.
 *
 * `removeRelease(release, before)` waits for `before` ahead of every request that removes files (in
 * the folder: once), also of one that is tried again. When it throws, nothing more is removed.
 *
 * @param {Record<string, string | undefined>} env
 * @param {{ client?: { send(command: unknown): Promise<unknown> } }} [options]
 */
export function openFinderStore(env, options = {}) {
  const read = (name) => (env[name] ?? '').trim();
  const bucket = read('FINDER_S3_BUCKET');
  if (!bucket) {
    if (['NODE_ENV', 'APP_ENV'].some((name) => read(name).toLowerCase() === 'production')) {
      refuse('FINDER_S3_BUCKET is missing; in production the import needs its bucket');
    }
    return folderStore(env.FILES_DIR || '.tmp/objects');
  }
  const accessKeyId = read('FINDER_S3_ACCESS_KEY_ID');
  const secretAccessKey = read('FINDER_S3_SECRET_ACCESS_KEY');
  const missing = [
    !accessKeyId && 'FINDER_S3_ACCESS_KEY_ID',
    !secretAccessKey && 'FINDER_S3_SECRET_ACCESS_KEY',
  ].filter(Boolean);
  if (missing.length) refuse(`${missing.join(' and ')} is missing`);
  const client =
    options.client ??
    new S3Client({
      region: read('FINDER_S3_REGION') || DEFAULT_REGION,
      credentials: { accessKeyId, secretAccessKey },
      // The tries are counted here (`send`), not a second time inside the SDK.
      maxAttempts: 1,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  return s3Store(bucket, client);
}

// ---------- folder ----------

const absent = (e) => {
  if (e?.code === 'ENOENT') return null;
  throw e;
};

/** A `.part` is what a stopped put left behind, not a file of the catalogue. */
const isStored = (entry) => !entry.isDirectory() && !entry.name.endsWith('.part');

function folderStore(dir) {
  const get = async (key) => {
    checkKey(key);
    const path = join(dir, key);
    const facts = await stat(path).catch(absent);
    if (!facts) return null;
    if (facts.size > MAX_BYTES) refuse('read failed: the file is larger than 4 MiB');
    const bytes = await readFile(path).catch(absent);
    return bytes && new Uint8Array(bytes);
  };
  return {
    kind: 'local',
    get,
    async proveLimits() {},
    async isEmpty() {
      const entries = await readdir(join(dir, ALL), { recursive: true, withFileTypes: true }).catch(
        absent,
      );
      return !entries?.some(isStored);
    },
    // A file of any size is answered, as the bucket does, so that the import replaces a wrong one
    // that is too large for `get`. It is hashed piece by piece.
    async head(key) {
      checkKey(key);
      const hash = createHash('sha256');
      let size = 0;
      try {
        for await (const piece of createReadStream(join(dir, key))) {
          hash.update(piece);
          size += piece.length;
        }
      } catch (e) {
        return absent(e);
      }
      return { size, sha256: hash.digest('hex') };
    },
    async put(key, bytes, sha256) {
      checkPut(key, bytes, sha256);
      const path = join(dir, key);
      await mkdir(dirname(path), { recursive: true });
      const temp = `${path}.${randomUUID()}.part`;
      try {
        await writeFile(temp, bytes);
        await rename(temp, path);
      } finally {
        await rm(temp, { force: true });
      }
    },
    async removeRelease(release, before = () => {}) {
      const folder = join(dir, releasePrefix(release));
      const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(absent);
      if (!entries) return 0;
      await before();
      await rm(folder, { recursive: true, force: true });
      return entries.filter(isStored).length;
    },
  };
}

// ---------- S3 ----------

/** The name of an error or of a code of a delete answer; anything unusual is just `Error`. */
const word = (value) =>
  typeof value === 'string' && /^[A-Za-z]{1,64}$/.test(value) ? value : 'Error';
const statusOf = (e) => e?.$metadata?.httpStatusCode;
const isMissing = (e) =>
  ['NotFound', 'NoSuchKey'].includes(e?.name) ||
  (statusOf(e) === 404 && e?.name !== 'NoSuchBucket');

/**
 * The right is looked at before the condition, so whoever hears of the condition has the right (412;
 * 409 when another request for the same name was under way).
 */
const isCondition = (e) => e.status === 412 || e.status === 409;

/** The key was understood and may not: no other 403 (a wrong key, a clock that is wrong) says that. */
const isRefusal = (e) => e.status === 403 && e.reason === 'AccessDenied';

const PASSING_NAMES = [
  'InternalError',
  'OperationAborted',
  'RequestTimeout',
  'ServiceUnavailable',
  'SlowDown',
  'TimeoutError',
];
const PASSING_CODES = ['EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT'];
/** A reason that may be gone at the next try. */
const isPassing = (e) =>
  statusOf(e) >= 500 ||
  statusOf(e) === 429 ||
  PASSING_NAMES.includes(e?.name) ||
  PASSING_CODES.includes(e?.code);

function failure(action, name, status) {
  return new Error(`finder store: ${action} failed: ${word(name)}${status ? ` (${status})` : ''}`);
}

const wait = (tried) => new Promise((done) => setTimeout(done, WAIT_MS * tried));

function s3Store(bucket, client) {
  /**
   * Sends and reads the answer, at most `TRIES` times for a passing reason. A function as command
   * makes a new one for every try. What `before` throws ends it, as it is.
   */
  const send = async (action, command, answer = (out) => out, before = () => {}) => {
    for (let tried = 1; ; tried += 1) {
      await before();
      try {
        return await answer(await client.send(typeof command === 'function' ? command() : command));
      } catch (e) {
        if (tried < TRIES && isPassing(e)) {
          await wait(tried);
          continue;
        }
        const out = failure(action, e?.name, statusOf(e));
        out.missing = isMissing(e);
        out.status = statusOf(e);
        out.reason = word(e?.name);
        throw out;
      }
    }
  };
  const list = (input) => send('list', new ListObjectsV2Command({ Bucket: bucket, ...input }));
  /**
   * For a file that is not there S3 answers 403 to a key without the right to list, and it may take a
   * key for one that may only list by prefix, since a read names none. So the list is asked then.
   */
  const orNull = (key) => async (e) => {
    if (e.missing) return null;
    if (e.status === 403) {
      const named = await list({ Prefix: key, MaxKeys: 1 }).catch(() => null);
      if (named !== null && !named?.Contents?.some(({ Key }) => Key === key)) return null;
    }
    throw e;
  };

  /** Asks for what the key must not reach. Any answer but a refusal throws, also none at all. */
  const mustRefuse = async (command, what) => {
    let answered = true;
    await send('probe', command, (out) => out?.Body?.destroy?.()).catch((e) => {
      if (isRefusal(e)) answered = false;
      else if (!e.missing && !isCondition(e))
        refuse(
          `whether the key reaches the files of tenants could not be found out: ` +
            `${e.reason}${e.status ? ` (${e.status})` : ''}; nothing was done`,
        );
    });
    if (answered) refuse(`the key ${what}; nothing was done`);
  };

  /** One lot, at most `TRIES` requests in all; files that failed for a passing reason go again. */
  const removeLot = async (keys, before) => {
    let left = keys;
    await send(
      'remove',
      () =>
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: left.map((Key) => ({ Key })), Quiet: true },
        }),
      (out) => {
        const errors = out?.Errors ?? [];
        if (!errors.length) return;
        const failed = new Set(errors.map((e) => e.Key));
        // An error that names no key sent may be about any of them: then all go again.
        const known = new Set(left);
        if ([...failed].every((key) => known.has(key))) left = [...failed];
        const first = errors.find((e) => !PASSING_NAMES.includes(e.Code)) ?? errors[0];
        throw Object.assign(new Error('delete answer'), { name: first.Code });
      },
      before,
    );
  };

  return {
    kind: 's3',
    async proveLimits() {
      const names = "may list the names of tenants' files";
      await mustRefuse(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: TENANTS, MaxKeys: 1 }),
        names,
      );
      // A right to list whose condition only counts when a prefix is given refuses the one above.
      await mustRefuse(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 1 }), names);
      // An empty prefix is another thing to a condition than none, and lists as much.
      await mustRefuse(new ListObjectsV2Command({ Bucket: bucket, Prefix: '', MaxKeys: 1 }), names);
      // One that may read but not list is answered 403 for a file that is not there: this one is.
      await mustRefuse(
        new GetObjectCommand({ Bucket: bucket, Key: CANARY, Range: 'bytes=0-0' }),
        "may read tenants' files, or list them",
      );
      await mustRefuse(
        new ListObjectVersionsCommand({ Bucket: bucket, Prefix: TENANTS, MaxKeys: 1 }),
        "may list the old versions of tenants' files",
      );
      // Two questions about changing something that change nothing (AWS, "conditional requests"):
      // `If-None-Match: *` writes only where nothing is. Without the canary a key that may write puts it
      // there, with the bytes it has anyway; no tenant's file has that name.
      await mustRefuse(
        new PutObjectCommand({
          Bucket: bucket,
          Key: CANARY,
          Body: CANARY_BYTES,
          IfNoneMatch: '*',
        }),
        "may write among tenants' files",
      );
      // `If-Match: *` removes only what is there, and leaves no delete marker where nothing is.
      await mustRefuse(
        new DeleteObjectCommand({ Bucket: bucket, Key: NEVER_THERE, IfMatch: '*' }),
        "may delete tenants' files",
      );
    },
    async isEmpty() {
      const out = await list({ Prefix: ALL, MaxKeys: 1 });
      return !out?.Contents?.length;
    },
    async head(key) {
      checkKey(key);
      const out = await send(
        'head',
        new HeadObjectCommand({ Bucket: bucket, Key: key, ChecksumMode: 'ENABLED' }),
      ).catch(orNull(key));
      if (!out) return null;
      const checksum = out.ChecksumSHA256;
      return {
        size: Number(out.ContentLength),
        sha256: checksum ? Buffer.from(checksum, 'base64').toString('hex') : null,
      };
    },
    async get(key) {
      checkKey(key);
      // One byte more than allowed is asked for, so that a larger file is seen, not cut.
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        Range: `bytes=0-${MAX_BYTES}`,
      });
      const bytes = await send('read', command, async (out) =>
        out.Body ? await out.Body.transformToByteArray() : new Uint8Array(0),
      ).catch((e) => {
        // 416: an empty object has no first byte.
        if (e.status === 416) return new Uint8Array(0);
        return orNull(key)(e);
      });
      if (bytes && bytes.length > MAX_BYTES) refuse('read failed: the file is larger than 4 MiB');
      return bytes;
    },
    async put(key, bytes, sha256) {
      checkPut(key, bytes, sha256);
      await send(
        'put',
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: bytes,
          ContentLength: bytes.length,
          ContentType: key === DATABASE_FILE ? 'application/json' : 'application/gzip',
          ChecksumSHA256: Buffer.from(sha256, 'hex').toString('base64'),
          // The first marker stays.
          ...(key === DATABASE_FILE ? { IfNoneMatch: '*' } : {}),
        }),
      ).catch((e) => {
        if (key !== DATABASE_FILE || e.status !== 412) throw e;
      });
    },
    async removeRelease(release, before) {
      const prefix = releasePrefix(release);
      const keys = [];
      let token;
      do {
        const out = await list({ Prefix: prefix, MaxKeys: LOT, ContinuationToken: token });
        for (const { Key } of out?.Contents ?? []) {
          if (typeof Key === 'string' && Key.startsWith(prefix)) keys.push(Key);
        }
        token = out?.IsTruncated ? out.NextContinuationToken : undefined;
        if (out?.IsTruncated && !token) throw failure('list', 'NoContinuationToken');
      } while (token);
      for (let at = 0; at < keys.length; at += LOT)
        await removeLot(keys.slice(at, at + LOT), before);
      return keys.length;
    },
  };
}
