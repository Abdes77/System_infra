// The network a portal sign-in start comes from, as the start counts it (C-3): the address the
// sign-in limits count by (`countedAddress`), an IPv6 one by its /64 (`addressKey`), shortened to
// four hexadecimal digits of a hash that also holds the tenant's id. About 65,000 IPv4 addresses
// share each tag, so a tag is no address and needs no secret (the portal's hosting project holds
// none), and the tags of two tenants say nothing about each other. Two networks share a tag by
// chance once in 65,536: then they share their count.
import { createHash } from 'node:crypto';
import { localRun } from '../domain.ts';
import { addressKey } from '../middleware/route-limiter.ts';
import { countedAddress } from '../network.ts';

/** The tag of the starts without a usable client address: one count for all of them. */
export const NO_NETWORK = 'none';

/** When this process last said that a start named no client address. */
let saidAt: number | null = null;
const SAY_EVERY_MS = 60_000;

/** Says in the log, at most once a minute and without anything of the request, what is wrong. */
function sayNoAddress(): void {
  const now = Date.now();
  if (saidAt !== null && now >= saidAt && now - saidAt < SAY_EVERY_MS) return;
  saidAt = now;
  console.error(
    '[portal] client_address_missing: sign-in starts without a client address share one count; ' +
      'check TRUSTED_PROXY_HOPS and CLIENT_IP_HEADER',
  );
}

/**
 * The tag of the request's network for the tenant; `NO_NETWORK` when the request names no address
 * that can be used; null in a local run or a software test without one, where nothing is counted by
 * network. Asked for every start before anything is read, so it tells nothing about an address.
 */
export function countedNetwork(request: Pick<Request, 'headers'>, tenantId: string): string | null {
  const address = countedAddress(request);
  if (address === null) {
    if (localRun()) return null;
    sayNoAddress();
    return NO_NETWORK;
  }
  return createHash('sha256')
    .update(`portal-start|${tenantId}|${addressKey(address)}`)
    .digest('hex')
    .slice(0, 4);
}
