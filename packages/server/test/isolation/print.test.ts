// K1, print templates and their files (docs/design/part-10.md section 5, T10A; step T10AS06).
// Cases 1 and 2 run on the isolation world: tenant A's owner with the ids of tenant B (its
// template `printPageId`, its record, its output `printOutputId`, its own record type), and A's
// member with A's owner's output. Cases 3, 4, 7, 9 and 11 need roles that differ in what they
// reach, so they run on a CRM workspace with print templates (test/print/support.ts): a page the
// caller's roles do not reach, a page that is no template, a page whose feature the tenant lacks,
// a record of another type or unreadable, the copy rule of permissions.md §5.2 (`print_stale`), a
// member removed while their file was queued, and the builder's preview header sent by someone
// without the right to preview. Each case has a control: the same call where it belongs works.
// Cases 5, 6, 8 and 10 are T10AS17's, T10AS16's, T10AS05's and T10AS07's.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  accessOf,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  republish,
  TEMPLATES,
} from '../print/support.ts';
import {
  COMPANY,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';
import { type Answer, type CallOptions, callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

// The files and PDFs of this file stay in folders of their own.
process.env.FILES_DIR = mkdtempSync(join(tmpdir(), 'k1-print-objects-'));
process.env.FAKE_PDF_DIR = mkdtempSync(join(tmpdir(), 'k1-print-pdf-'));
process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'k1-print-inbox-'));

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** A print template of deals whose `feature` the workspace's plan does not hold. */
const LACKING = newId();
/** Reads the deals of stage `lead` only. */
const COND_ROLE = newId();

function extras(): ConfigObject[] {
  const lacking = pageWithRoot(
    LACKING,
    'x_k1_print_lacking',
    printBlock('print.document', { typeId: DEAL }, { header: [], body: [], footer: [] }),
    'Lacking sheet',
  );
  (lacking.body as { feature: string }).feature = 'records.history';
  return [
    lacking,
    {
      id: COND_ROLE,
      kind: 'role',
      key: 'x_k1_print_cond',
      rev: 1,
      body: {
        name: { en: 'Leads only' },
        grants: {},
        rules: {
          [DEAL]: {
            read: {
              allow: true,
              when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } } },
            },
          },
        },
      },
    } as ConfigObject,
  ];
}

const seedActor = { userId: null, staffId: null, requestId: 'k1-print-seed' };
const PREVIEW = { 'x-config-preview': '1' };

const app = testApp();
let w: World;
let before: Record<string, string>;
let memberOfA: TestSession;

let ws: PrintWorkspace;
let wsApp: ReturnType<typeof testApp>;
let lead: RecordRow;
let won: RecordRow;
let company: RecordRow;

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  memberOfA = await signInAs(w.a.memberEmail, w.a.ids.host);
  before = await fingerprint(w.b);

  ws = await printWorkspace(extras());
  const as = await accessOf(ws, ws.members.admin.userId);
  lead = await as.store.create(DEAL, { values: { [NAME]: 'K1 lead', [STAGE]: 'lead' } });
  won = await as.store.create(DEAL, { values: { [NAME]: 'K1 won', [STAGE]: 'won' } });
  company = await as.store.create(COMPANY, { values: { [COMPANY_NAME]: 'K1 company' } });
  wsApp = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}, 300_000);

afterAll(async () => {
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId, ws.tenantId];
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 60_000);

const asA = (): CallOptions => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asMemberOfA = (): CallOptions => ({ host: w.a.ids.host, cookie: memberOfA.cookie });
const shown = (answer: Answer) => JSON.stringify(answer.data);
const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};
const expectNothingOfB = (answer: Answer) => {
  expect(leaksOf(answer.data, w.b), shown(answer)).toEqual([]);
};
const status = (answer: Answer, expected: number) => {
  expect(answer.status, shown(answer)).toBe(expected);
};
const issueOf = (answer: Answer) => {
  status(answer, 422);
  return (answer.data as { data?: { issues?: unknown[] } }).data?.issues;
};

/** A call in the print workspace as `m`, with extra headers. */
const inWs = (m: Member, path: string, input?: unknown, headers: Record<string, string> = {}) =>
  callAs(wsApp, { host: ws.host, cookie: m.session.cookie, headers }, path, input);
const runWs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const doc = (pageId: string, recordId: string) => ({ pageId, recordId });

describe('T10A: tenant boundary (the isolation world)', () => {
  it("T10A case 1: every print.* procedure with B's page, record, output and type ids answers NOT_FOUND or nothing", async () => {
    const a = w.a.ids;
    const b = w.b.ids;
    // print.templates with B's own record type: nothing. Control: A's template of the shared type.
    const none = await callAs(app, asA(), 'print.templates', { typeId: b.typeId });
    status(none, 200);
    expect(none.data).toEqual({ templates: [] });
    const own = await callAs(app, asA(), 'print.templates', { typeId: a.sharedTypeId });
    status(own, 200);
    expect((own.data as { templates: { pageId: string }[] }).templates).toEqual([
      { pageId: a.printPageId, title: `${w.a.sentinel} print` },
    ]);
    expectNothingOfB(own);

    for (const path of ['print.preview', 'print.render']) {
      status(await callAs(app, asA(), path, doc(b.printPageId, a.recordId)), 404);
      status(await callAs(app, asA(), path, doc(a.printPageId, b.recordId)), 404);
      status(await callAs(app, asA(), path, doc(b.printPageId, b.recordId)), 404);
    }
    // Control: A's page and A's record.
    const preview = await callAs(app, asA(), 'print.preview', doc(a.printPageId, a.recordId));
    status(preview, 200);
    expect((preview.data as { html: string }).html).toContain(w.a.sentinel);
    expectNothingOfB(preview);
    const rendered = await callAs(app, asA(), 'print.render', doc(a.printPageId, a.recordId));
    status(rendered, 200);

    status(await callAs(app, asA(), 'print.outputGet', { outputId: b.printOutputId }), 404);
    status(await callAs(app, asA(), 'print.outputDownload', { outputId: b.printOutputId }), 404);
    // Control: A's own output is found (still queued: not ready to download).
    const got = await callAs(app, asA(), 'print.outputGet', { outputId: a.printOutputId });
    status(got, 200);
    expect((got.data as { title: string }).title).toBe(`${w.a.sentinel} print`);
    expect(
      issueOf(await callAs(app, asA(), 'print.outputDownload', { outputId: a.printOutputId })),
    ).toEqual([{ path: 'outputId', code: 'print_not_ready' }]);
    const list = await callAs(app, asA(), 'print.outputList', {});
    status(list, 200);
    const ids = (list.data as { items: { id: string }[] }).items.map((i) => i.id);
    expect(ids).toContain(a.printOutputId);
    expect(ids).toContain((rendered.data as { outputId: string }).outputId);
    expect(ids).not.toContain(b.printOutputId);
    expectNothingOfB(list);
    await expectBUnchanged();
  });

  it("T10A case 2: print.outputGet and print.outputDownload of another person's output of the same tenant are NOT_FOUND", async () => {
    const outputId = w.a.ids.printOutputId;
    status(await callAs(app, asMemberOfA(), 'print.outputGet', { outputId }), 404);
    status(await callAs(app, asMemberOfA(), 'print.outputDownload', { outputId }), 404);
    const list = await callAs(app, asMemberOfA(), 'print.outputList', {});
    status(list, 200);
    expect((list.data as { items: { id: string }[] }).items.map((i) => i.id)).not.toContain(
      outputId,
    );
    // Control: the owner who asked for it finds it.
    status(await callAs(app, asA(), 'print.outputGet', { outputId }), 200);
    await expectBUnchanged();
  });
});

describe('T10A: roles, pages and records (a CRM workspace)', () => {
  it("T10A case 3: print.preview and print.render with a page the caller's roles do not reach, a page that is no template and a page of a missing feature are NOT_FOUND", async () => {
    const { admin, sales } = ws.members;
    for (const path of ['print.preview', 'print.render']) {
      status(await inWs(sales, path, doc(TEMPLATES.adminOnly, lead.id)), 404);
      status(await inWs(admin, path, doc(TEMPLATES.plain, lead.id)), 404);
      status(await inWs(admin, path, doc(TEMPLATES.email, lead.id)), 404);
      status(await inWs(admin, path, doc(LACKING, lead.id)), 404);
      // Control: the admin reaches the admin's page, the sales member the page for everyone.
      status(await inWs(admin, path, doc(TEMPLATES.adminOnly, lead.id)), 200);
      status(await inWs(sales, path, doc(TEMPLATES.deal, lead.id)), 200);
    }
    await runWs();
  });

  it('T10A case 4: a record of another type than the template’s and an unreadable record are NOT_FOUND', async () => {
    const mover = ws.mover;
    await setUserRoles(ws.db, seedActor, mover.userId, [COND_ROLE]);
    for (const path of ['print.preview', 'print.render']) {
      status(await inWs(ws.members.admin, path, doc(TEMPLATES.deal, company.id)), 404);
      status(await inWs(mover, path, doc(TEMPLATES.deal, won.id)), 404);
      // Control: the company template with the company, the readable lead.
      status(await inWs(ws.members.admin, path, doc(TEMPLATES.company, company.id)), 200);
      status(await inWs(mover, path, doc(TEMPLATES.deal, lead.id)), 200);
    }
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    await runWs();
  });

  it('T10A case 7: print.outputDownload after the person’s roles changed is print_stale', async () => {
    const mover = ws.mover;
    const asked = await inWs(mover, 'print.render', doc(TEMPLATES.deal, lead.id));
    status(asked, 200);
    const outputId = (asked.data as { outputId: string }).outputId;
    await runWs();
    // Control: the person gets the file while nothing changed.
    status(await inWs(mover, 'print.outputDownload', { outputId }), 200);
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.sales]);
    expect(issueOf(await inWs(mover, 'print.outputDownload', { outputId }))).toEqual([
      { path: 'outputId', code: 'print_stale' },
    ]);
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
  });

  it('T10A case 7: print.outputDownload after the record became unreadable is print_stale', async () => {
    const mover = ws.mover;
    await setUserRoles(ws.db, seedActor, mover.userId, [COND_ROLE]);
    const as = await accessOf(ws, ws.members.admin.userId);
    const soon = await as.store.create(DEAL, {
      values: { [NAME]: 'K1 soon won', [STAGE]: 'lead' },
    });
    const asked = await inWs(mover, 'print.render', doc(TEMPLATES.deal, soon.id));
    status(asked, 200);
    const outputId = (asked.data as { outputId: string }).outputId;
    await runWs();
    status(await inWs(mover, 'print.outputDownload', { outputId }), 200);
    await as.store.update(DEAL, soon.id, {
      expectedVersion: soon.version,
      values: { [STAGE]: 'won' },
    });
    expect(issueOf(await inWs(mover, 'print.outputDownload', { outputId }))).toEqual([
      { path: 'outputId', code: 'print_stale' },
    ]);
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
  });

  it('T10A case 7: print.outputDownload after a publish is print_stale', async () => {
    const admin = ws.members.admin;
    const asked = await inWs(admin, 'print.render', doc(TEMPLATES.deal, lead.id));
    status(asked, 200);
    const outputId = (asked.data as { outputId: string }).outputId;
    await runWs();
    status(await inWs(admin, 'print.outputDownload', { outputId }), 200);
    await republish(ws, extras());
    expect(issueOf(await inWs(admin, 'print.outputDownload', { outputId }))).toEqual([
      { path: 'outputId', code: 'print_stale' },
    ]);
  });

  it('T10A case 9: a removed member’s queued output fails with print_member_missing and nothing is rendered', async () => {
    const leaving = ws.members.viewer;
    const asked = await inWs(leaving, 'print.render', doc(TEMPLATES.deal, lead.id));
    status(asked, 200);
    const outputId = (asked.data as { outputId: string }).outputId;
    // Control: another member's output of the same run is made.
    const stays = await inWs(ws.members.sales, 'print.render', doc(TEMPLATES.deal, lead.id));
    status(stays, 200);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        leaving.userId,
      ]),
    );
    const pdfs = readFakePdfs().length;
    await runWs();
    const row = await readOutput(ws.db, outputId);
    expect(row).toMatchObject({ state: 'failed', error: 'print_member_missing', size: null });
    expect(await readOutput(ws.db, (stays.data as { outputId: string }).outputId)).toMatchObject({
      state: 'done',
    });
    // One PDF: the control's.
    expect(readFakePdfs().length - pdfs).toBe(1);
  });

  it('T10A case 11: the preview header sent by someone without the right to preview gives the published template', async () => {
    const { admin, sales } = ws.members;
    const draft = await inWs(admin, 'builder.draftGet');
    status(draft, 200);
    const view = (draft.data as { draft: { rev: number; doc: { objects: ConfigObject[] } } }).draft;
    const page = view.doc.objects.find((o) => o.id === TEMPLATES.deal);
    if (!page) throw new Error('the template is not in the draft');
    const applied = await inWs(admin, 'builder.draftApply', {
      expectedRev: view.rev,
      ops: [
        {
          op: 'update',
          id: TEMPLATES.deal,
          body: { ...(page.body as Record<string, unknown>), title: { en: 'Draft deal sheet' } },
        },
      ],
    });
    status(applied, 200);
    const input = doc(TEMPLATES.deal, lead.id);
    const titleOf = (answer: Answer) => {
      status(answer, 200);
      return (answer.data as { title: string }).title;
    };
    // Without the right to preview the header is ignored: the published template.
    expect(titleOf(await inWs(sales, 'print.preview', input, PREVIEW))).toBe('Deal sheet');
    // Nor can such a member make a file of the draft: the render is not a preview for them.
    status(await inWs(sales, 'print.render', input, PREVIEW), 200);
    // Control: the admin, who may preview, sees the draft's template, and may not make a file.
    expect(titleOf(await inWs(admin, 'print.preview', input, PREVIEW))).toBe('Draft deal sheet');
    expect(issueOf(await inWs(admin, 'print.render', input, PREVIEW))).toEqual([
      { path: 'pageId', code: 'print_preview' },
    ]);
    expect(titleOf(await inWs(admin, 'print.preview', input))).toBe('Deal sheet');
    const rev = (applied.data as { rev: number }).rev;
    status(await inWs(admin, 'builder.draftDiscard', { expectedRev: rev }), 200);
    await runWs();
  });
});
