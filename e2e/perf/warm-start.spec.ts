// KI1, the warm start (T13AS10; docs/design/part-13.md section 9; SPEC Q13.18), against a
// production build of the client app (`pnpm test:perf`, or `pnpm kpi:device`, which runs this file
// alone). The gallery page `Rows` (e2e/fixtures/gallery/rows.json) lists 50 items (the spec adds
// what the seed lacks and removes it again) with `device.copy` on for the gallery. One signed-in
// context: a first visit, then a wait until the list entry and the last screen are stored. Warm:
// 15 runs, each a fresh page of that context. Cold: 15 runs in the same context, each after
// deleting only the database `erp-device`, so warm and cold differ by the copy alone. Each run is
// timed in the page, from navigation start to the first row of the list painted (an init script
// notes `performance.now()` at the next frame after the row appears). Prints `KI1_RESULT {...}`,
// which tools/kpi/device.mjs reads and judges; this spec asserts only that the rows painted in
// every run, never the targets, so that `pnpm test:perf` (K6) does not fail on a KI1 miss.
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { configOf, GALLERY, readDevice, setDeviceCopy, visitWithCopy } from '../device/helpers';
import { apiSignIn, signIn } from '../helpers';

const ROWS = 50;
const RUNS = 15;
const PAGE_KEY = 'x_rows';
const ROW = 'main [data-slot="list-block"] tbody tr';

/** The value at a rank by the nearest-rank rule, in ms with one decimal. */
function rank(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.max(1, Math.ceil(share * sorted.length));
  return Math.round((sorted[at - 1] ?? Number.NaN) * 10) / 10;
}
export const p95 = (values: number[]) => rank(values, 0.95);
export const median = (values: number[]) => rank(values, 0.5);

declare global {
  interface Window {
    __ki1FirstRow?: number;
  }
}

/** Notes, in every document of the context, the time of the first frame that shows a list row. */
async function watchFirstRow(context: BrowserContext): Promise<void> {
  await context.addInitScript((selector: string) => {
    const shown = () => {
      const row = document.querySelector(selector);
      return row !== null && (row.textContent ?? '').trim() !== '';
    };
    const observer = new MutationObserver(() => {
      if (!shown()) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        window.__ki1FirstRow = performance.now();
      });
    });
    observer.observe(document, { subtree: true, childList: true, characterData: true });
  }, ROW);
}

/** Deletes the database `erp-device` of the gallery's origin (nothing else of the context). */
async function deleteCopy(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const deleting = indexedDB.deleteDatabase('erp-device');
        deleting.onsuccess = () => resolve();
        deleting.onerror = () => reject(deleting.error);
        deleting.onblocked = () => reject(new Error('erp-device is still open'));
      }),
  );
}

/**
 * One timed start of `path` in a fresh page of `context`: the milliseconds from navigation start
 * to the first row painted. `cold` deletes the copy first, from the same origin.
 */
async function timedStart(context: BrowserContext, path: string, cold: boolean): Promise<number> {
  const page = await context.newPage();
  try {
    await page.goto(`http://${GALLERY}/api/health`);
    if (cold) await deleteCopy(page);
    await page.goto(`http://${GALLERY}${path}`);
    await page.waitForFunction(() => window.__ki1FirstRow !== undefined, null, {
      timeout: 15_000,
    });
    const ms = (await page.evaluate(() => window.__ki1FirstRow)) as number;
    // The whole page of rows is there, not only the first.
    await expect(page.locator(ROW)).toHaveCount(ROWS);
    // Let the page finish what it writes before it is closed.
    await page.waitForLoadState('networkidle');
    return ms;
  } finally {
    await page.close();
  }
}

const summary = (ms: number[]) => ({
  runs: ms.length,
  medianMs: median(ms),
  p95Ms: p95(ms),
  maxMs: Math.round(Math.max(...ms) * 10) / 10,
});

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([GALLERY], true);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([GALLERY], false);
});

test('warm start of a list page of 50 rows: warm and cold runs', async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext();
  const admin = await apiSignIn('admin@gallery.test', GALLERY);
  const created: string[] = [];
  let typeId = '';
  try {
    await signIn(context, 'admin@gallery.test', GALLERY);
    const page = await context.newPage();
    const s = await configOf(page, GALLERY);
    typeId = s.typeId('x_item');
    const title = s.fieldId('x_item', 'x_title');
    const path = `/p/${s.pageId(PAGE_KEY)}`;
    expect(typeId && title && path.length > 3).toBeTruthy();

    // 50 items: the seed's and as many more as the page needs.
    const listed = await admin.call('records.list', { typeId, limit: 200 });
    expect(listed.status).toBe(200);
    const have = (listed.data.rows as unknown[]).length;
    for (let i = have; i < ROWS; i++) {
      const made = await admin.call('records.create', {
        typeId,
        values: { [title]: `Warm start ${String(i).padStart(2, '0')}` },
      });
      expect(made.status).toBe(200);
      created.push(made.data.id as string);
    }

    // The first visit: the profile, then a start from it that stores the list and the screen.
    await visitWithCopy(page, GALLERY, path, ['list', 'me', 'config']);
    await expect
      .poll(async () => (await readDevice(page)).profiles[0]?.lastScreen ?? null, {
        timeout: 15_000,
      })
      .not.toBeNull();
    await page.waitForLoadState('networkidle');
    await page.close();

    await watchFirstRow(context);
    const warm: number[] = [];
    for (let i = 0; i < RUNS; i++) warm.push(await timedStart(context, path, false));
    const cold: number[] = [];
    for (let i = 0; i < RUNS; i++) cold.push(await timedStart(context, path, true));

    const result = { rows: ROWS, cold: summary(cold), warm: summary(warm) };
    console.log(`KI1_RESULT ${JSON.stringify(result)}`);
    expect(warm).toHaveLength(RUNS);
    expect(cold).toHaveLength(RUNS);
  } finally {
    await context.close();
    for (const id of created) {
      const row = await admin.call('records.get', { typeId, id });
      if (row.status === 200 && row.data) {
        await admin.call('records.remove', { typeId, id, expectedVersion: row.data.version });
      }
    }
  }
});
