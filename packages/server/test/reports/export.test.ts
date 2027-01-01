// `exportReport` and `buildPrint`'s root `report` (step T10BS04; design part 10, 2.25, 4.3
// "Server"): a report page built as the person who asked, through the fake renderer. The PDF holds
// the person's data only (a hidden measure or column is not there, and nothing says so; step
// TUI10S04); the stored variables decide the range, and the initial period of `report.params` where
// the request sent neither of its two (empty ones sent are "All time"); the paper is the `report.export`
// block's; a screen block is left out and counted; a list stops at 1,000 rows; a tiny deadline is
// `report_too_large`; a removed member, a missing page and a tenant without `reports.pages` fail;
// a ranged table reads its range in the person's time zone; people are named in a person
// parameter and in totals grouped by a person field; `lang: 'ar'` gives a document written from the end (rtl).
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { buildPrint } from '../../src/print/build.ts';
import { PrintRenderError } from '../../src/print/load.ts';
import { createOutput } from '../../src/print/outputs.ts';
import { exportReport, ReportExportError } from '../../src/reports/export.ts';
import { accessOf, type PrintWorkspace } from '../print/support.ts';
import {
  AMOUNT,
  bulkRows,
  CLOSE,
  DEAL,
  dateIn,
  exportWorkspace,
  inChange,
  MARK,
  NAME,
  nameUser,
  OWNER,
  PROBABILITY,
  REPORTS,
  type ReportRequest,
  readXlsx,
  reportEnv,
  requestReport,
  STAGE,
  setFeatures,
} from './support.ts';

const stubEnv = reportEnv();

let ws: PrintWorkspace;
let alpha: RecordRow;
const year = new Date().getUTCFullYear();
const SALES_NAME = `Sally ${newId().slice(-5)}`;
const ADMIN_NAME = `Adam ${newId().slice(-5)}`;
const VIEWER_NAME = `Vera ${newId().slice(-5)}`;

/** The export of a new report output of `userId`, and the HTML the fake renderer kept for it. */
async function exported(userId: string, request: ReportRequest = {}, deadlineMs?: number) {
  const row = await requestReport(ws, userId, request);
  const before = readFakePdfs().length;
  const result = await exportReport(ws.db, {
    outputId: row.id,
    ...(deadlineMs === undefined ? {} : { deadlineMs }),
  });
  const kept = readFakePdfs().slice(before);
  return { row, result, html: kept.map((p) => p.html).join('\n') };
}

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ReportExportError || error instanceof PrintRenderError) return error.code;
    throw error;
  }
  throw new Error('no error');
};

beforeAll(async () => {
  stubEnv();
  ws = await exportWorkspace();
  await nameUser(ws.members.sales.userId, SALES_NAME);
  await nameUser(ws.members.admin.userId, ADMIN_NAME);
  await nameUser(ws.members.viewer.userId, VIEWER_NAME);
  const admin = await accessOf(ws, ws.members.admin.userId);
  alpha = await admin.store.create(DEAL, {
    values: {
      [NAME]: `${MARK} Alpha`,
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 123450, currency: 'EUR' },
      [PROBABILITY]: 40,
      [CLOSE]: `${year}-06-15`,
      [OWNER]: ws.members.sales.userId,
    },
  });
  await admin.store.create(DEAL, {
    values: {
      [NAME]: `${MARK} Beta`,
      [STAGE]: 'won',
      [AMOUNT]: { amount: 10000, currency: 'EUR' },
      [PROBABILITY]: 75,
      [CLOSE]: '2020-03-10',
      [OWNER]: ws.members.admin.userId,
    },
  });
  await bulkRows(ws.tenantId, 1001);
}, 240_000);

beforeEach(() => stubEnv());
afterEach(() => vi.unstubAllEnvs());
afterAll(() => vi.unstubAllEnvs());

describe('exportReport: a PDF as the person who asked', () => {
  it('prints the page with the data of the person, people named, the screen block left out', async () => {
    const { result, html } = await exported(ws.members.admin.userId, {
      vars: { owner: ws.members.viewer.userId },
    });
    expect(result.contentType).toBe('application/pdf');
    expect(Buffer.from(result.bytes.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    expect(result.permVersion).toBeGreaterThan(0);
    expect(html).toContain('Deal report');
    expect(html).toContain('By stage');
    expect(html).toContain(`${MARK} Alpha`);
    expect(html).toContain(`${MARK} Beta`);
    expect(html).toContain('1,234.50');
    // The person parameter names the viewer; the table grouped by owner names both owners.
    expect(html).toContain(VIEWER_NAME);
    expect(html).toContain(SALES_NAME);
    expect(html).toContain(ADMIN_NAME);
    expect(html).not.toContain(ws.members.viewer.userId);
    expect(html).not.toContain(ws.members.sales.userId);
    expect(html).not.toContain('A screen block');
    expect(result.notices).toContainEqual({ key: 'reports:notice.leftOut', count: 1 });
    // `report.export` prints nothing and is no notice; nothing else is empty or hidden.
    expect(result.notices.map((n) => n.key)).not.toContain('print:notice.empty');
    expect(result.notices.map((n) => n.key)).not.toContain('reports:notice.hidden');
  });

  it('has no measure and no column the person may not see, and no word of them', async () => {
    const { result, html } = await exported(ws.members.limited.userId);
    // The heading of the measure and of the column stand for who may read the amount.
    const { html: whole } = await exported(ws.members.admin.userId);
    expect(whole).toContain('Sum of Amount');
    expect(html).not.toContain('Amount');
    expect(html).toContain(`${MARK} Alpha`);
    expect(html).not.toContain('1,234.50');
    expect(html).not.toContain('100.00');
    // The screen block is counted for both alike, the hidden field in no notice.
    expect(result.notices).toEqual([{ key: 'reports:notice.leftOut', count: 1 }]);
  });

  it('applies the initial period when the variables are unset, and the stored ones otherwise', async () => {
    const initial = await exported(ws.members.admin.userId);
    // This year: only Alpha (Lead) closes in the range; the period is printed.
    expect(initial.html).toContain('Lead');
    expect(initial.html).not.toContain('Won');
    expect(initial.html).toContain(String(year));
    const stored = await exported(ws.members.admin.userId, {
      vars: { from: '2020-01-01', to: '2020-12-31' },
    });
    expect(stored.html).toContain('Won');
    expect(stored.html).not.toContain('Lead');
  });

  it('is all time for empty variables that were sent, and open at one end for one date', async () => {
    const { userId } = ws.members.admin;
    /** The two dates of the parameters and whether each deal's stage is in the ranged table. */
    const seen = async (vars: Record<string, string | null>) => {
      const { html } = await exported(userId, { vars });
      const table = html.slice(html.indexOf('By stage'), html.indexOf('By owner'));
      return { lead: table.includes('Lead'), won: table.includes('Won'), html };
    };
    const all = await seen({ from: null, to: null });
    expect(all).toMatchObject({ lead: true, won: true });
    expect(all.html).not.toContain(`Jan 1, ${year}`);
    // Beta closed in 2020, Alpha this year.
    expect(await seen({ from: '2021-01-01', to: null })).toMatchObject({ lead: true, won: false });
    expect(await seen({ to: '2020-12-31' })).toMatchObject({ lead: false, won: true });
    // Nothing sent, or only another variable: the initial period, this year.
    for (const vars of [{}, { owner: null }]) {
      const started = await seen(vars);
      expect(started).toMatchObject({ lead: true, won: false });
      expect(started.html).toContain(`Jan 1, ${year}`);
    }
  });

  it('stops a list at 1,000 rows and says so', async () => {
    const { result, html } = await exported(ws.members.admin.userId, { pageId: REPORTS.bulk });
    expect(html.match(/Row \d{5}/g)).toHaveLength(1000);
    expect(html).toMatch(/First 1,?000 rows/);
    expect(result.notices).toContainEqual({ key: 'reports:notice.firstRows', count: 1 });
  });

  it('writes an rtl document for lang ar', async () => {
    const { html } = await exported(ws.members.admin.userId, { lang: 'ar' });
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('lang="ar"');
    expect(html).toContain('تقرير');
  });
});

describe("buildPrint's root report", () => {
  it('takes the paper of the first report.export block, margins 20/15/20/15', async () => {
    const admin = await accessOf(ws, ws.members.admin.userId);
    const built = await buildPrint({
      access: admin.access,
      store: admin.store,
      db: ws.db,
      tenantId: ws.tenantId,
      userId: ws.members.admin.userId,
      pageId: REPORTS.main,
      lang: 'en',
      timeZone: 'UTC',
      root: 'report',
    });
    expect(built.document?.paper).toEqual({
      widthMm: 215.9,
      heightMm: 279.4,
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
      landscape: true,
    });
    expect(built.parts.settings).toEqual({
      paper: 'Letter',
      orientation: 'landscape',
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    });
    expect(built.sheets).toBeUndefined();
    const bulk = await buildPrint({
      access: admin.access,
      store: admin.store,
      db: ws.db,
      tenantId: ws.tenantId,
      pageId: REPORTS.zone,
      lang: 'en',
      timeZone: 'UTC',
      root: 'report',
      format: 'xlsx',
    });
    expect(bulk.document).toBeNull();
    expect(bulk.parts.settings).toMatchObject({ paper: 'A4', orientation: 'portrait' });
    expect(bulk.sheets?.length).toBeGreaterThan(0);
  });

  it('refuses a page without report blocks and a page of nobody with print_template_missing', async () => {
    expect(await codeOf(exported(ws.members.admin.userId, { pageId: REPORTS.plain }))).toBe(
      'print_template_missing',
    );
    expect(await codeOf(exported(ws.members.admin.userId, { pageId: newId() }))).toBe(
      'print_template_missing',
    );
  });
});

describe('exportReport: the range in the person time zone', () => {
  it("reads a date-time range in the row's time zone", async () => {
    const east = 'Pacific/Kiritimati';
    const west = 'Etc/GMT+12';
    const day = dateIn(new Date(), east);
    const count = async (timeZone: string) => {
      const { result } = await exported(ws.members.admin.userId, {
        pageId: REPORTS.zone,
        format: 'xlsx',
        timeZone,
        vars: { from: day, to: day },
      });
      const sheet = readXlsx(result.bytes).sheets.find((s) => s.name === 'Created');
      if (!sheet) throw new Error('no sheet Created');
      let total = 0;
      for (const [r, cells] of sheet.rows) {
        if (r === 1) continue;
        const n = cells.get('B');
        if (n?.t === 'n') total += Number(n.v);
      }
      return total;
    };
    // Every deal was made today; in the east that day is `day`, in the west a day or two before.
    expect(await count(east)).toBeGreaterThanOrEqual(2);
    expect(await count(west)).toBe(0);
  });
});

describe('exportReport: refusals', () => {
  it('is report_too_large past a tiny deadline', async () => {
    expect(await codeOf(exported(ws.members.admin.userId, {}, 0))).toBe('report_too_large');
  });

  it('is print_member_missing for a member removed after the request, rendering nothing', async () => {
    const mover = ws.mover.userId;
    const row = await requestReport(ws, mover);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        mover,
      ]),
    );
    const before = readFakePdfs().length;
    expect(await codeOf(exportReport(ws.db, { outputId: row.id }))).toBe('print_member_missing');
    expect(readFakePdfs()).toHaveLength(before);
  });

  it('is report_feature_off when the tenant lost reports.pages', async () => {
    const row = await requestReport(ws, ws.members.admin.userId);
    await setFeatures(ws.tenantId, { 'reports.pages': false });
    try {
      expect(await codeOf(exportReport(ws.db, { outputId: row.id }))).toBe('report_feature_off');
    } finally {
      await setFeatures(ws.tenantId, { 'reports.pages': true });
    }
    expect((await exportReport(ws.db, { outputId: row.id })).bytes.byteLength).toBeGreaterThan(0);
  });

  it("finds no output of another source or of another tenant's id", async () => {
    expect(await codeOf(exportReport(ws.db, { outputId: newId() }))).toBe('report_output_missing');
    expect(alpha.id).toBeTruthy();
    expect(await codeOf(exportReport(ws.db, { outputId: alpha.id }))).toBe('report_output_missing');
    // A print output of this tenant, even one naming a report page, is never built as a report.
    const print = await inChange(ws, (tx) =>
      createOutput(tx, {
        userId: ws.members.admin.userId,
        source: 'print',
        format: 'pdf',
        pageId: REPORTS.main,
        typeId: DEAL,
        recordId: alpha.id,
        lang: 'en',
        permVersion: 1,
      }),
    );
    const before = readFakePdfs().length;
    expect(await codeOf(exportReport(ws.db, { outputId: print.id }))).toBe('report_output_missing');
    expect(readFakePdfs()).toHaveLength(before);
  });
});
