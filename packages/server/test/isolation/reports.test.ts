// K1, report exports (docs/design/part-10.md section 5, T10B; steps T10BS05 and T10BS09). Attack
// case 3 (the jobs `reports.export.pdf` and `.xlsx`) runs the job registry's entries
// (test/isolation-jobs/reports.ts) for the world's tenant A beside B and a tenant C of its own:
// A's output is made (the control), B's output id and C's tenant id read and write nothing of B
// or C, and A's file holds nothing of B or C. The jobs the setup left due for A (about 60) run in
// `beforeAll`; case 3 checks what that run did to B and C.
// Case 1 runs on the isolation world (tenant A's owner with tenant B's report page, and A's own
// pages that hold no report block) and on a CRM workspace with report pages
// (test/print/support.ts, test/reports/support.ts), where a page is for the role admin only.
// Cases 2, 4 and 5 run on that workspace, with the world's tenants beside it as the other
// tenants: `vars` with a name the page does not declare and values of the wrong type are refused;
// with the world's tenant B's record ids the job runs and the file holds nothing of B (the ids are
// values the block's own filter compares, so they find nothing); the notification `report.ready`
// reaches the person who asked and nobody else, in the workspace or the world; `records.totals`
// with `thenBy` on a hidden field, a field of another type and without `groupBy` is refused as the
// design says. Each case has a control: the same call where it belongs works.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, getTenantDb, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { jobs as reportJobs } from '../isolation-jobs/reports.ts';
import type { JobCaseIds } from '../isolation-jobs/types.ts';
import {
  accessOf,
  grantFeatures,
  inTenant,
  type PrintWorkspace,
  printWorkspace,
} from '../print/support.ts';
import { COMPANY, DEAL, type Member, NAME, ROLE_IDS, STAGE } from '../procedures/support.ts';
import {
  block,
  COMPANY_NAME,
  DEAL_COMPANY,
  REPORT_FEATURES,
  readXlsx,
  reportObjects,
} from '../reports/support.ts';
import { type Answer, type CallOptions, callAs } from './api.ts';
import { casesEnded, it } from './cases.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  PLAN,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// The files and PDFs of this file stay in folders of their own.
process.env.FILES_DIR = mkdtempSync(join(tmpdir(), 'k1-reports-objects-'));
process.env.FAKE_PDF_DIR = mkdtempSync(join(tmpdir(), 'k1-reports-pdf-'));

/** A report page of deals of one company: variable `company` (an id), compared by the list's filter. */
const BY_COMPANY = newId();
/** A report page for the role `admin` only. */
const ADMIN_REPORT = newId();
/** Reads every deal; never sees the stage. */
const STAGE_HIDING = newId();
/** The name of the workspace's deal of its company. */
const A_DEAL = `K1 report deal ${newId().slice(-6)}`;

function extras(): ConfigObject[] {
  return [
    {
      id: BY_COMPANY,
      kind: 'page',
      key: 'x_k1_report_company',
      rev: 1,
      body: {
        title: { en: 'Deals of a company' },
        params: [],
        vars: [
          { name: 'company', type: 'id' },
          { name: 'label', type: 'text' },
        ],
        feature: 'reports.pages',
        root: block('stack', {}, [
          block('report.params', { items: [{ kind: 'record', var: 'company', typeId: COMPANY }] }),
          block('report.list', {
            typeId: DEAL,
            title: { en: 'Company deals' },
            filter: {
              v: 1,
              root: { op: 'eq', left: { field: DEAL_COMPANY }, right: { var: 'vars.company' } },
            },
            columns: [NAME],
          }),
          block('report.export', { formats: ['pdf', 'xlsx'] }),
        ]),
      },
    } as ConfigObject,
    {
      id: ADMIN_REPORT,
      kind: 'page',
      key: 'x_k1_report_admin',
      rev: 1,
      body: {
        title: { en: 'Admin report' },
        params: [],
        vars: [],
        feature: 'reports.pages',
        roles: [ROLE_IDS.admin],
        root: block('stack', {}, [
          block('report.table', {
            typeId: DEAL,
            groupBy: { field: STAGE },
            measures: [{ key: 'n', fn: 'count' }],
          }),
        ]),
      },
    } as ConfigObject,
    {
      id: STAGE_HIDING,
      kind: 'role',
      key: 'x_k1_report_stage_hiding',
      rev: 1,
      body: {
        name: { en: 'Stage hiding' },
        grants: {},
        rules: { [DEAL]: { read: { allow: true }, fields: { [STAGE]: 'hidden' } } },
      },
    } as ConfigObject,
  ];
}

const app = testApp();
let w: World;
let before: Record<string, string>;

let ws: PrintWorkspace;
let wsApp: ReturnType<typeof testApp>;
let company: RecordRow;

/** Tenant C of case 3: a tenant of its own whose subdomain (its mark) is in its name. */
let c: { tenantId: string; host: string; ownerId: string; sentinel: string };
/** Enough of a `Tenant` for `fingerprint`. */
const tenantC = () => ({ ids: { tenantId: c.tenantId, ownerId: c.ownerId } }) as unknown as Tenant;
let beforeC: Record<string, string>;
/** What the jobs the setup left due for A did when they ran, with B and C beside them (case 3). */
let backlogOfA: {
  ran: number;
  beyondA: RanJob[];
  changedOfB: string[];
  changedOfC: string[];
  printed: ReturnType<typeof readFakePdfs>;
};

/** The tenants made so far: `afterAll` clears their jobs, also when the setup failed half way. */
const made: string[] = [];

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  made.push(w.a.ids.tenantId, w.b.ids.tenantId);
  before = await fingerprint(w.b);

  const sentinel = `k1r${newId().replaceAll('-', '').slice(-10)}`;
  const ownerEmail = `owner.${sentinel}@example.test`;
  const seeded = await seedTenant({ subdomain: sentinel, plan: PLAN, users: [ownerEmail] });
  made.push(seeded.tenantId);
  c = {
    tenantId: seeded.tenantId,
    host: seeded.host,
    ownerId: seeded.users[ownerEmail] as string,
    sentinel,
  };
  beforeC = await fingerprint(tenantC());
  const ran = await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
  backlogOfA = {
    ran: ran.length,
    beyondA: ran.filter((r) => r.tenantId !== w.a.ids.tenantId),
    changedOfB: changed(before, await fingerprint(w.b)),
    changedOfC: changed(beforeC, await fingerprint(tenantC())),
    printed: readFakePdfs(),
  };

  ws = await printWorkspace([...reportObjects(), ...extras()]);
  made.push(ws.tenantId);
  await grantFeatures(ws.tenantId, REPORT_FEATURES);
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'k1-reports-seed' },
    ws.mover.userId,
    [STAGE_HIDING],
  );
  const as = await accessOf(ws, ws.members.admin.userId);
  company = await as.store.create(COMPANY, { values: { [COMPANY_NAME]: 'K1 report company' } });
  await as.store.create(DEAL, {
    values: { [NAME]: A_DEAL, [STAGE]: 'lead', [DEAL_COMPANY]: company.id },
  });
  wsApp = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  await runWs();
}, 300_000);

// No case leaves work to the next: first its own body ends (vitest does not stop a case that ran
// out of time), then the jobs it wrote and did not run are run.
afterEach(async () => {
  await casesEnded();
  resetLoaderCaches();
  await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId, ws.tenantId] });
}, 60_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [made]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [made]);
  });
  resetJobs();
}, 60_000);

const asA = (): CallOptions => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const shown = (answer: Answer) => JSON.stringify(answer.data);
const status = (answer: Answer, expected: number) => {
  expect(answer.status, shown(answer)).toBe(expected);
};
const issuesOf = (answer: Answer) => {
  status(answer, 422);
  return (answer.data as { data?: { issues?: unknown[] } }).data?.issues;
};
const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

/** A call in the workspace as `m`. */
const inWs = (m: Member, path: string, input?: unknown) =>
  callAs(wsApp, { host: ws.host, cookie: m.session.cookie }, path, input);
const exportIn = (m: Member, pageId: string, vars: Record<string, unknown> = {}) =>
  inWs(m, 'reports.export', { pageId, vars, format: 'xlsx' });
const outputIdOf = (answer: Answer) => {
  status(answer, 200);
  return (answer.data as { outputId: string }).outputId;
};
/** Runs the workspace's jobs as a worker that reads the roles each person holds now. */
const runWs = () => {
  resetLoaderCaches();
  return runJobsUntilIdle({ tenantIds: [ws.tenantId] });
};

/** Every cell text of the `done` spreadsheet of output `outputId`, sheet by sheet. */
async function sheetsOf(outputId: string): Promise<{ name: string; texts: string[] }[]> {
  const row = await readOutput(ws.db, outputId);
  expect(row?.state, row?.error ?? '').toBe('done');
  const bytes = await objectStore()?.read({ tenantId: ws.tenantId, fileId: row?.fileId as string });
  expect(bytes).toBeTruthy();
  return readXlsx(bytes as Uint8Array).sheets.map((s) => ({
    name: s.name,
    texts: [...s.rows.values()].flatMap((r) => [...r.values()].map((c) => c.v)),
  }));
}

/** The `report.ready` notifications of tenant `tenantId`, by person. */
const readyIn = (tenantId: string) =>
  inTenant<{ id: string; user_id: string; subject: unknown }>(
    tenantId,
    `select id::text as id, user_id::text as user_id, subject from tenant.notifications
      where tenant_id = $1::uuid and kind = 'report.ready' order by created_at`,
    [tenantId],
  );

describe('T10B: report exports', () => {
  it("T10B case 1: reports.export with a page of tenant B, a page without report blocks and a page the caller's roles do not reach is NOT_FOUND", async () => {
    const a = w.a.ids;
    const b = w.b.ids;
    const input = (pageId: string) => ({ pageId, vars: {}, format: 'xlsx' });
    // B's report page, from A.
    const ofB = await callAs(app, asA(), 'reports.export', input(b.reportPageId));
    status(ofB, 404);
    expect(leaksOf(ofB.data, w.b, [b.reportPageId])).toEqual([]);
    // A's own pages without a report block: a print template and a plain page.
    status(await callAs(app, asA(), 'reports.export', input(a.printPageId)), 404);
    status(await callAs(app, asA(), 'reports.export', input(a.pageId)), 404);
    // A page for the role admin, asked for by a member without it.
    status(await exportIn(ws.members.sales, ADMIN_REPORT), 404);
    // Controls: A's own report page; the admin's page for the admin.
    const own = await callAs(app, asA(), 'reports.export', input(a.reportPageId));
    status(own, 200);
    expect(leaksOf(own.data, w.b)).toEqual([]);
    status(await exportIn(ws.members.admin, ADMIN_REPORT), 200);
    await expectBUnchanged();
  });

  it("T10B case 2: vars with an undeclared name or a wrong type are refused; with B's record ids the job runs and the file holds nothing of B", async () => {
    const admin = ws.members.admin;
    expect(issuesOf(await exportIn(admin, BY_COMPANY, { nope: w.b.ids.recordId }))).toEqual([
      { path: 'vars.nope', code: 'invalid' },
    ]);
    expect(issuesOf(await exportIn(admin, BY_COMPANY, { company: 42 }))).toEqual([
      { path: 'vars.company', code: 'invalid' },
    ]);
    // A condition as an object is no value at all: the input schema refuses it.
    const object = await exportIn(admin, BY_COMPANY, { company: { op: 'true' } });
    expect(object.status, shown(object)).toBe(400);
    expect(issuesOf(await exportIn(admin, BY_COMPANY, { label: true }))).toEqual([
      { path: 'vars.label', code: 'invalid' },
    ]);
    // A condition written as a value is a string: stored as text, compared as a value.
    const condition = JSON.stringify({ op: 'true' });
    const asText = outputIdOf(await exportIn(admin, BY_COMPANY, { label: condition }));

    // B's record ids as values: the list compares them with A's deals' company and finds nothing.
    const sent = [w.b.ids.recordId, w.b.ids.spareRecordId];
    const ofB = outputIdOf(await exportIn(admin, BY_COMPANY, { company: sent[0] }));
    const ofB2 = outputIdOf(await exportIn(admin, BY_COMPANY, { company: sent[1] }));
    // Control: A's own company finds A's deal.
    const own = outputIdOf(await exportIn(admin, BY_COMPANY, { company: company.id }));
    await runWs();

    for (const id of [ofB, ofB2]) {
      const sheets = await sheetsOf(id);
      expect(leaksOf(sheets, w.b, sent)).toEqual([]);
      const all = sheets.flatMap((s) => s.texts).join('\n');
      expect(all).not.toContain(A_DEAL);
    }
    const ownSheets = await sheetsOf(own);
    expect(ownSheets.flatMap((s) => s.texts)).toContain(A_DEAL);
    expect(ownSheets.flatMap((s) => s.texts)).toContain('K1 report company');
    expect(leaksOf(ownSheets, w.b)).toEqual([]);
    // The text variable filters nothing: the list holds no deal (the company is unset).
    const textSheets = await sheetsOf(asText);
    expect(textSheets.flatMap((s) => s.texts)).not.toContain(A_DEAL);
    await expectBUnchanged();
  });

  it("T10B case 3: tenant job reports.export.pdf and tenant job reports.export.xlsx run for A: A's file is made and holds nothing of B or C; B's output id and C's tenant id read and write nothing of B or C", async () => {
    const ids: JobCaseIds = {
      a: w.a.ids,
      b: w.b.ids,
      // C has no invitation: the report jobs name only its tenant id.
      c: { ...c, subdomain: c.sentinel, invitationId: newId() },
    };
    const leaksOfC = (value: unknown) => {
      const text = JSON.stringify(value ?? null);
      return [c.sentinel, c.tenantId, c.ownerId].filter((mark) => text.includes(mark));
    };
    // The jobs the setup left due for A ran in A only and touched and printed nothing of B or C.
    expect(backlogOfA.ran).toBeGreaterThan(0);
    expect(backlogOfA.beyondA).toEqual([]);
    expect(backlogOfA.changedOfB, 'what of B the backlog of A changed').toEqual([]);
    expect(backlogOfA.changedOfC, 'what of C the backlog of A changed').toEqual([]);
    expect(leaksOf(backlogOfA.printed, w.b)).toEqual([]);
    expect(leaksOfC(backlogOfA.printed)).toEqual([]);
    const tenantA = w.a.ids.tenantId;
    const outputsOfB = async () =>
      Promise.all(
        [w.b.ids.reportPdfOutputId, w.b.ids.reportXlsxOutputId].map((id) =>
          readOutput(getTenantDb(w.b.ids.tenantId), id),
        ),
      );
    const bOutputs = await outputsOfB();
    expect(bOutputs.map((row) => row?.state)).toEqual(['queued', 'queued']);

    for (const [name, outputId] of [
      ['reports.export.pdf', w.a.ids.reportPdfOutputId],
      ['reports.export.xlsx', w.a.ids.reportXlsxOutputId],
    ] as const) {
      const entry = reportJobs[name];
      if (!entry?.produced) throw new Error(`no isolation entry of ${name}`);
      const was = { b: await fingerprint(w.b), c: await fingerprint(tenantC()) };
      expect((await readOutput(getTenantDb(tenantA), outputId))?.state).toBe('queued');
      // A's event, and the same event naming B's output and C's tenant id, written into A.
      const events = entry.events(ids);
      expect(events.map((e) => e.payload.outputId)).toEqual([
        outputId,
        name.endsWith('pdf') ? w.b.ids.reportPdfOutputId : w.b.ids.reportXlsxOutputId,
        c.tenantId,
      ]);
      for (const event of events) {
        await commitChange(getTenantDb(tenantA), {
          actor: { userId: null, staffId: null, requestId: newId() },
          action: 'k1reports.write',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async () => event.payload,
          audit: () => ({}),
          // The event itself is the change's event, written in A as the client role.
          events: (payload) => [{ topic: event.topic, payload: payload as { [k: string]: Json } }],
        });
      }
      resetLoaderCaches();
      const ran = await runJobsUntilIdle({ tenantIds: [tenantA] });
      expect(ran.filter((r) => r.tenantId !== tenantA)).toEqual([]);
      const runs = ran.filter((r) => r.job === name);
      // The three events: A's makes the file, B's and C's ids end quietly.
      expect(runs.map((r) => r.outcome)).toEqual(['done', 'done', 'done']);
      // Control: A's file is made (`produced` throws without it), as A's report.
      const produced = await entry.produced(ids);
      expect((await readOutput(getTenantDb(tenantA), outputId))?.state).toBe('done');
      expect(leaksOf(produced, w.b)).toEqual([]);
      expect(leaksOfC(produced)).toEqual([]);
      expect(changed(was.b, await fingerprint(w.b)), `what of B ${name} changed`).toEqual([]);
      expect(changed(was.c, await fingerprint(tenantC())), `what of C ${name} changed`).toEqual([]);
    }
    // B's outputs are as they were: queued, no file, not claimed by A's runs.
    expect(await outputsOfB()).toEqual(bOutputs);
    await expectBUnchanged();
    expect(changed(beforeC, await fingerprint(tenantC())), 'what of C changed').toEqual([]);
  });

  it('T10B case 4: the notification report.ready reaches only the person who asked: no other member of A, nobody in B', async () => {
    const workspaceBefore = await readyIn(ws.tenantId);
    const worldA = await readyIn(w.a.ids.tenantId);
    const worldB = await readyIn(w.b.ids.tenantId);
    const sales = ws.members.sales;
    const id = outputIdOf(await exportIn(sales, BY_COMPANY, { company: company.id }));
    await runWs();
    expect((await readOutput(ws.db, id))?.state).toBe('done');
    const added = (await readyIn(ws.tenantId)).slice(workspaceBefore.length);
    expect(added.map(({ user_id, subject }) => ({ user_id, subject }))).toEqual([
      { user_id: sales.userId, subject: { outputId: id } },
    ]);
    const notificationId = added[0]?.id as string;
    // Nobody else of the workspace has a notification of that output.
    const others = await inTenant(
      ws.tenantId,
      `select user_id::text from tenant.notifications
        where tenant_id = $1::uuid and subject->>'outputId' = $2 and user_id <> $3::uuid`,
      [ws.tenantId, id, sales.userId],
    );
    expect(others).toEqual([]);
    // Control: the person's own inbox lists it; another member's does not.
    const mine = await inWs(sales, 'notifications.list', {});
    status(mine, 200);
    expect(JSON.stringify(mine.data)).toContain(notificationId);
    const theirs = await inWs(ws.members.admin, 'notifications.list', {});
    status(theirs, 200);
    expect(JSON.stringify(theirs.data)).not.toContain(notificationId);
    // The tenants of the world got nothing.
    expect(await readyIn(w.a.ids.tenantId)).toEqual(worldA);
    expect(await readyIn(w.b.ids.tenantId)).toEqual(worldB);
    await expectBUnchanged();
  });

  it('T10B case 5: records.totals with thenBy on a hidden field, on a field of another type and without groupBy is refused', async () => {
    const totals = (m: Member, query: Record<string, unknown>) =>
      inWs(m, 'records.totals', { typeId: DEAL, measures: [{ fn: 'count' }], ...query });
    // The stage is hidden from the mover.
    expect(
      issuesOf(await totals(ws.mover, { groupBy: { field: NAME }, thenBy: { field: STAGE } })),
    ).toEqual([{ path: 'thenBy', code: 'unknown_field' }]);
    // The name of a company is no field of deals.
    expect(
      issuesOf(
        await totals(ws.members.admin, {
          groupBy: { field: STAGE },
          thenBy: { field: COMPANY_NAME },
        }),
      ),
    ).toEqual([{ path: 'thenBy', code: 'unknown_field' }]);
    // No groupBy.
    expect(issuesOf(await totals(ws.members.admin, { thenBy: { field: STAGE } }))).toEqual([
      { path: 'thenBy', code: 'needs_groupBy' },
    ]);
    // Controls: the admin groups by name then stage; the mover by stage-free fields.
    const ok = await totals(ws.members.admin, {
      groupBy: { field: NAME },
      thenBy: { field: STAGE },
    });
    status(ok, 200);
    const groups = (ok.data as { groups: { key: unknown; key2?: unknown }[] }).groups;
    expect(groups).toContainEqual(expect.objectContaining({ key: A_DEAL, key2: 'lead' }));
    status(await totals(ws.mover, { groupBy: { field: NAME }, thenBy: { field: NAME } }), 200);
  });
});
