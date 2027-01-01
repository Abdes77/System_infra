// Server PDFs need `export` (step T12DS03b; design part 12, 2.14): `print.render` is `FORBIDDEN`
// for a record the caller reads but may not export; the render job builds the document with the
// caller's access under `actionPolicy(policy, 'export')`, so a related record whose type's export
// is refused is absent from the PDF while the preview (a read) still shows it; `outputDownload`
// and `outputAttach` are `FORBIDDEN` once the record is no longer exportable; a role without an `export` rule exports
// what it reads.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  PrintRenderError,
  readOutput,
  renderDocumentPdf,
  renderEmailTemplate,
} from '../../src/print/index.ts';
import { testApp } from '../../src/testing.ts';
import { COMPANY, DEAL, type Member, NAME, objectOf, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  IMAGE_FIELD,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

/** Reads deals and companies; exports no deal. */
const NO_DEAL_EXPORT = newId();
/** Reads deals and companies; exports deals, no company. */
const NO_COMPANY_EXPORT = newId();
/** Reads and updates deals, reads companies; exports won deals. */
const WON_EXPORT = newId();
const read = { read: { allow: true } };
const noExport = { actions: { export: { allow: false } } };
const won = { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } };
const role = (id: string, key: string, deal: object, company: object): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: { [DEAL]: { ...read, ...deal }, [COMPANY]: { ...read, ...company } },
    },
  }) as ConfigObject;

const SHEET = newId();
const sheet = printBlock(
  'print.document',
  { typeId: DEAL },
  {
    header: [],
    body: [
      printBlock('print.field', { fieldId: NAME }),
      printBlock('print.field', { fieldId: COMPANY_NAME, via: [DEAL_COMPANY] }),
    ],
    footer: [],
  },
);

const MAIL = newId();
const mail = printBlock(
  'email.document',
  { typeId: DEAL, subject: { en: 'Deal {= name }' } },
  {
    body: [
      printBlock('print.field', { fieldId: NAME }),
      printBlock('print.field', { fieldId: COMPANY_NAME, via: [DEAL_COMPANY] }),
    ],
  },
);

const DEAL_NAME = `Exported deal ${newId().slice(-8)}`;
const COMPANY_TEXT = `Exported company ${newId().slice(-8)}`;
const seedActor = { userId: null, staffId: null, requestId: 'print-export-action-seed' };

let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let deal: RecordRow;
let objects: string;
let pdfDir: string;

const stubEnv = () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', 'eicar');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objects);
  vi.stubEnv('FAKE_PDF_DIR', pdfDir);
  vi.stubEnv('PDF_RENDERER_URL', '');
};

interface Answer<T> {
  status: number;
  data: T;
}
const call = async <T>(m: Member, procedure: string, input: unknown): Promise<Answer<T>> =>
  (await app.as(m.session, ws.host).call(procedure, input)) as Answer<T>;
const renderAs = (m: Member) =>
  call<{ outputId: string; code?: string }>(m, 'print.render', {
    pageId: SHEET,
    recordId: deal.id,
  });
const pdfAs = (m: Member) =>
  renderDocumentPdf(ws.db, {
    tenantId: ws.tenantId,
    userId: m.userId,
    pageId: SHEET,
    recordId: deal.id,
  });
const run = () => {
  resetLoaderCaches();
  return runJobsUntilIdle({ tenantIds: [ws.tenantId] });
};
/** `sales` exports no deal, `mover` no company, `limited` the won deals; `viewer` keeps its role. */
const members = () => ({
  noDeal: ws.members.sales,
  noCompany: ws.mover,
  wonOnly: ws.members.limited,
  plain: ws.members.viewer,
});

beforeAll(async () => {
  objects = mkdtempSync(join(tmpdir(), 'erp-export-objects-'));
  pdfDir = mkdtempSync(join(tmpdir(), 'erp-export-pdf-'));
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace([
    role(NO_DEAL_EXPORT, 'x_no_deal_export', noExport, {}),
    role(NO_COMPANY_EXPORT, 'x_no_company_export', {}, noExport),
    role(
      WON_EXPORT,
      'x_won_export',
      { update: { allow: true }, actions: { export: { allow: true, when: won } } },
      {},
    ),
    pageWithRoot(SHEET, 'x_export_sheet', sheet, 'Export sheet'),
    pageWithRoot(MAIL, 'x_export_mail', mail, 'Export mail'),
  ]);
  const m = members();
  await setUserRoles(ws.db, seedActor, m.noDeal.userId, [NO_DEAL_EXPORT]);
  await setUserRoles(ws.db, seedActor, m.noCompany.userId, [NO_COMPANY_EXPORT]);
  await setUserRoles(ws.db, seedActor, m.wonOnly.userId, [WON_EXPORT]);
  const admin = await accessOf(ws, ws.members.admin.userId);
  const company = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: COMPANY_TEXT } });
  deal = await admin.store.create(DEAL, {
    values: { [NAME]: DEAL_NAME, [STAGE]: 'won', [DEAL_COMPANY]: company.id },
  });
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  await run();
}, 240_000);

beforeEach(() => {
  stubEnv();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 60_000);

describe('server PDFs need export', () => {
  it('refuses print.render with FORBIDDEN for a deal the caller reads but may not export', async () => {
    const { noDeal, plain } = members();
    const refused = await renderAs(noDeal);
    expect(refused.status, JSON.stringify(refused.data)).toBe(403);
    expect(refused.data.code).toBe('FORBIDDEN');
    // The caller reads the deal: the preview (a read) shows it.
    const preview = await call<{ html: string }>(noDeal, 'print.preview', {
      pageId: SHEET,
      recordId: deal.id,
    });
    expect(preview.status, JSON.stringify(preview.data)).toBe(200);
    expect(preview.data.html).toContain(DEAL_NAME);
    // The render job's build finds no exportable deal.
    await expect(pdfAs(noDeal)).rejects.toMatchObject({
      constructor: PrintRenderError,
      code: 'print_record_missing',
    });
    // A role without an `export` rule asks for the PDF as before.
    expect((await renderAs(plain)).status).toBe(200);
  });

  it('leaves out of the PDF a related record whose type the caller may not export', async () => {
    const { noCompany, plain } = members();
    const withoutCompany = await pdfAs(noCompany);
    expect(withoutCompany.html).toContain(DEAL_NAME);
    expect(withoutCompany.html).not.toContain(COMPANY_TEXT);
    // The preview is a read: the company is there.
    const preview = await call<{ html: string }>(noCompany, 'print.preview', {
      pageId: SHEET,
      recordId: deal.id,
    });
    expect(preview.data.html).toContain(COMPANY_TEXT);
    // A role without an `export` rule exports what it reads, the company included.
    const full = await pdfAs(plain);
    expect(full.html).toContain(DEAL_NAME);
    expect(full.html).toContain(COMPANY_TEXT);
  });

  // T12D repair, finding 6: an e-mail leaves the product as a PDF does.
  it('builds an e-mail from what its person may export, not from what they read', async () => {
    const { noDeal, noCompany, plain } = members();
    const mailAs = (m: Member) =>
      renderEmailTemplate(ws.db, {
        tenantId: ws.tenantId,
        userId: m.userId,
        pageId: MAIL,
        recordId: deal.id,
      });
    await expect(mailAs(noDeal)).rejects.toMatchObject({
      constructor: PrintRenderError,
      code: 'print_record_missing',
    });
    const without = await mailAs(noCompany);
    expect(without.subject).toBe(`Deal ${DEAL_NAME}`);
    for (const body of [without.html, without.text]) {
      expect(body).toContain(DEAL_NAME);
      expect(body).not.toContain(COMPANY_TEXT);
    }
    expect((await mailAs(plain)).text).toContain(COMPANY_TEXT);
  });

  it('refuses outputDownload with FORBIDDEN once the record is no longer exportable', async () => {
    const { wonOnly } = members();
    const asked = await renderAs(wonOnly);
    expect(asked.status, JSON.stringify(asked.data)).toBe(200);
    await run();
    const output = await readOutput(ws.db, asked.data.outputId);
    expect(output?.state).toBe('done');
    const download = () =>
      call<{ url: string; code?: string }>(wonOnly, 'print.outputDownload', {
        outputId: asked.data.outputId,
      });
    expect((await download()).status).toBe(200);
    // The deal is no longer won: still read, no longer exported.
    const admin = await accessOf(ws, ws.members.admin.userId);
    const current = await admin.store.get(DEAL, deal.id);
    deal = await admin.store.update(DEAL, deal.id, {
      expectedVersion: current?.version as number,
      values: { [STAGE]: 'lead' },
    });
    const refused = await download();
    expect(refused.status, JSON.stringify(refused.data)).toBe(403);
    expect(refused.data.code).toBe('FORBIDDEN');
    expect((await renderAs(wonOnly)).data.code).toBe('FORBIDDEN');
  });

  it('refuses outputAttach with FORBIDDEN while the record is not exportable', async () => {
    const { wonOnly } = members();
    const admin = await accessOf(ws, ws.members.admin.userId);
    const stageTo = async (stage: string) => {
      const current = await admin.store.get(DEAL, deal.id);
      deal = await admin.store.update(DEAL, deal.id, {
        expectedVersion: current?.version as number,
        values: { [STAGE]: stage },
      });
    };
    await stageTo('won');
    const asked = await renderAs(wonOnly);
    expect(asked.status, JSON.stringify(asked.data)).toBe(200);
    await run();
    const attach = () =>
      call<{ row: RecordRow; code?: string }>(wonOnly, 'print.outputAttach', {
        outputId: asked.data.outputId,
        typeId: DEAL,
        recordId: deal.id,
        fieldId: IMAGE_FIELD,
        expectedVersion: deal.version,
      });
    // Attached, the file could be downloaded through the record: it needs `export` as well.
    await stageTo('lead');
    const refused = await attach();
    expect(refused.status, JSON.stringify(refused.data)).toBe(403);
    expect(refused.data.code).toBe('FORBIDDEN');
    expect((await readOutput(ws.db, asked.data.outputId))?.attachedAt).toBeNull();
    expect((await admin.store.get(DEAL, deal.id))?.values[IMAGE_FIELD]).toBeUndefined();
    // Control: the same person attaches it once the deal is exportable again.
    await stageTo('won');
    const attached = await attach();
    expect(attached.status, JSON.stringify(attached.data)).toBe(200);
    expect(attached.data.row.values[IMAGE_FIELD]).toHaveLength(1);
  });
});
