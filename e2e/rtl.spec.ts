// The right-to-left test language `ar-XB` (step S079): on the login page, the CRM dashboard, a
// list, a form, the board, the builder's page editor and the admin tenants page, `html[dir]` is
// `rtl`, the sidebar sits on the right edge, and every visible text that is not tenant data or a
// configured label is wrapped in the test language's markers. A configured label with no `ar-XB`
// entry falls back to English, so labels and tenant data are allowed to stay unwrapped.
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, signInStaff } from './admin/helpers';
import { call, signIn, tenantHost } from './helpers';

const ACME = tenantHost('acme');
const GALLERY = tenantHost('gallery');
const LANG = 'ar-XB';

/** Every string anywhere in a JSON value (configured labels, record values, names). */
function strings(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string') out.add(value.trim());
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === 'object')
    for (const v of Object.values(value)) strings(v, out);
  return out;
}

/** Texts of the tenant that may stay as they are: the configuration and the records. */
async function tenantTexts(page: Page, host: string): Promise<string[]> {
  const known = new Set<string>();
  const config = (await call(page, host, 'config.resolved')).data;
  strings(config, known);
  const me = (await call(page, host, 'me.get')).data;
  strings(me, known);
  for (const type of config.config.recordTypes as { id: string }[]) {
    const rows = (await call(page, host, 'records.list', { typeId: type.id })).data;
    strings(rows, known);
  }
  return [...known].filter((s) => s.length > 0);
}

/** Switches the language with the development switch and waits for the mirrored layout. */
async function useTestLanguage(page: Page): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: LANG }).selectOption(LANG);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', LANG);
}

/** Visible text nodes of the page that are not wrapped in the test language's markers. */
async function unwrapped(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? '').trim();
      const el = node.parentElement;
      if (!text || !el || !/\p{L}/u.test(text)) continue;
      if (
        el.closest(
          'script, style, noscript, option, select, [aria-hidden="true"], [data-slot="avatar-fallback"]',
        )
      )
        continue;
      if (el.closest('[data-rtl-test="ignore"]')) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (text.startsWith('⟦') && text.endsWith('⟧')) continue;
      // A language tag (`en`, `ar-XB`) names a language; it is an identifier, not text.
      if (/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(text)) continue;
      out.push(text);
    }
    return out;
  });
}

/** Fails with the list of texts that are neither wrapped nor tenant data or configured labels. */
async function expectAllWrapped(page: Page, allowed: string[]): Promise<void> {
  const known = new Set(allowed);
  const isTenantData = (text: string) =>
    known.has(text) || allowed.some((a) => a.length > 2 && text.includes(a));
  await expect
    .poll(async () => (await unwrapped(page)).filter((t) => !isTenantData(t)), {
      message: 'texts outside the markers of the test language',
    })
    .toEqual([]);
}

async function expectSidebarOnTheRight(page: Page): Promise<void> {
  const rect = await page.locator('[data-slot="sidebar-inner"]').first().boundingBox();
  const viewport = page.viewportSize();
  if (!rect || !viewport) throw new Error('the sidebar is not on screen');
  expect(rect.x + rect.width).toBeGreaterThan(viewport.width - 8);
  expect(rect.x).toBeGreaterThan(viewport.width / 2);
}

const pageId = (config: { pages: { id: string; key: string }[] }, key: string): string =>
  config.pages.find((p) => p.key === key)?.id as string;

test('the login page in the test language', async ({ page }) => {
  await page.goto(`http://${ACME}/login`);
  await expect(page.getByLabel('Email')).toBeVisible();
  await useTestLanguage(page);
  // The name of the workspace on its sign-in page is tenant data (its branding).
  await expectAllWrapped(page, ['Acme']);
});

test('the CRM dashboard, a list and the board in the test language', async ({ page }) => {
  await signIn(page, 'sales@acme.test', ACME);
  const config = (await call(page, ACME, 'config.resolved')).data.config;
  const allowed = await tenantTexts(page, ACME);
  for (const key of ['dashboard', 'company_list', 'deals_board']) {
    await page.goto(`http://${ACME}/p/${pageId(config, key)}`);
    await expect(page.getByRole('main').last()).toBeVisible();
    await useTestLanguage(page);
    await expect(page.locator('[data-slot="sidebar-inner"]').first()).toBeVisible();
    await expectSidebarOnTheRight(page);
    await expectAllWrapped(page, allowed);
  }
});

test('a form in the test language', async ({ page }) => {
  await signIn(page, 'admin@gallery.test', GALLERY);
  const config = (await call(page, GALLERY, 'config.resolved')).data.config;
  const allowed = await tenantTexts(page, GALLERY);
  await page.goto(`http://${GALLERY}/p/${pageId(config, 'x_form_new')}`);
  await expect(page.locator('[data-slot="form-block"]')).toBeVisible();
  await useTestLanguage(page);
  await expectSidebarOnTheRight(page);
  await expectAllWrapped(page, allowed);
});

test("the builder's page editor in the test language", async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  const allowed = await tenantTexts(page, ACME);
  await page.goto(`http://${ACME}/builder`);
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  await expect(
    page.locator('[data-slot="block-tree"] [data-slot="block-row"]').first(),
  ).toBeVisible();
  await useTestLanguage(page);
  await expectSidebarOnTheRight(page);
  await expectAllWrapped(page, allowed);
});

test('the admin tenants page in the test language', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  // The newest tenants come first, 20 to a page (`PAGE_SIZE` of apps/admin/src/api.ts): after a
  // full run of the suite, the seeded ones can be on a later page, so the test waits for the first
  // row, not for acme.
  await expect(page.locator('[data-tenant]').first()).toBeVisible();
  await useTestLanguage(page);
  await expectSidebarOnTheRight(page);
  // Tenants other tests made are tenant data too: the names and subdomains the list shows, and
  // no others (the page's own call: the first 20, newest first).
  const listed = (await call(page, ADMIN, 'tenants.list', { limit: 20, offset: 0 })).data
    .tenants as { name: string; subdomain: string }[];
  await expectAllWrapped(page, [
    'Acme',
    'Globex',
    'Gallery',
    'acme',
    'globex',
    'gallery',
    'standard',
    ...listed.flatMap((t) => [t.name, t.subdomain]),
  ]);
});
