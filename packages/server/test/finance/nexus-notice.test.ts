// Who is told when a nexus alert is raised (track T15N, step T15NS03a): the members who hold
// `customize` get one notification each in the change that raises the alert, and `notified_at` says
// so. Nobody else is told, nothing is told twice, and what is stored holds no figure and nothing of
// another tenant.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { NexusRange } from '@erp/tax';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  addOrganizationMember,
  findOrCreateUser,
  listTenantMembers,
} from '../../src/auth/index.ts';
import {
  type NexusAudience,
  nexusAudience,
  raiseNexusAlert,
} from '../../src/finance/nexus-alerts.ts';
import { tenantAdmins } from '../../src/tenant-admins.ts';
import { notificationTenant, rowsOf } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const KIND = 'finance.nexus.reached';
const DAY = '2026-12-23';
const THIS_YEAR: NexusRange = { from: '2026-01-01', to: DAY };
const seedActor = { userId: null, staffId: null, requestId: 'test.finance.nexus-notice' };
const ON = { 'finance.nexus': true, 'notifications.inbox': true, 'notifications.email': true };

const role = (key: string, grants: Record<string, true>) =>
  ({
    id: newId(),
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants, rules: {} },
  }) as ConfigObject;

interface NexusWorkspace extends Workspace {
  /** The role that holds only `customize`. */
  customizeRole: string;
  /** The members who hold `customize`: the admin and `mover`. */
  holders: string[];
}

/**
 * A CRM workspace with the features on. `customize` is held by the admin (with every other grant)
 * and by `mover` (alone); `sales` holds only `manageMembers`; `viewer` and `limited` hold neither.
 */
async function workspace(): Promise<NexusWorkspace> {
  const customize = role('x_customize', { customize: true });
  const manage = role('x_manage', { manageMembers: true });
  const ws = await crmWorkspace('standard', [customize, manage]);
  await overrideFeatures(ws.tenantId, ON);
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [customize.id]);
  await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [manage.id]);
  return {
    ...ws,
    customizeRole: customize.id,
    holders: [ws.members.admin.userId, ws.mover.userId],
  };
}

type Target = Pick<Workspace, 'tenantId' | 'db'>;

const raise = (
  t: Target,
  legalEntityId: string,
  audience: NexusAudience,
  { range = THIS_YEAR, userId = null as string | null } = {},
) => {
  // What a careless caller may hand over with the input reaches no stored text.
  const input = {
    legalEntityId,
    region: 'CA',
    range: { ...range, sales: 77_123_456, transactions: 4321 },
    day: range.to,
    packVersion: '2026.1',
    audience,
    sales: 77_123_456,
  };
  return raiseNexusAlert({ db: t.db, actor: { ...seedActor, userId } }, input);
};

async function raised(...args: Parameters<typeof raise>): Promise<string> {
  const alert = await raise(...args);
  if (alert === null) throw new Error('the alert was not raised');
  return alert.id;
}

/** The notifications of a company's alerts, by user. */
const noticesOf = (t: Target, legalEntityId: string) =>
  rowsOf<{ user: string; subject: unknown }>(
    t.tenantId,
    `select user_id::text as user, kind, subject, text, dedupe_key, inbox, email_state, push_state,
            actor_user_id, type_id, record_id
       from tenant.notifications
      where kind = $1 and subject->>'legalEntityId' = $2 order by user_id`,
    [KIND, legalEntityId],
  );
const toldOf = async (t: Target, legalEntityId: string) =>
  (await noticesOf(t, legalEntityId)).map((n) => n.user);

/** Whether each stored alert of the company says that somebody was told. */
const notifiedOf = async (t: Target, legalEntityId: string) =>
  (
    await rowsOf<{ notified: boolean }>(
      t.tenantId,
      `select notified_at is not null as notified from tenant.tax_nexus_alerts
        where legal_entity_id = $1::uuid order by period_from`,
      [legalEntityId],
    )
  ).map((r) => r.notified);

/** How many audit rows and events the raised alerts of a company have. */
const logOf = async (t: Target, legalEntityId: string) => {
  const [row] = await rowsOf<{ audit: number; events: number }>(
    t.tenantId,
    `select (select count(*)::int from tenant.audit_log
              where action = $1 and detail->>'legalEntityId' = $2) as audit,
            (select count(*)::int from tenant.outbox
              where topic = $1 and payload->>'legalEntityId' = $2) as events`,
    [KIND, legalEntityId],
  );
  return row;
};

let a: NexusWorkspace;
let b: NexusWorkspace;

beforeAll(async () => {
  a = await workspace();
  b = await workspace();
}, 120_000);

describe('nexusAudience', () => {
  it('names the members who hold customize, oldest first, and the features of the tenant', async () => {
    const audience = await nexusAudience(a.tenantId);
    expect(audience.userIds).toEqual(a.holders);
    expect(audience.features).toEqual(expect.arrayContaining(Object.keys(ON)));
    // The other grant has other holders, so the two lists are told apart.
    expect((await tenantAdmins(a.tenantId)).map((m) => m.userId)).toEqual([
      a.members.admin.userId,
      a.members.sales.userId,
    ]);
  });

  it('names nobody when nobody holds customize, not even the person responsible for payment', async () => {
    const t = await workspace();
    await setUserRoles(t.db, seedActor, t.members.admin.userId, [ROLE_IDS.viewer]);
    await setUserRoles(t.db, seedActor, t.members.sales.userId, [ROLE_IDS.viewer]);
    await setUserRoles(t.db, seedActor, t.mover.userId, [ROLE_IDS.viewer]);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1, $2)
         on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
        [t.tenantId, t.members.viewer.userId],
      ),
    );
    // The fallback of the administrators' mail is there, and is not taken here.
    expect((await tenantAdmins(t.tenantId)).map((m) => m.userId)).toEqual([
      t.members.viewer.userId,
    ]);
    const audience = await nexusAudience(t.tenantId);
    expect(audience.userIds).toEqual([]);

    const company = newId();
    await raised(t, company, audience);
    expect(await toldOf(t, company)).toEqual([]);
    expect(await notifiedOf(t, company)).toEqual([false]);
    expect(await logOf(t, company)).toEqual({ audit: 1, events: 1 });
  }, 60_000);

  it('names nobody in a tenant without configuration', async () => {
    const t = await notificationTenant(Object.keys(ON));
    expect((await listTenantMembers(t.tenantId)).map((m) => m.userId)).toEqual([t.ownerId]);
    const audience = await nexusAudience(t.tenantId);
    expect(audience.userIds).toEqual([]);
    expect(audience.features).toEqual(expect.arrayContaining(Object.keys(ON)));
  });
});

describe('the notice of a raised alert', () => {
  it('goes to each holder of customize once, with no key but those named', async () => {
    const company = newId();
    const id = await raised(a, company.toUpperCase(), await nexusAudience(a.tenantId));
    expect(await noticesOf(a, company)).toStrictEqual(
      [...a.holders].sort().map((user) => ({
        user,
        kind: KIND,
        subject: { legalEntityId: company, region: 'CA', alertId: id },
        text: null,
        dedupe_key: `${KIND}:${id}`,
        inbox: true,
        email_state: 'queued',
        push_state: 'none',
        actor_user_id: null,
        type_id: null,
        record_id: null,
      })),
    );
    expect(await notifiedOf(a, company)).toEqual([true]);
    expect(await logOf(a, company)).toEqual({ audit: 1, events: 1 });
  });

  it('is made once for twenty raises at once, and not again for the same range', async () => {
    const company = newId();
    const audience = await nexusAudience(a.tenantId);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => raise(a, company, audience)),
    );
    expect(answers.filter((x) => x !== null)).toHaveLength(1);
    expect(await toldOf(a, company)).toEqual([...a.holders].sort());
    expect(await notifiedOf(a, company)).toEqual([true]);

    expect(await raise(a, company, audience)).toBeNull();
    expect(await toldOf(a, company)).toEqual([...a.holders].sort());
    expect(await logOf(a, company)).toEqual({ audit: 1, events: 1 });

    // A later period is another alert, with a notice of its own.
    await raised(a, company, audience, { range: { from: '2027-01-01', to: '2027-02-01' } });
    expect(await toldOf(a, company)).toHaveLength(2 * a.holders.length);
    expect(await notifiedOf(a, company)).toEqual([true, true]);
  });

  it('is not made while finance.nexus or notifications.inbox is off; the alert is raised', async () => {
    const t = await workspace();
    for (const off of ['finance.nexus', 'notifications.inbox']) {
      await overrideFeatures(t.tenantId, { ...ON, [off]: false });
      const audience = await nexusAudience(t.tenantId);
      expect(audience.userIds, off).toEqual(t.holders);
      expect(audience.features, off).not.toContain(off);
      const company = newId();
      await raised(t, company, audience);
      expect(await toldOf(t, company), off).toEqual([]);
      expect(await notifiedOf(t, company), off).toEqual([false]);
      expect(await logOf(t, company), off).toEqual({ audit: 1, events: 1 });
    }
  }, 60_000);

  it('goes by the features of the audience, which are not read again inside the change', async () => {
    // The tenant has both keys: a notice here would mean that the change asked the platform.
    const company = newId();
    const { userIds } = await nexusAudience(a.tenantId);
    await raised(a, company, { userIds, features: [] });
    expect(await toldOf(a, company)).toEqual([]);
    expect(await notifiedOf(a, company)).toEqual([false]);
  });

  it('is undone with the alert when the change fails after it was made', async () => {
    const company = newId();
    const audience = await nexusAudience(a.tenantId);
    // The audit row, written after `apply`, refuses an actor that is no uuid.
    await expect(raise(a, company, audience, { userId: 'nobody' })).rejects.toMatchObject({
      code: '22P02',
    });
    expect(await notifiedOf(a, company)).toEqual([]);
    expect(await toldOf(a, company)).toEqual([]);
    expect(await logOf(a, company)).toEqual({ audit: 0, events: 0 });
    await raised(a, company, audience);
    expect(await toldOf(a, company)).toEqual([...a.holders].sort());
  });

  it('stays in its tenant when two raise at once for the same company id', async () => {
    const company = newId();
    const [forA, forB] = await Promise.all([nexusAudience(a.tenantId), nexusAudience(b.tenantId)]);
    const [idA, idB] = await Promise.all([raised(a, company, forA), raised(b, company, forB)]);
    for (const [own, id, other, otherId] of [
      [a, idA, b, idB],
      [b, idB, a, idA],
    ] as const) {
      const notices = await noticesOf(own, company);
      expect(notices.map((n) => n.user)).toEqual([...own.holders].sort());
      const stored = JSON.stringify(notices);
      const foreign = [
        other.tenantId,
        otherId,
        other.host,
        ...Object.values(other.members).flatMap((m) => [m.userId, m.email]),
        other.mover.userId,
        other.mover.email,
      ];
      for (const text of [...foreign, '77123456']) {
        expect(stored).not.toContain(text);
      }
      for (const n of notices) {
        expect(n.subject).toStrictEqual({ legalEntityId: company, region: 'CA', alertId: id });
      }
    }
  });

  it('goes to the 200 oldest of 201 holders, and nothing throws', async () => {
    const t = await workspace();
    const tag = t.tenantId.slice(-12);
    let newest = '';
    for (let i = t.holders.length; i < 201; i += 1) {
      newest = await findOrCreateUser(`nexus-${tag}-${i}@example.test`);
      await addOrganizationMember(t.tenantId, newest);
      await setUserRoles(t.db, seedActor, newest, [t.customizeRole]);
    }
    const neither = new Set(
      (['sales', 'viewer', 'limited'] as const).map((r) => t.members[r].userId),
    );
    const holders = (await listTenantMembers(t.tenantId))
      .map((m) => m.userId)
      .filter((id) => !neither.has(id));
    expect(holders).toHaveLength(201);
    expect(holders.at(-1)).toBe(newest);

    const audience = await nexusAudience(t.tenantId);
    expect(audience.userIds).toEqual(holders.slice(0, 200));
    const company = newId();
    await raised(t, company, audience);
    expect(await toldOf(t, company)).toEqual(holders.slice(0, 200).sort());
    expect(await notifiedOf(t, company)).toEqual([true]);
  }, 300_000);
});
