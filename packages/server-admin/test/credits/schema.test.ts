// The tables of the service credits (T11CS01, docs/design/part-11.md section 3.3): columns,
// default bands, every check, the keys, no foreign key on `service_credits`, and the grants.
// Every write runs inside `begin` ... `rollback` on one connection, so the shared test database
// keeps its schedule and holds no row of this file afterwards.
import { newTenantId, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

type Conn = Parameters<Parameters<typeof withConn>[2]>[0];

/** Months far in the past, so no other test file computes credits for them. */
const MONTH = '1901-03-01';

async function inRollback(
  role: 'admin' | 'migrator',
  fn: (conn: Conn) => Promise<void>,
): Promise<void> {
  await withConn(role, 'platform', async (conn) => {
    await conn.query('begin');
    try {
      await fn(conn);
    } finally {
      await conn.query('rollback');
    }
  });
}

/** Runs one statement under a savepoint and returns its SQLSTATE (null when it succeeded). */
async function codeOf(conn: Conn, text: string, params: unknown[] = []): Promise<string | null> {
  await conn.query('savepoint probe');
  try {
    await conn.query(text, params);
    await conn.query('release savepoint probe');
    return null;
  } catch (error) {
    await conn.query('rollback to savepoint probe');
    return (error as { code?: string }).code ?? 'unknown';
  }
}

const insertUptime = `insert into platform.uptime_months (month, availability_pct, source)
  values ($1::date, $2::numeric, $3)`;
const insertCredit = `insert into platform.service_credits
  (tenant_id, month, availability_pct, fee_minor, currency, credit_pct, credit_minor, state)
  values ($1::uuid, $2::date, 99.5, $3::bigint, 'EUR', 10, $4::bigint, $5)`;

describe('service credit tables', () => {
  it('has the three tables with the columns of design 3.3', async () => {
    const rows = await withConn('migrator', 'platform', (conn) =>
      conn.query<{
        table_name: string;
        column_name: string;
        data_type: string;
        is_nullable: string;
      }>(
        `select table_name, column_name, data_type, is_nullable from information_schema.columns
          where table_schema = 'platform'
            and table_name in ('uptime_months', 'credit_schedule', 'service_credits')
          order by table_name, ordinal_position`,
      ),
    );
    const cols = (t: string) =>
      rows
        .filter((r) => r.table_name === t)
        .map((r) => `${r.column_name}:${r.data_type}:${r.is_nullable}`);
    expect(cols('uptime_months')).toEqual([
      'month:date:NO',
      'availability_pct:numeric:NO',
      'downtime_seconds:integer:YES',
      'source:text:NO',
      'note:text:YES',
      'held:boolean:NO',
      'fetched_at:timestamp with time zone:NO',
      'computed_at:timestamp with time zone:YES',
      'applied_at:timestamp with time zone:YES',
    ]);
    expect(cols('credit_schedule')).toEqual(['below_pct:numeric:NO', 'credit_pct:integer:NO']);
    expect(cols('service_credits')).toEqual([
      'tenant_id:uuid:NO',
      'month:date:NO',
      'availability_pct:numeric:NO',
      'fee_minor:bigint:NO',
      'currency:text:NO',
      'credit_pct:integer:NO',
      'credit_minor:bigint:NO',
      'state:text:NO',
      'stripe_customer_id:text:YES',
      'stripe_txn_id:text:YES',
      'reason:text:YES',
      'computed_at:timestamp with time zone:NO',
      'applied_at:timestamp with time zone:YES',
      'applied_by:uuid:YES',
    ]);
  });

  it('holds the three default bands', async () => {
    const rows = await withConn('admin', 'platform', (conn) =>
      conn.query<{ below_pct: string; credit_pct: number }>(
        `select below_pct::text, credit_pct from platform.credit_schedule
          where (below_pct, credit_pct) in ((99.9, 10), (99.0, 25), (95.0, 50))
          order by below_pct desc`,
      ),
    );
    expect(rows).toEqual([
      { below_pct: '99.9000', credit_pct: 10 },
      { below_pct: '99.0000', credit_pct: 25 },
      { below_pct: '95.0000', credit_pct: 50 },
    ]);
  });

  it('refuses every row a check forbids, and a second row for one tenant and month', async () => {
    await inRollback('migrator', async (conn) => {
      expect(await codeOf(conn, insertUptime, ['1901-03-02', 99.5, 'file'])).toBe('23514');
      expect(await codeOf(conn, insertUptime, [MONTH, 100.5, 'file'])).toBe('23514');
      expect(await codeOf(conn, insertUptime, [MONTH, -0.5, 'file'])).toBe('23514');
      expect(await codeOf(conn, insertUptime, [MONTH, 99.5, 'x'])).toBe('23514');
      expect(await codeOf(conn, insertUptime, [MONTH, 99.5, 'manual'])).toBeNull();
      expect(await codeOf(conn, insertUptime, [MONTH, 99.5, 'betterstack'])).toBe('23505');

      const band = 'insert into platform.credit_schedule (below_pct, credit_pct) values ($1, $2)';
      expect(await codeOf(conn, band, [0, 10])).toBe('23514');
      expect(await codeOf(conn, band, [100.5, 10])).toBe('23514');
      expect(await codeOf(conn, band, [42.5, 0])).toBe('23514');
      expect(await codeOf(conn, band, [42.5, 101])).toBe('23514');
      expect(await codeOf(conn, band, [42.5, 100])).toBeNull();

      const tenant = newTenantId();
      expect(await codeOf(conn, insertCredit, [tenant, MONTH, 1000, 1001, 'computed'])).toBe(
        '23514',
      );
      expect(await codeOf(conn, insertCredit, [tenant, MONTH, -1, 0, 'computed'])).toBe('23514');
      expect(await codeOf(conn, insertCredit, [tenant, MONTH, 1000, -1, 'computed'])).toBe('23514');
      expect(await codeOf(conn, insertCredit, [tenant, MONTH, 1000, 100, 'x'])).toBe('23514');
      // No tenant row exists for this id: there is no foreign key.
      expect(await codeOf(conn, insertCredit, [tenant, MONTH, 1000, 100, 'computed'])).toBeNull();
      expect(await codeOf(conn, insertCredit, [tenant, MONTH, 1000, 0, 'none'])).toBe('23505');
    });
  });

  it('gives service_credits no foreign key', async () => {
    const rows = await withConn('migrator', 'platform', (conn) =>
      conn.query<{ n: number }>(
        `select count(*)::int as n from pg_constraint
          where conrelid = 'platform.service_credits'::regclass and contype = 'f'`,
      ),
    );
    expect(rows[0]?.n).toBe(0);
  });

  it('lets erp_admin select, insert and update, never delete a credit', async () => {
    await inRollback('admin', async (conn) => {
      const tenant = newTenantId();
      expect(await codeOf(conn, 'select * from platform.uptime_months limit 1')).toBeNull();
      expect(await codeOf(conn, 'select * from platform.credit_schedule limit 1')).toBeNull();
      expect(await codeOf(conn, 'select * from platform.service_credits limit 1')).toBeNull();
      expect(await codeOf(conn, insertUptime, [MONTH, 99.5, 'manual'])).toBeNull();
      expect(
        await codeOf(conn, 'update platform.uptime_months set held = true where month = $1', [
          MONTH,
        ]),
      ).toBeNull();
      expect(
        await codeOf(conn, 'insert into platform.credit_schedule values (42.5, 100)'),
      ).toBeNull();
      expect(
        await codeOf(
          conn,
          'update platform.credit_schedule set credit_pct = 99 where below_pct = 42.5',
        ),
      ).toBeNull();
      expect(await codeOf(conn, insertCredit, [tenant, MONTH, 1000, 100, 'computed'])).toBeNull();
      expect(
        await codeOf(
          conn,
          `update platform.service_credits set state = 'waived' where tenant_id = $1::uuid`,
          [tenant],
        ),
      ).toBeNull();
      expect(
        await codeOf(conn, 'delete from platform.service_credits where tenant_id = $1::uuid', [
          tenant,
        ]),
      ).toBe('42501');
    });
  });

  it('refuses erp_client everything', async () => {
    await withConn('client', 'platform', async (conn) => {
      await conn.query('begin');
      try {
        for (const table of ['uptime_months', 'credit_schedule', 'service_credits']) {
          expect(await codeOf(conn, `select * from platform.${table} limit 1`)).toBe('42501');
          expect(
            await codeOf(
              conn,
              `update platform.${table} set ${table === 'credit_schedule' ? 'credit_pct = 1' : 'applied_at = now()'} where false`,
            ),
          ).toBe('42501');
          expect(await codeOf(conn, `delete from platform.${table} where false`)).toBe('42501');
        }
        expect(await codeOf(conn, insertUptime, [MONTH, 99.5, 'manual'])).toBe('42501');
        expect(await codeOf(conn, 'insert into platform.credit_schedule values (42.5, 100)')).toBe(
          '42501',
        );
        expect(
          await codeOf(conn, insertCredit, [newTenantId(), MONTH, 1000, 100, 'computed']),
        ).toBe('42501');
      } finally {
        await conn.query('rollback');
      }
    });
  });
});
