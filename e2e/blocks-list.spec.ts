// The list block on the gallery page `List` (e2e/fixtures/gallery/list.json): items sorted,
// filtered and totalled on the server, "load more" with the cursor, and a row click bound to
// `openDrawer` that opens the same page in the drawer for the clicked item. Expected values are
// read from the API, so items other tests add do not change the outcome.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost } from './helpers';

const GALLERY = tenantHost('gallery');
const PAGE_SIZE = 10;

type Field = { id: string; key: string };
type Setup = { pageId: string; typeId: string; field: (key: string) => string };

async function setup(page: Page): Promise<Setup> {
  await signIn(page, 'member@gallery.test', GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const list = data.config.pages.find((p: { key: string }) => p.key === 'x_list');
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string) => (item.fields as Field[]).find((f) => f.key === key)?.id as string;
  return { pageId: list.id, typeId: item.id, field };
}

const main = (page: Page) => page.getByRole('main').locator('[data-slot="list-block"]');
const rows = (block: Locator) => block.locator('tbody tr');
const cells = (block: Locator, fieldId: string) =>
  block.locator(`tbody td[data-column="${fieldId}"]`);
const total = (block: Locator, fieldId: string) =>
  block.locator(`tfoot td[data-column="${fieldId}"]`);
const number = (n: number) => new Intl.NumberFormat('en').format(n);
const quantities = async (block: Locator, fieldId: string) =>
  (await cells(block, fieldId).allTextContents()).map((s) => Number(s.replaceAll(',', '')));

test('list: sort, filter, load more, totals and a row click that opens a drawer', async ({
  page,
}) => {
  const { pageId, typeId, field } = await setup(page);
  const title = field('x_title');
  const quantity = field('x_quantity');
  const totals = async (filter?: unknown) =>
    (
      await call(page, GALLERY, 'records.totals', {
        typeId,
        ...(filter ? { filter } : {}),
        measures: [{ fn: 'count' }, { fn: 'sum', field: quantity }],
      })
    ).data.groups[0].values as [number, number];

  await page.goto(`http://${GALLERY}/p/${pageId}`);
  const block = main(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('List');

  // The first page, in the default order (quantity ascending), and the totals of every item.
  await expect(rows(block)).toHaveCount(PAGE_SIZE);
  const [count, sum] = await totals();
  await expect(total(block, title)).toHaveText(number(count));
  await expect(total(block, quantity)).toHaveText(number(sum));
  const ascending = await quantities(block, quantity);
  expect(ascending).toEqual([...ascending].sort((a, b) => a - b));

  // Load more: the next page is added below; nothing is shown twice.
  await block.getByRole('button', { name: 'Load more' }).click();
  await expect(rows(block)).toHaveCount(2 * PAGE_SIZE);
  const ids = await rows(block).evaluateAll((trs) => trs.map((tr) => tr.dataset.rowId));
  expect(new Set(ids).size).toBe(2 * PAGE_SIZE);

  // Sort: a click on the Quantity header sorts descending on the server.
  await block.locator(`th[data-column="${quantity}"] button`).click();
  await expect(block.locator(`th[data-column="${quantity}"]`)).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  const top = await call(page, GALLERY, 'records.list', {
    typeId,
    sort: [{ field: quantity, dir: 'desc' }],
    limit: 1,
  });
  await expect(cells(block, title).first()).toHaveText(top.data.rows[0].values[title]);
  const descending = await quantities(block, quantity);
  expect(descending).toEqual([...descending].sort((a, b) => b - a));

  // Filter: Quantity greater than 25; the rows and the totals follow.
  await block.getByRole('button', { name: 'Filter' }).click();
  await block.getByRole('button', { name: 'Add condition' }).click();
  await block.locator('select.rule-fields').selectOption(quantity);
  await block.locator('select.rule-operators').selectOption('gt');
  await block.locator('input.rule-value').fill('25');
  const filter = { v: 1, root: { op: 'gt', left: { field: quantity }, right: { value: 25 } } };
  const [fCount, fSum] = await totals(filter);
  expect(fCount).toBeGreaterThan(0);
  await expect(total(block, quantity)).toHaveText(number(fSum));
  await expect(total(block, title)).toHaveText(number(fCount));
  await expect(rows(block)).toHaveCount(Math.min(fCount, PAGE_SIZE));
  for (const q of await quantities(block, quantity)) expect(q).toBeGreaterThan(25);

  // A row click opens this page in the drawer, for the clicked item only.
  const first = rows(block).first();
  const rowId = await first.getAttribute('data-row-id');
  const rowTitle = await cells(block, title).first().textContent();
  await first.click();
  await expect(page).toHaveURL(new RegExp(`[?&]drawer=${pageId}(&|$)`));
  await expect(page).toHaveURL(new RegExp(`[?&]drawer\\.item=${rowId}(&|$)`));
  const drawer = page.locator('[data-slot="drawer-page"] [data-slot="list-block"]');
  await expect(rows(drawer)).toHaveCount(1);
  await expect(cells(drawer, title)).toHaveText(rowTitle ?? '');
  await expect(total(drawer, title)).toHaveText('1');
});
