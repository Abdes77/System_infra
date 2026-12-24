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

/** Scans the page as it is; a finding fails the test at its end, after its other screens. */
export async function scan(page: Page, label: string): Promise<void> {
  // Animations (a drawer sliding in, a fade) change colours while they run.
  await page.waitForTimeout(500);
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
