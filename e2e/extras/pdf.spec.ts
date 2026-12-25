// The PDF of one record (step S098), on the company page of acme (which has `records.pdf` by
// override) and of basic, whose seeded plan has no PDF, for the one test that needs a workspace
// without the feature. The file is made in the browser through the print
// renderer of the blocks, so it says what the detail block shows: the company's name and the
// labels of the fields the user sees. Nothing is created, so nothing needs removing.
import { expect, type Page, test } from '@playwright/test';
import { pdfText } from '../../packages/blocks/test/print/pdfText';
import { call, signIn, tenantHost } from '../helpers';

const ACME = tenantHost('acme');
const BASIC = tenantHost('basic');

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: {
    id: string;
    key: string;
    fields: { id: string; key: string; name: Record<string, string> }[];
  }[];
};

async function openCompany(page: Page, email: string, host: string) {
  await signIn(page, email, host);
  const { data } = await call(page, host, 'config.resolved');
  const config = data.config as Config;
  const company = config.recordTypes.find((t) => t.key === 'company');
  const pageId = config.pages.find((p) => p.key === 'company_detail')?.id as string;
  const list = await call(page, host, 'records.list', { typeId: company?.id, limit: 1 });
  const row = list.data.rows[0] as { id: string; values: Record<string, unknown> };
  const nameField = company?.fields.find((f) => f.key === 'name');
  await page.goto(`http://${host}/p/${pageId}?item=${row.id}`);
  return {
    name: row.values[nameField?.id as string] as string,
    labels: (company?.fields ?? []).filter((f) => f.key !== 'name').map((f) => f.name.en),
  };
}

async function download(page: Page): Promise<Buffer> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('[data-slot="detail-pdf"]').click(),
  ]);
  expect(file.suggestedFilename()).toBe('Company.pdf');
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** The workspace `basic` has exactly the features of its plan, as `me.get` lists them. */
async function expectBasicPlan(page: Page): Promise<void> {
  const me = (await call(page, BASIC, 'me.get')).data as { features: string[] };
  expect([...me.features].sort()).toEqual(['builder', 'core', 'org.units']);
}

test('the company page gives a PDF with the name and the field labels', async ({ page }) => {
  test.setTimeout(150_000);
  const { name, labels } = await openCompany(page, 'admin@acme.test', ACME);
  await expect(page.locator('[data-slot="detail-block"]').first()).toBeVisible();
  const bytes = await download(page);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  const text = pdfText(bytes);
  expect(name.length).toBeGreaterThan(0);
  expect(text).toContain(name);
  expect(text).toContain('Main');
  for (const label of labels.slice(0, 3)) expect(text).toContain(label);
});

test('a viewer may download it too, from what the viewer sees', async ({ page }) => {
  test.setTimeout(150_000);
  const { name } = await openCompany(page, 'viewer@acme.test', ACME);
  await expect(page.locator('[data-slot="detail-block"]').first()).toBeVisible();
  const text = pdfText(await download(page));
  expect(text).toContain(name);
});

test('a workspace without the feature has no PDF button', async ({ page }) => {
  test.setTimeout(150_000);
  await openCompany(page, 'admin@basic.test', BASIC);
  await expectBasicPlan(page);
  await page.reload();
  await expect(page.locator('[data-slot="detail-block"]').first()).toBeVisible();
  await expect(page.locator('[data-slot="detail-pdf"]')).toHaveCount(0);
  // Nothing moved the workspace while the test ran.
  await expectBasicPlan(page);
});
