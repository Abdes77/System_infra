// The Plans page of the admin app (owner, 19 December 2026): the owner opens a plan from the
// navigation and gives it a feature with a switch (`plans.setFeature`), then takes it away again;
// the change is kept (a reload shows it). Support, who reads plans but may not write them, sees
// the switches disabled. The test makes a plan of its own, so no seeded workspace changes.
import { expect, test } from '@playwright/test';
import { scanBoth } from '../a11y/scan';
import { call } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

const planKey = `e2e-plan-${Date.now().toString(36)}`;

test('the owner gives a feature to a plan and takes it away', async ({ page }) => {
  await signInStaff(page, 'owner');
  const made = await call(page, ADMIN, 'plans.save', {
    key: planKey,
    name: 'E2E plan',
    description: {},
    public: false,
    sort: 900,
    seatMin: 1,
    seatMax: null,
    billingPolicy: null,
    status: 'active',
  });
  expect(made.status).toBe(200);

  await page.goto(`http://${ADMIN}/tenants`);
  await page.locator('[data-slot="sidebar"]').first().getByRole('link', { name: 'Plans' }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/plans`);
  await expect(page.getByRole('heading', { name: 'Plans', level: 1 })).toBeVisible();
  await scanBoth(page, 'plans');
  await page.locator(`[data-plan="${planKey}"]`).getByRole('link', { name: 'E2E plan' }).click();
  await expect(page).toHaveURL(`http://${ADMIN}/plans/${planKey}`);
  await expect(page.getByRole('heading', { name: 'E2E plan', level: 1 })).toBeVisible();
  // The staff API and the owner's entitlement are never offered to a plan.
  await expect(page.locator('[data-feature="admin.core"]')).toHaveCount(0);
  await expect(page.locator('[data-feature="staff"]')).toHaveCount(0);

  const row = page.locator('[data-feature="design.packs"]');
  const toggle = row.getByRole('switch', { name: 'design.packs' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toBeEnabled();
  await scanBoth(page, 'plan');

  await page.reload();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  const stored = await call(page, ADMIN, 'plans.get', { key: planKey });
  expect(stored.data.features).toContain('design.packs');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toBeEnabled();
  const after = await call(page, ADMIN, 'plans.get', { key: planKey });
  expect(after.data.features).not.toContain('design.packs');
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
