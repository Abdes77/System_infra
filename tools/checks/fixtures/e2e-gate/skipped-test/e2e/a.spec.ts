import { test } from '@playwright/test';

test.skip('the page opens', async ({ page }) => {
  await page.goto('/');
});
