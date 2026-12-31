// The CRM template's quote print template (step T10DS02; docs/design/part-10.md 2.3 and 4.5): the
// page `quote_print` (`…000000003018`) of `templates/crm` builds a quote with its company's name
// and address, its fields, its lines with their sum and its stored total, and a page number in
// the footer, through `buildPrint` and `renderDocumentPdf` (fake renderer) as each person may see
// it. `viewer` may not see quote money (T10DS01): the template prints the number and the products
// and no unit price, amount, sum or total. `limited` is not in the page's roles: the template is
// `print_template_missing`, which `print.preview` answers `NOT_FOUND`. `listTemplates` lists the
// page for quotes only.
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  type BuildPrintInput,
  buildPrint,
  listTemplates,
  PrintRenderError,
  renderDocumentPdf,
} from '../../src/print/index.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { DEAL } from '../procedures/support.ts';
import { accessOf, type PrintWorkspace, printWorkspace } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const P = '0190f200-0000-7000-8000-';
const PAGE = `${P}000000003018`;
const COMPANY = `${P}000000000101`;
const QUOTE = `${P}000000000106`;
const QUOTE_LINE = `${P}000000000107`;
const F = {
  companyName: `${P}000000011101`,
  companyAddress: `${P}000000011107`,
  company: `${P}000000011603`,
  status: `${P}000000011605`,
  total: `${P}000000011609`,
  number: `${P}000000011601`,
  quote: `${P}000000011701`,
  position: `${P}000000011702`,
  product: `${P}000000011703`,
  quantity: `${P}000000011705`,
  unitPrice: `${P}000000011706`,
  discount: `${P}000000011707`,
  amount: `${P}000000011708`,
} as const;

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const COMPANY_NAME = 'Harbour Trading Ltd';
const COMPANY_ADDRESS = '12 Harbour Road, Springfield';

/**
 * The three lines: product, position, quantity, unit price and discount; the printed texts. They
 * are made in this order, which is not their position order, so the print proves its sort.
 */
const LINES = [
  {
    product: 'Widget Alpha',
    position: 2,
    qty: 2,
    price: 15000,
    pct: null,
    priceText: '150.00',
    amountText: '300.00',
  },
  {
    product: 'Gadget Beta',
    position: 3,
    qty: 3,
    price: 4550,
    pct: null,
    priceText: '45.50',
    amountText: '136.50',
  },
  {
    product: 'Service Gamma',
    position: 1,
    qty: 1,
    price: 100000,
    pct: 10,
    priceText: '1,000.00',
    amountText: '900.00',
  },
] as const;
/** 300.00 + 136.50 + 900.00 */
const SUM = 133650;
const SUM_TEXT = '1,336.50';

let ws: PrintWorkspace;
let admin: Awaited<ReturnType<typeof accessOf>>;
let viewer: Awaited<ReturnType<typeof accessOf>>;
let limited: Awaited<ReturnType<typeof accessOf>>;
let quote: RecordRow;
let number: string;
let pdfDir: string;
let objects: string;

type As = Awaited<ReturnType<typeof accessOf>>;
const build = (as: As, input: Partial<BuildPrintInput> = {}) =>
  buildPrint({
    access: as.access,
    store: as.store,
    db: ws.db,
    tenantId: ws.tenantId,
    lang: 'en',
    timeZone: 'UTC',
    root: 'print.document',
    pageId: PAGE,
    recordId: quote.id,
    ...input,
  });

/** How often `text` occurs in `html`. */
const count = (html: string, text: string) => html.split(text).length - 1;

beforeAll(async () => {
  objects = mkdtempSync(join(tmpdir(), 'erp-crm-quote-objects-'));
  pdfDir = mkdtempSync(join(tmpdir(), 'erp-crm-quote-pdf-'));
  resetJobs();
  registerServerJobs();
  // The quote page comes from the CRM template itself: no extra template is published.
  ws = await printWorkspace();
  admin = await accessOf(ws, ws.members.admin.userId);
  viewer = await accessOf(ws, ws.members.viewer.userId);
  limited = await accessOf(ws, ws.members.limited.userId);
  const company = await admin.store.create(COMPANY, {
    values: { [F.companyName]: COMPANY_NAME, [F.companyAddress]: COMPANY_ADDRESS },
  });
  quote = await admin.store.create(QUOTE, {
    values: { [F.company]: company.id, [F.status]: 'draft' },
  });
  for (const line of LINES) {
    await admin.store.create(QUOTE_LINE, {
      values: {
        [F.quote]: quote.id,
        [F.position]: line.position,
        [F.product]: line.product,
        [F.quantity]: line.qty,
        [F.unitPrice]: eur(line.price),
        ...(line.pct === null ? {} : { [F.discount]: line.pct }),
      },
    });
  }
  // The formula jobs store the quote's total.
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const stored = await admin.store.get(QUOTE, quote.id);
  if (!stored) throw new Error('the quote is gone');
  quote = stored;
  number = String(quote.values[F.number]);
}, 180_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await closeJobsHarness();
  resetJobs();
});

describe('the CRM quote print template', () => {
  it('stores the number and the total the template prints', () => {
    expect(number).toMatch(new RegExp(`^Q-${new Date().getUTCFullYear()}-\\d{4}$`));
    expect(quote.values[F.total]).toEqual(eur(SUM));
  });

  it("builds the quote for admin: number, company, every line's product and amount, the sum and the total", async () => {
    const built = await build(admin);
    const html = built.document?.html ?? '';
    expect(built.title).toBe('Quote');
    expect(html).toContain(number);
    expect(html).toContain(COMPANY_NAME);
    expect(html).toContain(COMPANY_ADDRESS);
    expect(html).toContain('Draft');
    for (const line of LINES) {
      expect(html).toContain(line.product);
      expect(html).toContain(line.amountText);
      expect(html).toContain(line.priceText);
    }
    // The lines are in position order (Service Gamma, Widget Alpha, Gadget Beta), not in the
    // order they were made.
    const at = [...LINES]
      .sort((a, b) => a.position - b.position)
      .map((l) => html.indexOf(l.product));
    expect(at.every((x) => x >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The lines' sum (foot of print.lines) and the stored total (print.totals) are equal.
    expect(html).toContain('Sum');
    expect(html).toContain('Total');
    expect(count(html, SUM_TEXT)).toBe(2);
    expect(built.document?.footerHtml).toContain('pageNumber');
    expect(built.document?.headerHtml).not.toBeNull();
    expect(built.hiddenFieldIds).toEqual([]);
    expect(built.usedFieldIds).toEqual(
      expect.arrayContaining([F.number, F.total, F.companyName, F.companyAddress, F.amount]),
    );
  });

  it('renders the PDF with the fake renderer, keeping the number, the total and the page number', async () => {
    vi.stubEnv('FILES_S3_BUCKET', '');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('FILES_DIR', objects);
    vi.stubEnv('FAKE_PDF_DIR', pdfDir);
    vi.stubEnv('PDF_RENDERER_URL', '');
    const result = await renderDocumentPdf(ws.db, {
      tenantId: ws.tenantId,
      userId: ws.members.admin.userId,
      pageId: PAGE,
      recordId: quote.id,
    });
    expect(Buffer.from(result.pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    const kept = readFakePdfs().filter(
      (p) => p.html.includes(number) && p.html.includes(COMPANY_NAME),
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]?.html).toBe(result.html);
    expect(kept[0]?.html).toContain(SUM_TEXT);
    expect(kept[0]?.footerHtml).toContain('pageNumber');
    vi.unstubAllEnvs();
  });

  it('prints the number and the products for viewer, and no unit price, amount, sum or total value', async () => {
    const built = await build(viewer);
    const html = built.document?.html ?? '';
    expect(html).toContain(number);
    expect(html).toContain(COMPANY_NAME);
    for (const line of LINES) {
      expect(html).toContain(line.product);
      expect(html).not.toContain(line.priceText);
      expect(html).not.toContain(line.amountText);
    }
    expect(html).not.toContain(SUM_TEXT);
    expect([...built.hiddenFieldIds].sort()).toEqual([F.total, F.unitPrice, F.amount].sort());
  });

  it('is print_template_missing for limited, not in the page roles, and print.preview answers NOT_FOUND', async () => {
    await expect(build(limited)).rejects.toBeInstanceOf(PrintRenderError);
    await expect(build(limited)).rejects.toMatchObject({ code: 'print_template_missing' });
    const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const ask = (cookie: string) =>
      callAs(app, { host: ws.host, cookie }, 'print.preview', { pageId: PAGE, recordId: quote.id });
    const refused = await ask(ws.members.limited.session.cookie);
    expect(refused.status).toBe(404);
    expect(JSON.stringify(refused.data)).toContain('NOT_FOUND');
    // Control: admin previews the same quote.
    const shown = await ask(ws.members.admin.session.cookie);
    expect(shown.status, JSON.stringify(shown.data)).toBe(200);
    expect((shown.data as { html: string }).html).toContain(number);
  });

  it('is listed among the print templates of quotes, not of deals', () => {
    const config = admin.access.config;
    expect(listTemplates(config, QUOTE, 'en')).toEqual([{ pageId: PAGE, title: 'Quote' }]);
    expect(listTemplates(config, DEAL, 'en').map((t) => t.pageId)).not.toContain(PAGE);
    expect(listTemplates(viewer.access.config, QUOTE, 'en').map((t) => t.pageId)).toEqual([PAGE]);
    expect(listTemplates(limited.access.config, QUOTE, 'en')).toEqual([]);
  });
});
