// CSV export and import from the list toolbar (step S095), on the deal list of acme (which has
// `records.csv` by override) and of basic, whose seeded plan has no CSV, for the one test that
// needs a workspace without the feature. The file is what the user's own permissions allow: the
// viewer's export has no amount; the sales import is checked first (a dry run writes nothing) and
// written only after the confirmation. Names come from `unique()`, and the test removes the deals
// it made so the seeded counts hold for other tests. The long import (a job, TUI06S08) writes notes
// of `gallery`: no other test counts them, and it removes them.
import { expect, type Page, test } from '@playwright/test';
import { removeRecordsStarting } from '../db';
import { call, signIn, tenantHost, unique } from '../helpers';
import { adminOfGallery, scanState } from '../journey';

const ACME = tenantHost('acme');
const BASIC = tenantHost('basic');
const GALLERY = tenantHost('gallery');

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
};

async function setup(page: Page, email: string, host: string) {
  await signIn(page, email, host);
  const { data } = await call(page, host, 'config.resolved');
  const config = data.config as Config;
  const deal = config.recordTypes.find((t) => t.key === 'deal');
  const field = (key: string) => deal?.fields.find((f) => f.key === key)?.id as string;
  return {
    typeId: deal?.id as string,
    pageId: config.pages.find((p) => p.key === 'deal_list')?.id as string,
    field,
  };
}

const named = (nameField: string, name: string) => ({
  v: 1,
  root: { op: 'startsWith', left: { field: nameField }, right: { value: name } },
});

async function removeNamed(
  page: Page,
  host: string,
  typeId: string,
  nameField: string,
  name: string,
) {
  const found = await call(page, host, 'records.list', {
    typeId,
    filter: named(nameField, name),
    limit: 200,
  });
  for (const row of (found.data?.rows ?? []) as { id: string; version: number }[]) {
    await call(page, host, 'records.remove', { typeId, id: row.id, expectedVersion: row.version });
  }
}

const count = async (page: Page, host: string, typeId: string): Promise<number> =>
  (await call(page, host, 'records.totals', { typeId, measures: [{ fn: 'count' }] })).data.groups[0]
    .values[0];

async function readDownload(page: Page, click: () => Promise<void>): Promise<string> {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  expect(download.suggestedFilename()).toBe('deal.csv');
  return Buffer.concat(chunks).toString('utf8');
}

/** The workspace `basic` has exactly the features of its plan, as `me.get` lists them. */
async function expectBasicPlan(page: Page): Promise<void> {
  const me = (await call(page, BASIC, 'me.get')).data as { features: string[] };
  expect([...me.features].sort()).toEqual(['builder', 'core', 'org.units']);
}

test('export gives the file of the user own permissions and neutralises a formula', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const admin = await (await browser.newContext()).newPage();
  const { typeId, pageId, field } = await setup(admin, 'admin@acme.test', ACME);
  const name = unique('=SUM');
  const made = await call(admin, ACME, 'records.create', {
    typeId,
    values: {
      [field('name')]: name,
      [field('stage')]: 'lead',
      [field('amount')]: { amount: 123456, currency: 'EUR' },
    },
  });
  expect(made.status).toBe(200);
  try {
    await admin.goto(`http://${ACME}/p/${pageId}`);
    await expect(admin.locator('[data-slot="csv-export"]')).toBeVisible();
    const csv = await readDownload(admin, () => admin.locator('[data-slot="csv-export"]').click());
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('amount_currency');
    expect(csv).toContain(`'${name}`);
    expect(csv).not.toMatch(new RegExp(`(^|,)${name.replace('=', '\\=')}`, 'm'));
    expect(csv).toContain('123456,EUR');

    const viewer = await (await browser.newContext()).newPage();
    await setup(viewer, 'viewer@acme.test', ACME);
    await viewer.goto(`http://${ACME}/p/${pageId}`);
    await expect(viewer.locator('[data-slot="csv-export"]')).toBeVisible();
    await expect(viewer.locator('[data-slot="csv-import-open"]')).toHaveCount(0);
    const seen = await readDownload(viewer, () =>
      viewer.locator('[data-slot="csv-export"]').click(),
    );
    expect(seen.split('\r\n')[0]).not.toContain('amount');
    expect(seen).toContain(name.slice(0, 5));
    expect(seen).not.toContain('123456');
  } finally {
    await removeNamed(admin, ACME, typeId, field('name'), name);
  }
});

test('import checks the file first and writes only after the confirmation', async ({ page }) => {
  test.setTimeout(150_000);
  const { typeId, pageId, field } = await setup(page, 'sales@acme.test', ACME);
  const prefix = unique('csv-import');
  const before = await count(page, ACME, typeId);
  try {
    await page.goto(`http://${ACME}/p/${pageId}`);
    await page.locator('[data-slot="csv-import-open"]').click();
    const file = [
      'name,stage,amount,amount_currency',
      `${prefix} one,lead,1000,EUR`,
      `${prefix} two,won,2500,EUR`,
      `${prefix} bad,nowhere,,`,
    ].join('\r\n');
    await page.locator('[data-slot="csv-file"]').setInputFiles({
      name: 'deals.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(file),
    });
    const report = page.locator('[data-slot="csv-report"]');
    await expect(report).toHaveAttribute('data-dry-run', 'true');
    await expect(report.locator('[data-slot="csv-counts"]')).toContainText(
      '3 rows: 2 to create, 0 to update, 1 with problems.',
    );
    await expect(page.locator('[data-slot="csv-errors"] tr[data-row="4"]')).toContainText('stage');
    // The dry run wrote nothing.
    expect(await count(page, ACME, typeId)).toBe(before);

    await page.locator('[data-slot="csv-confirm"]').click();
    await expect(report).toHaveAttribute('data-dry-run', 'false');
    await expect(page.locator('[data-slot="csv-confirm"]')).toHaveCount(0);
    expect(await count(page, ACME, typeId)).toBe(before + 2);
    const found = await call(page, ACME, 'records.list', {
      typeId,
      filter: named(field('name'), prefix),
    });
    expect(
      found.data.rows
        .map((r: { values: Record<string, unknown> }) => r.values[field('name')])
        .sort(),
    ).toEqual([`${prefix} one`, `${prefix} two`]);
    // Imported by sales: the rows are the user's own, and the list shows them.
    await expect(page.getByText(`${prefix} one`)).toBeVisible({ timeout: 40_000 });
  } finally {
    await removeNamed(page, ACME, typeId, field('name'), prefix);
  }
});

test('a workspace without the feature has no CSV entries and the API says not found', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { typeId, pageId } = await setup(page, 'admin@basic.test', BASIC);
  await expectBasicPlan(page);
  await page.goto(`http://${BASIC}/p/${pageId}`);
  await expect(page.locator('[data-slot="list-block"]').first()).toBeVisible();
  await expect(page.locator('[data-slot="csv-export"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="csv-import-open"]')).toHaveCount(0);
  const refused = await call(page, BASIC, 'records.exportCsv', { typeId });
  expect(refused.status).toBe(404);
  // Nothing moved the workspace while the test ran.
  await expectBasicPlan(page);
});

test('a file of 1,000 rows is imported as a job, with its progress to the end', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const page = await adminOfGallery(browser);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const config = data.config as Config;
  const note = config.recordTypes.find((t) => t.key === 'note');
  const typeId = note?.id as string;
  const body = note?.fields.find((f) => f.key === 'body')?.id as string;
  const pageId = config.pages.find((p) => p.key === 'note_list')?.id as string;
  const prefix = unique('csv-job');
  const file = ['body', ...Array.from({ length: 1000 }, (_, i) => `${prefix} ${i}`)].join('\r\n');
  try {
    await page.goto(`http://${GALLERY}/p/${pageId}`);
    await page.locator('[data-slot="csv-import-open"]').click();
    await page.locator('[data-slot="csv-file"]').setInputFiles({
      name: 'notes.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(file),
    });
    await expect(page.locator('[data-slot="csv-counts"]')).toContainText('1,000 rows');
    await scanState(page, 'import dialog with a check');

    const job = page.locator('[data-slot="csv-job"]');
    const clicked = Date.now();
    await page.locator('[data-slot="csv-confirm"]').click();
    await expect(
      page.locator('[data-slot="csv-job"]:is([data-status="queued"], [data-status="running"])'),
    ).toBeVisible({ timeout: 3_000 });
    await expect(job.locator('[data-slot="progress-track"]')).toBeVisible({ timeout: 3_000 });
    const progress = (Date.now() - clicked) / 1000;

    await expect(job).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
    const ended = Date.now();
    await expect(
      page.locator('[data-slot="list-block"] tbody tr').filter({ hasText: prefix }).first(),
    ).toBeVisible({ timeout: 5_000 });
    const list = (Date.now() - ended) / 1000;
    console.log(`Import timing: progress ${progress.toFixed(2)} s, list ${list.toFixed(2)} s`);

    await expect(job.locator('[data-slot="progress-text"]')).toHaveText('1,000 of 1,000 rows');
    await expect(job.locator('[data-slot="csv-counts"]')).toContainText('1,000 created');
    await scanState(page, 'import dialog at the end');
  } finally {
    await removeRecordsStarting('gallery', typeId, body, prefix);
    await page.context().close();
  }
});
