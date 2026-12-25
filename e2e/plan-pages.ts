// The scans of the plan and billing pages (autobuild/specs/TUI08, section 8): the accessibility
// scan of `a11y/scan.ts` at desktop and phone width, in English and in the right-to-left test
// language, without loading the page again. The language is chosen at desktop width, where the
// header always shows the switch. At phone width each reading also fails when the page scrolls
// sideways and for a control under 44 px high. Findings are soft, as in `scan`: the test goes on
// and fails at its end with all of them. Every scan leaves the page at desktop width, in English.
// Browser time is scarce: a page with a drawer is scanned once, by `scanEverywhere` with the drawer
// open, and not a second time without it. The width and the height of its controls are measured
// behind the drawer too; the accessibility rules read what a screen reader reaches, the drawer.
import { expect, type Page } from '@playwright/test';
import { scan } from './a11y/scan';

const DESKTOP = { width: 1600, height: 1000 };
const PHONE = { width: 390, height: 844 };
const TOUCH_HEIGHT = 44;

/** One accessibility reading of the page as it stands, soft like `scan`, which is the default. */
export type Reading = (page: Page, label: string) => Promise<void>;

/** Chooses the language in the header; also behind an open drawer, which only covers the switch. */
async function choose(page: Page, lang: 'en' | 'ar-XB'): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
}

/** What a finger cannot use at this width: sideways scrolling, and controls that are too low. */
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
    for (const root of document.querySelectorAll('main, [role="dialog"]')) {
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

/** One reading at phone width, in the language that is chosen; back to desktop width after it. */
async function readPhone(page: Page, label: string, read: Reading = scan): Promise<void> {
  await page.setViewportSize(PHONE);
  await read(page, label);
  const found = await phoneFindings(page);
  expect.soft(found, `${label}: findings at phone width\n${found.join('\n')}`).toEqual([]);
  await page.setViewportSize(DESKTOP);
}

/**
 * Four readings of the page as it stands, with its drawer open where it has one (it stays open):
 * desktop and phone width, English and `ar-XB`.
 */
export async function scanEverywhere(
  page: Page,
  label: string,
  read: Reading = scan,
): Promise<void> {
  await read(page, `${label} (desktop, en)`);
  await readPhone(page, `${label} (phone, en)`, read);
  await choose(page, 'ar-XB');
  await read(page, `${label} (desktop, ar-XB)`);
  await readPhone(page, `${label} (phone, ar-XB)`, read);
  await choose(page, 'en');
}

/** The two readings at phone width, for a page whose desktop width another test scans. */
export async function scanPhone(page: Page, label: string): Promise<void> {
  await readPhone(page, `${label} (phone, en)`);
  await choose(page, 'ar-XB');
  await readPhone(page, `${label} (phone, ar-XB)`);
  await choose(page, 'en');
}

/** Two readings of a second drawer or dialog, which stays open: desktop English, phone `ar-XB`. */
export async function scanOpen(page: Page, label: string, read: Reading = scan): Promise<void> {
  const open = page.getByRole('dialog');
  await expect(open).toBeVisible();
  await read(page, `${label} (desktop, en)`);
  await choose(page, 'ar-XB');
  await readPhone(page, `${label} (phone, ar-XB)`, read);
  await choose(page, 'en');
  await expect(open).toBeVisible();
}

/**
 * The two readings of `scanOpen` for a page without a drawer or dialog, which most pages are:
 * desktop English, phone `ar-XB`.
 */
export async function scanTwice(page: Page, label: string, read: Reading = scan): Promise<void> {
  await read(page, `${label} (desktop, en)`);
  await choose(page, 'ar-XB');
  await readPhone(page, `${label} (phone, ar-XB)`, read);
  await choose(page, 'en');
}
