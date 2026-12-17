// The spreadsheet of a report export (step T10BS04; design part 10, 2.25, 2.26, 4.3 "Server"):
// `exportReport` with format `xlsx`, unzipped with `fflate` and read as XML. The workbook holds
// "Parameters" first, then "Figures" (the comparison) and one sheet per table and list in page
// order; a list stops at 10,000 rows with a "first rows" line; a column the person may not see
// is empty, with its notice; numbers, money and dates are typed cells, never text.
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportReport } from '../../src/reports/export.ts';
import { accessOf, type PrintWorkspace } from '../print/support.ts';
import {
  AMOUNT,
  bulkRows,
  CLOSE,
  DEAL,
  exportWorkspace,
  MARK,
  NAME,
  nameUser,
  OWNER,
  PROBABILITY,
  REPORTS,
  type ReadSheet,
  type ReportRequest,
  readXlsx,
  reportEnv,
  requestReport,
  rowTexts,
  STAGE,
} from './support.ts';

const stubEnv = reportEnv();

let ws: PrintWorkspace;
const year = new Date().getUTCFullYear();
const VIEWER_NAME = `Vera ${newId().slice(-5)}`;

async function workbook(userId: string, request: ReportRequest = {}) {
  const row = await requestReport(ws, userId, { format: 'xlsx', ...request });
  const result = await exportReport(ws.db, { outputId: row.id });
  return { result, ...readXlsx(result.bytes) };
}

const sheetNamed = (sheets: ReadSheet[], name: string): ReadSheet => {
  const found = sheets.find((s) => s.name === name);
  if (!found) throw new Error(`no sheet ${name}: ${sheets.map((s) => s.name).join(', ')}`);
  return found;
};

/** The row of `sheet` whose first cell is `text`. */
const rowStarting = (sheet: ReadSheet, text: string) => {
  for (const [, cells] of sheet.rows) if (cells.get('A')?.v === text) return cells;
  throw new Error(`no row ${text} in ${sheet.name}`);
};

/** The cell style index whose number format is the date format (`numFmtId` 164). */
const dateStyle = (styles: string): number => {
  const xfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(styles)?.[1] ?? '';
  return [...xfs.matchAll(/<xf [^>]*numFmtId="(\d+)"/g)].findIndex((m) => m[1] === '164');
};

/** Excel's day number of a `YYYY-MM-DD` date. */
const serial = (date: string) => (Date.parse(`${date}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 864e5;

beforeAll(async () => {
  stubEnv();
  ws = await exportWorkspace();
  await nameUser(ws.members.viewer.userId, VIEWER_NAME);
  const admin = await accessOf(ws, ws.members.admin.userId);
  await admin.store.create(DEAL, {
    values: {
      [NAME]: `${MARK} Alpha`,
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 123450, currency: 'EUR' },
      [PROBABILITY]: 40,
      [CLOSE]: `${year}-06-15`,
      [OWNER]: ws.members.sales.userId,
    },
  });
  await bulkRows(ws.tenantId, 10_001);
}, 240_000);

beforeEach(() => stubEnv());
afterEach(() => vi.unstubAllEnvs());
afterAll(() => vi.unstubAllEnvs());

describe('exportReport: the spreadsheet', () => {
  it('holds Parameters first, then Figures and one sheet per block in page order', async () => {
    const { result, sheets } = await workbook(ws.members.admin.userId, {
      vars: { owner: ws.members.viewer.userId },
    });
    expect(result.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(sheets.map((s) => s.name)).toEqual([
      'Parameters',
      'Figures',
      'By stage',
      'By owner',
      'Deals',
    ]);
    const params = sheetNamed(sheets, 'Parameters');
    expect(rowTexts(params, 1).slice(0, 2)).toEqual(['Parameter', 'Value']);
    // The person parameter is named; the period's dates are this year's.
    expect([...params.rows.values()].flatMap((r) => [...r.values()].map((c) => c.v))).toEqual(
      expect.arrayContaining([VIEWER_NAME]),
    );
    expect(rowStarting(sheetNamed(sheets, 'Figures'), 'Deals closing').get('B')).toEqual({
      t: 'n',
      s: 0,
      v: '1',
    });
    expect(result.notices).toContainEqual({ key: 'reports:notice.leftOut', count: 1 });
  });

  it('writes numbers, money and dates as typed cells', async () => {
    const { sheets, styles } = await workbook(ws.members.admin.userId);
    const deals = sheetNamed(sheets, 'Deals');
    const alpha = rowStarting(deals, `${MARK} Alpha`);
    expect(alpha.get('A')?.t).toBe('s');
    const money = alpha.get('B');
    expect(money?.t).toBe('n');
    expect(Number(money?.v)).toBe(1234.5);
    expect(money?.s).toBeGreaterThan(dateStyle(styles));
    expect(alpha.get('C')).toEqual({ t: 'n', s: 0, v: '40' });
    expect(alpha.get('D')).toEqual({
      t: 'n',
      s: dateStyle(styles),
      v: String(serial(`${year}-06-15`)),
    });
    expect(dateStyle(styles)).toBeGreaterThan(0);
    // The count of a total is a number too.
    const byStage = sheetNamed(sheets, 'By stage');
    expect(rowStarting(byStage, 'Lead').get('B')).toEqual({ t: 'n', s: 0, v: '1' });
  });

  it('leaves a column the person may not see empty, with the notice', async () => {
    const { result, sheets } = await workbook(ws.members.limited.userId);
    const deals = sheetNamed(sheets, 'Deals');
    const alpha = rowStarting(deals, `${MARK} Alpha`);
    expect(alpha.get('B')).toBeUndefined();
    expect(alpha.get('C')?.v).toBe('40');
    const byStage = sheetNamed(sheets, 'By stage');
    // The hidden sum is empty, the count is there.
    expect(rowStarting(byStage, 'Lead').get('C')).toBeUndefined();
    expect(rowStarting(byStage, 'Lead').get('B')?.v).toBe('1');
    expect(JSON.stringify([...deals.rows.values()].map((r) => [...r.values()]))).not.toContain(
      '1234.5',
    );
    expect(result.notices).toContainEqual({ key: 'reports:notice.hidden', count: 1 });
  });

  it('stops a list at 10,000 rows and says so in the sheet', async () => {
    const { result, sheets } = await workbook(ws.members.admin.userId, { pageId: REPORTS.bulk });
    expect(sheets).toHaveLength(1);
    const [list] = sheets as [ReadSheet];
    const rows = [...list.rows.entries()].filter(([r]) => r > 1);
    const data = rows.filter(([, cells]) => /^Row \d{5}$/.test(cells.get('A')?.v ?? ''));
    expect(data).toHaveLength(10_000);
    const last = rows[rows.length - 1]?.[1].get('A')?.v ?? '';
    expect(last).toMatch(/^First 10,?000 rows$/);
    expect(result.notices).toContainEqual({ key: 'reports:notice.firstRows', count: 1 });
  });
});
