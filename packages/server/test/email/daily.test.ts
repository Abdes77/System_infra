// The job `email-daily` (T09CS08, design part 9, 2.28, 2.48 and 4.4) called directly for a
// tenant, with the times moved through the rows (never by sleeping): a pending domain verifies
// through EMAIL_FAKE_VERIFIED, one older than 7 days fails, a verified one that stops verifying
// fails (the next tenant mail goes from the fallback and the alert reaches the inbox once), only
// due domains are asked, and the log is cleaned 1,000 messages a call and once a day.
import { type Actor, platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EmailProvider, fakeEmailProvider } from '../../src/adapters/email-provider.ts';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import { type Budget, jobs } from '../../src/cron.ts';
import { emailDailyJob, runEmailDaily } from '../../src/email/daily.ts';
import { addEmailDomain } from '../../src/email/domains.ts';
import { addressHash } from '../../src/email/hash.ts';
import {
  address,
  addSender,
  content,
  dropTenant,
  freshEnv,
  inTenant,
  messageRows,
  RUN,
  restoreEnv,
  tenant,
} from './tenant-support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const actor: Actor = { userId: null, staffId: null, requestId: 'email-daily-test' };
const open: Budget = { remainingMs: () => 60_000, expired: () => false };
const spent: Budget = { remainingMs: () => 0, expired: () => true };

let seq = 0;
const fresh = (): string => {
  seq += 1;
  return `mail${seq}.d${RUN}.example.test`;
};

const tenants: string[] = [];
async function newTenant(label: string): Promise<string> {
  const t = await tenant(label);
  tenants.push(t.tenantId);
  return t.tenantId;
}

const savedVerified = process.env.EMAIL_FAKE_VERIFIED;
beforeEach(async () => {
  await freshEnv();
  vi.stubEnv('EMAIL_FAKE_VERIFIED', undefined);
});
afterEach(() => {
  restoreEnv();
  vi.stubEnv('EMAIL_FAKE_VERIFIED', savedVerified);
});
afterAll(async () => {
  for (const id of tenants) await dropTenant(id);
});

/** The platform row of a domain. */
async function row(tenantId: string, domain: string) {
  const found = (await platformApi().email_domains_of(tenantId)).find((d) => d.domain === domain);
  if (!found) throw new Error(`no domain ${domain}`);
  return found;
}

/** Makes a domain due again, optionally older. */
async function makeDue(tenantId: string, domain: string, ageDays?: number): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.email_domains
          set next_check_at = now() - interval '1 minute',
              created_at = case when $3::int is null then created_at
                                else now() - make_interval(days => $3::int) end
        where tenant_id = $1::uuid and domain = $2`,
      [tenantId, domain, ageDays ?? null],
    ),
  );
}

/** A fake provider that counts the domains it was asked about. */
function spyProvider(): { provider: EmailProvider; verified: string[]; read: string[] } {
  const base = fakeEmailProvider();
  const verified: string[] = [];
  const read: string[] = [];
  const provider: EmailProvider = {
    ...base,
    async verifyDomain(id) {
      verified.push(id);
      return base.verifyDomain(id);
    },
    async getDomain(id) {
      read.push(id);
      return base.getDomain(id);
    },
  };
  return { provider, verified, read };
}

const auditActions = (tenantId: string, domain: string) =>
  inTenant(tenantId, async (q) =>
    (
      await q(
        `select action, detail from tenant.audit_log
          where tenant_id = $1::uuid and object_id = $2 order by at, id`,
        [tenantId, domain],
      )
    ).map((r) => ({ action: r.action as string, detail: r.detail as Record<string, unknown> })),
  );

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

describe('the job', () => {
  it('is one of the jobs of the scheduled route, named email-daily', () => {
    expect(jobs.map((j) => j.name)).toContain('email-daily');
    expect(emailDailyJob().name).toBe('email-daily');
  });
});

describe('pending domains', () => {
  it('verifies a pending domain that the provider now verifies, and checks again in a day', async () => {
    const t = await newTenant('dv');
    const name = fresh();
    await addEmailDomain(t, actor, name);
    vi.stubEnv('EMAIL_FAKE_VERIFIED', name);
    const result = await runEmailDaily(t, open);
    expect(result.checked).toBe(1);
    const d = await row(t, name);
    expect(d).toMatchObject({ status: 'verified', dmarc: 'missing', failedSince: null });
    expect(d.verifiedAt).not.toBeNull();
    expect(d.checkedAt).not.toBeNull();
    const ahead = d.nextCheckAt.getTime() - Date.now();
    expect(ahead).toBeGreaterThan(23 * 3600_000);
    expect(ahead).toBeLessThanOrEqual(24 * 3600_000);
    expect((await auditActions(t, name)).map((r) => r.action)).toContain('email_domain.verify');
  });

  it('keeps a pending domain pending and asks again in an hour', async () => {
    const t = await newTenant('dp');
    const name = fresh();
    await addEmailDomain(t, actor, name);
    await runEmailDaily(t, open);
    const d = await row(t, name);
    expect(d.status).toBe('pending');
    const ahead = d.nextCheckAt.getTime() - Date.now();
    expect(ahead).toBeGreaterThan(59 * 60_000);
    expect(ahead).toBeLessThanOrEqual(3600_000);
  });

  it('fails a pending domain older than 7 days, without asking the provider', async () => {
    const t = await newTenant('dold');
    const [old, young] = [fresh(), fresh()];
    await addEmailDomain(t, actor, old);
    await addEmailDomain(t, actor, young);
    await makeDue(t, old, 8);
    await makeDue(t, young, 6);
    const spy = spyProvider();
    await runEmailDaily(t, open, { provider: spy.provider });
    expect(await row(t, old)).toMatchObject({ status: 'failed' });
    expect((await row(t, old)).failedSince).not.toBeNull();
    expect((await row(t, young)).status).toBe('pending');
    expect(spy.read).toHaveLength(1);
    expect((await auditActions(t, old)).map((r) => r.action)).toContain('email_domain.fail');
  });
});

describe('verified domains', () => {
  it('fails at once when it no longer verifies; mail falls back and the alert goes out once', async () => {
    vi.stubEnv('FALLBACK_EMAIL_DOMAIN', 'mail.erp.test');
    const t = await newTenant('dfail');
    const name = fresh();
    await addEmailDomain(t, actor, name);
    vi.stubEnv('EMAIL_FAKE_VERIFIED', name);
    await runEmailDaily(t, open);
    expect((await row(t, name)).status).toBe('verified');
    await addSender(t, { localPart: 'hello', domain: name, displayName: 'Hello', isDefault: true });
    const alert = address('alert');
    await setAlert(t, alert);

    const before = address();
    const ownResult = await sendEmail({
      ...content(before),
      tenant: { id: t, audience: 'external', kind: 'workflow' },
    });
    expect(ownResult.status).toBe('sent');
    expect((await messageRows(t)).at(-1)).toMatchObject({ via: 'own' });

    // The records break: the provider stops counting the domain as verified.
    vi.stubEnv('EMAIL_FAKE_VERIFIED', undefined);
    await makeDue(t, name);
    await runEmailDaily(t, open);
    const failed = await row(t, name);
    expect(failed.status).toBe('failed');
    expect(failed.failedSince).not.toBeNull();
    const fail = (await auditActions(t, name)).filter((r) => r.action === 'email_domain.fail');
    expect(fail).toHaveLength(1);
    expect(fail[0]?.detail).toMatchObject({ domain: name, reason: 'verification_lost' });

    const after = address();
    await sendEmail({
      ...content(after),
      tenant: { id: t, audience: 'external', kind: 'workflow' },
    });
    expect((await messageRows(t)).at(-1)).toMatchObject({ via: 'fallback' });
    const [mail] = await readFakeInbox(after);
    expect(mail?.from).not.toContain(name);

    const alerts = await readFakeInbox(alert);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.subject).toContain(name);

    // A failed domain is not asked again, so the alert is not repeated.
    await makeDue(t, name);
    await runEmailDaily(t, open);
    expect(await readFakeInbox(alert)).toHaveLength(1);
    expect((await row(t, name)).status).toBe('failed');
  });

  it('fails without an alert when the settings hold no alert address', async () => {
    const t = await newTenant('dnoalert');
    const name = fresh();
    await addEmailDomain(t, actor, name);
    vi.stubEnv('EMAIL_FAKE_VERIFIED', name);
    await runEmailDaily(t, open);
    vi.stubEnv('EMAIL_FAKE_VERIFIED', undefined);
    await makeDue(t, name);
    await runEmailDaily(t, open);
    expect((await row(t, name)).status).toBe('failed');
  });

  it('reads a verified domain that still verifies once a day and keeps it verified', async () => {
    const t = await newTenant('dkeep');
    const name = fresh();
    await addEmailDomain(t, actor, name);
    vi.stubEnv('EMAIL_FAKE_VERIFIED', name);
    await runEmailDaily(t, open);
    const first = await row(t, name);
    await makeDue(t, name);
    const spy = spyProvider();
    await runEmailDaily(t, open, { provider: spy.provider });
    const again = await row(t, name);
    expect(again.status).toBe('verified');
    expect(again.verifiedAt?.getTime()).toBe(first.verifiedAt?.getTime());
    expect(again.checkedAt?.getTime()).toBeGreaterThan(first.checkedAt?.getTime() ?? 0);
    // A verified domain is only read; asking it to verify again is for pending ones.
    expect(spy.read).toHaveLength(1);
    expect(spy.verified).toEqual([]);
  });
});

describe('which domains are asked', () => {
  it('asks only the due domains, and none the next minute', async () => {
    const t = await newTenant('ddue');
    const [due, later] = [fresh(), fresh()];
    await addEmailDomain(t, actor, due);
    await addEmailDomain(t, actor, later);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.email_domains set next_check_at = now() + interval '30 minutes'
          where tenant_id = $1::uuid and domain = $2`,
        [t, later],
      ),
    );
    const dueId = (await row(t, due)).providerId;
    const spy = spyProvider();
    await runEmailDaily(t, open, { provider: spy.provider });
    expect(spy.read).toEqual([dueId]);
    expect(spy.verified).toEqual([dueId]);
    await runEmailDaily(t, open, { provider: spy.provider });
    expect(spy.read).toEqual([dueId]);
  });

  it('leaves a domain as it was on a provider error and does not ask again the next minute', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = await newTenant('derr');
    const name = fresh();
    await addEmailDomain(t, actor, name);
    vi.stubEnv('EMAIL_FAKE_VERIFIED', name);
    await runEmailDaily(t, open);
    await makeDue(t, name);
    const before = await row(t, name);
    let asked = 0;
    const down: EmailProvider = {
      ...fakeEmailProvider(),
      async getDomain() {
        asked += 1;
        throw new Error(`provider down for secret-person@example.test`);
      },
    };
    await runEmailDaily(t, open, { provider: down });
    await runEmailDaily(t, open, { provider: down });
    expect(asked).toBe(1);
    const after = await row(t, name);
    expect(after).toMatchObject({ status: 'verified', failedSince: null });
    expect(after.records).toEqual(before.records);
    expect(after.nextCheckAt.getTime()).toBeGreaterThan(Date.now());
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toContain('secret-person@example.test');
  });

  it('asks nothing once the budget is spent', async () => {
    const t = await newTenant('dbudget');
    const name = fresh();
    await addEmailDomain(t, actor, name);
    const spy = spyProvider();
    const result = await runEmailDaily(t, spent, { provider: spy.provider });
    expect(result).toEqual({ checked: 0, deleted: 0 });
    expect(spy.read).toEqual([]);
  });
});

/** Inserts `count` messages of the tenant, all created `days` days ago. */
async function seedMessages(tenantId: string, count: number, days: number): Promise<void> {
  await inTenant(
    tenantId,
    (q) =>
      q(
        `insert into tenant.email_messages
           (tenant_id, id, idempotency_key, kind, audience, recipient, recipient_hash, status,
            created_at, status_at)
         select $1::uuid, gen_random_uuid(), 'k-' || gen_random_uuid()::text, 'workflow',
                'external', 'old@example.test', $2, 'delivered',
                now() - make_interval(days => $3::int), now()
           from generate_series(1, $4::int)`,
        [tenantId, addressHash(tenantId, 'old@example.test'), days, count],
      ),
    true,
  );
}

const countMessages = (tenantId: string, where = 'true') =>
  inTenant(tenantId, async (q) => {
    const [r] = await q(
      `select count(*)::int as n from tenant.email_messages
        where tenant_id = $1::uuid and ${where}`,
      [tenantId],
    );
    return Number(r?.n);
  });

const lastDailyOn = (tenantId: string) =>
  inTenant(tenantId, async (q) => {
    const [r] = await q(
      `select last_daily_on::text as d, (now() at time zone 'utc')::date::text as today
         from tenant.email_settings where tenant_id = $1::uuid`,
      [tenantId],
    );
    return r ? { d: r.d as string | null, today: r.today as string } : null;
  });

describe('the cleanup of the log', () => {
  it('deletes 1,000 messages a call, and sets last_daily_on when the last batch is short', async () => {
    const t = await newTenant('dprune');
    await seedMessages(t, 2500, 100);
    await seedMessages(t, 5, 89);
    expect(await lastDailyOn(t)).toBeNull();

    expect((await runEmailDaily(t, open)).deleted).toBe(1000);
    expect(await countMessages(t)).toBe(1505);
    expect(await lastDailyOn(t)).toBeNull();

    expect((await runEmailDaily(t, open)).deleted).toBe(1000);
    expect(await countMessages(t)).toBe(505);
    expect(await lastDailyOn(t)).toBeNull();

    expect((await runEmailDaily(t, open)).deleted).toBe(500);
    expect(await countMessages(t)).toBe(5);
    const done = await lastDailyOn(t);
    expect(done?.d).toBe(done?.today);

    // The young messages stay; a second call that day deletes nothing, even of newly old rows.
    await seedMessages(t, 10, 120);
    expect((await runEmailDaily(t, open)).deleted).toBe(0);
    expect(await countMessages(t)).toBe(15);

    const prunes = await inTenant(t, (q) =>
      q(
        `select detail from tenant.audit_log where tenant_id = $1::uuid and action = 'email.prune'
          order by at, id`,
        [t],
      ),
    );
    expect(prunes.map((r) => (r.detail as { deleted: number }).deleted)).toEqual([1000, 1000, 500]);
  }, 60_000);

  it('runs again on the next day, and a full batch exactly leaves the day open', async () => {
    const t = await newTenant('dnext');
    await seedMessages(t, 1000, 91);
    expect((await runEmailDaily(t, open)).deleted).toBe(1000);
    // Exactly one full batch: the day stays open, the next call finds nothing and closes it.
    expect(await lastDailyOn(t)).toBeNull();
    expect((await runEmailDaily(t, open)).deleted).toBe(0);
    const closed = await lastDailyOn(t);
    expect(closed?.d).toBe(closed?.today);

    await inTenant(
      t,
      (q) =>
        q(
          `update tenant.email_settings set last_daily_on = last_daily_on - 1
            where tenant_id = $1::uuid`,
          [t],
        ),
      true,
    );
    await seedMessages(t, 3, 95);
    expect((await runEmailDaily(t, open)).deleted).toBe(3);
    const reopened = await lastDailyOn(t);
    expect(reopened?.d).toBe(reopened?.today);
  }, 60_000);

  it('keeps the settings version and other members of an existing row', async () => {
    const t = await newTenant('dset');
    const alert = address('alert');
    await setAlert(t, alert);
    await runEmailDaily(t, open);
    const [r] = await inTenant(t, (q) =>
      q(
        `select alert_email, version, last_daily_on is not null as done
           from tenant.email_settings where tenant_id = $1::uuid`,
        [t],
      ),
    );
    expect(r).toMatchObject({ alert_email: alert, version: 1, done: true });
  });
});
