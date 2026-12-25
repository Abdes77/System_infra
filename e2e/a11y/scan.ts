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

/** How long the document stays unchanged before the page counts as at rest, and the most it is given. */
const QUIET_MS = 100;
const QUIET_AT_MOST_MS = 500;
/** What a part of a page shows while its data is on the way. */
const LOADING = '[aria-busy="true"], [data-slot="skeleton"], [data-slot$="-loading"]';

/**
 * Waits until the page has come to rest, asked frame by frame: no animation or transition runs
 * (a drawer sliding in or a fade changes colours while it does; one that repeats for ever, as a
 * waiting sign does, has no end and is not waited for), and for `QUIET_MS` nothing was added, removed
 * or changed and no sign of loading was there. A page that never stops changing, as one with a clock,
 * or that goes on loading, is scanned after `QUIET_AT_MOST_MS`, but never within an animation.
 */
export async function atRest(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(
    ([quietMs, mostMs, loading]) =>
      new Promise<void>((resolve) => {
        const started = performance.now();
        let changed = started;
        const watch = new MutationObserver(() => {
          changed = performance.now();
        });
        watch.observe(document, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        const moves = () =>
          document
            .getAnimations()
            .some(
              (a) =>
                a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
            );
        const look = () => {
          const now = performance.now();
          if (moves() || document.querySelector(loading) !== null) changed = now;
          const quiet = now - changed >= quietMs || (now - started >= mostMs && !moves());
          if (!quiet) return void requestAnimationFrame(look);
          watch.disconnect();
          resolve();
        };
        requestAnimationFrame(look);
      }),
    [QUIET_MS, QUIET_AT_MOST_MS, LOADING] as const,
  );
}

/** Scans the page once it is at rest; a finding fails the test at its end, after its other screens. */
export async function scan(page: Page, label: string): Promise<void> {
  await atRest(page);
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
