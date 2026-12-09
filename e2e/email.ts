// Helpers of the Email browser tests (e2e/email-settings.spec.ts, e2e/a11y/email-settings.spec.ts).
// The fake email provider counts as verified the domains of `EMAIL_FAKE_VERIFIED`; `.env.e2e`
// names `VERIFIED_DOMAIN` there. The feature `email.domains` is off on every seeded plan, so a
// test switches it on for itself with `withPlan` of e2e/plan.ts.
import type { Page } from '@playwright/test';
import { call } from './helpers';
import { withPlan } from './plan';

/** The domain the fake counts as verified in the browser stack (`EMAIL_FAKE_VERIFIED` of `.env.e2e`). */
export const VERIFIED_DOMAIN = 'verified.e2e-mail.test';

/** The features `me.get` lists for the signed-in user of `page` on `host`. */
async function featuresOf(page: Page, host: string): Promise<string[]> {
  const me = (await call(page, host, 'me.get')).data as { features?: string[] } | undefined;
  return me?.features ?? [];
}

/** Runs `run` while the workspace of `host` has its own features and `email.domains`. */
export async function withEmailFeature(
  page: Page,
  host: string,
  run: () => Promise<void>,
): Promise<void> {
  const features = await featuresOf(page, host);
  await withPlan(page, host, [...new Set([...features, 'email.domains'])], run);
}

/**
 * Removes the senders of `domain` and the domain itself through the API (the feature must be on),
 * so a run on a database an earlier run left rows in starts clean. Nothing to remove is fine.
 */
export async function removeEmailDomain(page: Page, host: string, domain: string): Promise<void> {
  const senders = (await call(page, host, 'emailSenders.list')).data as
    | { items: { id: string; address: string }[] }
    | undefined;
  for (const s of senders?.items ?? []) {
    if (s.address.endsWith(`@${domain}`))
      await call(page, host, 'emailSenders.remove', { id: s.id });
  }
  await call(page, host, 'emailDomains.remove', { domain });
}
