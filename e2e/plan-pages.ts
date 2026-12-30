// The scans of the plan and billing pages (autobuild/archive/TUI08, section 8) and, through
// `care-pages.ts`, of the pages that look after customers and the staff workspace (track TUI19):
// accessibility readings at desktop and phone width, in English and in the right-to-left test language, without loading
// the page again. The language is chosen at desktop width, where the header always shows the
// switch. At phone width each reading also fails when the page scrolls sideways and for a control
// under 44 px high. Findings are soft, as in `a11y/scan.ts`: the test goes on and fails at its end
// with all of them. Every scan leaves the page at desktop width, in English.
// An open drawer or dialog hides the page behind it from the accessibility rules, so a page is
// scanned with its drawer closed (`scanEverywhere`) and the drawer apart from it (`scanOpen`).
// Which reading a scan does is the journey's own: `read` here, or the `Reading` that it hands in.
import { basename } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { scan } from './a11y/scan';

const DESKTOP = { width: 1600, height: 1000 };
const PHONE = { width: 390, height: 844 };
const TOUCH_HEIGHT = 44;

/** The impacts that fail a reading: the two of `a11y/scan.ts`. */
const FAILING = new Set(['serious', 'critical']);

/** The seconds of each quick reading of a page; the entry exists once `scan` has read the page. */
const quickTimes = new WeakMap<Page, number[]>();

/** The mean seconds of the quick readings since the last call; null when there was none. */
function meanQuickReading(page: Page): number | null {
  const times = quickTimes.get(page)?.splice(0) ?? [];
  return times.length === 0 ? null : times.reduce((sum, time) => sum + time, 0) / times.length;
}

/** One part of a journey as a step of the report; prints its seconds and its quick readings'. */
export async function part(page: Page, name: string, run: () => Promise<void>): Promise<void> {
  const start = Date.now();
  await test.step(name, run);
  const seconds = ((Date.now() - start) / 1000).toFixed(1);
  const mean = meanQuickReading(page);
  const readings = mean === null ? '' : `, a quick reading ${mean.toFixed(2)} s on average`;
  console.log(`${basename(test.info().file, '.spec.ts')}: ${name}: ${seconds} s${readings}`);
}

/**
 * Expects the element to be visible within `timeout`. The wait before it sees a change in the next
 * frame; `expect` alone looks again only after 0.1, 0.25, 0.5 and then every 1 s.
 */
export async function expectSeen(element: Locator, timeout = 5_000): Promise<void> {
  await element.waitFor({ state: 'visible', timeout });
  await expect(element).toBeVisible();
}

/** Expects the element to be gone or hidden within 5 s, with the wait of `expectSeen`. */
export async function expectGone(element: Locator): Promise<void> {
  await element.waitFor({ state: 'hidden', timeout: 5_000 });
  await expect(element).toBeHidden();
}

/** Opens a page by its entry in the side menu; the shell stays, nothing is loaded again. */
export async function openByMenu(page: Page, name: string): Promise<void> {
  await page
    .locator('[data-slot="sidebar"]')
    .first()
    .getByRole('link', { name, exact: true })
    .click();
  await expectSeen(page.getByRole('heading', { name, exact: true, level: 1 }));
}

/**
 * Waits until the page stands still: two frames, in which a change is drawn and its animations
 * begin, then the end of every running animation that has one, and again while that starts others.
 * The 500 ms of `scan` stand for the same (a drawer that slides in, a fade that changes colours).
 */
async function standStill(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (;;) {
      await frame();
      await frame();
      const running = document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === 'running' &&
            Number.isFinite(Number(a.effect?.getComputedTiming().endTime)),
        );
      if (running.length === 0) return;
      await Promise.allSettled(running.map((a) => a.finished));
    }
  });
}

type Finding = Pick<
  Awaited<ReturnType<AxeBuilder['analyze']>>['violations'][number],
  'id' | 'impact' | 'help'
> & { nodes: { target: unknown[]; html: string; failureSummary?: string | undefined }[] };

/**
 * What axe finds on the page. `AxeBuilder` puts the whole of axe into the page anew at each reading
 * (twice) and brings every rule that passed back with all its elements: several times the time of
 * the rules themselves. So only the first reading of a loaded page goes through it; axe then stands
 * in that page, and the next ones run it there and bring back what failed. The rules and the page
 * they look at are the same: both call `axe.run` on the whole document without naming a rule, and
 * `resultTypes` only shortens the lists that nobody reads here.
 */
async function violationsOf(page: Page): Promise<Finding[]> {
  const found = await page.evaluate(async () => {
    type Axe = { run(root: Document, options: object): Promise<{ violations: Finding[] }> };
    const { axe } = window as unknown as { axe?: Axe };
    if (typeof axe?.run !== 'function') return null;
    const { violations } = await axe.run(document, { resultTypes: ['violations'] });
    return violations.map(({ id, impact, help, nodes }) => ({
      id,
      impact,
      help,
      nodes: nodes.map(({ target, html, failureSummary }) => ({ target, html, failureSummary })),
    }));
  });
  return found ?? (await new AxeBuilder({ page }).setLegacyMode(true).analyze()).violations;
}

/**
 * The quick reading: the same proof as `scan`, without its fixed wait and without the empty page.
 * Why it is equal: neither names a rule, a tag or a part of the page, so axe runs every rule it has
 * switched on over the whole document in both. They differ in one thing. `analyze()` runs the rules
 * in each frame (`axe.runPartial`), opens an empty page and joins the frames' results there
 * (`axe.finishRun`); `axe.run` does both in the page itself. With one frame there is nothing to
 * join, and `axe.run` loses only frames of another origin; so a page with a second frame is refused
 * here. The impacts, the soft failure and the text of a finding are those of
 * `a11y/scan.ts`, which keeps its own text function to itself and stays as it is.
 */
async function quickScan(page: Page, label: string, times: number[]): Promise<void> {
  const start = Date.now();
  await standStill(page);
  if (page.frames().length > 1) {
    throw new Error(`${label}: the page has a frame in it; read it with scan of a11y/scan.ts`);
  }
  const violations = await violationsOf(page);
  times.push((Date.now() - start) / 1000);
  const found = violations
    .filter((v) => FAILING.has(v.impact ?? ''))
    .map((v) => {
      const nodes = v.nodes
        .map(
          (n) =>
            `    ${n.target.join(' ')}\n      ${n.html.slice(0, 160)}\n      ${n.failureSummary?.replaceAll('\n', ' | ')}`,
        )
        .join('\n');
      return `[${v.impact}] ${v.id}: ${v.help}\n${nodes}`;
    });
  expect.soft(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
}

/** One accessibility reading of the page as it stands, soft like `scan`. */
export type Reading = (page: Page, label: string) => Promise<void>;

/** The reading of a scan without its own: the first of a journey is `scan` unchanged, the others are quick. */
async function read(page: Page, label: string): Promise<void> {
  const times = quickTimes.get(page);
  if (times) return quickScan(page, label, times);
  quickTimes.set(page, []);
  await scan(page, label);
}

/** Chooses the language in the header; also behind an open drawer, which only covers the switch. */
async function choose(page: Page, lang: 'en' | 'ar-XB'): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  // Looked at in every frame of the page: `expect` waits up to half a second between two looks.
  await page.waitForFunction(
    (dir) => document.documentElement.dir === dir,
    lang === 'en' ? 'ltr' : 'rtl',
  );
}

/**
 * What a finger cannot use at this width: sideways scrolling, a dialog that stands outside the
 * window, and controls that are too low. A page without a `main` is a finding of its own: its
 * controls would pass unmeasured.
 */
async function phoneFindings(page: Page): Promise<string[]> {
  return page.evaluate((least) => {
    const found: string[] = [];
    const { scrollWidth } = document.documentElement;
    if (scrollWidth > window.innerWidth) {
      found.push(`the page is ${scrollWidth} px wide in a window of ${window.innerWidth} px`);
    }
    const controls =
      'button, a[href], input, select, textarea, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="combobox"]';
    const seen = new Set<Element>();
    if (!document.querySelector('main')) {
      found.push('the page has no main: nothing in it is measured');
    }
    for (const root of document.querySelectorAll('main, [role="dialog"]')) {
      // A dialog stands apart from the page: outside the window it does not make the page wider.
      const { left: from, right: to } = root.getBoundingClientRect();
      const outside = from < -1 || to > window.innerWidth + 1;
      if (outside && root.matches('[role="dialog"]')) {
        found.push(`a dialog is outside the window: ${Math.round(from)} to ${Math.round(to)} px`);
      }
      for (const el of root.querySelectorAll(controls)) {
        // The hidden twin that a drawn checkbox keeps for its form is no control for a person.
        if (seen.has(el) || el.getAttribute('aria-hidden') === 'true') continue;
        seen.add(el);
        // The header of the shared frame stands inside its outer `main`; it is no part of a page.
        if (el.closest('main[data-slot="sidebar-inset"] > header')) continue;
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        if (style.visibility === 'hidden' || box.width === 0 || box.height === 0) continue;
        if (el.matches('a[href]') && style.display === 'inline') {
          // A link inside a sentence: its line holds other text too.
          const line = (el.parentElement?.textContent ?? '').trim();
          if (line !== (el.textContent ?? '').trim()) continue;
        }
        const label = el.closest('label')?.getBoundingClientRect().height ?? 0;
        const height = Math.round(Math.max(box.height, label));
        if (height < least) found.push(`${height} px high: ${el.outerHTML.slice(0, 160)}`);
      }
    }
    return found;
  }, TOUCH_HEIGHT);
}

/** Fails, softly, for what a finger cannot use on the page as it stands. */
async function expectSizes(page: Page, label: string): Promise<void> {
  const found = await phoneFindings(page);
  expect.soft(found, `${label}: findings at phone width\n${found.join('\n')}`).toEqual([]);
}

/** One reading at phone width, in the language that is chosen; back to desktop width after it. */
async function readPhone(page: Page, label: string, reading: Reading = read): Promise<void> {
  await page.setViewportSize(PHONE);
  await reading(page, label);
  await expectSizes(page, label);
  await page.setViewportSize(DESKTOP);
}

/** Only the sizes at phone width, in English, without the accessibility rules (about 0.1 s). */
export async function sizePhone(page: Page, label: string): Promise<void> {
  await page.setViewportSize(PHONE);
  await standStill(page);
  await expectSizes(page, `${label} (phone, en)`);
  await page.setViewportSize(DESKTOP);
}

/** Four readings of the page as it stands: desktop and phone width, English and `ar-XB`. */
export async function scanEverywhere(
  page: Page,
  label: string,
  reading: Reading = read,
): Promise<void> {
  await reading(page, `${label} (desktop, en)`);
  await readPhone(page, `${label} (phone, en)`, reading);
  await choose(page, 'ar-XB');
  await reading(page, `${label} (desktop, ar-XB)`);
  await readPhone(page, `${label} (phone, ar-XB)`, reading);
  await choose(page, 'en');
}

/**
 * Two readings of a page without a drawer or dialog: desktop English, phone `ar-XB`. The two of
 * `scanOpen`, for a page whose other two combinations nothing asks for.
 */
export async function scanTwice(page: Page, label: string, reading: Reading = read): Promise<void> {
  await reading(page, `${label} (desktop, en)`);
  await choose(page, 'ar-XB');
  await readPhone(page, `${label} (phone, ar-XB)`, reading);
  await choose(page, 'en');
}

/** The two readings at phone width, for a page whose desktop width another test scans. */
export async function scanPhone(page: Page, label: string): Promise<void> {
  await readPhone(page, `${label} (phone, en)`);
  await choose(page, 'ar-XB');
  await readPhone(page, `${label} (phone, ar-XB)`);
  await choose(page, 'en');
}

/** Fails, softly, when the open dialog leaves the window (1 px for rounding). */
async function expectInWindow(page: Page, label: string): Promise<void> {
  await standStill(page);
  const box = await page.getByRole('dialog').boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error(`${label}: the dialog has no box`);
  const where = `${label}: x ${box.x}, y ${box.y}, ${box.width} x ${box.height} px in ${size.width} x ${size.height}`;
  expect.soft(box.x, where).toBeGreaterThanOrEqual(-1);
  expect.soft(box.y, where).toBeGreaterThanOrEqual(-1);
  expect.soft(box.x + box.width, where).toBeLessThanOrEqual(size.width + 1);
  expect.soft(box.y + box.height, where).toBeLessThanOrEqual(size.height + 1);
}

/**
 * Reads the box of the open dialog in the right-to-left test language, at desktop and at phone
 * width: a dialog outside the window makes the page no wider, so nothing else would notice. The
 * dialog stays open; the page ends at desktop width, in English.
 */
export async function expectInWindowRtl(page: Page, label: string): Promise<void> {
  await expect(page.getByRole('dialog')).toBeVisible();
  await choose(page, 'ar-XB');
  await expectInWindow(page, `${label} (desktop, ar-XB)`);
  await page.setViewportSize(PHONE);
  await expectInWindow(page, `${label} (phone, ar-XB)`);
  await page.setViewportSize(DESKTOP);
  await choose(page, 'en');
}

/**
 * Two readings of an open drawer or dialog, which stays open: desktop English, phone `ar-XB`. Its
 * box is read right to left at both widths (at phone width with the sizes).
 */
export async function scanOpen(page: Page, label: string, reading: Reading = read): Promise<void> {
  const open = page.getByRole('dialog');
  await expect(open).toBeVisible();
  await reading(page, `${label} (desktop, en)`);
  await choose(page, 'ar-XB');
  await expectInWindow(page, `${label} (desktop, ar-XB)`);
  await readPhone(page, `${label} (phone, ar-XB)`, reading);
  await choose(page, 'en');
  await expect(open).toBeVisible();
}
