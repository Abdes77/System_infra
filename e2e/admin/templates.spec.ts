// The template library of the admin app (step S072): the owner edits the CRM template's draft with
// the builder (a field on companies), sees the companies list of the draft in the builder's
// preview, publishes version n + 1 and sees it in the versions list; acme still resolves version n
// and does not show the field. Support reads the library but has no edit or publish button.
import { expect, type Page, test } from '@playwright/test';
import { apiSignIn, call, tenantHost, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

const ACME = tenantHost('acme');

type Pin = { templateId: string; key: string; version: number };

/** The pins of acme's published configuration, read through the staff API. */
async function acmePins(page: Page): Promise<Pin[]> {
  const list = await call(page, ADMIN, 'tenants.list', { search: 'acme' });
  const acme = list.data.tenants.find((t: { subdomain: string }) => t.subdomain === 'acme');
  const detail = await call(page, ADMIN, 'tenants.get', { tenantId: acme.id });
  return detail.data.config.pins;
}

test('the owner edits the CRM draft, previews it, publishes version n + 1; acme stays on n', async ({
  page,
}) => {
  await signInStaff(page, 'owner');
  const before = (await acmePins(page)).find((p) => p.key === 'crm') as Pin;
  expect(before).toBeTruthy();

  // --- The library lists the CRM template; its page shows the versions.
  await page.goto(`http://${ADMIN}/templates`);
  const row = page.locator('[data-template="crm"]');
  await expect(row).toBeVisible();
  await row.getByRole('link').click();
  await expect(page.locator('[data-slot="template-key"]')).toHaveText('crm');
  const latest = Number(await page.locator('[data-slot="template-latest"]').innerText());
  expect(latest).toBeGreaterThanOrEqual(before.version);
  const versions = page.locator('[data-slot="template-versions"]');
  await expect(versions.locator(`tr[data-version="${latest}"]`)).toBeVisible();
  // The tenants that pin the version acme runs are counted, and the author is named.
  const pinned = versions.locator(`tr[data-version="${before.version}"]`);
  expect(Number(await pinned.getAttribute('data-pinned'))).toBeGreaterThanOrEqual(1);
  await expect(pinned.locator('td').nth(2)).not.toHaveText('');

  // --- The builder on the draft: a field with a unique name on the companies.
  await page.getByRole('link', { name: 'Edit draft' }).click();
  await expect(page.locator('[data-slot="builder"]')).toBeVisible();
  const suffix = unique('f')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const label = `Region ${suffix}`;
  const key = `region_${suffix}`;
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Data', exact: true })
    .click();
  await page.locator('[data-slot="type-list"] [data-type-key="company"]').click();
  await page.getByRole('button', { name: 'Add a field' }).click();
  const form = page.locator('[data-slot="field-form"]');
  await form.getByLabel('Text in en').fill(label);
  await form.getByLabel('Short key').fill(key);
  await form.getByRole('button', { name: 'Add field' }).click();
  await expect(page.locator(`[data-slot="field-row"][data-field-key="${key}"]`)).toBeVisible();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');
  await expect(page.locator('[data-slot="builder-error"]')).toHaveCount(0);

  // The versions tab says the template has none here; they are on the detail screen.
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Versions', exact: true })
    .click();
  await expect(page.locator('[data-slot="versions-none"]')).toBeVisible();

  // --- The preview draws the companies list of the draft: column headers, no rows.
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Pages', exact: true })
    .click();
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Companies' }).click();
  await page.getByRole('button', { name: 'Preview' }).click();
  const preview = page.locator('[data-slot="preview-page"]');
  await expect(preview.locator('th[data-column]').first()).toBeVisible();
  await expect(preview.locator('th[data-column]').filter({ hasText: 'Name' })).toHaveCount(1);
  await expect(preview.locator('tbody tr')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the editor' }).click();

  // --- Publish writes version n + 1.
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
  await page.goto(`http://${ADMIN}/templates`);
  await expect(page.locator('[data-template="crm"]')).toContainText(String(latest + 1));
  await page.locator('[data-template="crm"]').getByRole('link').click();
  await expect(page.locator('[data-slot="template-latest"]')).toHaveText(String(latest + 1));
  const fresh = page.locator('[data-slot="template-versions"]');
  await expect(fresh.locator(`tr[data-version="${latest + 1}"]`)).toHaveAttribute(
    'data-pinned',
    '0',
  );
  await expect(fresh.locator(`tr[data-version="${latest}"]`)).toBeVisible();
  // The author of the new version is the signed-in owner, named.
  await expect(fresh.locator(`tr[data-version="${latest + 1}"] td`).nth(2)).not.toHaveText(
    'System',
  );

  // --- acme resolves the version it had and does not show the field.
  const after = (await acmePins(page)).find((p) => p.key === 'crm') as Pin;
  expect(after.version).toBe(before.version);
  const admin = await apiSignIn('admin@acme.test', ACME);
  const resolved = await admin.call('config.resolved');
  expect(resolved.status).toBe(200);
  const fields = resolved.data.config.recordTypes.flatMap((t: { fields: { key: string }[] }) =>
    t.fields.map((f) => f.key),
  );
  expect(fields).not.toContain(key);
});

test('support reads the library and has no edit or publish button', async ({ page }) => {
  await signInStaff(page, 'support');
  await page.goto(`http://${ADMIN}/templates`);
  await expect(page.locator('[data-template="crm"]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create template' })).toHaveCount(0);
  await page.locator('[data-template="crm"]').getByRole('link').click();
  await expect(
    page.locator('[data-slot="template-versions"] tr[data-version]').first(),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Edit draft' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
});

test('the owner creates a template, publishes it from the detail screen as version 1', async ({
  page,
}) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/templates`);
  const key = `t_${unique('k')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()}`.slice(0, 30);
  await page.getByRole('button', { name: 'Create template' }).click();
  await page.getByLabel('Key').fill(key);
  await page.getByLabel('Name').fill(`Template ${key}`);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('heading', { name: `Template ${key}` })).toBeVisible();
  // No draft yet: nothing to publish.
  await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();

  // An edit opens the draft; the detail screen then publishes it.
  await page.getByRole('link', { name: 'Edit draft' }).click();
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Data', exact: true })
    .click();
  await page.getByRole('button', { name: 'New record type' }).click();
  const typeForm = page.locator('[data-slot="type-form"]');
  await typeForm.getByLabel('Text in en').first().fill('Thing');
  await typeForm.getByLabel('Text in en').last().fill('Things');
  await typeForm.getByLabel('Short key').fill('thing');
  await typeForm.getByRole('button', { name: 'Create record type' }).click();
  await expect(page.locator('[data-slot="type-work"]')).toHaveAttribute('data-type-key', 'thing');
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');

  await page.getByRole('link', { name: `Template ${key}` }).click();
  await expect(page.locator('[data-slot="template-draft"]')).toHaveText('Open');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="template-notice"]')).toContainText(
    'Version 1 is published',
  );
  await expect(page.locator('[data-slot="template-versions"] tr[data-version="1"]')).toBeVisible();
  await expect(page.locator('[data-slot="template-latest"]')).toHaveText('1');
});
