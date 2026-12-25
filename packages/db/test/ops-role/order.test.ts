// When erp_ops gets the rights of erp_admin (T12HS02a, ops-reach.ts): whatever order the files, the
// role and the runs come in, and wherever a run stops, no database is left in which erp_ops holds less
// or more; and what the pass and the lock `erp:staff-reach` cost those who work meanwhile.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Change } from '../../src/contract.ts';
import { generatedTableName } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { commitChange } from '../../src/index.ts';
import { runOnline } from '../../src/online.ts';
import { REACH_LOCK, reachDifference, reachPass } from '../../src/ops-reach.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { pollUntil } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';
import {
  differences,
  type Env,
  makeOps,
  on,
  open,
  platformRights,
  platformUrl,
  type RoleCluster,
  reachOf,
  roleCluster,
  run,
  tenantFiles,
  tenantRights,
  tenantUrl,
  written,
} from './support.ts';

const scratch = scratchDatabases('erp_t12h_order_');
const files = tenantFiles();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What each role ends with in a tenant database, and the platform side of erp_ops. */
const ending = async (env: Env) => ({
  admin: await on(tenantUrl(env), (sql) => reachOf(sql, 'erp_admin')),
  ops: await on(tenantUrl(env), (sql) => reachOf(sql, 'erp_ops')),
  platform: await on(platformUrl(env), (sql) => platformRights(sql, 'erp_ops')),
  differences: await differences(env),
});

/** A tenant of a scratch database that holds both sides. */
async function tenantIn(db: ScratchDb): Promise<string> {
  const id = newId();
  const sql = db.connect();
  await sql.unsafe(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict (key) do nothing`,
  );
  await sql.unsafe(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     select $1::uuid, 'Reach', $2, 'active', d.region, d.id, 'testing'
       from platform.databases d where d.id = 'main'`,
    [id, `r${id.replaceAll('-', '').slice(-14)}`],
  );
  return id;
}

describe('on a database built from nothing', () => {
  it(
    'all files at once, in two runs, and with the sides apart end alike',
    async () => {
      const [whole, parted, platform, tenant] = [
        scratch.create(),
        scratch.create(),
        scratch.create(),
        scratch.create(),
      ];
      const split: Env = Object.fromEntries(
        Object.entries(platform.env).map(([key, value]) => [
          key,
          key.includes('TENANT') ? (tenant.env[key] ?? '') : value,
        ]),
      );
      await Promise.all([
        run(whole.env),
        parted.migrate({ before: '1120_lifecycle_schema.sql' }).then(async () => {
          // The run that stopped there left nothing unequal behind either.
          expect(await differences(parted.env)).toEqual([]);
          await run(parted.env);
        }),
        run(split),
      ]);
      const expected = await ending(whole.env);
      expect(expected.differences).toEqual([]);
      expect(expected.ops).toEqual(expected.admin);
      expect(expected.ops.length).toBeGreaterThan(400);
      expect(expected.ops.filter((r) => /^(UPDATE|DELETE) on tenant\.audit_log$/.test(r))).toEqual(
        [],
      );
      expect(expected.ops.filter((r) => r.includes('restore_stage'))).toEqual([
        'EXECUTE on tenant_fn.restore_stage_clear',
        'EXECUTE on tenant_fn.restore_stage_put',
      ]);
      expect(await ending(parted.env)).toEqual(expected);
      expect(await ending(split)).toEqual(expected);
      // A platform database of its own has no tenant side: nothing of it, the bookkeeping included.
      expect(await on(platformUrl(split), (sql) => tenantRights(sql, 'erp_ops'))).toEqual([
        'CONNECT on database',
        'USAGE on schema public',
      ]);
      expect(await on(platformUrl(split), reachDifference)).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('a run that stops at a later file', () => {
  it(
    'leaves erp_ops equal after a file that narrows, and makes a function again',
    async () => {
      const db = await scratch.createMigrated();
      const sql = db.connect();
      const [fn] = await sql.unsafe(
        `select pg_get_functiondef('tenant_fn.purge_order()'::regprocedure) as def`,
      );
      const extraFiles = files({
        '9200_again.sql': `
          drop function tenant_fn.purge_order();
          ${String(fn?.def)};
          revoke all on function tenant_fn.purge_order() from public;
          do $do$ begin
            execute format('grant execute on function tenant_fn.purge_order() to %I',
                           staff_reach.staff_role());
          end $do$;
          create table tenant.narrowed (tenant_id uuid primary key);
          select tenant_fn.protect('tenant.narrowed');
          revoke update, delete on tenant.narrowed from erp_admin;`,
        '9201_fails.sql': 'select * from nowhere;',
      });
      await expect(run(db.env, { extraFiles })).rejects.toMatchObject({ code: '42P01' });
      expect(await differences(db.env)).toEqual([]);
      const held = await tenantRights(sql, 'erp_ops');
      expect(held).toContain('EXECUTE on tenant_fn.purge_order');
      expect(held.filter((r) => r.endsWith('tenant.narrowed'))).toEqual([
        'INSERT on tenant.narrowed',
        'SELECT on tenant.narrowed',
      ]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a table of a policy in use leaves the policy to the pass, and is no retry of the file',
    async () => {
      const db = await scratch.createMigrated();
      const writer = open(tenantUrl(db.env, 'CLIENT'));
      const extraFiles = files({
        '9210_policy.sql': `do $do$ begin
            execute format('create policy later_read on tenant.outbox for select to %I using (false)',
                           staff_reach.staff_role());
          end $do$;`,
      });
      try {
        // Somebody uses feed.ticks, whose policy lacks erp_ops, until the file has been applied.
        await db
          .connect()
          .unsafe('alter policy ticks_read on feed.ticks to erp_client, erp_admin, erp_migrator');
        let release = () => {};
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        let locked = () => {};
        const ready = new Promise<void>((resolve) => {
          locked = resolve;
        });
        const work = writer.begin(async (tx) => {
          await tx.unsafe('select 1 from feed.ticks limit 1');
          locked();
          await held;
        });
        await ready;
        const ran = await run(db.env, {
          extraFiles,
          log: (line) => {
            if (line.startsWith('migrate: applied')) release();
          },
        });
        await work;
        expect([ran.applied.length, ran.retries]).toEqual([1, 0]);
        expect(await differences(db.env)).toEqual([]);
      } finally {
        await writer.end({ timeout: 5 });
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

it(
  'a role made late, or not plain at first, is given everything by the next run',
  async () => {
    let cluster: RoleCluster | undefined;
    try {
      const own = await roleCluster();
      cluster = own;
      const lack = (reason: string, name: string) =>
        `migrate: reach ${name}: warning: ${reason}: nothing was given to it`;
      // Without the role a run applies every file: no migration needs it.
      expect(own.base.applied.length).toBeGreaterThan(200);
      expect(own.base.lines).toContain(lack('the role erp_ops does not exist', 'base'));
      expect(own.base.lines.at(-1)).toBe('env main: A');

      const env = await own.migrated('late');
      await own.sql(makeOps('createdb'));
      expect((await run(env)).lines).toContain(
        lack('erp_ops is not a safe role (createdb)', 'late'),
      );
      expect((await on(tenantUrl(env), (sql) => reachOf(sql, 'erp_ops'))).length).toBe(2);
      await own.sql('alter role erp_ops nocreatedb');
      await run(env);
      const late = await ending(env);
      expect(late.differences).toEqual([]);
      expect(late.ops).toEqual(late.admin);

      // The same as on a database whose files all ran with the role there.
      const fresh = await own.empty('fresh');
      await run(fresh);
      expect(await ending(fresh)).toEqual(late);
    } finally {
      await cluster?.stop();
    }
  },
  SCRATCH_TIMEOUT_MS,
);

it(
  'the generated phase alone makes a table that both roles reach, and mends what differed',
  async () => {
    const db = await scratch.createMigrated();
    const sql = db.connect();
    const tenantId = await tenantIn(db);
    const typeId = newId();
    await sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await tx.unsafe(
        `insert into tenant.record_type_placements
           (tenant_id, type_id, state, plan, flagged_at, planned_at)
         values ($1, $2, 'planned', $3::jsonb, now(), now())`,
        [tenantId, typeId, { v: 1, typeId, columns: [] }],
      );
    });
    await sql.unsafe(
      `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
       values ($1, $2, 'planned', true)`,
      [tenantId, typeId],
    );
    await sql.unsafe('revoke select on tenant.records from erp_ops');
    const ran = await run(db.env, { generated: 'only' });
    const table = generatedTableName(tenantId, typeId);
    expect(ran.generated).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
    expect(ran.lines).toContain(`migrate: reach ${db.name}: erp_ops: 1 right(s) given, 0 taken`);
    expect(ran.lines.at(-1)).toBe('env main: A');
    for (const role of ['erp_admin', 'erp_ops']) {
      const held = await tenantRights(sql, role);
      expect(held.filter((r) => r.endsWith(table))).toEqual(
        ['DELETE', 'INSERT', 'SELECT', 'UPDATE'].map((verb) => `${verb} on tenant.${table}`),
      );
    }
    expect(await differences(db.env)).toEqual([]);
  },
  SCRATCH_TIMEOUT_MS,
);

describe('beside tenants that write', () => {
  let db: ScratchDb;
  let tenantId = '';
  beforeAll(async () => {
    db = await scratch.createMigrated();
    await run(db.env);
    tenantId = await tenantIn(db);
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => endTenantPools());

  /** All three policies without erp_ops, as in a database no run has mended yet. */
  const lacking = async () => {
    await db
      .connect()
      .unsafe(
        `alter policy due_insert_admin on jobs.due to erp_admin, erp_migrator;
         alter policy ticks_read on feed.ticks to erp_client, erp_admin, erp_migrator;
         alter policy ticks_insert on feed.ticks to erp_client, erp_admin, erp_migrator`,
      )
      .simple();
    expect(await differences(db.env)).toHaveLength(3);
  };
  const change = (): Change<string> => {
    const request = newId();
    return {
      actor: { userId: null, staffId: null, requestId: request },
      action: 'test.reach',
      object: { kind: 'test', id: request },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => 'written',
      audit: () => ({ request }),
      events: () => [{ topic: 'test.reach', payload: { request } }],
    };
  };

  it(
    'a pass that changes all three policies completes; no write fails, waits long or deadlocks',
    async () => {
      await lacking();
      const deadlocks = async () =>
        Number(
          db.psql('select deadlocks from pg_stat_database where datname = current_database()'),
        );
      const before = await deadlocks();
      let stop = false;
      const failed: unknown[] = [];
      const times: { at: number; ms: number }[] = [];
      const writer = async () => {
        while (!stop) {
          const at = performance.now();
          await commitChange(tenantDbFor(tenantId, 'client', db.env), change()).catch((e) =>
            failed.push(e),
          );
          times.push({ at, ms: performance.now() - at });
        }
      };
      const writers = Array.from({ length: 6 }, writer);
      await sleep(700);
      const sql = open(tenantUrl(db.env));
      const starts = performance.now();
      let ends = starts;
      try {
        const result = await reachPass(sql);
        ends = performance.now();
        expect(result.warnings).toEqual([]);
        expect(result.changed.map((d) => `${d.change} ${d.right}`).sort()).toEqual([
          'lacks due_insert_admin',
          'lacks ticks_insert',
          'lacks ticks_read',
        ]);
        await sleep(300);
      } finally {
        stop = true;
        await Promise.all(writers);
        await sql.end({ timeout: 5 });
      }
      expect(failed).toEqual([]);
      expect(times.length).toBeGreaterThan(20);
      const usual = Math.max(...times.filter((t) => t.at + t.ms < starts).map((t) => t.ms));
      const longest = Math.max(...times.map((t) => t.ms));
      // What a write takes by itself on this machine, 150 ms behind the lock, and the pass itself.
      expect(longest).toBeLessThan(2 * usual + 150 + (ends - starts));
      await db.connect().unsafe('select pg_stat_force_next_flush()');
      expect(await deadlocks()).toBe(before);
      expect(await differences(db.env)).toEqual([]);
      const [row] = await commitChange(tenantDbFor(tenantId, 'ops', db.env), change()).then(() =>
        db.connect().unsafe('select count(*)::int > 0 as ticked from feed.ticks'),
      );
      expect(row).toEqual({ ticked: true });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'an object that somebody drops while the pass runs is no error and no warning',
    async () => {
      const [sql, other] = [open(tenantUrl(db.env)), open(tenantUrl(db.env))];
      try {
        await sql.unsafe('create table hosting.leaves (a int)');
        await sql.unsafe('grant select on hosting.leaves to erp_admin');
        let pass: ReturnType<typeof reachPass> | undefined;
        await other.begin(async (tx) => {
          await tx.unsafe('drop table hosting.leaves');
          pass = reachPass(sql, { pauseMs: 20 });
          await pollUntil(
            async () =>
              db.psql(`select count(*) from pg_stat_activity
                        where datname = current_database() and wait_event_type = 'Lock'`) === '1',
          );
        });
        expect((await pass)?.warnings).toEqual([]);
        expect(await differences(db.env)).toEqual([]);
      } finally {
        await Promise.all([sql.end({ timeout: 5 }), other.end({ timeout: 5 })]);
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'behind one long write the pass changes nothing and says so; the next one does it',
    async () => {
      await lacking();
      const sql = open(tenantUrl(db.env));
      // A right beside the policies: all or nothing.
      await sql.unsafe('revoke select on lifecycle.settings from erp_ops');
      const before = await written(sql);
      const long = open(tenantUrl(db.env, 'CLIENT'));
      try {
        const lines: string[] = [];
        await long.begin(async (tx) => {
          await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
          await tx.unsafe(
            `insert into jobs.due (tenant_id, outbox_id, topic) values ($1, $1, 'test.long')`,
            [tenantId],
          );
          const result = await reachPass(sql, {
            tries: 3,
            pauseMs: 20,
            log: (line) => lines.push(line),
          });
          expect(result).toMatchObject({ state: 'A', changed: [] });
          expect(await written(sql)).toEqual(before);
        });
        expect(lines).toHaveLength(1);
        expect(lines[0]).toMatch(
          /^nothing was changed \(canceling statement due to (lock|statement) timeout at each of 3 tries\); the next run does it$/,
        );
        await reachPass(sql);
        expect(await differences(db.env)).toEqual([]);
      } finally {
        await long.end({ timeout: 5 });
        await sql.end({ timeout: 5 });
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('the one lock', () => {
  let db: ScratchDb;
  beforeAll(async () => {
    db = await scratch.createMigrated();
  }, SCRATCH_TIMEOUT_MS);
  const LOCK_TIMEOUT_MS = 100;
  /** Four times what a statement of the run may wait. */
  const HELD_MS = 4 * LOCK_TIMEOUT_MS;

  it(
    'held, it lets a run with another schema and an online run wait, without an error or a retry',
    async () => {
      const holder = db.connect();
      const ended: string[] = [];
      const extraFiles = files({ '9300_waits.sql': 'create table tenant.waited (a int);' });
      let online = 0;
      const start = () => [
        run(db.env, {
          migrationsDir: '/nonexistent',
          extraFiles,
          schema: 'meta_other',
          lockTimeoutMs: LOCK_TIMEOUT_MS,
        }).then((ran) => {
          ended.push('migrate');
          expect([ran.applied.length, ran.retries]).toEqual([1, 0]);
        }),
        runOnline({
          env: db.env,
          schema: 'meta_other',
          log: () => {},
          steps: [
            {
              id: '0001_reach',
              run: async () => {
                online++;
              },
            },
          ],
        }).then(() => ended.push('online')),
      ];
      let runs: Promise<unknown>[] = [];
      await holder.begin(async (tx) => {
        await tx.unsafe('select pg_advisory_xact_lock(hashtextextended($1, 0))', [REACH_LOCK]);
        runs = start();
        await sleep(HELD_MS);
        expect(ended).toEqual([]);
      });
      await Promise.all(runs);
      expect([ended.sort(), online]).toEqual([['migrate', 'online'], 1]);
      // The bookkeeping of the other name is read by both roles, also after an online run alone.
      expect(await differences(db.env)).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'taken by another between two files, it lets the second one wait, without a retry',
    async () => {
      const extraFiles = files({
        '9310_first.sql': 'select pg_sleep(0.5);',
        '9311_second.sql': 'create table tenant.second (a int);',
      });
      const other = open(tenantUrl(db.env));
      try {
        const running = run(db.env, { extraFiles, lockTimeoutMs: LOCK_TIMEOUT_MS });
        await pollUntil(
          async () =>
            db.psql(`select count(*) from pg_stat_activity where datname = current_database()
                      and query like 'select pg_sleep(0.5)%' and state = 'active'`) === '1',
        );
        // It stands in the queue of the lock, so it has it as soon as the first file has ended.
        await other.begin(async (tx) => {
          await tx.unsafe('select pg_advisory_xact_lock(hashtextextended($1, 0))', [REACH_LOCK]);
          await sleep(HELD_MS);
          expect(db.psql(`select to_regclass('tenant.second') is null`)).toBe('t');
        });
        const ran = await running;
        expect([ran.applied.length, ran.retries]).toEqual([2, 0]);
      } finally {
        await other.end({ timeout: 5 });
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});
