// Tests of the KF1 measurement: reading the harness's result line, judging the reading (the
// largest p95 at 5,000 against 200 ms) and refusing a result that cannot be trusted. The
// database and the harness are not run here.
import { describe, expect, it } from 'vitest';
import { CLEANUP_SQL, fleetReading, KF1_TARGET, parseResult, refusal } from '../fleet.mjs';

type Result = {
  level: number;
  tenants: number;
  pageSize: number;
  queries: Record<string, Record<string, unknown>>;
  plans?: Record<string, { indexes: string[]; sortedRows: number }>;
};

function result(level: number, p95: [number, number, number] = [5, 20, 8]): Result {
  return {
    level,
    tenants: level,
    pageSize: 50,
    queries: {
      first: { p95Ms: p95[0], runs: 60, rows: 50, total: level },
      search: { p95Ms: p95[1], runs: 60, rows: 35, total: 35, search: 'Copper Garden' },
      next: { p95Ms: p95[2], runs: 60, rows: 50, total: level / 2, page1Rows: 50 },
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
