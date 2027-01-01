// The stand-in for the platforms (autobuild/SPEC.md Q41.424): a test gives one function, and every
// request that has passed all checks of its door (`index.ts`, `discovery.ts`, `managed.ts`) is answered by it instead of
// by the credential, pacing and the gate. TADS builds its simulated platform on it.
//
// The fake is state of this module, so each process, and each test file with a module context of
// its own, has its own (`vitest.config.ts` gives one to every file that sets a fake).
import type { SendAnswer } from './index.ts';
import { managerOf as readyManager } from './managers.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
  platformAvailable as reallyAvailable,
} from './platforms.ts';
import type { AdsPlatform, WireRequest } from './wire-types.ts';

/** As whom the door would have sent it. Never a token, never a secret. */
export interface FakeAt {
  asPage: string | null;
}

type FakeWire = (platform: AdsPlatform, request: WireRequest, at: FakeAt) => Promise<SendAnswer>;

let seam: FakeWire | null = null;

const inTest = (): boolean => (process.env.APP_ENV ?? '').trim().toLowerCase() === 'test';

/** The fake that counts now. One that was set does not outlive `APP_ENV=test`. */
const current = (): FakeWire | null => (inTest() ? seam : null);

/** Tests: answers per request; may lose an answer after running it. */
export function setFakeWire(
  fake: ((platform: AdsPlatform, request: WireRequest, at: FakeAt) => Promise<SendAnswer>) | null,
): void {
  if (!inTest()) throw new Error('setFakeWire: only with APP_ENV=test');
  seam = fake;
}

/**
 * The fake's answer to a request that has passed every check, or null when none is set. The request
 * holds its placeholders, no value. A fake that throws has "lost" its answer: whatever it did
 * before that has happened (so a failed `expect` inside a fake shows as `lost` too).
 */
export function fakeAnswer(
  platform: BuiltAdsPlatform,
  request: WireRequest,
  at: FakeAt = { asPage: null },
): Promise<SendAnswer> | null {
  const fake = current();
  return fake === null ? null : ask(fake, platform, request, Object.freeze({ asPage: at.asPage }));
}

async function ask(
  fake: FakeWire,
  platform: BuiltAdsPlatform,
  request: WireRequest,
  at: FakeAt,
): Promise<SendAnswer> {
  try {
    return await fake(platform, request, at);
  } catch {
    return { kind: 'lost', code: 'fake' };
  }
}

/** `platformAvailable` of `platforms.ts`; under a fake each of the five platforms is available. */
export function platformAvailable(
  platform: AdsPlatform,
): { ok: true } | { ok: false; reason: string } {
  return current() !== null && Object.hasOwn(ADS_PLATFORMS, platform)
    ? { ok: true }
    : reallyAvailable(platform);
}

/** What `managerOf` answers under a fake when no row is `ready`; null without a fake. */
export function fakeManager(
  platform: AdsPlatform,
): { externalId: string; billingId: string | null } | null {
  return current() !== null && Object.hasOwn(ADS_PLATFORMS, platform)
    ? { externalId: `fake-manager-${platform}`, billingId: null }
    : null;
}

/**
 * Our manager account at the platform and the account that pays: of the row while its credential is
 * `ready`; else, under a fake, a made-up one.
 */
export async function managerOf(
  platform: AdsPlatform,
): Promise<{ externalId: string; billingId: string | null } | null> {
  return (await readyManager(platform)) ?? fakeManager(platform);
}
