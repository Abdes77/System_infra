// Export and deletion of a tenant in the admin app (S075, browser test added in S076): the owner
// downloads the archive, closes the tenant and deletes it after typing its subdomain; support has
// neither button. The client host serves none of the staff API.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, type Page, test } from '@playwright/test';
import { apiSignIn, call, tenantHost, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

/** A new tenant made through the staff API by the signed-in owner. */
async function newTenant(page: Page): Promise<{ id: string; subdomain: string; name: string }> {
  const subdomain = unique('gone');
  const name = `Company ${subdomain}`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return { id: made.data.id as string, subdomain, name };
}

test('the owner exports a tenant, closes it, opens it again, and closes and deletes it', async ({
  page,
}) => {
  await signInStaff(page, 'owner');
  const tenant = await newTenant(page);
  await page.goto(`http://${ADMIN}/tenants/${tenant.id}`);
  await expect(page.getByRole('heading', { name: tenant.name })).toBeVisible();

  // An active tenant can be exported but not deleted.
  await expect(page.getByText('Close the tenant before it can be deleted.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`tenant-${tenant.subdomain}.tar.gz`);
  const archive = gunzipSync(readFileSync(await download.path())).toString('utf8');
  expect(archive).toContain('manifest.json');
  expect(archive).toContain(tenant.id);

  const close = async () => {
    await page.getByRole('button', { name: 'Close tenant' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close tenant' }).click();
  };

  // Closed, it can be opened again with a reason; then it can be closed again.
  await close();
  await page.getByRole('button', { name: 'Open tenant again' }).click();
  const again = page.getByRole('dialog');
  await expect(again.getByRole('button', { name: 'Open tenant again' })).toBeDisabled();
  await again.getByLabel('Reason').fill('They want to go on');
  await again.getByRole('button', { name: 'Open tenant again' }).click();
  await expect(page.locator('[data-slot="overview-said"]')).toContainText('open again');
  const opened = await call(page, ADMIN, 'tenants.get', { tenantId: tenant.id });
  expect(opened.data).toMatchObject({ status: 'active', closedAt: null });

  // Closing it offers the deletion.
  await close();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Delete tenant' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(`Type the subdomain ${tenant.subdomain} to confirm`).fill('wrong');
  await expect(confirm).toBeDisabled();
  await dialog
    .getByLabel(`Type the subdomain ${tenant.subdomain} to confirm`)
    .fill(tenant.subdomain);
  await confirm.click();

  // The list opens without it, and the API no longer knows it.
  await expect(page).toHaveURL(`http://${ADMIN}/tenants`);
  await expect(page.locator(`[data-tenant="${tenant.subdomain}"]`)).toHaveCount(0);
  expect((await call(page, ADMIN, 'tenants.get', { tenantId: tenant.id })).status).toBe(404);
  const listed = await call(page, ADMIN, 'tenants.list', { search: tenant.subdomain });
  expect(listed.data.total).toBe(0);
});

test('support has no export or delete button, and the API refuses both', async ({ page }) => {
  await signInStaff(page, 'support');
  const listed = await call(page, ADMIN, 'tenants.list', { search: 'acme' });
  const acme = (listed.data.tenants as { id: string; subdomain: string }[]).find(
    (t) => t.subdomain === 'acme',
  );
  expect(acme).toBeDefined();
  await page.goto(`http://${ADMIN}/tenants/${acme?.id}`);
  await expect(page.getByRole('tab', { name: 'Members' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  expect((await call(page, ADMIN, 'tenants.export', { tenantId: acme?.id })).status).toBe(403);
  const refused = await call(page, ADMIN, 'tenants.delete', {
    tenantId: acme?.id,
    confirmSubdomain: 'acme',
  });
  expect(refused.status).toBe(403);
});

test('the client host serves none of the staff API', async () => {
  const user = await apiSignIn('admin@acme.test', tenantHost('acme'));
  expect((await user.call('me.get')).status).toBe(200);
  for (const procedure of ['staff.me', 'tenants.list', 'tenants.export', 'overrides.get']) {
    expect((await user.call(procedure, {})).status, procedure).toBe(404);
  }
});
