// "Report this site" in every state of `/_s/report`, as `sites.spec.ts` reads them beside its own
// journey (step TWS12S11): made by the site app itself over HTTP, at 360 px and at desktop width, in
// English and in Arabic. axe finds nothing, the page never scrolls sideways, and what is wrong has
// the focus; and the whole way by keyboard alone, with scripts off. What each state says and stores
// is in packages/server/test/sites/report.test.ts.
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';
import type { Stand } from './site-report-server';

/** Rules axe-core has but does not run by itself: those of KWS2 but the two for tables, for here is none. */
const MORE = [
  ...['css-orientation-lock', 'focus-order-semantics', 'hidden-content', 'p-as-heading'],
  ...['identical-links-same-purpose', 'meta-refresh-no-exceptions', 'target-size'],
];
const RULES = Object.fromEntries(MORE.map((id) => [id, { enabled: true }]));
const SIZES = [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
];

const ROOT = join(import.meta.dirname, '..');

/**
 * The process of `site-report-server.ts`, at once, so that it can be stopped while it still starts;
 * `port` is known when it listens.
 */
export function startReportServer(): { port: Promise<number>; server: ChildProcess } {
  const server = spawn(process.execPath, ['--import', 'tsx', 'e2e/site-report-server.ts'], {
    cwd: ROOT,
    env: { ...process.env, TSX_TSCONFIG_PATH: join(ROOT, 'tools/dev/tsconfig.json') },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const port = Promise.race([
    once(server, 'message').then(([at]) => at as number),
    once(server, 'exit').then(([code]) => {
      throw new Error(`e2e/site-report-server.ts ended with ${code}`);
    }),
  ]);
  return { port, server };
}

/** Ends it and waits until it is gone: a report it still takes would stay behind. */
export async function stopReportServer(server: ChildProcess): Promise<void> {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const gone = once(server, 'exit');
  server.kill();
  await gone;
}

let senders = 50;
/** Each page of the browser is somebody else, and one that the door let wait is another then. */
const nextSender = (): string => `203.0.113.${++senders}`;

/** A visitor of the site, and what the door does from now on when they ask. */
async function visitor(browser: Browser, javaScriptEnabled = true) {
  const context: BrowserContext = await browser.newContext({
    reducedMotion: 'reduce',
    javaScriptEnabled,
  });
  let stand: Stand = { sender: nextSender(), counters: 'count', clockGoes: true, key: true };
  const door = async (over: Partial<Stand> = {}): Promise<void> => {
    stand = { ...stand, ...over };
    await context.setExtraHTTPHeaders({ 'x-stand': JSON.stringify(stand) });
  };
  await door();
  return { context, page: await context.newPage(), door };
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

/** Every state of the page in one language, each at both widths. */
export async function everyState(browser: Browser, origin: string, language: string) {
  const { context, page, door } = await visitor(browser);
  const wrong = watch(page);
  const submit = (n = 0) =>
    Promise.all([page.waitForEvent('load'), page.locator('button[type=submit]').nth(n).click()]);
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
  await door({ clockGoes: false });
  await submit();
  await submit();
  await scan(page, 'pressed too quickly', language, [200, 2]);
  await door({ clockGoes: true });

  await door({ counters: 'enough' });
  await submit();
  await scan(page, 'too many', language, [429, 2]);
  await door({ counters: 'nothing', sender: nextSender() });
  await submit();
  await scan(page, 'the counters are away', language, [503, 2]);
  await door({ counters: 'count' });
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
  await door({ key: false });
  await open();
  await fill();
  await submit();
  await scan(page, 'the door is closed', language, [503, 1]);
  expect(wrong).toEqual([]);
  await context.close();
}

/** From the footer of the front page to the thanks and back, by keyboard alone, without script. */
export async function byKeyboard(browser: Browser, origin: string, text: string) {
  const { context, page } = await visitor(browser, false);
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
        await expect.poll(() => at.evaluate((e) => e.getBoundingClientRect().top >= 0)).toBe(true);
        return;
      }
    }
    throw new Error(`Tab never reaches ${css}`);
  };
  const press = (key: string) => Promise.all([page.waitForEvent('load'), page.keyboard.press(key)]);

  await tabTo('footer a[href^="/_s/report"]');
  await press('Enter');
  await tabTo('button[type=submit]');
  await press('Enter');
  // Without script the focus is on the first wrong field, and from there on everything follows.
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await tabTo('textarea');
  await page.keyboard.type(text);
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
}
