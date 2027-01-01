// The installable app (S077, SPEC R25 and R45), against a production build served by
// `pnpm preview:client`: installability, the shell and the precache offline, the refresh prompt,
// and that a user without the builder never loads its chunk. Run with `pnpm test:pwa`.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type Browser,
  type BrowserContext,
  chromium,
  expect,
  type Page,
  test,
} from '@playwright/test';
import { api, apiSignIn, signIn, tenantHost } from '../helpers';

const ACME = tenantHost('acme');
const HOME = `http://${ACME}`;
const GLOBEX = tenantHost('globex');
const APP = 'app.localhost:3000';
const publicDir = join(import.meta.dirname, '..', '..', 'apps', 'client', 'public');
const assetsDir = join(import.meta.dirname, '..', '..', 'apps', 'client', 'dist', 'assets');
const assets = readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
/** The chunk of `import('@erp/builder')`; vite.config.ts names it `builder-<hash>.js`. */
const BUILDER_CHUNK = assets.find((f) => /^builder-[\w-]+\.js$/.test(f)) as string;
/** Older than `MIN_CLIENT_BUILD` of playwright.pwa.config.ts. */
const OLD_BUILD = '19990101T000000Z-0000000';

test('the build names the builder chunk apart from the main chunk', () => {
  expect(BUILDER_CHUNK).toBeTruthy();
  expect(assets.filter((f) => f.startsWith('index-'))).not.toContain(BUILDER_CHUNK);
});

/** Waits until a service worker is active and controls the page. */
async function controlled(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
      timeout: 20_000,
    })
    .toBe(true);
}

async function visit(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  return { context, page };
}

test('the browser finds no reason why the app cannot be installed', async () => {
  // Chrome answers `in-incognito` in a private window, which is what a test's own context is:
  // this one runs in a profile folder, like a user's browser.
  const profile = mkdtempSync(join(tmpdir(), 'erp-pwa-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: '/opt/pw-browsers/chromium',
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Page.enable');
  await page.goto(`${HOME}/login`);
  await controlled(page);
  await expect
    .poll(
      async () => {
        const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
        return installabilityErrors;
      },
      { timeout: 20_000 },
    )
    .toEqual([]);

  const manifest = await page.evaluate(() =>
    fetch('/api/manifest.webmanifest').then((r) => r.json()),
  );
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('/');
  expect(manifest.name).toBeTruthy();
  await context.close();
  rmSync(profile, { recursive: true, force: true });
});

test('after one online visit the shell and a block not yet opened load offline, /api is never cached', async ({
  browser,
}) => {
  const { context, page } = await visit(browser);
  const online = new Set<string>();
  page.on('request', (r) => online.add(new URL(r.url()).pathname));
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`${HOME}/`);
  await expect(page.locator('[data-slot="user-menu"]')).toBeVisible();
  await controlled(page);

  // Everything of the build is precached: a chunk no page of this visit opened, every locale.
  const unopened = assets.find((f) => f.startsWith('Component-') && !online.has(`/assets/${f}`));
  expect(unopened).toBeTruthy();
  const apiAnswer = await page.evaluate(async () => {
    const res = await fetch('/api/health');
    return { status: res.status };
  });
  expect(apiAnswer.status).toBe(200);

  await context.setOffline(true);
  // The shell: a navigation with no network is answered with the cached shell, which starts.
  await page.goto(`${HOME}/login`);
  await expect(page.locator('#root')).not.toBeEmpty();
  await expect(page.getByRole('button').or(page.getByRole('textbox')).first()).toBeVisible();

  // The block's chunk, never requested by a page, comes from the precache.
  const loaded = await page.evaluate(async (file) => {
    try {
      const mod = await import(/* @vite-ignore */ `/assets/${file}`);
      return typeof mod === 'object';
    } catch {
      return false;
    }
  }, unopened as string);
  expect(loaded).toBe(true);
  for (const lang of ['en', 'ar-XB']) {
    const locale = await page.evaluate(async (l) => (await fetch(`/locales/${l}.json`)).ok, lang);
    expect(locale).toBe(true);
  }

  // `/api` is not answered by a cache: offline it fails, and no cache holds an `/api` URL.
  const offlineApi = await page.evaluate(() =>
    fetch('/api/health').then(
      () => 'answered',
      () => 'failed',
    ),
  );
  expect(offlineApi).toBe('failed');
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys())
        urls.push(new URL(req.url).pathname);
    }
    return urls;
  });
  expect(cached.length).toBeGreaterThan(20);
  expect(cached.filter((u) => u.startsWith('/api'))).toEqual([]);
  expect(cached).toContain('/locales/en.json');
  await context.close();
});

test('the start page comes from the network when there is one', async ({ browser }) => {
  const { context, page } = await visit(browser);
  await page.goto(`${HOME}/login`);
  await controlled(page);
  let served = 0;
  await context.route(`${HOME}/login`, async (route) => {
    served++;
    await route.continue();
  });
  const response = await page.goto(`${HOME}/login`);
  expect(response?.fromServiceWorker()).toBe(true);
  expect(served).toBe(1); // the worker went to the network for it
  await context.close();
});

test('the prompt appears when the server requires a newer build, and its button reloads', async ({
  browser,
}) => {
  // The server's minimum is real: a request that names an older build is refused.
  const refused = await api(ACME, '/api/rpc/branding/get', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-build-id': OLD_BUILD },
    body: JSON.stringify({ json: {} }),
  });
  expect(refused.status).toBe(409);
  expect(JSON.stringify(await refused.json())).toContain('REFRESH_REQUIRED');

  // The page of this build is made to look old: its requests carry an older build id.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/api/**', (route) =>
    route.continue({ headers: { ...route.request().headers(), 'x-build-id': OLD_BUILD } }),
  );
  const page = await context.newPage();
  await page.goto(`${HOME}/login`);
  const prompt = page.getByRole('alert');
  await expect(prompt).toContainText('A new version is available');
  await page.evaluate(() => {
    (window as unknown as { __before: boolean }).__before = true;
  });
  await prompt.getByRole('button', { name: 'Refresh' }).click();
  await expect
    .poll(() => page.evaluate(() => '__before' in window), { timeout: 10_000 })
    .toBe(false);
  await expect(page.getByRole('alert')).toContainText('A new version is available');
  await context.close();
});

test('a chunk that cannot be loaded shows the prompt, and a block chunk its placeholder', async ({
  browser,
}) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  await signIn(page, 'admin@acme.test', ACME);
  await context.route('**/assets/Component-*.js', (route) => route.abort());
  await page.goto(`${HOME}/`);
  await page.locator('[data-slot="user-menu"]').waitFor();
  const first = await page.locator('a[href^="/p/"]').first().getAttribute('href');
  await page.goto(`${HOME}${first}`);
  await expect(
    page.locator('[data-slot="block-placeholder"][data-reason="chunk"]').first(),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('A new version is available');
  await context.close();

  // The builder's own chunk: the same prompt.
  const second = await browser.newContext({ serviceWorkers: 'block' });
  const builderPage = await second.newPage();
  await signIn(builderPage, 'admin@acme.test', ACME);
  await second.route(`**/assets/${BUILDER_CHUNK}`, (route) => route.abort());
  await builderPage.goto(`${HOME}/`);
  await builderPage.locator('[data-slot="user-menu"]').click();
  await builderPage.getByRole('menuitem', { name: 'Customize', exact: true }).click();
  // Since TNAV2S02 the failed chunk also fails the route's load (its ErrorView is an alert too),
  // so the assertion is scoped to the refresh prompt.
  const prompt = builderPage.locator('[data-slot="refresh-prompt"]');
  await expect(prompt).toBeVisible();
  await expect(prompt).toHaveAttribute('role', 'alert');
  await expect(prompt).toContainText('A new version is available');
  await second.close();

  // The chunk of the standard blocks, which the signed-in area waits for: its error view and the
  // prompt, never an empty page; with the chunk back, the reload opens the page.
  const third = await browser.newContext({ serviceWorkers: 'block' });
  const blocksPage = await third.newPage();
  await signIn(blocksPage, 'admin@acme.test', ACME);
  await third.route('**/assets/standard-*.js', (route) => route.abort());
  await blocksPage.goto(`${HOME}/`);
  await expect(blocksPage.locator('[data-slot="refresh-prompt"]')).toBeVisible();
  await expect(blocksPage.locator('section[role="alert"]')).toBeVisible();
  await third.unroute('**/assets/standard-*.js');
  await blocksPage.reload();
  await blocksPage.locator('[data-slot="user-menu"]').waitFor();
  await third.close();
});

/** The files the page itself asked for: scripts and dynamic imports, not the worker's precache. */
function pageLoads(context: BrowserContext): { page: string[]; worker: string[] } {
  const loads = { page: [] as string[], worker: [] as string[] };
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/assets/') || !url.pathname.endsWith('.js')) return;
    (request.serviceWorker() ? loads.worker : loads.page).push(url.pathname);
  });
  return loads;
}

test('sales never loads the builder chunk; the admin does when opening Customize', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const sales = await browser.newContext();
  const salesLoads = pageLoads(sales);
  const salesPage = await sales.newPage();
  await signIn(salesPage, 'sales@acme.test', ACME);
  await salesPage.goto(`${HOME}/`);
  await expect(salesPage.locator('[data-slot="user-menu"]')).toBeVisible();
  await controlled(salesPage);
  const links = await salesPage
    .locator('a[href^="/p/"]')
    .evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href') as string))]);
  expect(links.length).toBeGreaterThan(2);
  for (const href of links) {
    await salesPage.goto(`${HOME}${href}`);
    await expect(salesPage.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await salesPage.waitForLoadState('networkidle');
  }
  await expect(salesPage.getByRole('menuitem', { name: 'Customize' })).toHaveCount(0);
  expect(salesLoads.page.length).toBeGreaterThan(3);
  expect(salesLoads.page.filter((u) => u.includes(BUILDER_CHUNK))).toEqual([]);
  expect(salesLoads.page.filter((u) => u.includes('/assets/builder-'))).toEqual([]);
  // The precache does fetch it: only the page's own loads count, which is why they are told apart.
  await expect
    .poll(() => salesLoads.worker.some((u) => u.includes(BUILDER_CHUNK)), { timeout: 20_000 })
    .toBe(true);
  await sales.close();

  const admin = await browser.newContext();
  const adminLoads = pageLoads(admin);
  const adminPage = await admin.newPage();
  await signIn(adminPage, 'admin@acme.test', ACME);
  await adminPage.goto(`${HOME}/`);
  await controlled(adminPage);
  expect(adminLoads.page.filter((u) => u.includes(BUILDER_CHUNK))).toEqual([]);
  await adminPage.locator('[data-slot="user-menu"]').click();
  await adminPage.getByRole('menuitem', { name: 'Customize', exact: true }).click();
  await expect
    .poll(() => adminLoads.page.some((u) => u.includes(BUILDER_CHUNK)), { timeout: 20_000 })
    .toBe(true);
  await admin.close();
});

type Manifest = { name: string; short_name: string; theme_color: string; icons: { src: string }[] };
const manifestOf = async (host: string): Promise<Manifest> => {
  const res = await api(host, '/api/manifest.webmanifest');
  expect(res.status).toBe(200);
  return (await res.json()) as Manifest;
};

test("the manifest of a host carries its tenant's name and icons, and the app stays installable", async () => {
  test.setTimeout(180_000);
  const session = await apiSignIn('admin@acme.test', ACME);
  type Draft = {
    draft: { open: boolean; rev: number; doc: { objects: { id: string; kind: string }[] } };
  };
  const draftOf = async () => (await session.call('builder.draftGet')).data as Draft;
  const versionsOf = async () =>
    (await session.call('builder.versions')).data.versions as { version: number }[];
  const start = await draftOf();
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  const before = (await versionsOf())[0]?.version as number;
  expect(before).toBeGreaterThan(0);
  const globexBefore = await manifestOf(GLOBEX);
  const profile = mkdtempSync(join(tmpdir(), 'erp-pwa-'));
  try {
    const name = `Acme ${randomUUID().replaceAll('-', '').slice(0, 6)}`;
    const color = '#7c3aed';
    const upload = async (purpose: string, file: string) => {
      const res = await session.call('builder.themeUpload', {
        purpose,
        contentType: 'image/png',
        data: readFileSync(join(publicDir, file)).toString('base64'),
      });
      expect(res.status).toBe(200);
      return res.data.fileId as string;
    };
    const s192 = await upload('icon192', 'icon-192.png');
    const s512 = await upload('icon512', 'icon-512.png');
    const maskable512 = await upload('iconMaskable512', 'icon-512.png');
    const draft = await draftOf();
    const body = {
      appName: name,
      shortName: name.slice(0, 12),
      colors: { primary: color },
      icons: { s192, s512, maskable512 },
    };
    const existing = draft.draft.doc.objects.find((o) => o.kind === 'theme');
    const ops = existing
      ? [{ op: 'update', id: existing.id, body }]
      : [{ op: 'add', object: { id: randomUUID(), kind: 'theme', key: 'x_pwa_theme', body } }];
    const applied = await session.call('builder.draftApply', { expectedRev: draft.draft.rev, ops });
    expect(applied.status).toBe(200);
    const done = await draftOf();
    const published = await session.call('builder.publish', {
      baseVersion: before,
      expectedRev: done.draft.rev,
    });
    expect(published.status).toBe(200);

    const acme = await manifestOf(ACME);
    expect(acme.name).toBe(name);
    expect(acme.icons.length).toBeGreaterThan(0);
    for (const icon of acme.icons) expect(icon.src).toMatch(/^\/api\/files\//);
    const globex = await manifestOf(GLOBEX);
    expect(globex.name).toBe(globexBefore.name);
    expect(globex.icons).toEqual(globexBefore.icons);
    expect(globex.icons.some((i) => i.src.startsWith('/api/files/'))).toBe(false);

    // The page follows, and Chrome still finds the app installable, before sign-in.
    const context = await chromium.launchPersistentContext(profile, {
      executablePath: '/opt/pw-browsers/chromium',
    });
    try {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Page.enable');
      await page.goto(`${HOME}/login`);
      await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
        'href',
        /^\/api\/files\//,
      );
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', color);
      await expect(page).toHaveTitle(name);
      await controlled(page);
      await expect
        .poll(async () => (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors, {
          timeout: 20_000,
        })
        .toEqual([]);
    } finally {
      await context.close();
    }
  } finally {
    const draft = await draftOf();
    if (draft.draft.open)
      await session.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
    if (((await versionsOf())[0]?.version ?? 0) > before) {
      await session.call('builder.rollback', { toVersion: before });
    }
    rmSync(profile, { recursive: true, force: true });
  }
});

test('on the app host the manifest and the page keep the defaults, and the app is installable', async () => {
  const manifest = await manifestOf(APP);
  expect(manifest.name).toBe('Workspace');
  expect(manifest.theme_color).toBe('#0f172a');
  expect(manifest.icons.map((i) => i.src)).toEqual([
    '/icon-192.png',
    '/icon-512.png',
    '/icon-maskable-512.png',
  ]);
  const profile = mkdtempSync(join(tmpdir(), 'erp-pwa-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: '/opt/pw-browsers/chromium',
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Page.enable');
    await page.goto(`http://${APP}/login`);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/api/manifest.webmanifest',
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/icon-192.png',
    );
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0f172a');
    await expect(page).toHaveTitle('Workspace');
    await controlled(page);
    await expect
      .poll(async () => (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors, {
        timeout: 20_000,
      })
      .toEqual([]);
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
});

test('no file of the build is lost on its way to the page while the worker collects garbage', async () => {
  test.setTimeout(180_000);
  const browser = await chromium.launch({
    executablePath: '/opt/pw-browsers/chromium',
    args: ['--js-flags=--expose-gc'],
  });
  try {
    const { context, page } = await visit(browser);
    await page.goto(`${HOME}/login`);
    await controlled(page);
    const [worker] = context.serviceWorkers();
    if (!worker) throw new Error('no service worker to collect garbage in');
    // Chromium could lose a response of the cache here: about one load in five was then blank.
    await worker.evaluate(() => {
      const scope = globalThis as unknown as { gc(): void };
      // Once at once: without the browser's flag this throws, and the test proves nothing.
      scope.gc();
      setInterval(() => scope.gc(), 3);
    });
    const lost: string[] = [];
    page.on('requestfailed', (r) => {
      const { pathname } = new URL(r.url());
      if (/^\/(assets|locales)\//.test(pathname))
        lost.push(`${pathname} ${r.failure()?.errorText}`);
    });
    for (let load = 0; load < 30; load += 1) {
      await page.goto(`${HOME}/login`, { waitUntil: 'load' });
      await expect(page.locator('#root'), `load ${load}, lost: ${lost}`).not.toBeEmpty();
      // The next navigation would cut off a font that is still on its way: that is no lost file.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      // Nor is the library of the messages, which comes when the browser is idle; it must come.
      await expect(
        page.locator('[data-slot="messages"] > section'),
        `load ${load}, lost: ${lost}`,
      ).toBeAttached();
    }
    expect(lost).toEqual([]);
  } finally {
    await browser.close();
  }
});
