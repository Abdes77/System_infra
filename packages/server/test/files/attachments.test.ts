// `files.info` and `files.download` (step T03S17; design part 03, D14, section 4.4;
// permissions.md §5.4), over the API with the local object store. The bytes of a file are reached
// only through the record that holds it: the record is read with the caller's own permissions and
// only an id found in the value of an `attachment` field the caller sees is served. An unreadable
// record, a hidden field, a field that is no attachment field and an id that is not in the value
// are `NOT_FOUND`; a link is given only for a `clean` file; `inline` only for PNG, JPEG, GIF, WebP
// and PDF; a read-only field still downloads.

import type { ConfigObject } from '@erp/config';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { testRecordTable } from '@erp/records/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_DOWNLOAD_PATH, readLocalToken } from '../../src/adapters/object-store.ts';
import { takeFiles } from '../../src/files/take.ts';
import { DOWNLOAD_LINK_SECONDS } from '../../src/procedures/files.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { bytesOf, sha256Hex, useLocalStore } from './support.ts';

const FILES = newId();
const SECRET = newId();
const LOCKED = newId();
/** Reads, creates and updates every deal; `SECRET` hidden, `LOCKED` read-only. */
const FIELDS_ROLE = newId();
/** Reads only the deals the user owns. */
const OWN_ROLE = newId();

const field = (id: string, key: string, order: number): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, type: 'attachment', name: { en: key }, order },
  }) as ConfigObject;
const allow = { allow: true };
const roles: ConfigObject[] = [
  {
    id: FIELDS_ROLE,
    kind: 'role',
    key: 'x_files_fields',
    rev: 1,
    body: {
      name: { en: 'Files fields' },
      grants: {},
      rules: {
        [DEAL]: {
          read: allow,
          create: allow,
          update: allow,
          fields: { [SECRET]: 'hidden', [LOCKED]: 'readonly' },
        },
      },
    },
  } as ConfigObject,
  {
    id: OWN_ROLE,
    kind: 'role',
    key: 'x_files_own',
    rev: 1,
    body: {
      name: { en: 'Files own' },
      grants: {},
      rules: {
        [DEAL]: {
          read: {
            allow: true,
            when: {
              v: 1,
              root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
            },
          },
        },
      },
    },
  } as ConfigObject,
];

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Info {
  files: {
    id: string;
    name: string;
    size: number;
    contentType: string;
    status: string;
    createdAt: string;
  }[];
}
interface Link {
  url: string;
  expiresAt: string;
}
interface Failure {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
/** The admin: every right on deals, every field visible. */
let admin: Member;
/** A user of `FIELDS_ROLE`. */
let fields: Member;
/** A user of `OWN_ROLE`. */
let own: Member;

const seedActor = { userId: null, staffId: null, requestId: 'files-attachments-seed' };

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

/** Runs `sql` in the workspace's tenant as the owner of the tables. */
const inTenant = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

const call = <T>(m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));

/** Uploads `bytes` as `m` the way the product does: start, the link, complete (`scanning`). */
async function upload(m: Member, name: string, bytes: Uint8Array, contentType: string) {
  const started = await call<{
    fileId: string;
    upload: { url: string; method: string; headers: Record<string, string> };
  }>(m, 'files.uploadStart', {
    name,
    size: bytes.byteLength,
    contentType,
    sha256: sha256Hex(bytes),
  });
  expect(started.status, JSON.stringify(started.data)).toBe(200);
  const put = await app.fetch(
    new Request(new URL(started.data.upload.url, `https://${ws.host}`), {
      method: started.data.upload.method,
      headers: started.data.upload.headers,
      body: bytes as BodyInit,
    }),
  );
  expect(put.status).toBe(200);
  const done = await call(m, 'files.uploadComplete', { fileId: started.data.fileId });
  expect(done.status, JSON.stringify(done.data)).toBe(200);
  return started.data.fileId;
}

/** A completed attachment of `m` with `contentType`, written as a row (`clean` by default). */
async function fileOf(m: Member, name: string, contentType: string, status = 'clean') {
  const id = newId();
  await inTenant(
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, 'attachment', $2, $3, 12, $4,
             $5::uuid)`,
    [id, name, contentType, status, m.userId],
  );
  return id;
}

const setStatus = (id: string, status: string) =>
  inTenant('update tenant.file_objects set status = $2 where id = $1::uuid', [id, status]);

/** A deal of `m` with `values`. */
async function deal(m: Member, values: Record<string, unknown>): Promise<Row> {
  const res = await call<Row>(m, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: `Files ${newId().slice(-6)}`, [STAGE]: 'lead', ...values },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

const info = (m: Member, recordId: string, fieldId: string, typeId = DEAL) =>
  call<Info & Failure>(m, 'files.info', { typeId, recordId, fieldId });
const download = (
  m: Member,
  recordId: string,
  fieldId: string,
  fileId: string,
  inline?: boolean,
  typeId = DEAL,
) =>
  call<Link & Failure>(m, 'files.download', {
    typeId,
    recordId,
    fieldId,
    fileId,
    ...(inline === undefined ? {} : { inline }),
  });

/** The facts the local stand-in's link carries. */
const factsOf = (url: string) => {
  expect(url.startsWith(LOCAL_DOWNLOAD_PATH)).toBe(true);
  return readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download');
};

let held: Row;
let textId: string;
let pngId: string;
let secretId: string;
let lockedId: string;
/** The folder of the local store, the same for every test: the upload of `beforeAll` is there. */
let objectsDir: string;

beforeAll(async () => {
  objectsDir = useLocalStore();
  ws = await crmWorkspace('standard', [
    field(FILES, 'x_files', 200),
    field(SECRET, 'x_secret', 201),
    field(LOCKED, 'x_locked', 202),
    ...roles,
  ]);
  await grant(ws.tenantId);
  admin = ws.members.admin;
  fields = ws.mover;
  await setUserRoles(ws.db, seedActor, fields.userId, [FIELDS_ROLE]);
  own = ws.members.viewer;
  await setUserRoles(ws.db, seedActor, own.userId, [OWN_ROLE]);
  textId = await upload(admin, 'notes.txt', bytesOf('the notes of the deal'), 'text/plain');
  await setStatus(textId, 'clean');
  pngId = await fileOf(admin, 'chart.png', 'image/png');
  secretId = await fileOf(admin, 'secret.pdf', 'application/pdf');
  lockedId = await fileOf(admin, 'locked.pdf', 'application/pdf');
  held = await deal(admin, {
    [FILES]: [textId, pngId],
    [SECRET]: [secretId],
    [LOCKED]: [lockedId],
  });
  vi.unstubAllEnvs();
}, 120_000);
beforeEach(() => {
  useLocalStore();
  vi.stubEnv('FILES_DIR', objectsDir);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('files.info', () => {
  it('lists the files of a field the caller sees, in the order of the value', async () => {
    const res = await info(admin, held.id, FILES);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.files.map((f) => f.id)).toEqual([textId, pngId]);
    expect(res.data.files[0]).toMatchObject({
      id: textId,
      name: 'notes.txt',
      size: bytesOf('the notes of the deal').byteLength,
      contentType: 'text/plain',
      status: 'clean',
    });
    expect(Number.isNaN(Date.parse(res.data.files[0]?.createdAt ?? ''))).toBe(false);
    // A read-only field is listed; an empty attachment field is an empty list.
    expect((await info(fields, held.id, LOCKED)).data.files.map((f) => f.id)).toEqual([lockedId]);
    const empty = await deal(admin, {});
    expect(await info(admin, empty.id, FILES)).toEqual({ status: 200, data: { files: [] } });
  });

  it('is NOT_FOUND for an unreadable record, a hidden field, a field that is no attachment field, a deleted record and unknown ids', async () => {
    const cases: [string, Member, string, string, string?][] = [
      ['a record the caller may not read', own, held.id, FILES],
      ['a field hidden from the caller', fields, held.id, SECRET],
      ['a field that is no attachment field', admin, held.id, NAME],
      ['a field of no type', admin, held.id, newId()],
      ['a record that does not exist', admin, newId(), FILES],
      ['a record id that is no uuid', admin, 'not-an-id', FILES],
      ['a type that does not exist', admin, held.id, FILES, newId()],
    ];
    for (const [what, m, recordId, fieldId, typeId] of cases) {
      const res = await info(m, recordId, fieldId, typeId);
      expect(res.status, what).toBe(404);
      expect(JSON.stringify(res.data), what).not.toContain('notes.txt');
    }
    // The same role reads the files of a record it may read: one it owns.
    const ownedFile = await fileOf(admin, 'owned.txt', 'text/plain');
    const owned = await deal(admin, { [FILES]: [ownedFile] });
    await inTenant(`update ${testRecordTable()} set owner_id = $2::uuid where id = $1::uuid`, [
      owned.id,
      own.userId,
    ]);
    expect((await info(own, owned.id, FILES)).data.files.map((f) => f.id)).toEqual([ownedFile]);
    const gone = await deal(admin, { [FILES]: [await fileOf(admin, 'gone.txt', 'text/plain')] });
    const removed = await call(admin, 'records.remove', {
      typeId: DEAL,
      id: gone.id,
      expectedVersion: gone.version,
    });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect((await info(admin, gone.id, FILES)).status).toBe(404);
  });
});

describe('files.download', () => {
  it('signs a 60-second link to the bytes of a clean file in the value', async () => {
    const before = Date.now();
    const res = await download(admin, held.id, FILES, textId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const expires = Date.parse(res.data.expiresAt);
    expect(expires).toBeGreaterThanOrEqual(before + (DOWNLOAD_LINK_SECONDS - 1) * 1000);
    expect(expires).toBeLessThanOrEqual(Date.now() + DOWNLOAD_LINK_SECONDS * 1000 + 1000);
    const facts = factsOf(res.data.url);
    expect(facts).toMatchObject({ tenantId: ws.tenantId, fileId: textId });
    const got = await app.fetch(new Request(new URL(res.data.url, `https://${ws.host}`)));
    expect(got.status).toBe(200);
    expect(await got.text()).toBe('the notes of the deal');
    expect(got.headers.get('content-type')).toBe('application/octet-stream');
    expect(got.headers.get('content-disposition')).toMatch(/^attachment; filename="notes.txt"/);
    expect(got.headers.get('cache-control')).toBe('private, no-store');
    expect(got.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('is NOT_FOUND for an unreadable record, a hidden field and an id not in the value', async () => {
    const elsewhere = await deal(admin, { [FILES]: [await fileOf(admin, 'b.txt', 'text/plain')] });
    const otherFile = (await info(admin, elsewhere.id, FILES)).data.files[0]?.id as string;
    const pending = await fileOf(admin, 'pending.txt', 'text/plain');
    const cases: [string, Member, string, string, string, string?][] = [
      ['a record the caller may not read', own, held.id, FILES, textId],
      ['a field hidden from the caller', fields, held.id, SECRET, secretId],
      ['a file of another field of the record', admin, held.id, FILES, secretId],
      ['a file of another record', admin, held.id, FILES, otherFile],
      ['a file of the record named with the other record', admin, elsewhere.id, FILES, textId],
      ['an unattached file of the caller', admin, held.id, FILES, pending],
      ['an id that names no file', admin, held.id, FILES, newId()],
      ['a field that is no attachment field', admin, held.id, NAME, textId],
      ['a type that does not exist', admin, held.id, FILES, textId, newId()],
    ];
    for (const [what, m, recordId, fieldId, fileId, typeId] of cases) {
      const res = await download(m, recordId, fieldId, fileId, undefined, typeId);
      expect(res.status, what).toBe(404);
      expect(JSON.stringify(res.data), what).not.toContain('/api/files/');
    }
  });

  it('a file a module holds is as unknown as an id of nothing, to files.info, files.download and files.pending', async () => {
    const taken = await fileOf(admin, 'taken.txt', 'text/plain');
    const mine = async () =>
      (await call<Info>(admin, 'files.pending', { fileIds: [taken] })).data.files.map((f) => f.id);
    expect(await mine()).toEqual([taken]);
    await commitChange(ws.db, {
      actor: { userId: admin.userId, staffId: null, requestId: 'files-attachments-take' },
      action: 'test.take',
      object: { kind: 'file', id: taken },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => takeFiles({ tx }, { fileIds: [taken], by: admin.userId }),
      audit: () => ({}),
      events: () => [{ topic: 'test.taken', payload: {} }],
    });
    expect(await mine()).toEqual([]);
    expect((await info(admin, held.id, FILES)).data.files.map((f) => f.id)).not.toContain(taken);
    const [ofModule, unknown] = [
      await download(admin, held.id, FILES, taken),
      await download(admin, held.id, FILES, newId()),
    ];
    expect([ofModule.status, ofModule.data.code]).toEqual([404, 'NOT_FOUND']);
    expect([unknown.status, unknown.data.code]).toEqual([404, 'NOT_FOUND']);
    expect(ofModule.data.data).toEqual(unknown.data.data);
    // Nor does a save bring it into a record.
    const saved = await call<Failure>(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Taken', [STAGE]: 'lead', [FILES]: [taken] },
    });
    expect(saved.status).toBe(422);
    expect(saved.data.data?.issues?.map((i) => i.code)).toEqual(['unknown_file']);
  });

  it('a read-only field still downloads', async () => {
    const res = await download(fields, held.id, LOCKED, lockedId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(factsOf(res.data.url)).toMatchObject({ fileId: lockedId });
    // A save of the read-only field by that user is dropped: the file stays, nothing is claimed.
    const theirs = await fileOf(fields, 'theirs.pdf', 'application/pdf');
    const saved = await call<Row>(fields, 'records.update', {
      typeId: DEAL,
      id: held.id,
      expectedVersion: held.version,
      values: { [LOCKED]: [theirs] },
    });
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(saved.data.values[LOCKED]).toEqual([lockedId]);
    held = saved.data;
    expect((await info(admin, held.id, LOCKED)).data.files.map((f) => f.id)).toEqual([lockedId]);
  });

  it('gives no link unless the file is clean', async () => {
    const id = await fileOf(admin, 'status.pdf', 'application/pdf');
    const row = await deal(admin, { [FILES]: [id] });
    const expected: [string, number, string | undefined][] = [
      ['scanning', 409, 'file_not_ready'],
      ['infected', 409, 'file_blocked'],
      ['failed', 409, 'file_blocked'],
      ['clean', 200, undefined],
    ];
    for (const [status, code, reason] of expected) {
      await setStatus(id, status);
      const res = await download(admin, row.id, FILES, id);
      expect(res.status, status).toBe(code);
      if (reason) {
        expect(res.data.data?.reason, status).toBe(reason);
        expect(JSON.stringify(res.data), status).not.toContain('/api/files/');
      }
    }
    // Bytes deleted: blocked, whatever the status says.
    await inTenant('update tenant.file_objects set deleted_at = now() where id = $1::uuid', [id]);
    const res = await download(admin, row.id, FILES, id);
    expect(res.status).toBe(409);
    expect(res.data.data?.reason).toBe('file_blocked');
  });

  it('is inline only when asked and only for PNG, JPEG, GIF, WebP and PDF', async () => {
    const inlineTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'];
    const otherTypes = [
      'text/plain',
      'text/csv',
      'application/zip',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];
    const ids: Record<string, string> = {};
    for (const type of [...inlineTypes, ...otherTypes]) {
      ids[type] = await fileOf(admin, `f.${type.split('/')[1]?.slice(0, 8)}`, type);
    }
    const row = await deal(admin, { [FILES]: Object.values(ids) });
    for (const type of inlineTypes) {
      const shown = await download(admin, row.id, FILES, ids[type] as string, true);
      expect(shown.status, type).toBe(200);
      const facts = factsOf(shown.data.url);
      expect(facts?.contentType, type).toBe(type);
      expect(facts?.disposition, type).toMatch(/^inline; /);
      const saved = factsOf((await download(admin, row.id, FILES, ids[type] as string)).data.url);
      expect(saved?.contentType, type).toBe('application/octet-stream');
      expect(saved?.disposition, type).toMatch(/^attachment; /);
    }
    for (const type of otherTypes) {
      const res = await download(admin, row.id, FILES, ids[type] as string, true);
      expect(res.status, type).toBe(200);
      const facts = factsOf(res.data.url);
      expect(facts?.contentType, type).toBe('application/octet-stream');
      expect(facts?.disposition, type).toMatch(/^attachment; /);
    }
    // `pngId` of the first record, asked inline.
    expect(factsOf((await download(admin, held.id, FILES, pngId, true)).data.url)).toMatchObject({
      contentType: 'image/png',
    });
  });
});
