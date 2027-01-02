import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { findings } from './a11y/scan';
import { api, call, expectToday, legacyHost, settingsNames, signIn, tenantHost } from './helpers';
import { signInOnPage } from './ui';

const ACME = tenantHost('acme');
const GLOBEX = tenantHost('globex');
const GALLERY = tenantHost('gallery');

const sidebar = (page: Page) => page.locator('[data-slot="sidebar"]').first();
/** The gallery's own pages outside the admin group: one per page file not named `admin-*`. */
const memberPages = readdirSync(join(import.meta.dirname, 'fixtures', 'gallery')).filter(
  (f) => f.endsWith('.json') && !f.startsWith('admin-'),
).length;

test('a visitor without a session is sent to the sign-in page', async ({ page }) => {
  await page.goto(`http://${ACME}/`);
  await expect(page).toHaveURL(`http://${ACME}/login`);
  await page.goto(`http://${ACME}/p/anything`);
  await expect(page).toHaveURL(`http://${ACME}/login`);
});

test('acme shows its name, logo and colours, and signing in lands in the shell', async ({
  page,
}) => {
  await page.goto(`http://${ACME}/login`);
  const branding = await call(page, ACME, 'branding.get');
  expect(branding.status).toBe(200);
  await page.goto(`http://${ACME}/login`);

  await expect(page.getByText(branding.data.name, { exact: true })).toBeVisible();
  const logo = page.getByRole('img', { name: branding.data.name });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute('src', branding.data.logoUrl);
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  const variable = (name: string) =>
    page.evaluate((n) => document.documentElement.style.getPropertyValue(n).trim(), name);
  expect(await variable('--primary')).toBe('#0f766e');
  expect(await variable('--accent')).toBe('#f59e0b');

  await signInOnPage(page, ACME, 'admin@acme.test');
  await expectToday(page, ACME, branding.data.name);
  await expect(sidebar(page).getByText(branding.data.name)).toBeVisible();
  expect(await variable('--primary')).toBe('#0f766e');

  // The user menu signs out; the session is gone afterwards.
  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`http://${ACME}/login`);
  await page.goto(`http://${ACME}/`);
  await expect(page).toHaveURL(`http://${ACME}/login`);
  expect((await call(page, ACME, 'me.get')).status).toBe(401);
});

test('a sign-out the server refuses says that the person is still signed in, and goes on until it works', async ({
  page,
}) => {
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  let refusals = 2;
  await page.route('**/api/auth/sign-out', (route) => {
    refusals -= 1;
    return refusals >= 0 ? route.fulfill({ status: 503, body: '{}' }) : route.continue();
  });
  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are still signed in' })).toBeVisible();
  await expect(sidebar(page)).toHaveCount(0);
  const again = page.getByRole('button', { name: 'Sign out again' });
  await expect(again).toBeFocused();
  expect(await findings(page)).toEqual([]);
  expect((await call(page, ACME, 'me.get')).status).toBe(200);
  // By itself or at the button, whichever comes first.
  await expect(page).toHaveURL(`http://${ACME}/login`, { timeout: 20_000 });
  await expect(again).toHaveCount(0);
  expect((await call(page, ACME, 'me.get')).status).toBe(401);
});

test('a wrong code is refused and the page stays', async ({ page }) => {
  await page.goto(`http://${ACME}/login`);
  await page.getByLabel('Email').fill('viewer@acme.test');
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('not accepted');
  await expect(page).toHaveURL(`http://${ACME}/login`);
});

test('the navigation follows the roles', async ({ browser }) => {
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, 'admin@gallery.test', GALLERY);
  await admin.goto(`http://${GALLERY}/`);
  await expect(sidebar(admin).getByRole('link', { name: 'Home' })).toBeVisible();
  await expect(sidebar(admin).getByText('Admin area')).toBeVisible();

  const resolved = await call(admin, GALLERY, 'config.resolved');
  const notes = resolved.data.config.pages.find((p: { key: string }) => p.key === 'x_admin_notes');
  expect(notes).toBeTruthy();
  // The group opens and links to its page.
  await sidebar(admin).getByText('Admin area').click();
  await expect(sidebar(admin).locator(`a[href="/p/${notes.id}"]`)).toBeVisible();
  await admin.goto(`http://${GALLERY}/p/${notes.id}`);
  await expect(admin.getByRole('heading', { level: 1 })).toHaveText(notes.title.en);
  await adminContext.close();

  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  await signIn(member, 'member@gallery.test', GALLERY);
  await member.goto(`http://${GALLERY}/`);
  await expect(sidebar(member).getByRole('link', { name: 'Home' })).toBeVisible();
  await expect(sidebar(member).getByText('Admin area')).toHaveCount(0);
  // Its own pages, Today, which the CRM template brings for every role, Notifications, which the
  // workspace has with `notifications.inbox` (tools/seed/gallery.mjs), and Settings, which is there
  // because of the feature `assistant.voice` (tools/e2e/reset.mjs): the page Voice is for every
  // member. The name of Notifications goes on with the count of what is unread, which the specs
  // before this one may have left (a11y/timeline.spec.ts mentions this member).
  for (const name of [/^Today$/, /^Notifications( \d|$)/, /^Settings$/]) {
    await expect(sidebar(member).getByRole('link', { name })).toHaveCount(1);
  }
  await expect(sidebar(member).getByRole('link')).toHaveCount(memberPages + 3);
  // Settings holds what the member may open and no administrator's entry.
  expect(await settingsNames(member, GALLERY)).toEqual(['Voice']);

  await member.goto(`http://${GALLERY}/p/${notes.id}`);
  await expect(member.getByRole('heading', { name: 'Page not found' })).toBeVisible();

  const home = (await call(member, GALLERY, 'config.resolved')).data.config.pages.find(
    (p: { key: string }) => p.key === 'x_home',
  );
  await member.goto(`http://${GALLERY}/p/${home.id}`);
  await expect(member.getByRole('heading', { level: 1 })).toHaveText(home.title.en);
  await expect(member.getByRole('main').getByText('Gallery home')).toBeVisible();
  await memberContext.close();
});

test('a session on acme is not a session on globex', async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  await expectToday(page, ACME, 'Acme');

  await page.goto(`http://${GLOBEX}/`);
  await expect(page).toHaveURL(`http://${GLOBEX}/login`);
  expect((await call(page, GLOBEX, 'me.get')).status).toBe(401);
  expect((await call(page, ACME, 'me.get')).status).toBe(200);
});

test('signing in on app.localhost hands the user over to acme.ws.localhost', async ({ page }) => {
  const APP = 'app.localhost:3000';
  await signInOnPage(page, APP, 'multi@demo.test');
  await expect(page).toHaveURL(`http://${APP}/`);
  await page.getByRole('button', { name: /acme/i }).click();
  await expectToday(page, ACME, 'Acme');
  expect(ACME).toMatch(/^acme\.ws\.localhost:\d+$/);
  await expect(page.locator('[data-slot="user-menu"]')).toContainText('multi@demo.test');
  const me = await call(page, ACME, 'me.get');
  expect(me.status).toBe(200);
  expect(me.data.tenant.subdomain).toBe('acme');
});

test('the address workspaces had before the tenant domain does not resolve', async () => {
  const legacy = legacyHost('acme');
  expect(legacy).not.toContain('.ws.');
  const branding = (host: string) =>
    api(host, '/api/rpc/branding/get', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: {} }),
    });
  // The same request answers on the workspace's address, so the 404 comes from the host alone.
  expect((await branding(ACME)).status).toBe(200);
  const res = await branding(legacy);
  expect(res.status).toBe(404);
  expect(JSON.stringify(await res.json())).toContain('NOT_FOUND');
});
