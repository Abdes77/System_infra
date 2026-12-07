// The accessibility scan (R27): axe-core on the open page, in the default language and in the
// right-to-left test language. A finding with impact `serious` or `critical` fails the test with
// the rule, the selector and the failing markup. No rule is switched off; an element is left out
// only through the `exclude` argument, with the reason written where it is used.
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

/**
 * Scans the page as it is. `exclude` lists selectors left out of the scan, each with the reason
 * (a third-party widget, for example); it is empty unless a test says otherwise.
 */
export async function scan(
  page: Page,
  label: string,
  exclude: { selector: string; reason: string }[] = [],
): Promise<void> {
  // Animations (a drawer sliding in, a fade) change colours while they run.
  await page.waitForTimeout(500);
  let builder = new AxeBuilder({ page });
  for (const { selector } of exclude) builder = builder.exclude(selector);
  const { violations } = await builder.analyze();
  const found = describe(violations);
  expect(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
}

/** Scans the page in the default language, then in the test language `ar-XB`, then back. */
export async function scanBoth(
  page: Page,
  label: string,
  exclude: { selector: string; reason: string }[] = [],
): Promise<void> {
  await scan(page, `${label} (en)`, exclude);
  const choose = (lang: string) =>
    page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await choose('ar-XB');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await scan(page, `${label} (ar-XB)`, exclude);
  await choose('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
}
