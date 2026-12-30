// What other tracks give before a payment can start or an address can open. This file is the one
// place they fill; nothing else in tenant payments changes for it.
//
//   `countStranger`        filled: it is TWS18's `countDoor` (../sites/door/index.ts).
//   `isActiveSiteAddress`  filled: it asks the gate of the websites (../sites/serve.ts, track TWS1).
//
// So a stranger at a pay address is counted over all processes, and when the table cannot be asked
// nobody is let through (`DoorUnavailable`). A payer is sent back only to a website of the tenant
// that visitors see now; when the gate cannot be asked, no payment starts. Never fall back to
// `countRequest` (../auth/rate-limit.ts): its rows lie in the table every sign-in needs, and
// strangers would fill it.
import type { TenantReadTx } from '@erp/db';
import { countDoor, type DoorDecision, type WindowRule } from '../sites/door/index.ts';
import { processSiteGate, siteMode } from '../sites/serve.ts';

/** Counts one request of a stranger under `key`, over all processes. A failure counts as no answer. */
export type CountStranger = (
  key: string,
  rule: WindowRule,
) => Promise<Pick<DoorDecision, 'allowed' | 'retryAfter'>>;

/**
 * Whether a hostname (lower case, without a port) is an active address of one of the tenant's own
 * sites. In a local environment it is asked about loopback names too. A failed reading throws.
 * Whoever asks inside an open transaction of the tenant gives it as `within`, so that the question
 * takes no second connection (`SiteGate.live`).
 */
export type IsActiveSiteAddress = (
  tenantId: string,
  hostname: string,
  within?: TenantReadTx,
) => Promise<boolean>;

/**
 * A site of this tenant that visitors see now, and that takes more than looks. Not
 * `isActiveSiteAddress` of ../sites/host.ts: that one says yes for a site that is off. It asks the
 * gate of the process, which on a website's own request has just answered for this name.
 */
const siteOnline: IsActiveSiteAddress = async (tenantId, hostname, within) => {
  const got = await processSiteGate().live(hostname, within);
  return got.answer === 'open' && got.site.tenantId === tenantId && siteMode(got.site) !== 'pages';
};

interface PaymentSeams {
  countStranger: CountStranger;
  isActiveSiteAddress: IsActiveSiteAddress;
}
const shipped: PaymentSeams = { countStranger: countDoor, isActiveSiteAddress: siteOnline };
let current = shipped;

export const countStranger: CountStranger = (key, rule) => current.countStranger(key, rule);
export const isActiveSiteAddress: IsActiveSiteAddress = (tenantId, hostname, within) =>
  current.isActiveSiteAddress(tenantId, hostname, within);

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
