// The library that draws the short messages is a file of its own, loaded when the browser is idle or
// with the first message (packages/ui/src/components/ui/sonner.tsx). Against a production build,
// because only there a file of its own exists: that a load nobody waits for fails without a word, and
// that a message is read although the file is late or gone.
import { type Browser, expect, type Page, type Route, test } from '@playwright/test';
import { signIn, tenantHost } from '../helpers';

const HOST = tenantHost('acme');
const LIBRARY = '**/assets/toaster-view-*.js';
const UNREACHABLE = 'The service is briefly unavailable';

/** The home page of a signed-in user whose browser asks `answer` for the library. */
async function home(
  browser: Browser,
  answer: (route: Route) => unknown,
  user = 'admin@acme.test',
): Promise<Page> {
  // Without the service worker, which has the file already.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await signIn(page, user, HOST);
  let asked = 0;
  await context.route(LIBRARY, (route) => {
    asked++;
    return answer(route);
  });
  await page.goto(`http://${HOST}/`);
  await page.locator('[data-slot="user-menu"]').waitFor();
  await expect.poll(() => asked).toBeGreaterThan(0);
  return page;
}

/** The answer of a server that cannot reach its database. */
const unreachable = (route: Route) =>
  route.fulfill({
    status: 503,
    json: {
      json: { defined: true, code: 'SERVICE_UNAVAILABLE', status: 503, message: 'x', data: null },
    },
  });

/** From now on the server answers no call; the next page the user opens says so. */
async function serviceGoesAway(page: Page): Promise<void> {
  await page.route('**/api/rpc/**', unreachable);
  await page.locator('a[href^="/p/"]').last().click();
}

const prompt = (page: Page) => page.locator('[data-slot="refresh-prompt"]');
const plain = (page: Page) => page.locator('[data-slot="plain-message"]');
const drawn = (page: Page) => page.locator('[data-sonner-toast]');

test('a library that fails while nobody waits for it asks for no refresh, and comes later', async ({
  browser,
}) => {
  let gone = true;
  const page = await home(browser, (route) => (gone ? route.abort() : route.continue()));
  // Longer than the failure takes to be told.
  await page.waitForTimeout(1000);
  await expect(prompt(page)).toHaveCount(0);
  gone = false;
  await serviceGoesAway(page);
  await expect(drawn(page)).toContainText(UNREACHABLE);
  await expect(prompt(page)).toHaveCount(0);
  await page.context().close();
});

test('a message on a late network is drawn plainly, then by the library, with no refresh prompt', async ({
  browser,
}) => {
  let arrive = () => {};
  const late = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const page = await home(browser, async (route) => {
    await late;
    await route.continue();
  });
  await serviceGoesAway(page);
  await expect(plain(page)).toHaveText([new RegExp(UNREACHABLE)]);
  await expect(prompt(page)).toHaveCount(0);
  arrive();
  await expect(drawn(page)).toContainText(UNREACHABLE);
  await expect(plain(page)).toHaveCount(0);
  await expect(prompt(page)).toHaveCount(0);
  await page.context().close();
});

test('a message whose file is gone after a release is drawn plainly, beside the refresh prompt', async ({
  browser,
}) => {
  const page = await home(browser, (route) => route.fulfill({ status: 404, body: '' }));
  await expect(prompt(page)).toHaveCount(0);
  await serviceGoesAway(page);
  await expect(plain(page)).toHaveText([new RegExp(UNREACHABLE)]);
  await expect(prompt(page)).toBeVisible();
  await page.context().close();
});

test('without a network a message is read, and nobody is asked to reload the page', async ({
  browser,
}) => {
  const page = await home(browser, (route) => route.abort('internetdisconnected'));
  await page.route('**/api/health', (route) => route.abort('internetdisconnected'));
  const asked = page.waitForRequest('**/api/health');
  await serviceGoesAway(page);
  await expect(plain(page)).toHaveText([new RegExp(UNREACHABLE)]);
  await asked;
  // Longer than the failure takes to be told.
  await page.waitForTimeout(1000);
  await expect(prompt(page)).toHaveCount(0);
  await page.context().close();
});

test('a file that comes at the second try is no reason to ask for a refresh', async ({
  browser,
}) => {
  let asked = 0;
  // The idle load and the one of the message fail; the server answers, and the next try succeeds.
  const page = await home(browser, (route) => (++asked <= 2 ? route.abort() : route.continue()));
  await serviceGoesAway(page);
  await expect(drawn(page)).toContainText(UNREACHABLE);
  expect(asked).toBe(3);
  await expect(prompt(page)).toHaveCount(0);
  await page.context().close();
});

test('a message stands above an open drawer, where the library would draw it', async ({
  browser,
}) => {
  const page = await home(
    browser,
    (route) => route.fulfill({ status: 404, body: '' }),
    'sales@acme.test',
  );
  await page.getByRole('button', { name: 'Sales', exact: true }).click();
  await page.getByRole('link', { name: 'Companies' }).first().click();
  await page.getByRole('main').getByRole('button', { name: 'New record' }).first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await page.route('**/api/rpc/**', unreachable);
  await drawer.getByRole('textbox').first().fill('Late Ltd');
  await drawer.getByRole('button', { name: 'Save' }).click();
  await expect(plain(page)).toHaveText([new RegExp(UNREACHABLE)]);
  const onTop = await plain(page).evaluate((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    // A dialog takes the pointer from everything beside it, so the drawing order is asked without.
    (el as HTMLElement).style.pointerEvents = 'auto';
    const at = document.elementFromPoint(x + width / 2, y + height / 2);
    return el.contains(at) && el.closest('[aria-hidden="true"]') === null;
  });
  expect(onTop).toBe(true);
  await page.context().close();
});
