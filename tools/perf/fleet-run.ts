// The KF1 timing harness (docs/design/part-11.md section 9): times `tenants.list` of the staff
// API on database `erp_perf` through `createAdminApp` in-process, with a fixed staff session of
// role `owner`: the first page (no input), a search that matches a few dozen tenants at 5,000,
// page 2 of a filtered list (`status: 'active'` and a `planKey`, by page 1's `nextCursor`) and
// page 2 of the list filtered by health (`health: 'watch'`, by page 1's `nextCursor`).
// With `--explain` it also reads the plan of the first page of each sort and names the index
// it uses. Prints one line `KF1_RESULT {json}` with what it saw; tools/kpi/fleet.mjs judges it
// (a short page, a wrong total and a plan that sorts every tenant are refused there). Run by
// `pnpm kpi:fleet` after `pnpm perf:fleet-seed --tenants <level>`.
import { performance } from 'node:perf_hooks';
import { newId } from '../../packages/db/src/id.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { createAdminApp } from '../../packages/server-admin/src/app.ts';
import { migratorUrl, usePerfEnv } from './model.ts';

const PAGE_SIZE = 50;
const WARMUP = 5;
const RUNS = 60;
/** Two adjacent words of the fleet's word list: about one fleet tenant in 144 has both. */
const SEARCH = 'Copper Garden';
const FILTER = { status: 'active', planKey: 'fleet-pro' } as const;
const HEALTH_FILTER = { health: 'watch' } as const;

interface Page {
  tenants: unknown[];
  total: number;
  nextCursor: string | null;
}

const p95 = (ms: number[]): number => {
  const sorted = [...ms].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] as number;
};
const round = (n: number): number => Math.round(n * 10) / 10;

function argOf(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** Every index a plan reads and whether any node sorts more rows than one page. */
function planFacts(plan: Record<string, unknown>): { indexes: string[]; sortedRows: number } {
  const indexes: string[] = [];
  let sortedRows = 0;
  const walk = (node: Record<string, unknown>): void => {
    if (typeof node['Index Name'] === 'string') indexes.push(node['Index Name']);
    if (String(node['Node Type']).endsWith('Sort')) {
      sortedRows = Math.max(sortedRows, Number(node['Plan Rows'] ?? 0));
    }
    for (const child of (node.Plans as Record<string, unknown>[] | undefined) ?? []) walk(child);
  };
  walk(plan);
  return { indexes, sortedRows };
}

async function main(): Promise<void> {
  const level = Number(argOf('--tenants'));
  if (!Number.isInteger(level) || level < 1) throw new Error('usage: fleet-run.ts --tenants <n>');
  usePerfEnv();
  const app = createAdminApp({
    getStaffSession: () => ({ staffId: STAFF_ID, roleKey: 'owner', secondFactor: true }),
  });
  const list = async (input: Record<string, unknown>): Promise<Page> => {
    const res = await app.fetch(
      new Request('https://admin.localhost/api/rpc/tenants/list', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ json: { limit: PAGE_SIZE, ...input } }),
      }),
    );
    const body = (await res.json()) as { json?: unknown };
    if (res.status !== 200) {
      throw new Error(`tenants.list answered ${res.status}: ${JSON.stringify(body.json)}`);
    }
    return body.json as Page;
  };
  const time = async (input: Record<string, unknown>) => {
    let page = await list(input);
    for (let i = 1; i < WARMUP; i++) page = await list(input);
    const ms: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const start = performance.now();
      page = await list(input);
      ms.push(performance.now() - start);
    }
    return { p95Ms: round(p95(ms)), runs: ms.length, rows: page.tenants.length, total: page.total };
  };

  const sql = connect(migratorUrl());
  try {
    const [count] = await sql.unsafe<{ n: number }[]>(
      'select count(*)::int as n from platform.tenants',
    );
    const first = await time({});
    const search = { ...(await time({ search: SEARCH })), search: SEARCH };
    /** Page 2 of a filtered list, by page 1's `nextCursor`; untimed when there is no page 2. */
    const secondPage = async (filter: Record<string, unknown>) => {
      const page1 = await list(filter);
      return page1.nextCursor
        ? {
            ...(await time({ ...filter, cursor: page1.nextCursor })),
            page1Rows: page1.tenants.length,
          }
        : { p95Ms: null, runs: 0, rows: 0, total: page1.total, page1Rows: page1.tenants.length };
    };
    const next = await secondPage(FILTER);
    const health = { ...(await secondPage(HEALTH_FILTER)), health: HEALTH_FILTER.health };

    let plans: Record<string, { indexes: string[]; sortedRows: number }> | undefined;
    if (process.argv.includes('--explain')) {
      // The inner query of `tenants.list` for a first page without a filter, in each order.
      const orders = {
        created_desc: 't.created_at desc, t.id desc',
        name_asc: 'lower(t.name), t.id',
      };
      plans = {};
      for (const [sort, order] of Object.entries(orders)) {
        const [row] = await sql.unsafe<{ 'QUERY PLAN': [{ Plan: Record<string, unknown> }] }[]>(
          `explain (format json)
           select t.id, t.name, t.subdomain, t.status, t.plan_key, t.region, t.database_id,
                  t.created_at, lower(t.name) as name_key
             from platform.tenants t order by ${order} limit ${PAGE_SIZE + 1} offset 0`,
        );
        const plan = row?.['QUERY PLAN'][0]?.Plan;
        if (!plan) throw new Error(`no plan for ${sort}`);
        plans[sort] = planFacts(plan);
      }
    }
    const result = {
      level,
      tenants: count?.n ?? 0,
      pageSize: PAGE_SIZE,
      queries: { first, search, next, health },
      ...(plans ? { plans } : {}),
    };
    console.log(`KF1_RESULT ${JSON.stringify(result)}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const STAFF_ID = newId();

try {
  await main();
  process.exit(0);
} catch (e) {
  console.error(`fleet-run: ${(e as Error).message}`);
  process.exit(1);
}
