// Accessibility scans of the Connections page (docs/design/part-08.md 4.2): the list, the add
// dialog with a type chosen, the edit dialog and the calls drawer, in the default language and in
// the test language. See e2e/a11y/scan.ts.
import { expect, test } from '@playwright/test';
import { signIn, tenantHost, unique } from '../helpers';
import { scanBoth } from './scan';

const ACME = tenantHost('acme');

test.use({ viewport: { width: 1600, height: 1000 } });

test('connections: list, add, edit and calls', async ({ page }) => {
  test.setTimeout(180_000);
  const key = unique('a11y').replace('-', '_');
  const name = unique('Scanned');
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/settings/connections`);
  await expect(page.getByRole('heading', { name: 'Connections', level: 1 })).toBeVisible();

  // A connection to show in the list; the page lists it when its form closes.
  await page.getByRole('button', { name: 'Add connection' }).click();
  const add = page.getByRole('dialog', { name: 'Add a connection' });
  await add.getByLabel('Connector', { exact: true }).selectOption('http');
  await expect(add.getByLabel('Base URL')).toBeVisible();
  await scanBoth(page, 'connections, add dialog');
  await add.getByLabel('Name', { exact: true }).fill(name);
  await add.getByLabel('Key', { exact: true }).fill(key);
  await add.getByLabel('Base URL').fill(`https://api.example.com/${key}`);
  await add.getByLabel('Authentication').selectOption('bearer');
  await add.getByLabel('Token', { exact: true }).fill(unique('token'));
  await add.getByRole('button', { name: 'Create' }).click();
  const row = page.locator(`[data-connection="${key}"]`);
  await expect(row).toBeVisible();
  await scanBoth(page, 'connections, list');

  await row.getByRole('button', { name: `Edit: ${name}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${name}` });
  await expect(edit.locator('[data-secret="token"] [data-slot="secret-state"]')).toBeVisible();
  await scanBoth(page, 'connections, edit dialog');
  await edit.getByRole('button', { name: 'Cancel' }).click();
  await expect(edit).toHaveCount(0);

  await row.getByRole('button', { name: `Test: ${name}` }).click();
  await expect(page.locator('[data-slot="test-result"]')).toHaveAttribute('data-ok', 'true');
  await row.getByRole('button', { name: `Recent calls: ${name}` }).click();
  const drawer = page.getByRole('dialog', { name: `Recent calls of ${name}` });
  await expect(drawer.locator('[data-call]').first()).toBeVisible();
  await scanBoth(page, 'connections, recent calls');
  await drawer.getByRole('button', { name: 'Close' }).click();

  // Leave the workspace as it was.
  await row.getByRole('button', { name: `Remove: ${name}` }).click();
  await page
    .getByRole('dialog', { name: `Remove ${name}?` })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(row).toHaveCount(0);
});
