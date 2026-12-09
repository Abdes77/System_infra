// K6, navigation speed (S081), against a production build of the client app (`pnpm test:perf`,
// which starts `pnpm preview:client` through the stack). Signs in to the seeded CRM, visits each
// navigation page once, then makes 60 navigations between them by clicking the sidebar, timed
// from the click to the moment the first block of the target page has content (and is painted);
// then 20 navigations to pages only hovered before, each from a freshly loaded app. Prints
// `K6_NAV_RESULT {...}` with the p95 of both, which tools/kpi/k6.mjs reads.
import { expect, type Page, test } from '@playwright/test';
import { signIn, tenantHost } from '../helpers';

const ACME = tenantHost('acme');
const VISITED_NAVIGATIONS = 60;
const HOVERED_NAVIGATIONS = 20;
/** How long the pointer rests on a link before it is clicked: time for any prefetch to run. */
const HOVER_MS = 300;
const LINKS = '[data-slot="sidebar"] a[href^="/p/"]';

/** The p95 by the nearest-rank rule, in ms with one decimal. */
export function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(0.95 * sorted.length);
  return Math.round((sorted[rank - 1] ?? Number.NaN) * 10) / 10;
}

/** Opens every closed branch of the sidebar so that all page links are in the DOM. */
async function openBranches(page: Page): Promise<void> {
  const closed = page.locator('[data-slot="sidebar"] button[aria-expanded="false"]');
  for (let i = 0; i < 20 && (await closed.count()) > 0; i++) {
    await closed.first().click();
  }
}

/** The hrefs of the sidebar's page links, once each, in the order of the sidebar. */
async function pageLinks(page: Page): Promise<string[]> {
  await expect(page.locator(LINKS).first()).toBeVisible();
  await openBranches(page);
  const hrefs = await page
    .locator(LINKS)
    .evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href') as string))]);
  return hrefs;
}

/**
 * Clicks the sidebar link to `href` inside the page and resolves to the milliseconds until the
 * first block of the target page has content, after the next paint, and that block's id. Timed in
 * the page, so that no round trip to the test is counted. A block has content when the page is
 * the target, the block exists, it shows text, and neither a loading note nor a loading
 * placeholder is left in it.
 */
async function clickAndTime(
  page: Page,
  href: string,
  expectBlockId?: string,
): Promise<{ ms: number; blockId: string }> {
  return page.evaluate(
    ({ href, expectBlockId, linksSelector }) =>
      new Promise<{ ms: number; blockId: string }>((resolve, reject) => {
        const link = [...document.querySelectorAll<HTMLAnchorElement>(linksSelector)].find(
          (a) => a.getAttribute('href') === href,
        );
        if (!link) return reject(new Error(`no sidebar link to ${href}`));
        const ready = (): string | null => {
          if (location.pathname + location.search !== href) return null;
          const block = document.querySelector<HTMLElement>('main [data-block-id]');
          const id = block?.getAttribute('data-block-id');
          if (!block || !id || (expectBlockId && id !== expectBlockId)) return null;
          if (block.querySelector('[data-slot="block-loading"], [aria-busy="true"]')) return null;
          const text = block.textContent?.trim() ?? '';
          if (text === '' || /Loading|…/.test(text)) return null;
          return id;
        };
        const started = performance.now();
        const timeout = setTimeout(() => {
          observer.disconnect();
          reject(new Error(`${href}: no content after 10 s`));
        }, 10_000);
        const check = () => {
          const id = ready();
          if (id === null) return;
          observer.disconnect();
          clearTimeout(timeout);
          requestAnimationFrame(() => resolve({ ms: performance.now() - started, blockId: id }));
        };
        const observer = new MutationObserver(check);
        observer.observe(document.documentElement, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
        link.click();
        check();
      }),
    { href, expectBlockId, linksSelector: LINKS },
  );
}

test('navigation between visited pages and to hovered pages', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, 'sales@acme.test', ACME);
  await page.goto('/');
  const hrefs = await pageLinks(page);
  expect(hrefs.length).toBeGreaterThanOrEqual(3);

  // Each page once: its first block's id is what a later visit must show.
  const blockOf = new Map<string, string>();
  for (const href of hrefs) {
    blockOf.set(href, (await clickAndTime(page, href)).blockId);
  }

  // 60 navigations between visited pages, never to the page that is already open.
  const visited: number[] = [];
  let at = 0;
  for (let i = 0; i < VISITED_NAVIGATIONS; i++) {
    at = (at + 1 + (i % (hrefs.length - 1))) % hrefs.length;
    const href = hrefs[at] as string;
    visited.push((await clickAndTime(page, href, blockOf.get(href))).ms);
  }

  // 20 navigations to pages that were only hovered: a fresh load of the app each time, then the
  // pointer rests on the link, then the click.
  const hovered: number[] = [];
  for (let i = 0; i < HOVERED_NAVIGATIONS; i++) {
    const href = hrefs[1 + (i % (hrefs.length - 1))] as string;
    await page.goto('/');
    await pageLinks(page);
    await page.locator(`${LINKS}[href="${href}"]`).first().hover();
    await page.waitForTimeout(HOVER_MS);
    hovered.push((await clickAndTime(page, href, blockOf.get(href))).ms);
  }

  const result = {
    pages: hrefs.length,
    visited: {
      count: visited.length,
      p95Ms: p95(visited),
      maxMs: Math.round(Math.max(...visited)),
    },
    hovered: {
      count: hovered.length,
      p95Ms: p95(hovered),
      maxMs: Math.round(Math.max(...hovered)),
    },
  };
  console.log(`K6_NAV_RESULT ${JSON.stringify(result)}`);
  expect(visited).toHaveLength(VISITED_NAVIGATIONS);
  expect(hovered).toHaveLength(HOVERED_NAVIGATIONS);
});
