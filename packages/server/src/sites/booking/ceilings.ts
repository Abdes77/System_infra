// How many answers with free times a website gives in a day (track TWS2). Each such answer writes an
// offer, and with it an audit row that is kept for years, so there are numbers a day behind those of the
// door, whose `perSite` only marks (../door/index.ts, point 8). What one sender may have comes before the
// site's number and each is counted only while the one before held: neither an address nor an IPv6
// network can use up the day of everybody else.
import { clientIp } from '../../middleware/client-ip.ts';
import { countDoor, type DoorDeps } from '../door/index.ts';
import { doorKeys, mac } from '../door/keys.ts';
import { senderOf } from '../door/sender.ts';
import type { SiteRef } from '../host.ts';

const DAY_SECONDS = 86_400;
/** Of an UTC day at one site: an address, an IPv6 /56, an IPv6 /48, and all together. */
export const TIMES_A_DAY = { address: 60, line: 120, block: 300, site: 2_000 } as const;

/**
 * Counts one answer with times for who asks; false above a number, and then nothing may be written. An
 * address enters a key as the door's own counters have it: an HMAC with the key of the UTC day. Throws
 * `DoorUnavailable` when it cannot be counted.
 */
export async function mayOfferTimes(
  request: Request,
  { tenantId, siteId }: SiteRef,
  deps: DoorDeps = {},
): Promise<boolean> {
  const at = (deps.now ?? Date.now)();
  const keys = doorKeys(deps.env);
  // Closed since it let this sending through: what cannot be counted is not offered.
  if (keys === null) return false;
  const dayKey = keys.address(at);
  const day = new Date(at).toISOString().slice(0, 10);
  const hashed = (who: string): string =>
    mac(dayKey, ['booking-day', tenantId, siteId, who]).toString('hex').slice(0, 32);
  const { address, networks } = senderOf(clientIp(request));
  const ceilings: [string, number][] = [[`address:${hashed(address)}`, TIMES_A_DAY.address]];
  if (networks) {
    ceilings.push([`line:${hashed(networks.line)}`, TIMES_A_DAY.line]);
    ceilings.push([`block:${hashed(networks.block)}`, TIMES_A_DAY.block]);
  }
  ceilings.push([`site:${tenantId}:${siteId}:${day}`, TIMES_A_DAY.site]);
  for (const [key, max] of ceilings) {
    const rule = { window: DAY_SECONDS, max };
    if (!(await countDoor(`booking-day:${key}`, rule, deps)).allowed) return false;
  }
  return true;
}
