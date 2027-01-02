// The one place that sets the readers and adds the list lines of the websites' seams. Every process
// that needs them calls `registerSites()` when it starts: `createApp` (apps/client and
// apps/workspace), `registerServerJobs` (the job runner: apps/worker and the cron route) and
// apps/site. A track adds its line here and nowhere else, so that no process has a seam another
// one lacks (packages/server/test/sites/register.test.ts compares them).
import { backKeys } from './consent/back.ts';
import { answerKeys } from './consent/given.ts';
import { readVisitor, visitorUnderLock } from './consent/visitors.ts';
import { eraseKeys, onSitePersonErased } from './erase.ts';
import { loaderKeys, registerSiteLoader } from './loaders.ts';
import { clearOutcomeVisitor, eraseOutcomePerson } from './outcomes.ts';
import { pickerSet } from './pick.ts';
import { plansLoader } from './plans.ts';
import { lookTwice, lookWithin } from './risk-look.ts';
import { passEveryLook, standInAllowed } from './stand-in.ts';
import { riskCheckSet, setRiskCheck } from './store.ts';
import {
  consentKeys,
  onConsentBack,
  setVisitorNow,
  setVisitorReader,
  visitorSeams,
} from './visitor.ts';
import { foldedKeys } from './visits/folded.ts';
import { clearStepVisitor } from './visits/steps.ts';

let registered = false;

/** Registers the seams of the websites in this process; a second call changes nothing. */
export function registerSites(): void {
  if (registered) return;
  // In the order of the keys.
  onConsentBack('outcomes', clearOutcomeVisitor);
  onConsentBack('steps', clearStepVisitor);
  onSitePersonErased('outcomes', eraseOutcomePerson);
  registerSiteLoader('plans.current', plansLoader);
  setVisitorReader(readVisitor);
  setVisitorNow(visitorUnderLock);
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
 * What is registered in this process, sorted: `answer:<key>` (`onConsent`), `back:<key>`
 * (`onTakenBack`), `consent:<key>`, `erase:<key>`, `folded:<key>` (`onVisitsFolded`), `loader:<key>`,
 * `look` (somebody looks at suspicious websites), `picker` and `visitor` (when both the reader and the
 * check under the lock are set).
 */
export function siteSeamKeys(): string[] {
  return [
    ...answerKeys().map((key) => `answer:${key}`),
    ...backKeys().map((key) => `back:${key}`),
    ...consentKeys().map((key) => `consent:${key}`),
    ...eraseKeys().map((key) => `erase:${key}`),
    ...foldedKeys().map((key) => `folded:${key}`),
    ...loaderKeys().map((key) => `loader:${key}`),
    ...(riskCheckSet() ? ['look'] : []),
    ...(pickerSet() ? ['picker'] : []),
    ...(visitorSeams().set ? ['visitor'] : []),
  ].sort();
}
