// Malware scan of one stored object (design part 3, D13, section 4.5).
//
// - FILES_SCAN=guardduty: GuardDuty Malware Protection for S3 tags every scanned object with
//   `GuardDutyMalwareScanStatus`. `NO_THREATS_FOUND` is clean, `THREATS_FOUND` infected, no tag
//   yet pending. The other values GuardDuty writes (`UNSUPPORTED`, `ACCESS_DENIED`, `FAILED`)
//   are never clean: they answer pending with the value as `detail`, so the scan job decides.
// - FILES_SCAN=eicar: the stand-in of development and the suites, named on purpose. It reads the
//   bytes from the active object store and answers infected exactly when they contain the EICAR
//   test string, clean otherwise. It is a scanner only for the local store of a local run
//   (`standInAllowed`), never beside a bucket or on a host.
// - Anything else (unset, empty, a mistyped value, the stand-in anywhere else): there
//   is no scanner, and no file is called clean: the answer is pending with the detail
//   `no scanner`, so the scan job keeps the file out of reach and fails it after 24 hours. The
//   readiness check names `FILES_SCAN` as missing on a production that stores files
//   (`health/facts.ts`).
import { GetObjectTaggingCommand } from '@aws-sdk/client-s3';
import {
  type ObjectRef,
  type ObjectStore,
  ObjectStoreError,
  objectKey,
  objectStore,
  type S3Like,
  s3Client,
} from './object-store.ts';

export type ScanVerdict = 'clean' | 'infected' | 'pending';
export interface ScanResult {
  verdict: ScanVerdict;
  detail?: string;
}
export interface ScanDeps {
  /** The S3 client of the GuardDuty mode; default the object store's own client. */
  client?: S3Like;
  /** The store the stand-in reads; default `objectStore()`. */
  store?: ObjectStore | null;
}

/** The EICAR anti-virus test string, written in two halves so this file is not itself flagged. */
export const EICAR_TEST_STRING = `X5O!P%@AP[4\\PZX54(P^)7CC)7}$${'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'}`;
const EICAR = Buffer.from(EICAR_TEST_STRING, 'latin1');
const TAG = 'GuardDutyMalwareScanStatus';

/** Whether the bytes contain the EICAR test string anywhere. */
export function containsEicar(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf(EICAR) >= 0;
}

/** The verdict of one GuardDuty tag value (undefined: the object has no tag yet). */
export function guardDutyVerdict(status: string | undefined): ScanResult {
  if (status === undefined) return { verdict: 'pending' };
  if (status === 'NO_THREATS_FOUND') return { verdict: 'clean' };
  if (status === 'THREATS_FOUND') return { verdict: 'infected', detail: status };
  return { verdict: 'pending', detail: status.replace(/[^\w]/g, '').slice(0, 40) };
}

/**
 * Whether a pending answer is final: GuardDuty skipped the object for what it is (tag
 * `UNSUPPORTED`: password-protected, too large, an archive over its limits), so asking again
 * changes nothing. `ACCESS_DENIED` and `FAILED` are not: staff can put right what caused them.
 */
export const cannotBeScanned = (result: ScanResult): boolean =>
  result.verdict === 'pending' && result.detail === 'UNSUPPORTED';

/** The detail of the pending answer when no scanner is set. */
export const NO_SCANNER = 'no scanner';

const norm = (value: string | undefined): string => (value ?? '').trim().toLowerCase();

/**
 * Whether the stand-in may judge: there is no real bucket, and the run is known to be local
 * (`APP_ENV` says `development` or `test`, and nothing says it is a host: `VERCEL_ENV`, Render's
 * `RENDER`, `NODE_ENV=production`). The environment has to say it is local; a missing or mistyped
 * `APP_ENV` never allows it, so a host nobody recognised cannot call a customer's file clean.
 */
function standInAllowed(env: NodeJS.ProcessEnv): boolean {
  if (norm(env.FILES_S3_BUCKET) !== '' || norm(env.RENDER) !== '') return false;
  if (!['development', 'test'].includes(norm(env.APP_ENV))) return false;
  return ['', 'development'].includes(norm(env.VERCEL_ENV)) && norm(env.NODE_ENV) !== 'production';
}

/**
 * The scanner `FILES_SCAN` names (case and spaces do not count): `guardduty`, the stand-in
 * `eicar`, or null for none. An unset or unknown value names none, and so does the stand-in where
 * it may not judge: it calls every file but one clean, which is no scan of a customer's file.
 */
export function scanMode(env: NodeJS.ProcessEnv = process.env): 'guardduty' | 'eicar' | null {
  const value = norm(env.FILES_SCAN);
  if (value === 'guardduty') return 'guardduty';
  if (value === 'eicar' && standInAllowed(env)) return 'eicar';
  return null;
}

/** The verdict on one object; rejects with an ObjectStoreError when it does not exist. */
export async function scanFile(ref: ObjectRef, deps: ScanDeps = {}): Promise<ScanResult> {
  const key = objectKey(ref);
  const mode = scanMode();
  // Without a scanner nothing is read and nothing is called clean.
  if (mode === null) return { verdict: 'pending', detail: NO_SCANNER };
  if (mode === 'guardduty') {
    const bucket = (process.env.FILES_S3_BUCKET ?? '').trim();
    if (!bucket)
      throw new ObjectStoreError('bad_input', 'FILES_SCAN=guardduty needs FILES_S3_BUCKET');
    const client = deps.client ?? s3Client();
    if (!client) throw new ObjectStoreError('bad_input', 'FILES_SCAN=guardduty needs the S3 store');
    let out: { TagSet?: { Key?: string; Value?: string }[] };
    try {
      out = (await client.send(new GetObjectTaggingCommand({ Bucket: bucket, Key: key }))) as {
        TagSet?: { Key?: string; Value?: string }[];
      };
    } catch (e) {
      const status = (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      const name = String((e as { name?: unknown }).name ?? 'Error').replace(/[^\w.-]/g, '');
      throw new ObjectStoreError(
        'store_failed',
        `scan failed: ${name}${status ? ` (${status})` : ''}`,
      );
    }
    return guardDutyVerdict(out.TagSet?.find((t) => t.Key === TAG)?.Value);
  }
  const store = deps.store === undefined ? objectStore() : deps.store;
  if (!store) throw new ObjectStoreError('bad_input', 'no object store is configured');
  const bytes = await store.read(ref);
  if (!bytes) throw new ObjectStoreError('store_failed', 'scan failed: the object does not exist');
  return containsEicar(bytes)
    ? { verdict: 'infected', detail: 'EICAR test file' }
    : { verdict: 'clean' };
}
