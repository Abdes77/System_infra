// The one place that sets the readers and adds the list lines of the websites' seams. Every process
// that needs them calls `registerSites()` when it starts: `createApp` (apps/client),
// `registerServerJobs` (the job runner: apps/worker and the cron route) and, once it exists,
// apps/site. A track adds its line here and nowhere else, so that no process has a seam another
// one lacks (packages/server/test/sites/register.test.ts compares them).
import { eraseKeys, onSitePersonErased } from './erase.ts';
import { loaderKeys } from './loaders.ts';
import { clearOutcomeVisitor, eraseOutcomePerson } from './outcomes.ts';
import { pickerSet } from './pick.ts';
import { consentKeys, onConsentBack, visitorSeams } from './visitor.ts';

let registered = false;

/** Registers the seams of the websites in this process; a second call changes nothing. */
export function registerSites(): void {
  if (registered) return;
  // In the order of the keys.
  onConsentBack('outcomes', clearOutcomeVisitor);
  onSitePersonErased('outcomes', eraseOutcomePerson);
  registered = true;
}

/**
 * What is registered in this process, sorted: `consent:<key>`, `erase:<key>`, `loader:<key>`,
 * `picker` and `visitor` (when both the reader and the check under the lock are set).
 */
export function siteSeamKeys(): string[] {
  return [
    ...consentKeys().map((key) => `consent:${key}`),
    ...eraseKeys().map((key) => `erase:${key}`),
    ...loaderKeys().map((key) => `loader:${key}`),
    ...(pickerSet() ? ['picker'] : []),
    ...(visitorSeams().set ? ['visitor'] : []),
  ].sort();
}
