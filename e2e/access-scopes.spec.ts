// What an admin sets up on screen is what the member with the role meets (track TUI02, step
// TUI02S09, QU02.4), on `nordic`. A branch manager: the reach "my units and the units below" is
// chosen in few acts, and the member sees the deals of the own branch and no other, on screen, by
// address, in the totals and in the API. And a contact through its account: with "own records" for
// companies and "linked through Company" for contacts the member sees the contact of the own company.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, unique } from './helpers';
import { NORDIC, ok, putBack, roleSetup, signInAdmin } from './unit-field';

const TYPE = {
  company: '0190f200-0000-7000-8000-000000000101',
  contact: '0190f200-0000-7000-8000-000000000102',
  deal: '0190f200-0000-7000-8000-000000000103',
};
const FIELD = {
  companyName: '0190f200-0000-7000-8000-000000011101',
  contactName: '0190f200-0000-7000-8000-000000011202',
  contactCompany: '0190f200-0000-7000-8000-000000011206',
  dealName: '0190f200-0000-7000-8000-000000011301',
  dealStage: '0190f200-0000-7000-8000-000000011305',
};
const PAGE = {
  contacts: '0190f200-0000-7000-8000-000000003008',
  contact: '0190f200-0000-7000-8000-000000003009',
  deals: '0190f200-0000-7000-8000-00000000300c',
  deal: '0190f200-0000-7000-8000-00000000300d',
  newDeal: '0190f200-0000-7000-8000-00000000300f',
};
// biome-ignore lint/suspicious/noExplicitAny: configuration objects and answers are plain JSON
type Json = any;

/** What a test has to put back, last first. */
const undo: (() => Promise<unknown>)[] = [];
test.afterEach(() => putBack(undo));

// One role, its member and the units for both tests, set up and published once: each test makes its
// own rules on screen and its own records, so either runs alone.
const unitField = randomUUID();
type Unit = { id: string; name: string };
let s: Awaited<ReturnType<typeof roleSetup>>;
let region: Unit;
let north: Unit;
let south: Unit;
let admin: Page;
let member: Page;
const undoAll: typeof undo = [];
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  s = await roleSetup(
    undoAll,
    'branch@nordic.test',
    [TYPE.company, TYPE.deal],
    [PAGE.contacts, PAGE.contact, PAGE.deals, PAGE.deal, PAGE.newDeal],
    (body) => {
      body(PAGE.deals).root.settings.columns.splice(1, 0, { field: unitField, total: 'count' });
      body(PAGE.deal).root.slots.details[0].settings.sections[0].fields.push(unitField);
      return [
        {
          op: 'add',
          object: {
            id: unitField,
            kind: 'field',
            key: `x_${unique('unit').replaceAll('-', '_')}`,
            body: {
              typeId: TYPE.deal,
              name: { en: 'Unit' },
              type: 'orgUnit',
              orgUnitDefault: 'creator',
              order: 900,
            },
          },
        },
      ];
    },
  );
  const unit = async (name: string, kind: string, parentId: string | null) => {
    const made = await ok(s.admin, 'org.unitSave', { parentId, kind, name: { en: unique(name) } });
    const { id, version, name: named } = made;
    undoAll.push(() =>
      ok(s.admin, 'org.unitSave', { id, parentId, kind, name: named, version, archived: true }),
    );
    return { id: id as string, name: named.en as string };
  };
  region = await unit('Region', 'other', null);
  north = await unit('North', 'branch', region.id);
  south = await unit('South', 'branch', region.id);
  const membership = (units: object[]) =>
    ok(s.admin, 'org.membershipSet', { userId: s.userId, units, groupIds: [] });
  await membership([{ orgUnitId: north.id, isPrimary: true, includeBelow: true }]);
  undoAll.push(() => membership([]));
  // Only now do they sign in, so what was set holds from the member's first request on.
  const newPage = async () => {
    const page = await (await browser.newContext()).newPage();
    undoAll.push(() => page.context().close());
    return page;
  };
  admin = await newPage();
  await signInAdmin(admin);
  member = await newPage();
  await signIn(member, 'branch@nordic.test', NORDIC);
  const roles = async () => (await call(member, NORDIC, 'me.get')).data.roles;
  await expect
    .poll(async () => (await roles())?.map((r: Json) => r.id), { timeout: 35_000 })
    .toEqual([s.role.id]);
});
test.afterAll(() => putBack(undoAll));

const main = (page: Page) => page.getByRole('main');
const address = (page: string, item?: string) =>
  `http://${NORDIC}/p/${page}${item ? `?item=${item}` : ''}`;

/** The role in the role editor, opened by the admin. */
async function openRole() {
  const page = admin;
  await page.goto(`http://${NORDIC}/builder`);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Roles', exact: true })
    .click();
  await page.locator('[data-slot="role-list"]').getByRole('button', { name: s.role.name }).click();
  const work = page.locator('[data-slot="role-work"]');
  const state = page.locator('[data-slot="draft-state"]');
  await expect(work).toBeVisible();
  return {
    work,
    publish: async () => {
      await expect(state).toHaveText('Unpublished changes');
      await page.getByRole('button', { name: 'Publish' }).click();
      await expect(state).toHaveText('No unpublished changes');
    },
  };
}

/** What the page at `item` shows, once it has read the record or found none. */
async function shownAt(page: Page, detail: string, item: string): Promise<string> {
  await page.goto(address(detail, item));
  await expect(
    main(page).getByText('This record does not exist or you may not see it.'),
  ).toBeVisible();
  return (await main(page).textContent()) ?? '';
}

test('a branch manager sees the deals of the branch, and no other', async () => {
  test.setTimeout(240_000);
  const names = { region: unique('Region deal'), north: unique('North deal'), south: unique('S') };
  const deal = (name: string, unitId: string) =>
    s.record(TYPE.deal, {
      [FIELD.dealName]: name,
      [FIELD.dealStage]: stage,
      [unitField]: unitId,
    });
  const { config } = await ok(s.admin, 'config.resolved');
  const stage = config.recordTypes
    .find((t: Json) => t.id === TYPE.deal)
    .fields.find((f: Json) => f.id === FIELD.dealStage).options[0].id;
  await deal(names.region, region.id);
  const northDeal = await deal(names.north, north.id);
  const southDeal = await deal(names.south, south.id);

  // --- On screen, from the open role: which deals it reads. The acts are counted (KU2f).
  const { work, publish } = await openRole();
  const deals = work.locator('[data-slot="role-type"][data-type-key="deal"]');
  let acts = 0;
  const act = async (step: Promise<unknown>) => {
    acts += 1;
    await step;
  };
  await act(
    deals
      .getByRole('combobox', { name: 'Read: Deals' })
      .selectOption({ label: 'Records of my units and the units below' }),
  );
  await expect(deals.locator('[data-action="read"]')).toContainText(
    "New records start with the creator's unit.",
  );
  expect(acts).toBeLessThanOrEqual(3);
  await publish();

  // --- The branch manager, in the API: the deal of North, and South's is as one that never was.
  const read = (procedure: string, input: object) =>
    call(member, NORDIC, procedure, { typeId: TYPE.deal, ...input });
  const ids = async () => (await read('records.list', {})).data.rows?.map((r: Json) => r.id);
  await expect.poll(ids, { timeout: 35_000 }).toEqual([northDeal]);
  const nowhere = randomUUID();
  const hidden = await read('records.get', { id: southDeal });
  expect(hidden).toEqual({ status: 200, data: null });
  expect(hidden).toEqual(await read('records.get', { id: nowhere }));
  const totals = await read('records.totals', {
    groupBy: { field: unitField },
    measures: [{ fn: 'count' }],
  });
  expect(totals.data.groups).toEqual([{ key: north.id, values: [1] }]);
  const where = (field: string, value: string) => ({
    filter: { v: 1, root: { op: 'eq', left: { field }, right: { value } } },
  });
  // The filter by North finds the deal, so the empty answer for South is no broken filter.
  const ofNorth = await read('records.list', where(unitField, north.id));
  expect(ofNorth.data.rows.map((r: Json) => r.id)).toEqual([northDeal]);
  const ofSouth = where(unitField, south.id);
  expect((await read('records.list', ofSouth)).data.rows).toEqual([]);
  const none = await read('records.totals', { ...ofSouth, measures: [{ fn: 'count' }] });
  expect(none.data.groups.flatMap((g: Json) => g.values).filter(Boolean)).toEqual([]);

  // --- On screen: one row, a total of one, and nothing of South by its unit or its address.
  await member.goto(address(PAGE.deals));
  const list = main(member).locator('[data-slot="list-block"]');
  const rows = list.locator('tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(names.north);
  const cell = (row: ReturnType<Page['locator']>) => row.locator(`td[data-column="${unitField}"]`);
  await expect(cell(rows)).toHaveText(north.name);
  const total = list.locator('[data-slot="list-totals"]');
  await expect(cell(total)).toHaveText('1');
  await list.getByRole('button', { name: 'Filter' }).click();
  await list.getByRole('button', { name: 'Add condition' }).click();
  await list.locator('select.rule-fields').selectOption(unitField);
  await list.locator('select.rule-operators').selectOption('eq');
  const value = list.getByRole('combobox', { name: 'Value' });
  await value.pressSequentially(south.name);
  await value.press('Enter');
  await expect(list.locator('[data-slot="list-empty"]')).toHaveText('No records match.');
  await expect(main(member)).not.toContainText(names.north);
  await expect(main(member)).not.toContainText(names.south);
  const shown = await shownAt(member, PAGE.deal, southDeal);
  expect(shown).not.toContain(names.south);
  expect(shown).toBe(await shownAt(member, PAGE.deal, nowhere));

  // --- A new deal: the form asks for no unit, and the deal has the one of its maker.
  await member.goto(address(PAGE.newDeal));
  const form = main(member).locator('[data-slot="form-block"]');
  const mine = unique('New deal');
  // Looked up by its name, so that it goes also when the test fails right after the save.
  undo.push(async () => {
    const input = { typeId: TYPE.deal, ...where(FIELD.dealName, mine) };
    for (const { id } of (await ok(s.admin, 'records.list', input)).rows) {
      await s.remove(TYPE.deal, id);
    }
  });
  await form.getByLabel('Name').fill(mine);
  await form.getByLabel('Stage').selectOption({ index: 1 });
  await expect(form.locator(`[data-field="${unitField}"]`)).toHaveCount(0);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(
    member.locator(
      `[data-slot="detail-block"] [data-field="${unitField}"] [data-slot="field-value"]`,
    ),
  ).toHaveText(north.name);
  const both = (await read('records.list', {})).data.rows;
  const made = both.find((r: Json) => r.id !== northDeal);
  expect(both).toHaveLength(2);
  expect(made.values).toMatchObject({ [FIELD.dealName]: mine, [unitField]: north.id });
});

test('a contact is reached through its company', async () => {
  test.setTimeout(240_000);
  // --- On screen: own companies, and the contacts linked through the company.
  const { work, publish } = await openRole();
  await work
    .getByRole('combobox', { name: 'Read: Companies' })
    .selectOption({ label: 'Own records' });
  const contacts = work.locator('[data-slot="role-type"][data-type-key="contact"]');
  await contacts
    .getByRole('combobox', { name: 'Read: Contacts' })
    .selectOption({ label: 'Records linked through a field' });
  await contacts.getByRole('checkbox', { name: 'Company (Company)' }).check();
  await expect(contacts).toContainText('The role sees a Contact when it can see its Company.');
  await publish();

  // --- The member owns the company they make; the admin adds a contact to it and one elsewhere.
  const read = (procedure: string, input: object) => call(member, NORDIC, procedure, input);
  const own = await read('records.create', {
    typeId: TYPE.company,
    values: { [FIELD.companyName]: unique('Own') },
  });
  expect(own.status, JSON.stringify(own.data)).toBe(200);
  undo.push(() => s.remove(TYPE.company, own.data.id));
  const other = await s.record(TYPE.company, { [FIELD.companyName]: unique('Other') });
  const contact = (name: string, company: string) =>
    s.record(TYPE.contact, { [FIELD.contactName]: name, [FIELD.contactCompany]: company });
  const names = { mine: unique('Mine'), theirs: unique('Theirs') };
  const mine = await contact(names.mine, own.data.id);
  const theirs = await contact(names.theirs, other);

  const rowsOf = async (typeId: string) =>
    (await read('records.list', { typeId })).data.rows.map((r: Json) => r.id);
  expect(await rowsOf(TYPE.company)).toEqual([own.data.id]);
  expect(await rowsOf(TYPE.contact)).toEqual([mine]);
  await member.goto(address(PAGE.contacts));
  const rows = main(member).locator('[data-slot="list-block"] tbody tr');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(names.mine);
  await member.goto(address(PAGE.contact, mine));
  await expect(main(member).locator('[data-slot="detail-section"]').first()).toContainText(
    names.mine,
  );
  const shown = await shownAt(member, PAGE.contact, theirs);
  expect(shown).not.toContain(names.theirs);
  expect(shown).toBe(await shownAt(member, PAGE.contact, randomUUID()));
});
