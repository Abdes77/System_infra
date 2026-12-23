// A page of another site and the website chat's API (TUI18S01), the ground every later test of the
// chat stands on: an `https://` page of a customer's own site, answered by Playwright, loads a
// script from the workspace's host and starts a chat session there, with the API's own CORS
// answers. From a site that is not on the channel's list the same call ends unreadable.
import { expect, type Page, test } from '@playwright/test';
import { api, apiSignIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const BASE = `http://${ACME}`;
const SITE = 'https://www.shop.example';
const OTHER_SITE = 'https://www.other.example';
/**
 * A script of the development server that runs as a classic one (Vite loads it so in classic
 * workers): it sets the app's build-time names on the window, `__APP_ENV__` among them.
 */
const SCRIPT = `${BASE}/@vite/env`;
const SESSION_PATH = '/api/inbox/widget/session';

/** What a page saw of `POST /api/inbox/widget/session`. */
type Seen = { status: number; type: string; body: { token?: unknown; resumed?: unknown } } | string;

/** Starts a session from the page's own script, as the chat will: no cookie, the answer read. */
function startSession(page: Page, key: string): Promise<Seen> {
  return page.evaluate(
    async ({ url, key }) => {
      try {
        const res = await fetch(url, {
          method: 'POST',
          credentials: 'omit',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ key }),
        });
        return { status: res.status, type: res.type, body: await res.json() };
      } catch (error) {
        return (error as Error).name;
      }
    },
    { url: `${BASE}${SESSION_PATH}`, key },
  );
}

/**
 * Opens the page of `site`, answered by Playwright, with the script of the workspace's host. The
 * route is gone before the page calls the API: while any route is active, Playwright answers every
 * CORS preflight itself and allows everything, so the API's own answer would never be tried.
 */
async function openSite(page: Page, site: string): Promise<void> {
  await page.route(`${site}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><title>Shop</title><h1>Shop</h1><script src="${SCRIPT}"></script></html>`,
    }),
  );
  await page.goto(`${site}/`);
  await page.unrouteAll();
  expect(await page.evaluate(() => location.origin)).toBe(site);
}

/** Whether the script of the workspace's host ran on the page. */
const scriptRan = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window as { __APP_ENV__?: string }).__APP_ENV__ === 'development');

test("a page of another site loads a script and reads the chat's answer, a site off the list does not", async ({
  page,
  context,
}) => {
  // Chromium asks before a public page may call this machine; `*.localhost` is no mixed content.
  await context.grantPermissions(['local-network-access']);
  const admin = await apiSignIn('admin@acme.test', ACME);
  const inbox = await admin.call('inbox.settings.get');
  expect(inbox.status).toBe(200);
  if (!inbox.data.bound) expect((await admin.call('inbox.settings.bind')).status).toBe(200);
  const created = await admin.call('inbox.channels.create', {
    kind: 'widget',
    name: unique('Website chat'),
    settings: { allowedOrigins: [SITE] },
  });
  expect(created.status).toBe(200);
  const { id, version, externalId: key } = created.data;

  try {
    // The script of the workspace's host runs on the customer's page.
    await openSite(page, SITE);
    expect(await scriptRan(page)).toBe(true);

    // The session starts, and the page reads the answer of the other origin.
    expect(await startSession(page, key)).toEqual({
      status: 200,
      type: 'cors',
      body: expect.objectContaining({ token: expect.any(String), resumed: false }),
    });

    // The same page on a site off the list reaches the workspace too, but the API refuses the
    // call, without CORS headers: the page learns nothing, not even the status.
    await openSite(page, OTHER_SITE);
    expect(await scriptRan(page)).toBe(true);
    expect(await startSession(page, key)).toBe('TypeError');
    const refused = await api(ACME, SESSION_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: OTHER_SITE },
      body: JSON.stringify({ key }),
    });
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.status).toBeLessThan(500);
    expect(refused.headers.get('access-control-allow-origin')).toBeNull();
  } finally {
    const removed = await admin.call('inbox.channels.remove', { id, expectedVersion: version });
    expect(removed.status).toBe(200);
  }
});
