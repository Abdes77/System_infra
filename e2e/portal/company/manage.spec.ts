// The company's side of its portal, done in the app (QU23.25 to QU23.28): an admin switches the portal
// on, invites a customer, changes what they may see, switches the portal off while the customer's page
// is open, and on, ends their sessions, disables them, lets them ask for a code again and removes them.
// What each does is looked at on the customer's own page. In `globex`. The switch stands in the middle:
// what follows it is the time the portal's API keeps its answer, which `start.spec.ts` waits for.
import { type Browser, expect, type Page, test } from '@playwright/test';
import {
  type ApiSession,
  apiSignIn,
  browserFetch,
  openSettings,
  signIn,
  tenantHost,
  unique,
} from '../../helpers';
import { messagesTo } from '../../ui';
import {
  askingForCode,
  noIds,
  noRawKeys,
  passTime,
  portalHost,
  portalSeed,
  portalSignIn,
  serverSays,
  switchPortal,
} from '../helpers';

const WORKSPACE = tenantHost('globex');
const HOST = portalHost('globex');
const GLOBEX = `http://${HOST}`;
const ids = portalSeed.globex;
const POLL = 31_000;
/** How often this one customer asks for a code: the server's limit of a person is looked at. */
const CODES = 8;

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const quote = (page: Page) => page.locator(`[data-row-id="${ids.gamma_quote}"]`);

let office: ApiSession;
const email = `${unique('gina')}@e2e.test`;
const NAME = 'Gina Guest';

test.beforeAll(async () => {
  office = await apiSignIn('admin@globex.test', WORKSPACE);
  await switchPortal(office, false);
});
test.afterAll(async () => {
  // The journey removes its customer itself; this is for one that stopped on the way.
  const { data } = await office.call('portalUsers.list', { search: email });
  for (const { id } of data.users) await office.call('portalUsers.remove', { id });
  await switchPortal(office, false);
});

/** What the page of the admin offers for the customer, and what it says once it was done. */
function atOffice(page: Page) {
  const row = page.locator(`[data-person="${email}"]`);
  const said = page.locator('[data-slot="portal-said"]');
  return {
    row,
    said,
    async choose(action: string) {
      await row.getByRole('button', { name: `Actions for ${email}` }).click();
      await page.locator(`[data-action="${action}"]`).click();
    },
    async confirm(name: string) {
      await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    },
    /** The switch of the portal, saved. */
    async save() {
      await button(page, 'Save').click();
    },
  };
}

/** The customer's own page, in a browser where nobody of the company is. */
async function customerPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.clock.install();
  return page;
}

test('a portal from the switch to the customer’s screen, and what the admin takes away again', async ({
  browser,
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, 'admin@globex.test', WORKSPACE);
  const settings = atOffice(page);
  const portalOn = page.getByRole('switch', { name: 'Customers can use the portal' });

  // --- On.
  await openSettings(page, WORKSPACE, 'Customer portal');
  await expect(title(page, 'Customer portal')).toBeVisible();
  await expect(page.getByLabel('Address of the portal', { exact: true })).toHaveValue(`${GLOBEX}/`);
  await expect(page.getByText('The portal is off, so nobody can open this address.')).toBeVisible();
  await expect(portalOn).not.toBeChecked();
  await portalOn.click();
  await settings.save();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open the portal in a new tab' })).toHaveAttribute(
    'href',
    `${GLOBEX}/`,
  );

  // --- Invited, with a record and a role.
  await button(page, 'Invite a customer').click();
  const drawer = page.getByRole('dialog', { name: 'Invite a customer' });
  await drawer.getByLabel('Email address').fill(email);
  await drawer.getByLabel('Name').fill(NAME);
  await drawer.getByLabel('Type of record').selectOption({ label: 'Company' });
  // Without a record the drawer says so, and the list of records does not lie over the sentence.
  await drawer.getByRole('button', { name: 'Send invitation' }).click();
  // A trial click fails when something else lies where the sentence stands.
  await drawer
    .getByText('Choose the record, or choose “No record” as the type.')
    .click({ trial: true });
  const record = drawer.getByRole('combobox', { name: 'Record', exact: true });
  await expect(record).toBeFocused();
  await record.fill('Gamma');
  await drawer.getByRole('option', { name: 'Gamma Studio' }).click();
  await drawer.getByRole('checkbox', { name: 'Customer', exact: true }).click();
  await noIds(page);
  await noRawKeys(page);
  await drawer.getByRole('button', { name: 'Send invitation' }).click();
  await expect(settings.said).toHaveText(`Invitation sent to ${email}.`);
  await expect(drawer).toBeHidden();
  await expect(button(page, 'Invite a customer')).toBeFocused();
  for (const said of [NAME, 'Gamma Studio', 'Customer', 'Invited', 'Never']) {
    await expect(settings.row).toContainText(said);
  }
  await noIds(page);
  await noRawKeys(page);

  // --- The link of the mail leads the customer to their first page.
  const [invitation] = messagesTo(email);
  const link = /http:\/\/[^\s"<>]+#email=[^\s"<>]+/.exec(invitation?.text ?? '')?.[0] ?? '';
  expect(link, invitation?.text).toContain(`${GLOBEX}/signin#email=`);
  await serverSays('globex', 'open');
  const guest = await customerPage(browser);
  await guest.goto(link);
  await expect(guest.getByLabel('Email')).toHaveValue(email);
  const arrived = askingForCode('globex', email, CODES);
  await button(guest, 'Send code').click();
  await guest.getByLabel('Code', { exact: true }).fill(await arrived());
  await button(guest, 'Sign in').click();
  await expect(title(guest, 'Home')).toBeVisible();
  await expect(quote(guest)).toBeVisible();
  await noIds(guest);
  await quote(guest).click();
  // The deal of the quote is one they may not read: said in words, without its id.
  await expect(title(guest, 'Quote')).toBeVisible();
  await expect(guest.getByText('A record you cannot see')).toBeVisible();
  await noIds(guest);
  await noRawKeys(guest);
  await guest.goBack();
  await expect(quote(guest)).toBeVisible();

  // --- Another role: the open page follows within a poll.
  await page.reload();
  await expect(settings.row).toContainText('Active');
  await expect(settings.row).not.toContainText('Never');
  const change = page.getByRole('dialog', { name: `Change ${NAME}` });
  const customerRole = change.getByRole('checkbox', { name: 'Customer', exact: true });
  await settings.choose('change');
  await customerRole.click();
  await button(page, 'Save').last().click();
  await expect(settings.said).toHaveText(`${NAME} was saved.`);
  await passTime(guest, POLL);
  await expect(guest.getByText('Nothing has been shared with you yet.')).toBeVisible();
  await expect(guest.getByText(/Gamma/)).toHaveCount(0);
  await settings.choose('change');
  await expect(customerRole).not.toBeChecked();
  await customerRole.click();
  await button(page, 'Save').last().click();
  await expect(change).toBeHidden();
  await passTime(guest, POLL);
  await expect(quote(guest)).toBeVisible();

  // --- Off, while the customer's page is open: menu, name and page go, the sentence stands. The page's
  // clock stands still, so that it asks once the API knows of the switch: one that asks before finds
  // its session ended, and stands at the sign-in page (`gone.spec.ts`).
  await guest.clock.pauseAt(await guest.evaluate(() => Date.now() + 100));
  await portalOn.click();
  await settings.save();
  await expect(page.getByRole('dialog')).toContainText('Switch the customer portal off?');
  await settings.confirm('Switch off');
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  await expect(button(page, 'Save')).toBeFocused();
  await serverSays('globex', 'none');
  await passTime(guest, POLL);
  await guest.clock.resume();
  await expect(title(guest, 'There is no portal at this address')).toBeVisible();
  await expect(guest.getByRole('navigation')).toHaveCount(0);
  await expect(guest.locator('[data-slot="user-menu"], [data-row-id]')).toHaveCount(0);
  await expect(guest.getByText(/Gamma|Gina Guest/)).toHaveCount(0);
  await noRawKeys(guest);

  // --- And on: the address answers again; the session of before is over, and a new code opens it.
  await portalOn.click();
  await settings.save();
  await expect(page.getByRole('link', { name: 'Open the portal in a new tab' })).toBeVisible();
  await serverSays('globex', 'open');
  await guest.goto(`${GLOBEX}/`);
  await expect(title(guest, 'Sign in')).toBeVisible();
  await portalSignIn(guest, email, CODES);
  await guest.goto(`${GLOBEX}/`);
  await expect(quote(guest)).toBeVisible();

  // --- Sessions ended: signed out, and in again with a new code.
  await settings.choose('sessions');
  await expect(settings.said).toHaveText(`1 session ended for ${email}.`);
  await passTime(guest, POLL);
  await expect(title(guest, 'Sign in')).toBeVisible();
  await expect(guest.getByText(/Gamma|Gina Guest/)).toHaveCount(0);
  await portalSignIn(guest, email, CODES);
  await guest.goto(`${GLOBEX}/`);
  await expect(quote(guest)).toBeVisible();

  // --- Disabled: signed out within a poll, and no code comes.
  await settings.choose('disable');
  await expect(page.getByRole('dialog')).toContainText(`Disable ${NAME}?`);
  await settings.confirm('Disable');
  await expect(settings.said).toHaveText(`${NAME} is disabled and signed out.`);
  await expect(settings.row).toContainText('Disabled');
  await passTime(guest, POLL);
  await expect(title(guest, 'Sign in')).toBeVisible();
  /** Asks for a code as the page does; answers how many mails it brought. */
  const ask = async (): Promise<number> => {
    askingForCode('globex', email, CODES);
    const before = messagesTo(email).length;
    const start = await browserFetch(guest, HOST, '/api/portal/signin/start', { email });
    expect(start.status).toBe(200);
    return messagesTo(email).length - before;
  };
  expect(await ask(), 'a code for somebody who is disabled').toBe(0);
  await settings.choose('enable');
  await expect(settings.said).toHaveText(`${NAME} can sign in again.`);

  // --- A code again: the hour's five are used up (three of them above), until the admin gives them anew.
  // The limit of three from one network does not count here: a local run knows no network.
  for (const code of ['fourth', 'fifth']) expect(await ask(), code).toBe(1);
  expect(await ask(), 'a sixth code in the hour').toBe(0);
  await settings.choose('reset');
  await expect(settings.said).toHaveText(`${email} can ask for a sign-in code again.`);
  await portalSignIn(guest, email, CODES);
  await guest.goto(`${GLOBEX}/`);
  await expect(quote(guest)).toBeVisible();

  // --- Removed: found by a search that finds nobody afterwards.
  await page.getByLabel('Search by email address or name').fill(email);
  await expect(page.locator('[data-person]')).toHaveCount(1);
  await settings.choose('remove');
  await settings.confirm('Remove');
  await expect(settings.said).toHaveText(`${NAME} was removed.`);
  await expect(page.getByText('No customer matches this search and state.')).toBeVisible();
  await expect(settings.said).toBeFocused();
  await noRawKeys(page);
  await passTime(guest, POLL);
  await expect(title(guest, 'Sign in')).toBeVisible();
  await guest.context().close();
});
