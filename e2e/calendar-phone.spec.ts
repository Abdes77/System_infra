// The calendar on a phone (TUI09S05a, QU09.20): at 390 and 320 px the page never scrolls sideways,
// in no view, in English and in the right-to-left test language; the month shows a dot and the
// number of a day's entries, and a press on it shows their titles.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from './helpers';

const GALLERY = tenantHost('gallery');
const ZONE = 'Asia/Tokyo';
const HEIGHT = 844;
const WIDTHS = [390, 320] as const;

test.use({ timezoneId: ZONE, viewport: { width: WIDTHS[0], height: HEIGHT } });

/** How far the page can be scrolled sideways, in px. */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });

test('calendar on a phone: no sideways scroll, and the titles of a day one press away', async ({
  page,
}) => {
  await signIn(page, 'admin@gallery.test', GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const pageId = data.config.pages.find((p: { key: string }) => p.key === 'x_calendar').id;
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string) =>
    (item.fields as { id: string; key: string }[]).find((f) => f.key === key)?.id as string;
  // Today: the day every view opens on. The time is 12:15 in Tokyo.
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const title = unique('a long title that no cell of a phone can show in full');
  const made = await call(page, GALLERY, 'records.create', {
    typeId: item.id,
    values: {
      [field('x_title')]: title,
      [field('x_status')]: 'open',
      [field('x_due')]: day,
      [field('x_seen')]: `${day}T03:15:00Z`,
    },
  });
  expect(made.status).toBe(200);

  await page.goto(`http://${GALLERY}/p/${pageId}`);
  const calendar = page.locator('[data-slot="calendar-block"]');
  const month = calendar.locator('[data-slot="calendar-month"]');
  const cell = month.locator(`[role="gridcell"][data-day="${day}"]`);
  const count = cell.locator('[data-slot="calendar-more"]');
  const list = month.locator('[data-slot="calendar-day"]');
  const view = (name: string) => calendar.locator(`button[data-view="${name}"]`);

  /** At both widths, in the view as it is: `sideways` is 0, and what else holds there. */
  const holds = async (name: string, more?: () => Promise<void>) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHT });
      await more?.();
      expect(await sideways(page), `${name}, ${width} px`).toBe(0);
    }
  };

  for (const lang of ['en', 'ar-XB']) {
    if (lang !== 'en') {
      // The language switch stands in the top bar outside production only; at 320 px it has no room.
      await page.setViewportSize({ width: WIDTHS[0], height: HEIGHT });
      await page.locator('select[aria-label]').filter({ hasText: lang }).selectOption(lang);
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      await view('month').click();
    }
    // The short form: the day by its number, its entries by theirs, all seven days on screen.
    await holds(`${lang}, month`, async () => {
      await expect(count).toBeVisible();
      await expect(count).toHaveText(/\d/);
      await expect(month.locator('[data-slot="calendar-entry"]')).toHaveCount(0);
      const card = await month.locator('..').evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(card, `${lang}: the month fits its card`).toBe(0);
    });
    // One press shows the titles, another hides them.
    await count.click();
    await holds(`${lang}, month with an open day`, async () => {
      await expect(list.locator(`[data-entry-key="0:${made.data.id}"]`)).toContainText(title);
      await expect(list.locator(`[data-entry-key="1:${made.data.id}"]`)).toBeVisible();
    });
    await count.click();
    await expect(list).toHaveCount(0);

    await view('week').click();
    await holds(`${lang}, week`, async () => {
      // The entries stand in the columns beyond the screen: with them the page is at its widest.
      const week = calendar.locator('[data-slot="calendar-week"]');
      await expect(week.locator(`[data-entry-key="0:${made.data.id}"]`)).toBeAttached();
    });
    await view('agenda').click();
    await holds(`${lang}, agenda`, async () => {
      await expect(
        calendar.locator(`[data-slot="calendar-agenda"] [data-day="${day}"]`),
      ).toBeVisible();
    });
  }
});
