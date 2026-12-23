// The per-tenant pause (T09CS06, design part 9, 2.31): after a new bounce or complaint the
// events route counts the tenant's external messages of the last 7 days with a final status;
// with at least 100, a bounce share above 5 % or a complaint share above 0.1 % pauses that
// tenant's external mail and alerts its alert address once. Mail to members goes on, and no
// other tenant is paused.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import { rateVerdict } from '../../src/email/reputation.ts';
import { postFakeEmailEvent } from '../../src/testing.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  inTenant,
  restoreEnv,
  tenant,
} from './tenant-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

// Every answer of `email_tenant_pause`, so a test sees that the second call answered false.
const pauses = vi.hoisted(() => [] as { tenantId: string; reason: string; paused: boolean }[]);
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: ((...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        async email_tenant_pause(tenantId: string, reason: 'bounce_rate') {
          const paused = await api.email_tenant_pause(tenantId, reason);
          pauses.push({ tenantId, reason, paused });
          return paused;
        },
      };
    }) as typeof real.platformApi,
  };
});

type T = { tenantId: string; subdomain: string };
let few: T;
let bounces: T;
let complaints: T;
let old: T;
let other: T;
let members: T;
let resumed: T;

beforeAll(async () => {
  [few, bounces, complaints, old, other, members, resumed] = await Promise.all([
    tenant('pfew'),
    tenant('pbnc'),
    tenant('pcmp'),
    tenant('pold'),
    tenant('poth'),
    tenant('pmem'),
    tenant('pres'),
  ]);
}, 60_000);
afterAll(async () => {
  for (const t of [few, bounces, complaints, old, other, members, resumed]) {
    await dropTenant(t?.tenantId);
  }
});
beforeEach(freshEnv);
afterEach(restoreEnv);

/** External messages of the tenant with final statuses, written `daysAgo` days ago. */
async function fill(
  tenantId: string,
  counts: { delivered?: number; bounced?: number; complained?: number },
  daysAgo = 0,
  audience: 'external' | 'member' = 'external',
): Promise<void> {
  const statuses = [
    ...Array<string>(counts.delivered ?? 0).fill('delivered'),
    ...Array<string>(counts.bounced ?? 0).fill('bounced'),
    ...Array<string>(counts.complained ?? 0).fill('complained'),
  ];
  const ids = statuses.map(() => newId());
  await inTenant(
    tenantId,
    (q) =>
      q(
        `insert into tenant.email_messages
           (tenant_id, id, idempotency_key, kind, audience, recipient, recipient_hash, status,
            created_at, status_at)
         select $1::uuid, id, id::text, 'workflow', $5, 'filled@example.test', 'h',
                status, now() - make_interval(days => $4::int), now()
           from unnest($2::uuid[], $3::text[]) as f(id, status)`,
        [tenantId, ids, statuses, daysAgo, audience],
      ),
    true,
  );
}

async function setAlert(tenantId: string, alertEmail: string): Promise<void> {
  await inTenant(
    tenantId,
    (q) =>
      q(
        `insert into tenant.email_settings (tenant_id, alert_email) values ($1::uuid, $2)
         on conflict (tenant_id) do update set alert_email = excluded.alert_email`,
        [tenantId, alertEmail],
      ),
    true,
  );
}

/** An external message of the tenant sent through the tenant path: the provider's id. */
async function sentExternal(tenantId: string): Promise<string> {
  const result = await sendEmail({
    ...content(address()),
    tenant: { id: tenantId, audience: 'external', kind: 'workflow' },
  });
  if (result.status !== 'sent' || !result.providerId) throw new Error(result.status);
  return result.providerId;
}

/** The tenant's `emails_sent` of every day (the meter of design part 11, 2.19). */
const sentCount = async (tenantId: string): Promise<number> => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select value from platform.usage_daily where tenant_id = $1 and metric = 'emails_sent'`,
      [tenantId],
    ),
  );
  return rows.reduce((sum, r) => sum + Number(r.value), 0);
};

const pauseOf = async (tenantId: string) => {
  const info = await platformApi().email_tenant_info(tenantId);
  return { at: info.pausedAt, reason: info.pausedReason };
};

describe('rateVerdict', () => {
  it('needs 100 final messages and a share above the threshold', () => {
    expect(rateVerdict({ total: 99, bounced: 99, complained: 99 })).toBeNull();
    expect(rateVerdict({ total: 100, bounced: 5, complained: 0 })).toBeNull();
    expect(rateVerdict({ total: 100, bounced: 6, complained: 0 })).toBe('bounce_rate');
    expect(rateVerdict({ total: 1000, bounced: 0, complained: 1 })).toBeNull();
    expect(rateVerdict({ total: 1000, bounced: 0, complained: 2 })).toBe('complaint_rate');
    expect(rateVerdict({ total: 100, bounced: 6, complained: 6 })).toBe('bounce_rate');
  });
});

describe('the pause', () => {
  it('99 final messages with many bounces do not pause', async () => {
    const alert = address('alert');
    await setAlert(few.tenantId, alert);
    await fill(few.tenantId, { delivered: 48, bounced: 50 });
    const providerId = await sentExternal(few.tenantId);
    expect((await postFakeEmailEvent('bounced', providerId)).status).toBe(204);
    expect((await pauseOf(few.tenantId)).at).toBeNull();
    expect(pauses.filter((p) => p.tenantId === few.tenantId)).toEqual([]);
    expect(await readFakeInbox(alert)).toEqual([]);
  });

  it('messages older than 7 days are not counted', async () => {
    await fill(old.tenantId, { delivered: 94, bounced: 5 }, 8);
    const providerId = await sentExternal(old.tenantId);
    expect((await postFakeEmailEvent('bounced', providerId)).status).toBe(204);
    expect((await pauseOf(old.tenantId)).at).toBeNull();
  });

  it('100 with 6 bounced pause by bounce_rate and alert once; a seventh bounce alerts no more', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const alert = address('alert');
    await setAlert(bounces.tenantId, alert);
    await fill(bounces.tenantId, { delivered: 94, bounced: 5 });
    const sixth = await sentExternal(bounces.tenantId);
    const seventh = await sentExternal(bounces.tenantId);
    const countedBefore = await sentCount(bounces.tenantId);
    // 101 messages: 99 filled and two sent. The first bounce makes 100 final with 6 bounced.
    expect((await postFakeEmailEvent('bounced', sixth)).status).toBe(204);
    const paused = await pauseOf(bounces.tenantId);
    expect(paused.at).not.toBeNull();
    expect(paused.reason).toBe('bounce_rate');
    const mail = await readFakeInbox(alert);
    expect(mail).toHaveLength(1);
    const { name } = await platformApi().email_tenant_info(bounces.tenantId);
    expect(mail[0]?.subject).toBe(`Email to outside addresses is paused for ${name}`);
    expect(mail[0]?.text).toContain('more than 5 %');
    // Platform mail (no tenant tag), counted for the tenant it is about (`tenantId`).
    expect(mail[0]?.tenantId).toBeNull();
    expect(await sentCount(bounces.tenantId)).toBe(countedBefore + 1);

    expect((await postFakeEmailEvent('bounced', seventh)).status).toBe(204);
    expect(pauses.filter((p) => p.tenantId === bounces.tenantId)).toEqual([
      { tenantId: bounces.tenantId, reason: 'bounce_rate', paused: true },
      { tenantId: bounces.tenantId, reason: 'bounce_rate', paused: false },
    ]);
    expect(await readFakeInbox(alert)).toHaveLength(1);
    expect(await pauseOf(bounces.tenantId)).toEqual(paused);
  });

  it("a paused tenant's external mail is paused while member mail is sent", async () => {
    expect((await pauseOf(bounces.tenantId)).at).not.toBeNull();
    const to = address();
    const external = await sendEmail({
      ...content(to),
      tenant: { id: bounces.tenantId, audience: 'external', kind: 'workflow' },
    });
    expect(external.status).toBe('paused');
    const member = await sendEmail({
      ...content(to),
      tenant: { id: bounces.tenantId, audience: 'member', kind: 'notification' },
    });
    expect(member.status).toBe('sent');
    expect(await readFakeInbox(to)).toHaveLength(1);
  });

  it('100 with 1 complaint (1 %) pause by complaint_rate, without an alert address', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await fill(complaints.tenantId, { delivered: 99 });
    const providerId = await sentExternal(complaints.tenantId);
    expect((await postFakeEmailEvent('delivered', providerId)).status).toBe(204);
    expect((await pauseOf(complaints.tenantId)).at).toBeNull();
    expect((await postFakeEmailEvent('complained', providerId)).status).toBe(204);
    const paused = await pauseOf(complaints.tenantId);
    expect(paused.at).not.toBeNull();
    expect(paused.reason).toBe('complaint_rate');
  });

  it('another tenant is never paused', async () => {
    const alert = address('alert');
    await setAlert(other.tenantId, alert);
    await fill(other.tenantId, { delivered: 200 });
    const providerId = await sentExternal(other.tenantId);
    expect((await postFakeEmailEvent('delivered', providerId)).status).toBe(204);
    expect(await pauseOf(other.tenantId)).toEqual({ at: null, reason: null });
    expect(pauses.filter((p) => p.tenantId === other.tenantId)).toEqual([]);
    expect(await readFakeInbox(alert)).toEqual([]);
    const result = await sendEmail({
      ...content(address()),
      tenant: { id: other.tenantId, audience: 'external', kind: 'workflow' },
    });
    expect(result.status).toBe('sent');
  });

  it('mail to members is never counted, however much of it bounced (T09CS13)', async () => {
    await fill(members.tenantId, { delivered: 50, bounced: 150, complained: 20 }, 0, 'member');
    await fill(members.tenantId, { delivered: 99 });
    const providerId = await sentExternal(members.tenantId);
    expect((await postFakeEmailEvent('delivered', providerId)).status).toBe(204);
    expect((await pauseOf(members.tenantId)).at).toBeNull();
    // A member message that bounces runs the check, which still counts only the external ones.
    const member = await sendEmail({
      ...content(address()),
      tenant: { id: members.tenantId, audience: 'member', kind: 'notification' },
    });
    if (member.status !== 'sent' || !member.providerId) throw new Error(member.status);
    expect((await postFakeEmailEvent('bounced', member.providerId)).status).toBe(204);
    expect((await pauseOf(members.tenantId)).at).toBeNull();
    expect(pauses.filter((p) => p.tenantId === members.tenantId)).toEqual([]);
  });

  it('after a staff resume only the messages sent since count (T09CS13, review of T09CS06)', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    await fill(resumed.tenantId, { delivered: 94, bounced: 5 }, 1);
    const first = await sentExternal(resumed.tenantId);
    expect((await postFakeEmailEvent('bounced', first)).status).toBe(204);
    expect((await pauseOf(resumed.tenantId)).reason).toBe('bounce_rate');
    // Staff resume (what `emailOps.resume` writes).
    await withConn('admin', 'platform', (c) =>
      c.query(
        `update platform.email_tenant_state
            set paused_at = null, resumed_at = now(), updated_at = now()
          where tenant_id = $1::uuid`,
        [resumed.tenantId],
      ),
    );
    // The next bounce does not undo the resume: the 101 messages before it are not counted.
    const next = await sentExternal(resumed.tenantId);
    expect((await postFakeEmailEvent('bounced', next)).status).toBe(204);
    expect((await pauseOf(resumed.tenantId)).at).toBeNull();
    // 100 messages after the resume with too many bounces pause the tenant again.
    await fill(resumed.tenantId, { delivered: 93, bounced: 5 });
    const last = await sentExternal(resumed.tenantId);
    expect((await postFakeEmailEvent('bounced', last)).status).toBe(204);
    const again = await pauseOf(resumed.tenantId);
    expect(again.at).not.toBeNull();
    expect(again.reason).toBe('bounce_rate');
  });
});
