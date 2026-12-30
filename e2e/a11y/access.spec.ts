// Accessibility scans of the access screens of track TUI02, in the default language and in the
// right-to-left test language. See e2e/a11y/scan.ts. Step TUI02S04b: the form with the open unit
// picker, and the list filtered by a unit. Step TUI02S06: the field form with units and with tags.
// Step TUI02S08a: the role editor with tag rules, the fields and the named actions open.
// Step TUI02S08b: a refused role in the role editor, and the dialog of a member's roles with a refusal.
import { expect, type Page, test } from '@playwright/test';
import { signIn } from '../helpers';
import {
  COMPANY_PHONE,
  NORDIC,
  reachSetup,
  tagField,
  type UnitSetup,
  unitSetup,
} from '../unit-field';
import { scanBoth } from './scan';

let setup: UnitSetup | undefined;
test.afterEach(async () => {
  await setup?.restore();
  setup = undefined;
});

test('the unit picker in the form and in the filter of the list', async ({ page }) => {
  test.setTimeout(240_000);
  const s = await unitSetup();
  setup = s;
  await signIn(page, 'admin@nordic.test', NORDIC);

  await page.goto(`http://${NORDIC}/p/${s.pages.create}`);
  const form = page.getByRole('main').locator('[data-slot="form-block"]');
  await form.getByRole('combobox', { name: 'Unit' }).focus();
  await expect(form.getByRole('listbox')).toBeVisible();
  await scanBoth(page, 'form with the open unit picker');
  // The language was changed without moving the focus, so the list was open for both scans.
  await expect(form.getByRole('listbox')).toBeVisible();

  await page.goto(`http://${NORDIC}/p/${s.pages.list}`);
  const list = page.getByRole('main').locator('[data-slot="list-block"]');
  await list.getByRole('button', { name: 'Filter' }).click();
  await list.getByRole('button', { name: 'Add condition' }).click();
  await list.locator('select.rule-fields').selectOption(s.fieldId);
  await list.locator('select.rule-operators').selectOption('eq');
  await list.getByRole('combobox', { name: 'Value' }).focus();
  await expect(list.getByRole('listbox')).toBeVisible();
  await scanBoth(page, 'list filtered by a unit');
});

test('the field form with a unit field and with tags', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, 'admin@nordic.test', NORDIC);
  await page.goto(`http://${NORDIC}/builder`);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Data', exact: true })
    .click();
  await page.locator('[data-slot="type-list"] [data-type-key="company"]').click();
  await page.getByRole('button', { name: 'Add a field' }).click();
  // Nothing is added: the form is only filled, so the draft stays as it was.
  const form = page.locator('[data-slot="field-form"]');
  await form.getByLabel('Text in en').fill('Branch');
  await form.getByLabel('Type', { exact: true }).selectOption('orgUnit');
  await form.getByLabel("A new record starts with the creator's unit").check();
  await form.getByLabel('Personal data').check();
  await form.getByLabel('Add a tag').fill('Salary data');
  await form.getByLabel('Add a tag').press('Enter');
  await expect(form.getByRole('button', { name: 'Remove tag salary_data' })).toBeVisible();
  await scanBoth(page, 'field form with units and tags');
});

test('the role editor with a reach, an open condition and a kept rule', async ({ page }) => {
  test.setTimeout(240_000);
  const s = await reachSetup(false);
  try {
    await signIn(page, 'admin@nordic.test', NORDIC);
    await page.goto(`http://${NORDIC}/builder`);
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Roles', exact: true })
      .click();
    await page
      .locator('[data-slot="role-list"]')
      .getByRole('button', { name: s.kept.name })
      .click();
    const work = page.locator('[data-slot="role-work"]');
    const companies = work.locator('[data-slot="role-type"][data-type-key="company"]');
    await companies
      .getByRole('combobox', { name: 'Read: Companies' })
      .selectOption({ label: 'Records of my units and the units below' });
    await companies
      .getByRole('combobox', { name: 'Update: Companies' })
      .selectOption({ label: 'Records that match a condition' });
    await companies.getByRole('button', { name: 'Add condition' }).click();
    const contacts = work.locator('[data-slot="role-type"][data-type-key="contact"]');
    await contacts
      .getByRole('combobox', { name: 'Delete: Contacts' })
      .selectOption({ label: 'Records linked through a field' });
    await contacts.getByRole('checkbox').first().check();
    await expect(work.locator('[data-slot="role-kept"]')).toBeVisible();
    await scanBoth(page, 'role editor with reach, an open condition and a kept rule');
  } finally {
    await s.restore();
  }
});

test('the role editor with tag rules and the named actions open', async ({ page }) => {
  test.setTimeout(240_000);
  const s = await reachSetup(false);
  try {
    await tagField(s.admin, COMPANY_PHONE, ['personal']);
    await signIn(page, 'admin@nordic.test', NORDIC);
    await page.goto(`http://${NORDIC}/builder`);
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Roles', exact: true })
      .click();
    await page
      .locator('[data-slot="role-list"]')
      .getByRole('button', { name: s.role.name })
      .click();
    const work = page.locator('[data-slot="role-work"]');
    const companies = work.locator('[data-slot="role-type"][data-type-key="company"]');
    await companies
      .getByRole('combobox', { name: 'Read: Companies' })
      .selectOption({ label: 'Every record' });
    const whole = work.getByLabel('Tag Personal data in every record type');
    await whole.selectOption('hidden');
    await companies.getByRole('button', { name: /^Fields/ }).click();
    await expect(companies.locator('[data-field-key="phone"]')).toContainText(
      'Hidden by the tag Personal data',
    );
    await companies.getByRole('button', { name: /^Export and other actions/ }).click();
    await companies
      .getByRole('combobox', { name: 'Export (CSV and PDF): Companies' })
      .selectOption({ label: 'Not allowed' });
    // Last, since any other change of the role takes the question away.
    await whole.selectOption('');
    await expect(work.locator('[data-slot="role-tag-opens"]')).toBeVisible();
    await scanBoth(page, 'role editor with tag rules, fields and named actions');
  } finally {
    await s.restore();
  }
});

/** The server's refusal of `procedure`, without the roles it takes: access-rules.spec.ts has those. */
const refuse = (page: Page, procedure: string, path: string) =>
  page.route(`**/api/rpc/${procedure}`, (route) =>
    route.fulfill({
      status: 422,
      json: {
        json: {
          defined: true,
          code: 'VALIDATION',
          status: 422,
          message: 'Invalid input',
          data: { issues: [{ path, code: 'exceeds_own_rights' }] },
        },
      },
    }),
  );

test('a refused role in the role editor, and a refused choice of roles', async ({ page }) => {
  test.setTimeout(240_000);
  const s = await reachSetup(false);
  try {
    await refuse(page, 'builder/publish', `objects.${s.role.id}`);
    await refuse(page, 'members/setRoles', 'roleIds.0190f200-0000-7000-8000-000000002001');
    await signIn(page, 'admin@nordic.test', NORDIC);
    await page.goto(`http://${NORDIC}/builder`);
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
      .locator('[data-slot="roles-refused"]')
      .getByRole('button', { name: `Open ${s.role.name}` })
      .click();
    await expect(page.locator('[data-slot="role-refusal"]')).toBeVisible();
    await scanBoth(page, 'role editor with a refused role');

    await page.goto(`http://${NORDIC}/settings/members`);
    await page
      .locator('[data-member="viewer@nordic.test"]')
      .getByRole('button', { name: 'Change roles' })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('checkbox', { name: 'Admin', exact: true }).click();
    await dialog.getByRole('button', { name: 'Save roles' }).click();
    await expect(dialog.locator('[data-slot="role-refused"]')).toBeVisible();
    await scanBoth(page, 'members dialog with a refused role');
  } finally {
    await s.restore();
  }
});
