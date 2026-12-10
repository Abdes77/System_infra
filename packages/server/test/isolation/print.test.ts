// K1, print templates and their files (docs/design/part-10.md section 5, T10A; step T10AS06; the
// e-mail preview `print.emailPreview` is in cases 1, 3 and 4, step T10AS08).
// Cases 1 and 2 run on the isolation world: tenant A's owner with the ids of tenant B (its
// template `printPageId`, its record, its output `printOutputId`, its own record type), and A's
// member with A's owner's output. Cases 3, 4, 7, 9 and 11 need roles that differ in what they
// reach, so they run on a CRM workspace with print templates (test/print/support.ts): a page the
// caller's roles do not reach, a page that is no template, a page whose feature the tenant lacks,
// a record of another type or unreadable, the copy rule of permissions.md §5.2 (`print_stale`), a
// member removed while their file was queued, and the builder's preview header sent by someone
// without the right to preview, and (case 10, T10AS07) `print.outputAttach` to a field the caller
// may not write or a record they may not update. Each case has a control: the same call where it
// belongs works. Cases 5, 6 and 8 are T10AS17's, T10AS16's and T10AS05's.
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
  HIDING_ROLE,
  IMAGE_FIELD,
  inTenant,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  republish,
  SECRET_IMAGE,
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
/** An e-mail template of deals for the role `admin` only. */
const ADMIN_MAIL = newId();
/** An e-mail template of deals whose `feature` the workspace's plan does not hold. */
const LACKING_MAIL = newId();
/** Reads the deals of stage `lead` only. */
const COND_ROLE = newId();
/** Reads and updates every deal; `IMAGE_FIELD` is read-only for it. */
const READONLY_ROLE = newId();

function extras(): ConfigObject[] {
  const lacking = pageWithRoot(
    LACKING,
    'x_k1_print_lacking',
    printBlock('print.document', { typeId: DEAL }, { header: [], body: [], footer: [] }),
    'Lacking sheet',
  );
  (lacking.body as { feature: string }).feature = 'records.history';
  const mail = (id: string, key: string) =>
    pageWithRoot(
      id,
      key,
      printBlock('email.document', { typeId: DEAL, subject: { en: 'K1 mail' } }, { body: [] }),
      key,
    );
  const adminMail = mail(ADMIN_MAIL, 'x_k1_print_admin_mail');
  (adminMail.body as { roles: string[] }).roles = [ROLE_IDS.admin];
  const lackingMail = mail(LACKING_MAIL, 'x_k1_print_lacking_mail');
  (lackingMail.body as { feature: string }).feature = 'records.history';
  return [
    lacking,
    adminMail,
    lackingMail,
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
    {
      id: READONLY_ROLE,
      kind: 'role',
      key: 'x_k1_print_readonly',
      rev: 1,
      body: {
        name: { en: 'Image read-only' },
        grants: {},
        rules: {
          [DEAL]: {
            read: { allow: true },
            update: { allow: true },
            fields: { [IMAGE_FIELD]: 'readonly' },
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
    // print.emailPreview with B's e-mail template and B's record (the template of A, the record
    // of A and no record are the controls below).
    const mail = (pageId: string, recordId?: string) => ({ pageId, recordId });
    status(
      await callAs(app, asA(), 'print.emailPreview', mail(b.printEmailPageId, a.recordId)),
      404,
    );
    status(
      await callAs(app, asA(), 'print.emailPreview', mail(a.printEmailPageId, b.recordId)),
      404,
    );
    status(
      await callAs(app, asA(), 'print.emailPreview', mail(b.printEmailPageId, b.recordId)),
      404,
    );
    // A page of A that is no e-mail template.
    status(await callAs(app, asA(), 'print.emailPreview', mail(a.printPageId, a.recordId)), 404);
    // Control: A's e-mail template with A's record, and with no record.
    for (const recordId of [a.recordId, undefined]) {
      const email = await callAs(
        app,
        asA(),
        'print.emailPreview',
        mail(a.printEmailPageId, recordId),
      );
      status(email, 200);
      expect((email.data as { subject: string }).subject).toContain(w.a.sentinel);
      expectNothingOfB(email);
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
    // print.outputAttach with B's output, B's record, B's own type and B's own field.
    const attachInput = (over: Record<string, unknown> = {}) => ({
      outputId: a.printOutputId,
      typeId: a.sharedTypeId,
      recordId: a.recordId,
      fieldId: a.attachmentFieldId,
      expectedVersion: 1,
      ...over,
    });
    for (const over of [
      { outputId: b.printOutputId },
      { recordId: b.recordId },
      { typeId: b.typeId },
      { outputId: b.printOutputId, typeId: b.sharedTypeId, recordId: b.recordId },
    ]) {
      const refused = await callAs(app, asA(), 'print.outputAttach', attachInput(over));
      status(refused, 404);
    }
    const otherField = await callAs(
      app,
      asA(),
      'print.outputAttach',
      attachInput({ fieldId: b.fieldId }),
    );
    expect([404, 422], shown(otherField)).toContain(otherField.status);
    expect(leaksOf(otherField.data, w.b, [b.fieldId]), shown(otherField)).toEqual([]);
    // Control: A's own output, record and field: found, and not ready (the output is queued).
    expect(issueOf(await callAs(app, asA(), 'print.outputAttach', attachInput()))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);

    const list = await callAs(app, asA(), 'print.outputList', {});
    status(list, 200);
    const ids = (list.data as { items: { id: string }[] }).items.map((i) => i.id);
    expect(ids).toContain(a.printOutputId);
    expect(ids).toContain((rendered.data as { outputId: string }).outputId);
    expect(ids).not.toContain(b.printOutputId);
    expectNothingOfB(list);
    await expectBUnchanged();
  });

  it("T10A case 2: print.outputGet, print.outputDownload and print.outputAttach of another person's output of the same tenant are NOT_FOUND", async () => {
    const outputId = w.a.ids.printOutputId;
    status(await callAs(app, asMemberOfA(), 'print.outputGet', { outputId }), 404);
    status(await callAs(app, asMemberOfA(), 'print.outputDownload', { outputId }), 404);
    const attachInput = {
      outputId,
      typeId: w.a.ids.sharedTypeId,
      recordId: w.a.ids.recordId,
      fieldId: w.a.ids.attachmentFieldId,
      expectedVersion: 1,
    };
    status(await callAs(app, asMemberOfA(), 'print.outputAttach', attachInput), 404);
    const list = await callAs(app, asMemberOfA(), 'print.outputList', {});
    status(list, 200);
    expect((list.data as { items: { id: string }[] }).items.map((i) => i.id)).not.toContain(
      outputId,
    );
    // Control: the owner who asked for it finds it (and may attach it once it is made).
    status(await callAs(app, asA(), 'print.outputGet', { outputId }), 200);
    expect(issueOf(await callAs(app, asA(), 'print.outputAttach', attachInput))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    await expectBUnchanged();
  });
});

describe('T10A: roles, pages and records (a CRM workspace)', () => {
  it("T10A case 3: print.preview, print.render and print.emailPreview with a page the caller's roles do not reach, a page that is no template and a page of a missing feature are NOT_FOUND", async () => {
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
    // print.emailPreview: the same refusals for an e-mail template.
    const mail = (pageId: string) => ({ pageId, recordId: lead.id });
    status(await inWs(sales, 'print.emailPreview', mail(ADMIN_MAIL)), 404);
    status(await inWs(admin, 'print.emailPreview', mail(TEMPLATES.plain)), 404);
    status(await inWs(admin, 'print.emailPreview', mail(TEMPLATES.deal)), 404);
    status(await inWs(admin, 'print.emailPreview', mail(LACKING_MAIL)), 404);
    // Control: the admin reaches the admin's e-mail, the sales member the e-mail for everyone.
    status(await inWs(admin, 'print.emailPreview', mail(ADMIN_MAIL)), 200);
    status(await inWs(sales, 'print.emailPreview', mail(TEMPLATES.email)), 200);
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
    // print.emailPreview: a record of another type and an unreadable one; control the readable lead.
    status(
      await inWs(ws.members.admin, 'print.emailPreview', doc(TEMPLATES.email, company.id)),
      404,
    );
    status(await inWs(mover, 'print.emailPreview', doc(TEMPLATES.email, won.id)), 404);
    status(await inWs(mover, 'print.emailPreview', doc(TEMPLATES.email, lead.id)), 200);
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

  it('T10A case 10: print.outputAttach to a field the caller may not write or a record they may not update is refused, and the file stays an output', async () => {
    const mover = ws.mover;
    const as = await accessOf(ws, ws.members.admin.userId);
    const rec = await as.store.create(DEAL, { values: { [NAME]: 'K1 attach', [STAGE]: 'lead' } });
    const fileOf = async (fileId: string) =>
      (
        await inTenant<{ kind: string; record_id: string | null }>(
          ws.tenantId,
          `select kind, record_id::text as record_id from tenant.file_objects
            where tenant_id = $1::uuid and id = $2::uuid`,
          [ws.tenantId, fileId],
        )
      )[0];
    /** A made output of the mover, under the roles they hold now. */
    const made = async () => {
      const asked = await inWs(mover, 'print.render', doc(TEMPLATES.deal, rec.id));
      status(asked, 200);
      const outputId = (asked.data as { outputId: string }).outputId;
      await runWs();
      const row = await readOutput(ws.db, outputId);
      expect(row?.state).toBe('done');
      return { outputId, fileId: row?.fileId as string };
    };
    const attach = (outputId: string, fieldId: string) =>
      inWs(mover, 'print.outputAttach', {
        outputId,
        typeId: DEAL,
        recordId: rec.id,
        fieldId,
        expectedVersion: rec.version,
      });
    const stillOutput = async (fileId: string) => {
      expect(await fileOf(fileId)).toEqual({ kind: 'print_output', record_id: null });
    };
    try {
      // A field read-only for the caller.
      await setUserRoles(ws.db, seedActor, mover.userId, [READONLY_ROLE]);
      const readOnly = await made();
      expect(issueOf(await attach(readOnly.outputId, IMAGE_FIELD))).toEqual([
        { path: 'fieldId', code: 'read_only' },
      ]);
      await stillOutput(readOnly.fileId);
      // A field hidden from the caller.
      await setUserRoles(ws.db, seedActor, mover.userId, [HIDING_ROLE]);
      const hidden = await made();
      expect(issueOf(await attach(hidden.outputId, SECRET_IMAGE))).toEqual([
        { path: 'fieldId', code: 'unknown_field' },
      ]);
      await stillOutput(hidden.fileId);
      // A record the caller may read and not update (the viewer's role).
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
      const viewer = await made();
      status(await attach(viewer.outputId, IMAGE_FIELD), 403);
      await stillOutput(viewer.fileId);
      // Nothing reached the record.
      const now = await as.store.get(DEAL, rec.id);
      expect(now?.version).toBe(rec.version);
      expect(now?.values[IMAGE_FIELD] ?? null).toBeNull();
      expect(now?.values[SECRET_IMAGE] ?? null).toBeNull();
      // Control: a role that may write the field attaches the file to it.
      await setUserRoles(ws.db, seedActor, mover.userId, [HIDING_ROLE]);
      const ok = await attach(hidden.outputId, IMAGE_FIELD);
      status(ok, 200);
      expect(
        (ok.data as { row: { values: Record<string, unknown> } }).row.values[IMAGE_FIELD],
      ).toEqual([hidden.fileId]);
      expect(await fileOf(hidden.fileId)).toEqual({ kind: 'attachment', record_id: rec.id });
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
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
