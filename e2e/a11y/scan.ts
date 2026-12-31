// The accessibility scan (R27): axe-core on the open page, in the default language and in the
// right-to-left test language. A finding with impact `serious` or `critical` fails the test with
// the screen, the rule, the selector and the failing markup. Nothing is left out of a scan:
// every rule runs on the whole page. A finding is recorded with `expect.soft`, so the test goes
// on to its next screen and fails at its end with the findings of every screen it scanned.
// Before axe, each scan reads where the open windows and the switches' knobs stand (`placesOf`):
// `start` turns with the direction and `translate-x` does not, so a shared part that mixes them is
// off its place in the right-to-left language only, which no rule of axe sees.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { type Watched, watch } from './watch';

const FAILING = new Set(['serious', 'critical']);

/** One finding as a line of text: impact, rule, help, then each selector and its markup. */
function describe(violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations']): string[] {
  return violations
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
}

/**
 * Every rule of axe on the page as it is. Axe brings its results together in a second, empty page,
 * for the sake of frames from other sites; a page without frames needs none and is read in one go,
 * with the axe that an earlier scan of the same document left there.
 */
export async function readingOf(page: Page): Promise<Awaited<ReturnType<AxeBuilder['analyze']>>> {
  if (page.frames().length > 1) return new AxeBuilder({ page }).analyze();
  const there = await page.evaluate(
    () => typeof (window as { axe?: { run?: unknown } }).axe?.run === 'function',
  );
  const builder = new AxeBuilder(there ? { page, axeSource: ';' } : { page });
  return builder.setLegacyMode().analyze();
}

/** The serious and critical findings on the page as it is, one text per rule. */
export async function findings(page: Page): Promise<string[]> {
  return describe((await readingOf(page)).violations);
}

/**
 * The least time a page is given: a request that shows no sign has mostly come back by then. A page
 * whose requests and timers are known (`watch`) is given less when none is on its way or due.
 */
const AT_LEAST_MS = 500;
/** How long nothing may move, change or load, and how long changes alone hold a scan back. */
const QUIET_MS = 100;
const CHANGES_AT_MOST_MS = 1_500;
/** A page that still loads or moves then is no page to scan: the test fails. */
const REST_WITHIN_MS = 15_000;
/** What a part of a page shows while its data is on the way: a mark, */
const LOADING = '[aria-busy="true"], [data-slot="skeleton"], [data-slot$="-loading"]';
/** or a text alone, as the catalogs have it in English and in the test language. */
const LOADING_TEXT =
  /^⟦?(Loading|Searching|Checking the sign-in|Reading the usual values|Ļöáðíñĝ|Šéáŕçĥíñĝ|Çĥéçķíñĝ ţĥé šíĝñ-íñ|Ŕéáðíñĝ ţĥé üšüáļ ṽáļüéš)(?=[\s.…]).*(…|\.\.\.)⟧?$/u
    .source;

/**
 * Waits until the page has come to rest, asked frame by frame: at least `AT_LEAST_MS` have passed,
 * or nothing is coming before they have: no request is on its way, no timer is due, and for
 * `QUIET_MS` none ran, began or ended (watch.ts). And for `QUIET_MS` no animation or transition ran
 * (a drawer sliding in or a fade changes colours while it does; one that repeats for ever, as a
 * waiting sign does, has no end and is not waited for), no sign of loading was there, and nothing
 * was added, removed or changed. A page that never stops changing, as one with a clock, is scanned after `CHANGES_AT_MOST_MS`. A page that goes on
 * loading or moving is never scanned: after `REST_WITHIN_MS` this throws and names what it saw.
 *
 * A request on its way shows no sign of its own, so a test first waits for what it scans.
 */
export async function atRest(
  page: Page,
  { withinMs = REST_WITHIN_MS, leastMs = AT_LEAST_MS } = {},
): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { onTheWay, steps, answered } = await watch(page);
  const began = performance.now();
  const passed = () => performance.now() - began;
  let held: string | null;
  let before: number;
  do {
    // A request on its way has the least time to come back, and is known when it does.
    if (onTheWay.size > 0) await answered(leastMs - passed());
    const least = Math.max(0, leastMs - passed());
    before = steps();
    // A frame notes for itself, which the page's own notes do not hold.
    held = await restsFor(page, least, page.frames().length === 1, withinMs - passed());
  } while (held === null && (onTheWay.size > 0 || steps() !== before) && passed() < leastMs);
  if (held !== null) throw new Error(`the page did not come to rest in ${withinMs} ms: ${held}`);
}

/**
 * One wait of `atRest`: null once the page rests, else what it saw at the end of `withinMs`.
 * `notes`: the page's own notes tell all of its timers, so it may end before `leastMs`.
 */
async function restsFor(
  page: Page,
  leastMs: number,
  notes: boolean,
  withinMs: number,
): Promise<string | null> {
  return page.evaluate(
    ([least, notes, quietMs, changesMs, mostMs, marks, text]) =>
      new Promise<string | null>((resolve) => {
        const started = performance.now();
        let changed = started;
        let busy = started;
        const watch = new MutationObserver(() => {
          changed = performance.now();
        });
        watch.observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        const loadingText = new RegExp(text, 'u');
        const sign = (): string | null => {
          const moving = document
            .getAnimations()
            .find(
              (a) =>
                a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
            );
          if (moving !== undefined) return 'an animation';
          const mark = document.querySelector(marks);
          if (mark !== null) return mark.outerHTML.slice(0, 160);
          const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
            const said = node.nodeValue?.trim() ?? '';
            if (loadingText.test(said) && node.parentElement?.checkVisibility()) return said;
          }
          return null;
        };
        const look = () => {
          const now = performance.now();
          const seen = sign();
          if (seen !== null) busy = now;
          const quiet = now - changed >= quietMs || now - started >= changesMs;
          const { __due: due, __stirred: stirred = 0, __whole: whole } = window as Watched;
          const nothingComes = () =>
            notes &&
            whole === true &&
            now - stirred >= quietMs &&
            due !== undefined &&
            [...due.values()].every((at) => at > started + least);
          const given = now - started >= least || (now - started >= quietMs && nothingComes());
          const rests = given && now - busy >= quietMs && quiet;
          if (!rests && now - started < mostMs) return void requestAnimationFrame(look);
          watch.disconnect();
          resolve(rests ? null : (seen ?? 'something that comes and goes'));
        };
        requestAnimationFrame(look);
      }),
    [leastMs, notes, QUIET_MS, CHANGES_AT_MOST_MS, withinMs, LOADING, LOADING_TEXT] as const,
  );
}

/** What stands on the page as it is: how many windows and switches were read, and which are off. */
export interface Places {
  windows: number;
  switches: number;
  /** One line per window or knob that is not in its place, with its numbers in CSS pixels. */
  misses: string[];
}

/**
 * Reads every open window (a fixed dialog that is not a drawer) and every visible switch. A
 * window's middle lies within 2 px of the middle of the page's width and the window lies inside
 * that width; a knob lies inside its switch.
 */
export async function placesOf(page: Page): Promise<Places> {
  return page.evaluate(() => {
    /** Layout rounds to fractions of a pixel; no more than that is let through. */
    const ROUNDING = 0.5;
    const px = (n: number) => Math.round(n * 10) / 10;
    const misses: string[] = [];
    const seen = (el: Element) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const nameOf = (el: Element) => {
      const label = el.getAttribute('aria-labelledby');
      const text = label ? document.getElementById(label)?.textContent : undefined;
      return el.getAttribute('aria-label') ?? text ?? el.id;
    };
    const width = document.documentElement.clientWidth;
    // The phone's side menu is a drawer too: the sheet with the slot of the side menu.
    const windows = [...document.querySelectorAll('[role="dialog"]')].filter(
      (el) =>
        !el.matches('[data-slot="sheet-content"], [data-slot="sidebar"]') &&
        getComputedStyle(el).position === 'fixed' &&
        seen(el),
    );
    for (const el of windows) {
      const { left, right } = el.getBoundingClientRect();
      const off = (left + right) / 2 - width / 2;
      if (Math.abs(off) <= 2 && left >= -ROUNDING && right <= width + ROUNDING) continue;
      misses.push(
        `window "${nameOf(el)}": ${px(left)} to ${px(right)} on a page ${width} wide, its middle ${px(off)} off`,
      );
    }
    const switches = [...document.querySelectorAll('[role="switch"]')].filter(seen);
    for (const el of switches) {
      const knob = el.querySelector('[data-slot="switch-thumb"]')?.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      if (knob && knob.left >= box.left - ROUNDING && knob.right <= box.right + ROUNDING) continue;
      misses.push(
        `switch "${nameOf(el)}": ${px(box.left)} to ${px(box.right)}, its knob ${
          knob ? `${px(knob.left)} to ${px(knob.right)}` : 'missing'
        }`,
      );
    }
    return { windows: windows.length, switches: switches.length, misses };
  });
}

/** Scans the page once it is at rest; a finding fails the test at its end, after its other screens. */
export async function scan(
  page: Page,
  label: string,
  rest: { leastMs?: number } = {},
): Promise<void> {
  await atRest(page, rest);
  const { windows, switches, misses } = await placesOf(page);
  if (windows + switches > 0) {
    // In the report of the run: how many were read, so that a scan that read none is seen.
    const description = `${label}: ${windows} windows, ${switches} switches`;
    test.info().annotations.push({ type: 'places', description });
  }
  expect.soft(misses, `${label}: off their place\n${misses.join('\n')}`).toEqual([]);
  const found = await findings(page);
  expect.soft(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
}

/** Scans the page in the default language, then in the test language `ar-XB`, then back. */
export async function scanBoth(page: Page, label: string): Promise<void> {
  await scan(page, `${label} (en)`);
  const choose = (lang: string) =>
    page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await choose('ar-XB');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await scan(page, `${label} (ar-XB)`);
  await choose('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
}
