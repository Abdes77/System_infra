// What other tracks give before a payment can start or an address can open. This file is the one
// place they fill; nothing else in tenant payments changes for it.
//
//   `countStranger`        filled: it is TWS18's `countDoor` (../sites/door/index.ts).
//   `isActiveSiteAddress`  not filled: TWS1 puts its lookup in the place of `noAddress`.
//
// So a stranger at a pay address is counted over all processes, and when the table cannot be asked
// nobody is let through (`DoorUnavailable`). As long as no address of a site is known, a hosted
// deployment starts no payment. Never fall back to `countRequest` (../auth/rate-limit.ts): its
// rows lie in the table every sign-in needs, and strangers would fill it.
import { countDoor, type DoorDecision, type WindowRule } from '../sites/door/index.ts';

/** Counts one request of a stranger under `key`, over all processes. A failure counts as no answer. */
export type CountStranger = (
  key: string,
  rule: WindowRule,
) => Promise<Pick<DoorDecision, 'allowed' | 'retryAfter'>>;

/**
 * Whether a hostname (lower case, without a port) is an active address of one of the tenant's own
 * sites. In a local environment it is asked about loopback names too.
 */
export type IsActiveSiteAddress = (tenantId: string, hostname: string) => Promise<boolean>;

const noAddress: IsActiveSiteAddress = async () => false;

interface PaymentSeams {
  countStranger: CountStranger;
  isActiveSiteAddress: IsActiveSiteAddress;
}
const shipped: PaymentSeams = { countStranger: countDoor, isActiveSiteAddress: noAddress };
let current = shipped;

export const countStranger: CountStranger = (key, rule) => current.countStranger(key, rule);
export const isActiveSiteAddress: IsActiveSiteAddress = (tenantId, hostname) =>
  current.isActiveSiteAddress(tenantId, hostname);

/**
 * Test seam: the given functions in the place of the shipped ones, which stay for those left out;
 * null puts all of them back. Refused unless APP_ENV is `test`.
 */
export function setPaymentSeamsForTests(seams: Partial<PaymentSeams> | null): void {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'test') {
    throw new Error('setPaymentSeamsForTests: only with APP_ENV=test');
  }
  current = { ...shipped, ...seams };
}
