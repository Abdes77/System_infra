// Migration platform/0644, the slower cases: a claimed notice without `sent_at` is claimed again
// after an hour (its `claimed_at` moved back, as the migrator) up to `attempts` 3; repeated calls
// of `billing_advance` and `billing_notices_claim` change nothing more; and the file's last
// statements (the notices for the past), run again, leave nothing due unsent. Every case runs as
// the migrator in a transaction that is rolled back, asserting on its own tenants only (both
// functions act on every tenant of the shared test database). Left out of `pnpm verify`
// (`*.slow.test.ts`); `ERP_SLOW_TESTS=1` collects it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { newTenantId as uuid, withConn } from '../../src/testing.ts';

const DAY = 86_400;
const BIG = 1_000_000;
const RUN = Math.random().toString(36).slice(2, 8);
const PLAN = `bns_${RUN}`;

const MIGRATION = readFileSync(
  new URL('../../migrations/platform/0644_billing_notices.sql', import.meta.url),
  'utf8',
);
const MARK = '-- Notices for the past:';
/** The file's last statements: everything after the comment that names them, one per `;`. */
const PAST = MIGRATION.slice(MIGRATION.indexOf(MARK))
  .split('\n')
  .filter((line) => !line.startsWith('--'))
  .join('\n')
  .split(';')
  .map((s) => s.trim())
  .filter((s) => s !== '');

async function rolledBack<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local timezone = 'UTC'`);
      await c.query(`set local lock_timeout = '10s'`);
      await c.query(`insert into platform.plans (key, name) values ($1, 'BNS')`, [PLAN]);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/** A tenant with a billing row: overdue since / trial end in seconds from now (null: none). */
async function tenant(
  c: SqlRunner,
  pastDue: number | null,
  trialEnds: number | null = null,
): Promise<string> {
  const id = uuid();
  await c.query(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1::uuid, 'BNS', $2, 'active', 'eu', 'main', $3)`,
    [id, `bns${id.replaceAll('-', '').slice(-14)}`, PLAN],
  );
  await c.query(
    `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at)
     values ($1::uuid, now() + make_interval(secs => $2::float8),
             now() + make_interval(secs => $3::float8))`,
    [id, pastDue, trialEnds],
  );
  return id;
}

type Row = Record<string, unknown>;
const only = (rows: Row[], ids: string[]): Row[] =>
  rows.filter((r) => ids.includes(String(r.tenant_id)));
const claim = (c: SqlRunner) =>
  c.query('select * from platform_api.billing_notices_claim($1::int)', [BIG]);
const advance = (c: SqlRunner) =>
  c.query('select * from platform_api.billing_advance($1::int)', [BIG]);
/** Every notice row and the billing and tenant rows of the tenants, as text. */
const rowsOf = async (c: SqlRunner, ids: string[]) =>
  c.query(
    `select 'n' as t, to_jsonb(n)::text as r from platform.billing_notices n
      where n.tenant_id = any($1::uuid[])
     union all
     select 'b', to_jsonb(b)::text from platform.tenant_billing b where b.tenant_id = any($1::uuid[])
     union all
     select 't', to_jsonb(t)::text from platform.tenants t where t.id = any($1::uuid[])
     order by 1, 2`,
    [ids],
  );

describe('0644: the repeat after an hour, repeated calls, and the notices for the past', () => {
  it('claims an unsent notice again after an hour, with attempts + 1, at most 3 times; a sent one never', async () => {
    await rolledBack(async (c) => {
      const unsent = await tenant(c, -60);
      const sent = await tenant(c, -60);
      const own = [unsent, sent];
      const first = only(await claim(c), own);
      expect(first.length).toBe(2);
      const key = String(first.find((r) => r.tenant_id === sent)?.key);
      await c.query('select platform_api.billing_notice_sent($1::uuid, $2::text)', [sent, key]);
      const back = (minutes: number) =>
        c.query(
          `update platform.billing_notices
              set claimed_at = claimed_at - make_interval(mins => $2::int)
            where tenant_id = any($1::uuid[])`,
          [own, minutes],
        );
      const attempts = async () =>
        (
          await c.query(
            `select attempts from platform.billing_notices where tenant_id = $1::uuid`,
            [unsent],
          )
        ).map((r) => r.attempts);
      // Within the hour: not again.
      await back(59);
      expect(only(await claim(c), own)).toEqual([]);
      for (const n of [2, 3]) {
        await back(2);
        const again = only(await claim(c), own);
        expect(again).toEqual([first.find((r) => r.tenant_id === unsent)]);
        expect(await attempts()).toEqual([n]);
        await back(61);
      }
      // After the third attempt: never again.
      expect(only(await claim(c), own)).toEqual([]);
      expect(await attempts()).toEqual([3]);
    });
  });

  it('repeated calls of billing_advance and billing_notices_claim change nothing more', async () => {
    await rolledBack(async (c) => {
      const own = [
        await tenant(c, -8 * DAY),
        await tenant(c, -20 * DAY),
        await tenant(c, -400 * DAY),
        await tenant(c, null, -40 * DAY),
        await tenant(c, null, DAY / 2),
      ];
      expect(only(await advance(c), own).length).toBe(5);
      expect(only(await claim(c), own).length).toBeGreaterThan(0);
      const after = await rowsOf(c, own);
      for (let i = 0; i < 3; i += 1) {
        expect(only(await advance(c), own)).toEqual([]);
        expect(only(await claim(c), own)).toEqual([]);
      }
      expect(await rowsOf(c, own)).toEqual(after);
    });
  });

  it('the notices for the past, run again: every notice due before is inserted as sent and none is claimed after', async () => {
    expect(PAST).toHaveLength(2);
    expect(PAST[0]).toContain('platform_api.billing_notices_claim(2147483647)');
    expect(PAST[1]).toMatch(/^update platform\.billing_notices n set sent_at = now\(\)/);
    await rolledBack(async (c) => {
      const own = [
        await tenant(c, -DAY - 60),
        await tenant(c, -8 * DAY),
        await tenant(c, -20 * DAY),
        await tenant(c, -400 * DAY),
        await tenant(c, null, -5 * DAY),
        await tenant(c, null, -40 * DAY),
        await tenant(c, null, 3 * DAY),
        await tenant(c, null, DAY / 2),
      ];
      // The stored states as 0641 left them: computed once.
      await advance(c);
      for (const statement of PAST) await c.query(statement);
      const notices = await c.query(
        `select n.tenant_id::text as id, n.key, n.sent_at is not null as sent
           from platform.billing_notices n where n.tenant_id = any($1::uuid[]) order by 1, 2`,
        [own],
      );
      expect(notices.filter((n) => !n.sent)).toEqual([]);
      // Every reminder day that passed has its row, the newest included.
      const keys = (id: string) => notices.filter((n) => n.id === id).map((n) => n.key);
      expect(keys(own[0] as string).map((k) => String(k).slice(-3))).toEqual([':d0']);
      expect(keys(own[1] as string).map((k) => String(k).split(':')[2])).toEqual([
        'd0',
        'd3',
        'd7',
      ]);
      expect(
        keys(own[2] as string).filter((k) => String(k).startsWith('restricted:')),
      ).toHaveLength(1);
      expect(keys(own[3] as string).filter((k) => String(k).startsWith('shut:'))).toHaveLength(1);
      expect(
        keys(own[4] as string).filter((k) => String(k).startsWith('restricted:')),
      ).toHaveLength(1);
      expect(keys(own[5] as string).filter((k) => String(k).startsWith('closed:'))).toHaveLength(1);
      expect(keys(own[6] as string).map((k) => String(k).split(':')[2])).toEqual(['b7']);
      expect(keys(own[7] as string).map((k) => String(k).split(':')[2])).toEqual(['b1', 'b7']);
      // Nothing that was due before is mailed afterwards.
      expect(only(await claim(c), own)).toEqual([]);
    });
  });
});
