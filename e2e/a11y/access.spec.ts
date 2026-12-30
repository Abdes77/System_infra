// Accessibility scans of the access screens of track TUI02, in the default language and in the
// right-to-left test language. See e2e/a11y/scan.ts. Step TUI02S04b: the form with the open unit
// picker, and the list filtered by a unit.
import { expect, test } from '@playwright/test';
import { signIn } from '../helpers';
import { NORDIC, type UnitSetup, unitSetup } from '../unit-field';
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
