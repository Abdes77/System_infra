// What the end of a workspace costs: the state every request asks for (`billing_state`, migration 5990) and
// the sweep (`billing_advance` and the claim of notices, 5991), over 5,000 workspaces, beside the bodies of
// 0641, 0644 and 3110, read from their files and created in a schema of their own. All of it is stored for
// the case, not held in one transaction. Each round times both, one after the other, and the next one in
// the other order. The ratio is the median over the rounds: the two calls of a round meet the same machine,
// and a pause in one round is no verdict. (The fastest round of each was compared before. A machine shared
// with others is now and then much faster for a moment, so one lucky call decided: one claim gave 1.55,
// 1.45 and 1.15 in three runs.) The figures are printed.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  DAY,
  oldBody,
  ownDatabase,
  rolledBack,
  type Sub,
  seed,
  storedFor,
  sub,
  undone,
  type World,
  world,
} from './ended-support.ts';

const BEFORE = readFileSync(
  new URL('../../migrations/platform/0641_billing_state.sql', import.meta.url),
  'utf8',
);
ownDatabase();
const WORKSPACES = 5000;
const ROUNDS = 15;
/** Of the figures without a limit. */
const ROUNDS_TOLD = 5;
const LIMIT = 1.5;

const median = (list: number[]): number =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] as number;

/** Runs `call` with the old and the new body in turn; the medians, and that of the ratios of the rounds. */
async function compare(rounds: number, call: (body: 'before' | 'after') => Promise<number>) {
  const ms = { before: [] as number[], after: [] as number[] };
  for (let round = 0; round < rounds; round += 1) {
    const order = ['before', 'after'] as const;
    for (const body of round % 2 === 0 ? order : order.toReversed())
      ms[body].push(await call(body));
  }
  return {
    before: median(ms.before),
    after: median(ms.after),
    ratio: Math.round(median(ms.after.map((one, n) => one / (ms.before[n] as number))) * 100) / 100,
  };
}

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
  const figures = await storedFor(async (c) => {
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
      const shut = { before: 0, after: 0 };
      const took = await compare(ROUNDS, async (body) => {
        const one = await time(body === 'before' ? 'ended_cost' : 'platform_api', ids);
        shut[body] = one.shut;
        return one.ms;
      });
      return {
        workspaces: some.length,
        beforeUs: Math.round((took.before / some.length) * 1000),
        afterUs: Math.round((took.after / some.length) * 1000),
        ratio: took.ratio,
        shut: [shut.before, shut.after],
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

it(`the sweep and the claim cost at most ${LIMIT} times what they cost before, over ${WORKSPACES} workspaces`, async () => {
  const BIG = 1_000_000;
  const advance = `billing_advance(${BIG})`;
  const claims = {
    claim: `billing_notices_claim(${BIG})`,
    region: `billing_notices_claim_region('eu', ${BIG})`,
  };
  const measure = (held: boolean) =>
    storedFor(async (c) => {
      // Of those that pay one in twenty is cancelled. `held`: the day of the release, when each one that is
      // over still has to be told.
      const worlds = Array.from({ length: WORKSPACES }, (_, n) => {
        const w = workspace(n);
        if (n % 40 === 7) for (const s of w.subs) s.atPeriodEnd = true;
        if (held && n % 10 < 2) {
          const day = w.subs[0]?.ended as number;
          w.hold = { for: day, at: -DAY, until: Infinity };
        }
        return w;
      });
      for (let n = 0; n < worlds.length; n += 1000) await seed(c, worlds.slice(n, n + 1000));
      await oldBody(c, '0644_billing_notices.sql', 'billing_advance', 'ended_cost');
      await oldBody(c, '0644_billing_notices.sql', 'billing_notices_claim', 'ended_cost');
      await oldBody(c, '3110_regions.sql', 'billing_notices_claim_region', 'ended_cost');
      const analyze = async () => {
        for (const table of ['tenants', 'tenant_billing', 'billing_notices']) {
          await c.query(`analyze platform.${table}`);
        }
        await c.query('analyze auth.subscription');
      };
      /** The call by both bodies, each time from the same state. */
      const time = async (call: string) => {
        const rows = { before: 0, after: 0 };
        const took = await compare(held ? ROUNDS_TOLD : ROUNDS, async (body) => {
          const schema = body === 'before' ? 'ended_cost' : 'platform_api';
          return undone(c, async () => {
            const start = performance.now();
            const [row] = await c.query(`select count(*)::int as n from ${schema}.${call}`);
            const ms = performance.now() - start;
            rows[body] = Number(row?.n);
            return ms;
          });
        });
        return {
          ms: [took.before, took.after].map((ms) => Math.round(ms * 10) / 10),
          ratio: took.ratio,
          rows: [rows.before, rows.after],
        };
      };
      // The first sweep has everything to store and to tell; a later one, every ten minutes, nothing. The
      // claims come after the advance, as in the job.
      await analyze();
      const first: Record<string, Awaited<ReturnType<typeof time>>> = {
        advance: await time(advance),
      };
      await c.query(`select count(*) from platform_api.${advance}`);
      await analyze();
      for (const [name, call] of Object.entries(claims)) first[name] = await time(call);
      // Both bodies have told everything, so that neither has more to write than the other.
      for (const schema of ['ended_cost', 'platform_api']) {
        await c.query(`select count(*) from ${schema}.${claims.claim}`);
      }
      await analyze();
      const later: typeof first = { advance: await time(advance) };
      for (const [name, call] of Object.entries(claims)) later[name] = await time(call);
      return { first, later };
    });
  const figures = { usual: await measure(false), release: await measure(true) };
  console.log(`the sweep, 0644 and 3110, then 5991: ${JSON.stringify(figures)}`);
  for (const [name, { ratio, rows }] of Object.entries(figures.usual.later)) {
    expect(rows, `${name}: nothing left to do`).toEqual([0, 0]);
    expect(ratio, name).toBeLessThanOrEqual(LIMIT);
  }
  for (const [name, { ratio }] of Object.entries(figures.usual.first)) {
    expect(ratio, `${name}, the first`).toBeLessThanOrEqual(LIMIT);
  }
}, 180_000);

it('the functions of one row say so to the planner, which reckons with 1,000 rows a workspace otherwise', async () => {
  const functions = await rolledBack((c) =>
    c.query(
      `select p.oid::regprocedure::text as name, p.prorows::int as rows from pg_proc p
        where p.oid in ('platform_api.billing_state(uuid)'::regprocedure,
                        'platform_api.workspace_end(uuid)'::regprocedure,
                        'platform.subscription_end(uuid)'::regprocedure)
        order by p.oid::regprocedure::text collate "C"`,
    ),
  );
  expect(functions).toEqual([
    { name: 'platform.subscription_end(uuid)', rows: 1 },
    { name: 'platform_api.billing_state(uuid)', rows: 1 },
    { name: 'platform_api.workspace_end(uuid)', rows: 1 },
  ]);
});
