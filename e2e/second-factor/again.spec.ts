// A sign-in that is too old for what is asked, on an open page: the window over it, in which the
// person signs in again while what they typed stays. The form is the invitation of a colleague in the
// settings of acme; no page asks for a fresh sign-in yet, so its first send is answered here with the
// refusal the server gives. Everything after that is the real server: the cookie that ends with the
// first factor of a person with an authenticator is the browser's, shared by all its tabs.
import { expect, type Page, test } from '@playwright/test';
import { totpCode } from '../admin/helpers';
import { browserFetch, unique } from '../helpers';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
import {
  ACME,
  APP,
  addPasskey,
  authenticator,
  enrolThroughApi,
  enter,
  inside,
  makeAdmin,
  newMember,
} from './people';

const FORM = `http://${ACME}/settings/members`;
const field = (page: Page) => page.getByLabel('Email address');
const send = (page: Page) => page.getByRole('button', { name: 'Send invitation' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Sign in again' });
const appCode = (page: Page) => dialog(page).getByLabel('Code from the app');

/** Opens the form in the settings of acme and fills it in; resolves to what was typed. */
async function fillIn(page: Page): Promise<string> {
  const typed = `${unique('colleague')}@e2e.test`;
  await page.goto(FORM);
  await field(page).fill(typed);
  await page.getByRole('group', { name: 'Roles' }).getByRole('checkbox').first().click();
  return typed;
}

/** The next save of this page is refused as the server refuses an old sign-in, the others are not. */
async function refuseNext(page: Page): Promise<void> {
  const answer = {
    ...{ defined: true, code: 'SIGNIN_REQUIRED', status: 403, message: '' },
    data: { reason: 'fresh' },
  };
  await page.route(
    '**/api/rpc/members/invite',
    (route) => route.fulfill({ status: 403, json: { json: answer } }),
    { times: 1 },
  );
}

/** The first factor in the window: the code from the email, to the address that stands there. */
async function firstFactor(page: Page, email: string): Promise<void> {
  await expect(dialog(page).getByLabel('Email')).toHaveValue(email);
  await expect(dialog(page).getByLabel('Email')).not.toBeEditable();
  const before = messagesTo(email).length;
  await dialog(page).getByRole('button', { name: 'Send code' }).click();
  await dialog(page)
    .getByLabel('Code')
    .fill(await emailedCode(email, before));
  await dialog(page).getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** The person is told to save again; what they typed is there, and this time it is taken. */
async function saveAgain(page: Page, typed: string): Promise<void> {
  await expect(page.getByText('You are signed in. Save again.')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue(typed);
  await send(page).click();
  await expect(page.getByText(`Invitation sent to ${typed}.`)).toBeVisible();
}

/** What a page hears when the person looks at another window and comes back. */
const lookAway = (page: Page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new Event('focus'));
  });

test('typed, saved, signed in again with the code from the email, saved: the text stayed', async ({
  page,
}) => {
  const email = newMember('acme');
  makeAdmin(email);
  await signInOnPage(page, ACME, email);
  await inside(page, ACME);
  const typed = await fillIn(page);
  await refuseNext(page);
  await send(page).click();
  // The keyboard is in the window, and goes back to where it was.
  await expect(dialog(page).getByRole('button', { name: 'Send code' })).toBeFocused();
  await firstFactor(page, email);
  await expect(dialog(page)).toHaveCount(0);
  await expect(send(page)).toBeFocused();
  await saveAgain(page, typed);
});

test('while the authenticator is asked for, this tab and another keep what was typed', async ({
  page,
  context,
}) => {
  const email = newMember('acme');
  makeAdmin(email);
  const { secret } = await enrolThroughApi(page, ACME, email);
  await context.clock.install();
  await signInOnPage(page, ACME, email);
  await enter(page, totpCode(secret));
  await inside(page, ACME);
  const typed = await fillIn(page);
  const second = await context.newPage();
  const typedThere = await fillIn(second);

  /** What either tab asks the API for from now on. */
  const asked: string[] = [];
  const note = () => {
    for (const tab of [page, second]) {
      tab.on('request', (r) => r.url().includes('/api/rpc/') && asked.push(r.url()));
    }
  };
  await refuseNext(page);
  await send(page).click();
  await firstFactor(page, email);
  await expect(appCode(page)).toBeFocused();
  // The server itself knows nobody now.
  expect((await browserFetch(page, ACME, '/api/auth/get-session')).body).toBeNull();
  note();
  // The polls fall due, and the person looks at the second tab.
  await context.clock.fastForward(31_000);
  await second.bringToFront();
  for (const tab of [page, second]) await lookAway(tab);
  // Whatever they would ask, also a second later, has left before their answer to this question.
  await context.clock.runFor(1_000);
  for (const tab of [page, second]) await browserFetch(tab, ACME, '/api/auth/get-session');
  expect(asked).toEqual([]);
  await expect(field(second)).toHaveValue(typedThere);
  await send(second).click();
  await expect(second.getByText('You are signing in again in another tab.')).toBeVisible();
  await expect(field(second)).toHaveValue(typedThere);

  await page.bringToFront();
  await appCode(page).fill(totpCode(secret));
  await appCode(page).press('Enter');
  await saveAgain(page, typed);
  await expect(field(second)).toHaveValue(typedThere);
  await expect(second).toHaveURL(FORM);

  // Another time, much later, the person closes the window at the code.
  await context.clock.fastForward(11 * 60_000);
  await field(page).fill(typed);
  await page.getByRole('group', { name: 'Roles' }).getByRole('checkbox').first().click();
  await refuseNext(page);
  await send(page).click();
  await firstFactor(page, email);
  await expect(appCode(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toContainText('You are signed out at the moment.');
  await expect(field(second)).toHaveValue(typedThere);
  await dialog(page).getByRole('button', { name: 'Leave this page' }).click();
  await expect(page).toHaveURL(`http://${ACME}/login`);
  await expect(second).toHaveURL(`http://${ACME}/login`);
});

test("with a passkey in a tab of the platform's; the page before has not moved", async ({
  page,
  context,
}) => {
  const email = newMember('acme');
  makeAdmin(email);
  const device = await authenticator(page);
  await addPasskey(page, email);
  await signInOnPage(page, ACME, email);
  await inside(page, ACME);
  const typed = await fillIn(page);
  await refuseNext(page);
  await send(page).click();
  const opened = context.waitForEvent('page');
  await dialog(page).getByRole('link', { name: 'Sign in with a passkey' }).click();
  const tab = await opened;
  await expect(tab).toHaveURL(new RegExp(`^http://${APP}/login\\?.*again=1`));
  await device.shareWith(await authenticator(tab));
  await tab.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(tab).toHaveURL(`http://${ACME}/signed-in`);
  await expect(tab.getByRole('status')).toContainText('Close this tab');
  await tab.close();
  await page.bringToFront();
  await saveAgain(page, typed);
});
