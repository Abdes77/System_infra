// A member's own pages (TUP3) from one end to the other, on globex, which has `personal.pages` from
// tools/e2e/reset.mjs: a sales person has two pages (made through the API, for no screen makes one
// yet), opens one from the menu, changes a title, and a colleague finds neither. The open page is
// scanned in both directions of writing and measured at phone width.
import { expect, type Page, test } from '@playwright/test';
import { apiSignIn, call, signIn, tenantHost, unique } from '../helpers';
import { scanBoth } from './scan';

const GLOBEX = tenantHost('globex');
const OWNER = 'sales@globex.test';
const COLLEAGUE = 'admin@globex.test';
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

test.use({ viewport: DESKTOP });

type Type = { key: string; id: string; fields: { key: string; id: string }[] };

/** The pages the test made, removed after it also when it failed or ran out of time. */
const made: { email: string; id: string }[] = [];
test.afterEach(async () => {
  const all = made.splice(0);
  for (const email of new Set(all.map((own) => own.email))) {
    const owner = await apiSignIn(email, GLOBEX);
    for (const { id } of all.filter((own) => own.email === email)) {
      const { status } = await owner.call('personal.pages.remove', { id });
      expect(status).toBe(200);
    }
  }
});

/** A page of `email`, who is signed in on `page`. */
async function makePage(page: Page, email: string, title: string, root: object): Promise<string> {
  const created = await call(page, GLOBEX, 'personal.pages.create', {
    title,
    root,
    commandId: crypto.randomUUID(),
  });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  const id = created.data.pageId as string;
  made.push({ email, id });
  return id;
}

const menuLink = (page: Page, name: string) =>
  page.locator('[data-slot="sidebar"]').getByRole('link', { name, exact: true });
/** The addresses of the menu's entries, in the order they stand. */
const menuPaths = (page: Page) =>
  page
    .locator('[data-slot="sidebar"] a[href]')
    .evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''));
const notFound = (page: Page) => page.getByRole('heading', { name: 'Page not found' });

test('own pages: in the menu, opened in the app, renamed, and nobody else has them', async ({
  page,
  browser,
}) => {
  await signIn(page, OWNER, GLOBEX);
  const { data } = await call(page, GLOBEX, 'config.resolved');
  const typeOf = (key: string) => {
    const type = (data.config.recordTypes as Type[]).find((t) => t.key === key);
    if (!type) throw new Error(`globex has no record type ${key}`);
    const field = (of: string) => type.fields.find((f) => f.key === of)?.id as string;
    return { id: type.id, field };
  };
  const company = typeOf('company');
  const deal = typeOf('deal');

  const first = unique('Notes');
  const second = unique('Overview');
  const firstId = await makePage(page, OWNER, first, {
    type: 'text',
    settings: { text: { en: 'A note of my own.' } },
  });
  const secondId = await makePage(page, OWNER, second, {
    type: 'text',
    settings: { text: { en: 'Read [our site](https://example.com/) first.' } },
    children: [
      {
        type: 'list',
        settings: { typeId: company.id, columns: [{ field: company.field('name') }] },
      },
      {
        type: 'figure',
        settings: { typeId: deal.id, measure: { fn: 'sum', field: deal.field('amount') } },
      },
    ],
  });

  // Behind the role's menu, in their order.
  await page.goto(`http://${GLOBEX}/`);
  await expect(menuLink(page, second)).toBeVisible();
  // Without the entries of the shell's own groups, as "Settings".
  const paths = (await menuPaths(page)).filter((path) => /^\/(p|my)\//.test(path));
  expect(paths.slice(-2)).toEqual([`/my/${firstId}`, `/my/${secondId}`]);
  expect(paths[0]).toMatch(/^\/p\//);

  // Opened from the menu by keyboard, without loading the document again.
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await menuLink(page, second).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`http://${GLOBEX}/my/${secondId}`);
  const own = page.getByRole('main').locator('[data-slot="own-page"]');
  await expect(own.getByRole('heading', { level: 1, name: second })).toBeVisible();
  await expect(own.locator('[data-slot="list-block"] tbody tr').first()).toContainText('Company');
  await expect(own.locator('[data-slot="figure-value"]')).toContainText(/[1-9]/);
  await expect(own).toContainText('our site');
  await expect(own.getByRole('link', { name: 'our site' })).toHaveCount(0);
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);

  await page.mouse.move(0, 0);
  await scanBoth(page, 'an own page');
  await page.setViewportSize(PHONE);
  await expect(own.locator('[data-slot="figure-value"]')).toBeVisible();
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, 'an own page at phone width is wider than the window').toBeLessThanOrEqual(0);
  await page.setViewportSize(DESKTOP);

  // A new title reaches the menu with the next load.
  const renamed = unique('Renamed');
  const changed = await call(page, GLOBEX, 'personal.pages.update', {
    id: firstId,
    expectedVersion: 1,
    title: renamed,
  });
  expect(changed.status, JSON.stringify(changed.data)).toBe(200);
  await page.reload();
  await expect(menuLink(page, renamed)).toBeVisible();
  await expect(menuLink(page, first)).toHaveCount(0);

  await page.goto(`http://${GLOBEX}/my/${crypto.randomUUID()}`);
  await expect(notFound(page)).toBeVisible();

  // A colleague, who may see everything of the workspace, has neither page. They have one of their
  // own: the pages of a member without any are not even asked for, so an empty menu proves nothing.
  const context = await browser.newContext({ viewport: DESKTOP });
  try {
    const colleague = await context.newPage();
    await signIn(colleague, COLLEAGUE, GLOBEX);
    const theirs = unique('Theirs');
    const theirId = await makePage(colleague, COLLEAGUE, theirs, {
      type: 'text',
      settings: { text: { en: 'A note of a colleague.' } },
    });
    await colleague.goto(`http://${GLOBEX}/my/${secondId}`);
    await expect(notFound(colleague)).toBeVisible();
    await expect(menuLink(colleague, theirs)).toBeVisible();
    const inMenu = (await menuPaths(colleague)).filter((path) => path.startsWith('/my/'));
    expect(inMenu).toEqual([`/my/${theirId}`]);
    await expect(colleague.locator('body')).not.toContainText(second);
  } finally {
    await context.close();
  }
});
