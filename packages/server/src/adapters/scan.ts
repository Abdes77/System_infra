// Malware scan of one stored object (design part 3, D13, section 4.5).
//
// - FILES_SCAN=guardduty: GuardDuty Malware Protection for S3 tags every scanned object with
//   `GuardDutyMalwareScanStatus`. `NO_THREATS_FOUND` is clean, `THREATS_FOUND` infected, no tag
//   yet pending. The other values GuardDuty writes (`UNSUPPORTED`, `ACCESS_DENIED`, `FAILED`)
//   are never clean: they answer pending with the value as `detail`, so the scan job decides.
// - Otherwise the stand-in: it reads the bytes from the active object store and answers
//   infected exactly when they contain the EICAR test string, clean otherwise.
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

/** The scan mode: `guardduty` or the EICAR stand-in. */
export const scanMode = (): 'guardduty' | 'eicar' =>
  (process.env.FILES_SCAN ?? '').trim().toLowerCase() === 'guardduty' ? 'guardduty' : 'eicar';

/** The verdict on one object; rejects with an ObjectStoreError when it does not exist. */
export async function scanFile(ref: ObjectRef, deps: ScanDeps = {}): Promise<ScanResult> {
  const key = objectKey(ref);
  if (scanMode() === 'guardduty') {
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
