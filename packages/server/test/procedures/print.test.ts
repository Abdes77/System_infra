// The procedures `print.*` (step T10AS06; docs/design/part-10.md 2.6, 2.13, 2.19, 2.20 and 4.2
// "Procedures"), through the API of a CRM workspace with print templates (test/print/support.ts):
// - templates: the caller's own templates of a type, by title, in the request's language;
// - preview: the document as the caller may see it, `NOT_FOUND` for a page that is no template,
//   one the caller's roles do not reach or whose feature the tenant lacks, a record of another
//   type or none; `lang` falls back to English, a `timeZone` that is no IANA name is refused;
//   `strictProblems` of a `legal` template;
// - render: the row, its audit and event and the job; a `commandId` replayed; the limit of 10,
//   also with eleven calls at once; `print_preview` under an honoured preview header;
//   `print_unavailable` without a renderer or a file store;
// - outputGet, outputList: the caller's own rows only, paged by an opaque cursor;
// - outputDownload: `print_not_ready` before the job and after expiry, a 60-second download link
//   named from the title and the label, `print_stale` after a role change, after a publish and
//   after the record became unreadable;
// - the preview's HTML and the PDF's HTML are the same for a tenant whose logo is only in its
//   stored branding.
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/files.ts';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { LOCAL_DOWNLOAD_PATH, readLocalToken } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { permissionsVersion } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import { PRINT_RENDER_JOB } from '../../src/jobs/print-render.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { png } from '../branding/images.ts';
import {
  accessOf,
  inTenant,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printWorkspace,
  republish,
  TEMPLATES,
} from '../print/support.ts';
import { AMOUNT, COMPANY, DEAL, type Member, NAME, objectOf, ROLE_IDS, STAGE } from './support.ts';

/** A seam of the object store: `missing` makes the server see none. */
const files = vi.hoisted(() => ({ missing: false }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return { ...real, objectStore: () => (files.missing ? null : real.objectStore()) };
});

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** A template with the logo in its header and two fields in its body. */
const SHEET = newId();
/** A `legal` template that prints the amount (hidden from the role `limited`). */
const LEGAL = newId();
/** A print template whose `feature` no plan of the workspace holds. */
const LACKING = newId();
/** Reads the deals of stage `lead` only. */
const COND_ROLE = newId();

const sheet = printBlock(
  'print.document',
  { typeId: DEAL },
  {
    header: [printBlock('print.image', { source: { kind: 'logo' } })],
    body: [
      printBlock('print.field', { fieldId: NAME }),
      printBlock('print.field', { fieldId: STAGE }),
    ],
    footer: [],
  },
);
const legal = printBlock(
  'print.document',
  { typeId: DEAL, legal: true },
  { header: [], body: [printBlock('print.field', { fieldId: AMOUNT })], footer: [] },
);

/** The objects of the workspace besides `printObjects()`, published again by every publish. */
function extras(): ConfigObject[] {
  const lacking = pageWithRoot(
    LACKING,
    'x_print_lacking',
    printBlock('print.document', { typeId: DEAL }, { header: [], body: [], footer: [] }),
    'Lacking sheet',
  );
  (lacking.body as { feature: string }).feature = 'records.history';
  return [
    pageWithRoot(SHEET, 'x_print_sheet', sheet, 'Logo sheet'),
    pageWithRoot(LEGAL, 'x_print_legal', legal, 'Legal sheet'),
    lacking,
    {
      id: COND_ROLE,
      kind: 'role',
      key: 'x_print_cond',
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

const seedActor = { userId: null, staffId: null, requestId: 'print-procedures-seed' };
const PREVIEW = { 'x-config-preview': '1' };

let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let deal: RecordRow;
let company: RecordRow;
let objects: string;
let pdfDir: string;

const stubEnv = () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_SCAN', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objects);
  vi.stubEnv('FAKE_PDF_DIR', pdfDir);
  vi.stubEnv('PDF_RENDERER_URL', '');
};

interface Answer<T = unknown> {
  status: number;
  data: T;
}
interface Issues {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}
interface Output {
  id: string;
  source: string;
  format: string;
  state: string;
  title: string;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string;
  size: number | null;
  error: string | null;
  notices: { key: string; count: number }[];
  attached: boolean;
}
interface Preview {
  html: string;
  headerHtml: string | null;
  footerHtml: string | null;
  paper: { widthMm: number; heightMm: number; landscape: boolean };
  dir: string;
  title: string;
  notices: { key: string; count: number }[];
  strictProblems: string[];
}

/** Calls a procedure of `w` as `m`, with extra request headers. */
async function callIn<T>(
  w: { host: string },
  a: ReturnType<typeof testApp>,
  m: Member,
  procedure: string,
  input?: unknown,
  headers: Record<string, string> = {},
): Promise<Answer<T>> {
  const res = await a.fetch(
    new Request(`https://${w.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${w.host}`,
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
  callIn<T>(ws, app, m, procedure, input, headers);

/** The issues of a `VALIDATION` answer. */
const issuesOf = (a: Answer) => {
  expect(a.status, JSON.stringify(a.data)).toBe(422);
  expect((a.data as Issues).code).toBe('VALIDATION');
  return (a.data as Issues).data?.issues ?? [];
};
const expectNotFound = (a: Answer) => {
  expect(a.status, JSON.stringify(a.data)).toBe(404);
};

/** Asks for the PDF of `pageId` for `recordId` as `m`; answers the output id. */
async function render(m: Member, recordId = deal.id, pageId = SHEET): Promise<string> {
  const res = await call<{ outputId: string }>(m, 'print.render', { pageId, recordId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.outputId;
}

const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const download = (m: Member, outputId: string) =>
  call<{ url: string; expiresAt: string }>(m, 'print.outputDownload', { outputId });

/** The deal of stage `stage`, created by the admin. */
async function newDeal(name: string, stage = 'lead'): Promise<RecordRow> {
  const as = await accessOf(ws, ws.members.admin.userId);
  return as.store.create(DEAL, { values: { [NAME]: name, [STAGE]: stage } });
}

beforeAll(async () => {
  objects = mkdtempSync(join(tmpdir(), 'erp-print-proc-objects-'));
  pdfDir = mkdtempSync(join(tmpdir(), 'erp-print-proc-pdf-'));
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace(extras());
  const as = await accessOf(ws, ws.members.admin.userId);
  deal = await as.store.create(DEAL, {
    values: {
      [NAME]: `Printed deal ${newId().slice(-8)}`,
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 123400, currency: 'EUR' },
    },
  });
  company = await as.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Printed company' } });
  const logoFileId = await storeFile(ws.db, seedActor, {
    kind: 'logo',
    contentType: 'image/png',
    bytes: png(3, 3),
  });
  await withConn('migrator', 'platform', (c) =>
    c.query('update platform.tenants set branding = $2::jsonb where id = $1', [
      ws.tenantId,
      JSON.stringify({ logoFileId }),
    ]),
  );
  // An app made after the features were switched on; role assignments read on every request.
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  await run();
}, 240_000);

beforeEach(() => {
  stubEnv();
  files.missing = false;
});
afterEach(() => {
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

describe('print.templates', () => {
  it("lists the caller's own print templates of a type by title, in the request's language", async () => {
    const admin = await call<{ templates: { pageId: string; title: string }[] }>(
      ws.members.admin,
      'print.templates',
      { typeId: DEAL },
    );
    expect(admin.status, JSON.stringify(admin.data)).toBe(200);
    expect(admin.data.templates).toEqual([
      { pageId: TEMPLATES.adminOnly, title: 'Admin sheet' },
      { pageId: TEMPLATES.deal, title: 'Deal sheet' },
      { pageId: LEGAL, title: 'Legal sheet' },
      { pageId: SHEET, title: 'Logo sheet' },
    ]);
    // The page for admins only is not the sales member's; e-mail, plain and broken pages never.
    const sales = await call<{ templates: { pageId: string }[] }>(
      ws.members.sales,
      'print.templates',
      { typeId: DEAL },
    );
    expect(sales.data.templates.map((t) => t.pageId)).toEqual([TEMPLATES.deal, LEGAL, SHEET]);
    const fr = await call<{ templates: { title: string }[] }>(
      ws.members.admin,
      'print.templates',
      { typeId: DEAL },
      { 'accept-language': 'fr-FR,fr;q=0.9' },
    );
    expect(fr.data.templates.map((t) => t.title).slice(0, 2)).toEqual([
      'Fiche admin',
      'Fiche affaire',
    ]);
    const companies = await call<{ templates: unknown[] }>(ws.members.admin, 'print.templates', {
      typeId: COMPANY,
    });
    expect(companies.data.templates).toEqual([
      { pageId: TEMPLATES.company, title: 'Company sheet' },
    ]);
    const none = await call(ws.members.admin, 'print.templates', { typeId: newId() });
    expect(none.data).toEqual({ templates: [] });
  });
});

describe('print.preview', () => {
  it('builds the document as the caller may see it', async () => {
    const res = await call<Preview>(ws.members.admin, 'print.preview', {
      pageId: SHEET,
      recordId: deal.id,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const doc = res.data;
    expect(doc.html).toContain(deal.values[NAME] as string);
    expect(doc.html).toContain('Lead');
    expect(doc.headerHtml).toContain('data:image/png;base64,');
    expect(doc).toMatchObject({
      dir: 'ltr',
      title: 'Logo sheet',
      paper: { widthMm: 210, heightMm: 297, landscape: false },
      strictProblems: [],
    });
    expect(Array.isArray(doc.notices)).toBe(true);
  });

  it('prints in a catalog language only, and refuses a time zone that is no IANA name', async () => {
    const input = { pageId: SHEET, recordId: deal.id };
    const rtl = await call<Preview>(ws.members.admin, 'print.preview', { ...input, lang: 'ar-XB' });
    expect(rtl.status, JSON.stringify(rtl.data)).toBe(200);
    expect(rtl.data.dir).toBe('rtl');
    expect(rtl.data.html).toMatch(/<html[^>]* lang="ar-XB"/);
    const other = await call<Preview>(ws.members.admin, 'print.preview', { ...input, lang: 'fr' });
    expect(other.status).toBe(200);
    expect(other.data.dir).toBe('ltr');
    expect(other.data.html).toMatch(/<html[^>]* lang="en"/);
    const paris = await call(ws.members.admin, 'print.preview', {
      ...input,
      timeZone: 'Europe/Paris',
    });
    expect(paris.status).toBe(200);
    for (const timeZone of ['Mars/Olympus', 'not a zone', '+01:00', '../etc', '']) {
      const bad = await call(ws.members.admin, 'print.preview', { ...input, timeZone });
      expect(issuesOf(bad), timeZone).toEqual([{ path: 'timeZone', code: 'invalid' }]);
    }
  });

  it('lists the hidden fields of a legal template in strictProblems', async () => {
    const input = { pageId: LEGAL, recordId: deal.id };
    const limited = await call<Preview>(ws.members.limited, 'print.preview', input);
    expect(limited.status, JSON.stringify(limited.data)).toBe(200);
    expect(limited.data.strictProblems).toEqual([AMOUNT]);
    expect(limited.data.html).not.toContain('1,234');
    const admin = await call<Preview>(ws.members.admin, 'print.preview', input);
    expect(admin.data.strictProblems).toEqual([]);
    expect(admin.data.html).toContain('1,234');
    // Not legal: no list, the hidden amount simply prints empty.
    const plain = await call<Preview>(ws.members.limited, 'print.preview', {
      pageId: SHEET,
      recordId: deal.id,
    });
    expect(plain.data.strictProblems).toEqual([]);
  });

  it('is NOT_FOUND for a page that is no template, out of reach, of a missing feature, and for a record of another type or none', async () => {
    const as = (m: Member, pageId: string, recordId: string = deal.id) =>
      call(m, 'print.preview', { pageId, recordId });
    for (const pageId of [
      TEMPLATES.plain,
      TEMPLATES.broken,
      TEMPLATES.email,
      LACKING,
      newId(),
      'x',
    ]) {
      expectNotFound(await as(ws.members.admin, pageId));
    }
    expectNotFound(await as(ws.members.sales, TEMPLATES.adminOnly));
    expect((await as(ws.members.admin, TEMPLATES.adminOnly)).status).toBe(200);
    expectNotFound(await as(ws.members.admin, SHEET, company.id));
    expectNotFound(await as(ws.members.admin, SHEET, newId()));
    expectNotFound(await as(ws.members.admin, SHEET, 'not-an-id'));
    expect((await as(ws.members.admin, TEMPLATES.company, company.id)).status).toBe(200);
  });
});

describe('print.render', () => {
  it('creates the row, its audit and event, and queues the job', async () => {
    const admin = ws.members.admin;
    const res = await call<{ outputId: string }>(admin, 'print.render', {
      pageId: SHEET,
      recordId: deal.id,
      lang: 'ar-XB',
      timeZone: 'europe/paris',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const id = res.data.outputId;
    const row = await readOutput(ws.db, id);
    expect(row).toMatchObject({
      userId: admin.userId,
      source: 'print',
      format: 'pdf',
      pageId: SHEET,
      typeId: DEAL,
      recordId: deal.id,
      lang: 'ar-XB',
      timeZone: 'Europe/Paris',
      state: 'queued',
      permVersion: permissionsVersion([ROLE_IDS.admin], ws.version),
    });
    const ids = { outputId: id, pageId: SHEET, typeId: DEAL, recordId: deal.id };
    const audit = await inTenant<{ detail: unknown; actor_user_id: string }>(
      ws.tenantId,
      `select detail, actor_user_id::text as actor_user_id from tenant.audit_log
        where tenant_id = $1::uuid and action = 'print.requested' and object_kind = 'print_output'
          and object_id = $2`,
      [ws.tenantId, id],
    );
    expect(audit).toEqual([{ detail: ids, actor_user_id: admin.userId }]);
    const events = await inTenant<{ topic: string; payload: unknown }>(
      ws.tenantId,
      `select topic, payload from tenant.outbox
        where tenant_id = $1::uuid and payload->>'outputId' = $2 order by topic`,
      [ws.tenantId, id],
    );
    expect(events.map((e) => e.topic)).toEqual([`job.${PRINT_RENDER_JOB}`, 'print.requested']);
    expect(events[1]?.payload).toEqual(ids);
    expect(events[0]?.payload).toMatchObject({ outputId: id });
    await run();
    expect((await readOutput(ws.db, id))?.state).toBe('done');
  });

  it('answers the first output for a repeated commandId, and refuses the id for another request', async () => {
    const admin = ws.members.admin;
    const commandId = newId();
    const input = { pageId: SHEET, recordId: deal.id, commandId };
    const first = await call<{ outputId: string }>(admin, 'print.render', input);
    const again = await call<{ outputId: string }>(admin, 'print.render', input);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    expect(again.data.outputId).toBe(first.data.outputId);
    const rows = await inTenant(
      ws.tenantId,
      `select id from tenant.print_outputs where tenant_id = $1::uuid and user_id = $2::uuid
          and created_at > now() - interval '1 minute' and id = $3::uuid`,
      [ws.tenantId, admin.userId, first.data.outputId],
    );
    expect(rows).toHaveLength(1);
    const audits = await inTenant(
      ws.tenantId,
      `select 1 from tenant.audit_log where tenant_id = $1::uuid and action = 'print.requested'
          and detail->>'outputId' = $2`,
      [ws.tenantId, first.data.outputId],
    );
    expect(audits).toHaveLength(1);
    const other = await call(admin, 'print.render', {
      ...input,
      recordId: (await newDeal('Other')).id,
    });
    expect(issuesOf(other)).toEqual([{ path: 'commandId', code: 'key_reused' }]);
    const bad = await call(admin, 'print.render', { ...input, commandId: 'not-a-uuid' });
    expect(issuesOf(bad)).toEqual([{ path: 'commandId', code: 'invalid_format' }]);
    await run();
  });

  it('allows 10 queued or running files per person, also for eleven requests at once', async () => {
    const viewer = ws.members.viewer;
    const input = { pageId: SHEET, recordId: deal.id };
    const answers = await Promise.all(
      Array.from({ length: 11 }, () => call<{ outputId: string }>(viewer, 'print.render', input)),
    );
    const ok = answers.filter((a) => a.status === 200);
    const refused = answers.filter((a) => a.status !== 200);
    expect(ok).toHaveLength(10);
    expect(refused).toHaveLength(1);
    expect(issuesOf(refused[0] as Answer)).toEqual([{ path: 'pageId', code: 'too_many' }]);
    expect(new Set(ok.map((a) => a.data.outputId)).size).toBe(10);
    const more = await call(viewer, 'print.render', input);
    expect(issuesOf(more)).toEqual([{ path: 'pageId', code: 'too_many' }]);
    // Another person is not limited by them.
    expect((await call(ws.members.sales, 'print.render', input)).status).toBe(200);
    // Once the job made them, the person may ask again.
    await run();
    expect((await call(viewer, 'print.render', input)).status).toBe(200);
    await run();
  });

  it('is refused with print_preview under an honoured preview header, and not for a header that is ignored', async () => {
    const input = { pageId: SHEET, recordId: deal.id };
    for (const value of ['1', 'live']) {
      const refused = await call(ws.members.admin, 'print.render', input, {
        'x-config-preview': value,
      });
      expect(issuesOf(refused)).toEqual([{ path: 'pageId', code: 'print_preview' }]);
    }
    // The sales member holds no builder permission: the header is ignored, the render goes on.
    const sales = await call(ws.members.sales, 'print.render', input, PREVIEW);
    expect(sales.status, JSON.stringify(sales.data)).toBe(200);
    // The preview itself answers under the header.
    expect((await call(ws.members.admin, 'print.preview', input, PREVIEW)).status).toBe(200);
    await run();
  });

  it('is refused with print_unavailable without a renderer or a file store', async () => {
    const input = { pageId: SHEET, recordId: deal.id };
    vi.stubEnv('PDF_RENDERER_URL', 'not-an-address');
    expect(issuesOf(await call(ws.members.admin, 'print.render', input))).toEqual([
      { path: 'pageId', code: 'print_unavailable' },
    ]);
    // The preview keeps working.
    expect((await call(ws.members.admin, 'print.preview', input)).status).toBe(200);
    vi.stubEnv('PDF_RENDERER_URL', '');
    files.missing = true;
    expect(issuesOf(await call(ws.members.admin, 'print.render', input))).toEqual([
      { path: 'pageId', code: 'print_unavailable' },
    ]);
  });

  it('is NOT_FOUND for a page or record the caller does not reach', async () => {
    expectNotFound(
      await call(ws.members.sales, 'print.render', {
        pageId: TEMPLATES.adminOnly,
        recordId: deal.id,
      }),
    );
    expectNotFound(
      await call(ws.members.admin, 'print.render', { pageId: TEMPLATES.plain, recordId: deal.id }),
    );
    expectNotFound(
      await call(ws.members.admin, 'print.render', { pageId: SHEET, recordId: company.id }),
    );
    expect(
      issuesOf(
        await call(ws.members.admin, 'print.render', {
          pageId: SHEET,
          recordId: deal.id,
          timeZone: 'Nowhere/Land',
        }),
      ),
    ).toEqual([{ path: 'timeZone', code: 'invalid' }]);
  });
});

describe('print.outputGet and print.outputList', () => {
  it("answer the caller's own rows only, newest first with a cursor", async () => {
    const mover = ws.mover;
    const first = await render(mover);
    const second = await render(mover);
    const third = await render(mover);
    const got = await call<Output>(mover, 'print.outputGet', { outputId: first });
    expect(got.status, JSON.stringify(got.data)).toBe(200);
    expect(got.data).toMatchObject({
      id: first,
      source: 'print',
      format: 'pdf',
      state: 'queued',
      title: 'Logo sheet',
      finishedAt: null,
      size: null,
      error: null,
      notices: [],
      attached: false,
    });
    expect(Object.keys(got.data).sort()).toEqual(
      [
        'id',
        'source',
        'format',
        'state',
        'title',
        'createdAt',
        'finishedAt',
        'expiresAt',
        'size',
        'error',
        'notices',
        'attached',
      ].sort(),
    );
    // Another person of the same tenant: NOT_FOUND, and not in their list.
    expectNotFound(await call(ws.members.admin, 'print.outputGet', { outputId: first }));
    expectNotFound(await call(mover, 'print.outputGet', { outputId: newId() }));
    expectNotFound(await call(mover, 'print.outputGet', { outputId: 'x' }));
    const adminList = await call<{ items: Output[] }>(ws.members.admin, 'print.outputList', {});
    expect(adminList.data.items.map((i) => i.id)).not.toContain(first);

    const page1 = await call<{ items: Output[]; nextCursor: string | null }>(
      mover,
      'print.outputList',
      { limit: 2 },
    );
    expect(page1.status, JSON.stringify(page1.data)).toBe(200);
    expect(page1.data.items.map((i) => i.id)).toEqual([third, second]);
    expect(page1.data.nextCursor).toEqual(expect.any(String));
    const page2 = await call<{ items: Output[]; nextCursor: string | null }>(
      mover,
      'print.outputList',
      { limit: 2, cursor: page1.data.nextCursor },
    );
    expect(page2.data.items.map((i) => i.id)).toEqual([first]);
    expect(page2.data.nextCursor).toBeNull();
    const all = await call<{ items: Output[] }>(mover, 'print.outputList');
    expect(all.status).toBe(200);
    expect(all.data.items.map((i) => i.id)).toEqual([third, second, first]);
    expect(issuesOf(await call(mover, 'print.outputList', { cursor: 'nope!' }))).toEqual([
      { path: 'cursor', code: 'invalid_cursor' },
    ]);
    expect((await call(mover, 'print.outputList', { limit: 51 })).status).toBe(400);
    expect((await call(mover, 'print.outputList', { limit: 0 })).status).toBe(400);
    await run();
    const done = await call<Output>(mover, 'print.outputGet', { outputId: first });
    expect(done.data.state).toBe('done');
    expect(done.data.size).toBeGreaterThan(0);
    expect(done.data.finishedAt).not.toBeNull();
  });
});

describe('print.outputDownload', () => {
  it('is print_not_ready until done and after expiry, then a 60-second download named from title and label', async () => {
    const admin = ws.members.admin;
    const id = await render(admin);
    expect(issuesOf(await download(admin, id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    expectNotFound(await download(ws.members.sales, id));
    await run();
    expectNotFound(await download(ws.members.sales, id));
    const res = await download(admin, id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const left = new Date(res.data.expiresAt).getTime() - Date.now();
    expect(left).toBeGreaterThan(50_000);
    expect(left).toBeLessThanOrEqual(61_000);
    expect(res.data.url.startsWith(LOCAL_DOWNLOAD_PATH)).toBe(true);
    const facts = readLocalToken(res.data.url.slice(LOCAL_DOWNLOAD_PATH.length), 'download');
    const row = await readOutput(ws.db, id);
    expect(facts).toMatchObject({
      purpose: 'download',
      tenantId: ws.tenantId,
      fileId: row?.fileId,
      contentType: 'application/octet-stream',
    });
    expect(facts?.disposition?.startsWith('attachment;')).toBe(true);
    expect(decodeURIComponent(facts?.disposition ?? '')).toContain(
      `Logo sheet - ${deal.values[NAME] as string}.pdf`,
    );
    // Expired: not ready any more.
    await inTenant(
      ws.tenantId,
      `update tenant.print_outputs set expires_at = now() - interval '1 second'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, id],
    );
    expect(issuesOf(await download(admin, id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
  });

  it('is print_not_ready for a failed file and print_unavailable without a file store', async () => {
    const admin = ws.members.admin;
    const id = await render(admin);
    await inTenant(
      ws.tenantId,
      `update tenant.print_outputs set state = 'failed', error = 'renderer_failed'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, id],
    );
    expect(issuesOf(await download(admin, id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    const got = await call<Output>(admin, 'print.outputGet', { outputId: id });
    expect(got.data).toMatchObject({ state: 'failed', error: 'renderer_failed' });
    const done = await render(admin);
    await run();
    files.missing = true;
    expect(issuesOf(await download(admin, done))).toEqual([
      { path: 'outputId', code: 'print_unavailable' },
    ]);
  });

  it('is print_stale after the person’s roles changed', async () => {
    const mover = ws.mover;
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    const id = await render(mover);
    await run();
    expect((await download(mover, id)).status).toBe(200);
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer, ROLE_IDS.sales]);
    expect(issuesOf(await download(mover, id))).toEqual([
      { path: 'outputId', code: 'print_stale' },
    ]);
    // The same roles again: the file is the person's again.
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    expect((await download(mover, id)).status).toBe(200);
  });

  it('is print_stale after the record became unreadable for the person', async () => {
    const mover = ws.mover;
    const lead = await newDeal(`Lead ${newId().slice(-6)}`);
    await setUserRoles(ws.db, seedActor, mover.userId, [COND_ROLE]);
    const id = await render(mover, lead.id);
    await run();
    expect((await download(mover, id)).status).toBe(200);
    const as = await accessOf(ws, ws.members.admin.userId);
    await as.store.update(DEAL, lead.id, {
      expectedVersion: lead.version,
      values: { [STAGE]: 'won' },
    });
    expect(issuesOf(await download(mover, id))).toEqual([
      { path: 'outputId', code: 'print_stale' },
    ]);
    // Nor can the person ask for it again.
    expectNotFound(await call(mover, 'print.render', { pageId: SHEET, recordId: lead.id }));
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
  });

  it('is print_stale after a publish', async () => {
    const admin = ws.members.admin;
    const id = await render(admin);
    await run();
    expect((await download(admin, id)).status).toBe(200);
    await republish(ws, extras());
    expect(issuesOf(await download(admin, id))).toEqual([
      { path: 'outputId', code: 'print_stale' },
    ]);
    // A file made after the publish is given.
    const fresh = await render(admin);
    await run();
    expect((await download(admin, fresh)).status).toBe(200);
  });
});

describe('the logo of the stored branding', () => {
  it('is in the preview and in the PDF, whose HTML is the preview’s', async () => {
    const branded = await printWorkspace([
      pageWithRoot(SHEET, 'x_print_sheet', sheet, 'Logo sheet'),
    ]);
    const logo = png(4, 4);
    const logoFileId = await storeFile(branded.db, seedActor, {
      kind: 'logo',
      contentType: 'image/png',
      bytes: logo,
    });
    // The logo only in `platform.tenants.branding`: no theme publishes one.
    await withConn('migrator', 'platform', (c) =>
      c.query('update platform.tenants set branding = $2::jsonb where id = $1', [
        branded.tenantId,
        JSON.stringify({ logoFileId }),
      ]),
    );
    const as = await accessOf(branded, branded.members.admin.userId);
    const printed = await as.store.create(DEAL, {
      values: { [NAME]: 'Branded deal', [STAGE]: 'lead' },
    });
    // An app made after the branding was stored (the host stage keeps a tenant for a while).
    const brandedApp = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const input = { pageId: SHEET, recordId: printed.id };
    const admin = branded.members.admin;
    const preview = await callIn<Preview>(branded, brandedApp, admin, 'print.preview', input);
    expect(preview.status, JSON.stringify(preview.data)).toBe(200);
    expect(preview.data.headerHtml).toContain(
      `data:image/png;base64,${Buffer.from(logo).toString('base64')}`,
    );
    const asked = await callIn<{ outputId: string }>(
      branded,
      brandedApp,
      admin,
      'print.render',
      input,
    );
    expect(asked.status, JSON.stringify(asked.data)).toBe(200);
    const before = readFakePdfs().length;
    await runJobsUntilIdle({ tenantIds: [branded.tenantId] });
    expect((await readOutput(branded.db, asked.data.outputId))?.state).toBe('done');
    const made = readFakePdfs().slice(before);
    expect(made).toHaveLength(1);
    expect(made[0]?.html).toBe(preview.data.html);
    expect(made[0]?.headerHtml).toBe(preview.data.headerHtml);
    expect(made[0]?.footerHtml).toBe(preview.data.footerHtml);
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [branded.tenantId]);
    });
  }, 120_000);
});
