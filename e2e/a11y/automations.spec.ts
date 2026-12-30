// The accessibility scan of the staff pages of the automations (TSI1S10c): the list, and one
// version with the drawer that writes a version open. The version is the one that was in use
// before, so that its differences and both buttons are on the page. Nothing is changed.
import { expect, test } from '@playwright/test';
import { ADMIN, signInStaff } from '../admin/helpers';
import { registerKnowledgeExtract } from '../db';
import { scanEverywhere } from '../plan-pages';

test.use({ viewport: { width: 1600, height: 1000 } });

test('automations: the list and one version', async ({ page }) => {
  await registerKnowledgeExtract();
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/automations`);
  await expect(page.locator('[data-automation="knowledge.extract"]')).toBeVisible();
  await expect(page.locator('[data-event="registered"]').first()).toBeVisible();
  await scanEverywhere(page, 'automations');

  await page.goto(`http://${ADMIN}/automations/knowledge.extract/2`);
  await expect(page.locator('[data-change="wording"]')).toBeVisible();
  await expect(page.locator('[data-slot="version-list"] tr[data-version="1"]')).toBeVisible();
  await page.getByRole('button', { name: 'Write a version' }).click();
  await expect(page.getByRole('dialog').getByRole('textbox').first()).toBeVisible();
  await scanEverywhere(page, 'automations, one version');
});
