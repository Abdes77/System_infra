// The table of kept voice recordings (track TAS3, autobuild/SPEC.md Q46.77, migration 4620) as the
// client role sees it: the factory's row is accepted with its defaults (it ends 30 days after it
// was made), each check refuses its bad value, a removed recording's row can be deleted, the two
// reads (the speaker's list, the sweep) use the two indexes, a row of another tenant is neither
// writable nor visible, and a tenant restore keeps the live rows.
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';
const TABLE = 'voice_recordings';
const tenant = newTenantId();
const other = newTenantId();
afterAll(async () => {
  await purgeTenant(tenant);
  await purgeTenant(other);
});

const setTenant = (c: SqlRunner, id: string) =>
  c.query(`select set_config('app.tenant_id', $1, true)`, [id]);

/** Runs `fn` as the client role on every tenant database, the tenant set; rolled back. */
async function asClient<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (const { target } of tenantDatabases()) {
    out.push(await inTenant('client', target, tenant, fn));
  }
  return out;
}

/** The SQLSTATE a statement fails with, or 'accepted'; the transaction stays usable. */
async function attempt(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

function tryInsert(c: SqlRunner, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(TABLE, row);
  return attempt(c, text, params);
}

const base = (over: JsonObject = {}, tenantId = tenant): JsonObject => ({
  ...(tenantRows[TABLE]?.(tenantId).row ?? {}),
  ...over,
});

describe('tenant.voice_recordings', () => {
  it('has the columns of the design, every one required', async () => {
    for (const { target } of tenantDatabases()) {
      const columns = await withConn('client', target, (c) =>
        c.query<{ name: string; type: string; required: boolean }>(
          `select attname::text as name, format_type(atttypid, atttypmod) as type,
                  attnotnull as required
             from pg_attribute
            where attrelid = 'tenant.voice_recordings'::regclass and attnum > 0
              and not attisdropped
            order by attnum`,
        ),
      );
      expect(columns).toEqual(
        [
          ['tenant_id', 'uuid'],
          ['id', 'uuid'],
          ['user_id', 'uuid'],
          ['file_id', 'uuid'],
          ['seconds', 'integer'],
          ['language', 'text'],
          ['created_at', 'timestamp with time zone'],
          ['expires_at', 'timestamp with time zone'],
        ].map(([name, type]) => ({ name, type, required: true })),
      );
    }
  });

  it('takes the row of its factory; it was made now and ends in 30 days', async () => {
    for (const r of await asClient(async (c) => {
      const row = base();
      const code = await tryInsert(c, row);
      const [got] = await c.query<{ now: boolean; days: boolean; n: number }>(
        `select created_at = now() as now, expires_at = now() + interval '30 days' as days,
                (select count(*)::int from ${tbl(TABLE)}) as n
           from ${tbl(TABLE)} where id = $1`,
        [row.id as string],
      );
      return { code, got };
    })) {
      expect(r).toEqual({ code: 'accepted', got: { now: true, days: true, n: 1 } });
    }
  });

  it.each([
    ['0 seconds', { seconds: 0 }],
    ['600 seconds', { seconds: 600 }],
    ['a language of 35 characters', { language: 'l'.repeat(35) }],
  ] as [string, JsonObject][])('accepts %s', async (_label, over) => {
    const codes = await asClient((c) => tryInsert(c, base(over)));
    expect(codes).toEqual(codes.map(() => 'accepted'));
  });

  it.each([
    ['seconds below 0', { seconds: -1 }, CHECK_VIOLATION],
    ['more than 600 seconds', { seconds: 601 }, CHECK_VIOLATION],
    ['a language of 36 characters', { language: 'l'.repeat(36) }, CHECK_VIOLATION],
    ['a row without its speaker', { user_id: null }, NOT_NULL_VIOLATION],
    ['a row without its file', { file_id: null }, NOT_NULL_VIOLATION],
  ] as [string, JsonObject, string][])('refuses %s', async (_label, over, code) => {
    const codes = await asClient((c) => tryInsert(c, base(over)));
    expect(codes).toEqual(codes.map(() => code));
  });

  it('lets both app roles delete the row of a removed recording', async () => {
    for (const role of ['client', 'admin'] as const) {
      for (const { target } of tenantDatabases()) {
        const left = await inTenant(role, target, tenant, async (c) => {
          const row = base();
          expect(await tryInsert(c, row)).toBe('accepted');
          return c.query(`delete from ${tbl(TABLE)} where id = $1 returning id::text as id`, [
            row.id,
          ]);
        });
        expect(left, role).toHaveLength(1);
      }
    }
  });

  it('refuses a row of another tenant', async () => {
    const codes = await asClient((c) => tryInsert(c, base({}, other)));
    expect(codes).toEqual(codes.map(() => DENIED));
  });

  it('hides a row of another tenant and leaves it alone', async () => {
    const out = await asClient(async (c) => {
      await setTenant(c, other);
      const theirs = base({}, other);
      const inserted = await tryInsert(c, theirs);
      await setTenant(c, tenant);
      const id = [theirs.id];
      const seen = await c.query(`select 1 from ${tbl(TABLE)} where id = $1`, id);
      const updated = await c.query(
        `update ${tbl(TABLE)} set seconds = 1 where id = $1 returning 1`,
        id,
      );
      const deleted = await c.query(`delete from ${tbl(TABLE)} where id = $1 returning 1`, id);
      // Nor can a row of this tenant be handed to the other one.
      const mine = base();
      const own = await tryInsert(c, mine);
      const moved = await attempt(c, `update ${tbl(TABLE)} set tenant_id = $2 where id = $1`, [
        mine.id,
        other,
      ]);
      await setTenant(c, other);
      const [still] = await c.query<{ seconds: number }>(
        `select seconds from ${tbl(TABLE)} where id = $1`,
        id,
      );
      return [inserted, seen.length, updated.length, deleted.length, own, moved, still?.seconds];
    });
    for (const r of out) expect(r).toEqual(['accepted', 0, 0, 0, 'accepted', DENIED, 12]);
  });

  it('has its two indexes, and the two reads use them', async () => {
    // As the migrator, the table's owner: only the owner may `analyze`. The row policy is forced,
    // so its plan is the one the app's roles get.
    const plansOn = async (c: SqlRunner) => {
      const indexes = await c.query<{ name: string; def: string }>(
        `select indexname::text as name, indexdef as def from pg_indexes
          where schemaname = 'tenant' and tablename = $1 order by 1`,
        [TABLE],
      );
      // 2,000 recordings of 40 speakers, one an hour.
      await c.query(
        `insert into ${tbl(TABLE)} (tenant_id, id, user_id, file_id, seconds, language,
                                    created_at, expires_at)
         select $1::uuid, gen_random_uuid(),
                ('00000000-0000-7000-8000-' || lpad((n % 40)::text, 12, '0'))::uuid,
                gen_random_uuid(), 5, 'en', t.at, t.at + interval '30 days'
           from generate_series(1, 2000) n
           cross join lateral (select now() - n * interval '1 hour' as at) t`,
        [tenant],
      );
      // The planner's numbers are these rows' (rolled back with them), whatever autovacuum saw
      // last; on so small a table only the choice of index is looked at.
      await c.query(`analyze ${tbl(TABLE)}`);
      await c.query('set local enable_seqscan = off');
      await c.query('set local enable_bitmapscan = off');
      const explain = async (text: string) =>
        (await c.query<Record<string, string>>(`explain (costs off) ${text}`))
          .map((r) => r['QUERY PLAN'])
          .join('\n');
      return {
        indexes,
        list: await explain(
          `select id, seconds, language, created_at, expires_at from ${tbl(TABLE)}
            where tenant_id = '${tenant}' and user_id = '00000000-0000-7000-8000-000000000007'
            order by created_at desc, id limit 50`,
        ),
        sweep: await explain(
          `select id, file_id from ${tbl(TABLE)}
            where tenant_id = '${tenant}' and expires_at <= now()
            order by expires_at limit 200`,
        ),
      };
    };
    for (const { target } of tenantDatabases()) {
      const { indexes, list, sweep } = await inTenant('migrator', target, tenant, plansOn);
      const def = (name: string) => indexes.find((i) => i.name === name)?.def ?? '';
      expect(indexes).toHaveLength(3);
      expect(def('voice_recordings_pkey')).toMatch(/\(tenant_id, id\)$/);
      expect(def('voice_recordings_user_idx')).toMatch(
        /\(tenant_id, user_id, created_at DESC, id\)$/,
      );
      expect(def('voice_recordings_expiry_idx')).toMatch(/\(tenant_id, expires_at\)$/);
      expect(list).toContain('voice_recordings_user_idx');
      expect(list).not.toContain('Sort');
      expect(sweep).toContain('voice_recordings_expiry_idx');
      expect(sweep).not.toContain('Sort');
    }
  });

  it('is kept by a tenant restore: a removed recording stays removed, a later one stays listed', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'keep' });
  });
});
