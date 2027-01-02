// State B of a tenant database and the way back (T12HS02b, ops-reach.ts): what `flipToOps` takes from
// erp_admin and `giveBack` returns, what each refuses, what they cost those who write meanwhile, and
// what the files of later migrate runs leave in state B. Runs that are killed, a role made anew and
// two sessions at the lock are killed.test.ts.
//
// Every database is a scratch database; what changes a role itself runs on a private cluster.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkLines, namedSinceLines } from '../../../../tools/db/ops-reach.mjs';
import { generatedTableName } from '../../src/generated/plan.ts';
import { commitChange } from '../../src/index.ts';
import { ensureMetaTables } from '../../src/migrate.ts';
import {
  flipToOps,
  giveBack,
  ReachRefusedError,
  reachDifference,
  reachState,
} from '../../src/ops-reach.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import type { ScratchInState } from '../../src/testing.ts';
import { psql, SCRATCH_TIMEOUT_MS, scratchDatabases } from '../dated/scratch.ts';
import {
  change,
  cleanState,
  type Env,
  generatedType,
  makeOps,
  on,
  open,
  type RoleCluster,
  reachOf,
  roleCluster,
  run,
  statesOfFile,
  tenantFiles,
  tenantIn,
  tenantRights,
  tenantUrl,
  written,
} from './support.ts';

const scratch = scratchDatabases('erp_t12h_flip_');
const files = tenantFiles();
const inState = statesOfFile();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What erp_admin keeps in state B where the database has the platform side as well. */
const KEPT = [
  'CONNECT on database',
  'EXECUTE on staff_reach.state',
  'SELECT on meta.online_steps',
  'SELECT on meta.schema_migrations',
  'USAGE on schema meta',
  'USAGE on schema public',
  'USAGE on schema staff_reach',
];

describe('the flip and the way back', () => {
  it(
    'leave both roles as before, with a generated table made in between that no later phase finds different',
    async () => {
      const db = await inState('A');
      const url = tenantUrl(db.env);
      await on(url, async (sql) => {
        const before = await reachOf(sql, 'erp_admin');
        expect(await reachOf(sql, 'erp_ops')).toEqual(before);

        expect(await flipToOps(sql, 'main')).toEqual({
          state: 'B',
          changed: true,
          administrators: [],
        });
        expect(await cleanState(sql)).toBe('B');
        expect(await reachOf(sql, 'erp_admin')).toEqual(KEPT);
        expect(await reachOf(sql, 'erp_ops')).toEqual(before);
        const [record] = await sql.unsafe(
          `select ops_oid = 'erp_ops'::regrole as oid, database_id, rights from staff_reach.record`,
        );
        expect(record).toMatchObject({ oid: true, database_id: 'main' });
        expect(record?.rights.policies.map((p: { name: string }) => p.name)).toEqual([
          'ticks_insert',
          'ticks_read',
          'due_insert_admin',
        ]);
        // A flip of a database in state B changes nothing.
        const versions = await written(sql);
        expect(await flipToOps(sql, 'main')).toMatchObject({ state: 'B', changed: false });
        expect(await written(sql)).toEqual(versions);

        const { tenantId, typeId } = await generatedType(sql);
        const table = generatedTableName(tenantId, typeId);
        const made = await run(db.env, { generated: 'only' });
        expect(made.generated).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
        expect(made.lines.at(-1)).toBe('env main: B');
        const verbs = ['DELETE', 'INSERT', 'SELECT', 'UPDATE'].map(
          (v) => `${v} on tenant.${table}`,
        );
        expect((await tenantRights(sql, 'erp_ops')).filter((r) => r.endsWith(table))).toEqual(
          verbs,
        );
        expect(await reachOf(sql, 'erp_admin')).toEqual(KEPT);
        expect(await cleanState(sql)).toBe('B');

        expect(await giveBack(sql, 'main')).toEqual({
          state: 'A',
          changed: true,
          administrators: [],
        });
        const after = [...before, ...verbs].sort();
        expect((await reachOf(sql, 'erp_admin')).sort()).toEqual(after);
        expect((await reachOf(sql, 'erp_ops')).sort()).toEqual(after);
        expect(await cleanState(sql)).toBe('A');
        const [back] = await sql.unsafe('select rights, ops_oid from staff_reach.record');
        expect(back).toEqual({ rights: null, ops_oid: null });
        const again = await written(sql);
        expect(await giveBack(sql, 'main')).toMatchObject({ state: 'A', changed: false });
        expect(await written(sql)).toEqual(again);

        // The phase meets the table without its ledger row, so it compares the whole of it.
        psql(
          `set session_replication_role = replica;
           delete from meta.generated_migrations;
           update tenant.record_type_placements
              set state = 'planned', table_name = null, table_created_at = null;
           update platform.record_type_moves set state = 'planned', ddl_pending = true`,
          db.name,
        );
        expect((await run(db.env, { generated: 'only' })).generated).toEqual({
          applied: [`g_${table}_create_1`],
          failed: [],
        });
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'erp_admin reads the bookkeeping where the platform side is, and not in a database of its own',
    async () => {
      const both = await inState('B');
      const [platform, tenant] = [scratch.create(), scratch.create()];
      const split: Env = Object.fromEntries(
        Object.entries(platform.env).map(([key, value]) => [
          key,
          key.includes('TENANT') ? (tenant.env[key] ?? '') : value,
        ]),
      );
      await run(split);
      await on(tenantUrl(split), async (sql) => {
        await flipToOps(sql, 'main');
        // The bookkeeping of a later run, also under another name, goes to erp_ops and its list.
        await ensureMetaTables(sql, 'meta_other');
        expect(await cleanState(sql)).toBe('B');
        expect(await reachOf(sql, 'erp_admin')).toEqual(KEPT.filter((r) => !/meta/.test(r)));
        const [record] = await sql.unsafe('select rights from staff_reach.record');
        expect(JSON.stringify(record?.rights)).toContain('meta_other.online_steps');
      });
      const reads = (env: Env, role: 'ADMIN' | 'OPS') =>
        on(tenantUrl(env, role), (sql) =>
          sql
            .unsafe('select 1 from meta.schema_migrations, meta.online_steps limit 0')
            .then(() => 'reads')
            .catch((e: { code?: string }) => e.code),
        );
      expect([await reads(both.env, 'ADMIN'), await reads(both.env, 'OPS')]).toEqual([
        'reads',
        'reads',
      ]);
      expect([await reads(split, 'ADMIN'), await reads(split, 'OPS')]).toEqual(['42501', 'reads']);

      // The platform database of its own has no record: it has no state to change.
      await on(platform.env.MIGRATOR_PLATFORM_DATABASE_URL ?? '', async (sql) => {
        await expect(flipToOps(sql, 'main')).rejects.toThrow(/no record of a state/);
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('a refusal changes nothing', () => {
  let cluster: RoleCluster | undefined;
  let env: Env = {};
  const own = () => {
    if (!cluster) throw new Error('no cluster');
    return cluster;
  };
  beforeAll(async () => {
    cluster = await roleCluster();
    await own().sql(makeOps(), 'create role other login', 'create role keeper login createrole');
    env = await own().migrated('refusals');
    await run(env);
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => cluster?.stop(), SCRATCH_TIMEOUT_MS);

  /** What is made as the superuser in the database, the reason, and what takes it back. */
  const CASES: { title: string; make: string; undo: string; reason: RegExp }[] = [
    {
      title: 'erp_admin a member of pg_read_all_data',
      make: 'grant pg_read_all_data to erp_admin',
      undo: 'revoke pg_read_all_data from erp_admin',
      reason: /^erp_admin is not a plain role \(member-of-role\)/,
    },
    {
      title: 'erp_admin a member of erp_client',
      make: 'grant erp_client to erp_admin',
      undo: 'revoke erp_client from erp_admin',
      reason: /^erp_admin is not a plain role \(member-of-role\)/,
    },
    ...(
      [
        ['another role a member of erp_ops with inherit', 'other', 'inherit true, set false'],
        ['another role a member of erp_ops with set', 'other', 'inherit false, set true'],
        [
          'a role without CREATEROLE a member with admin only',
          'other',
          'admin true, inherit false, set false',
        ],
        [
          'erp_client a member with admin only',
          'erp_client',
          'admin true, inherit false, set false',
        ],
        ['a member with no option', 'keeper', 'admin false, inherit false, set false'],
        ['erp_admin a member with admin only', 'erp_admin', 'admin true, inherit false, set false'],
      ] as const
    ).map(([title, member, form]) => ({
      title,
      make: `grant erp_ops to ${member} with ${form}`,
      undo: `revoke erp_ops from ${member}`,
      reason: /^erp_ops is not a safe role \(has-member\)/,
    })),
    {
      title: 'erp_ops not plain',
      make: 'alter role erp_ops createdb',
      undo: 'alter role erp_ops nocreatedb',
      reason: /^erp_ops is not a plain role \(createdb\)/,
    },
    {
      title: 'erp_ops incomplete',
      make: 'revoke insert on jobs.due from erp_ops',
      undo: 'grant insert on jobs.due to erp_ops',
      reason:
        /^erp_ops does not hold what erp_admin holds \(erp_ops lacks INSERT on table jobs\.due\)/,
    },
    {
      title: 'erp_ops with more than erp_admin',
      make: 'grant delete on tenant.audit_log to erp_ops',
      undo: 'revoke delete on tenant.audit_log from erp_ops',
      reason: /holds beyond erp_admin: DELETE on table tenant\.audit_log/,
    },
    {
      // Both roles lack it, so they hold the same: a flip would lose it for good (no way back).
      title: 'erp_admin without usage on tenant, and erp_ops alike',
      make: 'revoke usage on schema tenant from erp_admin, erp_ops',
      undo: 'grant usage on schema tenant to erp_admin, erp_ops',
      reason: /^erp_admin has no usage on schema tenant, and its rights are the truth in state A/,
    },
    {
      title: 'a right of erp_admin through PUBLIC',
      make: 'grant select on lifecycle.settings to public',
      undo: 'revoke select on lifecycle.settings from public',
      reason: /^erp_admin still holds SELECT on table lifecycle\.settings, which no revoke takes/,
    },
  ];

  it.each(CASES)('$title', async ({ make, undo, reason }) => {
    await own().cluster.query('refusals', make);
    try {
      await on(tenantUrl(env), async (sql) => {
        const before = await written(sql);
        const refused = await flipToOps(sql, 'main').catch((e) => e);
        expect(refused).toBeInstanceOf(ReachRefusedError);
        expect(refused.message).toMatch(reason);
        expect(refused.message).toMatch(/nothing was changed$|run pnpm db:migrate first/);
        expect(await written(sql)).toEqual(before);
        expect(await reachState(sql)).toBe('A');
      });
    } finally {
      await own().cluster.query('refusals', undo);
    }
  });

  it('the id of another database, in both directions, and an unknown one', async () => {
    await on(tenantUrl(env), async (sql) => {
      const before = await written(sql);
      await expect(flipToOps(sql, 'b')).rejects.toThrow('this database says it is main, not b');
      await expect(giveBack(sql, 'b')).rejects.toThrow('this database says it is main, not b');
      expect(await written(sql)).toEqual(before);
      // With every cause gone the flip passes: none of the cases above left anything behind.
      expect(await flipToOps(sql, 'main')).toMatchObject({ changed: true });
      await expect(giveBack(sql, 'b')).rejects.toThrow('this database says it is main, not b');
      expect(await cleanState(sql)).toBe('B');
    });
  });

  it('a give-back that would leave erp_admin without usage on tenant', async () => {
    await on(tenantUrl(env), async (sql) => {
      expect(await reachState(sql)).toBe('B');
      const [kept] = await sql.unsafe('select rights::text as rights from staff_reach.record');
      // The role holds nothing any more, and the list no longer knows the schema.
      await sql.unsafe(
        `update staff_reach.record set rights = jsonb_set(rights, '{objects}', '[]')`,
      );
      await sql.unsafe('revoke usage on schema tenant from erp_ops');
      const before = await written(sql);
      await expect(giveBack(sql, 'main')).rejects.toThrow(
        /^erp_admin would have no usage on schema tenant: nothing was changed$/,
      );
      expect(await written(sql)).toEqual(before);
      await sql.unsafe('update staff_reach.record set rights = $1::text::jsonb', [
        String(kept?.rights),
      ]);
      expect(await giveBack(sql, 'main')).toMatchObject({ state: 'A', changed: true });
      expect((await tenantRights(sql, 'erp_admin')).includes('USAGE on schema tenant')).toBe(true);
    });
  });

  it(
    'erp_ops made by a role with CREATEROLE that is no superuser: the flip passes and names that role',
    async () => {
      // The role is dropped, so the database goes with it.
      await own().sql('drop database refusals', 'drop role erp_ops');
      await own().sql(`set role keeper; ${makeOps()}`);
      const made = await own().migrated('hosted');
      await run(made);
      await on(tenantUrl(made), async (sql) => {
        expect(await flipToOps(sql, 'main')).toEqual({
          state: 'B',
          changed: true,
          administrators: ['keeper'],
        });
        expect(await cleanState(sql)).toBe('B');
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a planted default privilege changes no state and no right in state B, and is told',
    async () => {
      const made = await own().migrated('planted');
      await run(made);
      await on(tenantUrl(made), async (sql) => {
        await flipToOps(sql, 'main');
        const rights = async () => [await reachOf(sql, 'erp_ops'), await reachOf(sql, 'erp_admin')];
        const before = await rights();
        for (const role of ['ADMIN', 'CLIENT'] as const) {
          await on(tenantUrl(made, role), (planter) =>
            planter.unsafe('alter default privileges grant select on tables to erp_ops'),
          );
        }
        const { lines } = await run(made);
        expect(lines).toEqual([
          ...['admin', 'client'].map(
            (role) =>
              `migrate: reach planted: warning: role erp_${role} set a default SELECT for erp_ops: ignored`,
          ),
          'migrate: ok, 0 file(s) applied',
          'env main: B',
        ]);
        expect(await rights()).toEqual(before);
        expect(await cleanState(sql)).toBe('B');
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('beside tenants that write', () => {
  let db: ScratchInState;
  let tenantId = '';
  beforeAll(async () => {
    db = await inState('A');
    tenantId = await on(tenantUrl(db.env), tenantIn);
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => endTenantPools());

  it(
    'a flip and a give-back complete; no write fails and nothing deadlocks',
    async () => {
      const deadlocks = () =>
        Number(
          psql(
            'select deadlocks from pg_stat_database where datname = current_database()',
            db.name,
          ),
        );
      const before = deadlocks();
      let stop = false;
      const failed: unknown[] = [];
      let done = 0;
      const writer = async () => {
        while (!stop) {
          await commitChange(tenantDbFor(tenantId, 'client', db.env), change()).then(
            () => done++,
            (e) => failed.push(e),
          );
        }
      };
      const writers = Array.from({ length: 6 }, writer);
      const sql = open(tenantUrl(db.env));
      try {
        for (let round = 0; round < 3; round++) {
          await sleep(200);
          expect(await flipToOps(sql, 'main', { pauseMs: 50 })).toMatchObject({ changed: true });
          expect(await cleanState(sql)).toBe('B');
          await sleep(200);
          expect(await giveBack(sql, 'main', { pauseMs: 50 })).toMatchObject({ changed: true });
          expect(await cleanState(sql)).toBe('A');
        }
      } finally {
        stop = true;
        await Promise.all(writers);
        await sql.end({ timeout: 5 });
      }
      expect(failed).toEqual([]);
      expect(done).toBeGreaterThan(20);
      psql('select pg_stat_force_next_flush()', db.name);
      expect(deadlocks()).toBe(before);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'behind one long transaction it refuses after its tries, nothing changed, and a write waits a moment only',
    async () => {
      const [sql, long] = [open(tenantUrl(db.env)), open(tenantUrl(db.env, 'CLIENT'))];
      try {
        const before = await written(sql);
        await long.begin(async (tx) => {
          await tx.unsafe('select 1 from feed.ticks limit 1');
          const started = performance.now();
          const refused = flipToOps(sql, 'main', { forMs: 1_500, pauseMs: 300 }).catch((e) => e);
          const times: number[] = [];
          while (performance.now() - started < 1_000) {
            const at = performance.now();
            await commitChange(tenantDbFor(tenantId, 'client', db.env), change());
            times.push(performance.now() - at);
          }
          const error = await refused;
          expect(error).toBeInstanceOf(ReachRefusedError);
          expect(error.message).toMatch(
            /^something it needs stayed in use for \d+ s \(canceling statement due to (lock|statement) timeout\): nothing was changed/,
          );
          // It stands behind one try (150 ms), never behind the pause or the whole.
          expect(times.length).toBeGreaterThan(3);
          expect(Math.max(...times)).toBeLessThan(1_000);
        });
        expect(await written(sql)).toEqual(before);
        expect(await cleanState(sql)).toBe('A');
      } finally {
        await Promise.all([sql.end({ timeout: 5 }), long.end({ timeout: 5 })]);
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('later files in state B', () => {
  /** A file that asks `staff_role()` whom to grant to and whom to narrow. */
  const asks = (schema: string) => `
    create schema ${schema};
    create table ${schema}.notes (id int primary key, body text);
    alter table ${schema}.notes enable row level security;
    create table tenant.${schema} (tenant_id uuid primary key);
    select tenant_fn.protect('tenant.${schema}');
    do $do$
    declare r name := staff_reach.staff_role();
    begin
      execute format('grant usage on schema ${schema} to %I', r);
      execute format('grant select, insert on ${schema}.notes to %I', r);
      execute format('create policy staff on ${schema}.notes to %I using (true)', r);
      execute format('alter default privileges in schema ${schema} grant select on tables to %I', r);
      execute format('revoke update, delete on tenant.${schema} from %I', r);
      execute format('revoke delete on tenant.records from %I', r);
    end
    $do$;
    create table ${schema}.later (id int);`;
  const FILES = { '1229_asks.sql': asks('early'), '9400_asks.sql': asks('late') };

  it(
    'through staff_role() grant to and narrow erp_ops alone, at once and in two runs',
    async () => {
      const [once, twice] = [await inState('B'), await inState('B')];
      const before = await on(tenantUrl(once.env), (sql) => reachOf(sql, 'erp_ops'));
      const ran = await run(once.env, { extraFiles: files(FILES) });
      expect(ran.lines.filter((l) => l.includes('erp_admin'))).toEqual([]);
      expect(ran.lines.at(-1)).toBe('env main: B');
      for (const [name, sql] of Object.entries(FILES)) {
        await run(twice.env, { extraFiles: files({ [name]: sql }) });
      }
      const gained = ['early', 'late'].flatMap((s) => [
        `INSERT on ${s}.notes`,
        `INSERT on tenant.${s}`,
        `SELECT on ${s}.later`,
        `SELECT on ${s}.notes`,
        `SELECT on tenant.${s}`,
        `USAGE on schema ${s}`,
        `default SELECT on r in ${s}`,
        `policy staff on ${s}.notes`,
      ]);
      const expected = [
        ...before.filter((r) => r !== 'DELETE on tenant.records'),
        ...gained,
      ].sort();
      expect(before).toContain('DELETE on tenant.records');
      for (const db of [once, twice]) {
        await on(tenantUrl(db.env), async (sql) => {
          expect((await reachOf(sql, 'erp_ops')).sort()).toEqual(expected);
          expect(await reachOf(sql, 'erp_admin')).toEqual(KEPT);
          expect(await cleanState(sql)).toBe('B');
          expect(await checkLines(sql)).toEqual([]);
        });
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'that names erp_admin leaves it nothing after that file, and is named at the end',
    async () => {
      const db = await inState('B');
      const extraFiles = files({
        '9410_names.sql': `
          create schema named;
          grant usage, create on schema named to erp_admin;
          create table named.a (id int primary key, body text);
          alter table named.a enable row level security;
          create policy own on named.a to erp_admin using (true);
          create policy pair on named.a for select to erp_client, erp_admin using (id > 0);
          grant select, update (body) on named.a to erp_admin;
          create sequence named.s;
          grant usage on sequence named.s to erp_admin;
          create function named.f() returns int language sql as 'select 1';
          grant execute on function named.f() to erp_admin;
          alter default privileges in schema named grant select on tables to erp_admin;
          create table tenant.named (tenant_id uuid primary key);
          select tenant_fn.protect('tenant.named');
          revoke update, delete on tenant.named from erp_admin;`,
        '9411_quiet.sql': '-- erp_admin in a comment names nobody\nselect 1;',
      });
      const admin = () =>
        psql(
          `select count(*) from pg_shdepend d
            where d.refobjid = 'erp_admin'::regrole and d.deptype in ('a', 'r')
              and d.dbid = (select oid from pg_database where datname = current_database())
              and (d.classid, d.objid) in (
                select 'pg_class'::regclass::oid, oid from pg_class
                 where relnamespace::regnamespace::text in ('named', 'tenant')
                union all select 'pg_namespace'::regclass::oid, 'named'::regnamespace::oid
                union all select 'pg_proc'::regclass::oid, 'named.f()'::regprocedure::oid
                union all select 'pg_policy'::regclass::oid, oid from pg_policy
                union all select 'pg_default_acl'::regclass::oid, oid from pg_default_acl
                           where defaclnamespace::regnamespace::text in ('named', 'tenant'))`,
          db.name,
        );
      const lines: string[] = [];
      const after: string[] = [];
      const ran = await run(db.env, {
        extraFiles,
        log: (line) => {
          lines.push(line);
          // The transaction of the file has ended, and nothing of the run came after it.
          if (line.includes('applied tenant/9410')) after.push(admin());
        },
      });
      expect(after).toEqual(['0']);
      expect(ran.namedAdmin).toEqual([{ database: db.name, name: '9410_names.sql', takes: true }]);
      expect(lines.slice(-2)).toEqual([
        `migrate: tenant/9410_names.sql names erp_admin, and ${db.name} is in state B: ` +
          'what the file takes from erp_admin was not taken from erp_ops',
        'env main: B',
      ]);
      await on(tenantUrl(db.env), async (sql) => {
        expect((await reachOf(sql, 'erp_ops')).filter((r) => /named/.test(r))).toEqual([
          'DELETE on tenant.named',
          'EXECUTE on named.f',
          'INSERT on tenant.named',
          'SELECT on named.a',
          'SELECT on tenant.named',
          'UPDATE on named.a.body',
          'UPDATE on tenant.named',
          'USAGE on named.s',
          'USAGE on schema named',
          'default SELECT on r in named',
          'policy own on named.a',
          'policy pair on named.a',
        ]);
        expect(await reachOf(sql, 'erp_admin')).toEqual(KEPT);
        expect(await cleanState(sql)).toBe('B');
        // The check knows the files of the build alone; here one of them, as if applied just now.
        expect(await namedSinceLines(sql)).toEqual([]);
        await sql.unsafe(
          `update meta.schema_migrations set applied_at = now() where name = '0003_purge_tenant.sql'`,
        );
        expect(await namedSinceLines(sql)).toEqual([
          'tenant/0003_purge_tenant.sql, applied in state B, names erp_admin (told, no failure)',
        ]);
        expect(await checkLines(sql)).toEqual([]);
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'an object of the list that is gone is no difference, and a give-back passes over it',
    async () => {
      const db = await inState('A');
      await on(tenantUrl(db.env), async (sql) => {
        await sql
          .unsafe(
            `create schema gone;
             grant usage on schema gone to erp_admin, erp_ops;
             create table gone.t (id int, body text);
             alter table gone.t enable row level security;
             create policy staff on gone.t to erp_admin, erp_ops using (true);
             grant select (body), insert on gone.t to erp_admin, erp_ops;
             create sequence gone.s;
             grant usage on sequence gone.s to erp_admin, erp_ops;
             create function gone.f(text) returns int language sql as 'select 1';
             grant execute on function gone.f(text) to erp_admin, erp_ops;
             alter default privileges in schema gone grant select on tables to erp_admin, erp_ops;`,
          )
          .simple();
        await flipToOps(sql, 'main');
        for (const drop of ['alter table gone.t drop column body', 'drop schema gone cascade']) {
          await sql.unsafe(drop);
          expect(await cleanState(sql), drop).toBe('B');
        }
        await giveBack(sql, 'main');
        expect(await cleanState(sql)).toBe('A');
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a second run in state B writes nothing',
    async () => {
      const db = await inState('B');
      await run(db.env);
      await on(tenantUrl(db.env), async (sql) => {
        const before = await written(sql);
        expect((await run(db.env)).lines).toEqual([
          'migrate: ok, 0 file(s) applied',
          'env main: B',
        ]);
        expect(await written(sql)).toEqual(before);
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('the flip by a run', () => {
  afterAll(() => vi.unstubAllEnvs());

  it(
    'a scratch database is flipped at the end of a run while the gate is open, and never else',
    async () => {
      const db = await inState('A');
      expect((await run(db.env)).lines.at(-1)).toBe('env main: A');
      vi.stubEnv('OPS_REACH_GATE', 'closed');
      expect((await run(db.env)).lines.at(-1)).toBe('env main: A');
      vi.stubEnv('OPS_REACH_GATE', 'open');
      const extraFiles = files({ '9420_before.sql': 'create table tenant.before (a int);' });
      const ran = await run(db.env, { extraFiles });
      expect(ran.lines.slice(-3)).toEqual([
        `migrate: reach ${db.name}: erp_ops holds the rights now, and erp_admin none (OPS_REACH_GATE=open)`,
        'migrate: ok, 1 file(s) applied',
        'env main: B',
      ]);
      await on(tenantUrl(db.env), async (sql) => {
        expect(await cleanState(sql)).toBe('B');
        // The gate never leads back.
        vi.stubEnv('OPS_REACH_GATE', 'closed');
        await run(db.env);
        expect(await cleanState(sql)).toBe('B');
        // What refuses a flip leaves the run as it was, with the reason.
        await giveBack(sql, 'main');
        await sql.unsafe('grant select on lifecycle.settings to public');
        vi.stubEnv('OPS_REACH_GATE', 'open');
        const refused = await run(db.env);
        expect(refused.lines.at(-1)).toBe('env main: A');
        expect(refused.lines[0]).toMatch(
          /warning: it stays in state A: erp_admin still holds SELECT on table lifecycle\.settings/,
        );
        expect(await reachDifference(sql)).toEqual([]);
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'scratchInState makes the state it is asked for, whatever the gate',
    async () => {
      // Where the run itself has the gate closed there is no such template: both are migrated from empty.
      vi.stubEnv('OPS_REACH_GATE', 'open');
      const made = await Promise.all([inState('A'), inState('B')]);
      const states = made.map((db) => on(tenantUrl(db.env), cleanState));
      expect(await Promise.all(states)).toEqual(['A', 'B']);
    },
    SCRATCH_TIMEOUT_MS,
  );
});
