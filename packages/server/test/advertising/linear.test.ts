// @vitest-environment node
// The statements that store and clear figures read each table once, whatever PostgreSQL believes about
// its size (step TADSS22a). After a large import the statistics say "empty" until the next analyze, and
// a join or a correlated subquery may then read the whole table again for every row. The test takes the
// planner's good ways out away (no index scans, no hash or merge joins) and asks how often each node of
// the plan ran: a statement that needs one of them to be fast runs a node once per row.
import type { Change, Json, TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { clearOld } from '../../src/advertising/core/keep.ts';
import {
  accountSpent,
  beginRead,
  completeRead,
  type FiguresRead,
  storePage,
} from '../../src/advertising/sync/figures-store.ts';
import { figure, putAccount } from './figures-setup.ts';
import { inTx, NOBODY, NOW, purgeAll, tenant } from './limits/setup.ts';

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Actual Loops': number;
  Plans?: PlanNode[];
}
/** Per statement its text and how often its busiest node ran; filled while `watching`. */
const seen: { text: string; loops: number; node: string }[] = [];
let watching = false;

const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

/** The transaction, but each statement is first run under `explain analyze` and undone again. */
function watched(tx: TenantWriteTx): TenantWriteTx {
  const query: TenantWriteTx['query'] = async (text, params) => {
    await tx.query('savepoint watched');
    for (const way of ['indexscan', 'indexonlyscan', 'bitmapscan', 'hashjoin', 'mergejoin']) {
      await tx.query(`set local enable_${way} = off`);
    }
    const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
      `explain (analyze, timing off, format json) ${text}`,
      params,
    );
    await tx.query('rollback to savepoint watched');
    const plan = row?.['QUERY PLAN'][0]?.Plan;
    if (plan === undefined) throw new Error('explain gave no plan');
    const nodes = nodesOf(plan);
    const busiest = nodes.reduce((a, b) => (b['Actual Loops'] > a['Actual Loops'] ? b : a));
    seen.push({
      text,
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
    for (const table of ['figures', 'changes', 'reads', 'plan_versions', 'plans']) {
      expect(watchedStatements(`delete from tenant.ads_${table}`), table).toBeGreaterThan(0);
    }
    const left = await db.read((tx) =>
      tx.query(
        `select (select count(*)::int from tenant.ads_figures where tenant_id = $1::uuid) as figures,
                (select count(*)::int from tenant.ads_changes where tenant_id = $1::uuid) as changes,
                (select count(*)::int from tenant.ads_reads where tenant_id = $1::uuid) as reads,
                (select count(*)::int from tenant.ads_plans where tenant_id = $1::uuid) as plans,
                (select count(*)::int from tenant.ads_plan_versions where tenant_id = $1::uuid)
                  as versions`,
        [tx.tenantId],
      ),
    );
    expect(left).toEqual([{ figures: 0, changes: 0, reads: 0, plans: ROWS / 2, versions: ROWS }]);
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
});
