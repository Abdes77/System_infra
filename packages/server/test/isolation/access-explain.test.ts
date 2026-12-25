// K1, the explain procedure (design part 12, 5.2, T12D): `access.explain` from A for a user of B and
// for a record of B is not found, exactly as for ids that name nothing; for the member of both
// tenants each tenant explains its own roles, attributes and records; and a tag rule of a role of A
// never changes what B's schema hides, although both tenants have the role, the field and its tag
// under the same ids. A condition of a role of A that names a record of B says nothing of that record,
// and no preview header changes any of it (T12DS09). Each case has a control that the same call works with A's own ids.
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
import type { AccessExplanation } from '../../src/access-explain.ts';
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

const actor = { userId: null, staffId: null, requestId: 'k1-access-explain' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const en = (text: string) => ({ en: text });

// Both tenants get these with the same ids, as two tenants on one template have.
const SALARY = newId();
const ROLE = newId();

let w: World;
let before: Record<string, string>;

async function publishRole(t: Tenant, tagRules: Record<string, string> | undefined) {
  const draft = await getDraft(t.db);
  const ops = [
    {
      id: SALARY,
      kind: 'field',
      key: 'x_salary',
      body: {
        typeId: w.shared.sharedTypeId,
        type: 'number',
        name: en('Salary'),
        order: 300,
        tags: ['financial'],
      },
    },
    {
      id: ROLE,
      kind: 'role',
      key: 'x_reader',
      body: {
        name: en('Reader'),
        grants: {},
        rules: { [w.shared.sharedTypeId]: { read: { allow: true } } },
        ...(tagRules ? { tagRules } : {}),
      },
    },
  ].map((object) => ({ op: 'add' as const, object }));
  const view = await applyDraftOps(t.db, actor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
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
  await publishRole(w.a, { financial: 'hidden' });
  await publishRole(w.b, undefined);
  resetLoaderCaches();
  before = await fingerprint(w.b);
}, 180_000);
afterAll(() => resetLoaderCaches());

const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};
const explainIn = (t: Tenant, input: Record<string, unknown>): Promise<Answer> =>
  callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, 'access.explain', {
    typeId: w.shared.sharedTypeId,
    ...input,
  });
const okIn = async (t: Tenant, input: Record<string, unknown>): Promise<AccessExplanation> => {
  const res = await explainIn(t, input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as AccessExplanation;
};

describe('access.explain across tenants', () => {
  it('tenant procedure access.explain: a user of B is not found from A, like a user id of nobody', async () => {
    const nobody = await explainIn(w.a, { userId: newId() });
    expect(nobody.status).toBe(404);
    expect(nobody.data).toMatchObject({ code: 'NOT_FOUND' });
    for (const userId of [w.b.ids.ownerId, w.b.ids.memberId, w.b.ids.portalActiveUserId]) {
      for (const input of [{ userId }, { userId, recordId: w.a.ids.recordId }]) {
        const refused = await explainIn(w.a, input);
        expect(refused).toEqual(nobody);
      }
    }
    // The control: A's own member.
    await okIn(w.a, { userId: w.a.ids.memberId, recordId: w.a.ids.recordId });
    await expectBUnchanged();
  });

  it('tenant procedure access.explain: a record of B is not found from A, for the member of both too', async () => {
    const missing = await explainIn(w.a, { userId: w.a.ids.memberId, recordId: newId() });
    expect(missing.status).toBe(404);
    for (const userId of [w.a.ids.memberId, w.a.ids.ownerId, w.dual.userId]) {
      expect(await explainIn(w.a, { userId, recordId: w.b.ids.recordId })).toEqual(missing);
    }
    // B's own type and field are no type and no field of A.
    expect(await explainIn(w.a, { userId: w.dual.userId, typeId: w.b.ids.typeId })).toEqual(
      missing,
    );
    expect(await explainIn(w.a, { userId: w.dual.userId, fieldId: w.b.ids.fieldId })).toEqual(
      missing,
    );
    // The control: the member of both reads A's record in A and B's in B.
    for (const t of [w.a, w.b]) {
      const e = await okIn(t, { userId: w.dual.userId, recordId: t.ids.recordId });
      expect(e.record?.visible).toBe(true);
      expect(leaksOf(e, t === w.a ? w.b : w.a)).toEqual([]);
    }
    await expectBUnchanged();
  });

  it('tenant procedure access.explain: an id of B in a condition of A is a null value, and no preview finds B', async () => {
    const byIds = newId();
    const draft = await getDraft(w.a.db);
    const object = {
      id: byIds,
      kind: 'role',
      key: 'x_by_ids',
      body: {
        name: en('By ids'),
        grants: {},
        rules: {
          [w.shared.sharedTypeId]: {
            read: {
              allow: true,
              when: {
                v: 1,
                root: {
                  op: 'in',
                  left: { field: 'id' },
                  right: [{ value: w.b.ids.recordId }, { value: w.a.ids.recordId }],
                },
              },
            },
          },
        },
      },
    };
    const view = await applyDraftOps(w.a.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [{ op: 'add', object }] as never,
    });
    await publish(w.a.db, actor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    await setUserRoles(w.a.db, actor, w.dual.userId, [byIds]);
    resetLoaderCaches();
    const ask = (input: Record<string, unknown>, preview?: string) =>
      callAs(
        app,
        {
          host: w.a.ids.host,
          cookie: w.a.owner.cookie,
          ...(preview ? { headers: { 'x-config-preview': preview } } : {}),
        },
        'access.explain',
        { typeId: w.shared.sharedTypeId, ...input },
      );
    for (const preview of [undefined, '1', 'live']) {
      const res = await ask({ userId: w.dual.userId, recordId: w.a.ids.recordId }, preview);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const e = res.data as AccessExplanation;
      const read = e.roles[0]?.actions.find((a) => a.action === 'read');
      expect(read?.conditions.map((c) => c.values)).toEqual([
        [{ value: null }, { value: w.a.ids.recordId }],
      ]);
      expect(read?.holds).toBe(true);
      expect(leaksOf(e, w.b)).toEqual([]);
      for (const input of [
        { userId: w.dual.userId, recordId: w.b.ids.recordId },
        { userId: w.b.ids.memberId, recordId: w.a.ids.recordId },
      ]) {
        expect((await ask(input, preview)).status).toBe(404);
      }
    }
    await setUserRoles(w.a.db, actor, w.dual.userId, [ROLE]);
    resetLoaderCaches();
    await expectBUnchanged();
  });

  it("tenant procedure access.explain: a tag rule of A's role never hides B's field of the same tag", async () => {
    const salaryIn = async (t: Tenant) => {
      const e = await okIn(t, { userId: w.dual.userId, recordId: t.ids.recordId });
      expect(e.roles.map((r) => r.roleId)).toEqual([ROLE]);
      return {
        role: e.roles[0]?.hidden,
        total: e.total.hidden,
        visible: e.record?.fields.find((f) => f.field === SALARY)?.visible,
      };
    };
    const byTag = [{ field: SALARY, reason: 'tag', tag: 'financial' }];
    // Twice each, so what one tenant left in a cache would show in the other.
    for (let i = 0; i < 2; i += 1) {
      expect(await salaryIn(w.a)).toEqual({ role: byTag, total: byTag, visible: false });
      expect(await salaryIn(w.b)).toEqual({ role: [], total: [], visible: true });
    }
    await expectBUnchanged();
  });
});
