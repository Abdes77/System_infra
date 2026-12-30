// The sign-in rules of a workspace (`/settings/sign-in`) and signing a member out, against the real
// server. Every test that changes rules has a workspace of its own (`ownWorkspaces`), which no other
// file knows, so nothing has to be put back and no seeded workspace changes.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { totpCode } from '../admin/helpers';
import { apiSignIn, browserFetch, unique } from '../helpers';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
import {
  ageSignIns,
  enrolThroughApi,
  enter,
  inside,
  keyOf,
  type OwnWorkspace,
  ownWorkspaces,
  signInHere,
  view,
} from './people';

interface Place {
  host: string;
  /** The founder, who administers it. */
  admin: string;
  mia: string;
}
type Name = 'requires' | 'methods' | 'kept' | 'shared';
const places = {} as Record<Name, Place>;

test.beforeAll(() => {
  test.setTimeout(90_000);
  const what: Record<Name, Partial<OwnWorkspace>> = {
    requires: { features: ['signin.policy'] },
    methods: { features: ['signin.policy', 'signin.methods'] },
    kept: { policy: { methods: ['email-code'], idleMinutes: 90, absoluteHours: 721 } },
    shared: { features: ['signin.policy'] },
  };
  const names = Object.keys(what) as Name[];
  const list = names.map((key) => {
    // A subdomain is letters and digits.
    const name = unique('rules').replace(/[^a-z0-9]/g, '');
    return { ...what[key], name, people: [`mia@${name}.test`] };
  });
  const made = ownWorkspaces(list);
  for (const [i, key] of names.entries()) {
    const { name, people } = list[i] as (typeof list)[number];
    const host = `${made[i]?.host}:3000`;
    places[key] = { host, admin: `admin@${name}.test`, mia: people[0] as string };
  }
});

const RULES = '/settings/sign-in';
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });
const question = (page: Page) => page.getByRole('dialog', { name: 'Save these rules?' });
const idle = (page: Page) => page.getByLabel('An unused sign-in ends after', { exact: true });
const idleUnit = (page: Page) => page.getByLabel('Unit: An unused sign-in ends after');
const said = (page: Page) => page.getByRole('main').getByRole('status');

/** Another browser with the person signed in, their page open. */
async function browserOf(browser: Browser, host: string, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signInOnPage(page, host, email);
  await inside(page, host);
  return page;
}
const signedIn = async (page: Page, host: string) =>
  (await browserFetch(page, host, '/api/auth/get-session')).body !== null;
/** The person looks at the window again, and it learns that their sign-in ended. */
async function comesBackToSignIn(page: Page, host: string): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(`http://${host}/login`);
}

/**
 * The outbox applies saved rules a second time, a moment after the save, and with that it ends a
 * sign-in that waits for its second step just then: that person would sign in once more. The test is
 * about the way through the set-up, so it goes on once that is over.
 */
async function rulesSettled(host: string): Promise<void> {
  const tenant = `(select tenant_id from platform.tenant_domains
                    where hostname = ${literal(host.replace(/:\d+$/, ''))})`;
  const open = `where topic = 'signin.policy_changed' and tenant_id = ${tenant}`;
  const waiting = `select count(*) filter (where processed_at is null) || ' of ' || count(*) from (
    select topic, tenant_id, processed_at from tenant.outbox_v2
    union all select topic, tenant_id, processed_at from tenant.outbox) o ${open}`;
  await expect
    .poll(() => psql(waiting, { db: 'erp_e2e' }).trim(), { timeout: 20_000 })
    .toBe('0 of 1');
}

test('a second step is required: the count is right, and the others set one up', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const { host, admin, mia } = places.requires;
  const { secret } = await enrolThroughApi(page, host, admin);
  await signInOnPage(page, host, admin);
  await enter(page, totpCode(secret));
  await inside(page, host);
  // One person with two devices: two sign-ins.
  const laptop = await browserOf(browser, host, mia);
  const phone = await browserOf(browser, host, mia);

  // Settings leads there: nothing is set yet.
  await page.goto(`http://${host}/settings`);
  await page.getByRole('main').getByRole('link', { name: 'Sign-in rules' }).click();
  await expect(page).toHaveURL(`http://${host}${RULES}`);
  await expect(page.getByText('Nothing is set yet.')).toBeVisible();
  await page.getByRole('radio', { name: 'Required' }).click();
  await save(page).click();
  await expect(question(page)).toContainText('This ends 2 sign-ins. The people sign in again.');
  await expect(question(page)).toContainText('Everybody without a second step is signed out');
  // Asking ended nothing.
  expect(await signedIn(laptop, host)).toBe(true);
  await question(page).getByRole('button', { name: 'Save' }).click();
  await expect(said(page)).toHaveText('Saved. 2 sign-ins were ended.');
  expect(await signedIn(page, host)).toBe(true);
  expect(await signedIn(phone, host)).toBe(false);
  await phone.context().close();

  // The page that was open leads to the sign-in, through the set-up and to the start page.
  await comesBackToSignIn(laptop, host);
  await rulesSettled(host);
  await signInHere(laptop, mia);
  await expect(view(laptop, 'intro')).toBeVisible();
  await laptop.getByRole('button', { name: 'Set up' }).click();
  await enter(laptop, totpCode(await keyOf(laptop)));
  await laptop.getByLabel('I have saved these codes').click();
  await laptop.getByRole('button', { name: 'Continue' }).click();
  await inside(laptop, host);
  await laptop.context().close();
});

test('a sign-in older than 15 minutes: signed in again over the form, every value stays; passwords are then offered', async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const { host, admin } = places.methods;
  await signInOnPage(page, host, admin);
  await inside(page, host);
  await page.goto(`http://${host}${RULES}`);
  for (const name of ['Passkey', 'Google', 'Microsoft']) {
    await page.getByRole('switch', { name }).click();
  }
  await idle(page).fill('45');
  await idleUnit(page).selectOption({ label: 'Minutes' });
  await page.getByLabel('With “Stay signed in”, an unused sign-in ends after').fill('7');
  ageSignIns(admin, 1);

  await save(page).click();
  const again = page.getByRole('dialog', { name: 'Sign in again' });
  await expect(again.getByLabel('Email')).toHaveValue(admin);
  const before = messagesTo(admin).length;
  await again.getByRole('button', { name: 'Send code' }).click();
  await again.getByLabel('Code').fill(await emailedCode(admin, before));
  await again.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('You are signed in. Save again.')).toBeVisible();
  await expect(again).toHaveCount(0);

  await expect(page.getByRole('switch', { name: 'Password' })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Google' })).not.toBeChecked();
  await expect(idle(page)).toHaveValue('45');
  await expect(idleUnit(page)).toHaveValue('minutes');
  await save(page).click();
  await question(page).getByRole('button', { name: 'Save' }).click();
  await expect(said(page)).toContainText('Saved.');
  await page.reload();
  await expect(idle(page)).toHaveValue('45');
  await expect(page.getByRole('switch', { name: 'Passkey' })).not.toBeChecked();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`http://${host}/login`);
  await expect(visitor.getByRole('button', { name: 'Use a password' })).toBeVisible();
  await expect(visitor.getByText('Sign in with Google')).toHaveCount(0);
  await visitor.context().close();
});

test('rules kept without the feature: the members page leads to them, and they are loosened', async ({
  page,
}) => {
  const { host, admin } = places.kept;
  await signInOnPage(page, host, admin);
  await inside(page, host);
  await page.goto(`http://${host}/settings`);
  await expect(page.getByRole('main').getByRole('link', { name: 'Members' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign-in rules' })).toHaveCount(0);
  await page.getByRole('main').getByRole('link', { name: 'Members' }).click();
  await page.getByRole('link', { name: 'How people sign in to this workspace' }).click();
  await expect(page).toHaveURL(`http://${host}${RULES}`);
  await expect(page.getByText('These rules were set earlier and stay in force.')).toBeVisible();
  const main = page.getByRole('main');
  // As they are stored, never rounded.
  await expect(main).toContainText('90 minutes');
  await expect(main).toContainText('721 hours');
  await expect(main.getByRole('switch')).toHaveCount(0);
  await main.getByRole('button', { name: 'Loosen: How long a sign-in lasts' }).click();
  const asked = page.getByRole('dialog', { name: 'Go back to the usual limits?' });
  await expect(asked).toContainText('12 hours');
  await asked.getByRole('button', { name: 'Loosen' }).click();
  await expect(said(page).first()).toHaveText('The rules were loosened.');
  await expect(main).toContainText('12 hours');
  await expect(main).toContainText('90 days');
  await expect(main.getByRole('button', { name: /^Loosen/ })).toHaveCount(0);
});

test('another administrator changes the rules in between: both are shown, and one chooses', async ({
  page,
}) => {
  const { host, admin, mia } = places.shared;
  await signInOnPage(page, host, admin);
  await inside(page, host);
  await page.goto(`http://${host}${RULES}`);
  await idle(page).fill('3');
  const other = await apiSignIn(mia, host);
  const read = (await other.call('signin.policyGet')).data as { policy: object; version: number };
  const theirs = { policy: { ...read.policy, absoluteHours: 48, rememberIdleDays: 1 } };
  const set = await other.call('signin.policySet', { ...theirs, version: read.version });
  expect(set.status, JSON.stringify(set.data)).toBe(200);

  await save(page).click();
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toContainText('Somebody else changed the rules in the meantime.');
  await expect(alert.locator('[data-part="absoluteHours"]')).toContainText('Now: 2 days');
  await expect(alert.locator('[data-part="absoluteHours"]')).toContainText('Your choice: 90 days');
  await expect(alert.locator('[data-part="idleMinutes"]')).toContainText('Your choice: 3 hours');
  await alert.getByRole('button', { name: 'Go on with my choice' }).click();
  await expect(idle(page)).toHaveValue('3');
  await save(page).click();
  await question(page).getByRole('button', { name: 'Save' }).click();
  await expect(said(page)).toContainText('Saved.');
  const now = (await other.call('signin.policyGet')).data;
  expect(now).toMatchObject({
    version: 2,
    policy: { idleMinutes: 180, rememberIdleDays: 30, absoluteHours: 2160 },
  });
});

test('a member is signed out of the workspace, and may sign in again', async ({
  page,
  browser,
}) => {
  const { host, admin, mia } = places.kept;
  await signInOnPage(page, host, admin);
  await inside(page, host);
  const laptop = await browserOf(browser, host, mia);
  await page.goto(`http://${host}/settings/members`);
  const row = (email: string) => page.locator(`[data-member="${email}"]`);
  await expect(row(admin)).toBeVisible();
  await expect(row(admin).getByRole('button', { name: /^More/ })).toHaveCount(0);
  const signOut = async () => {
    await row(mia).getByRole('button', { name: /^More/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out of this workspace' }).click();
    const asked = page.getByRole('dialog');
    await expect(asked).toContainText(`Sign ${mia} out of this workspace?`);
    await asked.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(asked).toHaveCount(0);
  };
  await signOut();
  await expect(said(page)).toHaveText(`Ended 1 sign-in of ${mia}.`);
  await expect(row(mia).getByRole('button', { name: /^More/ })).toBeFocused();
  await comesBackToSignIn(laptop, host);
  await signOut();
  await expect(said(page)).toHaveText(`${mia} was not signed in.`);
  // Not removed: the same person comes in again.
  await signInHere(laptop, mia);
  await inside(laptop, host);
  await laptop.context().close();
});
