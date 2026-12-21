// Migration platform/0640: the mapping of the two day columns of platform.tenant_overrides. A
// value equal to the old default (14 and 30) becomes null ("use the policy"), any other value
// stays. Left out of `pnpm verify` (`*.slow.test.ts`); `ERP_SLOW_TESTS=1` collects it. Everything
// runs in a transaction that is rolled back, as the migrator.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withConn } from '../../src/testing.ts';

const MIGRATION = readFileSync(
  new URL('../../migrations/platform/0640_billing_plans.sql', import.meta.url),
  'utf8',
);
/** The two `update` statements of the file that map the day columns. */
const UPDATES = [
  ...MIGRATION.matchAll(
    /^update platform\.tenant_overrides set (?:grace|shut)_days = null[^;]*;/gm,
  ),
].map((m) => m[0]);

describe('0640 mapping of grace_days and shut_days', () => {
  it('finds the two update statements in the file', () => {
    expect(UPDATES).toHaveLength(2);
    expect(UPDATES[0]).toContain('grace_days = 14');
    expect(UPDATES[1]).toContain('shut_days = 30');
  });

  it('turns 14 and 30 into null and leaves other values, when the statements run again', async () => {
    const cases: [number | null, number | null][] = [
      [14, 30],
      [14, 45],
      [20, 30],
      [20, 45],
      [0, 0],
      [null, null],
    ];
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        await c.query(`insert into platform.plans (key, name) values ('p640', 'P')`);
        const ids: string[] = [];
        for (const [g, s] of cases) {
          const id = randomUUID();
          ids.push(id);
          await c.query(
            `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
             values ($1::uuid, 'T', $2, 'eu', 'main', 'p640')`,
            [id, `m${id.slice(0, 12)}`],
          );
          await c.query(
            `insert into platform.tenant_overrides (tenant_id, grace_days, shut_days)
             values ($1::uuid, $2, $3)`,
            [id, g, s],
          );
        }
        for (const update of UPDATES) await c.query(update);
        const after = await c.query(
          `select tenant_id, grace_days, shut_days from platform.tenant_overrides
            where tenant_id = any($1::uuid[])`,
          [ids],
        );
        // A second run changes nothing more.
        for (const update of UPDATES) await c.query(update);
        const again = await c.query(
          `select tenant_id, grace_days, shut_days from platform.tenant_overrides
            where tenant_id = any($1::uuid[])`,
          [ids],
        );
        return { ids, after, again };
      } finally {
        await c.query('rollback');
      }
    });
    const expected = cases.map(([g, s]) => ({
      grace_days: g === 14 ? null : g,
      shut_days: s === 30 ? null : s,
    }));
    for (const rows of [result.after, result.again]) {
      const got = result.ids.map((id) => {
        const r = rows.find((x) => x.tenant_id === id);
        return { grace_days: r?.grace_days, shut_days: r?.shut_days };
      });
      expect(got).toEqual(expected);
    }
  });
});
