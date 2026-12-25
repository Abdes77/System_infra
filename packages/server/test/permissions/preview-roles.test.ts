// K2 case 5 (design part 4, 2.10 and section 5; configuration.md §8.3): a preview as roles, the
// header `x-config-preview-roles`. The configuration is resolved as the named roles; record access
// is the intersection of the previewer's own policy and theirs, always read-only. Naming a role
// with wider access than the previewer gives no record, field or action beyond the previewer's
// own, whatever the draft says about that role (a role only the draft has gives nothing), and tells nothing about a field hidden from the
// previewer through that role's condition; naming a narrower role gives what that role sees;
// every write is refused, also with `live`. Without the feature `builder.role_preview`, without a
// builder grant or without the preview header the roles header is ignored, and so is an id that
// names no live role of the preview stack, a malformed value and more than 50 ids.
import type { DraftOp } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Grants } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PREVIEW_HEADER,
  PREVIEW_ROLES_HEADER,
  PREVIEW_ROLES_MAX,
  previewRoles,
  ROLE_PREVIEW_FEATURE,
} from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  COMPANY,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace, pageOp, type View } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'preview-roles-test' };
const READ_ONLY = { [PREVIEW_HEADER]: '1' };
const LIVE = { [PREVIEW_HEADER]: 'live' };
const as = (...ids: string[]) => ({ [PREVIEW_ROLES_HEADER]: ids.join(',') });
const money = (amount: number) => ({ amount, currency: 'EUR' });
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

type Headers = Record<string, string>;
interface Row {
  id: string;
  version: number;
  ownerId: string | null;
  values: Record<string, unknown>;
}
interface Resolved {
  heldRoleIds: string[];
  grants: Grants;
  pages: { id: string }[];
  recordTypes: { id: string; fields: { id: string }[] }[];
}
type Caller = (
  m: Member,
  procedure: string,
  input?: unknown,
  headers?: Headers,
) => Promise<{ status: number; data: unknown }>;

let g: GrantWorkspace;
/** Calls through an app made after the features were last set (tenant state is cached per app). */
let call: Caller;
const admin = () => g.ws.members.admin;
const viewer = () => g.ws.members.viewer;
const mover = () => g.ws.mover;
/** A deal of the admin and one of the mover, both with an amount. */
let adminDeal: Row;
let moverDeal: Row;
let company: Row;
const WIDE_ROLE = newId();
const PROBE_ROLE = newId();

function callerOf(app: ReturnType<typeof testApp>): Caller {
  return async (m, procedure, input, headers = {}) => {
    const res = await app.fetch(
      new Request(`https://${g.ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${g.ws.host}`,
          cookie: m.session.cookie,
          'content-type': 'application/json',
          ...headers,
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

async function ok<T>(res: Promise<{ status: number; data: unknown }>, label = ''): Promise<T> {
  const r = await res;
  expect(r.status, `${label} ${JSON.stringify(r.data)}`).toBe(200);
  return r.data as T;
}

async function resolvedAs(m: Member, headers: Headers): Promise<Resolved> {
  return (await ok<{ config: Resolved }>(call(m, 'config.resolved', undefined, headers))).config;
}

/** What a member reads of deals and companies with these headers: ids and value keys per row. */
async function reads(m: Member, headers: Headers) {
  const seen: Record<string, unknown> = {};
  for (const typeId of [DEAL, COMPANY]) {
    const res = await call(m, 'records.list', { typeId }, headers);
    seen[typeId] =
      res.status === 200
        ? (res.data as { rows: Row[] }).rows
            .map((r) => `${r.id}: ${Object.keys(r.values).sort().join(' ')}`)
            .sort()
        : res.status;
  }
  const one = await call(m, 'records.get', { typeId: DEAL, id: adminDeal.id }, headers);
  seen.get = one.status === 200 ? Object.keys((one.data as Row | null)?.values ?? {}).sort() : 0;
  return seen;
}

/** Every kind of record write with these headers: the statuses, and that nothing changed. */
async function writes(m: Member, headers: Headers, own: Row): Promise<number[]> {
  const name = `preview-roles-${newId()}`;
  const statuses = [
    (
      await call(
        m,
        'records.create',
        { typeId: DEAL, values: { [NAME]: name, [STAGE]: 'lead' } },
        headers,
      )
    ).status,
    (
      await call(
        m,
        'records.update',
        { typeId: DEAL, id: own.id, expectedVersion: own.version, values: { [NAME]: name } },
        headers,
      )
    ).status,
    (
      await call(
        m,
        'records.remove',
        { typeId: DEAL, id: own.id, expectedVersion: own.version },
        headers,
      )
    ).status,
  ];
  const after = await ok<Row | null>(call(admin(), 'records.get', { typeId: DEAL, id: own.id }));
  expect(after?.version, 'unchanged').toBe(own.version);
  const named = await ok<{ rows: Row[] }>(
    call(admin(), 'records.list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: name } } },
    }),
  );
  expect(named.rows, 'nothing created').toHaveLength(0);
  return statuses;
}

/** The mover holds exactly these roles. */
const hold = (...roleIds: string[]) => setUserRoles(g.ws.db, actor, mover().userId, roleIds);

beforeAll(async () => {
  g = await grantWorkspace();
  await g.discard();
  await setFeature(ROLE_PREVIEW_FEATURE, true);
  adminDeal = await ok<Row>(
    call(admin(), 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'admin deal', [STAGE]: 'lead', [AMOUNT]: money(500) },
    }),
  );
  company = await ok<Row>(
    call(admin(), 'records.create', { typeId: COMPANY, values: { [COMPANY_NAME]: 'Company' } }),
  );
  // The mover's own deal, for "own records" and for the writes.
  await hold(LIMITED_ROLE);
  moverDeal = await ok<Row>(
    call(mover(), 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'mover deal', [STAGE]: 'lead', [AMOUNT]: money(700) },
    }),
  );
}, 240_000);

afterAll(async () => {
  await g.discard();
});

describe('previewRoles', () => {
  const preview = { stack: 'full', readOnly: true } as const;
  const on = ['core', 'builder', ROLE_PREVIEW_FEATURE];
  const id = (n: number) => `0190f900-0000-7000-8000-${String(n).padStart(12, '0')}`;

  it('reads 1 to 50 role ids separated by commas, each once', () => {
    expect(previewRoles(id(1), preview, on)).toEqual([id(1)]);
    expect(previewRoles(`${id(2)},${id(1)}, ${id(2)}`, preview, on)).toEqual([id(2), id(1)]);
    const fifty = Array.from({ length: PREVIEW_ROLES_MAX }, (_, i) => id(i));
    expect(previewRoles(fifty.join(','), preview, on)).toEqual(fifty);
  });

  it('ignores the header outside a preview, without the feature, and when malformed', () => {
    expect(previewRoles(id(1), null, on)).toBeNull();
    expect(previewRoles(id(1), preview, ['core', 'builder'])).toBeNull();
    expect(previewRoles(null, preview, on)).toBeNull();
    const many = Array.from({ length: PREVIEW_ROLES_MAX + 1 }, (_, i) => id(i));
    for (const value of [
      '',
      ',',
      `${id(1)},`,
      `${id(1)},,${id(2)}`,
      'viewer',
      id(1).toUpperCase(),
      `${id(1)};${id(2)}`,
      `${id(1)},viewer`,
      many.join(','),
    ]) {
      expect(previewRoles(value, preview, on), value.slice(0, 60)).toBeNull();
    }
  });
});

describe('a preview as a narrower role', () => {
  it('gives what that role sees, read-only, also with `live`', async () => {
    // The admin (customize) views the app as the viewer: the viewer's reads exactly.
    const own = await reads(viewer(), {});
    expect((own[DEAL] as string[]).every((r) => !r.includes(AMOUNT))).toBe(true);
    for (const preview of [READ_ONLY, LIVE]) {
      const headers = { ...preview, ...as(ROLE_IDS.viewer) };
      expect(await reads(admin(), headers), JSON.stringify(preview)).toEqual(own);
      expect(await writes(admin(), headers, adminDeal)).toEqual([403, 403, 403]);
      const config = await resolvedAs(admin(), headers);
      expect(config.heldRoleIds).toEqual([ROLE_IDS.viewer]);
      expect(config.pages.map((p) => p.id)).toEqual(
        (await resolvedAs(viewer(), {})).pages.map((p) => p.id),
      );
      // The grants of the request stay the admin's published ones.
      const me = await ok<{ grants: Grants }>(call(admin(), 'me.get', undefined, headers));
      expect(me.grants.customize).toBe(true);
    }
    // Control: the admin's own read-only preview shows the amount; with `live` it writes.
    expect(((await reads(admin(), READ_ONLY)).get as string[]).includes(AMOUNT)).toBe(true);
    const created = await ok<Row>(
      call(
        admin(),
        'records.create',
        { typeId: DEAL, values: { [NAME]: 'live', [STAGE]: 'lead' } },
        LIVE,
      ),
    );
    await ok(
      call(admin(), 'records.remove', {
        typeId: DEAL,
        id: created.id,
        expectedVersion: created.version,
      }),
    );
  }, 120_000);

  it('keeps the previewer as the user: their own records are their own', async () => {
    // The mover publishes and holds the limited role; viewed as sales (update own only), their
    // own deal is theirs and the admin's is not, and still nothing is written.
    await hold(g.roleOf['config.publish'], LIMITED_ROLE);
    const headers = { ...READ_ONLY, ...as(ROLE_IDS.sales) };
    const rows = (
      await ok<{ rows: Row[] }>(call(mover(), 'records.list', { typeId: DEAL }, headers))
    ).rows;
    expect(rows.find((r) => r.id === moverDeal.id)?.ownerId).toBe(mover().userId);
    expect(await writes(mover(), headers, moverDeal)).toEqual([403, 403, 403]);
  }, 120_000);
});

describe('a preview as a wider role', () => {
  it('gives nothing beyond the previewer: no record, field or action', async () => {
    // The mover may edit pages and holds the limited role: deals without their amount, no
    // companies, no deleting.
    await hold(g.roleOf['config.edit.pages'], LIMITED_ROLE);
    const own = await reads(mover(), READ_ONLY);
    expect(own[COMPANY]).toBe(403);
    expect(own.get).not.toContain(AMOUNT);
    for (const preview of [READ_ONLY, LIVE]) {
      const headers = { ...preview, ...as(ROLE_IDS.admin) };
      expect(await reads(mover(), headers), JSON.stringify(preview)).toEqual(own);
      expect(await writes(mover(), headers, moverDeal)).toEqual([403, 403, 403]);
      expect(
        (await call(mover(), 'records.get', { typeId: COMPANY, id: company.id }, headers)).status,
      ).toBe(403);
      // The grants of the request stay the mover's published ones: no `customize`.
      const me = await ok<{ grants: Grants }>(call(mover(), 'me.get', undefined, headers));
      expect(me.grants.customize).toBe(false);
      expect(
        (await call(mover(), 'builder.publish', { baseVersion: 1, expectedRev: 1 }, headers))
          .status,
      ).toBe(403);
    }
  }, 120_000);

  it('stays within the previewer whatever the draft says about the role', async () => {
    // A publisher with the limited role widens, in the draft, a new role to everything and views
    // the app as it on the whole draft: the role is not published, so it reads no record at all.
    await hold(g.roleOf['config.publish'], LIMITED_ROLE);
    const everything = {
      read: { allow: true },
      create: { allow: true },
      update: { allow: true },
      delete: { allow: true },
    };
    const d = await g.draft();
    await ok<View>(
      call(admin(), 'builder.draftApply', {
        expectedRev: d.rev,
        ops: [
          {
            op: 'add',
            object: {
              id: WIDE_ROLE,
              kind: 'role',
              key: 'x_wide',
              body: {
                name: { en: 'Wide' },
                grants: { customize: true },
                rules: { [DEAL]: everything, [COMPANY]: everything },
              },
            },
          },
        ],
      }),
    );
    for (const preview of [READ_ONLY, LIVE]) {
      const headers = { ...preview, ...as(WIDE_ROLE) };
      expect(await reads(mover(), headers)).toEqual({ [DEAL]: 403, [COMPANY]: 403, get: 0 });
      // A record they do not read is not found.
      expect(await writes(mover(), headers, moverDeal)).toEqual([403, 404, 404]);
      expect((await resolvedAs(mover(), headers)).heldRoleIds).toEqual([WIDE_ROLE]);
    }
    // A non-publisher's preview has the published roles: the draft's role names no live role,
    // so the header is ignored and the preview is their own.
    await hold(g.roleOf['config.edit.pages'], LIMITED_ROLE);
    const config = await resolvedAs(mover(), { ...READ_ONLY, ...as(WIDE_ROLE) });
    expect(config.heldRoleIds.sort()).toEqual([g.roleOf['config.edit.pages'], LIMITED_ROLE].sort());
    await g.discard();
  }, 120_000);

  it('tells nothing about a field hidden from the previewer through a role condition', async () => {
    // R10: a publisher whose own role hides the amount views the app as a role that reads only
    // the deals with an amount. Which deals that role admits would tell them which deals have
    // one, so deals are not readable in that preview; without the header they read as before.
    await hold(g.roleOf['config.publish'], LIMITED_ROLE);
    const bare = await ok<Row>(
      call(admin(), 'records.create', {
        typeId: DEAL,
        values: { [NAME]: 'no amount', [STAGE]: 'lead' },
      }),
    );
    const d = await g.draft();
    const probe = await ok<View>(
      call(admin(), 'builder.draftApply', {
        expectedRev: d.rev,
        ops: [
          {
            op: 'add',
            object: {
              id: PROBE_ROLE,
              kind: 'role',
              key: 'x_probe',
              body: {
                name: { en: 'Probe' },
                grants: {},
                rules: {
                  [DEAL]: {
                    read: {
                      allow: true,
                      when: {
                        v: 1,
                        root: { op: 'not', arg: { op: 'empty', arg: { field: AMOUNT } } },
                      },
                    },
                  },
                },
              },
            },
          },
        ],
      }),
    );
    // Published, so that its condition counts: a role only the draft has reads nothing.
    await ok(
      call(admin(), 'builder.publish', {
        baseVersion: probe.baseVersion,
        expectedRev: probe.rev,
      }),
    );
    try {
      // Control: the role is published and its condition works, for the admin, who may
      // see the amount: the deal without one is left out.
      const asAdmin = await ok<{ rows: Row[] }>(
        call(admin(), 'records.list', { typeId: DEAL }, { ...READ_ONLY, ...as(PROBE_ROLE) }),
      );
      const seen = asAdmin.rows.map((r) => r.id);
      expect(seen).toContain(adminDeal.id);
      expect(seen).not.toContain(bare.id);

      const own = await reads(mover(), READ_ONLY);
      expect(own[DEAL]).toEqual(expect.arrayContaining([expect.stringContaining(bare.id)]));
      expect(own.get).not.toContain(AMOUNT);
      for (const preview of [READ_ONLY, LIVE]) {
        const headers = { ...preview, ...as(PROBE_ROLE) };
        expect((await resolvedAs(mover(), headers)).heldRoleIds).toEqual([PROBE_ROLE]);
        const probed = await reads(mover(), headers);
        expect(probed[DEAL], JSON.stringify(preview)).toBe(403);
        expect(probed.get).toBe(0);
        for (const id of [adminDeal.id, bare.id]) {
          expect((await call(mover(), 'records.get', { typeId: DEAL, id }, headers)).status).toBe(
            403,
          );
        }
        expect(
          (
            await call(
              mover(),
              'records.totals',
              { typeId: DEAL, measures: [{ fn: 'count' }] },
              headers,
            )
          ).status,
        ).toBe(403);
      }
    } finally {
      await g.discard();
      await ok(
        call(admin(), 'records.remove', {
          typeId: DEAL,
          id: bare.id,
          expectedVersion: bare.version,
        }),
      );
    }
  }, 120_000);
});

describe('the roles header is ignored', () => {
  it('without the preview header', async () => {
    const headers = as(ROLE_IDS.viewer);
    expect(await reads(admin(), headers)).toEqual(await reads(admin(), {}));
    expect((await reads(admin(), headers)).get).toContain(AMOUNT);
    const created = await ok<Row>(
      call(
        admin(),
        'records.create',
        { typeId: DEAL, values: { [NAME]: 'no preview', [STAGE]: 'lead' } },
        headers,
      ),
    );
    await ok(
      call(admin(), 'records.remove', {
        typeId: DEAL,
        id: created.id,
        expectedVersion: created.version,
      }),
    );
  }, 120_000);

  it('without a builder grant', async () => {
    await hold(g.roleOf.manageMembers, ROLE_IDS.sales);
    for (const preview of [READ_ONLY, LIVE]) {
      const headers = { ...preview, ...as(ROLE_IDS.viewer) };
      expect((await reads(mover(), headers)).get).toContain(AMOUNT);
      expect((await resolvedAs(mover(), headers)).heldRoleIds.sort()).toEqual(
        [g.roleOf.manageMembers, ROLE_IDS.sales].sort(),
      );
      const created = await ok<Row>(
        call(
          mover(),
          'records.create',
          { typeId: DEAL, values: { [NAME]: 'no grant', [STAGE]: 'lead' } },
          headers,
        ),
      );
      await ok(
        call(mover(), 'records.remove', {
          typeId: DEAL,
          id: created.id,
          expectedVersion: created.version,
        }),
      );
    }
  }, 120_000);

  it('for ids of no live role, a malformed value and more than 50 ids', async () => {
    const unknown = newId();
    const many = Array.from({ length: PREVIEW_ROLES_MAX + 1 }, () => newId());
    const ignored = [
      as(unknown),
      as(unknown, newId()),
      { [PREVIEW_ROLES_HEADER]: 'viewer' },
      { [PREVIEW_ROLES_HEADER]: `${ROLE_IDS.viewer},` },
      as(ROLE_IDS.viewer, ...many),
    ];
    for (const roles of ignored) {
      const label = roles[PREVIEW_ROLES_HEADER].slice(0, 80);
      expect((await reads(admin(), { ...READ_ONLY, ...roles })).get, label).toContain(AMOUNT);
      expect((await resolvedAs(admin(), { ...READ_ONLY, ...roles })).heldRoleIds, label).toEqual([
        ROLE_IDS.admin,
      ]);
      // The header ignored, `live` works as without it.
      const created = await ok<Row>(
        call(
          admin(),
          'records.create',
          { typeId: DEAL, values: { [NAME]: 'ignored', [STAGE]: 'lead' } },
          { ...LIVE, ...roles },
        ),
        label,
      );
      await ok(
        call(admin(), 'records.remove', {
          typeId: DEAL,
          id: created.id,
          expectedVersion: created.version,
        }),
      );
    }
    // An unknown id beside a live role: the live role counts.
    const headers = { ...LIVE, ...as(unknown, ROLE_IDS.viewer) };
    expect((await reads(admin(), headers)).get).not.toContain(AMOUNT);
    expect((await resolvedAs(admin(), headers)).heldRoleIds).toEqual([ROLE_IDS.viewer]);
    expect(await writes(admin(), headers, adminDeal)).toEqual([403, 403, 403]);
  }, 120_000);

  it('without the feature `builder.role_preview`', async () => {
    await setFeature(ROLE_PREVIEW_FEATURE, false);
    try {
      for (const preview of [READ_ONLY, LIVE]) {
        const headers = { ...preview, ...as(ROLE_IDS.viewer) };
        expect((await reads(admin(), headers)).get).toContain(AMOUNT);
        expect((await resolvedAs(admin(), headers)).heldRoleIds).toEqual([ROLE_IDS.admin]);
      }
      const created = await ok<Row>(
        call(
          admin(),
          'records.create',
          { typeId: DEAL, values: { [NAME]: 'no feature', [STAGE]: 'lead' } },
          { ...LIVE, ...as(ROLE_IDS.viewer) },
        ),
      );
      await ok(
        call(admin(), 'records.remove', {
          typeId: DEAL,
          id: created.id,
          expectedVersion: created.version,
        }),
      );
    } finally {
      await setFeature(ROLE_PREVIEW_FEATURE, true);
    }
  }, 120_000);
});

describe('a preview as a portal role', () => {
  it("draws the portal role's page and reads within the previewer, read-only, no linked record", async () => {
    const [reader, linked, portalPage] = [newId(), newId(), newId()];
    const record = {
      v: 1,
      root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
    };
    const role = (id: string, key: string, rules: Record<string, unknown>) => ({
      op: 'add',
      object: {
        id,
        kind: 'role',
        key,
        body: { name: { en: key }, audience: 'portal', grants: {}, rules },
      },
    });
    const own = pageOp(portalPage, 'x_portal_page');
    const ops = [
      role(reader, 'x_portal_reader', {
        [DEAL]: { read: { allow: true }, update: { allow: true } },
        [COMPANY]: { read: { allow: true } },
      }),
      role(linked, 'x_portal_linked', { [COMPANY]: { read: { allow: true, when: record } } }),
      { ...own, object: { ...own.object, body: { ...own.object.body, roles: [reader] } } },
    ] as unknown as DraftOp[];
    const before = await getDraft(g.ws.db);
    const view = await applyDraftOps(g.ws.db, actor, { expectedRev: before?.rev ?? 0, ops });
    await publish(g.ws.db, actor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    await hold(g.roleOf['config.edit.pages'], LIMITED_ROLE);
    const mine = await reads(mover(), READ_ONLY);
    expect(mine[COMPANY]).toBe(403);
    for (const preview of [READ_ONLY, LIVE]) {
      const headers = { ...preview, ...as(reader) };
      // The admin reads what the role reads; the mover no company and no amount, as without it.
      const wide = await reads(admin(), headers);
      expect(wide[COMPANY]).toHaveLength(1);
      expect(wide.get).toContain(AMOUNT);
      expect(await reads(mover(), headers), JSON.stringify(preview)).toEqual(mine);
      expect(await writes(admin(), headers, adminDeal)).toEqual([403, 403, 403]);
      expect(await writes(mover(), headers, moverDeal)).toEqual([403, 403, 403]);
      const config = await resolvedAs(admin(), headers);
      expect(config.heldRoleIds).toEqual([reader]);
      expect(config.pages.map((p) => p.id)).toEqual([portalPage]);
      expect(Object.values(config.grants).some(Boolean)).toBe(false);
      // The admin stands for no record, so the role that opens only the linked one opens none.
      const none = await reads(admin(), { ...preview, ...as(linked) });
      expect(none[COMPANY]).toEqual([]);
      // Beside a member role the portal role is left out.
      const beside = { ...preview, ...as(reader, ROLE_IDS.viewer) };
      expect((await resolvedAs(admin(), beside)).heldRoleIds).toEqual([ROLE_IDS.viewer]);
      expect(await reads(admin(), beside)).toEqual(await reads(viewer(), {}));
    }
  }, 120_000);
});
