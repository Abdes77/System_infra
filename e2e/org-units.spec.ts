// The organisation page (`/settings/organisation`, part 12): hidden without the feature
// `org.units`; with it, an admin builds a tree of units, moves one with the "Parent" select and
// archives one. The workspace is moved to a plan of its own with `withPlan`.
import { expect, type Page, test } from '@playwright/test';
import { scan } from './a11y/scan';
import { signIn, unique } from './helpers';
import { withPlan } from './plan';

const GLOBEX = 'globex.localhost:3000';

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
