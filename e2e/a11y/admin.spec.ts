// Accessibility scans of the admin app (step S080, R27): sign-in, tenants list, tenant detail, staff roles,
// staff users, template versions, the upgrade change list and the operations page, in the default
// language and in the test language.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { ADMIN, signInStaff } from '../admin/helpers';
import { seedFailedJob } from '../db';
import { call, unique } from '../helpers';
import { scanBoth } from './scan';

test.use({ viewport: { width: 1600, height: 1000 } });

test('admin sign-in', async ({ page }) => {
  await page.goto(`http://${ADMIN}/login`);
  await expect(page.getByLabel('Email')).toBeVisible();
  await scanBoth(page, 'admin sign-in');
});

test('tenants list and tenant detail', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await expect(page.locator('[data-tenant="acme"]')).toBeVisible();
  await scanBoth(page, 'tenants list');

  await page.locator('[data-tenant="acme"]').getByRole('link').first().click();
  await expect(page.getByRole('tab', { name: 'Members' })).toBeVisible();
  await scanBoth(page, 'tenant detail');
  await page.getByRole('tab', { name: 'Members' }).click();
  await expect(page.locator('[data-member]').first()).toBeVisible();
  await scanBoth(page, 'tenant detail, members');
});

test('a closed tenant and the dialog that opens it again', async ({ page }) => {
  await signInStaff(page, 'owner');
  const subdomain = unique('a11yc');
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const tenantId = made.data.id as string;
  expect((await call(page, ADMIN, 'tenants.close', { tenantId })).status).toBe(200);
  await page.goto(`http://${ADMIN}/tenants/${tenantId}`);
  await expect(page.locator('[data-slot="tenant-reopen"]')).toBeVisible();
  await scanBoth(page, 'closed tenant');
  await page.locator('[data-slot="tenant-reopen"]').getByRole('button').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await scanBoth(page, 'dialog that opens a closed tenant');
});

test('template versions and the upgrade change list', async ({ page }) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');

  await page.goto(`http://${ADMIN}/templates`);
  await page.locator('[data-template="crm"]').getByRole('link').click();
  await expect(
    page.locator('[data-slot="template-versions"] tr[data-version]').first(),
  ).toBeVisible();
  await scanBoth(page, 'template versions');

  // A tenant on the newest CRM version and a newer version of the template, so that the change
  // list has something to show.
  const subdomain = unique('a11y');
  const name = `Company ${subdomain}`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const crm = (await call(page, ADMIN, 'templates.list')).data.templates.find(
    (t: { key: string }) => t.key === 'crm',
  );
  const templateId: string = crm.id;
  const draft = (await call(page, ADMIN, 'templates.draftGet', { templateId })).data;
  const objects = draft.doc.objects as {
    id: string;
    kind: string;
    key: string;
    body: Record<string, unknown>;
  }[];
  const company = objects.find((o) => o.kind === 'record_type' && o.key === 'company');
  const dashboard = objects.find((o) => o.kind === 'page' && o.key === 'dashboard');
  const key = `a11y_${subdomain.replace(/[^a-z0-9]/g, '')}`;
  const edited = await call(page, ADMIN, 'templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [
      {
        op: 'add',
        object: {
          id: randomUUID(),
          kind: 'field',
          key,
          body: { typeId: company?.id, name: { en: 'Scan field' }, type: 'text', order: 920 },
        },
      },
      {
        op: 'update',
        id: dashboard?.id,
        body: { ...dashboard?.body, title: { en: `Dashboard ${key}` } },
      },
    ],
  });
  expect(edited.status, JSON.stringify(edited.data)).toBe(200);
  const next = await call(page, ADMIN, 'templates.publish', { templateId });
  expect(next.status, JSON.stringify(next.data)).toBe(200);

  await page.goto(`http://${ADMIN}/upgrades`);
  await page.getByLabel('Template', { exact: true }).selectOption(templateId);
  await expect(page.locator(`[data-tenant="${subdomain}"]`)).toBeVisible();
  await scanBoth(page, 'upgrade screen');
  await page.getByRole('checkbox', { name: `Select ${name}` }).click();
  await page.getByRole('button', { name: 'Show changes' }).click();
  await expect(
    page.locator(`[data-slot="upgrade-plan"][data-tenant-name="${name}"]`),
  ).toBeVisible();
  await scanBoth(page, 'upgrade change list');
});

test('staff roles with the role form open', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/staff/roles`);
  await expect(page.locator('[data-role="owner"]')).toBeVisible();
  await expect(page.locator('[data-role="support"]')).toBeVisible();
  await page.getByRole('button', { name: 'Create role' }).click();
  await expect(page.locator('[data-slot="role-form"]')).toBeVisible();
  await expect(page.locator('[data-slot="tenants-read-hint"]')).toBeVisible();
  await scanBoth(page, 'staff roles, role form');
});

test('staff users with the add form open', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/staff/users`);
  await expect(page.locator('[data-user="owner@staff.test"]')).toBeVisible();
  await expect(page.locator('[data-user="support@staff.test"]')).toBeVisible();
  await scanBoth(page, 'staff users');
  await page.getByRole('button', { name: 'Add user' }).click();
  await expect(page.locator('[data-slot="user-form"]')).toBeVisible();
  await scanBoth(page, 'staff users, add form');
});

test('operations', async ({ page }) => {
  const failure = await seedFailedJob();
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/operations`);
  await expect(page.getByRole('heading', { name: 'Background jobs' })).toBeVisible();
  await expect(page.locator('[data-worker-kind="worker"]').first()).toBeVisible();
  await expect(page.locator(`[data-failure="${failure}"]`)).toBeVisible();
  await scanBoth(page, 'operations');
});
