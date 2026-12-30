// "Where you are signed in" of `/account`, against the real server: three browsers of one person,
// and one browser with a sign-in on the platform and one in a workspace.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { browserFetch } from '../helpers';
import { signInOnPage } from '../ui';
import { ACME, APP, inside, newMember } from './people';

const ACCOUNT = `http://${APP}/account`;
const rows = (page: Page) => page.locator('li[data-current]');
const AGENTS = {
  chrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  safari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
};

async function browserOf(browser: Browser, userAgent: string, email: string): Promise<Page> {
  const page = await (await browser.newContext({ userAgent })).newPage();
  await signInOnPage(page, APP, email);
  await expect(page).toHaveURL(`http://${APP}/`);
  return page;
}
const signedIn = async (page: Page, host: string) =>
  (await browserFetch(page, host, '/api/auth/get-session')).body !== null;

test('three browsers of one person: ending one leaves the other two', async ({ browser }) => {
  const email = newMember('acme');
  const firefox = await browserOf(browser, AGENTS.firefox, email);
  const safari = await browserOf(browser, AGENTS.safari, email);
  const chrome = await browserOf(browser, AGENTS.chrome, email);

  await chrome.goto(ACCOUNT);
  await expect(rows(chrome)).toHaveCount(3);
  await expect(rows(chrome).first()).toContainText('Chrome on Windows');
  await expect(rows(chrome).first()).toContainText('This one');
  await chrome
    .getByRole('button', { name: 'End the sign-in: Your account, Firefox on Linux' })
    .click();
  await expect(rows(chrome)).toHaveCount(2);
  await expect(rows(chrome).filter({ hasText: 'Firefox' })).toHaveCount(0);
  expect(await signedIn(firefox, APP)).toBe(false);
  expect(await signedIn(safari, APP)).toBe(true);
  expect(await signedIn(chrome, APP)).toBe(true);
  for (const page of [firefox, safari, chrome]) await page.context().close();
});

test('“End all others” ends the sign-in of a workspace in this browser too, as it says', async ({
  page,
  context,
}) => {
  const email = newMember('acme');
  await signInOnPage(page, ACME, email);
  await inside(page, ACME);
  const platform = await context.newPage();
  await signInOnPage(platform, APP, email);
  await expect(platform).toHaveURL(`http://${APP}/`);
  await platform.goto(ACCOUNT);
  await expect(rows(platform)).toHaveCount(2);
  await expect(rows(platform).filter({ hasText: 'Acme' })).toHaveCount(1);

  await platform.getByRole('button', { name: 'End all others' }).click();
  const question = platform.getByRole('dialog');
  await expect(question).toContainText(
    'This also signs you out of the workspaces open in this browser.',
  );
  await question.getByRole('button', { name: 'End all others' }).click();
  await expect(rows(platform)).toHaveCount(1);
  expect(await signedIn(page, ACME)).toBe(false);
  expect(await signedIn(platform, APP)).toBe(true);
});
