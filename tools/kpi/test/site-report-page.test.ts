// "Report this site" in Chromium (step TWS12S07a): every state of `/_s/report`, made by the site app
// itself over HTTP, at 360 px and at desktop width, in English and in Arabic: axe finds nothing, the
// page never scrolls sideways, and what is wrong has the focus; and the whole way by keyboard alone,
// with scripts off. What each state says and stores is in packages/server/test/sites/report.test.ts.
//
// The job of GitHub that runs `pnpm test` has no browser: there these cases are left out, and
// e2e/sites.spec.ts, which its browser job runs, scans the same way with the form and its errors.
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AxeBuilder } from '@axe-core/playwright';
import { type Browser, type BrowserContext, chromium, type Page } from '@playwright/test';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TestTenant } from '../../../packages/db/src/contract.ts';
import { newId } from '../../../packages/db/src/id.ts';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  withConn,
} from '../../../packages/db/src/testing.ts';
import { createSiteApp } from '../../../packages/server/src/sites/app.ts';
import { DoorUnavailable } from '../../../packages/server/src/sites/door/index.ts';
import { reportRoutes } from '../../../packages/server/src/sites/report.ts';
import { siteRoutes } from '../../../packages/server/src/sites/routes.ts';
import { fakeCounts, KEY } from '../../../packages/server/test/sites/door/support.ts';
import {
  example,
  madeAssets,
  putVersion,
} from '../../../packages/server/test/sites/serve-support.ts';
import {
  nameSite,
  removeSiteNames,
  setFeatures,
  siteStatement,
  tenantSql,
} from '../../../packages/server/test/sites/support.ts';
import { browserUse } from '../../e2e/browser.mjs';

const use = browserUse();
const path = 'launchOptions' in use ? use.launchOptions?.executablePath : chromium.executablePath();
const noBrowser = path === undefined || !existsSync(path);

/** The rules axe-core has but does not run by itself, as KWS2 reads the other pages of a site. */
const MORE = [
  ...['css-orientation-lock', 'focus-order-semantics', 'hidden-content', 'p-as-heading'],
  ...['identical-links-same-purpose', 'meta-refresh-no-exceptions', 'target-size'],
];
const RULES = Object.fromEntries(MORE.map((id) => [id, { enabled: true }]));
const SIZES = [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
];

let browser: Browser;
let server: Server;
let tenant: TestTenant | undefined;
let origin = '';
/** What the door's counters do: count, say that it is enough, or not answer. */
const counters: { answer: 'count' | 'enough' | 'nothing' } = { answer: 'count' };
/** The address of the visitor: each page of the browser is somebody else, for the door remembers. */
const sender = { last: 50 };
/** The clock of the door stands still when a ticket is to be too young. */
const clock = { ahead: 0, goes: true };
const now = (): number => {
  if (clock.goes) clock.ahead += 3_000;
  return Date.now() + clock.ahead;
};

beforeAll(async () => {
  if (noBrowser) return;
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  const memory = fakeCounts(Date.now);
  const app = createSiteApp({
    routes: [
      ...siteRoutes({ assets: () => madeAssets('0') }),
      ...reportRoutes({
        now,
        count: async (key, rule) => {
          if (counters.answer === 'nothing') throw new DoorUnavailable('a test');
          const counted = await memory.count(key, rule);
          return counters.answer === 'enough'
            ? { ...counted, allowed: false, retryAfter: 3_600 }
            : counted;
        },
      }),
    ],
    assets: madeAssets('0'),
  });
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', async () => {
      const { method = 'GET', url, headers } = request;
      const answer = await app.fetch(
        new Request(`http://${headers.host}${url}`, {
          method,
          headers: {
            ...(headers as Record<string, string>),
            'x-forwarded-for': `203.0.113.${sender.last}`,
          },
          ...(method === 'POST' && { body: Buffer.concat(chunks) }),
        }),
      );
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(Buffer.from(await answer.arrayBuffer()));
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const { port } = server.address() as AddressInfo;
  vi.stubEnv('SITES_DOMAIN', `sites.localhost:${port}`);
  tenant = await createTestTenant();
  const { tenantId } = tenant;
  await setFeatures(tenantId, { 'sites.core': true });
  const siteId = newId();
  await tenantSql(tenant, 'client', [siteStatement(tenantId, siteId)]);
  await putVersion(tenant, siteId, example('restaurant'));
  // The browser finds a name below `localhost` at this machine by itself.
  const host = await nameSite(tenantId, siteId, `r${siteId.slice(-12)}.sites.localhost`);
  origin = `http://${host}:${port}`;
  browser = await chromium.launch({ executablePath: path as string });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  if (tenant) {
    const { tenantId } = tenant;
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.site_reports where tenant_id = $1::uuid', [tenantId]),
    );
    await removeSiteNames();
    await purgeTenant(tenantId);
  }
  vi.unstubAllEnvs();
  await closeConnections();
}, 60_000);

async function newPage(javaScriptEnabled = true): Promise<{ page: Page; context: BrowserContext }> {
  sender.last += 1;
  const context = await browser.newContext({ reducedMotion: 'reduce', javaScriptEnabled });
  return { page: await context.newPage(), context };
}

/** What the browser refused, a style or a font that did not come among it. */
function watch(page: Page): string[] {
  const wrong: string[] = [];
  page.on('console', (line) => {
    // The status of the page itself and the icon nobody names.
    if (line.type() === 'error' && !/favicon|status of (4|5)/.test(line.text())) {
      wrong.push(line.text());
    }
  });
  page.on('requestfailed', (request) => wrong.push(request.url()));
  return wrong;
}

/** `status` and `forms` say that the page is the one that is meant. */
async function scan(
  page: Page,
  state: string,
  language: string,
  [status, forms]: [number, number],
): Promise<void> {
  const shown = await page.evaluate(() => {
    const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return [load?.responseStatus, document.forms.length];
  });
  expect(shown, state).toEqual([status, forms]);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    const name = `${state}, ${language}, ${size.width} px`;
    const seen = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      room: document.documentElement.clientWidth,
      dir: getComputedStyle(document.body).direction,
      // The style of the page is the site's: it is there only when the policy lets it in.
      color: getComputedStyle(document.body).getPropertyValue('--main').trim(),
      headings: document.querySelectorAll('h1').length,
    }));
    expect(seen.width, `${name}: scrolls sideways`).toBeLessThanOrEqual(seen.room);
    expect([seen.dir, seen.headings], name).toEqual([language === 'ar' ? 'rtl' : 'ltr', 1]);
    expect(seen.color, name).toMatch(/^#/);
    const { violations } = await new AxeBuilder({ page }).options({ rules: RULES }).analyze();
    const found = violations.map(({ id, nodes }) => `${id}: ${nodes.map((n) => n.html).join()}`);
    expect(found, name).toEqual([]);
  }
}

const LONG = `${'Ord '.repeat(120)}${'x'.repeat(300)}\n\nالسلام عليكم`;

describe.skipIf(noBrowser)('the page of a report', () => {
  it.each(['en', 'ar'])(
    'has no fault in any state: %s',
    async (language) => {
      const { page, context } = await newPage();
      const wrong = watch(page);
      const submit = (n = 0) =>
        Promise.all([
          page.waitForEvent('load'),
          page.locator('button[type=submit]').nth(n).click(),
        ]);
      const open = () => page.goto(`${origin}/_s/report?lang=${language}`);
      const fill = async () => {
        await page.locator('input[type=radio]').nth(1).check();
        await page.locator('textarea').fill(LONG);
        await page.locator('input[type=email]').fill('alva@visitor.example.test');
      };
      const focused = () => page.evaluate(() => document.activeElement?.id);

      await open();
      await scan(page, 'the form', language, [200, 1]);
      await submit();
      expect(await focused()).toBe('reason-0');
      await scan(page, 'nothing filled in', language, [422, 1]);
      await page.locator('input[type=radio]').nth(1).check();
      await submit();
      expect(await focused()).toBe('text');
      await page.locator('textarea').fill('😀'.repeat(2_001));
      await page.locator('input[type=email]').fill('alva');
      await submit();
      await scan(page, 'too long, and no e-mail address', language, [422, 1]);

      await fill();
      await submit();
      await scan(page, 'the question', language, [200, 2]);
      await submit(1);
      expect(await page.locator('textarea').inputValue()).toBe(LONG);
      clock.goes = false;
      await submit();
      await submit();
      await scan(page, 'pressed too quickly', language, [200, 2]);
      clock.goes = true;

      counters.answer = 'enough';
      await submit();
      await scan(page, 'too many', language, [429, 2]);
      counters.answer = 'nothing';
      sender.last += 1;
      await submit();
      await scan(page, 'the counters are away', language, [503, 2]);
      counters.answer = 'count';
      const ticket = await page.locator('input[name=_ticket]').inputValue();
      await submit();
      await scan(page, 'thanks', language, [200, 0]);

      /** The form once more with something a page of ours never has. */
      const sendWith = async (name: string, value: string) => {
        await open();
        await fill();
        await page.evaluate(
          ([field, text]) => {
            const form = document.forms[0] as HTMLFormElement;
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = field as string;
            input.value = text as string;
            form.append(input);
          },
          [name, value],
        );
        await submit();
      };
      await sendWith('_ticket', ticket);
      await scan(page, 'sent already', language, [200, 2]);
      await sendWith('_more', 'x');
      await scan(page, 'refused', language, [403, 1]);
      await sendWith('more', 'x'.repeat(100_000));
      await scan(page, 'far too long', language, [413, 1]);
      vi.stubEnv('SITES_SIGNING_KEY', '');
      await open();
      await fill();
      await submit();
      await scan(page, 'the door is closed', language, [503, 1]);
      vi.stubEnv('SITES_SIGNING_KEY', KEY);
      expect(wrong).toEqual([]);
      await context.close();
    },
    120_000,
  );

  it('can be gone through by keyboard alone, without script, on a phone', async () => {
    const { page, context } = await newPage(false);
    await page.setViewportSize(SIZES[0] as (typeof SIZES)[0]);
    await page.goto(`${origin}/en`);
    /** Presses Tab until `css` has the focus, which has to be seen there. */
    const tabTo = async (css: string) => {
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Tab');
        const at = page.locator(`${css}:focus`);
        if ((await at.count()) > 0) {
          const outline = await at.evaluate((e) => getComputedStyle(e).outlineStyle);
          expect(outline, css).not.toBe('none');
          await expect
            .poll(() => at.evaluate((e) => e.getBoundingClientRect().top >= 0))
            .toBe(true);
          return;
        }
      }
      throw new Error(`Tab never reaches ${css}`);
    };
    const press = (key: string) =>
      Promise.all([page.waitForEvent('load'), page.keyboard.press(key)]);

    await tabTo('footer a[href^="/_s/report"]');
    await press('Enter');
    await tabTo('button[type=submit]');
    await press('Enter');
    // Without script the focus is on the first wrong field, and from there on everything follows.
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await tabTo('textarea');
    await page.keyboard.type('They asked for my code.');
    await tabTo('input[type=email]');
    await page.keyboard.type('alva@visitor.example.test');
    await tabTo('button[type=submit]');
    await press('Enter');
    expect(await page.locator('h1').textContent()).toBe('Is this right?');
    await tabTo('button[type=submit]');
    await press('Enter');
    expect(await page.locator('h1').textContent()).toBe('Thank you, we have received your report');
    await tabTo('main a');
    await press('Enter');
    expect(page.url()).toBe(`${origin}/en`);
    await context.close();

    const [stored] = await withConn('migrator', 'platform', (c) =>
      c.query<Record<string, unknown>>(
        `select reason, text, email, page from platform.site_reports
          where tenant_id = $1::uuid and text = 'They asked for my code.'`,
        [tenant?.tenantId],
      ),
    );
    expect(stored).toEqual({
      reason: 'asks_for_secrets',
      text: 'They asked for my code.',
      email: 'alva@visitor.example.test',
      page: 'home',
    });
  }, 60_000);
});
