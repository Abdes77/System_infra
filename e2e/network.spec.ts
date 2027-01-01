// Settings, Network (TUI02S13): the list of networks on `nordic`. The development stack sets no
// `x-forwarded-for` itself, so each context sends the address it comes from. A range without the
// admin's address is refused and nothing is stored; with it the warning comes and the list is
// saved; a member who was signed in before, from another address, is told that the workspace can
// only be used from its own networks. The list is emptied again from the allowed address.
import { expect, type Page, test } from '@playwright/test';
import { picture } from './flow-picture';
import { call, openSettings, signIn, tenantHost } from './helpers';

const NORDIC = tenantHost('nordic');
const ALLOWED = { 'x-forwarded-for': '203.0.113.7' };
const OUTSIDE = { 'x-forwarded-for': '198.51.100.9' };

const stored = async (page: Page) => (await call(page, NORDIC, 'signin.networkGet')).data;

/** Empties the list and proves that none is left; also when nothing was saved. */
async function emptyList(page: Page): Promise<void> {
  const { version, active } = await stored(page);
  if (active) {
    const emptied = await call(page, NORDIC, 'signin.networkSet', { cidrs: [], version });
    expect(emptied.status).toBe(200);
  }
  expect(await stored(page)).toMatchObject({ cidrs: [], active: false });
}

test('an admin keeps the list of networks and cannot lock themselves out', async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await browser.newContext({ extraHTTPHeaders: ALLOWED });
  const other = await browser.newContext({ extraHTTPHeaders: OUTSIDE });
  try {
    const page = await admin.newPage();
    const viewer = await other.newPage();
    await signIn(page, 'admin@nordic.test', NORDIC);
    // Signed in before the list is saved: a session that the list then shuts out.
    await signIn(viewer, 'viewer@nordic.test', NORDIC);
    try {
      await openSettings(page, NORDIC, 'Network');
      const main = page.getByRole('main');
      await expect(main.getByText('People can work from anywhere.')).toBeVisible();
      await expect(main.locator('[data-slot="network-address"]')).toHaveText('203.0.113.7');
      const save = main.getByRole('button', { name: 'Save' });
      const warning = page.getByRole('dialog');

      // --- A range without the own address.
      await main.getByRole('button', { name: 'Add a range' }).click();
      await main.getByLabel('Range 1', { exact: true }).fill('192.0.2.0/24');
      await save.click();
      await warning.getByRole('button', { name: 'Save and apply' }).click();
      await expect(main.locator('[data-slot="network-problem"]')).toContainText(
        'Your own address 203.0.113.7 is in none of these ranges. Nothing was saved.',
      );
      expect(await stored(page)).toMatchObject({ cidrs: [], active: false });
      await picture(page, 'network-refused');

      // --- With it: the warning, then the list is saved.
      await main.getByRole('button', { name: 'Add my address' }).click();
      await expect(main.getByLabel('Range 2', { exact: true })).toHaveValue('203.0.113.7/32');
      await save.click();
      await expect(warning).toContainText('From the next minute on');
      await picture(page, 'network-warning');
      await warning.getByRole('button', { name: 'Save and apply' }).click();
      await expect(
        main.getByRole('status').filter({ hasText: 'The list is saved.' }),
      ).toBeVisible();
      expect(await stored(page)).toMatchObject({
        cidrs: ['192.0.2.0/24', '203.0.113.7/32'],
        active: true,
      });
      await picture(page, 'network');

      await viewer.goto(`http://${NORDIC}/`);
      await expect(
        viewer.getByRole('heading', {
          name: 'This workspace can only be used from its own networks.',
        }),
      ).toBeVisible();
    } finally {
      await emptyList(page);
    }
  } finally {
    await admin.close();
    await other.close();
  }
});
