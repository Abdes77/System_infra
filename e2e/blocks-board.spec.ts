// The board block on the gallery page `Board` (e2e/fixtures/gallery/board.json): items as cards
// in a column per status; dragging a card to another column changes its status, also after a
// reload; the keyboard moves a card too; a user without the right to update cannot drag; a click
// on a card opens it in the drawer. Each test creates its own items with `unique()` titles.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from './helpers';

const GALLERY = tenantHost('gallery');

type Field = { id: string; key: string };
type Setup = { pageId: string; typeId: string; field: (key: string) => string };

async function setup(page: Page, email: string): Promise<Setup> {
  await signIn(page, email, GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const board = data.config.pages.find((p: { key: string }) => p.key === 'x_board');
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string) => (item.fields as Field[]).find((f) => f.key === key)?.id as string;
  return { pageId: board.id, typeId: item.id, field };
}

/** An item created through the API as the admin; returns its id. */
async function createItem(page: Page, s: Setup, title: string, status: string): Promise<string> {
  const made = await call(page, GALLERY, 'records.create', {
    typeId: s.typeId,
    values: {
      [s.field('x_title')]: title,
      [s.field('x_status')]: status,
      [s.field('x_price')]: { amount: 1250, currency: 'EUR' },
    },
  });
  expect(made.status).toBe(200);
  return made.data.id as string;
}

const board = (page: Page) => page.getByRole('main').locator('[data-slot="board-block"]');
const column = (page: Page, option: string) =>
  board(page).locator(`[data-slot="board-column"][data-column-id="${option}"]`);
const card = (scope: Locator, id: string) => scope.locator(`[data-card-id="${id}"]`);

async function statusOf(page: Page, id: string, s: Setup): Promise<unknown> {
  const r = await call(page, GALLERY, 'records.get', { typeId: s.typeId, id });
  return r.data.values[s.field('x_status')];
}

/** Drags a card to a column with the mouse, in steps so that the drag starts and follows. */
async function dragTo(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('dragTo: nothing to drag');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + 40, { steps: 12 });
  await page.mouse.up();
}

/**
 * Presses a key of a keyboard drag and waits until the board has taken it: dnd-kit listens for
 * the arrow keys only from the task after the lift, and the browser may deliver input first.
 */
async function dragKey(page: Page, key: string, announced: string | RegExp) {
  await page.keyboard.press(key);
  await expect(page.getByRole('status')).toContainText(announced);
}

test('board: a dragged card is in the new column, also after a reload', async ({ page }) => {
  const s = await setup(page, 'admin@gallery.test');
  const id = await createItem(page, s, unique('drag'), 'draft');

  await page.goto(`http://${GALLERY}/p/${s.pageId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Board');
  // One column per status option. Items other specs made without a status (the "Create item"
  // button of e2e/blocks-actions.spec.ts) add the column "No value" (`data-column-id=""`) when
  // they are on the board's first page, so the status columns are counted without it.
  await expect(
    board(page).locator('[data-slot="board-column"]:not([data-column-id=""])'),
  ).toHaveCount(3);
  for (const option of ['draft', 'open', 'closed'])
    await expect(column(page, option)).toHaveCount(1);
  await expect(card(column(page, 'draft'), id)).toBeVisible();
  await expect(column(page, 'draft').locator('[data-slot="board-column-total"]')).toBeVisible();
  // The totals arrive after the cards and can move the cards: drag once none shows `…`.
  await expect(
    board(page).locator('[data-slot="board-column-total"]').filter({ hasText: '…' }),
  ).toHaveCount(0);

  await dragTo(page, card(column(page, 'draft'), id), column(page, 'open'));
  await expect(card(column(page, 'open'), id)).toBeVisible();
  await expect(card(column(page, 'draft'), id)).toHaveCount(0);
  await expect.poll(() => statusOf(page, id, s)).toBe('open');

  await page.reload();
  await expect(card(column(page, 'open'), id)).toBeVisible();
  await expect(card(column(page, 'draft'), id)).toHaveCount(0);
});

test('board: the keyboard lifts a card, moves it to the next column and drops it', async ({
  page,
}) => {
  const s = await setup(page, 'admin@gallery.test');
  const id = await createItem(page, s, unique('keys'), 'draft');
  await page.goto(`http://${GALLERY}/p/${s.pageId}`);
  // The column totals arrive after the cards and change the layout; a drag started before that
  // can end over the wrong column.
  await expect(card(column(page, 'draft'), id)).toBeVisible();
  const totals = board(page).locator('[data-slot="board-column-total"]');
  await expect(totals.first()).toBeVisible();
  await expect(totals.filter({ hasText: '…' })).toHaveCount(0);

  await card(column(page, 'draft'), id).focus();
  await dragKey(page, 'Space', 'is over Draft.');
  await dragKey(page, 'ArrowRight', 'is over Open.');
  await dragKey(page, 'ArrowRight', 'is over Closed.');
  await dragKey(page, 'ArrowLeft', 'is over Open.');
  // The announcement can come before the dragged card has reached the column: drop only once
  // the card in the drag overlay stands over the middle of the Open column.
  await expect
    .poll(async () => {
      const over = await page.locator('[data-slot="board-card-overlay"]').boundingBox();
      const target = await column(page, 'open').boundingBox();
      if (!over || !target) return false;
      const middle = over.x + over.width / 2;
      return middle > target.x && middle < target.x + target.width;
    })
    .toBe(true);
  await page.keyboard.press('Space');
  await expect(card(column(page, 'open'), id)).toBeVisible();
  await expect.poll(() => statusOf(page, id, s)).toBe('open');

  // Escape puts the card back where it was.
  await card(column(page, 'open'), id).focus();
  await dragKey(page, 'Space', 'is over Open.');
  await dragKey(page, 'ArrowRight', 'is over Closed.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toContainText('was cancelled');
  await expect(card(column(page, 'open'), id)).toBeVisible();
  expect(await statusOf(page, id, s)).toBe('open');
});

test('board: a user without the right to update cannot drag', async ({ page }) => {
  const admin = await setup(page, 'admin@gallery.test');
  const id = await createItem(page, admin, unique('locked'), 'draft');

  const s = await setup(page, 'member@gallery.test');
  await page.goto(`http://${GALLERY}/p/${s.pageId}`);
  const source = card(column(page, 'draft'), id);
  await expect(source).toBeVisible();
  await expect(source).not.toHaveAttribute('data-draggable', '');
  await expect(source).not.toHaveAttribute('aria-roledescription', 'draggable');

  await dragTo(page, source, column(page, 'open'));
  await source.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await expect(card(column(page, 'draft'), id)).toBeVisible();
  await expect(card(column(page, 'open'), id)).toHaveCount(0);
  expect(await statusOf(page, id, s)).toBe('draft');
});

test('board: a click on a card opens that item in the drawer', async ({ page }) => {
  const s = await setup(page, 'admin@gallery.test');
  const id = await createItem(page, s, unique('open'), 'closed');
  await page.goto(`http://${GALLERY}/p/${s.pageId}`);
  await card(column(page, 'closed'), id).click();
  await expect(page).toHaveURL(new RegExp(`[?&]drawer\\.item=${id}(&|$)`));
});

test('board: a keyboard drag on a board wider than the screen drops where it was announced', async ({
  page,
}) => {
  // Narrower than the sidebar and three columns: the board scrolls sideways inside itself (the page
  // does not), and an arrow key scrolls it instead of moving the card. That scroll is over when the
  // column is announced, so the drop that follows lands on the column last announced.
  await page.setViewportSize({ width: 1000, height: 720 });
  const s = await setup(page, 'admin@gallery.test');
  /** How far the board is scrolled; the page beside it stays where it is. */
  const scrollX = async () => {
    expect(await page.evaluate(() => window.scrollX), 'the page scrolled sideways').toBe(0);
    return board(page).evaluate((block) =>
      [block, ...block.querySelectorAll('*')].reduce((sum, el) => sum + el.scrollLeft, 0),
    );
  };
  const settledKey = async (key: string, announced: string) => {
    await dragKey(page, key, announced);
    const at = await scrollX();
    await page.waitForTimeout(400);
    expect(await scrollX(), `the board still scrolled after ${key}`).toBe(at);
  };
  let scrolled = false;
  for (let round = 0; round < 3; round += 1) {
    const id = await createItem(page, s, unique('wide'), 'draft');
    await page.goto(`http://${GALLERY}/p/${s.pageId}`);
    await card(column(page, 'draft'), id).focus();
    await dragKey(page, 'Space', 'is over Draft.');
    await settledKey('ArrowRight', 'is over Open.');
    await settledKey('ArrowRight', 'is over Closed.');
    scrolled ||= (await scrollX()) > 0;
    await settledKey('ArrowLeft', 'is over Open.');
    await page.keyboard.press('Space');
    await expect(page.getByRole('status')).toContainText('was dropped on Open.');
    await expect(card(column(page, 'open'), id)).toBeVisible();
    await expect.poll(() => statusOf(page, id, s)).toBe('open');
  }
  // The case this test is for: the arrow keys did scroll the board.
  expect(scrolled).toBe(true);
});
