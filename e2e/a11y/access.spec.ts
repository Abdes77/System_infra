// Accessibility scans of the access screens of track TUI02, in the default language and in the
// right-to-left test language. See e2e/a11y/scan.ts. Step TUI02S04b: the form with the open unit
// picker, and the list filtered by a unit. Step TUI02S06: the field form with units and with tags.
// Steps TUI02S07b and S08a: the role editor with a reach, an open condition, a kept rule, tag rules,
// the fields, the named actions and a refused role, opened together and scanned once.
// Step TUI02S08b: the refused role, and the dialog of a member's roles with a refusal.
// Step TUI02S13: the network page with a list, and with the warning before a change.
// Step TUI02S14: the audit log with an open detail, and the export dialog.
// Step TUI02S11a: "Check access" of a person with two roles, and the list of who can see a record.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn } from '../helpers';
import {
  COMPANY_PHONE,
  NORDIC,
  ok,
  putBack,
  reachSetup,
  signInAdmin,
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
  await signInAdmin(page);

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

test('the builder: the field form, the role editor with a refused role; and the roles of a member', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const s = await reachSetup(false);
  try {
    await tagField(s.admin, COMPANY_PHONE, ['personal']);
    await refuse(page, 'builder/publish', `objects.${s.kept.id}`);
    await refuse(page, 'members/setRoles', 'roleIds.0190f200-0000-7000-8000-000000002001');
    await signInAdmin(page);
    await page.goto(`http://${NORDIC}/builder`);

    // --- The field form.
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

    // --- The role editor, with every part open and the role refused.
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
    const contacts = work.locator('[data-slot="role-type"][data-type-key="contact"]');
    await contacts
      .getByRole('combobox', { name: 'Delete: Contacts' })
      .selectOption({ label: 'Records linked through a field' });
    await contacts.getByRole('checkbox').first().check();
    await expect(work.locator('[data-slot="role-kept"]')).toBeVisible();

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
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
      .locator('[data-slot="roles-refused"]')
      .getByRole('button', { name: `Open ${s.kept.name}` })
      .click();
    // What follows is not stored, so the refusal stays beside it.
    await companies
      .getByRole('combobox', { name: 'Update: Companies' })
      .selectOption({ label: 'Records that match a condition' });
    await companies.getByRole('button', { name: 'Add condition' }).click();
    // Last, since any other change of the role takes the question away.
    await whole.selectOption('');
    await expect(work.locator('[data-slot="role-tag-opens"]')).toBeVisible();
    await expect(companies).toContainText('Not stored yet: finish the condition.');
    await expect(page.locator('[data-slot="role-refusal"]')).toBeVisible();
    await scanBoth(page, 'role editor with every part open and the role refused');

    // --- The dialog of a member's roles, refused.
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

test('the network page: a list, and the warning before a change', async ({ page }) => {
  test.setTimeout(120_000);
  // The development stack sets no address of its own, and a saved list holds the own one.
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.7' });
  await signIn(page, 'admin@nordic.test', NORDIC);
  const set = async (cidrs: string[]) => {
    const read = (await call(page, NORDIC, 'signin.networkGet')).data;
    const done = await call(page, NORDIC, 'signin.networkSet', {
      cidrs,
      ...(read.active ? { version: read.version } : {}),
    });
    expect(done.status).toBe(200);
  };
  try {
    await set(['203.0.113.0/24', '198.51.100.7/32']);
    await page.goto(`http://${NORDIC}/settings/network`);
    const main = page.getByRole('main');
    await expect(main.getByLabel('Range 2', { exact: true })).toBeVisible();
    await scanBoth(page, 'network page with a list');

    await main.getByRole('button', { name: 'Remove range 2' }).click();
    await main.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toContainText('From the next minute on');
    await scanBoth(page, 'network page with the warning');
  } finally {
    await set([]);
    expect((await call(page, NORDIC, 'signin.networkGet')).data).toMatchObject({ active: false });
  }
});

test('check access of a person with two roles, and who can see a record', async ({ page }) => {
  test.setTimeout(120_000);
  const s = await reachSetup(true);
  const undo: (() => Promise<unknown>)[] = [s.restore];
  try {
    const VIEWER = '0190f200-0000-7000-8000-000000002003';
    const person = (await ok(s.admin, 'members.list')).members.find(
      (m: { email: string }) => m.email === 'viewer@nordic.test',
    );
    await ok(s.admin, 'members.setRoles', {
      userId: person.userId,
      roleIds: [s.kept.id, VIEWER],
    });
    undo.push(() =>
      ok(s.admin, 'members.setRoles', { userId: person.userId, roleIds: person.roleIds }),
    );
    // The server keeps a member's roles for 30 s from their first request.
    await expect
      .poll(
        async () =>
          (await ok(s.admin, 'access.explain', { userId: person.userId, typeId: s.kept.typeId }))
            .roles.length,
        { timeout: 35_000 },
      )
      .toBe(2);
    const contact = (await ok(s.admin, 'records.list', { typeId: s.kept.typeId })).rows[0].id;

    await signInAdmin(page);
    const address = `http://${NORDIC}/settings/access-explain`;
    await page.goto(`${address}?member=${person.userId}&type=${s.kept.typeId}`);
    const main = page.getByRole('main');
    await expect(main.locator(`[data-role="${s.kept.id}"]`)).toContainText('linked through');
    await expect(main.locator(`[data-role="${VIEWER}"]`)).toBeVisible();
    await scanBoth(page, 'check access of a person with two roles');

    await page.goto(`${address}?type=${s.kept.typeId}&record=${contact}`);
    await expect(main.locator(`tr[data-viewer="${person.userId}"]`)).toContainText('Can see it');
    await expect(main.locator('[data-slot="access-rules"]')).toBeVisible();
    await scanBoth(page, 'who can see a record');
  } finally {
    await putBack(undo);
  }
});

test('the audit log: an open detail, and the export', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin@nordic.test', NORDIC);
  await page.goto(`http://${NORDIC}/settings/audit-log`);
  const main = page.getByRole('main');
  await main.locator('tbody tr[data-audit]').first().getByRole('button').click();
  await expect(main.locator('tbody tr[data-audit] + tr:not([data-audit])')).toBeVisible();
  await scanBoth(page, 'audit log with an open detail');

  await main.getByRole('button', { name: 'Export' }).click();
  await expect(page.getByRole('dialog')).toContainText('written into the log');
  await scanBoth(page, 'audit log export dialog');
});
