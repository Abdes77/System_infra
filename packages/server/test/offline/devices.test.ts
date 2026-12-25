// Eligibility, enrolment, device lists and revocation (T21BS03, docs/design/part-21.md 2.4, 2.5,
// 4.2, 5.2 cases 2, 3, 4 and 6; SPEC Q21.19 to Q21.23, Q21.28): `offline.policy` answers each
// reason from the server's own state (a support session, a preview header, the tenant's consent,
// the member's roles) and lists only working sets of types the caller may read;
// `offline.enroll` refuses with `FORBIDDEN` and that reason, counts at most 10 active devices per
// user (also under parallel calls) and answers the window; `offline.devices` lists the caller's
// own devices, `offline.devicesAll` every device of the tenant for `manageMembers`;
// `offline.deviceRevoke` revokes the caller's own device or, with `manageMembers`, any device of
// the tenant, answers `NOT_FOUND` for everything else, and answers in a shut workspace. Every
// write is one audit row and one event; every refusal writes nothing.
import { BILLING_STAGES, type BillingStageName, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { COMPANY, crmWorkspace, DEAL, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  asMigrator,
  grantOffline,
  offlineAudits,
  offlineEvents,
  rpc,
  seedDevice,
  tenantRows,
} from './support.ts';

afterAll(removeSupportStaff);

const app = testApp();
/** The tenant most cases run in; offline use allowed for every member. */
let a: Workspace;
/** A second tenant with the feature: no settings row at first; its devices must stay untouched. */
let b: Workspace;
/** A tenant without the feature `offline.use`. */
let c: Workspace;

const DAY = 86_400_000;

interface Policy {
  eligible: boolean;
  reason: string | null;
  maxDays: number;
  workingSets: { typeId: string; filter: unknown; maxRows: number }[];
}
interface Device {
  id: string;
  userId?: string;
  label: string;
  createdAt: string;
  lastCheckAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}
interface Refusal {
  code: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}

type Session = { cookie: string };
const as = <T = unknown>(
  w: Workspace,
  session: Session,
  procedure: string,
  input?: unknown,
  extra: Record<string, string> = {},
) => rpc<T>(app, session, w.host, procedure, input, extra);
const admin = <T = unknown>(w: Workspace, procedure: string, input?: unknown) =>
  as<T>(w, w.members.admin.session, procedure, input);

const allow = (w: Workspace, roleIds: string[] | null = null, maxDays = 3) =>
  admin(w, 'offline.settingsSet', { allowed: true, maxDays, roleIds });

const deviceRows = (tenantId: string) =>
  tenantRows<{
    id: string;
    user_id: string;
    label: string;
    created_at: Date;
    revoked_at: Date | null;
    revoked_by: string | null;
    revoked_reason: string | null;
  }>(
    tenantId,
    `select id::text as id, user_id::text as user_id, label, created_at, revoked_at,
            revoked_by::text as revoked_by, revoked_reason
       from tenant.offline_devices order by created_at, id`,
  );
const activeOf = async (tenantId: string, userId: string) =>
  (await deviceRows(tenantId)).filter((r) => r.user_id === userId && r.revoked_at === null);

/** Everything a refused call must leave as it was. */
const snapshot = async (tenantId: string) => ({
  devices: await deviceRows(tenantId),
  audits: await offlineAudits(tenantId),
  events: await offlineEvents(tenantId),
});

/** Devices of `userId` created `minutesAgo` minutes ago each (revoked when the flag is set). */
async function seedAt(
  w: Workspace,
  userId: string,
  items: { minutesAgo: number; revoked?: boolean; id?: string }[],
): Promise<string[]> {
  const ids = items.map((item) => item.id ?? newId());
  await asMigrator(w.tenantId, async (query) => {
    for (const [i, item] of items.entries()) {
      await query(
        `insert into tenant.offline_devices
           (tenant_id, id, user_id, label, created_at, last_check_at, revoked_at, revoked_by,
            revoked_reason)
         values ($1, $2, $3, 'Seeded', now() - make_interval(mins => $4),
                 now() - make_interval(mins => $4),
                 case when $5 then now() else null end, case when $5 then $3::uuid end,
                 case when $5 then 'user' end)`,
        [w.tenantId, ids[i], userId, item.minutesAgo, item.revoked === true],
      );
    }
  });
  return ids;
}

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The non-payment stage of a tenant, through the overdue date (design part 1, 2.5). */
async function setStage(tenantId: string, stage: BillingStageName): Promise<void> {
  const back = { ok: null, past_due: 1, restricted: 15, shut: 31 }[stage];
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, $2, now())
     on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
    [tenantId, back === null ? null : new Date(Date.now() - back * DAY)],
  );
  expect((await platformApi().billing_stage(tenantId)).stage).toBe(stage);
}

beforeAll(async () => {
  [a, b, c] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await Promise.all([grantOffline(a.tenantId), grantOffline(b.tenantId)]);
  expect((await allow(a)).status).toBe(200);
}, 120_000);

describe('offline eligibility (T21B 4)', () => {
  /** `policy` answers the reason and `enroll` refuses with it, writing nothing. */
  async function refusedFor(
    w: Workspace,
    session: Session,
    reason: string,
    extra: Record<string, string> = {},
  ): Promise<void> {
    const policy = await as<Policy>(w, session, 'offline.policy', undefined, extra);
    expect(policy.status).toBe(200);
    expect(policy.data).toMatchObject({ eligible: false, reason });
    const before = await snapshot(w.tenantId);
    const r = await as<Refusal>(w, session, 'offline.enroll', { label: 'Laptop' }, extra);
    expect(r.status, JSON.stringify(r.data)).toBe(403);
    expect(r.data).toMatchObject({ code: 'FORBIDDEN', data: { reason } });
    expect(await snapshot(w.tenantId)).toEqual(before);
  }

  it('a member of a tenant that allows offline use for everyone is eligible', async () => {
    const r = await as<Policy>(a, a.members.viewer.session, 'offline.policy');
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ eligible: true, reason: null, maxDays: 3, workingSets: [] });
  });

  it('support: a support session is never eligible', async () => {
    const support = await supportSession(app, a.members.viewer.userId, a);
    await refusedFor(a, support, 'support');
  });

  it('preview: either value of the preview header, honoured or not', async () => {
    for (const value of ['1', 'live']) {
      for (const member of [a.members.admin, a.members.viewer]) {
        await refusedFor(a, member.session, 'preview', { [PREVIEW_HEADER]: value });
      }
    }
  });

  it('not_allowed: no settings row, then allowed false', async () => {
    expect(await tenantRows(b.tenantId, 'select 1 from tenant.offline_settings')).toEqual([]);
    await refusedFor(b, b.members.admin.session, 'not_allowed');
    expect(
      (await admin(b, 'offline.settingsSet', { allowed: false, maxDays: 3, roleIds: null })).status,
    ).toBe(200);
    await refusedFor(b, b.members.viewer.session, 'not_allowed');
    // An input that names nothing changes nothing: the reason comes from the server's state.
    const r = await as<Refusal>(b, b.members.viewer.session, 'offline.enroll', {
      label: 'Laptop',
      eligible: true,
    });
    expect(r.status).toBe(403);
    expect(r.data.data?.reason).toBe('not_allowed');
  });

  it('role: a member holding no role of the setting is refused; one holding it is eligible', async () => {
    expect((await allow(a, [ROLE_IDS.admin])).status).toBe(200);
    try {
      await refusedFor(a, a.members.viewer.session, 'role');
      const ok = await as<Policy>(a, a.members.admin.session, 'offline.policy');
      expect(ok.data).toMatchObject({ eligible: true, reason: null });
      // `[]`: nobody is eligible.
      expect((await allow(a, [])).status).toBe(200);
      await refusedFor(a, a.members.admin.session, 'role');
    } finally {
      expect((await allow(a)).status).toBe(200);
    }
  });

  it('T21B 6: policy lists the working sets of the types the caller may read, whatever eligible says', async () => {
    for (const typeId of [DEAL, COMPANY]) {
      const r = await admin(a, 'offline.workingSetSet', { typeId, filter: null, maxRows: 10 });
      expect(r.status).toBe(200);
    }
    const all = await as<Policy>(a, a.members.admin.session, 'offline.policy');
    expect(all.data.workingSets.map((ws) => ws.typeId).sort()).toEqual([COMPANY, DEAL].sort());
    // `limited` reads deals only.
    const limited = await as<Policy>(a, a.members.limited.session, 'offline.policy');
    expect(limited.data.eligible).toBe(true);
    expect(limited.data.workingSets).toEqual([{ typeId: DEAL, filter: null, maxRows: 10 }]);
    // Not eligible (a support session of the same member): still only the readable types.
    const support = await supportSession(app, a.members.limited.userId, a);
    const refused = await as<Policy>(a, support, 'offline.policy');
    expect(refused.data).toMatchObject({ eligible: false, reason: 'support' });
    expect(refused.data.workingSets.map((ws) => ws.typeId)).toEqual([DEAL]);
    for (const typeId of [DEAL, COMPANY]) {
      expect((await admin(a, 'offline.workingSetRemove', { typeId })).status).toBe(200);
    }
  });
});

describe('offline enrolment', () => {
  it('enrols a device with a trimmed label: one row, one audit row, one event, the window', async () => {
    expect((await allow(a, null, 5)).status).toBe(200);
    const before = await snapshot(a.tenantId);
    const r = await as<{ deviceId: string; until: string; maxDays: number }>(
      a,
      a.members.viewer.session,
      'offline.enroll',
      { label: '  Chrome on Android  ' },
    );
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.maxDays).toBe(5);
    const row = (await deviceRows(a.tenantId)).find((d) => d.id === r.data.deviceId);
    expect(row).toMatchObject({
      user_id: a.members.viewer.userId,
      label: 'Chrome on Android',
      revoked_at: null,
    });
    expect(r.data.until).toBe(
      new Date(new Date(row?.created_at ?? 0).getTime() + 5 * DAY).toISOString(),
    );
    const audits = (await offlineAudits(a.tenantId)).slice(before.audits.length);
    expect(
      audits.map(({ action, detail, actor_user_id }) => ({ action, detail, actor_user_id })),
    ).toEqual([
      {
        action: 'offline.device_enroll',
        detail: { deviceId: r.data.deviceId, label: 'Chrome on Android' },
        actor_user_id: a.members.viewer.userId,
      },
    ]);
    expect((await offlineEvents(a.tenantId)).slice(before.events.length)).toEqual([
      {
        topic: 'offline.device_enrolled',
        payload: { deviceId: r.data.deviceId, userId: a.members.viewer.userId },
      },
    ]);
    expect((await allow(a)).status).toBe(200);
  });

  it('refuses an empty or too long label with VALIDATION and writes nothing', async () => {
    const before = await snapshot(a.tenantId);
    for (const [label, code] of [
      ['   ', 'required'],
      ['', 'required'],
      ['x'.repeat(81), 'too_long'],
    ] as const) {
      const r = await as<Refusal>(a, a.members.viewer.session, 'offline.enroll', { label });
      expect(r.status).toBe(422);
      expect(r.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'label', code }] },
      });
    }
    expect(await snapshot(a.tenantId)).toEqual(before);
    // 80 characters, the spaces around them aside, are accepted.
    const ok = await as(a, a.members.viewer.session, 'offline.enroll', {
      label: ` ${'é'.repeat(80)} `,
    });
    expect(ok.status).toBe(200);
  });

  it('counts at most 10 active devices per user; a revoked one is not counted', async () => {
    const sales = a.members.sales.userId;
    for (let i = 0; i < 9; i++) await seedDevice(a, sales);
    await seedDevice(a, sales, 'user');
    const tenth = await as(a, a.members.sales.session, 'offline.enroll', { label: 'Tenth' });
    expect(tenth.status).toBe(200);
    expect(await activeOf(a.tenantId, sales)).toHaveLength(10);
    const before = await snapshot(a.tenantId);
    const eleventh = await as<Refusal>(a, a.members.sales.session, 'offline.enroll', {
      label: 'Eleventh',
    });
    expect(eleventh.status).toBe(422);
    expect(eleventh.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: '', code: 'too_many_devices' }] },
    });
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('parallel enrolments of a user with nine active devices leave ten', async () => {
    const mover = a.members.limited.userId;
    for (let i = 0; i < 9; i++) await seedDevice(a, mover);
    const audits = (await offlineAudits(a.tenantId)).length;
    const answers = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        as<Refusal>(a, a.members.limited.session, 'offline.enroll', { label: `Parallel ${i}` }),
      ),
    );
    expect(answers.map((r) => r.status).sort()).toEqual([200, 422, 422, 422, 422, 422]);
    expect(await activeOf(a.tenantId, mover)).toHaveLength(10);
    expect((await offlineAudits(a.tenantId)).length).toBe(audits + 1);
  });
});

describe('offline device lists (T21B 3)', () => {
  it('devices lists only the caller own devices, active first, then newest first', async () => {
    const mover = a.mover;
    const [oldActive, newRevoked, newActive, midRevoked] = await seedAt(a, mover.userId, [
      { minutesAgo: 30 },
      { minutesAgo: 1, revoked: true },
      { minutesAgo: 5 },
      { minutesAgo: 10, revoked: true },
    ]);
    const r = await as<{ devices: Device[] }>(a, mover.session, 'offline.devices');
    expect(r.status).toBe(200);
    expect(r.data.devices.map((d) => d.id)).toEqual([newActive, oldActive, newRevoked, midRevoked]);
    const [first] = r.data.devices;
    expect(first).toEqual({
      id: newActive,
      label: 'Seeded',
      createdAt: expect.any(String),
      lastCheckAt: expect.any(String),
      revokedAt: null,
      revokedReason: null,
    });
    expect(Object.keys(first ?? {})).not.toContain('userId');
    expect(r.data.devices[2]).toMatchObject({
      revokedReason: 'user',
      revokedAt: expect.any(String),
    });
    // The viewer sees none of them.
    const viewer = await as<{ devices: Device[] }>(a, a.members.viewer.session, 'offline.devices');
    expect(viewer.data.devices.length).toBeGreaterThan(0);
    for (const d of viewer.data.devices) {
      expect([oldActive, newRevoked, newActive, midRevoked]).not.toContain(d.id);
    }
    const mine = new Set(
      (await deviceRows(a.tenantId))
        .filter((d) => d.user_id === a.members.viewer.userId)
        .map((d) => d.id),
    );
    expect(new Set(viewer.data.devices.map((d) => d.id))).toEqual(mine);
  });

  it('devicesAll: FORBIDDEN without manageMembers; with it every device of the tenant and of no other', async () => {
    const other = await seedDevice(b, b.members.admin.userId);
    const refused = await as<Refusal>(a, a.members.viewer.session, 'offline.devicesAll');
    expect(refused.status).toBe(403);
    expect(refused.data.code).toBe('FORBIDDEN');
    const r = await admin<{ devices: Device[] }>(a, 'offline.devicesAll');
    expect(r.status).toBe(200);
    const rows = await deviceRows(a.tenantId);
    expect(r.data.devices.map((d) => d.id).sort()).toEqual(rows.map((d) => d.id).sort());
    expect(r.data.devices.map((d) => d.id)).not.toContain(other);
    for (const d of r.data.devices) {
      expect(d.userId).toBe(rows.find((row) => row.id === d.id)?.user_id);
    }
    // Active first, then newest first, then the id.
    const key = (d: Device) => [d.revokedAt === null ? 0 : 1, -Date.parse(d.createdAt)] as const;
    for (let i = 1; i < r.data.devices.length; i++) {
      const [p, q] = [key(r.data.devices[i - 1] as Device), key(r.data.devices[i] as Device)];
      expect(p[0] < q[0] || (p[0] === q[0] && p[1] <= q[1])).toBe(true);
    }
  });

  it('answers at most 500 devices', async () => {
    const userId = b.members.sales.userId;
    const active = await seedDevice(b, b.members.viewer.userId);
    await asMigrator(b.tenantId, async (query) => {
      await query(
        `insert into tenant.offline_devices
           (tenant_id, id, user_id, label, created_at, revoked_at, revoked_reason)
         select $1, gen_random_uuid(), $2, 'Bulk', now() - make_interval(mins => n),
                now(), 'user'
           from generate_series(1, 501) n`,
        [b.tenantId, userId],
      );
    });
    const mine = await as<{ devices: Device[] }>(b, b.members.sales.session, 'offline.devices');
    expect(mine.data.devices).toHaveLength(500);
    const all = await admin<{ devices: Device[] }>(b, 'offline.devicesAll');
    expect(all.data.devices).toHaveLength(500);
    // Active devices come first, whatever their age.
    const firstRevoked = all.data.devices.findIndex((d) => d.revokedAt !== null);
    expect(all.data.devices.slice(0, firstRevoked).map((d) => d.id)).toContain(active);
    expect(all.data.devices.slice(firstRevoked).every((d) => d.revokedAt !== null)).toBe(true);
  });
});

describe('offline revocation (T21B 2)', () => {
  const revokeAudits = async (tenantId: string, deviceId: string) =>
    (await offlineAudits(tenantId)).filter(
      (r) =>
        r.action === 'offline.device_revoke' &&
        (r.detail as { deviceId?: string }).deviceId === deviceId,
    );
  const revokeEvents = async (tenantId: string, deviceId: string) =>
    (await offlineEvents(tenantId)).filter(
      (r) =>
        r.topic === 'offline.device_revoked' &&
        (r.payload as { deviceId?: string }).deviceId === deviceId,
    );

  it('the caller own device: reason user, one audit row and one event; twice gives the first revokedAt', async () => {
    const viewer = a.members.viewer;
    const id = await seedDevice(a, viewer.userId);
    const r = await as<{ id: string; revokedAt: string }>(
      a,
      viewer.session,
      'offline.deviceRevoke',
      {
        deviceId: id,
      },
    );
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ id, revokedAt: expect.any(String) });
    const row = (await deviceRows(a.tenantId)).find((d) => d.id === id);
    expect(row).toMatchObject({ revoked_by: viewer.userId, revoked_reason: 'user' });
    expect(new Date(row?.revoked_at ?? 0).toISOString()).toBe(r.data.revokedAt);
    const detail = { deviceId: id, userId: viewer.userId, reason: 'user' };
    expect((await revokeAudits(a.tenantId, id)).map((x) => x.detail)).toEqual([detail]);
    expect((await revokeEvents(a.tenantId, id)).map((x) => x.payload)).toEqual([detail]);

    const before = await snapshot(a.tenantId);
    const again = await as(a, viewer.session, 'offline.deviceRevoke', { deviceId: id });
    expect(again).toEqual(r);
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('two revocations at once: both answer the stored revokedAt, one audit row', async () => {
    const viewer = a.members.viewer;
    const id = await seedDevice(a, viewer.userId);
    const answers = await Promise.all(
      [viewer.session, a.members.admin.session].map((s) =>
        as<{ id: string; revokedAt: string }>(a, s, 'offline.deviceRevoke', { deviceId: id }),
      ),
    );
    expect(answers.map((x) => x.status)).toEqual([200, 200]);
    expect(answers[0]?.data).toEqual(answers[1]?.data);
    expect(await revokeAudits(a.tenantId, id)).toHaveLength(1);
    expect(await revokeEvents(a.tenantId, id)).toHaveLength(1);
  });

  it("another member's device with manageMembers: reason admin; the admin's own: reason user", async () => {
    const theirs = await seedDevice(a, a.members.sales.userId);
    const r = await admin(a, 'offline.deviceRevoke', { deviceId: theirs });
    expect(r.status).toBe(200);
    expect((await deviceRows(a.tenantId)).find((d) => d.id === theirs)).toMatchObject({
      revoked_by: a.members.admin.userId,
      revoked_reason: 'admin',
    });
    const detail = { deviceId: theirs, userId: a.members.sales.userId, reason: 'admin' };
    expect((await revokeAudits(a.tenantId, theirs)).map((x) => x.detail)).toEqual([detail]);
    expect((await revokeEvents(a.tenantId, theirs)).map((x) => x.payload)).toEqual([detail]);

    const own = await seedDevice(a, a.members.admin.userId);
    expect((await admin(a, 'offline.deviceRevoke', { deviceId: own })).status).toBe(200);
    expect((await deviceRows(a.tenantId)).find((d) => d.id === own)?.revoked_reason).toBe('user');
  });

  it("NOT_FOUND, nothing written: another member's device without the grant, another tenant's, unknown and malformed ids", async () => {
    const theirs = await seedDevice(a, a.members.sales.userId);
    const otherTenant = await seedDevice(b, b.members.admin.userId);
    const beforeA = await snapshot(a.tenantId);
    const beforeB = await snapshot(b.tenantId);
    const cases: [Session, string][] = [
      [a.members.viewer.session, theirs],
      [a.members.admin.session, otherTenant],
      [a.members.viewer.session, otherTenant],
      [a.members.admin.session, newId()],
      [a.members.admin.session, 'not-a-device'],
      [a.members.admin.session, ''],
    ];
    for (const [session, deviceId] of cases) {
      const r = await as<Refusal>(a, session, 'offline.deviceRevoke', { deviceId });
      expect(r.status, deviceId).toBe(404);
      expect(r.data.code).toBe('NOT_FOUND');
      expect(JSON.stringify(r.data)).not.toContain(b.members.admin.userId);
    }
    expect(await snapshot(a.tenantId)).toEqual(beforeA);
    expect(await snapshot(b.tenantId)).toEqual(beforeB);
  });

  it('a support session revokes as the user it acts for', async () => {
    const viewer = a.members.viewer;
    const id = await seedDevice(a, viewer.userId);
    const theirs = await seedDevice(a, a.members.sales.userId);
    const support = await supportSession(app, viewer.userId, a);
    expect((await as(a, support, 'offline.deviceRevoke', { deviceId: theirs })).status).toBe(404);
    expect((await as(a, support, 'offline.deviceRevoke', { deviceId: id })).status).toBe(200);
    expect((await deviceRows(a.tenantId)).find((d) => d.id === id)).toMatchObject({
      revoked_by: viewer.userId,
      revoked_reason: 'user',
    });
    const [audit] = await tenantRows<{ actor_user_id: string; actor_staff_id: string | null }>(
      a.tenantId,
      `select actor_user_id::text as actor_user_id, actor_staff_id::text as actor_staff_id
         from tenant.audit_log where action = 'offline.device_revoke' and detail->>'deviceId' = $1`,
      [id],
    );
    expect(audit?.actor_user_id).toBe(viewer.userId);
    expect(audit?.actor_staff_id).toEqual(expect.any(String));
  });

  it('answers in a shut and a read-only workspace while settingsSet is refused', async () => {
    expect(BILLING_STAGES).toContain('shut');
    const viewer = a.members.viewer;
    try {
      for (const [stage, code] of [
        ['shut', 'TENANT_LOCKED'],
        ['restricted', 'TENANT_READ_ONLY'],
      ] as const) {
        await setStage(a.tenantId, stage);
        // A new app: the request path keeps a tenant's stage for 30 s.
        const fresh = testApp();
        const id = await seedDevice(a, viewer.userId);
        const r = await rpc<{ id: string }>(fresh, viewer.session, a.host, 'offline.deviceRevoke', {
          deviceId: id,
        });
        expect(r.status, stage).toBe(200);
        expect(r.data.id).toBe(id);
        const set = await rpc<Refusal>(
          fresh,
          a.members.admin.session,
          a.host,
          'offline.settingsSet',
          { allowed: true, maxDays: 3, roleIds: null },
        );
        expect(set.status, stage).toBe(402);
        expect(set.data.code).toBe(code);
      }
    } finally {
      await setStage(a.tenantId, 'ok');
    }
  });
});

describe('offline member procedures without the feature or a session', () => {
  it('a tenant without offline.use answers NOT_FOUND; no session is 401', async () => {
    for (const [procedure, input] of [
      ['offline.policy', undefined],
      ['offline.enroll', { label: 'x' }],
      ['offline.devices', undefined],
      ['offline.devicesAll', undefined],
      ['offline.deviceRevoke', { deviceId: newId() }],
    ] as const) {
      expect((await admin(c, procedure, input)).status, procedure).toBe(404);
      expect((await rpc(app, null, a.host, procedure, input)).status, procedure).toBe(401);
    }
  });
});
