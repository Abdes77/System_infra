// A browser that says it is offline although the server answers (order 407): Chromium takes
// `navigator.onLine` from the machine's network interfaces, so a virtual machine, a container that
// has loopback only and some VPNs give false. The app reads that one flag, so an init script that
// makes it false is the same condition on every machine; every request still goes out. Without an
// offline grant such a start is an ordinary start: the server is asked first (`device.open`), and
// the warm start is as good as ever. The other tests are the reverse side: what the browser says
// opens nothing by itself. Without the server's yes no row, no menu and no name of the user is
// shown, and a refused user's copy goes.
import { expect, type Page, type Route, test } from '@playwright/test';
import { apiSignIn, signIn, unique } from '../helpers';
import { ACME, configOf, readDevice, setDeviceCopy, visitWithCopy, waitForEmpty } from './helpers';

const ADMIN = 'admin@acme.test';
const OTHER = 'sales2@acme.test';
const API = '**/api/**';
const main = (page: Page) => page.getByRole('main').locator('[data-slot="list-block"]');
const menu = (page: Page) => page.locator('[data-slot="user-menu"]');

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], true);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], false);
});

/** What the page notes of one document. */
interface Noted {
  /** The API paths asked, each with whether a row was drawn before. */
  asked: { path: string; rowShown: boolean }[];
  /** Every text the watched places had (the page's rows, the user menu). */
  texts: string[];
}
type Watched = { noted: Noted };

/** From its first document on, the browser of `page` says offline, and the page notes the rest. */
async function saysOffline(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
    const noted: Noted = { asked: [], texts: [] };
    (window as unknown as Watched).noted = noted;
    const rows = () => document.querySelector('main [data-slot="list-block"] tbody tr');
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      noted.asked.push({ path: url.pathname, rowShown: rows() !== null });
      return original(input, init);
    };
    new MutationObserver(() => {
      for (const where of ['main', '[data-slot="user-menu"]']) {
        const text = document.querySelector(where)?.textContent ?? '';
        if (text !== '' && noted.texts.at(-1) !== text) noted.texts.push(text);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

const noted = (page: Page): Promise<Noted> =>
  page.evaluate(() => (window as unknown as Watched).noted);

interface Visit {
  path: string;
  /** A company only this run made, first in the list by its name. */
  name: string;
  /** What the user menu shows. */
  label: string;
}

/** Runs `use` with the company list of the admin in the device copy of `page`. */
async function withStoredList(page: Page, use: (visit: Visit) => Promise<void>): Promise<void> {
  await saysOffline(page);
  await signIn(page, ADMIN, ACME);
  const s = await configOf(page, ACME);
  const typeId = s.typeId('company');
  const admin = await apiSignIn(ADMIN, ACME);
  const name = unique('Said offline');
  const made = await admin.call('records.create', {
    typeId,
    values: { [s.fieldId('company', 'name')]: name },
  });
  expect(made.status).toBe(200);
  try {
    const path = `/p/${s.pageId('company_list')}`;
    await visitWithCopy(page, ACME, path, ['list', 'me', 'config']);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await expect(main(page)).toContainText(name);
    // The last screen is written once the page has settled.
    await expect
      .poll(async () => (await readDevice(page)).profiles[0]?.lastScreen ?? null, {
        timeout: 15_000,
      })
      .not.toBeNull();
    await page.waitForTimeout(2500);
    const label = ((await menu(page).textContent()) ?? '').trim();
    expect(label).not.toBe('');
    await use({ path, name, label });
  } finally {
    const { data } = await admin.call('records.get', { typeId, id: made.data.id });
    if (data) {
      await admin.call('records.remove', {
        typeId,
        id: made.data.id,
        expectedVersion: data.version,
      });
    }
  }
}

test('the server answers: a reload is a warm start, and the page asks at once', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await withStoredList(page, async ({ name }) => {
    // No answer but that of `device.open` reaches the page.
    const held: Route[] = [];
    const holding = ['records/list', 'me/get', 'config/resolved'].map((p) => `**/api/rpc/${p}`);
    for (const pattern of holding) await page.route(pattern, (route) => void held.push(route));
    await page.reload();
    await expect(main(page)).toContainText(name);
    const before = (await noted(page)).asked.filter((a) => !a.rowShown).map((a) => a.path);
    expect(before).toContain('/api/rpc/device/open');
    expect(before).not.toContain('/api/rpc/me/get');
    expect(before).not.toContain('/api/rpc/config/resolved');
    // It does not wait for the first probe of the connection (15 s) to read the list again.
    await expect
      .poll(async () => (await noted(page)).asked.map((a) => a.path), { timeout: 5_000 })
      .toContain('/api/rpc/records/list');
    for (const pattern of holding) await page.unroute(pattern);
    for (const route of held) await route.continue().catch(() => undefined);
  });
});

test('the server gives no answer and there is no grant: nothing of the copy is shown', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await withStoredList(page, async ({ name, label }) => {
    const stored = await readDevice(page);
    await page.route(API, (route) => route.abort('internetdisconnected'));
    await page.reload();
    await expect
      .poll(async () => (await noted(page)).asked.map((a) => a.path))
      .toContain('/api/rpc/device/open');
    await page.waitForTimeout(5000);
    const { texts } = await noted(page);
    expect(texts.filter((text) => text.includes(name) || text.includes(label))).toEqual([]);
    await expect(main(page)).toHaveCount(0);
    await expect(menu(page)).toHaveCount(0);
    // Nobody refused the user: the copy stays, and serves the next start the server confirms.
    expect((await readDevice(page)).profiles.map((p) => p.profile)).toEqual(
      stored.profiles.map((p) => p.profile),
    );
    await page.unroute(API);
    await page.reload();
    await expect(main(page)).toContainText(name);
  });
});

test('the server refuses the user: nothing of the copy is shown, and it is wiped', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await withStoredList(page, async ({ name, label }) => {
    await context.clearCookies();
    await page.reload();
    await expect(page).toHaveURL(/\/login/);
    await waitForEmpty(page);
    const { texts, asked } = await noted(page);
    expect(asked.map((a) => a.path)).toContain('/api/rpc/device/open');
    expect(texts.filter((text) => text.includes(name) || text.includes(label))).toEqual([]);
  });
});

test('another user is signed in: nothing of the first one’s copy is shown', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await withStoredList(page, async ({ label }) => {
    const first = (await readDevice(page)).profiles.map((p) => p.profile);
    // The other person signs in in another tab; this one starts anew.
    await signIn(context, OTHER, ACME);
    await page.reload();
    await expect(menu(page)).toBeVisible();
    await expect(menu(page)).not.toContainText(label);
    const { texts } = await noted(page);
    expect(texts.filter((text) => text.includes(label))).toEqual([]);
    await expect
      .poll(async () => (await readDevice(page)).profiles.filter((p) => first.includes(p.profile)))
      .toEqual([]);
  });
});
