// The record that a member of the staff looked at a tenant's tests (TAB1S09a): `noteStaffRead` as the
// staff process calls it, with the role `admin` for every connection that names none. Each case has
// staff members of its own, so the cases share two workspaces.
import {
  AUDIT_LOG_SOURCE,
  getTenantDb,
  OUTBOX_SOURCE,
  type SqlRunner,
  setDbRole,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  useTestLogFlag,
  withConn,
} from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { addOrganizationMember, findOrCreateUser } from '@erp/server/auth';
import { commitStaffRead } from '@erp/server/experiments';
import { testApp } from '@erp/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { asTenantOwner } from '../../../server/test/experiments/planted-tests.ts';
import { ensureStaffUser } from '../../src/auth/index.ts';
import { noteStaffRead } from '../../src/experiments/staff-read.ts';
import { staffTestAuth } from '../../src/testing.ts';
import { ADMIN_ROLE, crmWorkspace, SALES_ROLE, type Workspace } from '../overrides/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/**
 * Which half dies in its last statement: the tenant's after its notifications, or the staff audit.
 * `slow`: the row of the staff audit is written so late that every look at once has looked for it.
 */
const faults = vi.hoisted(() => ({ tenant: false, staffAudit: false, slow: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const failing = (tx: SqlRunner): SqlRunner => ({
    ...tx,
    query: async (text, params) => {
      if (text.includes('insert into platform.staff_audit')) {
        if (faults.staffAudit) throw new Error('the staff audit is away');
        if (faults.slow) await new Promise((r) => setTimeout(r, 200));
      }
      return tx.query(text, params);
    },
  });
  return {
    ...real,
    commitChange: (...[db, change]: Parameters<typeof real.commitChange>) =>
      real.commitChange(db, {
        ...change,
        audit: (result) => {
          if (faults.tenant) throw new Error('the audit log of the tenant is away');
          return change.audit(result);
        },
      }),
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        ...db,
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) =>
          db.transaction((tx) => fn(failing(tx))),
      };
    },
  };
});

/** The administrators of the tenant for one case, instead of its real ones (more than `notify` takes). */
const crowd = vi.hoisted(() => ({ userIds: null as string[] | null }));
vi.mock('../../../server/src/tenant-admins.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../server/src/tenant-admins.ts')>();
  return {
    ...real,
    tenantAdmins: async (...args: Parameters<typeof real.tenantAdmins>) =>
      crowd.userIds?.map((userId) => ({ userId, email: `${userId}@example.test`, name: '' })) ??
      real.tenantAdmins(...args),
  };
});

const ACTION = 'experiments.staff_read';
const KIND = 'staff.read_tests';
const NOON = new Date('2026-12-23T12:00:00Z');
const DAY = '2026-12-23';

let ws: Workspace;
let other: Workspace;
/** The second administrator of `ws`: gets this kind by email at once. */
let second: string;
const spare: TestTenant[] = [];

const newStaff = () => ({ staffId: newId(), requestId: `req-${newId()}` });

/** Runs `fn` as the staff process does. */
async function inStaffProcess<T>(fn: () => Promise<T>): Promise<T> {
  setDbRole('admin');
  try {
    return await fn();
  } finally {
    setDbRole('client');
  }
}
const note = (tenantId: string, staff: { staffId: string; requestId: string }, now?: Date) =>
  inStaffProcess(() => noteStaffRead(tenantId, staff, now));

type Json = Record<string, unknown>;
const inTenant = (tenantId: string, text: string, params: unknown[]) =>
  getTenantDb(tenantId, 'admin').read((tx) => tx.query<Json>(text, [tenantId, ...params]));

const auditRows = (tenantId: string, staffId: string) =>
  inTenant(
    tenantId,
    `select actor_user_id, actor_staff_id::text, object_kind, object_id, detail, request_id
       from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and action = $2 and actor_staff_id = $3::uuid order by id`,
    [ACTION, staffId],
  );
const notifications = (tenantId: string, staffId: string) =>
  inTenant(
    tenantId,
    `select id::text, user_id::text, dedupe_key, actor_user_id, subject, text, inbox, email_state,
            push_state
       from tenant.notifications
      where tenant_id = $1::uuid and kind = $2 and dedupe_key like $3 order by id`,
    [KIND, `${KIND}:${staffId}:%`],
  );
const staffRows = (tenantId: string, staffId: string) =>
  withConn('admin', 'platform', (c) =>
    c.query<Json>(
      `select target, detail from platform.staff_audit
        where action = $1 and staff_id = $2::uuid and target = $3 order by id`,
      [ACTION, staffId, `tenant:${tenantId}`],
    ),
  );
/** How many rows the staff member left: tenant's audit log, notifications, staff audit. */
const left = async (tenantId: string, staffId: string) => [
  (await auditRows(tenantId, staffId)).length,
  (await notifications(tenantId, staffId)).length,
  (await staffRows(tenantId, staffId)).length,
];

/** One more member of `ws`, with one role. */
async function member(roleId: string): Promise<string> {
  const actor = { userId: null, staffId: null, requestId: 'staff-read-test' };
  const userId = await findOrCreateUser(`member.${newId()}@example.test`);
  await addOrganizationMember(ws.tenantId, userId);
  await setUserRoles(ws.db, actor, userId, [roleId]);
  return userId;
}

beforeAll(async () => {
  ws = await crmWorkspace();
  other = await crmWorkspace();
  for (const { tenantId } of [ws, other]) {
    await grantTenantFeature(tenantId, 'notifications.inbox');
    await grantTenantFeature(tenantId, 'notifications.email');
  }
  second = await member(ADMIN_ROLE);
  await member(SALES_ROLE);
  await asTenantOwner(
    { tenantId: ws.tenantId, target: 'tenant' },
    `insert into tenant.notification_prefs (tenant_id, user_id, kind, email)
     values ($1::uuid, $2::uuid, $3, 'instant')`,
    [ws.tenantId, second, KIND],
  );
}, 120_000);

afterEach(() => {
  faults.tenant = false;
  faults.staffAudit = false;
  faults.slow = false;
  crowd.userIds = null;
  useTestLogFlag(null);
});
afterAll(async () => {
  for (const { tenantId } of spare) await purgeTenant(tenantId);
});

describe('one look', () => {
  it('leaves a row in both logs, one event and one notification per administrator', async () => {
    const staff = newStaff();
    await note(ws.tenantId, staff, NOON);

    expect(await auditRows(ws.tenantId, staff.staffId)).toEqual([
      {
        actor_user_id: null,
        actor_staff_id: staff.staffId,
        object_kind: 'staff',
        object_id: staff.staffId,
        detail: { day: DAY },
        request_id: staff.requestId,
      },
    ]);
    expect(await staffRows(ws.tenantId, staff.staffId)).toEqual([
      {
        target: `tenant:${ws.tenantId}`,
        detail: { input: null, requestId: staff.requestId, day: DAY },
      },
    ]);
    const told = await notifications(ws.tenantId, staff.staffId);
    expect(told.map((n) => n.user_id).sort()).toEqual([ws.session.userId, second].sort());
    for (const n of told) {
      expect(n).toMatchObject({
        dedupe_key: `${KIND}:${staff.staffId}:${DAY}`,
        actor_user_id: null,
        subject: {},
        text: null,
        inbox: true,
        push_state: 'none',
      });
    }
    const events = await inTenant(
      ws.tenantId,
      `select payload from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid and topic = $2`,
      [ACTION],
    );
    expect(events).toContainEqual({ payload: { day: DAY } });
    for (const { payload } of events) expect(Object.keys(payload as Json)).toEqual(['day']);
  });

  it('puts the email into the daily digest, and queues the delivery for who wants it at once', async () => {
    const staff = newStaff();
    await note(ws.tenantId, staff, NOON);
    const told = await notifications(ws.tenantId, staff.staffId);
    const byUser = new Map(told.map((n) => [n.user_id, n]));
    expect(byUser.get(ws.session.userId)?.email_state).toBe('digest');
    expect(byUser.get(second)?.email_state).toBe('queued');
    const jobs = await inTenant(
      ws.tenantId,
      `select payload from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic = 'job.notifications.deliver'
          and payload->>'notificationId' = any($2::text[])`,
      [told.map((n) => n.id)],
    );
    expect(jobs).toEqual([{ payload: { notificationId: byUser.get(second)?.id } }]);
  });

  it('shows the tenant no name, address or id of the staff member', async () => {
    const mark = newId().slice(-12);
    const email = `planted.${mark}@staff.test`;
    const name = `Planted ${mark}`;
    const staffId = await ensureStaffUser(
      { email, name, roleKey: 'support', totpSecret: null },
      staffTestAuth(),
    );
    await note(ws.tenantId, { staffId, requestId: 'planted-request' }, NOON);
    const [row] = (await notifications(ws.tenantId, staffId)).filter(
      (n) => n.user_id === ws.session.userId,
    );

    const page = await testApp().as(ws.session, ws.host).call('notifications.list', {});
    const item = (page.data as { items: Json[] }).items.find((i) => i.id === row?.id);
    expect(item).toMatchObject({ kind: KIND, actor: null, link: null, recordId: null });
    expect(item?.body).toMatch(/platform's staff looked at the tests of your workspace/);
    const shown = JSON.stringify(page.data);
    for (const secret of [mark, staffId, 'planted-request']) expect(shown).not.toContain(secret);

    // Nor is the name or the address in anything the look left in the tenant's database.
    for (const table of [AUDIT_LOG_SOURCE, OUTBOX_SOURCE, 'tenant.notifications']) {
      const found = await inTenant(
        ws.tenantId,
        `select 1 from ${table} t where tenant_id = $1::uuid and to_jsonb(t)::text ilike $2`,
        [`%${mark}%`],
      );
      expect(found, table).toEqual([]);
    }
  });
});

describe('once a day', () => {
  it('leaves nothing more at the second look of a day, and a new record on the next', async () => {
    const staff = newStaff();
    await note(ws.tenantId, staff, NOON);
    await note(ws.tenantId, { ...staff, requestId: 'again' }, new Date('2026-12-23T18:00:00Z'));
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 1]);
    await note(ws.tenantId, staff, new Date('2026-12-24T12:00:00Z'));
    expect(await left(ws.tenantId, staff.staffId)).toEqual([2, 4, 2]);
  });

  it('counts the day in UTC: a minute before and a minute after midnight are two', async () => {
    const staff = newStaff();
    await note(ws.tenantId, staff, new Date('2026-12-23T23:59:00Z'));
    await note(ws.tenantId, staff, new Date('2026-12-24T00:01:00Z'));
    expect(await left(ws.tenantId, staff.staffId)).toEqual([2, 4, 2]);
    const days = (await auditRows(ws.tenantId, staff.staffId)).map((r) => r.detail);
    expect(days).toEqual([{ day: '2026-12-23' }, { day: '2026-12-24' }]);
  });

  it('takes the time of now when none is given', async () => {
    const staff = newStaff();
    const before = new Date().toISOString().slice(0, 10);
    await note(ws.tenantId, staff);
    const after = new Date().toISOString().slice(0, 10);
    const [row] = await staffRows(ws.tenantId, staff.staffId);
    expect([before, after]).toContain((row as { detail: Json }).detail.day);
  });

  it('leaves one record for 20 looks at once', async () => {
    const staff = newStaff();
    await inStaffProcess(() =>
      Promise.all(Array.from({ length: 20 }, () => noteStaffRead(ws.tenantId, staff, NOON))),
    );
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 1]);
  });

  it('answers one of 20 calls at once that it added the row', async () => {
    const staff = newStaff();
    const answers = await inStaffProcess(() =>
      Promise.all(
        Array.from({ length: 20 }, () =>
          commitStaffRead(getTenantDb(ws.tenantId, 'admin'), staff, NOON),
        ),
      ),
    );
    expect(answers.filter((a) => a.added)).toHaveLength(1);
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 0]);
  });

  it('finds the row of the day in either table of the audit log', async () => {
    const staff = newStaff();
    useTestLogFlag('legacy');
    await note(ws.tenantId, staff, NOON);
    useTestLogFlag('v2');
    await note(ws.tenantId, staff, NOON);
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 1]);
    const another = newStaff();
    await note(ws.tenantId, another, NOON);
    useTestLogFlag('legacy');
    await note(ws.tenantId, another, NOON);
    expect(await left(ws.tenantId, another.staffId)).toEqual([1, 2, 1]);
  });
});

describe('whose look it is', () => {
  it('keeps the staff members of one day apart', async () => {
    const [one, two] = [newStaff(), newStaff()];
    await note(ws.tenantId, one, NOON);
    await note(ws.tenantId, two, NOON);
    for (const { staffId } of [one, two])
      expect(await left(ws.tenantId, staffId)).toEqual([1, 2, 1]);
  });

  it('keeps the tenants apart', async () => {
    const staff = newStaff();
    await note(ws.tenantId, staff, NOON);
    expect(await left(other.tenantId, staff.staffId)).toEqual([0, 0, 0]);
    await note(other.tenantId, staff, NOON);
    expect(await left(other.tenantId, staff.staffId)).toEqual([1, 1, 1]);
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 1]);
  });

  it('records the look at a tenant without administrators in both logs', async () => {
    const t = await createTestTenant();
    spare.push(t);
    await grantTenantFeature(t.tenantId, 'notifications.inbox');
    const staff = newStaff();
    await note(t.tenantId, staff, NOON);
    await note(t.tenantId, staff, NOON);
    expect(await left(t.tenantId, staff.staffId)).toEqual([1, 0, 1]);
  });

  it('records the look at a tenant without the inbox in both logs, and tells nobody', async () => {
    const { tenantId } = await crmWorkspace();
    const staff = newStaff();
    await note(tenantId, staff, NOON);
    expect(await left(tenantId, staff.staffId)).toEqual([1, 0, 1]);
  });
});

describe('a tenant with more administrators than one notification may name', () => {
  it('records the look and tells the first 200', async () => {
    const staff = newStaff();
    crowd.userIds = Array.from({ length: 201 }, () => newId());
    await note(ws.tenantId, staff, NOON);
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 200, 1]);
    const told = (await notifications(ws.tenantId, staff.staffId)).map((n) => n.user_id);
    expect(told.sort()).toEqual(crowd.userIds.slice(0, 200).sort());
  });
});

describe('a record that cannot be written', () => {
  it("throws when the tenant's half fails, and leaves nothing in either log", async () => {
    const staff = newStaff();
    faults.tenant = true;
    await expect(note(ws.tenantId, staff, NOON)).rejects.toThrow(/audit log of the tenant is away/);
    expect(await left(ws.tenantId, staff.staffId)).toEqual([0, 0, 0]);
    faults.tenant = false;
    await note(ws.tenantId, staff, NOON);
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 1]);
  });

  it('throws when the staff audit fails; the next look writes only what is missing', async () => {
    const staff = newStaff();
    faults.staffAudit = true;
    for (let i = 0; i < 2; i += 1) {
      await expect(note(ws.tenantId, staff, NOON)).rejects.toThrow(/staff audit is away/);
      expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 0]);
    }
    faults.staffAudit = false;
    const before = await auditRows(ws.tenantId, staff.staffId);
    await note(ws.tenantId, { ...staff, requestId: 'the next look' }, NOON);
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 1]);
    expect(await auditRows(ws.tenantId, staff.staffId)).toEqual(before);
  });

  it('writes the missing row of the staff audit once, with 20 looks at once', async () => {
    const staff = newStaff();
    faults.staffAudit = true;
    await expect(note(ws.tenantId, staff, NOON)).rejects.toThrow(/staff audit is away/);
    faults.staffAudit = false;
    faults.slow = true;
    await inStaffProcess(() =>
      Promise.all(Array.from({ length: 20 }, () => noteStaffRead(ws.tenantId, staff, NOON))),
    );
    expect(await left(ws.tenantId, staff.staffId)).toEqual([1, 2, 1]);
  });

  it('throws for a tenant that does not exist', async () => {
    const [staff, nobody] = [newStaff(), newId()];
    await expect(note(nobody, staff, NOON)).rejects.toThrow();
    expect(await staffRows(nobody, staff.staffId)).toEqual([]);
  });
});
