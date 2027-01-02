// The owner functions of a tenant restore (docs/design/part-38.md §2.5, §3.2; migration 3810;
// docs/contracts/tenancy.md §1.4, §1.7, §2.5), in every tenant database of the run (`test` and
// `split`): who may run them, every refusal of each (`invalid_table`, `invalid_column`,
// `wrong_tenant`, `stage_missing`, `invalid_argument`) with nothing written, a page put twice,
// clear, the counter merge both ways, that a swap of tenant A leaves every row of tenant B as it
// was (primary key, `xmin`, `md5(row::text)`), and that a row of every column type in use comes
// back from the stage with the same `md5(row::text)`.
//
// erp_migrator may not `set role erp_admin` (it is a member of no role, tenancy.md §1.1), so the
// cases that need a table of their own (made in a transaction that is rolled back, invisible to
// any other session) call the functions as their owner, the migrator: a SECURITY DEFINER function
// runs as its owner whoever calls it, so only the right to call differs, which the cases as
// erp_admin and erp_client prove.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbTarget, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { RESTORE_SWAP_SQL, restoreStageClear, restoreStagePut } from '../../src/restore.ts';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const DBS = tenantDatabases();
const PUT = `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3::text, $4::int4,
  $5::text[], $6::text::jsonb) as n`;
const CLEAR = 'select tenant_fn.restore_stage_clear($1::uuid, $2::uuid) as n';
const SWAP = RESTORE_SWAP_SQL;
/** The tables no function may touch (design 2.5). */
// T11AS01 adds the dated twins of the audit log and the outbox (`audit_*`, `outbox_*`, §2.5).
// The last four are the websites of track TWS1 (migration 3814): refused by name, also in a
// database that has no such table yet.
const NEVER = [
  'audit_log',
  'outbox',
  'audit_log_v2',
  'outbox_v2',
  'jobs_done',
  'staff_access',
  'restore_stage',
  'sites',
  'site_versions',
  'site_approvals',
  'site_flags',
];
/** Names that are no table of schema tenant as the catalog spells it, or one never rewound. */
const BAD_TABLES = [
  '"records"',
  'tenant.records',
  'tenant."records"',
  'Records',
  'RECORDS',
  ' records',
  'records ',
  'records; select 1',
  'records" where true --',
  '',
  'pg_class',
  'schema_migrations',
  'due',
  'tenant_restore_runs',
  'no_such_table',
  ...NEVER,
  'audit_anything',
  'outbox_anything',
];
const TABLES = `
  select c.relname::text as name,
         (select string_agg(a.attname::text, ',' order by k.pos)
            from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
            join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
           where i.indrelid = c.oid and i.indisprimary) as key
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname`;
const COLUMNS = `
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}') as columns
    from pg_attribute a
   where a.attrelid = ('tenant.' || quote_ident($1))::regclass and a.attnum > 0
     and not a.attisdropped`;

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/**
 * What the rule of migrations 3811 to 3818, 4581, 4583 and 4588 says of every table of schema tenant for one tenant,
 * read as its owner (`rule.test.ts` holds it against the manifest and the privileges).
 */
const rulesOf = async (target: DbTarget, tenant: string): Promise<Record<string, string>> => {
  const rows = await inTenant('migrator', target, tenant, (c) =>
    c.query<{ name: string; rule: string }>(
      `select t.name, tenant_fn.rule_of_restore(t.name) as rule from (${TABLES}) t`,
    ),
  );
  return Object.fromEntries(rows.map((r) => [r.name, r.rule]));
};
/** `BAD_TABLES` and every table the rule refuses. */
const refusedNames = async (target: DbTarget, tenant: string): Promise<string[]> => {
  const rules = await rulesOf(target, tenant);
  const refused = Object.keys(rules).filter((t) => rules[t] === 'refuse');
  return [...new Set([...BAD_TABLES, ...refused])];
};

/** The code a statement failed with (the message for P0001, else the SQLSTATE), or 'accepted'. */
const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: string; message?: string }) =>
      e.code === 'P0001' ? String(e.message) : String(e.code),
  );

/** One statement in a savepoint of the open transaction: its code, as `codeOf`. */
async function attempt(c: SqlRunner, text: string, params: readonly unknown[]): Promise<string> {
  await c.query('savepoint attempt');
  const code = await codeOf(c.query(text, params));
  await c.query(
    code === 'accepted' ? 'release savepoint attempt' : 'rollback to savepoint attempt',
  );
  return code;
}

/**
 * The pages staged for one tenant (of one run, when given): `table:seq:rows`, read as the owner
 * with the tenant set.
 */
const pagesOf = (target: DbTarget, tenant: string, run?: string): Promise<string[]> =>
  inTenant('migrator', target, tenant, async (c) =>
    (
      await c.query<{ page: string }>(
        `select s.table_name || ':' || s.seq || ':' || jsonb_array_length(s.rows) as page
           from tenant.restore_stage s
          where $1::uuid is null or s.run_id = $1::uuid
          order by s.table_name, s.seq`,
        [run ?? null],
      )
    ).map((r) => r.page),
  );

/** Every row of one tenant in each table: `key|xmin|md5(row::text)`, sorted. */
async function fingerprint(target: DbTarget, tenant: string): Promise<Record<string, string[]>> {
  return inTenant('migrator', target, tenant, async (c) => {
    const out: Record<string, string[]> = {};
    for (const { name, key } of await c.query<{ name: string; key: string }>(TABLES)) {
      const keyText = key
        .split(',')
        .map((k) => `t.${ident(k)}::text`)
        .join(` || ',' || `);
      const rows = await c.query<{ row: string }>(
        `select ${keyText} || '|' || t.xmin::text || '|' || md5(t::text) as row
           from ${tbl(name)} t order by 1`,
      );
      out[name] = rows.map((r) => r.row);
    }
    return out;
  });
}

/** Drops the `xmin` of a fingerprint: what a row holds, not which version of it. */
// The xmin is the second-to-last part: a key may hold `|` itself (a scope of
// `tenant.record_counter_scopes`, `2026|`), the md5 never does.
const contentOf = (rows: string[]): string[] =>
  rows.map((r) => r.replace(/\|[^|]*(\|[^|]*)$/, '$1')).sort();

/** Seeds one row of every factory of tenant-rows.ts for the tenant, committed. */
async function seed(target: DbTarget, tenant: string): Promise<void> {
  await inTenant(
    'migrator',
    target,
    tenant,
    async (c) => {
      for (const [table, factory] of Object.entries(tenantRows)) {
        const made = factory(tenant);
        for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
          const { text, params } = insertSql(p.table, p.row);
          await c.query(text, params);
        }
      }
    },
    true,
  );
}

/** A page of the tenant's live rows of one table: its columns and its rows as JSON text. */
async function liveRows(c: SqlRunner, table: string): Promise<{ columns: string[]; rows: string }> {
  const [cols] = await c.query<{ columns: string[] }>(COLUMNS, [table]);
  const [rows] = await c.query<{ rows: string }>(
    `select coalesce(jsonb_agg(to_jsonb(t)), '[]')::text as rows from ${tbl(table)} t`,
  );
  return { columns: cols?.columns ?? [], rows: rows?.rows ?? '[]' };
}

const rowOf = (tenant: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  tenant_id: tenant,
  id: newId(),
  type_id: newId(),
  ...extra,
});
const RECORD_COLUMNS = ['tenant_id', 'id', 'type_id'];

describe('who may run the restore functions and reach the stage (tenancy.md §1.4, §1.7, §2.5)', () => {
  const FUNCTIONS = `
    select p.proname::text as name, p.prosecdef as definer,
           pg_get_userbyid(p.proowner)::text as owner,
           coalesce(array_to_string(p.proconfig, ';'), '') as config,
           (select string_agg(r.rolname::text, ',' order by r.rolname) from pg_roles r
             where r.rolname like 'erp\\_%' and has_function_privilege(r.oid, p.oid, 'EXECUTE')
           ) as may_run,
           has_function_privilege('public', p.oid, 'EXECUTE') as public_runs
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'tenant_fn' and p.proname like 'restore\\_%'
     order by p.proname`;
  const STAGE_PRIVILEGES = `
    select r::text || ' ' || v as held
      from unnest(array['erp_client', 'erp_admin', 'erp_ops', 'erp_dispatch', 'public']) r,
           unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE',
                        'TRUNCATE', 'REFERENCES', 'TRIGGER']) v
     where has_table_privilege(r, 'tenant.restore_stage', v)`;
  const STAGE_POLICY = `
    select c.relrowsecurity as enabled, c.relforcerowsecurity as forced,
           (select string_agg(p.polname::text, ',') from pg_policy p where p.polrelid = c.oid)
             as policies
      from pg_class c where c.oid = 'tenant.restore_stage'::regclass`;

  it('are definer functions of erp_migrator with a fixed path, run by erp_admin and erp_ops only', async () => {
    for (const db of DBS) {
      const rows = await withConn('migrator', db.target, (c) => c.query(FUNCTIONS));
      const expected = (name: string) => ({
        name,
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, pg_temp',
        may_run: 'erp_admin,erp_migrator,erp_ops',
        public_runs: false,
      });
      expect(rows, db.id).toEqual([
        expected('restore_stage_clear'),
        expected('restore_stage_put'),
        expected('restore_swap'),
      ]);
    }
  });

  it('refuse erp_client with 42501, each of the three', async () => {
    const tenant = newTenantId();
    const run = newId();
    for (const db of DBS) {
      const codes = await withConn('client', db.target, async (c) => [
        await codeOf(c.query(PUT, [tenant, run, 'records', 0, RECORD_COLUMNS, '[]'])),
        await codeOf(c.query(CLEAR, [tenant, run])),
        await codeOf(c.query(SWAP, [tenant, run, [], '{}'])),
      ]);
      expect(codes, db.id).toEqual([DENIED, DENIED, DENIED]);
    }
  });

  it('leave the stage to the functions: no app role holds a privilege on it, the policy is on', async () => {
    for (const db of DBS) {
      const held = await withConn('migrator', db.target, (c) => c.query(STAGE_PRIVILEGES));
      expect(held, db.id).toEqual([]);
      const policy = await withConn('migrator', db.target, (c) => c.query(STAGE_POLICY));
      expect(policy, db.id).toEqual([
        { enabled: true, forced: true, policies: 'tenant_isolation' },
      ]);
      for (const role of ['client', 'admin', 'ops'] as const) {
        const code = await inTenant(role, db.target, newTenantId(), (c) =>
          codeOf(c.query('select count(*) from tenant.restore_stage')),
        );
        expect(code, `${db.id} ${role}`).toBe(DENIED);
      }
    }
  });
});

describe('tenant_fn.restore_stage_put and restore_stage_clear', () => {
  const a = newTenantId();
  const b = newTenantId();
  afterAll(async () => {
    for (const t of [a, b]) await purgeTenant(t);
  });

  it('refuse every name that is no table of schema tenant, or one never rewound, and stage nothing', async () => {
    for (const db of DBS) {
      const run = newId();
      const rows = JSON.stringify([rowOf(a)]);
      const badTables = await refusedNames(db.target, a);
      const codes = await withConn('admin', db.target, async (c) => {
        const out: Record<string, string> = {};
        for (const name of [...badTables, null]) {
          out[String(name)] = await codeOf(c.query(PUT, [a, run, name, 0, RECORD_COLUMNS, rows]));
        }
        return out;
      });
      for (const [name, code] of Object.entries(codes)) {
        expect(code, `${db.id}: ${JSON.stringify(name)}`).toBe('invalid_table');
      }
      expect(await pagesOf(db.target, a), db.id).toEqual([]);
    }
  });

  it('refuse a row of another tenant, or without its tenant, and stage nothing (wrong_tenant)', async () => {
    const cases: [string, unknown[]][] = [
      ['a row of B', [rowOf(b)]],
      ['a row of A and one of B', [rowOf(a), rowOf(b)]],
      ['a row without tenant_id', [{ id: newId(), type_id: newId() }]],
      ['a row whose tenant_id is null', [rowOf(a, { tenant_id: null })]],
      ["A's id in capitals", [rowOf(a, { tenant_id: a.toUpperCase() })]],
      ["A's id inside an object", [rowOf(a, { tenant_id: { id: a } })]],
      ['a row that is null', [null]],
      ['a row that is a number', [1]],
      ['a row that is a list', [[a]]],
    ];
    for (const db of DBS) {
      const run = newId();
      for (const [label, rows] of cases) {
        const code = await withConn('admin', db.target, (c) =>
          codeOf(c.query(PUT, [a, run, 'records', 0, RECORD_COLUMNS, JSON.stringify(rows)])),
        );
        expect(code, `${db.id}: ${label}`).toBe('wrong_tenant');
      }
      expect(await pagesOf(db.target, a), db.id).toEqual([]);
      expect(await pagesOf(db.target, b), db.id).toEqual([]);
    }
  });

  it('refuse a column the live table lacks, twice named, or no tenant_id (invalid_column)', async () => {
    const cases: [string, string[]][] = [
      ['a column records lacks', ['tenant_id', 'id', 'type_id', 'nope']],
      ['a column in capitals', ['tenant_id', 'id', 'Type_id']],
      ['a quoted column', ['tenant_id', 'id', '"type_id"']],
      ['a column of another table', ['tenant_id', 'id', 'next_value']],
      ['a system column', ['tenant_id', 'id', 'xmin']],
      ['a column named twice', ['tenant_id', 'id', 'id']],
      ['no tenant_id', ['id', 'type_id']],
      ['no column', []],
    ];
    for (const db of DBS) {
      const run = newId();
      const rows = JSON.stringify([rowOf(a)]);
      for (const [label, columns] of cases) {
        const code = await withConn('admin', db.target, (c) =>
          codeOf(c.query(PUT, [a, run, 'records', 0, columns, rows])),
        );
        expect(code, `${db.id}: ${label}`).toBe('invalid_column');
      }
      expect(await pagesOf(db.target, a), db.id).toEqual([]);
    }
  });

  it('refuse missing arguments and rows that are no list (invalid_argument)', async () => {
    const run = newId();
    const rows = JSON.stringify([rowOf(a)]);
    const cases: [string, unknown[]][] = [
      ['no tenant', [null, run, 'records', 0, RECORD_COLUMNS, rows]],
      ['no run', [a, null, 'records', 0, RECORD_COLUMNS, rows]],
      ['no page number', [a, run, 'records', null, RECORD_COLUMNS, rows]],
      ['a negative page number', [a, run, 'records', -1, RECORD_COLUMNS, rows]],
      ['no columns', [a, run, 'records', 0, null, rows]],
      ['no rows', [a, run, 'records', 0, RECORD_COLUMNS, null]],
      ['rows as an object', [a, run, 'records', 0, RECORD_COLUMNS, JSON.stringify(rowOf(a))]],
      ['rows as a string', [a, run, 'records', 0, RECORD_COLUMNS, '"x"']],
    ];
    for (const db of DBS) {
      for (const [label, params] of cases) {
        const code = await withConn('admin', db.target, (c) => codeOf(c.query(PUT, params)));
        expect(code, `${db.id}: ${label}`).toBe('invalid_argument');
      }
      const clear = await withConn('admin', db.target, async (c) => [
        await codeOf(c.query(CLEAR, [null, run])),
        await codeOf(c.query(CLEAR, [a, null])),
      ]);
      expect(clear, db.id).toEqual(['invalid_argument', 'invalid_argument']);
      expect(await pagesOf(db.target, a), db.id).toEqual([]);
    }
  });

  it('stage a page, replace it when put again, and clear only the run of the tenant', async () => {
    for (const db of DBS) {
      const run = newId();
      const other = newId();
      const answers = await withConn('admin', db.target, async (c) => {
        const put = async (tenant: string, r: string, seq: number, n: number) =>
          Number(
            (
              await c.query(PUT, [
                tenant,
                r,
                'records',
                seq,
                RECORD_COLUMNS,
                JSON.stringify(Array.from({ length: n }, () => rowOf(tenant))),
              ])
            )[0]?.n,
          );
        return [
          await put(a, run, 0, 3),
          await put(a, run, 0, 2),
          await put(a, run, 1, 0),
          await put(a, other, 0, 1),
          await put(b, run, 0, 4),
        ];
      });
      expect(answers, db.id).toEqual([3, 2, 0, 1, 4]);
      expect(await pagesOf(db.target, a, run), db.id).toEqual(['records:0:2', 'records:1:0']);
      expect(await pagesOf(db.target, a, other), db.id).toEqual(['records:0:1']);
      expect(await pagesOf(db.target, b), db.id).toEqual(['records:0:4']);
      const cleared = await withConn('admin', db.target, async (c) => [
        Number((await c.query(CLEAR, [a, run]))[0]?.n),
        Number((await c.query(CLEAR, [a, run]))[0]?.n),
      ]);
      expect(cleared, db.id).toEqual([2, 0]);
      expect(await pagesOf(db.target, a), db.id).toEqual(['records:0:1']);
      expect(await pagesOf(db.target, b), db.id).toEqual(['records:0:4']);
      await withConn('admin', db.target, async (c) => {
        await c.query(CLEAR, [a, other]);
        await c.query(CLEAR, [b, run]);
      });
      expect(await pagesOf(db.target, a), db.id).toEqual([]);
      expect(await pagesOf(db.target, b), db.id).toEqual([]);
    }
  });

  it('put back the tenant of the calling transaction, set or not', async () => {
    for (const db of DBS) {
      const run = newId();
      const rows = JSON.stringify([rowOf(a)]);
      const seen = await inTenant('admin', db.target, b, async (c) => {
        await c.query(PUT, [a, run, 'records', 0, RECORD_COLUMNS, rows]);
        await c.query(CLEAR, [a, run]);
        await c.query(SWAP, [a, run, [], '{}']);
        return (await c.query(`select current_setting('app.tenant_id', true) as v`))[0]?.v;
      });
      expect(seen, db.id).toBe(b);
      const unset = await inTenant('admin', db.target, null, async (c) => {
        await c.query(PUT, [a, run, 'records', 0, RECORD_COLUMNS, rows]);
        return (
          await c.query(`select coalesce(current_setting('app.tenant_id', true), '') as v`)
        )[0]?.v;
      });
      expect(unset, db.id).toBe('');
      expect(await pagesOf(db.target, a), db.id).toEqual([]);
    }
  });
});

describe('tenant_fn.restore_swap', () => {
  const a = newTenantId();
  const b = newTenantId();
  afterAll(async () => {
    for (const t of [a, b]) await purgeTenant(t);
  });

  /** Stages a page as the owner, past the checks of restore_stage_put: what a bug might leave. */
  const stageRaw = (
    target: DbTarget,
    tenant: string,
    run: string,
    table: string,
    columns: string[],
    rows: unknown[],
  ): Promise<unknown> =>
    inTenant(
      'migrator',
      target,
      tenant,
      (c) =>
        c.query(
          `insert into tenant.restore_stage (tenant_id, run_id, table_name, seq, columns, rows)
           values ($1::uuid, $2::uuid, $3, 0, $4::text[], $5::text::jsonb)`,
          [tenant, run, table, columns, JSON.stringify(rows)],
        ),
      true,
    );
  const recordsOf = (target: DbTarget, tenant: string): Promise<string[]> =>
    inTenant('migrator', target, tenant, async (c) =>
      (
        await c.query<{ r: string }>(`select md5(t::text) as r from tenant.records t order by 1`)
      ).map((r) => r.r),
    );

  beforeAll(async () => {
    for (const db of DBS) {
      // A is in the old layout, so that its swap takes the old record tables too (migration 3812
      // leaves those of a `split` tenant alone). It has no platform row: its state row is written
      // here and not with `setRecordStorage`.
      const pin = insertSql('storage_state', { tenant_id: a, key: 'records', value: 'legacy' });
      await inTenant('migrator', db.target, a, (c) => c.query(pin.text, pin.params), true);
      for (const t of [a, b]) await seed(db.target, t);
    }
  });

  it('refuses every name that is no table of schema tenant, or one never rewound (invalid_table)', async () => {
    for (const db of DBS) {
      const run = newId();
      const badTables = await refusedNames(db.target, a);
      const codes = await withConn('admin', db.target, async (c) => {
        const out: string[] = [];
        for (const name of badTables) {
          const replace = await codeOf(c.query(SWAP, [a, run, [name], '{}']));
          const merge = await codeOf(
            c.query(SWAP, [a, run, [], JSON.stringify({ [name]: ['next_value'] })]),
          );
          const among = await codeOf(c.query(SWAP, [a, run, ['records', name], '{}']));
          out.push(`${JSON.stringify(name)} ${replace} ${merge} ${among}`);
        }
        out.push(`null ${await codeOf(c.query(SWAP, [a, run, [null], '{}']))}`);
        return out;
      });
      expect(codes, db.id).toEqual([
        ...badTables.map((n) => `${JSON.stringify(n)} invalid_table invalid_table invalid_table`),
        'null invalid_table',
      ]);
    }
  });

  it('refuses a table without a staged page of the run before deleting anything (stage_missing)', async () => {
    for (const db of DBS) {
      const run = newId();
      const before = await fingerprint(db.target, a);
      expect(before.records?.length, db.id).toBeGreaterThan(0);
      const missing = await withConn('admin', db.target, (c) =>
        codeOf(c.query(SWAP, [a, run, ['records'], '{}'])),
      );
      expect(missing, db.id).toBe('stage_missing');
      // One table staged, the next one not: still nothing deleted.
      await withConn('admin', db.target, (c) =>
        c.query(PUT, [a, run, 'records', 0, RECORD_COLUMNS, '[]']),
      );
      const codes = await withConn('admin', db.target, async (c) => [
        await codeOf(c.query(SWAP, [a, run, ['records', 'user_roles'], '{}'])),
        await codeOf(
          c.query(SWAP, [a, run, ['records'], JSON.stringify({ record_counters: ['next_value'] })]),
        ),
        // B's pages are not A's: staged for B, missing for A.
        await codeOf(c.query(SWAP, [b, run, ['records'], '{}'])),
      ]);
      expect(codes, db.id).toEqual(['stage_missing', 'stage_missing', 'stage_missing']);
      await withConn('admin', db.target, (c) => c.query(CLEAR, [a, run]));
      expect(await fingerprint(db.target, a), db.id).toEqual(before);
    }
  });

  it('refuses a staged row of another tenant, or without one, before deleting anything (wrong_tenant)', async () => {
    for (const db of DBS) {
      const before = await recordsOf(db.target, a);
      const theirs = await recordsOf(db.target, b);
      for (const rows of [[rowOf(a), rowOf(b)], [{ id: newId(), type_id: newId() }]]) {
        const run = newId();
        await stageRaw(db.target, a, run, 'records', RECORD_COLUMNS, rows);
        const code = await withConn('admin', db.target, (c) =>
          codeOf(c.query(SWAP, [a, run, ['records'], '{}'])),
        );
        expect(code, db.id).toBe('wrong_tenant');
        await withConn('admin', db.target, (c) => c.query(CLEAR, [a, run]));
      }
      expect(await recordsOf(db.target, a), db.id).toEqual(before);
      expect(await recordsOf(db.target, b), db.id).toEqual(theirs);
    }
  });

  it('refuses a staged column the live table lacks and a merged column that is none (invalid_column)', async () => {
    for (const db of DBS) {
      const before = await recordsOf(db.target, a);
      const run = newId();
      await stageRaw(db.target, a, run, 'records', [...RECORD_COLUMNS, 'nope'], [rowOf(a)]);
      await withConn('admin', db.target, (c) =>
        c.query(PUT, [a, run, 'record_counters', 0, ['tenant_id', 'field_id', 'type_id'], '[]']),
      );
      const codes = await withConn('admin', db.target, async (c) => [
        await codeOf(c.query(SWAP, [a, run, ['records'], '{}'])),
        await codeOf(c.query(SWAP, [a, run, [], JSON.stringify({ record_counters: ['nope'] })])),
        await codeOf(
          c.query(SWAP, [a, run, [], JSON.stringify({ record_counters: ['Next_value'] })]),
        ),
        await codeOf(c.query(SWAP, [a, run, [], JSON.stringify({ record_counters: [1] })])),
      ]);
      expect(codes, db.id).toEqual([
        'invalid_column',
        'invalid_column',
        'invalid_column',
        'invalid_column',
      ]);
      expect(await recordsOf(db.target, a), db.id).toEqual(before);
      await withConn('admin', db.target, (c) => c.query(CLEAR, [a, run]));
    }
  });

  it('refuses missing arguments, a table named twice and a merge that is no map of lists (invalid_argument)', async () => {
    const run = newId();
    const cases: [string, unknown[]][] = [
      ['no tenant', [null, run, [], '{}']],
      ['no run', [a, null, [], '{}']],
      ['no tables', [a, run, null, '{}']],
      ['no merge', [a, run, [], null]],
      ['a merge that is a list', [a, run, [], '[]']],
      ['a merge of a table to a name', [a, run, [], '{"record_counters":"next_value"}']],
      ['a table replaced twice', [a, run, ['records', 'records'], '{}']],
      [
        'a table replaced and merged',
        [a, run, ['record_counters'], '{"record_counters":["next_value"]}'],
      ],
    ];
    for (const db of DBS) {
      for (const [label, params] of cases) {
        const code = await withConn('admin', db.target, (c) => codeOf(c.query(SWAP, params)));
        expect(code, `${db.id}: ${label}`).toBe('invalid_argument');
      }
    }
  });

  it('merges a counter to the greater value in both directions and loads a new one', async () => {
    for (const db of DBS) {
      const type = newId();
      const [up, down, fresh] = [newId(), newId(), newId()];
      const counter = (tenant: string, field: string, n: number) => ({
        tenant_id: tenant,
        field_id: field,
        type_id: type,
        next_value: n,
      });
      await inTenant(
        'migrator',
        db.target,
        a,
        async (c) => {
          for (const row of [counter(a, up, 5), counter(a, down, 50)]) {
            const { text, params } = insertSql('record_counters', row);
            await c.query(text, params);
          }
        },
        true,
      );
      const run = newId();
      const result = await withConn('admin', db.target, async (c) => {
        await c.query(PUT, [
          a,
          run,
          'record_counters',
          0,
          ['tenant_id', 'field_id', 'type_id', 'next_value'],
          JSON.stringify([counter(a, up, 9), counter(a, down, 7), counter(a, fresh, 3)]),
        ]);
        return (await c.query(SWAP, [a, run, [], '{"record_counters":["next_value"]}']))[0]?.result;
      });
      expect(result, db.id).toEqual({ record_counters: { deleted: 0, inserted: 3 } });
      const values = await inTenant('migrator', db.target, a, (c) =>
        c.query<{ field: string; n: string }>(
          `select field_id::text as field, next_value::text as n from tenant.record_counters
            where type_id = $1::uuid order by next_value`,
          [type],
        ),
      );
      expect(values, db.id).toEqual([
        { field: fresh, n: '3' },
        { field: up, n: '9' },
        { field: down, n: '50' },
      ]);
      expect(await pagesOf(db.target, a, run), db.id).toEqual([]);
    }
  });

  it('replaces every table of A from the stage and leaves every row of B unchanged (key, xmin, md5)', async () => {
    for (const db of DBS) {
      const run = newId();
      const mineBefore = await fingerprint(db.target, a);
      const theirsBefore = await fingerprint(db.target, b);
      // T13D's `ai_messages` (1320) and T13B's `ai_proposals` (1330), whose rows their parent
      // `ai_conversations` deletes by `on delete cascade`, are none of them: erp_admin may write none
      // of the three, so the rule refuses them.
      const rules = await rulesOf(db.target, a);
      const restorable = Object.keys(mineBefore).filter(
        (t) => rules[t] === 'replace' && t !== 'record_counters',
      );
      expect(restorable, db.id).toEqual(expect.arrayContaining(['records', 'files', 'user_roles']));
      const pages = await inTenant('migrator', db.target, a, async (c) => {
        const out: Record<string, { columns: string[]; rows: string }> = {};
        for (const t of [...restorable, 'record_counters']) out[t] = await liveRows(c, t);
        return out;
      });
      const result = await withConn('admin', db.target, async (c) => {
        for (const [t, page] of Object.entries(pages)) {
          await c.query(PUT, [a, run, t, 0, page.columns, page.rows]);
        }
        return (
          await c.query(SWAP, [
            a,
            run,
            restorable,
            JSON.stringify({ record_counters: ['next_value'] }),
          ])
        )[0]?.result as Record<string, { deleted: number; inserted: number }>;
      });
      for (const t of restorable) {
        const n = mineBefore[t]?.length ?? -1;
        expect(n, `${db.id}: ${t}`).toBeGreaterThan(0);
        expect(result[t], `${db.id}: ${t}`).toEqual({ deleted: n, inserted: n });
      }
      expect(result.record_counters?.deleted, db.id).toBe(0);
      expect(Object.keys(result).sort(), db.id).toEqual([...restorable, 'record_counters'].sort());

      expect(await fingerprint(db.target, b), `${db.id}: rows of B`).toEqual(theirsBefore);
      const mineAfter = await fingerprint(db.target, a);
      for (const [t, rows] of Object.entries(mineBefore)) {
        if (NEVER.includes(t)) {
          expect(mineAfter[t], `${db.id}: ${t} of A is never rewound`).toEqual(rows);
        } else {
          expect(contentOf(mineAfter[t] ?? []), `${db.id}: ${t} of A`).toEqual(contentOf(rows));
        }
      }
      expect(mineAfter.records, db.id).not.toEqual(mineBefore.records);
      expect(await pagesOf(db.target, a, run), db.id).toEqual([]);
      // Called again after its commit, the pages are gone: refused, nothing emptied.
      const again = await withConn('admin', db.target, (c) =>
        codeOf(c.query(SWAP, [a, run, restorable, '{}'])),
      );
      expect(again, db.id).toBe('stage_missing');
      expect(await fingerprint(db.target, a), db.id).toEqual(mineAfter);
    }
  });
});

describe('the stage round trip and the table check on tables of their own (rolled back)', () => {
  const SCRATCH = `
    create table tenant.k1_restore_types (
      tenant_id uuid not null,
      id uuid not null,
      tx text,
      j jsonb,
      ta text[],
      ua uuid[],
      b bigint,
      n numeric,
      ts timestamptz,
      by bytea,
      ok boolean,
      s smallint,
      d date,
      i integer,
      tv tsvector,
      g bigint generated always as (b + 1) stored,
      seq integer generated always as identity,
      primary key (tenant_id, id)
    )`;
  const INSERT = `
    insert into tenant.k1_restore_types (tenant_id, id, tx, j, ta, ua, b, n, ts, by, ok, s, d, i, tv)
    values
      ($1::uuid, $2::uuid, E'quote '' "double" back\\\\slash \\n new line, ünïcödé 😀',
       '{"big": 12345678901234567890123, "frac": 0.1000000000000000055511151231257827,
         "deep": {"list": [1, "two", null, true]}}',
       array['a', 'b,c', 'd"e', 'f''g', '', null, '{x}'],
       array[$3::uuid, $4::uuid],
       9223372036854775806, 12345678901234567890.123456789012345678,
       '2026-03-04 05:06:07.123456+00', '\\x00ff10ab'::bytea, true, -32768, '2026-02-28',
       -2147483648, to_tsvector('simple', 'the quick brown fox')),
      ($1::uuid, $5::uuid, null, null, null, null, null, null, null, null, null, null, null,
       null, null),
      ($1::uuid, $6::uuid, '', '[]', '{}', '{}', -1, 0.000001, '-infinity', '\\x'::bytea,
       false, 0, '0001-01-01', 0, ''::tsvector)`;
  const MD5 = `select md5(t::text) as m from tenant.k1_restore_types t order by 1`;

  it('a row of every column type in use reads back with the same md5(row::text)', async () => {
    for (const db of DBS) {
      const tenant = newTenantId();
      const run = newId();
      const seen = await inTenant('migrator', db.target, tenant, async (c) => {
        await c.query(SCRATCH);
        await c.query(`select tenant_fn.protect('tenant.k1_restore_types')`);
        await c.query(INSERT, [tenant, newId(), newId(), newId(), newId(), newId()]);
        const before = (await c.query<{ m: string }>(MD5)).map((r) => r.m);
        const { columns, rows } = await liveRows(c, 'k1_restore_types');
        const staged = (await c.query(PUT, [tenant, run, 'k1_restore_types', 0, columns, rows]))[0]
          ?.n;
        const result = (await c.query(SWAP, [tenant, run, ['k1_restore_types'], '{}']))[0]?.result;
        const after = (await c.query<{ m: string }>(MD5)).map((r) => r.m);
        const setting = (await c.query(`select current_setting('app.tenant_id', true) as v`))[0]?.v;
        return { columns, staged, result, before, after, setting };
      });
      expect(seen.columns, db.id).toContain('g');
      expect(seen.staged, db.id).toBe(3);
      expect(seen.result, db.id).toEqual({ k1_restore_types: { deleted: 3, inserted: 3 } });
      expect(seen.before, db.id).toHaveLength(3);
      expect(seen.after, db.id).toEqual(seen.before);
      expect(seen.setting, db.id).toBe(tenant);
    }
  });

  it('refuses a real table whose name starts with audit_ or outbox_, and takes any other', async () => {
    for (const db of DBS) {
      const tenant = newTenantId();
      const run = newId();
      const codes = await inTenant('migrator', db.target, tenant, async (c) => {
        const out: Record<string, string[]> = {};
        for (const name of ['audit_k1probe', 'outbox_k1probe', 'k1probe']) {
          await c.query(
            `create table tenant.${ident(name)} (tenant_id uuid not null, id uuid not null,
               primary key (tenant_id, id))`,
          );
          await c.query(`select tenant_fn.protect($1::regclass)`, [`tenant.${name}`]);
          const rows = JSON.stringify([{ tenant_id: tenant, id: newId() }]);
          out[name] = [
            await attempt(c, PUT, [tenant, run, name, 0, ['tenant_id', 'id'], rows]),
            await attempt(c, SWAP, [tenant, run, [name], '{}']),
            await attempt(c, SWAP, [tenant, run, [], JSON.stringify({ [name]: [] })]),
          ];
        }
        return out;
      });
      expect(codes, db.id).toEqual({
        audit_k1probe: ['invalid_table', 'invalid_table', 'invalid_table'],
        outbox_k1probe: ['invalid_table', 'invalid_table', 'invalid_table'],
        k1probe: ['accepted', 'accepted', 'stage_missing'],
      });
    }
  });

  it('refuses a partition and a view of schema tenant, and takes the partitioned table itself', async () => {
    // Review of TRST1S01: the catalog check's `relkind in ('r','p')` and `not relispartition`
    // (design 2.4, 2.5), which no table of today's databases exercises (records is not split yet).
    for (const db of DBS) {
      const tenant = newTenantId();
      const run = newId();
      const codes = await inTenant('migrator', db.target, tenant, async (c) => {
        await c.query(
          `create table tenant.k1parted (tenant_id uuid not null, id uuid not null,
             primary key (tenant_id, id)) partition by hash (tenant_id)`,
        );
        await c.query(
          `create table tenant.k1parted_p0 partition of tenant.k1parted
             for values with (modulus 1, remainder 0)`,
        );
        await c.query(`select tenant_fn.protect('tenant.k1parted')`);
        await c.query(`create view tenant.k1view as select * from tenant.k1parted`);
        const rows = JSON.stringify([{ tenant_id: tenant, id: newId() }]);
        const out: Record<string, string[]> = {};
        for (const name of ['k1parted_p0', 'k1view', 'k1parted']) {
          out[name] = [
            await attempt(c, PUT, [tenant, run, name, 0, ['tenant_id', 'id'], rows]),
            await attempt(c, SWAP, [tenant, run, [name], '{}']),
          ];
        }
        return out;
      });
      expect(codes, db.id).toEqual({
        k1parted_p0: ['invalid_table', 'invalid_table'],
        k1view: ['invalid_table', 'invalid_table'],
        k1parted: ['accepted', 'accepted'],
      });
    }
  });
});

describe('restoreStagePut, restoreStageClear and RESTORE_SWAP_SQL (@erp/db)', () => {
  const tenants: string[] = [];
  afterAll(async () => {
    for (const t of tenants) await purgeTenant(t);
  });

  it("stage on the tenant's own database, the rows as JSON text never parsed", async () => {
    for (const db of DBS) {
      const t = await createTestTenant({ database: db.id });
      tenants.push(t.tenantId);
      const run = newId();
      const id = newId();
      const rowsJson = `[{"tenant_id": "${t.tenantId}", "id": "${id}", "type_id": "${newId()}",
        "data": {"big": 123456789012345678901234567890, "n": 0.30000000000000000004}}]`;
      const columns = ['tenant_id', 'id', 'type_id', 'data'];
      expect(await restoreStagePut(t.tenantId, run, 'records', 0, columns, rowsJson), db.id).toBe(
        1,
      );
      const staged = await inTenant('migrator', db.target, t.tenantId, async (c) =>
        (
          await c.query<{ rows: string }>(`select rows::text as rows from tenant.restore_stage`)
        ).map((r) => r.rows),
      );
      expect(staged, db.id).toHaveLength(1);
      expect(staged[0], db.id).toContain('123456789012345678901234567890');
      expect(staged[0], db.id).toContain('0.30000000000000000004');
      await expect(
        restoreStagePut(t.tenantId, run, 'audit_log', 1, columns, rowsJson),
      ).rejects.toMatchObject({ code: 'P0001', message: 'invalid_table' });
      expect(await restoreStageClear(t.tenantId, run), db.id).toBe(1);
      expect(await pagesOf(db.target, t.tenantId), db.id).toEqual([]);
    }
  });

  it('refuse ids that are no UUID before any query', async () => {
    const t = newTenantId();
    await expect(restoreStagePut('nope', newId(), 'records', 0, [], '[]')).rejects.toThrow(
      TypeError,
    );
    await expect(restoreStagePut(t, 'nope', 'records', 0, [], '[]')).rejects.toThrow(TypeError);
    await expect(restoreStagePut(t, newId(), 'records', -1, [], '[]')).rejects.toThrow(TypeError);
    await expect(restoreStageClear(t, "' or true --")).rejects.toThrow(TypeError);
    await expect(restoreStageClear('', newId())).rejects.toThrow(TypeError);
  });

  it('RESTORE_SWAP_SQL calls restore_swap with its four parameters', () => {
    expect(RESTORE_SWAP_SQL).toMatch(
      /tenant_fn\.restore_swap\(\$1::uuid, \$2::uuid, \$3::text\[\], \$4/,
    );
  });
});
