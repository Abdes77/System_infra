import { test } from '@playwright/test';

test.describe.only('the page', () => {
  test('opens', async ({ page }) => {
    await page.goto('/');
  });
});
