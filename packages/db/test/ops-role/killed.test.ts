// What a broken run leaves in state B (T12HS02b, ops-reach.ts): a narrowing that a failed run does not
// lose, a flip or a give-back that is killed, the role erp_ops gone, made anew or robbed of its rights,
// a dump restored without it, and two sessions at the one lock. Each ends in state A or B, whole.
//
// Scratch databases, and a private cluster for what changes the role itself.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkLines } from '../../../../tools/db/ops-reach.mjs';
import { envOf, findBinDir } from '../../../../tools/standby/pg-local.mjs';
import { generatedTableName } from '../../src/generated/plan.ts';
import { commitChange } from '../../src/index.ts';
import { reachStates } from '../../src/migrate.ts';
import { runOnline } from '../../src/online.ts';
import { flipToOps, giveBack, REACH_LOCK, reachPass, reachState } from '../../src/ops-reach.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { pollUntil } from '../../src/testing.ts';
import { psql, SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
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

const files = tenantFiles();
const inState = statesOfFile();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
afterAll(() => endTenantPools());

it(
  'a narrowing file, then a failing one, then a second run: the narrowing holds, also after a give-back',
  async () => {
    const db = await inState('B');
    const narrow = {
      '9500_narrows.sql': `
        create table tenant.narrowed (tenant_id uuid primary key);
        select tenant_fn.protect('tenant.narrowed');
        do $do$ begin
          execute format('revoke update, delete on tenant.narrowed from %I', staff_reach.staff_role());
          execute format('revoke delete on tenant.records from %I', staff_reach.staff_role());
          execute format('alter policy ticks_read on feed.ticks to erp_client, erp_migrator');
        end $do$;`,
    };
    const named = { '9499_names.sql': 'revoke update on tenant.records from erp_admin;' };
    const failing = files({ ...named, ...narrow, '9501_fails.sql': 'select * from nowhere;' });
    const failed: string[] = [];
    await expect(
      run(db.env, { extraFiles: failing, log: (line) => failed.push(line) }),
    ).rejects.toMatchObject({ code: '42P01' });
    // The second run applies that file no more, so the failed one names it.
    expect(failed.at(-1)).toMatch(/^migrate: tenant\/9499_names\.sql names erp_admin, and /);
    // A run that fails after its files, in the generated phase, names its file as well.
    const late: string[] = [];
    await expect(
      run(db.env, {
        extraFiles: files({ '9498_names.sql': 'revoke update on tenant.records from erp_admin;' }),
        generated: 'also',
        generatedTenantIds: ['not-a-tenant-id'],
        log: (line) => late.push(line),
      }),
    ).rejects.toMatchObject({ code: 'tenant_id_invalid' });
    expect(late.slice(-2)).toEqual([
      'migrate: ok, 1 file(s) applied',
      expect.stringMatching(/^migrate: tenant\/9498_names\.sql names erp_admin, and /),
    ]);
    await on(tenantUrl(db.env), async (sql) => {
      const narrowed = async (role: string) => {
        const held = await reachOf(sql, role);
        expect(held.filter((r) => r.endsWith('tenant.narrowed'))).toEqual([
          'INSERT on tenant.narrowed',
          'SELECT on tenant.narrowed',
        ]);
        expect(held).toContain('INSERT on tenant.records');
        expect(held).not.toContain('DELETE on tenant.records');
        expect(held).toContain('policy ticks_insert on feed.ticks');
        expect(held).not.toContain('policy ticks_read on feed.ticks');
      };
      await narrowed('erp_ops');
      expect(await cleanState(sql)).toBe('B');
      const second = files({ ...named, ...narrow, '9501_fails.sql': 'select 1;' });
      const { lines } = await run(db.env, { extraFiles: second });
      expect(lines).toEqual([
        `migrate: applied tenant/9501_fails.sql to ${db.name}`,
        'migrate: ok, 1 file(s) applied',
        'env main: B',
      ]);
      await narrowed('erp_ops');
      await giveBack(sql, 'main');
      await narrowed('erp_admin');
      expect(await cleanState(sql)).toBe('A');
    });
  },
  SCRATCH_TIMEOUT_MS,
);

describe('a change of the state that is killed', () => {
  it(
    'in the middle of its work leaves the state it began in, whole',
    async () => {
      const db = await inState('A');
      const [sql, other] = [open(tenantUrl(db.env)), open(tenantUrl(db.env))];
      try {
        for (const [from, act] of [
          ['A', flipToOps],
          ['B', giveBack],
        ] as const) {
          const before = await written(sql);
          const killed = open(tenantUrl(db.env));
          // Another session holds the catalog row of a table whose rights change late in the work.
          await other.begin(async (tx) => {
            await tx.unsafe('grant references on tenant.records to erp_client');
            const work = act(killed, 'main').catch((e) => e);
            const pid = await pollUntil(
              async () =>
                psql(
                  `select pid from pg_stat_activity
                    where datname = current_database() and wait_event_type = 'Lock'`,
                  db.name,
                ) || undefined,
            );
            psql(`select pg_terminate_backend(${pid})`, db.name);
            expect(await work).toBeInstanceOf(Error);
            await tx.unsafe('revoke references on tenant.records from erp_client');
          });
          await killed.end({ timeout: 1 }).catch(() => {});
          expect(await cleanState(sql)).toBe(from);
          const table = (line: string) => line.includes('class tenant.records ');
          expect((await written(sql)).filter((l) => !table(l))).toEqual(
            before.filter((l) => !table(l)),
          );
          await act(sql, 'main');
        }
        expect(await cleanState(sql)).toBe('A');
      } finally {
        await Promise.all([sql.end({ timeout: 5 }), other.end({ timeout: 5 })]);
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'at any moment leaves A or B, never a mix, and the next one goes on from there',
    async () => {
      const db = await inState('A');
      const sql = open(tenantUrl(db.env));
      const ends = new Set<string>();
      try {
        // Ends spread over the time one change takes, from before its lock to after its commit.
        for (let i = 0; i < 16; i++) {
          const state = await reachState(sql);
          const killed = open(tenantUrl(db.env));
          const [me] = await killed.unsafe('select pg_backend_pid() as pid');
          const work = (state === 'A' ? flipToOps : giveBack)(killed, 'main').then(
            () => 'done',
            () => 'killed',
          );
          await sleep(i * 15);
          psql(`select pg_terminate_backend(${me?.pid})`, db.name);
          ends.add(await work);
          await killed.end({ timeout: 1 }).catch(() => {});
          expect(['A', 'B']).toContain(await cleanState(sql));
        }
        // The early ones were killed; whether a late one was done first depends on the machine.
        expect(ends).toContain('killed');
      } finally {
        await sql.end({ timeout: 5 });
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('the role that holds the rights', () => {
  let cluster: RoleCluster | undefined;
  const own = () => {
    if (!cluster) throw new Error('no cluster');
    return cluster;
  };
  beforeAll(async () => {
    cluster = await roleCluster();
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => cluster?.stop(), SCRATCH_TIMEOUT_MS);

  /** A database in state B, the only one that knows erp_ops. */
  const flipped = async (name: string): Promise<Env> => {
    await own().sql(makeOps());
    const env = await own().migrated(name);
    await run(env);
    await on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
    return env;
  };
  const dropOps = async (name: string) => {
    await own().cluster.query(name, 'drop owned by erp_ops');
    await own().sql('drop role erp_ops');
  };
  const stateLine = async (env: Env) =>
    (await reachStates('env', { main: tenantUrl(env) })).map((r) => r.line);
  const LOST = ['env main: B (rights lost)'];
  const again = (name: string, lines: string[]) =>
    lines.filter((l) =>
      new RegExp(`^migrate: reach ${name}: erp_ops was made anew: \\d+ right`).test(l),
    ).length;
  const STOPPED =
    /^the role erp_ops does not exist, and this database is in state B, .*nothing was applied; follow docs\/RUNBOOK\.md, "The role erp_ops is lost in state B"$/;

  it(
    'missing with a pending file stops the run with one sentence; made anew it is given the list again',
    async () => {
      const env = await flipped('anew');
      const url = tenantUrl(env);
      const before = await on(url, (sql) => reachOf(sql, 'erp_ops'));
      await dropOps('anew');
      expect(await stateLine(env)).toEqual(LOST);
      expect(await on(url, checkLines)).toContain('the role erp_ops does not exist');

      const extraFiles = files({
        '9510_pending.sql': `create table tenant.pending (tenant_id uuid primary key);
          do $do$ begin
            execute format('revoke delete on tenant.records from %I', staff_reach.staff_role());
          end $do$;`,
      });
      const versions = await on(url, written);
      await expect(run(env, { extraFiles })).rejects.toThrow(STOPPED);
      expect(await on(url, written)).toEqual(versions);
      // The generated phase makes no table that nobody of the staff side would reach.
      const { tenantId, typeId } = await on(url, generatedType);
      await expect(run(env, { generated: 'only' })).rejects.toThrow(STOPPED);
      // Without a pending file the run does its work, and still fails at the end.
      const lines: string[] = [];
      await expect(run(env, { log: (l) => lines.push(l) })).rejects.toThrow(
        /^env main: B \(rights lost\): the role erp_ops does not exist: it holds the rights/,
      );
      expect(lines).toEqual([
        'migrate: reach anew: warning: the role erp_ops does not exist, and it is the role that holds the rights in state B',
        'migrate: ok, 0 file(s) applied',
        ...LOST,
      ]);

      // Made anew, but not plain: the same stop, and without a pending file nothing is given to it.
      await own().sql(makeOps('createdb'));
      await expect(run(env, { extraFiles })).rejects.toThrow(
        /^the role erp_ops was made anew and is not a safe role \(createdb\), and this database/,
      );
      await expect(run(env)).rejects.toThrow(/erp_ops is not a safe role \(createdb\)/);
      expect(await on(url, (sql) => tenantRights(sql, 'erp_ops'))).toEqual([
        'CONNECT on database',
        'USAGE on schema public',
      ]);

      await own().sql('alter role erp_ops nocreatedb');
      const ran = await run(env, { extraFiles, generated: 'also' });
      expect(again('anew', ran.lines)).toBe(1);
      expect(ran.lines.at(-1)).toBe('env main: B');
      const table = generatedTableName(tenantId, typeId);
      const verbs = ['DELETE', 'INSERT', 'SELECT', 'UPDATE'];
      // The list came before the file, so what the file takes stays taken.
      expect((await on(url, (sql) => reachOf(sql, 'erp_ops'))).sort()).toEqual(
        [
          ...before.filter((r) => r !== 'DELETE on tenant.records'),
          ...verbs.map((v) => `${v} on tenant.pending`),
          ...verbs.map((v) => `${v} on tenant.${table}`),
        ].sort(),
      );
      expect(await on(url, cleanState)).toBe('B');
      const quiet = await on(url, written);
      expect(again('anew', (await run(env)).lines)).toBe(0);
      expect(await on(url, written)).toEqual(quiet);
      await own().sql('drop database anew', 'drop role erp_ops');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'not plain any more: the run ends with an error after its work',
    async () => {
      const env = await flipped('plain');
      await own().sql('alter role erp_ops createdb');
      const extraFiles = files({ '9520_more.sql': 'create table tenant.more (a int);' });
      const lines: string[] = [];
      await expect(run(env, { extraFiles, log: (l) => lines.push(l) })).rejects.toThrow(
        /^env main: B: erp_ops is not a safe role \(createdb\): it holds the rights of a database in state B$/,
      );
      expect(lines).toContain('migrate: applied tenant/9520_more.sql to plain');
      expect(lines.at(-1)).toBe('env main: B');
      expect(await on(tenantUrl(env), checkLines)).toEqual([
        'erp_ops is not a safe role (createdb)',
      ]);
      await own().sql('drop database plain', 'drop role erp_ops');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a role with a membership: no run makes what it holds through it a grant or an entry of the list',
    async () => {
      const env = await flipped('member');
      const url = tenantUrl(env);
      await run(env, {
        extraFiles: files({
          '9540_narrows.sql': `do $do$ begin
            execute format('revoke select on tenant.records from %I', staff_reach.staff_role());
          end $do$;`,
        }),
      });
      const before = await on(url, (sql) => reachOf(sql, 'erp_ops'));
      expect(before).not.toContain('SELECT on tenant.records');
      const list = () =>
        on(url, async (sql) => {
          const [row] = await sql.unsafe('select rights::text as rights from staff_reach.record');
          return String(row?.rights);
        });
      const kept = await list();
      const direct = (role: string, table: string) =>
        on(url, async (sql) => {
          const rows = await sql.unsafe(
            `select a.privilege_type::text as verb from pg_class c, aclexplode(c.relacl) a
              where c.oid = $1::regclass and a.grantee = $2::regrole order by 1`,
            [table, role],
          );
          return rows.map((r) => r.verb);
        });

      // erp_admin reads everything through the membership: none of it may reach erp_ops.
      await own().sql('grant pg_read_all_data to erp_admin');
      const first = await run(env, {
        extraFiles: files({
          '9541_names.sql': `create table tenant.member_a (a int);
            revoke all on tenant.member_a from erp_ops;
            grant select on tenant.member_a to erp_admin;`,
        }),
      });
      expect(first.lines.filter((l) => l.includes('warning'))).toEqual([
        expect.stringMatching(
          /^migrate: reach member: warning: erp_admin holds rights through a membership, which are no grants: nothing was moved from erp_admin to erp_ops/,
        ),
      ]);
      expect(await on(url, (sql) => reachOf(sql, 'erp_ops'))).toEqual(before);
      expect(await list()).toBe(kept);
      expect(await direct('erp_admin', 'tenant.member_a')).toEqual(['SELECT']);
      expect(await on(url, checkLines)).toContain(
        'erp_admin holds rights through a membership, which no run takes',
      );

      // A plain role again: what the file gave it by name moves, and nothing else.
      await own().sql('revoke pg_read_all_data from erp_admin');
      await run(env);
      expect(await direct('erp_admin', 'tenant.member_a')).toEqual([]);
      const moved = [...before, 'SELECT on tenant.member_a'].sort();
      expect((await on(url, (sql) => reachOf(sql, 'erp_ops'))).sort()).toEqual(moved);
      expect(await on(url, cleanState)).toBe('B');
      const listed = await list();

      // erp_ops reads everything through a membership: the list does not take it in, and the way back
      // does not give it to erp_admin.
      await own().sql('grant pg_read_all_data to erp_ops');
      await expect(
        run(env, {
          extraFiles: files({
            '9542_names.sql': `create table tenant.member_b (a int);
              revoke delete on tenant.member_b from erp_ops;
              grant delete on tenant.member_b to erp_admin;`,
          }),
        }),
      ).rejects.toThrow(/erp_ops is not a safe role \(member-of-role\)/);
      expect(await list()).toBe(listed);
      expect(await direct('erp_admin', 'tenant.member_b')).toEqual(['DELETE']);
      await own().sql(
        'create database member_back template member owner erp_migrator',
        `update pg_database set datacl = (select datacl from pg_database where datname = 'member')
          where datname = 'member_back'`,
      );
      const copy = envOf(own().cluster, 'member_back') as Env;
      const lines: string[] = [];
      await on(tenantUrl(copy), (sql) => giveBack(sql, 'main', { log: (l) => lines.push(l) }));
      expect(lines).toEqual([
        expect.stringMatching(
          /^erp_ops holds rights through a membership, which are no grants: erp_admin gets the list alone/,
        ),
      ]);

      await own().sql('revoke pg_read_all_data from erp_ops');
      expect(
        (await on(tenantUrl(copy), (sql) => reachOf(sql, 'erp_admin'))).filter((r) =>
          /tenant\.records$|tenant_part|pgboss/.test(r),
        ),
      ).toEqual(before.filter((r) => /tenant\.records$|tenant_part|pgboss/.test(r)));
      const last = await run(env);
      expect(last.lines.at(-1)).toBe('env main: B');
      expect(await direct('erp_admin', 'tenant.member_b')).toEqual([]);
      expect((await on(url, (sql) => reachOf(sql, 'erp_ops'))).sort()).toEqual(
        [
          ...moved,
          ...['DELETE', 'INSERT', 'SELECT', 'UPDATE'].map((v) => `${v} on tenant.member_b`),
        ].sort(),
      );
      expect(await on(url, cleanState)).toBe('B');
      await own().sql('drop database member_back', 'drop database member', 'drop role erp_ops');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'robbed under the same oid is not given anything again but told what would; the way back gives all',
    async () => {
      const env = await flipped('robbed');
      const url = tenantUrl(env);
      const before = await on(url, (sql) => reachOf(sql, 'erp_ops'));
      // One right first: a file may have taken it, so no run gives it again.
      await on(url, (sql) => sql.unsafe('revoke delete on tenant.records from erp_ops'));
      const extraFiles = files({ '9530_more.sql': 'create table tenant.more (a int);' });
      const ran = await run(env, { extraFiles });
      const line =
        'erp_ops lacks what the list of its rights holds: DELETE on table tenant.records; ' +
        'to give it: grant DELETE on table tenant.records to erp_ops';
      expect(ran.lines).toContain(`migrate: reach robbed: warning: ${line}`);
      expect(ran.lines.at(-1)).toBe(LOST[0]);
      expect(await on(url, checkLines)).toEqual([line]);
      expect(await on(url, (sql) => tenantRights(sql, 'erp_ops'))).not.toContain(
        'DELETE on tenant.records',
      );

      await own().cluster.query('robbed', 'drop owned by erp_ops');
      expect(await stateLine(env)).toEqual(LOST);
      const all = await run(env);
      expect(again('robbed', all.lines)).toBe(0);
      expect(all.lines.filter((l) => l.includes('to give it:'))).toHaveLength(20);
      expect(
        all.lines.some((l) => /erp_ops lacks \d+ more: pnpm db:ops-reach --check/.test(l)),
      ).toBe(true);
      const told = await on(url, checkLines);
      expect(told.length).toBeGreaterThan(100);
      expect(told).toContainEqual(
        expect.stringMatching(
          /policy ticks_read on feed\.ticks; to give it: alter policy ticks_read on feed\.ticks to erp_client, erp_migrator, erp_ops using \(true\)$/,
        ),
      );

      await on(url, (sql) => giveBack(sql, 'main'));
      const verbs = ['DELETE', 'INSERT', 'SELECT', 'UPDATE'].map((v) => `${v} on tenant.more`);
      const expected = [...before, ...verbs].sort();
      expect((await on(url, (sql) => reachOf(sql, 'erp_admin'))).sort()).toEqual(expected);
      await run(env);
      expect((await on(url, (sql) => reachOf(sql, 'erp_ops'))).sort()).toEqual(expected);
      expect(await on(url, cleanState)).toBe('A');
      await own().sql('drop database robbed', 'drop role erp_ops');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'missing where a dump is restored: once it is made, one run brings back its rights and policies',
    async () => {
      const env = await flipped('source');
      const before = await on(tenantUrl(env), (sql) => reachOf(sql, 'erp_ops'));
      const { dir, port } = own().cluster;
      const client = (command: string, args: string[], input?: string) =>
        spawnSync(
          join(findBinDir(), command),
          ['-h', dir, '-p', String(port), '-U', 'postgres', ...args],
          {
            cwd: '/',
            encoding: 'utf8',
            maxBuffer: 1 << 28,
            ...(input === undefined ? {} : { input }),
          },
        );
      const dump = client('pg_dump', ['source']);
      expect([dump.status, dump.stderr]).toEqual([0, '']);
      await dropOps('source');
      await own().sql('drop database source');

      // The same twice: with a new oid, and with the oid of the record by chance, as in a new cluster.
      for (const name of ['restored', 'restored_same_oid']) {
        const target = await own().empty(name);
        const restored = client('psql', ['-X', '-q', '-d', name], dump.stdout);
        expect(restored.stderr).toContain('role "erp_ops" does not exist');
        await own().sql(
          `update pg_database set datacl = (select datacl from pg_database where datname = 'base')
            where datname = '${name}'`,
        );
        const url = tenantUrl(target);
        const policies = () =>
          on(url, async (sql) => {
            const rows = await sql.unsafe(
              `select polname::text as name from pg_policy
                where polrelid in ('feed.ticks'::regclass, 'jobs.due'::regclass) order by 1`,
            );
            return rows.map((r) => r.name);
          });
        expect(await policies()).toEqual(
          expect.not.arrayContaining(['due_insert_admin', 'ticks_insert', 'ticks_read']),
        );
        await own().sql(makeOps());
        if (name === 'restored_same_oid') {
          await own().cluster.query(
            name,
            `update staff_reach.record set ops_oid = 'erp_ops'::regrole`,
          );
        }
        const tenantId = await on(url, tenantIn);
        const write = () => commitChange(tenantDbFor(tenantId, 'client', target), change());
        await expect(write()).rejects.toMatchObject({ code: '42501' });
        const { lines } = await run(target);
        expect(again(name, lines)).toBe(1);
        expect(lines.at(-1)).toBe('env main: B');
        expect(await write()).toBe('written');
        expect(await policies()).toEqual(
          expect.arrayContaining(['due_insert_admin', 'ticks_insert', 'ticks_read']),
        );
        expect(await on(url, (sql) => reachOf(sql, 'erp_ops'))).toEqual(before);
        expect(await on(url, cleanState)).toBe('B');
        await endTenantPools();
        await dropOps(name).catch(() => {});
        await own().sql(`drop database ${name} with (force)`, 'drop role if exists erp_ops');
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('two sessions held at the lock end in one clean state', () => {
  /** Starts both while a third session holds the lock, in this order, and lets them go. */
  const together = async (env: Env, ...starts: (() => Promise<unknown>)[]) => {
    const holder = open(tenantUrl(env));
    try {
      let works: Promise<unknown>[] = [];
      await holder.begin(async (tx) => {
        await tx.unsafe('select pg_advisory_xact_lock(hashtextextended($1, 0))', [REACH_LOCK]);
        works = [];
        for (const start of starts) {
          works.push(start());
          await sleep(150);
        }
        const ended = await Promise.race([Promise.all(works), sleep(200).then(() => 'waiting')]);
        expect(ended).toBe('waiting');
      });
      await Promise.all(works);
    } finally {
      await holder.end({ timeout: 5 });
    }
    return on(tenantUrl(env), cleanState);
  };
  const both = <T>(a: T, b: T): [string, T, T][] => [
    ['the first one first', a, b],
    ['the other one first', b, a],
  ];
  const onOwn = (env: Env, work: (sql: ReturnType<typeof open>) => Promise<unknown>) => () =>
    on(tenantUrl(env), work);
  /** A state in which each of the two has something to do. */
  const strayed = (env: Env) =>
    on(tenantUrl(env), (sql) => sql.unsafe('grant select on lifecycle.settings to erp_admin'));

  it.each(both('back', 'pass'))(
    'give-back against a pass in state B, %s',
    async (_title, ...order) => {
      const db = await inState('B');
      await strayed(db.env);
      const act = {
        back: onOwn(db.env, (sql) => giveBack(sql, 'main')),
        pass: onOwn(db.env, (sql) => reachPass(sql)),
      };
      expect(await together(db.env, ...order.map((o) => act[o as 'back' | 'pass']))).toBe('A');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it.each(both('flip', 'pass'))(
    'flip against a pass in state A, %s',
    async (_title, ...order) => {
      const db = await inState('A');
      const act = {
        flip: onOwn(db.env, (sql) => flipToOps(sql, 'main')),
        pass: onOwn(db.env, (sql) => reachPass(sql)),
      };
      expect(await together(db.env, ...order.map((o) => act[o as 'flip' | 'pass']))).toBe('B');
    },
    SCRATCH_TIMEOUT_MS,
  );

  it.each([...both('flip', 'online'), ...both('flip', 'migrate')])(
    'flip against the bookkeeping of a run with another schema, %s (%s, %s)',
    async (_title, ...order) => {
      const db = await inState('A');
      const act = {
        flip: onOwn(db.env, (sql) => flipToOps(sql, 'main')),
        online: () => runOnline({ env: db.env, schema: 'meta_other', log: () => {}, steps: [] }),
        migrate: () =>
          run(db.env, {
            schema: 'meta_other',
            migrationsDir: '/nonexistent',
            extraFiles: files({ '9600_beside.sql': 'create table tenant.beside (a int);' }),
          }),
      };
      expect(await together(db.env, ...order.map((o) => act[o as keyof typeof act]))).toBe('B');
      // Both schemas of the bookkeeping are read by both roles, for the platform side is here too.
      for (const role of ['ADMIN', 'OPS'] as const) {
        await on(tenantUrl(db.env, role), (sql) =>
          sql.unsafe('select 1 from meta.schema_migrations, meta_other.online_steps limit 0'),
        );
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});
