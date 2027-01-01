// Where the shared parts of `@erp/ui` that are placed with a translation stand, measured against
// the window: a dialog (the members page), the window of a page (`ModalHost`) and the knob of a
// switch. Left to right the dialog's place across is pinned; right to left (the test language
// `ar-XB`, the only right-to-left one the app offers) it is in the middle too, wholly inside the
// window, and its buttons can be reached. A logical inset (`start-`) turns with the direction, a
// translation does not: without its `rtl:` counterpart the dialog stands half a width too far to
// the left.
// Nothing here is saved: the dialogs are only opened.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { ADMIN, signInStaff } from './admin/helpers';
import { call, signIn, tenantHost } from './helpers';

const GLOBEX = tenantHost('globex');
const GALLERY = tenantHost('gallery');
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };

type Box = { x: number; y: number; width: number; height: number };

async function useDirection(page: Page, dir: 'ltr' | 'rtl'): Promise<void> {
  const lang = dir === 'rtl' ? 'ar-XB' : 'en';
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', dir);
}

/** The box of an element once its opening animation and its transitions are over. */
async function boxOf(part: Locator): Promise<Box> {
  await expect(part).toBeVisible();
  return part.evaluate(async (el) => {
    await new Promise(requestAnimationFrame);
    await Promise.allSettled(el.getAnimations().map((a) => a.finished));
    const { x, y, width, height } = el.getBoundingClientRect();
    return { x, y, width, height };
  });
}

/** The given sides of the box, within a pixel. */
function expectBox(box: Box, sides: Partial<Box>): void {
  for (const side of Object.keys(sides) as (keyof Box)[]) {
    const off = Math.abs(box[side] - (sides[side] as number));
    expect(off, `${side} of the box ${JSON.stringify(box)}`).toBeLessThanOrEqual(1);
  }
}

function expectInside(box: Box, outer: Box, what: string): void {
  const said = `${what} ${JSON.stringify(box)} inside ${JSON.stringify(outer)}`;
  expect(box.x, said).toBeGreaterThanOrEqual(outer.x);
  expect(box.y, said).toBeGreaterThanOrEqual(outer.y);
  expect(box.x + box.width, said).toBeLessThanOrEqual(outer.x + outer.width);
  expect(box.y + box.height, said).toBeLessThanOrEqual(outer.y + outer.height);
}

/** In the middle of the window within 1 px, wholly inside it, and so are its buttons. */
async function expectInTheMiddle(dialog: Locator, size: typeof PHONE): Promise<void> {
  const box = await boxOf(dialog);
  const view = { x: 0, y: 0, ...size };
  const said = `the box is ${JSON.stringify(box)}`;
  expect(Math.abs(box.x + box.width / 2 - size.width / 2), said).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - size.height / 2), said).toBeLessThanOrEqual(1);
  expectInside(box, view, 'the dialog');
  const buttons = await dialog.getByRole('button').all();
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) expectInside(await boxOf(button), view, 'a button');
}

/** Opens "Remove member" for the viewer of globex; nobody confirms it. */
async function openDialog(page: Page, dir: 'ltr' | 'rtl'): Promise<Locator> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, 'admin@globex.test', GLOBEX);
  await page.goto(`http://${GLOBEX}/settings/members`);
  const row = page.locator('[data-member="viewer@globex.test"]');
  await expect(row).toBeVisible();
  await useDirection(page, dir);
  // The last button of the line that asks in a dialog; the menu "More" stands after it.
  await row.locator('button:not([aria-haspopup="menu"])').last().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button')).toHaveCount(3);
  return dialog;
}

/** Opens the page `Window` of the gallery in a window. */
async function openWindow(page: Page, dir: 'ltr' | 'rtl'): Promise<Locator> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, 'admin@gallery.test', GALLERY);
  const pages = (await call(page, GALLERY, 'config.resolved')).data.config.pages as {
    id: string;
    key: string;
  }[];
  await page.goto(`http://${GALLERY}/p/${pages.find((p) => p.key === 'x_modal')?.id}`);
  const opener = page.getByRole('main').getByRole('button', { name: 'Open window' });
  await expect(opener).toBeVisible();
  await useDirection(page, dir);
  await opener.click();
  return page.locator('[data-modal-host]');
}

test('left to right a dialog stands where it always stood', async ({ page }) => {
  // Its height follows from how the text wraps, so from the fonts of the machine: not pinned.
  const dialog = await openDialog(page, 'ltr');
  expectBox(await boxOf(dialog), { x: 384, width: 512 });
  await expectInTheMiddle(dialog, DESKTOP);
  await page.setViewportSize(PHONE);
  expectBox(await boxOf(dialog), { x: 16, width: 358 });
  await expectInTheMiddle(dialog, PHONE);
});

test('right to left a dialog stands in the middle, its buttons inside the window', async ({
  page,
}) => {
  const dialog = await openDialog(page, 'rtl');
  await expectInTheMiddle(dialog, DESKTOP);
  await page.setViewportSize(PHONE);
  await expectInTheMiddle(dialog, PHONE);
});

for (const dir of ['ltr', 'rtl'] as const) {
  test(`${dir}: the window of a page is in the middle, and fills a phone`, async ({ page }) => {
    const dialog = await openWindow(page, dir);
    await expectInTheMiddle(dialog, DESKTOP);
    await page.setViewportSize(PHONE);
    expectBox(await boxOf(dialog), { x: 0, y: 0, ...PHONE });
    await expectInTheMiddle(dialog, PHONE);
  });
}

test('the knob of a switch that is on stands in its track, at the end', async ({ page }) => {
  // The staff app's page of the seeded plan: the features it holds are switches that are on.
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/plans/standard`);
  const track = page.locator('[data-slot="switch"][data-state="checked"]').first();
  await expect(track).toBeVisible();
  for (const dir of ['ltr', 'rtl'] as const) {
    await useDirection(page, dir);
    const knob = await boxOf(track.locator('[data-slot="switch-thumb"]'));
    const outer = await boxOf(track);
    expectInside(knob, outer, `${dir}: the knob`);
    const middle = knob.x + knob.width / 2 - (outer.x + outer.width / 2);
    expect(dir === 'rtl' ? -middle : middle, dir).toBeGreaterThan(0);
  }
});
