// The navigation of a workspace (owner, 17 and 18 December 2026; autobuild/designs/vanyre/BRIEF.md
// section 6), on gallery, which the seed gives the feature `settings.module`: the page Settings,
// Navigation sets the side menu, the bottom bar or both for the desktop and for the phone apart,
// the shell follows at once, the bottom bar opens pages, and the phone keeps its own choice; the
// page's main button stands above what is at the phone's lower edge. The page and the shell with
// the bottom bar are scanned for accessibility. The values are put back at the end.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { scanBoth } from './a11y/scan';
import { type ApiSession, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const GALLERY = tenantHost('gallery');
const ACME = tenantHost('acme');
const ADMIN = 'admin@gallery.test';
const FEATURE = 'settings.module';

test.use({ viewport: { width: 1400, height: 900 } });

/** Removes the workspace's own navigation values, whatever the test left. */
async function resetNavigation(admin: ApiSession): Promise<void> {
  const view = await admin.call('settings.module.get', { module: 'shell' });
  for (const setting of (view.data?.settings ?? []) as {
    key: string;
    tenantVersion: number | null;
  }[]) {
    if (setting.tenantVersion !== null) {
      await admin.call('settings.module.reset', {
        module: 'shell',
        key: setting.key,
        expectedVersion: setting.tenantVersion,
      });
    }
  }
}

const card = (page: Page, device: 'desktop' | 'mobile') =>
  page.locator(`[data-navigation-device="${device}"]`);
const bottomBar = (page: Page) => page.locator('[data-slot="bottom-nav"]');
const menuButton = (page: Page) => page.locator('[data-slot="sidebar-trigger"]');
/** The size of the first element of a slot in whole CSS pixels, as `width x height`. */
const sizeOf = async (page: Page, slot: string) => {
  const box = await page.locator(`[data-slot="${slot}"]`).first().boundingBox();
  return box ? `${Math.round(box.width)} x ${Math.round(box.height)}` : null;
};
/** The heights of every row of the side menu that is on screen. */
const rowHeights = (page: Page) =>
  page
    .locator('[data-slot="sidebar-menu-button"]:visible')
    .evaluateAll((rows) => [
      ...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height))),
    ]);

test('Settings, Navigation: the side menu, the bottom bar or both, per device', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const admin = await apiSignIn(ADMIN, GALLERY);
  const seeded = (await admin.call('me.get')).data;
  expect(seeded.features).toContain(FEATURE);
  expect(seeded.navigation).toEqual({ desktop: 'side', mobile: 'side' });
  // The gallery has no company: the rows of the list the main button is measured on.
  const companies: { typeId: string; id: string; expectedVersion: number }[] = [];
  try {
    await signIn(page, ADMIN, GALLERY);
    await page.goto(`http://${GALLERY}/settings/navigation`);
    await expect(page.getByRole('heading', { name: 'Navigation', level: 1 })).toBeVisible();

    // As seeded: the side menu on both device classes, no bottom bar.
    await expect(card(page, 'desktop')).toHaveAttribute('data-navigation-mode', 'side');
    await expect(card(page, 'mobile')).toHaveAttribute('data-navigation-mode', 'side');
    await expect(menuButton(page)).toBeVisible();
    await expect(bottomBar(page)).toHaveCount(0);
    // The sizes of the mock-ups in a wide window.
    expect(await sizeOf(page, 'sidebar-container')).toBe('256 x 900');
    expect(await sizeOf(page, 'sidebar-trigger')).toBe('32 x 32');
    expect(await rowHeights(page)).toEqual([32]);
    // The only navigation that is on cannot be switched off.
    await expect(card(page, 'desktop').getByRole('switch', { name: 'Side menu' })).toBeDisabled();
    await scanBoth(page, 'navigation settings');

    // Desktop: both. The bar appears beside the side menu without a reload.
    await card(page, 'desktop').getByRole('switch', { name: 'Bottom bar' }).click();
    await expect(card(page, 'desktop')).toHaveAttribute('data-navigation-mode', 'both');
    await expect(bottomBar(page)).toBeVisible();
    await expect(menuButton(page)).toBeVisible();

    // Desktop: the bottom bar alone. The side menu and its button go.
    await card(page, 'desktop').getByRole('switch', { name: 'Side menu' }).click();
    await expect(card(page, 'desktop')).toHaveAttribute('data-navigation-mode', 'bottom');
    await expect(menuButton(page)).toHaveCount(0);
    await expect(bottomBar(page)).toBeVisible();
    await expect(bottomBar(page)).toHaveAttribute('data-floating', 'true');
    await scanBoth(page, 'navigation settings with the bottom bar');

    // The bar opens a page in the app, and marks it as the open one.
    const first = bottomBar(page).getByRole('link').first();
    const href = await first.getAttribute('href');
    expect(href).toMatch(/^\/p\//);
    await first.click();
    await expect(page).toHaveURL(`http://${GALLERY}${href}`);
    await expect(bottomBar(page).getByRole('link').first()).toHaveAttribute('aria-current', 'page');

    // The phone keeps its own choice: still the side menu behind its button, no bar.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(bottomBar(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeVisible();

    // What a finger touches is 44 px high; the drawer is 288 px wide and its button closes it.
    expect(await sizeOf(page, 'sidebar-trigger')).toBe('44 x 44');
    expect(await sizeOf(page, 'user-menu')).toBe('44 x 44');
    // A long company name is cut off in the header; it never pushes the account button out.
    const accountEnd = await page.locator('[data-slot="top-brand"]').evaluate((brand) => {
      const name = brand.querySelector('span') as HTMLElement;
      const before = name.textContent;
      name.textContent = 'Globex International Trading and Installation Company';
      const account = document.querySelector('[data-slot="user-menu"]') as HTMLElement;
      const { right } = account.getBoundingClientRect();
      name.textContent = before;
      return right;
    });
    expect(accountEnd).toBeLessThanOrEqual(390);
    await menuButton(page).click();
    const drawer = page.locator('[data-slot="sidebar"][role="dialog"]');
    await expect(drawer).toBeVisible();
    expect((await drawer.boundingBox())?.width).toBe(288);
    expect(await rowHeights(page)).toEqual([44]);
    expect(await sizeOf(page, 'sidebar-close')).toBe('44 x 44');
    await page.locator('[data-slot="sidebar-close"]').click();
    await expect(drawer).toHaveCount(0);

    // The stored values, as the server answers them to the member.
    expect((await admin.call('me.get')).data.navigation).toEqual({
      desktop: 'bottom',
      mobile: 'side',
    });

    // The page's main button on the phone. Without a bottom bar it is alone at the lower edge.
    // The window is lower than the page, so that there is a last row to scroll to.
    const height = 480;
    await page.setViewportSize({ width: 390, height });
    const openPage = await pageOpener(page, GALLERY);
    companies.push(...(await makeCompanies(admin, 12)));
    await openPage('company_list');
    await expect(page.locator('[data-slot="list-block"] tbody tr').first()).toBeVisible();
    const create = page.getByRole('button', { name: 'New record' });
    const boxes = async () => {
      // At the end of the page: its last row above the bar, not under it.
      const scrolled = await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        return window.scrollY;
      });
      expect(scrolled).toBeGreaterThan(0);
      const bottomOf = async (locator: Locator) => {
        const box = await locator.boundingBox();
        if (!box) throw new Error('not on screen');
        return { ...box, bottom: box.y + box.height };
      };
      return {
        button: await bottomOf(create),
        place: await bottomOf(page.locator('[data-slot="page-actions-bar"]')),
        content: await bottomOf(page.locator('[data-slot="list-block"]')),
      };
    };
    const cdp = await page.context().newCDPSession(page);
    const notch = (bottom: number) =>
      cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom } });
    const alone = await boxes();
    expect(alone.button.height).toBeGreaterThanOrEqual(44);
    expect(alone.button.width).toBe(390 - 2 * 16);
    // The end of the page may lie between two pixels.
    expect(Math.abs(alone.place.bottom - height)).toBeLessThan(1);
    expect(alone.content.bottom).toBeLessThanOrEqual(alone.place.y);
    await notch(34);
    const notched = await boxes();
    expect(notched.button.bottom).toBeLessThanOrEqual(height - 34);
    expect(notched.content.bottom).toBeLessThanOrEqual(notched.place.y);
    await notch(0);
    expect(await boxes()).toEqual(alone);

    // With the bottom bar it stands above that, and opens the form.
    const set = await admin.call('settings.module.set', {
      module: 'shell',
      key: 'navigation.mobile',
      value: 'bottom',
      expectedVersion: null,
    });
    expect(set.status).toBe(200);
    await openPage('company_list');
    await expect(bottomBar(page)).toBeVisible();
    await expect(page.locator('[data-slot="list-block"] tbody tr').first()).toBeVisible();
    const above = await boxes();
    const barTop = (await bottomBar(page).boundingBox())?.y ?? 0;
    expect(above.button.height).toBeGreaterThanOrEqual(44);
    expect(above.button.bottom).toBeLessThanOrEqual(barTop);
    expect(above.content.bottom).toBeLessThanOrEqual(above.place.y);
    await create.click();
    await expect(page.getByRole('dialog').locator('[data-slot="form-block"]')).toBeVisible();
  } finally {
    try {
      for (const company of companies) {
        expect((await admin.call('records.remove', company)).status).toBe(200);
      }
    } finally {
      // Also when a company could not be removed: the specs after this one share the workspace.
      await resetNavigation(admin);
      // The workspace is as seeded again.
      expect((await admin.call('me.get')).data.navigation).toEqual(seeded.navigation);
    }
  }
});

/** Companies made through the API; the caller removes them. */
async function makeCompanies(
  admin: ApiSession,
  count: number,
): Promise<{ typeId: string; id: string; expectedVersion: number }[]> {
  const { recordTypes } = (await admin.call('config.resolved')).data.config as {
    recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
  };
  const type = recordTypes.find((t) => t.key === 'company');
  const name = type?.fields.find((f) => f.key === 'name');
  if (!type || !name) throw new Error('no record type company with a name');
  const made: { typeId: string; id: string; expectedVersion: number }[] = [];
  for (let i = 0; i < count; i++) {
    const { status, data } = await admin.call('records.create', {
      typeId: type.id,
      values: { [name.id]: unique('company') },
    });
    expect(status).toBe(200);
    made.push({ typeId: type.id, id: data.id, expectedVersion: data.version });
  }
  return made;
}

/** Opens a page of the company's app by its key, as the user of `page` has it. */
async function pageOpener(page: Page, host: string): Promise<(key: string) => Promise<unknown>> {
  const { pages } = (await call(page, host, 'config.resolved')).data.config as {
    pages: { id: string; key: string }[];
  };
  return (key) => page.goto(`http://${host}/p/${pages.find((p) => p.key === key)?.id}`);
}

/**
 * How far the document scrolls sideways, and how far the widest part of the page's content does
 * inside its own scroll box.
 */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    const inside = [...document.querySelectorAll('main *')]
      .filter((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX))
      .map((el) => el.scrollWidth - el.clientWidth);
    return { document: scrollWidth - clientWidth, inside: Math.max(0, ...inside) };
  });

test('beside the open side menu a wide block scrolls inside itself, not the page', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 768, height: 900 });
  await signIn(page, 'admin@acme.test', ACME);
  const open = await pageOpener(page, ACME);
  const checkBoth = async (label: string) => {
    for (const [lang, dir] of [
      ['ar-XB', 'rtl'],
      ['en', 'ltr'],
    ] as const) {
      await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
      await expect(page.locator('html')).toHaveAttribute('dir', dir);
      await expect(page.locator('[data-slot="sidebar-container"]')).toBeVisible();
      const { document: outside, inside } = await sideways(page);
      expect.soft(outside, `${label}, ${dir}: the document scrolls sideways`).toBe(0);
      // The block is wider than the column: this is the case the test is about.
      expect.soft(inside, `${label}, ${dir}: the block scrolls inside itself`).toBeGreaterThan(0);
    }
  };

  await open('deals_board');
  await expect(page.locator('[data-slot="board-block"] [data-card-id]').first()).toBeVisible();
  await checkBoth('board');
  await open('company_list');
  await expect(page.locator('[data-slot="list-block"] tbody tr').first()).toBeVisible();
  await checkBoth('list');
  // The title row holds at this width: the title and the button in one row, inside the column.
  const box = async (locator: Locator) => {
    const at = await locator.boundingBox();
    if (!at) throw new Error('not on screen');
    return { ...at, end: at.x + at.width, middle: at.y + at.height / 2 };
  };
  const title = await box(page.getByRole('heading', { level: 1 }));
  const create = await box(page.getByRole('main').getByRole('button', { name: 'New record' }));
  expect(Math.abs(create.middle - title.middle)).toBeLessThanOrEqual(1);
  expect(create.height).toBe(36);
  expect(create.x).toBeGreaterThanOrEqual(title.end);
  expect(create.end).toBe(768 - 32);
});
