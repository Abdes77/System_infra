// Accessibility scans of the four pages about the data that comes into a workspace, on `gallery`:
// companies, currencies, imports and the builder's data sources, each with a row in it that is made
// through the API and removed again (a company stays). Each is scanned in two tests: in English
// at 1280 px, and, with language and width set once, in the right-to-left test language at 390 px.
// The language lives in the open document only, so the pages are reached as a link reaches them.
// Their drawers, dialogs and other states are scanned by the journeys that pass them.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { call, tenantHost, unique } from '../helpers';
import { adminOfGallery, ensureCompany, goTo } from '../journey';
import { scan } from './scan';

const GALLERY = tenantHost('gallery');
const MIRRORED = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../packages/i18n/locales/ar-XB.json'), 'utf8'),
) as { builder: { sections: { dataSources: string } } };

async function ok(page: Page, procedure: string, input: unknown = {}) {
  const res = await call(page, GALLERY, procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}

/** A page and what is there once it is ready. */
interface Row {
  path: string;
  row: string;
}

/** Runs `work` with a row on each of the four pages, and takes the rows away again. */
async function withRows(browser: Browser, work: (page: Page, pages: Row[]) => Promise<void>) {
  const page = await adminOfGallery(browser);
  const run = unique('datain').replace('-', '_');
  // Without a space to break at: it must not make a page wider than the window.
  const name = `Exchangeratesofthenorthernregionandallofitsneighbours_${run}`;
  const connectionId = randomUUID();
  const scheduleId = randomUUID();
  const day = new Date().toISOString().slice(0, 10);
  let rate: { base: string; quote: string } | undefined;

  // The company first: it may be the one that sets the base currency.
  const company = await ensureCompany(page);
  const [{ enabled }, context] = (await Promise.all([
    ok(page, 'money.currencies.list'),
    ok(page, 'money.context'),
  ])) as [{ enabled: string[] }, { baseCurrency: string }];
  const second = ['EUR', 'USD', 'GBP'].find((c) => c !== context.baseCurrency) as string;

  try {
    // Rows that do not need each other are made side by side.
    await Promise.all([
      (async () => {
        await ok(page, 'money.currencies.set', { codes: [...new Set([...enabled, second])] });
        rate = { base: second, quote: context.baseCurrency };
        await ok(page, 'money.rates.set', { ...rate, day, rate: '11.25' });
      })(),
      (async () => {
        await ok(page, 'connections.create', {
          id: connectionId,
          key: run,
          name,
          connector: 'http',
          settings: { baseUrl: `https://api.example.com/${run}`, auth: 'none' },
        });
        const types = (await ok(page, 'config.resolved')).config.recordTypes as {
          id: string;
          key: string;
          fields: { id: string; key: string }[];
        }[];
        const note = types.find((t) => t.key === 'note');
        await ok(page, 'importSchedules.create', {
          id: scheduleId,
          name,
          connectionId,
          operation: 'request',
          input: { method: 'GET', path: '/notes' },
          rows: { format: 'json', pointer: '/items' },
          mapping: [{ from: '/title', fieldId: note?.fields.find((f) => f.key === 'body')?.id }],
          typeId: note?.id,
          // Once a month: it does not run while the test does.
          schedule: { every: 'month', monthDay: 28, hour: 23, minute: 59, timeZone: 'UTC' },
        });
      })(),
      (async () => {
        const { draft } = await ok(page, 'builder.draftGet');
        if (draft.open) await ok(page, 'builder.draftDiscard', { expectedRev: draft.rev });
        const { draft: fresh } = await ok(page, 'builder.draftGet');
        await ok(page, 'builder.draftApply', {
          expectedRev: fresh.rev,
          ops: [
            {
              op: 'add',
              object: {
                id: randomUUID(),
                kind: 'data_source',
                key: `x_${run}`,
                body: {
                  name: { en: name },
                  kind: 'connector',
                  connectionKey: run,
                  operation: 'request',
                  input: { method: 'GET', path: '/rates' },
                  params: [],
                  rows: { format: 'json', pointer: '/items' },
                  columns: [{ key: 'code', name: { en: 'Code' }, type: 'text', from: '/code' }],
                },
              },
            },
          ],
        });
      })(),
    ]);

    // Each page is ready once its row is there.
    const pages = [
      { path: '/settings/legal-entities', row: `[data-entity="${company.code}"]` },
      { path: '/settings/currencies', row: `[data-row^="spot:${second}:"]` },
      { path: '/settings/imports', row: `[data-slot="schedule"]:has-text("${name}")` },
      { path: '/builder', row: `[data-source-key="x_${run}"]` },
    ];
    await work(page, pages);
  } finally {
    await Promise.all([
      (async () => {
        const { draft } = await ok(page, 'builder.draftGet');
        if (draft.open) await ok(page, 'builder.draftDiscard', { expectedRev: draft.rev });
      })(),
      (async () => {
        // The schedule goes before the connection it names.
        const schedules = (await ok(page, 'importSchedules.list')).items as { id: string }[];
        if (schedules.some((s) => s.id === scheduleId)) {
          await ok(page, 'importSchedules.remove', { id: scheduleId });
        }
        const connections = (await ok(page, 'connections.list')).items as { id: string }[];
        if (connections.some((c) => c.id === connectionId)) {
          await ok(page, 'connections.remove', { id: connectionId });
        }
      })(),
      (async () => {
        if (rate) {
          await call(page, GALLERY, 'money.rates.remove', { rateType: 'spot', ...rate, day });
        }
        await ok(page, 'money.currencies.set', { codes: enabled });
      })(),
    ]);
    await page.context().close();
  }
}

/** Goes to each page, waits for its row, and looks at its width and its accessibility. */
async function visit(page: Page, pages: Row[], round: string, sources: string): Promise<void> {
  for (const { path, row } of pages) {
    await goTo(page, path);
    if (path === '/builder') await page.getByRole('button', { name: sources, exact: true }).click();
    await expect(page.locator(row).first()).toBeVisible();
    const wider = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect.soft(wider, `${path} (${round}): wider than the window`).toBeLessThanOrEqual(0);
    await scan(page, `${path} (${round})`);
  }
}

test('data in: companies, currencies, imports and data sources, in English and wide', async ({
  browser,
}) => {
  await withRows(browser, async (page, pages) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`http://${GALLERY}${pages[0]?.path}`);
    await visit(page, pages, 'en', 'Data sources');
  });
});

test('data in: the same pages mirrored and narrow', async ({ browser }) => {
  await withRows(browser, async (page, pages) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // The language is chosen on a settings page, which has the switch.
    await page.goto(`http://${GALLERY}/settings/legal-entities`);
    await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption('ar-XB');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.setViewportSize({ width: 390, height: 800 });
    await visit(page, pages, 'ar-XB', MIRRORED.builder.sections.dataSources);
  });
});
