// The audit of TS7AS11b on one private pair, in the order of a pair's life (docs/design/part-31.md 2.2,
// 2.3, 2.7, 2.9): what each command refuses, with both sides left as they were, and what the switch
// may not pass over.
//   1. before `standby:init`: `standby:check` names a database erp_migrator does not own; a database of
//      role `none` that holds a tenant (a wrong address, a restored nightly copy) is refused by
//      `standby:migrate`, `standby:init` and `standby:cleanup`; an entry of STANDBY_SOURCE_URLS that
//      reaches another database is refused before a row is copied;
//   2. after it: the publication holds the listed tables only, also when it was there with others;
//      `standby.beat()` runs for erp_replicator alone, and on the primary alone;
//   3. `standbySync` with `skipNotSetUp` skips no database but one never set up: a primary, another
//      pair's standby, a standby after the detach and a cleaned old primary are refused;
//   4. a planned switch refuses a table that is not copied and a wrong source, ends an application
//      connection the fence missed, and does not open a standby the application cannot connect to.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { runCleanup } from '../cleanup.mjs';
import { loadStandbyConfig } from '../config.mjs';
import { standbyMigrate } from '../migrate.mjs';
import { startCluster, waitFor } from '../pg-local.mjs';
import { runCheck } from '../roles.mjs';
import { runInit } from '../setup.mjs';
import { runSwitch } from '../switch.mjs';
import { publishedTables, standbySync } from '../sync.mjs';
import { standbyTables, tableDigests } from '../tables.mjs';
import { usePair } from './support.ts';

const CASE_MS = 240_000;
const COPY_MS = 120_000;
const pair = usePair();

type Side = 'a' | 'b';
type Env = Record<string, string>;
const folder = mkdtempSync(join(tmpdir(), 'standby-order-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const envOf = (overrides: Env = {}): Env => ({
  ...pair().primaryEnv,
  ...pair().standbyVars,
  ...overrides,
});
/** The environment after the variables were swapped: `b` the primary, `a` its standby. */
const swapped = (): Env => ({
  ...pair().standbyEnv,
  STANDBY_URLS: `main=${pair().a.url('erp', 'migrator')}`,
  STANDBY_REPLICATOR_URLS: `main=${pair().a.url('erp', 'replicator')}`,
  STANDBY_SOURCE_URLS: `main=${pair().b.url('erp', 'replicator')}`,
});
const query = (side: Side, text: string, db = 'erp') => pair()[side].query(db, text);

async function withSql<T>(url: string, run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, connect_timeout: 5, prepare: false, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end({ timeout: 1 });
  }
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (e: { code?: string }) => e.code,
  );
const beat = (side: Side) =>
  codeOf(withSql(pair()[side].url('erp', 'replicator'), (sql) => sql`select standby.beat()`));

/** What a refused command must leave as it was on one side: its state, grants, copy and rows. */
async function snapshot(side: Side) {
  const [state] = await query(
    side,
    `select s.role, s.pair, s.changed_at::text as at, d.datacl::text as acl
       from standby.state s, pg_database d where d.datname = current_database()`,
  );
  const objects = await query(
    side,
    `select 'subscription ' || subname || ' ' || subenabled as name from pg_subscription
      union all select 'publication ' || pubname from pg_publication
      union all select 'slot ' || slot_name from pg_replication_slots
      union all select 'applied ' || kind || '/' || name from meta.schema_migrations
      union all select 'part ' || inhrelid::regclass::text from pg_inherits
      order by 1`,
  );
  const digests = await withSql(pair()[side].url('erp', 'replicator'), async (sql) =>
    tableDigests(sql, await standbyTables(sql, [])),
  );
  return { state, objects, digests };
}
const both = async () => ({ a: await snapshot('a'), b: await snapshot('b') });

/** Runs a command function and returns its exit code and lines. */
async function ran(run: (log: (l: string) => void) => Promise<number>) {
  const lines: string[] = [];
  const code = await run((l) => lines.push(l));
  return { code, text: lines.join('\n') };
}
const init = (env: Env, argv: string[] = []) =>
  ran((log) => runInit({ argv, env, log, timeoutMs: COPY_MS }));
const switchPair = (argv: string[], env = envOf(), stopAfter?: string) =>
  ran((log) =>
    runSwitch({ argv, env, log, stopAfter, waits: { preflightBeatMs: 30_000 }, cwd: folder }),
  );
const syncOf = (env: Env) => {
  const config = loadStandbyConfig(env);
  return standbySync(config.pairs[0], { clean: config.clean, skipNotSetUp: true });
};

const TENANT = randomUUID();
const ADD_TENANT = `insert into tenant.user_roles (tenant_id, user_id, role_id)
  values ('${TENANT}', '${randomUUID()}', '${randomUUID()}')`;
/** How a restored nightly copy leaves the pair of the database it was taken from (DECISIONS). */
const FORGET_PAIR = `drop publication if exists erp_standby;
  update standby.state set role = 'none', pair = null, changed_at = now() where id = 1`;

describe('before standby:init', () => {
  it(
    'standby:check names a database erp_migrator does not own, on either side',
    async () => {
      const own = (side: Side, role: string) =>
        query(side, `alter database erp owner to ${role}`, 'postgres');
      await Promise.all([own('a', 'postgres'), own('b', 'postgres')]);
      try {
        const r = await ran((log) => runCheck({ env: envOf(), log }));
        expect(r).toEqual({
          code: 1,
          text: 'main primary erp_migrator: owner of the database\nmain standby erp_migrator: owner of the database',
        });
      } finally {
        await Promise.all([own('a', 'erp_migrator'), own('b', 'erp_migrator')]);
      }
      expect((await ran((log) => runCheck({ env: envOf(), log }))).code).toBe(0);
    },
    CASE_MS,
  );

  it(
    'a database of role none that holds a tenant, such as a restored copy, is refused by every command',
    async () => {
      // As a nightly copy of a primary carries it, then left by the statements of the runbook.
      await query(
        'b',
        `${ADD_TENANT};
         update standby.state set role = 'primary', pair = 'main';
         set role erp_migrator;
         create publication erp_standby for table standby.heartbeat;
         reset role`,
      );
      await withSql(pair().b.url('erp', 'migrator'), (sql) => sql.unsafe(FORGET_PAIR).simple());
      const before = await both();
      expect(before.b.state).toMatchObject({ role: 'none', pair: null });
      expect(before.b.objects.filter((o) => o.name.startsWith('publication'))).toEqual([]);

      let migrated = 0;
      const migrateFn = async () => {
        migrated += 1;
        return { applied: [], retries: 0 };
      };
      const migrate = await ran((log) => standbyMigrate({ env: envOf(), migrateFn, log }));
      expect(migrate.code).toBe(1);
      expect(migrate.text).toMatch(/holds data \(rows in tenant\.user_roles\).*live database/);
      expect(migrated).toBe(0);
      for (const argv of [[], ['--rebuild']]) {
        const r = await init(envOf(), argv);
        expect(r.code).toBe(1);
        expect(r.text).toMatch(/holds data \(rows in tenant\.user_roles\)/);
      }
      const cleanup = await ran((log) =>
        runCleanup({ argv: ['--old-primary', 'main'], env: swapped(), log }),
      );
      expect(cleanup.code).toBe(1);
      expect(cleanup.text).toMatch(/nothing was changed/);
      expect(await both()).toEqual(before);
      await query('b', `delete from tenant.user_roles where tenant_id = '${TENANT}'`);
    },
    CASE_MS,
  );

  it(
    'a source that reaches another database copies nothing',
    async () => {
      await query('a', ADD_TENANT);
      await query('a', 'create database erp_other owner erp_migrator', 'postgres');
      const wrong = envOf({
        STANDBY_SOURCE_URLS: `main=${pair().a.url('erp_other', 'replicator')}`,
      });
      const r = await init(wrong);
      expect(r.code).toBe(1);
      expect(r.text).toMatch(
        /entry "main" of STANDBY_SOURCE_URLS does not reach the primary's database, so nothing was copied/,
      );
      for (const side of ['a', 'b'] as const) {
        const { objects } = await snapshot(side);
        expect(objects.filter((o) => /^(subscription|slot)/.test(o.name))).toEqual([]);
      }
      expect(await query('b', 'select 1 from tenant.user_roles')).toHaveLength(0);
    },
    CASE_MS,
  );

  it(
    'a source on another server copies nothing either, although the primary holds a slot of that name (review)',
    async () => {
      // What a rebuild leaves on the primary when the old subscription could not reach it: its slot.
      const slots =
        "select slot_name from pg_replication_slots where slot_name = 'erp_standby_main'";
      await query('a', "select pg_create_logical_replication_slot('erp_standby_main', 'pgoutput')");
      const other = await startCluster();
      try {
        await other.createDatabase('erp');
        const wrong = envOf({ STANDBY_SOURCE_URLS: `main=${other.url('erp', 'replicator')}` });
        const r = await init(wrong, ['--rebuild']);
        expect(r.code).toBe(1);
        expect(r.text).toMatch(
          /entry "main" of STANDBY_SOURCE_URLS does not reach the primary's server.*nothing was copied/,
        );
        expect(await query('b', 'select 1 from pg_subscription')).toHaveLength(0);
        expect(await other.query('erp', slots)).toHaveLength(0);
        expect(await query('a', slots)).toHaveLength(1);
      } finally {
        await other.stop();
        await query('a', "select pg_drop_replication_slot('erp_standby_main')");
      }
    },
    CASE_MS,
  );
});

describe('a streaming pair', () => {
  it(
    'publishes the listed tables only, and only erp_replicator beats, on the primary only',
    async () => {
      // Published by hand: `standby.state` would overwrite the role of the standby.
      await query(
        'a',
        'set role erp_migrator; alter publication erp_standby add table standby.state, jobs.due; reset role',
      );
      // The init above stopped after the fence, so it is finished with --rebuild, as its message says.
      const r = await init(envOf(), ['--rebuild']);
      expect(r.code, r.text).toBe(0);
      const [published, listed] = await withSql(pair().a.url('erp', 'migrator'), async (sql) => [
        await publishedTables(sql),
        await standbyTables(sql),
      ]);
      expect(published).toEqual(listed);
      expect(await query('b', 'select role, pair from standby.state')).toEqual([
        { role: 'standby', pair: 'main' },
      ]);
      expect(await query('b', 'select 1 from tenant.user_roles')).toHaveLength(1);

      const executors = `select r.rolname as role from pg_roles r
        where not r.rolsuper and has_function_privilege(r.oid, 'standby.beat()', 'execute') order by 1`;
      expect(await query('a', executors)).toEqual([
        { role: 'erp_migrator' },
        { role: 'erp_replicator' },
      ]);
      expect(await query('b', executors)).toEqual([{ role: 'erp_migrator' }]);
      expect([await beat('a'), await beat('b')]).toEqual(['ok', '42501']);
    },
    CASE_MS,
  );

  it(
    'skipNotSetUp skips neither a primary nor the standby of another pair',
    async () => {
      const refused = /is not this pair's standby/;
      const before = await snapshot('a');
      await expect(syncOf(swapped())).rejects.toThrow(refused);
      expect(await snapshot('a')).toEqual(before);

      await query('b', "update standby.state set pair = 'other'");
      try {
        const mine = await snapshot('b');
        await expect(syncOf(envOf())).rejects.toThrow(refused);
        expect(await snapshot('b')).toEqual(mine);
      } finally {
        await query('b', "update standby.state set pair = 'main'");
      }
    },
    CASE_MS,
  );
});

describe('a planned switch', () => {
  const state = join(folder, 'state.json');
  const start = ['--planned', '--confirm', 'main', '--state', state];
  const resume = [...start, '--resume'];

  it(
    'refuses a table that is not copied, and a source that is not the primary',
    async () => {
      const table = `set role erp_migrator; create schema synth;
        create table synth.late (id int primary key);
        grant usage on schema synth to erp_client; grant insert on synth.late to erp_client; reset role`;
      await Promise.all([query('a', table), query('b', table)]);
      for (const argv of [['--planned', '--dry-run'], start]) {
        const r = await switchPair(argv);
        expect(r.code).toBe(1);
        expect(r.text).toMatch(/does not copy synth\.late.*run pnpm standby:migrate, then switch/);
      }
      expect((await syncOf(envOf())).tablesAdded).toEqual(['synth.late']);
      await waitFor(
        async () =>
          (await query('b', "select 1 from pg_subscription_rel where srsubstate <> 'r'")).length ===
          0,
        { timeoutMs: COPY_MS, label: 'the first copy of synth.late' },
      );
      const wrong = await switchPair(
        start,
        envOf({ STANDBY_SOURCE_URLS: `main=${pair().a.url('erp_other', 'replicator')}` }),
      );
      expect(wrong.code).toBe(1);
      expect(wrong.text).toMatch(/STANDBY_SOURCE_URLS does not reach the primary's database/);
      const [{ role }] = await query('a', 'select role from standby.state');
      expect(role).toBe('primary');
    },
    CASE_MS,
  );

  it(
    'ends an application connection the fence missed before the final beat, and keeps its rows',
    async () => {
      const fenced = await switchPair(start, envOf(), 'fence');
      expect(fenced.code, fenced.text).toBe(0);
      // One that passed the check of CONNECT just before the revoke, as the server would let it.
      await query('a', 'grant connect on database erp to erp_client');
      const app = postgres(pair().a.url('erp', 'client'), { max: 1, max_lifetime: null });
      try {
        await app`insert into synth.late (id) values (1)`;
        await query('a', 'revoke connect on database erp from erp_client');
        const r = await switchPair(resume, envOf(), 'detach');
        expect(r.code, r.text).toBe(0);
        expect(await codeOf(app`insert into synth.late (id) values (2)`)).not.toBe('ok');
      } finally {
        await app.end({ timeout: 1 });
      }
      expect(await query('b', 'select id from synth.late')).toEqual([{ id: 1 }]);
    },
    CASE_MS,
  );

  it(
    'does not open a standby whose application role could see across tenants (review)',
    async () => {
      // A second host whose roles were made by hand: each way a role is unsafe there (assertSafeDbRole).
      const cases = [
        [
          'erp_client',
          'bypassrls',
          'alter role erp_client bypassrls',
          'alter role erp_client nobypassrls',
        ],
        [
          'erp_admin',
          'superuser',
          'alter role erp_admin superuser',
          'alter role erp_admin nosuperuser',
        ],
        [
          'erp_admin',
          'owns-tenant-table',
          'alter table tenant.user_roles owner to erp_admin',
          'alter table tenant.user_roles owner to erp_migrator',
        ],
        [
          'erp_client',
          'platform-privilege',
          'grant select on platform.tenants to erp_client',
          'revoke select on platform.tenants from erp_client',
        ],
      ];
      for (const [role, reason, make, undo] of cases) {
        await query('b', make);
        try {
          const r = await switchPair(resume);
          expect(r.code, reason).toBe(1);
          expect(r.text).toContain(`${role} is not a safe`);
          expect(r.text).toContain(`(${reason}); it was not opened`);
        } finally {
          await query('b', undo);
        }
        // The opening was rolled back whole: still a standby, and still fenced.
        expect(await query('b', 'select role from standby.state')).toEqual([{ role: 'standby' }]);
        const connect = withSql(pair().b.url('erp', 'client'), (sql) => sql`select 1`);
        expect(await codeOf(connect), reason).toBe('42501');
      }
    },
    CASE_MS,
  );

  it(
    'after the detach the standby is not skipped, and opens only when the application may connect',
    async () => {
      const before = await snapshot('b');
      await expect(syncOf(envOf())).rejects.toThrow(/has no subscription erp_standby_main/);
      expect(await snapshot('b')).toEqual(before);

      await query('b', 'alter database erp owner to postgres', 'postgres');
      // With a privilege of its own the role's further grants are a warning, not an error.
      await query('b', 'grant connect on database erp to erp_migrator', 'postgres');
      const closed = await switchPair(resume);
      expect(closed.code).toBe(1);
      expect(closed.text).toMatch(/erp_client may still not connect .* it was not opened/);
      expect(await query('b', 'select role from standby.state')).toEqual([{ role: 'standby' }]);
      await query('b', 'alter database erp owner to erp_migrator', 'postgres');

      const done = await switchPair(resume);
      expect(done.code, done.text).toBe(0);
      expect(JSON.parse(readFileSync(state, 'utf8')).finishedAt).toBeDefined();
    },
    CASE_MS,
  );

  it(
    'the cleaned old primary is not skipped, and nobody beats there',
    async () => {
      const before = await snapshot('a');
      expect(before.state).toMatchObject({ role: 'standby', pair: 'main' });
      await expect(syncOf(swapped())).rejects.toThrow(
        /has no publication erp_standby|has no subscription erp_standby_main/,
      );
      const migrate = await ran((log) => standbyMigrate({ env: swapped(), log }));
      expect(migrate.code).toBe(1);
      expect(migrate.text).toMatch(/standby:init --rebuild \(nothing was changed\)/);
      expect(await snapshot('a')).toEqual(before);
      expect(await beat('a')).toBe('42501');
    },
    CASE_MS,
  );
});
