// @vitest-environment node
// The statements of `src/advertising` that read many rows read each table once, whatever PostgreSQL
// believes about its size (steps TADSS22a and TADSS00). After a large import the statistics say "empty"
// until the next analyze, and a join or a correlated subquery may then read the whole table again for
// every row. The test takes the planner's good ways out away (no index scans, no hash or merge joins)
// and asks how often each node of the plan ran: a statement that needs one of them to be fast runs a
// node once per row. A parallel plan would run a node once per worker, so there is none.
import type { Change, Json, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { accountsIn, lockAccounts } from '../../src/advertising/accounts/rows.ts';
import { cancelOpen, wakeWaiting } from '../../src/advertising/changes/journal.ts';
import { proposeChanges } from '../../src/advertising/changes/propose.ts';
import { pauseCampaign, removeLeaving, stopIn } from '../../src/advertising/changes/stop.ts';
import { clearOld } from '../../src/advertising/core/keep.ts';
import { sourcesOf } from '../../src/advertising/core/owned.ts';
import { notBookedMinor } from '../../src/advertising/limits/funds.ts';
import { shareMonths } from '../../src/advertising/limits/months.ts';
import { rescaleLimits, setAccountLimits } from '../../src/advertising/limits/split.ts';
import { figuresOf } from '../../src/advertising/report/figures.ts';
import { registerOutcomeFigures } from '../../src/advertising/report/outcomes.ts';
import { adsReport, convertedTotal } from '../../src/advertising/report/report.ts';
import {
  accountSpent,
  beginRead,
  completeRead,
  type FiguresRead,
  storePage,
} from '../../src/advertising/sync/figures-store.ts';
import {
  changeOf,
  createGroup,
  DAY,
  firstTenant,
  planBasis,
  setBudget,
  setStatus,
  testBasis,
} from './changes/setup.ts';
import { figure, MANAGED, putAccount } from './figures-setup.ts';
import {
  inTx,
  locked,
  NOBODY,
  NOW,
  purgeAll,
  putBudget,
  putAccount as putPlainAccount,
  tenant,
} from './limits/setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Actual Loops': number;
  'Actual Rows': number;
  'Rows Removed by Filter'?: number;
  Plans?: PlanNode[];
}
/** Per statement its text, its nodes and how often the busiest of them ran; filled while `watching`. */
const seen: {
  text: string;
  params: readonly unknown[] | undefined;
  nodes: PlanNode[];
  loops: number;
  node: string;
}[] = [];
let watching = false;

const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

async function explained(tx: TenantReadTx, text: string, params?: readonly unknown[]) {
  const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
    `explain (analyze, timing off, format json) ${text}`,
    params,
  );
  const plan = row?.['QUERY PLAN'][0]?.Plan;
  if (plan === undefined) throw new Error('explain gave no plan');
  return nodesOf(plan);
}

/** The transaction, but each statement is first run under `explain analyze` and undone again. */
function watched<T extends TenantReadTx | TenantWriteTx>(tx: T): T {
  const query: TenantReadTx['query'] = async (text, params) => {
    await tx.query('savepoint watched');
    for (const way of ['indexscan', 'indexonlyscan', 'bitmapscan', 'hashjoin', 'mergejoin']) {
      await tx.query(`set local enable_${way} = off`);
    }
    await tx.query('set local max_parallel_workers_per_gather = 0');
    const nodes = await explained(tx, text, params);
    await tx.query('rollback to savepoint watched');
    const busiest = nodes.reduce((a, b) => (b['Actual Loops'] > a['Actual Loops'] ? b : a));
    seen.push({
      text,
      params,
      nodes,
      loops: busiest['Actual Loops'],
      node: `${busiest['Node Type']} ${busiest['Relation Name'] ?? ''}`,
    });
    return tx.query(text, params);
  };
  return { ...tx, query };
}

vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        apply: (tx) => change.apply(watching ? watched(tx) : tx),
      }),
  };
});
afterAll(purgeAll);

/** The tenant for a function that only reads: its statements are watched too. */
const reading = (db: TenantDb): TenantDb => ({
  ...db,
  read: (fn) => db.read((tx) => fn(watching ? watched(tx) : tx)),
});

/** Runs `work` watched, and answers the statements of which a node ran more than twice. */
async function repeated(work: () => Promise<void>): Promise<string[]> {
  seen.length = 0;
  watching = true;
  try {
    await work();
  } finally {
    watching = false;
  }
  return seen
    .filter(({ loops }) => loops > 2)
    .map(({ text, loops, node }) => `${loops} x ${node}: ${text}`);
}
const watchedStatements = (part: string) => seen.filter(({ text }) => text.includes(part)).length;

/** Many rows in one statement: `select` gives them from `n`, 1 to `rows`; $1 is the tenant. */
const fill = (
  db: TenantDb,
  table: string,
  columns: string,
  rows: number,
  select: string,
  more: Json[] = [],
) =>
  inTx(db, (tx) =>
    tx.query(
      `insert into tenant.${table} (tenant_id, ${columns})
       select $1::uuid, ${select} from generate_series(1, ${rows}) n`,
      [tx.tenantId, ...more],
    ),
  );

const ROWS = 300;

describe('no statement reads a table once per row', () => {
  it('finds a lookup per row', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    await fill(
      db,
      'ads_figures',
      'account_id, day, level, external_id, spend_minor, impressions, clicks, platform_leads, read_at',
      20,
      `$2::uuid, '2027-02-09', 'campaign', 'c' || n, 1, 0, 0, 0, now()`,
      [id],
    );
    const found = await repeated(() =>
      inTx(db, async (tx) => {
        await tx.query(
          `delete from tenant.ads_figures f using (
             select external_id from tenant.ads_figures where tenant_id = $1::uuid limit 10) old
            where f.tenant_id = $1::uuid and f.external_id = old.external_id`,
          [tx.tenantId],
        );
      }),
    );
    expect(found).toHaveLength(1);
  });

  it('in the cleaning', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const [plan, old] = [newId(), '2024-06-01T00:00:00Z'];
    await fill(
      db,
      'ads_figures',
      'account_id, day, level, external_id, spend_minor, impressions, clicks, platform_leads, read_at',
      ROWS,
      `$2::uuid, '2024-06-01'::date + n % 9, case when n <= 9 then 'account' else 'campaign' end,
       'c' || n, n, 0, 0, 0, now()`,
      [id],
    );
    await fill(
      db,
      'ads_platform_fee_days',
      'account_id, day, country, spend_minor, known, rate_ppm, fee_minor, currency, read_at',
      ROWS,
      `$2::uuid, '2023-01-01'::date + n, 'AT', n, true, 0, 0, 'USD', now()`,
      [id],
    );
    await fill(
      db,
      'ads_objects',
      'id, account_id, kind, external_id, plan_id, plan_key, ours, status, first_seen_at',
      ROWS,
      `gen_random_uuid(), $2::uuid, case when n % 2 = 0 then 'campaign' else 'ad_group' end, 'c' || n,
       $3::uuid, 'c1/g' || n, true, 'removed', now()`,
      [id, plan],
    );
    await fill(
      db,
      'ads_changes',
      `id, account_id, plan_id, change_key, action, basis, reason, raising, state, attempt, sent_at,
       first_sent_at, external_id, updated_at`,
      ROWS,
      `gen_random_uuid(), $2::uuid, $3::uuid, lpad(n::text, 64, '0'),
       case when n % 2 = 0 then '{"kind":"create_campaign"}'::jsonb
            else jsonb_build_object('kind', 'create_keywords', 'parentKey', 'c1/g' || n) end,
       '{}', '{}', false, 'applied', 1, $4::timestamptz, $4::timestamptz,
       case when n % 2 = 0 then 'c' || n end, $4::timestamptz`,
      [id, plan, old],
    );
    await fill(
      db,
      'ads_reads',
      'account_id, kind, updated_at',
      ROWS,
      `gen_random_uuid(), 'watch', $2::timestamptz`,
      [old],
    );
    // Ended ones with two versions each, and as many that run.
    await fill(
      db,
      'ads_plans',
      'id, status, current_version, running_version, updated_at',
      ROWS,
      `lpad(n::text, 32, '0')::uuid, case when n % 2 = 0 then 'ended' else 'running' end, 2, 1,
       $2::timestamptz`,
      [old],
    );
    await fill(
      db,
      'ads_plan_versions',
      'plan_id, version, plan, hash, source, problems, facts',
      ROWS * 2,
      `lpad(((n + 1) / 2)::text, 32, '0')::uuid, 1 + n % 2, '{}', repeat('a', 64), 'ai', '[]', '{}'`,
    );
    let more = true;
    const found = await repeated(async () => {
      while (more) ({ more } = await clearOld(db, NOBODY, { now: NOW }));
    });
    expect(found).toEqual([]);
    for (const table of [
      'figures',
      'platform_fee_days',
      'changes',
      'reads',
      'plan_versions',
      'plans',
    ]) {
      expect(watchedStatements(`delete from tenant.ads_${table}`), table).toBeGreaterThan(0);
    }
    const left = await db.read((tx) =>
      tx.query(
        `select (select count(*)::int from tenant.ads_figures where tenant_id = $1::uuid) as figures,
                (select count(*)::int from tenant.ads_platform_fee_days where tenant_id = $1::uuid)
                  as fees,
                (select count(*)::int from tenant.ads_changes where tenant_id = $1::uuid) as changes,
                (select count(*)::int from tenant.ads_reads where tenant_id = $1::uuid) as reads,
                (select count(*)::int from tenant.ads_plans where tenant_id = $1::uuid) as plans,
                (select count(*)::int from tenant.ads_plan_versions where tenant_id = $1::uuid)
                  as versions`,
        [tx.tenantId],
      ),
    );
    expect(left).toEqual([
      { figures: 0, fees: 0, changes: 0, reads: 0, plans: ROWS / 2, versions: ROWS },
    ]);
  });

  it('in a reading and in what an account spent', async () => {
    const db = await tenant();
    const { id, externalId } = await putAccount(db);
    await fill(
      db,
      'ads_objects',
      'id, account_id, kind, external_id, ours, status, first_seen_at',
      ROWS,
      `gen_random_uuid(), $2::uuid, 'campaign', 'c' || n, true, 'active', now()`,
      [id],
    );
    // Rows of an earlier reading that this one no longer has.
    await fill(
      db,
      'ads_figures',
      'account_id, day, level, external_id, spend_minor, impressions, clicks, platform_leads, read_at',
      ROWS,
      `$2::uuid, '2027-01-14'::date + n % 28, 'campaign', 'gone' || n, 1, 0, 0, 0,
       '2027-02-01T00:00:00Z'`,
      [id],
    );
    const days = Array.from({ length: 28 }, (_, n) =>
      new Date(Date.UTC(2027, 0, 14 + n)).toISOString().slice(0, 10),
    );
    const campaigns = Array.from({ length: ROWS }, (_, n) =>
      figure({ id: `c${n + 1}`, day: days[n % 28] as string }),
    );
    const account = days
      .slice(0, 20)
      .map((day) => figure({ level: 'account', id: externalId, day }));
    const from = '2027-01-14';
    const read = await beginRead(db, NOBODY, {
      accountId: id,
      kind: 'watch',
      from,
      to: '2027-02-10',
      levels: ['campaign', 'account'],
      now: NOW,
    });
    const quiet = campaigns.map((f) =>
      f.day > (days[19] as string) ? { ...f, spendMinor: 0 } : f,
    );
    const found = await repeated(() =>
      inTx(db, async (tx) => {
        let now = read as FiguresRead;
        for (const page of [quiet, account]) {
          const stored = await storePage(tx, now, page, null);
          if (stored?.state !== 'stored') throw new Error('not stored');
          now = stored.read;
        }
        expect(
          await completeRead(tx, now, {
            judgedFrom: null,
            mustStartBy: from,
            levelsNeeded: ['account'],
          }),
        ).toEqual({ state: 'complete', moved: true, unknownCampaigns: [] });
        expect(await accountSpent(tx, id, NOW)).toBe(20 * 700);
      }),
    );
    expect(found).toEqual([]);
    expect(watchedStatements('tenant.ads_figures')).toBe(7);
  });

  it('in what is asked of accounts, limits, changes and sources of ids', async () => {
    const db = await tenant();
    await inTx(db, (tx) => putBudget(tx, 1_000_000));
    const [a, b] = [await putPlainAccount(db), await putPlainAccount(db)];
    await fill(
      db,
      'ads_accounts',
      'id, origin, connection_id, platform, external_id, currency, time_zone, status, closed_at',
      ROWS,
      `gen_random_uuid(), case when n % 2 = 0 then 'managed' else 'connected' end,
       case when n % 2 = 1 then gen_random_uuid() end, 'google', 'x' || n, 'USD', 'UTC', 'closed',
       now()`,
    );
    const everyAccount = (await db.read(accountsIn)).map(({ id }) => id);
    await inTx(db, (tx) =>
      tx.query(
        `insert into tenant.ads_limits (tenant_id, scope_id, amount_minor, currency, set_by, set_at)
         select tenant_id, id, 0, 'USD', 'tenant', now() from tenant.ads_accounts
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    await inTx(db, (tx) =>
      tx.query(
        `insert into tenant.ads_figures (tenant_id, account_id, day, level, external_id, spend_minor,
                                         impressions, clicks, platform_leads, read_at)
         select $1::uuid, a.id, '2027-02-09', level, 'c1', 7, 0, 0, 0, now()
           from tenant.ads_accounts a, unnest(array['campaign', 'account', 'ad']) level
          where a.tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    await fill(
      db,
      'ads_changes',
      `id, account_id, change_key, action, basis, reason, raising, state, wait_reason, next_at`,
      ROWS,
      `gen_random_uuid(), $2::uuid, lpad(n::text, 64, '0'), '{"kind":"set_status"}',
       '{"kind":"staff"}', '{}', false, case when n % 2 = 0 then 'waiting' else 'ready' end,
       case when n % 2 = 0 then 'funds' end, now()`,
      [a],
    );
    await fill(
      db,
      'ads_objects',
      'id, account_id, kind, external_id, ours, status, first_seen_at',
      ROWS,
      `gen_random_uuid(), $2::uuid, 'campaign', 'c' || n, true, 'active', now()`,
      [a],
    );
    await fill(
      db,
      'ads_assets',
      'account_id, kind, asset_key, platform_id, state, found_at',
      ROWS,
      `$2::uuid, 'image', 'k' || n, 'p' || n, 'ready', now()`,
      [a],
    );

    const found = await repeated(async () => {
      await inTx(db, async (tx) => {
        const rates = await locked(tx);
        expect(await shareMonths(tx, NOW)).toHaveLength(2);
        const limits = [
          { accountId: a, amountMinor: 300 },
          { accountId: b, amountMinor: 200 },
        ];
        expect(
          await setAccountLimits(tx, { limits, setBy: 'staff', now: NOW, rates }),
        ).toHaveLength(2);
        expect(await rescaleLimits(tx, { toMinor: 1_000, now: NOW, rates })).toHaveLength(2);
        expect(await notBookedMinor(tx)).toBe((ROWS / 2) * 7);
        expect(await accountsIn(tx)).toHaveLength(ROWS + 2);
        expect(await lockAccounts(tx, everyAccount)).toHaveLength(ROWS + 2);
        expect(await wakeWaiting(tx, { reasons: ['funds'], now: NOW })).toHaveLength(ROWS / 2);
        const cancelled = await cancelOpen(tx, { exceptSafety: true, by: 'staff', accountId: a });
        expect(cancelled).toHaveLength(ROWS);
      });
      const ids = Array.from({ length: 100 }, (_, n) =>
        n % 2
          ? ({ kind: 'campaign', id: `c${n + 1}` } as const)
          : ({ kind: 'image', id: `p${n + 1}` } as const),
      );
      const sources = await sourcesOf(reading(db), { accountId: a, ids, recorded: [] });
      expect(sources.ok).toBe(true);
    });
    expect(found).toEqual([]);
    for (const part of ['ads_limits', 'ads_figures', 'ads_changes', 'ads_objects', 'ads_assets']) {
      expect(watchedStatements(`tenant.${part}`), part).toBeGreaterThan(0);
    }
  });

  it('in writing changes and in a stop', async () => {
    const { db, a1, x1, q1 } = await firstTenant();
    await fill(
      db,
      'ads_objects',
      'id, account_id, kind, external_id, ours, status, first_seen_at',
      ROWS,
      `lpad(n::text, 32, '0')::uuid, $2::uuid, case when n % 2 = 0 then 'campaign' else 'ad' end,
       'c' || n, true, 'active', now()`,
      [a1.id],
    );
    const objectId = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
    // As many rows as there are objects: changes of staff and pauses that had their effect.
    await fill(
      db,
      'ads_changes',
      `id, account_id, plan_id, change_key, action, basis, reason, raising, state, sent_at,
       first_sent_at`,
      ROWS,
      `gen_random_uuid(), $2::uuid, $3::uuid, lpad(n::text, 64, '0'),
       jsonb_build_object('kind', 'set_status', 'status', 'paused',
         'objectId', lpad(n::text, 32, '0')::uuid),
       case when n % 2 = 0 then jsonb_build_object('kind', 'safety', 'at', '${NOW}')
            else '{"kind":"runner","day":"${DAY}"}' end, '{}', false, 'applied', now(), now()`,
      [a1.id, q1],
    );
    const runner = { kind: 'runner', day: DAY } as const;
    const list = Array.from({ length: 60 }, (_, n) => [
      changeOf(a1, testBasis(1), setBudget(objectId(2 * n + 2))),
      changeOf(a1, planBasis(q1), createGroup(a1, q1, `g${n}`)),
      changeOf(a1, runner, setStatus(objectId(2 * n + 1), 'paused')),
    ]).flat();
    const found = await repeated(async () => {
      expect(await proposeChanges(db, NOBODY, list)).toHaveLength(180);
      const { pauses, cancelled } = await inTx(db, (tx) =>
        stopIn(tx, { level: 'tenant', cause: 'stopped', by: 'staff', now: NOW }),
      );
      expect(cancelled).toHaveLength(180);
      expect(pauses).toHaveLength(ROWS / 2 + 2);
      const reason = { code: 'no_end_day', figures: {} };
      await inTx(db, (tx) => pauseCampaign(tx, { objectId: x1, cause: 'funds', reason, now: NOW }));
      await inTx(db, (tx) => removeLeaving(tx, { objectId: x1, removalId: newId(), now: NOW }));
    });
    expect(found).toEqual([]);
    expect(watchedStatements('insert into tenant.ads_changes')).toBe(3);
  });

  it('in the report and the figures of one level', async () => {
    const db = await tenant();
    const accounts = [
      (await putAccount(db, MANAGED)).id,
      (await putAccount(db, { platform: 'meta', currency: 'EUR' })).id,
    ];
    await fill(
      db,
      'ads_objects',
      'id, account_id, kind, external_id, ours, status, data, first_seen_at',
      ROWS,
      `lpad(n::text, 32, '0')::uuid, ($2::uuid[])[1 + n % 2], 'ad', 'a' || n, true, 'active',
       '{"headlines":["One"]}', now()`,
      [accounts],
    );
    await fill(
      db,
      'ads_figures',
      'account_id, day, level, external_id, spend_minor, impressions, clicks, platform_leads, read_at',
      ROWS * 2,
      `($2::uuid[])[1 + n % 2], '2027-01-15'::date + n % 28,
       case when n <= ${ROWS} then 'ad' else 'campaign' end, 'a' || n,
       1 + n / 301 * 9, 1 + n / 301 * 9, 1 + n / 301 * 9, 1 + n / 301 * 9, now()`,
      [accounts],
    );
    const undo = registerOutcomeFigures(async () =>
      Array.from({ length: ROWS }, (_, n) => ({
        platform: (n + 1) % 2 ? ('meta' as const) : ('google' as const),
        day: '2027-02-01',
        campaignId: null,
        adGroupId: null,
        adId: `00000000-0000-0000-0000-${String(n + 1).padStart(12, '0')}`,
        leads: 1,
        customers: 1,
      })),
    );
    const span = { from: '2027-01-15', to: '2027-02-11', now: NOW };
    try {
      const found = await repeated(async () => {
        const on = reading(db);
        const ads = await adsReport(on, { ...span, by: 'ad' });
        // An ad each, and per platform what the ads do not explain.
        expect(ads.rows).toHaveLength(ROWS + 2);
        expect(ads.rows.reduce((sum, row) => sum + row.leads, 0)).toBe(ROWS);
        const days = await adsReport(on, { ...span, by: 'day' });
        expect(await convertedTotal(on, days.rows)).toBeNull();
        expect(await figuresOf(on, { ...span, level: 'ad' })).toHaveLength(ROWS);
      });
      expect(found).toEqual([]);
      for (const part of ['ads_figures', 'ads_objects', 'ads_accounts', 'ads_months']) {
        expect(watchedStatements(`tenant.${part}`), part).toBeGreaterThan(0);
      }
    } finally {
      undo();
    }
  });
});

describe('the cleaning reads no more than it needs', () => {
  it('of the old figures the days of its slice only, in the order of their index', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    // More than one, so that a lookup of the account for each figure would show.
    for (let n = 0; n < 4; n += 1) await putAccount(db);
    // Ten a day, so a slice of 1,000 ends with the hundredth of the four hundred days.
    await fill(
      db,
      'ads_figures',
      'account_id, day, level, external_id, spend_minor, impressions, clicks, platform_leads, read_at',
      4_000,
      `$2::uuid, '2023-01-01'::date + (n - 1) / 10, 'campaign', 'c' || n, 1, 0, 0, 0, now()`,
      [id],
    );
    const found = await repeated(async () => {
      expect(await clearOld(db, NOBODY, { now: NOW })).toEqual({ more: true });
    });
    expect(found).toEqual([]);
    const [slice] = seen.filter(({ text }) => text.includes('delete from tenant.ads_figures'));
    const most = Math.max(...(slice?.nodes ?? []).map((node) => node['Actual Rows']));
    expect(most).toBe(1_000);

    // What finds the last day can take the index in its order, and then stops with the slice.
    const [last] = seen.filter(({ text }) => text.includes('max(day)'));
    const indexScan = async () => {
      const nodes = await inTx(db, async (tx) => {
        for (const way of ['seqscan', 'bitmapscan', 'sort']) {
          await tx.query(`set local enable_${way} = off`);
        }
        await tx.query('set local max_parallel_workers_per_gather = 0');
        return explained(tx, last?.text as string, last?.params);
      });
      const scan = nodes.find((node) => node['Relation Name'] === 'ads_figures');
      expect(scan?.['Node Type']).toMatch(/^Index/);
      return [scan?.['Actual Rows'], scan?.['Rows Removed by Filter'] ?? 0];
    };
    expect(await indexScan()).toEqual([1_000, 0]);
    // With nothing old left it does not go on through the days that are kept.
    for (let more = true; more; ) ({ more } = await clearOld(db, NOBODY, { now: NOW }));
    await fill(
      db,
      'ads_figures',
      'account_id, day, level, external_id, spend_minor, impressions, clicks, platform_leads, read_at',
      50,
      `$2::uuid, '2027-02-01', 'campaign', 'c' || n, 1, 0, 0, 0, now()`,
      [id],
    );
    expect(await indexScan()).toEqual([0, 0]);
  });

  it('no removed keyword, of which there are the most', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    for (const [kind, rows] of [
      ['campaign', 3],
      ['keyword', 40],
    ] as const) {
      await fill(
        db,
        'ads_objects',
        'id, account_id, kind, external_id, ours, status, first_seen_at',
        rows,
        `gen_random_uuid(), $2::uuid, $3, $3 || n, true, 'removed', now()`,
        [id, kind],
      );
    }
    await fill(
      db,
      'ads_changes',
      `id, account_id, change_key, action, basis, reason, raising, state, attempt, sent_at,
       first_sent_at, external_id, updated_at`,
      3,
      `gen_random_uuid(), $2::uuid, lpad(n::text, 64, '0'), '{"kind":"create_campaign"}', '{}', '{}',
       false, 'applied', 1, $3::timestamptz, $3::timestamptz, 'campaign' || n, $3::timestamptz`,
      [id, '2024-06-01T00:00:00Z'],
    );
    await repeated(async () => {
      await clearOld(db, NOBODY, { now: NOW });
    });
    const [statement] = seen.filter(({ text }) => text.includes('delete from tenant.ads_changes'));
    const objects = (statement?.nodes ?? [])
      .filter((node) => node['Relation Name'] === 'ads_objects')
      .map((node) => node['Actual Rows']);
    expect(Math.max(...objects)).toBe(3);
  });
});
