// The walking skeleton, end to end: hostname to tenant, emailed code to session, resolved
// configuration to navigation, and records through the API with the rights of the role.
import { expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost } from './helpers';
import { signInOnPage } from './ui';

const ACME = tenantHost('acme');
const GALLERY = tenantHost('gallery');

// Ids of the CRM template (templates/crm/objects): record types and the deal's amount field.
const COMPANY = '0190f200-0000-7000-8000-000000000101';
const DEAL = '0190f200-0000-7000-8000-000000000103';
const DEAL_AMOUNT = '0190f200-0000-7000-8000-000000011304';

type Row = { id: string; values: Record<string, unknown> };
type Listed = { ok: true; rows: Row[] } | { ok: false; status: number; code: string };

const sidebar = (page: Page) => page.locator('[data-slot="sidebar"]').first();

/**
 * `records.list` called inside the page with the app's own API client (`apps/client/src/api.ts`,
 * the module the running app loaded), so the request carries what the app sends: the session
 * cookie of the host, the build id and the app's interceptors. An API error comes back as its
 * status and code.
 */
async function listFromApp(page: Page, typeId: string): Promise<Listed> {
  return page.evaluate(`
    import('/src/api.ts').then(({ api }) =>
      api.records.list({ typeId: ${JSON.stringify(typeId)}, limit: 200 }).then(
        (answer) => ({ ok: true, rows: answer.rows }),
        (error) => ({ ok: false, status: error.status, code: error.code }),
      ),
    )
  `);
}

/** Signs in through the sign-in page and waits for the shell of the workspace. */
async function signInToShell(page: Page, host: string, email: string): Promise<void> {
  await signInOnPage(page, host, email);
  await expect(page).toHaveURL(`http://${host}/`);
  // The shell is up: the sidebar (empty for a configuration without pages) and the start page.
  await expect(sidebar(page)).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
}

test('gallery: member signs in and the sidebar shows what the role allows', async ({ browser }) => {
  const memberContext = await browser.newContext();
  const member = await memberContext.newPage();
  await signInToShell(member, GALLERY, 'member@gallery.test');

  // The navigation the server resolved for the member's roles is exactly what the sidebar links.
  const resolved = await call(member, GALLERY, 'config.resolved');
  expect(resolved.status).toBe(200);
  const linked = (items: { pageId?: string; children: unknown[] }[]): string[] =>
    items.flatMap((i) => [
      ...(i.pageId ? [`/p/${i.pageId}`] : []),
      ...linked(i.children as { pageId?: string; children: unknown[] }[]),
    ]);
  const allowed = linked(resolved.data.config.navigation);
  expect(allowed.length).toBeGreaterThan(0);
  await member.goto(`http://${GALLERY}/`);
  const links = sidebar(member).locator('a[href^="/p/"]');
  await expect(links).toHaveCount(allowed.length);
  expect((await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))).sort()).toEqual(
    [...allowed].sort(),
  );
  await expect(sidebar(member).getByText('Admin area')).toHaveCount(0);
  await memberContext.close();

  // The admin's roles allow more: the admin group is in the admin's navigation and sidebar.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signIn(admin, 'admin@gallery.test', GALLERY);
  const adminNav = linked((await call(admin, GALLERY, 'config.resolved')).data.config.navigation);
  expect(adminNav.length).toBeGreaterThan(allowed.length);
  await admin.goto(`http://${GALLERY}/`);
  await expect(sidebar(admin).getByText('Admin area')).toBeVisible();
  await adminContext.close();
});

test('acme: sales signs in and records.list returns the ten seeded companies', async ({ page }) => {
  await signInToShell(page, ACME, 'sales@acme.test');
  const companies = await listFromApp(page, COMPANY);
  expect(companies.ok).toBe(true);
  const rows = (companies as { rows: Row[] }).rows;
  expect(rows).toHaveLength(10);
  expect(new Set(rows.map((r) => r.id)).size).toBe(10);

  // Sales may see the amount of a deal.
  const deals = await listFromApp(page, DEAL);
  expect(deals.ok).toBe(true);
  const dealRows = (deals as { rows: Row[] }).rows;
  expect(dealRows).toHaveLength(10);
  expect(dealRows.every((r) => DEAL_AMOUNT in r.values)).toBe(true);
});

test('acme: viewer gets the deals without the amount field', async ({ page }) => {
  await signInToShell(page, ACME, 'viewer@acme.test');
  const deals = await listFromApp(page, DEAL);
  expect(deals.ok).toBe(true);
  const rows = (deals as { rows: Row[] }).rows;
  expect(rows).toHaveLength(10);
  for (const row of rows) expect(Object.keys(row.values)).not.toContain(DEAL_AMOUNT);
});

test('a signed-in globex user calling the API on acme gets 403', async ({ page }) => {
  // Signed in on globex, the user works there.
  await signIn(page, 'sales@globex.test', tenantHost('globex'));
  expect((await call(page, tenantHost('globex'), 'me.get')).status).toBe(200);

  // Signed in on acme's host as well: the session is acme's, the membership is not.
  await signIn(page, 'sales@globex.test', ACME);
  await page.goto(`http://${ACME}/login`);
  const listed = await listFromApp(page, COMPANY);
  expect(listed).toEqual({ ok: false, status: 403, code: 'FORBIDDEN' });
  expect((await call(page, ACME, 'me.get')).status).toBe(403);
  expect((await call(page, ACME, 'records.list', { typeId: COMPANY })).status).toBe(403);
});
