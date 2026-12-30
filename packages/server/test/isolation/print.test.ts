// K1, print templates and their files (docs/design/part-10.md section 5, T10A; step T10AS06; the
// e-mail preview `print.emailPreview` is in cases 1, 3 and 4, step T10AS08; cases 5, 6 and 8, the
// procedure `print.templates` in case 3, two more cases 7 and the meta of the eight procedures are
// T10AS12's).
// Cases 1, 2 and 8 run on the isolation world: tenant A's owner with the ids of tenant B (its
// template `printPageId`, its record, its output `printOutputId`, its own record type, its file),
// A's member with A's owner's output, and the two print jobs run for A with B's rows beside them.
// Cases 3 to 7, 9 to 11 need roles that differ in what they reach, so they run on a CRM workspace
// with print templates (test/print/support.ts): a page the caller's roles do not reach, a page
// that is no template, a page whose feature the tenant lacks, a record of another type or
// unreadable, `print.image` of files a download would refuse (another tenant's, one not in the
// visible value, an infected one, an SVG), record text holding HTML and `{= }`, the copy rule of
// permissions.md §5.2 (`print_stale`, and `print_preview` under a builder's preview), a member
// removed while their file was queued, and the builder's preview header sent by someone without
// the right to preview, and (case 10, T10AS07) `print.outputAttach` to a field the caller may not
// write or a record they may not update. Each case has a control: the same call where it belongs
// works. The object store is watched (every read, write, removal and signed link is noted), so
// cases 5 and 8 can show which objects a document or a job touched.
import './faults.ts';
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contract, type ProcedureMeta } from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, getTenantDb, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { PREVIEW_ROLES_HEADER } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import { PRINT_OUTPUTS_CLEANUP_JOB } from '../../src/jobs/print-outputs-cleanup.ts';
import { PRINT_RENDER_JOB } from '../../src/jobs/print-render.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { png } from '../branding/images.ts';
import {
  accessOf,
  attachmentOf,
  dealField,
  grantFeatures,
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
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

/** What the object stores of this file did, in order (cases 5 and 8). */
interface ObjectCall {
  op: 'read' | 'write' | 'remove' | 'sign';
  tenantId: string;
  fileId: string;
}
const objectCalls = vi.hoisted(() => [] as ObjectCall[]);
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  /** The store with its reads, writes, removals and signed links noted; it behaves as the store. */
  const watched = <S extends ObjectStoreModule.ObjectStore>(store: S | null): S | null => {
    if (!store) return store;
    const note = (op: ObjectCall['op'], ref: { tenantId: string; fileId: string }) => {
      objectCalls.push({ op, tenantId: ref.tenantId, fileId: ref.fileId });
    };
    return {
      ...store,
      read: (ref) => {
        note('read', ref);
        return store.read(ref);
      },
      readRange: (input) => {
        note('read', input);
        return store.readRange(input);
      },
      write: (input) => {
        note('write', input);
        return store.write(input);
      },
      remove: (ref) => {
        note('remove', ref);
        return store.remove(ref);
      },
      signDownload: (input) => {
        note('sign', input);
        return store.signDownload(input);
      },
    } as S;
  };
  return {
    ...real,
    objectStore: () => watched(real.objectStore()),
    localObjectStore: () => watched(real.localObjectStore()),
  };
});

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
/** A print template of deals: the images 0 to 5 of `IMAGE_FIELD` and image 0 of `SECRET_IMAGE`. */
const IMAGE_SHEET = newId();
/** The images of `IMAGE_SHEET`, in order. */
const SHEET_IMAGES = [0, 1, 2, 3, 4, 5].map((index) => ({ fieldId: IMAGE_FIELD, index }));
/** A print template of deals printing the name and `NOTE` as fields, `{= }` segments and a value. */
const HOSTILE_SHEET = newId();
/** A text field of deals (`x_k1_print_note`). */
const NOTE = newId();
/** Record text that is HTML: a script, the end of the style element, an image with a handler. */
const HOSTILE = `<script>alert('k1')</script></style><img src=x onerror=alert(2)>K1 hostile`;
/** Record text that is a `{= }` segment: printed as text, never run. */
const SEGMENT = '{= UPPER("k1 shouted") }';
/** An SVG that carries a script. */
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><script>alert(1)</script></svg>',
);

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
  const imageSheet = pageWithRoot(
    IMAGE_SHEET,
    'x_k1_print_images',
    printBlock(
      'print.document',
      { typeId: DEAL },
      {
        header: [],
        body: [
          ...SHEET_IMAGES.map(({ fieldId, index }) =>
            printBlock('print.image', { source: { kind: 'field', fieldId, index } }),
          ),
          printBlock('print.image', { source: { kind: 'field', fieldId: SECRET_IMAGE, index: 0 } }),
        ],
        footer: [],
      },
    ),
    'Image sheet',
  );
  const hostileSheet = pageWithRoot(
    HOSTILE_SHEET,
    'x_k1_print_hostile',
    printBlock(
      'print.document',
      { typeId: DEAL },
      {
        header: [printBlock('print.text', { text: { en: 'Head [{= name }]' } })],
        body: [
          printBlock('print.field', { fieldId: NAME }),
          printBlock('print.field', { fieldId: NOTE }),
          printBlock('print.text', {
            text: { en: 'Name [{= name }] note [{= x_k1_print_note }]' },
          }),
          printBlock('print.value', { formula: 'x_k1_print_note', label: { en: 'Note value' } }),
        ],
        footer: [printBlock('print.text', { text: { en: 'Foot [{= name }]' } })],
      },
    ),
    'Hostile sheet',
  );
  return [
    lacking,
    adminMail,
    lackingMail,
    imageSheet,
    hostileSheet,
    dealField(NOTE, 'x_k1_print_note', { type: 'text' }),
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
/** What the jobs the setup left due for A did when they ran, with B beside them (case 8). */
let backlogOfA: {
  ran: number;
  changedOfB: string[];
  callsBeyondA: ObjectCall[];
  printed: ReturnType<typeof readFakePdfs>;
};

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
  // The jobs `createWorld` left due (about 45 a tenant) run here, so that case 8 runs its own only.
  // A's run while B's are still due, and B is watched as in case 8, which asserts what they did.
  const untouched = await fingerprint(w.b);
  const printedBefore = readFakePdfs().length;
  objectCalls.length = 0;
  const ran = await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
  backlogOfA = {
    ran: ran.length,
    changedOfB: changed(untouched, await fingerprint(w.b)),
    callsBeyondA: callsBeyond(w.a.ids.tenantId),
    printed: readFakePdfs().slice(printedBefore),
  };
  await runJobsUntilIdle({ tenantIds: [w.b.ids.tenantId] });
  before = await fingerprint(w.b);

  ws = await printWorkspace(extras());
  const as = await accessOf(ws, ws.members.admin.userId);
  lead = await as.store.create(DEAL, { values: { [NAME]: 'K1 lead', [STAGE]: 'lead' } });
  won = await as.store.create(DEAL, { values: { [NAME]: 'K1 won', [STAGE]: 'won' } });
  company = await as.store.create(COMPANY, { values: { [COMPANY_NAME]: 'K1 company' } });
  // Previews as roles (case 7), switched on before the app reads the tenant's features.
  await grantFeatures(ws.tenantId, ['builder.role_preview']);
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
/**
 * Runs the workspace's jobs as a worker that reads the roles each person holds now: the shared
 * role cache (30 s, which the jobs' `recipientAccess` reads) is emptied first, as the requests of
 * `wsApp` read role assignments on every call. A made file records the roles it was built under.
 */
const runWs = () => {
  resetLoaderCaches();
  return runJobsUntilIdle({ tenantIds: [ws.tenantId] });
};
const doc = (pageId: string, recordId: string) => ({ pageId, recordId });
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
/** The base64 of every image an HTML document inlines, in order; any other `<img` fails. */
const imagesIn = (html: string): string[] => {
  const found = [
    ...html.matchAll(/<img\b[^>]*\bsrc="data:image\/[a-z]+;base64,([A-Za-z0-9+/=]*)"/g),
  ];
  expect(found.length, 'an image without a data: address').toBe(html.split('<img').length - 1);
  return found.map((m) => m[1] as string);
};
/** The ids of the objects read since `objectCalls` was emptied. */
const readIds = () => objectCalls.filter((c) => c.op === 'read').map((c) => c.fileId);
/** The object calls of tenants other than `tenantId`. */
const callsBeyond = (tenantId: string) => objectCalls.filter((c) => c.tenantId !== tenantId);

/** Writes the job `name` with `payload` into the queue of tenant `tenantId` (as the outbox does). */
const jobIn = (tenantId: string, name: string, payload: { [key: string]: Json }) =>
  commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: `k1-print-${newId()}` },
    action: 'k1print.job',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [jobEvent(name, payload)],
  });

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
    // print.templates lists none of those pages: not the admin's page for the sales member, no
    // page that is no print template, no page of a missing feature (nor one that does not parse).
    const listed = async (m: Member) => {
      const answer = await inWs(m, 'print.templates', { typeId: DEAL });
      status(answer, 200);
      return (answer.data as { templates: { pageId: string }[] }).templates.map((t) => t.pageId);
    };
    const refused = [TEMPLATES.plain, TEMPLATES.email, TEMPLATES.broken, LACKING, ADMIN_MAIL];
    const forSales = await listed(sales);
    for (const pageId of [TEMPLATES.adminOnly, ...refused]) expect(forSales).not.toContain(pageId);
    const forAdmin = await listed(admin);
    for (const pageId of refused) expect(forAdmin).not.toContain(pageId);
    // Control: the admin lists the admin's page, both list the page for everyone.
    expect(forAdmin).toEqual(expect.arrayContaining([TEMPLATES.adminOnly, TEMPLATES.deal]));
    expect(forSales).toContain(TEMPLATES.deal);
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

  it("T10A case 5: print.image of a field prints no image of another tenant's file, of an id not in the visible field value, of an infected file or of an SVG, and reads no object for them", async () => {
    const { admin } = ws.members;
    const mover = ws.mover;
    const file = (bytes: Uint8Array, type: string) =>
      attachmentOf(ws.tenantId, admin.userId, bytes, type);
    const clean = png(11, 11);
    const ids = {
      clean: await file(clean, 'image/png'),
      infected: await file(png(12, 12), 'image/png'),
      svg: await file(SVG, 'image/svg+xml'),
      // An SVG whose row says PNG: only its bytes tell (read once, refused by `detectType`).
      svgAsPng: await file(SVG, 'image/png'),
      elsewhere: await file(png(13, 13), 'image/png'),
      secret: await file(png(14, 14), 'image/png'),
    };
    const as = await accessOf(ws, admin.userId);
    // Another record holds `elsewhere`.
    await as.store.create(DEAL, {
      values: { [NAME]: 'K1 holder', [STAGE]: 'lead', [IMAGE_FIELD]: [ids.elsewhere] },
    });
    const rec = await as.store.create(DEAL, {
      values: {
        [NAME]: 'K1 images',
        [STAGE]: 'lead',
        [IMAGE_FIELD]: [ids.clean, ids.infected, ids.svg, ids.svgAsPng],
        [SECRET_IMAGE]: [ids.secret],
      },
    });
    // Scanned after it was attached: the scan found something.
    await inTenant(
      ws.tenantId,
      `update tenant.file_objects set status = 'infected' where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, ids.infected],
    );
    // Past the store, which claims only the saving person's own unclaimed files: the stored value
    // names, at 4 and 5, a clean file of tenant B (held by B's record) and the file of another
    // record of this tenant.
    const bFile = w.b.ids.attachmentFileId;
    const stored = [ids.clean, ids.infected, ids.svg, ids.svgAsPng, bFile, ids.elsewhere];
    const { records } = await recordTablesOf(ws.db, DEAL);
    const forged = await inTenant(
      ws.tenantId,
      `update ${records} set data = jsonb_set(data, array[$2::text], $3::jsonb)
        where tenant_id = $4::uuid and id = $1::uuid returning 1`,
      [rec.id, IMAGE_FIELD, JSON.stringify(stored), ws.tenantId],
    );
    expect(forged).toHaveLength(1);
    // The person's store gives the value as stored: the checks below are the image path's.
    expect((await as.store.get(DEAL, rec.id))?.values[IMAGE_FIELD]).toEqual(stored);
    const refused = [ids.infected, ids.svg, bFile, ids.elsewhere, ids.secret];
    await setUserRoles(ws.db, seedActor, mover.userId, [HIDING_ROLE]);
    try {
      // The preview of someone who sees IMAGE_FIELD and not SECRET_IMAGE: only the clean PNG.
      objectCalls.length = 0;
      const preview = await inWs(mover, 'print.preview', doc(IMAGE_SHEET, rec.id));
      status(preview, 200);
      expect(imagesIn((preview.data as { html: string }).html)).toEqual([b64(clean)]);
      // Read: the clean PNG and the SVG named PNG, in this tenant; nothing of the refused ones.
      expect(readIds()).toEqual([ids.clean, ids.svgAsPng]);
      expect(callsBeyond(ws.tenantId)).toEqual([]);

      // The PDF the job makes for them (the HTML the fake renderer kept): the same.
      const asked = await inWs(mover, 'print.render', doc(IMAGE_SHEET, rec.id));
      status(asked, 200);
      const outputId = (asked.data as { outputId: string }).outputId;
      const from = readFakePdfs().length;
      objectCalls.length = 0;
      await runWs();
      expect(await readOutput(ws.db, outputId)).toMatchObject({ state: 'done' });
      const made = readFakePdfs().slice(from);
      expect(made).toHaveLength(1);
      expect(imagesIn(made[0]?.html ?? '')).toEqual([b64(clean)]);
      for (const id of refused) expect(readIds()).not.toContain(id);
      expect(readIds()).toContain(ids.clean);
      expect(callsBeyond(ws.tenantId)).toEqual([]);

      // Control: the admin, who sees SECRET_IMAGE, gets it beside the clean PNG.
      const full = await inWs(admin, 'print.preview', doc(IMAGE_SHEET, rec.id));
      status(full, 200);
      expect(imagesIn((full.data as { html: string }).html)).toEqual([
        b64(clean),
        b64(png(14, 14)),
      ]);
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
    await expectBUnchanged();
  });

  it('T10A case 6: record text holding HTML or a {= } segment is printed as escaped text, and no <script reaches the HTML', async () => {
    const admin = ws.members.admin;
    const as = await accessOf(ws, admin.userId);
    const rec = await as.store.create(DEAL, {
      values: { [NAME]: HOSTILE, [STAGE]: 'lead', [NOTE]: SEGMENT },
    });
    const escapedName =
      '&lt;script&gt;alert(&#39;k1&#39;)&lt;/script&gt;&lt;/style&gt;&lt;img src=x onerror=alert(2)&gt;K1 hostile';
    const escapedSegment = '{= UPPER(&quot;k1 shouted&quot;) }';
    /** The checks of one document: its body, header and footer. */
    const checkDoc = (d: {
      html: string;
      headerHtml: string | null;
      footerHtml: string | null;
    }) => {
      const all = [d.html, d.headerHtml ?? '', d.footerHtml ?? ''];
      for (const part of all) {
        expect(part).not.toMatch(/<script/i);
        expect(part).not.toMatch(/<img/i);
        expect(part).not.toContain(HOSTILE);
        expect(part).not.toContain('K1 SHOUTED');
        // The style element the builder writes is the only one, and it is closed once.
        expect(part.split('</style>').length).toBe(part.split('<style').length);
      }
      // Control: the values are printed, as text: the field, the segment and the value.
      expect(d.html.split(escapedName).length - 1).toBeGreaterThanOrEqual(2);
      expect(d.html).toContain(`Name [${escapedName}] note [${escapedSegment}]`);
      expect(d.html.split(escapedSegment).length - 1).toBeGreaterThanOrEqual(3);
      expect(d.headerHtml).toContain(`Head [${escapedName}]`);
      expect(d.footerHtml).toContain(`Foot [${escapedName}]`);
    };
    // The preview.
    const preview = await inWs(admin, 'print.preview', doc(HOSTILE_SHEET, rec.id));
    status(preview, 200);
    checkDoc(
      preview.data as { html: string; headerHtml: string | null; footerHtml: string | null },
    );
    // The PDF: the HTML the fake renderer was given.
    const asked = await inWs(admin, 'print.render', doc(HOSTILE_SHEET, rec.id));
    status(asked, 200);
    const from = readFakePdfs().length;
    await runWs();
    const outputId = (asked.data as { outputId: string }).outputId;
    expect(await readOutput(ws.db, outputId)).toMatchObject({ state: 'done' });
    const made = readFakePdfs()
      .slice(from)
      .filter((p) => p.html.includes(escapedName));
    expect(made).toHaveLength(1);
    checkDoc(made[0] as { html: string; headerHtml: string | null; footerHtml: string | null });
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

  it('T10A case 7: print.outputDownload and print.outputAttach under a preview as the roles a file was made under are print_preview, never the file', async () => {
    const mover = ws.mover;
    const asMade = { ...PREVIEW, [PREVIEW_ROLES_HEADER]: ROLE_IDS.admin };
    const attachInput = (outputId: string) => ({
      outputId,
      typeId: DEAL,
      recordId: lead.id,
      fieldId: IMAGE_FIELD,
      expectedVersion: lead.version,
    });
    // The admin role holds the builder's grants: the server honours the preview headers.
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.admin]);
    try {
      const asked = await inWs(mover, 'print.render', doc(TEMPLATES.deal, lead.id));
      status(asked, 200);
      const outputId = (asked.data as { outputId: string }).outputId;
      await runWs();
      // Control: given while nothing changed.
      status(await inWs(mover, 'print.outputDownload', { outputId }), 200);
      // The person's roles change: the file is stale for them.
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.admin, COND_ROLE]);
      expect(issueOf(await inWs(mover, 'print.outputDownload', { outputId }))).toEqual([
        { path: 'outputId', code: 'print_stale' },
      ]);
      // A preview as the roles it was made under resolves those roles: refused, never judged on
      // them; nor under a preview of the whole draft.
      for (const headers of [asMade, PREVIEW]) {
        objectCalls.length = 0;
        expect(issueOf(await inWs(mover, 'print.outputDownload', { outputId }, headers))).toEqual([
          { path: 'outputId', code: 'print_preview' },
        ]);
        expect(
          issueOf(await inWs(mover, 'print.outputAttach', attachInput(outputId), headers)),
        ).toEqual([{ path: 'outputId', code: 'print_preview' }]);
        expect(objectCalls.filter((c) => c.op === 'sign')).toEqual([]);
      }
      // Control: back under the roles it was made under, without a preview, it is given.
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.admin]);
      status(await inWs(mover, 'print.outputDownload', { outputId }), 200);
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
  });

  it('T10A case 7: a file the job made after the person’s roles changed is judged on the roles it was made under', async () => {
    const mover = ws.mover;
    const as = await accessOf(ws, ws.members.admin.userId);
    const secret = png(15, 15);
    const secretId = await attachmentOf(ws.tenantId, ws.members.admin.userId, secret, 'image/png');
    const rec = await as.store.create(DEAL, {
      values: { [NAME]: 'K1 made later', [STAGE]: 'lead', [SECRET_IMAGE]: [secretId] },
    });
    await setUserRoles(ws.db, seedActor, mover.userId, [HIDING_ROLE]);
    try {
      // Asked while SECRET_IMAGE is hidden from them.
      const asked = await inWs(mover, 'print.render', doc(IMAGE_SHEET, rec.id));
      status(asked, 200);
      const outputId = (asked.data as { outputId: string }).outputId;
      // Before the job runs they are given a role that sees it; the job reads the roles held then.
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.admin]);
      const from = readFakePdfs().length;
      await runWs();
      expect(await readOutput(ws.db, outputId)).toMatchObject({ state: 'done' });
      const made = readFakePdfs()
        .slice(from)
        .filter((p) => p.html.includes(b64(secret)));
      expect(made).toHaveLength(1);
      // Control: under the roles the file was made under it is given.
      status(await inWs(mover, 'print.outputDownload', { outputId }), 200);
      // Back to the roles they asked under, which do not see the image the file shows: stale.
      await setUserRoles(ws.db, seedActor, mover.userId, [HIDING_ROLE]);
      expect(issueOf(await inWs(mover, 'print.outputDownload', { outputId }))).toEqual([
        { path: 'outputId', code: 'print_stale' },
      ]);
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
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

describe('T10A: the print jobs across tenants (the isolation world)', () => {
  /** An output row of `t` as a run of the job left it, `file` with its object and file row. */
  async function seedOutput(
    t: Tenant,
    s: { state: 'queued' | 'done' | 'failed'; createdHoursAgo: number; expiresInHours: number },
    file: boolean,
  ): Promise<{ id: string; fileId: string | null }> {
    const id = newId();
    const fileId = file ? newId() : null;
    const owner = t.ids.ownerId;
    if (fileId) {
      await objectStore()?.write({
        tenantId: t.ids.tenantId,
        fileId,
        contentType: 'application/pdf',
        bytes: new TextEncoder().encode(`%PDF-1.4 ${t.sentinel}`),
      });
      await asTableOwner(
        t.ids.tenantId,
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
         values (current_setting('app.tenant_id')::uuid, $1::uuid, 'print_output', $2,
                 'application/pdf', 20, 'clean', $3::uuid)`,
        [fileId, `${fileId}.pdf`, owner],
      );
    }
    await asTableOwner(
      t.ids.tenantId,
      `insert into tenant.print_outputs
         (tenant_id, id, user_id, source, format, page_id, type_id, record_id, lang, perm_version,
          state, file_id, size, created_at, expires_at)
       values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::uuid, 'print', 'pdf',
               $3::uuid, $4::uuid, $5::uuid, 'en', 1, $6, $7::uuid,
               case when $7::uuid is null then null else 20 end,
               now() - make_interval(hours => $8::int),
               now() + make_interval(hours => $9::int))`,
      [
        id,
        owner,
        t.ids.printPageId,
        t.ids.sharedTypeId,
        t.ids.recordId,
        s.state,
        fileId,
        s.createdHoursAgo,
        s.expiresInHours,
      ],
    );
    return { id, fileId };
  }
  /** The three kinds of rows the cleanup takes: expired, failed with a file, stuck for two hours. */
  const seedRows = async (t: Tenant) => ({
    expired: await seedOutput(t, { state: 'done', createdHoursAgo: 200, expiresInHours: -2 }, true),
    failed: await seedOutput(t, { state: 'failed', createdHoursAgo: 3, expiresInHours: 165 }, true),
    stuck: await seedOutput(t, { state: 'queued', createdHoursAgo: 2, expiresInHours: 166 }, false),
  });
  const rowOf = async (t: Tenant, id: string) =>
    (
      await asTableOwner(
        t.ids.tenantId,
        `select state, error, file_id::text as file_id from tenant.print_outputs
          where tenant_id = current_setting('app.tenant_id')::uuid and id = $1::uuid`,
        [id],
      )
    )[0];
  const storedIn = async (t: Tenant, fileId: string | null) =>
    ((await objectStore()?.stat({ tenantId: t.ids.tenantId, fileId: fileId as string })) ??
      null) !== null;

  it("T10A case 8: tenant job print.render: a run for A reads and writes nothing of B, and B's output id in A's payload finds nothing", async () => {
    const a = w.a.ids;
    const b = w.b.ids;
    // The jobs the setup left due for A touched nothing of B either.
    expect(backlogOfA.ran).toBeGreaterThan(0);
    expect(backlogOfA.changedOfB, 'what of tenant B the backlog of A changed').toEqual([]);
    expect(backlogOfA.callsBeyondA).toEqual([]);
    for (const p of backlogOfA.printed) expect(leaksOf(p, w.b)).toEqual([]);
    const asked = await callAs(app, asA(), 'print.render', doc(a.printPageId, a.recordId));
    status(asked, 200);
    const outputId = (asked.data as { outputId: string }).outputId;
    // B's output (queued in B) named in A's queue, as a payload of A would name it.
    await jobIn(a.tenantId, PRINT_RENDER_JOB, { outputId: b.printOutputId });
    const bBefore = await fingerprint(w.b);
    const from = readFakePdfs().length;
    objectCalls.length = 0;
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    const renders = ran.filter((r) => r.job === PRINT_RENDER_JOB);
    expect(renders.length).toBeGreaterThanOrEqual(2);
    expect(renders.map((r) => r.outcome).filter((o) => o !== 'done')).toEqual([]);
    // Control: A's output is made, from A's record, as A's owner.
    expect(await readOutput(w.a.db, outputId)).toMatchObject({ state: 'done' });
    const made = readFakePdfs().slice(from);
    expect(made.some((p) => p.html.includes(`${w.a.sentinel} record`))).toBe(true);
    // Nothing of B was printed, read, written or signed; B's id found no row in A.
    for (const p of made) expect(leaksOf(p, w.b)).toEqual([]);
    expect(callsBeyond(a.tenantId)).toEqual([]);
    expect(objectCalls.filter((c) => c.op === 'write').length).toBeGreaterThanOrEqual(1);
    expect(await readOutput(w.a.db, b.printOutputId)).toBeNull();
    expect(await readOutput(w.b.db, b.printOutputId)).toMatchObject({
      state: 'queued',
      fileId: null,
    });
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    // Control: the same payload in B's own queue makes B's file, from B's record.
    await jobIn(b.tenantId, PRINT_RENDER_JOB, { outputId: b.printOutputId });
    await runJobsUntilIdle({ tenantIds: [b.tenantId] });
    expect(await readOutput(w.b.db, b.printOutputId)).toMatchObject({ state: 'done' });
  });

  it("T10A case 8: tenant job print.outputs.cleanup: the cleanup of A leaves B's expired, failed and stuck rows and their files untouched", async () => {
    const a = w.a.ids;
    const b = w.b.ids;
    const ofA = await seedRows(w.a);
    const ofB = await seedRows(w.b);
    const bBefore = await fingerprint(w.b);
    objectCalls.length = 0;
    await jobIn(a.tenantId, PRINT_OUTPUTS_CLEANUP_JOB, {});
    const ran = await runJobsUntilIdle({ tenantIds: [a.tenantId] });
    expect(ran.filter((r) => r.job === PRINT_OUTPUTS_CLEANUP_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    // Control: A's rows are taken: the expired one with its bytes, the failed one's file, the
    // stuck one failed.
    expect(await rowOf(w.a, ofA.expired.id)).toMatchObject({ state: 'expired' });
    expect(await storedIn(w.a, ofA.expired.fileId)).toBe(false);
    expect(await rowOf(w.a, ofA.failed.id)).toMatchObject({ state: 'failed', file_id: null });
    expect(await storedIn(w.a, ofA.failed.fileId)).toBe(false);
    expect(await rowOf(w.a, ofA.stuck.id)).toMatchObject({
      state: 'failed',
      error: 'print_timeout',
    });
    // B's rows, files and objects are as they were; no object of B was touched.
    expect(callsBeyond(a.tenantId)).toEqual([]);
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    expect(await rowOf(w.b, ofB.expired.id)).toMatchObject({ state: 'done' });
    expect(await rowOf(w.b, ofB.failed.id)).toMatchObject({
      state: 'failed',
      file_id: ofB.failed.fileId,
    });
    expect(await rowOf(w.b, ofB.stuck.id)).toMatchObject({ state: 'queued' });
    expect(await storedIn(w.b, ofB.expired.fileId)).toBe(true);
    expect(await storedIn(w.b, ofB.failed.fileId)).toBe(true);
    // Control: B's own run takes them.
    await jobIn(b.tenantId, PRINT_OUTPUTS_CLEANUP_JOB, {});
    await runJobsUntilIdle({ tenantIds: [b.tenantId] });
    expect(await rowOf(w.b, ofB.expired.id)).toMatchObject({ state: 'expired' });
    expect(await storedIn(w.b, ofB.expired.fileId)).toBe(false);
    expect(await rowOf(w.b, ofB.stuck.id)).toMatchObject({ state: 'failed' });
  });
});

describe('T10A: the meta of the eight print procedures (design part 10, 4.2)', () => {
  it('gives each print procedure scope tenant, its feature and its effect', () => {
    const metaOf = (p: unknown) => {
      const meta = (p as { '~orpc': { meta: ProcedureMeta } })['~orpc'].meta;
      return { scope: meta.scope, feature: meta.feature, effect: meta.effect };
    };
    const tenant = (feature: string, effect: 'read' | 'change') => ({
      scope: 'tenant',
      feature,
      effect,
    });
    expect(
      Object.fromEntries(Object.entries(contract.print).map(([name, p]) => [name, metaOf(p)])),
    ).toEqual({
      templates: tenant('print.templates', 'read'),
      preview: tenant('print.templates', 'read'),
      render: tenant('print.templates', 'change'),
      emailPreview: tenant('print.emails', 'read'),
      outputGet: tenant('core', 'read'),
      outputList: tenant('core', 'read'),
      outputDownload: tenant('core', 'read'),
      outputAttach: tenant('files.attachments', 'change'),
    });
  });
});
