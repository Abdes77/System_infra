// A website of a workspace from the first procedure to the last switch (track TWS1, step S10,
// docs/design/part-45.md): made, saved, looked at by a private link, put online by a person's yes,
// paused, shown again, and gone with the feature. The administrator acts through the API: this track
// builds no screen of the app. The site app is another process than the API and keeps what it read
// (the site's row 10 s, the features 20 s), so each switch is waited for with that time, never by a
// pause. Before the yes the browser does all that needs none, while that first time runs. In the same
// waits a second window reads the page "Report this site" in all its states (`site-report.ts`), on a
// website of another workspace whose door the test holds.
import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { EXAMPLE_SITES } from '../packages/site/src/examples/index.ts';
import { emptyPicture } from './camera';
import { removeSite, seedSite, setFeatureOverride, siteReports } from './db';
import { type ApiSession, api, apiSignIn, siteHost, tenantHost, unique } from './helpers';
import { byKeyboard, everyState, startReportServer, stopReportServer } from './site-report';

const TENANT = 'fjord';
const HOST = tenantHost(TENANT);
/** Those of the websites, and the uploads a picture comes from. */
const FEATURES = ['sites.core', 'sites.edit', 'sites.forms', 'files.attachments'] as const;

/** The workspace of the website whose page "Report this site" is read in every state. */
const REPORTED = 'globex';

/** The longest each change takes to be seen, with five seconds for a slow machine. */
const SITE_MS = 15_000;
const FEATURE_MS = 25_000;
const API_FEATURE_MS = 35_000;
/** The worker scans an upload; just started, it has older work first. */
const WORKER_MS = 60_000;

const name = unique('Website');
const upload = `${name}.png`;
const reported = unique('Reported');
let reportServer: ChildProcess | undefined;
let seeding: ReturnType<typeof seedSite> | undefined;

test.beforeAll(async () => {
  for (const key of FEATURES) await setFeatureOverride(TENANT, key, true);
  await setFeatureOverride(REPORTED, 'sites.core', true);
});

// From Node, also when the test failed or ran out of time.
test.afterAll(async () => {
  // What runs beside the journey first: it may still have been starting when the journey failed.
  if (reportServer) await stopReportServer(reportServer);
  await seeding?.catch(() => {});
  for (const key of FEATURES) await setFeatureOverride(TENANT, key, false);
  await removeSite(TENANT, name, upload);
  await setFeatureOverride(REPORTED, 'sites.core', false);
  await removeSite(REPORTED, reported, '');
});

/** The page "Report this site" in every state, in English and in Arabic, and by keyboard alone. */
async function everyReportPage(browser: Browser): Promise<void> {
  const started = startReportServer();
  reportServer = started.server;
  seeding = seedSite(REPORTED, reported);
  const [{ siteId, address }, port] = await Promise.all([seeding, started.port]);
  const origin = `http://${address}:${port}`;
  for (const language of ['en', 'ar']) {
    await test.step(`the page of a report: ${language}`, () =>
      everyState(browser, origin, language));
  }
  const text = 'They asked for my code.';
  await test.step('the page of a report: by keyboard', () => byKeyboard(browser, origin, text));
  const stored = await siteReports(REPORTED, siteId);
  expect(stored).toHaveLength(3);
  expect(stored).toContainEqual(
    expect.objectContaining({
      ...{ reason: 'asks_for_secrets', text, page: 'home' },
      email: 'alva@visitor.example.test',
    }),
  );
}

/** What a procedure answers; anything but 200 is an error. */
async function ask(admin: ApiSession, procedure: string, input: unknown) {
  const { status, data } = await admin.call(procedure, input);
  expect(status, `${procedure} answered ${JSON.stringify(data)}`).toBe(200);
  return data;
}

/** The id of a picture the administrator uploaded, once it is scanned. */
async function uploaded(admin: ApiSession): Promise<string> {
  const bytes = new Uint8Array(emptyPicture());
  const { fileId, upload: link } = await ask(admin, 'files.uploadStart', {
    name: upload,
    size: bytes.length,
    contentType: 'image/png',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  const { pathname } = new URL(link.url, `http://${HOST}`);
  const put = await api(HOST, pathname, {
    method: link.method,
    headers: link.headers,
    body: bytes,
  });
  expect(put.status).toBeLessThan(300);
  await ask(admin, 'files.uploadComplete', { fileId });
  await expect
    .poll(async () => (await ask(admin, 'files.pending', { fileIds: [fileId] })).files[0]?.status, {
      message: 'the upload is scanned',
      timeout: WORKER_MS,
      intervals: [200],
    })
    .toBe('clean');
  return fileId;
}

/** The consultancy with a font of ours and a picture: without them the browser fetches neither. */
function documentWith(picture: { imageId: string; width: number; height: number }) {
  const example = EXAMPLE_SITES.find(({ key }) => key === 'consultancy');
  if (!example) throw new Error('there is no example "consultancy"');
  const doc = structuredClone(example.doc);
  expect(doc.languages).toEqual(['en', 'sv']);
  doc.design.font = 'manrope';
  const hero = doc.pages[0]?.sections[0];
  if (hero?.part !== 'hero') throw new Error('the front page does not begin with "hero"');
  hero.variant = 'split';
  const { imageId: image, width, height } = picture;
  const alt = { en: 'An empty wall', sv: 'En tom vägg' };
  Object.assign(hero.content as object, { picture: { image, alt, width, height } });
  return doc;
}

/** What the browser refused or did not get, and each file a page brought. */
function watch(page: Page): { wrong: string[]; files: Set<string> } {
  const wrong: string[] = [];
  const files = new Set<string>();
  page.on('console', (line) => {
    if (line.type() !== 'error' && !/content security policy/i.test(line.text())) return;
    const at = line.location().url;
    // No page names an icon, so the browser asks for this one by itself, and no site has one.
    if (
      new URL(at, 'http://none.example.test').pathname === '/favicon.ico' &&
      / 404 /.test(line.text())
    ) {
      return;
    }
    wrong.push(`${at}: ${line.text()}`);
  });
  page.on('pageerror', (error) => wrong.push(String(error)));
  page.on('requestfailed', (r) => wrong.push(`${r.url()}: ${r.failure()?.errorText}`));
  page.on('response', (response) => {
    if (response.status() >= 400) wrong.push(`${response.url()}: ${response.status()}`);
    else files.add(response.request().resourceType());
  });
  return { wrong, files };
}

/**
 * The front page and the menu, in both languages, from `front` on: the style, the font, the picture
 * and the script are there and do their work, and nothing was refused.
 */
async function walk(page: Page, front: string, seen: ReturnType<typeof watch>): Promise<void> {
  seen.files.clear();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(front);
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText('Find out where your building loses energy');
  const picture = page.getByRole('img', { name: 'An empty wall' });
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  const font = await page.evaluate(async () => {
    const { family, status } = (await document.fonts.ready).values().next().value ?? {};
    return { family, status, used: getComputedStyle(document.body).fontFamily.split(',')[0] };
  });
  expect(font).toEqual({ family: 'Manrope', status: 'loaded', used: 'Manrope' });

  await page
    .getByRole('navigation', { name: 'Main menu' })
    .getByRole('link', { name: 'Services' })
    .click();
  await expect(page).toHaveURL(`${front.replace(/\/$/, '')}/services`);
  await expect(title).toHaveText('Services');
  await page.getByRole('link', { name: 'Svenska' }).click();
  await expect(title).toHaveText('Tjänster');
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv');

  expect(seen.wrong).toEqual([]);

  // In a narrow window the menu is behind a button, and only our script closes it with Escape.
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole('navigation', { name: 'Huvudmeny' });
  await menu.getByText('Meny', { exact: true }).click();
  const link = menu.getByRole('link', { name: 'Så arbetar vi' });
  await expect(link).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(link).toBeHidden();
  await menu.getByText('Meny', { exact: true }).click();
  await link.click();
  await expect(title).toHaveText('Så arbetar vi');
  await expect(page).toHaveURL(`${front.replace(/\/$/, '')}/sv/approach`);

  expect(seen.wrong).toEqual([]);
  expect([...seen.files].sort()).toEqual(['document', 'font', 'image', 'script', 'stylesheet']);
}

/** On a phone: each page is read by axe and never scrolls sideways. */
async function readable(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  const over = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(over).toBeLessThanOrEqual(0);
}

/** "Report this site" from the footer of a page to the thanks, with something forgotten first. */
async function report(page: Page, front: string, text: string): Promise<void> {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(front);
  await page.getByRole('link', { name: 'Report this site' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Report this website');
  await readable(page);
  await page.getByRole('radio', { name: 'It is a fraud' }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Describe what you saw')).toBeFocused();
  await readable(page);
  await page.getByLabel('Describe what you saw').fill(text);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Is this right?');
  await expect(page.getByText(text)).toBeVisible();
  await readable(page);
  // Pressed at once, the door asks once more; then it is sent.
  const send = page.getByRole('button', { name: 'Send the report' });
  await expect(async () => {
    await send.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Thank you/, {
      timeout: 1_000,
    });
  }).toPass({ timeout: 15_000, intervals: [2_100] });
  await readable(page);
}

test('a website from its first version to the feature taken away', async ({
  page,
  context,
  browser,
}) => {
  // The kept times of the switches after each other, and the scan of the picture.
  test.setTimeout(180_000);
  const states = everyReportPage(browser);
  // It is awaited below; should the journey fail before, its own failure is the one that is told.
  states.catch(() => {});
  const admin = await apiSignIn(`admin@${TENANT}.test`, HOST);
  await expect
    .poll(async () => (await admin.call('me.get')).data.features, {
      message: 'the API knows the features',
      timeout: API_FEATURE_MS,
      intervals: [250],
    })
    .toEqual(expect.arrayContaining([...FEATURES]));

  const [site, fileId] = await Promise.all([ask(admin, 'sites.create', { name }), uploaded(admin)]);
  expect(site.status).toBe('new');
  const siteId = site.id as string;
  const picture = await ask(admin, 'siteImages.add', { siteId, fileId });
  const { versionId, sha256 } = await ask(admin, 'sites.saveVersion', {
    siteId,
    doc: documentWith(picture),
    basedOn: null,
  });

  const host = siteHost(site.freeAddress);
  /** What the public address answers now, in both languages; never with a cookie. */
  const statuses = async (): Promise<number[]> => {
    const both = await Promise.all(['/', '/sv/services'].map((path) => api(host, path)));
    expect(both.flatMap((r) => r.headers.getSetCookie())).toEqual([]);
    return both.map((r) => r.status);
  };
  const becomes = (status: number, timeout: number, message: string) =>
    expect.poll(statuses, { message, timeout, intervals: [200] }).toEqual([status, status]);

  // The private link, before anybody said yes.
  const seen = watch(page);
  const { url } = await ask(admin, 'sites.previewLink', { siteId, versionId });
  expect(new URL(url).host).toBe(host);
  const opened = await page.goto(url);
  expect(opened?.status()).toBe(200);
  expect(await opened?.headerValue('x-robots-tag')).toContain('noindex');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await walk(page, url, seen);
  // Asked once: nothing that comes later may help it.
  expect(await statuses(), 'nobody said yes yet').toEqual([404, 404]);

  const { rev } = await ask(admin, 'sites.get', { siteId });
  const yes = { siteId, versionId, sha256, purpose: 'go_live', expectedRev: rev };
  expect((await ask(admin, 'sites.approve', yes)).status).toBe('live');
  await becomes(200, SITE_MS, 'the yes puts it online');
  await walk(page, `http://${host}/`, seen);
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

  await report(page, `http://${host}/`, `Made-up report of ${name}`);
  expect(await siteReports(TENANT, siteId)).toEqual([
    {
      ...{ versionId, private: false, page: 'home', reason: 'fraud', email: null },
      text: `Made-up report of ${name}`,
    },
  ]);

  expect((await ask(admin, 'sites.pause', { siteId })).status).toBe('paused');
  await becomes(404, SITE_MS, 'a pause takes it off');
  expect((await ask(admin, 'sites.resume', { siteId })).status).toBe('live');
  await becomes(200, SITE_MS, 'and it is back');

  await setFeatureOverride(TENANT, 'sites.core', false);
  await becomes(404, FEATURE_MS, 'without the feature there is no website');
  expect(await context.cookies()).toEqual([]);
  await states;
});
