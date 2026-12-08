import { test } from '@playwright/test';

test('the page opens', async ({ page }) => {
  await page.goto('/');
});
