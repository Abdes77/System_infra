// The pictures of track TUI10: `node autobuild/steps/tui10-checks.mjs shoot [<name>...]` with
// `pnpm dev:stack --target e2e` running. Each step adds its entries.
import { chromium, expect, type Page } from '@playwright/test';
import { call } from '../../../e2e/helpers.ts';

// `tsx` wraps the named functions of e2e/a11y/watch.ts (run in the page by `signIn`) in a helper
// `__name` that the page does not have. The list is loaded before the browser starts, so every
// context gets the helper here; the script itself is not edited.
const launch = chromium.launch.bind(chromium);
chromium.launch = async (options) => {
  const browser = await launch(options);
  const open = browser.newContext.bind(browser);
  browser.newContext = async (settings) => {
    const context = await open(settings);
    await context.addInitScript({ content: 'globalThis.__name = (target) => target;' });
    return context;
  };
  return browser;
};

export interface Shot {
  user: string;
  open(page: Page, host: string): Promise<void>;
}

/** The id of a gallery page by its key. */
async function pageId(page: Page, host: string, key: string): Promise<string> {
  const { data } = await call(page, host, 'config.resolved');
  const found = data.config.pages.find((p: { key: string }) => p.key === key);
  if (!found) throw new Error(`the gallery has no page ${key}`);
  return found.id;
}

/** Opens the document page and types `name` into its search. */
async function searchDocument(page: Page, host: string, name: string): Promise<void> {
  await page.goto(`http://${host}/p/${await pageId(page, host, 'x_document')}`);
  await page.getByRole('combobox', { name: 'Record', exact: true }).fill(name);
  await expect(page.getByRole('listbox').getByRole('option').first()).toBeVisible();
}

/** The sheet of the item `name`, with its frame drawn. */
async function showDocument(page: Page, host: string, name: string): Promise<void> {
  await searchDocument(page, host, name);
  await page.getByRole('option', { name, exact: true }).click();
  const sheet = page.frameLocator('iframe[title="Document"]');
  await expect(sheet.getByRole('heading', { name: `Item sheet: ${name}` })).toBeVisible();
}

/** The page with the print button, for the item `name`. */
async function showPrint(page: Page, host: string, name: string): Promise<void> {
  await page.goto(`http://${host}/p/${await pageId(page, host, 'x_print')}`);
  await page.getByRole('cell', { name, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Make a document' })).toBeVisible();
  await expect(page.locator('[data-slot="detail-block"]')).toContainText(name);
}

/** Two files of the signed-in person, made once, then "My files" with both ready. */
async function showFiles(page: Page, host: string): Promise<void> {
  const listed = await call(page, host, 'print.outputList', {});
  if (listed.data.items.length < 2) {
    const templateId = await pageId(page, host, 'x_document');
    const config = await call(page, host, 'config.resolved');
    const type = config.data.config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
    const items = await call(page, host, 'records.list', { typeId: type.id, limit: 2 });
    for (const row of items.data.rows) {
      await call(page, host, 'print.render', { pageId: templateId, recordId: row.id });
    }
  }
  await page.goto(`http://${host}/outputs`);
  // Other pictures of the same run make files too.
  await expect(page.getByRole('button', { name: /^Download / }).nth(1)).toBeVisible();
}

/** Opens the report page; `totals` answers `records.totals` in the server's place. */
async function showReport(
  page: Page,
  host: string,
  totals?: { status: number; json: unknown },
): Promise<void> {
  await page.unrouteAll();
  const id = await pageId(page, host, 'x_report');
  if (totals) {
    await page.route('**/api/rpc/records/totals', (route) =>
      route.fulfill({ status: totals.status, json: { json: totals.json } }),
    );
  }
  await page.goto(`http://${host}/p/${id}`);
  await expect(
    page.locator('[data-slot="report-table-block"] [data-slot="report-frame"]'),
  ).toHaveAttribute(
    'data-state',
    totals ? (totals.status === 200 ? 'empty' : 'error') : 'ready',
  );
}

export const shots: Record<string, Shot> = {
  // The menu of the two templates, open.
  'print-button': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showPrint(page, host, 'Item 2');
      await page.getByRole('button', { name: 'Make a document' }).click();
      await expect(page.getByRole('menuitem')).toHaveCount(2);
    },
  },
  'print-dialog': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showPrint(page, host, 'Item 2');
      await page.getByRole('button', { name: 'Make a document' }).click();
      await page.getByRole('menuitem', { name: 'Document label' }).click();
      await expect(page.getByRole('dialog').getByRole('status')).toHaveText('Ready', {
        timeout: 60_000,
      });
    },
  },
  report: {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showReport(page, host);
      await expect(page.getByRole('table', { name: 'Items by status' })).toBeVisible();
    },
  },
  'report-compare': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showReport(page, host);
      const block = page.locator('[data-slot="report-compare-block"]');
      await expect(block.locator('[data-slot="report-figure"]')).toBeVisible();
      await block.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    },
  },
  // Scrolled to its far end: the first column and the head stay.
  'report-pivot': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showReport(page, host);
      const region = page.getByRole('region', { name: 'Price by status and week due' });
      await expect(region).toBeVisible();
      await region.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
        el.scrollIntoView({ block: 'center' });
      });
    },
  },
  // The chart with its figures open under it.
  'report-chart': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showReport(page, host);
      const block = page.locator('[data-slot="report-chart-block"]');
      await block.getByRole('button', { name: 'Show figures' }).click();
      await expect(
        block.getByRole('region', { name: 'Price by week due and status' }),
      ).toBeVisible();
      await block.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    },
  },
  // After "Load more": the rows of two pages and the names of the first column's records.
  'report-list': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showReport(page, host);
      const block = page.locator('[data-slot="report-list-block"]');
      await expect(block.locator('tbody tr')).toHaveCount(10);
      await block.getByRole('button', { name: 'Load more' }).click();
      await expect(block.locator('tbody tr')).toHaveCount(15);
      await expect(block.locator('[data-slot="skeleton"]')).toHaveCount(0);
      await block.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    },
  },
  'report-empty': {
    user: 'admin@gallery.test',
    open: (page, host) =>
      showReport(page, host, { status: 200, json: { groups: [], truncated: false } }),
  },
  'report-error': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      const data = { code: 'QUERY_TOO_SLOW', typeId: 'x' };
      await showReport(page, host, {
        status: 422,
        json: { defined: true, code: 'QUERY_LIMIT', status: 422, message: 'limit', data },
      });
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    },
  },
  // Own dates that do not fit: the error names what is still shown, and "Reset" stands beside it.
  'report-filters': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showReport(page, host);
      const fold = page.getByRole('button', { name: /^Filters/ });
      if (await fold.isVisible()) await fold.click();
      const bar = page.getByRole('search', { name: 'Filters' });
      await bar.getByLabel('Status').selectOption({ label: 'Open' });
      const period = bar.getByRole('group', { name: 'Due' });
      await period.getByRole('combobox', { name: 'Due' }).selectOption('thisYear');
      await period.getByRole('combobox', { name: 'Due' }).selectOption('own');
      await period.getByLabel('From', { exact: true }).fill('2030-02-01');
      await expect(period.getByRole('alert')).toContainText('Still shown:');
      await expect(bar.getByRole('button', { name: 'Reset' })).toBeVisible();
      await expect(page.locator('[data-slot="report-loading"]')).toHaveCount(0);
    },
  },
  // A spreadsheet that is ready, made by the job of the running stack.
  'report-export': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showReport(page, host);
      const block = page.locator('[data-slot="report-export-block"]');
      await block.getByRole('button', { name: 'Export spreadsheet' }).click();
      await expect(block.getByRole('link', { name: 'My files' })).toBeVisible({ timeout: 60_000 });
      await block.scrollIntoViewIfNeeded();
    },
  },
  // The settings of the report's filters in the page editor: an item is a kind and its fields.
  'builder-union': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await page.goto(`http://${host}/builder`);
      await page.locator('[data-page-key="x_report"]').click();
      await page.locator('[data-slot="block-select"]', { hasText: 'Report filters' }).click();
      const form = page.locator('[data-slot="settings-form"][data-block="report.params"]');
      await expect(form.getByLabel('Kind').first()).toBeVisible();
      await expect(form.locator('[data-slot="unsupported-schema"]')).toHaveCount(0);
      await form.getByLabel('Kind').first().scrollIntoViewIfNeeded();
    },
  },
  files: { user: 'admin@gallery.test', open: showFiles },
  'files-empty': {
    user: 'member@gallery.test',
    open: async (page, host) => {
      await page.goto(`http://${host}/outputs`);
      await expect(page.getByText('You have no files yet.')).toBeVisible();
    },
  },
  'files-attach': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await showFiles(page, host);
      await page.getByRole('button', { name: /^Attach to record: / }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('combobox', { name: 'Record type' }).click();
      await page.getByRole('option', { name: 'Item', exact: true }).click();
      await dialog.getByRole('combobox', { name: 'Record', exact: true }).fill('Item 7');
      await page.getByRole('option', { name: 'Item 7', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Attach', exact: true })).toBeEnabled();
    },
  },
  'document-picker': {
    user: 'admin@gallery.test',
    open: (page, host) => searchDocument(page, host, 'Item 1'),
  },
  'document-preview': {
    user: 'admin@gallery.test',
    open: (page, host) => showDocument(page, host, 'Item 7'),
  },
  'email-preview': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await page.goto(`http://${host}/p/${await pageId(page, host, 'x_page_email')}`);
      await page.getByRole('combobox', { name: 'Record', exact: true }).fill('Item 7');
      await page.getByRole('option', { name: 'Item 7', exact: true }).click();
      const mail = page.frameLocator('iframe[title="E-mail"]');
      await expect(mail.getByRole('heading', { name: 'Item sheet: Item 7' })).toBeVisible();
    },
  },
  'document-two-pages': {
    user: 'admin@gallery.test',
    // The second half of the document, scrolled in its frame, between the header and the footer.
    open: async (page, host) => {
      await showDocument(page, host, 'Item 30');
      // The last stop before the frame of the document's body.
      await page.getByRole('button', { name: '100 %' }).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('End');
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.getByText('The PDF divides longer documents into pages.')).toBeVisible();
      await page.waitForTimeout(500);
    },
  },
  // The builder's page list with the menu "New page" open; nothing is added.
  'builder-new-page': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await page.goto(`http://${host}/builder`);
      await page.getByRole('button', { name: 'New page', exact: true }).click();
      await expect(page.getByRole('menuitem', { name: 'Print template' })).toBeVisible();
    },
  },
  // The draft of the gallery's print template beside the page editor, with a record chosen.
  'builder-document-preview': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await page.goto(`http://${host}/builder`);
      await page.locator('[data-page-key="x_document"]').click();
      await page.getByRole('button', { name: 'Show the document' }).click();
      const panel = page.locator('[data-slot="document-preview-panel"]');
      await panel.getByRole('combobox', { name: 'Record shown in the document' }).fill('Item 7');
      await page.getByRole('option', { name: 'Item 7', exact: true }).click();
      const sheet = page.frameLocator('iframe[title="Document"]');
      await expect(sheet.getByRole('heading', { name: 'Item sheet: Item 7' })).toBeVisible();
      await expect(panel.getByText('A PDF is made from the published page.')).toBeVisible();
      await panel.evaluate((el) => el.scrollIntoView());
    },
  },
  // The starter "Report page": its dialog with the record type chosen; nothing is added.
  'builder-report': {
    user: 'admin@gallery.test',
    open: async (page, host) => {
      await page.goto(`http://${host}/builder`);
      await page.getByRole('button', { name: 'New page', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Report page' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('combobox', { name: 'Record type' }).selectOption({ label: 'Item' });
      await expect(dialog.getByRole('checkbox', { name: 'Add to the menu' })).toBeChecked();
    },
  },
};
