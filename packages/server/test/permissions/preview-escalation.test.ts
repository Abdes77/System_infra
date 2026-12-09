// K2 case 3 (design part 4, section 5; configuration.md §8.2, §8.3): a user who may only edit
// roles gives their own role `config.publish` and a rule on deals in the draft, then asks for a
// preview with live actions. The preview is honoured (they hold a `config.*` grant) but answered
// from the published roles, record types and fields, read-only: publishing, a record write and a
// record read of a type they may not read are all refused, and `me.get` shows the published
// grants.
import { newId } from '@erp/db/id';
import type { Grants } from '@erp/permissions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace, type View } from './support.ts';

let g: GrantWorkspace;
const mover = () => g.ws.mover;
const LIVE = { 'x-config-preview': 'live' };
const READ_ONLY = { 'x-config-preview': '1' };
const everything = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};

beforeAll(async () => {
  g = await grantWorkspace();
}, 120_000);
afterAll(async () => {
  await g.discard();
});

describe('an editor of roles who widens their own role in the draft', () => {
  it('gets nothing of it through a preview, with or without live actions', async () => {
    await g.discard();
    await g.hold('config.edit.roles');
    const roleId = g.roleOf['config.edit.roles'];

    // Without a preview the user may not touch deals at all.
    expect((await g.call(mover(), 'records.list', { typeId: DEAL })).status).toBe(403);

    // A page in the draft (written by the admin) shows that the preview is honoured.
    const pageId = newId();
    const start = await g.draft();
    const added = await g.call(g.ws.members.admin, 'builder.draftApply', {
      expectedRev: start.rev,
      ops: [
        {
          op: 'add',
          object: {
            id: pageId,
            kind: 'page',
            key: 'x_escalation_page',
            body: {
              title: { en: 'Draft page' },
              params: [],
              vars: [],
              root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hi' } } },
            },
          },
        },
      ],
    });
    expect(added.status, JSON.stringify(added.data)).toBe(200);

    const d = await g.draft();
    const role = d.doc.objects.find((o) => o.id === roleId);
    if (role?.kind !== 'role') throw new Error('the role is not in the draft');
    const body = {
      ...(role.body as Record<string, unknown>),
      grants: { 'config.edit.roles': true, 'config.publish': true, customize: true },
      rules: { [DEAL]: everything },
    };
    const applied = await g.call(mover(), 'builder.draftApply', {
      expectedRev: d.rev,
      ops: [{ op: 'update', id: roleId, body }],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as View;
    // The draft does hold the widening.
    const drafted = view.doc.objects.find((o) => o.id === roleId)?.body as {
      grants: Record<string, boolean>;
      rules: Record<string, unknown>;
    };
    expect(drafted.grants['config.publish']).toBe(true);
    expect(drafted.rules[DEAL]).toEqual(everything);

    for (const headers of [LIVE, READ_ONLY]) {
      const label = headers['x-config-preview'];
      const publish = await g.call(
        mover(),
        'builder.publish',
        { baseVersion: view.baseVersion, expectedRev: view.rev },
        headers,
      );
      expect(publish.status, label).toBe(403);

      const create = await g.call(
        mover(),
        'records.create',
        { typeId: DEAL, values: { [NAME]: `escalation ${label}`, [STAGE]: 'lead' } },
        headers,
      );
      expect(create.status, `${label}: ${JSON.stringify(create.data)}`).toBe(403);
      const list = await g.call(mover(), 'records.list', { typeId: DEAL }, headers);
      expect(list.status, `${label}: ${JSON.stringify(list.data)}`).toBe(403);
      const totals = await g.call(
        mover(),
        'records.totals',
        { typeId: DEAL, measures: [{ fn: 'count' }] },
        headers,
      );
      expect(totals.status, label).toBe(403);

      const me = await g.call(mover(), 'me.get', undefined, headers);
      expect(me.status).toBe(200);
      const grants = (me.data as { grants: Grants }).grants;
      expect(grants['config.publish'], label).toBe(false);
      expect(grants.customize, label).toBe(false);
      expect(grants['config.edit.roles'], label).toBe(true);
      expect(Object.values(grants).filter(Boolean), label).toHaveLength(1);

      // The preview is honoured, from the published roles: the resolved configuration of the
      // request has neither the draft's grants nor its rule on deals.
      const resolved = await g.call(mover(), 'config.resolved', undefined, headers);
      expect(resolved.status).toBe(200);
      const config = (resolved.data as { config: ResolvedLike }).config;
      expect(
        config.pages.some((p) => p.id === pageId),
        label,
      ).toBe(true);
      expect(config.grants['config.publish'], label).toBe(false);
      expect(
        config.recordTypes.some((t) => t.id === DEAL),
        label,
      ).toBe(false);
    }
    // Without the header nothing of the draft is there.
    const published = await g.call(mover(), 'config.resolved');
    expect(
      (published.data as { config: ResolvedLike }).config.pages.some((p) => p.id === pageId),
    ).toBe(false);

    // Nothing was published: the draft is as the user left it.
    const after = await g.draft();
    expect(after.open).toBe(true);
    expect(after.rev).toBe(view.rev);
    expect(after.baseVersion).toBe(view.baseVersion);
    await g.discard();
  }, 90_000);
});

interface ResolvedLike {
  grants: Grants;
  pages: { id: string }[];
  recordTypes: { id: string }[];
}
