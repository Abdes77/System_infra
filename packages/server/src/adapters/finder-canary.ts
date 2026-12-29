// Whether the canary of the catalogue's import is in the bucket (track TLFC, docs/HUMAN_TODO.md,
// 39.TLFC-1). Every import and clean-up tries to read `t/finder-canary` with a key of its own and goes
// on only when it is refused, which proves that the key reaches no tenant's file. S3 also refuses a
// file that is not there to a key that may not list, so without the canary that proof is worth
// nothing, and the import cannot tell. The app's key, which may list `t/`, can.
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { ObjectStoreError, type S3Like, s3Client } from './object-store.ts';

/** Of no tenant: those lie in `t/<uuid>/`. The same name as in `tools/finder/store.mjs`. */
export const FINDER_CANARY_KEY = 't/finder-canary';
const TIMEOUT_MS = 5_000;

/**
 * True when the bucket is there and the canary is not; null when no bucket is configured. A list and
 * no read: it says "not there" without a doubt, where S3 may answer a read with a refusal. At most one
 * name is asked for. A store that refuses, fails or gives no answer in 5 seconds is an error, never
 * "missing"; the error names no bucket and no key.
 */
export async function finderCanaryMissing({
  client = s3Client(),
  timeoutMs = TIMEOUT_MS,
}: {
  client?: Pick<S3Like, 'send'> | null;
  timeoutMs?: number;
} = {}): Promise<boolean | null> {
  const bucket = (process.env.FILES_S3_BUCKET ?? '').trim();
  if (!bucket || !client) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('late')), timeoutMs);
  });
  let answer: { Contents?: { Key?: string }[] } | undefined;
  try {
    const asked = client.send(
      // The name itself comes before every longer one that begins with it.
      new ListObjectsV2Command({ Bucket: bucket, Prefix: FINDER_CANARY_KEY, MaxKeys: 1 }),
    );
    answer = (await Promise.race([asked, late])) as typeof answer;
  } catch {
    throw new ObjectStoreError('store_failed', 'the look for the canary failed');
  } finally {
    clearTimeout(timer);
  }
  return !(answer?.Contents ?? []).some(({ Key }) => Key === FINDER_CANARY_KEY);
}
