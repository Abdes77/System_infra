// The periodic check's portal path (T20ES03b, docs/design/part-20.md 2.23 and 3.3; spec Q20.54):
// T01A's job `domainRecheckJob` applies the same clock rules to the portal's names of a tenant
// that has `portal.domains`. A pending portal name expires after 7 days, an active one is checked
// hourly, the admins are warned at the first failure only (the email speaks of the "portal
// address"), 48 hours of failure disconnect it; expiry and deactivation end the name's portal
// sessions (`portal.domain.removed`) and nothing else: B's row with the same `host` string stays.
// An error of the portal project (its unavailable rule included) records nothing; a tenant without
// the key is never asked for `portal_domain_due`; a payload with an unknown scope makes the
// handler throw. The clock: `advance` moves every clock of the tenant's portal rows back by the
// span (what time passing does to `portal_domain_due` and `domainAction` alike). The portal
// hosting is a fake that records what it is asked; the job's seams, no fake timers. Tenants and
// names of this file only.
//
// The portal on the name after the end: the name stays in this process's 30 s resolve cache from
// the sign-in on it (the job runs in the cron route's process and drops nothing here), as in any
// process still holding it, so the refusal there is the session read's 401.
import { type DbTarget, type DueDomain, platformApi, processOutbox } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { outboxHandlers } from '../../src/cron.ts';
import {
  DOMAINS_PER_CALL,
  type DomainJobHosting,
  type DomainJobOptions,
  domainRecheckJob,
  type PortalDomainJobPlatform,
} from '../../src/custom-domains.ts';
import { domainExpired } from '../../src/domain-events.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser, seedTenant } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Side {
  tenantId: string;
  owner: string;
  defaultHost: string;
  email: string;
  portalUserId: string;
  target: DbTarget;
}

const run = unique('prl');
/** A portal name of this file: under a parent no tenant's subdomain address has. */
const name = (label: string): string => `${label}.${run}.example.test`;

let a: Side;
let b: Side;
let plain: Side;

/** The tenant database `tenantId` lives in. */
async function targetOf(tenantId: string): Promise<DbTarget> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ database_id: string }>('select database_id from platform.tenants where id = $1', [
      tenantId,
    ]),
  );
  return !row || row.database_id === 'main' ? 'tenant' : `tenant:${row.database_id}`;
}

/**
 * A tenant with an active portal user and the feature keys `keys`: A is a CRM workspace (its
 * admin gets the domain emails), B and the tenant without the key are plain tenants.
 */
async function side(label: string, keys: string[]): Promise<Side> {
  let tenantId: string;
  let subdomain: string;
  let owner: string;
  if (label === 'a') {
    const w = await crmWorkspace();
    tenantId = w.tenantId;
    subdomain = w.host.split('.')[0] as string;
    owner = w.members.admin.email;
  } else {
    owner = `${label}-owner-${run}@example.test`;
    const t = await seedTenant({
      subdomain: unique(`prl${label}`),
      plan: 'standard',
      users: [owner],
    });
    tenantId = t.tenantId;
    subdomain = t.subdomain;
  }
  for (const key of keys) await grantTenantFeature(tenantId, key);
  const email = `${label}-portal-${run}@example.test`;
  const { portalUserId } = await seedPortalUser({ tenantId, email, status: 'active' });
  return {
    tenantId,
    owner,
    defaultHost: portalHostFor(subdomain),
    email,
    portalUserId,
    target: await targetOf(tenantId),
  };
}

beforeAll(async () => {
  a = await side('a', ['portal.domains']);
  b = await side('b', ['portal.domains']);
  plain = await side('p', []);
}, 60_000);

// ---------- the world: rows, the clock, the hosting, the tenant tables ----------

interface PortalRow {
  hostname: string;
  status: string;
  requested_at: Date;
  checked_at: Date | null;
  failing_since: Date | null;
}
const rowsOf = (t: Side) =>
  withConn('migrator', 'platform', (c) =>
    c.query<PortalRow>(
      `select hostname, status, requested_at, checked_at, failing_since
         from platform.portal_domains where tenant_id = $1 order by hostname`,
      [t.tenantId],
    ),
  );
const rowOf = async (t: Side, hostname: string) =>
  (await rowsOf(t)).find((r) => r.hostname === hostname);

/** Time passes for `t`: every clock of its portal names lies `ms` further in the past. */
const advance = (t: Side, ms: number) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.portal_domains
          set requested_at = requested_at - $2 * interval '1 millisecond',
              checked_at = checked_at - $2 * interval '1 millisecond',
              failing_since = failing_since - $2 * interval '1 millisecond'
        where tenant_id = $1`,
      [t.tenantId, ms],
    ),
  );

async function pending(t: Side, hostname: string): Promise<string> {
  await platformApi().portal_domain_request(t.tenantId, hostname);
  return hostname;
}
async function active(t: Side, hostname: string): Promise<string> {
  await pending(t, hostname);
  await platformApi().portal_domain_activate(t.tenantId, hostname);
  return hostname;
}
/** Takes off what a case left of `t`'s portal names. */
async function clear(t: Side): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.portal_domains where tenant_id = $1', [t.tenantId]),
  );
}

/** A query in `t`'s tenant database as the migrator. */
async function inTenant<T>(t: Side, text: string, params: unknown[]): Promise<T[]> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

const sessionIdsOn = async (t: Side, host: string) =>
  (
    await inTenant<{ id: string }>(
      t,
      'select id from tenant.portal_sessions where tenant_id = $1::uuid and host = $2 order by id',
      [t.tenantId, host],
    )
  ).map((r) => r.id);

/** B's session row with the `host` string of A's portal name, planted as `erp_migrator`. */
async function plantB(host: string): Promise<string> {
  const id = newId();
  await inTenant(
    b,
    `insert into tenant.portal_sessions
       (tenant_id, id, portal_user_id, token_hash, host, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, now() + interval '1 day')`,
    [b.tenantId, id, b.portalUserId, `planted-${id}`, host],
  );
  return id;
}

const auditOf = (t: Side, hostname: string) =>
  inTenant<{ action: string; detail: Record<string, unknown> }>(
    t,
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_id = $2 order by at, id`,
    [t.tenantId, hostname],
  );
const eventsOf = async (t: Side, hostname: string) =>
  (
    await inTenant<{ topic: string; payload: Record<string, unknown> }>(
      t,
      `select topic, payload from tenant.outbox
        where tenant_id = $1::uuid and payload->>'hostname' = $2 order by created_at, id`,
      [t.tenantId, hostname],
    )
  ).map((r) => ({ topic: r.topic, payload: r.payload }));

/** A portal hosting whose answers the test scripts; it records every call. */
function fakeHosting() {
  const answers = new Map<string, boolean | 'error'>();
  const checks: string[] = [];
  const removed: string[] = [];
  const options: DomainJobHosting = {
    check: async (hostname) => {
      checks.push(hostname);
      const answer = answers.get(hostname) ?? true;
      if (answer === 'error') throw new Error('hosting: the provider answered 500');
      return { verified: answer };
    },
    remove: async (hostname) => {
      removed.push(hostname);
    },
  };
  return { answers, checks, removed, options };
}

/** The real portal functions, each call recorded by name. */
function recordingPlatform() {
  const real = platformApi();
  const calls: string[] = [];
  const platform: PortalDomainJobPlatform = {
    tenant_runtime: (tenantId) => {
      calls.push('tenant_runtime');
      return real.tenant_runtime(tenantId);
    },
    portal_domain_due: (tenantId) => {
      calls.push('portal_domain_due');
      return real.portal_domain_due(tenantId);
    },
    portal_domain_check_record: (tenantId, hostname, ok) => {
      calls.push('portal_domain_check_record');
      return real.portal_domain_check_record(tenantId, hostname, ok);
    },
    portal_domain_deactivate: (tenantId, hostname) => {
      calls.push('portal_domain_deactivate');
      return real.portal_domain_deactivate(tenantId, hostname);
    },
  };
  return { calls, platform };
}

let hosting: ReturnType<typeof fakeHosting>;
beforeEach(async () => {
  hosting = fakeHosting();
  await clear(a);
  await clear(plain);
});

const budget = { remainingMs: () => 1000, expired: () => false };
const runJob = (t: Side, extra: DomainJobOptions = {}) =>
  domainRecheckJob({ portalHosting: hosting.options, ...extra }).run(t.tenantId, budget);

const portal = portalApp();
const me = (session: { cookie: string }, host: string) =>
  portal.as(session, host).call('portal.me');

/** The admin mail of A about `hostname` since `since`. */
const mailAbout = async (since: number, hostname: string) =>
  (await readFakeInboxSince(a.owner, since)).filter((m) => m.subject.includes(hostname));

/** After the end of `n`: the old token is refused on the name and on A's default host. */
async function expectEnded(n: string, onName: { cookie: string }, plantedB: string) {
  expect((await me(onName, n)).status).toBe(401);
  expect((await me(onName, a.defaultHost)).status).toBe(401);
  expect(await sessionIdsOn(a, n)).toEqual([]);
  expect(await sessionIdsOn(b, n)).toEqual([plantedB]);
}

// ---------- the rules ----------

describe('a pending portal name', () => {
  it('expires after 7 days: audit and event, the hosting, the row, then its sessions', async () => {
    // A name connected, signed in on, then pending again with its old session (a crash between a
    // removal and its session deletion, then a new request): the expiry ends that session too.
    const n = await active(a, name('exp'));
    const onName = await portalSignIn(a.email, n);
    expect((await me(onName, n)).status).toBe(200);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.portal_domains set status = 'pending', verified_at = null where hostname = $1`,
        [n],
      ),
    );
    const plantedB = await plantB(n);
    expect(await sessionIdsOn(a, n)).toHaveLength(1);

    await advance(a, 7 * DAY - 2 * MIN);
    await runJob(a);
    expect(await rowOf(a, n)).toMatchObject({ status: 'pending' });
    expect(await auditOf(a, n)).toEqual([]);
    expect(hosting.removed).toEqual([]);

    await advance(a, 3 * MIN);
    await runJob(a);
    expect(await rowOf(a, n)).toBeUndefined();
    expect(hosting.removed).toEqual([n]);
    expect(hosting.checks).toEqual([]);
    expect(await auditOf(a, n)).toEqual([
      { action: 'portal.domain.expire', detail: { hostname: n, scope: 'portal' } },
      {
        action: 'portal.domain.removed',
        detail: { hostname: n, sessionsEnded: 1, reason: 'expired' },
      },
    ]);
    expect(await eventsOf(a, n)).toEqual([
      { topic: 'domains.expired', payload: { hostname: n, scope: 'portal' } },
      {
        topic: 'portal.domain.removed',
        payload: { hostname: n, sessionsEnded: 1, reason: 'expired' },
      },
    ]);
    await expectEnded(n, onName, plantedB);
  });

  it('activates when it verifies only with portal.domains; a tenant without it is never asked for portal_domain_due', async () => {
    // A tenant without the key, with a young pending name that verifies, an expired one and an
    // active one failing for 49 hours: nothing of them is touched.
    const old = await pending(plain, name('pold'));
    const failing = await active(plain, name('pfail'));
    await platformApi().portal_domain_check_record(plain.tenantId, failing, false);
    await advance(plain, 7 * DAY + MIN);
    const young = await pending(plain, name('pyoung'));
    const before = await rowsOf(plain);
    vi.stubEnv('HOSTING_MOCK_VERIFIED', [young, name('ayoung')].join(','));
    const recorded = recordingPlatform();
    await runJob(plain, { portalPlatform: recorded.platform });
    expect(recorded.calls).toEqual(['tenant_runtime']);
    expect(hosting.checks).toEqual([]);
    expect(hosting.removed).toEqual([]);
    expect(await rowsOf(plain)).toEqual(before);
    expect(before.map((r) => [r.hostname, r.status]).sort()).toEqual(
      [
        [young, 'pending'],
        [old, 'pending'],
        [failing, 'active'],
      ].sort(),
    );

    // A, with the key: its pending name that verifies becomes active.
    const own = await pending(a, name('ayoung'));
    await runJob(a);
    expect(await rowOf(a, own)).toMatchObject({ status: 'active' });
    expect((await auditOf(a, own)).map((r) => r.action)).toEqual(['portal.domain.activate']);
    await clear(a);
    await clear(plain);
  });
});

describe('an active portal name', () => {
  it('is checked hourly, warns once at the first failure, and is disconnected after 48 hours with its sessions', async () => {
    const since = Date.now();
    const n = await active(a, name('act'));
    const onName = await portalSignIn(a.email, n);
    const onDefault = await portalSignIn(a.email, a.defaultHost);
    const plantedB = await plantB(n);

    hosting.answers.set(n, false);
    await runJob(a);
    expect(hosting.checks).toEqual([n]);
    const first = await rowOf(a, n);
    expect(first?.failing_since).toBeInstanceOf(Date);
    await advance(a, 61 * MIN);
    await runJob(a);
    expect(hosting.checks).toEqual([n, n]);
    // Still failing since the first check; one warning only.
    expect((await auditOf(a, n)).map((r) => r.action)).toEqual(['portal.domain.warn']);
    const [warn] = await eventsOf(a, n);
    expect(warn).toMatchObject({
      topic: 'domains.failing',
      payload: { hostname: n, scope: 'portal', deactivatesAt: expect.any(String) },
    });

    expect((await processOutbox({ handlers: outboxHandlers, tenantId: a.tenantId })).failed).toBe(
      0,
    );
    const warned = await mailAbout(since, n);
    expect(warned).toHaveLength(1);
    expect(warned[0]?.subject).toContain('portal address');
    expect(warned[0]?.text).toContain('portal address');
    expect(warned[0]?.text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
    expect((await me(onName, n)).status).toBe(200);

    await advance(a, 48 * HOUR);
    await runJob(a);
    expect(hosting.checks).toEqual([n, n]);
    expect(hosting.removed).toEqual([n]);
    expect(await rowOf(a, n)).toBeUndefined();
    expect((await auditOf(a, n)).map((r) => [r.action, r.detail.sessionsEnded])).toEqual([
      ['portal.domain.warn', undefined],
      ['portal.domain.deactivate', undefined],
      ['portal.domain.removed', 1],
    ]);
    expect((await eventsOf(a, n)).map((e) => [e.topic, e.payload.scope])).toEqual([
      ['domains.failing', 'portal'],
      ['domains.deactivated', 'portal'],
      ['portal.domain.removed', undefined],
    ]);
    await expectEnded(n, onName, plantedB);
    // A's session on its default host lives on.
    expect((await me(onDefault, a.defaultHost)).status).toBe(200);

    expect((await processOutbox({ handlers: outboxHandlers, tenantId: a.tenantId })).failed).toBe(
      0,
    );
    const mail = await mailAbout(since, n);
    expect(mail).toHaveLength(2);
    const gone = mail.find((m) => m.subject.includes('disconnected'));
    expect(gone?.subject).toContain('portal address');
    expect(gone?.text).toContain('portal address');
    expect(gone?.text).not.toMatch(/settings/);
  });

  it('has its own DOMAINS_PER_CALL: a full workspace call leaves the portal names their turn', async () => {
    // The workspace side has more due names than one call takes (a seam: real rows would need
    // many workspaces' domains); the portal side is still worked on in the same call.
    const p1 = await active(a, name('own1'));
    const p2 = await active(a, name('own2'));
    const workspaceChecks: string[] = [];
    const workspaceDue: DueDomain[] = Array.from({ length: DOMAINS_PER_CALL + 1 }, (_, i) => ({
      hostname: `ws${i}.${run}.example.test`,
      status: 'active',
      requestedAt: new Date(Date.now() - DAY),
      checkedAt: null,
      failingSince: null,
    }));
    await runJob(a, {
      platform: {
        domain_due: async () => workspaceDue,
        domain_check_record: async () => null,
        domain_deactivate: async () => 0,
      },
      hosting: {
        check: async (hostname) => {
          workspaceChecks.push(hostname);
          return { verified: true };
        },
        remove: async () => {},
      },
    });
    expect(workspaceChecks).toHaveLength(DOMAINS_PER_CALL);
    expect([...hosting.checks].sort()).toEqual([p1, p2].sort());
    expect((await rowOf(a, p1))?.checked_at).toBeInstanceOf(Date);
    expect((await rowOf(a, p2))?.checked_at).toBeInstanceOf(Date);
    await clear(a);
  });

  it('records nothing on an error of the portal project, its unavailable rule included', async () => {
    const n = await active(a, name('err'));
    hosting.answers.set(n, false);
    await runJob(a);
    const failing = await rowOf(a, n);
    expect(failing?.failing_since).toBeInstanceOf(Date);
    await advance(a, 61 * MIN);
    const due = await rowOf(a, n);

    // The provider answers an error: no record, the 48-hour clock neither starts again nor resets.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    hosting.answers.set(n, 'error');
    await runJob(a);
    expect(hosting.checks).toEqual([n, n]);
    expect(await rowOf(a, n)).toEqual(due);

    // The portal project is unavailable (a token, no HOSTING_PORTAL_PROJECT_ID): the default
    // hosting throws before any call, and nothing is recorded either.
    vi.stubEnv('HOSTING_API_TOKEN', 'test-token');
    vi.stubEnv('HOSTING_PROJECT_ID', 'prj_client');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', '');
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (input: URL | string | Request) => {
      calls.push(String(input instanceof Request ? input.url : input));
      return new Response('{}', { status: 200 });
    });
    await domainRecheckJob().run(a.tenantId, budget);
    expect(calls).toEqual([]);
    expect(await rowOf(a, n)).toEqual(due);
    expect(logged.mock.calls.map((c) => String(c[0])).join('\n')).toMatch(
      /portal domains: the hosting could not be asked/,
    );
    expect((await auditOf(a, n)).map((r) => r.action)).toEqual(['portal.domain.warn']);
    await clear(a);
  });
});

describe('the handlers', () => {
  it('throw on a payload with an unknown scope, and send nothing', async () => {
    const since = Date.now();
    const n = name('scope');
    await expect(
      domainExpired({
        id: newId(),
        tenantId: a.tenantId,
        topic: 'domains.expired',
        payload: { hostname: n, scope: 'other' },
        attempts: 0,
      }),
    ).rejects.toThrow(/scope/);
    expect(await mailAbout(since, n)).toEqual([]);
  });
});
