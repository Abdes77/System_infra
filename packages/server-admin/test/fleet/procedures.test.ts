// The six fleet procedures (T11DS04, design 4.4, autobuild/steps/T11D-contract.md section 7): each
// validation rule answers before anything is looked up; `alerts.list` pages this file's own alerts
// (rule codes `t11d_proc<suffix>_*`, about this file's tenant id) critical, warning, info, then the
// latest seen first; `isolation.checks` pages newest first (rows this file plants within 90 days
// at distinct times: only the order and presence of its own rows are asserted); acknowledge of an
// open, an acknowledged and a resolved alert; `fleet.health` over 30 and 90 days; `fleet.overview`
// as deltas, never totals of the shared database; `isolation.run` through the seam with a fake
// probe, and `409` while the lease of this file's prefix is held.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { StaffAuditEntry } from '../../src/audit.ts';
import {
  type AlertSeverity,
  defineAlertRule,
  raiseAlert,
  resolveAlert,
} from '../../src/fleet/alerts.ts';
import { releaseLease, takeLease } from '../../src/fleet/cursors.ts';
import { setIsolationCheckForTests } from '../../src/fleet/isolation.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import { fakeIsolationSeam } from './isolation-seam.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const CODE = `t11d_proc${SUFFIX}`;
const seam = fakeIsolationSeam('proc', 2);
const STAFF_ID = newId();

/** The tenant the file's alerts are about (no tenant row needed for alerts). */
const ABOUT = newId();
const tenants: string[] = [];
let tenantId: string;

const written: StaffAuditEntry[] = [];
const app = adminTestApp({
  session: { staffId: STAFF_ID, roleKey: 'support', secondFactor: true },
  audit: async (entry) => void written.push(entry),
});
/** The audit rows written since `from` (a row id is written once). */
const rowsSince = (from: number) =>
  [...new Map(written.slice(from).map((e) => [e.id, e])).values()].map((e) => ({
    procedure: e.procedure,
    target: e.target,
  }));

const ruleOf = (severity: AlertSeverity, name: string) =>
  defineAlertRule({
    code: `${CODE}_${name}`,
    severity,
    subjectKind: 'tenant',
    everySeconds: 60,
    params: { tenantId: 'uuid' },
    evaluate: async () => [],
  });
const RULES = {
  critical: ruleOf('critical', 'c'),
  warning: ruleOf('warning', 'w'),
  info: ruleOf('info', 'i'),
};

/** Raises the alert of `rule` about `subject` at `now`. */
async function raise(rule: ReturnType<typeof ruleOf>, subject: string, now: Date) {
  const { alert } = await raiseAlert(
    rule,
    { key: `${rule.code}:${subject}`, subjectId: subject, params: { tenantId: subject } },
    { now },
  );
  return alert;
}

const DAY_MS = 86_400_000;
const today = (): string => new Date().toISOString().slice(0, 10);
const dayBefore = (days: number): string =>
  new Date(Date.parse(`${today()}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);

type Issue = { path: string; code: string };
const issues = (data: unknown): Issue[] =>
  ((data as { data?: { issues?: Issue[] } }).data?.issues ?? []).map(({ path, code }) => ({
    path,
    code,
  }));

beforeAll(async () => {
  setIsolationCheckForTests(seam.options);
  const t = await createTestTenant();
  tenantId = t.tenantId;
  tenants.push(tenantId);
}, 30_000);

afterAll(async () => {
  setIsolationCheckForTests(null);
  await seam.cleanup();
  await withConn('admin', 'platform', (c) =>
    c.query('delete from platform.alerts where rule like $1', [`${CODE}\\_%`]),
  );
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [
      tenants,
    ]);
    await c.query('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [tenants]);
  });
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

describe('validation', () => {
  it('refuses a malformed id or cursor with VALIDATION before anything is looked up', async () => {
    const cases: [string, unknown, Issue[]][] = [
      ['fleet.health', { tenantId: 'x' }, [{ path: 'tenantId', code: 'invalid_id' }]],
      ['alerts.list', { tenantId: 'x' }, [{ path: 'tenantId', code: 'invalid_id' }]],
      ['alerts.list', { cursor: 'not a cursor' }, [{ path: 'cursor', code: 'invalid_cursor' }]],
      [
        'alerts.list',
        { cursor: Buffer.from('{"r":0,"s":"x","i":"y"}').toString('base64url') },
        [{ path: 'cursor', code: 'invalid_cursor' }],
      ],
      // A cursor of the right shape whose time does not exist (month 13) never reaches the query.
      [
        'alerts.list',
        {
          cursor: Buffer.from(
            `{"r":0,"s":"2026-13-45T00:00:00.000000Z","i":"${newId()}"}`,
          ).toString('base64url'),
        },
        [{ path: 'cursor', code: 'invalid_cursor' }],
      ],
      ['alerts.acknowledge', { id: 'x' }, [{ path: 'id', code: 'invalid_id' }]],
      [
        'isolation.checks',
        { cursor: 'not a cursor' },
        [{ path: 'cursor', code: 'invalid_cursor' }],
      ],
      [
        'isolation.checks',
        { cursor: Buffer.from(`{"c":"2026-12-01","i":"${newId()}"}`).toString('base64url') },
        [{ path: 'cursor', code: 'invalid_cursor' }],
      ],
      [
        'isolation.checks',
        {
          cursor: Buffer.from(`{"c":"2026-02-30T25:00:00.000000Z","i":"${newId()}"}`).toString(
            'base64url',
          ),
        },
        [{ path: 'cursor', code: 'invalid_cursor' }],
      ],
    ];
    const from = written.length;
    for (const [path, input, expected] of cases) {
      const res = await app.call(path, input);
      expect(res.status, `${path} ${JSON.stringify(input)}`).toBe(422);
      expect(res.data, path).toMatchObject({ code: 'VALIDATION' });
      expect(issues(res.data), path).toEqual(expected);
    }
    expect(rowsSince(from)).toEqual([]);
  });

  it('refuses days other than 30 and 90, a limit outside 1 to 100 and unknown states', async () => {
    const cases: [string, unknown][] = [
      ['fleet.health', { tenantId, days: 60 }],
      ['fleet.health', { tenantId, days: '30' }],
      ['alerts.list', { limit: 0 }],
      ['alerts.list', { limit: 101 }],
      ['alerts.list', { state: 'closed' }],
      ['alerts.list', { severity: 'fatal' }],
      ['isolation.checks', { limit: 0 }],
      ['isolation.checks', { limit: 101 }],
    ];
    for (const [path, input] of cases) {
      const res = await app.call(path, input);
      expect(res.status, `${path} ${JSON.stringify(input)}`).toBeGreaterThanOrEqual(400);
      expect(res.status, `${path} ${JSON.stringify(input)}`).toBeLessThan(500);
    }
  });

  it('answers NOT_FOUND for an unknown tenant and an unknown alert', async () => {
    expect((await app.call('fleet.health', { tenantId: newId() })).data).toMatchObject({
      code: 'NOT_FOUND',
    });
    const from = written.length;
    expect((await app.call('alerts.acknowledge', { id: newId() })).data).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(rowsSince(from)).toEqual([]);
  });
});

describe('alerts.list', () => {
  it('pages the alerts critical, warning, info, then the latest seen first', async () => {
    const other = newId();
    const t0 = Date.now() - 60_000;
    // Two warnings at different times, one critical, one info, all about ABOUT; one about `other`.
    const info = await raise(RULES.info, ABOUT, new Date(t0 + 4000));
    const olderWarning = await raise(RULES.warning, ABOUT, new Date(t0 + 1000));
    const critical = await raise(RULES.critical, ABOUT, new Date(t0));
    const newerWarning = await raise(RULES.warning, other, new Date(t0 + 3000));
    // The second warning is about `other` by subject, about ABOUT by nothing: filtered out below.
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await app.call('alerts.list', {
        tenantId: ABOUT,
        limit: 1,
        ...(cursor ? { cursor } : {}),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as {
        items: { id: string; title: string }[];
        nextCursor: string | null;
      };
      expect(page.items.length).toBeLessThanOrEqual(1);
      seen.push(...page.items.map((i) => i.id));
      for (const item of page.items) expect(item.title.length).toBeGreaterThan(0);
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(seen).toEqual([critical.id, olderWarning.id, info.id]);

    // Without the tenant filter the file's alerts come in the same order among the others.
    const all: string[] = [];
    cursor = null;
    pages = 0;
    do {
      const res = await app.call('alerts.list', { limit: 100, ...(cursor ? { cursor } : {}) });
      const page = res.data as { items: { id: string }[]; nextCursor: string | null };
      all.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 50);
    const mine = new Set([critical.id, olderWarning.id, newerWarning.id, info.id]);
    expect(all.filter((id) => mine.has(id))).toEqual([
      critical.id,
      newerWarning.id,
      olderWarning.id,
      info.id,
    ]);

    // By severity, and by state: a resolved alert leaves `open` and shows in `resolved`, `all`.
    const warnings = await app.call('alerts.list', { tenantId: ABOUT, severity: 'warning' });
    expect((warnings.data as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([
      olderWarning.id,
    ]);
    expect(await resolveAlert(info.key, { now: new Date() })).toBe(true);
    const ids = async (state: string) =>
      (
        (await app.call('alerts.list', { tenantId: ABOUT, state })).data as {
          items: { id: string; resolvedAt: string | null }[];
        }
      ).items.map((i) => i.id);
    expect(await ids('open')).toEqual([critical.id, olderWarning.id]);
    expect(await ids('resolved')).toEqual([info.id]);
    expect(await ids('all')).toEqual([critical.id, olderWarning.id, info.id]);
  });
});

describe('alerts.acknowledge', () => {
  it('acknowledges an open alert, returns an acknowledged one unchanged, refuses a resolved one', async () => {
    const subject = newId();
    const alert = await raise(RULES.warning, subject, new Date());
    const from = written.length;
    const first = await app.call('alerts.acknowledge', { id: alert.id });
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const acked = first.data as { acknowledgedAt: string | null; acknowledgedBy: string | null };
    expect(acked).toMatchObject({ id: alert.id, acknowledgedBy: STAFF_ID, resolvedAt: null });
    expect(acked.acknowledgedAt).not.toBeNull();

    const again = await app.call('alerts.acknowledge', { id: alert.id });
    expect(again.status).toBe(200);
    expect(again.data).toEqual(first.data);
    expect(rowsSince(from)).toEqual([
      { procedure: 'alerts.acknowledge', target: `alert:${alert.id}` },
      { procedure: 'alerts.acknowledge', target: `alert:${alert.id}` },
    ]);

    expect(await resolveAlert(alert.key, { now: new Date() })).toBe(true);
    const later = written.length;
    const resolved = await app.call('alerts.acknowledge', { id: alert.id });
    expect(resolved.status).toBe(409);
    expect(resolved.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'alert_resolved' } });
    expect(rowsSince(later)).toEqual([]);

    // A resolved alert never acknowledged is refused too, and stays unacknowledged.
    const other = await raise(RULES.info, subject, new Date());
    expect(await resolveAlert(other.key, { now: new Date() })).toBe(true);
    const refused = await app.call('alerts.acknowledge', { id: other.id });
    expect(refused.status).toBe(409);
    const listed = await app.call('alerts.list', { tenantId: subject, state: 'resolved' });
    const item = (
      listed.data as { items: { id: string; acknowledgedAt: string | null }[] }
    ).items.find((i) => i.id === other.id);
    expect(item?.acknowledgedAt).toBeNull();
  });
});

describe('fleet.health', () => {
  it('returns the snapshot and the series of 30 or 90 days', async () => {
    await withConn('migrator', 'platform', async (c) => {
      for (const [ago, metric, value] of [
        [3, 'api_calls', 120],
        [3, 'seats', 4],
        [45, 'api_calls', 7],
        [120, 'api_calls', 9],
      ] as const) {
        await c.query(
          `insert into platform.usage_daily (tenant_id, day, metric, value)
           values ($1::uuid, $2::date, $3, $4)
           on conflict (tenant_id, day, metric) do update set value = excluded.value`,
          [tenantId, dayBefore(ago), metric, value],
        );
      }
    });
    const none = await app.call('fleet.health', { tenantId });
    expect(none.status, JSON.stringify(none.data)).toBe(200);
    expect(none.data).toMatchObject({ snapshot: null });

    const refreshedAt = new Date().toISOString();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_health (tenant_id, refreshed_at, state, reasons, api_calls_7d,
                                             seats, open_job_failures)
         values ($1::uuid, $2::timestamptz, 'watch', $3::jsonb, 120, 4, 2)
         on conflict (tenant_id) do update set refreshed_at = excluded.refreshed_at,
           state = excluded.state, reasons = excluded.reasons`,
        [tenantId, refreshedAt, JSON.stringify([{ code: 'jobs_failing', value: 2, limit: 1 }])],
      ),
    );
    const thirty = await app.call('fleet.health', { tenantId });
    expect(thirty.status, JSON.stringify(thirty.data)).toBe(200);
    expect(thirty.data).toEqual({
      snapshot: expect.objectContaining({
        tenantId,
        refreshedAt,
        state: 'watch',
        reasons: [{ code: 'jobs_failing', value: 2, limit: 1 }],
        apiCalls7d: 120,
        seats: 4,
        openJobFailures: 2,
      }),
      series: [{ day: dayBefore(3), metrics: { api_calls: 120, seats: 4 } }],
    });
    const explicit = await app.call('fleet.health', { tenantId, days: 30 });
    expect(explicit.data).toEqual(thirty.data);

    const ninety = await app.call('fleet.health', { tenantId, days: 90 });
    expect(ninety.status).toBe(200);
    expect((ninety.data as { series: unknown[] }).series).toEqual([
      { day: dayBefore(45), metrics: { api_calls: 7 } },
      { day: dayBefore(3), metrics: { api_calls: 120, seats: 4 } },
    ]);
  });
});

describe('fleet.overview', () => {
  type Overview = {
    states: Record<'ok' | 'watch' | 'bad' | 'unknown', number>;
    oldestRefresh: string | null;
    openAlerts: Record<'critical' | 'warning' | 'info', number>;
    lastIsolationCheck: { checkedAt: string; ok: boolean } | null;
  };
  const overview = async (): Promise<Overview> => {
    const res = await app.call('fleet.overview');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Overview;
  };

  it('counts what the file adds: a bad snapshot, an open critical alert, the newest check', async () => {
    const t = await createTestTenant();
    tenants.push(t.tenantId);
    const before = await overview();
    expect(before.states.unknown).toBeGreaterThanOrEqual(1);
    const refreshedAt = new Date(Date.now() - 60_000).toISOString();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_health (tenant_id, refreshed_at, state, reasons)
         values ($1::uuid, $2::timestamptz, 'bad', '[{"code":"errors_high"}]')`,
        [t.tenantId, refreshedAt],
      ),
    );
    await raise(RULES.critical, newId(), new Date());
    const run = await app.call('isolation.run');
    expect(run.status, JSON.stringify(run.data)).toBe(200);
    const check = run.data as { checkedAt: string; ok: boolean };

    const after = await overview();
    expect(after.states.bad - before.states.bad).toBeGreaterThanOrEqual(1);
    expect(after.openAlerts.critical - before.openAlerts.critical).toBeGreaterThanOrEqual(1);
    expect(after.oldestRefresh).not.toBeNull();
    expect(Date.parse(after.oldestRefresh as string)).toBeLessThanOrEqual(Date.parse(refreshedAt));
    expect(after.lastIsolationCheck).not.toBeNull();
    expect(Date.parse(after.lastIsolationCheck?.checkedAt as string)).toBeGreaterThanOrEqual(
      Date.parse(check.checkedAt),
    );
    for (const n of [...Object.values(after.states), ...Object.values(after.openAlerts)]) {
      expect(Number.isInteger(n) && n >= 0).toBe(true);
    }
  });
});

describe('isolation', () => {
  it('pages the checks newest first', async () => {
    const [db] = seam.databaseIds;
    const base = Date.now() - 20 * DAY_MS;
    const planted = [0, 1, 2, 3].map((i) => ({
      id: newId(),
      checkedAt: new Date(base - i * 3_600_000 + 123).toISOString(),
    }));
    await withConn('admin', 'platform', async (c) => {
      for (const p of planted) {
        await c.query(
          `insert into platform.isolation_checks (id, checked_at, ok, duration_ms, databases)
           values ($1::uuid, $2::timestamptz, true, 5, $3::jsonb)`,
          [p.id, p.checkedAt, JSON.stringify([{ id: db, relations: 1, defects: [] }])],
        );
      }
    });
    const mine = new Set(planted.map((p) => p.id));
    const seen: { id: string; checkedAt: string }[] = [];
    let cursor: string | null = null;
    let pages = 0;
    let found = 0;
    do {
      const res = await app.call('isolation.checks', { limit: 3, ...(cursor ? { cursor } : {}) });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as {
        items: { id: string; checkedAt: string; ok: boolean; durationMs: number }[];
        nextCursor: string | null;
      };
      expect(page.items.length).toBeLessThanOrEqual(3);
      for (const item of page.items) {
        if (mine.has(item.id)) {
          seen.push({ id: item.id, checkedAt: item.checkedAt });
          found += 1;
        }
      }
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && found < planted.length && pages < 500);
    expect(seen).toEqual(planted);
  });

  it('runs the check through the seam and answers 409 while the lease of the prefix is held', async () => {
    const lease = `${seam.prefix}.isolation.running`;
    const holder = newId();
    expect(await takeLease(lease, holder, { now: new Date(), seconds: 60 })).toBe(true);
    const from = written.length;
    const probed = seam.probed.length;
    try {
      const busy = await app.call('isolation.run');
      expect(busy.status).toBe(409);
      expect(busy.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'isolation_running' } });
      expect(rowsSince(from)).toEqual([]);
      expect(seam.probed.length).toBe(probed);
    } finally {
      await releaseLease(lease, holder);
    }

    const run = await app.call('isolation.run');
    expect(run.status, JSON.stringify(run.data)).toBe(200);
    const check = run.data as {
      id: string;
      ok: boolean;
      databases: { id: string; relations: number; defects: unknown[] }[];
    };
    expect(check.ok).toBe(true);
    expect(check.databases.map((d) => d.id)).toEqual(seam.databaseIds);
    expect(seam.probed.slice(probed)).toEqual(seam.databaseIds);
    expect(rowsSince(from)).toEqual([
      { procedure: 'isolation.run', target: `isolation_check:${check.id}` },
    ]);
    const first = await app.call('isolation.checks', { limit: 100 });
    expect((first.data as { items: { id: string }[] }).items.map((i) => i.id)).toContain(check.id);
  });
});
