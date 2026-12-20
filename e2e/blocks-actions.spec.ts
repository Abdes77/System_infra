// The text, tabs and button blocks on the gallery page `Actions` (e2e/fixtures/gallery/actions.json):
// a button opens a page in a drawer with a parameter; a button sets a variable that shows a hidden
// block; switching tabs keeps the tab in the URL; a button creates a record that appears in a list
// at once. Each test creates its own item with a `unique()` title; the item the button makes has no
// status, so it is removed after the test: other specs show the shared gallery items by status
// (e2e/blocks-board.spec.ts counts one board column per status option).
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from './helpers';

const GALLERY = tenantHost('gallery');

async function setup(page: Page) {
  await signIn(page, 'admin@gallery.test', GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const pages = data.config.pages as { key: string; id: string }[];
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  return {
    pageId: pages.find((p) => p.key === 'x_actions')?.id as string,
    itemTypeId: item.id as string,
    title: (item.fields as { id: string; key: string }[]).find((f) => f.key === 'x_title')
      ?.id as string,
  };
}

const main = (page: Page) => page.getByRole('main');

/** The titles of the items a test made, removed after it as the admin. */
const made: string[] = [];

test.afterEach(async ({ page }) => {
  if (made.length === 0) return;
  const s = await setup(page);
  for (const title of made.splice(0)) {
    const found = await call(page, GALLERY, 'records.list', {
      typeId: s.itemTypeId,
      filter: { v: 1, root: { op: 'eq', left: { field: s.title }, right: { value: title } } },
    });
    expect(found.status).toBe(200);
    for (const row of (found.data?.rows ?? []) as { id: string; version: number }[]) {
      const removed = await call(page, GALLERY, 'records.remove', {
        typeId: s.itemTypeId,
        id: row.id,
        expectedVersion: row.version,
      });
      expect(removed.status).toBe(200);
    }
  }
});

test('a button opens a page in the drawer with a parameter', async ({ page }) => {
  const s = await setup(page);
  const list = await call(page, GALLERY, 'records.list', { typeId: s.itemTypeId, limit: 1 });
  const row = list.data.rows[0];
  await page.goto(`http://${GALLERY}/p/${s.pageId}?item=${row.id}`);
  await main(page).getByRole('button', { name: 'Open detail' }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]drawer\\.item=${row.id}(&|$)`));
  const drawer = page.locator('[data-slot="drawer-page"]');
  await expect(drawer).toContainText(row.values[s.title]);
});

test('a button sets a variable that shows a hidden block', async ({ page }) => {
  const s = await setup(page);
  await page.goto(`http://${GALLERY}/p/${s.pageId}`);
  await expect(main(page).getByText('Use the')).toBeVisible();
  await expect(main(page).getByText('The hidden block is now shown.')).toHaveCount(0);
  await main(page).getByRole('button', { name: 'Show more' }).click();
  await expect(main(page).getByText('The hidden block is now shown.')).toBeVisible();
});

test('switching tabs keeps the tab in the URL', async ({ page }) => {
  const s = await setup(page);
  await page.goto(`http://${GALLERY}/p/${s.pageId}`);
  await expect(main(page).getByText('Content of the first tab.')).toBeVisible();
  await main(page).getByRole('tab', { name: 'Second' }).click();
  await expect(main(page).getByText('Content of the second tab.')).toBeVisible();
  await expect(main(page).getByText('Content of the first tab.')).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]tab=two(&|$)/);
  await page.reload();
  await expect(main(page).getByText('Content of the second tab.')).toBeVisible();
  await expect(main(page).getByRole('tab', { name: 'Second' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('a button creates a record that appears in the list at once', async ({ page }) => {
  const s = await setup(page);
  const title = unique('made');
  made.push(title);
  await page.goto(`http://${GALLERY}/p/${s.pageId}?title=${title}`);
  const block = main(page).locator('[data-slot="list-block"]');
  await expect(block).toBeVisible();
  await expect(block.getByText(title)).toHaveCount(0);
  // The list shows the new row before the save has committed; `records.list` must wait for the
  // answer of `records.create` (QK4.6), set up before the click so the answer cannot be missed.
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/rpc/records/create',
  );
  await main(page).getByRole('button', { name: 'Create item' }).click();
  await expect(block.getByText(title)).toBeVisible();
  expect((await saved).ok()).toBe(true);
  const found = await call(page, GALLERY, 'records.list', {
    typeId: s.itemTypeId,
    filter: { v: 1, root: { op: 'eq', left: { field: s.title }, right: { value: title } } },
  });
  expect(found.data.rows).toHaveLength(1);
});
