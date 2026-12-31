// Documents, files and reports together, on `gallery` (TUI10S17; QU10.14, QU10.15): three walks as
// `admin@gallery.test`, each with one sign-in, on the desktop and the phone, in English and in the
// right-to-left test language, with a reading (`scanState`) of each surface as it is passed.
//   1 the print button, its dialog and the PDF read back; the document page, also with a hostile
//     answer; the e-mail page; "My files" with a download and an attachment that is found on its record;
//   2 the builder: two starters and the document preview, in the draft alone, which is thrown away;
//   3 the report page: another period, the cross table and the figures by keyboard, a spreadsheet.
// Together with e2e/print/document-frame.spec.ts they take at most 60 s (KU10a). How long a person
// waits (KU10c) is noted in the report of the run and in `.tmp/tui10-waits.json`, where the slowest
// one stays; one over its target is said aloud, not asserted: a loaded machine is no fault of the
// product. What is not walked here is proven in component and server tests.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Browser,
  type Download,
  expect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { call, tenantHost, unique } from '../helpers';
import { adminOfGallery, goTo, scanState } from '../journey';
import { comparable, readPdf } from '../print/pdf';

const GALLERY = tenantHost('gallery');
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
// A walk is several pages with their scans; on a loaded machine the usual 30 s are too near.
test.setTimeout(60_000);
/** The texts of the test language, as the app has them. */
const MIRRORED = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../packages/i18n/locales/ar-XB.json'), 'utf8'),
) as { print: { preview: { refused: string }; files: { attached: string } } };

// biome-ignore lint/suspicious/noExplicitAny: the shape depends on the procedure
async function ok(page: Page, procedure: string, input: unknown = {}): Promise<any> {
  const res = await call(page, GALLERY, procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}

/** The signed-in page at desktop width, and the paths of the gallery's pages by key. */
async function open(browser: Browser) {
  const page = await adminOfGallery(browser);
  await page.setViewportSize(DESKTOP);
  const { config } = await ok(page, 'config.resolved');
  const path = (key: string): string => {
    const found = config.pages.find((p: { key: string }) => p.key === key);
    if (!found) throw new Error(`the gallery has no page ${key}`);
    return `/p/${found.id}`;
  };
  const item = config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
  const field = (key: string): string => item.fields.find((f: { key: string }) => f.key === key).id;
  return { page, path, typeId: item.id as string, field };
}

/** Chooses the language; the switch stands in the shell. */
async function speak(page: Page, lang: 'en' | 'ar-XB'): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
}

/** Turns to the phone or back; on the phone the page itself does not scroll sideways. */
async function turn(page: Page, size: typeof DESKTOP): Promise<void> {
  await page.setViewportSize(size);
  if (size !== PHONE) return;
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(PHONE.width);
}

interface Wait {
  last: number;
  slowest: number;
  atMost: number;
}
/**
 * Notes how long a person waited, in milliseconds since `from`, beside the target of KU10c. A wait
 * over it is printed and marked in the run's report, and a later faster run does not take it away.
 */
function waited(what: string, from: number, atMost: number): void {
  const ms = Date.now() - from;
  const missed = ms > atMost;
  const description = `${what}: ${ms} ms, at most ${atMost}`;
  test.info().annotations.push({ type: missed ? 'KU10c missed' : 'KU10c', description });
  if (missed) console.warn(`KU10c missed: ${description}`);
  const file = join(import.meta.dirname, '../../.tmp/tui10-waits.json');
  mkdirSync(join(file, '..'), { recursive: true });
  let all: Record<string, Partial<Wait>> = {};
  try {
    all = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    // The first one of this machine.
  }
  const now: Wait = { last: ms, slowest: Math.max(ms, all[what]?.slowest ?? 0), atMost };
  writeFileSync(file, `${JSON.stringify({ ...all, [what]: now }, null, 2)}\n`);
}

async function bytesOf(download: Download): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** Finds the record `name` in the search of `place` and chooses it by keyboard. */
async function choose(place: Page | Locator, name: string): Promise<void> {
  const search = place.locator('[data-slot="record-search"] input');
  await search.fill(name);
  await expect(place.locator('[data-slot="record-search"] [role="option"]')).toHaveText([name]);
  await search.press('Enter');
}

test('documents: a PDF by the print button, the document, the e-mail and my files', async ({
  browser,
}) => {
  const { page, path, typeId, field } = await open(browser);
  const title = unique('Walk');
  const made = await ok(page, 'records.create', {
    typeId,
    values: { [field('x_title')]: title, [field('x_quantity')]: 7, [field('x_status')]: 'open' },
  });
  try {
    // --- The page with the print button: its menu by keyboard, the dialog, the PDF's text.
    await page.goto(`http://${GALLERY}${path('x_print')}?item=${made.id}`);
    const press = page.getByRole('button', { name: 'Make a document' });
    await press.press('Enter');
    const titles = page.getByRole('menuitem');
    await expect(titles).toHaveText(['Document', 'Document label']);
    await expect(titles.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(titles.last()).toBeFocused();
    const given = page.waitForEvent('download');
    const asked = Date.now();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Download PDF' });
    // Asked at every frame: `expect` looks once a second in the end, which would be added to the wait.
    await page.waitForFunction(
      () => document.querySelector('[role="dialog"] [role="status"]')?.textContent === 'Ready',
      null,
      { timeout: 20_000 },
    );
    waited('PDF ready after the press', asked, 5_000);
    const pdf = await readPdf(await bytesOf(await given));
    expect(pdf.pages).toBe(1);
    expect(comparable(pdf.text.join(''))).toContain(comparable(`Item label: ${title}`));
    await scanState(page, 'print dialog, 1440 px (en)');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(press).toBeFocused();

    // --- The document page: a record by search; "Download PDF" is the main button of the page.
    await goTo(page, path('x_document'));
    await expect(page.getByText('Choose a record')).toBeVisible();
    const chosen = Date.now();
    await choose(page, title);
    const sheet = page.frameLocator('[data-slot="document-sheet"] section iframe');
    const heading = sheet.getByRole('heading', { name: `Item sheet: ${title}` });
    await expect(heading).toBeVisible();
    waited('document after choosing the record', chosen, 2_000);
    const main = page.locator('[data-action-place="main"]').getByRole('button');
    await expect(main).toHaveText('Download PDF');
    await scanState(page, 'document, 1440 px (en)');
    await turn(page, PHONE);
    await expect(page.locator('[data-action-place="bar"]').getByRole('button')).toBeVisible();
    await scanState(page, 'document, 390 px (en)');
    await turn(page, DESKTOP);
    await speak(page, 'ar-XB');
    await expect(main).toBeVisible();
    await expect(heading).toBeVisible();
    await scanState(page, 'document, 1440 px (ar-XB)');
    await turn(page, PHONE);
    await expect(heading).toBeVisible();
    await scanState(page, 'document, 390 px (ar-XB)');

    // --- A hostile answer: nothing of it leaves, runs or shows; the error stands in its place.
    const out: string[] = [];
    const ran: string[] = [];
    page.on('request', (request) => {
      const { host, protocol } = new URL(request.url());
      if (protocol.startsWith('http') && host !== GALLERY) out.push(request.url());
    });
    page.on('console', (message) => {
      if (message.text().includes('hostile')) ran.push(message.text());
    });
    const doc = await ok(page, 'print.preview', {
      pageId: path('x_document').slice('/p/'.length),
      recordId: made.id,
    });
    const html = doc.html.replace(
      '</body>',
      `<script>console.log('hostile script')</script>
       <img src="http://hostile.example/a.png" onerror="console.log('hostile handler')">
       <a href="http://hostile.example/">hostile</a>
       <meta http-equiv="refresh" content="0;url=http://hostile.example/r"></body>`,
    );
    expect(html).toContain('hostile script');
    await page.route('**/api/rpc/print/preview', (route) =>
      route.fulfill({ json: { json: { ...doc, html } } }),
    );
    const answered = page.waitForResponse('**/api/rpc/print/preview');
    await choose(page, 'Item 13');
    await answered;
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(
      MIRRORED.print.preview.refused,
    );
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(await page.content()).not.toContain('hostile.example');
    await page.unroute('**/api/rpc/print/preview');

    // --- The e-mail page.
    await goTo(page, path('x_page_email'));
    // In its block: the search of the page before stands until this one is drawn.
    await choose(page.locator('[data-slot="email-document-block"]'), title);
    const mail = page.frameLocator('[data-slot="email-document-block"] iframe');
    await expect(mail.getByRole('heading', { name: `Item sheet: ${title}` })).toBeVisible();
    await scanState(page, 'e-mail, 390 px (ar-XB)');
    expect({ out, ran }).toEqual({ out: [], ran: [] });

    // --- My files: the file made above, first in the list; attached to the record.
    await goTo(page, '/outputs');
    const file = page.getByRole('main').locator('tbody tr').first();
    const [download, attach] = [file.getByRole('button').first(), file.getByRole('button').last()];
    await expect(file.getByRole('button')).toHaveCount(2);
    await scanState(page, 'my files, 390 px (ar-XB)');
    await attach.click();
    const window = page.getByRole('dialog');
    await window.getByRole('combobox').first().click();
    await page
      .getByRole('option')
      .filter({ hasText: /Item\b/ })
      .first()
      .click();
    await choose(window, title);
    await expect(window.getByRole('button').last()).toBeEnabled();
    await scanState(page, 'attach dialog, 390 px (ar-XB)');
    await window.getByRole('button').last().click();
    await expect(window).toHaveCount(0);
    await expect(file).toContainText(MIRRORED.print.files.attached);
    await turn(page, DESKTOP);
    await expect(file).toBeVisible();
    await scanState(page, 'my files, 1440 px (ar-XB)');
    await speak(page, 'en');
    await expect(file).toContainText('Document label');
    await expect(file).toContainText('Attached');
    const again = page.waitForEvent('download');
    await download.click();
    expect((await bytesOf(await again)).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    await scanState(page, 'my files, 1440 px (en)');
    await turn(page, PHONE);
    await expect(file).toBeVisible();
    await scanState(page, 'my files, 390 px (en)');
    // On its record.
    await goTo(page, `${path('x_print')}?item=${made.id}`);
    const onRecord = page.locator('[data-slot="detail-block"] [data-slot="record-file"]');
    await expect(onRecord).toHaveCount(1);
    await expect(onRecord).toContainText('.pdf');
    await expect(onRecord.getByRole('button', { name: 'Download' })).toBeVisible();
  } finally {
    const { version } = await ok(page, 'records.get', { typeId, id: made.id });
    await ok(page, 'records.remove', { typeId, id: made.id, expectedVersion: version });
    await page.context().close();
  }
});

test('builder: a print template with its preview and a report page, in the draft alone', async ({
  browser,
}) => {
  const { page } = await open(browser);
  const discard = async () => {
    const { draft } = await ok(page, 'builder.draftGet');
    if (draft.open) await ok(page, 'builder.draftDiscard', { expectedRev: draft.rev });
  };
  await discard();
  const { versions: before } = await ok(page, 'builder.versions');
  try {
    await page.goto(`http://${GALLERY}/builder`);
    const state = page.locator('[data-slot="draft-state"]');
    await expect(state).toHaveText('No unpublished changes');
    const create = async (starter: string) => {
      await page.getByRole('button', { name: 'New page', exact: true }).click();
      await page.getByRole('menuitem', { name: starter }).click();
      const dialog = page.getByRole('dialog', { name: starter });
      await dialog.getByLabel('Record type').selectOption({ label: 'Item' });
      return dialog;
    };
    const title = page.locator('[data-slot="page-heading"]');

    // --- A print template, seen with a record before anything is published.
    const template = await create('Print template');
    await scanState(page, 'new print template, 1440 px (en)');
    await template.getByRole('button', { name: 'Create' }).click();
    await expect(title).toHaveText('Item (print)');
    await page.getByRole('button', { name: 'Show the document' }).click();
    const panel = page.locator('[data-slot="document-preview-panel"]');
    await choose(panel, 'Item 13');
    const sheet = panel.frameLocator('[data-slot="document-sheet"] section iframe');
    await expect(sheet.getByText('Item 13', { exact: true })).toBeVisible();

    await speak(page, 'ar-XB');
    await turn(page, PHONE);
    await expect(sheet.getByText('Item 13', { exact: true })).toBeVisible();
    await scanState(page, 'document preview in the builder, 390 px (ar-XB)');
    await turn(page, DESKTOP);
    await speak(page, 'en');

    // --- A report page, in the menu of the draft.
    const report = await create('Report page');
    await expect(report.getByRole('checkbox', { name: 'Add to the menu' })).toBeChecked();
    await report.getByRole('button', { name: 'Create' }).click();
    await expect(title).toHaveText('Item (report)');
    await expect(page.locator('[data-slot="block-select"]')).toHaveText([
      /Text/,
      /Report filters/,
      /Report table/,
      /Report export/,
    ]);
    const { draft } = await ok(page, 'builder.draftGet');
    const added = draft.doc.objects.filter(
      (o: { kind: string; body: { label?: { en: string } } }) =>
        o.kind === 'nav_item' ? o.body.label?.en === 'Item (report)' : false,
    );
    expect(added).toHaveLength(1);

    // --- The draft is thrown away.
    await page.getByRole('button', { name: 'Discard draft' }).click();
    await expect(state).toHaveText('No unpublished changes');
    await expect(page.locator('[data-slot="page-list"]').getByText('Item (print)')).toHaveCount(0);
    expect((await ok(page, 'builder.versions')).versions).toEqual(before);
  } finally {
    await discard();
    await page.context().close();
  }
});

test('reports: another period by keyboard, the cross table, the figures and a spreadsheet', async ({
  browser,
}) => {
  const { page, path } = await open(browser);
  try {
    await page.goto(`http://${GALLERY}${path('x_home')}`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
    const blocks = ['table', 'compare', 'pivot', 'chart', 'list'].map((name) =>
      page.locator(`[data-slot="report-${name}-block"]`),
    );
    const ready = async () => {
      for (const block of blocks) {
        await expect(block.locator('[data-slot="report-frame"]')).toHaveAttribute(
          'data-state',
          'ready',
        );
        await expect(block.locator('[data-slot="skeleton"]')).toHaveCount(0);
      }
    };
    const opened = Date.now();
    await goTo(page, path('x_report'));
    await ready();
    waited('every block of the report page after opening', opened, 2_000);
    await scanState(page, 'report, 1440 px (en)');

    // --- Another period by keyboard: every block follows, each with the figures of that period. A
    // text that only differs would also be the one of a block that is loading.
    const [table, compare, pivot, chart, list] = blocks as [
      Locator,
      Locator,
      Locator,
      Locator,
      Locator,
    ];
    const foot = table.locator('tfoot tr').locator('th, td');
    // The items 16 to 30, one a day; then those from the 10th.
    await expect(foot.nth(1)).toHaveText('15');
    await expect(list).not.toContainText('Item 10');
    await page.getByRole('group', { name: 'Due' }).getByLabel('From', { exact: true }).focus();
    // Month and day; the year stays.
    await page.keyboard.type('0110');
    await expect(foot.nth(1)).toHaveText('21');
    await expect(list).toContainText('Item 10');
    await ready();
    const price = ((await foot.nth(3).textContent()) ?? '').trim();
    expect(price).toMatch(/\d/);
    await expect(compare).toContainText(price);
    await expect(pivot.locator('tfoot td').last()).toHaveText(price);

    // --- A spreadsheet of what is shown is asked for, and made while the walk goes on.
    const outcome = page.locator('[data-slot="report-export-block"]');
    const given = page.waitForEvent('download');
    await outcome.getByRole('button', { name: 'Export spreadsheet' }).click();

    // --- The figures of the chart.
    await chart.getByRole('button', { name: 'Show figures' }).press('Enter');
    const figures = chart.getByRole('region', { name: 'Price by week due and status' });
    await expect(figures).toBeVisible();
    // The first week of the new period, which the one before did not have.
    await expect(figures.locator('tbody tr').first()).toContainText('Jan 7, 2030');

    // --- The phone: the cross table scrolls by keyboard, the page does not.
    await turn(page, PHONE);
    await ready();
    const cross = page.getByRole('region', { name: 'Price by status and week due' });
    await cross.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => cross.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await scanState(page, 'report, 390 px (en)');

    // --- The spreadsheet, ready.
    await turn(page, DESKTOP);
    await expect(outcome.getByRole('status')).toHaveText('The export is ready.', {
      timeout: 20_000,
    });
    const file = await given;
    expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
    expect((await bytesOf(file)).subarray(0, 2).toString('latin1')).toBe('PK');
    await expect(outcome.getByRole('link', { name: 'My files' })).toBeVisible();
    await scanState(page, 'report with a spreadsheet ready, 1440 px (en)');
    await speak(page, 'ar-XB');
    await ready();
    await scanState(page, 'report, 1440 px (ar-XB)');
    await turn(page, PHONE);
    await ready();
    await scanState(page, 'report, 390 px (ar-XB)');
    const bar = page.locator('[data-slot="report-params-block"]');
    await bar.getByRole('button').first().press('Enter');
    await expect(bar.locator('select').first()).toBeVisible();
    await turn(page, PHONE);
    await scanState(page, 'report with the filters open, 390 px (ar-XB)');
  } finally {
    await page.context().close();
  }
});
