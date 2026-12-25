// Access rules on `nordic` (track TUI02). The unit field (step TUI02S04b): chosen from the tree of
// units by keyboard in the form, read by its name in the detail and the list, filtered by, and
// still read by its name once the unit is archived.
import { expect, type Page, test } from '@playwright/test';
import { picture } from './flow-picture';
import { signIn, unique } from './helpers';
import { NORDIC, type UnitSetup, unitSetup } from './unit-field';

let setup: UnitSetup | undefined;
test.afterEach(async () => {
  await setup?.restore();
  setup = undefined;
});

const main = (page: Page) => page.getByRole('main');

test('a unit field: choose, read, filter, archive', async ({ page }) => {
  test.setTimeout(240_000);
  const s = await unitSetup();
  setup = s;
  const lower = s.lower.name.en;
  const deal = unique('Deal');
  await signIn(page, 'admin@nordic.test', NORDIC);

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
