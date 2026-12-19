// Scratch only: pictures of the staff console for a look at the result. Never merged.
import { writeFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, signInStaff } from './admin/helpers';

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(800);
  writeFileSync(`/tmp/shots/${name}.jpg`, await page.screenshot({ type: 'jpeg', quality: 55 }));
};

test('pictures of the staff console', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`http://${ADMIN}/login`);
  await expect(page.getByLabel('Email')).toBeVisible();
  await shot(page, 'a1-admin-login');
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await expect(page.locator('[data-tenant="acme"]')).toBeVisible();
  await shot(page, 'a2-admin-tenants');
  await page.locator('[data-tenant="acme"]').getByRole('link').first().click();
  await expect(page.getByRole('tab', { name: 'Members' })).toBeVisible();
  await shot(page, 'a3-admin-tenant');
  await page.goto(`http://${ADMIN}/operations`);
  await page.waitForTimeout(2000);
  await shot(page, 'a4-admin-operations');
});
