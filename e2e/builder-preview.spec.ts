// The preview is read-only (T04S03, configuration.md §8.3): on acme, the admin opens the page
// "New company" in the builder's preview. The bar shows the read-only mark; saving a company from
// inside the preview is refused and stores nothing. With "Live actions" switched on the same save
// stores the company. The switch is off again when the preview opens the next time.
// "View as" (T04S04): the admin views the deal list as the viewer; the amount of a deal, which
// the viewer may not see, is absent, and a write as the viewer is refused although the admin may
// write.
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const COMPANY = '0190f200-0000-7000-8000-000000000101';
const COMPANY_NAME = '0190f200-0000-7000-8000-000000011101';
const DEAL = '0190f200-0000-7000-8000-000000000103';
const DEAL_NAME = '0190f200-0000-7000-8000-000000011301';
const DEAL_AMOUNT = '0190f200-0000-7000-8000-000000011304';
const DEAL_STAGE = '0190f200-0000-7000-8000-000000011305';
const VIEWER_ROLE = '0190f200-0000-7000-8000-000000002003';

type Draft = { draft: { open: boolean; rev: number } };
type Row = { id: string; version: number };

let admin: ApiSession | undefined;
const created: Row[] = [];
const createdDeals: Row[] = [];

test.afterEach(async () => {
  if (!admin) return;
  for (const row of created.splice(0)) {
    await admin.call('records.remove', {
      typeId: COMPANY,
      id: row.id,
      expectedVersion: row.version,
    });
  }
  for (const row of createdDeals.splice(0)) {
    await admin.call('records.remove', { typeId: DEAL, id: row.id, expectedVersion: row.version });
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

/** A record write from the browser with the preview headers: the status of `records.create`. */
async function createInPreview(page: Page, headers: Record<string, string>, name: string) {
  return page.evaluate(
    async ({ headers, body }) => {
      const res = await fetch('/api/rpc/records/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ json: body }),
      });
      return res.status;
    },
    { headers, body: { typeId: COMPANY, values: { [COMPANY_NAME]: name } } },
  );
}

test('view as the viewer: the hidden amount is absent and a write is refused', async ({ page }) => {
  test.setTimeout(120_000);
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  // A deal with a recognisable amount, which the viewer may not see.
  const name = unique('View as');
  const deal = await session.call('records.create', {
    typeId: DEAL,
    values: {
      [DEAL_NAME]: name,
      [DEAL_STAGE]: 'proposal',
      [DEAL_AMOUNT]: { amount: 98765432, currency: 'EUR' },
    },
  });
  expect(deal.status).toBe(200);
  createdDeals.push(deal.data as Row);
  const amount = /987,654\.32/;

  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/builder`);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Pages', exact: true })
    .click();
  await page.locator('[data-slot="page-list"] [data-page-key="deal_list"]').click();
  await page.getByRole('button', { name: 'Preview' }).click();

  // The admin's own preview shows the amount.
  const preview = page.locator('[data-slot="preview-page"]');
  const row = preview.getByRole('row', { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await expect(row).toContainText(amount);

  // View as the viewer: the mark names the role, live actions are off and disabled.
  const bar = page.locator('[data-slot="preview-bar"]');
  const viewAs = page.getByRole('group', { name: 'View as' });
  await viewAs.getByRole('combobox').fill('viewer');
  await viewAs.getByRole('option', { name: /^\s*Viewer/ }).click();
  await expect(bar.locator('[data-slot="preview-viewing-as"]')).toHaveText('Viewing as: Viewer');
  const live = bar.getByRole('switch', { name: 'Live actions' });
  await expect(live).toBeDisabled();
  await expect(live).not.toBeChecked();
  await expect(bar.locator('[data-slot="preview-read-only"]')).toBeVisible();
  await expect(preview).toHaveAttribute('data-preview-roles', VIEWER_ROLE);
  await expect(row).toBeVisible();
  await expect(preview).not.toContainText(amount);

  // A write as the viewer is refused, also with live actions asked for; the admin may write.
  const asViewer = { 'x-config-preview-roles': VIEWER_ROLE };
  const refused = unique('View as refused');
  expect(await createInPreview(page, { 'x-config-preview': '1', ...asViewer }, refused)).toBe(403);
  expect(await createInPreview(page, { 'x-config-preview': 'live', ...asViewer }, refused)).toBe(
    403,
  );
  expect(await companiesNamed(session, refused)).toHaveLength(0);
  const allowed = unique('View as allowed');
  expect(await createInPreview(page, {}, allowed)).toBe(200);
  const rows = await companiesNamed(session, allowed);
  created.push(...rows);
  expect(rows).toHaveLength(1);

  // Removed again, the admin's own preview again.
  await viewAs.getByRole('button', { name: 'Remove Viewer' }).click();
  await expect(bar.locator('[data-slot="preview-viewing-as"]')).toHaveCount(0);
  await expect(live).toBeEnabled();
  await expect(row).toContainText(amount);
});
