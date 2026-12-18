// Tests of the fleet measurements: reading the harnesses' result lines, judging the readings
// (KF1: the largest p95 at 5,000 against 200 ms; KF2: the ticks needed against 10, no tick over
// its budget) and refusing a result that cannot be trusted. The database and the harnesses are
// not run here.
import { describe, expect, it } from 'vitest';
import {
  CLEANUP_SQL,
  fleetReading,
  KF1_TARGET,
  KF2_TARGET,
  kf2Reading,
  kf2Refusal,
  parseKf2Result,
  parseResult,
  refusal,
} from '../fleet.mjs';

type Result = {
  level: number;
  tenants: number;
  pageSize: number;
  queries: Record<string, Record<string, unknown>>;
  plans?: Record<string, { indexes: string[]; sortedRows: number }>;
};

function result(level: number, p95: [number, number, number, number?] = [5, 20, 8, 6]): Result {
  return {
    level,
    tenants: level,
    pageSize: 50,
    queries: {
      first: { p95Ms: p95[0], runs: 60, rows: 50, total: level },
      search: { p95Ms: p95[1], runs: 60, rows: 35, total: 35, search: 'Copper Garden' },
      next: { p95Ms: p95[2], runs: 60, rows: 50, total: level / 2, page1Rows: 50 },
      health: {
        p95Ms: p95[3] ?? 6,
        runs: 60,
        rows: 50,
        total: level / 8,
        page1Rows: 50,
        health: 'watch',
      },
    },
    plans: {
      created_desc: { indexes: ['tenants_created_idx'], sortedRows: 0 },
      name_asc: { indexes: ['tenants_name_idx'], sortedRows: 0 },
    },
  };
}

describe('KF1', () => {
  it('reads the result line out of the harness output', () => {
    const r = result(5000);
    expect(parseResult(`noise\nKF1_RESULT ${JSON.stringify(r)}\nmore\n`)).toEqual(r);
    expect(parseResult('nothing here')).toBeNull();
    expect(parseResult('KF1_RESULT not json')).toBeNull();
    expect(parseResult('KF1_RESULT {"level":5000}')).toBeNull();
  });

  it('takes the largest p95 at 5,000 tenants and passes at most 200 ms', () => {
    const reading = fleetReading([result(5000, [12, 87.5, 30]), result(50000, [15, 400, 40])]);
    expect(reading).toMatchObject({ value: 87.5, target: KF1_TARGET, pass: true });
    expect(reading.target).toBe('p95 <= 200 ms at 5,000 tenants');
    // The 50,000 readings are recorded in the detail but carry no target.
    expect(reading.detail).toContain('at 50,000 (no target)');
    expect(reading.detail).toContain('search 400 ms');
    expect(reading.detail).toContain('tenants_created_idx');
    expect(reading.detail).toContain('tenants_name_idx');

    expect(fleetReading([result(5000, [200, 10, 10]), result(50000)]).pass).toBe(true);
    expect(fleetReading([result(5000, [10, 10, 200.1]), result(50000)])).toMatchObject({
      value: 200.1,
      pass: false,
    });
    expect(() => fleetReading([result(5000)])).toThrow(/not measured/);
  });

  it('includes the health filter in the value and the detail, at 50,000 without a target', () => {
    const reading = fleetReading([result(5000, [5, 20, 8, 201]), result(50000, [5, 20, 8, 900])]);
    expect(reading).toMatchObject({ value: 201, pass: false });
    expect(reading.detail).toContain('health next page 201 ms');
    expect(reading.detail).toContain('health next page 900 ms');
    expect(fleetReading([result(5000), result(50000, [5, 20, 8, 900])]).pass).toBe(true);
  });

  it('refuses a short, missing, untimed or rarely run health page', () => {
    const short = result(5000);
    short.queries.health = { ...short.queries.health, rows: 12 };
    expect(refusal(short)).toMatch(/health pages are not full/);

    const page1 = result(5000);
    page1.queries.health = { ...page1.queries.health, page1Rows: 30 };
    expect(refusal(page1)).toMatch(/health pages are not full/);

    const missing = result(5000);
    delete missing.queries.health;
    expect(refusal(missing)).toMatch(/a query is missing/);

    const untimed = result(5000);
    untimed.queries.health = { ...untimed.queries.health, p95Ms: null };
    expect(refusal(untimed)).toMatch(/health untimed/);

    const few = result(5000);
    few.queries.health = { ...few.queries.health, runs: 10 };
    expect(refusal(few)).toMatch(/health timed 10 times/);
  });

  it('accepts a full, consistent result', () => {
    expect(refusal(result(5000))).toBeNull();
    expect(refusal(result(50000), { explain: true })).toBeNull();
  });

  it('refuses a short page', () => {
    const first = result(5000);
    first.queries.first = { ...first.queries.first, rows: 49 };
    expect(refusal(first)).toMatch(/first page is short/);

    const search = result(5000);
    search.queries.search = { ...search.queries.search, rows: 20 };
    expect(refusal(search)).toMatch(/search page is short/);

    const none = result(5000);
    none.queries.search = { ...none.queries.search, rows: 0, total: 0 };
    expect(refusal(none)).toMatch(/matched nothing/);

    const next = result(5000);
    next.queries.next = { ...next.queries.next, rows: 12 };
    expect(refusal(next)).toMatch(/filtered pages are not full/);

    const page1 = result(5000);
    page1.queries.next = { ...page1.queries.next, page1Rows: 49 };
    expect(refusal(page1)).toMatch(/filtered pages are not full/);
  });

  it('refuses a wrong total or a wrong tenant count', () => {
    const total = result(5000);
    total.queries.first = { ...total.queries.first, total: 4999 };
    expect(refusal(total)).toMatch(/first page says 4999 tenants, platform.tenants holds 5000/);

    const count = { ...result(5000), tenants: 5001 };
    expect(refusal(count)).toMatch(/holds 5001 tenants/);
  });

  it('refuses too few runs', () => {
    const r = result(5000);
    r.queries.search = { ...r.queries.search, runs: 39 };
    expect(refusal(r)).toMatch(/fewer than 40/);
  });

  it('refuses a plan that sorts every tenant or misses its index', () => {
    const sorted = result(50000);
    sorted.plans = {
      ...sorted.plans,
      created_desc: { indexes: [], sortedRows: 50000 },
    };
    expect(refusal(sorted, { explain: true })).toMatch(/sorts 50000 tenants/);
    // Without `explain` (the 5,000 level) the plans are not judged.
    expect(refusal(sorted)).toBeNull();

    const other = result(50000);
    other.plans = { ...other.plans, name_asc: { indexes: ['tenants_pkey'], sortedRows: 0 } };
    expect(refusal(other, { explain: true })).toMatch(/reads tenants_pkey, not tenants_name_idx/);

    const missing = result(50000);
    delete missing.plans;
    expect(refusal(missing, { explain: true })).toMatch(/no plan for created_desc/);
  });

  it('removes every fleet row, children before tenants and plans last', () => {
    const order = [
      'delete from platform.alerts',
      'delete from platform.isolation_checks',
      "delete from platform.job_cursors where name like 'kf2.%'",
      'tenant_fn.purge_tenant',
      'delete from tenant.config_draft_entries',
      'delete from tenant.config_object_revs',
      'delete from tenant.config_versions',
      'delete from tenant.config_state',
      'delete from platform.tenant_health',
      'delete from platform.usage_daily',
      'delete from platform.tenant_domains',
      'delete from platform.tenants',
      'delete from platform.plans',
    ];
    const at = order.map((part) => CLEANUP_SQL.indexOf(part));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(CLEANUP_SQL).toContain("subdomain like 'fleet-%'");
    expect(CLEANUP_SQL).toContain("key like 'fleet-%'");
  });
});

type Tick = {
  tick: number;
  now: string;
  wallMs: number | null;
  budgetMs: number;
  pages: number;
  rows: number;
  unreadable: number;
  parts: string[];
  errors?: string[];
};

function kf2(over: Record<string, unknown> = {}) {
  const at = (i: number) => new Date(Date.UTC(2026, 11, 18, 7, i)).toISOString();
  const ticks: Tick[] = [
    {
      tick: 1,
      now: at(0),
      wallMs: 6057.2,
      budgetMs: 8000,
      pages: 29,
      rows: 2900,
      unreadable: 0,
      parts: ['isolation', 'rules', 'credits', 'health'],
      errors: [],
    },
    {
      tick: 2,
      now: at(1),
      wallMs: 2825.7,
      budgetMs: 8000,
      pages: 16,
      rows: 1600,
      unreadable: 0,
      parts: ['rules', 'health', 'sweep'],
      errors: [],
    },
  ];
  return {
    level: 5000,
    activeTenants: 4500,
    tenants: 4500,
    refreshed: 4500,
    withConfig: 4500,
    ticksNeeded: 2,
    ticksRun: 2,
    simulatedMinutes: 2,
    budgetMs: 8000,
    maxTicks: 15,
    ticks,
    isolation: { tick: 1, probeMs: 200, partMs: 230, ok: true, databases: 1 },
    ...over,
  };
}

describe('KF2', () => {
  it('reads the result line out of the harness output', () => {
    const r = kf2();
    expect(parseKf2Result(`noise\nKF2_RESULT ${JSON.stringify(r)}\n`)).toEqual(r);
    expect(parseKf2Result('KF1_RESULT {}')).toBeNull();
    expect(parseKf2Result('KF2_RESULT {broken')).toBeNull();
    expect(parseKf2Result('KF2_RESULT {"level":5000}')).toBeNull();
  });

  it('accepts a full, consistent result', () => {
    expect(kf2Refusal(kf2(), { activeFleet: 4500 })).toBeNull();
  });

  it('refuses fewer tenants than the active fleet, or a wrong level', () => {
    expect(kf2Refusal(kf2({ tenants: 4000 }), { activeFleet: 4500 })).toMatch(
      /followed 4000 tenants, the active fleet is 4500/,
    );
    expect(kf2Refusal(kf2(), { activeFleet: 0 })).toMatch(/no active fleet tenant/);
    expect(kf2Refusal(kf2({ level: 4999 }), { activeFleet: 4500 })).toMatch(/holds 4999 tenants/);
  });

  it('refuses a tick without a wall time, with another budget or clock step, or no ticks', () => {
    const untimed = kf2();
    (untimed.ticks[1] as Tick).wallMs = null;
    expect(kf2Refusal(untimed, { activeFleet: 4500 })).toMatch(/tick 2 has no wall time/);

    const budget = kf2();
    (budget.ticks[0] as Tick).budgetMs = 12000;
    expect(kf2Refusal(budget, { activeFleet: 4500 })).toMatch(/budget of 12000 ms, not 8000/);

    const step = kf2();
    (step.ticks[1] as Tick).now = new Date(Date.UTC(2026, 11, 18, 7, 5)).toISOString();
    expect(kf2Refusal(step, { activeFleet: 4500 })).toMatch(/not one minute after tick 1/);

    expect(kf2Refusal(kf2({ ticks: [] }), { activeFleet: 4500 })).toMatch(/no tick ran/);
  });

  it('refuses a run without an isolation tick or probe time', () => {
    const none = kf2();
    for (const t of none.ticks) t.parts = t.parts.filter((p) => p !== 'isolation');
    expect(kf2Refusal(none, { activeFleet: 4500 })).toMatch(/no tick ran the isolation check/);
    expect(kf2Refusal(kf2({ isolation: null }), { activeFleet: 4500 })).toMatch(
      /no tick ran the isolation check/,
    );
    expect(
      kf2Refusal(kf2({ isolation: { tick: 1, probeMs: null, partMs: 1, databases: 1 } }), {
        activeFleet: 4500,
      }),
    ).toMatch(/no probe time/);
  });

  it('refuses a tick in which a part failed or that reports no error list', () => {
    const failed = kf2();
    (failed.ticks[0] as Tick).errors = ['credits:error'];
    expect(kf2Refusal(failed, { activeFleet: 4500 })).toMatch(
      /tick 1 had failed parts \(credits:error\)/,
    );
    const unlisted = kf2();
    delete (unlisted.ticks[1] as Tick).errors;
    expect(kf2Refusal(unlisted, { activeFleet: 4500 })).toMatch(/tick 2 reports no error list/);
  });

  it('refuses unreadable tenants and snapshots without a configuration', () => {
    const unreadable = kf2();
    (unreadable.ticks[0] as Tick).unreadable = 3;
    expect(kf2Refusal(unreadable, { activeFleet: 4500 })).toMatch(/could not read 3 tenants/);
    expect(kf2Refusal(kf2({ withConfig: 4400 }), { activeFleet: 4500 })).toMatch(
      /100 refreshed tenants hold no configuration version/,
    );
    expect(kf2Refusal(kf2({ refreshed: 4400 }), { activeFleet: 4500 })).toMatch(
      /2 ticks said to be enough, 4400 of 4500 refreshed/,
    );
  });

  it('passes all tenants within 10 ticks and every tick within its budget', () => {
    const reading = kf2Reading(kf2());
    expect(reading).toMatchObject({ value: 2, target: KF2_TARGET, pass: true });
    expect(reading.target).toBe(
      'all 5,000 tenants refreshed within 10 ticks of one minute; no tick over its budget',
    );
    expect(reading.detail).toContain('slowest tick 1 6057.2 ms of its 8000 ms budget');
    expect(reading.detail).toContain('probe 200 ms');
    expect(reading.detail).toContain('no tick over its budget');
    expect(reading.detail).toContain('real published configuration');
  });

  it('misses with a tick over its budget, too many ticks or a tenant left', () => {
    const slow = kf2();
    (slow.ticks[0] as Tick).wallMs = 8000.1;
    expect(kf2Reading(slow)).toMatchObject({ value: 2, pass: false });
    expect(kf2Reading(slow).detail).toContain('over budget: tick 1 8000.1 ms');

    expect(kf2Reading(kf2({ ticksNeeded: 11, simulatedMinutes: 11 }))).toMatchObject({
      value: 11,
      pass: false,
    });
    expect(kf2Reading(kf2({ ticksNeeded: 10, simulatedMinutes: 10 })).pass).toBe(true);

    const left = kf2Reading(kf2({ ticksNeeded: null, ticksRun: 15, refreshed: 4000 }));
    expect(left).toMatchObject({ value: 15, pass: false });
    expect(left.detail).toContain('4000 of 4500 active tenants refreshed after 15 ticks: not all');
  });
});
