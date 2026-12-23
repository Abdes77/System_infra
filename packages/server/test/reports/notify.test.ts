// The jobs `reports.export.pdf` and `reports.export.xlsx` and their notifications (step T10BS04;
// design part 10, 2.25, 2.27, 4.3 "Server"), run through `registerServerJobs()` and
// `runJobsUntilIdle`. A queued report output becomes `done` with its file (kind `report_export`),
// the audit and the event `report.exported`, and the notification `report.ready` to the person who
// asked only, written in the change that marks the file done (same transaction time; none when
// that change rolls back). A failure fails the row and sends `report.failed` in the same change; a
// second run of a done row sends nothing. When `reports.export` is off, the run is skipped and
// nothing is made.
import { Buffer } from 'node:buffer';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { enqueueJob, jobByName } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { PdfRendererError } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  REPORT_FAIL_AT_ONCE,
  REPORT_FAILURE_CODES,
  REPORTS_EXPORT_PDF_JOB,
  REPORTS_EXPORT_XLSX_JOB,
} from '../../src/jobs/reports-export.ts';
import { getKind } from '../../src/notifications/kinds.ts';
import { createOutput, type OutputRow, readOutput } from '../../src/print/outputs.ts';
import { accessOf, inTenant, type PrintWorkspace } from '../print/support.ts';
import {
  DEAL,
  exportWorkspace,
  fileRowOf,
  finishedAt,
  inChange,
  jobOf,
  MARK,
  NAME,
  notificationsOf,
  queueAgain,
  type ReportRequest,
  reportEnv,
  requestReport,
  STAGE,
  setFeatures,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** Seams: the renderer may fail; `notify` of `report.ready` may throw after it wrote its row. */
const seam = vi.hoisted(() => ({
  render: null as null | (() => Error),
  renders: 0,
  breakReady: false,
}));

vi.mock('../../src/adapters/pdf.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/pdf.ts')>();
  return {
    ...real,
    renderPdf: async (...args: Parameters<typeof real.renderPdf>) => {
      seam.renders += 1;
      if (seam.render) throw seam.render();
      return real.renderPdf(...args);
    },
  };
});

vi.mock('../../src/notifications/notify.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/notify.ts')>();
  return {
    ...real,
    notify: async (...args: Parameters<typeof real.notify>) => {
      const result = await real.notify(...args);
      if (seam.breakReady && args[1].kind === 'report.ready') {
        throw new Error('the change breaks after notify');
      }
      return result;
    },
  };
});

const stubEnv = reportEnv();
let ws: PrintWorkspace;

const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const exportsOf = (ran: RanJob[]) =>
  ran
    .filter((r) => r.job === REPORTS_EXPORT_PDF_JOB || r.job === REPORTS_EXPORT_XLSX_JOB)
    .map((r) => r.outcome);

const request = (userId: string, more: ReportRequest = {}) =>
  requestReport(ws, userId, { queue: true, ...more });

const rowOf = async (id: string): Promise<OutputRow> => {
  const row = await readOutput(ws.db, id);
  if (!row) throw new Error('no output row');
  return row;
};

/** The notifications of `kind` about the output `outputId`. */
const toldAbout = async (kind: string, outputId: string) =>
  (await notificationsOf(ws, kind)).filter(
    (n) => (n.subject as { outputId?: string }).outputId === outputId,
  );

const auditOf = (outputId: string, action: string) =>
  inTenant<{ detail: unknown; actor_user_id: string | null }>(
    ws.tenantId,
    `select detail, actor_user_id::text as actor_user_id from tenant.audit_log
      where tenant_id = $1::uuid and action = $2 and object_kind = 'print_output'
        and object_id = $3`,
    [ws.tenantId, action, outputId],
  );

const eventsOf = (outputId: string, topic: string) =>
  inTenant<{ payload: unknown }>(
    ws.tenantId,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = $2 and payload->>'outputId' = $3`,
    [ws.tenantId, topic, outputId],
  );

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await exportWorkspace();
  const admin = await accessOf(ws, ws.members.admin.userId);
  await admin.store.create(DEAL, { values: { [NAME]: `${MARK} Notify`, [STAGE]: 'lead' } });
  // The jobs of the setup (the records' events) run before the cases count runs.
  await run();
}, 240_000);

beforeEach(() => {
  stubEnv();
  seam.render = null;
  seam.renders = 0;
  seam.breakReady = false;
});
afterEach(() => vi.unstubAllEnvs());

afterAll(async () => {
  seam.render = null;
  seam.breakReady = false;
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

describe('the registration', () => {
  it('puts reports.export.pdf on queue pdf and .xlsx on bulk, both of reports.export', () => {
    expect(jobByName('reports.export.pdf')).toMatchObject({
      queue: 'pdf',
      feature: 'reports.export',
    });
    expect(jobByName('reports.export.xlsx')).toMatchObject({
      queue: 'bulk',
      feature: 'reports.export',
    });
  });

  it('defines report.ready and report.failed: inbox on, e-mail and push off, a link to /outputs', () => {
    for (const key of ['report.ready', 'report.failed']) {
      const kind = getKind(key);
      expect(kind).toMatchObject({
        feature: 'reports.export',
        defaults: { inbox: true, email: 'off', push: false },
        titleKey: `${key}.title`,
      });
      expect(kind?.link?.({ id: 'x', kind: key, typeId: null, recordId: null, subject: {} })).toBe(
        '/outputs',
      );
    }
  });

  it('lists every code a report row can fail with', () => {
    expect([...REPORT_FAILURE_CODES].sort()).toEqual(
      [
        ...REPORT_FAIL_AT_ONCE,
        'renderer_failed',
        'renderer_timeout',
        'print_failed',
        'print_timeout',
      ].sort(),
    );
    expect(REPORT_FAILURE_CODES).toEqual(
      expect.arrayContaining(['report_too_large', 'report_feature_off', 'print_member_missing']),
    );
  });
});

describe('the jobs: made, then told', () => {
  it('makes the PDF as the person and tells only them, in the change that marks it done', async () => {
    const sales = ws.members.sales.userId;
    const row = await request(sales);
    expect(exportsOf(await run())).toEqual(['done']);
    const done = await rowOf(row.id);
    expect(done).toMatchObject({ state: 'done', error: null, userId: sales });
    const fileId = done.fileId as string;
    const bytes = (await objectStore()?.read({ tenantId: ws.tenantId, fileId })) as Uint8Array;
    expect(Buffer.from(bytes.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    expect(await fileRowOf(ws, fileId)).toMatchObject({
      kind: 'report_export',
      name: `${fileId}.pdf`,
      content_type: 'application/pdf',
      size: bytes.byteLength,
      status: 'clean',
      uploaded_by: sales,
      deleted_at: null,
    });
    expect(await auditOf(row.id, 'report.exported')).toEqual([
      { detail: { outputId: row.id, format: 'pdf', bytes: bytes.byteLength }, actor_user_id: null },
    ]);
    expect(await eventsOf(row.id, 'report.exported')).toEqual([{ payload: { outputId: row.id } }]);
    const told = await toldAbout('report.ready', row.id);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      user_id: sales,
      subject: { outputId: row.id },
      dedupe_key: `output:${row.id}`,
    });
    // Written in the transaction that marked the output done: the same `now()`.
    expect(told[0]?.created_at.getTime()).toBe((await finishedAt(ws, row.id))?.getTime());
    expect(await toldAbout('report.failed', row.id)).toEqual([]);
  });

  it('makes the spreadsheet on its own job, kind report_export, named .xlsx', async () => {
    const admin = ws.members.admin.userId;
    const row = await request(admin, { format: 'xlsx' });
    expect(exportsOf(await run())).toEqual(['done']);
    const done = await rowOf(row.id);
    expect(done.state).toBe('done');
    expect(seam.renders).toBe(0);
    const fileId = done.fileId as string;
    expect(await fileRowOf(ws, fileId)).toMatchObject({
      kind: 'report_export',
      name: `${fileId}.xlsx`,
      content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    expect(done.notices).toEqual(
      expect.arrayContaining([{ key: 'reports:notice.leftOut', count: 1 }]),
    );
    expect((await toldAbout('report.ready', row.id)).map((n) => n.user_id)).toEqual([admin]);
  });

  it('sends nothing more on a second run of a done row', async () => {
    const row = await request(ws.members.admin.userId);
    expect(exportsOf(await run())).toEqual(['done']);
    const done = await rowOf(row.id);
    await queueAgain(ws, row);
    expect(exportsOf(await run())).toEqual(['done']);
    expect(await rowOf(row.id)).toEqual(done);
    expect(await toldAbout('report.ready', row.id)).toHaveLength(1);
    expect(await auditOf(row.id, 'report.exported')).toHaveLength(1);
    expect(seam.renders).toBe(1);
  });

  it('writes no notification when the change that marks the file done rolls back', async () => {
    const row = await request(ws.members.admin.userId);
    seam.breakReady = true;
    // pdf: three attempts, each change rolled back after `notify` wrote its row.
    expect(exportsOf(await run())).toEqual(['failed', 'failed', 'failed']);
    const failed = await rowOf(row.id);
    expect(failed).toMatchObject({ state: 'failed', error: 'print_failed' });
    expect(await toldAbout('report.ready', row.id)).toEqual([]);
    expect(await auditOf(row.id, 'report.exported')).toEqual([]);
    expect(await fileRowOf(ws, failed.fileId as string)).toBeNull();
    // The last attempt failed the row and told the person so.
    expect((await toldAbout('report.failed', row.id)).map((n) => n.user_id)).toEqual([
      ws.members.admin.userId,
    ]);
  });
});

describe('the jobs: failures', () => {
  it('fails at once with print_member_missing and sends report.failed in that change', async () => {
    const mover = ws.mover.userId;
    const row = await request(mover);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        mover,
      ]),
    );
    expect(exportsOf(await run())).toEqual(['done']);
    expect(await rowOf(row.id)).toMatchObject({ state: 'failed', error: 'print_member_missing' });
    expect(seam.renders).toBe(0);
    const told = await toldAbout('report.failed', row.id);
    expect(told.map((n) => n.user_id)).toEqual([mover]);
    expect(told[0]?.created_at.getTime()).toBe((await finishedAt(ws, row.id))?.getTime());
    expect(await auditOf(row.id, 'report.export_failed')).toEqual([
      {
        detail: { outputId: row.id, format: 'pdf', error: 'print_member_missing' },
        actor_user_id: null,
      },
    ]);
  });

  it('tries renderer_timeout again and fails the row with it on the last attempt', async () => {
    const row = await request(ws.members.admin.userId);
    seam.render = () => new PdfRendererError('renderer_timeout', 'no answer');
    expect(exportsOf(await run())).toEqual(['failed', 'failed', 'failed']);
    expect(seam.renders).toBe(3);
    expect(await rowOf(row.id)).toMatchObject({ state: 'failed', error: 'renderer_timeout' });
    expect(await toldAbout('report.failed', row.id)).toHaveLength(1);
  });

  it('fails at once with renderer_refused', async () => {
    const row = await request(ws.members.admin.userId);
    seam.render = () => new PdfRendererError('renderer_refused', 'the renderer answered 400');
    expect(exportsOf(await run())).toEqual(['done']);
    expect(seam.renders).toBe(1);
    expect(await rowOf(row.id)).toMatchObject({ state: 'failed', error: 'renderer_refused' });
  });

  it('fails at once with report_feature_off when the tenant lost reports.pages', async () => {
    const row = await request(ws.members.admin.userId, { format: 'xlsx' });
    await setFeatures(ws.tenantId, { 'reports.pages': false });
    try {
      expect(exportsOf(await run())).toEqual(['done']);
    } finally {
      await setFeatures(ws.tenantId, { 'reports.pages': true });
    }
    expect(await rowOf(row.id)).toMatchObject({ state: 'failed', error: 'report_feature_off' });
    expect(await toldAbout('report.failed', row.id)).toHaveLength(1);
  });

  it('skips the run when reports.export is off: nothing is made, nobody is told', async () => {
    const row = await request(ws.members.admin.userId);
    await setFeatures(ws.tenantId, { 'reports.export': false });
    try {
      expect(exportsOf(await run())).toEqual(['skipped']);
    } finally {
      await setFeatures(ws.tenantId, { 'reports.export': true });
    }
    const after = await rowOf(row.id);
    expect(after).toMatchObject({ state: 'queued', fileId: null, startedAt: null });
    expect(seam.renders).toBe(0);
    expect(await toldAbout('report.ready', row.id)).toEqual([]);
    expect(await toldAbout('report.failed', row.id)).toEqual([]);
    expect(await auditOf(row.id, 'report.export_started')).toEqual([]);
  });

  it("ends quietly for a print output, another format's job and an unknown id", async () => {
    const row = await requestReport(ws, ws.members.admin.userId, { format: 'xlsx' });
    // The pdf job of an xlsx row: nothing happens to it.
    await queueAgain(ws, { ...row, format: 'pdf' });
    expect(exportsOf(await run())).toEqual(['done']);
    expect(await rowOf(row.id)).toEqual(row);
    // A queued print output and an unknown id, on both report jobs: nothing happens.
    const print = await inChange(ws, (tx) =>
      createOutput(tx, {
        userId: ws.members.admin.userId,
        source: 'print',
        format: 'pdf',
        pageId: row.pageId,
        lang: 'en',
        permVersion: 1,
      }),
    );
    const unknown = newId();
    await inChange(ws, async (tx) => {
      for (const format of ['pdf', 'xlsx'] as const) {
        await enqueueJob(tx, jobOf(format), { outputId: print.id });
        await enqueueJob(tx, jobOf(format), { outputId: unknown });
      }
    });
    expect(exportsOf(await run())).toEqual(['done', 'done', 'done', 'done']);
    expect(await rowOf(print.id)).toEqual(print);
    expect(seam.renders).toBe(0);
    expect(await toldAbout('report.failed', print.id)).toEqual([]);
    expect(await auditOf(print.id, 'report.export_started')).toEqual([]);
  });
});
