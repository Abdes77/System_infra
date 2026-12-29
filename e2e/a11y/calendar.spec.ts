// Accessibility scans of the calendar block (T10CS06, R27): the gallery page `Calendar` in the
// month, week and agenda views and with the "Move to…" dialog open, each in the default language
// and in the right-to-left test language. See e2e/a11y/scan.ts.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from '../helpers';
import { scanBoth } from './scan';

const GALLERY = tenantHost('gallery');
const ZONE = 'Asia/Tokyo';
const DAY_MS = 86_400_000;

test.use({ timezoneId: ZONE, viewport: { width: 1400, height: 1300 } });

const addDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/**
 * A day of the month shown for this spec's item: the slot after those of
 * e2e/blocks-calendar.spec.ts (outside the current week, never the 1st), so no day of theirs
 * gets a fourth entry from here.
 */
function dayOfThisSpec(): string {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const weekStart = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const month = today.slice(0, 7);
  const free: string[] = [];
  for (let d = `${month}-02`; d.slice(0, 7) === month; d = addDays(d, 1)) {
    if (!week.includes(d)) free.push(d);
  }
  return free[Math.floor((13 * free.length) / 14)] as string;
}

/** Makes this spec's item and opens the page in the month view, with the item's entry in sight. */
async function openMonth(page: Page) {
  await signIn(page, 'admin@gallery.test', GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const pageId = data.config.pages.find((p: { key: string }) => p.key === 'x_calendar').id;
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string) =>
    (item.fields as { id: string; key: string }[]).find((f) => f.key === key)?.id as string;
  const day = dayOfThisSpec();
  const made = await call(page, GALLERY, 'records.create', {
    typeId: item.id,
    values: {
      [field('x_title')]: unique('a11y'),
      [field('x_status')]: 'open',
      [field('x_due')]: day,
      [field('x_seen')]: `${day}T03:15:00Z`,
    },
  });
  expect(made.status).toBe(200);
  const id = made.data.id as string;

  await page.goto(`http://${GALLERY}/p/${pageId}`);
  const calendar = page.locator('[data-slot="calendar-block"]');
  const cell = calendar.locator(
    `[data-slot="calendar-month"] [role="gridcell"][data-day="${day}"]`,
  );
  const entry = cell.locator(`[data-entry-key="0:${id}"]`);
  // The day may hold more than three entries after repeated runs: "+n more" opens it.
  const more = cell.locator('[data-slot="calendar-more"][aria-expanded="false"]');
  const seen = async () => {
    await expect(entry.or(more).first()).toBeVisible();
    if (!(await entry.isVisible())) await more.click();
  };
  await seen();
  await expect(entry).toBeVisible();
  return { calendar, day, entry, seen };
}

test('calendar: month and week views', async ({ page }) => {
  const { calendar } = await openMonth(page);
  await scanBoth(page, 'calendar, month view');

  await calendar.locator('button[data-view="week"]').click();
  await expect(calendar.locator('[data-slot="calendar-week"]')).toBeVisible();
  await scanBoth(page, 'calendar, week view');
});

test('calendar: agenda view and the Move dialog', async ({ page }) => {
  const { calendar, day, entry, seen } = await openMonth(page);
  await calendar.locator('button[data-view="agenda"]').click();
  await expect(calendar.locator(`[data-slot="calendar-agenda"] [data-day="${day}"]`)).toBeVisible();
  await scanBoth(page, 'calendar, agenda view');

  await calendar.locator('button[data-view="month"]').click();
  await seen();
  await entry.focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-slot="calendar-menu-move"]').click();
  await expect(page.locator('[data-slot="calendar-move-dialog"]')).toBeVisible();
  await scanBoth(page, 'calendar, Move dialog');
  await expect(page.locator('[data-slot="calendar-move-dialog"]')).toBeVisible();
});
