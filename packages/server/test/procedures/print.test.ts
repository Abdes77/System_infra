// The procedures `print.*` (step T10AS06; docs/design/part-10.md 2.6, 2.13, 2.19, 2.20 and 4.2
// "Procedures"), through the API of a CRM workspace with print templates (test/print/support.ts):
// - templates: the caller's own templates of a type, by title, in the request's language;
// - preview: the document as the caller may see it, `NOT_FOUND` for a page that is no template,
//   one the caller's roles do not reach or whose feature the tenant lacks, a record of another
//   type or none; `lang` falls back to English, a `timeZone` that is no IANA name is refused;
//   `strictProblems` of a `legal` template, only for a holder of `config.edit.pages`;
// - render: the row, its audit and event and the job; a `commandId` replayed; the limit of 10,
//   also with eleven calls at once; `print_preview` under an honoured preview header;
//   `print_unavailable` without a renderer or a file store;
// - outputGet, outputList: the caller's own rows only, paged by an opaque cursor, without the
//   notice of hidden fields, also of a row stored before;
// - outputDownload: `print_not_ready` before the job and after expiry, a 60-second download link
//   named from the title and the label, `print_stale` after a role change, after a publish and
//   after the record became unreadable;
// - the preview's HTML and the PDF's HTML are the same for a tenant whose logo is only in its
//   stored branding;
// - outputAttach (T10AS07): the file becomes an attachment of the record, which `files.info` and
//   `files.download` then serve and the cleanup leaves; every refusal (a field read-only, hidden
//   or of another kind, a record the caller may not update or read, a stale version, another
//   person's output, an expired, failed, attached or stale output) and an error of the save leave
//   the file an unclaimed output; a crash after the first step is repaired by the daily jobs.
import { Buffer } from 'node:buffer';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type * as RecordsModule from '@erp/records';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/files.ts';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { LOCAL_DOWNLOAD_PATH, readLocalToken } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { permissionsVersion } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import { FILES_SWEEP_JOB } from '../../src/jobs/file-jobs.ts';
import { PRINT_OUTPUTS_CLEANUP_JOB } from '../../src/jobs/print-outputs-cleanup.ts';
import { PRINT_RENDER_JOB } from '../../src/jobs/print-render.ts';
import { ATTACH_EXPIRY_MARGIN_SECONDS, attachStart, readOutput } from '../../src/print/outputs.ts';
import { testApp } from '../../src/testing.ts';
import { png } from '../branding/images.ts';
import {
  accessOf,
  attachmentOf,
  grantFeatures,
  HIDING_ROLE,
  IMAGE_FIELD,
  inTenant,
  type PrintWorkspace,
  pageWithRoot,
  printBlock,
  printObjects,
  printWorkspace,
  republish,
  SECRET_IMAGE,
  TEMPLATES,
} from '../print/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** A seam of the object store: `missing` makes the server see none. */
const files = vi.hoisted(() => ({ missing: false }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return { ...real, objectStore: () => (files.missing ? null : real.objectStore()) };
});
/** A seam of the record store: `broken` makes every `update` throw an error of no refusal. */
const saves = vi.hoisted(() => ({ broken: false }));
vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof RecordsModule>();
  return {
    ...real,
    createRecordStore: (deps: Parameters<typeof real.createRecordStore>[0]) => {
      const store = real.createRecordStore(deps);
      return {
        ...store,
        update: (...args: Parameters<typeof store.update>) =>
          saves.broken ? Promise.reject(new Error('the save broke')) : store.update(...args),
      };
    },
  };
});

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** A template with the logo in its header and two fields in its body. */
const SHEET = newId();
/** A `legal` template that prints the amount (hidden from the role `limited`). */
const LEGAL = newId();
/** A print template whose `feature` no plan of the workspace holds. */
const LACKING = newId();
/** An e-mail template: the subject holds the name and the amount, the body the amount. */
const MAIL = newId();
/** An e-mail template whose subject holds the day in the time zone it is built in. */
const DAY_MAIL = newId();
/** An e-mail template for the role `admin` only. */
const ADMIN_MAIL = newId();
/** An e-mail template whose `feature` no plan of the workspace holds. */
const LACKING_MAIL = newId();
/** Reads the deals of stage `lead` only. */
const COND_ROLE = newId();
/** Reads and updates every deal; `IMAGE_FIELD` is read-only for it. */
const READONLY_ROLE = newId();
/** Reads and updates the deals of stage `lead` only. */
const COND_WRITE_ROLE = newId();
/** Edits pages (`config.edit.pages`) and reads every deal, never its amount. */
const EDITOR_ROLE = newId();
/** The condition of the deals of stage `lead`. */
const leadsOnly = { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } } };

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

const mailOf = (subject: string) =>
  printBlock(
    'email.document',
    { typeId: DEAL, subject: { en: subject }, preheader: { en: 'Stage {= stage }' } },
    { body: [printBlock('print.field', { fieldId: AMOUNT })] },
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
  const adminMail = pageWithRoot(
    ADMIN_MAIL,
    'x_print_admin_mail',
    mailOf('Admin mail {= name }'),
    'Admin mail',
  );
  (adminMail.body as { roles: string[] }).roles = [ROLE_IDS.admin];
  const lackingMail = pageWithRoot(
    LACKING_MAIL,
    'x_print_lacking_mail',
    mailOf('Lacking mail'),
    'Lacking mail',
  );
  (lackingMail.body as { feature: string }).feature = 'records.history';
  return [
    pageWithRoot(SHEET, 'x_print_sheet', sheet, 'Logo sheet'),
    pageWithRoot(MAIL, 'x_print_mail', mailOf('Deal {= name } [{= amount }]'), 'Deal mail'),
    pageWithRoot(DAY_MAIL, 'x_print_day_mail', mailOf('Day {= TODAY() }'), 'Day mail'),
    adminMail,
    lackingMail,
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
    {
      id: COND_WRITE_ROLE,
      kind: 'role',
      key: 'x_print_cond_write',
      rev: 1,
      body: {
        name: { en: 'Leads only, updated' },
        grants: {},
        rules: {
          [DEAL]: {
            read: { allow: true, when: leadsOnly },
            update: { allow: true, when: leadsOnly },
          },
        },
      },
    } as ConfigObject,
    {
      id: EDITOR_ROLE,
      kind: 'role',
      key: 'x_print_editor',
      rev: 1,
      body: {
        name: { en: 'Page editor' },
        grants: { 'config.edit.pages': true },
        rules: { [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden' } } },
      },
    } as ConfigObject,
    {
      id: READONLY_ROLE,
      kind: 'role',
      key: 'x_print_readonly',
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
  vi.stubEnv('FILES_SCAN', 'eicar');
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

/**
 * Runs the workspace's jobs as a worker that reads the roles each person holds now (the shared
 * role cache of the jobs' `recipientAccess` emptied first, as `app` reads role assignments on
 * every call): a made file records the roles it was built under (T10AS12).
 */
const run = () => {
  resetLoaderCaches();
  return runJobsUntilIdle({ tenantIds: [ws.tenantId] });
};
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
  // A preview as roles, for the case of `strictProblems`.
  await grantFeatures(ws.tenantId, ['builder.role_preview']);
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
  saves.broken = false;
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

  it('names the hidden fields of a legal template in strictProblems only to a holder of config.edit.pages', async () => {
    const input = { pageId: LEGAL, recordId: deal.id };
    const preview = async (m: Member, headers?: Record<string, string>, pageId = LEGAL) => {
      const res = await call<Preview>(m, 'print.preview', { ...input, pageId }, headers);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.html).not.toContain('1,234');
      return res.data;
    };
    // Without the right: nothing is said, in no part of the answer, also under a preview header
    // (which is ignored for them).
    for (const headers of [{}, PREVIEW, { 'x-config-preview': 'live' }]) {
      const doc = await preview(ws.members.limited, headers);
      expect(doc.strictProblems).toEqual([]);
      expect(doc.notices.filter((n) => n.key.includes('hidden'))).toEqual([]);
      expect(JSON.stringify(doc)).not.toContain(AMOUNT);
    }
    // With it, on their own published grants: the field hidden from them, with and without the
    // header; a template that is not legal has none.
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [EDITOR_ROLE]);
    try {
      for (const headers of [{}, PREVIEW]) {
        expect((await preview(ws.mover, headers)).strictProblems).toEqual([AMOUNT]);
      }
      expect((await preview(ws.mover, {}, SHEET)).strictProblems).toEqual([]);
    } finally {
      await setUserRoles(ws.db, seedActor, ws.mover.userId, [ROLE_IDS.viewer]);
    }
    // An admin who previews as a role without the right still holds it: what is hidden from that
    // role is named to them.
    const asLimited = { ...PREVIEW, 'x-config-preview-roles': LIMITED_ROLE };
    expect((await preview(ws.members.admin, asLimited)).strictProblems).toEqual([AMOUNT]);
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

interface EmailPreview {
  subject: string;
  html: string;
  text: string;
}

describe('print.emailPreview', () => {
  const email = (m: Member, pageId: string, recordId?: string, headers?: Record<string, string>) =>
    call<EmailPreview>(m, 'print.emailPreview', { pageId, recordId }, headers);

  it('answers the subject, the HTML and the text, and writes nothing', async () => {
    const before = await inTenant<{ n: number }>(
      ws.tenantId,
      `select (select count(*) from tenant.audit_log where tenant_id = $1::uuid)::int
            + (select count(*) from tenant.print_outputs where tenant_id = $1::uuid)::int as n`,
      [ws.tenantId],
    );
    const res = await email(ws.members.admin, MAIL, deal.id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.subject).toBe(`Deal ${deal.values[NAME] as string} [€1,234.00]`);
    expect(res.data.html).toContain('1,234.00');
    expect(res.data.html).toMatch(/<html[^>]* lang="en"/);
    expect(res.data.html).toContain('Stage Lead');
    expect(res.data.text).toContain('1,234.00');
    expect(Object.keys(res.data).sort()).toEqual(['html', 'subject', 'text']);
    const after = await inTenant<{ n: number }>(
      ws.tenantId,
      `select (select count(*) from tenant.audit_log where tenant_id = $1::uuid)::int
            + (select count(*) from tenant.print_outputs where tenant_id = $1::uuid)::int as n`,
      [ws.tenantId],
    );
    expect(after).toEqual(before);
  });

  it('builds with no record: empty segments and no values', async () => {
    const res = await email(ws.members.admin, MAIL);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.subject).toBe('Deal []');
    expect(res.data.html).not.toContain('1,234');
  });

  it('prints a field the caller may not see blank in the subject, the HTML and the text', async () => {
    const res = await email(ws.members.limited, MAIL, deal.id);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.subject).toBe(`Deal ${deal.values[NAME] as string} []`);
    for (const part of [res.data.subject, res.data.html, res.data.text]) {
      expect(part).not.toContain('1,234');
    }
  });

  it("is in the caller's language, English when it is not a language of the catalogs", async () => {
    const fr = await email(ws.members.admin, MAIL, deal.id, {
      'accept-language': 'fr-FR,fr;q=0.9',
    });
    expect(fr.status).toBe(200);
    expect(fr.data.html).toMatch(/<html[^>]* lang="fr-FR"/);
    const bad = await email(ws.members.admin, MAIL, deal.id, { 'accept-language': '<x>' });
    expect(bad.status).toBe(200);
    expect(bad.data.html).toMatch(/<html[^>]* lang="en"/);
  });

  it('is in the language asked for, whatever the request accepts; one of no catalog is English', async () => {
    const { admin } = ws.members;
    const accepts = { 'accept-language': 'fr-FR,fr;q=0.9' };
    const ask = (lang: string) =>
      call<EmailPreview>(
        admin,
        'print.emailPreview',
        { pageId: MAIL, recordId: deal.id, lang },
        accepts,
      );
    const rtl = await ask('ar-XB');
    expect(rtl.status, JSON.stringify(rtl.data)).toBe(200);
    expect(rtl.data.html).toMatch(/<html[^>]* lang="ar-XB"/);
    expect(rtl.data.html).toMatch(/<html[^>]* dir="rtl"/);
    for (const lang of ['fr', '<x>', '']) {
      const other = await ask(lang);
      expect(other.status, lang).toBe(200);
      expect(other.data.html, lang).toMatch(/<html[^>]* lang="en"/);
    }
  });

  it('is in the time zone asked for, UTC without one, and refuses one that is no IANA name', async () => {
    const day = async (timeZone?: string) => {
      const res = await call<EmailPreview>(ws.members.admin, 'print.emailPreview', {
        pageId: DAY_MAIL,
        recordId: deal.id,
        ...(timeZone === undefined ? {} : { timeZone }),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.subject).toMatch(/^Day .*\d/);
      return res.data.subject;
    };
    // 25 hours apart: never the same day.
    expect(await day('Pacific/Kiritimati')).not.toBe(await day('Pacific/Pago_Pago'));
    // Asked before and after, so a midnight between the calls does not matter.
    const before = await day('UTC');
    const without = await day();
    expect([before, await day('UTC')]).toContain(without);
    for (const timeZone of ['Mars/Olympus', 'not a zone', '+01:00', '../etc', '']) {
      const input = { pageId: DAY_MAIL, recordId: deal.id, timeZone };
      const bad = await call(ws.members.admin, 'print.emailPreview', input);
      expect(issuesOf(bad), timeZone).toEqual([{ path: 'timeZone', code: 'invalid' }]);
    }
  });

  it('is NOT_FOUND for a print template, a page out of reach or of a missing feature, and for a record the caller cannot read', async () => {
    const { admin, sales } = ws.members;
    for (const pageId of [
      SHEET,
      TEMPLATES.deal,
      TEMPLATES.plain,
      TEMPLATES.broken,
      LACKING_MAIL,
      newId(),
      'x',
    ]) {
      expectNotFound(await email(admin, pageId, deal.id));
      expectNotFound(await email(admin, pageId));
    }
    expectNotFound(await email(sales, ADMIN_MAIL, deal.id));
    expect((await email(admin, ADMIN_MAIL, deal.id)).status).toBe(200);
    // A record of another type, none that exists, no id at all.
    expectNotFound(await email(admin, MAIL, company.id));
    expectNotFound(await email(admin, MAIL, newId()));
    expectNotFound(await email(admin, MAIL, 'not-an-id'));
    // A record the caller's role does not let them read.
    const mover = ws.mover;
    await setUserRoles(ws.db, seedActor, mover.userId, [COND_ROLE]);
    try {
      const won = await newDeal('Email won', 'won');
      expectNotFound(await email(mover, MAIL, won.id));
      expect((await email(mover, MAIL, deal.id)).status).toBe(200);
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
  });

  it('is NOT_FOUND for every page while the tenant lacks the feature print.emails', async () => {
    const bare = await crmWorkspace('standard', printObjects());
    const bareApp = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const res = await callIn<EmailPreview>(
      bare,
      bareApp,
      bare.members.admin,
      'print.emailPreview',
      {
        pageId: TEMPLATES.email,
      },
    );
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    // Control: the same call once the feature is on (an app made after it was switched on).
    await grantFeatures(bare.tenantId, ['print.emails']);
    const on = await callIn<EmailPreview>(
      bare,
      testApp({ roles: createRoleCache({ ttlMs: 0 }) }),
      bare.members.admin,
      'print.emailPreview',
      { pageId: TEMPLATES.email },
    );
    expect(on.status, JSON.stringify(on.data)).toBe(200);
  }, 120_000);

  it('builds the draft template for an author under the preview header, the published one for anyone else', async () => {
    const { admin, sales } = ws.members;
    const draft = await call<{ draft: { rev: number; doc: { objects: ConfigObject[] } } }>(
      admin,
      'builder.draftGet',
    );
    expect(draft.status, JSON.stringify(draft.data)).toBe(200);
    const view = draft.data.draft;
    const page = view.doc.objects.find((o) => o.id === MAIL);
    if (!page) throw new Error('the template is not in the draft');
    const body = page.body as { root: { settings: Record<string, unknown> } };
    const applied = await call<{ rev: number }>(admin, 'builder.draftApply', {
      expectedRev: view.rev,
      ops: [
        {
          op: 'update',
          id: MAIL,
          body: {
            ...body,
            root: {
              ...body.root,
              settings: { ...body.root.settings, subject: { en: 'Draft mail {= name }' } },
            },
          },
        },
      ],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const subject = async (m: Member, headers?: Record<string, string>) => {
      const res = await email(m, MAIL, deal.id, headers);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data.subject;
    };
    const name = deal.values[NAME] as string;
    try {
      // Without the right to preview the header is ignored: the published template.
      expect(await subject(sales, PREVIEW)).toBe(`Deal ${name} [€1,234.00]`);
      // The author sees the draft with the header and the published template without it.
      expect(await subject(admin, PREVIEW)).toBe(`Draft mail ${name}`);
      expect(await subject(admin)).toBe(`Deal ${name} [€1,234.00]`);
    } finally {
      const discarded = await call(admin, 'builder.draftDiscard', {
        expectedRev: applied.data.rev,
      });
      expect(discarded.status, JSON.stringify(discarded.data)).toBe(200);
    }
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

describe('the notice of hidden fields', () => {
  it('is left out of outputGet and outputList, also for a row stored with it; the others stay', async () => {
    const sales = ws.members.sales;
    const id = await render(sales);
    await run();
    const others = [
      { key: 'print:notice.truncated', count: 1 },
      { key: 'reports:notice.firstRows', count: 2 },
    ];
    const stored = [others[0], { key: 'reports:notice.hidden', count: 3 }, others[1]];
    await inTenant(
      ws.tenantId,
      `update tenant.print_outputs set notices = $3::text::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, id, JSON.stringify(stored)],
    );
    expect((await readOutput(ws.db, id))?.notices).toEqual(stored);
    const got = await call<Output>(sales, 'print.outputGet', { outputId: id });
    expect(got.status, JSON.stringify(got.data)).toBe(200);
    expect(got.data.notices).toEqual(others);
    const list = await call<{ items: Output[] }>(sales, 'print.outputList', {});
    expect(list.data.items.find((i) => i.id === id)?.notices).toEqual(others);
    expect(JSON.stringify([got.data, list.data])).not.toContain('hidden');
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

describe('print.outputAttach', () => {
  interface FileRow {
    kind: string;
    record_id: string | null;
    field_id: string | null;
    deleted: boolean;
  }
  const fileRow = async (fileId: string): Promise<FileRow | undefined> =>
    (
      await inTenant<FileRow>(
        ws.tenantId,
        `select kind, record_id::text as record_id, field_id::text as field_id,
                deleted_at is not null as deleted
           from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
        [ws.tenantId, fileId],
      )
    )[0];
  /** The file is an output again: kind `print_output`, held by no record, not removed. */
  const expectOutputFile = async (fileId: string) => {
    expect(await fileRow(fileId)).toEqual({
      kind: 'print_output',
      record_id: null,
      field_id: null,
      deleted: false,
    });
  };

  /** A `done` output of `m` for `recordId`: its id and file id. */
  async function made(m: Member, recordId: string): Promise<{ outputId: string; fileId: string }> {
    const outputId = await render(m, recordId);
    await run();
    const row = await readOutput(ws.db, outputId);
    expect(row?.state).toBe('done');
    return { outputId, fileId: row?.fileId as string };
  }

  /** The record as the admin reads it now. */
  async function current(id: string): Promise<RecordRow> {
    const as = await accessOf(ws, ws.members.admin.userId);
    const row = await as.store.get(DEAL, id);
    if (!row) throw new Error('no record');
    return row;
  }

  /** `print.outputAttach` as `m`, with the record's version now unless `expectedVersion` is given. */
  async function attach(
    m: Member,
    outputId: string,
    recordId: string,
    fieldId = IMAGE_FIELD,
    expectedVersion?: number,
  ) {
    const version = expectedVersion ?? (await current(recordId)).version;
    return call<{ row: RecordRow }>(m, 'print.outputAttach', {
      outputId,
      typeId: DEAL,
      recordId,
      fieldId,
      expectedVersion: version,
    });
  }

  /** Queues `files.sweep` and `print.outputs.cleanup` for the workspace and runs the queue. */
  async function sweepAndCleanup(): Promise<void> {
    await commitChange(ws.db, {
      actor: seedActor,
      action: 'print.test',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await enqueueJob(tx, FILES_SWEEP_JOB, {});
        await enqueueJob(tx, PRINT_OUTPUTS_CLEANUP_JOB, {});
      },
      audit: () => ({}),
      events: () => [{ topic: 'print.test', payload: {} }],
    });
    const ran = (await run()).filter(
      (r) => r.job === FILES_SWEEP_JOB || r.job === PRINT_OUTPUTS_CLEANUP_JOB,
    );
    expect(new Set(ran.map((r) => r.job))).toEqual(
      new Set([FILES_SWEEP_JOB, PRINT_OUTPUTS_CLEANUP_JOB]),
    );
    expect(ran.every((r) => r.outcome === 'done')).toBe(true);
  }

  /** Moves the output's expiry into the past. */
  const expire = (outputId: string) =>
    inTenant(
      ws.tenantId,
      `update tenant.print_outputs set expires_at = now() - interval '1 hour'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, outputId],
    );

  const filesOf = (m: Member, recordId: string, fieldId = IMAGE_FIELD) =>
    call<{ files: { id: string; status: string }[] }>(m, 'files.info', {
      typeId: DEAL,
      recordId,
      fieldId,
    });

  it('adds the file to the field; files.info and files.download serve it through the record; the cleanup leaves it', async () => {
    const admin = ws.members.admin;
    const rec = await newDeal(`Attach ${newId().slice(-6)}`);
    // The field holds an upload already: the file is added after it.
    const upload = await attachmentOf(
      ws.tenantId,
      admin.userId,
      new TextEncoder().encode('%PDF-1.4 upload'),
      'application/pdf',
    );
    const as = await accessOf(ws, admin.userId);
    const holding = await as.store.update(DEAL, rec.id, {
      expectedVersion: rec.version,
      values: { [IMAGE_FIELD]: [upload] },
    });
    const { outputId, fileId } = await made(admin, rec.id);
    const res = await attach(admin, outputId, rec.id, IMAGE_FIELD, holding.version);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.row).toMatchObject({ id: rec.id, typeId: DEAL, version: holding.version + 1 });
    expect(res.data.row.values[IMAGE_FIELD]).toEqual([upload, fileId]);
    expect(await fileRow(fileId)).toEqual({
      kind: 'attachment',
      record_id: rec.id,
      field_id: IMAGE_FIELD,
      deleted: false,
    });
    const output = await readOutput(ws.db, outputId);
    expect(output).toMatchObject({ state: 'done' });
    expect(output?.attachedAt).not.toBeNull();
    const got = await call<Output>(admin, 'print.outputGet', { outputId });
    expect(got.data).toMatchObject({ state: 'done', attached: true });
    const ids = { outputId, typeId: DEAL, recordId: rec.id, fieldId: IMAGE_FIELD };
    const audit = await inTenant<{ detail: unknown; actor_user_id: string }>(
      ws.tenantId,
      `select detail, actor_user_id::text as actor_user_id from tenant.audit_log
        where tenant_id = $1::uuid and action = 'print.attached' and object_id = $2`,
      [ws.tenantId, outputId],
    );
    expect(audit).toEqual([{ detail: ids, actor_user_id: admin.userId }]);
    const events = await inTenant<{ payload: unknown }>(
      ws.tenantId,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'print.attached' and payload->>'outputId' = $2`,
      [ws.tenantId, outputId],
    );
    expect(events.map((e) => e.payload)).toEqual([ids]);

    // Served through the record, to the person who made it and to anyone who reads the record.
    for (const m of [admin, ws.members.viewer]) {
      const info = await filesOf(m, rec.id);
      expect(info.status, JSON.stringify(info.data)).toBe(200);
      expect(info.data.files.map((f) => f.id)).toEqual([upload, fileId]);
      const link = await call<{ url: string }>(m, 'files.download', {
        typeId: DEAL,
        recordId: rec.id,
        fieldId: IMAGE_FIELD,
        fileId,
      });
      expect(link.status, JSON.stringify(link.data)).toBe(200);
    }
    // Once attached, never again.
    expect(issuesOf(await attach(admin, outputId, rec.id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);

    // Past its expiry, the sweep and the cleanup leave the attached file alone.
    await expire(outputId);
    await sweepAndCleanup();
    expect((await readOutput(ws.db, outputId))?.state).toBe('done');
    expect((await fileRow(fileId))?.deleted).toBe(false);
    const after = await call<{ url: string }>(admin, 'files.download', {
      typeId: DEAL,
      recordId: rec.id,
      fieldId: IMAGE_FIELD,
      fileId,
    });
    expect(after.status, JSON.stringify(after.data)).toBe(200);
  });

  it('names the file for everybody who reads the record: the template and the day, nothing of a record or a field', async () => {
    const admin = ws.members.admin;
    const nameFor = async (m: Member, recordId: string) => {
      const info = await call<{ files: { name: string }[] }>(m, 'files.info', {
        typeId: DEAL,
        recordId,
        fieldId: IMAGE_FIELD,
      });
      expect(info.status, JSON.stringify(info.data)).toBe(200);
      return info.data.files.map((f) => f.name);
    };
    const dated = async (outputId: string) =>
      ((await readOutput(ws.db, outputId))?.finishedAt ?? '').slice(0, 10);

    const rec = await newDeal(`Secret customer ${newId().slice(-6)}`);
    const { outputId } = await made(admin, rec.id);
    expect((await attach(admin, outputId, rec.id)).status).toBe(200);
    const day = await dated(outputId);
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const m of [admin, ws.members.viewer]) {
      expect(await nameFor(m, rec.id)).toEqual([`Logo sheet ${day}.pdf`]);
    }

    // A title that names a field is withheld from whoever may not see the field
    // (configuration.md 5.9), and a name on a record is not: such a title is left out for all.
    const NAMED = newId();
    await republish(ws, [
      ...extras(),
      pageWithRoot(NAMED, 'x_print_named', sheet, 'Slip {= x_print_secret }'),
    ]);
    resetLoaderCaches();
    try {
      const other = await newDeal(`Other ${newId().slice(-6)}`);
      const id = await render(admin, other.id, NAMED);
      await run();
      expect((await attach(admin, id, other.id)).status).toBe(200);
      expect(await nameFor(admin, other.id)).toEqual([`Document ${await dated(id)}.pdf`]);
    } finally {
      await republish(ws, extras());
      resetLoaderCaches();
    }
  });

  it('is refused for a field the caller may not write, a hidden field and a field of another kind; the file stays an output', async () => {
    const mover = ws.mover;
    const rec = await newDeal(`Fields ${newId().slice(-6)}`);
    try {
      await setUserRoles(ws.db, seedActor, mover.userId, [READONLY_ROLE]);
      const readOnly = await made(mover, rec.id);
      expect(issuesOf(await attach(mover, readOnly.outputId, rec.id))).toEqual([
        { path: 'fieldId', code: 'read_only' },
      ]);
      await expectOutputFile(readOnly.fileId);
      expect(issuesOf(await attach(mover, readOnly.outputId, rec.id, NAME))).toEqual([
        { path: 'fieldId', code: 'not_attachment' },
      ]);
      expect(issuesOf(await attach(mover, readOnly.outputId, rec.id, newId()))).toEqual([
        { path: 'fieldId', code: 'unknown_field' },
      ]);
      await expectOutputFile(readOnly.fileId);

      await setUserRoles(ws.db, seedActor, mover.userId, [HIDING_ROLE]);
      const hidden = await made(mover, rec.id);
      expect(issuesOf(await attach(mover, hidden.outputId, rec.id, SECRET_IMAGE))).toEqual([
        { path: 'fieldId', code: 'unknown_field' },
      ]);
      await expectOutputFile(hidden.fileId);
      // Nothing was saved: the record keeps its version, the hidden field holds nothing.
      expect((await current(rec.id)).version).toBe(rec.version);
      expect((await current(rec.id)).values[SECRET_IMAGE] ?? null).toBeNull();
      // Control: the same person attaches to the field they may write.
      const ok = await attach(mover, hidden.outputId, rec.id);
      expect(ok.status, JSON.stringify(ok.data)).toBe(200);
      expect((await fileRow(hidden.fileId))?.record_id).toBe(rec.id);
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
  });

  it('is refused for a record the caller may not update or read and for a stale version; the file stays an output', async () => {
    const rec = await newDeal(`Records ${newId().slice(-6)}`);
    // The viewer reads deals and updates none.
    const viewer = await made(ws.members.viewer, rec.id);
    const forbidden = await attach(ws.members.viewer, viewer.outputId, rec.id);
    expect(forbidden.status, JSON.stringify(forbidden.data)).toBe(403);
    await expectOutputFile(viewer.fileId);
    // The sales member updates only the deals they own; the admin owns this one.
    const sales = await made(ws.members.sales, rec.id);
    expect((await attach(ws.members.sales, sales.outputId, rec.id)).status).toBe(403);
    await expectOutputFile(sales.fileId);
    expect((await current(rec.id)).version).toBe(rec.version);

    const admin = await made(ws.members.admin, rec.id);
    const stale = await attach(ws.members.admin, admin.outputId, rec.id, IMAGE_FIELD, 0);
    expect(stale.status, JSON.stringify(stale.data)).toBe(422);
    await expectOutputFile(admin.fileId);
    // Another save of the field in between: the version the caller holds is old.
    const upload = await attachmentOf(
      ws.tenantId,
      ws.members.admin.userId,
      new TextEncoder().encode('%PDF-1.4 between'),
      'application/pdf',
    );
    const as = await accessOf(ws, ws.members.admin.userId);
    await as.store.update(DEAL, rec.id, {
      expectedVersion: rec.version,
      values: { [IMAGE_FIELD]: [upload] },
    });
    const conflict = await attach(
      ws.members.admin,
      admin.outputId,
      rec.id,
      IMAGE_FIELD,
      rec.version,
    );
    expect(conflict.status, JSON.stringify(conflict.data)).toBe(409);
    await expectOutputFile(admin.fileId);
    // A record of another type than `typeId`, or none: NOT_FOUND.
    expectNotFound(await attach(ws.members.admin, admin.outputId, company.id, IMAGE_FIELD, 1));
    expectNotFound(await attach(ws.members.admin, admin.outputId, newId(), IMAGE_FIELD, 1));
    // The company itself: the field is none of its type.
    const companyField = await call(ws.members.admin, 'print.outputAttach', {
      outputId: admin.outputId,
      typeId: COMPANY,
      recordId: company.id,
      fieldId: IMAGE_FIELD,
      expectedVersion: company.version,
    });
    expect(issuesOf(companyField)).toEqual([{ path: 'fieldId', code: 'unknown_field' }]);
    await expectOutputFile(admin.fileId);
    // Control: with the version now, the admin attaches it.
    expect((await attach(ws.members.admin, admin.outputId, rec.id)).status).toBe(200);
  });

  it("is NOT_FOUND for another person's output, and print_not_ready for an expired, failed or attached one", async () => {
    const rec = await newDeal(`Outputs ${newId().slice(-6)}`);
    const admin = ws.members.admin;
    const theirs = await made(admin, rec.id);
    expectNotFound(await attach(ws.members.limited, theirs.outputId, rec.id));
    expectNotFound(await attach(admin, newId(), rec.id));
    await expectOutputFile(theirs.fileId);

    const expired = await made(admin, rec.id);
    await expire(expired.outputId);
    expect(issuesOf(await attach(admin, expired.outputId, rec.id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    await expectOutputFile(expired.fileId);

    // About to expire (within the margin): the cleanup could be removing its bytes, so no attach.
    const expiring = await made(admin, rec.id);
    await inTenant(
      ws.tenantId,
      `update tenant.print_outputs
          set expires_at = now() + make_interval(secs => $3::int)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, expiring.outputId, ATTACH_EXPIRY_MARGIN_SECONDS - 60],
    );
    expect(issuesOf(await attach(admin, expiring.outputId, rec.id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    await expectOutputFile(expiring.fileId);
    expect((await current(rec.id)).values[IMAGE_FIELD] ?? null).toBeNull();

    const queued = await render(admin, rec.id);
    expect(issuesOf(await attach(admin, queued, rec.id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    await run();
    const failed = await made(admin, rec.id);
    await inTenant(
      ws.tenantId,
      `update tenant.print_outputs set state = 'failed', error = 'renderer_failed'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, failed.outputId],
    );
    expect(issuesOf(await attach(admin, failed.outputId, rec.id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    await expectOutputFile(failed.fileId);

    // Attached once: a second attach, to another record, is refused.
    expect((await attach(admin, theirs.outputId, rec.id)).status).toBe(200);
    const other = await newDeal(`Outputs other ${newId().slice(-6)}`);
    expect(issuesOf(await attach(admin, theirs.outputId, other.id))).toEqual([
      { path: 'outputId', code: 'print_not_ready' },
    ]);
    expect((await fileRow(theirs.fileId))?.record_id).toBe(rec.id);
    expect((await current(other.id)).values[IMAGE_FIELD] ?? null).toBeNull();
  });

  it('is print_stale when the person’s roles changed since the file was made', async () => {
    const mover = ws.mover;
    const rec = await newDeal(`Stale ${newId().slice(-6)}`);
    try {
      await setUserRoles(ws.db, seedActor, mover.userId, [READONLY_ROLE]);
      const out = await made(mover, rec.id);
      // Now a role that may write the field, but the file was made under other permissions.
      await setUserRoles(ws.db, seedActor, mover.userId, [HIDING_ROLE]);
      expect(issuesOf(await attach(mover, out.outputId, rec.id))).toEqual([
        { path: 'outputId', code: 'print_stale' },
      ]);
      await expectOutputFile(out.fileId);
      // After a publish too.
      const admin = await made(ws.members.admin, rec.id);
      await republish(ws, extras());
      expect(issuesOf(await attach(ws.members.admin, admin.outputId, rec.id))).toEqual([
        { path: 'outputId', code: 'print_stale' },
      ]);
      await expectOutputFile(admin.fileId);
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
  });

  it('is print_stale, for download and attach, for a file of any source about a record that became unreadable', async () => {
    // permissions.md §5.2 names every file about one record, a print or a report export (T10AS12;
    // the re-check ran for prints only).
    const mover = ws.mover;
    const about = await newDeal(`About ${newId().slice(-6)}`);
    const target = await newDeal(`Target ${newId().slice(-6)}`);
    try {
      await setUserRoles(ws.db, seedActor, mover.userId, [COND_WRITE_ROLE]);
      const out = await made(mover, about.id);
      // The same file as an export about the record.
      await inTenant(
        ws.tenantId,
        `update tenant.print_outputs set source = 'report'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [ws.tenantId, out.outputId],
      );
      // Control: given while the record is the person's to read.
      expect((await download(mover, out.outputId)).status).toBe(200);
      // The record leaves what the person may read; the target stays theirs to update.
      const as = await accessOf(ws, ws.members.admin.userId);
      await as.store.update(DEAL, about.id, {
        expectedVersion: about.version,
        values: { [STAGE]: 'won' },
      });
      expect(issuesOf(await download(mover, out.outputId))).toEqual([
        { path: 'outputId', code: 'print_stale' },
      ]);
      expect(issuesOf(await attach(mover, out.outputId, target.id))).toEqual([
        { path: 'outputId', code: 'print_stale' },
      ]);
      await expectOutputFile(out.fileId);
      expect((await current(target.id)).values[IMAGE_FIELD] ?? null).toBeNull();
      // Control: a file of a record still readable is attached by the same role.
      const fresh = await made(mover, target.id);
      expect((await attach(mover, fresh.outputId, target.id)).status).toBe(200);
    } finally {
      await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    }
  });

  it('puts the kind back when the save throws an error that is no refusal', async () => {
    const rec = await newDeal(`Broken ${newId().slice(-6)}`);
    const out = await made(ws.members.admin, rec.id);
    saves.broken = true;
    const res = await attach(ws.members.admin, out.outputId, rec.id);
    saves.broken = false;
    expect(res.status, JSON.stringify(res.data)).toBe(500);
    await expectOutputFile(out.fileId);
    expect((await readOutput(ws.db, out.outputId))?.attachedAt).toBeNull();
    const undone = await inTenant(
      ws.tenantId,
      `select 1 from tenant.audit_log
        where tenant_id = $1::uuid and action = 'print.attach_undone' and object_id = $2`,
      [ws.tenantId, out.outputId],
    );
    expect(undone).toHaveLength(1);
    // The output is whole: the next attach works.
    expect((await attach(ws.members.admin, out.outputId, rec.id)).status).toBe(200);
  });

  it('survives a crash after the first step: the sweep keeps the file and the cleanup makes it an output again', async () => {
    const admin = ws.members.admin;
    const rec = await newDeal(`Crash ${newId().slice(-6)}`);
    const out = await made(admin, rec.id);
    const ref = { outputId: out.outputId, userId: admin.userId, fileId: out.fileId };
    // Step 1 alone, then the process ends.
    await attachStart(ws.db, seedActor, ref);
    expect((await fileRow(out.fileId))?.kind).toBe('attachment');
    // At once: the sweep keeps the file (its `created_at` is now); the cleanup leaves an attach
    // that may still be under way.
    await sweepAndCleanup();
    expect(await fileRow(out.fileId)).toMatchObject({ kind: 'attachment', deleted: false });
    // Two hours later (still within the sweep's 24 hours): the cleanup puts the kind back.
    await inTenant(
      ws.tenantId,
      `update tenant.file_objects set created_at = now() - interval '2 hours'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, out.fileId],
    );
    await sweepAndCleanup();
    await expectOutputFile(out.fileId);
    expect(await readOutput(ws.db, out.outputId)).toMatchObject({
      state: 'done',
      attachedAt: null,
    });
    expect((await download(admin, out.outputId)).status).toBe(200);
    // An output again: it can be attached.
    expect((await attach(admin, out.outputId, rec.id)).status).toBe(200);
  });

  it('survives a crash after the record claimed the file: the cleanup marks the output attached and never expires it', async () => {
    const admin = ws.members.admin;
    const rec = await newDeal(`Claimed ${newId().slice(-6)}`);
    const out = await made(admin, rec.id);
    const ref = { outputId: out.outputId, userId: admin.userId, fileId: out.fileId };
    await attachStart(ws.db, seedActor, ref);
    const as = await accessOf(ws, admin.userId);
    await as.store.update(DEAL, rec.id, {
      expectedVersion: rec.version,
      values: { [IMAGE_FIELD]: [out.fileId] },
    });
    // No third step. Past its expiry, the cleanup treats it as attached.
    await expire(out.outputId);
    await sweepAndCleanup();
    const row = await readOutput(ws.db, out.outputId);
    expect(row).toMatchObject({ state: 'done' });
    expect(row?.attachedAt).not.toBeNull();
    expect(await fileRow(out.fileId)).toEqual({
      kind: 'attachment',
      record_id: rec.id,
      field_id: IMAGE_FIELD,
      deleted: false,
    });
    await sweepAndCleanup();
    expect((await readOutput(ws.db, out.outputId))?.state).toBe('done');
    expect((await filesOf(admin, rec.id)).data.files.map((f) => f.id)).toEqual([out.fileId]);
  });
});

// TS10AS18: `config.resolved` drops a page whose title names a hidden field (configuration.md
// §5.9), so no print answer gives that title to the same caller. Last: it publishes a version.
describe('a template whose title names a field hidden from the caller', () => {
  const SLIP = newId();
  // The key of `SECRET_IMAGE`, hidden from `HIDING_ROLE`.
  const TITLE = 'Slip {= x_print_secret }';

  it('is named to the admin and to nobody it is hidden from, in every print answer', async () => {
    await republish(ws, [...extras(), pageWithRoot(SLIP, 'x_print_slip', sheet, TITLE)]);
    resetLoaderCaches();
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [HIDING_ROLE]);
    const name = deal.values[NAME] as string;
    const fileNameOf = (url: string) =>
      decodeURIComponent(
        readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download')?.disposition ?? '',
      );
    const answersOf = async (m: Member) => {
      const config = await call<{ config: { pages: { id: string }[] } }>(m, 'config.resolved');
      const list = await call<{ templates: { pageId: string; title: string }[] }>(
        m,
        'print.templates',
        { typeId: DEAL },
      );
      const preview = await call<Preview>(m, 'print.preview', { pageId: SLIP, recordId: deal.id });
      expect(preview.status, JSON.stringify(preview.data)).toBe(200);
      const id = await render(m, deal.id, SLIP);
      await run();
      const got = await call<Output & { title: string }>(m, 'print.outputGet', { outputId: id });
      expect(got.data.state).toBe('done');
      const all = await call<{ items: (Output & { title: string })[] }>(m, 'print.outputList', {});
      const link = await download(m, id);
      expect(link.status, JSON.stringify(link.data)).toBe(200);
      return {
        resolved: config.data.config.pages.some((p) => p.id === SLIP),
        titles: [
          list.data.templates.find((t) => t.pageId === SLIP)?.title,
          preview.data.title,
          got.data.title,
          all.data.items.find((o) => o.id === id)?.title,
        ],
        html: preview.data.html,
        fileName: fileNameOf(link.data.url),
      };
    };

    const theirs = await answersOf(ws.members.admin);
    expect(theirs.resolved).toBe(true);
    expect(theirs.titles).toEqual([TITLE, TITLE, TITLE, TITLE]);
    expect(theirs.html).toContain(TITLE);
    expect(theirs.fileName).toContain('Slip');

    const ours = await answersOf(ws.mover);
    expect(ours.resolved).toBe(false);
    expect(ours.titles).toEqual(['', '', '', '']);
    expect(ours.html).toContain(name);
    expect(ours.html).not.toContain('Slip');
    expect(ours.fileName).not.toContain('Slip');
    expect(ours.fileName).toContain(`${name}.pdf`);
  });
});
