// The procedures of the website's pictures (TWS11S06b; docs/design/part-45.md section 6): who may call
// them (feature `knowledge.profile`, the grant `customize`), what a call answers and refuses, that
// no answer says where a file lies, and that a picture of another workspace is no picture. What a
// change does is `test/knowledge/pictures.test.ts`.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TestSession } from '../../src/testing.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const LIST = 'knowledge.images.list';
const HIDE = 'knowledge.images.hide';
const REMOVE = 'knowledge.images.remove';

const app = testApp();
let ws: Workspace;
let other: Workspace;
/** The facts without the pictures. */
let coreOnly: Workspace;

interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}
const call = <T = Refusal>(path: string, input?: unknown, w: Workspace = ws, as?: TestSession) =>
  answer<T>(app.as(as ?? w.members.admin.session, w.host).call(path, input));

const sql = <R = Record<string, unknown>>(
  w: Workspace,
  text: string,
  params: unknown[] = [],
): Promise<R[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = (await c.query(text, [w.tenantId, ...params])) as R[];
    await c.query('commit');
    return rows;
  });
/** Pictures of the website with their files, hidden or shown. */
const add = async (w: Workspace, count: number, hidden = false): Promise<string[]> => {
  const ids = Array.from({ length: count }, () => newId());
  await sql(
    w,
    `with f as (
       insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       select $1::uuid, id, 'knowledge_image', 'picture.webp', 'image/webp', 9, 'clean'
         from unnest($2::uuid[]) as id)
     insert into tenant.knowledge_images
       (tenant_id, id, source, object_key, sha256, width, height, role, alt, page_url, hidden)
     select $1::uuid, id, 'website', 't/' || $1::text || '/' || id,
            encode(sha256(id::text::bytea), 'hex'), 40, 30, 'photo', 'A roof',
            'https://example.test/', $3::boolean
       from unnest($2::uuid[]) as id`,
    [ids, hidden],
  );
  return ids;
};
/** The rows and the number of audit rows: what a call leaves behind. */
const traces = async (w: Workspace) => [
  await sql(
    w,
    `select id::text, hidden, version, object_key, alt from tenant.knowledge_images
      where tenant_id = $1::uuid order by id`,
  ),
  await sql(
    w,
    `select count(*)::int as n from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'knowledge_image'`,
  ),
];

beforeAll(async () => {
  [ws, other, coreOnly] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await Promise.all([
    grantFeatures(ws.tenantId, ['knowledge.core', 'knowledge.profile']),
    grantFeatures(other.tenantId, ['knowledge.core', 'knowledge.profile']),
    grantFeatures(coreOnly.tenantId, ['knowledge.core']),
  ]);
}, 120_000);
beforeEach(async () => {
  for (const w of [ws, other]) {
    await sql(w, 'delete from tenant.knowledge_images where tenant_id = $1::uuid');
    await sql(w, 'delete from tenant.file_objects where tenant_id = $1::uuid');
  }
});

describe('the pictures of the website', () => {
  it('are listed, hidden, shown again and removed by an administrator', async () => {
    const [id] = (await add(ws, 1)) as [string];
    const listed = await call<{ images: Record<string, unknown>[] }>(LIST);
    expect(listed.status).toBe(200);
    expect(listed.data.images).toEqual([
      {
        id,
        source: 'website',
        role: 'photo',
        alt: 'A roof',
        width: 40,
        height: 30,
        pageUrl: 'https://example.test/',
        hidden: false,
        version: 1,
        url: expect.stringContaining('/api/files/local/download/'),
      },
    ]);
    expect(await call(HIDE, { id, expectedVersion: 1, hidden: true })).toEqual({
      status: 200,
      data: { id, hidden: true, version: 2 },
    });
    expect((await call<{ images: { hidden: boolean }[] }>(LIST)).data.images).toMatchObject([
      { hidden: true, version: 2 },
    ]);
    expect(await call(HIDE, { id, expectedVersion: 2, hidden: false })).toMatchObject({
      status: 200,
    });
    expect(await call(REMOVE, { id, expectedVersion: 3 })).toEqual({
      status: 200,
      data: { removed: true },
    });
    expect((await call(LIST)).data).toEqual({ images: [] });
  });

  it('answer NOT_FOUND, CONFLICT and VALIDATION, and nothing is written', async () => {
    const shown = await add(ws, 60);
    const [hidden] = (await add(ws, 1, true)) as [string];
    const [theirs] = (await add(other, 1)) as [string];
    const gone = shown[0] as string;
    await call(REMOVE, { id: gone, expectedVersion: 1 });
    await add(ws, 1);
    const before = [await traces(ws), await traces(other)];
    for (const id of [gone, theirs, newId(), 'no-id']) {
      for (const [path, input] of [
        [HIDE, { id, expectedVersion: 1, hidden: true }],
        [REMOVE, { id, expectedVersion: 1 }],
      ] as const) {
        const res = await call(path, input);
        expect([res.status, res.data.code], `${path} ${id}`).toEqual([404, 'NOT_FOUND']);
      }
    }
    const id = shown[1] as string;
    for (const [path, input] of [
      [HIDE, { id, expectedVersion: 9, hidden: true }],
      [REMOVE, { id, expectedVersion: 9 }],
    ] as const) {
      const res = await call(path, input);
      expect([res.status, res.data.code], path).toEqual([409, 'CONFLICT']);
    }
    const full = await call(HIDE, { id: hidden, expectedVersion: 1, hidden: false });
    expect(full.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'hidden', code: 'knowledge_picture_limit' }] },
    });
    // An input without the version or the state is none.
    expect((await call(HIDE, { id, expectedVersion: 1 })).status).toBeGreaterThanOrEqual(400);
    expect((await call(REMOVE, { id })).status).toBeGreaterThanOrEqual(400);
    expect([await traces(ws), await traces(other)]).toEqual(before);
  });

  it('are nobody else’s: NOT_FOUND without knowledge.profile, FORBIDDEN without customize', async () => {
    const [id] = (await add(ws, 1)) as [string];
    const [closed] = (await add(coreOnly, 1)) as [string];
    const calls = (one: string) =>
      [
        [LIST, undefined],
        [HIDE, { id: one, expectedVersion: 1, hidden: true }],
        [REMOVE, { id: one, expectedVersion: 1 }],
      ] as const;
    const before = [await traces(ws), await traces(coreOnly)];
    for (const [path, input] of calls(closed)) {
      expect((await call(path, input, coreOnly)).status, path).toBe(404);
    }
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      for (const [path, input] of calls(id)) {
        const res = await call(path, input, ws, ws.members[role].session);
        expect(res.status, `${role} ${path}`).toBe(403);
        expect(JSON.stringify(res.data)).not.toContain('A roof');
      }
    }
    expect([await traces(ws), await traces(coreOnly)]).toEqual(before);
  });
});
