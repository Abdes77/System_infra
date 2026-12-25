// The support sign-in (step S070): a staff member signs in to the admin API (email code, then the
// authenticator code of the seeded `support@staff.test`) and starts a support session for a gallery
// user; the browser follows the one-time link, lands in the workspace with the support banner on
// every page, edits an item (audited with both identities) and ends the session.
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { api, apiSignIn, call, runCron, signIn, tenantHost, unique } from './helpers';
import { emailedCode, messagesTo } from './ui';

const GALLERY = tenantHost('gallery');
const ADMIN_API = 'localhost:3101';
const STAFF = { email: 'support@staff.test', totpSecret: 'ERPSUPPORTSTAFFTESTAUTHENTICATOR' };
const db = { db: 'erp_e2e' };

/** The authenticator-app code of a Base32 secret now (RFC 6238: SHA-1, six digits, 30 s). */
function totpCode(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/=+$/, '')) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const value = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}

/** The cookies a response sets, added to a `cookie` header (cleared ones removed). */
function withCookies(res: Response, before = ''): string {
  const jar = new Map<string, string>();
  for (const part of before.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name) jar.set(name, value.join('='));
  }
  for (const line of res.headers.getSetCookie()) {
    const [name, ...value] = (line.split(';')[0] ?? '').trim().split('=');
    if (!name) continue;
    if (/max-age=0\b/i.test(line) || value.join('=') === '') jar.delete(name);
    else jar.set(name, value.join('='));
  }
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

const post = (path: string, body: unknown, cookie = '') =>
  api(ADMIN_API, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

/** The number of messages in the fake inbox for an address. */
function inboxCount(email: string): number {
  const configured = process.env.FAKE_INBOX_DIR || '.tmp/inbox-e2e';
  const dir = isAbsolute(configured) ? configured : join(import.meta.dirname, '..', configured);
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')) as { to?: string })
      .filter((m) => m.to?.toLowerCase() === email.toLowerCase()).length;
  } catch {
    return 0;
  }
}

/** Signs the seeded support staff member in to the admin API; returns its cookie and staff id. */
async function staffSignIn(): Promise<{ cookie: string; staffId: string }> {
  const before = inboxCount(STAFF.email);
  const sent = await post('/api/auth/email-otp/send-verification-otp', {
    email: STAFF.email,
    type: 'sign-in',
  });
  expect(sent.status).toBe(200);
  const otp = await emailedCode(STAFF.email, before);
  const first = await post('/api/auth/sign-in/email-otp', { email: STAFF.email, otp });
  expect(first.status).toBe(200);
  const second = await post(
    '/api/auth/two-factor/verify-totp',
    { code: totpCode(STAFF.totpSecret) },
    withCookies(first),
  );
  expect(second.status, await second.clone().text()).toBe(200);
  const cookie = withCookies(second, withCookies(first));
  const me = await post('/api/rpc/staff/me', { json: {} }, cookie);
  expect(me.status).toBe(200);
  const staffId = ((await me.json()) as { json: { staffId: string } }).json.staffId;
  return { cookie, staffId };
}

const banner = (page: Page) => page.locator('[data-slot="support-banner"]');
const form = (page: Page) => page.getByRole('main').locator('[data-slot="form-block"]');
const control = (page: Page, fieldId: string) =>
  form(page).locator(`[data-field="${fieldId}"]`).locator('input, select, textarea').first();

type Field = { id: string; key: string };

test('staff start a support session; the browser lands with the banner, edits an item and ends it', async ({
  page,
}) => {
  // The user the staff member acts as, and an item of theirs, from the user's own session.
  const user = await apiSignIn('admin@gallery.test', GALLERY);
  const me = await user.call('me.get');
  expect(me.status).toBe(200);
  const tenantId = me.data.tenant.id as string;
  const userId = me.data.user.id as string;
  expect(me.data.support).toBeNull();
  const { data } = await user.call('config.resolved');
  const formPage = data.config.pages.find((p: { key: string }) => p.key === 'x_form').id as string;
  const item = data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string) => (item.fields as Field[]).find((f) => f.key === key)?.id as string;
  const [title, quantity] = [field('x_title'), field('x_quantity')];
  const name = unique('support');
  const made = await user.call('records.create', {
    typeId: item.id,
    values: { [title]: name, [quantity]: 1 },
  });
  expect(made.status).toBe(200);
  const id = made.data.id as string;

  try {
    // The admins' mail before the session: the job queue may deliver the email of
    // `staff_access.started` as soon as the session starts, before the page has landed.
    const mailed = messagesTo('admin@gallery.test').length;
    // The staff member starts the session from the admin API.
    const staff = await staffSignIn();
    const started = await post(
      '/api/rpc/support/start',
      { json: { staffId: staff.staffId, tenantId, userId, reason: 'E2E: the item quantity' } },
      staff.cookie,
    );
    expect(started.status, await started.clone().text()).toBe(200);
    const url = ((await started.json()) as { json: { url: string } }).json.url;
    expect(url).toMatch(new RegExp(`^http://${GALLERY}/api/handoff/redeem\\?token=[0-9a-f]{64}$`));

    // The browser follows the link and lands in the workspace, with the banner.
    await page.goto(url);
    await expect(page).toHaveURL(`http://${GALLERY}/`);
    await expect(banner(page)).toBeVisible();
    await expect(banner(page)).toContainText('Support session');
    const inBrowser = await call(page, GALLERY, 'me.get');
    expect(inBrowser.data).toMatchObject({
      user: { id: userId },
      support: { staffId: staff.staffId },
    });

    // The workspace's admins are told by email once the event is delivered (the stack's worker,
    // or the drain of the cron route).
    await runCron();
    await expect
      .poll(
        () =>
          messagesTo('admin@gallery.test')
            .slice(mailed)
            .some((m) => /^Support from support signed in as/.test(m.subject)),
        { timeout: 30_000, intervals: [250] },
      )
      .toBe(true);
    const told = messagesTo('admin@gallery.test')
      .slice(mailed)
      .filter((m) => m.subject.startsWith('Support from support signed in as'));
    expect(told).toHaveLength(1);
    expect(told[0]?.text).toContain('Support from our support team signed in as');
    expect(told[0]?.text).not.toContain('E2E: the item quantity');
    expect(told[0]?.text).not.toContain(STAFF.email);

    // The link works once.
    const link = new URL(url);
    const again = await api(GALLERY, link.pathname + link.search);
    expect(again.status).toBe(404);

    // An edit on another page, with the banner still shown.
    await page.goto(`http://${GALLERY}/p/${formPage}?item=${id}`);
    await expect(banner(page)).toBeVisible();
    await expect(control(page, title)).toHaveValue(name);
    await control(page, quantity).fill('7');
    await form(page).getByRole('button', { name: 'Save' }).click();
    await expect(form(page).locator('[data-slot="form-saved"]')).toHaveText('Saved.');

    // The change is audited with the user and the staff member.
    const audited = psql(
      `select actor_user_id::text || ' ' || actor_staff_id::text from tenant.audit_log
        where tenant_id = ${literal(tenantId)} and object_id = ${literal(id)}
          and actor_staff_id is not null`,
      db,
    );
    expect(audited).toBe(`${userId} ${staff.staffId}`);

    // Ending the session signs the browser out; the session is gone.
    await banner(page).getByRole('button', { name: 'End session' }).click();
    await expect(page).toHaveURL(`http://${GALLERY}/login`);
    expect((await call(page, GALLERY, 'me.get')).status).toBe(401);

    // The workspace admin sees the sign-in on the staff access page.
    await signIn(page, 'admin@gallery.test', GALLERY);
    await page.goto(`http://${GALLERY}/settings/staff-access`);
    await expect(page.getByRole('heading', { name: 'Staff sign-ins', level: 1 })).toBeVisible();
    const row = page.locator('[data-staff-access]').first();
    await expect(row).toContainText('Support');
    await expect(row).not.toContainText('E2E: the item quantity');
    await expect(page.getByText('E2E: the item quantity')).toHaveCount(0);
  } finally {
    const found = await user.call('records.list', {
      typeId: item.id,
      filter: { v: 1, root: { op: 'eq', left: { field: title }, right: { value: name } } },
    });
    for (const row of (found.data?.rows ?? []) as { id: string; version: number }[]) {
      await user.call('records.remove', {
        typeId: item.id,
        id: row.id,
        expectedVersion: row.version,
      });
    }
  }
});

test('a user without manageMembers gets the not-found page on the staff access page', async ({
  page,
}) => {
  await signIn(page, 'member@gallery.test', GALLERY);
  await page.goto(`http://${GALLERY}/settings/staff-access`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  expect((await call(page, GALLERY, 'staffAccess.list')).status).toBe(403);
});
