// Migration platform/0641: the mapping of existing tenants. The file's last statement stores the
// computed state of every `tenant_billing` row; run again here as the migrator, in a transaction
// that is rolled back, over tenants in the four stages of T01A (`ok`, `past_due`, `restricted`,
// `shut`, with and without per-tenant overrides): no tenant changes stage, and each stores the
// state `billing_state` gives it. Left out of `pnpm verify` (`*.slow.test.ts`); `ERP_SLOW_TESTS=1`
// collects it.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withConn } from '../../src/testing.ts';

const MIGRATION = readFileSync(
  new URL('../../migrations/platform/0641_billing_state.sql', import.meta.url),
  'utf8',
);
/** The last statement of the file: the update of `platform.tenant_billing`. */
const LAST = MIGRATION.slice(MIGRATION.lastIndexOf('\nupdate platform.tenant_billing') + 1).trim();

const DAY = 86_400;

/** The stage of T01A (migration 0126) from the same dates, written from its formula. */
function t01aStage(pastDue: number | null, grace = 14, shut = 30): string {
  if (pastDue === null) return 'ok';
  const restricted = pastDue + grace * DAY;
  const shutAt = restricted + Math.max(shut - grace, 0) * DAY;
  return 0 < restricted ? 'past_due' : 0 < shutAt ? 'restricted' : 'shut';
}

describe('0641 mapping of existing tenants', () => {
  it('finds the last statement, an update of every tenant_billing row from billing_state', () => {
    expect(LAST.startsWith('update platform.tenant_billing b')).toBe(true);
    expect(LAST).toContain('platform_api.billing_state(b.tenant_id)');
    expect(LAST.endsWith(';')).toBe(true);
    expect(LAST.slice(0, -1)).not.toContain(';');
  });

  it('keeps every stage and stores the state, when the statement runs again', async () => {
    // [past due since, seconds from now (null: paid up); per-tenant grace and shut days]
    const cases: [number | null, number | null, number | null, string][] = [
      [null, null, null, 'ok'],
      [-3 * DAY, null, null, 'past_due'],
      [-15 * DAY, null, null, 'restricted'],
      [-31 * DAY, null, null, 'shut'],
      [-15 * DAY, 20, 40, 'past_due'],
      [-25 * DAY, 20, 40, 'restricted'],
      [-45 * DAY, 20, 40, 'shut'],
    ];
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        await c.query(`set local timezone = 'UTC'`);
        await c.query(`insert into platform.plans (key, name) values ('p641', 'P')`);
        const ids: string[] = [];
        for (const [since, grace, shut] of cases) {
          const id = randomUUID();
          ids.push(id);
          await c.query(
            `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
             values ($1::uuid, 'T', $2, 'eu', 'main', 'p641')`,
            [id, `m${id.slice(0, 12)}`],
          );
          await c.query(
            `insert into platform.tenant_billing (tenant_id, past_due_since, state, state_since)
             values ($1::uuid, now() + make_interval(secs => $2::float8), 'active',
                     now() - '400 days'::interval)`,
            [id, since],
          );
          if (grace !== null) {
            await c.query(
              `insert into platform.tenant_overrides (tenant_id, grace_days, shut_days)
               values ($1::uuid, $2, $3)`,
              [id, grace, shut],
            );
          }
        }
        const stages = async () =>
          c.query(
            `select x.id::text as id, s.stage
               from unnest($1::uuid[]) with ordinality x(id, n),
                    lateral platform_api.billing_stage(x.id) s order by x.n`,
            [ids],
          );
        const before = await stages();
        await c.query(LAST);
        const stored = await c.query(
          `select b.tenant_id::text as id, b.state, s.state as computed,
                  extract(epoch from (b.state_since - now()))::float8 as since
             from unnest($1::uuid[]) with ordinality x(id, n)
             join platform.tenant_billing b on b.tenant_id = x.id,
                  lateral platform_api.billing_state(x.id) s
            order by x.n`,
          [ids],
        );
        const after = await stages();
        return { before, after, stored };
      } finally {
        await c.query('rollback');
      }
    });
    const want = cases.map(([since, grace, shut, stage]) => {
      expect(t01aStage(since, grace ?? 14, shut ?? 30)).toBe(stage);
      return stage;
    });
    expect(result.before.map((r) => r.stage)).toEqual(want);
    expect(result.after.map((r) => r.stage)).toEqual(want);
    // The stored state is the computed one: the stage's name, `active` when nothing is overdue.
    expect(result.stored.map((r) => r.state)).toEqual(want.map((s) => (s === 'ok' ? 'active' : s)));
    expect(result.stored.map((r) => r.state)).toEqual(result.stored.map((r) => r.computed));
    // state_since: when the state began (never later than now); now for `active`.
    const since = result.stored.map((r) => r.since);
    expect(since).toEqual([0, -3 * DAY, -DAY, -DAY, -15 * DAY, -5 * DAY, -5 * DAY]);
  });
});
