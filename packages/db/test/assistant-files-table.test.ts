// The table of the files given to the assistant (TAS9S01, migration 4630): `tenant.assistant_files`,
// written as erp_client inside a tenant context. Each check refuses a bad value and accepts the
// value at its limit; one file id in two tenants is two rows; no foreign key.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'assistant_files';
const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const DENIED = '42501';

/** The factory's valid row for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Parameters<typeof countOrCode>[0], row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
// As PostgreSQL prints them: `[[1, "xxx"]]` is 9 bytes besides the text, `["xxx"]` is 4.
const linesOf = (bytes: number) => [[1, 'x'.repeat(bytes - 9)]];
const noticesOf = (bytes: number) => ['x'.repeat(bytes - 4)];

describe('the checks of tenant.assistant_files', () => {
  // Each bad value with the one check it breaks.
  const bad: [string, string, JsonObject][] = [
    ['an unknown kind', 'kind_check', { kind: 'video' }],
    ['an unknown state', 'state_check', { state: 'done' }],
    ['a code of 65 characters', 'code_len', { state: 'unreadable', code: 'c'.repeat(65) }],
    ['a code while waiting', 'code_check', { state: 'waiting', code: 'too_big' }],
    ['a code when ready', 'code_check', { state: 'ready', code: 'too_big' }],
    ['unreadable without a code', 'code_check', { state: 'unreadable', code: null }],
    ['a sha256 of 63 characters', 'sha256_check', { sha256: 'a'.repeat(63) }],
    ['a sha256 of 65 characters', 'sha256_check', { sha256: 'a'.repeat(65) }],
    ['a sha256 in upper case', 'sha256_check', { sha256: 'A'.repeat(64) }],
    ['a sha256 that is not hex', 'sha256_check', { sha256: 'g'.repeat(64) }],
    ['a sha256 ending in a newline', 'sha256_check', { sha256: `${'a'.repeat(64)}\n` }],
    ['a negative number of pages', 'pages_check', { pages: -1 }],
    ['lines that are no array', 'lines_check', { lines: { '1': 'text' } }],
    ['lines of 2,000,001 bytes', 'lines_size', { lines: linesOf(2_000_001) }],
    ['notices that are no array', 'notices_check', { notices: { code: 'cut' } }],
    ['notices of 2,001 bytes', 'notices_size', { notices: noticesOf(2001) }],
  ];
  it.each(bad)('refuse %s (%s)', async (_what, name, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql(TABLE, rowOf(tenant, over));
        return c.query(text, params).then(
          () => 'stored',
          (e: unknown) => {
            const { code, constraint_name } = e as { code?: string; constraint_name?: string };
            return { code, constraint_name };
          },
        );
      });
      expect(got, id).toEqual({ code: CHECK, constraint_name: `assistant_files_${name}` });
    }
  });

  it('accept the factory row and every valid value at its limit', async () => {
    const tenant = newTenantId();
    const good: JsonObject[] = [
      {},
      ...['picture', 'text', 'table', 'document', 'other'].map((kind) => ({ kind })),
      { state: 'waiting' },
      { state: 'ready', sha256: '0123456789abcdef'.repeat(4), pages: 0, lines: [] },
      { state: 'ready', pages: 1, lines: linesOf(2_000_000), notices: noticesOf(2000) },
      { state: 'unreadable', code: 'c'.repeat(64) },
      { code: null, sha256: null, pages: null, lines: null },
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const over of good) out.push(await code(c, rowOf(tenant, over)));
        return out;
      });
      expect(got, id).toEqual(good.map(() => 1));
    }
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql(TABLE, rowOf(tenant));
        await c.query(text, params);
        return c.query(
          `select state, code, sha256, pages, lines, notices, created_at = now() as at
             from tenant.assistant_files`,
        );
      });
      expect(rows, id).toEqual([
        {
          state: 'waiting',
          code: null,
          sha256: null,
          pages: null,
          lines: null,
          notices: [],
          at: true,
        },
      ]);
    }
  });

  it('refuse a null in every required column', async () => {
    const tenant = newTenantId();
    const columns = ['file_id', 'user_id', 'kind', 'state', 'notices', 'created_at', 'expires_at'];
    for (const { id, target } of tenantDatabases()) {
      for (const column of columns) {
        const got = await inTenant('client', target, tenant, (c) =>
          code(c, rowOf(tenant, { [column]: null })),
        );
        expect(got, `${id}: ${column}`).toBe(NOT_NULL);
      }
    }
  });
});

describe('the keys and the isolation of tenant.assistant_files', () => {
  it('one file id is one row per tenant, seen and written only in its own context', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const same = { file_id: newId() };
    for (const { id, target } of tenantDatabases()) {
      const purge = (tenant: string) =>
        inTenant(
          'migrator',
          target,
          tenant,
          (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]),
          true,
        );
      try {
        for (const tenant of [a, b]) {
          const put = await inTenant(
            'client',
            target,
            tenant,
            (c) => code(c, rowOf(tenant, same)),
            true,
          );
          expect(put, id).toBe(1);
        }
        for (const tenant of [a, b]) {
          const seen = await inTenant('client', target, tenant, (c) =>
            c.query(
              'select tenant_id::text as tenant, file_id::text as file from tenant.assistant_files',
            ),
          );
          expect(seen, id).toEqual([{ tenant, file: same.file_id }]);
          const again = await inTenant('client', target, tenant, (c) =>
            code(c, rowOf(tenant, same)),
          );
          expect(again, id).toBe(UNIQUE);
        }
        // Another tenant's id in the row is refused outright, not stored.
        expect(await inTenant('client', target, b, (c) => code(c, rowOf(a))), id).toBe(DENIED);
      } finally {
        await purge(a);
        await purge(b);
      }
    }
  });

  it('every index starts with tenant_id and there is no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { indexes, fks } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'assistant_files'`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.assistant_files'::regclass in (conrelid, confrelid)`,
        ),
      }));
      const defs = Object.fromEntries(
        indexes.map((r) => [r.name, r.def.replace(/^.* USING /, '')]),
      );
      expect(defs, id).toEqual({
        assistant_files_pkey: 'btree (tenant_id, file_id)',
        assistant_files_expires_idx: 'btree (tenant_id, expires_at)',
        assistant_files_user_idx: 'btree (tenant_id, user_id, expires_at)',
      });
      expect(fks, id).toEqual([]);
    }
  });

  it('a restore never rewinds it', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'keep' });
  });
});
