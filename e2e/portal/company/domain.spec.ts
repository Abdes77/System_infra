// The portal at an address of the company (QU23.30), against the stand-in of the hosting, which knows no
// DNS record: the record to create and the day the request ends, a check that finds nothing, a name that
// fails, and a name removed. The portal itself stays off. In `globex`.
import { expect, test } from '@playwright/test';
import {
  type ApiSession,
  apiSignIn,
  openSettings,
  signIn,
  tenantHost,
  unique,
} from '../../helpers';
import { failingPortalDomain, noIds, noRawKeys, portalHost } from '../helpers';

const WORKSPACE = tenantHost('globex');

let office: ApiSession;

test.beforeAll(async () => {
  office = await apiSignIn('admin@globex.test', WORKSPACE);
});
test.afterAll(async () => {
  const { data } = await office.call('portalDomains.list');
  for (const { hostname } of data.domains) await office.call('portalDomains.remove', { hostname });
});

test('an address of the company: its record, its end, a failing check, removed', async ({
  page,
}) => {
  const name = `${unique('portal')}.example.test`;
  await signIn(page, 'admin@globex.test', WORKSPACE);
  await openSettings(page, WORKSPACE, 'Portal address');
  await expect(page.getByRole('heading', { level: 1, name: 'Portal address' })).toBeVisible();
  await expect(page.locator('[data-slot="standard-address"]')).toContainText(
    `http://${portalHost('globex')}/`,
  );
  await expect(page.getByText('No address of your own yet.')).toBeVisible();

  // --- Asked for: what to create, and until when.
  await page.getByLabel('Address', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Add address' }).click();
  await expect(page.getByText(`${name} was added.`)).toBeVisible();
  const row = page.locator(`[data-domain="${name}"]`);
  await expect(row).toContainText('Waiting for the DNS record');
  await expect(row.locator('[data-slot="domain-expires"]')).toContainText(
    'This request expires on',
  );
  const record = page.locator(`[data-record-for="${name}"] [data-slot="dns-record"]`);
  await expect(record.locator('[data-slot="record-type"]')).toHaveText('CNAME');
  await expect(record.locator('[data-slot="record-name"]')).toHaveText(name);
  await expect(record.locator('[data-slot="record-value"]')).not.toBeEmpty();
  await row.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText('The DNS record is not visible yet.')).toBeVisible();
  await noIds(page);
  await noRawKeys(page);

  // --- In use, and its record gone: since when, and when it is taken off.
  failingPortalDomain(name, 5);
  await page.reload();
  await expect(row).toContainText('Active');
  const warning = page.locator(`[data-failing-for="${name}"]`);
  await expect(warning).toContainText('The DNS check fails');
  await expect(warning).toContainText('this address is disconnected on');
  await noRawKeys(page);

  // --- Removed, after the question.
  await row.getByRole('button', { name: 'Remove' }).click();
  const question = page.getByRole('dialog');
  await expect(question).toContainText(`Remove ${name}?`);
  await expect(question).toContainText('The standard address of the portal stays.');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Remove' }).click();
  await question.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText(`${name} was removed.`)).toBeVisible();
  await expect(row).toHaveCount(0);
  // Its button went with it, and maybe before the question had closed: what is said has the focus.
  await expect(question).toHaveCount(0);
  await expect(page.locator('[data-slot="domain-said"]')).toBeFocused();
  await expect(page.locator('[data-slot="standard-address"]')).toBeVisible();
});
