// The calendar block on the gallery page `Calendar` (e2e/fixtures/gallery/calendar.json): items by
// their due date (a date) and by their last-seen time (a date-time) in a month, week and agenda
// view. The browser runs in Asia/Tokyo (+9, no daylight saving), far from UTC, and every expected
// day and hour is computed for that zone: date-times show in the browser's zone, dates never
// shift. Each test creates its own items with `unique()` titles on a day of its own in the month
// shown (outside the current week, which the week test uses); a day that holds more than three
// entries after repeated runs is opened with its "+n more".
import { expect, type Locator, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from './helpers';

const GALLERY = tenantHost('gallery');
const ZONE = 'Asia/Tokyo';
/** Minutes Asia/Tokyo is ahead of UTC, all year. */
const ZONE_OFFSET = 9 * 60;
const DAY_MS = 86_400_000;
const LANG = 'ar-XB';

test.use({ timezoneId: ZONE, viewport: { width: 1400, height: 1300 } });

type Day = string;
type Field = { id: string; key: string };
type Setup = {
  pageId: string;
  newPageId: string;
  typeId: string;
  field: (key: string) => string;
};

const addDays = (day: Day, n: number): Day =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Today in the browser's zone, as the calendar sees it. */
const todayInZone = (): Day =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** The instant of a wall-clock time in Asia/Tokyo, as the record store keeps it. */
const instantAt = (day: Day, hour: number, minute: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + (hour * 60 + minute - ZONE_OFFSET) * 60_000)
    .toISOString()
    .replace('.000Z', 'Z');

/** "December 2026": the range the month view shows, as `Intl` writes it in English. */
const monthLabel = (day: Day): string =>
  new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${day.slice(0, 7)}-01T00:00:00Z`),
  );

/** The first day of the next (1) or previous (-1) month. */
const otherMonth = (day: Day, step: number): Day => {
  const d = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + step);
  return d.toISOString().slice(0, 10);
};

/**
 * The days the tests use. `en` starts the week on Sunday, so the current week runs from the last
 * Sunday; the week test uses it. Every other test gets a day of its own in the month shown,
 * outside that week and never the 1st (so the day before it is in the month too), spread over
 * the month.
 */
function calendarDays() {
  const today = todayInZone();
  const weekStart = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const month = today.slice(0, 7);
  const free: Day[] = [];
  for (let d = `${month}-02`; d.slice(0, 7) === month; d = addDays(d, 1)) {
    if (!week.includes(d)) free.push(d);
  }
  // At least 20 free days (28 - 7 - 1); 14 slots keep them apart. Slot 13 is the a11y spec's.
  const slot = (i: number): Day => free[Math.floor((i * free.length) / 14)] as Day;
  return { today, weekStart, week, slot };
}
const days = calendarDays();
const SLOT = {
  month: 0,
  open: 1,
  dragFrom: 2,
  dragTo: 3,
  keyFrom: 4,
  keyTo: 5,
  conflictFrom: 6,
  conflictServer: 7,
  conflictStale: 8,
  create: 9,
  member: 10,
  memberTarget: 11,
  rtl: 12,
} as const;
const dayOf = (name: keyof typeof SLOT): Day => days.slot(SLOT[name]);

async function setup(page: Page, email: string): Promise<Setup> {
  await signIn(page, email, GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const pageOf = (key: string) =>
    data.config.pages.find((p: { key: string }) => p.key === key).id as string;
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string) => (item.fields as Field[]).find((f) => f.key === key)?.id as string;
  return {
    pageId: pageOf('x_calendar'),
    newPageId: pageOf('x_calendar_new'),
    typeId: item.id,
    field,
  };
}

/** An item created through the API as the signed-in user; returns its id. */
async function createItem(
  page: Page,
  s: Setup,
  title: string,
  values: { due?: Day; seen?: string },
): Promise<string> {
  const made = await call(page, GALLERY, 'records.create', {
    typeId: s.typeId,
    values: {
      [s.field('x_title')]: title,
      [s.field('x_status')]: 'open',
      ...(values.due ? { [s.field('x_due')]: values.due } : {}),
      ...(values.seen ? { [s.field('x_seen')]: values.seen } : {}),
    },
  });
  expect(made.status).toBe(200);
  return made.data.id as string;
}

async function stored(page: Page, s: Setup, id: string) {
  const r = await call(page, GALLERY, 'records.get', { typeId: s.typeId, id });
  expect(r.status).toBe(200);
  return r.data as { version: number; values: Record<string, unknown> };
}
const dueOf = async (page: Page, s: Setup, id: string) =>
  (await stored(page, s, id)).values[s.field('x_due')];

const calendar = (page: Page) => page.locator('[data-slot="calendar-block"]');
const monthCell = (page: Page, day: Day) =>
  calendar(page).locator(`[data-slot="calendar-month"] [role="gridcell"][data-day="${day}"]`);
/** The entry of the due-date source (0) or the last-seen source (1). */
const entry = (scope: Locator, source: 0 | 1, id: string) =>
  scope.locator(`[data-entry-key="${source}:${id}"]`);
const drawer = (page: Page) => page.locator('[data-slot="drawer-page"]');

async function openCalendar(page: Page, s: Setup) {
  await page.goto(`http://${GALLERY}/p/${s.pageId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await expect(calendar(page).locator('[data-slot="calendar-month"]')).toBeVisible();
}

/**
 * Waits until the entry shows in its day cell. A day may hold more than three entries (repeated
 * runs add to it): its "+n more" then opens it. A source's rows arrive together, so either the
 * entry or the button that hides it is on screen once the source has loaded.
 */
async function reveal(cell: Locator, item: Locator) {
  const more = cell.locator('[data-slot="calendar-more"][aria-expanded="false"]');
  await expect(item.or(more).first()).toBeVisible();
  if (!(await item.isVisible())) await more.click();
  await expect(item).toBeVisible();
}

/** Drags an entry onto a cell with the mouse, in steps so that the drag starts and follows. */
async function dragTo(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('dragTo: nothing to drag');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
}

/** Opens "Move to…" of an entry with the keyboard: focus, Enter, the second menu item. */
async function openMoveDialog(page: Page, item: Locator): Promise<Locator> {
  await item.focus();
  await page.keyboard.press('Enter');
  const menu = page.locator('[data-slot="calendar-entry-menu"]');
  await expect(menu.locator('[data-slot="calendar-menu-open"]')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.locator('[data-slot="calendar-menu-move"]')).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.locator('[data-slot="calendar-move-dialog"]');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('calendar: the month shows a date and a date-time on their day; previous and next change the month', async ({
  page,
}) => {
  const s = await setup(page, 'admin@gallery.test');
  const day = dayOf('month');
  const dated = await createItem(page, s, unique('due'), { due: day });
  // 07:30 in Tokyo is 22:30 UTC the day before: it shows on `day`, at 7:30.
  const timed = await createItem(page, s, unique('seen'), { seen: instantAt(day, 7, 30) });

  await openCalendar(page, s);
  await expect(calendar(page).locator('[data-slot="calendar-range"]')).toHaveText(
    monthLabel(days.today),
  );
  await reveal(monthCell(page, day), entry(monthCell(page, day), 0, dated));
  await reveal(monthCell(page, day), entry(monthCell(page, day), 1, timed));
  await expect(entry(monthCell(page, day), 1, timed)).toContainText('7:30');
  await expect(entry(calendar(page), 1, timed)).toHaveCount(1);
  await expect(entry(calendar(page), 0, dated)).toHaveCount(1);

  const next = otherMonth(days.today, 1);
  await calendar(page).locator('[data-slot="calendar-next"]').click();
  await expect(calendar(page).locator('[data-slot="calendar-range"]')).toHaveText(monthLabel(next));
  await expect(monthCell(page, addDays(next, 14))).not.toHaveAttribute('data-outside', '');
  await expect(entry(calendar(page), 0, dated)).toHaveCount(0);

  const previous = otherMonth(days.today, -1);
  await calendar(page).locator('[data-slot="calendar-previous"]').click();
  await calendar(page).locator('[data-slot="calendar-previous"]').click();
  await expect(calendar(page).locator('[data-slot="calendar-range"]')).toHaveText(
    monthLabel(previous),
  );
  await expect(monthCell(page, addDays(previous, 14))).not.toHaveAttribute('data-outside', '');
});

test('calendar: the week puts a date-time in the row of its hour in the zone, a date in the all-day row', async ({
  page,
}) => {
  const s = await setup(page, 'admin@gallery.test');
  const dateDay = days.week[2] as Day;
  const timeDay = days.week[4] as Day;
  const dated = await createItem(page, s, unique('week-due'), { due: dateDay });
  // 07:30 in Tokyo; in UTC it is 22:30 of the day before.
  const timed = await createItem(page, s, unique('week-seen'), {
    seen: instantAt(timeDay, 7, 30),
  });

  await openCalendar(page, s);
  await calendar(page).locator('button[data-view="week"]').click();
  const week = calendar(page).locator('[data-slot="calendar-week"]');
  await expect(week).toBeVisible();
  // The week of today, from Sunday.
  const allDay = week.locator('[data-slot="calendar-all-day"] [role="gridcell"]');
  await expect(allDay).toHaveCount(7);
  await expect(allDay.first()).toHaveAttribute('data-day', days.weekStart);
  // Each column is headed by its full date (`Intl`, English).
  await expect(week.locator('th[scope="col"]').first()).toHaveAttribute(
    'abbr',
    new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' }).format(
      new Date(`${days.weekStart}T00:00:00Z`),
    ),
  );
  await expect(week.locator('th[scope="col"]').first()).toHaveAttribute('abbr', /^Sunday, /);

  await expect(
    entry(week.locator(`[data-slot="calendar-all-day"] [data-day="${dateDay}"]`), 0, dated),
  ).toBeVisible();
  await expect(
    entry(week.locator(`tr[data-hour="7"] [data-day="${timeDay}"]`), 1, timed),
  ).toBeVisible();
  await expect(entry(week, 1, timed)).toHaveCount(1);
  await expect(entry(week, 1, timed)).toHaveAttribute('data-start-minutes', String(7 * 60 + 30));
  await expect(entry(week, 0, dated)).toHaveCount(1);
});

test('calendar: a click on an entry opens the item in the drawer', async ({ page }) => {
  const s = await setup(page, 'admin@gallery.test');
  const day = dayOf('open');
  const name = unique('open');
  const id = await createItem(page, s, name, { due: day });

  await openCalendar(page, s);
  const item = entry(monthCell(page, day), 0, id);
  await reveal(monthCell(page, day), item);
  await item.click();
  await expect(page).toHaveURL(new RegExp(`[?&]drawer\\.item=${id}(&|$)`));
  await expect(
    drawer(page).locator(`[data-slot="detail-block"] [data-field="${s.field('x_title')}"] dd`),
  ).toHaveText(name);
});

test('calendar: a dragged entry is saved on its new day, also after a reload', async ({ page }) => {
  const s = await setup(page, 'admin@gallery.test');
  const [from, to] = [dayOf('dragFrom'), dayOf('dragTo')];
  const id = await createItem(page, s, unique('drag'), { due: from });

  await openCalendar(page, s);
  await reveal(monthCell(page, from), entry(monthCell(page, from), 0, id));
  await dragTo(page, entry(monthCell(page, from), 0, id), monthCell(page, to));
  await expect.poll(() => dueOf(page, s, id)).toBe(to);
  await reveal(monthCell(page, to), entry(monthCell(page, to), 0, id));
  await expect(entry(monthCell(page, from), 0, id)).toHaveCount(0);

  await page.reload();
  await reveal(monthCell(page, to), entry(monthCell(page, to), 0, id));
  await expect(entry(calendar(page), 0, id)).toHaveCount(1);
});

test('calendar: the keyboard moves an entry with "Move to…"', async ({ page }) => {
  const s = await setup(page, 'admin@gallery.test');
  const [from, to] = [dayOf('keyFrom'), dayOf('keyTo')];
  const name = unique('keys');
  const id = await createItem(page, s, name, { due: from });

  await openCalendar(page, s);
  const item = entry(monthCell(page, from), 0, id);
  await reveal(monthCell(page, from), item);
  const dialog = await openMoveDialog(page, item);
  const input = dialog.locator('[data-slot="calendar-move-input"]');
  await expect(input).toHaveValue(from);
  await input.fill(to);
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await expect(calendar(page).locator('[data-slot="calendar-announcement"]')).toContainText(
    `${name} moved to`,
  );
  expect(await dueOf(page, s, id)).toBe(to);
  await reveal(monthCell(page, to), entry(monthCell(page, to), 0, id));
  await expect(entry(monthCell(page, from), 0, id)).toHaveCount(0);
});

test('calendar: a move on an outdated version shows the conflict and saves nothing', async ({
  page,
}) => {
  const s = await setup(page, 'admin@gallery.test');
  const [from, server, stale] = [
    dayOf('conflictFrom'),
    dayOf('conflictServer'),
    dayOf('conflictStale'),
  ];
  const name = unique('conflict');
  const id = await createItem(page, s, name, { due: from });

  await openCalendar(page, s);
  const item = entry(monthCell(page, from), 0, id);
  await reveal(monthCell(page, from), item);

  // Someone else moves the item first: its version goes up, the page still holds version 1.
  const changed = await call(page, GALLERY, 'records.update', {
    typeId: s.typeId,
    id,
    expectedVersion: 1,
    values: { [s.field('x_due')]: server },
  });
  expect(changed.status).toBe(200);
  expect(changed.data.version).toBe(2);

  const dialog = await openMoveDialog(page, item);
  await dialog.locator('[data-slot="calendar-move-input"]').fill(stale);
  await dialog.getByRole('button', { name: 'Move', exact: true }).click();

  await expect(calendar(page).locator('[data-slot="calendar-message"]')).toHaveText(
    `${name} was changed by someone else in the meantime and was not moved. It is shown as it is now; move it again if needed.`,
  );
  await reveal(monthCell(page, server), entry(monthCell(page, server), 0, id));
  await expect(entry(calendar(page), 0, id)).toHaveCount(1);
  const now = await stored(page, s, id);
  expect(now.version).toBe(2);
  expect(now.values[s.field('x_due')]).toBe(server);
});

test('calendar: a click or Enter on a day opens the new item form with that day filled in', async ({
  page,
}) => {
  const s = await setup(page, 'admin@gallery.test');
  const day = dayOf('create');
  const due = s.field('x_due');
  const title = s.field('x_title');
  const name = unique('created');

  await openCalendar(page, s);
  await monthCell(page, day).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`[?&]drawer=${s.newPageId}(&|$)`));
  const form = drawer(page).locator('[data-slot="form-block"]');
  await expect(form).toHaveAttribute('data-mode', 'create');
  const control = (field: string) =>
    form.locator(`[data-field="${field}"]`).locator('input, select, textarea').first();
  // The day is there before anyone types.
  await expect(control(due)).toHaveValue(day);

  await control(title).fill(name);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.locator('[data-slot="form-saved"]')).toHaveText('Saved.');

  const found = await call(page, GALLERY, 'records.list', {
    typeId: s.typeId,
    filter: { v: 1, root: { op: 'eq', left: { field: title }, right: { value: name } } },
  });
  const rows = found.data.rows as { values: Record<string, unknown> }[];
  expect(rows).toHaveLength(1);
  expect(rows[0]?.values[due]).toBe(day);
});

test('calendar: a member without the right to update sees entries but cannot move them', async ({
  page,
}) => {
  const admin = await setup(page, 'admin@gallery.test');
  const [day, target] = [dayOf('member'), dayOf('memberTarget')];
  const id = await createItem(page, admin, unique('locked'), { due: day });

  const s = await setup(page, 'member@gallery.test');
  await openCalendar(page, s);
  const item = entry(monthCell(page, day), 0, id);
  await reveal(monthCell(page, day), item);
  await expect(item).not.toHaveAttribute('data-draggable', '');
  await expect(item).not.toHaveAttribute('aria-haspopup', 'menu');

  await dragTo(page, item, monthCell(page, target));
  await expect(entry(monthCell(page, target), 0, id)).toHaveCount(0);
  await expect(item).toBeVisible();

  // Enter opens the item: there is no menu, so no "Move to…".
  await item.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`[?&]drawer\\.item=${id}(&|$)`));
  await expect(page.locator('[data-slot="calendar-entry-menu"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="calendar-menu-move"]')).toHaveCount(0);
  const now = await stored(page, s, id);
  expect(now.version).toBe(1);
  expect(now.values[s.field('x_due')]).toBe(day);
});

test('calendar: in the right-to-left test language the grid is mirrored and its texts are the catalog', async ({
  page,
}) => {
  const s = await setup(page, 'admin@gallery.test');
  const day = dayOf('rtl');
  const id = await createItem(page, s, unique('rtl'), { due: day });

  await openCalendar(page, s);
  await page.locator('select[aria-label]').filter({ hasText: LANG }).selectOption(LANG);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', LANG);

  // The first weekday column sits at the right edge of the grid.
  const grid = calendar(page).locator('[data-slot="calendar-month"]');
  const firstColumn = grid.locator('th[scope="col"]').first();
  await expect(firstColumn).toBeVisible();
  const g = await grid.boundingBox();
  const c = await firstColumn.boundingBox();
  if (!g || !c) throw new Error('the grid is not on screen');
  expect(Math.abs(c.x + c.width - (g.x + g.width))).toBeLessThan(3);
  expect(c.x).toBeGreaterThan(g.x + g.width / 2);

  // ArrowRight goes back in time from right to left.
  await monthCell(page, day).focus();
  await expect(monthCell(page, day)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(monthCell(page, addDays(day, -1))).toBeFocused();
  await expect(monthCell(page, addDays(day, -1))).toHaveAttribute('aria-selected', 'true');

  // The block's own texts are the test language's; dates and names come from `Intl`.
  const wrapped = /^⟦[\s\S]+⟧$/;
  for (const slot of ['calendar-previous', 'calendar-today', 'calendar-next']) {
    await expect(calendar(page).locator(`[data-slot="${slot}"]`)).toHaveText(wrapped);
  }
  for (const view of ['month', 'week', 'agenda']) {
    await expect(calendar(page).locator(`button[data-view="${view}"]`)).toHaveText(wrapped);
  }
  const item = entry(monthCell(page, day), 0, id);
  await reveal(monthCell(page, day), item);
  await item.focus();
  await page.keyboard.press('Enter');
  const menu = page.locator('[data-slot="calendar-entry-menu"]');
  await expect(menu.locator('[data-slot="calendar-menu-open"]')).toHaveText(wrapped);
  await expect(menu.locator('[data-slot="calendar-menu-move"]')).toHaveText(wrapped);
  await menu.locator('[data-slot="calendar-menu-move"]').click();
  const dialog = page.locator('[data-slot="calendar-move-dialog"]');
  await expect(dialog.getByRole('heading')).toHaveText(wrapped);
  await expect(dialog.locator('p').first()).toHaveText(wrapped);
  await expect(dialog.locator('label')).toHaveText(wrapped);
  await expect(dialog.locator('[data-slot="calendar-move-submit"]')).toHaveText(wrapped);
  await expect(dialog.locator('[data-slot="calendar-move-cancel"]')).toHaveText(wrapped);
  await dialog.locator('[data-slot="calendar-move-cancel"]').click();
  await expect(dialog).toHaveCount(0);

  // The week view's row header.
  await calendar(page).locator('button[data-view="week"]').click();
  await expect(calendar(page).locator('[data-slot="calendar-all-day"] th')).toHaveText(wrapped);
  expect(await dueOf(page, s, id)).toBe(day);
});
