// The preview is read-only (T04S03, configuration.md §8.3): on acme, the admin opens the page
// "New company" in the builder's preview. The bar shows the read-only mark; saving a company from
// inside the preview is refused and stores nothing. With "Live actions" switched on the same save
// stores the company. The switch is off again when the preview opens the next time.
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, signIn, unique } from './helpers';

const ACME = 'acme.localhost:3000';
const COMPANY = '0190f200-0000-7000-8000-000000000101';
const COMPANY_NAME = '0190f200-0000-7000-8000-000000011101';

type Draft = { draft: { open: boolean; rev: number } };
type Row = { id: string; version: number };

let admin: ApiSession | undefined;
const created: Row[] = [];

test.afterEach(async () => {
  if (!admin) return;
  for (const row of created.splice(0)) {
    await admin.call('records.remove', {
      typeId: COMPANY,
      id: row.id,
      expectedVersion: row.version,
    });
  }
  const draft = (await admin.call('builder.draftGet')).data as Draft;
  if (draft.draft.open) await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
  admin = undefined;
});

/** The companies with this name, read outside the preview. */
async function companiesNamed(session: ApiSession, name: string): Promise<Row[]> {
  const res = await session.call('records.list', {
    typeId: COMPANY,
    filter: { v: 1, root: { op: 'eq', left: { field: COMPANY_NAME }, right: { value: name } } },
  });
  expect(res.status).toBe(200);
  return res.data.rows as Row[];
}

const form = (page: Page) => page.locator('[data-slot="preview-page"] [data-slot="form-block"]');

async function saveCompany(page: Page, name: string): Promise<void> {
  const block = form(page);
  await expect(block).toHaveAttribute('data-mode', 'create');
  const input = block.locator(`[data-field="${COMPANY_NAME}"]`).locator('input').first();
  await input.fill(name);
  await block.getByRole('button', { name: 'Save' }).click();
}

test('the preview is read-only; with live actions a record is stored', async ({ page }) => {
  test.setTimeout(120_000);
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });

  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/builder`);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Pages', exact: true })
    .click();
  await page.locator('[data-slot="page-list"] [data-page-key="company_new"]').click();
  await page.getByRole('button', { name: 'Preview' }).click();

  // Read-only: the mark shows, the switch is off, a save is refused and stores nothing.
  const bar = page.locator('[data-slot="preview-bar"]');
  await expect(bar.locator('[data-slot="preview-read-only"]')).toHaveText(
    'Read-only: saving, changing or deleting a record is refused.',
  );
  const live = bar.getByRole('switch', { name: 'Live actions' });
  await expect(live).not.toBeChecked();
  const refused = unique('Preview refused');
  await saveCompany(page, refused);
  await expect(form(page).locator('[data-slot="form-error"]')).toBeVisible();
  await expect(form(page).locator('[data-slot="form-saved"]')).toHaveCount(0);
  expect(await companiesNamed(session, refused)).toHaveLength(0);

  // Live actions: the same save stores the company.
  await live.click();
  await expect(live).toBeChecked();
  await expect(bar.locator('[data-slot="preview-live"]')).toBeVisible();
  await expect(bar.locator('[data-slot="preview-read-only"]')).toHaveCount(0);
  const stored = unique('Preview live');
  await saveCompany(page, stored);
  await expect(form(page).locator('[data-slot="form-saved"]')).toHaveText('Saved.');
  const rows = await companiesNamed(session, stored);
  created.push(...rows);
  expect(rows).toHaveLength(1);
  expect(await companiesNamed(session, refused)).toHaveLength(0);
  // The form's "saved" action opened the new company in a drawer, inside the preview.
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toHaveCount(0);

  // Closed and opened again, the preview is read-only again.
  await page.getByRole('button', { name: 'Back to the editor' }).click();
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(bar.locator('[data-slot="preview-read-only"]')).toBeVisible();
  await expect(bar.getByRole('switch', { name: 'Live actions' })).not.toBeChecked();
});
