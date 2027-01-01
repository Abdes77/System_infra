// The line above Today that asks a member without a name for it once (TUI04; docs/DECISIONS.md,
// "KEEPER own name"): two invited people of acme. One says "Later", the other gives a name by the
// keyboard alone. Scanned in English and `ar-XB`, wide and on a phone.
import { expect, type Page, test } from '@playwright/test';
import {
  type ApiSession,
  apiSignIn,
  browserFetch,
  expectToday,
  signIn,
  tenantHost,
  unique,
} from '../helpers';
import { scan, scanBoth } from './scan';

const ACME = tenantHost('acme');
const WIDE = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844 };

let boss: ApiSession;
const invited: string[] = [];

/** A new member of acme with the admin's role, signed in on `page`; they have no name. */
async function colleague(page: Page): Promise<void> {
  const email = `${unique('own-name')}@example.test`;
  const me = (await boss.call('me.get')).data;
  const invitation = (
    await boss.call('members.invite', { email, roleIds: me.roles.map((r: { id: string }) => r.id) })
  ).data;
  await signIn(page, email, ACME);
  const accept = '/api/auth/organization/accept-invitation';
  const accepted = await browserFetch(page, ACME, accept, { invitationId: invitation.id });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  invited.push(email);
}

test.beforeAll(async () => {
  boss = await apiSignIn('admin@acme.test', ACME);
});

test.afterAll(async () => {
  const { members } = (await boss.call('members.list')).data as {
    members: { userId: string; email: string }[];
  };
  for (const { userId } of members.filter((m) => invited.includes(m.email))) {
    await boss.call('members.remove', { userId });
  }
});

const line = (page: Page) => page.locator('[data-slot="own-name"]');

test('a member without a name is asked once: Later, and a name by keyboard', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(WIDE);

  await test.step('the line, scanned wide and on a phone, in both directions', async () => {
    await colleague(page);
    await page.goto(`http://${ACME}/`);
    await expectToday(page, ACME, 'Acme');
    await expect(line(page).getByLabel('What is your name?')).toBeVisible();
    await scanBoth(page, 'Today with the line for the own name, wide');
    await page.setViewportSize(PHONE);
    await scanBoth(page, 'Today with the line for the own name, phone');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.setViewportSize(WIDE);
  });

  await test.step('Later: gone for good, and the title has the focus', async () => {
    await line(page).getByRole('button', { name: 'Later' }).click();
    await expect(line(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeFocused();
    await page.reload();
    await expectToday(page, ACME, 'Acme');
    await page.waitForLoadState('networkidle');
    await expect(line(page)).toHaveCount(0);
  });

  await test.step('a name by the keyboard alone; another page has no line', async () => {
    const context = await browser.newContext({ viewport: WIDE });
    try {
      const other = await context.newPage();
      await colleague(other);
      await other.goto(`http://${ACME}/settings`);
      await expect(other.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      await expect(line(other)).toHaveCount(0);
      await other.goto(`http://${ACME}/`);
      const field = line(other).getByLabel('What is your name?');
      await field.focus();
      await other.keyboard.press('Enter');
      await expect(line(other).getByRole('alert')).toHaveText('Enter your name.');
      await expect(field).toBeFocused();
      await scan(other, 'Today with the line for the own name, refused');
      await other.keyboard.type('Ana Lopez');
      await other.keyboard.press('Tab');
      await expect(line(other).getByRole('button', { name: 'Save' })).toBeFocused();
      await other.keyboard.press('Enter');
      await expect(line(other)).toHaveCount(0);
      await expect(other.getByText('Your name is saved.')).toBeVisible();
      await expect(other.locator('[data-slot="user-menu"]')).toContainText('Ana Lopez');
      await other.reload();
      await expectToday(other, ACME, 'Acme');
      await expect(other.locator('[data-slot="user-menu"]')).toContainText('Ana Lopez');
      await expect(line(other)).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
