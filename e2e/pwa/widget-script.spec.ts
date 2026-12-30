// The website chat's script as the production build serves it (TUI18S19): one static file on every
// workspace's host, never downloaded by people who sign in. The plugin alone and the hosting's rules
// are in tools/build/test/chat-served.test.ts. Run with `pnpm test:pwa`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { bundleChat } from '../../tools/build/widget.mjs';
import { api, signIn, tenantHost } from '../helpers';

const ACME = tenantHost('acme');
const GLOBEX = tenantHost('globex');
const SCRIPT = '/widget/v1/chat.js';
const dist = join(import.meta.dirname, '..', '..', 'apps', 'client', 'dist');

test('every workspace serves the same bytes with the same headers, signed in or not', async ({
  context,
}) => {
  const { code } = await bundleChat();
  expect(readFileSync(join(dist, SCRIPT), 'utf8') === code).toBe(true);
  expect(existsSync(join(dist, `${SCRIPT}.map`))).toBe(false);
  await signIn(context, 'admin@acme.test', ACME);
  const cookies = await context.cookies(`http://${ACME}`);
  expect(cookies.length).toBeGreaterThan(0);
  const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
  // A site on localhost is the one that Vite's own CORS would let read the file.
  const visitors = [{}, { cookie }, { origin: 'http://localhost:4000' }];
  for (const host of [ACME, GLOBEX]) {
    for (const headers of visitors) {
      const answer = await api(host, SCRIPT, { headers });
      expect(answer.status).toBe(200);
      expect(answer.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
      expect(answer.headers.get('cache-control')).toBe('public, max-age=3600');
      expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
      expect(answer.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
      expect(answer.headers.get('set-cookie')).toBeNull();
      expect(answer.headers.get('access-control-allow-origin')).toBeNull();
      expect(answer.headers.get('vary') ?? '').not.toMatch(/cookie|\*/i);
      expect((await answer.text()) === code, 'the bytes of bundleChat()').toBe(true);
    }
  }
});

test('any other path under /widget/ is a 404, not the page of the app', async () => {
  for (const path of ['/widget/v1/other.js', '/widget/v1/chat.js.map', '/widget/']) {
    const answer = await api(ACME, path, { headers: { accept: 'text/html' } });
    expect(answer.status, path).toBe(404);
    expect(await answer.text(), path).not.toContain('id="root"');
  }
  const page = await api(ACME, '/widgets', { headers: { accept: 'text/html' } });
  expect(page.status).toBe(200);
  expect(await page.text()).toContain('id="root"');
});

test('the service worker does not name the script, and lets it through to the network', async ({
  page,
}) => {
  const worker = readFileSync(join(dist, 'sw.js'), 'utf8');
  expect(worker).toContain('/index.html');
  expect(worker).toContain('/locales/en.json');
  expect(worker).not.toContain('widget/');

  const asked: string[] = [];
  page.context().on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/widget/')) asked.push(request.url());
  });
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  await expect(page.locator('[data-slot="user-menu"]')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
      timeout: 20_000,
    })
    .toBe(true);
  const kept = await page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) paths.push(new URL(request.url).pathname);
    }
    return paths;
  });
  expect(kept).toContain('/index.html');
  expect(kept.filter((path) => path.startsWith('/widget'))).toEqual([]);
  expect(asked).toEqual([]);

  // Opened in the browser by a member: the file itself, not the installed page of the app.
  const opened = await page.goto(`http://${ACME}${SCRIPT}`);
  expect(opened?.status()).toBe(200);
  expect(opened?.headers()['content-type']).toBe('text/javascript; charset=utf-8');
  expect(await opened?.text()).toBe(readFileSync(join(dist, SCRIPT), 'utf8'));
});
