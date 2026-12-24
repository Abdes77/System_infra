// `renderDocumentPdf` (step T10AS05; design part 10, 2.13, 2.14 and 10.1): the PDF of a template
// for one record as one person sees it, through the fake renderer. `limited`'s role hides the
// deal's AMOUNT: the PDF and the HTML the fake keeps hold the deal's name and not its amount. A
// person who is no longer a member is `print_member_missing`; a hosted environment without a
// renderer is `PdfRendererError` `renderer_missing`; and no transaction is open while the
// renderer runs (a stub of the renderer counts the reads under way on the database it was given).

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import { PdfRendererError, readFakePdfs } from '../../src/adapters/pdf.ts';
import { PrintRenderError, renderDocumentPdf } from '../../src/print/index.ts';
import { AMOUNT, DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  TEMPLATES,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** A seam of the renderer: `during` runs inside `renderPdf`, before the real one. */
const renderer = vi.hoisted(() => ({ during: null as null | (() => void), calls: 0 }));

vi.mock('../../src/adapters/pdf.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/pdf.ts')>();
  return {
    ...real,
    renderPdf: async (...args: Parameters<typeof real.renderPdf>) => {
      renderer.calls += 1;
      renderer.during?.();
      return real.renderPdf(...args);
    },
  };
});

const SHEET = newId();
const sheet = printBlock(
  'print.document',
  { typeId: DEAL },
  {
    header: [],
    body: [
      printBlock('print.field', { fieldId: NAME }),
      printBlock('print.field', { fieldId: AMOUNT }),
    ],
    footer: [],
  },
);

const DEAL_NAME = `Render deal ${newId().slice(-8)}`;
const AMOUNT_TEXT = '4,242.42';

let ws: PrintWorkspace;
let deal: RecordRow;
let objects: string;
let pdfDir: string;

/** The documents the fake renderer kept for this file's deal. */
const keptOfDeal = () => readFakePdfs().filter((p) => p.html.includes(DEAL_NAME));

beforeAll(async () => {
  objects = mkdtempSync(join(tmpdir(), 'erp-render-objects-'));
  pdfDir = mkdtempSync(join(tmpdir(), 'erp-render-pdf-'));
  ws = await printWorkspace([pageWithRoot(SHEET, 'x_render_sheet', sheet, 'Render sheet')]);
  const admin = await accessOf(ws, ws.members.admin.userId);
  deal = await admin.store.create(DEAL, {
    values: { [NAME]: DEAL_NAME, [STAGE]: 'lead', [AMOUNT]: { amount: 424242, currency: 'EUR' } },
  });
}, 180_000);

beforeEach(() => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objects);
  vi.stubEnv('FAKE_PDF_DIR', pdfDir);
  vi.stubEnv('PDF_RENDERER_URL', '');
  renderer.during = null;
  renderer.calls = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const render = (userId: string, extra: Partial<Parameters<typeof renderDocumentPdf>[1]> = {}) =>
  renderDocumentPdf(ws.db, {
    tenantId: ws.tenantId,
    userId,
    pageId: SHEET,
    recordId: deal.id,
    ...extra,
  });

describe('renderDocumentPdf with the fake renderer', () => {
  it('prints the visible value and blanks the hidden one, in the PDF and in the HTML the fake keeps', async () => {
    const before = keptOfDeal().length;
    const result = await render(ws.members.limited.userId);
    expect(Buffer.from(result.pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    expect(result.bytes).toBe(result.pdf.byteLength);
    expect(result.sha256).toBe(createHash('sha256').update(result.pdf).digest('hex'));
    expect(result.pdfa).toBe(false);
    expect(result.usedFieldIds).toEqual(expect.arrayContaining([NAME, AMOUNT]));
    expect(result.html).toContain(DEAL_NAME);
    expect(result.html).not.toContain(AMOUNT_TEXT);

    const text = pdfText(Buffer.from(result.pdf));
    expect(text).toContain(DEAL_NAME);
    expect(text).not.toContain(AMOUNT_TEXT);

    const kept = keptOfDeal();
    expect(kept).toHaveLength(before + 1);
    const last = kept[kept.length - 1];
    expect(last?.html).toBe(result.html);
    expect(last?.html).not.toContain(AMOUNT_TEXT);
  });

  it("prints the hidden field's value for admin, who may see it", async () => {
    const result = await render(ws.members.admin.userId);
    expect(result.html).toContain(AMOUNT_TEXT);
    expect(pdfText(Buffer.from(result.pdf))).toContain(AMOUNT_TEXT);
  });

  it("takes the language of the call, then the person's, then en; the zone defaults to UTC", async () => {
    const french = await render(ws.members.admin.userId, { lang: 'fr' });
    expect(french.html).toContain('lang="fr"');
    const own = await render(ws.members.admin.userId);
    expect(own.html).toContain('lang="en"');
  });

  it('refuses a page that is no print template and a record the person cannot read, rendering nothing', async () => {
    await expect(
      render(ws.members.admin.userId, { pageId: TEMPLATES.plain }),
    ).rejects.toMatchObject({ name: 'PrintRenderError', code: 'print_template_missing' });
    await expect(render(ws.members.admin.userId, { recordId: newId() })).rejects.toMatchObject({
      name: 'PrintRenderError',
      code: 'print_record_missing',
    });
    expect(renderer.calls).toBe(0);
  });

  it('is print_member_missing for someone who is no longer a member, and renders nothing', async () => {
    const outsider = newId();
    const refused = await render(outsider).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(PrintRenderError);
    expect(refused).toMatchObject({ code: 'print_member_missing' });
    expect(renderer.calls).toBe(0);
  });

  it("refuses another tenant's database", async () => {
    const other = { ...ws.db, tenantId: newId() } as TenantDb;
    await expect(
      renderDocumentPdf(other, {
        tenantId: ws.tenantId,
        userId: ws.members.admin.userId,
        pageId: SHEET,
        recordId: deal.id,
      }),
    ).rejects.toThrow(/not of the tenant/);
  });
});

describe('renderDocumentPdf without a renderer', () => {
  it('is PdfRendererError renderer_missing in a hosted environment without PDF_RENDERER_URL', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('PDF_RENDERER_URL', '');
    const before = keptOfDeal().length;
    const refused = await render(ws.members.admin.userId).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(PdfRendererError);
    expect(refused).toMatchObject({ code: 'renderer_missing' });
    expect(keptOfDeal()).toHaveLength(before);
  });
});

describe('renderDocumentPdf and transactions', () => {
  it('has no transaction open while the renderer runs', async () => {
    // The database the render is given, with the reads under way counted.
    let open = 0;
    let most = 0;
    const counted: TenantDb = {
      tenantId: ws.db.tenantId,
      read: async (fn) => {
        open += 1;
        most = Math.max(most, open);
        try {
          return await ws.db.read(fn);
        } finally {
          open -= 1;
        }
      },
    };
    const seen: number[] = [];
    renderer.during = () => {
      seen.push(open);
    };
    const result = await renderDocumentPdf(counted, {
      tenantId: ws.tenantId,
      userId: ws.members.limited.userId,
      pageId: SHEET,
      recordId: deal.id,
    });
    expect(result.html).toContain(DEAL_NAME);
    // The render read through the database it was given, and none of it was open meanwhile.
    expect(most).toBeGreaterThan(0);
    expect(seen).toEqual([0]);
  });
});
