// What the end of a workspace (migration 5990) costs the state every request asks for: `billing_state` over
// 5,000 workspaces beside the body of 0641, read from its file and created in a schema of the transaction,
// which is rolled back. Each round times both, one after the other; the fastest round of each is compared,
// so a pause of the machine is no verdict. The figures are printed.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  DAY,
  ownDatabase,
  rolledBack,
  type Sub,
  seed,
  sub,
  type World,
  world,
} from './ended-support.ts';

const BEFORE = readFileSync(
  new URL('../../migrations/platform/0641_billing_state.sql', import.meta.url),
  'utf8',
);
ownDatabase();
const WORKSPACES = 5000;
const ROUNDS = 9;
const LIMIT = 1.5;

/** What a platform holds: most pay, some try, some owe, one in five ended. */
function workspace(n: number): World {
  const day = -((n % 300) + 1) * DAY;
  const old = (): Sub => sub('canceled', { ended: day, periodEnd: day });
  const runs = (status = 'active') => sub(status, { periodEnd: 12 * DAY });
  switch (n % 10) {
    case 0:
      return world([old()]);
    case 1:
      return world([old(), old()], { hold: { for: day, at: day, until: day + 14 * DAY } });
    case 2:
      return world([old(), runs()]);
    case 3:
      return world([runs('trialing')]);
    case 4:
      return world([runs('past_due')], { since: -5 * DAY });
    case 5:
      return world([], { trialEnds: 5 * DAY });
    case 6:
      return world([]);
    default:
      return world([runs()]);
  }
}

it(`billing_state costs at most ${LIMIT} times what it cost before, over ${WORKSPACES} workspaces`, async () => {
  const figures = await rolledBack(async (c) => {
    const worlds = Array.from({ length: WORKSPACES }, (_, n) => workspace(n));
    for (let n = 0; n < worlds.length; n += 1000) await seed(c, worlds.slice(n, n + 1000));
    const body = /create or replace function platform_api\.billing_state\([\s\S]*?\n\$\$;/.exec(
      BEFORE,
    )?.[0];
    if (!body) throw new Error('0641 has no billing_state');
    await c.query('create schema ended_cost');
    await c.query(body.replace('platform_api.billing_state', 'ended_cost.billing_state'));
    // As 0645 left it, and with the `rows 1` of 5990: the bodies are compared, not the plans.
    await c.query('alter function ended_cost.billing_state(uuid) stable rows 1');
    for (const table of [
      'platform.tenants',
      'platform.tenant_billing',
      'platform.tenant_overrides',
      'platform.billing_end_checks',
      'auth.subscription',
    ]) {
      await c.query(`analyze ${table}`);
    }
    const time = async (schema: string, ids: string[]) => {
      const start = performance.now();
      const [row] = await c.query(
        `select count(*) filter (where s.stage = 'shut')::int as shut
           from unnest($1::uuid[]) t(id) cross join lateral ${schema}.billing_state(t.id) s`,
        [ids],
      );
      return { ms: performance.now() - start, shut: Number(row?.shut) };
    };
    const measure = async (some: World[]) => {
      const ids = some.map((w) => w.id);
      const best = { before: Infinity, after: Infinity };
      let shut = [0, 0];
      for (let round = 0; round < ROUNDS; round += 1) {
        const before = await time('ended_cost', ids);
        const after = await time('platform_api', ids);
        best.before = Math.min(best.before, before.ms);
        best.after = Math.min(best.after, after.ms);
        shut = [before.shut, after.shut];
      }
      return {
        workspaces: some.length,
        beforeUs: Math.round((best.before / some.length) * 1000),
        afterUs: Math.round((best.after / some.length) * 1000),
        ratio: Math.round((best.after / best.before) * 100) / 100,
        shut,
      };
    };
    return {
      all: await measure(worlds),
      paying: await measure(worlds.filter((w) => w.subs.some((s) => s.status === 'active'))),
      ended: await measure(worlds.filter((_, n) => n % 10 < 2)),
    };
  });
  console.log(`billing_state, microseconds a call, 0641 and 5990: ${JSON.stringify(figures)}`);
  expect(figures.all.shut[0]).toBe(0);
  expect(figures.all.shut[1]).toBeGreaterThan(900);
  expect(figures.all.ratio).toBeLessThanOrEqual(LIMIT);
  expect(figures.paying.ratio).toBeLessThanOrEqual(LIMIT);
}, 120_000);

it('the functions of one row say so to the planner, which reckons with 1,000 rows a workspace otherwise', async () => {
  const functions = await rolledBack((c) =>
    c.query(
      `select p.oid::regprocedure::text as name, p.prorows::int as rows from pg_proc p
        where p.oid in ('platform_api.billing_state(uuid)'::regprocedure,
                        'platform_api.workspace_end(uuid)'::regprocedure,
                        'platform.subscription_end(uuid)'::regprocedure)
        order by 1`,
    ),
  );
  expect(functions).toEqual([
    { name: 'platform.subscription_end(uuid)', rows: 1 },
    { name: 'platform_api.billing_state(uuid)', rows: 1 },
    { name: 'platform_api.workspace_end(uuid)', rows: 1 },
  ]);
});
