// Two people in one browser on the platform address, where no `me.get` says who is signed in: a
// sign-in or sign-out in one tab reaches the other tab's list of workspaces at once.
import { expect, type Page, test } from '@playwright/test';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
import { ACME, APP, GLOBEX, newMember } from './people';

const owner = (page: Page) => page.locator('[data-slot="picker-owner"]');
const workspace = (page: Page, host: string) =>
  page.getByRole('button').filter({ hasText: host.replace(/:\d+$/, '') });
/** The longest until the other tab has changed, in real time. */
const TOLD = { timeout: 2_000 };

/** Notes every text the page shows from now on; answers those with something of both. */
async function noteTexts(page: Page): Promise<(words: [string, string]) => Promise<string[]>> {
  await page.evaluate(() => {
    const texts: string[] = [];
    Object.assign(window, { shownTexts: texts });
    new MutationObserver(() => texts.push(document.body.textContent ?? '')).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  return async (words) => {
    const texts = await page.evaluate(
      () => (window as unknown as { shownTexts: string[] }).shownTexts,
    );
    expect(texts.length).toBeGreaterThan(0);
    return texts.filter((text) => words.every((word) => text.includes(word)));
  };
}

test('the workspace picker belongs to whoever signed in last in the browser', async ({
  context,
}) => {
  const first = newMember('acme');
  const second = newMember('globex');
  // The second person's tab stands on the sign-in page; a sign-in elsewhere leaves it alone.
  const tab2 = await context.newPage();
  await tab2.goto(`http://${APP}/login`);
  await tab2.getByLabel('Email').fill(second);

  const tab1 = await context.newPage();
  await signInOnPage(tab1, APP, first);
  await expect(workspace(tab1, ACME)).toBeVisible();
  await expect(owner(tab1)).toHaveText(first);
  await expect(tab2.getByLabel('Email')).toHaveValue(second);
  const withBoth = await noteTexts(tab1);

  await tab2.bringToFront();
  const before = messagesTo(second).length;
  await tab2.getByRole('button', { name: 'Send code' }).click();
  await tab2.getByLabel('Code').fill(await emailedCode(second, before));
  await tab2.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(owner(tab1)).toHaveText(second, TOLD);
  await expect(workspace(tab1, GLOBEX)).toBeVisible();
  await expect(workspace(tab1, ACME)).toHaveCount(0);
  // The first person's workspace was never on screen beside the second person's address.
  expect(await withBoth([second, 'acme.'])).toEqual([]);
  expect(await withBoth([first, 'globex.'])).toEqual([]);

  // The second person signs out: the first tab goes to the sign-in page as well.
  await expect(owner(tab2)).toHaveText(second);
  await tab2.getByRole('button', { name: 'Sign out' }).click();
  await expect(tab1).toHaveURL(`http://${APP}/login`, TOLD);
  await expect(tab1.getByLabel('Email')).toBeVisible();
  await expect(tab1.locator('body')).not.toContainText(second);
});
