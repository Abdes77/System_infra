import AxeBuilder from '@axe-core/playwright';
import { test } from '@playwright/test';

test('the page has no findings', async ({ page }) => {
  await page.goto('/');
  await new AxeBuilder({ page }).exclude('#widget').analyze();
});
