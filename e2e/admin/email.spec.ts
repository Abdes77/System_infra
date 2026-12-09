// The staff Email page (design part 9, T09C): the sending domains of every tenant, the tenants
// whose external mail is paused, and "Resume" with a reason, which only the owner role has. The
// fixtures write the platform rows with `psql` (tools/db/lib.mjs), as e2e/plan.ts does.
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

const db = { db: 'erp_e2e' };
const GLOBEX = `(select tenant_id from platform.tenant_domains where hostname = 'globex.ws.localhost')`;

const tenantName = (): string => psql(`select name from platform.tenants where id = ${GLOBEX}`, db);

function addDomain(domain: string): void {
  psql(
    `insert into platform.email_domains (domain, tenant_id, status, provider, dmarc)
     values (${literal(domain)}, ${GLOBEX}, 'verified', 'fake', 'none')`,
    db,
  );
}
const removeDomain = (domain: string): void =>
  void psql(`delete from platform.email_domains where domain = ${literal(domain)}`, db);

function pauseGlobex(): void {
  psql(
    `insert into platform.email_tenant_state (tenant_id, paused_at, paused_reason)
     values (${GLOBEX}, now(), 'bounce_rate')
     on conflict (tenant_id) do update set paused_at = now(), paused_reason = 'bounce_rate'`,
    db,
  );
}
const unpauseGlobex = (): void =>
  void psql(`delete from platform.email_tenant_state where tenant_id = ${GLOBEX}`, db);

const pausedRow = (page: Page) =>
  page.locator('[data-slot="email-paused-list"]').getByRole('row', { name: /Bounce rate/ });

test('the owner sees a tenant domain and resumes a paused tenant with a reason', async ({
  page,
}) => {
  const domain = `${unique('staff')}.e2e-mail.test`;
  const name = tenantName();
  addDomain(domain);
  pauseGlobex();
  try {
    await signInStaff(page, 'owner');
    await page.goto(`http://${ADMIN}/email`);
    await expect(page.getByRole('heading', { name: 'Email', level: 1 })).toBeVisible();

    const row = page.locator(`[data-domain="${domain}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText(name);
    await expect(row).toContainText('Verified');

    await expect(pausedRow(page)).toContainText(name);
    await page.getByRole('button', { name: `Resume external email of ${name}` }).click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: 'Resume email' });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('Reason').fill('Checked the bounces: the list was cleaned');
    await confirm.click();

    await expect(page.getByText('No tenant is paused.')).toBeVisible();
    await expect(pausedRow(page)).toHaveCount(0);
    // The domain list is untouched.
    await expect(row).toBeVisible();
  } finally {
    removeDomain(domain);
    unpauseGlobex();
  }
});

test('the support role reads the lists and has no Resume', async ({ page }) => {
  const domain = `${unique('staff')}.e2e-mail.test`;
  const name = tenantName();
  addDomain(domain);
  pauseGlobex();
  try {
    await signInStaff(page, 'support');
    await page.goto(`http://${ADMIN}/email`);
    await expect(page.locator(`[data-domain="${domain}"]`)).toContainText(name);
    await expect(pausedRow(page)).toContainText(name);
    await expect(page.getByRole('button', { name: /^Resume/ })).toHaveCount(0);
  } finally {
    removeDomain(domain);
    unpauseGlobex();
  }
});
