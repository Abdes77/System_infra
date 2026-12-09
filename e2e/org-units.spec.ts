// The organisation page (`/settings/organisation`, part 12): hidden without the feature
// `org.units`; with it, an admin builds a tree of units, moves one with the "Parent" select and
// archives one. The workspace is moved to a plan of its own with `withPlan`.
import { expect, type Page, test } from '@playwright/test';
import { scan } from './a11y/scan';
import { call, signIn, tenantHost, unique } from './helpers';
import { withPlan } from './plan';

const GLOBEX = tenantHost('globex');

const row = (page: Page, name: string) => page.locator(`[data-unit="${name}"]`);

/** The options of the "Parent" select of the open dialog whose text holds `name`. */
const parentOptions = (page: Page, name: string) =>
  page.getByRole('dialog').getByLabel('Parent').locator('option').filter({ hasText: name });

/** Chooses `name` in the "Parent" select of the open dialog (the options are indented by depth). */
async function chooseParent(page: Page, name: string): Promise<void> {
  const value = await parentOptions(page, name).getAttribute('value');
  expect(value).not.toBeNull();
  await page
    .getByRole('dialog')
    .getByLabel('Parent')
    .selectOption(value as string);
}

/** Opens the "Add unit" dialog, fills it in and saves; `parent` is the name of the parent unit. */
async function addUnit(page: Page, name: string, parent?: string): Promise<void> {
  await page.getByRole('button', { name: 'Add unit' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  if (parent) {
    await chooseParent(page, parent);
  }
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, name)).toBeVisible();
}

test('without org.units there is no Organisation entry and the page is not found', async ({
  page,
}) => {
  await signIn(page, 'admin@globex.test', GLOBEX);
  await page.goto(`http://${GLOBEX}/`);
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Members' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Organisation' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto(`http://${GLOBEX}/settings/organisation`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Organisation' })).toHaveCount(0);
});

test('the tree: add three levels, move a unit, archive a unit', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, 'admin@globex.test', GLOBEX);
  await withPlan(page, GLOBEX, ['core', 'builder', 'org.units'], async () => {
    await page.goto(`http://${GLOBEX}/`);
    await page.locator('[data-slot="user-menu"]').click();
    await page.getByRole('menuitem', { name: 'Organisation' }).click();
    await expect(page).toHaveURL(/\/settings\/organisation$/);
    await expect(page.getByRole('heading', { name: 'Organisation', level: 1 })).toBeVisible();

    const first = unique('Branch');
    const second = unique('Dept');
    const third = unique('Team');
    await addUnit(page, first);
    await addUnit(page, second, first);
    await addUnit(page, third, second);
    await expect(row(page, first)).toHaveAttribute('data-depth', '0');
    await expect(row(page, second)).toHaveAttribute('data-depth', '1');
    await expect(row(page, third)).toHaveAttribute('data-depth', '2');
    await scan(page, 'organisation page');

    // Move the third level under the first. The unit itself and its descendants are not offered.
    await page.getByRole('button', { name: `Edit ${third}` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Name')).toHaveValue(third);
    await scan(page, 'organisation dialog');
    await expect(parentOptions(page, third)).toHaveCount(0);
    await chooseParent(page, first);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(row(page, third)).toHaveAttribute('data-depth', '1');

    // Archive the second level: it stays in the tree with its mark.
    await page.getByRole('button', { name: `Edit ${second}` }).click();
    await dialog.getByLabel('Archived').click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(row(page, second).locator('[data-slot="archived-mark"]')).toHaveText('Archived');
    await expect(row(page, first).locator('[data-slot="archived-mark"]')).toHaveCount(0);

    // An archived unit is not offered as a parent.
    await page.getByRole('button', { name: 'Add unit' }).click();
    await expect(parentOptions(page, second)).toHaveCount(0);
    await expect(parentOptions(page, first)).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });
});

/** The id of the member `email` of `host`, from `members.list`. */
async function userIdOf(page: Page, email: string): Promise<string> {
  const listing = (await call(page, GLOBEX, 'members.list')).data as {
    members: { userId: string; email: string }[];
  };
  const found = listing.members.find((m) => m.email === email);
  expect(found).toBeDefined();
  return (found as { userId: string }).userId;
}

test('without org.units the groups page is not found and a member has no "Units and groups"', async ({
  page,
}) => {
  await signIn(page, 'admin@globex.test', GLOBEX);
  await page.goto(`http://${GLOBEX}/`);
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Members' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Groups' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto(`http://${GLOBEX}/settings/groups`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

  await page.goto(`http://${GLOBEX}/settings/members`);
  await expect(page.locator('[data-member="sales@globex.test"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /Units and groups/ })).toHaveCount(0);
});

test('groups: create a group with a member, then give a member units and groups in one save', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, 'admin@globex.test', GLOBEX);
  await withPlan(page, GLOBEX, ['core', 'builder', 'org.units'], async () => {
    const email = 'sales@globex.test';
    const userId = await userIdOf(page, email);
    const unitName = unique('Unit');
    const unit = (await call(page, GLOBEX, 'org.unitSave', {
      parentId: null,
      kind: 'team',
      name: { en: unitName },
    })) as { status: number; data: { id: string } };
    expect(unit.status).toBe(200);
    const otherName = unique('Other');
    const other = (await call(page, GLOBEX, 'org.groupSave', {
      key: unique('other').replaceAll('-', '_').toLowerCase(),
      name: { en: otherName },
    })) as { status: number; data: { id: string } };
    expect(other.status).toBe(200);

    // The groups page: a new group, then its members.
    await page.goto(`http://${GLOBEX}/`);
    await page.locator('[data-slot="user-menu"]').click();
    await page.getByRole('menuitem', { name: 'Groups' }).click();
    await expect(page).toHaveURL(/\/settings\/groups$/);
    await expect(page.getByRole('heading', { name: 'Groups', level: 1 })).toBeVisible();

    const key = unique('grp').replaceAll('-', '_').toLowerCase();
    const groupName = unique('Group');
    await page.getByRole('button', { name: 'New group' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Key').fill(key);
    await dialog.getByLabel('Name').fill(groupName);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    const groupRow = page.locator(`[data-group="${key}"]`);
    await expect(groupRow).toBeVisible();
    await expect(groupRow.locator('[data-slot="member-count"]')).toHaveText('0');
    await scan(page, 'groups page');

    await groupRow.getByRole('button', { name: 'Members' }).click();
    await dialog.getByLabel(email).click();
    await scan(page, 'group members dialog');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
    await expect(groupRow.locator('[data-slot="member-count"]')).toHaveText('1');

    // The members page: the unit becomes the primary unit and a second group is added.
    await page.goto(`http://${GLOBEX}/settings/members`);
    await page
      .locator(`[data-member="${email}"]`)
      .getByRole('button', { name: /Units and groups/ })
      .click();
    const unitBox = dialog.locator(`[data-unit="${unitName}"]`);
    await expect(unitBox).toBeVisible();
    await expect(dialog.getByLabel(groupName)).toBeChecked();
    await unitBox.getByLabel('Member of').click();
    await unitBox.getByLabel('Primary').check();
    await expect(unitBox.getByLabel('Includes units below')).toBeChecked();
    await dialog.getByLabel(otherName).click();
    await scan(page, 'member units and groups dialog');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();

    const stored = (await call(page, GLOBEX, 'org.membershipGet', { userId })).data as {
      units: { orgUnitId: string; isPrimary: boolean; includeBelow: boolean }[];
      groupIds: string[];
    };
    expect(stored.units).toEqual([
      { orgUnitId: unit.data.id, isPrimary: true, includeBelow: true },
    ]);
    const groups = (await call(page, GLOBEX, 'org.groupsList')).data as {
      groups: { id: string; key: string }[];
    };
    const created = groups.groups.find((g) => g.key === key);
    expect(created).toBeDefined();
    expect([...stored.groupIds].sort()).toEqual(
      [(created as { id: string }).id, other.data.id].sort(),
    );

    // Put the member back as found.
    await call(page, GLOBEX, 'org.membershipSet', { userId, units: [], groupIds: [] });
  });
});
