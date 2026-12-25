// Accessibility scans of the organisation pages (step T12BS08, part 12): the organisation page,
// the groups page and the units-and-groups dialog of the members page, each with its dialog open,
// in the default language and in the test language. See e2e/a11y/scan.ts.
// The first page is opened by address, the others from the user menu: a full load costs about a second.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost, unique } from '../helpers';
import { scanBoth } from './scan';

const NORDIC = tenantHost('nordic');

test.use({ viewport: { width: 1600, height: 1000 } });

/** Waits until the focus is inside the open dialog (a dialog is scanned once it has focus). */
async function dialogHasFocus(page: Page): Promise<void> {
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')))
    .toBe(true);
}

test('organisation, groups and the units-and-groups dialog', async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, 'admin@nordic.test', NORDIC);
  const parent = unique('Branch');
  const child = unique('Dept');
  const root = (await call(page, NORDIC, 'org.unitSave', {
    parentId: null,
    kind: 'team',
    name: { en: parent },
  })) as { status: number; data: { id: string } };
  expect(root.status).toBe(200);
  const leaf = (await call(page, NORDIC, 'org.unitSave', {
    parentId: root.data.id,
    kind: 'team',
    name: { en: child },
  })) as { status: number };
  expect(leaf.status).toBe(200);
  const groupName = unique('Group');
  const group = (await call(page, NORDIC, 'org.groupSave', {
    key: unique('grp').replaceAll('-', '_').toLowerCase(),
    name: { en: groupName },
  })) as { status: number };
  expect(group.status).toBe(200);

  const dialog = page.getByRole('dialog');

  await page.goto(`http://${NORDIC}/settings/organisation`);
  await expect(page.getByRole('heading', { name: 'Organisation', level: 1 })).toBeVisible();
  await expect(page.locator(`[data-unit="${child}"]`)).toBeVisible();
  await scanBoth(page, 'organisation');
  await page.getByRole('button', { name: 'Add unit' }).click();
  await dialogHasFocus(page);
  await scanBoth(page, 'organisation, add unit dialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Groups' }).click();
  await expect(page.getByRole('heading', { name: 'Groups', level: 1 })).toBeVisible();
  const groupRow = page.locator('[data-group]').filter({ hasText: groupName });
  await expect(groupRow).toBeVisible();
  await scanBoth(page, 'groups');
  await groupRow.getByRole('button', { name: 'Members' }).click();
  await dialogHasFocus(page);
  // The member list loads after the dialog opens; scan it, not the loading line.
  await expect(dialog.getByRole('checkbox').first()).toBeVisible();
  await scanBoth(page, 'groups, members dialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Members' }).click();
  await expect(page.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible();
  const unitsButton = page
    .locator('[data-member="sales@nordic.test"]')
    .getByRole('button', { name: /Units and groups/ });
  await expect(unitsButton).toBeVisible();
  // The members page with `org.units` on carries the extra "Units and groups" buttons.
  await scanBoth(page, 'members, with units and groups');
  await unitsButton.click();
  await dialogHasFocus(page);
  await expect(dialog.locator(`[data-unit="${child}"]`)).toBeVisible();
  await scanBoth(page, 'members, units and groups dialog');
});
