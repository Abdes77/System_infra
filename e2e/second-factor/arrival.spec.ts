// Where a person arrives after signing in, and who enters: the page asked for, the workspace the
// platform address was asked to open, a set-up of one's own free will. And two people in one browser
// on the platform address, where no `me.get` says who is signed in: a sign-in or sign-out in one tab
// reaches the other tab's list of workspaces at once, and nobody enters through the other's session.
import { expect, type Page, test } from '@playwright/test';
import { totpCode } from '../admin/helpers';
import { call } from '../helpers';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
import {
  ACME,
  APP,
  ageSignIns,
  codesOf,
  enrolThroughApi,
  enter,
  GLOBEX,
  keyOf,
  newMember,
  PATH,
  signInHere,
  view,
} from './people';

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
  await tab2.getByRole('button', { name: 'Send code', exact: true }).click();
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

const WANTED = '/p/anything?view=1';
const next = encodeURIComponent(WANTED);
const hostName = (host: string) => host.replace(/:\d+$/, '');
/** The platform's sign-in page, asked to open that page of the workspace. */
const opens = (host: string) => `http://${APP}/login?workspace=${hostName(host)}&next=${next}`;
const emailOf = async (page: Page, host: string) =>
  (await call(page, host, 'me.get')).data.user.email;

test('a page asked for without a session is reached after signing in, also with an authenticator', async ({
  page,
}) => {
  const email = newMember('acme');
  await page.goto(`http://${ACME}${WANTED}`);
  await expect(page).toHaveURL(`http://${ACME}/login`);
  // The page is kept through a reload.
  await page.reload();
  await signInHere(page, email);
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);

  // An expired cookie, and the second factor on the way.
  await page.context().clearCookies();
  const { secret } = await enrolThroughApi(page, ACME, email);
  await page.goto(`http://${ACME}${WANTED}`);
  await expect(page).toHaveURL(`http://${ACME}/login`);
  await signInHere(page, email);
  await expect(view(page, 'code')).toBeVisible();
  await enter(page, totpCode(secret));
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
});

test('after signing out nothing is kept for the next person', async ({ page }) => {
  await signInOnPage(page, ACME, newMember('acme'));
  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`http://${ACME}/login`);
  expect(await page.evaluate(() => history.state.signinNext)).toBeUndefined();
});

test('the signup: with an authenticator there and back, and a sign-out in another tab leaves nothing of the form', async ({
  context,
}) => {
  const email = newMember('acme');
  const tab1 = await context.newPage();
  const { secret } = await enrolThroughApi(tab1, ACME, email);
  // The signup has its own sign-in; the second factor is on its page, which leads back.
  await tab1.goto(`http://${APP}/signup`);
  const before = messagesTo(email).length;
  await tab1.getByLabel('Email').fill(email);
  await tab1.getByRole('button', { name: 'Send code', exact: true }).click();
  await tab1.getByLabel('Code').fill(await emailedCode(email, before));
  await tab1.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(view(tab1, 'code')).toBeVisible();
  await expect(tab1).toHaveURL(`http://${APP}${PATH}?next=%2Fsignup`);
  await enter(tab1, totpCode(secret));
  await expect(tab1).toHaveURL(/\/signup(\?|$)/);
  await expect(tab1.getByText(`Signed in as ${email}`)).toBeVisible();
  await tab1.getByLabel('Workspace name').fill('Acme Ltd');

  // The person signs out in another tab: the form here is not left for the next one.
  const tab2 = await context.newPage();
  await tab2.goto(`http://${APP}/`);
  await expect(owner(tab2)).toHaveText(email);
  await tab2.getByRole('button', { name: 'Sign out' }).click();
  await expect(tab2).toHaveURL(`http://${APP}/login`);
  await expect(tab1.getByLabel('Email')).toBeVisible(TOLD);
  await expect(tab1.getByLabel('Workspace name')).toHaveCount(0);
  await expect(tab1.locator('body')).not.toContainText(email);
  await expect(tab1).toHaveURL(/\/signup(\?|$)/);
});

test('the platform address opens the workspace and the page it was asked for', async ({ page }) => {
  const email = newMember('acme');
  await page.goto(opens(ACME));
  await signInHere(page, email);
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
  expect(await emailOf(page, ACME)).toBe(email);
});

test('an unknown workspace ends in the picker, which says so', async ({ page }) => {
  await page.goto(`http://${APP}/login?workspace=nobody.ws.localhost`);
  await signInHere(page, newMember('acme'));
  await expect(page).toHaveURL(`http://${APP}/`);
  await expect(page.getByRole('alert')).toContainText(
    'no workspace at the address nobody.ws.localhost',
  );
  await expect(workspace(page, ACME)).toBeVisible();
});

test("the first person's session is left on the platform: the second is asked and enters as themselves", async ({
  page,
}) => {
  const first = newMember('acme');
  const second = newMember('acme');
  await signInOnPage(page, APP, first);
  await expect(owner(page)).toHaveText(first);

  await page.goto(opens(ACME));
  const goOn = page.getByRole('button', { name: `Continue as ${first}` });
  await expect(goOn).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveCount(0);
  expect((await call(page, ACME, 'me.get')).status).toBe(401);
  await page.goto(opens(ACME));
  await page.getByRole('button', { name: 'Somebody else' }).click();
  await expect(page.getByLabel('Email')).toBeFocused();
  await signInHere(page, second);
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
  expect(await emailOf(page, ACME)).toBe(second);

  // The one whose session it is goes on with one press.
  await page.goto(opens(ACME));
  await page.getByRole('button', { name: `Continue as ${second}` }).click();
  await expect(page).toHaveURL(`http://${ACME}${WANTED}`);
});

test('a workspace that refuses the hand-off: too old, no access, or its own page', async ({
  page,
}) => {
  const email = newMember('acme');
  await signInOnPage(page, APP, email);
  await expect(owner(page)).toHaveText(email);
  ageSignIns(email, 13);
  await workspace(page, ACME).click();
  await expect(page.getByRole('alert')).toContainText('asks for a more recent sign-in');
  await page.getByRole('button', { name: /^Sign in again to open/ }).click();
  await expect(page).toHaveURL(`http://${APP}/login?workspace=${hostName(ACME)}&again=1`);
  await signInHere(page, email);
  await expect(page).toHaveURL(new RegExp(`^http://${ACME.replaceAll('.', '\\.')}/`));

  // No member of globex.
  await page.goto(opens(GLOBEX));
  await page.getByRole('button', { name: `Continue as ${email}` }).click();
  await expect(page.getByRole('alert')).toContainText('has no access for this account');

  // globex asks for an authenticator, and takes the emailed code on its own page.
  const other = newMember('globex');
  await page.goto(`${opens(GLOBEX)}&again=1`);
  await signInHere(page, other);
  await expect(page).toHaveURL(`http://${GLOBEX}/login?next=${next}`);
});

for (const [name, host] of [
  ['a workspace that does not ask for one', ACME],
  ['the platform address', APP],
] as const) {
  test(`an authenticator of one's own free will, to the codes, on ${name}`, async ({ page }) => {
    const email = newMember('acme');
    const back = host === ACME ? WANTED : '/signup';
    const own = `http://${host}${PATH}?setup=1&next=${encodeURIComponent(back)}`;
    await signInOnPage(page, host, email);
    await expect(page).not.toHaveURL(/login/);
    await page.goto(own);
    await expect(view(page, 'intro')).toContainText(email);
    await page.getByRole('button', { name: 'Set up' }).click();
    const dead = await keyOf(page);
    await page.reload();
    await page.getByRole('button', { name: 'Set up' }).click();
    const secret = await keyOf(page);
    expect(secret).not.toBe(dead);
    // The answer to the first code reaches the browser's cookies, but not the page.
    await page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async (input, init) => {
        const response = await real(input, init);
        if (!String(input).endsWith('/verify-totp')) return response;
        document.documentElement.dataset.lost = String(response.status);
        throw new TypeError('Failed to fetch');
      };
    });
    await enter(page, totpCode(secret));
    await expect(view(page, 'codes')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-lost', '200');
    expect(await codesOf(page)).toHaveLength(10);
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await page.getByLabel('I have saved these codes').click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page).toHaveURL(`http://${host}${back}`);

    // Asked for again, it says that it is done and leads back.
    await page.goto(own);
    await expect(view(page, 'already')).toContainText(email);
    await page.getByRole('button', { name: 'Go back' }).click();
    await expect(page).toHaveURL(`http://${host}${back}`);
    await page.context().clearCookies();
    await signInOnPage(page, host, email);
    await expect(view(page, 'code')).toBeVisible();
  });
}
