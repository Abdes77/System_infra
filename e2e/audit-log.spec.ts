// Settings, Audit log (TUI02S14) on `nordic`: a change made through the API shows with its person
// and field; the filters by person and day stay through a reload; "Load more" repeats nothing; the
// CSV of the day holds the row. An admin whose role hides the field sees neither its name nor its
// value, on the page and in the file.
import { readFileSync } from 'node:fs';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { picture } from './flow-picture';
import { openSettings, signIn, unique } from './helpers';
import { adminSession, COMPANY_PHONE, COMPANY_TYPE, NORDIC, ok, putBack } from './unit-field';

/** The name of a company, in the template. */
const COMPANY_NAME = '0190f200-0000-7000-8000-000000011101';

// biome-ignore lint/suspicious/noExplicitAny: a configuration object is edited as plain JSON
type Json = any;

/** Sets a person's name in the database: a workspace has no route that does. */
async function rename(email: string, name: string): Promise<void> {
  const sql = postgres(process.env.MIGRATOR_PLATFORM_DATABASE_URL as string, {
    max: 1,
    onnotice: () => {},
  });
  try {
    const done = await sql`update auth."user" set name = ${name} where email = ${email}`;
    expect(done.count).toBe(1);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const undo: (() => Promise<unknown>)[] = [];
test.afterEach(async () => {
  await putBack(undo);
});

/** Publishes a role that may manage members and reads companies without their phone, for `email`. */
async function hidingAdmin(email: string): Promise<void> {
  const admin = await adminSession();
  let start = await ok(admin, 'builder.draftGet');
  if (start.draft.open) {
    await ok(admin, 'builder.draftDiscard', { expectedRev: start.draft.rev });
    start = await ok(admin, 'builder.draftGet');
  }
  const latest = async () => (await ok(admin, 'builder.versions')).versions[0]?.version as number;
  const before = await latest();
  undo.push(async () => {
    if ((await latest()) > before) await ok(admin, 'builder.rollback', { toVersion: before });
  });
  const id = crypto.randomUUID();
  const { rev } = await ok(admin, 'builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [
      {
        op: 'add',
        object: {
          id,
          kind: 'role',
          key: `x_${unique('auditor').replaceAll('-', '_')}`,
          body: {
            name: { en: unique('Auditor') },
            grants: { manageMembers: true },
            rules: {
              [COMPANY_TYPE]: { read: { allow: true }, fields: { [COMPANY_PHONE]: 'hidden' } },
            },
          },
        },
      },
    ],
  });
  await ok(admin, 'builder.publish', { baseVersion: start.draft.baseVersion, expectedRev: rev });
  const { members } = await ok(admin, 'members.list');
  const person = members.find((m: Json) => m.email === email);
  await ok(admin, 'members.setRoles', { userId: person.userId, roleIds: [id] });
  undo.push(() =>
    ok(admin, 'members.setRoles', { userId: person.userId, roleIds: person.roleIds }),
  );
}

/** The CSV the page downloads for one day. */
async function csvOf(page: Page, day: string): Promise<string> {
  await page.getByRole('main').getByRole('button', { name: 'Export' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('From').fill(day);
  await dialog.getByLabel('To').fill(day);
  const file = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download' }).click();
  return readFileSync(await (await file).path(), 'utf8');
}

const rowsOf = (page: Page) => page.getByRole('main').locator('tbody tr[data-audit]');

/** Presses `key` until `target` has the focus: nothing is pointed at. */
async function keyTo(page: Page, target: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  for (let presses = 0; presses < 150; presses += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  throw new Error(`the keyboard does not reach ${target}`);
}

// QU02.11, review of TUI02S13c: the page had no test that works it without a pointer.
test('the audit log by keyboard alone: filters, details and the export', async ({ page }) => {
  test.setTimeout(180_000);
  const admin = await adminSession();
  const made = await ok(admin, 'records.create', {
    typeId: COMPANY_TYPE,
    values: { [COMPANY_NAME]: unique('Keyed') },
  });
  const changed = await ok(admin, 'records.update', {
    typeId: COMPANY_TYPE,
    id: made.id,
    expectedVersion: made.version,
    values: { [COMPANY_PHONE]: '+46700000001' },
  });
  undo.push(async () => {
    await ok(admin, 'records.remove', {
      typeId: COMPANY_TYPE,
      id: made.id,
      expectedVersion: changed.version,
    });
  });

  await signIn(page, 'admin@nordic.test', NORDIC);
  await openSettings(page, NORDIC, 'Audit log');
  const main = page.getByRole('main');
  await expect(rowsOf(page).first()).toBeVisible();

  // --- A filter is set and taken away again; the button that goes away leaves the focus at the
  // first filter, not at the top of the page.
  const staff = main.getByRole('checkbox', { name: 'Only support staff' });
  await keyTo(page, staff);
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/staff=true/);
  await expect(staff).toBeFocused();
  const clear = main.getByRole('button', { name: 'Clear filters' }).first();
  await keyTo(page, clear);
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/staff=true/);
  await expect(main.getByLabel('From')).toBeFocused();

  // --- A choice from a list by typing its first letters; the focus stays in the list.
  const what = main.getByLabel('What happened');
  await keyTo(page, what);
  await page.keyboard.type('Rec');
  await expect(what).toHaveValue('record.update');
  await expect(page).toHaveURL(/action=record\.update/);
  await expect(rowsOf(page).first()).toContainText('Record changed');
  await expect(what).toBeFocused();

  // --- The details open and close with Enter, and the focus stays on their button.
  const details = rowsOf(page)
    .first()
    .getByRole('button', { name: /^Details/ });
  await keyTo(page, details);
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('aria-expanded', 'true');
  const shown = main.locator('tbody tr[data-audit] + tr:not([data-audit])');
  await expect(shown).toHaveCount(1);
  await expect(shown).toBeVisible();
  await expect(details).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(details).toHaveAttribute('aria-expanded', 'false');
  await expect(shown).toHaveCount(0);
  await expect(details).toBeFocused();

  // --- The export opens with the focus inside it; Escape closes it and gives the focus back.
  const open = main.getByRole('button', { name: 'Export' });
  await keyTo(page, open, 'Shift+Tab');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});

test('who did what: filters, pages, details and the file', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const admin = await adminSession();
  await hidingAdmin('branch@nordic.test');
  // The one who makes the change gets a name, as the seeded members of nordic have none.
  const name = unique('Sam Auditee');
  await rename('admin@nordic.test', name);
  undo.push(() => rename('admin@nordic.test', ''));
  // The server keeps the list of names for 30 s, and a file before this one may have asked for it.
  await expect
    .poll(async () => (await ok(admin, 'people.list', { query: name })).people.length, {
      timeout: 45_000,
    })
    .toBe(1);

  const phone = `+467${Math.floor(1e7 + Math.random() * 9e7)}`;
  const made = await ok(admin, 'records.create', {
    typeId: COMPANY_TYPE,
    values: { [COMPANY_NAME]: unique('Audited') },
  });
  const changed = await ok(admin, 'records.update', {
    typeId: COMPANY_TYPE,
    id: made.id,
    expectedVersion: made.version,
    values: { [COMPANY_PHONE]: phone },
  });
  undo.push(async () => {
    await ok(admin, 'records.remove', {
      typeId: COMPANY_TYPE,
      id: made.id,
      expectedVersion: changed.version,
    });
  });

  await signIn(page, 'admin@nordic.test', NORDIC);
  await openSettings(page, NORDIC, 'Audit log');
  const main = page.getByRole('main');
  await expect(rowsOf(page).first()).toBeVisible();

  // --- "Load more" repeats nothing.
  await expect(rowsOf(page)).toHaveCount(50);
  await main.getByRole('button', { name: 'Load more' }).click();
  await expect.poll(() => rowsOf(page).count()).toBeGreaterThan(50);
  const ids = await rowsOf(page).evaluateAll((list) =>
    list.map((r) => r.getAttribute('data-audit')),
  );
  expect(new Set(ids).size).toBe(ids.length);

  // --- By person and day; a reload keeps both.
  const day = await page.evaluate(() => {
    const now = new Date();
    const two = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  });
  await main.getByLabel('Person').fill(name);
  await main.getByRole('button', { name, exact: true }).click();
  await main.getByLabel('From').fill(day);
  await main.getByLabel('To').fill(day);
  await main.getByLabel('What happened').selectOption('record.update');
  await expect(rowsOf(page).first()).toContainText('Record changed');
  await page.reload();
  await expect(main.locator('[data-slot="audit-who"]')).toHaveText(`Chosen: ${name}`);
  await expect(main.getByLabel('From')).toHaveValue(day);
  const top = rowsOf(page).first();
  await expect(top).toContainText(name);
  await top.getByRole('button', { name: /^Details/ }).click();
  const changes = main.getByRole('table', { name: 'Changes' });
  await expect(changes.getByRole('row').filter({ hasText: 'Phone' })).toContainText(phone);
  const own = (await top.getAttribute('data-audit')) ?? '';
  await picture(page, 'audit-log');

  // --- The file of the day holds the row.
  const file = await csvOf(page, day);
  expect(file).toContain(phone);
  expect(file).toContain(made.id);
  await expect(main.getByText('The download has started.')).toBeVisible();

  await main.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('dialog')).toContainText('written into the log');
  await picture(page, 'audit-log-export');
  await page.keyboard.press('Escape');

  await main.getByLabel('From').fill('2020-01-01');
  await main.getByLabel('To').fill('2020-01-02');
  await expect(main.getByText('Nothing matches these filters.')).toBeVisible();
  await picture(page, 'audit-log-empty');

  // --- An admin whose role hides the phone: not on the page and not in the file.
  const other: BrowserContext = await browser.newContext();
  try {
    const hidden = await other.newPage();
    await signIn(hidden, 'branch@nordic.test', NORDIC);
    // A file before this one may have used the member less than 30 s ago.
    await expect
      .poll(
        async () => {
          await hidden.goto(`http://${NORDIC}/settings/audit-log?action=record.update&from=${day}`);
          const row = rowsOf(hidden).first();
          await expect(row.or(hidden.getByText('Page not found'))).toBeVisible();
          return row.count();
        },
        { timeout: 45_000 },
      )
      .toBe(1);
    // The same row whose details named the phone above.
    await expect(rowsOf(hidden).first()).toHaveAttribute('data-audit', own);
    await rowsOf(hidden)
      .first()
      .getByRole('button', { name: /^Details/ })
      .click();
    // The opened details, not the log's next row: an earlier change of the same day may stand there.
    const shown = hidden.getByRole('main').locator('tbody tr[data-audit] + tr:not([data-audit])');
    await expect(shown).toBeVisible();
    await expect(shown).not.toContainText('Phone');
    await expect(hidden.getByRole('main')).not.toContainText(phone);
    const cut = await csvOf(hidden, day);
    expect(cut).toContain(made.id);
    expect(cut).not.toContain(phone);
    expect(cut).not.toContain(COMPANY_PHONE);
  } finally {
    await other.close();
  }
});
