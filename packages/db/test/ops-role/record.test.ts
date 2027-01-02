// The tables and functions of T12HS01b, which the later steps of track T12H fill:
// - the record of a tenant database's state (tenant migration 0000): who may read it, what `state()`
//   tells, and that a tenant file of any number can ask `staff_role()`, on a database built from
//   nothing and on one that was migrated before this step;
// - `platform.tenant_config_state` and `platform.staff_reach_use` (platform migration 1202): whose
//   report replaces whose, and that a role leaves its own trace only.
//
// Rows of the shared test database belong to tenants and database ids of this file, and go in
// `afterAll`. What changes the record itself or adds a migration runs on scratch databases.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { defaultMigrationsDir, migrate } from '../../src/migrate.ts';
import { createTestTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../dated/scratch.ts';
import { rightsOf } from '../finder-import.ts';

type Row = Record<string, unknown>;

const databases = tenantDatabases().map((d) => ({ label: `${d.id} (${d.name})`, ...d }));
const platform = <T extends Row = Row>(role: DbRole, text: string, params: unknown[] = []) =>
  withConn(role, 'platform', (c) => c.query<T>(text, params));

/** `ok`, or the SQLSTATE and message a call was refused with. */
const outcome = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: unknown; message?: unknown }) => `${String(e.code)} ${String(e.message)}`,
  );

/** What a role holds on the objects whose name `of` matches, from any source (a grant, PUBLIC). */
const held = async (target: Parameters<typeof withConn>[1], role: string, of: RegExp) =>
  (await withConn('migrator', target, (c) => rightsOf(c, role))).filter((r) => of.test(r));

/** Runs `fn` in a transaction of `c` that is rolled back. */
async function undone<T>(c: SqlRunner, fn: () => Promise<T>): Promise<T> {
  await c.query('begin');
  try {
    return await fn();
  } finally {
    await c.query('rollback');
  }
}

describe.each(databases)('the record of a state in tenant database $label', ({ id, target }) => {
  it('is one row in state A, with no list, no oid and no second row', async () => {
    await withConn('migrator', target, async (c) => {
      expect(
        await c.query(
          `select id, state, since <= now() as since, rights, ops_oid from staff_reach.record`,
        ),
      ).toEqual([{ id: 1, state: 'A', since: true, rights: null, ops_oid: null }]);
      for (const id of [1, 2]) {
        const second = undone(c, () =>
          c.query(`insert into staff_reach.record (id) values (${id})`),
        );
        expect(await outcome(second)).toMatch(id === 1 ? /^23505 / : /^23514 /);
      }
    });
  });

  it('is neither read nor written by erp_admin, erp_client or erp_ops', async () => {
    for (const role of ['admin', 'client', 'ops'] as const) {
      for (const statement of [
        'select state from staff_reach.record',
        'select * from staff_reach.record for update',
        'insert into staff_reach.record (id) values (1) on conflict do nothing',
        `update staff_reach.record set state = 'A'`,
        'delete from staff_reach.record',
        'truncate staff_reach.record',
      ]) {
        const refused = withConn(role, target, (c) => undone(c, () => c.query(statement)));
        expect(await outcome(refused), `${role}: ${statement}`).toMatch(/^42501 /);
      }
    }
  });

  it('of the whole schema erp_admin and erp_ops hold state() alone, and no other role anything', async () => {
    const rights: Record<string, string[]> = {};
    for (const role of ['erp_admin', 'erp_client', 'erp_ops', 'erp_dispatch', 'erp_finder_import'])
      rights[role] = await held(target, role, / staff_reach([.]|$)/);
    const state = ['EXECUTE on staff_reach.state', 'USAGE on schema staff_reach'];
    expect(rights).toEqual({
      erp_admin: state,
      erp_client: [],
      erp_ops: state,
      erp_dispatch: [],
      erp_finder_import: [],
    });
  });

  it('state() answers erp_admin and erp_ops with the state, since when and the database id, and not erp_client', async () => {
    const ask = 'select * from staff_reach.state()';
    for (const role of ['admin', 'ops'] as const) {
      const [row] = await withConn(role, target, (c) => c.query(ask));
      expect(Object.keys(row ?? {})).toEqual(['state', 'since', 'database_id']);
      // The id is the one of the run, noted by the pass at the end of every migrate.
      expect(row, role).toMatchObject({ state: 'A', database_id: id });
    }
    expect(await outcome(withConn('client', target, (c) => c.query(ask)))).toMatch(/^42501 /);
  });
});

describe('staff_role() in the migrations', () => {
  const scratch = scratchDatabases('erp_t12h_record_');
  let folder = '';

  /** The migrations of the checkout and two new tenant files, one just after 0001, one before 1230. */
  const PROBES = ['0001_z_staff_role_probe.sql', '1229_staff_role_probe.sql'];
  const probe = (table: string) => `
    create table tenant.${table} (tenant_id uuid primary key);
    select tenant_fn.protect('tenant.${table}');
    revoke select on tenant.${table} from erp_admin, erp_client, erp_ops;
    do $do$
    begin
      execute format('grant select on tenant.${table} to %I', staff_reach.staff_role());
    end
    $do$;`;

  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'erp-t12h-record-'));
    cpSync(defaultMigrationsDir, folder, { recursive: true });
    PROBES.forEach((file, i) => {
      writeFileSync(join(folder, 'tenant', file), probe(`staff_role_probe_${i}`));
    });
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  const run = async (env: Record<string, string>): Promise<string[]> =>
    (
      await migrate({
        env,
        migrationsDir: folder,
        generated: 'skip',
        log: () => {},
        retryPauseMs: 50,
      })
    ).applied.map((f) => `${f.kind}/${f.name}`);

  /** Who may read the tables of the two files, which take what the default privileges gave first. */
  const GRANTED = `
    select c.relname::text as name, r.rolname::text as role
      from pg_class c, pg_roles r
     where c.relname like 'staff\\_role\\_probe\\__' and c.relkind = 'r'
       and r.rolname in ('erp_admin', 'erp_client', 'erp_ops')
       and has_table_privilege(r.oid, c.oid, 'select')
     order by 1, 2`;
  /** The files grant to erp_admin, the role of state A, and the run gives erp_ops the same. */
  const TO_BOTH = [
    { name: 'staff_role_probe_0', role: 'erp_admin' },
    { name: 'staff_role_probe_0', role: 'erp_ops' },
    { name: 'staff_role_probe_1', role: 'erp_admin' },
    { name: 'staff_role_probe_1', role: 'erp_ops' },
  ];

  it(
    'a file numbered between 0001 and 1230 uses it on a database built from nothing',
    async () => {
      const db = scratch.create();
      const applied = await run(db.env);
      const tenant = applied.filter((f) => f.startsWith('tenant/'));
      expect(tenant.slice(0, 3)).toEqual([
        'tenant/0000_staff_reach.sql',
        'tenant/0001_schemas_and_protect.sql',
        `tenant/${PROBES[0]}`,
      ]);
      expect(tenant).toContain(`tenant/${PROBES[1]}`);
      expect([...(await db.connect().unsafe(GRANTED))]).toEqual(TO_BOTH);
      expect(await run(db.env)).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'and on a database that was migrated before this step, which gets the record first',
    async () => {
      const db = await scratch.createMigrated();
      const sql = db.connect();
      // As every database was before: without the two files of this step.
      await sql.unsafe(`
        drop schema staff_reach cascade;
        drop function platform_api.tenant_config_report(uuid, int, jsonb, timestamptz);
        drop function platform_api.staff_reach_seen(text);
        drop table platform.tenant_config_state, platform.staff_reach_use;
        delete from meta.schema_migrations
         where name in ('0000_staff_reach.sql', '1202_staff_reach_and_config_state.sql');`);
      expect(await run(db.env)).toEqual([
        'platform/1202_staff_reach_and_config_state.sql',
        'tenant/0000_staff_reach.sql',
        `tenant/${PROBES[0]}`,
        `tenant/${PROBES[1]}`,
      ]);
      expect([...(await sql.unsafe(GRANTED))]).toEqual(TO_BOTH);
      // The default privileges of 0001 were there already, and gave nothing away.
      expect([
        ...(await sql.unsafe(
          `select a.grantee::regrole::text as role, a.privilege_type as verb
             from pg_class c, aclexplode(c.relacl) a
            where c.oid = 'staff_reach.record'::regclass and a.grantee <> c.relowner`,
        )),
      ]).toEqual([]);
      expect(await run(db.env)).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'names the role of the state, and fails without a record',
    async () => {
      const db = await scratch.createMigrated();
      const sql = db.connect();
      const inTurn = (...statements: string[]) =>
        outcome(
          sql.begin(async (tx) => {
            for (const s of statements) await tx.unsafe(s);
            const [row] = await tx.unsafe('select staff_reach.staff_role()::text as role');
            throw new Error(String(row?.role));
          }),
        );
      expect(await inTurn()).toBe('undefined erp_admin');
      expect(
        await inTurn(`update staff_reach.record set state = 'B', rights = '[]', ops_oid = 1`),
      ).toBe('undefined erp_ops');
      // B without its list or its oid is no state.
      expect(await inTurn(`update staff_reach.record set state = 'B'`)).toMatch(/^23514 /);
      expect(await inTurn('delete from staff_reach.record')).toBe('P0001 STAFF_REACH_NO_RECORD');
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('platform.tenant_config_state', () => {
  type Reporter = 'client' | 'admin' | 'migrator';
  const pins = (note: string) => [{ templateId: note, version: 1 }];
  const REPORT = 'select platform_api.tenant_config_report($1::uuid, $2::int, $3::jsonb, $4)';
  const AT = '2026-12-01T10:00:00.000Z';
  const report = (role: Reporter, tenant: string, version: number, note: string) =>
    platform(role, REPORT, [tenant, version, JSON.stringify(pins(note)), AT]);
  const stored = (tenant: string) =>
    platform(
      'admin',
      `select published_version as version, pins, published_at = $2::timestamptz as "at",
              reported_by as "by" from platform.tenant_config_state where tenant_id = $1::uuid`,
      [tenant, AT],
    );
  const row = (version: number, note: string, by: Reporter) => ({
    version,
    pins: pins(note),
    at: true,
    by: `erp_${by}`,
  });

  let a = '';
  let b = '';
  const clear = () =>
    platform(
      'migrator',
      'delete from platform.tenant_config_state where tenant_id in ($1::uuid, $2::uuid)',
      [a, b],
    );
  beforeAll(async () => {
    a = (await createTestTenant()).tenantId;
    b = (await createTestTenant()).tenantId;
  });
  beforeEach(clear);
  afterAll(clear);

  // Every order: who reported version 5 first, who reports then, and a lower, equal or higher one.
  const reporters: Reporter[] = ['client', 'admin', 'migrator'];
  const orders = reporters.flatMap((first) =>
    reporters.flatMap((then) =>
      [4, 5, 6].map((version) => ({
        first,
        then,
        version,
        replaces: then !== 'client' || version > 5,
      })),
    ),
  );
  it.each(orders)(
    'version 5 by $first, then version $version by $then: replaced $replaces',
    async ({ first, then, version, replaces }) => {
      await report(first, a, 5, 'first');
      expect(await stored(a)).toEqual([row(5, 'first', first)]);
      await report(then, a, version, 'then');
      expect(await stored(a)).toEqual([
        replaces ? row(version, 'then', then) : row(5, 'first', first),
      ]);
    },
  );

  it('a client may report for another tenant, and that lives until the next staff report only', async () => {
    await report('admin', a, 3, 'a');
    await report('admin', b, 3, 'b');
    // As the client app works for A: the function knows no tenant setting and trusts the argument.
    await withConn('client', 'platform', async (c) => {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [a]);
      await c.query(REPORT, [b, 2_147_483_647, JSON.stringify(pins('forged')), AT]);
    });
    expect(await stored(b)).toEqual([row(2_147_483_647, 'forged', 'client')]);
    expect(await stored(a)).toEqual([row(3, 'a', 'admin')]);
    // No later report of the client puts it right; the next one of the staff side does.
    await report('client', b, 4, 'b4');
    expect(await stored(b)).toEqual([row(2_147_483_647, 'forged', 'client')]);
    await report('admin', b, 3, 'b');
    expect(await stored(b)).toEqual([row(3, 'b', 'admin')]);
    await report('client', b, 4, 'b4');
    expect(await stored(b)).toEqual([row(4, 'b4', 'client')]);
  });

  it('refuses what is no report, and writes nothing for an unknown tenant', async () => {
    const bad = (version: number | null, value: string | null) =>
      outcome(platform('client', REPORT, [a, version, value, null]));
    for (const p of [bad(null, '[]'), bad(-1, '[]'), bad(1, null), bad(1, '{}'), bad(1, 'null')]) {
      expect(await p).toBe('P0001 INVALID_CONFIG_REPORT');
    }
    expect(await stored(a)).toEqual([]);
    const nobody = newId();
    await report('admin', nobody, 1, 'x');
    expect(await stored(nobody)).toEqual([]);
  });

  it('is written through the function alone, and goes with its tenant', async () => {
    const of = /tenant_config_(state|report)/;
    expect(await held('platform', 'erp_admin', of)).toEqual([
      'EXECUTE on platform_api.tenant_config_report',
      'SELECT on platform.tenant_config_state',
    ]);
    expect(await held('platform', 'erp_client', of)).toEqual([
      'EXECUTE on platform_api.tenant_config_report',
    ]);
    expect(await held('platform', 'erp_ops', of)).toEqual([]);

    await report('client', a, 1, 'a');
    await withConn('admin', 'platform', (c) =>
      undone(c, async () => {
        await c.query('delete from platform.tenant_domains where tenant_id = $1::uuid', [a]);
        await c.query('delete from platform.tenants where id = $1::uuid', [a]);
        const left = 'select 1 from platform.tenant_config_state where tenant_id = $1::uuid';
        expect(await c.query(left, [a])).toEqual([]);
      }),
    );
  });
});

describe('platform.staff_reach_use', () => {
  const id = `rec_${newId().replaceAll('-', '').slice(-12)}`;
  const SEEN = 'select platform_api.staff_reach_seen($1)';
  const rows = () =>
    platform<{ role: string; first: string; last: string; moved: boolean }>(
      'admin',
      `select role, first_at::text as first, last_at::text as last, last_at > first_at as moved
         from platform.staff_reach_use where database_id = $1 order by role`,
      [id],
    );
  afterAll(() =>
    platform('migrator', 'delete from platform.staff_reach_use where database_id = $1', [id]),
  );

  it('staff_reach_seen writes the row of the role that signed in, and moves its last time', async () => {
    await platform('admin', SEEN, [id]);
    const [first, ...none] = await rows();
    expect(none).toEqual([]);
    expect(first).toMatchObject({ role: 'erp_admin', moved: false });
    await platform('admin', SEEN, [id]);
    const [second] = await rows();
    expect(second).toMatchObject({ role: 'erp_admin', first: first?.first, moved: true });
    // Another role that signs in leaves its own row and does not touch the other.
    await platform('migrator', SEEN, [id]);
    await platform('ops', SEEN, [id]);
    const all = await rows();
    expect(all.map((r) => r.role)).toEqual(['erp_admin', 'erp_migrator', 'erp_ops']);
    expect(all[0]).toEqual(second);
  });

  it('refuses what is no database id', async () => {
    for (const bad of [null, '', 'Main', 'a b', 'x'.repeat(64)]) {
      expect(await outcome(platform('admin', SEEN, [bad]))).toBe('P0001 INVALID_DATABASE_ID');
    }
  });

  it('erp_client may not call it, and no app role writes the table', async () => {
    const of = / platform(_api)?[.]staff_reach/;
    expect(await held('platform', 'erp_admin', of)).toEqual([
      'EXECUTE on platform_api.staff_reach_seen',
      'SELECT on platform.staff_reach_use',
    ]);
    expect(await held('platform', 'erp_client', of)).toEqual([]);
    expect(await held('platform', 'erp_ops', of)).toEqual([
      'EXECUTE on platform_api.staff_reach_seen',
    ]);

    expect(await outcome(platform('client', SEEN, [id]))).toMatch(/^42501 /);
    for (const role of ['admin', 'client', 'ops'] as const) {
      for (const statement of [
        `insert into platform.staff_reach_use (database_id, role) values ('${id}', 'erp_x')`,
        `update platform.staff_reach_use set last_at = now() where database_id = '${id}'`,
        `delete from platform.staff_reach_use where database_id = '${id}'`,
        'truncate platform.staff_reach_use',
      ]) {
        const refused = withConn(role, 'platform', (c) => undone(c, () => c.query(statement)));
        expect(await outcome(refused), `${role}: ${statement}`).toMatch(/^42501 /);
      }
    }
  });
});
