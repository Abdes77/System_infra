// The search box of the app shell as it must be (P00S04, docs/design/part-00.md "Q0.2 and
// Q0.3"): a combobox whose popup is a dialog of result links. Its states, a scan with the panel
// open, and its keys.
import { expect, test } from '@playwright/test';
import { call, signIn, tenantHost } from '../helpers';
import { scan } from './scan';

const ACME = tenantHost('acme');

test.use({ viewport: { width: 1600, height: 1000 } });

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: { id: string; key: string; labelFieldId?: string | null }[];
};

test('the search box: a combobox whose results are a dialog, with its keys', async ({ page }) => {
  await signIn(page, 'admin@acme.test', ACME);
  const config = (await call(page, ACME, 'config.resolved')).data.config as Config;
  const companyType = config.recordTypes.find((t) => t.key === 'company');
  const rows = (await call(page, ACME, 'records.list', { typeId: companyType?.id })).data.rows as {
    id: string;
    values: Record<string, unknown>;
  }[];
  const company = rows.find((r) => typeof r.values[companyType?.labelFieldId ?? ''] === 'string');
  expect(company, 'a company with a name').toBeDefined();
  const name = company?.values[companyType?.labelFieldId ?? ''] as string;
  const term = name
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2)
    .sort((a, b) => b.length - a.length)[0];
  expect(term, `a word of "${name}"`).toBeDefined();

  const dashboard = config.pages.find((p) => p.key === 'dashboard');
  await page.goto(`http://${ACME}/p/${dashboard?.id}`);

  // Before typing: a closed combobox that opens a dialog.
  const box = page.getByRole('combobox', { name: 'Search records' });
  await expect(box).toBeVisible();
  expect(await box.evaluate((el) => el.tagName)).toBe('INPUT');
  await expect(box).toHaveAttribute('type', 'search');
  await expect(box).toHaveAttribute('aria-expanded', 'false');
  await expect(box).toHaveAttribute('aria-haspopup', 'dialog');

  // After typing: open, and the panel is the named dialog the input controls.
  const panel = page.getByRole('dialog', { name: 'Search results' });
  const result = panel.locator(`a[href$="=${encodeURIComponent(company?.id ?? '')}"]`);
  const firstLink = panel.getByRole('link').first();
  const openPanel = async () => {
    await box.fill('');
    await box.fill(term as string);
    await expect(box).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toBeVisible();
    await expect(result).toBeVisible();
  };
  const expectClosed = async () => {
    await expect(panel).toBeHidden();
    await expect(box).toHaveAttribute('aria-expanded', 'false');
    await expect(box).toBeFocused();
  };

  await openPanel();
  const controls = await box.getAttribute('aria-controls');
  expect(controls, 'aria-controls of the input').toBeTruthy();
  await expect(panel).toHaveAttribute('id', controls as string);
  await expect(result).toHaveText(name);
  await expect(panel.getByRole('link', { name, exact: true }).first()).toBeVisible();

  // A scan with the panel open reports nothing.
  await scan(page, 'search box, results open');

  // Arrow Down moves from the input to the first result; Escape from a link closes the panel.
  await box.focus();
  await box.press('ArrowDown');
  await expect(firstLink).toBeFocused();
  await page.keyboard.press('Escape');
  await expectClosed();

  // Escape from the input closes the panel.
  await openPanel();
  await box.press('Escape');
  await expectClosed();

  // Tab from the input reaches the first result.
  await openPanel();
  await box.focus();
  await box.press('Tab');
  await expect(firstLink).toBeFocused();

  // Enter on a result opens the record's detail page.
  const href = await result.getAttribute('href');
  await result.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`http://${ACME}${href}`);
  await expect(page.locator('[data-slot="detail-block"]').first()).toBeVisible();
});

test('the search on a phone: a button that lays the field over the header, with its keys', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/settings`);
  const header = page.locator('header');
  const opener = page.getByRole('button', { name: 'Search records' });
  await expect(opener).toBeVisible();
  const box = await opener.boundingBox();
  expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('combobox', { name: 'Search records' })).toHaveCount(0);

  await opener.click();
  const field = page.getByRole('combobox', { name: 'Search records' });
  await expect(field).toBeFocused();
  // Room to read what is typed; the row of the header stays as high as it is.
  expect((await field.boundingBox())?.width).toBeGreaterThan(250);
  expect((await header.boundingBox())?.height).toBeLessThanOrEqual(57);
  await field.fill('a');
  await field.fill('acme');
  const panel = page.getByRole('dialog', { name: 'Search results' });
  await expect(panel).toBeVisible();
  await expect(panel.getByText('Searching…')).toHaveCount(0);
  const at = await panel.boundingBox();
  expect(at?.x).toBeGreaterThanOrEqual(0);
  expect((at?.x ?? 0) + (at?.width ?? 0)).toBeLessThanOrEqual(390);
  await scan(page, 'search on a phone, results open');

  // Escape closes the results, then the field, and the focus is back on the button.
  await field.press('Escape');
  await expect(panel).toBeHidden();
  // Only the results went: the browser did not empty the field, and they do not come back.
  await expect(field).toHaveValue('acme');
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(opener).toBeFocused();
  // By keyboard, and closed with its button.
  await page.keyboard.press('Enter');
  await expect(field).toBeFocused();
  await header.getByRole('button', { name: 'Close' }).click();
  await expect(opener).toBeFocused();
});
