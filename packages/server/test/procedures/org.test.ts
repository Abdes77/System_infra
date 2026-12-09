// `org.*` (step T12BS05): the seven procedures behind the feature `org.units`, who may call
// them, the store's refusals as the client sees them, the tenant's limits, member checks, and
// that removing a member also removes their units and groups.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from './support.ts';

interface Unit {
  id: string;
  parentId: string | null;
  kind: string;
  code: string | null;
  name: Record<string, string>;
  archived: boolean;
  version: number;
}
interface Group {
  id: string;
  key: string;
  name: Record<string, string>;
  archived: boolean;
  version: number;
  memberCount: number;
  memberIds?: string[];
}
interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}

/** The limit the override gives this tenant (the default is 50). */
const UNITS_PER_USER = 3;

const app = testApp();
let ws: Workspace;

/**
 * Turns `org.units` on and sets a limit for a tenant, in one override row, before the tenant's
 * first call (its state is cached 30 s).
 */
async function grant(tenantId: string, limits: Record<string, number>): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'org.units',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1, '{"org.units": true}'::jsonb, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"org.units": true}'::jsonb,
             limits = coalesce(platform.tenant_overrides.limits, '{}'::jsonb) || excluded.limits`,
      [tenantId, JSON.stringify(limits)],
    );
  });
}

/** Rows of a tenant table, read as the table owner. */
async function rowsOf(tenantId: string, sql: string, params: unknown[] = []) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('rollback');
    return rows;
  });
}

beforeAll(async () => {
  ws = await crmWorkspace();
  await grant(ws.tenantId, { 'org.unitsPerUser': UNITS_PER_USER });
}, 120_000);

const call = <T = unknown>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const admin = () => ws.members.admin;
const sales = () => ws.members.sales;
const codesOf = (r: { data: unknown }) =>
  ((r.data as Refusal).data?.issues ?? []).map((i) => i.code);
const name = (text: string) => ({ en: text });
let counter = 0;
const code = () => {
  counter += 1;
  return `U${Date.now().toString(36)}${counter}`;
};

async function unit(parentId: string | null = null, extra: Record<string, unknown> = {}) {
  const res = await call<Unit>(admin(), 'org.unitSave', {
    parentId,
    kind: 'branch',
    name: name('Unit'),
    ...extra,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}
async function group(key: string) {
  const res = await call<Group>(admin(), 'org.groupSave', { key, name: name(key) });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

describe('the happy path of each procedure', () => {
  it('org.unitSave creates and updates units; org.unitsList lists them', async () => {
    const root = await unit(null, { code: code(), name: name('Head office') });
    expect(root).toMatchObject({ parentId: null, kind: 'branch', archived: false, version: 1 });
    const child = await unit(root.id, { kind: 'department' });
    expect(child).toMatchObject({ parentId: root.id, kind: 'department', code: null });
    const renamed = await call<Unit>(admin(), 'org.unitSave', {
      id: child.id,
      parentId: root.id,
      kind: 'department',
      name: name('Sales'),
      version: child.version,
    });
    expect(renamed.status).toBe(200);
    expect(renamed.data).toMatchObject({ id: child.id, name: { en: 'Sales' }, version: 2 });
    const list = await call<{ units: Unit[] }>(admin(), 'org.unitsList');
    expect(list.status).toBe(200);
    expect(list.data.units).toEqual(expect.arrayContaining([root, renamed.data]));
  });

  it('org.groupSave, org.groupMembersSet and org.groupsList', async () => {
    const made = await group('happy_group');
    expect(made).toMatchObject({ key: 'happy_group', memberCount: 0, version: 1 });
    const ids = [sales().userId, ws.members.viewer.userId];
    const set = await call(admin(), 'org.groupMembersSet', { groupId: made.id, userIds: ids });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    expect(set.data).toEqual({ groupId: made.id, userIds: [...ids].sort() });
    const updated = await call<Group>(admin(), 'org.groupSave', {
      id: made.id,
      key: 'happy_group',
      name: name('Happy'),
      version: made.version,
    });
    expect(updated.status).toBe(200);
    expect(updated.data).toMatchObject({ name: { en: 'Happy' }, memberCount: 2, version: 2 });
    const list = await call<{ groups: Group[] }>(admin(), 'org.groupsList');
    expect(list.status).toBe(200);
    expect(list.data.groups.find((g) => g.id === made.id)).toMatchObject({
      memberCount: 2,
      memberIds: [...ids].sort(),
    });
  });

  it('org.membershipSet and org.membershipGet', async () => {
    const a = await unit();
    const b = await unit();
    const set = await call(admin(), 'org.membershipSet', {
      userId: ws.members.viewer.userId,
      units: [
        { orgUnitId: a.id, isPrimary: true },
        { orgUnitId: b.id, includeBelow: false },
      ],
    });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    const expected = [
      { orgUnitId: a.id, isPrimary: true, includeBelow: true },
      { orgUnitId: b.id, isPrimary: false, includeBelow: false },
    ].sort((x, y) => (x.orgUnitId < y.orgUnitId ? -1 : 1));
    expect(set.data).toMatchObject({ userId: ws.members.viewer.userId, units: expected });
    const got = await call(admin(), 'org.membershipGet', { userId: ws.members.viewer.userId });
    expect(got.status).toBe(200);
    expect(got.data).toMatchObject({ units: expected });
  });
});

describe('who may call them', () => {
  const inputs = (unitId: string, groupId: string, userId: string): [string, unknown][] => [
    ['org.unitsList', undefined],
    ['org.unitSave', { parentId: null, kind: 'team', name: name('Matrix') }],
    ['org.membershipGet', { userId }],
    ['org.membershipSet', { userId, units: [{ orgUnitId: unitId }] }],
    ['org.groupsList', undefined],
    ['org.groupSave', { key: `matrix_${newId().slice(-8)}`, name: name('Matrix') }],
    ['org.groupMembersSet', { groupId, userIds: [userId] }],
  ];

  it('admin may call all seven', async () => {
    const u = await unit();
    const g = await group('matrix_admin');
    for (const [path, input] of inputs(u.id, g.id, ws.mover.userId)) {
      const res = await call(admin(), path, input);
      expect([path, res.status], JSON.stringify(res.data)).toEqual([path, 200]);
    }
  });

  it('sales, without manageMembers, lists units and groups without memberIds; the other five are 403', async () => {
    const u = await unit();
    const g = await group('matrix_sales');
    await call(admin(), 'org.groupMembersSet', { groupId: g.id, userIds: [sales().userId] });
    for (const [path, input] of inputs(u.id, g.id, ws.mover.userId)) {
      const res = await call(sales(), path, input);
      const expected = path === 'org.unitsList' || path === 'org.groupsList' ? 200 : 403;
      expect([path, res.status], JSON.stringify(res.data)).toEqual([path, expected]);
    }
    const groups = (await call<{ groups: Group[] }>(sales(), 'org.groupsList')).data.groups;
    expect(groups.find((x) => x.id === g.id)?.memberCount).toBe(1);
    for (const x of groups) expect(x).not.toHaveProperty('memberIds');
  });

  it('without the key org.units all seven are 404', async () => {
    const other = await crmWorkspace();
    const otherApp = testApp();
    const m = other.members.admin;
    for (const [path, input] of inputs(newId(), newId(), other.mover.userId)) {
      const res = await otherApp.as(m.session, other.host).call(path, input);
      expect([path, res.status], JSON.stringify(res.data)).toEqual([path, 404]);
    }
  }, 60_000);
});

describe('what the store refuses reaches the client with its code', () => {
  it('cycle: a unit moved under its own child', async () => {
    const root = await unit();
    const child = await unit(root.id);
    const res = await call(admin(), 'org.unitSave', {
      id: root.id,
      parentId: child.id,
      kind: 'branch',
      name: name('Unit'),
      version: root.version,
    });
    expect(res.status).toBe(422);
    expect(codesOf(res)).toEqual(['cycle']);
  });

  it('too_deep: a thirteenth level', async () => {
    let parent: Unit | null = null;
    for (let level = 1; level <= 12; level += 1) parent = await unit(parent?.id ?? null);
    const res = await call(admin(), 'org.unitSave', {
      parentId: parent?.id,
      kind: 'team',
      name: name('Too deep'),
    });
    expect(res.status).toBe(422);
    expect(codesOf(res)).toEqual(['too_deep']);
  });

  it('code_taken: a second unit with the same code', async () => {
    const taken = code();
    await unit(null, { code: taken });
    const res = await call(admin(), 'org.unitSave', {
      parentId: null,
      kind: 'branch',
      code: taken,
      name: name('Twin'),
    });
    expect(res.status).toBe(422);
    expect(codesOf(res)).toEqual(['code_taken']);
  });

  it('archived_org_unit: a new unit under an archived one', async () => {
    const archived = await unit(null, { archived: true });
    const res = await call(admin(), 'org.unitSave', {
      parentId: archived.id,
      kind: 'team',
      name: name('Under archived'),
    });
    expect(res.status).toBe(422);
    expect(codesOf(res)).toEqual(['archived_org_unit']);
  });

  it('primary_not_unique: two primary units', async () => {
    const a = await unit();
    const b = await unit();
    const res = await call(admin(), 'org.membershipSet', {
      userId: ws.members.limited.userId,
      units: [
        { orgUnitId: a.id, isPrimary: true },
        { orgUnitId: b.id, isPrimary: true },
      ],
    });
    expect(res.status).toBe(422);
    expect(codesOf(res)).toEqual(['primary_not_unique']);
  });

  it('unknown_group: a group id the tenant does not have', async () => {
    const res = await call(admin(), 'org.membershipSet', {
      userId: ws.members.limited.userId,
      units: [],
      groupIds: [newId()],
    });
    expect(res.status).toBe(422);
    expect(codesOf(res)).toEqual(['unknown_group']);
    const members = await call(admin(), 'org.groupMembersSet', {
      groupId: newId(),
      userIds: [ws.members.limited.userId],
    });
    expect(members.status).toBe(422);
    expect(codesOf(members)).toEqual(['unknown_group']);
  });

  it('CONFLICT: a stale version of a unit or a group', async () => {
    const u = await unit();
    const save = { id: u.id, parentId: null, kind: 'branch', name: name('First') };
    expect((await call(admin(), 'org.unitSave', { ...save, version: 1 })).status).toBe(200);
    const stale = await call<Refusal>(admin(), 'org.unitSave', { ...save, version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'stale_version' } });
    const g = await group('conflict_group');
    const again = { id: g.id, key: 'conflict_group', name: name('First'), version: 1 };
    expect((await call(admin(), 'org.groupSave', again)).status).toBe(200);
    const staleGroup = await call<Refusal>(admin(), 'org.groupSave', again);
    expect(staleGroup.status).toBe(409);
    expect(staleGroup.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'stale_version' } });
  });
});

describe('members and limits', () => {
  it('a user id that is not a member of the tenant is NOT_FOUND', async () => {
    const u = await unit();
    const g = await group('not_members');
    const stranger = newId();
    expect((await call(admin(), 'org.membershipGet', { userId: stranger })).status).toBe(404);
    expect(
      (await call(admin(), 'org.membershipSet', { userId: stranger, units: [{ orgUnitId: u.id }] }))
        .status,
    ).toBe(404);
    const mixed = await call(admin(), 'org.groupMembersSet', {
      groupId: g.id,
      userIds: [sales().userId, stranger],
    });
    expect(mixed.status).toBe(404);
    const rows = await rowsOf(
      ws.tenantId,
      'select user_id::text from tenant.user_group_members where group_id = $1::uuid',
      [g.id],
    );
    expect(rows).toEqual([]);
  });

  it('org.unitsPerUser comes from the override’s limits', async () => {
    const units = [];
    for (let i = 0; i <= UNITS_PER_USER; i += 1) units.push({ orgUnitId: (await unit()).id });
    const over = await call(admin(), 'org.membershipSet', { userId: sales().userId, units });
    expect(over.status).toBe(422);
    expect(codesOf(over)).toEqual(['out_of_range']);
    const at = await call(admin(), 'org.membershipSet', {
      userId: sales().userId,
      units: units.slice(0, UNITS_PER_USER),
    });
    expect(at.status, JSON.stringify(at.data)).toBe(200);
  });

  it('org.membershipSet with groupIds changes units and groups in one audit row', async () => {
    const u = await unit();
    const g = await group('one_change');
    const userId = ws.members.limited.userId;
    const audit = () =>
      rowsOf(
        ws.tenantId,
        `select action, detail from tenant.audit_log where object_id = $1 order by at`,
        [userId],
      );
    const before = (await audit()).length;
    const res = await call(admin(), 'org.membershipSet', {
      userId,
      units: [{ orgUnitId: u.id, isPrimary: true }],
      groupIds: [g.id],
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ userId, groupIds: [g.id] });
    const rows = (await audit()).slice(before);
    expect(rows.map((r) => r.action)).toEqual(['org_membership.set']);
    const detail = JSON.stringify(rows[0]?.detail);
    expect(detail).toContain(u.id);
    expect(detail).toContain(g.id);
  });

  it('members.remove of a member with units and groups leaves no row of them', async () => {
    const u = await unit();
    const g = await group('removed_member');
    const userId = ws.mover.userId;
    const set = await call(admin(), 'org.membershipSet', {
      userId,
      units: [{ orgUnitId: u.id, isPrimary: true }],
      groupIds: [g.id],
    });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    const count = async () =>
      rowsOf(
        ws.tenantId,
        `select (select count(*) from tenant.user_org_units where user_id = $1::uuid)::int as units,
                (select count(*) from tenant.user_group_members where user_id = $1::uuid)::int as groups`,
        [userId],
      );
    expect(await count()).toEqual([{ units: 1, groups: 1 }]);
    const removed = await call(admin(), 'members.remove', { userId });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(await count()).toEqual([{ units: 0, groups: 0 }]);
  });
});
