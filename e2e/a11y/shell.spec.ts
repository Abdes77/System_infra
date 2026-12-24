// The frame and the pages of TUI01S04: the open user menu and "More", `/settings` and the page of
// a locked module (scans in English and `ar-XB`), and the safe area of what is drawn outside the
// frame. The module page is reached by answering `me/get` and `shell/module` in the browser.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost } from '../helpers';
import { scan, scanBoth } from './scan';

const ACME = tenantHost('acme');
const WIDE = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844 };

/**
 * Answers `me/get` with the server's answer changed by `change`. The answer is read in the page
 * first: a request from Node would not resolve `*.localhost`.
 */
async function changeMe(page: Page, change: (me: Record<string, unknown>) => void) {
  const me = (await call(page, ACME, 'me.get')).data as Record<string, unknown>;
  change(me);
  await page.route('**/api/rpc/me/get', (route) => route.fulfill({ json: { json: me } }));
}

type Entry = Record<string, unknown>;
type Shell = { settings: Entry[]; menu: Entry[] };

const setLanguage = async (page: Page, lang: string) => {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
};

/** Scans a screen with a part open that closes when the language is chosen. */
async function scanOpen(page: Page, label: string, button: Locator): Promise<void> {
  for (const lang of ['en', 'ar-XB']) {
    await setLanguage(page, lang);
    await button.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await scan(page, `${label} (${lang})`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(button).toBeFocused();
  }
  await setLanguage(page, 'en');
}

test('the open user menu, "More", Settings and the page of a locked module', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize(WIDE);
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  const userMenu = page.locator('[data-slot="user-menu"]');
  await expect(userMenu).toBeVisible();
  await scanOpen(page, 'the open user menu', userMenu);
  // A press outside closes it and opens nothing underneath: the press is on a link of the side
  // menu that leads to another page than the open one.
  const address = page.url();
  const other = page
    .locator('[data-slot="sidebar"] a[href^="/p/"]:not([aria-current="page"]):visible')
    .first();
  const spot = await other.boundingBox();
  if (!spot) throw new Error('no link to another page in the side menu');
  await userMenu.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(userMenu).toBeFocused();
  // A page that the press had opened would be on its way by now.
  await page.waitForTimeout(500);
  expect(page.url()).toBe(address);
  // The same press, with no menu open, does open that page: the link was under the press.
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await expect(page).not.toHaveURL(address);

  await page.goto(`http://${ACME}/settings`);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await scanBoth(page, 'settings, wide');
  await page.setViewportSize(PHONE);
  await scanBoth(page, 'settings, phone');

  // "More": a bottom bar with more entries than fit.
  await changeMe(page, (me) => {
    me.navigation = { desktop: 'side', mobile: 'bottom' };
    const shell = me.shell as Shell;
    for (const n of [1, 2, 3, 4, 5]) {
      shell.menu.push({ key: `extra${n}`, labelKey: 'shell:domain.menu', to: '/settings' });
    }
  });
  await page.goto(`http://${ACME}/`);
  const more = page.locator('[data-slot="bottom-nav-more"]');
  await expect(more).toBeVisible();
  await scanOpen(page, '"More"', more);
  await page.unroute('**/api/rpc/me/get');

  await changeMe(page, (me) => {
    const shell = me.shell as Shell;
    shell.settings = shell.settings.filter((e) => e.key !== 'domain');
    shell.settings.push({
      key: 'domain',
      labelKey: 'shell:domain.menu',
      to: '/module/domain',
      locked: 'plan',
    });
  });
  const price = { unitAmount: 2500, currency: 'eur', interval: 'month' };
  await page.route('**/api/rpc/shell/module', (route) =>
    route.fulfill({
      json: {
        json: {
          key: 'domain',
          labelKey: 'shell:domain.menu',
          aboutKey: 'shell:domain.about',
          icon: 'globe',
          reason: 'plan',
          plans: [{ key: 'standard', name: 'Standard', price }],
          current: null,
          canBuy: true,
          payer: null,
        },
      },
    }),
  );
  await page.goto(`http://${ACME}/module/domain`);
  await expect(page.locator('[data-slot="module-page"]')).toBeVisible();
  await scanBoth(page, 'module page, phone');
  await page.setViewportSize(WIDE);
  await scanBoth(page, 'module page, wide');
});

/** Where an element is, and how much it keeps free at its top and bottom. */
async function boxOf(element: Locator) {
  await expect(element).toBeVisible();
  return element.evaluate((el) => {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    const { paddingTop, paddingBottom } = getComputedStyle(el);
    return { top, bottom, left, right, paddingTop, paddingBottom };
  });
}

test('with a notch, what is drawn outside the frame keeps the edges free', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(PHONE);
  const cdp = await page.context().newCDPSession(page);
  const notch = (top: number, bottom: number) =>
    cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } });
  // Reads the element without a notch, with one, and without again (a drawer's slide is over).
  async function around(element: Locator) {
    // A drawer slides in: its box counts once it stands.
    await element.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const before = await boxOf(element);
    await notch(47, 34);
    const during = await boxOf(element);
    await notch(0, 0);
    expect(await boxOf(element)).toEqual(before);
    return { before, during };
  }

  await page.goto(`http://${ACME}/login`);
  const layout = await around(page.locator('[data-slot="auth-layout"]'));
  expect(layout.before).toMatchObject({ paddingTop: '24px', paddingBottom: '24px' });
  expect(layout.during).toMatchObject({ paddingTop: '47px', paddingBottom: '34px' });

  await signIn(page, 'admin@acme.test', ACME);
  const config = (await call(page, ACME, 'config.resolved')).data.config as {
    pages: { id: string; key: string }[];
  };
  const dashboard = config.pages.find((p) => p.key === 'dashboard')?.id;
  await page.goto(`http://${ACME}/p/${dashboard}?drawer=${dashboard}`);
  const drawer = page.locator('[data-slot="sheet-content"]');
  const sheet = await around(drawer);
  expect(sheet.before).toMatchObject({ paddingTop: '0px', paddingBottom: '0px' });
  expect(sheet.during).toMatchObject({ paddingTop: '47px', paddingBottom: '34px' });
  const close = await around(drawer.getByRole('button', { name: 'Close' }));
  expect(close.before.top).toBe(16);
  expect(close.during.top).toBe(47 + 16);

  await changeMe(page, (me) => {
    me.locked = true;
    delete me.shell;
  });
  await page.goto(`http://${ACME}/billing`);
  const header = page.locator('header');
  const locked = await around(header);
  expect(locked.before.top).toBe(24);
  expect(locked.during.top).toBe(47);
  const main = await around(page.getByRole('main'));
  expect(main.during.bottom).toBeLessThanOrEqual(PHONE.height - 34);
});
