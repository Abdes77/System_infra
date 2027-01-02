// T11DS03b: the alert rules (TS6CS11 adds `database_last_open`, its cases in
// test/databases/capacity.test.ts) of track T11D (design 2.21, Q11.44, contract section 6). Each
// rule's `evaluate` on planted platform rows and a scratch queue: its condition at the threshold
// and none below it, with the key and params of the contract. Everything is the file's own: three
// tenants (one closed), database ids `t11d_<suffix>...`, worker ids through `workerIds`, failures
// of the file's tenants, months of a year no other file uses (the clock of this file is in that
// year), its own cursor prefix, and `parts` passed explicitly. Configuration through deps
// (`alert.env`), never `process.env`.
import { randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { openQueue, type Queue } from '@erp/db/queue';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchInState,
  scratchQueue,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadDbEnv } from '../../../db/src/env.ts';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { credentialAad, loadRoleKeys, sealSecret } from '../../../db/src/seal.ts';
import { on, tenantUrl } from '../../../db/test/ops-role/support.ts';
import { EXPERIMENT_ALERT_STATEMENTS } from '../../src/experiments/alerts.ts';
import {
  CREDITS_PENDING_RULE,
  FLEET_RULES,
  ISOLATION_DEFECT_RULE,
  JOBS_FAILING_RULE,
  rulesPart,
  SIGNUP_PLAN_RULE,
  signupPlanRule,
  TENANT_BAD_RULE,
  WORKER_DOWN_RULE,
} from '../../src/fleet/alert-rules.ts';
import { type AlertRule, defineAlertRule, evaluateRules } from '../../src/fleet/alerts.ts';
import {
  BILLING_EVENT_OPEN_RULE,
  billingEventOpenRule,
  openBillingEvents,
} from '../../src/fleet/billing-events.ts';
import en from '../../src/fleet/locales/en.json' with { type: 'json' };
import { staffNotEnrolledRule } from '../../src/fleet/staff-enrolment.ts';
import { runFleetTick } from '../../src/fleet/tick.ts';
import { asMigrator, creditsLock, SLOW } from '../credits/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
const SUFFIX = newId().replaceAll('-', '').slice(-10);
const PREFIX = `t11d_rules${SUFFIX}`;
// A year of this file only: its months and its alerts' times are its own.
const YEAR = 2200 + (Number.parseInt(SUFFIX.slice(0, 6), 16) % 700);
const NOW = new Date(`${YEAR}-05-07T00:00:00.000Z`);
const at = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1000);
const DB_W = `t11d_${SUFFIX}_w`;
const DB_I = [`t11d_${SUFFIX}_i1`, `t11d_${SUFFIX}_i2`, `t11d_${SUFFIX}_i3`] as const;
const MAIL = `t11d-rules-${SUFFIX}@example.test`;
const ENV = { ALERT_EMAILS: MAIL };
const month = (m: number): string => `${YEAR}-${String(m).padStart(2, '0')}`;

const tenants: string[] = [];
let bad: string; // an active tenant in bad health
let watch: string; // an active tenant in watch
let closed: string; // a closed tenant whose last snapshot is bad
const workers = {
  down: newId(), // a worker seen 301 seconds ago
  edge: newId(), // seen exactly 5 minutes ago
  old: newId(), // seen just over 24 hours ago
  staff: newId(), // a staff worker seen 10 minutes ago
};
const failures: string[] = [];
const checks: string[] = [];
let scratch: ScratchQueue;
const queueOf = async (): Promise<Queue> => scratch.queue;

/** Statements as the owner of a database of `scratchInState`. */
const asOwner = (env: Record<string, string>, statements: string[]) =>
  on(tenantUrl(env), async (sql) => {
    for (const statement of statements) await sql.unsafe(statement);
  });

const addFailures = async (tenantId: string, n: number): Promise<void> => {
  for (let i = 0; i < n; i++) {
    const id = newId();
    failures.push(id);
    await scratch.queue.failures.add({
      id,
      queue: 'bulk',
      job: `t11d.rules${SUFFIX}`,
      tenantId,
      attempts: 3,
      code: 'internal',
      message: 'it failed',
    });
  }
};

const plantCheck = (checkedAt: Date, databases: unknown[]) => {
  const id = newId();
  checks.push(id);
  return withConn('admin', 'platform', (c) =>
    c.query(
      `insert into platform.isolation_checks (id, checked_at, ok, duration_ms, databases)
       values ($1::uuid, $2::timestamptz, false, 5, $3::text::jsonb)`,
      [id, checkedAt.toISOString(), JSON.stringify(databases)],
    ),
  ).then(() => id);
};

/**
 * The months of this file's year: 04 computed and not applied, 03 applied, 02 not computed, 01
 * computed and not applied but outside the window of the last three complete months.
 */
const MONTHS: [string, boolean, boolean][] = [
  [month(4), true, false],
  [month(3), true, true],
  [month(2), false, false],
  [month(1), true, false],
];
const clearMonths = () =>
  asMigrator('delete from platform.uptime_months where month >= $1::date and month < $2::date', [
    `${YEAR}-01-01`,
    `${YEAR + 1}-01-01`,
  ]);

/**
 * Plants the months for the tests of the describe block it is called in, and holds the lock of the
 * credits tests from before the planting until they are read and gone: a change of the credit
 * schedule there resets `computed_at` of every month that is not applied, whoever planted it. The
 * wait for the lock is in the hook, so no test's limit pays for it. Nothing of this file is locked
 * when the lock is asked for, and no credits test waits for a row of this file.
 */
function withMonths(): void {
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    let free = () => {};
    const freed = new Promise<void>((resolve) => {
      free = resolve;
    });
    let ready = () => {};
    const planted = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const held = creditsLock(async () => {
      try {
        for (const [m, computed, applied] of MONTHS) {
          await asMigrator(
            `insert into platform.uptime_months (month, availability_pct, source, computed_at, applied_at)
             values ($1::date, 99.5, 'manual', $2::timestamptz, $3::timestamptz)`,
            [`${m}-01`, computed ? NOW.toISOString() : null, applied ? NOW.toISOString() : null],
          );
        }
        ready();
        await freed;
      } finally {
        await clearMonths();
      }
    });
    release = async () => {
      free();
      await held;
    };
    await Promise.race([planted, held]);
  }, SLOW);
  afterAll(() => release?.());
}

const RULE_CODES = FLEET_RULES.map((r) => r.code);
const EXPERIMENT_RULES = new Set(Object.keys(EXPERIMENT_ALERT_STATEMENTS));
const EXPERIMENT_TITLES = Object.entries(en.alerts)
  .filter(([code]) => EXPERIMENT_RULES.has(code.replace(/_no_test$/, '')))
  .map(([, { title }]) => title);
const COUNT_CODE = `t11d_${SUFFIX}_count`;

beforeAll(async () => {
  // `standard` as `pnpm seed:platform` makes it, so its own rule finds nothing here.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.plans as p (key, name, public) values ('standard', 'Standard', true)
       on conflict (key) do update set public = true, status = 'active'
        where not p.public or p.status <> 'active'`,
    ),
  );
  for (const status of ['active', 'active', 'closed'] as const) {
    tenants.push((await createTestTenant({ status })).tenantId);
  }
  [bad, watch, closed] = tenants as [string, string, string];
  await withConn('migrator', 'platform', async (c) => {
    const plant = (tenantId: string, state: string, reasons: unknown[]) =>
      c.query(
        `insert into platform.tenant_health (tenant_id, refreshed_at, state, reasons)
         values ($1::uuid, $2::timestamptz, $3, $4::text::jsonb)`,
        [tenantId, at(-60).toISOString(), state, JSON.stringify(reasons)],
      );
    await plant(bad, 'bad', [{ code: 'inactive' }, { code: 'jobs_failing', value: 12 }]);
    await plant(watch, 'watch', [{ code: 'jobs_failing', value: 2 }]);
    await plant(closed, 'bad', [{ code: 'errors_high', value: 80 }]);
  });
  scratch = await scratchQueue();
  const beat = (id: string, kind: 'worker' | 'staff', seconds: number) =>
    scratch.queue.beat({ id, kind, queues: ['bulk'] }, { at: at(-seconds) });
  await beat(workers.down, 'worker', 301);
  await beat(workers.edge, 'worker', 300);
  await beat(workers.old, 'worker', 86_401);
  await beat(workers.staff, 'staff', 600);
}, 60_000);

afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `delete from platform.alerts
        where (rule = any($1::text[]) and first_seen_at >= $2::timestamptz
               and first_seen_at < $3::timestamptz)
           or rule = $4`,
      [RULE_CODES, `${YEAR}-01-01T00:00:00Z`, `${YEAR + 1}-01-01T00:00:00Z`, COUNT_CODE],
    );
    await c.query('delete from platform.isolation_checks where id = any($1::uuid[])', [checks]);
    await c.query('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [
      tenants,
    ]);
    await c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}.%`]);
  });
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where id = any($1::uuid[])', [failures]);
    await c.query('delete from jobs.workers where id = any($1::uuid[])', [Object.values(workers)]);
  });
  await scratch?.drop();
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

describe('the rules', () => {
  it('have the codes, severities, subjects and intervals of the contract', () => {
    expect(
      FLEET_RULES.map((r) => [r.code, r.severity, r.subjectKind, r.everySeconds, r.params]),
    ).toEqual([
      [
        'tenant_bad',
        'warning',
        'tenant',
        900,
        {
          tenantId: 'uuid',
          reason: ['errors_high', 'jobs_failing', 'near_limit', 'inactive', 'unreadable'],
          refreshedAt: 'time',
        },
      ],
      [
        'worker_down',
        'critical',
        'database',
        60,
        { databaseId: 'databaseId', kind: ['worker', 'staff'] },
      ],
      ['jobs_failing', 'warning', 'platform', 300, { open: 'count' }],
      [
        'isolation_defect',
        'critical',
        'database',
        300,
        { databaseId: 'databaseId', defects: 'count', checkId: 'uuid' },
      ],
      ['credits_pending', 'info', 'platform', 3600, { month: 'month' }],
      [
        'database_last_open',
        'warning',
        'database',
        300,
        { databaseId: 'databaseId', reason: ['tenants', 'bytes'], percent: 'count' },
      ],
      [
        'signup_plan_unavailable',
        'critical',
        'platform',
        300,
        { state: ['missing', 'retired', 'not_public'] },
      ],
      ['finder_canary_missing', 'warning', 'platform', 3600, {}],
      ['billing_event_open', 'warning', 'platform', 3600, { open: 'count' }],
      [
        'oauth_client_refused',
        'critical',
        'platform',
        300,
        {
          connector: [
            'google_calendar',
            'microsoft_calendar',
            'airtable_signin',
            'jobber',
            'google_sheets',
            'google_contacts',
            'google_ads',
            'meta_ads',
            'microsoft_ads',
            'tiktok_ads',
            'linkedin_ads',
            'microsoft_contacts',
          ],
          code: [
            'oauth_invalid_client',
            'oauth_unauthorized_client',
            'oauth_invalid_request',
            'oauth_invalid_scope',
            'oauth_unsupported_grant_type',
            'oauth_deleted_client',
            'http_401',
          ],
        },
      ],
      [
        'oauth_refusal_unlisted',
        'warning',
        'platform',
        300,
        {
          connector: [
            'google_calendar',
            'microsoft_calendar',
            'airtable_signin',
            'jobber',
            'google_sheets',
            'google_contacts',
            'google_ads',
            'meta_ads',
            'microsoft_ads',
            'tiktok_ads',
            'linkedin_ads',
            'microsoft_contacts',
          ],
          code: 'code',
        },
      ],
      [
        'oauth_vendor_away',
        'warning',
        'platform',
        300,
        {
          connector: [
            'google_calendar',
            'microsoft_calendar',
            'airtable_signin',
            'jobber',
            'google_sheets',
            'google_contacts',
            'google_ads',
            'meta_ads',
            'microsoft_ads',
            'tiktok_ads',
            'linkedin_ads',
            'microsoft_contacts',
          ],
        },
      ],
      ['signin_rule_unmet', 'warning', 'platform', 3600, { count: 'count' }],
      ['staff_not_enrolled', 'warning', 'platform', 3600, { staffId: 'uuid' }],
      [
        'experiment_figures_missing',
        'warning',
        'platform',
        3600,
        { test: 'uuid', count: 'count', percent: 'number' },
      ],
      ['experiment_waits', 'warning', 'platform', 300, { test: 'uuid', tenantId: 'uuid' }],
      ['experiment_applied', 'warning', 'platform', 300, { test: 'uuid', tenantId: 'uuid' }],
      [
        'experiment_returned',
        'warning',
        'platform',
        300,
        { test: 'uuid', tenantId: 'uuid', at: 'time' },
      ],
      [
        'experiment_worse',
        'warning',
        'platform',
        300,
        { test: 'uuid', tenantId: 'uuid', at: 'time' },
      ],
      [
        'experiment_undo_blocked',
        'warning',
        'platform',
        300,
        { test: 'uuid', tenantId: 'uuid', at: 'time', apply: 'uuid' },
      ],
      [
        'experiment_none_allowed',
        'critical',
        'platform',
        60,
        { test: 'uuid', tenantId: 'uuid', count: 'count', at: 'time' },
      ],
      [
        'experiment_watch_silent',
        'critical',
        'platform',
        60,
        { test: 'uuid', tenantId: 'uuid', at: 'time' },
      ],
      [
        'ads_funds_alarm',
        'critical',
        'tenant',
        300,
        {
          tenantId: 'uuid',
          code: [
            'invoice_mismatch',
            'paid_without_money',
            'refund_failed',
            'dispute',
            'fee_missing',
            'share_open',
          ],
          count: 'count',
        },
      ],
      ['ads_funds_stranger', 'critical', 'platform', 300, { count: 'count' }],
      [
        'sites_main_domain',
        'critical',
        'tenant',
        300,
        {
          tenantId: 'uuid',
          siteId: 'uuid',
          reason: ['not_active', 'staff_lost', 'more_than_one'],
        },
      ],
      ['sites_flagged_live', 'critical', 'tenant', 300, { tenantId: 'uuid', siteId: 'uuid' }],
      ['sites_flagged', 'warning', 'tenant', 300, { tenantId: 'uuid', siteId: 'uuid' }],
      [
        'sites_look_failed',
        'warning',
        'tenant',
        300,
        { tenantId: 'uuid', siteId: 'uuid', count: 'count' },
      ],
      [
        'sites_reported',
        'critical',
        'tenant',
        300,
        { tenantId: 'uuid', siteId: 'uuid', count: 'count' },
      ],
      [
        'sites_failing',
        'warning',
        'platform',
        300,
        {
          requests: 'count',
          errors: 'count',
          errorsPercent: 'number',
          slow: 'count',
          slowPercent: 'number',
          sites: 'count',
        },
      ],
      ['sites_refusing', 'warning', 'platform', 300, { count: 'count', sites: 'count' }],
      ['sites_entries_failing', 'warning', 'platform', 300, { count: 'count', sites: 'count' }],
      [
        'ads_wrong_account',
        'critical',
        'tenant',
        300,
        {
          tenantId: 'uuid',
          platform: ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'],
          count: 'count',
        },
      ],
    ]);
  });

  it('every rule has its title and body in the catalog, naming only params it declares', () => {
    const alerts = en.alerts as Record<string, { title?: string; body?: string }>;
    for (const rule of FLEET_RULES) {
      const text = alerts[rule.code];
      expect(typeof text?.title, rule.code).toBe('string');
      expect(typeof text?.body, rule.code).toBe('string');
      const names = [...`${text?.title} ${text?.body}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(
        (m) => m[1],
      );
      for (const name of names) expect(Object.keys(rule.params), rule.code).toContain(name);
    }
  });
});

describe('tenant_bad', () => {
  it("raises an active tenant's bad snapshot only, restricted to the file's tenants", async () => {
    const conditions = await TENANT_BAD_RULE.evaluate({ now: NOW, tenantIds: tenants });
    expect(conditions).toEqual([
      {
        key: `tenant_bad:${bad}`,
        subjectId: bad,
        params: { tenantId: bad, reason: 'jobs_failing', refreshedAt: at(-60).toISOString() },
      },
    ]);
    // Watch is below the threshold; a closed tenant's bad snapshot never counts.
    expect(await TENANT_BAD_RULE.evaluate({ now: NOW, tenantIds: [watch, closed] })).toEqual([]);
    expect(await TENANT_BAD_RULE.evaluate({ now: NOW, tenantIds: [] })).toEqual([]);
  });
});

describe('worker_down', () => {
  const ctx = (ids: string[]) => ({ now: NOW, databaseIds: [DB_W], workerIds: ids, queueOf });

  it('raises a kind seen in 24 hours and not in 5 minutes, per database and kind', async () => {
    expect(await WORKER_DOWN_RULE.evaluate(ctx([workers.down, workers.staff]))).toEqual([
      {
        key: `worker_down:${DB_W}:worker`,
        subjectId: DB_W,
        params: { databaseId: DB_W, kind: 'worker' },
      },
      {
        key: `worker_down:${DB_W}:staff`,
        subjectId: DB_W,
        params: { databaseId: DB_W, kind: 'staff' },
      },
    ]);
  });

  it('stays quiet for a worker seen 5 minutes ago, or not seen in 24 hours, or none at all', async () => {
    expect(await WORKER_DOWN_RULE.evaluate(ctx([workers.edge]))).toEqual([]);
    expect(await WORKER_DOWN_RULE.evaluate(ctx([workers.old]))).toEqual([]);
    expect(await WORKER_DOWN_RULE.evaluate(ctx([]))).toEqual([]);
    // A live worker of the kind keeps it quiet beside one that stopped.
    expect(await WORKER_DOWN_RULE.evaluate(ctx([workers.down, workers.edge]))).toEqual([]);
  });

  it("only-workers: worker_down and jobs_failing raise without the queue's login", async () => {
    for (const name of Object.keys(process.env).filter((n) => n.startsWith('DISPATCH_'))) {
      vi.stubEnv(name, '');
    }
    try {
      // No seam: the reader of the staff process, on the real tables of `main`.
      const noSeam = { now: NOW, databaseIds: ['main'], workerIds: [workers.down, workers.edge] };
      expect(await WORKER_DOWN_RULE.evaluate(noSeam)).toEqual([]);
      expect(await WORKER_DOWN_RULE.evaluate({ ...noSeam, workerIds: [workers.down] })).toEqual([
        {
          key: 'worker_down:main:worker',
          subjectId: 'main',
          params: { databaseId: 'main', kind: 'worker' },
        },
      ]);
      const failing = { ...noSeam, tenantIds: [closed] };
      await addFailures(closed, 19);
      expect(await JOBS_FAILING_RULE.evaluate(failing)).toEqual([]);
      await addFailures(closed, 1);
      expect(await JOBS_FAILING_RULE.evaluate(failing)).toEqual([
        { key: 'jobs_failing', subjectId: null, params: { open: 20 } },
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('only-workers: a registry database with a sealed dispatch credential is judged as before, without the ring of the queue', async () => {
    const id = `t14d_${SUFFIX}`;
    const ring = () => `k1:${randomBytes(32).toString('base64')}`;
    const rings = { DATABASE_SECRET_KEYS: ring(), DATABASE_DISPATCH_SECRET_KEYS: ring() };
    // A tenant database that only the registry knows, and that says so itself: the staff side uses none
    // that says it is another one (T12H).
    const own = await scratchInState('A');
    await asOwner(own.env, [
      `update hosting.settings set value = '${id}' where key = 'database_id'`,
      `update staff_reach.record set database_id = '${id}'`,
    ]);
    const queue = await openQueue({ env: own.env });
    for (const [worker, seconds] of [
      [workers.down, 301],
      [workers.edge, 300],
    ] as const) {
      await queue.beat({ id: worker, kind: 'worker', queues: ['bulk'] }, { at: at(-seconds) });
    }
    for (let i = 0; i < 20; i++) {
      await queue.failures.add({
        id: newId(),
        queue: 'bulk',
        job: `t11d.rules${SUFFIX}`,
        tenantId: closed,
        attempts: 3,
        code: 'internal',
        message: 'it failed',
      });
    }
    await queue.close();
    const urls = {
      admin: String(loadDbEnv('admin', own.env).tenantUrls.main),
      dispatch: String(loadDbEnv('dispatch', own.env).tenantUrls.main),
    };
    for (const name of Object.keys(process.env).filter((n) => n.startsWith('DISPATCH_'))) {
      vi.stubEnv(name, '');
    }
    vi.stubEnv('DATABASE_SECRET_KEYS', rings.DATABASE_SECRET_KEYS);
    vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', undefined);
    try {
      await withConn('migrator', 'platform', async (c) => {
        await c.query(
          `insert into platform.databases (id, region, kind, host, state, accepts_new)
           values ($1, 'eu', 'shared', 'local', 'active', false)`,
          [id],
        );
        for (const [role, url] of Object.entries(urls)) {
          const sealed = sealSecret(url, credentialAad(id, role), loadRoleKeys(role, rings));
          await c.query(
            `insert into platform.database_credentials (database_id, role, sealed, key_id)
             values ($1, $2, $3, 'k1')`,
            [id, role, sealed],
          );
        }
      });
      resetRegistryCaches();
      const only = { now: NOW, databaseIds: [id] };
      expect(await WORKER_DOWN_RULE.evaluate({ ...only, workerIds: [workers.down] })).toEqual([
        {
          key: `worker_down:${id}:worker`,
          subjectId: id,
          params: { databaseId: id, kind: 'worker' },
        },
      ]);
      expect(await WORKER_DOWN_RULE.evaluate({ ...only, workerIds: [workers.edge] })).toEqual([]);
      expect(await JOBS_FAILING_RULE.evaluate({ ...only, tenantIds: [closed] })).toEqual([
        { key: 'jobs_failing', subjectId: null, params: { open: 20 } },
      ]);
    } finally {
      vi.unstubAllEnvs();
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from platform.database_credentials where database_id = $1', [id]);
        await c.query('delete from platform.databases where id = $1', [id]);
      });
      resetRegistryCaches();
      await own.drop();
    }
  }, 60_000);
});

describe('jobs_failing', () => {
  it("raises from 20 open failures, counted for the file's tenants", async () => {
    const ctx = { now: NOW, tenantIds: [bad, watch], databaseIds: [DB_W], queueOf };
    await addFailures(bad, 12);
    await addFailures(watch, 7);
    expect(await JOBS_FAILING_RULE.evaluate(ctx)).toEqual([]);
    await addFailures(watch, 1);
    expect(await JOBS_FAILING_RULE.evaluate(ctx)).toEqual([
      { key: 'jobs_failing', subjectId: null, params: { open: 20 } },
    ]);
  });
});

describe('isolation_defect', () => {
  it('raises a database whose newest check has a defect or an error', async () => {
    const [clean, defect, failed] = DB_I;
    const defectEntry = (id: string, n: number) => ({
      id,
      relations: 3,
      defects: Array.from({ length: n }, () => ({
        code: 'rls_off',
        detail: 'row security is off',
      })),
    });
    await plantCheck(at(-7200), [defectEntry(clean, 1), defectEntry(defect, 1)]);
    const newest = await plantCheck(at(-3600), [
      defectEntry(clean, 0),
      defectEntry(defect, 2),
      { id: failed, relations: 0, defects: [], error: 'ECONNREFUSED' },
    ]);
    const conditions = await ISOLATION_DEFECT_RULE.evaluate({ now: NOW, databaseIds: [...DB_I] });
    expect(conditions).toEqual([
      {
        key: `isolation_defect:${defect}`,
        subjectId: defect,
        params: { databaseId: defect, defects: 2, checkId: newest },
      },
      {
        key: `isolation_defect:${failed}`,
        subjectId: failed,
        params: { databaseId: failed, defects: 1, checkId: newest },
      },
    ]);
    expect(await ISOLATION_DEFECT_RULE.evaluate({ now: NOW, databaseIds: [clean] })).toEqual([]);
  });
});

describe('credits_pending', () => {
  withMonths();

  it('raises a computed month not applied 6 days after its end, within the window only', async () => {
    expect(await CREDITS_PENDING_RULE.evaluate({ now: NOW })).toEqual([
      { key: `credits_pending:${month(4)}`, subjectId: null, params: { month: month(4) } },
    ]);
    expect(await CREDITS_PENDING_RULE.evaluate({ now: new Date(NOW.getTime() - 1) })).toEqual([]);
  });
});

describe('signup_plan_unavailable', () => {
  // Plans of this file: the rule is that of `standard`, asked about another key.
  const KEY = `t11d_${SUFFIX}_plan`;
  const CODE = `t11d_${SUFFIX}_sale`;
  const sql = (text: string, params: unknown[]) =>
    withConn('migrator', 'platform', (c) => c.query(text, params));
  const set = (status: string, isPublic: boolean) =>
    sql(
      `insert into platform.plans (key, name, status, public) values ($1, 'Sale', $2, $3)
       on conflict (key) do update set status = excluded.status, public = excluded.public`,
      [KEY, status, isPublic],
    );
  afterAll(async () => {
    vi.unstubAllEnvs();
    await sql('delete from platform.alerts where rule = $1', [CODE]);
    await sql('delete from platform.plans where key = $1', [KEY]);
  });

  it('one open alert per state, however often it is looked at; it closes by itself', async () => {
    const real = signupPlanRule(KEY);
    // The same rule under a code of this file, so no alert of another run is touched.
    const rule = defineAlertRule({
      ...real,
      code: CODE,
      evaluate: async (ctx) =>
        (await real.evaluate(ctx)).map((c) => ({ ...c, key: c.key.replace(real.code, CODE) })),
    });
    const look = async (seconds: number) => {
      await evaluateRules({ rules: [rule], now: at(seconds), deps: { env: {} } });
      const rows = await sql(
        `select key, resolved_at is null as open from platform.alerts where rule = $1
          order by first_seen_at, key`,
        [CODE],
      );
      return rows.map(
        (r) => `${String(r.key).slice(CODE.length + 1)} ${r.open ? 'open' : 'closed'}`,
      );
    };
    expect(await look(0)).toEqual(['missing open']);
    expect(await look(300)).toEqual(['missing open']);
    await set('active', false);
    expect(await look(600)).toEqual(['missing closed', 'not_public open']);
    await set('retired', true);
    const three = ['missing closed', 'not_public closed', 'retired open'];
    expect(await look(900)).toEqual(three);
    expect(await look(1200)).toEqual(three);
    await set('active', true);
    expect(await look(1500)).toEqual(['missing closed', 'not_public closed', 'retired closed']);
  });

  it('is quiet where self-signup is off, and the product asks about the standard plan', async () => {
    await set('retired', false);
    expect(await signupPlanRule(KEY).evaluate({ now: NOW })).toHaveLength(1);
    vi.stubEnv('DEPLOY_MODE', 'test');
    expect(await signupPlanRule(KEY).evaluate({ now: NOW })).toEqual([]);
    vi.unstubAllEnvs();
    expect(FLEET_RULES).toContain(SIGNUP_PLAN_RULE);
    expect(await SIGNUP_PLAN_RULE.evaluate({ now: NOW })).toEqual([]);
  });
});

describe('rulesPart', () => {
  withMonths();

  it('evaluates the rules through its deps and emails through alert.env', async () => {
    const since = Date.now();
    // `billing_event_open` counts every payment event of the platform that is open for an hour, and the
    // billing tests leave some that they claimed and never finished: an hour later the rule has a
    // condition of theirs. So here its look is the real one, less the events that are not this file's
    // (it has none); billing-events.test.ts holds which events count as open.
    const billing = billingEventOpenRule(
      async () => (await openBillingEvents()).filter((id) => id.includes(SUFFIX)).length,
    );
    // The staff users of other files are not this one's to count either: that rule gets nobody.
    const rules = FLEET_RULES.map((rule) => {
      if (rule === BILLING_EVENT_OPEN_RULE) return billing;
      return rule.code === 'staff_not_enrolled' ? staffNotEnrolledRule(async () => []) : rule;
    });
    expect(rules).toContain(billing);
    const part = rulesPart(rules, {
      queueOf,
      databaseIds: [DB_W],
      workerIds: [workers.down],
      includePlatform: true,
      alert: { env: ENV },
    });
    const summary = await runFleetTick({
      budgetMs: 60_000,
      now: NOW,
      cursorPrefix: PREFIX,
      tenantIds: tenants,
      parts: [part],
    });
    expect(summary.errors).toEqual([]);
    // One of them looks at each tenant database on a claim of its own (`signin_rule_unmet`).
    const units = 32 + tenantDatabases().length;
    expect(summary.parts.rules).toMatchObject({ ran: true, units });
    const opened = await withConn('admin', 'platform', (c) =>
      c.query<{ key: string; rule: string; severity: string }>(
        `select key, rule, severity from platform.alerts
          where rule = any($1::text[]) and resolved_at is null and first_seen_at = $2::timestamptz
          order by key`,
        [RULE_CODES, NOW.toISOString()],
      ),
    );
    // The rules about tests read the whole platform, so also the rows that the files beside this one
    // keep open. Their own file checks them.
    const rows = opened.filter((r) => !EXPERIMENT_RULES.has(r.rule));
    expect(rows.map((r) => r.key)).toEqual(
      [
        `credits_pending:${month(4)}`,
        'jobs_failing',
        `tenant_bad:${bad}`,
        `worker_down:${DB_W}:worker`,
      ].sort(),
    );
    // Critical and warning alerts are emailed (three), info is not.
    const mails = await readFakeInboxSince(MAIL, since);
    const ofTests = (subject: string) => EXPERIMENT_TITLES.some((title) => subject.includes(title));
    expect(mails.filter(({ subject }) => !ofTests(subject))).toHaveLength(3);

    // The same interval again evaluates nothing.
    const again = await runFleetTick({
      budgetMs: 60_000,
      now: at(30),
      cursorPrefix: PREFIX,
      tenantIds: tenants,
      parts: [part],
    });
    expect(again.parts.rules).toEqual({ ran: false, units: 0 });
  });

  it('evaluates a rule once per interval of the clock under two concurrent ticks', async () => {
    let calls = 0;
    const counting: AlertRule = defineAlertRule({
      code: COUNT_CODE,
      severity: 'info',
      subjectKind: 'platform',
      everySeconds: 60,
      params: {},
      async evaluate() {
        calls++;
        return [];
      },
    });
    const tick = (now: Date) =>
      runFleetTick({
        budgetMs: 60_000,
        now,
        cursorPrefix: `${PREFIX}c`,
        parts: [rulesPart([counting])],
      });
    const both = await Promise.all([tick(NOW), tick(NOW)]);
    expect(calls).toBe(1);
    expect(both.map((s) => s.parts.rules?.units).sort()).toEqual([0, 1]);
    await Promise.all([tick(at(59)), tick(at(59))]);
    expect(calls).toBe(1);
    await Promise.all([tick(at(60)), tick(at(61))]);
    expect(calls).toBe(2);
  });

  it('claims no rule with less than the margin left', async () => {
    let t = 0;
    const summary = await runFleetTick({
      budgetMs: 60_000,
      now: NOW,
      clock: () => t,
      cursorPrefix: `${PREFIX}m`,
      parts: [
        {
          name: 'rules',
          run: (ctx) => {
            t = 58_500; // 1.5 s left
            return rulesPart([TENANT_BAD_RULE]).run(ctx);
          },
        },
      ],
    });
    expect(summary.parts.rules).toEqual({
      ran: false,
      units: 0,
      detail: { evaluated: 0, opened: 0, updated: 0, resolved: 0, emailed: 0, stopped: 'budget' },
    });
    const rows = await withConn('admin', 'platform', (c) =>
      c.query('select 1 from platform.job_cursors where name like $1', [`${PREFIX}m.%`]),
    );
    expect(rows).toHaveLength(0);
  });
});
