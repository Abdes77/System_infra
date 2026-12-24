// The pictures of track TUI10: `node autobuild/steps/tui10-checks.mjs shoot [<name>...]` with
// `pnpm dev:stack --target e2e` running. Each step adds its entries.
import { expect, type Page } from '@playwright/test';
import { call } from '../../../e2e/helpers.ts';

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

export const shots: Record<string, Shot> = {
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
      await page.getByRole('button', { name: 'Download PDF' }).focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('End');
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.getByText('The PDF divides longer documents into pages.')).toBeVisible();
      await page.waitForTimeout(500);
    },
  },
};
