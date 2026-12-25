// The accessibility scan (R27): axe-core on the open page, in the default language and in the
// right-to-left test language. A finding with impact `serious` or `critical` fails the test with
// the screen, the rule, the selector and the failing markup. Nothing is left out of a scan:
// every rule runs on the whole page. A finding is recorded with `expect.soft`, so the test goes
// on to its next screen and fails at its end with the findings of every screen it scanned.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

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

/** The serious and critical findings on the page as it is, one text per rule. */
export async function findings(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return describe(violations);
}

/** The least time a page is given: a request that shows no sign has mostly come back by then. */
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
 * and for `QUIET_MS` no animation or transition ran (a drawer sliding in or a fade changes colours
 * while it does; one that repeats for ever, as a waiting sign does, has no end and is not waited
 * for), no sign of loading was there, and nothing was added, removed or changed. A page that never
 * stops changing, as one with a clock, is scanned after `CHANGES_AT_MOST_MS`. A page that goes on
 * loading or moving is never scanned: after `REST_WITHIN_MS` this throws and names what it saw.
 *
 * A request on its way shows no sign of its own, so a test first waits for what it scans.
 */
export async function atRest(
  page: Page,
  { withinMs = REST_WITHIN_MS, leastMs = AT_LEAST_MS } = {},
): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const held = await page.evaluate(
    ([least, quietMs, changesMs, mostMs, marks, text]) =>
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
          const rests = now - started >= least && now - busy >= quietMs && quiet;
          if (!rests && now - started < mostMs) return void requestAnimationFrame(look);
          watch.disconnect();
          resolve(rests ? null : (seen ?? 'something that comes and goes'));
        };
        requestAnimationFrame(look);
      }),
    [leastMs, QUIET_MS, CHANGES_AT_MOST_MS, withinMs, LOADING, LOADING_TEXT] as const,
  );
  if (held !== null) throw new Error(`the page did not come to rest in ${withinMs} ms: ${held}`);
}

/** Scans the page once it is at rest; a finding fails the test at its end, after its other screens. */
export async function scan(
  page: Page,
  label: string,
  rest: { leastMs?: number } = {},
): Promise<void> {
  await atRest(page, rest);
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
