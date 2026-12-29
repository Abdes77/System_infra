// T20BS03 (design part 20, 2.9, 2.10, 2.11, 4.4; Q20.19): `builder.draftApply` keeps the audience of a
// role whole. A portal role with a grant is `portal_role_grant` and a changed audience is
// `audience_changed`, both at `objects.<id>`, judged against the published configuration (else the
// layers below), with nothing applied; publishing refuses the same in a draft written around the
// check. A role only the draft has may change its audience. A publisher must cover a new portal role,
// `last_admin` ignores portal roles, and with the feature `portal` a portal role, and no other, may use
// role variables and links without `access.rules`.
import { type ConfigObject, type ConfigStack, type DraftOp, effectiveConfig } from '@erp/config';
import { applyDraftOps, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  ACCESS_RULES_FEATURE,
  featureIssue,
  portalRoleIssue,
} from '../../src/procedures/builder.ts';
import { publishCheck } from '../../src/procedures/publishing.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures, type View } from '../permissions/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from './support.ts';

const COMPANY_FIELD = objectOf('field', 'company', DEAL).id;
const { viewer: VIEWER } = ROLE_IDS;
const viewerBody = objectOf('role', 'viewer').body as unknown as Record<string, unknown>;
const CUSTOMER = newId();
const CLERK = newId();
const PUBLISHER = newId();
const seedActor = { userId: null, staffId: null, requestId: 'builder-portal-roles' };

type Body = Record<string, unknown>;
const read = { read: { allow: true } };
const bodyOf = (more: Body = {}): Body => ({
  name: { en: 'Role' },
  grants: {},
  rules: { [DEAL]: read },
  ...more,
});
const portal = (more: Body = {}): Body => bodyOf({ audience: 'portal', ...more });
const role = (id: string, key: string, body: Body) =>
  ({ id, kind: 'role', key, rev: 1, body }) as unknown as ConfigObject;
const add = (id: string, body: Body, key = `x_r${id.slice(-8)}`) => ({
  op: 'add',
  object: { id, kind: 'role', key, body },
});
const update = (id: string, body: Body) => ({ op: 'update', id, body });
/** A role condition of the customer role (design 2.11) and a link rule. */
const own = {
  allow: true,
  when: {
    v: 1,
    root: { op: 'eq', left: { field: COMPANY_FIELD }, right: { var: 'user.portalRecord' } },
  },
};
const linked = { allow: true, via: [{ field: COMPANY_FIELD }] };
const governed = { [DEAL]: { read: own, update: linked } };

let ws: Workspace;
let app = testApp();
const admin = () => ws.members.admin;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    role(CUSTOMER, 'x_customer', portal()),
    role(CLERK, 'x_clerk', bodyOf()),
    role(PUBLISHER, 'x_publisher', bodyOf({ grants: { customize: true } })),
  ]);
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [PUBLISHER]);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}, 120_000);
afterEach(async () => {
  const d = await draft();
  if (d.open) await call(admin(), 'builder.draftDiscard', { expectedRev: d.rev });
});
afterAll(async () => {
  await purgeTenant(ws.tenantId);
});

const call = async (m: Member, path: string, input?: unknown) =>
  (await app.as(m.session, ws.host).call(path, input)) as { status: number; data: unknown };
const draft = async () => ((await call(admin(), 'builder.draftGet')).data as { draft: View }).draft;
const apply = async (m: Member, ops: unknown[]) =>
  call(m, 'builder.draftApply', { expectedRev: (await draft()).rev, ops });
const publishAs = async (m: Member) => {
  const d = await draft();
  return call(m, 'builder.publish', { baseVersion: d.baseVersion, expectedRev: d.rev });
};
const pairs = (res: { data: unknown }) =>
  ((res.data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues ?? []).map(
    (i) => [i.path, i.code],
  );
const applied = async (m: Member, ops: unknown[]) => {
  const res = await apply(m, ops);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
};
async function refused(ops: unknown[], issues: [string, string][], label: string) {
  const before = await draft();
  const res = await apply(admin(), ops);
  expect([res.status, pairs(res)], `${label} ${JSON.stringify(res.data)}`).toEqual([422, issues]);
  const after = await draft();
  expect([after.rev, after.open], `${label}: nothing applied`).toEqual([before.rev, before.open]);
}
const at = (id: string, code: string): [string, string] => [`objects.${id}`, code];

describe('builder.draftApply', () => {
  it('refuses a portal role with a grant, added or updated, and applies nothing', async () => {
    const id = newId();
    const grants = { customize: true };
    await refused([add(id, portal({ grants }))], [at(id, 'portal_role_grant')], 'add');
    await refused(
      [update(CUSTOMER, portal({ grants }))],
      [at(CUSTOMER, 'portal_role_grant')],
      'update',
    );
    await refused(
      [add(newId(), bodyOf()), add(id, portal()), update(id, portal({ grants }))],
      [at(id, 'portal_role_grant')],
      'added, then granted',
    );
    // `false` says nothing.
    await applied(admin(), [add(id, portal({ grants: { customize: false } }))]);
  });

  it('refuses another audience than the published one, and applies nothing', async () => {
    const changed = (id: string) => [at(id, 'audience_changed')];
    await refused([update(CLERK, portal())], changed(CLERK), 'member to portal');
    await refused(
      [update(CUSTOMER, bodyOf({ audience: 'members' }))],
      changed(CUSTOMER),
      'portal to member',
    );
    await refused([update(CUSTOMER, bodyOf())], changed(CUSTOMER), 'an old client');
    await refused(
      [update(VIEWER, { ...viewerBody, grants: {}, audience: 'portal' })],
      changed(VIEWER),
      'an override of a template role',
    );
    // Removed from the draft and added again under its id: still the published role's audience.
    await refused(
      [{ op: 'remove', id: CUSTOMER }, add(CUSTOMER, bodyOf(), 'x_customer')],
      changed(CUSTOMER),
      'removed and added',
    );
    // The first refusal is the answer.
    await refused(
      [update(CLERK, portal()), update(CUSTOMER, portal({ grants: { customize: true } }))],
      changed(CLERK),
      'two',
    );
    // Absent and `members` are one audience, and the rest of a role may change.
    await applied(admin(), [
      update(CLERK, bodyOf({ audience: 'members', name: { en: 'Clerks' } })),
      update(CUSTOMER, portal({ name: { en: 'Customers' } })),
    ]);
  });

  it('a role that only the draft has changes its audience freely', async () => {
    const id = newId();
    await applied(admin(), [add(id, bodyOf())]);
    await applied(admin(), [update(id, portal())]);
    await applied(admin(), [update(id, bodyOf()), update(id, portal())]);
    const res = await publishAs(admin());
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    // From here on it is published.
    await refused([update(id, bodyOf())], [at(id, 'audience_changed')], 'published');
  });

  it('publishing refuses the same in a draft written around the check', async () => {
    const id = newId();
    const ops = [
      add(id, portal({ grants: { customize: true } })),
      update(CLERK, portal()),
      update(CUSTOMER, bodyOf()),
    ];
    await applyDraftOps(ws.db, seedActor, {
      expectedRev: (await draft()).rev,
      ops: ops as unknown as DraftOp[],
    });
    const res = await publishAs(admin());
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(pairs(res).sort()).toEqual(
      [
        at(id, 'portal_role_grant'),
        at(CLERK, 'audience_changed'),
        at(CUSTOMER, 'audience_changed'),
      ].sort(),
    );
  });
});

describe('builder.publish', () => {
  it('a publisher must cover a new portal role', async () => {
    const [narrow, wide] = [newId(), newId()];
    await applied(ws.mover, [add(wide, portal({ rules: { [COMPANY]: read } }))]);
    const res = await publishAs(ws.mover);
    expect([res.status, pairs(res)]).toEqual([422, [at(wide, 'exceeds_own_rights')]]);
    await applied(ws.mover, [{ op: 'remove', id: wide }, add(narrow, portal())]);
    const ok = await publishAs(ws.mover);
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
  });

  it('last_admin ignores portal roles, whatever grant their stored body has', async () => {
    const [manager, twin] = [newId(), newId()];
    const grants = { manageMembers: true };
    const stack = (...objects: ConfigObject[]): ConfigStack => ({
      layers: [],
      doc: { schemaVersion: 2, objects },
    });
    const userId = admin().userId;
    const holder = ws.members.viewer.userId;
    const lost = role(manager, 'x_manager', bodyOf({ grants }));
    const kept = role(manager, 'x_manager', bodyOf());
    const check = async (other: ConfigObject) => {
      await setUserRoles(ws.db, seedActor, userId, [manager]);
      await setUserRoles(ws.db, seedActor, holder, [twin]);
      const run = publishCheck({ userId, staffId: null }, {}, ws.db, async () => [userId, holder]);
      // In the transaction of a real publish, which then stops: nothing is published.
      const input = { baseVersion: d.baseVersion, expectedRev: d.rev };
      const passed = new Error('passed');
      await publish(ws.db, seedActor, input, async (given) => {
        await run({ ...given, before: stack(lost, other), after: stack(kept, other) });
        throw passed;
      }).catch((error: unknown) => {
        if (error !== passed) throw error;
      });
    };
    await applied(admin(), [add(newId(), bodyOf())]);
    const d = await draft();
    try {
      await expect(
        check(role(twin, 'x_twin', portal({ grants, rules: {} }))),
      ).rejects.toMatchObject({ issues: [{ path: `objects.${manager}`, code: 'last_admin' }] });
      // The control: a member role with that grant is a holder.
      await check(role(twin, 'x_twin', bodyOf({ grants, rules: {} })));
    } finally {
      await setUserRoles(ws.db, seedActor, userId, [ROLE_IDS.admin]);
      await setUserRoles(ws.db, seedActor, holder, [VIEWER]);
    }
  });
});

describe('role variables and links of a portal role without access.rules', () => {
  /** An app reads the tenant's features once: a new one after an override. */
  const withPortal = async (on: boolean) => {
    await overrideFeatures(ws.tenantId, { portal: on, 'access.rules': false });
    app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  };
  const off = (index: number): [string, string][] => [[`ops.${index}`, 'feature_off']];

  it('with the feature portal: a portal role may, a member role may not', async () => {
    await withPortal(true);
    const id = newId();
    await applied(admin(), [add(id, portal({ rules: governed }))]);
    await refused([add(newId(), bodyOf({ rules: governed }))], off(0), 'a member role');
    // In two calls and in two operations of one call, the way through a portal role is closed.
    await refused([update(id, bodyOf({ rules: governed }))], off(0), 'two calls');
    const other = newId();
    await refused(
      [add(other, portal({ rules: governed })), update(other, bodyOf({ rules: governed }))],
      off(1),
      'two operations',
    );
    await refused(
      [update(id, portal({ rules: governed })), update(id, bodyOf({ rules: governed }))],
      off(1),
      'an update before',
    );
    // Without the rules the same change passes.
    await applied(admin(), [update(id, bodyOf())]);
  });

  it('without the feature portal: a portal role needs access.rules like any role', async () => {
    await withPortal(false);
    await refused([add(newId(), portal({ rules: governed }))], off(0), 'a new portal role');
  });

  // One case per setting, each with a role and versions of its own.
  it.each([
    { on: true, label: 'with portal' },
    { on: false, label: 'without portal' },
  ])(
    'TUI02-F1: the role variables and links of a member role stay with its id, whatever audience is written under it, $label',
    async ({ on, label }) => {
      // A member role that has them, published while the workspace had `access.rules`.
      const id = newId();
      const member = bodyOf({ rules: { [DEAL]: { read: linked } } });
      await overrideFeatures(ws.tenantId, { 'access.rules': true });
      app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      await applied(admin(), [add(id, member)]);
      expect((await publishAs(admin())).status).toBe(200);
      const gone = { op: 'remove', id };
      await withPortal(on);
      await refused([gone, add(id, portal())], off(1), `${label}: a portal role`);
      await refused([gone, add(id, bodyOf())], off(1), `${label}: a member role without them`);
      await applied(admin(), [gone, add(id, { ...member, name: { en: 'Renamed' } })]);
      const d = await draft();
      await call(admin(), 'builder.draftDiscard', { expectedRev: d.rev });
      // The same where only the versions of the workspace know the id.
      await applied(admin(), [gone]);
      expect((await publishAs(admin())).status).toBe(200);
      await refused(
        [add(id, portal())],
        off(0),
        `${label}: a portal role, known from the versions`,
      );
      await refused(
        [add(id, portal({ rules: member.rules }))],
        off(0),
        `${label}: a portal role with them, known from the versions`,
      );
      await refused(
        [add(id, bodyOf())],
        off(0),
        `${label}: a member role without them, known from the versions`,
      );
      await applied(admin(), [add(id, member)]);
    },
  );

  it('TUI02-F1: without the feature portal, the role variables and links of a portal role stay with its id too, in the draft', async () => {
    // A portal role that has them, published while the workspace had `portal`.
    const id = newId();
    const customer = portal({ rules: governed });
    await withPortal(true);
    await applied(admin(), [add(id, customer)]);
    expect((await publishAs(admin())).status).toBe(200);
    await withPortal(false);
    await refused([update(id, portal())], off(0), 'a portal role without them');
    await applied(admin(), [update(id, { ...customer, name: { en: 'Renamed' } })]);
  });

  it('TUI02-F1: without the feature portal, the role variables and links of a portal role stay with its id too, known from the versions', async () => {
    const id = newId();
    const customer = portal({ rules: governed });
    await withPortal(true);
    await applied(admin(), [add(id, customer)]);
    expect((await publishAs(admin())).status).toBe(200);
    await withPortal(false);
    // Where only the versions of the workspace know the id.
    const gone = { op: 'remove', id };
    await applied(admin(), [gone]);
    expect((await publishAs(admin())).status).toBe(200);
    await refused([add(id, bodyOf())], off(0), 'a member role, known from the versions');
    await refused([add(id, portal())], off(0), 'a portal role without them, from the versions');
    // With `portal` a portal role is free, as before, and to a member role nothing carries over.
    await withPortal(true);
    await refused([add(id, bodyOf({ rules: governed }))], off(0), 'a member role with them');
    await applied(admin(), [add(id, bodyOf())]);
    const open = await draft();
    await call(admin(), 'builder.draftDiscard', { expectedRev: open.rev });
    await withPortal(false);
    await applied(admin(), [add(id, customer)]);
  });
});

// The rules themselves, without a database.
describe('the two rules on a target', () => {
  const [TEMPLATE, BELOW, DRAFTED, FIELD] = [newId(), newId(), newId(), newId()];
  const entry = (id: string, body: Body, more: Body = {}) => ({
    ...role(id, `k${id.slice(-8)}`, body),
    ...more,
  });
  const layer = (...objects: unknown[]) => ({
    templateId: TEMPLATE,
    version: 1,
    doc: { schemaVersion: 2, objects },
  });
  const target = (layers: unknown[], ...objects: unknown[]) =>
    ({ layers, doc: { schemaVersion: 2, objects } }) as never;
  const ops = (...list: unknown[]) => list as never[];
  const published = (...objects: unknown[]) =>
    effectiveConfig({ layers: [], doc: { schemaVersion: 2, objects } } as ConfigStack);

  it('a role that is not published keeps the audience of the layer below', () => {
    const t = target([layer(entry(BELOW, portal()))]);
    const changed = { path: `objects.${BELOW}`, code: 'audience_changed' };
    expect(portalRoleIssue(t, null, ops(update(BELOW, bodyOf())))).toEqual(changed);
    expect(portalRoleIssue(t, published(), ops(update(BELOW, bodyOf())))).toEqual(changed);
    expect(portalRoleIssue(t, null, ops(update(BELOW, portal())))).toBeNull();
    // The published role comes first.
    expect(
      portalRoleIssue(t, published(entry(BELOW, bodyOf())), ops(update(BELOW, bodyOf()))),
    ).toBe(null);
    // Removed by a later layer: nothing below.
    const gone = { id: BELOW, kind: 'role', key: 'k', rev: 2, removed: true };
    const removed = target([layer(entry(BELOW, portal())), layer(gone)]);
    expect(portalRoleIssue(removed, null, ops(add(BELOW, bodyOf())))).toBeNull();
  });

  it('reads the published body, not the draft, and judges roles only', () => {
    // The draft says portal, the published role is a member role.
    const t = target([], entry(DRAFTED, portal()));
    const live = published(entry(DRAFTED, bodyOf()));
    expect(portalRoleIssue(t, live, ops(update(DRAFTED, portal())))?.code).toBe('audience_changed');
    expect(portalRoleIssue(t, live, ops(update(DRAFTED, bodyOf())))).toBeNull();
    expect(portalRoleIssue(t, live, ops({ op: 'remove', id: DRAFTED }))).toBeNull();
    // An object of another kind, and an id nobody knows (the store refuses it).
    const field = { id: FIELD, kind: 'field', key: 'f', rev: 1, body: {} };
    const grants = { customize: true };
    const other = target([], field);
    expect(portalRoleIssue(other, null, ops(update(FIELD, portal({ grants }))))).toBeNull();
    expect(portalRoleIssue(other, null, ops(update(newId(), portal({ grants }))))).toBeNull();
  });

  it('featureIssue: from a portal role to a member role is compared with nothing', () => {
    const rules = governed;
    const t = target([], entry(DRAFTED, portal({ rules })));
    const toMember = ops(update(DRAFTED, bodyOf({ rules })));
    const renamed = ops(update(DRAFTED, portal({ rules, name: { en: 'New' } })));
    for (const features of [[], ['portal']]) {
      expect(featureIssue(t, toMember, features), features.join()).toBe(0);
      // A portal role that keeps its rules passes with the feature off too.
      expect(featureIssue(t, renamed, features), features.join()).toBeNull();
      expect(featureIssue(t, toMember, [...features, ACCESS_RULES_FEATURE])).toBeNull();
    }
    // A member role that had them keeps them, as before.
    const m = target([], entry(DRAFTED, bodyOf({ rules })));
    expect(
      featureIssue(m, ops(update(DRAFTED, bodyOf({ rules, order: undefined }))), []),
    ).toBeNull();
    const other = { [DEAL]: { read: linked } };
    expect(featureIssue(m, ops(update(DRAFTED, bodyOf({ rules: other }))), ['portal'])).toBe(0);
    // Through a portal role and back in one call: compared with the state before the call.
    const plain = target([], entry(DRAFTED, bodyOf()));
    const roundTrip = ops(update(DRAFTED, portal({ rules })), update(DRAFTED, bodyOf({ rules })));
    expect(featureIssue(plain, roundTrip, ['portal'])).toBe(1);
  });
});
