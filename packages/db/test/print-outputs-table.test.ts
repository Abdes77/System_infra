// The table of print outputs (docs/design/part-10.md section 3, migration 1000) as the client role
// sees it: the factory's row is accepted, each check refuses its bad value, a delete is refused,
// the two indexes exist and a row of another tenant is neither writable nor visible.
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK_VIOLATION = '23514';
const TABLE = 'print_outputs';
const tenant = newTenantId();
const other = newTenantId();
afterAll(async () => {
  await purgeTenant(tenant);
  await purgeTenant(other);
});

const setTenant = (c: SqlRunner, id: string) =>
  c.query(`select set_config('app.tenant_id', $1, true)`, [id]);

/** Runs `fn` as the client role with the tenant set, in a transaction that is rolled back. */
async function asClient<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (const { target } of tenantDatabases()) {
    out.push(
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await setTenant(c, tenant);
        const r = await fn(c);
        await c.query('rollback');
        return r;
      }),
    );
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

describe('tenant.print_outputs', () => {
  it('takes the row of its factory, with the defaults of the design', async () => {
    for (const r of await asClient(async (c) => {
      const row = base();
      const code = await tryInsert(c, row);
      const [got] = await c.query<{
        state: string;
        time_zone: string;
        vars: unknown;
        notices: unknown;
        n: number;
      }>(
        `select state, time_zone, vars, notices, (select count(*)::int from ${tbl(TABLE)}) as n
           from ${tbl(TABLE)} where id = $1`,
        [row.id as string],
      );
      return { code, got };
    })) {
      expect(r.code).toBe('accepted');
      expect(r.got).toEqual({ state: 'queued', time_zone: 'UTC', vars: {}, notices: [], n: 1 });
    }
  });

  it('accepts a full row of a report export at the limits', async () => {
    const row = base({
      source: 'report',
      format: 'xlsx',
      type_id: newId(),
      record_id: newId(),
      lang: 'l'.repeat(35),
      time_zone: 't'.repeat(64),
      vars: { a: 'x'.repeat(1990) },
      state: 'done',
      error: 'e'.repeat(60),
      file_id: newId(),
      size: 12345,
      notices: [{ key: 'print.notice.rows', count: 1000 }],
    });
    expect(JSON.stringify(row.vars).length).toBeLessThanOrEqual(2000);
    const codes = await asClient((c) => tryInsert(c, row));
    expect(codes).toEqual(codes.map(() => 'accepted'));
  });

  const refused: [string, JsonObject][] = [
    ['an unknown source', { source: 'export' }],
    ['an unknown format', { format: 'docx' }],
    ['an unknown state', { state: 'cancelled' }],
    ['a 36-character lang', { lang: 'l'.repeat(36) }],
    ['a 65-character time zone', { time_zone: 't'.repeat(65) }],
    ['a 61-character error', { error: 'e'.repeat(61) }],
    ['vars over 2,000 bytes', { vars: { a: 'x'.repeat(2000) } }],
    // 1,005 characters but 2,001 bytes: the check counts bytes (octet_length), not characters.
    ['vars of 2,001 bytes in fewer characters', { vars: { a: '\u00e9'.repeat(996) } }],
  ];
  it.each(refused)('refuses %s', async (_label, over) => {
    const codes = await asClient((c) => tryInsert(c, base(over)));
    expect(codes).toEqual(codes.map(() => CHECK_VIOLATION));
  });

  it('refuses a delete (permission denied)', async () => {
    const out = await asClient(async (c) => {
      const row = base();
      const inserted = await tryInsert(c, row);
      const deleted = await attempt(c, `delete from ${tbl(TABLE)} where id = $1`, [row.id]);
      return [inserted, deleted];
    });
    for (const codes of out) expect(codes).toEqual(['accepted', DENIED]);
  });

  it('refuses a row of another tenant', async () => {
    const codes = await asClient((c) => tryInsert(c, base({}, other)));
    expect(codes).toEqual(codes.map(() => DENIED));
  });

  it('hides a row of another tenant', async () => {
    const out = await asClient(async (c) => {
      await setTenant(c, other);
      const theirs = base({}, other);
      const inserted = await tryInsert(c, theirs);
      await setTenant(c, tenant);
      const seen = await c.query<{ n: number }>(
        `select count(*)::int as n from ${tbl(TABLE)} where id = $1`,
        [theirs.id as string],
      );
      const updated = await c.query<{ n: number }>(
        `with u as (update ${tbl(TABLE)} set state = 'expired' where id = $1 returning 1)
         select count(*)::int as n from u`,
        [theirs.id as string],
      );
      return { inserted, seen: seen[0]?.n, updated: updated[0]?.n };
    });
    for (const r of out) expect(r).toEqual({ inserted: 'accepted', seen: 0, updated: 0 });
  });

  it('has the two indexes of the design', async () => {
    for (const { target } of tenantDatabases()) {
      const rows = await withConn('client', target, (c) =>
        c.query<{ indexname: string; indexdef: string }>(
          `select indexname::text as indexname, indexdef from pg_indexes
            where schemaname = 'tenant' and tablename = 'print_outputs'`,
        ),
      );
      expect(rows.map((r) => r.indexname)).toEqual(
        expect.arrayContaining(['print_outputs_user_idx', 'print_outputs_expiry_idx']),
      );
      const def = (name: string) => rows.find((r) => r.indexname === name)?.indexdef ?? '';
      expect(def('print_outputs_user_idx')).toContain('(tenant_id, user_id, created_at DESC, id)');
      expect(def('print_outputs_expiry_idx')).toContain('(tenant_id, expires_at)');
      expect(def('print_outputs_expiry_idx')).toMatch(
        /WHERE \(\(state = 'done'::text\) AND \(attached_at IS NULL\)\)/,
      );
    }
  });
});
