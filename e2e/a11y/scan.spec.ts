// The scan's own test (P00S04): it finds the search-box markup that axe rejects, and it finds
// nothing on the same page without it. The pages are made with `page.setContent`.
import { expect, test } from '@playwright/test';
import { findings, scan } from './scan';

const pageWith = (input: string): string => `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>Scan test</title></head>
  <body>
    <main>
      <h1>Scan test</h1>
      ${input}
    </main>
  </body>
</html>`;

test('a search input with aria-expanded gives an aria-allowed-attr finding', async ({ page }) => {
  await page.setContent(
    pageWith('<input type="search" aria-label="Search records" aria-expanded="false">'),
  );
  const found = await findings(page);
  expect(found.join('\n')).toContain('aria-allowed-attr');
});

test('the same page without aria-expanded gives no finding', async ({ page }) => {
  await page.setContent(pageWith('<input type="search" aria-label="Search records">'));
  expect(await findings(page)).toEqual([]);
  await scan(page, 'clean search input');
});
