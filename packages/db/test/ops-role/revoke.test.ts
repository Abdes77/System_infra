// `pnpm db:ops-reach --revoke` and `--give-back` (track T12H, T12HS16a; tools/db/ops-reach.mjs): the
// operator takes `erp_admin` its rights in a tenant database, and the command refuses while a host may
// still need them. Each condition alone refuses and changes nothing; the way there and back leaves both
// roles as they were. On a private cluster, because some cases change a role itself; the database that
// only the registry knows is one of `twoRegions`. The pairs are in tools/standby/test/reach.slow.test.ts.
import { createServer, connect as dial, type Socket } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../../../tools/db/ops-reach.mjs';
import { flipToOps, giveBack, reachState } from '../../src/ops-reach.ts';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import { type TwoRegions, twoRegions } from '../regions/two-regions.ts';
import {
  cleanState,
  type Env,
  makeOps,
  on,
  platformRights,
  platformUrl,
  type RoleCluster,
  reachOf,
  roleCluster,
  run,
  someTenantFiles,
  statesOfFile,
  tenantUrl,
  written,
} from './support.ts';

const inState = statesOfFile();
const some = someTenantFiles();
let cluster: RoleCluster | undefined;
const own = () => {
  if (!cluster) throw new Error('no cluster');
  return cluster;
};
/** `main` with the platform in it, and the same with a second tenant database `b`. */
let env: Env = {};
let two: Env = {};

beforeAll(async () => {
  cluster = await roleCluster();
  await own().sql(
    makeOps(),
    'create role other login',
    'create role keeper login createrole',
    'grant erp_ops to keeper with admin true, inherit false, set false',
  );
  env = await own().migrated('rv_main');
  const b = await own().migrated('rv_b');
  two = { ...env };
  for (const role of ['ADMIN', 'OPS', 'CLIENT', 'MIGRATOR', 'DISPATCH']) {
    two[`${role}_TENANT_DATABASE_URL_B`] = b[`${role}_TENANT_DATABASE_URL`] ?? '';
  }
  await on(two.MIGRATOR_TENANT_DATABASE_URL_B ?? '', (sql) =>
    sql
      .unsafe(`update hosting.settings set value = 'b' where key = 'database_id';
               drop schema if exists platform_api, platform, staff, auth cascade`)
      .simple(),
  );
  await run(two);
}, SCRATCH_TIMEOUT_MS);
afterAll(() => cluster?.stop(), SCRATCH_TIMEOUT_MS);

/** The command, its exit code and lines; no address is in any of them. */
async function reach(at: Env, ...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
  const code = await main(argv, io, at as NodeJS.ProcessEnv);
  expect([...out, ...err].join('\n')).not.toMatch(
    /postgres(ql)?:\/\/|127\.0\.0\.1|localhost|_local\b/,
  );
  return { code, out, err, text: out.join('\n') };
}

const platform = (at: Env, text: string, params: unknown[] = []) =>
  on(platformUrl(at), async (sql) => [...(await sql.unsafe(text, params as never[]))]);

/** The evidence of one login about the database `id`, last written so many minutes ago. */
const seen = (at: Env, role: string, minutes: number, id = 'main') =>
  platform(
    at,
    `insert into platform.staff_reach_use (database_id, role, first_at, last_at)
     values ($1, $2, now() - interval '9 days', now() - make_interval(mins => $3))
     on conflict (database_id, role) do update set last_at = excluded.last_at`,
    [id, role, minutes],
  );

interface Found {
  role: 'ops' | 'admin' | 'off';
  why?: string;
  minutes?: number;
  id?: string;
}
/** What the host `name` keeps of itself, as `look.ts` of the staff side writes it. */
const host = (at: Env, name: string, found: Found, build: string | null = 'b1') => {
  const { role, why, minutes = 2, id = 'main' } = found;
  const when = new Date(Date.now() - minutes * 60_000).toISOString();
  const databases = { [id]: { role, ...(why ? { why } : {}), state: 'A', at: when } };
  return platform(
    at,
    `insert into platform.job_cursors (name, cursor, updated_at) values ($1, $2, now())
     on conflict (name) do update set cursor = excluded.cursor, updated_at = now()`,
    [`reach.host.${name}`, JSON.stringify({ build, at: when, databases })],
  );
};
/** A heartbeat in the tenant database at `url`. */
const worker = (url: string, kind: string, build: string | null, seconds = 5) =>
  on(url, (sql) =>
    sql.unsafe(
      `insert into jobs.workers (id, kind, queues, build, started_at, seen_at)
       values (gen_random_uuid(), $1, '{}', $2, now(), now() - make_interval(secs => $3))`,
      [kind, build, seconds],
    ),
  );

/** Everything a revoke of `id` asks of the hosts. */
async function ready(at: Env, id = 'main') {
  await seen(at, 'erp_ops', 3, id);
  await host(at, id === 'main' ? 'cron' : `cron-${id}`, { role: 'ops', id });
  if (id !== 'main') return;
  await worker(tenantUrl(at), 'staff', 'b1');
}
/** Takes every trace of a host away. */
async function forget(at: Env) {
  await platform(at, 'delete from platform.staff_reach_use');
  await platform(at, `delete from platform.job_cursors where name like 'reach.host.%'`);
  await on(tenantUrl(at), (sql) => sql.unsafe('delete from jobs.workers'));
}

const ORDERED = /the order: first every staff host/;

/** `--revoke main` refuses for `reason` alone, and nothing of the database is changed. */
async function refuses(at: Env, reason: RegExp | string, ...more: string[]) {
  await on(tenantUrl(at), async (sql) => {
    const before = await written(sql);
    const done = await reach(at, '--revoke', 'main', ...more);
    expect([done.code, done.err]).toEqual([1, []]);
    const lines = done.out.filter((l) => /^env main: (?:refused|lacks): /.test(l));
    expect(lines).toHaveLength(1);
    if (typeof reason === 'string') expect(lines[0]).toContain(reason);
    else expect(lines[0]).toMatch(reason);
    expect(await written(sql)).toEqual(before);
    expect(await reachState(sql)).toBe('A');
  });
}

describe('the evidence', () => {
  beforeEach(async () => {
    await forget(env);
    await ready(env);
  });

  it('nobody has worked there as erp_ops: refused, with the order', async () => {
    await platform(env, `delete from platform.staff_reach_use`);
    const { code, text } = await reach(env, '--revoke', 'main');
    expect(code).toBe(1);
    expect(text).toContain('no host has worked here as erp_ops yet');
    expect(text).toMatch(ORDERED);
    await on(tenantUrl(env), async (sql) => expect(await cleanState(sql)).toBe('A'));
  });

  it('erp_ops 76 minutes ago: refused', async () => {
    await seen(env, 'erp_ops', 76);
    // The row of the staff API is as old: both are of the same look.
    await host(env, 'cron', { role: 'ops', minutes: 76 });
    await refuses(env, 'erp_ops last worked here 76 minutes ago');
  });

  it('erp_admin 23 hours ago: refused, though no host says it was the one', async () => {
    await seen(env, 'erp_admin', 23 * 60);
    await refuses(env, 'erp_admin worked here 1380 minutes ago, and no host says it was the one');
  });

  it('erp_admin 3 minutes ago: the refusal and --dry-run name the host and its reason', async () => {
    await seen(env, 'erp_admin', 3);
    await host(env, 'worker-7', { role: 'admin', why: 'no credential', minutes: 3 });
    const reason = 'worker-7 worked here as erp_admin 3 minutes ago: no credential';
    await refuses(env, reason);
    await refuses(env, reason, '--dry-run');
  });

  it('a host on an older build writes nothing: without a row of the staff API it is refused', async () => {
    await platform(env, `delete from platform.job_cursors where name like 'reach.host.%'`);
    // A worker that reports does not stand for the staff API.
    await host(env, 'worker-1', { role: 'ops' });
    await refuses(
      env,
      'the staff API has not reported its reach for main: deploy this build there',
    );
    // Nor does a row that is a day old, or one that says another thing.
    await host(env, 'api', { role: 'ops' });
    await platform(
      env,
      `update platform.job_cursors set updated_at = now() - interval '25 hours'
        where name = 'reach.host.api'`,
    );
    await refuses(env, 'the staff API has not reported its reach for main');
    await host(env, 'api', { role: 'off', why: 'other database' });
    await refuses(env, 'the staff API has not reported its reach for main');
  });

  it('a live worker whose build no row carries, or that names none: refused', async () => {
    const url = tenantUrl(env);
    await worker(url, 'drain', 'b0');
    await refuses(env, 'a staff worker of build b0 reports nothing');
    await on(url, (sql) => sql.unsafe(`update jobs.workers set build = null where build = 'b0'`));
    await refuses(env, 'a staff worker without a build is alive here');
    // One that is gone asks nothing, and the client's workers are none of the staff side.
    await on(url, (sql) =>
      sql.unsafe(
        `update jobs.workers set build = 'b0', seen_at = now() - interval '6 minutes' where build is null`,
      ),
    );
    await worker(url, 'worker', 'b0');
    expect((await reach(env, '--revoke', 'main', '--dry-run')).code).toBe(0);
  });

  it('rows planted as erp_client count only as far as platform.staff_reach_use bears them out', async () => {
    const plant = (name: string, row: unknown) =>
      on(env.CLIENT_PLATFORM_DATABASE_URL ?? '', (sql) =>
        sql.unsafe('select platform_api.job_cursor_set($1, $2)', [
          `reach.host.${name}`,
          JSON.stringify(row),
        ]),
      );
    const claim = (minutes: number) => ({
      build: 'b1',
      databases: {
        main: { role: 'ops', at: new Date(Date.now() - minutes * 60_000).toISOString() },
      },
    });
    await forget(env);
    await plant('cron', claim(1));
    await refuses(env, 'no host has worked here as erp_ops yet').catch(async () => {
      // Both lack then: the word of the row is borne out by nothing.
      const { code, out } = await reach(env, '--revoke', 'main');
      expect(code).toBe(1);
      expect(out.filter((l) => l.startsWith('env main: refused: '))).toEqual([
        expect.stringContaining('no host has worked here as erp_ops yet'),
        expect.stringContaining('the staff API has not reported its reach'),
      ]);
    });
    // A worker works as erp_ops, last an hour ago, and a planted row says the staff API did just now.
    await seen(env, 'erp_ops', 60);
    await plant('cron', claim(1));
    await refuses(env, 'the staff API has not reported its reach for main');
    // What such a row says is shown only where it can be a name or a reason.
    await plant('postgres://x:y@127.0.0.1/z', {
      build: 'postgres://x:y@127.0.0.1/z',
      databases: { main: { role: 'admin', why: 'postgres://x:y@127.0.0.1/z', at: 'never' } },
    });
    const shown = await reach(env, '--revoke', 'main', '--dry-run');
    expect(shown.text).toContain('(unnamed) worked here as erp_admin: no reason given');
  });

  it('nobody leaves a trace under the name of erp_ops but its own login', async () => {
    const refused = (url: string | undefined, text: string) =>
      on(url ?? '', (sql) => sql.unsafe(text)).then(
        () => 'allowed',
        (e: { code?: string }) => e.code,
      );
    await platform(env, 'delete from platform.staff_reach_use');
    const insert = `insert into platform.staff_reach_use (database_id, role) values ('main', 'erp_ops')`;
    const call = `select platform_api.staff_reach_seen('main')`;
    expect(await refused(env.CLIENT_PLATFORM_DATABASE_URL, insert)).toBe('42501');
    expect(await refused(env.CLIENT_PLATFORM_DATABASE_URL, call)).toBe('42501');
    expect(await refused(env.ADMIN_PLATFORM_DATABASE_URL, insert)).toBe('42501');
    expect(await refused(env.ADMIN_PLATFORM_DATABASE_URL, call)).toBe('allowed');
    expect(await platform(env, 'select role from platform.staff_reach_use')).toEqual([
      { role: 'erp_admin' },
    ]);
  });
});

describe('the roles and the database', () => {
  beforeAll(async () => {
    await forget(env);
    await ready(env);
  }, SCRATCH_TIMEOUT_MS);
  beforeEach(() => seen(env, 'erp_ops', 3));

  const CASES: { title: string; make: string; undo: string; reason: RegExp | string }[] = [
    {
      title: 'erp_ops does not exist',
      make: 'alter role erp_ops rename to erp_ops_away',
      undo: 'alter role erp_ops_away rename to erp_ops',
      reason: 'the role erp_ops does not exist',
    },
    {
      title: 'erp_ops a member of another role',
      make: 'grant other to erp_ops',
      undo: 'revoke other from erp_ops',
      reason: 'erp_ops is not a plain role (member-of-role)',
    },
    {
      title: 'another role a member of erp_ops with inherit',
      make: 'grant erp_ops to other with inherit true, set false',
      undo: 'revoke erp_ops from other',
      reason: 'erp_ops is not a safe role (has-member)',
    },
    {
      title: 'another role a member of erp_ops with set',
      make: 'grant erp_ops to other with inherit false, set true',
      undo: 'revoke erp_ops from other',
      reason: 'erp_ops is not a safe role (has-member)',
    },
    {
      title: 'erp_admin a member of erp_ops with admin only',
      make: 'grant erp_ops to erp_admin with admin true, inherit false, set false',
      undo: 'revoke erp_ops from erp_admin',
      reason: 'erp_ops is not a safe role (has-member)',
    },
    {
      title: 'erp_admin a member of pg_read_all_data',
      make: 'grant pg_read_all_data to erp_admin',
      undo: 'revoke pg_read_all_data from erp_admin',
      reason: 'erp_admin is not a plain role (member-of-role)',
    },
    {
      title: 'erp_ops lacks a right',
      make: 'revoke insert on jobs.due from erp_ops',
      undo: 'grant insert on jobs.due to erp_ops',
      reason: 'erp_ops lacks INSERT on table jobs.due',
    },
    {
      title: 'PUBLIC may make temporary objects: the statement for the owner',
      make: 'grant temporary on database rv_main to public',
      undo: 'revoke temporary on database rv_main from public',
      reason:
        /\(may-create\).*; the owner of the database runs there: REVOKE TEMPORARY ON DATABASE rv_main FROM PUBLIC$/,
    },
    {
      title: 'a right of erp_admin through PUBLIC',
      make: 'grant select on lifecycle.settings to public',
      undo: 'revoke select on lifecycle.settings from public',
      reason: 'erp_admin still holds SELECT on table lifecycle.settings, which no revoke takes',
    },
    {
      title: 'an object that is not of erp_migrator',
      make: `create table lifecycle.foreign_one (id int);
             grant select on lifecycle.foreign_one to erp_admin, erp_ops`,
      undo: 'drop table lifecycle.foreign_one',
      reason: /foreign_one/,
    },
    {
      title: 'a file of this build that is not applied',
      make: `create table public.kept as select * from meta.schema_migrations
              where name = '4699_assistant_turns_narrowed.sql';
             delete from meta.schema_migrations where name = '4699_assistant_turns_narrowed.sql'`,
      undo: `insert into meta.schema_migrations select * from public.kept; drop table public.kept`,
      reason: /^env main: refused: migrate it with this build first$/,
    },
    {
      title: 'a platform without the evidence',
      make: 'alter table platform.staff_reach_use rename to away',
      undo: 'alter table platform.away rename to staff_reach_use',
      reason:
        'the platform database has no platform.staff_reach_use: migrate it with this build first',
    },
  ];
  it.each(CASES)('$title: refused, nothing changed', async ({ title, make, undo, reason }) => {
    await own().cluster.query('rv_main', make);
    try {
      await refuses(env, reason);
      // The dry run says the same beforehand, of a role and of what would stay.
      if (!title.startsWith('a file') && !title.startsWith('a platform')) {
        await refuses(env, reason, '--dry-run');
      }
    } finally {
      await own().cluster.query('rv_main', undo);
    }
  });

  it(
    'a database without the record: one sentence, no error of SQL',
    async () => {
      const bare = await own().migrated('rv_bare');
      await on(tenantUrl(bare), (sql) => sql.unsafe('drop schema staff_reach cascade'));
      await ready(bare);
      expect(await reach(bare, '--revoke', 'main')).toMatchObject({
        code: 1,
        out: ['env main: refused: migrate it with this build first'],
        err: [],
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it('an address that leads to another database: refused', async () => {
    const astray = { ...env, MIGRATOR_TENANT_DATABASE_URL_B: tenantUrl(env) };
    await seen(env, 'erp_ops', 3, 'b');
    await host(env, 'api', { role: 'ops', id: 'b' });
    await on(tenantUrl(env), async (sql) => {
      const before = await written(sql);
      const { code, text } = await reach(astray, '--revoke', 'b');
      expect([code, text]).toEqual([
        1,
        'env b: refused: this database says it is main, not b: nothing was changed',
      ]);
      expect(await written(sql)).toEqual(before);
    });
  });
});

describe('there and back', () => {
  beforeEach(async () => {
    await forget(two);
    await ready(two);
  });
  afterEach(async () => {
    await reach(two, '--give-back', 'main');
    await reach(two, '--give-back', 'b');
  });
  const urlB = () => two.MIGRATOR_TENANT_DATABASE_URL_B ?? '';
  const rights = (url: string) =>
    on(url, async (sql) => ({
      admin: await reachOf(sql, 'erp_admin'),
      ops: await reachOf(sql, 'erp_ops'),
    }));

  it(
    '--dry-run changes nothing and names what goes; --revoke takes it; --give-back gives back exactly that',
    async () => {
      const url = tenantUrl(two);
      const was = await rights(url);
      const before = await on(url, written);
      const dry = await reach(two, '--revoke', 'main', '--dry-run');
      expect([dry.code, dry.err]).toEqual([0, []]);
      expect(await on(url, written)).toEqual(before);
      expect(dry.text).toMatch(/would go: .*\bSELECT\b.* on table in schema tenant: .*\brecords\b/);
      expect(dry.text).toMatch(/would go: EXECUTE on function in schema tenant_fn: /);
      expect(dry.text).toContain('holds: erp_ops worked here 3 minutes ago');
      expect(dry.text).toContain('host cron: build b1, reaches it as ops, 2 minutes ago');
      expect(dry.text).toMatch(/live staff worker: build b1, seen \d+ s ago/);
      // The creator of the role is named and refuses nothing.
      expect(dry.text).toContain('keeper manages the role erp_ops and can take it at any time');
      expect(dry.out.at(-1)).toBe('env main: --revoke would pass; nothing was changed');

      const done = await reach(two, '--revoke', 'main');
      expect([done.code, done.err]).toEqual([0, []]);
      expect(done.out.at(-1)).toBe(
        'env main: state B now: erp_ops holds the rights, and erp_admin none',
      );
      expect(done.text).toContain('keeper manages the role erp_ops');
      await on(url, async (sql) => expect(await cleanState(sql)).toBe('B'));
      expect((await rights(url)).ops).toEqual(was.ops);

      // A second run asks no evidence.
      await forget(two);
      for (const more of [[], ['--dry-run']]) {
        expect(await reach(two, '--revoke', 'main', ...more)).toMatchObject({
          code: 0,
          out: ['env main: done already: state B'],
        });
      }
      const back = await reach(two, '--give-back', 'main');
      expect(back).toMatchObject({
        code: 0,
        out: ['env main: state A now: erp_admin has its rights again'],
      });
      expect(await rights(url)).toEqual(was);
      expect((await reach(two, '--give-back', 'main')).out).toEqual([
        'env main: done already: state A',
      ]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'an address that leads to another database, which is in state B: never "done already", nor its state for that of the other',
    async () => {
      expect((await reach(two, '--revoke', 'main')).code).toBe(0);
      const astray = { ...two, MIGRATOR_TENANT_DATABASE_URL_B: tenantUrl(two) };
      for (const more of [[], ['--dry-run']]) {
        expect(await reach(astray, '--revoke', 'b', ...more)).toMatchObject({
          code: 1,
          out: ['env b: refused: this database says it is main, not b: nothing was changed'],
        });
      }
      for (const command of ['--state', '--check']) {
        expect(await reach(astray, command)).toMatchObject({
          code: 1,
          out: [
            'env main: B',
            'env b: not read (its address leads to a database that says it is main)',
          ],
        });
      }
      // What a database says it is, is shown only where it can be an id.
      await on(urlB(), async (sql) => {
        const call = (id: string) =>
          sql.unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [id]);
        await call('postgres://x:y@127.0.0.1/z');
        try {
          const hidden = 'this database says it is (unnamed), not b: nothing was changed';
          expect((await reach(two, '--revoke', 'b')).out).toEqual([`env b: refused: ${hidden}`]);
          expect((await reach(two, '--state')).out.at(-1)).toContain('says it is (unnamed)');
          await expect(flipToOps(sql, 'b')).rejects.toThrow(hidden);
        } finally {
          await call('b');
        }
      });
      await on(urlB(), async (sql) => expect(await reachState(sql)).toBe('A'));
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a connection that is lost at the commit: nobody is told that nothing was changed',
    async () => {
      const real = new URL(tenantUrl(two));
      const sockets = new Set<Socket>();
      /** Cuts the line to the client at the first commit after it wrote the state. */
      let armed = true;
      const proxy = createServer((client) => {
        const server = dial(Number(real.port), real.hostname);
        for (const one of [client, server]) {
          sockets.add(one);
          one.on('error', () => {});
        }
        let wrote = false;
        client.on('data', (data) => {
          const text = data.toString('latin1');
          wrote ||= text.includes('update staff_reach.record');
          if (armed && wrote && /\bcommit\b/i.test(text)) {
            armed = false;
            server.write(data);
            server.on('data', () => client.destroy());
            return;
          }
          server.write(data);
        });
        server.on('data', (data) => client.writable && client.write(data));
        client.on('close', () => server.end());
        server.on('close', () => client.end());
      });
      await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
      try {
        const address = proxy.address();
        const through = new URL(real);
        through.port = String(typeof address === 'object' ? address?.port : '');
        const at = { ...two, MIGRATOR_TENANT_DATABASE_URL: through.href };
        for (const [argv, state] of [
          [['--revoke', 'main'], 'B'],
          [['--give-back', 'main'], 'A'],
        ] as const) {
          armed = true;
          const { code, text } = await reach(at, ...argv);
          expect([code, armed]).toEqual([1, false]);
          expect(text).toMatch(
            /refused: the connection was lost \(\w+\), and whether it was changed/,
          );
          expect(text).not.toContain('nothing was changed');
          await on(tenantUrl(two), async (sql) => expect(await reachState(sql)).toBe(state));
        }
      } finally {
        for (const one of sockets) one.destroy();
        await new Promise((done) => proxy.close(done));
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'all: one that is refused stops none of the others, and the run exits 1; run again it does the rest',
    async () => {
      const first = await reach(two, '--revoke', 'all');
      expect(first.code).toBe(1);
      expect(first.text).toContain('env main: state B now');
      expect(first.text).toContain('env b: refused: no host has worked here as erp_ops yet');
      await on(urlB(), async (sql) => expect(await reachState(sql)).toBe('A'));
      await seen(two, 'erp_ops', 3, 'b');
      await host(two, 'api', { role: 'ops', id: 'b' });
      const second = await reach(two, '--revoke', 'all');
      expect([second.code, second.text]).toEqual([
        0,
        expect.stringMatching(/env main: done already: state B\n[\s\S]*env b: state B now/),
      ]);
      await on(urlB(), async (sql) => expect(await cleanState(sql)).toBe('B'));
    },
    SCRATCH_TIMEOUT_MS,
  );

  it('a database the environment names without an address of the migrator: refused by name', async () => {
    const { MIGRATOR_TENANT_DATABASE_URL_B: _, ...less } = two;
    const { code, text } = await reach(less, '--revoke', 'all', '--dry-run');
    expect(code).toBe(1);
    expect(text).toContain('env main: --revoke would pass');
    expect(text).toContain(
      'env b: refused: the environment names it for other roles and holds no address of the migrator',
    );
    expect((await reach(two, '--revoke', 'nowhere')).text).toBe(
      'env nowhere: refused: neither the environment nor the registry has this database',
    );
  });

  it(
    'what the files left neither role stays so: assistant_turns and the delete of experiment_applies',
    async () => {
      const url = tenantUrl(two);
      const held = () =>
        on(url, async (sql) => {
          const of = async (role: string) =>
            (await reachOf(sql, role)).filter((r) =>
              / on tenant\.(?:assistant_turns|experiment_applies)$/.test(r),
            );
          return { admin: await of('erp_admin'), ops: await of('erp_ops') };
        });
      const verbs = ['INSERT', 'SELECT', 'UPDATE'].map((v) => `${v} on tenant.experiment_applies`);
      expect(await held()).toEqual({ admin: verbs, ops: verbs });
      const dry = await reach(two, '--revoke', 'main', '--dry-run');
      expect(dry.text).not.toContain('assistant_turns');
      expect(await held()).toEqual({ admin: verbs, ops: verbs });
      expect((await reach(two, '--revoke', 'main')).code).toBe(0);
      expect(await held()).toEqual({ admin: [], ops: verbs });
      expect((await reach(two, '--give-back', 'main')).code).toBe(0);
      expect(await held()).toEqual({ admin: verbs, ops: verbs });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'a column main adds to staff."user", before the revoke and between it and the give-back, changes nothing',
    async () => {
      const url = tenantUrl(two);
      const column = (name: string) =>
        on(url, (sql) =>
          sql
            .unsafe(
              `alter table staff."user" add column ${name} text;
               grant select (${name}), update (${name}) on staff."user" to erp_admin`,
            )
            .simple(),
        );
      const staff = () =>
        on(url, async (sql) => [
          await platformRights(sql, 'erp_admin'),
          await platformRights(sql, 'erp_ops'),
        ]);
      const check = async () => (await reach(two, '--check')).out.filter((l) => l.includes('main'));
      const inA = await check();
      try {
        await column('later_a');
        expect(await check()).toEqual(inA);
        let was = await staff();
        expect((await reach(two, '--revoke', 'main')).code).toBe(0);
        expect(await staff()).toEqual(was);
        expect(await check()).toEqual(['env main: B']);
        await column('later_b');
        expect(await check()).toEqual(['env main: B']);
        was = await staff();
        expect((await reach(two, '--give-back', 'main')).code).toBe(0);
        expect(await staff()).toEqual(was);
        expect(await check()).toEqual(inA);
      } finally {
        await on(url, (sql) =>
          sql.unsafe(
            'alter table staff."user" drop column if exists later_a, drop column if exists later_b',
          ),
        );
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'no migrate run changes the state of a database that is no local target, whatever its flags',
    async () => {
      const before = process.env.OPS_REACH_GATE;
      process.env.OPS_REACH_GATE = 'open';
      try {
        for (const options of [{}, { all: true }, { databaseId: 'main' }]) {
          await run(two, options);
          await on(tenantUrl(two), async (sql) => expect(await reachState(sql)).toBe('A'));
        }
      } finally {
        if (before === undefined) delete process.env.OPS_REACH_GATE;
        else process.env.OPS_REACH_GATE = before;
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

it('the command line: one command, its id, and --help with the order', async () => {
  for (const argv of [
    ['--revoke'],
    ['--revoke', 'main', '--give-back', 'main'],
    ['--give-back', 'all'],
    ['--give-back', 'main', '--dry-run'],
    ['--dry-run'],
    ['--revoke', 'postgres://x:secret@host/db'],
  ]) {
    const { code, out, err } = await reach(env, ...argv);
    expect([code, out, err.length], argv.join(' ')).toEqual([1, [], 1]);
    expect(err[0]).not.toContain('secret');
  }
  const { code, text } = await reach({}, '--help');
  expect(code).toBe(0);
  expect(text).toMatch(ORDERED);
  expect(text).toContain('until all databases are in state B');
  expect(text).toContain('a release stops there');
});

describe('a database that only the registry knows', () => {
  let t: TwoRegions | undefined;
  const world = () => {
    if (!t) throw new Error('no world');
    return t;
  };
  beforeAll(async () => {
    t = await twoRegions();
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => t?.drop(), SCRATCH_TIMEOUT_MS);

  /** The operator's environment: the migrator's addresses of `main` alone, and the key ring. */
  const shell = (): Env => {
    const vars = world().stubWithHelpers('eu');
    return {
      MIGRATOR_PLATFORM_DATABASE_URL: vars.MIGRATOR_TENANT_DATABASE_URL ?? '',
      MIGRATOR_TENANT_DATABASE_URL: vars.MIGRATOR_TENANT_DATABASE_URL ?? '',
      DATABASE_SECRET_KEYS: vars.DATABASE_SECRET_KEYS ?? '',
    };
  };
  const evidence = async (id: string) => {
    await seen(shell(), 'erp_ops', 3, id);
    await host(shell(), id === 'na1' ? 'api' : 'cron', { role: 'ops', id });
  };
  const stateOf = async (where: 'eu' | 'na') => {
    const [row] = await world().sql<{ state: string }>(
      where,
      'select state from staff_reach.record',
    );
    return row?.state;
  };

  it(
    '--revoke: without a credential of role ops refused by name, with it done; without the key ring named, the others done',
    async () => {
      await evidence('main');
      await evidence('na1');
      const [kept] = await world().sql<{ sealed: string; key_id: string }>(
        'platform',
        `delete from platform.database_credentials where database_id = 'na1' and role = 'ops'
         returning sealed, key_id`,
      );
      expect(kept).toBeDefined();
      const without = await reach(shell(), '--revoke', 'na1');
      expect(without.code).toBe(1);
      expect(without.text).toContain(
        'env na1: refused: the registry holds no credential of role ops',
      );
      expect(without.text).toContain('pnpm db:databases set-credential --id na1 --role ops');
      expect(without.text).toContain('pnpm db:databases set --id na1 --state active');
      expect(await stateOf('na')).toBe('A');
      await world().sql(
        'platform',
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ('na1', 'ops', $1, $2)`,
        [kept?.sealed, kept?.key_id],
      );

      const { DATABASE_SECRET_KEYS: _, ...keyless } = shell();
      const half = await reach(keyless, '--revoke', 'all');
      expect(half.code).toBe(1);
      expect(half.text).toContain(
        'env na1: refused: its migrator credential does not open with DATABASE_SECRET_KEYS',
      );
      expect([await stateOf('eu'), await stateOf('na')]).toEqual(['B', 'A']);

      const done = await reach(shell(), '--revoke', 'all');
      expect([done.code, done.text]).toEqual([0, expect.stringContaining('env na1: state B now')]);
      expect(await stateOf('na')).toBe('B');
      expect((await reach(shell(), '--give-back', 'na1')).code).toBe(0);
      expect((await reach(shell(), '--give-back', 'main')).code).toBe(0);
      expect([await stateOf('eu'), await stateOf('na')]).toEqual(['A', 'A']);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    '--state and --check read it too: in state A, in state B, and with a credential that does not open',
    async () => {
      expect(await reach(shell(), '--state')).toMatchObject({
        code: 0,
        out: ['env main: A', 'env na1: A'],
      });
      for (const where of ['main', 'na1']) await evidence(where);
      expect((await reach(shell(), '--revoke', 'all')).code).toBe(0);
      expect(await reach(shell(), '--check')).toMatchObject({
        code: 0,
        out: ['env main: B', 'env na1: B'],
      });
      await world().sql('na', 'grant select on lifecycle.settings to erp_admin');
      expect(await reach(shell(), '--check')).toMatchObject({
        code: 1,
        out: [
          'env main: B',
          'env na1: B',
          'env na1: erp_admin still holds SELECT on table lifecycle.settings',
        ],
      });
      const { DATABASE_SECRET_KEYS: _, ...keyless } = shell();
      for (const command of ['--state', '--check']) {
        expect(await reach(keyless, command)).toMatchObject({
          code: 1,
          out: [
            'env main: B',
            'env na1: not read (its migrator credential does not open with DATABASE_SECRET_KEYS)',
          ],
        });
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('a database of the registry that is not in service', () => {
  let t: TwoRegions | undefined;
  beforeAll(async () => {
    t = await twoRegions();
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => t?.drop(), SCRATCH_TIMEOUT_MS);

  it(
    '--revoke all names it, also one that is disabled; one the environment names as well is done',
    async () => {
      if (!t) throw new Error('no world');
      const vars = t.stubWithHelpers('eu');
      const at: Env = {
        MIGRATOR_PLATFORM_DATABASE_URL: vars.MIGRATOR_TENANT_DATABASE_URL ?? '',
        MIGRATOR_TENANT_DATABASE_URL: vars.MIGRATOR_TENANT_DATABASE_URL ?? '',
        DATABASE_SECRET_KEYS: vars.DATABASE_SECRET_KEYS ?? '',
      };
      await seen(at, 'erp_ops', 3);
      await host(at, 'cron', { role: 'ops' });
      for (const state of ['disabled', 'preparing']) {
        await t.sql('platform', `update platform.databases set state = $1 where id = 'na1'`, [
          state,
        ]);
        const all = await reach(at, '--revoke', 'all', '--dry-run');
        expect([all.code, all.out.filter((l) => l.startsWith('env na1: '))]).toEqual([
          0,
          [
            `env na1: left out (shared, ${state}): no host works there; revoke it once it is in service`,
          ],
        ]);
      }
      // A host that has its address works there, whatever the registry says of it.
      const named = {
        ...at,
        DISPATCH_TENANT_DATABASE_URL: vars.DISPATCH_TENANT_DATABASE_URL ?? '',
        DISPATCH_TENANT_DATABASE_URL_NA1: vars.DISPATCH_TENANT_DATABASE_URL_NA1 ?? '',
      };
      await seen(at, 'erp_ops', 3, 'na1');
      await host(at, 'api', { role: 'ops', id: 'na1' });
      const all = await reach(named, '--revoke', 'all', '--dry-run');
      expect([all.code, all.text]).toEqual([
        0,
        expect.stringContaining('env na1: --revoke would pass'),
      ]);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('what a run in state B says of the files that name erp_admin', () => {
  it(
    "main's files as they are, in a database that lacks them: no line, for none of them is true at the end",
    async () => {
      // The files of main that came after the track's own, and what of the track stands behind them.
      const LATE = /^(?:3002|3816|4322|4328|45[0-3]\d|458[1-7]|4610|4699)_/;
      const db = await own().empty('rv_late');
      await some(db, (name) => !LATE.test(name));
      await on(tenantUrl(db), (sql) => flipToOps(sql, 'main'));
      const { applied, lines } = await some(db, () => true);
      for (const name of ['3002_', '4322_', '4502_', '4504_', '4587_', '4610_', '4699_']) {
        expect(applied.some((file) => file.startsWith(name))).toBe(true);
      }
      expect(lines.filter((line) => line.includes('names erp_admin'))).toEqual([]);
      await on(tenantUrl(db), async (sql) => expect(await cleanState(sql)).toBe('B'));
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'each thing that is true is said: a right erp_ops keeps, a text that does not show it, code in force',
    async () => {
      const db = await inState('B');
      const { mkdtempSync, writeFileSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const dir = mkdtempSync(join(tmpdir(), 'erp-t12h-named-'));
      const asks = (name: string, body: string) =>
        `create function tenant_fn.${name}() returns boolean language sql as $$ select ${body} $$;`;
      const TAKEN = 'what the file takes from erp_admin was not taken from erp_ops';
      const UNREAD =
        'its text does not show what it takes from erp_admin; erp_ops may hold it still';
      const ASKS =
        'it takes nothing from erp_admin, but code of it that asks what erp_admin may do finds no right';
      const WHO = 'code of it asks whether erp_admin is at work, and here erp_ops is';
      /** The same things written in other ways: each was silent, or said for every file of the run. */
      const OTHER_WAYS: Record<string, [sql: string, says: string | null]> = {
        '9710_no_schema.sql': [
          `create table tenant.n_d (tenant_id uuid primary key, "position" int, b int);
           set local search_path = tenant; revoke update on n_d from erp_admin;`,
          UNREAD,
        ],
        '9711_keyword.sql': [
          `grant references (position) on tenant.n_d to erp_ops;
           revoke references (position) on tenant.n_d from erp_admin;`,
          TAKEN,
        ],
        '9712_all_of_columns.sql': ['revoke all (b) on tenant.n_d from erp_admin;', TAKEN],
        '9713_argument_names.sql': [
          `create function tenant_fn.n_args(p_id uuid) returns int language sql as 'select 1';
           grant execute on function tenant_fn.n_args(uuid) to erp_ops;
           revoke all on function tenant_fn.n_args(p_id uuid) from erp_admin;`,
          UNREAD,
        ],
        '9714_type.sql': [
          `create type tenant.n_kind as enum ('a'); revoke usage on type tenant.n_kind from erp_admin;`,
          UNREAD,
        ],
        '9715_granted_by.sql': [
          'revoke update on tenant.n_d from erp_admin granted by current_user;',
          TAKEN,
        ],
        '9716_given_with_option.sql': [
          `create table tenant.n_e (tenant_id uuid primary key, b int);
           revoke update (b) on tenant.n_e from erp_admin;
           grant update on "tenant"."n_e" to erp_admin with grant option;`,
          null,
        ],
        '9717_function_without_schema.sql': [
          `set local search_path = tenant_fn;
           ${asks('n_bare', `has_schema_privilege('erp_admin', 'tenant', 'USAGE')`).replace('tenant_fn.', '')}`,
          ASKS,
        ],
        '9718_atomic.sql': [
          `create function tenant_fn.n_atomic() returns boolean
             return has_schema_privilege('erp_admin', 'tenant', 'USAGE');`,
          ASKS,
        ],
        '9719_view.sql': [
          `create view tenant.n_view as select current_user = 'erp_admin' as is_admin;`,
          WHO,
        ],
        '9720_trigger.sql': [
          `create function tenant_fn.n_stop() returns trigger language plpgsql as
             $$ begin return null; end $$;
           create trigger n_stop before update of b on tenant.n_e for each row
             when (current_user = 'erp_admin') execute function tenant_fn.n_stop();`,
          WHO,
        ],
        '9721_check.sql': [
          `alter table tenant.n_e add constraint n_who check (current_user <> 'erp_admin');`,
          WHO,
        ],
        '9722_grants_on_it.sql': ['grant select on tenant.n_e to erp_admin;', null],
      };
      const FILES: Record<string, [sql: string, says: string | null]> = {
        '9700_given_again.sql': [
          `create table tenant.n_a (tenant_id uuid primary key);
           revoke all on tenant.n_a from public, erp_admin;
           grant select, insert, update, delete on tenant.n_a to erp_admin`,
          null,
        ],
        '9701_takes.sql': [
          `create table tenant.n_b (tenant_id uuid primary key);
           revoke all on table tenant.n_b from erp_admin; grant select on tenant.n_b to erp_admin;`,
          'what the file takes from erp_admin was not taken from erp_ops',
        ],
        '9702_taken_later.sql': [
          `create table tenant.n_c (tenant_id uuid primary key);
           revoke delete on tenant.n_c from erp_admin;`,
          null,
        ],
        '9703_dynamic.sql': [
          `do $$ declare r name := 'erp_admin'; begin
             execute format('revoke delete on tenant.n_b from %I', r); end $$;`,
          'its text does not show what it takes from erp_admin; erp_ops may hold it still',
        ],
        '9704_narrows_c.sql': [
          `do $$ begin execute format('revoke delete on tenant.n_c from %I',
             staff_reach.staff_role()); end $$; grant select on tenant.n_c to erp_admin;`,
          null,
        ],
        '9705_asks.sql': [
          asks('n_asks', `has_table_privilege('erp_admin', 'tenant.n_b', 'SELECT')`),
          'it takes nothing from erp_admin, but code of it that asks what erp_admin may do finds no right',
        ],
        '9706_who.sql': [
          asks('n_who', `current_user = 'erp_admin'`),
          'code of it asks whether erp_admin is at work, and here erp_ops is',
        ],
        '9707_replaced.sql': [asks('n_replaced', `current_user = 'erp_admin'`), null],
        '9708_replaces.sql': [
          asks('n_replaced', `current_user in ('erp_admin', 'erp_ops')`).replace(
            'create function',
            'create or replace function',
          ),
          null,
        ],
        ...OTHER_WAYS,
      };
      const extraFiles = Object.entries(FILES).map(([name, [sql]]) => {
        writeFileSync(join(dir, name), sql);
        return { kind: 'tenant' as const, path: join(dir, name) };
      });
      const { lines } = await run(db.env, { extraFiles });
      expect(lines.filter((line) => line.includes('names erp_admin'))).toEqual(
        Object.entries(FILES).flatMap(([name, [, says]]) =>
          says === null
            ? []
            : [`migrate: tenant/${name} names erp_admin, and ${db.name} is in state B: ${says}`],
        ),
      );
      await on(tenantUrl(db.env), (sql) => giveBack(sql, 'main'));
    },
    SCRATCH_TIMEOUT_MS,
  );
});
