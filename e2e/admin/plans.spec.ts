// The Plans page of the admin app (owner, 19 December 2026): the owner opens a plan from the
// navigation and changes one of its features with a switch (`plans.setFeature`), then sets it back;
// the change is kept (a reload shows it). Support, who reads plans but may not write them, sees
// the switches disabled. The test changes the seeded plan `standard` and puts the feature back in
// `finally`: a plan of its own would stay in the list of plans, where the tenants page offers it
// (first by key) to every tenant the later tests create.
import { expect, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { call } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

const PLAN = 'standard';
const FEATURE = 'design.packs';

test('the owner changes a feature of a plan and sets it back', async ({ page }) => {
  await signInStaff(page, 'owner');
  const before = await call(page, ADMIN, 'plans.get', { key: PLAN });
  expect(before.status).toBe(200);
  const name = before.data.name as string;
  const had = (before.data.features as string[]).includes(FEATURE);

  try {
    await page.goto(`http://${ADMIN}/tenants`);
    await page
      .locator('[data-slot="sidebar"]')
      .first()
      .getByRole('link', { name: 'Plans' })
      .click();
    await expect(page).toHaveURL(`http://${ADMIN}/plans`);
    await expect(page.getByRole('heading', { name: 'Plans', level: 1 })).toBeVisible();
    await expect(page.locator(`[data-plan="${PLAN}"]`)).toBeVisible();
    await scanBoth(page, 'plans');
    await page.locator(`[data-plan="${PLAN}"]`).getByRole('link', { name }).click();
    await expect(page).toHaveURL(`http://${ADMIN}/plans/${PLAN}`);
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    // The staff API and the owner's entitlement are never offered to a plan.
    await expect(page.locator('[data-feature="admin.core"]')).toHaveCount(0);
    await expect(page.locator('[data-feature="staff"]')).toHaveCount(0);

    const row = page.locator(`[data-feature="${FEATURE}"]`);
    const toggle = row.getByRole('switch', { name: FEATURE });
    await expect(toggle).toHaveAttribute('aria-checked', String(had));
    await toggle.click();
    // Workspaces are on the plan, so the page asks first.
    await page.getByRole('dialog').getByRole('button', { name: 'Change the plan' }).click();
    await expect(toggle).toHaveAttribute('aria-checked', String(!had));
    await expect(toggle).toBeEnabled();
    await scanBoth(page, 'plan');

    await page.reload();
    await expect(toggle).toHaveAttribute('aria-checked', String(!had));
    const stored = await call(page, ADMIN, 'plans.get', { key: PLAN });
    expect((stored.data.features as string[]).includes(FEATURE)).toBe(!had);

    await toggle.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Change the plan' }).click();
    await expect(toggle).toHaveAttribute('aria-checked', String(had));
    await expect(toggle).toBeEnabled();
    const after = await call(page, ADMIN, 'plans.get', { key: PLAN });
    expect((after.data.features as string[]).includes(FEATURE)).toBe(had);
  } finally {
    await call(page, ADMIN, 'plans.setFeature', { key: PLAN, feature: FEATURE, on: had });
  }
});

test('support reads a plan but cannot change it', async ({ page }) => {
  await signInStaff(page, 'support');
  const plans = await call(page, ADMIN, 'plans.list');
  const first = (plans.data.plans as { key: string; name: string }[])[0];
  expect(first).toBeDefined();
  await page.goto(`http://${ADMIN}/plans/${first?.key}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('changing them needs the permission to write plans')).toBeVisible();
  const switches = page.locator('[data-slot="plan-features"]').getByRole('switch');
  expect(await switches.count()).toBeGreaterThan(0);
  for (const s of await switches.all()) await expect(s).toBeDisabled();
});
