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

/** Scans the page as it is; a finding fails the test at its end, after its other screens. */
export async function scan(page: Page, label: string): Promise<void> {
  // Animations (a drawer sliding in, a fade) change colours while they run.
  await page.waitForTimeout(500);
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
