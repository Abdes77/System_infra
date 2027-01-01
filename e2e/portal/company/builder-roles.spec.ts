// A role, a page and a menu item for customers, made in the builder (QU23.34 to QU23.38): the role
// reads "their own record" and what is linked to it, the page and the menu item say whom the choice
// leaves out, a field warns that customers see it, and after the publish a customer with that role sees
// that page and none of anybody else. A permission put into the role past the screen is refused, and
// the builder says so in words. In `globex`, whose version of before is rolled back to at the end.
import { expect, type Page, test } from '@playwright/test';
import { STAFF_PAGE_TITLE } from '../../../tools/seed/portal.mjs';
import { type ApiSession, apiSignIn, signIn, tenantHost, unique } from '../../helpers';
import {
  newCustomer,
  noIds,
  noRawKeys,
  portalCall,
  portalHost,
  portalSeed,
  portalSignIn,
  serverSays,
  switchPortal,
} from '../helpers';

const WORKSPACE = tenantHost('globex');
const GLOBEX = `http://${portalHost('globex')}`;
const ids = portalSeed.globex;
const NOBODY = 'Customers see this only when a portal role is named';
const NAMED = 'Members without one of these roles no longer see it';

type DraftObject = {
  id: string;
  kind: string;
  key: string;
  body?: { name?: { en: string }; grants?: Record<string, boolean>; [key: string]: unknown };
};
type Draft = { draft: { open: boolean; rev: number; doc: { objects: DraftObject[] } } };

let office: ApiSession;
let versionBefore = 0;
const people: string[] = [];

const draft = async () => (await office.call('builder.draftGet')).data as Draft;
const draftObjects = async () => (await draft()).draft.doc.objects;
const newestVersion = async (): Promise<number> =>
  (await office.call('builder.versions')).data.versions[0]?.version ?? 0;
async function discard(): Promise<void> {
  const { open, rev } = (await draft()).draft;
  if (open) await office.call('builder.draftDiscard', { expectedRev: rev });
}

test.beforeAll(async () => {
  office = await apiSignIn('admin@globex.test', WORKSPACE);
  await discard();
  versionBefore = await newestVersion();
  expect(versionBefore).toBeGreaterThan(0);
});
test.afterAll(async () => {
  for (const id of people) await office.call('portalUsers.remove', { id });
  await discard();
  if ((await newestVersion()) > versionBefore) {
    const back = await office.call('builder.rollback', { toVersion: versionBefore });
    expect(back.status, JSON.stringify(back.data)).toBe(200);
  }
  await switchPortal(office, false);
});

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });
const note = (page: Page, where: string) =>
  page.locator(`[data-slot="${where}"] [data-slot="portal-note"]`);

/** Names `role` in the role picker of `where`, by the keyboard; it stands there marked. */
async function nameRole(page: Page, where: string, role: string): Promise<void> {
  const picker = page.locator(`[data-slot="${where}"] [data-slot="role-picker"]`);
  await picker.getByRole('combobox').fill(role);
  await expect(picker.getByRole('option', { name: `${role}, portal` })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(picker.locator('[data-slot="role-picker-chips"]')).toContainText('Portal');
}

test('a role, a page and a menu item for customers, from the builder to the portal', async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  const mark = unique('s').slice(2);
  const roleName = `Buyer ${mark}`;
  const pageName = `Your deals ${mark}`;
  const menuName = `Deals ${mark}`;
  await signIn(page, 'admin@globex.test', WORKSPACE);
  await page.goto(`http://${WORKSPACE}/builder`);
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

  // --- The role, begun and made by the keyboard: for customers, which is asked once.
  await tab(page, 'Roles').click();
  await page.getByRole('button', { name: 'New role' }).press('Enter');
  const form = page.locator('[data-slot="role-form"]');
  await form.getByLabel('Text in en').fill(roleName);
  await form.getByRole('radio', { name: 'Members of the company' }).press('ArrowDown');
  await expect(form.getByRole('radio', { name: 'Customers in the portal' })).toBeChecked();
  await expect(form).toContainText('This cannot be changed later.');
  await form.getByRole('button', { name: 'Create role' }).press('Enter');
  const work = page.locator('[data-slot="role-work"]');
  await expect(work.locator('[data-slot="role-held-by"]')).toHaveText(
    'Customers in the portal hold this role. For members, make a new role.',
  );
  await expect(work).toContainText('Customers get no permission in the workspace.');
  await expect(work.locator('[data-slot="role-grants"]')).toHaveCount(0);
  await expect(
    page.locator('[data-slot="role-list"]').getByRole('button', { name: `${roleName} Portal` }),
  ).toBeVisible();

  // --- What it reads: their own record, and the deals that name it.
  const deals = work.locator('[data-slot="role-type"][data-type-key="deal"]');
  const readDeals = deals.getByLabel('Read: Deals', { exact: true });
  await readDeals.selectOption({ label: 'Linked through …' });
  await expect(deals).toContainText('Not allowed until you choose a field.');
  await deals.getByRole('checkbox', { name: 'Company', exact: true }).check();
  await expect(deals).toContainText('The link “Company” opens nothing with this role alone');
  await work
    .locator('[data-slot="role-type"][data-type-key="company"]')
    .getByLabel('Read: Companies', { exact: true })
    .selectOption({ label: 'Their own record' });
  await expect(deals).not.toContainText('opens nothing with this role alone');
  let roleId = '';
  await expect
    .poll(async () => {
      const role = (await draftObjects()).find((o) => o.body?.name?.en === roleName);
      roleId = role?.id ?? '';
      return JSON.stringify(role?.body);
    })
    .toContain('user.portalRecord');

  // --- A field says that these customers see it, until the role hides it.
  const fieldNote = note(page, 'field-form');
  const openAmount = async () => {
    await tab(page, 'Data').click();
    await page.locator('[data-slot="type-list"] [data-type-key="deal"]').click();
    await page.getByRole('button', { name: 'Change field Amount' }).click();
  };
  await openAmount();
  await expect(fieldNote).toHaveText(
    `Customers see this field unless the role hides it: ${roleName}`,
  );
  await tab(page, 'Roles').click();
  await page.locator('[data-slot="role-list"]').getByRole('button', { name: roleName }).click();
  await deals.getByRole('button', { name: /^Fields/ }).click();
  await deals.getByLabel('Amount in Deals', { exact: true }).selectOption('hidden');
  await expect(deals.getByRole('button', { name: 'Fields (1 limited)' })).toBeVisible();
  await openAmount();
  await expect(fieldNote).toHaveText('');

  // --- The page, with its note; the form page beside it stays the members'.
  const pagesBefore = new Set((await draftObjects()).map((o) => o.id));
  await page.getByRole('button', { name: 'Create list and form pages' }).click();
  let made: DraftObject[] = [];
  await expect
    .poll(async () => {
      made = (await draftObjects()).filter((o) => o.kind === 'page' && !pagesBefore.has(o.id));
      return made.length;
    })
    .toBe(2);
  const isList = (o: DraftObject) => JSON.stringify(o.body).includes('"type":"list"');
  const listPage = made.find(isList) as DraftObject;
  const formPage = made.find((o) => !isList(o)) as DraftObject;
  await tab(page, 'Pages').click();
  await page.locator(`[data-slot="page-list"] [data-page-key="${listPage.key}"]`).click();
  await page.locator('[data-slot="page-settings"] summary').click();
  await expect(note(page, 'page-meta')).toHaveText(NOBODY);
  await page.locator('[data-slot="page-meta"]').getByLabel('Text in en').first().fill(pageName);
  await nameRole(page, 'page-meta', roleName);
  await expect(note(page, 'page-meta')).toHaveText(NAMED);

  // --- The menu item, with its note.
  await tab(page, 'Navigation').click();
  const add = page.locator('[data-slot="nav-add"]');
  await add.getByLabel('Page', { exact: true }).selectOption(listPage.id);
  await add.getByLabel('Text in en').fill(menuName);
  await add.getByRole('button', { name: 'Add item' }).click();
  await page.getByRole('button', { name: `Change ${menuName}` }).click();
  await expect(note(page, 'nav-item-settings')).toHaveText(NOBODY);
  await nameRole(page, 'nav-item-settings', roleName);
  await expect(note(page, 'nav-item-settings')).toHaveText(NAMED);
  await page
    .locator('[data-slot="nav-item-settings"]')
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(page.locator('[data-slot="nav-item-settings"]')).toHaveCount(0);
  await noRawKeys(page);

  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

  // --- A customer with that role: their page, their deal, and nothing of anybody else.
  await switchPortal(office, true);
  await serverSays('globex', 'open');
  const customer = newCustomer('globex', { roleIds: [roleId] });
  people.push(customer.id);
  const context = await browser.newContext();
  const portal = await context.newPage();
  await portal.goto(`${GLOBEX}/signin`);
  await portalSignIn(portal, customer.email);
  await portal.goto(`${GLOBEX}/`);
  await expect(portal.getByRole('heading', { level: 1, name: pageName })).toBeVisible();
  await expect(portal).toHaveURL(`${GLOBEX}/p/${listPage.id}`);
  const menu = portal.getByRole('navigation').getByRole('link');
  await expect(menu).toHaveText([menuName]);
  await expect(portal.locator('[data-row-id]')).toHaveCount(1);
  await expect(portal.locator(`[data-row-id="${ids.gamma_deal}"]`)).toContainText('Gamma lighting');
  await expect(portal.getByRole('columnheader', { name: 'Stage' })).toBeVisible();
  await expect(portal.getByRole('columnheader', { name: 'Amount' })).toHaveCount(0);
  await noIds(portal);
  await noRawKeys(portal);

  const { data } = await portalCall(portal, 'globex', 'portal.config');
  // Their pages, their menu and their role; of a colleague's page not even the title.
  expect(data.pages.map((p: { id: string }) => p.id)).toEqual([listPage.id]);
  for (const [other, said] of [
    [formPage.id, 'New Deal'],
    [ids.x_portal_staff, STAFF_PAGE_TITLE],
    [ids.x_portal_home, 'Here are the quotes we prepared for you.'],
  ] as const) {
    expect(JSON.stringify(data)).not.toContain(said);
    await portal.goto(`${GLOBEX}/p/${other}`);
    await expect(portal.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  }
  await context.close();
});

test('a permission put into a role for customers is refused, in words', async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, 'admin@globex.test', WORKSPACE);
  await page.goto(`http://${WORKSPACE}/builder`);
  await tab(page, 'Roles').click();
  await page.locator('[data-slot="role-list"] [data-role-key="x_customer"]').click();
  const name = page.locator('[data-slot="role-work"]').getByLabel('Text in en');
  await expect(name).toHaveValue('Customer');

  // The screen has no box for it, so what it sends is changed on the way.
  await page.route('**/api/rpc/builder/draftApply', async (route) => {
    const sent = route.request().postDataJSON() as { json: { ops: DraftObject[] } };
    for (const op of sent.json.ops) if (op.body) op.body.grants = { manageMembers: true };
    await route.continue({ postData: JSON.stringify(sent) });
  });
  const answered = page.waitForResponse('**/api/rpc/builder/draftApply');
  await name.fill('Customer of ours');
  await expect(
    page.getByText('A role for customers cannot hold permissions of members.'),
  ).toBeVisible();
  // As the draft has it: nothing of the change was stored.
  await expect(name).toHaveValue('Customer');
  const answer = await answered;
  expect(answer.status()).toBe(422);
  expect(await answer.text()).toContain('portal_role_grant');
  expect((await draft()).draft.open).toBe(false);
  await noRawKeys(page);
});
