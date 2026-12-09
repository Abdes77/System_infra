// Upgrades in the admin app (step S073, R17): the test makes two tenants, one that added a field to
// companies and edited the dashboard and one that changed nothing, publishes a newer version of the
// CRM template (a field on companies, a changed dashboard) and upgrades both through the screens in
// one go: the change list says what is added, changed and merged; afterwards the tenant that changed
// things has both fields and its own dashboard. Its upgrade is then rolled back from its
// configuration tab. The seeded tenants keep their pins: the test selects only its own two.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { apiSignIn, call, tenantHost, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

type Pin = { templateId: string; key: string; version: number };
type TemplateObject = { id: string; kind: string; key: string; body: Record<string, unknown> };
type Made = { id: string; name: string; subdomain: string; email: string; host: string };

/** Makes a tenant on the newest CRM version, through the staff API. */
async function makeTenant(page: Page, label: string): Promise<Made> {
  const subdomain = unique(label);
  const name = `Company ${subdomain}`;
  const email = `${unique('owner')}@example.test`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name,
    subdomain,
    ownerEmail: email,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return { id: made.data.id, name, subdomain, email, host: tenantHost(subdomain) };
}

const pinsOf = async (page: Page, tenantId: string): Promise<Pin[]> =>
  (await call(page, ADMIN, 'tenants.get', { tenantId })).data.config.pins;
const crmPin = async (page: Page, tenantId: string): Promise<number> =>
  ((await pinsOf(page, tenantId)).find((p) => p.key === 'crm') as Pin).version;

test('two tenants are upgraded at once with their change lists; one is rolled back', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInStaff(page, 'owner');
  const suffix = unique('s')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

  // --- Two tenants on the newest CRM version.
  const acme = await makeTenant(page, 'up');
  const plain = await makeTenant(page, 'plain');
  const before = await crmPin(page, acme.id);
  expect(await crmPin(page, plain.id)).toBe(before);
  const crm = (await call(page, ADMIN, 'templates.list')).data.templates.find(
    (t: { key: string }) => t.key === 'crm',
  );
  const templateId: string = crm.id;
  const typeOf = async (objects: TemplateObject[]) =>
    objects.find((o) => o.kind === 'record_type' && o.key === 'company') as TemplateObject;
  const dashboardOf = (objects: TemplateObject[]) =>
    objects.find((o) => o.kind === 'page' && o.key === 'dashboard') as TemplateObject;

  // --- The first tenant adds a field to companies and edits the dashboard, then publishes.
  const owner = await apiSignIn(acme.email, acme.host);
  const start = (await owner.call('builder.draftGet')).data;
  const layerObjects: TemplateObject[] = start.layers.flatMap(
    (l: { doc: { objects: TemplateObject[] } }) => l.doc.objects,
  );
  const company = await typeOf(layerObjects);
  const dashboard = dashboardOf(layerObjects);
  const ownKey = `x_own_${suffix}`;
  const applied = await owner.call('builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [
      {
        op: 'add',
        object: {
          id: randomUUID(),
          kind: 'field',
          key: ownKey,
          body: { typeId: company.id, name: { en: 'Own field' }, type: 'text', order: 900 },
        },
      },
      { op: 'update', id: dashboard.id, body: { ...dashboard.body, title: { en: 'Our board' } } },
    ],
  });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const published = await owner.call('builder.publish', {
    baseVersion: start.draft.baseVersion,
    expectedRev: applied.data.rev,
  });
  expect(published.status, JSON.stringify(published.data)).toBe(200);

  // --- The CRM template gets version n + 1: a field on companies and a changed dashboard.
  const draft = (await call(page, ADMIN, 'templates.draftGet', { templateId })).data;
  const templateObjects: TemplateObject[] = draft.doc.objects;
  const tplCompany = await typeOf(templateObjects);
  const tplDashboard = dashboardOf(templateObjects);
  const newKey = `segment_${suffix}`;
  const edited = await call(page, ADMIN, 'templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [
      {
        op: 'add',
        object: {
          id: randomUUID(),
          kind: 'field',
          key: newKey,
          body: { typeId: tplCompany.id, name: { en: 'Segment' }, type: 'text', order: 910 },
        },
      },
      {
        op: 'update',
        id: tplDashboard.id,
        body: { ...tplDashboard.body, title: { en: `Dashboard ${suffix}` } },
      },
    ],
  });
  expect(edited.status, JSON.stringify(edited.data)).toBe(200);
  const next = await call(page, ADMIN, 'templates.publish', { templateId });
  expect(next.status, JSON.stringify(next.data)).toBe(200);
  const target: number = next.data.version;
  expect(target).toBeGreaterThan(before);

  // --- The upgrade screen: template, target (the newest), the two tenants.
  await page.goto(`http://${ADMIN}/upgrades`);
  await page.getByLabel('Template', { exact: true }).selectOption(templateId);
  await expect(page.getByLabel('Upgrade to')).toHaveValue(String(target));
  await expect(page.locator(`[data-tenant="${acme.subdomain}"]`)).toBeVisible();
  await expect(page.locator(`[data-tenant="${plain.subdomain}"]`)).toBeVisible();
  await page.getByRole('checkbox', { name: `Select ${acme.name}` }).click();
  await page.getByRole('checkbox', { name: `Select ${plain.name}` }).click();
  await page.getByRole('button', { name: 'Show changes' }).click();

  // The tenant that changed things: the new field is added; its dashboard (stored as a patch on
  // the template's page) is merged with the template's change, unit by unit (T04S16).
  const first = page.locator(`[data-slot="upgrade-plan"][data-tenant-name="${acme.name}"]`);
  await expect(first).toBeVisible();
  const group = (plan: ReturnType<Page['locator']>, name: string) =>
    plan.locator(`[data-slot="change-group"][data-group="${name}"]`);
  await expect(group(first, 'added').locator(`[data-key="${newKey}"]`)).toHaveCount(1);
  await expect(group(first, 'merged').locator('[data-key="dashboard"]')).toHaveCount(1);
  await expect(group(first, 'merged').locator('h4')).toHaveText(
    "Merged, the tenant's changes are kept (1)",
  );
  await expect(group(first, 'kept').locator('[data-slot="change-item"]')).toHaveCount(0);
  await expect(group(first, 'changed').locator('[data-slot="change-item"]')).toHaveCount(0);
  // The other one takes both changes of the template.
  const second = page.locator(`[data-slot="upgrade-plan"][data-tenant-name="${plain.name}"]`);
  await expect(group(second, 'added').locator(`[data-key="${newKey}"]`)).toHaveCount(1);
  await expect(group(second, 'changed').locator('[data-key="dashboard"]')).toHaveCount(1);
  await expect(group(second, 'kept').locator('[data-slot="change-item"]')).toHaveCount(0);
  await expect(group(second, 'merged').locator('[data-slot="change-item"]')).toHaveCount(0);
  // Nothing was written by looking.
  expect(await crmPin(page, acme.id)).toBe(before);

  // --- Apply to both: progress and a result for each.
  await page.getByRole('button', { name: 'Upgrade 2 tenants' }).click();
  await expect(page.locator('[data-slot="upgrade-progress"]')).toHaveText('Finished: 2 of 2 done');
  await expect(page.locator('[data-slot="upgrade-result"][data-status="ok"]')).toHaveCount(2);
  expect(await crmPin(page, acme.id)).toBe(target);
  expect(await crmPin(page, plain.id)).toBe(target);

  // The tenant has both fields and its own dashboard.
  const resolved = (await owner.call('config.resolved')).data.config;
  const fields = resolved.recordTypes.flatMap((t: { fields: { key: string }[] }) =>
    t.fields.map((f) => f.key),
  );
  expect(fields).toEqual(expect.arrayContaining([ownKey, newKey]));
  expect(JSON.stringify(resolved)).toContain('Our board');
  expect(JSON.stringify(resolved)).not.toContain(`Dashboard ${suffix}`);

  // --- Rollback of the first tenant from its configuration tab.
  await page.goto(`http://${ADMIN}/tenants/${acme.id}`);
  await page.getByRole('tab', { name: 'Configuration' }).click();
  await page.getByRole('button', { name: 'Roll back the last upgrade' }).click();
  await page.getByRole('button', { name: 'Roll back', exact: true }).click();
  await expect(page.locator('[data-slot="rollback-notice"]')).toContainText('Rolled back');
  expect(await crmPin(page, acme.id)).toBe(before);
  expect(await crmPin(page, plain.id)).toBe(target);
  const back = (await owner.call('config.resolved')).data.config;
  const backFields = back.recordTypes.flatMap((t: { fields: { key: string }[] }) =>
    t.fields.map((f) => f.key),
  );
  expect(backFields).toContain(ownKey);
  expect(backFields).not.toContain(newKey);
  // Nothing more to undo.
  await page.getByRole('button', { name: 'Roll back the last upgrade' }).click();
  await page.getByRole('button', { name: 'Roll back', exact: true }).click();
  await expect(page.locator('[data-slot="rollback-notice"]')).toContainText('nothing to roll back');
});

test('support has no upgrade screen to use', async ({ page }) => {
  await signInStaff(page, 'support');
  await page.goto(`http://${ADMIN}/upgrades`);
  await expect(page.getByRole('alert')).toContainText('may not run upgrades');
  const refused = await call(page, ADMIN, 'upgrades.plan', {
    tenantIds: ['00000000-0000-4000-8000-000000000000'],
    target: { templateId: '00000000-0000-4000-8000-000000000000', version: 2 },
  });
  expect(refused.status).toBe(403);
});
