// The two tables of comments and timeline entries (part 7, migrations 0720 and 0721) as the
// client roles see them: a row each accepts, each check refuses, the timeline is append-only,
// another tenant's rows are neither seen nor written, the index names.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK_VIOLATION = '23514';
const NAMES = ['comments', 'activity'];
const tenant = newTenantId();
const other = newTenantId();
afterAll(async () => {
  await purgeTenant(tenant);
  await purgeTenant(other);
});

/** Runs `fn` as `role` with the tenant set, in a transaction that is rolled back. */
async function asRole<T>(
  role: DbRole,
  fn: (c: SqlRunner) => Promise<T>,
  tenantId: string = tenant,
): Promise<T[]> {
  const out: T[] = [];
  for (const { target } of tenantDatabases()) {
    out.push(
      await withConn(role, target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        const r = await fn(c);
        await c.query('rollback');
        return r;
      }),
    );
  }
  return out;
}
const asClient = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T[]> => asRole('client', fn);

/** The SQLSTATE an insert fails with, or 'accepted'; the transaction stays usable. */
async function tryInsert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  await c.query('savepoint attempt');
  try {
    const { text, params } = insertSql(table, row);
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

const base = (table: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows[table]?.(tenant).row ?? {}),
  ...over,
});
const uuids = (n: number): string[] => Array.from({ length: n }, () => newId());

describe('the tables of comments and timeline entries', () => {
  it.each(NAMES)('%s takes the row of its factory', async (name) => {
    for (const n of await asClient(async (c) => {
      expect(await tryInsert(c, name, base(name))).toBe('accepted');
      return (await c.query(`select count(*)::int as n from ${tbl(name)}`))[0]?.n;
    })) {
      expect(n).toBe(1);
    }
  });

  const refused: [string, string, JsonObject][] = [
    ['a body of 10,001 characters', 'comments', { body: 'b'.repeat(10001) }],
    ['21 mentions', 'comments', { mentions: uuids(21) }],
    ['a 61-character kind', 'activity', { kind: 'k'.repeat(61) }],
    ['data over 2,000 bytes', 'activity', { data: { a: 'x'.repeat(2000) } }],
    ['data that is an array', 'activity', { data: [1, 2] }],
  ];
  it.each(refused)('refuses %s', async (_label, table, over) => {
    const codes = await asClient((c) => tryInsert(c, table, base(table, over)));
    expect(codes).toEqual(codes.map(() => CHECK_VIOLATION));
  });

  it('refuses a comment that is its own parent', async () => {
    const id = newId();
    const codes = await asClient((c) =>
      tryInsert(c, 'comments', base('comments', { id, parent_id: id })),
    );
    expect(codes).toEqual(codes.map(() => CHECK_VIOLATION));
  });

  it('accepts the limits themselves', async () => {
    const rows: [string, JsonObject][] = [
      ['comments', { body: 'b'.repeat(10000), mentions: uuids(20) }],
      ['comments', { parent_id: newId() }],
      ['comments', { body: '' }],
      ['activity', { kind: 'k'.repeat(60) }],
      ['activity', { data: { a: 'x'.repeat(1900) } }],
    ];
    for (const [table, over] of rows) {
      const codes = await asClient((c) => tryInsert(c, table, base(table, over)));
      expect(codes).toEqual(codes.map(() => 'accepted'));
    }
  });

  it('lets the client role change and delete a comment', async () => {
    const out = await asClient(async (c) => {
      const row = base('comments');
      await tryInsert(c, 'comments', row);
      const upd = await countOrCode(
        c,
        `with u as (update ${tbl('comments')} set body = '', deleted_at = now()
                     where id = $1 returning 1) select count(*)::int as n from u`,
        [row.id],
      );
      const del = await countOrCode(
        c,
        `with d as (delete from ${tbl('comments')} where id = $1 returning 1)
         select count(*)::int as n from d`,
        [row.id],
      );
      return [upd, del];
    });
    for (const r of out) expect(r).toEqual([1, 1]);
  });

  it.each(['client', 'admin'] as const)(
    'gives %s no update and no delete of the timeline',
    async (role) => {
      const out = await asRole(role, async (c) => {
        const row = base('activity');
        const inserted = await tryInsert(c, 'activity', row);
        const upd = await countOrCode(
          c,
          `update ${tbl('activity')} set kind = 'other' where id = $1`,
          [row.id],
        );
        const del = await countOrCode(c, `delete from ${tbl('activity')} where id = $1`, [row.id]);
        const seen = await countOrCode(
          c,
          `select count(*)::int as n from ${tbl('activity')} where id = $1`,
          [row.id],
        );
        return [inserted, upd, del, seen];
      });
      for (const r of out) expect(r).toEqual(['accepted', DENIED, DENIED, 1]);
    },
  );

  it.each(NAMES)('%s: a row of another tenant is neither seen nor inserted', async (name) => {
    for (const { target } of tenantDatabases()) {
      // Write a committed row of `other` as its own tenant, then read it as `tenant`.
      const row = tenantRows[name]?.(other).row ?? {};
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [other]);
        expect(await tryInsert(c, name, row)).toBe('accepted');
        await c.query('commit');
      });
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const seen = await countOrCode(
          c,
          `select count(*)::int as n from ${tbl(name)} where id = $1`,
          [row.id],
        );
        expect(seen).toBe(0);
        expect(await tryInsert(c, name, { ...base(name), tenant_id: other })).toBe(DENIED);
        await c.query('rollback');
      });
    }
  });

  it('has the three indexes', async () => {
    for (const { target } of tenantDatabases()) {
      const rows = await withConn('client', target, (c) =>
        c.query<{ indexname: string }>(
          `select indexname::text as indexname from pg_indexes
            where schemaname = 'tenant' and tablename in ('comments', 'activity')`,
        ),
      );
      expect(rows.map((r) => r.indexname)).toEqual(
        expect.arrayContaining([
          'comments_record_idx',
          'comments_parent_idx',
          'activity_record_idx',
        ]),
      );
    }
  });
});
