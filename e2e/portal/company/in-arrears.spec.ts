// The company's side of the portal under attack, with the real server (TUI23S19): a company that has
// not paid, whose customer and whose admin are told that nothing was saved and lose nothing they typed.
// In `basic`, which no other test of this suite opens, so the API reads "not paid" at once and nobody
// waits for the 30 s it keeps a company's state, neither before nor after. By its name it runs between
// `has-none` and `links-settings`: that one waits until the API has forgotten that the portal of `globex` is
// off, and these seconds count for it. The settings by their addresses
// without the right are in `links-settings.spec.ts`, two admins at one customer in
// `apps/client/test/portal-people.test.tsx`.
import { expect, type Page, test } from '@playwright/test';
import { psql } from '../../../tools/db/lib.mjs';
import { signIn, tenantHost } from '../../helpers';
import { type Company, newCustomer, noRawKeys, portalHost, portalSignIn } from '../helpers';

const READ_ONLY = 'Nothing was saved: this workspace is read-only until the payment is made.';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const alert = (page: Page, text: string) =>
  page.getByRole('main').getByRole('alert').filter({ hasText: text });

const BASIC = `(select distinct tenant_id from platform.tenant_domains where hostname like 'basic.%')`;

test.afterAll(() => {
  for (const statement of [
    `update platform.tenant_billing set past_due_since = null where tenant_id = ${BASIC}`,
    `update tenant.portal_settings set enabled = false where tenant_id = ${BASIC}`,
    `update platform.tenant_overrides set features = features - 'portal' - 'portal.domains'
      where tenant_id = ${BASIC}`,
  ])
    psql(statement, { db: 'erp_e2e' });
});

test('a company that has not paid: customer and admin are told, and what they typed stays', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  // Everything can be read and nothing written: overdue for 20 days.
  for (const statement of [
    `insert into platform.tenant_overrides (tenant_id, features)
     values (${BASIC}, '{"portal": true, "portal.domains": true}')
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || excluded.features`,
    `insert into tenant.portal_settings (tenant_id, enabled) values (${BASIC}, true)
     on conflict (tenant_id) do update set enabled = true`,
    `insert into platform.tenant_billing (tenant_id, past_due_since)
     values (${BASIC}, now() - interval '20 days')
     on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
  ])
    psql(statement, { db: 'erp_e2e' });
  const { email } = newCustomer('basic' as Company, { record: null, roleIds: [] });

  const customer = async () => {
    const portal = `http://${portalHost('basic')}`;
    await page.goto(`${portal}/signin`);
    await portalSignIn(page, email);
    await page.goto(`${portal}/profile`);
    await page.getByLabel('Name').fill('Gina the second');
    await button(page, 'Save').click();
    await expect(
      page.getByText('Nothing can be changed at the moment. Your change was not saved.'),
    ).toBeVisible();
    await expect(page.getByLabel('Name')).toHaveValue('Gina the second');
    await noRawKeys(page);
  };
  const office = async () => {
    const host = tenantHost('basic');
    const admin = await (await browser.newContext()).newPage();
    await signIn(admin, 'admin@basic.test', host);
    await admin.goto(`http://${host}/settings/portal`);
    await admin.getByLabel('Title', { exact: true }).fill('Typed too');
    await button(admin, 'Save').click();
    await expect(alert(admin, READ_ONLY)).toBeVisible();
    await expect(admin.getByLabel('Title', { exact: true })).toHaveValue('Typed too');
    await admin.goto(`http://${host}/settings/portal/domain`);
    await admin.getByLabel('Address', { exact: true }).fill('portal.basic-shop.test');
    await button(admin, 'Add address').click();
    await expect(alert(admin, READ_ONLY)).toBeVisible();
    await expect(admin.getByLabel('Address', { exact: true })).toHaveValue(
      'portal.basic-shop.test',
    );
    await noRawKeys(admin);
    await admin.context().close();
  };
  await Promise.all([customer(), office()]);
});
