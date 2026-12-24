// The Connections page (docs/design/part-08.md 4.2): an administrator adds an `http` connection
// with a bearer token, sees the token only as "Set", tests it against the file fake of the egress
// gate (the call never leaves the machine), reads the recent calls, clears the token and removes
// the connection. The fake folder shows the call with the placeholder and never the token. A sales
// user has no menu entry and no page.
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { call, settingsNames, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const root = join(import.meta.dirname, '..');

const egressDir = (): string => {
  const dir = process.env.FAKE_EGRESS_DIR || '.tmp/egress-e2e';
  return isAbsolute(dir) ? dir : join(root, dir);
};

interface FakeCall {
  request: { method: string; url: string; headers: Record<string, string>; secretNames: string[] };
}

/** The calls the fake received since `since` (ms) whose URL path is `basePath` or under it. */
function callsSince(since: number, basePath: string): { raw: string; call: FakeCall }[] {
  let names: string[] = [];
  try {
    names = readdirSync(egressDir()).filter((n) => /^call-\d+-.*\.json$/.test(n));
  } catch {
    return [];
  }
  return names
    .filter((n) => Number(n.split('-')[1]) >= since)
    .sort()
    .map((n) => readFileSync(join(egressDir(), n), 'utf8'))
    .map((raw) => ({ raw, call: JSON.parse(raw) as FakeCall }))
    .filter(({ call: c }) => {
      const path = new URL(c.request.url).pathname;
      return path === basePath || path.startsWith(`${basePath}/`);
    });
}

test('an administrator adds, tests, reads the calls of, clears and removes a connection', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const startedAt = Date.now();
  const key = unique('conn').replace('-', '_');
  const name = unique('Connection');
  const token = `tok-${unique('secret')}`;
  const basePath = `/${key}`;

  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  // The whole way through the menu: the company's "Settings" group holds "All settings".
  const menu = page.locator('[data-slot="sidebar"]');
  await menu.getByRole('button', { name: 'Settings', exact: true }).click();
  await menu.getByRole('link', { name: 'All settings' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Connections', exact: true }).click();
  await expect(page).toHaveURL(`http://${ACME}/settings/connections`);
  await expect(page.getByRole('heading', { name: 'Connections', level: 1 })).toBeVisible();

  // --- Add: the connector type, the name and key, the base URL, bearer and the token.
  await page.getByRole('button', { name: 'Add connection' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a connection' });
  await dialog.getByLabel('Connector', { exact: true }).selectOption('http');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel('Key', { exact: true }).fill(key);
  await dialog.getByLabel('Base URL').fill(`https://api.example.com${basePath}`);
  await dialog.getByLabel('Authentication').selectOption('bearer');
  await dialog.getByLabel('Token', { exact: true }).fill(token);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText(`${name} was added.`)).toBeVisible();
  const row = page.locator(`[data-connection="${key}"]`);
  await expect(row).toBeVisible();
  await expect(row).toContainText('api.example.com');

  // --- The token is "Set" and nowhere on the page or in the list answer.
  await expect(row.locator('[data-slot="connection-secrets"]')).toContainText('1 of');
  await row.getByRole('button', { name: `Edit: ${name}` }).click();
  const edit = page.getByRole('dialog', { name: `Edit ${name}` });
  await expect(edit.locator('[data-secret="token"] [data-slot="secret-state"]')).toHaveText(
    'Token: Set',
  );
  expect(await page.content()).not.toContain(token);
  expect(await page.locator('body').innerText()).not.toContain(token);
  const values = await page
    .locator('input, textarea')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  expect(values.join('\n')).not.toContain(token);
  await edit.getByRole('button', { name: 'Cancel' }).click();
  await expect(edit).toHaveCount(0);
  const listed = await call(page, ACME, 'connections.list');
  expect(listed.status).toBe(200);
  expect(JSON.stringify(listed.data)).toContain(key);
  expect(JSON.stringify(listed.data)).not.toContain(token);

  // --- Test: the fake answers 200 {}.
  await page.goto(`http://${ACME}/settings/connections`);
  await page
    .locator(`[data-connection="${key}"]`)
    .getByRole('button', { name: `Test: ${name}` })
    .click();
  const result = page.locator('[data-slot="test-result"]');
  await expect(result).toHaveAttribute('data-ok', 'true');
  await expect(result).toContainText('the test passed with status 200');

  // --- Recent calls: the GET with source "Test".
  await page
    .locator(`[data-connection="${key}"]`)
    .getByRole('button', { name: `Recent calls: ${name}` })
    .click();
  const drawer = page.getByRole('dialog', { name: `Recent calls of ${name}` });
  const callRow = drawer.locator('[data-call]').first();
  await expect(callRow).toBeVisible();
  await expect(callRow).toContainText('GET');
  await expect(callRow).toContainText('Test');
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toHaveCount(0);

  // --- The fake folder: the call with the placeholder, never the token.
  await expect.poll(() => callsSince(startedAt, basePath).length).toBeGreaterThanOrEqual(1);
  const seen = callsSince(startedAt, basePath);
  for (const { raw } of seen) expect(raw).not.toContain(token);
  const made = seen.find(({ call: c }) => c.request.method === 'GET');
  expect(made?.call.request.headers.authorization).toBe('Bearer {{secret:token}}');
  expect(made?.raw).toContain('{{secret:token}}');
  expect(made?.call.request.secretNames).toEqual(['token']);

  // --- Clear the token: "Not set".
  await page
    .locator(`[data-connection="${key}"]`)
    .getByRole('button', { name: `Edit: ${name}` })
    .click();
  const again = page.getByRole('dialog', { name: `Edit ${name}` });
  await again.getByRole('button', { name: 'Clear: Token' }).click();
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(`${name} was saved.`)).toBeVisible();
  await expect(again).toHaveCount(0);
  await page
    .locator(`[data-connection="${key}"]`)
    .getByRole('button', { name: `Edit: ${name}` })
    .click();
  await expect(
    page
      .getByRole('dialog', { name: `Edit ${name}` })
      .locator('[data-secret="token"] [data-slot="secret-state"]'),
  ).toHaveText('Token: Not set');
  await page
    .getByRole('dialog', { name: `Edit ${name}` })
    .getByRole('button', { name: 'Cancel' })
    .click();

  // --- Remove.
  await page
    .locator(`[data-connection="${key}"]`)
    .getByRole('button', { name: `Remove: ${name}` })
    .click();
  await page
    .getByRole('dialog', { name: `Remove ${name}?` })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(page.getByText(`${name} was removed.`)).toBeVisible();
  await expect(page.locator(`[data-connection="${key}"]`)).toHaveCount(0);
});

test('a sales user has no Connections entry and gets the not-found page', async ({ page }) => {
  await signIn(page, 'sales@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  expect(await settingsNames(page, ACME)).not.toContain('Connections');
  await page.goto(`http://${ACME}/settings/connections`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
