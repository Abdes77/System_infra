// KPI KA1 (docs/design/part-10.md section 9, step T10AS12): from `print.render` (the procedure,
// through the app as a signed-in member) to the output `done`, for a sample template: a
// `print.document` with a title, `print.fields` of five fields, a `print.lines` of 20 rows and a
// footer `print.pageNumber`. Ten renders, each timed from the call to the row read back `done`
// after the worker ran in the test (`runJobsUntilIdle`) with the renderer of the environment (the
// fake unless `PDF_RENDERER_URL` names one). The p95 of the ten (nearest rank: the slowest) is at
// most 5,000 ms. The reading goes to `.tmp/print-kpi/KA1.json`, or `KA1-standin.json` when
// `PDF_RENDERER_URL` is an http(s) address (the stand-in measured by T10AS14), as
// `{ value, target, pass, runs }`; the test fails when `pass` is false.
// Skipped unless `KA1_RUN` is set, so `pnpm verify` does not measure:
//   KA1_RUN=1 pnpm test packages/server/test/print/kpi.test.ts
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { AMOUNT, DEAL, NAME, objectOf, PROBABILITY, STAGE } from '../procedures/support.ts';
import {
  accessOf,
  dealField,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** How many renders are measured. */
export const KA1_RUNS = 10;
/** The most the p95 of the renders may take, in milliseconds. */
export const KA1_TARGET_MS = 5000;
/** The rows of the sample's `print.lines`. */
const LINES = 20;

const repoRoot = join(import.meta.dirname, '..', '..', '..', '..');
const EXPECTED_CLOSE = objectOf('field', 'expected_close', DEAL).id;
/** A reference of deals to their parent deal: the lines of the sample are its child deals. */
const PARENT = newId();
const SAMPLE = newId();

/** The sample: a title, five fields, 20 lines and a page number in the footer. */
const sample = printBlock(
  'print.document',
  { typeId: DEAL },
  {
    header: [],
    body: [
      printBlock('print.text', { text: { en: 'Quote {= name }' }, style: 'title' }),
      printBlock('print.fields', {
        fields: [
          { fieldId: NAME },
          { fieldId: STAGE },
          { fieldId: AMOUNT },
          { fieldId: PROBABILITY },
          { fieldId: EXPECTED_CLOSE },
        ],
        columns: 2,
      }),
      printBlock('print.lines', {
        typeId: DEAL,
        refFieldId: PARENT,
        columns: [
          { key: 'name', fieldId: NAME },
          { key: 'stage', fieldId: STAGE },
          { key: 'amount', fieldId: AMOUNT, align: 'end' },
        ],
        sort: [{ field: NAME, dir: 'asc' }],
        totals: [{ columnKey: 'amount', label: { en: 'Total' } }],
        maxRows: LINES,
      }),
    ],
    footer: [printBlock('print.pageNumber', {})],
  },
);

/** The 95th percentile of `samples` (nearest rank). */
export function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}

/** Whether the renderer of the environment is one reached over HTTP (the stand-in). */
const standIn = (): boolean => /^https?:\/\//i.test((process.env.PDF_RENDERER_URL ?? '').trim());

describe.skipIf(!process.env.KA1_RUN)('KA1: print.render to done', () => {
  let ws: PrintWorkspace;
  let app: ReturnType<typeof testApp>;
  let parent: RecordRow;

  beforeAll(async () => {
    // The files and the fake renderer's copies stay in folders of their own.
    process.env.FILES_DIR = mkdtempSync(join(tmpdir(), 'ka1-objects-'));
    process.env.FAKE_PDF_DIR = mkdtempSync(join(tmpdir(), 'ka1-pdf-'));
    resetJobs();
    registerServerJobs();
    ws = await printWorkspace([
      dealField(PARENT, 'x_ka1_parent', {
        type: 'reference',
        targetTypeId: DEAL,
        onDelete: 'clear',
      }),
      pageWithRoot(SAMPLE, 'x_ka1_sample', sample, 'KA1 quote'),
    ]);
    const admin = await accessOf(ws, ws.members.admin.userId);
    parent = await admin.store.create(DEAL, {
      values: {
        [NAME]: 'KA1 quote',
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 1234500, currency: 'EUR' },
        [PROBABILITY]: 40,
        [EXPECTED_CLOSE]: '2027-03-31',
      },
    });
    for (let n = 1; n <= LINES; n++) {
      await admin.store.create(DEAL, {
        values: {
          [NAME]: `KA1 line ${String(n).padStart(2, '0')}`,
          [STAGE]: 'lead',
          [AMOUNT]: { amount: n * 10000, currency: 'EUR' },
          [PARENT]: parent.id,
        },
      });
    }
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
  }, 60_000);

  it('renders the sample from print.render to done in at most 5,000 ms at p95 of 10 runs', async () => {
    const admin = ws.members.admin;
    // The sample is what it says: the title, the five fields, 20 lines and the page number.
    const preview = await callAs(
      app,
      { host: ws.host, cookie: admin.session.cookie },
      'print.preview',
      { pageId: SAMPLE, recordId: parent.id },
    );
    expect(preview.status, JSON.stringify(preview.data)).toBe(200);
    const doc = preview.data as { html: string; footerHtml: string | null };
    expect(doc.html).toContain('Quote KA1 quote');
    expect(doc.html).toContain('12,345.00');
    for (let n = 1; n <= LINES; n++) {
      expect(doc.html).toContain(`KA1 line ${String(n).padStart(2, '0')}`);
    }
    expect(doc.footerHtml).toContain('pageNumber');
    const runs: number[] = [];
    for (let n = 0; n < KA1_RUNS; n++) {
      const started = performance.now();
      const asked = await callAs(
        app,
        { host: ws.host, cookie: admin.session.cookie },
        'print.render',
        { pageId: SAMPLE, recordId: parent.id },
      );
      expect(asked.status, JSON.stringify(asked.data)).toBe(200);
      const outputId = (asked.data as { outputId: string }).outputId;
      await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
      const row = await readOutput(ws.db, outputId);
      runs.push(Math.round(performance.now() - started));
      expect(row?.state, row?.error ?? 'no row').toBe('done');
      expect(row?.size ?? 0).toBeGreaterThan(0);
    }
    expect(runs).toHaveLength(KA1_RUNS);
    const value = p95(runs);
    const reading = { value, target: `<= ${KA1_TARGET_MS} ms`, pass: value <= KA1_TARGET_MS, runs };
    const dir = join(repoRoot, '.tmp', 'print-kpi');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, standIn() ? 'KA1-standin.json' : 'KA1.json');
    writeFileSync(file, `${JSON.stringify(reading, null, 2)}\n`);
    console.info(`KA1: p95 ${value} ms of ${runs.join(', ')} (target <= ${KA1_TARGET_MS} ms)`);
    expect(reading.pass, `KA1 p95 ${value} ms`).toBe(true);
  }, 600_000);
});
