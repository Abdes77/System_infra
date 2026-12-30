// Documents and pasted text as sources of a project (TIMPUS02; docs/design/part-40-documents.md
// section 4, autobuild/SPEC.md Q40.471): what `intake.files.start` and `addSource` take with the
// feature `intake.documents` on and off, and `intake.documents.addText`. That nobody else reaches
// the project is `isolation/intake-cases/every-procedure.ts`, through its isolation input.
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { addSource, MAX_SOURCES, SOURCE_TYPES } from '../../src/intake/uploads.ts';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  call,
  intakeWorkspace,
  logOf,
  okOf,
  type Reply,
  refusalOf,
  sql,
  upload,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

interface Space {
  tenantId: string;
  host: string;
  me: TestSession;
}
/** The storage quota of the workspace `full`, and what it is measured to use. */
const QUOTA = 1000;
const USED = 900;
/** Stands in every name and text of this file, so that it can be looked for where it may not be. */
const SECRET = `Zebra${newId().slice(-8)}`;

const lines: string[] = [];
let was: QuotaUsageCache;
/** With both features; with the core alone; with documents alone; with both and a quota. */
let ws: Space;
let without: Space;
let coreless: Space;
let full: Space;

async function space(
  features: Record<string, boolean>,
  limits: Record<string, number> = {},
): Promise<Space> {
  const email = `${unique('doc')}@example.test`;
  const seeded = await seedTenant({
    subdomain: unique('intakedoc'),
    plan: 'standard',
    users: [email],
  });
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      'insert into platform.features (key) select unnest($1::text[]) on conflict do nothing',
      [['intake.core', 'intake.documents']],
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, $2::jsonb, $3::jsonb)`,
      [
        seeded.tenantId,
        JSON.stringify(features),
        JSON.stringify({ 'intake.projects': 1000, ...limits }),
      ],
    );
  });
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    me: await signInAs(email, seeded.host),
  };
}

const measured = (used: number) =>
  quotaUsageCache({
    read: async () => [
      {
        metric: 'storage_bytes',
        latest: used,
        latestDay: new Date().toISOString().slice(0, 10),
        monthSum: 0,
      },
    ],
  });

beforeAll(async () => {
  useLocalStore();
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((a) => (a instanceof Error ? String(a.stack) : String(a))).join(' '));
    });
  }
  const both = { 'intake.core': true, 'intake.documents': true };
  [ws, without, coreless, full] = await Promise.all([
    space(both),
    space({ 'intake.core': true }),
    space({ 'intake.documents': true }),
    space(both, { 'storage.bytes': QUOTA, 'limits.enforce': 1 }),
  ]);
  was = setQuotaUsage(measured(USED));
}, 120_000);
afterAll(async () => {
  setQuotaUsage(was);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const as = (s: Space, path: string, input: unknown, headers?: Record<string, string>) =>
  call(s, s.me, `intake.${path}`, input, headers);
const project = async (s = ws): Promise<string> =>
  okOf(await as(s, 'projects.create', { name: 'Move' })).projectId;
const DATA = bytesOf(`some bytes ${SECRET}`);
const start = (s: Space, projectId: string, name: string): Promise<Reply> =>
  as(s, 'files.start', {
    projectId,
    name,
    size: DATA.byteLength,
    sha256: sha256Hex(DATA),
  });
const paste = (s: Space, projectId: string, more: object = {}, headers?: Record<string, string>) =>
  as(
    s,
    'documents.addText',
    { projectId, format: 'text', content: `Id ${SECRET}`, name: SECRET, ...more },
    headers,
  );
const setState = (projectId: string, state: string) =>
  sql(
    ws,
    'update tenant.intake_projects set state = $3 where tenant_id = $1::uuid and id = $2::uuid',
    [projectId, state],
  );

interface Row {
  name: string;
  state: string;
  read_as: string | null;
  type: string;
  size: number;
  sha256: string;
  status: string;
  file_id: string;
}
async function rowOf(sourceId: string, s = ws): Promise<Row> {
  const [row] = await sql<Row>(
    s,
    `select x.name, x.state, x.read_as, x.file_id::text as file_id, f.content_type as type,
            f.size::int as size, f.sha256, f.status
       from tenant.intake_sources x
       join tenant.file_objects f on f.tenant_id = x.tenant_id and f.id = x.file_id
      where x.tenant_id = $1::uuid and x.id = $2::uuid`,
    [sourceId],
  );
  if (!row) throw new Error('no such source');
  return row;
}
/** The sources of a project, and the source files of the workspace. */
const counts = async (projectId: string, s = ws) =>
  (
    await sql<{ sources: number; files: number }>(
      s,
      `select (select count(*)::int from tenant.intake_sources
                where tenant_id = $1::uuid and project_id = $2::uuid) as sources,
              (select count(*)::int from tenant.file_objects where tenant_id = $1::uuid) as files`,
      [projectId],
    )
  )[0];

/** The list of the design, written out: not read from the code under test. */
const DOCUMENTS = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  eml: 'message/rfc822',
  html: 'text/html',
  htm: 'text/html',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};
const TABLES = ['csv', 'tsv', 'txt', 'xlsx', 'vcf', 'json', 'zip'];
const ACTOR = { userId: null, staffId: null, requestId: 'intake-documents-test' };

describe('the extensions of documents', () => {
  it('stand in the one list, all read as documents, beside those of tables', () => {
    const read = (reader: string) =>
      Object.entries(SOURCE_TYPES).filter(([, type]) => type.reader === reader);
    expect(
      Object.fromEntries(read('documents').map(([e, type]) => [e, type.mediaTypes[0]])),
    ).toEqual(DOCUMENTS);
    expect(read('tables').map(([e]) => e)).toEqual(TABLES);
  });

  it('with the feature on every one is taken, in any case, and stored as its type', async () => {
    const projectId = await project();
    for (const [extension, type] of Object.entries(DOCUMENTS)) {
      const name = `${SECRET}.${extension.toUpperCase()}`;
      const { sourceId } = okOf(await start(ws, projectId, name));
      expect(await rowOf(sourceId), extension).toMatchObject({ name, type, read_as: null });
    }
    for (const extension of TABLES) {
      expect(refusalOf(await start(ws, projectId, `a.${extension}`)), extension).toBe('answered');
    }
  });

  it('with the feature off every one is refused as today, and those of tables are taken', async () => {
    const projectId = await project(without);
    for (const extension of Object.keys(DOCUMENTS)) {
      const reply = await start(without, projectId, `a.${extension}`);
      expect(refusalOf(reply), extension).toBe('VALIDATION name:file_type');
    }
    expect(await counts(projectId, without)).toEqual({ sources: 0, files: 0 });
    for (const extension of TABLES) {
      const reply = await start(without, projectId, `a.${extension}`);
      expect(refusalOf(reply), extension).toBe('answered');
    }
  });

  it('a wrong extension is refused with the feature on too', async () => {
    const projectId = await project();
    for (const name of ['a.pdf.exe', 'a.doc', 'a.svg', 'a.msg', 'a.md', 'pdf', '.pdf', 'a.']) {
      expect(refusalOf(await start(ws, projectId, name)), name).toBe('VALIDATION name:file_type');
    }
    expect((await counts(projectId))?.sources).toBe(0);
  });

  it('a document goes from the announcement to `uploaded` as any file does', async () => {
    const projectId = await project();
    const { sourceId, completed } = await upload(ws, ws.me, projectId, `${SECRET}.pdf`, DATA);
    expect(okOf(completed)).toEqual({ state: 'uploaded' });
    expect(await rowOf(sourceId)).toMatchObject({ state: 'uploaded', status: 'scanning' });
  });

  it('addSource takes one only from a caller that says that the feature is on', async () => {
    const projectId = await project();
    const add = (more: object) =>
      addSource(getTenantDb(ws.tenantId), ACTOR, {
        projectId,
        name: `${SECRET}.eml`,
        bytes: DATA,
        limits: {},
        ...more,
      });
    for (const more of [{}, { documents: false }]) {
      await expect(add(more)).rejects.toMatchObject({
        issues: [{ path: 'name', code: 'file_type' }],
      });
    }
    expect((await counts(projectId))?.sources).toBe(0);
    const { sourceId } = await add({ documents: true });
    expect(await rowOf(sourceId)).toMatchObject({ state: 'uploaded', read_as: null });
  });
});

describe('intake.documents.addText', () => {
  it('makes a UTF-8 file of the text, uploaded, with what it is read as', async () => {
    const projectId = await project();
    for (const [format, ending, type] of [
      ['text', 'txt', 'text/plain'],
      ['html', 'html', 'text/html'],
    ] as const) {
      const content = `<p>${SECRET} Åsa, 東京, 🙂</p>\r\n`;
      const { sourceId, ...rest } = okOf(await paste(ws, projectId, { format, content }));
      expect(rest).toEqual({});
      const row = await rowOf(sourceId);
      expect(row).toEqual({
        name: `${SECRET}.${ending}`,
        state: 'uploaded',
        read_as: format,
        type,
        size: Buffer.byteLength(content),
        sha256: sha256Hex(bytesOf(content)),
        status: 'scanning',
        file_id: row.file_id,
      });
      const kept = await objectStore()?.read({ tenantId: ws.tenantId, fileId: row.file_id });
      expect(kept && Buffer.from(kept).toString('utf8')).toBe(content);
      const object = `intake_source ${sourceId}`;
      const detail = { projectId, sourceId, fileId: row.file_id };
      expect(await logOf(ws, sourceId)).toEqual([
        { log: 'audit', name: 'intake.file.start', object, detail },
        { log: 'audit', name: 'intake.file.complete', object, detail },
      ]);
    }
    const { sources } = okOf(await as(ws, 'projects.get', { projectId }));
    expect(sources.map((s: { state: string }) => s.state)).toEqual(['uploaded', 'uploaded']);
  });

  it('takes 1 and 1,000,000 characters; none and 1,000,001 are refused', async () => {
    const projectId = await project();
    for (const length of [1, 1_000_000]) {
      const { sourceId } = okOf(await paste(ws, projectId, { content: 'é'.repeat(length) }));
      expect(await rowOf(sourceId)).toMatchObject({ size: 2 * length, state: 'uploaded' });
    }
    const before = await counts(projectId);
    for (const length of [0, 1_000_001]) {
      const reply = await paste(ws, projectId, { content: 'a'.repeat(length) });
      expect(refusalOf(reply), String(length)).toBe('VALIDATION content:text_length');
    }
    expect(await counts(projectId)).toEqual(before);
  });

  it('cleans a hostile name, and names a text whose name leaves nothing', async () => {
    const projectId = await project();
    const controls = String.fromCharCode(0, 10, 27, 127, 0x85);
    const marks = String.fromCharCode(0x202e, 0x2066, 0x200f);
    for (const [name, format, kept] of [
      [`../../etc/${SECRET}`, 'text', `${SECRET}.txt`],
      [`C:\\temp\\${SECRET}`, 'html', `${SECRET}.html`],
      [`${SECRET}${controls} a`, 'text', `${SECRET} a.txt`],
      [`${SECRET}${marks}txt.exe`, 'text', `${SECRET}txt.exe.txt`],
      [`${SECRET}.txt`, 'text', `${SECRET}.txt`],
      [`${SECRET}.pdf`, 'html', `${SECRET}.pdf.html`],
      [undefined, 'text', 'Pasted text.txt'],
      ['', 'html', 'Pasted text.html'],
      [`../${controls}${marks} . `, 'text', 'Pasted text.txt'],
    ] as const) {
      const { sourceId } = okOf(await paste(ws, projectId, { name, format }));
      expect(await rowOf(sourceId), kept).toMatchObject({ name: kept, read_as: format });
    }
    const before = await counts(projectId);
    okOf(await paste(ws, projectId, { name: 'n'.repeat(80) }));
    expect((await paste(ws, projectId, { name: 'n'.repeat(81) })).status).toBe(400);
    expect((await paste(ws, projectId, { format: 'pdf' })).status).toBe(400);
    expect((await counts(projectId))?.sources).toBe((before?.sources ?? 0) + 1);
  });

  it('is refused at 20 sources, in a project that is not open and in an unknown one', async () => {
    const projectId = await project();
    await sql(
      ws,
      `insert into tenant.intake_sources (tenant_id, id, project_id, file_id, name, size, state)
       select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), 'x.csv', 1, 'failed'
         from generate_series(1, $3::int)`,
      [projectId, MAX_SOURCES - 1],
    );
    okOf(await paste(ws, projectId));
    const before = await counts(projectId);
    expect(before?.sources).toBe(MAX_SOURCES);
    expect(refusalOf(await paste(ws, projectId))).toBe('VALIDATION sources:too_many');
    for (const state of ['closed', 'removing']) {
      await setState(projectId, state);
      expect(refusalOf(await paste(ws, projectId)), state).toBe(`CONFLICT project_${state}`);
    }
    // Whose project it is comes first, before anything is said of the text.
    expect(refusalOf(await paste(ws, newId(), { content: '' }))).toBe('NOT_FOUND');
    expect(await counts(projectId)).toEqual(before);
  });

  it('is refused when the text does not fit in the storage, counted in bytes', async () => {
    const projectId = await project(full);
    const left = (QUOTA - USED) / 2;
    const exceeded = { code: 'QUOTA_EXCEEDED', data: { key: 'storage.bytes', limit: QUOTA } };
    const over = await paste(full, projectId, { content: `${'é'.repeat(left)}a` });
    expect(over).toMatchObject({ status: 402, data: exceeded });
    expect(await counts(projectId, full)).toEqual({ sources: 0, files: 0 });
    okOf(await paste(full, projectId, { content: 'é'.repeat(left) }));

    const before = setQuotaUsage(measured(QUOTA));
    try {
      const none = await paste(full, projectId, { content: 'a' });
      expect(none).toMatchObject({ status: 402, data: exceeded });
    } finally {
      setQuotaUsage(before);
    }
    expect((await counts(projectId, full))?.sources).toBe(1);
  });

  it('is forbidden from a preview, before the project is looked at', async () => {
    // Only who may change the configuration has a preview.
    const crm = await intakeWorkspace(['intake.documents', 'builder', 'builder.role_preview']);
    const me = crm.members.admin.session;
    const { projectId } = okOf(await call(crm, me, 'intake.projects.create', { name: 'Move' }));
    const text = { projectId, format: 'text', content: 'a' };
    const from = (headers: Record<string, string>, input: object = text) =>
      call(crm, me, 'intake.documents.addText', input, headers).then(refusalOf);
    for (const headers of [
      { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly },
      { [PREVIEW_HEADER]: PREVIEW_VALUES.live, [PREVIEW_ROLES_HEADER]: ROLE_IDS.viewer },
    ]) {
      expect(await from(headers)).toBe('FORBIDDEN');
      expect(await from(headers, { ...text, projectId: newId(), content: '' })).toBe('FORBIDDEN');
    }
    const { sources } = okOf(await call(crm, me, 'intake.projects.get', { projectId }));
    expect(sources).toEqual([]);
    expect(await from({})).toBe('answered');
  }, 60_000);

  it('answers as a feature that is off with either feature off, whatever the input', async () => {
    const projectId = await project(without);
    const off = await paste(without, projectId);
    expect(off).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    // The answer of the core's own procedures there, and the same for an input that is none.
    expect(await as(coreless, 'projects.list', {})).toEqual(off);
    expect(await paste(coreless, newId())).toEqual(off);
    expect(await as(coreless, 'documents.addText', { format: 1 })).toEqual(off);
    expect(await counts(projectId, without)).toMatchObject({ sources: 0 });
  });
});

it('no name and no text stands in an audit entry, event, file row or log line of anything above', async () => {
  for (const s of [ws, full]) {
    const [row] = await sql<Record<string, number>>(
      s,
      `select (select count(*)::int from ${AUDIT_LOG_SOURCE} a
                where a.tenant_id = $1::uuid and to_jsonb(a)::text like $2) as audit,
              (select count(*)::int from ${OUTBOX_SOURCE} o
                where o.tenant_id = $1::uuid and to_jsonb(o)::text like $2) as events,
              (select count(*)::int from tenant.change_log l
                where l.tenant_id = $1::uuid and to_jsonb(l)::text like $2) as feed,
              (select count(*)::int from tenant.file_objects f
                where f.tenant_id = $1::uuid and to_jsonb(f)::text like $2) as files,
              (select count(*)::int from tenant.intake_sources x
                where x.tenant_id = $1::uuid and x.name like $2) as sources`,
      [`%${SECRET}%`],
    );
    expect(row).toEqual({ audit: 0, events: 0, feed: 0, files: 0, sources: expect.any(Number) });
    expect(row?.sources, 'the names are there').toBeGreaterThan(0);
  }
  expect(lines.filter((l) => l.includes(SECRET))).toEqual([]);
});
