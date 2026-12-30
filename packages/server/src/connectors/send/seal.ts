// The seal of a vendor (autobuild/SPEC.md Q58.101): a credential of our app is out, or the vendor
// ordered it. It is about the app, so it holds every sender of that vendor, whoever sends: while it
// is on, nothing leaves, no read and no `safety` call either. It is asked at the start of a send
// (`mayLeave`), right before every single request (`exchange`) and right before the request of every
// renewal that a send starts (`token.ts`).
import { LATER_MS, type NotSent, notSent } from './outcome.ts';
import type { Vendor } from './pacing.ts';

let stopped: ((vendor: Vendor) => Promise<boolean>) | null = null;

/**
 * Registers the check of the seal; there is one for all senders. Unregistered: nothing is stopped.
 *
 * "Stopped" means: send nothing at all to this vendor. A stop that still lets pauses out is another
 * one, and its caller's own.
 */
export function registerPlatformStop(check: ((vendor: Vendor) => Promise<boolean>) | null): void {
  stopped = check;
}

/**
 * The seal as it is now. A check that answers anything but `false` stops, and one that throws ends
 * the call: nothing has been sent.
 */
export const sealOf = async (vendor: Vendor): Promise<NotSent | null> =>
  stopped !== null && (await stopped(vendor)) !== false
    ? notSent('platform_stopped', LATER_MS)
    : null;

/**
 * The start of a send: what the caller itself has against it (features, what is configured), then
 * the seal. Null when nothing is.
 */
export const mayLeave = async <R extends NotSent>(
  vendor: Vendor,
  closed: () => Promise<R | null>,
): Promise<R | NotSent | null> => (await closed()) ?? sealOf(vendor);
