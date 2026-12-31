// `offline.check` (T21CS01, docs/design/part-21.md 2.4, 2.6, 2.16, 4.3, 5.2 cases T21C 1 to 4;
// SPEC Q21.30 to Q21.32, Q21.51): the re-check of an enrolled device. The device row must be the
// caller's (tenant and user), else `unknown`; a revoked device answers its reason, an ineligible
// member the reason of eligibility (now also `device_memory`: no `device.copy`, or the tenant's
// device mode `memory`); only an `active` grant checks items, by the one check `device.open` runs
// (`checkItems`: ids only through `getMany` of the caller's own store, counted here), and answers a
// new window. A check is recorded on the device row at most once a day and never while the tenant
// is read-only. An admin's revocation writes a change-feed subject row for the device's user.
import { BILLING_STAGES, type BillingStageName, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  ROLE_NAMES,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  asMigrator,
  grantOffline,
  OFFLINE_FEATURE,
  offlineAudits,
  rpc,
  seedDevice,
  tenantRows,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

// Every record store the request path builds is the real one, with its `getMany` counted: the
// type and the ids of each call. With `fail` set, `getMany` throws an error that names its ids.
const calls = vi.hoisted(() => ({
  getMany: [] as { typeId: string; ids: string[] }[],
  fail: false,
}));
vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/records')>();
  return {
    ...real,
    createRecordStore: (...args: Parameters<typeof real.createRecordStore>) => {
      const store = real.createRecordStore(...args);
      const getMany = store.getMany.bind(store);
      vi.spyOn(store, 'getMany').mockImplementation(async (typeId, ids) => {
        calls.getMany.push({ typeId, ids: [...ids] });
        if (calls.fail) throw new Error(`getMany failed for ${typeId}: ${ids.join(', ')}`);
        return getMany(typeId, ids);
      });
      return store;
    },
  };
});

interface Row {
  id: string;
  typeId: string;
  version: number;
  values: Record<string, unknown>;
}
interface Checked {
  grant: { state: string; reason: string | null; until: string | null; maxDays: number };
  permissionsVersion: number;
  configVersion: number;
  types: { typeId: string; digest: string; offDevice: string[] }[];
  same: { typeId: string; ids: string[] }[];
  changed: Row[];
  checkedAt: string;
}
interface Refusal {
  code: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}
type Item = { typeId: string; id: string; version: number };
type Session = { cookie: string };

// Role assignments are read again on every request, so a changed role counts at once.
const reported: string[] = [];
const app = testApp({
  roles: createRoleCache({ ttlMs: 0 }),
  reportError: (error) => {
    reported.push(error instanceof Error ? `${error.message}\n${error.stack}` : String(error));
  },
});
/** Offline use allowed for every member, with the device copy. */
let a: Workspace;
/** A second tenant like `a`: its ids must never come back to `a`'s members. */
let b: Workspace;
/** Offline use allowed, but no feature `device.copy`. */
let c: Workspace;

const DAY = 86_400_000;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const seedActor = { userId: null, staffId: null, requestId: 'offline-check-test' };

const as = <T = unknown>(
  w: Workspace,
  session: Session,
  procedure: string,
  input?: unknown,
  extra: Record<string, string> = {},
) => rpc<T>(app, session, w.host, procedure, input, extra);

const allow = async (w: Workspace, roleIds: string[] | null = null, maxDays = 3) => {
  const r = await as(w, w.members.admin.session, 'offline.settingsSet', {
    allowed: true,
    maxDays,
    roleIds,
  });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
};

const check = (
  w: Workspace,
  session: Session,
  deviceId: string,
  items: Item[] = [],
  extra: Record<string, string> = {},
) => as<Checked>(w, session, 'offline.check', { deviceId, items }, extra);

/** `offline.check` that must answer 200. */
async function checked(
  w: Workspace,
  session: Session,
  deviceId: string,
  items: Item[] = [],
  extra: Record<string, string> = {},
): Promise<Checked> {
  const r = await check(w, session, deviceId, items, extra);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data;
}

const money = (amount: number) => ({ amount, currency: 'EUR' });
const deal = (name: string) => ({ [NAME]: name, [STAGE]: 'lead', [AMOUNT]: money(1000) });

async function create(m: Member, w: Workspace, typeId: string, values: object): Promise<Row> {
  const r = await as<Row>(w, m.session, 'records.create', { typeId, values });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data;
}
const deals = (w: Workspace, count: number, prefix: string) =>
  Promise.all(
    Array.from({ length: count }, (_, n) =>
      create(w.members.admin, w, DEAL, deal(`${prefix} ${n}`)),
    ),
  );

const itemOf = (row: Row, version = row.version): Item => ({
  typeId: row.typeId,
  id: row.id,
  version,
});
const sameIds = (o: Checked, typeId: string) => o.same.find((s) => s.typeId === typeId)?.ids ?? [];
const allIds = (o: Checked) => [...o.same.flatMap((s) => s.ids), ...o.changed.map((r) => r.id)];

/** A grant that is not active: no type, id, row or digest, and no window. */
function expectNothingChecked(o: Checked, state: string, reason: string | null): void {
  expect(o.grant).toEqual({ state, reason, until: null, maxDays: expect.any(Number) });
  expect(o.types).toEqual([]);
  expect(o.same).toEqual([]);
  expect(o.changed).toEqual([]);
  expect(calls.getMany).toEqual([]);
}

const deviceRow = async (w: Workspace, id: string) =>
  (
    await tenantRows<{ last_check_at: Date }>(
      w.tenantId,
      'select last_check_at from tenant.offline_devices where id = $1',
      [id],
    )
  )[0];

/** Moves the device's last recorded check back by `hours` hours. */
const seenAgo = (w: Workspace, id: string, hours: number) =>
  asMigrator(w.tenantId, async (query) => {
    await query(
      `update tenant.offline_devices set last_check_at = now() - make_interval(hours => $2)
        where tenant_id = $1 and id = $3`,
      [w.tenantId, hours, id],
    );
  });

const seenAudits = async (w: Workspace) =>
  (await offlineAudits(w.tenantId)).filter((r) => r.action === 'offline.device_seen');

const subjectRows = (w: Workspace) =>
  tenantRows<{ subject: string; user_id: string | null }>(
    w.tenantId,
    `select subject, user_id::text as user_id from tenant.change_log
      where subject = 'offline.device' order by id`,
  );

/** The non-payment stage of a tenant, through the overdue date (design part 1, 2.5). */
async function setStage(tenantId: string, stage: BillingStageName): Promise<void> {
  expect(BILLING_STAGES).toContain(stage);
  const back = { ok: null, past_due: 1, restricted: 15, shut: 31 }[stage];
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [tenantId, back === null ? null : new Date(Date.now() - back * DAY)],
    ),
  );
  expect((await platformApi().billing_stage(tenantId)).stage).toBe(stage);
}

beforeAll(async () => {
  [a, b, c] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await Promise.all([
    grantOffline(a.tenantId),
    grantOffline(b.tenantId),
    grantOffline(c.tenantId, [OFFLINE_FEATURE]),
  ]);
  await Promise.all([allow(a), allow(b), allow(c)]);
  // The mover starts as an admin; case 3 takes that away.
  await setUserRoles(a.db, seedActor, a.mover.userId, [ROLE_IDS.admin]);
}, 120_000);

afterEach(() => {
  calls.getMany = [];
  calls.fail = false;
});

describe('offline.check: the device row and the rows it holds', () => {
  it('T21C 1: a device id of another user, of another tenant, or unknown is `unknown`; no item is checked', async () => {
    const viewer = a.members.viewer;
    const own = await seedDevice(a, viewer.userId);
    const othersUser = await seedDevice(a, a.members.admin.userId);
    const othersTenant = await seedDevice(b, b.members.viewer.userId);
    const [row] = (await deals(a, 1, 'T21C 1')) as [Row];
    for (const deviceId of [othersUser, othersTenant, newId(), 'not-a-device']) {
      calls.getMany = [];
      expectNothingChecked(
        await checked(a, viewer.session, deviceId, [itemOf(row, 0)]),
        'unknown',
        null,
      );
    }
    // Control: the caller's own device in the same tenant checks the same item.
    calls.getMany = [];
    const o = await checked(a, viewer.session, own, [itemOf(row, 0)]);
    expect(o.grant.state).toBe('active');
    expect(o.changed.map((r) => r.id)).toEqual([row.id]);
    expect(calls.getMany).toEqual([{ typeId: DEAL, ids: [row.id] }]);
    // Nothing of the other devices was written.
    expect(await seenAudits(a)).toEqual([]);
  });

  it('T21C 2: ids of tenant B and ids the caller may not read are in neither list', async () => {
    const limited = a.members.limited;
    const device = await seedDevice(a, limited.userId);
    const [mine] = (await deals(a, 1, 'T21C 2 A')) as [Row];
    const [theirs] = (await deals(b, 1, 'T21C 2 B')) as [Row];
    const company = await create(a.members.admin, a, COMPANY, { [COMPANY_NAME]: 'T21C 2 Co' });
    const o = await checked(a, limited.session, device, [
      itemOf(theirs, 0),
      itemOf(theirs),
      itemOf(company, 0),
      itemOf(company),
      itemOf(mine, 0),
    ]);
    expect(o.grant.state).toBe('active');
    expect(allIds(o)).toEqual([mine.id]);
    // The limited role reads deals only: companies are no type of the answer and never asked for.
    expect(o.types.map((t) => t.typeId)).toEqual([DEAL]);
    expect(calls.getMany.map((call) => call.typeId)).toEqual([DEAL]);
    expect(JSON.stringify(o)).not.toContain(theirs.id);
    expect(JSON.stringify(o)).not.toContain(company.id);
  });

  it('T21C 3: a field hidden after the row was stored changes the digest; changed rows lack it', async () => {
    const mover = a.mover;
    const device = await seedDevice(a, mover.userId);
    const [kept, updated] = (await deals(a, 2, 'T21C 3')) as [Row, Row];
    const before = await checked(a, mover.session, device, [itemOf(kept), itemOf(updated)]);
    expect(sameIds(before, DEAL)).toEqual([kept.id, updated.id]);
    const digest = before.types.find((t) => t.typeId === DEAL)?.digest;

    const changed = await as<Row>(a, a.members.admin.session, 'records.update', {
      typeId: DEAL,
      id: updated.id,
      expectedVersion: updated.version,
      values: { [NAME]: 'T21C 3, changed' },
    });
    expect(changed.status, JSON.stringify(changed.data)).toBe(200);
    // The amount is hidden from the mover from now on.
    await setUserRoles(a.db, seedActor, mover.userId, [LIMITED_ROLE]);
    const o = await checked(a, mover.session, device, [itemOf(kept), itemOf(updated)]);
    const now = o.types.find((t) => t.typeId === DEAL)?.digest;
    expect(now).toMatch(/^[0-9a-f]{16}$/);
    expect(now).not.toBe(digest);
    expect(sameIds(o, DEAL)).toEqual([kept.id]);
    expect(o.changed.map((r) => r.id)).toEqual([updated.id]);
    expect(o.changed[0]?.values[NAME]).toBe('T21C 3, changed');
    expect(o.changed[0]?.values).not.toHaveProperty(AMOUNT);
    // A row asked for by version 0 lacks it too.
    const read = await checked(a, mover.session, device, [itemOf(kept, 0)]);
    expect(read.changed.map((r) => r.id)).toEqual([kept.id]);
    expect(JSON.stringify(read.changed)).not.toContain(AMOUNT);
  });

  it('T21C 4: revoked, disallowed, role left, mode memory, no device.copy, support, preview: no item checked, the state says why', async () => {
    const viewer = a.members.viewer;
    const [row] = (await deals(a, 1, 'T21C 4')) as [Row];
    const items = [itemOf(row, 0), itemOf(row)];
    const expectRefused = async (
      w: Workspace,
      session: Session,
      deviceId: string,
      state: string,
      reason: string,
      extra: Record<string, string> = {},
    ) => {
      calls.getMany = [];
      const r = await check(w, session, deviceId, items, extra);
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      expectNothingChecked(r.data, state, reason);
    };

    // Revoked by the user and by an admin.
    await expectRefused(
      a,
      viewer.session,
      await seedDevice(a, viewer.userId, 'user'),
      'revoked',
      'user',
    );
    await expectRefused(
      a,
      viewer.session,
      await seedDevice(a, viewer.userId, 'admin'),
      'revoked',
      'admin',
    );

    // A tenant that disallowed offline use: its active devices were revoked (`settings`); a
    // device still active (written before) is not eligible.
    const bViewer = b.members.viewer;
    const revokedBySettings = await seedDevice(b, bViewer.userId);
    const off = await as(b, b.members.admin.session, 'offline.settingsSet', {
      allowed: false,
      maxDays: 3,
      roleIds: null,
    });
    expect(off.status).toBe(200);
    try {
      await expectRefused(b, bViewer.session, revokedBySettings, 'revoked', 'settings');
      await expectRefused(
        b,
        bViewer.session,
        await seedDevice(b, bViewer.userId),
        'not_eligible',
        'not_allowed',
      );
    } finally {
      await allow(b);
    }

    const device = await seedDevice(a, viewer.userId);
    // A role that left `role_ids`.
    await allow(a, [ROLE_IDS.admin]);
    try {
      await expectRefused(a, viewer.session, device, 'not_eligible', 'role');
    } finally {
      await allow(a);
    }

    // The tenant's device mode `memory`.
    const memory = await as(a, a.members.admin.session, 'device.settingsSet', { mode: 'memory' });
    expect(memory.status).toBe(200);
    try {
      await expectRefused(a, viewer.session, device, 'not_eligible', 'device_memory');
    } finally {
      await as(a, a.members.admin.session, 'device.settingsSet', { mode: 'device' });
    }

    // A tenant without `device.copy`: `offline.policy` and `offline.enroll` say so too.
    const cViewer = c.members.viewer;
    await expectRefused(
      c,
      cViewer.session,
      await seedDevice(c, cViewer.userId),
      'not_eligible',
      'device_memory',
    );
    const policy = await as<{ eligible: boolean; reason: string }>(
      c,
      cViewer.session,
      'offline.policy',
    );
    expect(policy.data).toMatchObject({ eligible: false, reason: 'device_memory' });
    const enroll = await as<Refusal>(c, cViewer.session, 'offline.enroll', { label: 'Laptop' });
    expect(enroll.status).toBe(403);
    expect(enroll.data).toMatchObject({ code: 'FORBIDDEN', data: { reason: 'device_memory' } });

    // A support session acting as the viewer, and a preview request.
    const support = await supportSession(app, viewer.userId, a);
    await expectRefused(a, support, device, 'not_eligible', 'support');
    for (const value of ['1', 'live']) {
      await expectRefused(a, viewer.session, device, 'not_eligible', 'preview', {
        [PREVIEW_HEADER]: value,
      });
    }
    // Control: the same device and items, eligible again.
    calls.getMany = [];
    const o = await checked(a, viewer.session, device, items);
    expect(o.grant.state).toBe('active');
    expect(o.changed.map((r) => r.id)).toEqual([row.id]);
  });

  it('T21C grants: every member role may call it', async () => {
    for (const member of [...ROLE_NAMES.map((name) => a.members[name]), a.mover]) {
      const device = await seedDevice(a, member.userId);
      const o = await checked(a, member.session, device);
      expect(o.grant.state, member.role).toBe('active');
    }
  });
});

describe('offline.check: the answer', () => {
  it('version 0 answers the readable row; the stored version answers `same`', async () => {
    const viewer = a.members.viewer;
    const device = await seedDevice(a, viewer.userId);
    const [first, second] = (await deals(a, 2, 'Version')) as [Row, Row];
    const o = await checked(a, viewer.session, device, [itemOf(first, 0), itemOf(second)]);
    expect(o.changed).toHaveLength(1);
    expect(o.changed[0]).toMatchObject({ id: first.id, typeId: DEAL, version: first.version });
    expect(o.changed[0]?.values[NAME]).toBe('Version 0');
    expect(sameIds(o, DEAL)).toEqual([second.id]);
    // An id listed twice with two versions is never `same`.
    const twice = await checked(a, viewer.session, device, [itemOf(second), itemOf(second, 0)]);
    expect(twice.same).toEqual([]);
    expect(twice.changed.map((r) => r.id)).toEqual([second.id]);
    // The versions of `me.get`.
    const me = await as<{ permissionsVersion: number; configVersion: number }>(
      a,
      viewer.session,
      'me.get',
    );
    expect(o.permissionsVersion).toBe(me.data.permissionsVersion);
    expect(o.configVersion).toBe(me.data.configVersion);
  });

  it('an empty list renews the window: until is now plus maxDays days', async () => {
    const viewer = a.members.viewer;
    const device = await seedDevice(a, viewer.userId);
    await allow(a, null, 5);
    try {
      const start = Date.now();
      const o = await checked(a, viewer.session, device, []);
      const end = Date.now();
      expect(o.grant).toMatchObject({ state: 'active', reason: null, maxDays: 5 });
      const until = Date.parse(o.grant.until as string);
      expect(until).toBeGreaterThanOrEqual(start + 5 * DAY);
      expect(until).toBeLessThanOrEqual(end + 5 * DAY);
      expect(until - Date.parse(o.checkedAt)).toBe(5 * DAY);
      expect(o.same).toEqual([]);
      expect(o.changed).toEqual([]);
      expect(o.types.map((t) => t.typeId)).toContain(DEAL);
      expect(calls.getMany).toEqual([]);
    } finally {
      await allow(a);
    }
  });

  it('501 items or 21 types are too_many_items; 500 items of 20 types are not', async () => {
    const viewer = a.members.viewer;
    const device = await seedDevice(a, viewer.userId);
    const many = (count: number, types: number) =>
      Array.from({ length: count }, (_, n) => ({
        typeId: n < types - 1 ? newId() : DEAL,
        id: newId(),
        version: 1,
      }));
    for (const items of [many(501, 1), many(21, 21)]) {
      const r = await check(a, viewer.session, device, items);
      expect(r.status).toBe(422);
      expect(r.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'items', code: 'too_many_items' }] },
      });
    }
    expect(calls.getMany).toEqual([]);
    const ok = await checked(a, viewer.session, device, many(500, 20));
    expect(ok.same).toEqual([]);
    expect(ok.changed).toEqual([]);
    // Only the readable type is asked for, in slices.
    expect(new Set(calls.getMany.map((call) => call.typeId))).toEqual(new Set([DEAL]));
    expect(calls.getMany.reduce((n, call) => n + call.ids.length, 0)).toBe(481);
  });

  it('a failing store check answers 500 naming no id', async () => {
    const viewer = a.members.viewer;
    const device = await seedDevice(a, viewer.userId);
    const [row] = (await deals(a, 1, 'Failing')) as [Row];
    reported.length = 0;
    calls.fail = true;
    const r = await check(a, viewer.session, device, [itemOf(row, 0)]);
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.data)).not.toContain(row.id);
    expect(reported.join('\n')).not.toContain(row.id);
  });

  it('cache-control is no-store, also on a refusal', async () => {
    const viewer = a.members.viewer;
    const device = await seedDevice(a, viewer.userId);
    /** The answer's status and `cache-control` header, as the browser sends the call. */
    const headersOf = async (items: Item[]) => {
      const res = await app.fetch(
        new Request(`https://${a.host}/api/rpc/offline/check`, {
          method: 'POST',
          headers: {
            origin: `https://${a.host}`,
            'content-type': 'application/json',
            cookie: viewer.session.cookie,
          },
          body: JSON.stringify({ json: { deviceId: device, items } }),
        }),
      );
      await res.text();
      return { status: res.status, cacheControl: res.headers.get('cache-control') };
    };
    expect(await headersOf([])).toEqual({ status: 200, cacheControl: 'no-store' });
    const tooMany = Array.from({ length: 501 }, () => ({ typeId: DEAL, id: newId(), version: 0 }));
    expect(await headersOf(tooMany)).toEqual({ status: 422, cacheControl: 'no-store' });
  });
});

describe('offline.check: the record of the check', () => {
  it('last_check_at and one offline.device_seen row at most once per 24 hours', async () => {
    const viewer = a.members.viewer;
    const device = await seedDevice(a, viewer.userId);
    const before = await seenAudits(a);
    // Recorded at enrolment: a check within the day writes nothing.
    const enrolled = (await deviceRow(a, device))?.last_check_at;
    await checked(a, viewer.session, device);
    expect((await deviceRow(a, device))?.last_check_at).toEqual(enrolled);
    expect(await seenAudits(a)).toEqual(before);

    // A day and an hour later: two checks at once write one row and one audit row, ids only.
    await seenAgo(a, device, 25);
    const old = (await deviceRow(a, device))?.last_check_at as Date;
    await Promise.all([checked(a, viewer.session, device), checked(a, viewer.session, device)]);
    const after = (await deviceRow(a, device))?.last_check_at as Date;
    expect(after.getTime()).toBeGreaterThan(old.getTime() + 24 * 3_600_000);
    const seen = (await seenAudits(a)).slice(before.length);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.detail).toEqual({ deviceId: device, userId: viewer.userId });
    expect(seen[0]?.actor_user_id).toBe(viewer.userId);
    // And again nothing within the day.
    await checked(a, viewer.session, device);
    expect((await deviceRow(a, device))?.last_check_at).toEqual(after);
    expect(await seenAudits(a)).toHaveLength(before.length + 1);
  });

  it('a read-only tenant checks but records nothing', async () => {
    const viewer = a.members.viewer;
    const device = await seedDevice(a, viewer.userId);
    const [row] = (await deals(a, 1, 'Read-only')) as [Row];
    await seenAgo(a, device, 25);
    const old = (await deviceRow(a, device))?.last_check_at;
    const before = await seenAudits(a);
    await setStage(a.tenantId, 'restricted');
    try {
      // A new app: the request path keeps a tenant's stage for 30 s.
      const fresh = testApp();
      const r = await rpc<Checked>(fresh, viewer.session, a.host, 'offline.check', {
        deviceId: device,
        items: [itemOf(row, 0)],
      });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      expect(r.data.grant.state).toBe('active');
      expect(r.data.changed.map((x) => x.id)).toEqual([row.id]);
    } finally {
      await setStage(a.tenantId, 'ok');
    }
    expect((await deviceRow(a, device))?.last_check_at).toEqual(old);
    expect(await seenAudits(a)).toEqual(before);
  });
});

describe('offline.deviceRevoke: the change-feed subject (Q21.32)', () => {
  it("an admin's revocation writes a subject row for the device's user; a user's own none", async () => {
    const viewer = a.members.viewer;
    const before = await subjectRows(a);
    const own = await seedDevice(a, viewer.userId);
    const mine = await as(a, viewer.session, 'offline.deviceRevoke', { deviceId: own });
    expect(mine.status).toBe(200);
    expect(await subjectRows(a)).toEqual(before);

    const lost = await seedDevice(a, viewer.userId);
    const byAdmin = await as(a, a.members.admin.session, 'offline.deviceRevoke', {
      deviceId: lost,
    });
    expect(byAdmin.status).toBe(200);
    expect((await subjectRows(a)).slice(before.length)).toEqual([
      { subject: 'offline.device', user_id: viewer.userId },
    ]);
    // The device learns it at its next check.
    expectNothingChecked(await checked(a, viewer.session, lost), 'revoked', 'admin');
  });
});
