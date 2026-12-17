// The procedure `reports.export` (step T10BS05; docs/design/part-10.md 2.5, 2.6, 2.25 to 2.27 and
// 4.3), through the API of a CRM workspace with print templates and report pages
// (test/print/support.ts, test/reports/support.ts), `reports.pages` and `reports.export` granted:
// - the answer, the row (source `report`, the format, the variables, no type or record, the
//   person's `permissionsVersion`), the audit row and event `report.export_requested` and the job
//   `reports.export.<format>`; the job run end to end gives a `done` output whose file is of kind
//   `report_export`, downloadable through `print.outputDownload`, for both formats;
// - `vars`: only declared names, each of its type or null, at most 2,000 bytes as the column counts;
// - every refusal: `print_preview` under an honoured preview header, `print_unavailable` without
//   a renderer (PDF) or a file store, a time zone that is no IANA name, a page without report
//   blocks, out of reach or unknown (`NOT_FOUND`), `NOT_FOUND` without either feature key;
// - the limit of 10 shared with `print.render`, also for eleven calls at once;
// - a repeated `commandId`;
// - `REPORTS_EXPORT_REFUSALS` is exactly the refusals the handler gave in this file.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import {
  LOCAL_DOWNLOAD_PATH,
  objectStore,
  readLocalToken,
} from '../../src/adapters/object-store.ts';
import { permissionsVersion } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { REPORTS_EXPORT_REFUSALS } from '../../src/procedures/reports.ts';
import { testApp } from '../../src/testing.ts';
import {
  accessOf,
  grantFeatures,
  inTenant,
  type PrintWorkspace,
  printWorkspace,
  TEMPLATES,
} from '../print/support.ts';
import {
  block,
  fileRowOf,
  REPORT_FEATURES,
  REPORTS,
  readXlsx,
  reportEnv,
  reportObjects,
  setFeatures,
} from '../reports/support.ts';
import { DEAL, type Member, NAME, ROLE_IDS, STAGE } from './support.ts';

/** A seam of the object store: `missing` makes the server see none. */
const files = vi.hoisted(() => ({ missing: false }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return { ...real, objectStore: () => (files.missing ? null : real.objectStore()) };
});

/** A report page with a variable of each type and no page feature of its own. */
const TYPED = newId();
/** A report page for the role `admin` only. */
const ADMIN_REPORT = newId();

const table = () =>
  block('report.table', {
    typeId: DEAL,
    title: { en: 'By stage' },
    groupBy: { field: STAGE },
    measures: [{ key: 'n', fn: 'count' }],
  });

function extras(): ConfigObject[] {
  return [
    {
      id: TYPED,
      kind: 'page',
      key: 'x_report_typed',
      rev: 1,
      body: {
        title: { en: 'Typed report' },
        params: [],
        vars: [
          { name: 'label', type: 'text' },
          { name: 'n', type: 'number' },
          { name: 'flag', type: 'boolean' },
          { name: 'from', type: 'date' },
          { name: 'to', type: 'date' },
          { name: 'company', type: 'id' },
        ],
        root: block('stack', {}, [table(), block('report.export', { formats: ['pdf', 'xlsx'] })]),
      },
    } as ConfigObject,
    {
      id: ADMIN_REPORT,
      kind: 'page',
      key: 'x_report_admin',
      rev: 1,
      body: {
        title: { en: 'Admin report' },
        params: [],
        vars: [],
        feature: 'reports.pages',
        roles: [ROLE_IDS.admin],
        root: block('stack', {}, [table()]),
      },
    } as ConfigObject,
  ];
}

const PREVIEW = { 'x-config-preview': '1' };

let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let deal: RecordRow;
const stubEnv = reportEnv();

interface Answer<T = unknown> {
  status: number;
  data: T;
}
interface Issues {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

/** The refusals this file saw (`vars.<name>` written `vars.*`). */
const seen = new Set<string>();
const keyOf = (i: { path: string; code: string }) =>
  `${i.path.startsWith('vars.') ? 'vars.*' : i.path} ${i.code}`;

async function callWith<T>(
  a: ReturnType<typeof testApp>,
  m: Member,
  procedure: string,
  input?: unknown,
  headers: Record<string, string> = {},
): Promise<Answer<T>> {
  const res = await a.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: (body.json ?? body) as T };
}
const call = <T>(m: Member, procedure: string, input?: unknown, headers?: Record<string, string>) =>
  callWith<T>(app, m, procedure, input, headers);

interface ExportInput {
  pageId?: string;
  vars?: Record<string, unknown>;
  format?: 'pdf' | 'xlsx';
  lang?: string;
  timeZone?: string;
  commandId?: string;
}
const exportOf = (m: Member, input: ExportInput = {}, headers?: Record<string, string>) =>
  call<{ outputId: string }>(
    m,
    'reports.export',
    { pageId: REPORTS.main, vars: {}, format: 'xlsx', ...input },
    headers,
  );

/** The issues of a `VALIDATION` answer, noted in `seen`. */
const issuesOf = (a: Answer) => {
  expect(a.status, JSON.stringify(a.data)).toBe(422);
  expect((a.data as Issues).code).toBe('VALIDATION');
  const issues = (a.data as Issues).data?.issues ?? [];
  for (const i of issues) seen.add(keyOf(i));
  return issues;
};
const expectNotFound = (a: Answer) => {
  expect(a.status, JSON.stringify(a.data)).toBe(404);
};
const expectOk = (a: Answer<{ outputId: string }>) => {
  expect(a.status, JSON.stringify(a.data)).toBe(200);
  return a.data.outputId;
};

/** Runs the workspace's jobs as a worker that reads the roles each person holds now. */
const run = () => {
  resetLoaderCaches();
  return runJobsUntilIdle({ tenantIds: [ws.tenantId] });
};

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace([...reportObjects(), ...extras()]);
  await grantFeatures(ws.tenantId, REPORT_FEATURES);
  const as = await accessOf(ws, ws.members.admin.userId);
  deal = await as.store.create(DEAL, { values: { [NAME]: 'Report deal', [STAGE]: 'lead' } });
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}, 240_000);

beforeEach(() => {
  stubEnv();
  files.missing = false;
});
afterEach(async () => {
  // Every file asked for in a test is made before the next one, so no person nears the limit.
  stubEnv();
  files.missing = false;
  await run();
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

describe('reports.export', () => {
  it('creates the row, its audit and event, and queues the job; the job makes a report_export file to download', async () => {
    const admin = ws.members.admin;
    const vars = { from: '2026-01-01', to: '2026-12-31', owner: admin.userId };
    const id = expectOk(
      await exportOf(admin, { vars, format: 'xlsx', lang: 'ar-XB', timeZone: 'europe/paris' }),
    );
    expect(await readOutput(ws.db, id)).toMatchObject({
      userId: admin.userId,
      source: 'report',
      format: 'xlsx',
      pageId: REPORTS.main,
      typeId: null,
      recordId: null,
      lang: 'ar-XB',
      timeZone: 'Europe/Paris',
      vars,
      state: 'queued',
      permVersion: permissionsVersion([ROLE_IDS.admin], ws.version),
    });
    const ids = { outputId: id, pageId: REPORTS.main, format: 'xlsx' };
    const audit = await inTenant<{ detail: unknown; actor_user_id: string }>(
      ws.tenantId,
      `select detail, actor_user_id::text as actor_user_id from tenant.audit_log
        where tenant_id = $1::uuid and action = 'report.export_requested'
          and object_kind = 'print_output' and object_id = $2`,
      [ws.tenantId, id],
    );
    expect(audit).toEqual([{ detail: ids, actor_user_id: admin.userId }]);
    const events = await inTenant<{ topic: string; payload: unknown }>(
      ws.tenantId,
      `select topic, payload from tenant.outbox
        where tenant_id = $1::uuid and payload->>'outputId' = $2 order by topic`,
      [ws.tenantId, id],
    );
    expect(events.map((e) => e.topic)).toEqual([
      'job.reports.export.xlsx',
      'report.export_requested',
    ]);
    expect(events[1]?.payload).toEqual(ids);
    expect(events[0]?.payload).toMatchObject({ outputId: id });

    await run();
    const done = await readOutput(ws.db, id);
    expect(done?.state, done?.error ?? '').toBe('done');
    expect(await fileRowOf(ws, done?.fileId as string)).toMatchObject({
      kind: 'report_export',
      status: 'clean',
    });
    const bytes = await objectStore()?.read({
      tenantId: ws.tenantId,
      fileId: done?.fileId as string,
    });
    expect(readXlsx(bytes as Uint8Array).sheets.length).toBeGreaterThan(0);
    const download = await call<{ url: string }>(admin, 'print.outputDownload', { outputId: id });
    expect(download.status, JSON.stringify(download.data)).toBe(200);
    expect(download.data.url.startsWith(LOCAL_DOWNLOAD_PATH)).toBe(true);
    expect(
      readLocalToken(download.data.url.slice(LOCAL_DOWNLOAD_PATH.length), 'download'),
    ).toMatchObject({
      tenantId: ws.tenantId,
      fileId: done?.fileId,
    });
    // Nobody else gets it.
    expectNotFound(await call(ws.members.sales, 'print.outputDownload', { outputId: id }));
  });

  it('makes a PDF the same way', async () => {
    const admin = ws.members.admin;
    const id = expectOk(await exportOf(admin, { pageId: TYPED, format: 'pdf' }));
    const events = await inTenant<{ topic: string }>(
      ws.tenantId,
      `select topic from tenant.outbox where tenant_id = $1::uuid and payload->>'outputId' = $2
        order by topic`,
      [ws.tenantId, id],
    );
    expect(events.map((e) => e.topic)).toEqual([
      'job.reports.export.pdf',
      'report.export_requested',
    ]);
    await run();
    const done = await readOutput(ws.db, id);
    expect(done?.state, done?.error ?? '').toBe('done');
    expect(done?.format).toBe('pdf');
    expect(await fileRowOf(ws, done?.fileId as string)).toMatchObject({ kind: 'report_export' });
    const download = await call(admin, 'print.outputDownload', { outputId: id });
    expect(download.status, JSON.stringify(download.data)).toBe(200);
  });

  it('takes only the variables the page declares, each of its type or null, stored as values', async () => {
    const admin = ws.members.admin;
    const typedRows = () =>
      inTenant(
        ws.tenantId,
        `select 1 from tenant.print_outputs where tenant_id = $1::uuid and user_id = $2::uuid
            and page_id = $3::uuid and source = 'report'`,
        [ws.tenantId, admin.userId, TYPED],
      );
    const before = (await typedRows()).length;
    const wrong = await exportOf(admin, {
      pageId: TYPED,
      vars: {
        nope: 'x',
        label: 1,
        n: '1',
        flag: 'true',
        from: '2026-02-30',
        to: '2026-1-01',
        company: newId().toUpperCase(),
      },
    });
    expect(issuesOf(wrong)).toEqual(
      ['nope', 'label', 'n', 'flag', 'from', 'to', 'company'].map((name) => ({
        path: `vars.${name}`,
        code: 'invalid',
      })),
    );
    // Text PostgreSQL's `jsonb` cannot store (a NUL character, half of a surrogate pair) is no
    // text value: refused as the variable's, never a failed statement.
    expect(
      issuesOf(await exportOf(admin, { pageId: TYPED, vars: { label: 'a\u0000b', n: 1 } })),
    ).toEqual([{ path: 'vars.label', code: 'invalid' }]);
    expect(issuesOf(await exportOf(admin, { pageId: TYPED, vars: { label: 'a\ud800' } }))).toEqual([
      { path: 'vars.label', code: 'invalid' },
    ]);
    // A name of another page, a variable that is no id, a lone wrong value.
    expect(issuesOf(await exportOf(admin, { vars: { label: 'x' } }))).toEqual([
      { path: 'vars.label', code: 'invalid' },
    ]);
    expect(issuesOf(await exportOf(admin, { vars: { owner: 'me' } }))).toEqual([
      { path: 'vars.owner', code: 'invalid' },
    ]);
    const nulls = { label: null, n: null, flag: null, from: null, to: null, company: null };
    const empty = expectOk(await exportOf(admin, { pageId: TYPED, vars: nulls }));
    expect((await readOutput(ws.db, empty))?.vars).toEqual(nulls);
    const values = {
      label: 'Hello',
      n: 2.5,
      flag: true,
      from: '2024-02-29',
      to: '2026-12-31',
      company: deal.id,
    };
    const full = expectOk(await exportOf(admin, { pageId: TYPED, vars: values }));
    expect((await readOutput(ws.db, full))?.vars).toEqual(values);
    // Nothing of the refused calls was written: the two accepted calls made two rows.
    expect(await typedRows()).toHaveLength(before + 2);
  });

  it('refuses variables over 2,000 bytes as the column counts them', async () => {
    const admin = ws.members.admin;
    // `{"label": "<L>"}` is 13 + L bytes once stored, one more than `JSON.stringify` counts.
    expectOk(await exportOf(admin, { pageId: TYPED, vars: { label: 'x'.repeat(1987) } }));
    expect(
      issuesOf(await exportOf(admin, { pageId: TYPED, vars: { label: 'x'.repeat(1988) } })),
    ).toEqual([{ path: 'vars', code: 'too_large' }]);
    expect(
      issuesOf(await exportOf(admin, { pageId: TYPED, vars: { label: 'x'.repeat(5000) } })),
    ).toEqual([{ path: 'vars', code: 'too_large' }]);
  });

  it('is NOT_FOUND for a page without report blocks, out of reach or unknown', async () => {
    expectNotFound(await exportOf(ws.members.admin, { pageId: REPORTS.plain }));
    expectNotFound(await exportOf(ws.members.admin, { pageId: TEMPLATES.deal }));
    expectNotFound(await exportOf(ws.members.admin, { pageId: newId() }));
    expectNotFound(await exportOf(ws.members.admin, { pageId: 'not-an-id' }));
    expectNotFound(await exportOf(ws.members.sales, { pageId: ADMIN_REPORT }));
    // Control: the page of the role admin, for the admin.
    expectOk(await exportOf(ws.members.admin, { pageId: ADMIN_REPORT }));
  });

  it('is NOT_FOUND while the tenant lacks reports.export or reports.pages', async () => {
    for (const key of ['reports.export', 'reports.pages']) {
      await setFeatures(ws.tenantId, { [key]: false });
      resetLoaderCaches();
      const off = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      for (const pageId of [REPORTS.main, TYPED]) {
        const res = await callWith(off, ws.members.admin, 'reports.export', {
          pageId,
          vars: {},
          format: 'xlsx',
        });
        expect(res.status, `${key} ${pageId}: ${JSON.stringify(res.data)}`).toBe(404);
      }
      await setFeatures(ws.tenantId, { [key]: true });
      resetLoaderCaches();
    }
    const on = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const res = await callWith<{ outputId: string }>(on, ws.members.admin, 'reports.export', {
      pageId: TYPED,
      vars: {},
      format: 'xlsx',
    });
    expectOk(res);
  });

  it('is refused under an honoured preview header, and not for a header that is ignored', async () => {
    for (const value of ['1', 'live']) {
      const refused = await exportOf(ws.members.admin, {}, { 'x-config-preview': value });
      expect(issuesOf(refused)).toEqual([{ path: 'pageId', code: 'print_preview' }]);
    }
    // The sales member holds no builder permission: the header is ignored.
    expectOk(await exportOf(ws.members.sales, {}, PREVIEW));
  });

  it('is print_unavailable without a renderer for a PDF, and without a file store for either', async () => {
    const admin = ws.members.admin;
    vi.stubEnv('PDF_RENDERER_URL', 'not-an-address');
    expect(issuesOf(await exportOf(admin, { format: 'pdf' }))).toEqual([
      { path: 'pageId', code: 'print_unavailable' },
    ]);
    // A spreadsheet needs no renderer.
    expectOk(await exportOf(admin, { format: 'xlsx' }));
    vi.stubEnv('PDF_RENDERER_URL', '');
    files.missing = true;
    for (const format of ['pdf', 'xlsx'] as const) {
      expect(issuesOf(await exportOf(admin, { format }))).toEqual([
        { path: 'pageId', code: 'print_unavailable' },
      ]);
    }
  });

  it('refuses a time zone that is no IANA name, and exports in English for any other language', async () => {
    expect(issuesOf(await exportOf(ws.members.admin, { timeZone: 'Nowhere/Land' }))).toEqual([
      { path: 'timeZone', code: 'invalid' },
    ]);
    const id = expectOk(await exportOf(ws.members.admin, { lang: 'fr' }));
    expect(await readOutput(ws.db, id)).toMatchObject({ lang: 'en', timeZone: 'UTC' });
  });

  it('answers the first output for a repeated commandId, and refuses the id for another request', async () => {
    const admin = ws.members.admin;
    const commandId = newId();
    const mainRows = () =>
      inTenant(
        ws.tenantId,
        `select 1 from tenant.print_outputs where tenant_id = $1::uuid and user_id = $2::uuid
            and page_id = $3::uuid`,
        [ws.tenantId, admin.userId, REPORTS.main],
      );
    const before = (await mainRows()).length;
    const first = expectOk(await exportOf(admin, { commandId }));
    const again = expectOk(await exportOf(admin, { commandId }));
    expect(again).toBe(first);
    const audits = await inTenant(
      ws.tenantId,
      `select 1 from tenant.audit_log where tenant_id = $1::uuid
          and action = 'report.export_requested' and detail->>'outputId' = $2`,
      [ws.tenantId, first],
    );
    expect(audits).toHaveLength(1);
    expect(await mainRows()).toHaveLength(before + 1);
    expect(issuesOf(await exportOf(admin, { commandId, format: 'pdf' }))).toEqual([
      { path: 'commandId', code: 'key_reused' },
    ]);
    expect(issuesOf(await exportOf(admin, { commandId, pageId: TYPED }))).toEqual([
      { path: 'commandId', code: 'key_reused' },
    ]);
    expect(issuesOf(await exportOf(admin, { commandId: 'not-a-uuid' }))).toEqual([
      { path: 'commandId', code: 'invalid_format' },
    ]);
  });

  it('shares the limit of 10 with print.render, also for eleven calls at once', async () => {
    const viewer = ws.members.viewer;
    const answers = await Promise.all(Array.from({ length: 11 }, () => exportOf(viewer)));
    const ok = answers.filter((a) => a.status === 200);
    const refused = answers.filter((a) => a.status !== 200);
    expect(ok).toHaveLength(10);
    expect(refused).toHaveLength(1);
    expect(issuesOf(refused[0] as Answer)).toEqual([{ path: 'pageId', code: 'too_many' }]);
    expect(new Set(ok.map((a) => a.data.outputId)).size).toBe(10);
    // A print counts with them.
    const doc = { pageId: TEMPLATES.deal, recordId: deal.id };
    expect(issuesOf(await call(viewer, 'print.render', doc))).toEqual([
      { path: 'pageId', code: 'too_many' },
    ]);
    // Another person is not limited by them.
    expectOk(await exportOf(ws.members.sales));
    await run();
    // Prints and exports at once: exactly ten of eleven pass.
    const mixed = await Promise.all([
      ...Array.from({ length: 6 }, () => call<{ outputId: string }>(viewer, 'print.render', doc)),
      ...Array.from({ length: 5 }, () => exportOf(viewer)),
    ]);
    expect(mixed.filter((a) => a.status === 200)).toHaveLength(10);
    const left = mixed.filter((a) => a.status !== 200);
    expect(left).toHaveLength(1);
    expect(issuesOf(left[0] as Answer)).toEqual([{ path: 'pageId', code: 'too_many' }]);
  }, 120_000);

  it('lists in REPORTS_EXPORT_REFUSALS exactly the refusals the handler gave', () => {
    expect([...seen].sort()).toEqual(REPORTS_EXPORT_REFUSALS.map(keyOf).sort());
  });
});
