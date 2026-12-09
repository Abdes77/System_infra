// The form and detail blocks on the gallery pages `Form`, `New item` and `Detail`
// (e2e/fixtures/gallery): create with required-field validation, edit with only the changed
// fields, read the record in the detail view, and a save on an outdated version in a second
// browser context, which shows the conflict message and overwrites nothing.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from './helpers';

const GALLERY = tenantHost('gallery');

type Field = { id: string; key: string };
type Setup = {
  pages: { form: string; formNew: string; detail: string };
  typeId: string;
  field: (key: string) => string;
};

/** Page ids and field ids by key, read from the resolved configuration. */
async function setup(page: Page): Promise<Setup> {
  await signIn(page, 'admin@gallery.test', GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const pageId = (key: string) =>
    data.config.pages.find((p: { key: string }) => p.key === key).id as string;
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string) => (item.fields as Field[]).find((f) => f.key === key)?.id as string;
  return {
    pages: { form: pageId('x_form'), formNew: pageId('x_form_new'), detail: pageId('x_detail') },
    typeId: item.id,
    field,
  };
}

const block = (page: Page) => page.getByRole('main').locator('[data-slot="form-block"]');
const control = (page: Page, fieldId: string) =>
  block(page).locator(`[data-field="${fieldId}"]`).locator('input, select, textarea').first();

/** The stored values of the items with this title. */
async function find(page: Page, s: Setup, title: string) {
  const r = await call(page, GALLERY, 'records.list', {
    typeId: s.typeId,
    filter: {
      v: 1,
      root: { op: 'eq', left: { field: s.field('x_title') }, right: { value: title } },
    },
  });
  return r.data.rows as { id: string; version: number; values: Record<string, unknown> }[];
}

test('form: a new item needs its title, then it is created and the form is empty again', async ({
  page,
}) => {
  const s = await setup(page);
  const [title, quantity, status] = [
    s.field('x_title'),
    s.field('x_quantity'),
    s.field('x_status'),
  ];
  const name = unique('created');
  await page.goto(`http://${GALLERY}/p/${s.pages.formNew}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('New item');
  await expect(block(page)).toHaveAttribute('data-mode', 'create');

  // The title is required: nothing is sent and the field says so.
  await control(page, quantity).fill('5');
  await block(page).getByRole('button', { name: 'Save' }).click();
  await expect(
    block(page).locator(`[data-field="${title}"] [data-slot="field-required"]`),
  ).toHaveText('This field is required.');
  expect(await find(page, s, name)).toHaveLength(0);

  await control(page, title).fill(name);
  await control(page, status).selectOption('open');
  await block(page).getByRole('button', { name: 'Save' }).click();
  await expect(block(page).locator('[data-slot="form-saved"]')).toHaveText('Saved.');
  await expect(control(page, title)).toHaveValue('');
  await expect(control(page, quantity)).toHaveValue('');

  const stored = await find(page, s, name);
  expect(stored).toHaveLength(1);
  expect(stored[0]?.values).toMatchObject({ [title]: name, [quantity]: 5, [status]: 'open' });
});

test('form: an item is edited, only the changed field is sent, and the detail shows it', async ({
  page,
}) => {
  const s = await setup(page);
  const [title, quantity] = [s.field('x_title'), s.field('x_quantity')];
  const name = unique('edited');
  const made = await call(page, GALLERY, 'records.create', {
    typeId: s.typeId,
    values: { [title]: name, [quantity]: 1 },
  });
  expect(made.status).toBe(200);
  const id = made.data.id as string;

  // Nothing is changed yet, so there is nothing to save; one edit sends that field alone.
  await page.goto(`http://${GALLERY}/p/${s.pages.form}?item=${id}`);
  await expect(control(page, title)).toHaveValue(name);
  const save = block(page).getByRole('button', { name: 'Save' });
  await expect(save).toBeDisabled();
  await control(page, quantity).fill('42');
  await save.click();
  await expect(block(page).locator('[data-slot="form-saved"]')).toHaveText('Saved.');
  const [stored] = await find(page, s, name);
  expect(stored?.values[quantity]).toBe(42);
  expect(stored?.version).toBe(2);

  // The detail view shows the record, and its edit button opens the form in the drawer.
  await page.goto(`http://${GALLERY}/p/${s.pages.detail}?item=${id}`);
  const detail = page.getByRole('main').locator('[data-slot="detail-block"]');
  await expect(detail.locator(`[data-field="${title}"] dd`)).toHaveText(name);
  await expect(detail.locator(`[data-field="${quantity}"] dd`)).toHaveText('42');
  await detail.getByRole('button', { name: 'Edit' }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]drawer=${s.pages.form}(&|$)`));
  const drawer = page.locator('[data-slot="drawer-page"] [data-slot="form-block"]');
  await expect(drawer.locator(`[data-field="${title}"]`).locator('input')).toHaveValue(name);
});

test('form: a save on an outdated version shows the conflict and overwrites nothing', async ({
  browser,
}) => {
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext();
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();
  const s = await setup(first);
  await signIn(second, 'admin@gallery.test', GALLERY);
  const [title, quantity] = [s.field('x_title'), s.field('x_quantity')];
  const name = unique('conflict');
  const made = await call(first, GALLERY, 'records.create', {
    typeId: s.typeId,
    values: { [title]: name, [quantity]: 1 },
  });
  const id = made.data.id as string;
  const url = `http://${GALLERY}/p/${s.pages.form}?item=${id}`;

  // Both contexts open the same version of the record.
  await first.goto(url);
  await second.goto(url);
  await expect(control(first, title)).toHaveValue(name);
  await expect(control(second, title)).toHaveValue(name);

  // The first saves.
  await control(first, title).fill(`${name} first`);
  await block(first).getByRole('button', { name: 'Save' }).click();
  await expect(block(first).locator('[data-slot="form-saved"]')).toBeVisible();

  // The second saves on the old version: a conflict, its input stays, the field is marked.
  await control(second, title).fill(`${name} second`);
  await control(second, quantity).fill('9');
  await block(second).getByRole('button', { name: 'Save' }).click();
  const conflict = block(second).locator('[data-slot="form-conflict"]');
  await expect(conflict).toContainText('Someone else changed this record');
  await expect(control(second, title)).toHaveValue(`${name} second`);
  await expect(control(second, quantity)).toHaveValue('9');
  await expect(block(second).locator(`[data-field="${title}"]`)).toHaveAttribute(
    'data-conflict',
    '',
  );
  await expect(
    block(second).locator(`[data-field="${title}"] [data-slot="field-differs"]`),
  ).toBeVisible();
  await expect(block(second).getByRole('button', { name: 'Save' })).toBeDisabled();

  // The first value is still stored; nothing of the second save was written.
  const read = await call(first, GALLERY, 'records.get', { typeId: s.typeId, id });
  expect(read.data.values[title]).toBe(`${name} first`);
  expect(read.data.values[quantity]).toBe(1);

  // Reload shows what is stored, and a new edit is based on it.
  await conflict.getByRole('button', { name: 'Reload' }).click();
  await expect(conflict).toHaveCount(0);
  await expect(control(second, title)).toHaveValue(`${name} first`);
  await control(second, quantity).fill('9');
  await block(second).getByRole('button', { name: 'Save' }).click();
  await expect(block(second).locator('[data-slot="form-saved"]')).toBeVisible();
  const after = await call(first, GALLERY, 'records.get', { typeId: s.typeId, id });
  expect(after.data.values[title]).toBe(`${name} first`);
  expect(after.data.values[quantity]).toBe(9);

  await firstContext.close();
  await secondContext.close();
});
