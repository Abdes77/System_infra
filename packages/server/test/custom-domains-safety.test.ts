// Custom-domain safety, the job (docs/design/part-01.md 2.7 and 4.4, item 1.10): pending requests
// expire after 7 days, active domains are checked every 60 minutes, the first failure warns the
// admins once, 48 hours of unbroken failure disconnect the domain, an error of the hosting is no
// failure, and at most 5 domains of a tenant are worked on per call. The clock: `advance` moves
// every clock of the tenant's domain rows back by the span, which is what time passing does to
// `domain_due` (the database's clock) and `domainAction` (the job's clock) alike. The hosting is a
// fake that records what it is asked and in what order.
import { PlatformApiError, platformApi, processOutbox } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, readFakeInboxSince } from '../src/adapters/email.ts';
import {
  checkDomain,
  HOSTING_CNAME_MISSING,
  hostingSettingsProblem,
} from '../src/adapters/hosting.ts';
import { createApp } from '../src/app.ts';
import { outboxHandlers } from '../src/cron.ts';
import {
  applyDomainRules,
  DOMAINS_PER_CALL,
  type DomainJobOptions,
  domainRecheckJob,
} from '../src/custom-domains.ts';
import { domainFailing } from '../src/domain-events.ts';
import { crmWorkspace, type Workspace } from './procedures/support.ts';
import { unique } from './request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

let ws: Workspace;
beforeAll(async () => {
  ws = await crmWorkspace();
}, 120_000);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ---------- the world: rows, the clock, the hosting ----------

const hostOf = (label = 'shop') => `${unique(label)}.example.test`;

/** The tenant's domains with their clocks. */
const rowsOf = () =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `select hostname, status, checked_at, failing_since from platform.tenant_domains
        where tenant_id = $1 and kind = 'custom' order by hostname`,
      [ws.tenantId],
    ),
  );
const rowOf = async (hostname: string) => (await rowsOf()).find((r) => r.hostname === hostname);

async function reset(): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(`delete from platform.tenant_domains where tenant_id = $1 and kind = 'custom'`, [
      ws.tenantId,
    ]),
  );
}

/** Time passes: every clock of the tenant's custom domains lies `ms` further in the past. */
const advance = (ms: number) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_domains
          set requested_at = requested_at - $2 * interval '1 millisecond',
              checked_at = checked_at - $2 * interval '1 millisecond',
              failing_since = failing_since - $2 * interval '1 millisecond'
        where tenant_id = $1 and kind = 'custom'`,
      [ws.tenantId, ms],
    ),
  );

async function pending(hostname = hostOf()): Promise<string> {
  await platformApi().domain_request(ws.tenantId, hostname);
  return hostname;
}
async function active(hostname = hostOf()): Promise<string> {
  await pending(hostname);
  await platformApi().domain_activate(ws.tenantId, hostname);
  return hostname;
}

const inTenant = <T>(sql: string, params: unknown[]): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as unknown as T[];
  });
const auditOf = async (hostname: string) =>
  (
    await inTenant<{ action: string }>(
      'select action from tenant.audit_log where object_id = $1 order by at, id',
      [hostname],
    )
  ).map((r) => r.action);
const eventsOf = async (hostname: string) =>
  (
    await inTenant<{ topic: string; payload: Record<string, unknown> }>(
      `select topic, payload from tenant.outbox
        where payload->>'hostname' = $1 and topic like 'domains.%' order by created_at, id`,
      [hostname],
    )
  ).map((r) => ({ topic: r.topic, payload: r.payload }));

/** A hosting whose answers the test scripts; it records every call and what the audit held then. */
function fakeHosting() {
  const answers = new Map<string, boolean | 'error'>();
  const checks: string[] = [];
  const removed: { hostname: string; auditThen: string[] }[] = [];
  const options = {
    check: async (hostname: string) => {
      checks.push(hostname);
      const answer = answers.get(hostname) ?? true;
      if (answer === 'error') throw new Error('hosting: the provider answered 500');
      return { verified: answer };
    },
    remove: async (hostname: string) => {
      removed.push({ hostname, auditThen: await auditOf(hostname) });
    },
  };
  return { answers, checks, removed, options };
}

let hosting: ReturnType<typeof fakeHosting>;
beforeEach(async () => {
  await reset();
  hosting = fakeHosting();
});

const rules = (extra: DomainJobOptions = {}) =>
  applyDomainRules(ws.tenantId, { hosting: hosting.options, ...extra });

/** The tenant may use custom domains (`recheckPendingDomains` activates only then). */
async function enableCustomDomains(): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(`insert into platform.features (key) values ('domains.custom') on conflict do nothing`),
  );
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"domains.custom": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"domains.custom": true}'::jsonb`,
      [ws.tenantId],
    ),
  );
}

// ---------- the rules, one by one ----------

describe('a pending request', () => {
  it('stays for 7 days, then expires: audit and event first, then the hosting, then the row', async () => {
    const name = await pending();
    await advance(7 * DAY - 2 * MIN);
    expect(await rules()).toEqual([]);
    expect(await rowOf(name)).toMatchObject({ status: 'pending' });
    expect(await auditOf(name)).toEqual([]);

    await advance(3 * MIN);
    expect(await rules()).toEqual([]);
    expect(await rowOf(name)).toBeUndefined();
    expect(await auditOf(name)).toEqual(['domain.expire']);
    expect(await eventsOf(name)).toEqual([
      { topic: 'domains.expired', payload: { hostname: name } },
    ]);
    // The hosting was asked to remove it, and the audit row was already there.
    expect(hosting.removed).toEqual([{ hostname: name, auditThen: ['domain.expire'] }]);
    expect(hosting.checks).toEqual([]);
  });

  it('is not checked and not touched while it is young', async () => {
    const name = await pending();
    await rules();
    expect(hosting.checks).toEqual([]);
    expect(await rowOf(name)).toMatchObject({ status: 'pending', checked_at: null });
  });
});

describe('an active domain', () => {
  it('is checked when it never was, then every 60 minutes', async () => {
    const name = await active();
    await rules();
    expect(hosting.checks).toEqual([name]);
    const first = await rowOf(name);
    expect(first?.checked_at).toBeInstanceOf(Date);
    expect(first?.failing_since).toBeNull();

    await rules();
    expect(hosting.checks).toEqual([name]); // not due yet
    await advance(59 * MIN);
    await rules();
    expect(hosting.checks).toEqual([name]);
    await advance(2 * MIN);
    await rules();
    expect(hosting.checks).toEqual([name, name]);
    expect(await auditOf(name)).toEqual([]); // successes leave no trace
  });

  it('warns the admins at the first failure only, and a success starts the count again', async () => {
    const name = await active();
    hosting.answers.set(name, false);
    await rules();
    const failing = (await rowOf(name))?.failing_since;
    expect(failing).toBeInstanceOf(Date);
    expect(await auditOf(name)).toEqual(['domain.warn']);
    const [warning] = await eventsOf(name);
    expect(warning?.topic).toBe('domains.failing');
    // The mail names the time the domain is disconnected: 48 hours on.
    const deadline = new Date(String(warning?.payload.deactivatesAt)).getTime();
    expect(Math.abs(deadline - (Date.now() + 48 * HOUR))).toBeLessThan(MIN);

    for (let hour = 0; hour < 5; hour++) {
      await advance(HOUR + MIN);
      await rules();
    }
    expect(hosting.checks).toHaveLength(6);
    expect(await auditOf(name)).toEqual(['domain.warn']); // once
    expect(await eventsOf(name)).toHaveLength(1);
    // The 48-hour clock did not move: it is 5 h 5 min older than at the first failure.
    const kept = (await rowOf(name))?.failing_since as Date;
    expect(kept.getTime()).toBeLessThan((failing as Date).getTime());

    hosting.answers.set(name, true);
    await advance(HOUR + MIN);
    await rules();
    expect((await rowOf(name))?.failing_since).toBeNull();
    hosting.answers.set(name, false);
    await advance(HOUR + MIN);
    await rules();
    expect(await auditOf(name)).toEqual(['domain.warn', 'domain.warn']); // a new first failure
  });

  it('is disconnected after 48 hours of unbroken failure, not before', async () => {
    const name = await active();
    hosting.answers.set(name, false);
    await rules(); // the first failure
    await advance(47 * HOUR + 58 * MIN);
    await rules();
    expect(await rowOf(name)).toMatchObject({ status: 'active' });
    expect(await auditOf(name)).toEqual(['domain.warn']);

    await advance(3 * MIN);
    const checked = hosting.checks.length;
    expect(await rules()).toEqual([]);
    expect(await rowOf(name)).toBeUndefined();
    expect(await auditOf(name)).toEqual(['domain.warn', 'domain.deactivate']);
    expect((await eventsOf(name)).map((e) => e.topic)).toEqual([
      'domains.failing',
      'domains.deactivated',
    ]);
    // No further chance: it is deactivated without another check, after the audit row.
    expect(hosting.checks).toHaveLength(checked);
    expect(hosting.removed).toEqual([
      { hostname: name, auditThen: ['domain.warn', 'domain.deactivate'] },
    ]);
  });

  it('an error of the hosting in the middle of the 48 hours neither resets nor starts the clock', async () => {
    const name = await active();
    hosting.answers.set(name, false);
    await rules();
    const started = (await rowOf(name))?.failing_since as Date;

    hosting.answers.set(name, 'error');
    await advance(10 * HOUR);
    await rules();
    const after = await rowOf(name);
    expect(after?.failing_since).toEqual(new Date(started.getTime() - 10 * HOUR));
    expect(await auditOf(name)).toEqual(['domain.warn']);

    hosting.answers.set(name, 'error');
    await advance(38 * HOUR + MIN); // 48 h 1 min since the first failure, errors all along
    await rules();
    expect(await rowOf(name)).toBeUndefined();
    expect(await auditOf(name)).toEqual(['domain.warn', 'domain.deactivate']);
  });

  it('an error of the hosting before any failure starts no clock and warns nobody', async () => {
    const name = await active();
    hosting.answers.set(name, 'error');
    expect(await rules()).toEqual([]);
    expect(await rowOf(name)).toMatchObject({
      status: 'active',
      checked_at: null,
      failing_since: null,
    });
    expect(await auditOf(name)).toEqual([]);
    // The hosting is asked again on the next call, not an hour later.
    await rules();
    expect(hosting.checks).toEqual([name, name]);
  });
});

describe('the limit and a failing run', () => {
  it('works on at most 5 domains per call, counted after the rules (pending rows need none)', async () => {
    const waiting = [await pending(hostOf('p1')), await pending(hostOf('p2'))];
    const names: string[] = [];
    for (let i = 0; i < 7; i++) names.push(await active(hostOf(`a${i}`)));
    expect(DOMAINS_PER_CALL).toBe(5);

    await rules();
    expect(hosting.checks).toHaveLength(5);
    expect(new Set(hosting.checks).size).toBe(5);
    await rules();
    expect(hosting.checks).toHaveLength(7); // the other two; the five are not due again
    expect([...hosting.checks].sort()).toEqual([...names].sort());
    for (const w of waiting) expect(await rowOf(w)).toMatchObject({ status: 'pending' });
  });

  it('expiry counts toward the limit: 6 expired requests take two calls', async () => {
    const names: string[] = [];
    for (let i = 0; i < 6; i++) names.push(await pending(hostOf(`e${i}`)));
    await advance(7 * DAY + MIN);
    await rules();
    expect(hosting.removed).toHaveLength(5);
    await rules();
    expect(hosting.removed.map((r) => r.hostname).sort()).toEqual([...names].sort());
    expect(await rowsOf()).toEqual([]);
  });

  it('a domain_deactivate that throws after the audit row: the next run finishes it', async () => {
    const name = await pending();
    await advance(7 * DAY + MIN);
    const real = platformApi();
    let broken = true;
    const platform = {
      domain_due: real.domain_due,
      domain_check_record: real.domain_check_record,
      domain_deactivate: async (tenantId: string, hostname: string) => {
        if (broken) throw new Error('the database went away');
        return real.domain_deactivate(tenantId, hostname);
      },
    };
    const job = domainRecheckJob({ hosting: hosting.options, platform });
    await expect(
      job.run(ws.tenantId, { remainingMs: () => 1, expired: () => false }),
    ).rejects.toThrow(/1 domain\(s\)/);
    expect(await rowOf(name)).toMatchObject({ status: 'pending' });
    expect(await auditOf(name)).toEqual(['domain.expire']);

    broken = false;
    await job.run(ws.tenantId, { remainingMs: () => 1, expired: () => false });
    expect(await rowOf(name)).toBeUndefined();
    // The audit row and the event were written again: accepted (docs/DECISIONS.md).
    expect(await auditOf(name)).toEqual(['domain.expire', 'domain.expire']);
    expect((await eventsOf(name)).map((e) => e.topic)).toEqual([
      'domains.expired',
      'domains.expired',
    ]);
  });

  it('one domain that fails does not keep the others from their turn', async () => {
    const bad = await active(hostOf('bad'));
    const good = await active(hostOf('good'));
    const real = platformApi();
    const platform = {
      domain_due: real.domain_due,
      domain_deactivate: real.domain_deactivate,
      domain_check_record: async (tenantId: string, hostname: string, ok: boolean) => {
        if (hostname === bad) throw new Error('boom');
        return real.domain_check_record(tenantId, hostname, ok);
      },
    };
    expect(await rules({ platform })).toHaveLength(1);
    expect((await rowOf(good))?.checked_at).toBeInstanceOf(Date);
    expect((await rowOf(bad))?.checked_at).toBeNull();
  });

  it('a domain the tenant removed while it was checked counts as done, not as a failure', async () => {
    const name = await active();
    const real = platformApi();
    const platform = {
      domain_due: real.domain_due,
      domain_deactivate: real.domain_deactivate,
      domain_check_record: async () => {
        throw new PlatformApiError('DOMAIN_NOT_FOUND');
      },
    };
    expect(await rules({ platform })).toEqual([]);
    expect(hosting.checks).toEqual([name]);
  });

  it('never activates an expired request that waits for its turn, even when it verifies', async () => {
    await enableCustomDomains();
    const names: string[] = [];
    for (let i = 0; i < 6; i++) names.push(await pending(hostOf(`v${i}`)));
    await advance(7 * DAY + MIN);
    vi.stubEnv('HOSTING_MOCK_VERIFIED', names.join(','));
    const job = domainRecheckJob({ hosting: hosting.options });
    const budget = { remainingMs: () => 1, expired: () => false };

    await job.run(ws.tenantId, budget);
    expect(hosting.removed).toHaveLength(5);
    const left = await rowsOf();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ status: 'pending' });
    expect(await auditOf(String(left[0]?.hostname))).toEqual([]);

    await job.run(ws.tenantId, budget);
    expect(await rowsOf()).toEqual([]);
  });

  it('keeps the activation of a pending domain that verifies', async () => {
    const name = await pending();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.features (key) values ('domains.custom') on conflict do nothing`,
      ),
    );
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1, '{"domains.custom": true}'::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || '{"domains.custom": true}'::jsonb`,
        [ws.tenantId],
      ),
    );
    vi.stubEnv('HOSTING_MOCK_VERIFIED', name);
    await domainRecheckJob({ hosting: hosting.options }).run(ws.tenantId, {
      remainingMs: () => 1,
      expired: () => false,
    });
    expect(await rowOf(name)).toMatchObject({ status: 'active' });
    expect(await auditOf(name)).toEqual(['domain.activate']);
  });
});

// ---------- who is told ----------

describe('the outbox handlers', () => {
  /** The tenant's `emails_sent`, every day together. */
  const emailsSent = async (): Promise<number> => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select coalesce(sum(value), 0)::int as n from platform.usage_daily
          where tenant_id = $1 and metric = 'emails_sent'`,
        [ws.tenantId],
      ),
    );
    return Number(rows[0]?.n);
  };

  it('are registered beside staff_access.started', () => {
    for (const topic of ['domains.expired', 'domains.failing', 'domains.deactivated']) {
      expect(typeof outboxHandlers[topic]).toBe('function');
    }
    expect(outboxHandlers['staff_access.started']).toBeTypeOf('function');
  });

  it('email the admins of the tenant, and nobody else, once per event', async () => {
    // Only the inbox files written since this test began are opened (`readFakeInboxSince`): the
    // shared inbox holds the mail of every other test of the run, and reading all of it for each
    // of the dozen reads below took this test past 5 s under a whole suite.
    const since = Date.now();
    const inbox = (to: string) => readFakeInboxSince(to, since);
    const expiring = await pending(hostOf('exp'));
    const failing = await active(hostOf('fail'));
    const dropping = await active(hostOf('drop'));
    hosting.answers.set(failing, false);
    hosting.answers.set(dropping, false);
    await rules(); // the warnings of both
    await advance(48 * HOUR + MIN);
    // `failing` recovers; `dropping` stays down; `expiring` is 48 h old only, so make it older.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_domains set requested_at = now() - interval '8 days'
                where tenant_id = $1 and hostname = $2`,
        [ws.tenantId, expiring],
      ),
    );
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_domains set failing_since = null, checked_at = null
                where tenant_id = $1 and hostname = $2`,
        [ws.tenantId, failing],
      ),
    );
    hosting.answers.set(failing, true);
    await rules();
    expect(await rowOf(expiring)).toBeUndefined();
    expect(await rowOf(dropping)).toBeUndefined();

    const admin = ws.members.admin.email;
    const others = [ws.members.sales, ws.members.viewer, ws.members.limited, ws.mover].map(
      (m) => m.email,
    );
    const before = new Map<string, number>();
    for (const to of [admin, ...others]) before.set(to, (await inbox(to)).length);

    const sentBefore = await emailsSent();
    const drained = await processOutbox({ handlers: outboxHandlers, tenantId: ws.tenantId });
    expect(drained.failed).toBe(0);
    const mail = (await inbox(admin)).slice(before.get(admin));
    // Each message is counted as `emails_sent` of this tenant (design part 11, 2.19).
    expect(await emailsSent()).toBe(sentBefore + mail.length);
    const about = (name: string) => mail.filter((m) => m.subject.includes(name));
    expect(about(expiring)).toHaveLength(1);
    expect(about(expiring)[0]?.subject).toMatch(/expired/);
    expect(about(failing)).toHaveLength(1);
    expect(about(failing)[0]?.text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
    // `dropping` has two events: the warning of the first failure and the disconnection.
    expect(about(dropping)).toHaveLength(2);
    expect(
      about(dropping)
        .map((m) => m.subject)
        .sort(),
    ).toEqual([`${dropping} no longer points to your workspace`, `${dropping} was disconnected`]);
    for (const to of others) {
      expect(await inbox(to)).toHaveLength(before.get(to) as number);
    }
    // Processed events are not sent again.
    await processOutbox({ handlers: outboxHandlers, tenantId: ws.tenantId });
    expect((await inbox(admin)).slice(before.get(admin))).toHaveLength(mail.length);
    expect(await emailsSent()).toBe(sentBefore + mail.length);
  });

  it('an event that is sent again, because its end was not stored, mails nobody twice', async () => {
    const hostname = `again.${newId()}.example.com`;
    const event = {
      id: newId(),
      tenantId: ws.tenantId,
      topic: 'domains.failing',
      payload: { hostname },
      attempts: 0,
    };
    const about = async () =>
      (await readFakeInbox(ws.members.admin.email)).filter((m) => m.text.includes(hostname)).length;
    const sentBefore = await emailsSent();
    await domainFailing(event);
    await domainFailing(event);
    expect(await about()).toBe(1);
    expect(await emailsSent()).toBe(sentBefore + 1);
    // Another event about the same name is another mail.
    await domainFailing({ ...event, id: newId() });
    expect(await about()).toBe(2);
  });

  it('refuse an event without a hostname, so the outbox keeps it', async () => {
    await expect(
      domainFailing({
        id: newId(),
        tenantId: ws.tenantId,
        topic: 'domains.failing',
        payload: {},
        attempts: 0,
      }),
    ).rejects.toThrow(/hostname/);
  });
});

// ---------- the CNAME target ----------

describe('HOSTING_CNAME_TARGET', () => {
  const settings = (env: Record<string, string | undefined>) => {
    vi.stubEnv('APP_DOMAIN', 'example.com');
    vi.stubEnv('TENANT_DOMAIN', 'example-ws.com');
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  };
  const get = (path: string) =>
    createApp().fetch(new Request(`https://app.example.com${path}`, { method: 'GET' }));

  it('is required with a hosting token in production: every route 503, health names the reason', async () => {
    settings({
      APP_ENV: 'production',
      HOSTING_API_TOKEN: 'token',
      HOSTING_CNAME_TARGET: undefined,
    });
    expect(hostingSettingsProblem()).not.toBeNull();
    for (const path of ['/api/health', '/api/build', '/api/nowhere']) {
      const res = await get(path);
      expect(res.status, path).toBe(503);
      expect(await res.json()).toEqual({ ok: false, reason: HOSTING_CNAME_MISSING });
    }
    expect(HOSTING_CNAME_MISSING).toBe('hosting-cname-missing');
    settings({ HOSTING_CNAME_TARGET: '   ' });
    expect(hostingSettingsProblem()).not.toBeNull();
  });

  it('serves once it is set, and the tenant-domain refusal keeps its own reason', async () => {
    settings({
      APP_ENV: 'production',
      HOSTING_API_TOKEN: 'token',
      HOSTING_CNAME_TARGET: 'edge.example.net',
    });
    expect(hostingSettingsProblem()).toBeNull();
    expect((await get('/api/nowhere')).status).not.toBe(503);

    vi.stubEnv('TENANT_DOMAIN', '');
    vi.stubEnv('HOSTING_CNAME_TARGET', '');
    const res = await get('/api/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: 'tenant-domain-invalid' });
  });

  it('is not required without a token, or outside production', () => {
    settings({
      APP_ENV: 'production',
      HOSTING_API_TOKEN: undefined,
      HOSTING_CNAME_TARGET: undefined,
    });
    expect(hostingSettingsProblem()).toBeNull();
    settings({
      APP_ENV: 'development',
      HOSTING_API_TOKEN: 'token',
      HOSTING_CNAME_TARGET: undefined,
    });
    expect(hostingSettingsProblem()).toBeNull();
    settings({
      APP_ENV: ' Production ',
      HOSTING_API_TOKEN: 'token',
      HOSTING_CNAME_TARGET: undefined,
    });
    expect(hostingSettingsProblem()).not.toBeNull();
  });

  describe('the record shown to tenants', () => {
    const stubProvider = () =>
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: URL) => {
          const path = url.pathname;
          const json = path.includes('/config')
            ? { misconfigured: false, recommendedCNAME: [{ value: 'c.vercel-dns-9.com.' }] }
            : { verified: true };
          return new Response(JSON.stringify(json), { status: 200 });
        }),
      );

    it('is the configured target, never the provider recommendation', async () => {
      stubProvider();
      settings({
        APP_ENV: 'production',
        HOSTING_API_TOKEN: 'token',
        HOSTING_PROJECT_ID: 'prj',
        HOSTING_CNAME_TARGET: 'Edge.Example.Net.',
      });
      expect((await checkDomain('a.example.org')).record).toEqual({
        type: 'CNAME',
        name: 'a.example.org',
        value: 'Edge.Example.Net',
      });
    });

    it('is cname.vercel-dns.com outside production when nothing is configured and the provider is silent', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status: 404 })),
      );
      settings({
        APP_ENV: 'development',
        HOSTING_API_TOKEN: 'token',
        HOSTING_PROJECT_ID: 'prj',
        HOSTING_CNAME_TARGET: undefined,
      });
      expect((await checkDomain('b.example.org')).record.value).toBe('cname.vercel-dns.com');
    });
  });
});
