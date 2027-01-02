// Roles, rules and the version history in the builder, on acme: the admin creates a role with a
// `unique()` name that reads, creates and updates companies, hides their phone and allows no
// deletes, publishes, invites a `unique()` address with that role on the members screen and the
// invited person accepts through the fake inbox: they see no phone and have no delete. Then
// `sales2@acme.test` (reserved for role changes) is changed to viewer while it is signed in: its
// create button goes without signing in again. A rollback in the version history removes the role.
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import {
  type ApiSession,
  apiSignIn,
  call,
  expectToday,
  signIn,
  tenantHost,
  unique,
} from './helpers';
import { emailedCode } from './ui';

const ACME = tenantHost('acme');

type Draft = { draft: { open: boolean; rev: number } };
type Config = {
  pages: { id: string; key: string }[];
  roles: { id: string; key: string; name: { en: string } }[];
  recordTypes: {
    id: string;
    key: string;
    fields: { id: string; key: string }[];
    access: Record<'read' | 'create' | 'update' | 'delete', { allow: boolean }>;
  }[];
};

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

let admin: ApiSession | undefined;
let publishedBefore: number | undefined;
let rolledBack = false;
let guestEmail: string | undefined;
let sales2: { userId: string; roleIds: string[] } | undefined;

test.afterEach(async () => {
  if (!admin) return;
  // Back to what acme had: sales2 as sales, the guest gone, no open draft, the version before.
  if (sales2) {
    await admin.call('members.setRoles', sales2);
    sales2 = undefined;
  }
  if (guestEmail) {
    const listing = (await admin.call('members.list')).data;
    const member = listing?.members.find((m: { email: string }) => m.email === guestEmail);
    if (member) await admin.call('members.remove', { userId: member.userId });
    const invitation = listing?.invitations.find((i: { email: string }) => i.email === guestEmail);
    if (invitation) await admin.call('members.revokeInvitation', { invitationId: invitation.id });
    guestEmail = undefined;
  }
  const draft = (await admin.call('builder.draftGet')).data as Draft;
  if (draft.draft.open) await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
  const versions = (await admin.call('builder.versions')).data.versions as { version: number }[];
  if (
    !rolledBack &&
    publishedBefore !== undefined &&
    (versions[0]?.version ?? 0) > publishedBefore
  ) {
    await admin.call('builder.rollback', { toVersion: publishedBefore });
  }
  admin = undefined;
});

const resolved = async (page: Page): Promise<Config> =>
  (await call(page, ACME, 'config.resolved')).data.config as Config;

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

test('a new role hides a field and allows no delete; a role change and a rollback reach the app', async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  publishedBefore = (
    (await session.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version;

  const adminContext = await browser.newContext();
  const page = await adminContext.newPage();
  await signIn(page, 'admin@acme.test', ACME);
  const before = await resolved(page);
  const company = before.recordTypes.find((t) => t.key === 'company');
  const phoneId = company?.fields.find((f) => f.key === 'phone')?.id as string;
  expect(phoneId).toBeTruthy();

  // --- The role: reads, creates and updates companies, hides the phone, allows no deletes.
  const roleName = unique('Auditor');
  await page.goto(`http://${ACME}/builder`);
  await tab(page, 'Roles').click();
  await page.getByRole('button', { name: 'New role' }).click();
  await page.locator('[data-slot="role-form"]').getByLabel('Text in en').fill(roleName);
  await page.getByRole('button', { name: 'Create role' }).click();
  const work = page.locator('[data-slot="role-work"]');
  await expect(work).toBeVisible();
  const type = work.locator('[data-slot="role-type"][data-type-key="company"]');
  for (const action of ['Read', 'Create', 'Update']) {
    await type.getByLabel(`${action}: Companies`, { exact: true }).selectOption('all');
  }
  await expect(type.getByLabel('Delete: Companies', { exact: true })).toHaveValue('none');
  await type.getByRole('button', { name: /^Fields/ }).click();
  await type.getByLabel('Phone in Companies', { exact: true }).selectOption('hidden');
  await expect(type.getByRole('button', { name: 'Fields (1 limited)' })).toBeVisible();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

  // The version history lists the publish, with its author.
  await tab(page, 'Versions').click();
  const newest = page.locator('[data-slot="version-row"]').first();
  await expect(newest).toContainText('Publish');
  await expect(newest).toContainText('Published');
  const publishedVersion = Number(await newest.getAttribute('data-version'));
  expect(publishedVersion).toBeGreaterThan(publishedBefore ?? 0);

  const withRole = await resolved(page);
  expect(withRole.roles.some((r) => r.name.en === roleName)).toBe(true);

  // --- Invite an address with that role on the members screen; accept through the inbox.
  const guest = `${unique('auditor')}@example.test`;
  guestEmail = guest;
  await page.goto(`http://${ACME}/settings/members`);
  await page.getByLabel('Email address').fill(guest);
  await page.getByRole('checkbox', { name: roleName, exact: true }).first().click();
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.locator(`[data-invitation="${guest}"]`)).toContainText(roleName);

  const link = await invitationLink(guest);
  const guestContext = await browser.newContext();
  const guestPage = await guestContext.newPage();
  const recordCalls: string[] = [];
  guestPage.on('request', (request) => {
    if (request.url().includes('/api/rpc/records/')) recordCalls.push(request.url());
  });
  await guestPage.goto(`http://${ACME}${link}`);
  await guestPage.getByLabel('Email').fill(guest);
  const inboxBefore = messagesTo(guest).length;
  await guestPage.getByRole('button', { name: 'Send code', exact: true }).click();
  await guestPage.getByLabel('Code').fill(await emailedCode(guest, inboxBefore));
  await guestPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Today is there for a role the company made too. This one may read no task and no deal: the
  // page says so, without an error, and asks for no record.
  await expectToday(guestPage, ACME, 'Acme');
  const today = guestPage.getByRole('main');
  await expect(today).toContainText('What your role cannot open is not listed here.');
  await guestPage.waitForLoadState('networkidle');
  await expect(today.locator('[data-block-id]')).toHaveCount(1);
  await expect(today.getByRole('alert')).toHaveCount(0);
  expect(recordCalls).toEqual([]);

  // The guest has the role, sees no phone and has no delete.
  const me = await call(guestPage, ACME, 'me.get');
  expect(me.data.roles.map((r: { name: { en: string } }) => r.name.en)).toEqual([roleName]);
  const seen = await resolved(guestPage);
  const seenCompany = seen.recordTypes.find((t) => t.key === 'company');
  expect(seenCompany?.fields.some((f) => f.key === 'phone')).toBe(false);
  expect(seenCompany?.fields.some((f) => f.key === 'name')).toBe(true);
  expect(seenCompany?.access.read.allow).toBe(true);
  expect(seenCompany?.access.create.allow).toBe(true);
  expect(seenCompany?.access.delete.allow).toBe(false);
  const listed = await call(guestPage, ACME, 'records.list', { typeId: company?.id });
  expect(listed.status).toBe(200);
  expect(listed.data.rows.length).toBeGreaterThan(0);
  for (const row of listed.data.rows as { values: Record<string, unknown> }[]) {
    expect(Object.keys(row.values)).not.toContain(phoneId);
  }
  const first = listed.data.rows[0] as { id: string; version: number };
  const removed = await call(guestPage, ACME, 'records.remove', {
    typeId: company?.id,
    id: first.id,
    expectedVersion: first.version,
  });
  expect(removed.status).toBe(403);
  await guestContext.close();

  // --- A role change reaches a signed-in user within 60 s, without signing in again.
  const sales2Context = await browser.newContext();
  const sales2Page = await sales2Context.newPage();
  await signIn(sales2Page, 'sales2@acme.test', ACME);
  const listPage = before.pages.find((p) => p.key === 'company_list')?.id as string;
  await sales2Page.goto(`http://${ACME}/p/${listPage}`);
  const list = sales2Page.getByRole('main').locator('[data-slot="list-block"]');
  // The list's one main button stands in the page's title row.
  const newRecord = sales2Page.getByRole('main').getByRole('button', { name: 'New record' });
  await expect(newRecord).toBeVisible();

  const members = (await session.call('members.list')).data.members as {
    userId: string;
    email: string;
    roleIds: string[];
  }[];
  const person = members.find((m) => m.email === 'sales2@acme.test');
  const viewer = before.roles.find((r) => r.key === 'viewer');
  expect(person && viewer).toBeTruthy();
  sales2 = { userId: person?.userId as string, roleIds: person?.roleIds as string[] };
  const changed = await session.call('members.setRoles', {
    userId: sales2.userId,
    roleIds: [viewer?.id],
  });
  expect(changed.status).toBe(200);
  // The server reads roles with a delay of up to 30 s and the screen asks every 30 s.
  await expect(newRecord).toBeHidden({ timeout: 65_000 });
  await expect(list.locator('tbody tr').first()).toBeVisible();
  await sales2Context.close();

  // --- Roll back to the version before: the role no longer exists.
  await page.goto(`http://${ACME}/builder`);
  await tab(page, 'Roles').click();
  await expect(page.locator('[data-slot="role-list"]').getByText(roleName)).toBeVisible();
  await tab(page, 'Versions').click();
  const target = publishedBefore ?? 0;
  await page.getByRole('button', { name: `Roll back to version ${target}`, exact: true }).click();
  const confirm = page.locator('[data-slot="rollback-confirm"]');
  await expect(confirm).toContainText(`Roll back to version ${target}?`);
  await confirm.getByRole('button', { name: `Confirm rollback to version ${target}` }).click();
  await expect(page.locator('[data-slot="versions-done"]')).toBeVisible();
  rolledBack = true;
  const top = page.locator('[data-slot="version-row"]').first();
  await expect(top).toContainText('Rollback');
  await expect(top).toContainText('Published');
  expect(Number(await top.getAttribute('data-version'))).toBeGreaterThan(publishedVersion);

  const after = await resolved(page);
  expect(after.roles.some((r) => r.name.en === roleName)).toBe(false);
  await tab(page, 'Roles').click();
  await expect(page.locator('[data-slot="role-list"]').getByText(roleName)).toHaveCount(0);
  await adminContext.close();
});
