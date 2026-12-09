// Custom domains page (T01AS13) on acme, with `domains.custom` switched on by an override as the
// seeds do for other features. An admin requests a domain and sees the record and the day the
// request expires; a domain marked failing shows the warning with its start and disconnect time.
import { expect, test } from '@playwright/test';
import { enableCustomDomains, markDomainFailing, resetCustomDomains } from '../db';
import { call, signIn, tenantHost, unique } from '../helpers';

const ACME = tenantHost('acme');

test.beforeAll(async () => {
  await enableCustomDomains('acme');
});

// The override goes again, so the specs after this one see acme as seeded.
test.afterAll(async () => {
  await resetCustomDomains('acme');
});

test('a requested domain shows its record and when the request expires', async ({ page }) => {
  const name = `${unique('shop')}.example.test`;
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/settings/domain`);
  await page.getByLabel('Domain', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Add domain' }).click();
  const row = page.locator(`[data-domain="${name}"]`);
  await expect(row).toBeVisible();
  await expect(page.locator(`[data-record-for="${name}"] [data-slot="dns-record"]`)).toBeVisible();
  await expect(row.locator('[data-slot="domain-expires"]')).toContainText('expires on');
  await call(page, ACME, 'domains.remove', { hostname: name });
});

test('a failing domain shows the warning', async ({ page }) => {
  const name = `${unique('fail')}.example.test`;
  await signIn(page, 'admin@acme.test', ACME);
  await call(page, ACME, 'domains.request', { hostname: name });
  await markDomainFailing(name, 5);
  await page.goto(`http://${ACME}/settings/domain`);
  const warning = page.locator(`[data-failing-for="${name}"]`);
  await expect(warning).toContainText('The DNS check fails');
  await expect(warning).toContainText('is disconnected on');
  await call(page, ACME, 'domains.remove', { hostname: name });
});
