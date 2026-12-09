import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { psql } from '../tools/db/lib.mjs';
import { call, signIn, tenantHost, unique } from './helpers';
import { emailedCode } from './ui';

const ACME = tenantHost('acme');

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

/**
 * The accept link of the invitation email to `email`, whole, as the invited person gets it: the
 * test opens it as it is, so a link to an address where the invitation cannot be accepted fails.
 */
async function invitationLink(email: string): Promise<string> {
  let link = '';
  await expect
    .poll(
      () => {
        const body = messagesTo(email)
          .map((m) => m.text)
          .join(' ');
        link = body.match(/https?:\/\/[^\s/]+\/accept-invitation\?id=[0-9a-zA-Z-]+/)?.[0] ?? '';
        return link;
      },
      // The mail is sent by the job auth.invitation.email, a second or two after the request.
      { message: `no invitation arrived for ${email}`, timeout: 30_000 },
    )
    .not.toBe('');
  return link;
}

const seatsText = (page: Page) => page.locator('[data-slot="seats"]');
async function seatsUsed(page: Page): Promise<number> {
  await expect(seatsText(page)).toHaveText(/Seats used: \d+/);
  return Number((await seatsText(page).textContent())?.match(/used: (\d+)/)?.[1]);
}

const invite = async (page: Page, email: string, role: string) => {
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('checkbox', { name: role, exact: true }).first().click();
  await page.getByRole('button', { name: 'Send invitation' }).click();
};

const acmeTenant = `(select tenant_id from platform.tenant_domains where hostname = 'acme.ws.localhost')`;

test('invite, accept, change roles, hit the seat limit, revoke and remove', async ({ browser }) => {
  test.setTimeout(240_000);
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, 'admin@acme.test', ACME);
  await admin.goto(`http://${ACME}/`);

  // The user menu leads to the screen.
  await admin.locator('[data-slot="user-menu"]').click();
  await admin.getByRole('menuitem', { name: 'Members' }).click();
  await expect(admin).toHaveURL(`http://${ACME}/settings/members`);
  await expect(admin.getByRole('heading', { name: 'Members', level: 1 })).toBeVisible();
  await expect(admin.locator('[data-member="admin@acme.test"]')).toContainText('Admin');
  const base = await seatsUsed(admin);
  // The seeded workspace has no seat limit: the page shows the seats used and nothing else.
  await expect(seatsText(admin)).not.toContainText(' of ');

  // Invite as sales: the seat count rises by one.
  const guest = `${unique('guest')}@example.test`;
  await invite(admin, guest, 'Sales');
  await expect(admin.locator(`[data-invitation="${guest}"]`)).toContainText('Sales');
  await expect.poll(() => seatsUsed(admin)).toBe(base + 1);

  // The invited person follows the link, signs in with an emailed code and arrives as sales.
  const link = await invitationLink(guest);
  const guestContext = await browser.newContext();
  const guestPage = await guestContext.newPage();
  // The email leads to the workspace the inviter was on, never to the shared address.
  expect(new URL(link).origin).toBe(`http://${ACME}`);
  await guestPage.goto(link);
  await guestPage.getByLabel('Email').fill(guest);
  const before = messagesTo(guest).length;
  await guestPage.getByRole('button', { name: 'Send code' }).click();
  await guestPage.getByLabel('Code').fill(await emailedCode(guest, before));
  await guestPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(guestPage).toHaveURL(`http://${ACME}/`);
  const me = await call(guestPage, ACME, 'me.get');
  expect(me.status).toBe(200);
  expect(me.data.roles.map((r: { key: string }) => r.key)).toEqual(['sales']);
  // A sales user has no members entry.
  await guestPage.locator('[data-slot="user-menu"]').click();
  await expect(guestPage.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await expect(guestPage.getByRole('menuitem', { name: 'Members' })).toHaveCount(0);
  await guestContext.close();

  // The invitation became a member; the seat is the same one.
  await admin.reload();
  const row = admin.locator(`[data-member="${guest}"]`);
  await expect(row).toContainText('Sales');
  await expect(admin.locator(`[data-invitation="${guest}"]`)).toHaveCount(0);
  expect(await seatsUsed(admin)).toBe(base + 1);

  // Change the roles of the new member.
  await row.getByRole('button', { name: 'Change roles' }).click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'Sales', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Viewer', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save roles' }).click();
  await expect(row.locator('[data-slot="member-roles"]')).toHaveText('Viewer');
  await admin.reload();
  await expect(admin.locator(`[data-member="${guest}"] [data-slot="member-roles"]`)).toHaveText(
    'Viewer',
  );

  // An invitation beyond the limit is refused with the seat message and leaves no row behind.
  const previous = psql(
    `select coalesce((select limits::text from platform.tenant_overrides where tenant_id = ${acmeTenant}), '')`,
    { db: 'erp_e2e' },
  );
  const used = base + 1;
  const restore = () =>
    psql(
      previous === ''
        ? `delete from platform.tenant_overrides where tenant_id = ${acmeTenant}`
        : `update platform.tenant_overrides set limits = '${previous}'::jsonb where tenant_id = ${acmeTenant}`,
      { db: 'erp_e2e' },
    );
  const limitIs = (limit: number | null) => async () =>
    (await call(admin, ACME, 'members.list')).data?.seats.limit === limit;
  const over = `${unique('over')}@example.test`;
  const later = `${unique('later')}@example.test`;
  try {
    psql(
      `insert into platform.tenant_overrides (tenant_id, limits) values (${acmeTenant}, '{"seats": ${used}}'::jsonb)
       on conflict (tenant_id) do update set limits = excluded.limits`,
      { db: 'erp_e2e' },
    );
    // The server reads a tenant's limits with a delay of up to 30 s.
    await expect.poll(limitIs(used), { timeout: 45_000, intervals: [1000] }).toBe(true);
    await admin.reload();
    await invite(admin, over, 'Viewer');
    await expect(admin.getByRole('alert').filter({ hasText: 'No seat is left' })).toContainText(
      `${used} of ${used} seats`,
    );
    await expect(admin.locator(`[data-invitation="${over}"]`)).toHaveCount(0);
    expect(await seatsUsed(admin)).toBe(used);
  } finally {
    restore();
  }
  await expect.poll(limitIs(null), { timeout: 45_000, intervals: [1000] }).toBe(true);

  // With the limit back, the invitation goes through and can be revoked.
  await admin.reload();
  await invite(admin, later, 'Viewer');
  const open = admin.locator(`[data-invitation="${later}"]`);
  await expect(open).toBeVisible();
  await expect.poll(() => seatsUsed(admin)).toBe(used + 1);
  await open.getByRole('button', { name: 'Revoke' }).click();
  await expect(open).toHaveCount(0);
  await expect.poll(() => seatsUsed(admin)).toBe(used);

  // Remove the member: the row and the seat go.
  await admin.locator(`[data-member="${guest}"]`).getByRole('button', { name: 'Remove' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(admin.locator(`[data-member="${guest}"]`)).toHaveCount(0);
  await expect.poll(() => seatsUsed(admin)).toBe(base);
  await admin.reload();
  await expect(admin.locator(`[data-member="${guest}"]`)).toHaveCount(0);
  expect(await seatsUsed(admin)).toBe(base);
  await adminContext.close();
});

test('a viewer has no members entry and the address is not found', async ({ page }) => {
  await signIn(page, 'viewer@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Members' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.goto(`http://${ACME}/settings/members`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  expect((await call(page, ACME, 'members.list')).status).toBe(403);
  await page.goto(`http://${ACME}/settings/staff-access`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});
