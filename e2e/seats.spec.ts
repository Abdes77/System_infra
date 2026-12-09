// Seats bought at signup are the workspace's seat limit: a visitor buys two seats on the fake
// Checkout page of tools/stripe-mock, lands in the new workspace as its owner, invites one
// colleague who accepts, and a second invitation is refused with the seat-limit message.
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { call, tenantHost, unique } from './helpers';
import { emailedCode } from './ui';

const APP = 'app.localhost:3000';

const inboxDir = (): string => {
  const dir = process.env.FAKE_INBOX_DIR || '.tmp/inbox-e2e';
  return isAbsolute(dir) ? dir : join(import.meta.dirname, '..', dir);
};

/** The messages in the fake inbox to `email`, oldest first. */
function messagesTo(email: string): { subject: string; text: string; html: string }[] {
  try {
    return readdirSync(inboxDir())
      .filter((n) => n.endsWith('.json'))
      .sort()
      .map((n) => JSON.parse(readFileSync(join(inboxDir(), n), 'utf8')))
      .filter((m) => m.to?.toLowerCase() === email.toLowerCase());
  } catch {
    return [];
  }
}

/** The path and query of the accept link in the invitation email to `email`. */
async function invitationLink(email: string): Promise<string> {
  let link = '';
  await expect
    .poll(
      () => {
        const body = messagesTo(email)
          .map((m) => `${m.text} ${m.html}`)
          .join(' ');
        link = body.match(/\/accept-invitation\?id=[0-9a-zA-Z-]+/)?.[0] ?? '';
        return link;
      },
      // The mail is sent by the job auth.invitation.email, a second or two after the request.
      { message: `no invitation arrived for ${email}`, timeout: 30_000 },
    )
    .not.toBe('');
  return link;
}

const seatsText = (page: Page) => page.locator('[data-slot="seats"]');

const invite = async (page: Page, email: string, role: string) => {
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('checkbox', { name: role, exact: true }).first().click();
  await page.getByRole('button', { name: 'Send invitation' }).click();
};

test('two seats bought at signup: one colleague joins, a second invitation is refused', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const owner = `${unique('owner')}@seats.test`;
  const company = unique('Seats');
  const subdomain = unique('seats');
  const host = tenantHost(subdomain);

  // Sign up with two seats and pay on the fake Checkout page.
  const ownerContext = await browser.newContext();
  const page = await ownerContext.newPage();
  await page.goto(`http://${APP}/signup`);
  await page.getByLabel('Email').fill(owner);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill(await emailedCode(owner, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByLabel('Seats').fill('2');
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page).toHaveURL(new RegExp(`^http://${subdomain}\\.ws\\.localhost:3000/`), {
    timeout: 45_000,
  });
  await expect(page.getByRole('heading', { name: `Welcome to ${company}` })).toBeVisible();

  // The owner sees the two seats bought: one used (the owner), two in all.
  await page.goto(`http://${host}/settings/members`);
  await expect(page.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible();
  await expect(seatsText(page)).toHaveText('Seats used: 1 of 2');
  const listed = await call(page, host, 'members.list');
  expect(listed.data.seats).toEqual({ used: 1, limit: 2 });

  // Invite a colleague as sales; the invitation takes the second seat.
  const colleague = `${unique('colleague')}@seats.test`;
  await invite(page, colleague, 'Sales');
  await expect(page.locator(`[data-invitation="${colleague}"]`)).toContainText('Sales');
  await expect(seatsText(page)).toHaveText('Seats used: 2 of 2');

  // The colleague follows the link, signs in with an emailed code and arrives as sales.
  const link = await invitationLink(colleague);
  const colleagueContext = await browser.newContext();
  const colleaguePage = await colleagueContext.newPage();
  await colleaguePage.goto(`http://${host}${link}`);
  await colleaguePage.getByLabel('Email').fill(colleague);
  const before = messagesTo(colleague).length;
  await colleaguePage.getByRole('button', { name: 'Send code' }).click();
  await colleaguePage.getByLabel('Code').fill(await emailedCode(colleague, before));
  await colleaguePage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(colleaguePage).toHaveURL(`http://${host}/`);
  const me = await call(colleaguePage, host, 'me.get');
  expect(me.status).toBe(200);
  expect(me.data.tenant.subdomain).toBe(subdomain);
  expect(me.data.roles.map((r: { key: string }) => r.key)).toEqual(['sales']);
  await colleagueContext.close();

  // The invitation became a member and still holds the same seat.
  await page.reload();
  await expect(page.locator(`[data-member="${colleague}"]`)).toContainText('Sales');
  await expect(page.locator(`[data-invitation="${colleague}"]`)).toHaveCount(0);
  await expect(seatsText(page)).toHaveText('Seats used: 2 of 2');

  // No seat is left: a second invitation is refused and leaves no row behind.
  const second = `${unique('second')}@seats.test`;
  await invite(page, second, 'Viewer');
  await expect(page.getByRole('alert').filter({ hasText: 'No seat is left' })).toContainText(
    '2 of 2 seats',
  );
  await expect(page.locator(`[data-invitation="${second}"]`)).toHaveCount(0);
  await page.reload();
  await expect(seatsText(page)).toHaveText('Seats used: 2 of 2');
  await expect(page.locator(`[data-invitation="${second}"]`)).toHaveCount(0);
  // The API refuses it the same way: SEAT_LIMIT with the seats used and the limit.
  const after = await call(page, host, 'members.list');
  const salesRoles = after.data.members.find((m: { email: string }) => m.email === colleague)
    ?.roleIds as string[];
  const refused = await call(page, host, 'members.invite', { email: second, roleIds: salesRoles });
  expect(refused.status).toBe(402);
  expect(refused.data).toMatchObject({ code: 'SEAT_LIMIT', data: { used: 2, limit: 2 } });
  await ownerContext.close();
});
