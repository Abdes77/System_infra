// Navigation, record types and fields in the builder, on acme: the admin adds a number field
// "Employees" to the template's companies and a column for it to the companies list, publishes,
// creates a company with a value and filters the list on it; then creates the record type
// "Project" with two fields, a list page and a navigation item for it, publishes and creates a
// project. The tenant is put back to the version it had.
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');

type Draft = { draft: { open: boolean; rev: number } };
type Resolved = {
  config: {
    pages: { id: string; key: string; title: Record<string, string> }[];
    recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
    navigation: { key: string; label: Record<string, string>; pageId?: string }[];
  };
};

let admin: ApiSession | undefined;
let publishedBefore: number | undefined;
/** Records the test made on acme's seeded types: removed again, so the ten per type hold. */
let made: { typeId: string; id: string }[] = [];

test.afterEach(async () => {
  if (!admin) return;
  for (const { typeId, id } of made) {
    const found = await admin.call('records.get', { typeId, id });
    if (found.status === 200 && found.data) {
      await admin.call('records.remove', { typeId, id, expectedVersion: found.data.version });
    }
  }
  made = [];
  // Back to what acme had: no open draft, and the version before the test's publishes.
  const draft = (await admin.call('builder.draftGet')).data as Draft;
  if (draft.draft.open) await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
  const versions = (await admin.call('builder.versions')).data.versions as { version: number }[];
  if (publishedBefore !== undefined && (versions[0]?.version ?? 0) > publishedBefore) {
    await admin.call('builder.rollback', { toVersion: publishedBefore });
  }
  admin = undefined;
});

const resolved = async (page: Page): Promise<Resolved['config']> =>
  ((await call(page, ACME, 'config.resolved')).data as Resolved).config;

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

const publish = async (page: Page) => {
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
};

test('admin adds a field to a template record type and a column for it, and filters on it', async ({
  page,
}) => {
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  publishedBefore = (
    (await session.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version;

  await signIn(page, 'admin@acme.test', ACME);
  const before = await resolved(page);
  const company = before.recordTypes.find((t) => t.key === 'company');
  const companyName = company?.fields.find((f) => f.key === 'name')?.id as string;
  const companiesPage = before.pages.find((p) => p.key === 'company_list')?.id as string;

  await page.goto(`http://${ACME}/builder`);

  // --- A number field "Employees" on the template's record type "company".
  await tab(page, 'Data').click();
  await page.locator('[data-slot="type-list"] [data-type-key="company"]').click();
  await page.getByRole('button', { name: 'Add a field' }).click();
  const fieldForm = page.locator('[data-slot="field-form"]');
  await fieldForm.getByLabel('Text in en').fill('Employees');
  await expect(fieldForm.getByLabel('Short key')).toHaveValue('employees');
  await fieldForm.getByLabel('Type', { exact: true }).selectOption('number');
  await fieldForm.getByRole('button', { name: 'Add field' }).click();
  const row = page.locator('[data-slot="field-row"][data-field-key="x_employees"]');
  await expect(row).toBeVisible();
  await expect(row).toContainText('Number');

  // --- A column for it in the companies list (page editor, list block settings).
  await tab(page, 'Pages').click();
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Companies' }).click();
  await expect(page.locator('[data-slot="block-panel"]')).toBeVisible();
  const columns = page
    .locator('[data-slot="block-panel"] fieldset')
    .filter({ has: page.locator('legend', { hasText: /^Columns$/ }) })
    .first();
  await columns.getByRole('button', { name: 'Add', exact: true }).last().click();
  await columns.getByLabel('Field', { exact: true }).last().selectOption({ label: 'Employees' });
  await publish(page);

  // The app uses the field and the column at once: the list has the column, the API takes a value.
  const published = await resolved(page);
  const employees = published.recordTypes
    .find((t) => t.key === 'company')
    ?.fields.find((f) => f.key === 'x_employees')?.id as string;
  expect(employees).toBeTruthy();
  const name = unique('Acme Works');
  const created = await call(page, ACME, 'records.create', {
    typeId: company?.id,
    values: { [companyName]: name, [employees]: 4321 },
  });
  expect(created.status).toBe(200);
  made.push({ typeId: company?.id as string, id: created.data.id });

  await page.goto(`http://${ACME}/p/${companiesPage}`);
  const list = page.getByRole('main').locator('[data-slot="list-block"]');
  await expect(list.locator(`th[data-column="${employees}"]`)).toBeVisible();
  await list.getByRole('button', { name: 'Filter' }).click();
  await list.getByRole('button', { name: 'Add condition' }).click();
  await list.locator('select.rule-fields').selectOption(employees);
  await list.locator('select.rule-operators').selectOption('eq');
  await list.locator('input.rule-value').fill('4321');
  const rows = list.locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows.first().locator(`td[data-column="${companyName}"]`)).toHaveText(name);
  await expect(rows.first().locator(`td[data-column="${employees}"]`)).toHaveText('4,321');
});

test('admin creates a record type with two fields, a list page and a navigation item', async ({
  page,
}) => {
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  publishedBefore = (
    (await session.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version;

  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/builder`);
  const suffix = unique('p')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const typeName = `Project ${suffix}`;
  const plural = `Projects ${suffix}`;

  // --- The record type "Project": a label, a short key, then two fields.
  await tab(page, 'Data').click();
  await page.getByRole('button', { name: 'New record type' }).click();
  const typeForm = page.locator('[data-slot="type-form"]');
  await typeForm.getByLabel('Text in en').first().fill(typeName);
  await typeForm.getByLabel('Text in en').last().fill(plural);
  const typeKey = `x_project_${suffix}`.slice(0, 40);
  await typeForm.getByLabel('Short key').fill(typeKey.slice(2));
  await typeForm.getByRole('button', { name: 'Create record type' }).click();
  const work = page.locator('[data-slot="type-work"]');
  await expect(work).toHaveAttribute('data-type-key', typeKey);

  const addField = async (label: string, type: string) => {
    await work.getByRole('button', { name: 'Add a field' }).click();
    const form = page.locator('[data-slot="field-form"]');
    await form.getByLabel('Text in en').fill(label);
    await form.getByLabel('Type', { exact: true }).selectOption(type);
    await form.getByRole('button', { name: 'Add field' }).click();
    await expect(work.locator(`[data-slot="field-row"]`).filter({ hasText: label })).toBeVisible();
  };
  await addField('Title', 'text');
  await addField('Budget', 'number');

  // --- Its pages, and a navigation item for the list.
  await work.getByRole('button', { name: 'Create list and form pages' }).click();
  await tab(page, 'Navigation').click();
  const add = page.locator('[data-slot="nav-add"]');
  await add.getByLabel('Page', { exact: true }).selectOption({ label: plural });
  await add.getByRole('button', { name: 'Add item' }).click();
  const item = page.locator('[data-slot="nav-row"]').filter({ hasText: plural });
  await expect(item).toBeVisible();
  await publish(page);

  // --- The app uses the type at once: the item is in the sidebar, the list opens, a project is made.
  const config = await resolved(page);
  const type = config.recordTypes.find((t) => t.key === typeKey);
  expect(type?.fields.map((f) => f.key).sort()).toHaveLength(2);
  const title = type?.fields.find((f) => f.key.includes('title'))?.id as string;
  const budget = type?.fields.find((f) => f.key.includes('budget'))?.id as string;
  expect(config.navigation.some((n) => n.label.en === plural)).toBe(true);

  await page.goto(`http://${ACME}/`);
  await page.getByRole('link', { name: plural }).click();
  // `/` led to Today, which has lists of its own: the next page is open once the address names it.
  const listPage = config.navigation.find((n) => n.label.en === plural)?.pageId;
  await expect(page).toHaveURL(`http://${ACME}/p/${listPage}`);
  const list = page.getByRole('main').locator('[data-slot="list-block"]');
  await expect(list).toBeVisible();
  await expect(list.locator('tbody tr')).toHaveCount(0);

  // New record: the form page, then the list shows it.
  const projectName = unique('Launch');
  await page.getByRole('main').getByRole('button', { name: 'New record' }).click();
  await page.locator(`[data-field="${title}"] input`).fill(projectName);
  await page.locator(`[data-field="${budget}"] input`).fill('900');
  await page.getByRole('button', { name: 'Save' }).click();
  // Saving leads back to the list, which now shows the project.
  await expect(
    page
      .getByRole('main')
      .locator('[data-slot="list-block"] tbody tr')
      .filter({ hasText: projectName }),
  ).toBeVisible();
  const stored = await call(page, ACME, 'records.list', { typeId: type?.id });
  expect(stored.status).toBe(200);
  expect(stored.data.rows.map((r: { values: Record<string, unknown> }) => r.values[title])).toEqual(
    [projectName],
  );
  expect(stored.data.rows[0].values[budget]).toBe(900);
});
