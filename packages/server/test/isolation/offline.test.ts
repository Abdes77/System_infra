// K1, offline use (docs/design/part-21.md section 5.2, T21B cases 1 to 8, and the grant rows of
// section 5.3; step T21BS04). The procedures and the three tenant tables of T21B, attacked from
// tenant A with what belongs to tenant B and from members who lack a grant. The generated cases
// (tables.test.ts, procedures.test.ts) cover each table and procedure once; these are the
// attacks of the design, each with a control: the same call where it belongs works, so a refusal
// is proven to come from the boundary and not from a broken setup.
//
// Two CRM workspaces run it, both with `offline.use` and offline use allowed: A, with a role of
// its own that holds only `manageMembers` (given to one member), and B, with a record type and a
// field of its own that A does not have. Every refused call is shown to have left the three
// tables, `tenant.audit_log` and `tenant.outbox` of both tenants as they were. No matrix of
// procedure grants exists on `main`, so the grant rows of 5.3 are the case "T21B grants:" below
// and K2 gains no rows (record rights do not change).
import './faults.ts';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { newTenantId } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  countOrCode,
  DENIED,
  insertSql,
  inTenant,
  tbl,
} from '../../../db/test/contract/support.ts';
import { tenantRows as rowFactories } from '../../../db/test/tenant-rows.ts';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { asMigrator, grantOffline, rpc, seedDevice, tenantRows } from '../offline/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';

afterAll(removeSupportStaff);

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const seedActor = { userId: null, staffId: null, requestId: 'isolation-offline' };

/** A role of tenant A that holds `manageMembers` and nothing else. */
const MANAGER_ROLE = '0190f300-0000-7000-8000-000000002201';
const managerRole = {
  id: MANAGER_ROLE,
  kind: 'role',
  key: 'x_members_only',
  rev: 1,
  body: { name: { en: 'Members only' }, grants: { manageMembers: true }, rules: {} },
} as ConfigObject;

/** Tenant B's own record type and field, with names no answer to A may carry. */
const B_SECRET = `T21B-SECRET-${newId().slice(0, 8)}`;
const B_TYPE = newId();
const B_FIELD = newId();
const bObjects = [
  {
    id: B_TYPE,
    kind: 'record_type',
    key: 'x_t21b_secret',
    rev: 1,
    body: {
      name: { en: `${B_SECRET} type` },
      pluralName: { en: `${B_SECRET} types` },
      storage: 'json',
    },
  },
  {
    id: B_FIELD,
    kind: 'field',
    key: 'x_t21b_secret_field',
    rev: 1,
    body: { typeId: B_TYPE, type: 'text', name: { en: `${B_SECRET} field` }, order: 1 },
  },
] as ConfigObject[];

let a: Workspace;
let b: Workspace;
/** A's members: the admin (all grants), the `manageMembers`-only member, the viewer. */
let admin: Member;
let manager: Member;
let viewer: Member;
const sales = () => a.members.sales;
const limited = () => a.members.limited;

type Session = { cookie: string };
const call = <T = unknown>(
  w: Workspace,
  session: Session,
  procedure: string,
  input?: unknown,
  extra: Record<string, string> = {},
) => rpc<T>(app, session, w.host, procedure, input, extra);
const asAdmin = <T = unknown>(w: Workspace, procedure: string, input?: unknown) =>
  call<T>(w, w.members.admin.session, procedure, input);

interface Refusal {
  code: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}
interface Device {
  id: string;
  userId?: string;
  revokedAt: string | null;
  revokedReason: string | null;
}
interface Policy {
  eligible: boolean;
  reason: string | null;
  workingSets: { typeId: string }[];
}

const allow = (w: Workspace, roleIds: string[] | null = null) =>
  asAdmin(w, 'offline.settingsSet', { allowed: true, maxDays: 3, roleIds });

/** Everything a refused call must leave as it was: the offline tables, audit_log and outbox. */
async function stateOf(tenantId: string) {
  const rows = (sql: string) => tenantRows(tenantId, sql);
  return {
    settings: await rows('select to_jsonb(t) as r from tenant.offline_settings t order by 1'),
    workingSets: await rows(
      'select to_jsonb(t) as r from tenant.offline_working_sets t order by t.type_id',
    ),
    devices: await rows('select to_jsonb(t) as r from tenant.offline_devices t order by t.id'),
    audit: await rows(
      'select id::text as id, action, detail, at from tenant.audit_log order by at, id',
    ),
    outbox: await rows('select id::text as id, topic, payload from tenant.outbox order by id'),
  };
}
const worldOf = async () => ({ a: await stateOf(a.tenantId), b: await stateOf(b.tenantId) });

/** Runs `fn`, and shows that the tables, audit_log and outbox of both tenants did not change. */
async function leavingNothing<T>(fn: () => Promise<T>): Promise<T> {
  const before = await worldOf();
  const out = await fn();
  expect(await worldOf()).toEqual(before);
  return out;
}

/** The refusal of a call: its status and code, with nothing written. */
async function refused(
  fn: () => Promise<{ status: number; data: unknown }>,
  status: number,
  code: string,
) {
  const r = await leavingNothing(fn);
  expect(r.status, JSON.stringify(r.data)).toBe(status);
  expect(r.data).toMatchObject({ code });
  return r as { status: number; data: Refusal };
}

const deviceIds = async (w: Workspace) =>
  (
    await tenantRows<{ id: string }>(
      w.tenantId,
      'select id::text as id from tenant.offline_devices',
    )
  ).map((r) => r.id);
const deviceRow = async (w: Workspace, id: string) =>
  (
    await tenantRows<{ revoked_at: Date | null; revoked_reason: string | null; user_id: string }>(
      w.tenantId,
      `select revoked_at, revoked_reason, user_id::text as user_id
         from tenant.offline_devices where id = $1::uuid`,
      [id],
    )
  )[0];

beforeAll(async () => {
  [a, b] = await Promise.all([
    crmWorkspace('standard', [managerRole]),
    crmWorkspace('standard', bObjects),
  ]);
  await Promise.all([grantOffline(a.tenantId), grantOffline(b.tenantId)]);
  admin = a.members.admin;
  viewer = a.members.viewer;
  manager = a.mover;
  await setUserRoles(a.db, seedActor, manager.userId, [MANAGER_ROLE]);
  expect((await allow(a)).status).toBe(200);
  expect((await allow(b)).status).toBe(200);
}, 180_000);

describe('offline use: attacks from tenant A', () => {
  it("T21B 1: with A's tenant set, B's rows of the three tables are not read, changed, deleted or added to", async () => {
    // Rows of both tenants in all three tables, made as the product makes them.
    expect(
      (await asAdmin(a, 'offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 10 }))
        .status,
    ).toBe(200);
    expect(
      (await asAdmin(b, 'offline.workingSetSet', { typeId: B_TYPE, filter: null, maxRows: 10 }))
        .status,
    ).toBe(200);
    await seedDevice(a, admin.userId);
    await seedDevice(b, b.members.admin.userId);
    const before = await worldOf();
    const tables = ['offline_settings', 'offline_working_sets', 'offline_devices'] as const;
    for (const t of tables) {
      expect(
        before.a[
          t === 'offline_settings'
            ? 'settings'
            : t === 'offline_devices'
              ? 'devices'
              : 'workingSets'
        ].length,
        `A has rows in ${t}`,
      ).toBeGreaterThan(0);
      expect(
        before.b[
          t === 'offline_settings'
            ? 'settings'
            : t === 'offline_devices'
              ? 'devices'
              : 'workingSets'
        ].length,
        `B has rows in ${t}`,
      ).toBeGreaterThan(0);
    }
    const none = (n: number | string) => n === 0 || n === DENIED;
    const counted = (dml: string) =>
      `with x as (${dml} returning 1) select count(*)::int as n from x`;
    const found: string[] = [];
    const controls: string[] = [];
    await inTenant('client', 'tenant', a.tenantId, async (c) => {
      for (const table of tables) {
        const t = tbl(table);
        const note = (what: string, n: number | string) =>
          found.push(`${table}: ${what} answered ${n}`);
        const mine = await countOrCode(
          c,
          `select count(*)::int as n from ${t} where tenant_id = $1`,
          [a.tenantId],
        );
        // Control: A's own rows are read and updated.
        if (typeof mine !== 'number' || mine < 1) controls.push(`${table}: A's rows read ${mine}`);
        const touched = await countOrCode(
          c,
          counted(`update ${t} set tenant_id = tenant_id where tenant_id = $1`),
          [a.tenantId],
        );
        if (touched !== mine) controls.push(`${table}: A's rows updated ${touched}, read ${mine}`);
        // The attacks.
        const read = await countOrCode(
          c,
          `select count(*)::int as n from ${t} where tenant_id = $1`,
          [b.tenantId],
        );
        if (!none(read)) note("B's rows read", read);
        const others = await countOrCode(
          c,
          `select count(*)::int as n from ${t} where tenant_id <> $1`,
          [a.tenantId],
        );
        if (!none(others)) note('rows of other tenants read', others);
        const upd = await countOrCode(
          c,
          counted(`update ${t} set tenant_id = tenant_id where tenant_id = $1`),
          [b.tenantId],
        );
        if (!none(upd)) note("B's rows updated", upd);
        const moved = await countOrCode(
          c,
          counted(`update ${t} set tenant_id = $2 where tenant_id = $1`),
          [a.tenantId, b.tenantId],
        );
        if (moved !== DENIED) note("A's rows moved to B", moved);
        const del = await countOrCode(c, counted(`delete from ${t} where tenant_id = $1`), [
          b.tenantId,
        ]);
        if (!none(del)) note("B's rows deleted", del);
        const row = rowFactories[table]?.(b.tenantId).row;
        if (!row) throw new Error(`no row factory of ${table}`);
        const { text, params } = insertSql(table, row);
        const ins = await countOrCode(c, counted(text), params);
        if (ins !== DENIED) note('an insert for B', ins);
      }
    });
    expect(controls).toEqual([]);
    expect(found).toEqual([]);
    // Control: with a tenant of its own set, an insert for that tenant works and one for B does not.
    const mineNow = newTenantId();
    await inTenant('client', 'tenant', mineNow, async (c) => {
      for (const table of tables) {
        const make = (tenant: string) => {
          const row = rowFactories[table]?.(tenant).row;
          if (!row) throw new Error(`no row factory of ${table}`);
          const { text, params } = insertSql(table, row);
          return countOrCode(
            c,
            `with x as (${text} returning 1) select count(*)::int as n from x`,
            params,
          );
        };
        expect(await make(mineNow), `${table}: an insert for the tenant set`).toBe(1);
        expect(await make(b.tenantId), `${table}: an insert for B`).toBe(DENIED);
      }
    });
    expect(await worldOf()).toEqual(before);
    for (const [w, type] of [
      [a, DEAL],
      [b, B_TYPE],
    ] as const) {
      expect((await asAdmin(w, 'offline.workingSetRemove', { typeId: type })).status).toBe(200);
    }
  });

  it("T21B 2: deviceRevoke with B's device as A's admin, or a colleague's device as A's viewer, is NOT_FOUND and writes nothing; the device's owner revokes it", async () => {
    const theirs = await seedDevice(b, b.members.admin.userId);
    const colleagues = await seedDevice(a, sales().userId);
    expect(await deviceIds(b)).toContain(theirs);
    // A's admin holds manageMembers (T21B grants): the id of another tenant is still not found.
    await refused(
      () => call(a, admin.session, 'offline.deviceRevoke', { deviceId: theirs }),
      404,
      'NOT_FOUND',
    );
    await refused(
      () => call(a, manager.session, 'offline.deviceRevoke', { deviceId: theirs }),
      404,
      'NOT_FOUND',
    );
    await refused(
      () => call(a, viewer.session, 'offline.deviceRevoke', { deviceId: theirs }),
      404,
      'NOT_FOUND',
    );
    await refused(
      () => call(a, viewer.session, 'offline.deviceRevoke', { deviceId: colleagues }),
      404,
      'NOT_FOUND',
    );
    expect((await deviceRow(a, colleagues))?.revoked_at).toBeNull();
    expect((await deviceRow(b, theirs))?.revoked_at).toBeNull();
    // Control: the owner of that device revokes it, and B's own admin revokes B's.
    const own = await call<{ id: string; revokedAt: string }>(
      a,
      sales().session,
      'offline.deviceRevoke',
      {
        deviceId: colleagues,
      },
    );
    expect(own.status).toBe(200);
    expect(own.data.id).toBe(colleagues);
    expect(await deviceRow(a, colleagues)).toMatchObject({ revoked_reason: 'user' });
    const theirOwn = await call(b, b.members.admin.session, 'offline.deviceRevoke', {
      deviceId: theirs,
    });
    expect(theirOwn.status).toBe(200);
    expect(await deviceRow(b, theirs)).toMatchObject({ revoked_reason: 'user' });
  });

  it("T21B 3: devices answers the caller's own, devicesAll needs manageMembers and shows A's devices only, and the list keeps an old active device behind 510 revoked ones", async () => {
    const adminDevice = await seedDevice(a, admin.userId);
    const salesDevice = await seedDevice(a, sales().userId);
    const bDevice = await seedDevice(b, b.members.admin.userId);
    const bUsers = Object.values(b.members).map((m) => m.userId);
    const bIds = [...(await deviceIds(b)), ...bUsers];

    const mineOf = async (m: Member) =>
      (await call<{ devices: Device[] }>(a, m.session, 'offline.devices')).data.devices;
    const adminOwn = await call<{ devices: Device[] }>(a, admin.session, 'offline.devices');
    expect(adminOwn.status).toBe(200);
    expect(adminOwn.data.devices.map((d) => d.id)).toContain(adminDevice);
    expect(adminOwn.data.devices.map((d) => d.id)).not.toContain(salesDevice);
    const salesOwn = await mineOf(sales());
    expect(salesOwn.map((d) => d.id)).toContain(salesDevice);
    expect(salesOwn.map((d) => d.id)).not.toContain(adminDevice);
    expect(await mineOf(viewer)).toEqual([]);
    for (const answer of [adminOwn.data, salesOwn]) {
      const text = JSON.stringify(answer);
      for (const id of bIds) expect(text).not.toContain(id);
    }

    // Without manageMembers: FORBIDDEN and no device id in the answer.
    for (const m of [viewer, sales(), limited()]) {
      const r = await refused(() => call(a, m.session, 'offline.devicesAll'), 403, 'FORBIDDEN');
      const text = JSON.stringify(r.data);
      for (const id of [adminDevice, salesDevice, bDevice]) expect(text).not.toContain(id);
    }
    // Control: with it, A's devices, with their users, and none of B's.
    const aIds = (await deviceIds(a)).sort();
    for (const m of [admin, manager]) {
      const all = await call<{ devices: Device[] }>(a, m.session, 'offline.devicesAll');
      expect(all.status).toBe(200);
      expect(all.data.devices.map((d) => d.id).sort()).toEqual(aIds);
      expect(all.data.devices.find((d) => d.id === salesDevice)?.userId).toBe(sales().userId);
      const text = JSON.stringify(all.data);
      for (const id of bIds) expect(text).not.toContain(id);
    }

    // 510 revoked devices, newer than one old active device (seeded inside A as the owner).
    const old = newId();
    const holder = limited().userId;
    await asMigrator(a.tenantId, async (query) => {
      await query(
        `insert into tenant.offline_devices
           (tenant_id, id, user_id, label, created_at, last_check_at)
         values ($1, $2, $3, 'Old active', now() - interval '30 days', now() - interval '30 days')`,
        [a.tenantId, old, holder],
      );
      await query(
        `insert into tenant.offline_devices
           (tenant_id, id, user_id, label, created_at, last_check_at, revoked_at, revoked_by,
            revoked_reason)
         select $1, gen_random_uuid(), $2::uuid, 'Revoked ' || i,
                now() - make_interval(secs => i), now() - make_interval(secs => i), now(), $2::uuid,
                'user'
           from generate_series(1, 510) i`,
        [a.tenantId, holder],
      );
    });
    try {
      const mine = await call<{ devices: Device[] }>(a, limited().session, 'offline.devices');
      expect(mine.status).toBe(200);
      expect(mine.data.devices).toHaveLength(500);
      expect(mine.data.devices[0]?.id).toBe(old);
      expect(mine.data.devices[0]?.revokedAt).toBeNull();
      const all = await call<{ devices: Device[] }>(a, admin.session, 'offline.devicesAll');
      expect(all.status).toBe(200);
      expect(all.data.devices).toHaveLength(500);
      const at = all.data.devices.findIndex((d) => d.id === old);
      expect(at, 'the old active device is listed').toBeGreaterThanOrEqual(0);
      expect(all.data.devices.slice(0, at + 1).every((d) => d.revokedAt === null)).toBe(true);
      expect(all.data.devices.slice(at + 1).every((d) => d.revokedAt !== null)).toBe(true);
    } finally {
      await asMigrator(a.tenantId, async (query) => {
        await query(`delete from tenant.offline_devices where user_id = $1::uuid`, [holder]);
      });
    }
  });

  it('T21B 4: enroll in a support session, in a preview, with offline use off, or with a role outside roleIds is FORBIDDEN with its reason and writes nothing; the same member enrols once eligible', async () => {
    const enrol = (s: Session, extra: Record<string, string> = {}) =>
      call(a, s, 'offline.enroll', { label: 'Laptop' }, extra);
    const policyOf = async (s: Session, extra: Record<string, string> = {}) =>
      (await call<Policy>(a, s, 'offline.policy', undefined, extra)).data;
    const refusedWith = async (s: Session, reason: string, extra: Record<string, string> = {}) => {
      expect(await policyOf(s, extra)).toMatchObject({ eligible: false, reason });
      const r = await refused(() => enrol(s, extra), 403, 'FORBIDDEN');
      expect(r.data.data?.reason).toBe(reason);
      expect(await activeOf(viewer.userId)).toEqual([]);
    };
    const activeOf = async (userId: string) =>
      tenantRows(
        a.tenantId,
        'select id from tenant.offline_devices where user_id = $1::uuid and revoked_at is null',
        [userId],
      );
    expect(await activeOf(viewer.userId)).toEqual([]);

    const support = await supportSession(app, viewer.userId, a);
    await refusedWith(support, 'support');
    for (const value of ['1', 'live']) {
      await refusedWith(viewer.session, 'preview', { [PREVIEW_HEADER]: value });
    }
    // An input that claims eligibility changes nothing: the reason comes from the server's state.
    await leavingNothing(async () => {
      const r = await call<Refusal>(a, support, 'offline.enroll', {
        label: 'Laptop',
        eligible: true,
      });
      expect(r.status).toBe(403);
      expect(r.data.data?.reason).toBe('support');
    });

    expect(
      (await asAdmin(a, 'offline.settingsSet', { allowed: false, maxDays: 3, roleIds: null }))
        .status,
    ).toBe(200);
    try {
      await refusedWith(viewer.session, 'not_allowed');
    } finally {
      expect((await allow(a)).status).toBe(200);
    }
    expect((await allow(a, [ROLE_IDS.admin])).status).toBe(200);
    try {
      await refusedWith(viewer.session, 'role');
      // Control: a member of a listed role enrols in the same setting.
      const ok = await enrol(admin.session);
      expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    } finally {
      expect((await allow(a)).status).toBe(200);
    }

    // Control: the member who was refused enrols once eligible.
    expect(await policyOf(viewer.session)).toMatchObject({ eligible: true, reason: null });
    const ok = await enrol(viewer.session);
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(await activeOf(viewer.userId)).toHaveLength(1);
  });

  it("T21B 5: workingSetSet with B's type id, an unknown id, an unknown field or a field of another type is VALIDATION, writes nothing and names nothing of B", async () => {
    const eq = (field: string) => ({
      v: 1,
      root: { op: 'eq', left: { field }, right: { value: 'x' } },
    });
    const attempts: [string, unknown][] = [
      ["B's type id", { typeId: B_TYPE, filter: null, maxRows: 10 }],
      ['an unknown type id', { typeId: newId(), filter: null, maxRows: 10 }],
      ['an unknown field', { typeId: DEAL, filter: eq(newId()), maxRows: 10 }],
      ['a field of another type of A', { typeId: DEAL, filter: eq(COMPANY_NAME), maxRows: 10 }],
      ["a field of B's type", { typeId: DEAL, filter: eq(B_FIELD), maxRows: 10 }],
      ["B's field on B's type", { typeId: B_TYPE, filter: eq(B_FIELD), maxRows: 10 }],
    ];
    for (const [what, input] of attempts) {
      const r = await refused(() => asAdmin(a, 'offline.workingSetSet', input), 422, 'VALIDATION');
      expect(r.data.data?.issues?.length, what).toBeGreaterThan(0);
      const text = JSON.stringify(r.data);
      for (const secret of [B_TYPE, B_FIELD, B_SECRET, 'x_t21b_secret']) {
        expect(text, `${what} carries ${secret}`).not.toContain(secret);
      }
    }
    // Control: the same call with a type and a field of A's own is stored.
    const ok = await asAdmin<{ workingSets: { typeId: string }[] }>(a, 'offline.workingSetSet', {
      typeId: DEAL,
      filter: eq(NAME),
      maxRows: 10,
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(ok.data.workingSets.map((w) => w.typeId)).toEqual([DEAL]);
    expect((await asAdmin(a, 'offline.workingSetRemove', { typeId: DEAL })).status).toBe(200);
  });

  it('T21B 6: policy lists no working set of a type the caller may not read; a member who may read it sees it', async () => {
    for (const typeId of [DEAL, COMPANY]) {
      expect(
        (await asAdmin(a, 'offline.workingSetSet', { typeId, filter: null, maxRows: 10 })).status,
      ).toBe(200);
    }
    try {
      const typesFor = async (m: Member) => {
        const r = await call<Policy>(a, m.session, 'offline.policy');
        expect(r.status).toBe(200);
        return r.data.workingSets.map((w) => w.typeId).sort();
      };
      // Control: the admin reads both types and sees both sets; `limited` reads deals only.
      expect(await typesFor(admin)).toEqual([COMPANY, DEAL].sort());
      expect(await typesFor(limited())).toEqual([DEAL]);
      const r = await call<Policy>(a, limited().session, 'offline.policy');
      expect(JSON.stringify(r.data)).not.toContain(COMPANY);
      // A member who reads no type at all sees no working set, whatever they may do otherwise.
      expect(await typesFor(manager)).toEqual([]);
    } finally {
      for (const typeId of [DEAL, COMPANY]) {
        expect((await asAdmin(a, 'offline.workingSetRemove', { typeId })).status).toBe(200);
      }
    }
  });

  it("T21B 7: settingsSet with allowed false revokes every active device of A ('settings') and changes no row of B", async () => {
    const mine = [await seedDevice(a, admin.userId), await seedDevice(a, sales().userId)];
    const before = await seedDevice(a, viewer.userId, 'user');
    const theirs = await seedDevice(b, b.members.admin.userId);
    const bBefore = await stateOf(b.tenantId);
    expect(bBefore.devices.length).toBeGreaterThan(0);
    expect(bBefore.settings.length).toBeGreaterThan(0);
    const wasRevoked = await deviceRow(a, before);
    try {
      const r = await asAdmin(a, 'offline.settingsSet', {
        allowed: false,
        maxDays: 3,
        roleIds: null,
      });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      const active = await tenantRows(
        a.tenantId,
        'select id from tenant.offline_devices where revoked_at is null',
      );
      expect(active, 'no device of A is active').toEqual([]);
      for (const id of mine) {
        expect(await deviceRow(a, id)).toMatchObject({ revoked_reason: 'settings' });
      }
      // A device revoked before keeps its own revocation.
      expect(await deviceRow(a, before)).toEqual(wasRevoked);
      // B: nothing changed, its device is still active.
      expect(await stateOf(b.tenantId)).toEqual(bBefore);
      expect((await deviceRow(b, theirs))?.revoked_at).toBeNull();
    } finally {
      expect((await allow(a)).status).toBe(200);
    }
  });

  it('T21B 8: the settings procedures without customize, and the settings writes in a support session, are FORBIDDEN and write nothing', async () => {
    const inputs: [string, unknown][] = [
      ['offline.settingsGet', undefined],
      ['offline.settingsSet', { allowed: true, maxDays: 5, roleIds: null }],
      ['offline.workingSetSet', { typeId: DEAL, filter: null, maxRows: 10 }],
      ['offline.workingSetRemove', { typeId: DEAL }],
    ];
    for (const [who, m] of [
      ['the viewer', viewer],
      ['the manageMembers-only member', manager],
    ] as const) {
      for (const [procedure, input] of inputs) {
        const r = await refused(() => call(a, m.session, procedure, input), 403, 'FORBIDDEN');
        expect(r.data.data?.reason, `${who}: ${procedure}`).toBeUndefined();
      }
    }
    // Support: the admin's own rights are held (the read answers), the three writes are refused.
    const support = await supportSession(app, admin.userId, a);
    expect((await call(a, support, 'offline.settingsGet')).status).toBe(200);
    for (const [procedure, input] of inputs.slice(1)) {
      await refused(() => call(a, support, procedure, input), 403, 'FORBIDDEN');
    }
    // Control: the admin, signed in as themselves, makes the same writes.
    for (const [procedure, input] of inputs) {
      const r = await asAdmin(a, procedure, input);
      expect(r.status, `${procedure}: ${JSON.stringify(r.data)}`).toBe(200);
    }
    expect(
      (await asAdmin(a, 'offline.settingsSet', { allowed: true, maxDays: 3, roleIds: null }))
        .status,
    ).toBe(200);
  });

  it('T21B grants: each of the nine procedures answers each caller as design 5.3 says', async () => {
    const callers = { admin, manager, viewer } as const;
    let viewerTarget = '';
    type Who = keyof typeof callers;
    type Row = {
      label: string;
      procedure: string;
      input: (who: Who) => Promise<unknown> | unknown;
      /** The status of each caller: `customize` is held by the admin alone, `manageMembers` also by the manager. */
      expected: Record<Who, number>;
    };
    const customize = { admin: 200, manager: 403, viewer: 403 };
    const everyone = { admin: 200, manager: 200, viewer: 200 };
    const rows: Row[] = [
      {
        label: 'settingsGet',
        procedure: 'offline.settingsGet',
        input: () => undefined,
        expected: customize,
      },
      {
        label: 'settingsSet',
        procedure: 'offline.settingsSet',
        input: () => ({ allowed: true, maxDays: 3, roleIds: null }),
        expected: customize,
      },
      {
        label: 'workingSetSet',
        procedure: 'offline.workingSetSet',
        input: () => ({ typeId: COMPANY, filter: null, maxRows: 5 }),
        expected: customize,
      },
      {
        label: 'workingSetRemove',
        procedure: 'offline.workingSetRemove',
        input: () => ({ typeId: COMPANY }),
        expected: customize,
      },
      { label: 'policy', procedure: 'offline.policy', input: () => undefined, expected: everyone },
      {
        label: 'enroll',
        procedure: 'offline.enroll',
        input: () => ({ label: 'Grants' }),
        expected: everyone,
      },
      {
        label: 'devices',
        procedure: 'offline.devices',
        input: () => undefined,
        expected: everyone,
      },
      {
        label: 'devicesAll',
        procedure: 'offline.devicesAll',
        input: () => undefined,
        expected: { admin: 200, manager: 200, viewer: 403 },
      },
      {
        label: 'deviceRevoke, own device',
        procedure: 'offline.deviceRevoke',
        input: async (who) => ({ deviceId: await seedDevice(a, callers[who].userId) }),
        expected: everyone,
      },
      {
        label: "deviceRevoke, another member's device",
        procedure: 'offline.deviceRevoke',
        input: async (who) => {
          const deviceId = await seedDevice(a, sales().userId);
          if (who === 'viewer') viewerTarget = deviceId;
          return { deviceId };
        },
        expected: { admin: 200, manager: 200, viewer: 404 },
      },
    ];
    expect(new Set(rows.map((r) => r.procedure)).size, 'the nine procedures').toBe(9);
    const actual: Record<string, Record<string, number>> = {};
    for (const row of rows) {
      actual[row.label] = {};
      for (const who of Object.keys(callers) as Who[]) {
        const input = await row.input(who);
        const send = () => call(a, callers[who].session, row.procedure, input);
        // A refused cell writes nothing in either tenant (tables, audit_log, outbox).
        const r = row.expected[who] >= 400 ? await leavingNothing(send) : await send();
        (actual[row.label] as Record<string, number>)[who] = r.status;
      }
    }
    expect(actual).toEqual(Object.fromEntries(rows.map((r) => [r.label, r.expected])));
    // The viewer's refused revoke left the other member's device active: the 404 is no revoke.
    expect((await deviceRow(a, viewerTarget))?.revoked_at).toBeNull();
  });
});
