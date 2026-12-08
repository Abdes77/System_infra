// pnpm backup:live: the live check of the store named by BACKUP_STORE (SPEC Q1.10). It writes a
// small copy with its sidecar under a name of its own (`live-check-<time>`), reads both back and
// compares the bytes, and must then be refused when it deletes the copy:
// - `file:<folder>`: the store's remove must reject with RETAINED;
// - `s3://<bucket>`: the store never deletes, so the check sends the deletes itself with the job's
//   own credentials: one without a version id (it would add a delete marker; needs
//   s3:DeleteObject) and one with the version id of the copy (it would destroy it; needs
//   s3:DeleteObjectVersion, and Object Lock must refuse it as well). It passes only when both
//   are denied.
// The copy stays until its retain-until date (30 days); the bucket's lifecycle rules remove it.
// Exit code 0 when everything held, 1 otherwise. No URL or credential is printed.
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DeleteObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { checkOptions } from './args.mjs';
import { bucketOf, cleanText, DEFAULT_REGION } from './s3.mjs';
import { dailyKey, openStore, sidecarKey } from './store.mjs';

const statusOf = (e) => e?.$metadata?.httpStatusCode;
const nameOf = (e) => (typeof e?.name === 'string' && /^\w{1,64}$/.test(e.name) ? e.name : 'Error');
const messageOf = (e) => cleanText(e instanceof Error ? e.message : String(e));

// S3 answers these with 403 too, but they say the request was not accepted as the job's (bad,
// expired or skewed credentials), not that the job lacks the permission: the check cannot tell.
const NOT_A_DENIAL = new Set([
  'InvalidAccessKeyId',
  'SignatureDoesNotMatch',
  'ExpiredToken',
  'InvalidToken',
  'TokenRefreshRequired',
  'RequestTimeTooSkewed',
]);

/** S3 refused the request: no permission, or Object Lock holds the version. */
const isDenied = (e) =>
  nameOf(e) === 'AccessDenied' || (statusOf(e) === 403 && !NOT_A_DENIAL.has(nameOf(e)));

/** `live-check-YYYYMMDD-HHMMSS` (UTC), a database name the store's keys accept. */
export function liveName(at) {
  const iso = at.toISOString();
  return `live-check-${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 19).replaceAll(':', '')}`;
}

/**
 * One delete request the job must not be allowed to make. Resolves to true when S3 denied it.
 * `lose` names the permission the job must lose when it was allowed.
 */
async function mustBeDenied({ client, input, what, lose, say }) {
  try {
    await client.send(new DeleteObjectCommand(input));
  } catch (e) {
    if (isDenied(e)) {
      say(`backup:live: ${what}: denied, as it must be`);
      return true;
    }
    say(
      `backup:live: FAILED: ${what} failed with ${nameOf(e)}${statusOf(e) ? ` (HTTP ${statusOf(e)})` : ''}` +
        ` rather than being denied, so the check cannot tell whether it is allowed: ${messageOf(e)}`,
    );
    return false;
  }
  say(`backup:live: FAILED: ${what} succeeded: the job's credentials must lose ${lose}`);
  return false;
}

/**
 * The live check. `store` is an open store; for an s3 store `client` (`{ send(command) }`, the
 * job's own credentials) and `bucket` are given too, and the deletes are sent through `client`.
 * Resolves to the exit code.
 */
export async function liveCheck({
  store,
  client,
  bucket,
  log = console.log,
  now = () => new Date(),
}) {
  const say = (line) => log(cleanText(line, Number.POSITIVE_INFINITY));
  try {
    const at = now();
    const name = liveName(at);
    const key = dailyKey(name, at);
    const body = Buffer.concat([
      Buffer.from(`erp backup live check ${at.toISOString()}\n`),
      randomBytes(1024),
    ]);
    const sidecar = Buffer.from(
      `${JSON.stringify(
        {
          version: 1,
          database: name,
          key,
          takenAt: at.toISOString(),
          size: body.length,
          sha256: createHash('sha256').update(body).digest('hex'),
          liveCheck: true,
        },
        null,
        2,
      )}\n`,
    );

    await store.put(key, { body });
    await store.put(sidecarKey(key), { body: sidecar });
    say(`backup:live: wrote ${key} and its sidecar`);

    const [readBody, readSidecar] = [await store.read(key), await store.read(sidecarKey(key))];
    if (!body.equals(readBody) || !sidecar.equals(readSidecar)) {
      say(`backup:live: FAILED: ${key} read back differs from what was written`);
      return 1;
    }
    say('backup:live: read back, the bytes are equal');

    if (!client) {
      try {
        await store.remove(key);
      } catch (e) {
        if (e?.code === 'RETAINED') {
          say(`backup:live: delete refused (RETAINED), as it must be; ok`);
          return 0;
        }
        say(
          `backup:live: FAILED: delete failed with ${e?.code ?? nameOf(e)} rather than RETAINED: ${messageOf(e)}`,
        );
        return 1;
      }
      say(`backup:live: FAILED: ${key} was deleted before its retain-until date`);
      return 1;
    }

    if (!bucket) {
      say('backup:live: FAILED: an s3 check needs the bucket');
      return 1;
    }
    let versionId;
    try {
      const res = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      versionId = res?.VersionId;
    } catch (e) {
      say(`backup:live: FAILED: head of ${key} failed: ${nameOf(e)}: ${messageOf(e)}`);
      return 1;
    }
    if (!versionId || versionId === 'null') {
      say(
        `backup:live: FAILED: ${key} has no version id: the bucket must have versioning and Object Lock`,
      );
      return 1;
    }

    const plain = await mustBeDenied({
      client,
      input: { Bucket: bucket, Key: key },
      what: 'delete without version id (would add a delete marker)',
      lose: 's3:DeleteObject',
      say,
    });
    const versioned = await mustBeDenied({
      client,
      input: { Bucket: bucket, Key: key, VersionId: versionId },
      what: 'delete of the version (would destroy the copy)',
      lose: 's3:DeleteObjectVersion (and Object Lock in COMPLIANCE mode must hold the version)',
      say,
    });
    if (!plain || !versioned) return 1;
    say('backup:live: ok');
    return 0;
  } catch (e) {
    say(`backup:live: FAILED: ${e?.code ? `${e.code}: ` : ''}${messageOf(e)}`);
    return 1;
  }
}

/** The check of BACKUP_STORE with the environment's credentials. */
export async function main(env = process.env, log = console.log) {
  const spec = env.BACKUP_STORE;
  if (!spec) {
    log('backup:live: FAILED: BACKUP_STORE is not set');
    return 1;
  }
  if (!spec.startsWith('s3:')) {
    try {
      return await liveCheck({ store: openStore(spec), log });
    } catch (e) {
      log(`backup:live: FAILED: ${e?.code ? `${e.code}: ` : ''}${messageOf(e)}`);
      return 1;
    }
  }
  let client;
  try {
    const bucket = bucketOf(spec);
    const region = env.BACKUP_REGION || DEFAULT_REGION;
    client = new S3Client({ region });
    const store = openStore(spec, { region, client });
    return await liveCheck({ store, client, bucket, log });
  } catch (e) {
    log(`backup:live: FAILED: ${e?.code ? `${e.code}: ` : ''}${messageOf(e)}`);
    return 1;
  } finally {
    client?.destroy();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const usage = 'pnpm backup:live (no options: it reads BACKUP_STORE and BACKUP_REGION)';
  if (!checkOptions(process.argv.slice(2), [], usage)) process.exit(2);
  process.exit(await main());
}
