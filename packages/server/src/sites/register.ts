// The one place that sets the readers and adds the list lines of the websites' seams. Every process
// that needs them calls `registerSites()` when it starts: `createApp` (apps/client and
// apps/workspace), `registerServerJobs` (the job runner: apps/worker and the cron route) and
// apps/site. A track adds its line here and nowhere else, so that no process has a seam another
// one lacks (packages/server/test/sites/register.test.ts compares them).
import { BOOKING_LOADER, bookingOpenLoader } from './booking/open.ts';
import { eraseEntryPerson } from './entries/erase.ts';
import { clearEntryVisitor } from './entries/store.ts';
import { eraseKeys, onSitePersonErased } from './erase.ts';
import { loaderKeys, registerSiteLoader } from './loaders.ts';
import { clearOutcomeVisitor, eraseOutcomePerson } from './outcomes.ts';
import { pickerSet } from './pick.ts';
import { lookTwice, lookWithin } from './risk-look.ts';
import { passEveryLook, standInAllowed } from './stand-in.ts';
import { riskCheckSet, setRiskCheck } from './store.ts';
import { consentKeys, onConsentBack, visitorSeams } from './visitor.ts';

let registered = false;

/** Registers the seams of the websites in this process; a second call changes nothing. */
export function registerSites(): void {
  if (registered) return;
  // In the order of the keys.
  onConsentBack('entries', clearEntryVisitor);
  onConsentBack('outcomes', clearOutcomeVisitor);
  onSitePersonErased('entries', eraseEntryPerson);
  onSitePersonErased('outcomes', eraseOutcomePerson);
  registerSiteLoader(BOOKING_LOADER, bookingOpenLoader);
  const standIn = process.env.SITES_RISK_CHECK === 'stand-in';
  if (standIn && !standInAllowed()) {
    // The process goes on, and the real look decides what goes online.
    console.error(
      'sites: SITES_RISK_CHECK=stand-in is ignored: APP_ENV is not development or test, or this is a hosted deployment',
    );
  }
  if (standIn && standInAllowed()) passEveryLook();
  else setRiskCheck(lookTwice(lookWithin));
  registered = true;
}

/**
 * What is registered in this process, sorted: `consent:<key>`, `erase:<key>`, `loader:<key>`, `look`
 * (somebody looks at suspicious websites), `picker` and `visitor` (when both the reader and the check
 * under the lock are set).
 */
export function siteSeamKeys(): string[] {
  return [
    ...consentKeys().map((key) => `consent:${key}`),
    ...eraseKeys().map((key) => `erase:${key}`),
    ...loaderKeys().map((key) => `loader:${key}`),
    ...(riskCheckSet() ? ['look'] : []),
    ...(pickerSet() ? ['picker'] : []),
    ...(visitorSeams().set ? ['visitor'] : []),
  ].sort();
}
