// The pictures of the shared shell (track TUI01, part A), one per state, desktop and phone, and the
// mock-ups they are compared with. A state that needs a plan or a number is made by answering
// `me/get` and `shell/module` in the browser with the server's answer plus that part.
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { call, expectToday, signIn, tenantHost } from '../helpers';
import { drawMockups, picture, pictureFolder, SIZES, type Size } from './pictures';

const ACME = tenantHost('acme');
const BOTH: Size[] = ['desktop', 'phone'];

type Entry = Record<string, unknown>;
type Shell = { user: Entry[]; settings: Entry[]; menu: Entry[]; numbers: Entry[] };
type Me = Record<string, unknown> & { shell: Shell };

let folder = '';
let context: BrowserContext;
let page: Page;
let pages: { id: string; key: string }[];
const pageOf = (key: string) => `/p/${pages.find((p) => p.key === key)?.id}`;

test.beforeAll(async ({ browser }) => {
  folder = pictureFolder('TUI01A');
  context = await browser.newContext({ deviceScaleFactor: 2 });
  page = await context.newPage();
  await signIn(page, 'admin@acme.test', ACME);
  pages = (await call(page, ACME, 'config.resolved')).data.config.pages;
});

test.afterAll(async () => {
  await context.close();
});

test.afterEach(async () => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** Answers `me/get` with the server's own answer changed by `change`. */
async function changeMe(change: (me: Me) => void): Promise<void> {
  const me = (await call(page, ACME, 'me.get')).data as Me;
  change(me);
  await page.route('**/api/rpc/me/get', (route) => route.fulfill({ json: { json: me } }));
}

/** Opens `path` at `size`, waits for what `ready` names, then for the last answer. */
async function open(path: string, size: Size, ready: string): Promise<void> {
  await page.setViewportSize(SIZES[size]);
  await page.goto(`http://${ACME}${path}`);
  await expect(page.locator(ready).filter({ visible: true }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[data-slot="figure-value"]').getByText('…')).toHaveCount(0);
}

const shoot = (name: string, size: Size) => picture(page, folder, name, size);
const setLanguage = async (lang: string) => {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
};
const openDrawer = async () => {
  await page.locator('[data-slot="sidebar-trigger"]').click();
  await expect(page.locator('[data-slot="sidebar"][data-mobile="true"]')).toBeVisible();
};

/** Closes the open menu, or what else Escape closes, and waits until it is gone. */
const closeMenu = async () => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
};
/** The entry of a module that is not in the plan, for the menu or for Settings. */
const LOCKED: Entry = {
  key: 'domain',
  labelKey: 'shell:domain.menu',
  to: '/module/domain',
  icon: 'globe',
  locked: 'plan',
};
const lockInSettings = (me: Me) => {
  me.shell.settings = me.shell.settings.filter((e) => e.key !== LOCKED.key);
  me.shell.settings.push(LOCKED);
};

const ROWS = '[data-slot="list-block"] tbody tr';
const navigation = (mode: 'bottom' | 'both') => ({ desktop: mode, mobile: mode });

test('the mock-ups', async ({ browser }) => {
  await drawMockups(browser, folder, {
    ShellDesktop: 'desktop',
    ShellMobile: 'phone',
    ShellMobileOpen: 'phone',
    NavSideTabs: 'desktop',
    NavBottomDesktop: 'desktop',
    NavBottomMobile: 'phone',
    NavBothMobile: 'phone',
  });
});

test('Today and the menu', async () => {
  for (const size of BOTH) {
    await open('/', size, ROWS);
    await expectToday(page, ACME, 'Acme');
    await shoot('01-today', size);
  }
  await openDrawer();
  await shoot('02-drawer', 'phone');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-slot="sidebar"][data-mobile="true"]')).toHaveCount(0);
  await page.locator('[data-slot="search-open"]').click();
  await page.getByRole('combobox', { name: 'Search records' }).fill('company');
  // The search is asked a moment after the typing: wait for a result, not for a quiet network.
  await expect(
    page.getByRole('dialog', { name: 'Search results' }).getByRole('link').first(),
  ).toBeVisible();
  await shoot('25-search', 'phone');

  // A page of the menu that has a main button, as the mock-ups' "Leads".
  await open(pageOf('company_list'), 'desktop', ROWS);
  await shoot('03-page-with-main-button', 'desktop');
  await open(pageOf('company_list'), 'phone', ROWS);
  await expect(page.locator('[data-slot="page-actions-bar"]').getByRole('button')).toBeVisible();
  await shoot('04-main-button-above-the-edge', 'phone');
});

test('the bottom bar, and page tabs', async () => {
  await changeMe((me) => {
    me.navigation = navigation('bottom');
  });
  for (const size of BOTH) {
    await open(pageOf('company_list'), size, ROWS);
    await expect(page.locator('[data-slot="bottom-nav"]')).toBeVisible();
    await shoot('05-bottom-bar', size);
  }
  await page.locator('[data-slot="bottom-nav-more"]').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await shoot('06-more', 'phone');
  await closeMenu();
  await page.locator('[data-slot="bottom-nav"]').getByRole('button', { name: 'Sales' }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await shoot('07-group-of-the-bar', 'phone');
  await closeMenu();
  await page.unroute('**/api/rpc/me/get');

  await changeMe((me) => {
    me.navigation = navigation('both');
  });
  for (const size of BOTH) {
    await open(pageOf('company_list'), size, ROWS);
    await shoot('08-side-menu-and-bottom-bar', size);
  }
  await page.unroute('**/api/rpc/me/get');

  const typeId = (await call(page, ACME, 'config.resolved')).data.config.recordTypes.find(
    (type: { key: string }) => type.key === 'company',
  ).id;
  const { rows } = (await call(page, ACME, 'records.list', { typeId, limit: 1 })).data;
  for (const size of BOTH) {
    await open(`${pageOf('company_detail')}?item=${rows[0].id}`, size, '[role="tablist"]');
    await shoot('09-page-tabs', size);
  }
});

test('a number, a lock, Settings', async () => {
  await changeMe((me) => {
    const tasks = pageOf('task_list').slice(3);
    me.shell.numbers.push({
      key: 'tasks',
      pageId: tasks,
      count: 12,
      textKey: 'shell:navigation.waiting',
    });
    me.shell.menu.push(LOCKED);
  });
  await open('/', 'desktop', ROWS);
  await shoot('10-number-and-lock', 'desktop');
  await open('/', 'phone', ROWS);
  await openDrawer();
  await shoot('10-number-and-lock', 'phone');
  await page.unroute('**/api/rpc/me/get');

  for (const size of BOTH) {
    await open('/settings', size, '[data-slot="settings-label"]');
    await shoot('11-settings', size);
  }
  await changeMe(lockInSettings);
  for (const size of BOTH) {
    await open('/settings', size, '[data-slot="settings-label"]');
    await shoot('12-settings-with-a-lock', size);
  }
});

test('the page of a module the workspace does not have', async () => {
  await changeMe(lockInSettings);
  const price = (unitAmount: number) => ({ unitAmount, currency: 'eur', interval: 'month' });
  const answer = {
    key: 'domain',
    labelKey: 'shell:domain.menu',
    aboutKey: 'shell:domain.about',
    icon: 'globe',
    reason: 'plan',
    plans: [
      { key: 'standard', name: 'Standard', price: price(2500) },
      { key: 'large', name: 'Large', price: null },
    ],
    current: price(1200),
    canBuy: true,
    payer: null,
  };
  const payer = { name: 'Sara Khalil', email: 'sara@acme.test' };
  const states = {
    '13-module-may-buy': answer,
    '14-module-may-not-buy': { ...answer, canBuy: false, payer },
    '15-module-in-a-trial': {
      ...answer,
      reason: 'trial',
      plans: [answer.plans[0]],
      current: null,
    },
  };
  for (const [name, json] of Object.entries(states)) {
    await page.route('**/api/rpc/shell/module', (route) => route.fulfill({ json: { json } }));
    for (const size of BOTH) {
      await open('/module/domain', size, '[data-slot="module-page"]');
      await shoot(name, size);
    }
    await page.unroute('**/api/rpc/shell/module');
  }
});

test('Ask and the user menu', async () => {
  await page.route('**/api/rpc/ai/ask', (route) =>
    route.fulfill({
      json: { json: { answer: 'There are 10 companies in the list.', stopped: 'done' } },
    }),
  );
  for (const size of BOTH) {
    await open('/', size, ROWS);
    await page.locator('[data-slot="ask-button"]').click();
    const panel = page.locator('[data-ask-panel]');
    await expect(panel.locator('input')).toBeFocused();
    await panel.locator('input').fill('How many companies are there?');
    await page.keyboard.press('Enter');
    await expect(panel.locator('[data-role]')).toHaveCount(2);
    await shoot('16-ask', size);
    await page.keyboard.press('Escape');
    // The panel gives the focus back to its button when it is gone, which would close a menu.
    await expect(panel).toHaveCount(0);
    await expect(page.locator('[data-slot="ask-button"]')).toBeFocused();
    await page.locator('[data-slot="user-menu"]').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await shoot('17-user-menu', size);
    await expect(page.getByRole('menu')).toBeVisible();
    await closeMenu();
  }
});

test('nothing to show: no page, loading, an error, not found', async () => {
  const resolved = (await call(page, ACME, 'config.resolved')).data;
  resolved.config.pages = [];
  resolved.config.navigation = [];
  await page.route('**/api/rpc/config/resolved', (route) =>
    route.fulfill({ json: { json: resolved } }),
  );
  for (const size of BOTH) {
    await open('/', size, '[data-slot="no-page"]');
    await shoot('18-no-page-at-all', size);
  }
  await page.unroute('**/api/rpc/config/resolved');

  await changeMe(lockInSettings);
  // An answer that never comes, on the page that shows a loading state in the frame.
  for (const size of BOTH) {
    await page.route('**/api/rpc/shell/module', () => undefined);
    await page.setViewportSize(SIZES[size]);
    await page.goto(`http://${ACME}/module/domain`);
    await expect(page.getByRole('main').getByRole('status')).toBeVisible();
    await shoot('19-loading', size);
    await page.unroute('**/api/rpc/shell/module');
  }
  await page.route('**/api/rpc/shell/module', (route) => route.fulfill({ status: 500, json: {} }));
  for (const size of BOTH) {
    await open('/module/domain', size, '[role="alert"]');
    await shoot('20-error', size);
  }
  await page.unroute('**/api/rpc/shell/module');
  // The lists of Today refused: the page's own error state.
  await page.route('**/api/rpc/records/list', (route) => route.fulfill({ status: 500, json: {} }));
  for (const size of BOTH) {
    await open('/', size, 'main [role="alert"]');
    await shoot('21-error-in-a-block', size);
  }
  await page.unroute('**/api/rpc/records/list');
  for (const size of BOTH) {
    await open('/p/0190f200-0000-7000-8000-00000000ffff', size, '[data-slot="page-not-found"]');
    await shoot('22-page-not-found', size);
  }
});

test('right to left', async () => {
  await open('/', 'desktop', ROWS);
  await setLanguage('ar-XB');
  await shoot('23-today-ar-xb', 'desktop');
  await open('/', 'phone', ROWS);
  await setLanguage('ar-XB');
  await shoot('23-today-ar-xb', 'phone');
  await openDrawer();
  await shoot('24-drawer-ar-xb', 'phone');
  await page.keyboard.press('Escape');
  await setLanguage('en');
});
