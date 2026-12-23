// A report's file is an export (design part 12, 2.14; T12D merge of main, which brought T10B's
// report exports): `exportReport` builds under the person's `export` rules, so a record they read
// but may not export is in no row and no figure, whatever the format; a type they may export
// nothing of gives neither; a role without an `export` rule exports what it reads.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { exportReport } from '../../src/reports/export.ts';
import { accessOf, type PrintWorkspace } from '../print/support.ts';
import {
  block,
  DEAL,
  exportWorkspace,
  NAME,
  type ReadSheet,
  readXlsx,
  reportEnv,
  reportPage,
  requestReport,
  rowTexts,
  STAGE,
} from './support.ts';

const read = { read: { allow: true } };
const won = { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } };
const role = (id: string, key: string, actions?: object): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: { [DEAL]: { ...read, ...(actions ? { actions } : {}) } },
    },
  }) as ConfigObject;

/** All three read every deal: one exports the won deals, one none, one has no `export` rule. */
const WON = newId();
const NONE = newId();
const PLAIN = newId();
const PAGE = newId();
const mark = `Rex${newId().slice(-6)}`;
const mine = {
  v: 1,
  root: { op: 'startsWith', left: { field: NAME }, right: { value: mark } },
};

const stubEnv = reportEnv();
let ws: PrintWorkspace;

beforeAll(async () => {
  stubEnv();
  ws = await exportWorkspace([
    role(WON, 'x_report_export_won', { export: { allow: true, when: won } }),
    role(NONE, 'x_report_export_none', { export: { allow: false } }),
    role(PLAIN, 'x_report_export_plain'),
    reportPage(PAGE, 'x_report_export_action', 'Export action', [
      block('report.table', {
        typeId: DEAL,
        title: { en: 'By stage' },
        filter: mine,
        groupBy: { field: STAGE },
        measures: [{ key: 'n', fn: 'count' }],
      }),
      block('report.list', {
        typeId: DEAL,
        title: { en: 'Deals' },
        filter: mine,
        sort: [{ field: NAME, dir: 'asc' }],
        columns: [NAME],
      }),
      block('report.export', { formats: ['pdf', 'xlsx'] }),
    ]),
  ]);
  const seed = { userId: null, staffId: null, requestId: 'report-export-action-seed' };
  await setUserRoles(ws.db, seed, ws.members.limited.userId, [WON]);
  await setUserRoles(ws.db, seed, ws.members.sales.userId, [NONE]);
  await setUserRoles(ws.db, seed, ws.members.viewer.userId, [PLAIN]);
  const admin = await accessOf(ws, ws.members.admin.userId);
  for (const [name, stage] of [
    ['a won', 'won'],
    ['b lead', 'lead'],
    ['c won', 'won'],
  ]) {
    await admin.store.create(DEAL, { values: { [NAME]: `${mark} ${name}`, [STAGE]: stage } });
  }
}, 240_000);

beforeEach(() => stubEnv());
afterEach(() => {
  vi.unstubAllEnvs();
});

const sheetsAs = async (userId: string) => {
  const row = await requestReport(ws, userId, { pageId: PAGE, format: 'xlsx' });
  return readXlsx((await exportReport(ws.db, { outputId: row.id })).bytes).sheets;
};
const texts = (sheets: ReadSheet[]) =>
  sheets.flatMap((s) => [...s.rows.keys()].map((r) => rowTexts(s, r)));
const names = (sheets: ReadSheet[]) =>
  texts(sheets)
    .flat()
    .filter((t) => t.startsWith(mark));
/** The counts of the "By stage" table: the numbers of its two-cell rows. */
const counts = (sheets: ReadSheet[]) =>
  sheets
    .filter((s) => s.name === 'By stage')
    .flatMap((s) => [...s.rows.values()])
    .flatMap((row) => [...row.values()].filter((c) => c.t === 'n').map((c) => Number(c.v)));

describe('a report file holds only what the person may export', () => {
  it('a role without an export rule exports the rows and figures it reads', async () => {
    const sheets = await sheetsAs(ws.members.viewer.userId);
    expect(names(sheets)).toEqual([`${mark} a won`, `${mark} b lead`, `${mark} c won`]);
    expect(counts(sheets).sort()).toContain(1);
    expect(counts(sheets)).toContain(2);
  });

  it('leaves records out of the rows and the figures that are read but not exportable', async () => {
    const { userId } = ws.members.limited;
    // They read all three.
    const reader = await accessOf(ws, userId);
    expect((await reader.store.list({ typeId: DEAL, filter: mine as never })).rows).toHaveLength(3);
    const sheets = await sheetsAs(userId);
    expect(names(sheets)).toEqual([`${mark} a won`, `${mark} c won`]);
    expect(counts(sheets)).toContain(2);
    expect(counts(sheets)).not.toContain(1);
    expect(counts(sheets)).not.toContain(3);
  });

  it('gives no row and no figure of a type the person may export nothing of', async () => {
    const sheets = await sheetsAs(ws.members.sales.userId);
    expect(names(sheets)).toEqual([]);
    expect(counts(sheets)).toEqual([]);
  });

  it('holds for a PDF too', async () => {
    const row = await requestReport(ws, ws.members.limited.userId, { pageId: PAGE });
    const before = readFakePdfs().length;
    await exportReport(ws.db, { outputId: row.id });
    const html = readFakePdfs()
      .slice(before)
      .map((p) => p.html)
      .join('\n');
    expect(html).toContain(`${mark} a won`);
    expect(html).toContain(`${mark} c won`);
    expect(html).not.toContain(`${mark} b lead`);
  });
});
