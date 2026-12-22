// Grants are read from one place only: the user's own grants in the published configuration
// (design part 4, 2.8 and section 5, K2 case 3). A user who may edit roles gives their own role
// `config.publish` in the draft; with the preview header they still cannot publish, roll back or
// discard, and `me.get` shows the published grants. A grant only the draft holds is not held in
// a preview the server honours, and a draft that takes a grant away does not take it from the
// published configuration either.
import { newId } from '@erp/db/id';
import type { Grants } from '@erp/permissions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type GrantWorkspace, grantWorkspace, pageIdsOf, pageOp, type View } from './support.ts';

const PREVIEW = { 'x-config-preview': '1' };

let g: GrantWorkspace;
const mover = () => g.ws.mover;

/** Sets the grants of a role in the draft, as the mover, who must be allowed to. */
async function setOwnGrants(roleId: string, grants: Partial<Grants>) {
  const d = await g.draft();
  const role = d.doc.objects.find((o) => o.id === roleId);
  if (role?.kind !== 'role') throw new Error('the role is not in the draft');
  const body = { ...(role.body as { grants: unknown }), grants };
  const res = await g.call(mover(), 'builder.draftApply', {
    expectedRev: d.rev,
    ops: [{ op: 'update', id: roleId, body }],
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as View;
}

beforeAll(async () => {
  g = await grantWorkspace();
}, 120_000);
afterAll(async () => {
  await g.discard();
});

describe('a grant written into the draft', () => {
  it('does not let an editor of roles publish, roll back or discard, with or without the preview header', async () => {
    await g.discard();
    await g.hold('config.edit.roles');
    const roleId = g.roleOf['config.edit.roles'];
    const view = await setOwnGrants(roleId, { 'config.edit.roles': true, 'config.publish': true });
    const drafted = view.doc.objects.find((o) => o.id === roleId)?.body as {
      grants: Record<string, boolean>;
    };
    expect(drafted.grants['config.publish']).toBe(true);

    for (const headers of [PREVIEW, {}]) {
      const publish = await g.call(
        mover(),
        'builder.publish',
        { baseVersion: view.baseVersion, expectedRev: view.rev },
        headers,
      );
      expect(publish.status).toBe(403);
      expect(
        (await g.call(mover(), 'builder.rollback', { toVersion: view.baseVersion - 1 }, headers))
          .status,
      ).toBe(403);
      expect(
        (await g.call(mover(), 'builder.draftDiscard', { expectedRev: view.rev }, headers)).status,
      ).toBe(403);
    }
    // Nothing was published or discarded: the draft is as the mover left it.
    const after = await g.draft();
    expect(after.open).toBe(true);
    expect(after.rev).toBe(view.rev);
    expect(after.baseVersion).toBe(view.baseVersion);

    for (const headers of [PREVIEW, {}]) {
      const me = await g.call(mover(), 'me.get', undefined, headers);
      expect(me.status).toBe(200);
      const grants = (me.data as { grants: Grants }).grants;
      expect(grants['config.publish']).toBe(false);
      expect(grants['config.edit.roles']).toBe(true);
      expect(Object.values(grants).filter(Boolean)).toHaveLength(1);
    }
  }, 60_000);

  it('does not give a grant only the draft holds, in a preview the server honours', async () => {
    await g.discard();
    // The mover holds `customize` and not `manageMembers`: the preview header is honoured, so the
    // request is drawn from the draft, in which their own role gives `manageMembers`.
    await g.hold('customize');
    const roleId = g.roleOf.customize;
    const view = await setOwnGrants(roleId, { customize: true, manageMembers: true });
    const pageId = newId();
    const added = await g.call(mover(), 'builder.draftApply', {
      expectedRev: view.rev,
      ops: [pageOp(pageId, 'x_grants_page')],
    });
    expect(added.status, JSON.stringify(added.data)).toBe(200);
    for (const headers of [PREVIEW, {}]) {
      expect((await g.call(mover(), 'members.list', undefined, headers)).status).toBe(403);
      const me = await g.call(mover(), 'me.get', undefined, headers);
      expect(me.status).toBe(200);
      const grants = (me.data as { grants: Grants }).grants;
      expect(grants.manageMembers).toBe(false);
      expect(grants.customize).toBe(true);
    }
    // The preview was honoured: the pages of that request are the draft's, its grants are not.
    expect(await pageIdsOf(g, mover(), PREVIEW)).toContain(pageId);
    expect(await pageIdsOf(g, mover())).not.toContain(pageId);
    const resolved = await g.call(mover(), 'config.resolved', undefined, PREVIEW);
    expect(resolved.status).toBe(200);
    expect(
      (resolved.data as { config: { grants: Grants } }).config.grants.manageMembers,
      'the grants of a preview are the published ones',
    ).toBe(false);
    await g.discard();
  }, 60_000);

  it('does not take a published grant away while the draft is previewed', async () => {
    await g.discard();
    // The mover holds `customize` (so the preview header is honoured today) and drops every grant
    // of their own role in the draft.
    await g.hold('customize');
    const roleId = g.roleOf.customize;
    await setOwnGrants(roleId, {});
    const me = await g.call(mover(), 'me.get', undefined, PREVIEW);
    expect(me.status).toBe(200);
    const grants = (me.data as { grants: Grants }).grants;
    expect(grants.customize).toBe(true);
    expect(grants['config.publish']).toBe(true);
    // The grant check reads the same published grants under the preview header.
    expect((await g.call(mover(), 'builder.draftGet', undefined, PREVIEW)).status).toBe(200);
    expect((await g.call(mover(), 'builder.versions', undefined, PREVIEW)).status).toBe(200);
    await g.discard();
  }, 60_000);
});
