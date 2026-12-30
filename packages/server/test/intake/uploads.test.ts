// The source files of a project (TIMPS1S05; docs/design/part-40-core.md section 4.3, decisions C15
// and C16), with the local object store: what `intake.files.*` and `addSource` take and refuse,
// that what arrives is what was announced, and the way a dropped file goes. That nobody else reaches
// a source, and that it is never an attachment, is `isolation/intake-cases/uploads.ts`.
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { projectOwner } from '../../src/intake/store.ts';
import {
  addSource,
  dropSourceFile,
  MAX_SOURCES,
  removeSourceBytes,
  SOURCE_TYPES,
  startSource,
} from '../../src/intake/uploads.ts';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import { callAs } from '../isolation/api.ts';
import { unique } from '../request-path/support.ts';
import { addRun, inChange, logOf, type Reply, refusalOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What the store of a test does otherwise than the local one. */
const store = vi.hoisted(() => ({
  noHash: false,
  failing: '' as '' | 'remove' | 'write',
  /** Runs once the bytes of a server's write are stored, before the writer goes on. */
  written: null as (() => Promise<unknown>) | null,
}));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: () => {
      const local = real.objectStore();
      if (!local) return local;
      const unless =
        <I, O>(name: typeof store.failing, run: (input: I) => Promise<O>) =>
        (input: I): Promise<O> =>
          store.failing === name
            ? Promise.reject(new real.ObjectStoreError('store_failed', `${name} failed`))
            : run(input);
      const overrides: Partial<ObjectStoreModule.ObjectStore> = {
        remove: unless('remove', local.remove),
        write: unless('write', async (input) => {
          await local.write(input);
          await store.written?.();
        }),
        stat: async (ref) => {
          const stat = await local.stat(ref);
          if (!stat || !store.noHash) return stat;
          return { size: stat.size, contentType: stat.contentType };
        },
      };
      return { ...local, ...overrides };
    },
  };
});
const { objectStore } = await import('../../src/adapters/object-store.ts');

interface Space {
  tenantId: string;
  host: string;
  me: TestSession;
  limits: Record<string, number>;
}
/** The most bytes of a file in these workspaces. */
const FILE_BYTES = 2000;
/** The storage quota of the two workspaces that have one, and what they are measured to use. */
const QUOTA = 1000;
const USED = 900;
/** Stands in every file name of this file, so that it can be looked for where no name may be. */
const SECRET = `Zebra${newId().slice(-8)}`;

const written: UsageItem[] = [];
const app = testApp({
  usage: async (items) => {
    written.push(...items);
  },
});
const lines: string[] = [];
let was: QuotaUsageCache;
let ws: Space;
let enforced: Space;
let observed: Space;

async function space(more: Record<string, number> = {}): Promise<Space> {
  const limits = { 'intake.projects': 1000, 'intake.file_bytes': FILE_BYTES, ...more };
  const email = `${unique('up')}@example.test`;
  const seeded = await seedTenant({
    subdomain: unique('intake'),
    plan: 'standard',
    users: [email],
  });
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('intake.core') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, '{"intake.core": true}', $2::jsonb)`,
      [seeded.tenantId, JSON.stringify(limits)],
    );
  });
  const me = await signInAs(email, seeded.host);
  return { tenantId: seeded.tenantId, host: seeded.host, me, limits };
}

beforeAll(async () => {
  useLocalStore();
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((a) => (a instanceof Error ? String(a.stack) : String(a))).join(' '));
    });
  }
  const quota = { 'storage.bytes': QUOTA };
  [ws, enforced, observed] = await Promise.all([
    space(),
    space({ ...quota, 'limits.enforce': 1 }),
    space({ ...quota, 'limits.enforce': 0 }),
  ]);
  const latestDay = new Date().toISOString().slice(0, 10);
  was = setQuotaUsage(
    quotaUsageCache({
      read: async (tenantId) =>
        tenantId === ws.tenantId
          ? []
          : [{ metric: 'storage_bytes', latest: USED, latestDay, monthSum: 0 }],
    }),
  );
}, 120_000);
beforeEach(() => {
  Object.assign(store, { noHash: false, failing: '', written: null });
});
afterAll(() => {
  setQuotaUsage(was);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const as = (s: Space, path: string, input: unknown) =>
  callAs(app, { host: s.host, cookie: s.me.cookie }, `intake.${path}`, input) as Promise<Reply>;
const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};
const project = async (s = ws): Promise<string> =>
  ok(await as(s, 'projects.create', { name: 'Move' })).projectId;
const csv = `${SECRET} people.csv`;
const DATA = bytesOf('Id,Name\n1,Someone\n');
const announce = (projectId: string, bytes = DATA, name = csv) => ({
  projectId,
  name,
  size: bytes.byteLength,
  sha256: sha256Hex(bytes),
});

interface Source {
  projectId: string;
  sourceId: string;
  fileId: string;
  upload: { url: string; method: string; headers: Record<string, string> };
  expiresAt: string;
}
const fileIdOf = async (s: Space, sourceId: string): Promise<string> =>
  String(
    (
      await sql(
        s,
        `select file_id::text as id from tenant.intake_sources
          where tenant_id = $1::uuid and id = $2::uuid`,
        [sourceId],
      )
    )[0]?.id,
  );
async function start(projectId: string, bytes = DATA, name = csv): Promise<Source> {
  const data = ok(await as(ws, 'files.start', announce(projectId, bytes, name)));
  return { ...data, projectId, fileId: await fileIdOf(ws, data.sourceId) };
}
/** Sends the bytes to the upload link, as a browser does. */
const put = async ({ upload }: Source, bytes = DATA): Promise<number> =>
  (
    await app.fetch(
      new Request(new URL(upload.url, `https://${ws.host}`), {
        method: upload.method,
        headers: upload.headers,
        body: bytes as BodyInit,
      }),
    )
  ).status;
const on = (path: 'complete' | 'remove', { projectId, sourceId }: Source) =>
  as(ws, `files.${path}`, { projectId, sourceId });
async function uploaded(projectId: string): Promise<Source> {
  const source = await start(projectId);
  expect(await put(source)).toBe(200);
  expect(ok(await on('complete', source))).toEqual({ state: 'uploaded' });
  return source;
}

const sourceRow = async (sourceId: string, s = ws) =>
  (
    await sql(
      s,
      `select name, size::int as size, state, error_code from tenant.intake_sources
        where tenant_id = $1::uuid and id = $2::uuid`,
      [sourceId],
    )
  )[0];
const fileRow = async (fileId: string, s = ws) =>
  (
    await sql(
      s,
      `select kind, content_type, size::int as size, sha256, status, uploaded_by::text as by,
              deleted_at is not null as deleted
         from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
      [fileId],
    )
  )[0];
const bytesIn = (fileId: string, s = ws) =>
  objectStore()?.read({ tenantId: s.tenantId, fileId }) ?? null;
const writeBytes = (fileId: string, bytes: Uint8Array) =>
  objectStore()?.write({ tenantId: ws.tenantId, fileId, contentType: 'text/csv', bytes });
/** As if the file had been announced two hours ago. */
const age = (fileId: string) =>
  sql(
    ws,
    `update tenant.file_objects set created_at = now() - interval '2 hours'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [fileId],
  );
/** The rows a project's files left: sources of the project, and source files of the workspace. */
const counts = async (projectId: string, s = ws) =>
  (
    await sql(
      s,
      `select (select count(*)::int from tenant.intake_sources
                where tenant_id = $1::uuid and project_id = $2::uuid) as sources,
              (select count(*)::int from tenant.file_objects where tenant_id = $1::uuid) as files`,
      [projectId],
    )
  )[0];
const setState = (projectId: string, state: string) =>
  sql(
    ws,
    `update tenant.intake_projects set state = $3 where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, state],
  );
const actionsOf = async (sourceId: string) =>
  (await logOf(ws, sourceId)).filter((l) => l.log === 'audit').map((l) => l.name);
const ACTOR = { userId: null, staffId: null, requestId: 'intake-uploads-test' };

describe('intake.files.start and complete', () => {
  it('take a file from the announcement to `uploaded`: kind, type, hash, owner; no scan is queued', async () => {
    const projectId = await project();
    const before = Date.now();
    const source = await start(projectId, DATA, `dir/../${csv}`);
    const left = Date.parse(source.expiresAt) - before;
    expect(left).toBeGreaterThan(9 * 60_000);
    expect(left).toBeLessThanOrEqual(10 * 60_000 + 5000);
    const row = {
      kind: 'intake_source',
      content_type: 'text/csv',
      size: DATA.byteLength,
      sha256: sha256Hex(DATA),
      by: ws.me.userId,
      deleted: false,
    };
    expect(await sourceRow(source.sourceId)).toEqual({
      name: csv,
      size: DATA.byteLength,
      state: 'uploading',
      error_code: null,
    });
    expect(await fileRow(source.fileId)).toEqual({ ...row, status: 'uploading' });
    // The link takes nothing but the announced bytes, and those once.
    expect(await put(source, bytesOf('Id,Name\n1,Somebody\n'))).not.toBe(200);
    expect(await put(source)).toBe(200);
    expect(await put(source)).toBe(409);
    expect(ok(await on('complete', source))).toEqual({ state: 'uploaded' });
    expect((await sourceRow(source.sourceId))?.state).toBe('uploaded');
    expect(await fileRow(source.fileId)).toEqual({ ...row, status: 'scanning' });
    const ids = { projectId, sourceId: source.sourceId, fileId: source.fileId };
    const object = `intake_source ${source.sourceId}`;
    expect(await logOf(ws, source.sourceId)).toEqual([
      { log: 'audit', name: 'intake.file.start', object, detail: ids },
      { log: 'audit', name: 'intake.file.complete', object, detail: ids },
    ]);
    const topics = await sql(
      ws,
      `select o.topic from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.payload::text like '%' || $2 || '%'`,
      [source.fileId],
    );
    expect(topics).toEqual([]);
  });

  it('take every extension of the list in any case, stored as its media type, and an upper-case hash', async () => {
    expect(Object.keys(SOURCE_TYPES)).toEqual(['csv', 'tsv', 'txt', 'xlsx', 'vcf', 'json', 'zip']);
    const projectId = await project();
    for (const [extension, type] of Object.entries(SOURCE_TYPES)) {
      const input = announce(projectId, DATA, `a.${extension.toUpperCase()}`);
      const { sourceId } = ok(
        await as(ws, 'files.start', { ...input, sha256: input.sha256.toUpperCase() }),
      );
      expect(await fileRow(await fileIdOf(ws, sourceId)), extension).toMatchObject({
        content_type: type.mediaTypes[0],
        sha256: input.sha256,
      });
    }
  });

  it('start refuses another type, a size out of bounds, and a project that is not open', async () => {
    const projectId = await project();
    const before = await counts(projectId);
    const refused = async (more: object) =>
      refusalOf(await as(ws, 'files.start', { ...announce(projectId), ...more }));
    for (const name of [
      'a.pdf',
      'a.csv.exe',
      'csv',
      '.csv',
      'a.',
      'a.constructor',
      'a.__proto__',
      '../',
    ]) {
      expect(await refused({ name }), name).toBe('VALIDATION name:file_type');
    }
    for (const size of [0, -1, FILE_BYTES + 1]) {
      expect(await refused({ size }), String(size)).toBe('VALIDATION size:file_size');
    }
    for (const more of [{ sha256: 'abc' }, { size: 1.5 }, { name: '' }]) {
      expect((await as(ws, 'files.start', { ...announce(projectId), ...more })).status).toBe(400);
    }
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect(await refused({})).toBe('CONFLICT files_not_configured');
    } finally {
      vi.stubEnv('NODE_ENV', 'test');
    }
    expect(await refused({ projectId: newId() })).toBe('NOT_FOUND');
    for (const state of ['closed', 'removing']) {
      await setState(projectId, state);
      expect(await refused({}), state).toBe(`CONFLICT project_${state}`);
    }
    expect(await counts(projectId)).toEqual(before);
    await setState(projectId, 'open');
    expect(await refused({ size: FILE_BYTES })).toBe('answered');
  });

  it('files refused: a project of a connection takes none, by nobody, and a closed one says closed', async () => {
    const projectId = await project();
    const before = await counts(projectId);
    await sql(
      ws,
      `update tenant.intake_projects set source_kind = 'connector', connection_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, newId()],
    );
    const start = async () => refusalOf(await as(ws, 'files.start', announce(projectId)));
    expect(await start()).toBe('CONFLICT not_a_files_project');
    expect(await counts(projectId)).toEqual(before);
    await setState(projectId, 'closed');
    expect(await start()).toBe('CONFLICT project_closed');
  });

  it('a project takes 20 sources: of two starts at once for the last place one is refused', async () => {
    const projectId = await project();
    const first = await start(projectId);
    await sql(
      ws,
      `insert into tenant.intake_sources (tenant_id, id, project_id, file_id, name, size, state)
       select $1::uuid, gen_random_uuid(), $2::uuid, gen_random_uuid(), 'x.csv', 1, 'failed'
         from generate_series(1, $3::int)`,
      [projectId, MAX_SOURCES - 2],
    );
    const replies = await Promise.all([1, 2].map(() => as(ws, 'files.start', announce(projectId))));
    expect(replies.map(refusalOf).sort()).toEqual(['VALIDATION sources:too_many', 'answered']);
    const bytes = DATA;
    await expect(
      addSource(getTenantDb(ws.tenantId), ACTOR, { projectId, name: csv, bytes, limits: {} }),
    ).rejects.toMatchObject({ issues: [{ path: 'sources', code: 'too_many' }] });
    expect((await counts(projectId))?.sources).toBe(MAX_SOURCES);
    ok(await on('remove', first));
    await start(projectId);
  });

  it('complete refuses another size, another hash and bytes never sent; the bytes go, the state stays', async () => {
    const projectId = await project();
    const other = bytesOf('Id,Name\n1,Anybody\n');
    expect(other.byteLength).toBe(DATA.byteLength);
    for (const [reason, bytes, noHash] of [
      ['size', bytesOf('Id\n'), false],
      ['hash', other, false],
      // A store that knows no hash: the server reads the bytes and hashes them.
      ['hash', other, true],
      ['missing', null, false],
    ] as const) {
      const source = await start(projectId);
      if (bytes) await writeBytes(source.fileId, bytes);
      store.noHash = noHash;
      expect(refusalOf(await on('complete', source)), reason).toBe(
        'VALIDATION sourceId:file_content',
      );
      const failed = { state: 'failed', error_code: 'file_content' };
      expect(await sourceRow(source.sourceId), reason).toMatchObject(failed);
      // The upload link still works, so the row does not say yet that no bytes are left.
      expect(await fileRow(source.fileId), reason).toMatchObject({
        status: 'failed',
        deleted: false,
      });
      expect(await bytesIn(source.fileId), reason).toBeNull();
      const log = (await logOf(ws, source.sourceId)).filter((l) => l.name === 'intake.file.fail');
      expect(log.map((l) => l.detail.reason)).toEqual([reason]);
      // The right bytes come late: it stays what it is.
      expect(await put(source)).toBe(200);
      expect(ok(await on('complete', source)), reason).toEqual({ state: 'failed' });
      expect(await fileRow(source.fileId), reason).toMatchObject({ status: 'failed' });
    }
    store.noHash = true;
    await uploaded(projectId);
  });

  it('completed twice, and three times at the same moment: one change, the same answer', async () => {
    const projectId = await project();
    const good = await start(projectId);
    expect(await put(good)).toBe(200);
    const replies = await Promise.all([1, 2, 3].map(() => on('complete', good)));
    expect(replies.map(ok)).toEqual(replies.map(() => ({ state: 'uploaded' })));
    expect(ok(await on('complete', good))).toEqual({ state: 'uploaded' });
    expect(await actionsOf(good.sourceId)).toEqual(['intake.file.start', 'intake.file.complete']);

    const wrong = await start(projectId);
    const refused = (await Promise.all([1, 2, 3].map(() => on('complete', wrong)))).map((r) =>
      r.status === 200 ? r.data.state : refusalOf(r),
    );
    expect(refused.filter((r) => r !== 'failed')).toEqual(['VALIDATION sourceId:file_content']);
    expect(await actionsOf(wrong.sourceId)).toEqual(['intake.file.start', 'intake.file.fail']);

    // What the collect made of it is answered as well; a project that is not open ends no upload.
    await sql(
      ws,
      `update tenant.intake_sources set state = 'staged' where tenant_id = $1::uuid and id = $2::uuid`,
      [good.sourceId],
    );
    const open = await start(projectId);
    expect(await put(open)).toBe(200);
    await setState(projectId, 'closed');
    expect(ok(await on('complete', good))).toEqual({ state: 'staged' });
    expect(refusalOf(await on('complete', open))).toBe('CONFLICT project_closed');
    expect((await sourceRow(open.sourceId))?.state).toBe('uploading');
  });
});

describe('intake.files.remove', () => {
  it('takes the source, its bytes and the preview away and makes its tables stale, those of others not', async () => {
    const projectId = await project();
    const [gone, kept] = [await uploaded(projectId), await uploaded(projectId)];
    const run = await addRun(ws, { projectId, kind: 'preview', state: 'done' });
    await sql(
      ws,
      `with o as (
         insert into tenant.intake_objects
           (tenant_id, project_id, object_no, object_key, source_id, name, columns, signature, profiles, state)
         select $1::uuid, $2::uuid, n, 'T' || n, case when n < 3 then $3::uuid else $4::uuid end,
                'T' || n, '[]', 's', '[]', 'ready' from generate_series(1, 3) n)
       update tenant.intake_projects set preview_run_id = $5::uuid, touched_at = now() - interval '1 day'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, gone.sourceId, kept.sourceId, run],
    );
    for (const state of ['queued', 'running', 'paused'] as const) {
      const active = await addRun(ws, { projectId, kind: 'collect', state });
      expect(refusalOf(await on('remove', gone)), state).toBe('CONFLICT run_active');
      await sql(ws, 'delete from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid', [
        active,
      ]);
    }
    expect((await fileRow(gone.fileId))?.status).toBe('scanning');
    expect(await bytesIn(gone.fileId)).toEqual(DATA);
    expect(ok(await on('remove', gone))).toEqual({});
    const after = ok(await as(ws, 'projects.get', { projectId }));
    expect(after.sources.map((x: { id: string }) => x.id)).toEqual([kept.sourceId]);
    expect(after.objects.map((x: { state: string }) => x.state)).toEqual([
      'stale',
      'stale',
      'ready',
    ]);
    const [row] = await sql(
      ws,
      `select preview_run_id as preview, touched_at > now() - interval '1 hour' as fresh
         from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(row).toEqual({ preview: null, fresh: true });
    expect(await bytesIn(gone.fileId)).toBeNull();
    expect(await bytesIn(kept.fileId)).toEqual(DATA);
    expect(refusalOf(await on('remove', gone))).toBe('NOT_FOUND');
    // A closed project may still lose a file; one the sweep clears is the sweep's.
    await setState(projectId, 'removing');
    expect(refusalOf(await on('remove', kept))).toBe('CONFLICT project_removing');
    await setState(projectId, 'closed');
    ok(await on('remove', kept));
  });

  it('sets deleted_at last: not within the hour of the announcement, nor when the store fails', async () => {
    const projectId = await project();
    const db = getTenantDb(ws.tenantId);
    const young = await uploaded(projectId);
    ok(await on('remove', young));
    expect(await fileRow(young.fileId)).toMatchObject({ status: 'failed', deleted: false });
    // The link brings the bytes back; what the sweep calls takes them away for good.
    expect(await put(young)).toBe(200);
    expect(await removeSourceBytes(db, ACTOR, young.fileId)).toBe(false);
    expect(await fileRow(young.fileId)).toMatchObject({ deleted: false });
    expect(await bytesIn(young.fileId)).toBeNull();
    await age(young.fileId);
    expect(await removeSourceBytes(db, ACTOR, young.fileId)).toBe(true);
    expect(await fileRow(young.fileId)).toMatchObject({ status: 'failed', deleted: true });

    const old = await uploaded(projectId);
    await age(old.fileId);
    ok(await on('remove', old));
    expect(await fileRow(old.fileId)).toMatchObject({ status: 'failed', deleted: true });
    expect(await bytesIn(old.fileId)).toBeNull();

    const stuck = await uploaded(projectId);
    await age(stuck.fileId);
    store.failing = 'remove';
    expect(ok(await on('remove', stuck))).toEqual({});
    expect(await fileRow(stuck.fileId)).toMatchObject({ status: 'failed', deleted: false });
    expect(await bytesIn(stuck.fileId)).toEqual(DATA);
    store.failing = '';
    expect(await removeSourceBytes(db, ACTOR, stuck.fileId)).toBe(true);
    expect(await bytesIn(stuck.fileId)).toBeNull();
  });

  it('dropSourceFile and removeSourceBytes touch no file in use and none of another kind', async () => {
    const db = getTenantDb(ws.tenantId);
    const { fileId } = await uploaded(await project());
    await age(fileId);
    expect(await removeSourceBytes(db, ACTOR, fileId)).toBe(false);
    expect(await bytesIn(fileId)).toEqual(DATA);
    const kind = (k: string) =>
      sql(
        ws,
        'update tenant.file_objects set kind = $3 where tenant_id = $1::uuid and id = $2::uuid',
        [fileId, k],
      );
    await kind('attachment');
    await inChange(ws, (tx) => dropSourceFile(tx, fileId));
    expect(await fileRow(fileId)).toMatchObject({ status: 'scanning' });
    await kind('intake_source');
    await inChange(ws, (tx) => dropSourceFile(tx, fileId, 'infected'));
    // The first verdict stays.
    await inChange(ws, (tx) => dropSourceFile(tx, fileId));
    expect(await fileRow(fileId)).toMatchObject({ status: 'infected', deleted: false });
    await kind('attachment');
    expect(await removeSourceBytes(db, ACTOR, fileId)).toBe(false);
    expect(await bytesIn(fileId)).toEqual(DATA);
    await kind('intake_source');
    expect(await removeSourceBytes(db, ACTOR, fileId)).toBe(true);
    expect(await fileRow(fileId)).toMatchObject({ status: 'infected', deleted: true });
  });
});

describe('the quota storage.bytes', () => {
  const fits = new Uint8Array(QUOTA - USED).fill(65);
  const over = new Uint8Array(QUOTA - USED + 1).fill(65);
  const exceeded = { key: 'storage.bytes', used: USED, limit: QUOTA };

  it('enforced: a file that fills it to the last byte is taken, one byte more is refused', async () => {
    const projectId = await project(enforced);
    ok(await as(enforced, 'files.start', announce(projectId, fits)));
    const before = await counts(projectId, enforced);
    const refused = await as(enforced, 'files.start', announce(projectId, over));
    expect(refused).toMatchObject({
      status: 402,
      data: { code: 'QUOTA_EXCEEDED', data: exceeded },
    });
    const db = getTenantDb(enforced.tenantId);
    const add = (bytes: Uint8Array) =>
      addSource(db, ACTOR, { projectId, name: csv, bytes, limits: enforced.limits });
    await expect(add(over)).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED', data: exceeded });
    expect(await counts(projectId, enforced)).toEqual(before);
    await add(fits);
  });

  it('observed: the same file is taken and counted once', async () => {
    const projectId = await project(observed);
    const overs = () =>
      written.filter((i) => i.tenantId === observed.tenantId && i.metric === 'over.storage.bytes');
    ok(await as(observed, 'files.start', announce(projectId, fits)));
    expect(overs()).toEqual([]);
    ok(await as(observed, 'files.start', announce(projectId, over)));
    await vi.waitFor(() => expect(overs().map((i) => i.value)).toEqual([1]));
  });
});

it('a project its person closes while a file is announced takes no file', async () => {
  const projectId = await project(enforced);
  const db = getTenantDb(enforced.tenantId);
  let closed = 0;
  // The quota is asked after the first look at the project and before its row is locked.
  const read = async () => {
    ok(await as(enforced, 'projects.update', { projectId, state: 'closed' }));
    closed += 1;
    return [];
  };
  const owner = await projectOwner(db, projectId);
  const quota = { limits: enforced.limits, cache: quotaUsageCache({ read }) };
  await expect(startSource(db, ACTOR, owner, announce(projectId), quota)).rejects.toMatchObject({
    reason: 'project_closed',
  });
  expect(closed).toBe(1);
  expect((await counts(projectId, enforced))?.sources).toBe(0);
});

describe('addSource', () => {
  const add = (projectId: string, more: object = {}, actor: typeof ACTOR | object = ACTOR) =>
    addSource(
      getTenantDb(ws.tenantId),
      { ...ACTOR, ...actor },
      {
        projectId,
        name: csv,
        bytes: DATA,
        limits: ws.limits,
        ...more,
      },
    );
  const why = (run: Promise<unknown>): Promise<string> =>
    run.then(
      () => 'answered',
      (e: { reason?: string; name: string; issues?: { path: string; code: string }[] }) =>
        e.reason ?? e.issues?.map((i) => `${i.path}:${i.code}`).join(' ') ?? e.name,
    );

  it('adds a file of the server as an uploaded source of the person who made the project', async () => {
    const projectId = await project();
    for (const actor of [ACTOR, { userId: ws.me.userId }]) {
      const { sourceId } = await add(projectId, {}, actor);
      expect(await sourceRow(sourceId)).toMatchObject({ name: csv, state: 'uploaded' });
      const fileId = await fileIdOf(ws, sourceId);
      expect(await fileRow(fileId)).toEqual({
        kind: 'intake_source',
        content_type: 'text/csv',
        size: DATA.byteLength,
        sha256: sha256Hex(DATA),
        status: 'scanning',
        by: ws.me.userId,
        deleted: false,
      });
      expect(await bytesIn(fileId)).toEqual(DATA);
    }
  });

  it('refuses what start refuses, and the project of another person; nothing is written', async () => {
    const projectId = await project();
    const before = await counts(projectId);
    expect(await why(add(projectId, { name: 'a.pdf' }))).toBe('name:file_type');
    expect(await why(add(projectId, { bytes: new Uint8Array() }))).toBe('size:file_size');
    expect(await why(add(projectId, { bytes: new Uint8Array(FILE_BYTES + 1) }))).toBe(
      'size:file_size',
    );
    const none = { limits: { 'intake.file_bytes': 0 } };
    expect(await why(add(projectId, none)), 'a limit of 0').toBe('size:file_size');
    expect(await why(add(newId()))).toBe('NotFoundError');
    expect(await why(add(projectId, {}, { userId: newId() }))).toBe('NotFoundError');
    expect(
      await why(
        addSource(getTenantDb(enforced.tenantId), ACTOR, {
          projectId,
          name: csv,
          bytes: DATA,
          limits: {},
        }),
      ),
      'the project of another workspace',
    ).toBe('NotFoundError');
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect(await why(add(projectId))).toBe('files_not_configured');
    } finally {
      vi.stubEnv('NODE_ENV', 'test');
    }
    for (const state of ['closed', 'removing']) {
      await setState(projectId, state);
      expect(await why(add(projectId))).toBe(`project_${state}`);
    }
    expect(await counts(projectId)).toEqual(before);
  });

  it('keeps the source when its person completes it before the server does', async () => {
    const projectId = await project();
    const states: unknown[] = [];
    store.written = async () => {
      const { sources } = ok(await as(ws, 'projects.get', { projectId }));
      const input = { projectId, sourceId: sources[0].id };
      states.push(ok(await as(ws, 'files.complete', input)).state);
    };
    const { sourceId } = await add(projectId);
    expect(states).toEqual(['uploaded']);
    expect((await sourceRow(sourceId))?.state).toBe('uploaded');
    const fileId = await fileIdOf(ws, sourceId);
    expect(await fileRow(fileId)).toMatchObject({ status: 'scanning', deleted: false });
    expect(await bytesIn(fileId)).toEqual(DATA);
    expect(await actionsOf(sourceId)).toEqual(['intake.file.start', 'intake.file.complete']);
  });

  it('leaves no source behind when the store does not take the bytes', async () => {
    const projectId = await project();
    store.failing = 'write';
    expect(await why(add(projectId))).toBe('ObjectStoreError');
    expect((await counts(projectId))?.sources).toBe(0);
    const files = await sql(
      ws,
      `select f.status from tenant.file_objects f
         join ${AUDIT_LOG_SOURCE} a on a.tenant_id = f.tenant_id and a.detail->>'fileId' = f.id::text
        where f.tenant_id = $1::uuid and a.action = 'intake.file.discard'
          and a.detail->>'projectId' = $2`,
      [projectId],
    );
    expect(files).toEqual([{ status: 'failed' }]);
  });
});

describe('the name of a file', () => {
  it('stands in no audit entry, event, feed row, file row or log line of anything above', async () => {
    for (const s of [ws, enforced, observed]) {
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
    // The spies do see what is written: the store that failed above was logged.
    expect(lines.some((l) => l.includes('are left to the sweep'))).toBe(true);
  });
});
