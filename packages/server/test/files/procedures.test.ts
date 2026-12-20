// `files.uploadStart`, `files.uploadComplete` and `files.pending` (step T03S15; design part 3,
// D12 to D14 and section 4.4), over the API with the local object store: every refusal with its
// code, only the uploader completes, bytes that are not what was announced make the file `failed`
// and are removed, completing queues `files.scan` in its own transaction, `files.pending` lists
// only the caller's unattached files, and production without a bucket is `files_not_configured`.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { localObjectStore, MAX_ATTACHMENT_BYTES } from '../../src/adapters/object-store.ts';
import { MAX_UPLOADING_PER_USER } from '../../src/procedures/files.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { bytesOf, sha256Hex, useLocalStore } from './support.ts';

const app = testApp();
const unique = (prefix: string): string => `${prefix}${newId().replaceAll('-', '').slice(-10)}`;

interface Person {
  id: string;
  session: TestSession;
}
interface Space {
  tenantId: string;
  host: string;
  owner: Person;
  member: Person;
  spare: Person;
}
interface Failure {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}
interface Started {
  fileId: string;
  upload: { url: string; method: string; headers: Record<string, string> };
  expiresAt: string;
}
interface FileRow {
  id: string;
  kind: string;
  name: string;
  content_type: string;
  size: string;
  sha256: string | null;
  status: string;
  uploaded_by: string | null;
  record_id: string | null;
  xmin: string;
}

/** Turns `files.attachments` on for a tenant before its first call (no plan has it). */
async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'files.attachments',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"files.attachments": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"files.attachments": true}'::jsonb`,
      [tenantId],
    );
  });
}

async function space(withFeature = true): Promise<Space> {
  const emails = ['owner', 'member', 'spare'].map((who) => `${unique(who)}@example.test`);
  const seeded = await seedTenant({ subdomain: unique('f'), plan: 'standard', users: emails });
  if (withFeature) await grant(seeded.tenantId);
  const person = async (email: string): Promise<Person> => ({
    id: seeded.users[email] as string,
    session: await signInAs(email, seeded.host),
  });
  const [owner, member, spare] = await Promise.all(emails.map(person));
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    owner: owner as Person,
    member: member as Person,
    spare: spare as Person,
  };
}

/** Rows of a tenant table, read as the migrator inside the tenant. */
async function tenantRows<T>(tenantId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as T[];
  });
}
const fileRow = async (s: Space, fileId: string): Promise<FileRow | undefined> =>
  (
    await tenantRows<FileRow>(
      s.tenantId,
      `select id::text as id, kind, name, content_type, size::text as size, sha256, status,
              uploaded_by::text as uploaded_by, record_id::text as record_id, xmin::text as xmin
         from tenant.file_objects where id = $1::uuid`,
      [fileId],
    )
  )[0];

const call = (who: Person, s: Space, path: string, input: unknown) =>
  app.as(who.session, s.host).call(path, input);

const startInput = (name: string, bytes: Uint8Array, contentType: string) => ({
  name,
  size: bytes.byteLength,
  contentType,
  sha256: sha256Hex(bytes),
});

async function start(
  who: Person,
  s: Space,
  name: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<Started> {
  const res = await call(who, s, 'files.uploadStart', startInput(name, bytes, contentType));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Started;
}

/** Sends the bytes to the upload link, as a browser does. */
async function put(s: Space, started: Started, bytes: Uint8Array): Promise<number> {
  const res = await app.fetch(
    new Request(new URL(started.upload.url, `https://${s.host}`), {
      method: started.upload.method,
      headers: started.upload.headers,
      body: bytes as BodyInit,
    }),
  );
  return res.status;
}

/** Starts, uploads and completes one file; resolves to its id. */
async function uploaded(
  who: Person,
  s: Space,
  name = 'note.txt',
  bytes = bytesOf('plain words'),
  contentType = 'text/plain',
): Promise<string> {
  const started = await start(who, s, name, bytes, contentType);
  expect(await put(s, started, bytes)).toBe(200);
  const done = await call(who, s, 'files.uploadComplete', { fileId: started.fileId });
  expect(done.status, JSON.stringify(done.data)).toBe(200);
  return started.fileId;
}

const store = () => {
  const local = localObjectStore();
  if (!local) throw new Error('the local object store is not active');
  return local;
};

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89,
]);
/** The start of a Windows program (`MZ`, then the DOS header). */
const EXE = new Uint8Array([
  0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff, 0x00, 0x00,
  0xb8, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

let a: Space;
let b: Space;
beforeAll(async () => {
  [a, b] = await Promise.all([space(), space()]);
}, 60_000);
beforeEach(() => {
  useLocalStore();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('files.uploadStart', () => {
  it('writes the row (uploading, attachment, the caller) in one change and signs a 10-minute link for exactly these bytes', async () => {
    const bytes = bytesOf('hello, start');
    const before = Date.now();
    const started = await start(a.owner, a, 'dir/../Report.txt', bytes, 'text/plain');
    expect(started.upload.method).toBe('PUT');
    expect(started.upload.headers['content-type']).toBe('text/plain');
    const expires = Date.parse(started.expiresAt);
    expect(expires).toBeGreaterThanOrEqual(before + 9 * 60_000);
    expect(expires).toBeLessThanOrEqual(Date.now() + 10 * 60_000 + 1000);
    const row = await fileRow(a, started.fileId);
    expect(row).toMatchObject({
      id: started.fileId,
      kind: 'attachment',
      name: 'Report.txt',
      content_type: 'text/plain',
      size: String(bytes.byteLength),
      status: 'uploading',
      uploaded_by: a.owner.id,
      record_id: null,
    });
    const audit = await tenantRows<{ action: string; xmin: string }>(
      a.tenantId,
      `select action, xmin::text as xmin from tenant.audit_log
        where object_kind = 'file' and object_id::text = $1::text`,
      [started.fileId],
    );
    expect(audit.map((r) => r.action)).toEqual(['file.upload.start']);
    const events = await tenantRows<{ topic: string; xmin: string }>(
      a.tenantId,
      `select topic, xmin::text as xmin from tenant.outbox where payload->>'fileId' = $1::text`,
      [started.fileId],
    );
    expect(events.map((e) => e.topic)).toEqual(['files.upload.started']);
    expect(new Set([row?.xmin, audit[0]?.xmin, events[0]?.xmin]).size).toBe(1);
    // The link takes only the announced bytes.
    expect(await put(a, started, bytesOf('hello, START'))).toBe(422);
    expect(await put(a, started, bytes)).toBe(200);
  });

  it('refuses a type or an extension outside ATTACHMENT_TYPES, and a name that does not fit the type, with file_type', async () => {
    const bytes = bytesOf('x');
    const cases = [
      ['setup.exe', 'application/pdf'],
      ['setup.pdf', 'application/x-msdownload'],
      ['page.html', 'text/html'],
      ['picture.png', 'application/pdf'],
      ['no-extension', 'text/plain'],
      ['../', 'text/plain'],
    ] as const;
    for (const [name, contentType] of cases) {
      const res = await call(a.owner, a, 'files.uploadStart', startInput(name, bytes, contentType));
      expect(res.status, `${name} ${contentType}`).toBe(422);
      expect((res.data as Failure).data?.issues?.map((i) => i.code)).toEqual(['file_type']);
    }
  });

  it('takes every attachment type by its extension, a type with parameters and an upper-case extension', async () => {
    const bytes = bytesOf('x');
    const cases = [
      ['a.pdf', 'application/pdf'],
      ['a.PNG', 'image/png'],
      ['a.jpg', 'image/jpeg'],
      ['a.jpeg', 'image/jpeg'],
      ['a.gif', 'image/gif'],
      ['a.webp', 'image/webp'],
      ['a.txt', 'text/plain; charset=utf-8'],
      ['a.csv', 'text/csv'],
      ['a.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['a.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
      ['a.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
      ['a.odt', 'application/vnd.oasis.opendocument.text'],
      ['a.ods', 'application/vnd.oasis.opendocument.spreadsheet'],
      ['a.zip', 'application/zip'],
    ] as const;
    for (const [name, contentType] of cases) {
      const res = await call(a.spare, a, 'files.uploadStart', startInput(name, bytes, contentType));
      expect(res.status, `${name} ${contentType} ${JSON.stringify(res.data)}`).toBe(200);
    }
  });

  it('refuses a size of 0 or over 25 MB with file_size, and a hash that is no SHA-256 as malformed', async () => {
    const base = startInput('a.txt', bytesOf('x'), 'text/plain');
    for (const input of [
      { ...base, size: 0 },
      { ...base, size: -1 },
      { ...base, size: MAX_ATTACHMENT_BYTES + 1 },
    ]) {
      const res = await call(a.owner, a, 'files.uploadStart', input);
      expect(res.status, JSON.stringify(input)).toBe(422);
      expect((res.data as Failure).data?.issues?.map((i) => i.code)).toEqual(['file_size']);
    }
    const malformed = await call(a.owner, a, 'files.uploadStart', { ...base, sha256: 'abc' });
    expect(malformed.status).toBe(400);
    const largest = await call(a.owner, a, 'files.uploadStart', {
      ...base,
      size: MAX_ATTACHMENT_BYTES,
    });
    expect(largest.status).toBe(200);
  });

  it(`refuses the upload after ${MAX_UPLOADING_PER_USER} unfinished ones of the user with too_many; others still upload`, async () => {
    const s = await space();
    const bytes = bytesOf('one of many');
    let first = '';
    for (let i = 0; i < MAX_UPLOADING_PER_USER; i++) {
      const started = await start(s.member, s, `f${i}.txt`, bytes, 'text/plain');
      if (i === 0) first = started.fileId;
    }
    const res = await call(
      s.member,
      s,
      'files.uploadStart',
      startInput('x.txt', bytes, 'text/plain'),
    );
    expect(res.status).toBe(422);
    expect((res.data as Failure).data?.issues?.map((i) => i.code)).toEqual(['too_many']);
    const count = await tenantRows<{ n: number }>(
      s.tenantId,
      `select count(*)::int as n from tenant.file_objects where uploaded_by = $1::uuid`,
      [s.member.id],
    );
    expect(count[0]?.n).toBe(MAX_UPLOADING_PER_USER);
    // Another user of the tenant is not held back.
    await start(s.owner, s, 'other.txt', bytes, 'text/plain');
    // A finished upload frees a place.
    await store().writeOnce({
      tenantId: s.tenantId,
      fileId: first,
      contentType: 'text/plain',
      bytes,
    });
    expect((await call(s.member, s, 'files.uploadComplete', { fileId: first })).status).toBe(200);
    await start(s.member, s, 'again.txt', bytes, 'text/plain');
  }, 60_000);

  it('answers CONFLICT files_not_configured in production without a bucket, and writes nothing', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FILES_S3_BUCKET', '');
    const before = await tenantRows<{ n: number }>(
      a.tenantId,
      'select count(*)::int as n from tenant.file_objects',
    );
    const res = await call(
      a.owner,
      a,
      'files.uploadStart',
      startInput('a.txt', bytesOf('x'), 'text/plain'),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(409);
    expect((res.data as Failure).data).toEqual({ reason: 'files_not_configured' });
    const done = await call(a.owner, a, 'files.uploadComplete', { fileId: newId() });
    expect(done.status).toBe(409);
    expect((done.data as Failure).data).toEqual({ reason: 'files_not_configured' });
    const after = await tenantRows<{ n: number }>(
      a.tenantId,
      'select count(*)::int as n from tenant.file_objects',
    );
    expect(after).toEqual(before);
  });

  it('is NOT_FOUND for a tenant without the feature key', async () => {
    const s = await space(false);
    const res = await call(
      s.owner,
      s,
      'files.uploadStart',
      startInput('a.txt', bytesOf('x'), 'text/plain'),
    );
    expect(res.status).toBe(404);
    expect((await call(s.owner, s, 'files.pending', { fileIds: [] })).status).toBe(404);
  });
});

describe('files.uploadComplete', () => {
  it('sets the detected type, the hash and scanning, and queues files.scan in the same transaction', async () => {
    const started = await start(a.owner, a, 'pixel.png', PNG, 'image/png');
    expect(await put(a, started, PNG)).toBe(200);
    const res = await call(a.owner, a, 'files.uploadComplete', { fileId: started.fileId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ fileId: started.fileId, status: 'scanning' });
    const row = await fileRow(a, started.fileId);
    expect(row).toMatchObject({
      status: 'scanning',
      content_type: 'image/png',
      sha256: sha256Hex(PNG),
      size: String(PNG.byteLength),
    });
    const audit = await tenantRows<{ action: string; xmin: string }>(
      a.tenantId,
      `select action, xmin::text as xmin from tenant.audit_log
        where object_kind = 'file' and object_id::text = $1::text and action = 'file.upload.complete'`,
      [started.fileId],
    );
    const events = await tenantRows<{ topic: string; payload: unknown; xmin: string }>(
      a.tenantId,
      `select topic, payload, xmin::text as xmin from tenant.outbox
        where payload->>'fileId' = $1::text and topic <> 'files.upload.started' order by topic`,
      [started.fileId],
    );
    expect(events.map((e) => [e.topic, e.payload])).toEqual([
      ['files.upload.completed', { fileId: started.fileId }],
      ['job.files.scan', { fileId: started.fileId }],
    ]);
    expect(audit).toHaveLength(1);
    // The row, its audit entry and both events were written by one transaction.
    expect(new Set([row?.xmin, audit[0]?.xmin, ...events.map((e) => e.xmin)]).size).toBe(1);
    // The bytes stay where they are.
    expect(await store().read({ tenantId: a.tenantId, fileId: started.fileId })).toEqual(PNG);
  });

  it('is NOT_FOUND for anyone but the uploader, for another tenant, and for an unknown or malformed id', async () => {
    const bytes = bytesOf('only mine');
    const started = await start(a.owner, a, 'mine.txt', bytes, 'text/plain');
    expect(await put(a, started, bytes)).toBe(200);
    const refusals = [
      await call(a.member, a, 'files.uploadComplete', { fileId: started.fileId }),
      await call(b.owner, b, 'files.uploadComplete', { fileId: started.fileId }),
      await call(a.owner, a, 'files.uploadComplete', { fileId: newId() }),
      await call(a.owner, a, 'files.uploadComplete', { fileId: 'not-a-uuid' }),
      await call(a.owner, a, 'files.uploadComplete', { fileId: "x'; drop table x; --" }),
    ];
    for (const res of refusals) {
      expect(res.status, JSON.stringify(res.data)).toBe(404);
      expect(JSON.stringify(res.data)).not.toContain('only mine');
    }
    expect((await fileRow(a, started.fileId))?.status).toBe('uploading');
    // B's own unfinished upload, completed by A's owner with B's id on A's host: not found.
    const theirs = await start(b.owner, b, 'theirs.txt', bytes, 'text/plain');
    expect(await put(b, theirs, bytes)).toBe(200);
    const cross = await call(a.owner, a, 'files.uploadComplete', { fileId: theirs.fileId });
    expect(cross.status).toBe(404);
    expect((await fileRow(b, theirs.fileId))?.status).toBe('uploading');
    expect(await store().stat({ tenantId: b.tenantId, fileId: theirs.fileId })).not.toBeNull();
    // The uploader completes it; a second completion is not found.
    expect(
      (await call(a.owner, a, 'files.uploadComplete', { fileId: started.fileId })).status,
    ).toBe(200);
    expect(
      (await call(a.owner, a, 'files.uploadComplete', { fileId: started.fileId })).status,
    ).toBe(404);
  });

  it('makes the file failed, removes the object and answers file_content when the first bytes are not the type (a renamed program)', async () => {
    const started = await start(a.owner, a, 'invoice.pdf', EXE, 'application/pdf');
    expect(await put(a, started, EXE)).toBe(200);
    const res = await call(a.owner, a, 'files.uploadComplete', { fileId: started.fileId });
    expect(res.status).toBe(422);
    expect((res.data as Failure).data?.issues?.map((i) => i.code)).toEqual(['file_content']);
    expect((await fileRow(a, started.fileId))?.status).toBe('failed');
    expect(await store().stat({ tenantId: a.tenantId, fileId: started.fileId })).toBeNull();
    const events = await tenantRows<{ topic: string }>(
      a.tenantId,
      `select topic from tenant.outbox where payload->>'fileId' = $1::text order by topic`,
      [started.fileId],
    );
    expect(events.map((e) => e.topic)).toEqual(['files.upload.failed', 'files.upload.started']);
    // A failed file is not completed again.
    expect(
      (await call(a.owner, a, 'files.uploadComplete', { fileId: started.fileId })).status,
    ).toBe(404);
  });

  it('makes the file failed and removes the object when the stored size differs from the announced one', async () => {
    const announced = bytesOf('twelve bytes');
    const started = await start(a.owner, a, 'size.txt', announced, 'text/plain');
    // A store that kept other bytes than the link allowed.
    await store().write({
      tenantId: a.tenantId,
      fileId: started.fileId,
      contentType: 'text/plain',
      bytes: bytesOf('more than twelve bytes'),
    });
    const res = await call(a.owner, a, 'files.uploadComplete', { fileId: started.fileId });
    expect(res.status).toBe(422);
    expect((res.data as Failure).data?.issues?.map((i) => i.code)).toEqual(['file_content']);
    expect((await fileRow(a, started.fileId))?.status).toBe('failed');
    expect(await store().stat({ tenantId: a.tenantId, fileId: started.fileId })).toBeNull();
  });

  it('makes the file failed when the stored bytes have another hash, or when nothing was uploaded', async () => {
    const announced = bytesOf('abcdef');
    const other = await start(a.owner, a, 'hash.txt', announced, 'text/plain');
    await store().write({
      tenantId: a.tenantId,
      fileId: other.fileId,
      contentType: 'text/plain',
      bytes: bytesOf('ABCDEF'),
    });
    const missing = await start(a.owner, a, 'missing.txt', announced, 'text/plain');
    for (const fileId of [other.fileId, missing.fileId]) {
      const res = await call(a.owner, a, 'files.uploadComplete', { fileId });
      expect(res.status).toBe(422);
      expect((res.data as Failure).data?.issues?.map((i) => i.code)).toEqual(['file_content']);
      expect((await fileRow(a, fileId))?.status).toBe('failed');
      expect(await store().stat({ tenantId: a.tenantId, fileId })).toBeNull();
    }
  });
});

describe('files.pending', () => {
  it('lists only the files of the given ids that the caller uploaded and no record holds', async () => {
    const s = await space();
    const mine = await uploaded(s.owner, s, 'mine.txt');
    const unfinished = (await start(s.owner, s, 'later.csv', bytesOf('a,b'), 'text/csv')).fileId;
    const attached = await uploaded(s.owner, s, 'attached.txt');
    const ofMember = await uploaded(s.member, s, 'member.txt');
    const ofB = await uploaded(b.owner, b, 'b.txt');
    // A record save claims a file (T03S17): here written straight into the row.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [s.tenantId]);
      await c.query(
        `update tenant.file_objects set type_id = $2::uuid, record_id = $3::uuid,
                field_id = $4::uuid, attached_at = now() where id = $1::uuid`,
        [attached, newId(), newId(), newId()],
      );
      await c.query('commit');
    });
    const res = await call(s.owner, s, 'files.pending', {
      fileIds: [mine, unfinished, attached, ofMember, ofB, mine, 'not-a-uuid', newId()],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const files = (res.data as { files: Record<string, unknown>[] }).files;
    expect(files.map((f) => f.id).sort()).toEqual([mine, unfinished].sort());
    const first = files.find((f) => f.id === mine);
    expect(first).toEqual({
      id: mine,
      name: 'mine.txt',
      size: bytesOf('plain words').byteLength,
      contentType: 'text/plain',
      status: 'scanning',
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
    });
    expect(files.find((f) => f.id === unfinished)).toMatchObject({
      name: 'later.csv',
      contentType: 'text/csv',
      status: 'uploading',
    });
    // The member sees only their own; B's owner nothing of this tenant.
    const member = await call(s.member, s, 'files.pending', { fileIds: [mine, ofMember] });
    expect((member.data as { files: { id: string }[] }).files.map((f) => f.id)).toEqual([ofMember]);
    const fromB = await call(b.owner, b, 'files.pending', { fileIds: [mine, ofB] });
    expect((fromB.data as { files: { id: string }[] }).files.map((f) => f.id)).toEqual([ofB]);
  });

  it('takes at most 20 ids (more is malformed input)', async () => {
    const ids = Array.from({ length: 21 }, () => newId());
    expect((await call(a.owner, a, 'files.pending', { fileIds: ids })).status).toBe(400);
    expect((await call(a.owner, a, 'files.pending', { fileIds: ids.slice(1) })).status).toBe(200);
  });
});
