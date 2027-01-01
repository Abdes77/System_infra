// K1, who can see a record (TUI02S10): `access.viewers` from A for a record or a type of B is not
// found, exactly as for ids that name nothing; the pages of each tenant hold its own members and
// roles only, for the member of both too; a cursor of B is no cursor in A; and nothing of B changes.
import './faults.ts';
import {
  applyDraftOps,
  getDraft,
  listVersions,
  publish,
  resetLoaderCaches,
} from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '../../src/access-viewers.ts';
import { testApp } from '../../src/testing.ts';
import { type Answer, callAs } from './api.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  refresh,
  type Tenant,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const actor = { userId: null, staffId: null, requestId: 'k1-access-viewers' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
/** The same role in both tenants; only A's reads the shared type. */
const ROLE = newId();

interface Page {
  members: Viewer[];
  nextCursor: string | null;
}
let w: World;
let before: Record<string, string>;

async function publishRole(t: Tenant, reads: boolean) {
  const draft = await getDraft(t.db);
  const object = {
    id: ROLE,
    kind: 'role',
    key: 'x_reader',
    body: {
      name: { en: 'Reader' },
      grants: {},
      rules: { [w.shared.sharedTypeId]: { read: { allow: reads } } },
    },
  };
  const view = await applyDraftOps(t.db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: [{ op: 'add', object }] as never,
  });
  const versions = await listVersions(t.db);
  await publish(t.db, actor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
  await setUserRoles(t.db, actor, w.dual.userId, [ROLE]);
  await refresh(t);
}

beforeAll(async () => {
  w = await createWorld(app);
  await publishRole(w.a, true);
  await publishRole(w.b, false);
  resetLoaderCaches();
  before = await fingerprint(w.b);
}, 180_000);
afterAll(() => resetLoaderCaches());

const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};
const viewersIn = (
  t: Tenant,
  input: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Answer> =>
  callAs(app, { host: t.ids.host, cookie: t.owner.cookie, headers }, 'access.viewers', {
    typeId: w.shared.sharedTypeId,
    recordId: t.ids.recordId,
    ...input,
  });
const okIn = async (t: Tenant, input: Record<string, unknown> = {}): Promise<Page> => {
  const res = await viewersIn(t, input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Page;
};

describe('access.viewers across tenants', () => {
  it('tenant procedure access.viewers: a record or type of B is not found from A, in no preview', async () => {
    const missing = await viewersIn(w.a, { recordId: newId() });
    expect(missing).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    const previews: Record<string, string>[] = [
      {},
      { 'x-config-preview': '1' },
      { 'x-config-preview': 'live' },
    ];
    for (const headers of previews) {
      for (const input of [
        { recordId: w.b.ids.recordId },
        { typeId: w.b.ids.typeId },
        { typeId: w.b.ids.typeId, recordId: w.b.ids.recordId },
      ]) {
        expect(await viewersIn(w.a, input, headers)).toEqual(missing);
      }
    }
    // The control: A's own record.
    expect(leaksOf(await okIn(w.a), w.b)).toEqual([]);
    // A's session on B's host is no member of B.
    const across = await callAs(
      app,
      { host: w.b.ids.host, cookie: w.a.owner.cookie },
      'access.viewers',
      { typeId: w.shared.sharedTypeId, recordId: w.b.ids.recordId },
    );
    expect(across.status).not.toBe(200);
    expect(leaksOf(across.data, w.b)).toEqual([]);
    await expectBUnchanged();
  });

  it('tenant procedure access.viewers: the member of both is judged by the roles of each tenant alone', async () => {
    const dualIn = async (t: Tenant) =>
      (await okIn(t)).members.find((m) => m.userId === w.dual.userId);
    // Twice each, so what one tenant left in a cache would show in the other.
    for (let i = 0; i < 2; i += 1) {
      expect(await dualIn(w.a)).toMatchObject({ visible: true, roleIds: [ROLE] });
      expect(await dualIn(w.b)).toMatchObject({ visible: false, roleIds: [] });
    }
    const [inA, inB] = [await okIn(w.a), await okIn(w.b)];
    const ids = (page: Page) => page.members.map((m) => m.userId);
    expect(ids(inA).filter((id) => ids(inB).includes(id))).toEqual([w.dual.userId]);
    expect(ids(inA)).toEqual(expect.arrayContaining([w.a.ids.ownerId, w.a.ids.memberId]));
    // A portal user is no member of the workspace.
    expect(ids(inA)).not.toContain(w.a.ids.portalActiveUserId);
    await expectBUnchanged();
  });

  it('tenant procedure access.viewers: a cursor of B is no cursor in A, also for the same ids', async () => {
    const { nextCursor } = await okIn(w.b, { limit: 1 });
    expect(nextCursor).not.toBeNull();
    for (const input of [{}, { recordId: w.b.ids.recordId }, { recordId: newId() }]) {
      const refused = await viewersIn(w.a, { ...input, cursor: nextCursor });
      expect(refused.status).toBe(422);
      expect(refused.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
      });
      expect(leaksOf(refused.data, w.b)).toEqual([]);
    }
    // The control: in B it goes on.
    const next = await okIn(w.b, { limit: 1, cursor: nextCursor });
    expect(next.members).toHaveLength(1);
    await expectBUnchanged();
  });
});
