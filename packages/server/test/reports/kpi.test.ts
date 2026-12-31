// KPI KB2 (docs/design/part-10.md section 9, step T10BS14): a spreadsheet export of a report page
// with a `report.list` over a type of 10,050 records and a `report.table` whose total row is one
// ungrouped `count`. Three exports go through the procedure `reports.export` (as a signed-in
// member, through the app) and the job (`runJobsUntilIdle`, as KA1 does), each one timed from
// the claim of its row to `done`: the clock starts when the worker runs and stops when the row
// reads `done` (the row's own `started_at` and `finished_at` are noted in `detail`). `value` is
// the slowest of the three and is at most 15,000 ms (one job run).
//
// Each file holds exactly 10,000 list rows with the notice `reports:notice.firstRows` (the list
// stops there), and the count of the table's total row is 10,050, not capped at 10,000 (the
// loader's `exactCount` for report needs). The reading goes to `.tmp/report-kpi/KB2.json` as
// `{ value, target, pass, runs, detail }` only after those assertions hold, so a wrong file leaves
// no reading; the test fails when `pass` is false.
// Skipped unless `KB2_RUN` is set, so `pnpm verify` does not measure:
//   KB2_RUN=1 pnpm test packages/server/test/reports/kpi.test.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { grantFeatures, type PrintWorkspace, printWorkspace } from '../print/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import {
  BULK_NAME,
  BULK_READER,
  BULK_TYPE,
  block,
  bulkRows,
  REPORT_FEATURES,
  type ReadSheet,
  readXlsx,
  reportEnv,
  reportObjects,
  reportPage,
  rowTexts,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  resetJobs();
  configureJobs({});
});

/** How many exports are measured. */
export const KB2_RUNS = 3;
/** The most the slowest export may take (one job run), in milliseconds. */
export const KB2_TARGET_MS = 15_000;
/** The records of the type: 50 more than the list's cap of 10,000 rows. */
const RECORDS = 10_050;
const LIST_ROWS = 10_000;

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');
const stubEnv = reportEnv();
const KPI_PAGE = newId();
const LIST_TITLE = 'KB2 list';
const TABLE_TITLE = 'KB2 count';

/** The page: the list, a table whose total row is one ungrouped count, and the export block. */
const kpiPage = reportPage(KPI_PAGE, 'x_report_kb2', 'KB2 report', [
  block('report.list', { typeId: BULK_TYPE, title: { en: LIST_TITLE }, columns: [BULK_NAME] }),
  block('report.table', {
    typeId: BULK_TYPE,
    title: { en: TABLE_TITLE },
    groupBy: { field: 'ownerId' },
    measures: [{ key: 'n', fn: 'count' }],
    totalRow: true,
  }),
  block('report.export', { formats: ['xlsx'] }),
]);

const sheetNamed = (sheets: ReadSheet[], name: string): ReadSheet => {
  const found = sheets.find((s) => s.name === name);
  if (!found) throw new Error(`no sheet ${name}: ${sheets.map((s) => s.name).join(', ')}`);
  return found;
};

describe.skipIf(!process.env.KB2_RUN)('KB2: a 10,000-row spreadsheet export', () => {
  let ws: PrintWorkspace;
  let app: ReturnType<typeof testApp>;

  beforeAll(async () => {
    stubEnv();
    resetJobs();
    registerServerJobs();
    ws = await printWorkspace([...reportObjects(), kpiPage]);
    await grantFeatures(ws.tenantId, REPORT_FEATURES);
    await setUserRoles(
      ws.db,
      { userId: null, staffId: null, requestId: 'kb2-seed' },
      ws.members.admin.userId,
      [ROLE_IDS.admin, BULK_READER],
    );
    await bulkRows(ws.tenantId, RECORDS);
    app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    // The workspace's own jobs (made while it was set up) run before the measurement.
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  }, 300_000);

  afterAll(async () => {
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
    });
    resetJobs();
    vi.unstubAllEnvs();
  }, 60_000);

  it('exports 10,050 records as a spreadsheet of 10,000 list rows in under 15,000 ms of one job run', async () => {
    const admin = ws.members.admin;
    const runs: number[] = [];
    const spans: (number | null)[] = [];
    for (let n = 0; n < KB2_RUNS; n++) {
      const asked = await callAs(
        app,
        { host: ws.host, cookie: admin.session.cookie },
        'reports.export',
        { pageId: KPI_PAGE, vars: {}, format: 'xlsx' },
      );
      expect(asked.status, JSON.stringify(asked.data)).toBe(200);
      const outputId = (asked.data as { outputId: string }).outputId;
      const queued = await readOutput(ws.db, outputId);
      expect(queued?.state).toBe('queued');
      const started = performance.now();
      await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
      const row = await readOutput(ws.db, outputId);
      runs.push(Math.round(performance.now() - started));
      expect(row?.state, row?.error ?? 'no row').toBe('done');
      expect(row?.fileId).toBeTruthy();
      spans.push(
        row?.startedAt && row.finishedAt
          ? Date.parse(row.finishedAt) - Date.parse(row.startedAt)
          : null,
      );

      // The file: exactly 10,000 list rows and the line that says the list stopped there.
      expect(row?.notices).toContainEqual({ key: 'reports:notice.firstRows', count: 1 });
      const bytes = await objectStore()?.read({
        tenantId: ws.tenantId,
        fileId: row?.fileId as string,
      });
      expect(bytes, 'no file in the store').toBeTruthy();
      const { sheets } = readXlsx(bytes as Uint8Array);
      const list = sheetNamed(sheets, LIST_TITLE);
      const rows = [...list.rows.entries()].filter(([r]) => r > 1);
      const data = rows.filter(([, cells]) => /^Row \d{5}$/.test(cells.get('A')?.v ?? ''));
      expect(data).toHaveLength(LIST_ROWS);
      const last = rows[rows.length - 1]?.[1].get('A')?.v ?? '';
      expect(last).toMatch(/^First 10,?000 rows$/);
      // The table's one ungrouped count is the real 10,050, not the cap of 10,000.
      const table = sheetNamed(sheets, TABLE_TITLE);
      const total = [...table.rows.keys()]
        .map((r) => rowTexts(table, r))
        .filter((texts) => texts.includes(String(RECORDS)));
      expect(
        total.length,
        JSON.stringify([...table.rows.keys()].map((r) => rowTexts(table, r))),
      ).toBeGreaterThan(0);
      for (const texts of [...table.rows.keys()].map((r) => rowTexts(table, r))) {
        expect(texts).not.toContain('10000');
      }
    }
    expect(runs).toHaveLength(KB2_RUNS);
    const value = Math.max(...runs);
    const reading = {
      value,
      target: `< ${KB2_TARGET_MS} ms`,
      pass: value < KB2_TARGET_MS,
      runs,
      detail: [
        `${RECORDS} records, ${LIST_ROWS} list rows with notice reports:notice.firstRows`,
        `table count ${RECORDS} (exact, not capped)`,
        'format xlsx',
        'clock from the worker run that claims the row to the row read as done',
        `row spans (started_at to finished_at) ${spans.join(', ')} ms`,
      ].join('; '),
    };
    const dir = join(repoRoot, '.tmp', 'report-kpi');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'KB2.json'), `${JSON.stringify(reading, null, 2)}\n`);
    console.info(`KB2: slowest ${value} ms of ${runs.join(', ')} (target < ${KB2_TARGET_MS} ms)`);
    expect(reading.pass, `KB2 slowest ${value} ms`).toBe(true);
  }, 600_000);
});
