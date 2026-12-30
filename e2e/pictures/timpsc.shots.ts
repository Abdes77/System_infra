// The pictures of "Bring in data" (track TIMPSC), wide, at 360 points and mirrored, beside the
// mock-ups of a list, of a form and of two settings pages. The imports are made through the API in
// `gallery`, which has `intake.core` from tools/e2e/reset.mjs; what is at work is made by answering
// `projects.get` in the browser with the server's answer plus a run. A test fails when something is
// drawn outside the window.
import { join } from 'node:path';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { call, signIn, tenantHost } from '../helpers';
import { drawMockups, picture, pictureFolder, SIZES } from './pictures';

const GALLERY = tenantHost('gallery');
const PATH = '/settings/data-imports';
/** The narrowest width the app is made for; `SIZES.phone` is wider. */
const NARROW = { width: 360, height: 780 };

type Json = Record<string, unknown>;

let folder = '';
let context: BrowserContext;
let page: Page;
const ids: string[] = [];

test.beforeAll(async ({ browser }) => {
  folder = pictureFolder('TIMPSC');
  context = await browser.newContext({ deviceScaleFactor: 2, reducedMotion: 'reduce' });
  page = await context.newPage();
  await signIn(page, 'admin@gallery.test', GALLERY);
});

test.afterAll(async () => {
  for (const projectId of ids) await call(page, GALLERY, 'intake.projects.remove', { projectId });
  await context.close();
});

test.afterEach(async () => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** What is drawn outside the window, or cut off in the page. */
const findings = () =>
  page.evaluate(() => {
    const found: string[] = [];
    const { scrollWidth } = document.documentElement;
    if (scrollWidth > window.innerWidth) {
      found.push(`the page is ${scrollWidth} points wide in ${window.innerWidth}`);
    }
    for (const el of document.querySelectorAll('main *, [role="dialog"] *')) {
      const box = el.getBoundingClientRect();
      if (box.width > 1 && (box.left < -1 || box.right > window.innerWidth + 1)) {
        found.push(`outside: ${el.tagName} ${el.textContent?.trim().slice(0, 40)}`);
      }
    }
    return found;
  });

async function shoot(name: string): Promise<void> {
  await page.setViewportSize(SIZES.desktop);
  await picture(page, folder, name, 'desktop');
  const wide = await findings();
  await page.setViewportSize(NARROW);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(folder, `${name}-360.png`), animations: 'disabled' });
  // The whole page too, for what stands below the window.
  if ((await page.getByRole('dialog').count()) === 0) {
    await page.screenshot({
      path: join(folder, `${name}-360-whole.png`),
      animations: 'disabled',
      fullPage: true,
    });
  }
  expect([...wide, ...(await findings())], name).toEqual([]);
  await page.setViewportSize(SIZES.desktop);
}

const open = async (search: string, ready: string) => {
  await page.goto(`http://${GALLERY}${PATH}${search}`);
  await expect(page.locator(ready).filter({ visible: true }).first()).toBeVisible();
};
const setLanguage = async (lang: 'en' | 'ar-XB') => {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
};
const create = async (name: string, options: Json = {}): Promise<string> => {
  const { data } = await call(page, GALLERY, 'intake.projects.create', { name, options });
  ids.push(data.projectId);
  return data.projectId;
};

const LIST = '[data-import]';
const FRAME = '[data-slot="import-options"]';

// Boards 13, 21 v2, 25 and 28.
test('the mock-ups', async ({ browser }) => {
  await drawMockups(browser, folder, {
    ShellDesktop: 'desktop',
    NavSettingsV2: 'desktop',
    BlockForm: 'desktop',
    DesignClient: 'desktop',
  });
});

test('the entry in Settings', async () => {
  await page.goto(`http://${GALLERY}/settings`);
  await expect(page.locator('[data-setting="data-imports"]')).toHaveText('Bring in data');
  await shoot('01-settings');
});

test('the list: empty, full, and its questions', async () => {
  await open('', '[data-slot="page-state"][data-state="empty"]');
  await shoot('02-list-empty');

  await create('Contacts from the old CRM, sent by the accountant in Gothenburg on 3 December');
  const closed = await create('Price list 2024');
  await create('Customers and orders');
  await call(page, GALLERY, 'intake.projects.update', { projectId: closed, state: 'closed' });
  await open('', LIST);
  await expect(page.locator(LIST)).toHaveCount(3);
  await shoot('03-list');
  await setLanguage('ar-XB');
  await shoot('04-list-mirrored');
  await setLanguage('en');

  await page.getByRole('button', { name: 'Close: Customers and orders' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await shoot('05-close');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Delete: Customers and orders' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await shoot('06-delete');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Rename: Customers and orders' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await shoot('07-rename');
});

test('a new import, and one for which there is no room', async () => {
  await open('', LIST);
  await page.getByRole('button', { name: 'Start a new import' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Suppliers');
  await shoot('08-new');
  await page.route('**/api/rpc/intake/projects/create', (route) =>
    route.fulfill({
      status: 400,
      json: {
        json: {
          defined: true,
          code: 'VALIDATION',
          status: 400,
          message: 'refused',
          data: { issues: [{ path: 'projects', code: 'too_many_projects', message: 'x' }] },
        },
      },
    }),
  );
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('[data-slot="open-imports"] li').first()).toBeVisible();
  await shoot('09-no-room');
});

test('one import: open, at work, closed', async () => {
  const id = await create('Orders 2025', {
    defaultCurrency: 'SEK',
    defaultCountry: 'SE',
    zone: 'Europe/Stockholm',
  });
  await open(`?project=${id}`, FRAME);
  await shoot('10-import');
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await shoot('11-options');

  const got = (await call(page, GALLERY, 'intake.projects.get', { projectId: id })).data as Json;
  const run = (n: number, over: Json) => ({
    id: `00000000-0000-7000-8000-00000000000${n}`,
    kind: 'collect',
    state: 'done',
    phase: '',
    done: 0,
    total: 0,
    counts: { objects: {}, totals: [], noHome: { objects: [], columns: [], options: [] } },
    replaced: { count: 0, tables: [] },
    errorCode: null,
    createdAt: `2026-12-2${n}T10:00:00.000Z`,
    startedAt: null,
    finishedAt: null,
    undoneByRunId: null,
    ...over,
  });
  const runs = [
    run(3, { state: 'paused' }),
    run(2, { kind: 'propose', state: 'failed', errorCode: 'too_wide' }),
    run(1, {}),
  ];
  await page.route('**/api/rpc/intake/projects/get', (route) =>
    route.fulfill({ json: { json: { ...got, runs } } }),
  );
  await page.route('**/api/rpc/intake/runs/get', (route) =>
    route.fulfill({ json: { json: runs[0] } }),
  );
  await open(`?project=${id}`, '[data-slot="import-lock"]');
  await shoot('12-at-work');
  await setLanguage('ar-XB');
  await shoot('13-at-work-mirrored');
  await setLanguage('en');
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  await open(`?project=${ids[1]}`, '[data-slot="import-lock"]');
  await shoot('14-closed');
  await open('?project=00000000-0000-7000-8000-000000000999', 'section[role="alert"]');
  await shoot('15-not-there');
});
