// K2 cases 6 and 7 for blocks per role (design part 4, 2.7, 4.2, 4.5 and section 5; T04S10).
// Case 6: a block limited to a role, at the root of a page, in `children` and in a slot, is not in
// `config.resolved` for a member without that role, is there for one with it, and no node of the
// answer carries `roles`. Case 7: without the feature `builder.role_apps`, `builder.draftApply`
// refuses an operation that changes the roles of a block node, or the home page or order of a role,
// compared with the draft before the call, with VALIDATION `feature_off`, and applies nothing; an
// update that leaves them as they were passes, and so do `remove` and `restore`. With the feature
// every one of those changes is accepted.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { featureIssue, ROLE_APPS_FEATURE } from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { lastKnownBodyCases } from '../procedures/builder-last-known.cases.ts';
import { type Member, objectOf, ROLE_IDS } from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace } from './support.ts';

type Caller = (
  m: Member,
  procedure: string,
  input?: unknown,
) => Promise<{ status: number; data: unknown }>;
interface Node {
  id: string;
  type: string;
  v: number;
  settings: Record<string, unknown>;
  roles?: string[];
  children?: Node[];
  slots?: Record<string, Node[]>;
}
interface Resolved {
  pages: { id: string; root: Node }[];
  homePageId?: string;
}

const X = ROLE_IDS.sales;
const OTHER = ROLE_IDS.admin;
const VIEWER_ROLE = objectOf('role', 'viewer') as { id: string; body: Record<string, unknown> };
const ADMIN_ROLE = objectOf('role', 'admin') as { id: string; body: Record<string, unknown> };

/** The ids of the nodes of the page examined. */
const N = {
  root: newId(),
  inChildren: newId(),
  plain: newId(),
  slotBox: newId(),
  nestedBox: newId(),
  inSlot: newId(),
  nested: newId(),
  slotPlain: newId(),
  deskRoot: newId(),
  deskText: newId(),
};
/** A page whose root is limited to X, and a page with blocks of X in children and a slot. */
const DESK = newId();
const BOARD = newId();

const text = (id: string, roles?: string[]): Node => ({
  id,
  type: 'text',
  v: 1,
  settings: { text: { en: 'Block' } },
  ...(roles === undefined ? {} : { roles }),
});
const boardRoot = (roles: string[] = [X]): Node => ({
  id: N.root,
  type: 'container',
  v: 1,
  settings: { layout: 'stack' },
  children: [
    text(N.inChildren, roles),
    text(N.plain),
    {
      id: N.slotBox,
      type: 'container',
      v: 1,
      settings: { layout: 'stack' },
      slots: {
        main: [
          text(N.inSlot, roles),
          {
            id: N.nestedBox,
            type: 'container',
            v: 1,
            settings: { layout: 'stack' },
            children: [text(N.nested, roles)],
          },
        ],
        side: [text(N.slotPlain)],
      },
    },
  ],
});
const pageBody = (title: string, root: Node) => ({
  title: { en: title },
  params: [],
  vars: [],
  root,
});
const boardBody = (title = 'Board', roles?: string[]) => pageBody(title, boardRoot(roles));
const deskBody = () =>
  pageBody('Desk', {
    id: N.deskRoot,
    type: 'container',
    v: 1,
    settings: { layout: 'stack' },
    roles: [X],
    children: [text(N.deskText)],
  });
/** The template's viewer role with a home page and an order of the tenant. */
const viewerBody = (more: Record<string, unknown>) => ({ ...VIEWER_ROLE.body, ...more });
/** The template's admin role with the desk as its home page: a page that role never keeps. */
const adminBody = () => ({ ...ADMIN_ROLE.body, homePageId: DESK, order: -1 });

let g: GrantWorkspace;
/** Calls through an app made after the features were last set (tenant state is cached per app). */
let call: Caller;
const admin = () => g.ws.members.admin;

function callerOf(app: ReturnType<typeof testApp>): Caller {
  return async (m, procedure, input) => {
    const res = await app.fetch(
      new Request(`https://${g.ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${g.ws.host}`,
          cookie: m.session.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
  };
}

/** Sets a feature of the workspace by override and makes a new app that reads it. */
async function setFeature(key: string, on: boolean): Promise<void> {
  const patch = JSON.stringify({ [key]: on });
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [key]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [g.ws.tenantId, patch],
    );
  });
  call = callerOf(testApp({ roles: createRoleCache({ ttlMs: 0 }) }));
}

/** `draftApply` as the admin (`customize`) on the current draft; the draft before the call. */
async function apply(ops: unknown[]) {
  const before = await g.draft();
  const res = await call(admin(), 'builder.draftApply', { expectedRev: before.rev, ops });
  return { ...res, before };
}
/** A call refused with `feature_off` at one operation, the draft left as it was. */
async function expectRefused(ops: unknown[], index: number, label: string) {
  const res = await apply(ops);
  expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
  expect(res.data, label).toMatchObject({
    data: { issues: [{ path: `ops.${index}`, code: 'feature_off' }] },
  });
  const after = await g.draft();
  expect(after.rev, `${label}: nothing applied`).toBe(res.before.rev);
  expect(after.doc, `${label}: nothing applied`).toEqual(res.before.doc);
}
async function expectApplied(ops: unknown[], label: string) {
  const res = await apply(ops);
  expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
}

async function resolvedFor(m: Member): Promise<Resolved> {
  const res = await call(m, 'config.resolved');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { config: Resolved }).config;
}
function idsOf(node: Node | undefined): string[] {
  if (node === undefined) return [];
  const below = [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
  return [node.id, ...below.flatMap(idsOf)];
}

beforeAll(async () => {
  g = await grantWorkspace();
  // With the feature, the admin publishes both pages and the viewer role with a home page and an
  // order: everything the checks below compare with.
  await setFeature(ROLE_APPS_FEATURE, true);
  const res = await apply([
    { op: 'add', object: { id: DESK, kind: 'page', key: 'x_desk', body: deskBody() } },
    { op: 'add', object: { id: BOARD, kind: 'page', key: 'x_board', body: boardBody() } },
    { op: 'update', id: VIEWER_ROLE.id, body: viewerBody({ homePageId: BOARD, order: 5 }) },
    { op: 'update', id: ADMIN_ROLE.id, body: adminBody() },
  ]);
  if (res.status !== 200) throw new Error(`the admin's draftApply answered ${res.status}`);
  const d = await g.draft();
  const published = await call(admin(), 'builder.publish', {
    baseVersion: d.baseVersion,
    expectedRev: d.rev,
  });
  if (published.status !== 200) throw new Error(`publish answered ${published.status}`);
}, 120_000);
afterAll(async () => {
  await g.discard();
});

describe('config.resolved: blocks per role (K2 case 6)', () => {
  it('leaves out a block of X at the root, in children and in a slot for a member without X', async () => {
    for (const m of [g.ws.members.viewer, g.ws.members.limited]) {
      const config = await resolvedFor(m);
      expect(
        config.pages.some((p) => p.id === DESK),
        m.role,
      ).toBe(false);
      const board = config.pages.find((p) => p.id === BOARD);
      expect(idsOf(board?.root).sort(), m.role).toEqual(
        [N.root, N.plain, N.slotBox, N.nestedBox, N.slotPlain].sort(),
      );
      expect(JSON.stringify(config.pages), m.role).not.toContain('"roles"');
      for (const hidden of [N.inChildren, N.inSlot, N.nested, N.deskRoot, N.deskText]) {
        expect(JSON.stringify(config), `${m.role}: ${hidden}`).not.toContain(hidden);
      }
    }
  });

  it('gives a member with X every block, without the member roles', async () => {
    const config = await resolvedFor(g.ws.members.sales);
    const board = config.pages.find((p) => p.id === BOARD);
    const desk = config.pages.find((p) => p.id === DESK);
    expect(board?.root).toEqual(stripRoles(boardRoot()));
    expect(desk?.root).toEqual(stripRoles(deskBody().root));
    expect(JSON.stringify(config.pages)).not.toContain('"roles"');
  });

  it('gives the admin, who does not hold X, no block of X whatever the grants', async () => {
    const config = await resolvedFor(g.ws.members.admin);
    expect(config.pages.some((p) => p.id === DESK)).toBe(false);
    expect(JSON.stringify(config)).not.toContain(N.inSlot);
  });
});

describe('config.resolved: homePageId (K2 case 6)', () => {
  it('names the home page of the role the member holds, a page the member keeps', async () => {
    for (const m of [g.ws.members.viewer, g.ws.members.limited]) {
      const config = await resolvedFor(m);
      if (m.role === 'viewer') expect(config.homePageId, m.role).toBe(BOARD);
      else expect(config.homePageId, m.role).toBeUndefined();
    }
    const viewer = await resolvedFor(g.ws.members.viewer);
    expect(viewer.pages.map((p) => p.id)).toContain(BOARD);
  });

  it('leaves the member out when the role names none, or names a page the member does not keep', async () => {
    // The sales role names no home page; the admin role names the desk, whose root is limited to
    // sales, so the admin keeps no desk and has no home page although its order comes first.
    for (const m of [g.ws.members.sales, g.ws.members.admin]) {
      const res = await call(m, 'config.resolved');
      expect(res.status).toBe(200);
      const { config } = res.data as { config: Resolved };
      expect('homePageId' in config, m.role).toBe(false);
    }
  });

  it('never names a page that is not in the pages of the member', async () => {
    for (const m of Object.values(g.ws.members)) {
      const config = await resolvedFor(m);
      if (config.homePageId !== undefined) {
        expect(
          config.pages.map((p) => p.id),
          m.role,
        ).toContain(config.homePageId);
      }
    }
  });
});

function stripRoles(node: Node): Node {
  const { roles: _roles, children, slots, ...rest } = node;
  return {
    ...rest,
    ...(children === undefined ? {} : { children: children.map(stripRoles) }),
    ...(slots === undefined
      ? {}
      : {
          slots: Object.fromEntries(
            Object.entries(slots).map(([name, list]) => [name, list.map(stripRoles)]),
          ),
        }),
  };
}

describe('builder.draftApply without builder.role_apps (K2 case 7)', () => {
  beforeAll(async () => {
    await setFeature(ROLE_APPS_FEATURE, false);
    await g.discard();
  });

  it('refuses a changed node roles, homePageId and order and applies nothing', async () => {
    await expectRefused(
      [{ op: 'update', id: BOARD, body: boardBody('Board', [OTHER]) }],
      0,
      'node roles changed',
    );
    await expectRefused(
      [{ op: 'update', id: BOARD, body: boardBody('Board', [X, OTHER]) }],
      0,
      'a role added to a node',
    );
    await expectRefused(
      [{ op: 'update', id: BOARD, body: pageBody('Board', stripRoles(boardRoot())) }],
      0,
      'node roles removed',
    );
    await expectRefused(
      [{ op: 'update', id: VIEWER_ROLE.id, body: viewerBody({ homePageId: DESK, order: 5 }) }],
      0,
      'homePageId changed',
    );
    await expectRefused(
      [{ op: 'update', id: VIEWER_ROLE.id, body: viewerBody({ order: 5 }) }],
      0,
      'homePageId removed',
    );
    await expectRefused(
      [{ op: 'update', id: VIEWER_ROLE.id, body: viewerBody({ homePageId: BOARD, order: 6 }) }],
      0,
      'order changed',
    );
    await expectRefused(
      [{ op: 'update', id: ROLE_IDS.sales, body: { ...objectOf('role', 'sales').body, order: 1 } }],
      0,
      'order set on a template role',
    );
    const newRole = { name: { en: 'Fresh' }, grants: {}, rules: {}, homePageId: BOARD };
    await expectRefused(
      [{ op: 'add', object: { id: newId(), kind: 'role', key: 'x_fresh', body: newRole } }],
      0,
      'a role added with a home page',
    );
    await expectRefused(
      [
        {
          op: 'add',
          object: {
            id: newId(),
            kind: 'page',
            key: 'x_more',
            body: { ...boardBody(), root: text(newId(), [X]) },
          },
        },
      ],
      0,
      'a page added with block roles',
    );
  }, 60_000);

  it('cannot be passed by splitting a change over two operations or by remove and add', async () => {
    const title = { op: 'update', id: BOARD, body: boardBody('Renamed') };
    await expectRefused(
      [
        title,
        { op: 'update', id: BOARD, body: boardBody('Board', [OTHER]) },
        { op: 'update', id: BOARD, body: boardBody() },
      ],
      1,
      'changed and changed back in one call',
    );
    // Removed and added again under its id, a page keeps the block roles it had (TUI02-F1).
    for (const [label, body] of [
      ['with other block roles', boardBody('Board', [OTHER])],
      ['without its block roles', pageBody('Board', stripRoles(boardRoot()))],
    ] as const) {
      await expectRefused(
        [
          { op: 'remove', id: BOARD },
          { op: 'add', object: { id: BOARD, kind: 'page', key: 'x_board', body } },
        ],
        1,
        `removed and added again ${label}`,
      );
    }
    const fresh = newId();
    await expectRefused(
      [
        {
          op: 'add',
          object: { id: fresh, kind: 'page', key: 'x_fresh', body: pageBody('F', text(newId())) },
        },
        { op: 'update', id: fresh, body: pageBody('F', text(newId(), [X])) },
      ],
      1,
      'added plain, then given block roles',
    );
  }, 60_000);

  it('accepts an update that leaves block roles, home page and order as they were', async () => {
    await expectApplied([{ op: 'update', id: BOARD, body: boardBody('Renamed') }], 'title');
    // A plain block added beside the limited ones leaves their roles as they were.
    const moved = boardBody('Renamed again');
    (moved.root.children as Node[]).push(text(newId()));
    await expectApplied([{ op: 'update', id: BOARD, body: moved }], 'a plain block added');
    await expectApplied(
      [
        {
          op: 'update',
          id: VIEWER_ROLE.id,
          body: viewerBody({ name: { en: 'Readers' }, homePageId: BOARD, order: 5 }),
        },
      ],
      'role renamed',
    );
    await g.discard();
  }, 60_000);

  it('lets remove and restore through', async () => {
    await expectApplied([{ op: 'remove', id: DESK }], 'remove a page with block roles');
    await g.discard();
    // The viewer role goes back to the template's body: no home page, no order.
    await expectApplied([{ op: 'restore', id: VIEWER_ROLE.id }], 'restore a role');
    const restored = (await g.draft()).doc.objects.find((o) => o.id === VIEWER_ROLE.id);
    expect(restored).toBeUndefined();
    await g.discard();
  }, 60_000);
});

describe('builder.draftApply with builder.role_apps', () => {
  beforeAll(async () => {
    await setFeature(ROLE_APPS_FEATURE, true);
    await g.discard();
  });

  it('accepts changed node roles, homePageId and order', async () => {
    await expectApplied(
      [{ op: 'update', id: BOARD, body: boardBody('Board', [OTHER]) }],
      'node roles changed',
    );
    await expectApplied(
      [{ op: 'update', id: VIEWER_ROLE.id, body: viewerBody({ homePageId: DESK, order: 7 }) }],
      'homePageId and order changed',
    );
    await expectApplied(
      [
        {
          op: 'add',
          object: {
            id: newId(),
            kind: 'role',
            key: 'x_fresh',
            body: { name: { en: 'Fresh' }, grants: {}, rules: {}, homePageId: BOARD, order: 2 },
          },
        },
      ],
      'a role added with a home page and an order',
    );
    await g.discard();
  }, 60_000);
});

describe('featureIssue', () => {
  const P = newId();
  const target = {
    layers: [
      {
        templateId: newId(),
        version: 1,
        doc: {
          objects: [
            { id: P, kind: 'page', body: boardBody() },
            { id: VIEWER_ROLE.id, kind: 'role', body: viewerBody({ order: 1 }) },
          ],
        },
      },
    ],
    doc: { schemaVersion: 2, objects: [] },
  } as never;

  it('compares with the draft entry, else the object below, and passes every op with the feature', () => {
    const same = { op: 'update', id: P, body: boardBody('Other title') } as never;
    const changed = { op: 'update', id: P, body: boardBody('Board', [OTHER]) } as never;
    expect(featureIssue(target, [same], [])).toBeNull();
    expect(featureIssue(target, [same, changed], [])).toBe(1);
    expect(featureIssue(target, [changed], [ROLE_APPS_FEATURE])).toBeNull();
    expect(
      featureIssue(
        target,
        [
          { op: 'remove', id: P },
          { op: 'restore', id: P },
        ],
        [],
      ),
    ).toBeNull();
    // An unknown id is left to the store.
    expect(
      featureIssue(target, [{ op: 'update', id: newId(), body: boardBody() } as never], []),
    ).toBeNull();
    // A draft entry over the object below is what the call is compared with; a tombstone has no
    // body, so the body below it is the last one known under the id (TUI02-F1).
    const covered = {
      layers: (target as { layers: unknown }).layers,
      doc: {
        schemaVersion: 2,
        objects: [
          { id: P, kind: 'page', key: 'x', rev: 2, base: {}, body: boardBody('B', [OTHER]) },
          { id: VIEWER_ROLE.id, kind: 'role', key: 'viewer', rev: 2, base: {}, removed: true },
        ],
      },
    } as never;
    expect(featureIssue(covered, [changed], [])).toBeNull();
    expect(featureIssue(covered, [same], [])).toBe(0);
    const role = (order?: number) =>
      ({ op: 'update', id: VIEWER_ROLE.id, body: viewerBody({ order }) }) as never;
    expect(featureIssue(target, [role(1)], [])).toBeNull();
    expect(featureIssue(target, [role(2)], [])).toBe(0);
    expect(featureIssue(covered, [role(1)], [])).toBeNull();
    expect(featureIssue(covered, [role(2)], [])).toBe(0);
    expect(featureIssue(covered, [role(undefined)], [])).toBe(0);
  });

  it('compares an update after a restore or a remove of the same call with the draft before the call', () => {
    // The draft holds the tenant's page with blocks of OTHER over the template's blocks of X, and
    // a tombstone over the template's viewer role (order 1).
    const covered = {
      layers: (target as { layers: unknown }).layers,
      doc: {
        schemaVersion: 2,
        objects: [
          { id: P, kind: 'page', key: 'x', rev: 2, base: {}, body: boardBody('B', [OTHER]) },
          { id: VIEWER_ROLE.id, kind: 'role', key: 'viewer', rev: 2, base: {}, removed: true },
        ],
      },
    } as never;
    const restore = (id: string) => ({ op: 'restore', id }) as never;
    const page = (roles?: string[]) =>
      ({
        op: 'update',
        id: P,
        body: roles ? boardBody('B', roles) : pageBody('B', stripRoles(boardRoot())),
      }) as never;
    const role = (more: Record<string, unknown>) =>
      ({ op: 'update', id: VIEWER_ROLE.id, body: viewerBody(more) }) as never;
    // A restore alone brings back the template's body and passes.
    expect(featureIssue(covered, [restore(P), restore(VIEWER_ROLE.id)], [])).toBeNull();
    // After it, an update may only write what the draft had before the call: no third set of
    // roles; on an object the draft had removed, what the body below it has (TUI02-F1).
    expect(featureIssue(covered, [restore(P), page([OTHER])], [])).toBeNull();
    expect(featureIssue(covered, [restore(P), page([X, OTHER])], [])).toBe(1);
    expect(featureIssue(covered, [restore(P), page()], [])).toBe(1);
    expect(featureIssue(covered, [restore(VIEWER_ROLE.id), role({ order: 1 })], [])).toBeNull();
    expect(featureIssue(covered, [restore(VIEWER_ROLE.id), role({})], [])).toBe(1);
    expect(featureIssue(covered, [restore(VIEWER_ROLE.id), role({ order: 2 })], [])).toBe(1);
    expect(featureIssue(covered, [restore(VIEWER_ROLE.id), role({ homePageId: P })], [])).toBe(1);
    // An object of the tenant removed and added again in one call keeps the units it had before
    // the call, no more and no fewer, and so does a later update of it (TUI02-F1).
    const own = newId();
    const mine = {
      layers: [],
      doc: {
        schemaVersion: 2,
        objects: [{ id: own, kind: 'page', key: 'x_own', rev: 1, body: boardBody() }],
      },
    } as never;
    const add = (body: unknown) =>
      ({ op: 'add', object: { id: own, kind: 'page', key: 'x_own', body } }) as never;
    const remove = { op: 'remove', id: own } as never;
    expect(featureIssue(mine, [remove, add(boardBody('B', [OTHER]))], [])).toBe(1);
    expect(featureIssue(mine, [remove, add(boardBody())], [])).toBeNull();
    const plain = pageBody('B', stripRoles(boardRoot()));
    expect(featureIssue(mine, [remove, add(plain)], [])).toBe(1);
    expect(
      featureIssue(
        mine,
        [remove, add(boardBody()), { op: 'update', id: own, body: plain } as never],
        [],
      ),
    ).toBe(2);
  });
});

lastKnownBodyCases(ROLE_APPS_FEATURE);
