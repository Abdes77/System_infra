// Access rules on `nordic` (track TUI02). The unit field (step TUI02S04b): chosen from the tree of
// units by keyboard in the form, read by its name in the detail and the list, filtered by, and
// still read by its name once the unit is archived. The field editor (step TUI02S06): a unit field
// with its default added in the builder, filled with the creator's unit, and a tag on a field with
// what it does to a role whose rules name it. The role editor (steps TUI02S07b and S08a): a reach in
// words, then a tag rule and an export of its own, as a member with the role meets them. Refusals (step
// TUI02S08b): an admin who may do less widens a role, rolls back to a wider one and hands out the
// admin role, and each time the sentence stands at the role.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { picture } from './flow-picture';
import { call, signIn, unique } from './helpers';
import {
  adminSession,
  COMPANY_PHONE,
  NORDIC,
  ok,
  putBack,
  reachSetup,
  signInAdmin,
  tagField,
  unitSetup,
} from './unit-field';

/** What a test has to put back, last first. */
const undo: (() => Promise<unknown>)[] = [];
test.afterEach(() => putBack(undo));

const main = (page: Page) => page.getByRole('main');

/**
 * Waits until the server knows these roles of the member signed in on the page: a file before this one
 * may have asked about them less than 30 s ago. It costs nothing otherwise.
 */
const rolesHold = (page: Page, roleIds: string[]) =>
  expect
    .poll(
      async () => (await call(page, NORDIC, 'me.get')).data.roles?.map((r: { id: string }) => r.id),
      { timeout: 35_000 },
    )
    .toEqual(roleIds);

test('a unit field: choose, read, filter, archive', async ({ page }) => {
  test.setTimeout(240_000);
  const s = await unitSetup();
  undo.push(s.restore);
  const lower = s.lower.name.en;
  const deal = unique('Deal');
  await signInAdmin(page);

  // --- The form: the unit below is chosen by keyboard.
  await page.goto(`http://${NORDIC}/p/${s.pages.create}`);
  const form = main(page).locator('[data-slot="form-block"]');
  await form.getByLabel('Name').fill(deal);
  await form.getByLabel('Stage').selectOption({ index: 1 });
  const box = form.getByRole('combobox', { name: 'Unit' });
  await box.focus();
  await box.pressSequentially(lower);
  await expect(form.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await picture(page, 'unit-field');
  await box.press('Enter');
  await expect(form.locator('[data-slot="unit-selected"]')).toHaveText(lower);
  // Cleared by keyboard: the focus is back on the input, the list stays closed, nothing is sent.
  await form.getByRole('button', { name: 'Clear unit' }).press('Enter');
  await expect(form.locator('[data-slot="unit-selected"]')).toHaveCount(0);
  await expect(box).toBeFocused();
  await expect(form.getByRole('listbox')).toHaveCount(0);
  await box.pressSequentially(lower);
  await box.press('Enter');
  await expect(form.locator('[data-slot="unit-selected"]')).toHaveText(lower);
  await form.getByRole('button', { name: 'Save' }).click();

  // --- The detail, opened by the save, reads the name.
  const value = `[data-field="${s.fieldId}"] [data-slot="field-value"]`;
  await expect(page.locator(`[data-slot="detail-block"] ${value}`)).toHaveText(lower);

  // --- The list: the name in the column, and a filter whose value is chosen from the tree.
  await page.goto(`http://${NORDIC}/p/${s.pages.list}`);
  const list = main(page).locator('[data-slot="list-block"]');
  const row = list.locator('tbody tr').filter({ hasText: deal });
  const cell = row.locator(`td[data-column="${s.fieldId}"]`);
  await expect(cell).toHaveText(lower);
  await list.getByRole('button', { name: 'Filter' }).click();
  await list.getByRole('button', { name: 'Add condition' }).click();
  await list.locator('select.rule-fields').selectOption(s.fieldId);
  await list.locator('select.rule-operators').selectOption('eq');
  const filter = list.getByRole('combobox', { name: 'Value' });
  await filter.pressSequentially(lower);
  await filter.press('Enter');
  await expect(list.locator('tbody tr')).toHaveCount(1);
  await expect(cell).toHaveText(lower);
  await picture(page, 'unit-filter');

  // --- Archived, the unit is still read by its name.
  await s.archive(s.lower);
  await page.reload();
  await expect(cell).toHaveText(`${lower} (archived)`);
});

/** Keeps `selector` at the top through the viewport changes of `picture`, so both widths show it. */
const keepInView = (page: Page, selector: string) =>
  page.evaluate((wanted) => {
    const show = () => document.querySelector(wanted)?.scrollIntoView({ block: 'start' });
    window.addEventListener('resize', show);
    show();
  }, selector);

const COMPANY = '0190f200-0000-7000-8000-000000000101';
/** The name of a company, in the template. */
const COMPANY_NAME = '0190f200-0000-7000-8000-000000011101';

test('the field editor: a unit field with its default, and a tag', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const admin = await adminSession();
  const start = await ok(admin, 'builder.draftGet');
  if (start.draft.open) {
    await ok(admin, 'builder.draftDiscard', { expectedRev: start.draft.rev });
  }
  const before = (await ok(admin, 'builder.versions')).versions[0]?.version as number;
  undo.push(async () => {
    const now = (await ok(admin, 'builder.draftGet')).draft;
    if (now.open) await ok(admin, 'builder.draftDiscard', { expectedRev: now.rev });
    const latest = (await ok(admin, 'builder.versions')).versions[0]?.version as number;
    if (latest > before) await ok(admin, 'builder.rollback', { toVersion: before });
  });

  // The member who creates the company has a primary unit, set before they sign in (30 s cache).
  const unitName = unique('Harbour');
  const unit = await ok(admin, 'org.unitSave', {
    parentId: null,
    kind: 'branch',
    name: { en: unitName },
  });
  const member = await (await browser.newContext()).newPage();
  undo.push(() => member.context().close());
  const userId = (await ok(admin, 'members.list')).members.find(
    (m: { email: string }) => m.email === 'branch@nordic.test',
  ).userId;
  await ok(admin, 'org.membershipSet', {
    userId,
    units: [{ orgUnitId: unit.id, isPrimary: true, includeBelow: false }],
    groupIds: [],
  });
  undo.push(() => ok(admin, 'org.membershipSet', { userId, units: [], groupIds: [] }));

  // --- "Branch" on companies, with the default on, and pages that show every field.
  await signInAdmin(page);
  await page.goto(`http://${NORDIC}/builder`);
  const openCompanies = async () => {
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Data', exact: true })
      .click();
    await page.locator('[data-slot="type-list"] [data-type-key="company"]').click();
  };
  await openCompanies();
  const work = page.locator('[data-slot="type-work"]');
  await work.getByRole('button', { name: 'Add a field' }).click();
  const fieldForm = page.locator('[data-slot="field-form"]');
  await fieldForm.getByLabel('Text in en').fill('Branch');
  const key = unique('branch').replaceAll('-', '_').toLowerCase();
  await fieldForm.getByLabel('Short key').fill(key);
  await fieldForm.getByLabel('Type', { exact: true }).selectOption('orgUnit');
  const preset = fieldForm.getByLabel("A new record starts with the creator's unit");
  await preset.check();
  await keepInView(page, '[data-slot="field-form"]');
  await picture(page, 'field-editor-unit');
  await fieldForm.getByRole('button', { name: 'Add field' }).click();
  await expect(
    work.locator(`[data-field-key="x_${key}"]`).getByRole('cell', { name: 'Unit', exact: true }),
  ).toBeVisible();
  await work.getByRole('button', { name: 'Create list and form pages' }).click();
  // A page opens only from the navigation: the new list gets an item, its form opens from it.
  let listPage: string | undefined;
  await expect
    .poll(async () => {
      const { draft } = await ok(admin, 'builder.draftGet');
      // biome-ignore lint/suspicious/noExplicitAny: a configuration object is read as plain JSON
      const all: any[] = draft.doc.objects;
      listPage = all.find((o) => o.kind === 'page' && o.key === 'x_company_list')?.id;
      return listPage;
    })
    .toBeDefined();
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Navigation', exact: true })
    .click();
  const add = page.locator('[data-slot="nav-add"]');
  await add.getByLabel('Page', { exact: true }).selectOption(listPage as string);
  await add.getByRole('button', { name: 'Add item' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).not.toHaveText('Saving…');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

  // --- The member fills in the name only: the unit is theirs.
  await signIn(member, 'branch@nordic.test', NORDIC);
  const { members } = await ok(admin, 'members.list');
  await rolesHold(
    member,
    members.find((m: { email: string }) => m.email === 'branch@nordic.test').roleIds,
  );
  const { config } = (await call(member, NORDIC, 'config.resolved')).data;
  const company = config.recordTypes.find((t: { id: string }) => t.id === COMPANY);
  const fieldId = (k: string) => company.fields.find((f: { key: string }) => f.key === k).id;
  const pageId = (k: string) => config.pages.find((p: { key: string }) => p.key === k).id;
  // As `rolesHold`, for the unit: a company of the member's own has it, and goes again.
  const unitOf = async () => {
    const { status, data } = await call(member, NORDIC, 'records.create', {
      typeId: COMPANY,
      values: { [fieldId('name')]: unique('Try') },
    });
    if (status !== 200) return `${status}`;
    await ok(admin, 'records.remove', {
      typeId: COMPANY,
      id: data.id,
      expectedVersion: data.version,
    });
    return data.values[fieldId(`x_${key}`)];
  };
  await expect.poll(unitOf, { timeout: 35_000, intervals: [0, 1000, 2000, 4000] }).toBe(unit.id);
  await member.goto(`http://${NORDIC}/p/${pageId('x_company_list')}`);
  const list = member.getByRole('main').locator('[data-slot="list-block"]');
  // The button of the list stands in the page's title row.
  await member.getByRole('main').getByRole('button', { name: 'New record' }).click();
  const name = unique('Company');
  await member.locator(`[data-field="${fieldId('name')}"] input`).fill(name);
  await member.getByRole('button', { name: 'Save' }).click();
  const row = list.locator('tbody tr').filter({ hasText: name });
  await expect(row.locator(`td[data-column="${fieldId(`x_${key}`)}"]`)).toHaveText(unitName);
  const stored = (await call(member, NORDIC, 'records.list', { typeId: COMPANY })).data.rows.find(
    (r: { values: Record<string, unknown> }) => r.values[fieldId('name')] === name,
  );
  undo.push(async () => {
    await ok(admin, 'records.remove', {
      typeId: COMPANY,
      id: stored.id,
      expectedVersion: stored.version,
    });
  });

  // --- A role of the draft hides personal data; tagging "Phone" says so before saving.
  const draft = await ok(admin, 'builder.draftGet');
  // biome-ignore lint/suspicious/noExplicitAny: a configuration object is edited as plain JSON
  const objects: any[] = draft.layers.flatMap((l: any) => l.doc.objects);
  const sales = objects.find((o) => o.kind === 'role' && o.key === 'sales');
  await ok(admin, 'builder.draftApply', {
    expectedRev: draft.draft.rev,
    ops: [
      { op: 'update', id: sales.id, body: { ...sales.body, tagRules: { personal: 'hidden' } } },
    ],
  });
  await page.reload();
  await openCompanies();
  await work.getByRole('button', { name: 'Change field Phone' }).click();
  const tags = fieldForm.locator('[data-slot="field-tags"]');
  await tags.getByLabel('Personal data').check();
  await expect(tags.locator('[data-slot="tag-touches"]')).toHaveText(
    'Sales will no longer see this field.',
  );
  await tags.getByLabel('Add a tag').fill('Salary data');
  await tags.getByLabel('Add a tag').press('Enter');
  await expect(tags.getByRole('button', { name: 'Remove tag salary_data' })).toBeVisible();
  await keepInView(page, '[data-slot="field-tags"]');
  await picture(page, 'field-editor-tags');
  await fieldForm.getByRole('button', { name: 'Save field' }).click();
  await expect(fieldForm).toHaveCount(0);
});

test('the role editor: a reach in words, a condition, and a rule kept as it is', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const s = await reachSetup(true);
  undo.push(s.restore);
  await signInAdmin(page);
  await page.goto(`http://${NORDIC}/builder`);
  const sections = page.getByRole('navigation', { name: 'Sections' });
  await sections.getByRole('button', { name: 'Roles', exact: true }).click();
  const roles = page.locator('[data-slot="role-list"]');
  const work = page.locator('[data-slot="role-work"]');
  const publish = page.getByRole('button', { name: 'Publish' });
  const state = page.locator('[data-slot="draft-state"]');
  const published = async () => {
    await publish.click();
    await expect(state).toHaveText('No unpublished changes');
  };

  // --- Reading companies: the records of my units and the units below.
  await roles.getByRole('button', { name: s.role.name }).click();
  const companies = work.locator('[data-slot="role-type"][data-type-key="company"]');
  const read = companies.getByRole('combobox', { name: 'Read: Companies' });
  await read.selectOption({ label: 'Records of my units and the units below' });
  await expect(companies).toContainText('A new record needs a unit to be seen.');
  await keepInView(page, '[data-slot="role-type"][data-type-key="company"]');
  await picture(page, 'role-reach');
  await published();
  const reach = {
    allow: true,
    when: {
      v: 1,
      root: {
        op: 'in',
        left: { field: s.unitFieldId },
        right: [{ var: 'user.orgUnitsBelow' }],
      },
    },
  };
  expect((await s.roleBody(s.role.id)).rules[COMPANY].read).toEqual(reach);

  // --- A condition: nothing is stored, and publishing waits, until it is finished.
  await work.getByLabel('Text in en').fill(`${s.role.name} two`);
  await expect(publish).toBeEnabled();
  const update = companies.getByRole('combobox', { name: 'Update: Companies' });
  await update.selectOption({ label: 'Records that match a condition' });
  const condition = companies.locator('[data-slot="condition-editor"]');
  await condition.getByRole('button', { name: 'Add condition' }).click();
  await expect(publish).toBeDisabled();
  await expect(companies).toContainText('Not stored yet: finish the condition.');
  expect((await s.roleBody(s.role.id)).rules[COMPANY].update).toBeUndefined();
  await keepInView(page, '[data-slot="condition-editor"]');
  await picture(page, 'role-condition');
  await condition.locator('input.rule-value').fill('Nordic');
  await published();
  expect((await s.roleBody(s.role.id)).rules[COMPANY].update).toMatchObject({
    allow: true,
    when: { v: 1, root: { op: 'eq', right: { value: 'Nordic' } } },
  });

  // --- A rule made elsewhere: in words, and the same after the role is renamed and published.
  await roles.getByRole('button', { name: s.kept.name }).click();
  const kept = work.locator('[data-slot="role-kept"]');
  await expect(kept).toContainText('when the role may change that Company');
  await keepInView(page, '[data-slot="role-type"][data-type-key="contact"]');
  await picture(page, 'role-condition-kept');
  await work.getByLabel('Text in en').fill(`${s.kept.name} renamed`);
  await published();
  const after = await s.roleBody(s.kept.id);
  expect(after.name.en).toBe(`${s.kept.name} renamed`);
  expect(after.rules[s.kept.typeId].update).toStrictEqual(s.kept.rule);
});

test('the role editor: a tag rule hides a field, and exporting is a right of its own', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const VIEWER = '0190f200-0000-7000-8000-000000002003';
  const admin = await adminSession();
  const start = (await ok(admin, 'builder.draftGet')).draft;
  if (start.open) await ok(admin, 'builder.draftDiscard', { expectedRev: start.rev });
  const before = (await ok(admin, 'builder.versions')).versions[0]?.version as number;
  undo.push(async () => {
    const now = (await ok(admin, 'builder.draftGet')).draft;
    if (now.open) await ok(admin, 'builder.draftDiscard', { expectedRev: now.rev });
    const latest = (await ok(admin, 'builder.versions')).versions[0]?.version as number;
    if (latest > before) await ok(admin, 'builder.rollback', { toVersion: before });
  });
  const all = (await ok(admin, 'records.list', { typeId: COMPANY })).rows;
  expect(
    all.some((r: { values: Record<string, unknown> }) => r.values[COMPANY_PHONE] != null),
  ).toBe(true);
  await tagField(admin, COMPANY_PHONE, ['personal']);

  await signInAdmin(page);
  await page.goto(`http://${NORDIC}/builder`);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Roles', exact: true })
    .click();
  await page.locator('[data-slot="role-list"] [data-role-key="viewer"]').click();
  const work = page.locator('[data-slot="role-work"]');
  const companies = work.locator('[data-slot="role-type"][data-type-key="company"]');

  // --- The tag, for every record type; the list of fields says what holds and why.
  await companies.getByRole('button', { name: /^Fields/ }).click();
  const phone = companies.locator('[data-field-key="phone"]');
  await expect(phone).toContainText('Visible');
  const whole = work.getByLabel('Tag Personal data in every record type');
  await whole.selectOption('hidden');
  await expect(phone.locator('[data-slot="role-field-state"]')).toHaveText(
    'Hidden by the tag Personal data',
  );
  // Taking it away names the field first, and "Keep the rule" leaves it.
  await whole.selectOption('');
  const question = work.locator('[data-slot="role-tag-opens"]');
  await expect(question).toContainText('The role will see these fields again: Phone (Companies).');
  await keepInView(page, '[data-slot="role-work"] > section:has([data-slot="role-tags"])');
  await picture(page, 'role-tags');
  await question.getByRole('button', { name: 'Keep the rule' }).click();
  await expect(whole).toBeFocused();
  await expect(whole).toHaveValue('hidden');

  // --- Exporting companies: not allowed, while reading stays.
  await companies.getByRole('button', { name: /^Fields/ }).click();
  await companies.getByRole('button', { name: /^Export and other actions/ }).click();
  const exporting = companies.getByRole('combobox', { name: 'Export (CSV and PDF): Companies' });
  await expect(exporting).toHaveValue('asRead');
  await exporting.selectOption({ label: 'Not allowed' });
  await keepInView(page, '[data-slot="role-type"][data-type-key="company"]');
  await picture(page, 'role-export');
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

  // --- A member with the role: no phone in the answer and none in the list on screen.
  const member = await (await browser.newContext()).newPage();
  undo.push(() => member.context().close());
  await signIn(member, 'viewer@nordic.test', NORDIC);
  await rolesHold(member, [VIEWER]);
  const answer = await call(member, NORDIC, 'records.list', { typeId: COMPANY });
  expect(answer.status).toBe(200);
  expect(answer.data.rows).toHaveLength(all.length);
  for (const row of answer.data.rows) expect(row.values).not.toHaveProperty(COMPANY_PHONE);
  await member.goto(`http://${NORDIC}/p/0190f200-0000-7000-8000-000000003004`);
  const list = member.getByRole('main').locator('[data-slot="list-block"]');
  await expect(list.getByRole('columnheader', { name: /Name/ })).toBeVisible();
  await expect(list.locator('tbody tr').first()).toBeVisible();
  await expect(list.getByRole('columnheader', { name: /Phone/ })).toHaveCount(0);

  // --- Neither Export nor PDF is offered, and the server refuses the export. The admin, on the same
  // pages, has both, so the workspace has the features.
  await expect(list.locator('[data-slot="csv-export"]')).toHaveCount(0);
  const refusedExport = await call(member, NORDIC, 'records.exportCsv', { typeId: COMPANY });
  expect(refusedExport.status).toBe(403);
  expect(refusedExport.data.code).toBe('FORBIDDEN');
  const pages = [
    [page, 1],
    [member, 0],
  ] as const;
  await page.goto(`http://${NORDIC}/p/0190f200-0000-7000-8000-000000003004`);
  await expect(main(page).locator('[data-slot="csv-export"]')).toBeVisible();
  for (const [who, buttons] of pages) {
    await who.goto(
      `http://${NORDIC}/p/0190f200-0000-7000-8000-000000003005?item=${answer.data.rows[0].id}`,
    );
    const name = answer.data.rows[0].values[COMPANY_NAME];
    await expect(main(who).locator('[data-slot="detail-section"]').first()).toContainText(name);
    await expect(main(who).locator('[data-slot="detail-pdf"]')).toHaveCount(buttons);
  }

  // --- The access page's answer says both.
  const viewer = (await ok(admin, 'members.list')).members.find(
    (m: { email: string }) => m.email === 'viewer@nordic.test',
  );
  const explained = await ok(admin, 'access.explain', { userId: viewer.userId, typeId: COMPANY });
  const role = explained.roles.find((r: { roleId: string }) => r.roleId === VIEWER);
  const allows = (action: string) =>
    role.actions.find((a: { action: string }) => a.action === action).allow;
  expect(allows('read')).toBe(true);
  expect(allows('export')).toBe(false);
  expect(role.hidden).toContainEqual({ field: COMPANY_PHONE, reason: 'tag', tag: 'personal' });
});

test('a refusal is said at the role: publishing, rolling back and giving roles', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const admin = await adminSession();
  let { draft } = await ok(admin, 'builder.draftGet');
  if (draft.open) {
    await ok(admin, 'builder.draftDiscard', { expectedRev: draft.rev });
    ({ draft } = await ok(admin, 'builder.draftGet'));
  }
  const latest = async () => (await ok(admin, 'builder.versions')).versions[0]?.version as number;
  const before = await latest();
  undo.push(async () => {
    const now = (await ok(admin, 'builder.draftGet')).draft;
    if (now.open) await ok(admin, 'builder.draftDiscard', { expectedRev: now.rev });
    if ((await latest()) > before) await ok(admin, 'builder.rollback', { toVersion: before });
  });

  // --- A lesser admin, and a role that was wider in the version before.
  const lesser = { id: randomUUID(), name: unique('Lesser') };
  const team = { id: randomUUID(), name: unique('Team') };
  const role = ({ id, name }: typeof team, grants: object) => ({
    op: 'add',
    object: {
      id,
      kind: 'role',
      key: `x_${name.replaceAll('-', '_').toLowerCase()}`,
      body: { name: { en: name }, grants, rules: {} },
    },
  });
  const publishOps = async (ops: unknown[]) => {
    const now = (await ok(admin, 'builder.draftGet')).draft;
    const { rev } = await ok(admin, 'builder.draftApply', { expectedRev: now.rev, ops });
    await ok(admin, 'builder.publish', { baseVersion: now.baseVersion, expectedRev: rev });
    return latest();
  };
  const wider = await publishOps([
    role(lesser, { manageMembers: true, 'config.edit.roles': true, 'config.publish': true }),
    role(team, { customize: true }),
  ]);
  const inForce = await publishOps([
    { op: 'update', id: team.id, body: { name: { en: team.name }, grants: {}, rules: {} } },
  ]);
  // Set before this member's first request, so nothing waits for the roles kept for 30 s.
  const { members } = await ok(admin, 'members.list');
  const person = members.find((m: { email: string }) => m.email === 'sales@nordic.test');
  await ok(admin, 'members.setRoles', { userId: person.userId, roleIds: [lesser.id] });
  undo.push(() =>
    ok(admin, 'members.setRoles', { userId: person.userId, roleIds: person.roleIds }),
  );

  const sentence =
    'You cannot publish this role: it gives, or gave before, more than you hold yourself.';
  const noCode = async () =>
    expect(main(page)).not.toContainText(
      /objects\.|roleIds|exceeds_own_rights|[0-9a-f]{8}-[0-9a-f]{4}-/,
    );
  /** What the server answered: this refusal at the role, and nothing was published. */
  const refusedBy = async (press: () => Promise<void>, procedure: string, path: string) => {
    const answered = page.waitForResponse(`**/api/rpc/${procedure}`);
    await press();
    const answer = await answered;
    expect(answer.status()).toBe(422);
    const { json } = await answer.json();
    expect(json.code).toBe('VALIDATION');
    expect(json.data.issues).toEqual([{ path, code: 'exceeds_own_rights' }]);
    expect(await latest()).toBe(inForce);
  };
  await signIn(page, 'sales@nordic.test', NORDIC);
  await rolesHold(page, [lesser.id]);
  await page.goto(`http://${NORDIC}/builder`);
  const sections = page.getByRole('navigation', { name: 'Sections' });

  // --- Publishing: the role is made wider than the admin's own.
  await sections.getByRole('button', { name: 'Roles', exact: true }).click();
  const roles = page.locator('[data-slot="role-list"]');
  await roles.getByRole('button', { name: team.name }).click();
  const work = page.locator('[data-slot="role-work"]');
  await work.getByRole('combobox', { name: 'Delete: Companies' }).selectOption('all');
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');
  await refusedBy(
    () => page.getByRole('button', { name: 'Publish' }).click(),
    'builder/publish',
    `objects.${team.id}`,
  );
  const head = page.locator('[data-slot="roles-refused"]');
  await expect(head).toContainText('1 role was refused');
  await expect(work.locator('[data-slot="role-refusal"]')).toHaveText(sentence);
  await expect(roles.locator('[data-slot="role-mark"]')).toHaveCount(1);
  await expect(roles.getByRole('button', { name: team.name })).toHaveAccessibleDescription(
    `Refused ${sentence}`,
  );
  await noCode();
  await picture(page, 'role-refusal');
  // From another section the head leads back to the role.
  await sections.getByRole('button', { name: 'Versions', exact: true }).click();
  await head.getByRole('button', { name: `Open ${team.name}` }).click();
  await expect(work.locator('[data-slot="role-refusal"]')).toHaveText(sentence);
  await page.getByRole('button', { name: 'Discard draft' }).click();
  await expect(head).toHaveCount(0);

  // --- Rolling back to the version in which the role was wider.
  await sections.getByRole('button', { name: 'Versions', exact: true }).click();
  await page.getByRole('button', { name: `Roll back to version ${wider}`, exact: true }).click();
  const confirm = page.getByRole('button', { name: `Confirm rollback to version ${wider}` });
  await refusedBy(() => confirm.click(), 'builder/rollback', `objects.${team.id}`);
  await expect(page.locator('[data-slot="versions-refused"]')).toContainText(
    `${team.name}: ${sentence}`,
  );
  await expect(confirm).toBeFocused();
  await noCode();

  // --- Giving the admin role to a member.
  await page.goto(`http://${NORDIC}/settings/members`);
  await page
    .locator('[data-member="viewer@nordic.test"]')
    .getByRole('button', { name: 'Change roles' })
    .click();
  const dialog = page.getByRole('dialog');
  const box = dialog.getByRole('checkbox', { name: 'Admin', exact: true });
  await box.click();
  await refusedBy(
    () => dialog.getByRole('button', { name: 'Save roles' }).click(),
    'members/setRoles',
    'roleIds.0190f200-0000-7000-8000-000000002001',
  );
  await expect(box).toHaveAccessibleDescription(
    'You cannot give or take away this role: it holds more than you hold yourself. If it opens a data source, a workflow or an approval, one of your own roles must open it too. If it follows the units or groups of the person, yours must reach as far, or every record where the person has not joined yet or a company directory places them.',
  );
  await expect(box).toBeChecked();
  await expect(dialog.getByRole('button', { name: 'Save roles' })).toBeFocused();
  await picture(page, 'member-roles-refusal');
  const held = (await ok(admin, 'members.list')).members.find(
    (m: { email: string }) => m.email === 'viewer@nordic.test',
  );
  expect(held.roleIds).toEqual(
    members.find((m: { email: string }) => m.email === 'viewer@nordic.test').roleIds,
  );
});
