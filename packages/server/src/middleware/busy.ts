// Which errors mean "the workspace is busy for a moment, try again" (docs/DECISIONS.md KR3-23): the
// cap on database work refused the transaction (`TenantBusyError`), or a save ran out of time while
// it waited for the tenant's locks, held by the swap of a restore (`isWriteHeldUp`). Neither wrote
// anything. Every door answers both the same way: 429 with the seconds to wait. The portal function
// bundles this file, so it imports nothing of `auth/`, `billing/` or `procedures/`.
import { isWriteHeldUp, TenantBusyError } from '@erp/db';

/**
 * The wait named to a client whose save was held up by the tenant's locks (the swap of a tenant
 * restore takes a second or two, the flip of the records' move less).
 */
export const HELD_UP_RETRY_SECONDS = 5;

/** The seconds to wait when `error` is such a refusal, else null. */
export function busySeconds(error: unknown): number | null {
  if (error instanceof TenantBusyError) return error.retryAfterSeconds;
  return isWriteHeldUp(error) ? HELD_UP_RETRY_SECONDS : null;
}
