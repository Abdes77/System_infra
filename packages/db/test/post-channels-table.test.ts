// The channels a company posts on (TPO1S03, docs/design/part-58.md section 4): `tenant.post_channels`
// of migrations 5802 and 5808, written as erp_client inside a tenant context, and the column
// `refresh_ends_at` that 5803 gives `tenant.integration_oauth`. Each check refuses a bad value and
// accepts the value at its limit; a tenant reaches its own channels only, whatever connection a row
// names; the three files run twice, on an empty database and on one with rows.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { connect, defaultMigrationsDir } from '../src/migrate.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { closeConnections, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import {
  createScratch,
  dropScratch,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './registry/scratch.ts';
import { tenantRows } from './tenant-rows.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const TABLE = 'post_channels';
const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const DENIED = '42501';

/** The factory's valid row for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}, table = TABLE): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: SqlRunner, row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** How many rows a change reaches, or the SQLSTATE it fails with. */
const reached = (c: SqlRunner, change: string, params: unknown[]) =>
  countOrCode(c, `with x as (${change} returning 1) select count(*)::int as n from x`, params);
// As PostgreSQL prints it: `{"k": "xxx"}` is 9 bytes besides the text.
const factsOf = (bytes: number) => ({ k: 'x'.repeat(bytes - 9) });
const units = (count: number) => Array.from({ length: count }, () => newId());
const AT = '2030-01-01T00:00:00Z';

describe('the checks of tenant.post_channels', () => {
  // Each bad value with the one check it breaks.
  const bad: [string, string, JsonObject][] = [
    ['an active channel without a connection', 'connection_check', { connection_id: null }],
    ['an empty network', 'network_check', { network: '' }],
    ['a network with a capital', 'network_check', { network: 'Facebook' }],
    ['a network with a dash', 'network_check', { network: 'google-business' }],
    ['a network that starts with a digit', 'network_check', { network: '1x' }],
    ['a network that ends in a newline', 'network_check', { network: 'x\n' }],
    ['a network of 41 characters', 'network_check', { network: 'n'.repeat(41) }],
    ['an empty external id', 'external_id_len', { external_id: '' }],
    ['an external id of 301 characters', 'external_id_len', { external_id: 'e'.repeat(301) }],
    ['an empty parent id', 'parent_external_id_len', { parent_external_id: '' }],
    ['a parent id of 301', 'parent_external_id_len', { parent_external_id: 'e'.repeat(301) }],
    ['a name of 201 characters', 'name_len', { name: 'n'.repeat(201) }],
    ['an unknown status', 'status_check', { status: 'error' }],
    ['facts that are no object', 'facts_object', { facts: ['paying'] }],
    ['facts of 16,385 bytes', 'facts_size', { facts: factsOf(16_385) }],
    ['an empty code', 'error_code_check', { error_code: '' }],
    ['a code with a capital', 'error_code_check', { error_code: 'Not_found' }],
    ['a code with a space', 'error_code_check', { error_code: 'not found' }],
    ['a code that starts with a digit', 'error_code_check', { error_code: '404' }],
    ['a code of 61 characters', 'error_code_check', { error_code: 'c'.repeat(61) }],
    ['version 0', 'version_min', { version: 0 }],
    ['a list of units that holds only a null', 'org_unit_ids_check', { org_unit_ids: [null] }],
    ['a null beside a unit', 'org_unit_ids_check', { org_unit_ids: [newId(), null] }],
    ['a list of lists of units', 'org_unit_ids_check', { org_unit_ids: [[newId()], [newId()]] }],
    ['201 units', 'org_unit_ids_check', { org_unit_ids: units(201) }],
    ['a consent of nobody', 'consent_whole', { consent_at: AT, consent_text_rev: 1 }],
    ['a consent without a time', 'consent_whole', { consent_by: newId(), consent_text_rev: 1 }],
    ['a consent to no text', 'consent_whole', { consent_by: newId(), consent_at: AT }],
    [
      'a consent to revision 0',
      'consent_text_rev_min',
      { consent_by: newId(), consent_at: AT, consent_text_rev: 0 },
    ],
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
      expect(got, id).toEqual({ code: CHECK, constraint_name: `post_channels_${name}` });
    }
  });

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    const good: JsonObject[] = [
      {},
      ...['active', 'paused', 'sign_in_again', 'removed'].map((status) => ({ status })),
      ...['paused', 'sign_in_again', 'removed'].map((status) => ({ status, connection_id: null })),
      { network: 'n'.repeat(40), external_id: 'e'.repeat(300), name: 'n'.repeat(200) },
      { network: 'x', external_id: 'e', parent_external_id: 'p'.repeat(300) },
      { facts: factsOf(16_384), error_code: 'c'.repeat(60), org_unit_ids: units(200) },
      { automatic: true, consent_by: newId(), consent_at: AT, consent_text_rev: 1 },
      // Allowed by an admin, or at a network that needs no consent; and a consent not in use.
      { automatic: true },
      { consent_by: newId(), consent_at: AT, consent_text_rev: 1 },
      // What the wire of a network that gives no name answers.
      { name: '' },
      { comments: true, comments_wanted: true, inbox_channel_id: newId() },
      { sign_in_ends_at: AT, warned_at: AT, created_by: newId() },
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

  it('refuse to take the connection from an active channel, not from one that waits for a sign-in', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        await code(c, rowOf(tenant));
        return [
          await reached(c, 'update tenant.post_channels set connection_id = null', []),
          await reached(
            c,
            `update tenant.post_channels set connection_id = null, status = 'sign_in_again'`,
            [],
          ),
          await reached(c, `update tenant.post_channels set status = 'active'`, []),
        ];
      });
      expect(got, id).toEqual([CHECK, 1, CHECK]);
    }
  });

  it('refuse a null in every required column', async () => {
    const tenant = newTenantId();
    const columns = [
      ...['id', 'network', 'external_id', 'name', 'status', 'automatic', 'comments'],
      ...['comments_wanted', 'org_unit_ids', 'facts', 'version', 'created_at', 'updated_at'],
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, number | string> = {};
        for (const column of columns)
          out[column] = await code(c, rowOf(tenant, { [column]: null }));
        return out;
      });
      expect(got, id).toEqual(Object.fromEntries(columns.map((column) => [column, NOT_NULL])));
    }
  });
});

describe('a new channel', () => {
  it('has everything off, is open to everybody and is due for its first check', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const row = rowOf(tenant);
      const rows = await inTenant('client', target, tenant, async (c) => {
        await code(c, row);
        return c.query(
          `select to_jsonb(p) - 'created_at' - 'updated_at' as row,
                  created_at = now() and updated_at = now() as stamped
             from tenant.post_channels p`,
        );
      });
      expect(rows, id).toEqual([
        {
          stamped: true,
          row: {
            ...row,
            parent_external_id: null,
            status: 'active',
            sign_in_ends_at: null,
            warned_at: null,
            checked_at: null,
            check_due_at: null,
            automatic: false,
            consent_by: null,
            consent_at: null,
            consent_text_rev: null,
            comments: false,
            comments_wanted: false,
            inbox_channel_id: null,
            org_unit_ids: [],
            facts: {},
            error_code: null,
            version: 1,
            created_by: null,
          },
        },
      ]);
    }
  });

  it('keeps when it was last asked apart from when it is asked next', async () => {
    const tenant = newTenantId();
    const read = `select checked_at::text as asked, check_due_at::text as due from tenant.post_channels`;
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        await c.query(`set local time zone 'UTC'`);
        await code(c, rowOf(tenant));
        await c.query(`update tenant.post_channels set checked_at = '2030-01-01T10:00:00Z'`);
        const [asked] = await c.query(read);
        await c.query(`update tenant.post_channels set check_due_at = '2030-01-01T12:00:00Z'`);
        const [both] = await c.query(read);
        await c.query('update tenant.post_channels set checked_at = null');
        const [due] = await c.query(read);
        return [asked, both, due];
      });
      const [asked, due] = ['2030-01-01 10:00:00+00', '2030-01-01 12:00:00+00'];
      expect(got, id).toEqual([
        { asked, due: null },
        { asked, due },
        { asked: null, due },
      ]);
    }
  });
});

describe('the keys and the isolation of tenant.post_channels', () => {
  it('an account of a network stands once in a tenant, a removed one counts too', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const same = { network: 'facebook', external_id: 'page-1' };
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => [
        await code(c, rowOf(a, { ...same, status: 'removed', connection_id: null })),
        await code(c, rowOf(a, same)),
        await code(c, rowOf(a, { ...same, network: 'instagram' })),
        await code(c, rowOf(a, { ...same, external_id: 'page-2' })),
      ]);
      expect(got, id).toEqual([1, UNIQUE, 1, 1]);
      expect(await inTenant('client', target, b, (c) => code(c, rowOf(b, same))), id).toBe(1);
    }
  });

  it("tenant A neither reads nor writes B's channel, also when its row names B's connection", async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    // One account at one network, one connection id: only the tenant tells the two rows apart.
    const same = { network: 'facebook', external_id: 'page-1', connection_id: newId() };
    const [ofA, ofB] = [rowOf(a, { ...same, name: 'A' }), rowOf(b, { ...same, name: 'B' })];
    const all = 'select tenant_id::text as tenant, name, version from tenant.post_channels';
    for (const { id, target } of tenantDatabases()) {
      try {
        for (const [tenant, row] of [
          [a, ofA],
          [b, ofB],
        ] as const) {
          const put = await inTenant('client', target, tenant, (c) => code(c, row), true);
          expect(put, id).toBe(1);
        }
        const got = await inTenant(
          'client',
          target,
          a,
          async (c) => ({
            seen: await c.query(all),
            byConnection: await c.query(`${all} where connection_id = $1::uuid`, [
              same.connection_id,
            ]),
            byId: await c.query(`${all} where tenant_id = $1::uuid or id = $2::uuid`, [b, ofB.id]),
            // Every row the connection names: A's own alone.
            changed: await reached(
              c,
              'update tenant.post_channels set version = version + 1 where connection_id = $1::uuid',
              [same.connection_id],
            ),
            changedB: await reached(
              c,
              `update tenant.post_channels set name = 'taken' where id = $1::uuid`,
              [ofB.id],
            ),
            deletedB: await reached(c, 'delete from tenant.post_channels where id = $1::uuid', [
              ofB.id,
            ]),
            insertedB: await code(c, rowOf(b, { connection_id: same.connection_id })),
            movedToB: await reached(c, 'update tenant.post_channels set tenant_id = $1::uuid', [b]),
          }),
          true,
        );
        const own = { tenant: a, name: 'A', version: 1 };
        expect(got, id).toEqual({
          seen: [own],
          byConnection: [own],
          byId: [],
          changed: 1,
          changedB: 0,
          deletedB: 0,
          insertedB: DENIED,
          movedToB: DENIED,
        });
        const left = await inTenant('client', target, b, (c) => c.query(all));
        expect(left, id).toEqual([{ tenant: b, name: 'B', version: 1 }]);
        // Without a tenant no row is reached.
        expect(await inTenant('client', target, null, (c) => c.query(all)), id).toEqual([]);
      } finally {
        for (const tenant of [a, b]) {
          await inTenant(
            'migrator',
            target,
            tenant,
            (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]),
            true,
          );
        }
      }
    }
  });

  it('every index starts with tenant_id and there is no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { indexes, fks } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'post_channels'`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.post_channels'::regclass in (conrelid, confrelid)`,
        ),
      }));
      const defs = Object.fromEntries(
        indexes.map((r) => [r.name, r.def.replace(/^CREATE (UNIQUE )?INDEX .* USING /, '$1')]),
      );
      expect(defs, id).toEqual({
        post_channels_pkey: 'UNIQUE btree (tenant_id, id)',
        post_channels_external_idx: 'UNIQUE btree (tenant_id, network, external_id)',
        post_channels_connection_idx: 'btree (tenant_id, connection_id)',
      });
      expect(fks, id).toEqual([]);
    }
  });

  it('a restore never rewinds it', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'keep' });
  });
});

describe('migrations 5802, 5803 and 5808', () => {
  const file = (name: string) => readFileSync(join(defaultMigrationsDir, 'tenant', name), 'utf8');
  let database = '';
  let runner: ReturnType<typeof connect>;

  beforeAll(async () => {
    database = await createScratch('erp_ts6a_posts_');
    runner = connect(platformUrlFor('migrator', database).toString());
  }, SCRATCH_TIMEOUT_MS);
  afterAll(async () => {
    await runner?.end({ timeout: 5 });
    dropScratch(database);
  }, SCRATCH_TIMEOUT_MS);

  /** The files, each in one transaction with a limit for its locks, as the migrator runs them. */
  const run = async () => {
    const names = [
      '5802_post_channels.sql',
      '5803_oauth_refresh_end.sql',
      '5808_post_channels_checks.sql',
    ];
    for (const name of names) {
      await runner.begin(async (tx) => {
        await tx.unsafe('set local lock_timeout = 5000');
        await tx.unsafe(file(name)).simple();
      });
    }
  };
  /** The database as it was before the files. */
  const before = () =>
    runner
      .unsafe(`drop table tenant.post_channels;
               alter table tenant.integration_oauth drop column refresh_ends_at;`)
      .simple();
  const put = (tenant: string, table: string, over: JsonObject = {}) =>
    runner.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenant]);
      const { text, params } = insertSql(table, rowOf(tenant, over, table));
      await tx.unsafe(text, params);
    });
  const rows = (tenant: string, table: string) =>
    runner.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenant]);
      return (await tx.unsafe(`select to_jsonb(t) as row from tenant.${table} t`)).map(
        (r) => r.row,
      );
    });
  /** What the files made: columns, checks, indexes, the policy and the two switches of row security. */
  const shape = async () =>
    (
      await runner.unsafe(`
        select 'column' as what, attname::text as name, format_type(atttypid, atttypmod) as def
          from pg_attribute where attnum > 0 and not attisdropped and (
            attrelid = 'tenant.post_channels'::regclass
            or (attrelid = 'tenant.integration_oauth'::regclass and attname = 'refresh_ends_at'))
        union all select 'constraint', conname::text, pg_get_constraintdef(oid)
          from pg_constraint where conrelid = 'tenant.post_channels'::regclass
        union all select 'index', indexname::text, indexdef
          from pg_indexes where schemaname = 'tenant' and tablename = 'post_channels'
        union all select 'policy', policyname::text,
                         concat_ws(' / ', permissive, roles::text, cmd, qual, with_check)
          from pg_policies where schemaname = 'tenant' and tablename = 'post_channels'
        union all select 'security', relname::text, concat(relrowsecurity, relforcerowsecurity)
          from pg_class where oid = 'tenant.post_channels'::regclass
        order by 1, 2`)
    ).map((r) => ({ ...r }));

  it('run twice on an empty database and make the same each time', async () => {
    const migrated = await shape();
    const policies = migrated.filter((r) => r.what === 'policy');
    expect(policies).toHaveLength(1);
    expect(policies[0]?.def).toMatch(/^PERMISSIVE \/ \{public\} \/ ALL \/ /);
    expect(migrated.filter((r) => r.what === 'security').map((r) => r.def)).toEqual(['tt']);
    await before();
    for (let i = 0; i < 2; i++) {
      await run();
      expect(await shape()).toEqual(migrated);
    }
  });

  it('run twice on a filled database and leave every row as it was', async () => {
    const tenant = newTenantId();
    const migrated = await shape();
    await before();
    await put(tenant, 'integration_oauth', { expires_at: '2030-01-01T00:00:00Z' });
    const [signIn] = await rows(tenant, 'integration_oauth');
    await run();
    // A sign-in from before has no known end.
    expect(await rows(tenant, 'integration_oauth')).toEqual([{ ...signIn, refresh_ends_at: null }]);
    await put(tenant, 'integration_oauth', { refresh_ends_at: '2031-01-01T00:00:00Z' });
    await put(tenant, TABLE, { facts: { paying: true }, org_unit_ids: [newId()] });
    const read = async () => [await rows(tenant, 'integration_oauth'), await rows(tenant, TABLE)];
    const filled = await read();
    expect(filled.map((r) => r.length)).toEqual([2, 1]);
    await run();
    expect(await read()).toEqual(filled);
    // The policy is the same after the second run and still holds: another tenant sees nothing,
    // changes nothing and writes no row of this one, while it may write its own.
    expect(await shape()).toEqual(migrated);
    const other = newTenantId();
    expect(await rows(other, TABLE)).toEqual([]);
    const written = await runner.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [other]);
      const own = insertSql(TABLE, rowOf(other));
      await tx.unsafe(own.text, own.params);
      return (await tx.unsafe(`update tenant.post_channels set name = 'taken' returning tenant_id`))
        .length;
    });
    expect(written).toBe(1);
    const foreign = insertSql(TABLE, rowOf(tenant));
    await expect(
      runner.begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [other]);
        await tx.unsafe(foreign.text, foreign.params);
      }),
    ).rejects.toMatchObject({ code: DENIED });
    expect(await read()).toEqual(filled);
  });
});
