// pruneFakeInbox removes the messages and the idempotency markers of earlier runs, and nothing
// a run in progress still needs.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  createFromScratchTemplate,
  pollUntil,
  scratchTemplateName,
} from '../../packages/db/src/testing.ts';
import { emailProvider } from '../../packages/server/src/adapters/email-provider.ts';
import {
  buildScratchTemplate,
  compactGrownDatabases,
  deleteOldRows,
  deleteStaleTestTenants,
  holdTestDatabases,
  logsTestFlag,
  onceForAllProjects,
  pruneFakeInbox,
  runTogether,
  SETUP_COMPACT,
  SETUP_DELETE,
  setLogsFlagOf,
} from './global-setup.mjs';
import { literal, lockedSql, psql, TEST_LOCKS } from './lib.mjs';
import { SETUP_OLD_ROWS } from './prune-test-tenants.mjs';

const saved = { key: process.env.RESEND_API_KEY, inbox: process.env.FAKE_INBOX_DIR };
const dirs: string[] = [];
afterEach(async () => {
  for (const [name, value] of [
    ['RESEND_API_KEY', saved.key],
    ['FAKE_INBOX_DIR', saved.inbox],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function inbox(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'inbox-global-setup-'));
  dirs.push(dir);
  return dir;
}

/** Sets the last write of every file of `dir` to `minutes` ago. */
async function age(dir: string, minutes: number): Promise<void> {
  const then = new Date(Date.now() - minutes * 60_000);
  for (const name of await readdir(dir)) await utimes(join(dir, name), then, then);
}

const message = (idempotencyKey: string) => ({
  from: 'platform@example.test',
  to: 'someone@example.test',
  subject: 'Hello',
  html: '<p>Hi</p>',
  text: 'Hi',
  headers: {},
  idempotencyKey,
  tags: {},
});

describe('runTogether', () => {
  const node = (script: string): [string, string[]] => [process.execPath, ['-e', script]];

  it('runs the commands at the same time, waits for all and names each one that failed', async () => {
    const dir = await inbox();
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
      written.push(String(text));
      return true;
    });
    // The first ends only once the second has written its file: one after the other would not end.
    const file = JSON.stringify(join(dir, 'second'));
    const first = `const fs = require('node:fs');
      const t = setInterval(() => {
        if (fs.existsSync(${file})) { console.log('first'); clearInterval(t); }
      }, 20);`;
    const second = `require('node:fs').writeFileSync(${file}, ''); console.log('second')`;
    try {
      await runTogether([node(first), node(second)]);
      expect(written.join('')).toBe('first\nsecond\n');
      const failing = node(`console.error('why'); process.exit(3)`);
      await expect(runTogether([failing, node(second)])).rejects.toThrow(
        /process\.exit\(3\) failed$/,
      );
      expect(written.join('')).toBe('first\nsecond\nwhy\nsecond\n');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('pruneFakeInbox', () => {
  it('removes the messages and the idempotency markers of earlier runs', async () => {
    const dir = await inbox();
    delete process.env.RESEND_API_KEY;
    process.env.FAKE_INBOX_DIR = dir;
    await emailProvider().send(message('key-old-1'));
    await emailProvider().send(message('key-old-2'));
    expect((await readdir(dir)).filter((n) => n.endsWith('.json'))).toHaveLength(2);
    expect(await readdir(join(dir, '.keys'))).toHaveLength(2);
    await age(join(dir, '.keys'), 6);
    await age(dir, 6);

    pruneFakeInbox(5, dir);

    expect(await readdir(dir)).toEqual(['.keys']);
    expect(await readdir(join(dir, '.keys'))).toEqual([]);
  });

  it('keeps what a run in progress wrote: a repeated key is still sent once', async () => {
    const dir = await inbox();
    delete process.env.RESEND_API_KEY;
    process.env.FAKE_INBOX_DIR = dir;
    const first = await emailProvider().send(message('key-new'));

    pruneFakeInbox(5, dir);

    expect((await readdir(dir)).filter((n) => n.endsWith('.json'))).toHaveLength(1);
    expect(await readdir(join(dir, '.keys'))).toHaveLength(1);
    expect(await emailProvider().send(message('key-new'))).toEqual({ ...first, repeated: true });
    expect((await readdir(dir)).filter((n) => n.endsWith('.json'))).toHaveLength(1);
  });

  it('leaves other files of the inbox alone and takes a missing folder as empty', async () => {
    const dir = await inbox();
    await mkdir(join(dir, 'other'));
    await writeFile(join(dir, 'notes.txt'), 'kept', 'utf8');
    await age(dir, 60);

    pruneFakeInbox(5, dir);
    pruneFakeInbox(5, join(dir, 'missing'));

    expect((await readdir(dir)).sort()).toEqual(['notes.txt', 'other']);
    expect(existsSync(join(dir, 'missing'))).toBe(false);
  });

  it("removes a message's temporary left by a stopped send, once it is old", async () => {
    const dir = await inbox();
    await writeFile(join(dir, '.1-old.json.tmp'), '{"to"', 'utf8');
    await age(dir, 6);
    await writeFile(join(dir, '.2-new.json.tmp'), '{"to"', 'utf8');

    pruneFakeInbox(5, dir);

    expect(await readdir(dir)).toEqual(['.2-new.json.tmp']);
  });
});

describe('the delete of stale test tenants in the setup', () => {
  it('uses the long cutoffs and a time limit of at most 60 seconds', () => {
    expect(SETUP_DELETE.closedMinutes).toBe(60);
    expect(SETUP_DELETE.createdMinutes).toBe(120);
    expect(SETUP_DELETE.timeLimitMs).toBeGreaterThan(0);
    expect(SETUP_DELETE.timeLimitMs).toBeLessThanOrEqual(60_000);
  });

  it('is logged and returns 0 when the guard refuses, never failing the run', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const saved = process.env.PGSERVICE;
    process.env.PGSERVICE = 'production';
    try {
      expect(await deleteStaleTestTenants()).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.PGSERVICE;
      else process.env.PGSERVICE = saved;
      const message = String(warn.mock.calls[0]?.[0]);
      warn.mockRestore();
      expect(message).toContain('prune-test-tenants: refused');
    }
  });
});

describe('the delete of old rows in the setup', () => {
  it('reaches back past the longest run of the suite, within a short time limit, and never waits', () => {
    expect(SETUP_OLD_ROWS.olderThanMinutes).toBeGreaterThanOrEqual(60);
    expect(SETUP_OLD_ROWS.timeLimitMs).toBeGreaterThan(0);
    expect(SETUP_OLD_ROWS.timeLimitMs).toBeLessThanOrEqual(10_000);
    expect(SETUP_OLD_ROWS.wait).toBe(false);
  });

  it('is logged and returns 0 when the guard refuses, never failing the run', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const saved = process.env.PGSERVICE;
    process.env.PGSERVICE = 'production';
    try {
      expect(await deleteOldRows()).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.PGSERVICE;
      else process.env.PGSERVICE = saved;
      const message = String(warn.mock.calls[0]?.[0]);
      warn.mockRestore();
      expect(message).toContain('prune-test-tenants: refused');
    }
  });
});

describe('the setup runs once for every project of a process', () => {
  it('runs the work once, gives every project the same values, and ends with the last teardown', async () => {
    let runs = 0;
    const key = Symbol('test-setup');
    const setup = onceForAllProjects(async () => {
      runs += 1;
      return { staleTenantsClosed: 3, staleTenantsDeleted: 2 };
    }, key);
    const provided: Record<string, unknown>[] = [{}, {}];
    const project = (n: number) => ({
      provide: (name: string, value: unknown) => {
        (provided[n] as Record<string, unknown>)[name] = value;
      },
    });
    const [endA, endB] = await Promise.all([setup(project(0)), setup(project(1))]);
    expect(runs).toBe(1);
    expect(provided).toEqual([
      { staleTenantsClosed: 3, staleTenantsDeleted: 2 },
      { staleTenantsClosed: 3, staleTenantsDeleted: 2 },
    ]);
    endA();
    expect((globalThis as Record<symbol, unknown>)[key]).toBeDefined();
    endB();
    expect((globalThis as Record<symbol, unknown>)[key]).toBeUndefined();
    // A later run in the same process (watch mode) does the work again.
    const endC = await setup(project(0));
    expect(runs).toBe(2);
    await endC();
  });

  it('ends what the work left open once, with the last teardown', async () => {
    // Each project loads the file on its own: the end of the load that did the work is called.
    const ended: string[] = [];
    const key = Symbol('test-setup-end');
    const load = (name: string) =>
      onceForAllProjects(
        async () => ({}),
        key,
        async () => {
          ended.push(name);
        },
      );
    const project = { provide: () => {} };
    const endA = await load('a')(project);
    const endB = await load('b')(project);
    await endA();
    expect(ended).toEqual([]);
    await endB();
    expect(ended).toEqual(['a']);
  });
});

// The compaction works on scratch databases here; the shared ones are in use by this run.
describe('the cure of a grown test database', () => {
  const made: string[] = [];
  const held: Awaited<ReturnType<typeof holdTestDatabases>>[] = [];
  afterEach(async () => {
    for (const h of held.splice(0)) await h.release();
    for (const db of made.splice(0)) psql(`drop database if exists "${db}" with (force)`);
  });
  const hold = async (db: string) => {
    const h = await holdTestDatabases(db);
    held.push(h);
    return h;
  };
  /** A database with two tables that lost nearly all of their rows, and one that kept them. */
  const grown = (): string => {
    const db = `erp_t06_grown_${randomBytes(3).toString('hex')}`;
    made.push(db);
    psql(`create database "${db}" owner erp_migrator`);
    for (const table of ['bloat_a', 'bloat_b', 'in_use']) {
      psql(`create table ${table} (id int primary key, x text default 'some text of a row')`, {
        db,
      });
      psql(`insert into ${table} select g from generate_series(1, 60000) g`, { db });
    }
    for (const table of ['bloat_a', 'bloat_b'])
      psql(`delete from ${table} where id < 59990`, { db });
    psql('analyze', { db });
    return db;
  };
  const size = (db: string) => Number(psql(`select pg_database_size(${literal(db)})`));
  const pages = (db: string, table: string) =>
    psql(`select pg_relation_filenode('${table}') || ':' || count(*) from ${table}`, { db });
  const options = (db: string) => ({ databases: [db], thresholdMb: 10, relationMb: 1 });

  it('has a threshold above what one run leaves and at most 20 seconds, and never queues long', () => {
    expect(SETUP_COMPACT.thresholdMb).toBeGreaterThanOrEqual(400);
    expect(SETUP_COMPACT.timeLimitMs).toBeLessThanOrEqual(20_000);
    expect(SETUP_COMPACT.lockTimeoutMs).toBeLessThanOrEqual(1000);
  });

  it('compacts a database above the threshold: the mostly empty tables, with every row kept', async () => {
    const db = grown();
    const h = await hold(db);
    const before = size(db);
    const used = pages(db, 'in_use');
    const { compacted, skipped } = await h.compact(options(db));
    expect(skipped).toBeNull();
    expect(compacted.map((c) => c.database)).toEqual([db]);
    expect(size(db)).toBeLessThan(before - 5 * 1048576);
    expect(psql('select count(*) from bloat_a', { db })).toBe('11');
    expect(psql('select count(*) from bloat_b', { db })).toBe('11');
    // a table that is large with rows in use is not rewritten, and nothing is left to do
    expect(pages(db, 'in_use')).toBe(used);
    expect((await h.compact({ ...options(db), thresholdMb: 1 })).compacted).toEqual([]);
  });

  it('leaves a database below the threshold alone', async () => {
    const db = grown();
    const h = await hold(db);
    const before = pages(db, 'bloat_a');
    expect(await h.compact({ ...options(db), thresholdMb: 500 })).toMatchObject({
      compacted: [],
      skipped: null,
    });
    expect(pages(db, 'bloat_a')).toBe(before);
  });

  it('leaves a database in use alone, and does not wait for it: a connection, a run or a delete', async () => {
    const db = grown();
    const h = await hold(db);
    const before = pages(db, 'bloat_a');
    // another run, from its setup to its end
    const other = await hold(db);
    expect(await h.compact(options(db))).toMatchObject({ compacted: [], skipped: 'busy' });
    await other.release();
    // any other connection, and a delete of test tenants
    const url = new URL(process.env.MIGRATOR_PLATFORM_DATABASE_URL as string);
    url.pathname = `/${db}`;
    const sql = postgres(url.toString(), { max: 1 });
    try {
      await sql`select 1`;
      expect(await h.compact(options(db))).toMatchObject({ compacted: [], skipped: 'in use' });
      await sql`select pg_advisory_lock(${TEST_LOCKS.namespace}::int, ${TEST_LOCKS.delete}::int)`;
      expect(await h.compact(options(db))).toMatchObject({ compacted: [], skipped: 'busy' });
    } finally {
      await sql.end();
    }
    expect(pages(db, 'bloat_a')).toBe(before);
    // the attempts left no lock behind
    expect(
      psql(`select count(*) from pg_locks where locktype = 'advisory' and mode = 'ExclusiveLock'
      and database = (select oid from pg_database where datname = ${literal(db)})`),
    ).toBe('0');
  });

  it('makes a run that starts meanwhile wait in its setup, until the compaction is over', async () => {
    const db = grown();
    const url = new URL(process.env.MIGRATOR_PLATFORM_DATABASE_URL as string);
    url.pathname = `/${db}`;
    const compacting = postgres(url.toString(), { max: 1 });
    let started = false;
    let next: Promise<void> | undefined;
    try {
      await compacting`select pg_advisory_lock(${TEST_LOCKS.namespace}::int, ${TEST_LOCKS.run}::int)`;
      next = hold(db).then(() => {
        started = true;
      });
      await pollUntil(
        () =>
          psql(`select count(*) from pg_stat_activity where datname = ${literal(db)}
                 and wait_event_type = 'Lock' and wait_event = 'advisory'`) === '1',
      );
      expect(started).toBe(false);
    } finally {
      await compacting.end();
    }
    await next;
    expect(started).toBe(true);
  });

  it('goes on past a table that fails, and stops at its time limit', async () => {
    const db = grown();
    // `vacuum full` builds the index again, which now fails
    psql('create function gives(int) returns int language sql immutable as $$ select $1 $$', {
      db,
    });
    psql('create index on bloat_a (public.gives(id))', { db });
    psql(
      `create or replace function gives(int) returns int language plpgsql immutable
        as $$ begin raise exception 'no more'; end $$`,
      { db },
    );
    const h = await hold(db);
    const failed: string[] = [];
    const before = pages(db, 'bloat_b');
    // no time: nothing is touched
    let now = 0;
    const clock = () => {
      now += 1000;
      return now;
    };
    expect(await h.compact({ ...options(db), timeLimitMs: 500, clock })).toMatchObject({
      compacted: [],
    });
    expect(pages(db, 'bloat_b')).toBe(before);
    const { compacted } = await h.compact({
      ...options(db),
      onError: (relation: string, error: Error) => failed.push(`${relation}: ${error.message}`),
    });
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatch(/^bloat_a: .*no more/);
    expect(compacted).toHaveLength(1);
    expect(pages(db, 'bloat_b')).not.toBe(before);
  });

  it('refuses what is not local, and a refusal or a failure is logged and never fails the run', async () => {
    const db = grown();
    const h = await hold(db);
    const before = pages(db, 'bloat_a');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const saved = process.env.PGSERVICE;
    try {
      process.env.PGSERVICE = 'production';
      expect(await compactGrownDatabases(h, options(db))).toBe(0);
      await expect(holdTestDatabases(db)).rejects.toThrow('prune-test-tenants: refused');
      if (saved === undefined) delete process.env.PGSERVICE;
      else process.env.PGSERVICE = saved;
      expect(await compactGrownDatabases(h, options(`${db}_missing`))).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.PGSERVICE;
      else process.env.PGSERVICE = saved;
    }
    const messages = warn.mock.calls.map((c) => String(c[0]));
    warn.mockRestore();
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('prune-test-tenants: refused');
    expect(messages[1]).toMatch(/not compacted: .*does not exist/);
    expect(pages(db, 'bloat_a')).toBe(before);
  });

  it('holds one connection for the length of the run, and none after its release', async () => {
    const db = grown();
    const h = await hold(db);
    const open = () =>
      psql(`select string_agg(application_name, ',') from pg_stat_activity
             where datname = ${literal(db)} and backend_type = 'client backend'`);
    expect(open()).toBe('erp test run');
    await h.release();
    expect(await pollUntil(() => open() === '')).toBe(true);
  });
});

describe('the moved target in the setup', () => {
  it('was migrated by the setup of this run, both databases, with the files of the test database', () => {
    const applied = (db: string, kind: string) =>
      psql(`select name from meta.schema_migrations where kind = ${literal(kind)} order by name`, {
        db,
      });
    const split = process.env.ERP_TEST_ENV === 'split';
    expect(applied('erp_moved_platform', 'platform')).toBe(
      applied(split ? 'erp_test_platform' : 'erp_test', 'platform'),
    );
    expect(applied('erp_moved_tenant', 'tenant')).toBe(
      applied(split ? 'erp_test_tenant' : 'erp_test', 'tenant'),
    );
    expect(applied('erp_moved_tenant', 'tenant').split('\n').length).toBeGreaterThan(20);
  });
});

describe('lockedSql', () => {
  it('takes the transaction lock of its kind before the statement, and knows only its kinds', () => {
    expect(lockedSql('prune', 'select 1')).toBe(
      `select pg_advisory_xact_lock(${TEST_LOCKS.namespace}, ${TEST_LOCKS.prune});\nselect 1`,
    );
    expect(
      new Set([TEST_LOCKS.delete, TEST_LOCKS.prune, TEST_LOCKS.template, TEST_LOCKS.run]).size,
    ).toBe(4);
    expect(() => lockedSql('other', 'select 1')).toThrow(/unknown test lock/);
    expect(psql(lockedSql('prune', 'select 41 + 1'))).toBe('42');
  });
});

describe('the scratch template', () => {
  const name = scratchTemplateName();
  const exists = (db: string) =>
    psql(`select count(*) from pg_database where datname = ${literal(db)}`) === '1';
  const made: string[] = [];
  afterAll(() => {
    for (const db of made) psql(`drop database if exists "${db}" with (force)`);
  });

  it('was built by the setup of this run: named by the migrations, closed to connections', () => {
    expect(name).toMatch(/^erp_tpl_[0-9a-f]{16}$/);
    expect(scratchTemplateName()).toBe(name);
    expect(psql(`select datallowconn from pg_database where datname = ${literal(name)}`)).toBe('f');
  });

  it('is kept by a second build, which drops the templates of other migrations only', async () => {
    const oid = psql(`select oid from pg_database where datname = ${literal(name)}`);
    const stale = 'erp_tpl_00000000000000ff';
    const other = `erp_tplx_keep_${randomBytes(3).toString('hex')}`;
    made.push(stale, other);
    psql(`drop database if exists "${stale}"`);
    psql(`create database "${stale}"`);
    psql(`create database "${other}"`);
    expect(await buildScratchTemplate()).toBe(name);
    expect(psql(`select oid from pg_database where datname = ${literal(name)}`)).toBe(oid);
    expect(exists(stale)).toBe(false);
    expect(exists(other)).toBe(true);
  });

  it('gives a copy with every migration of the test database and the privileges of the template', () => {
    const copy = `erp_t04_tplcopy_${randomBytes(3).toString('hex')}`;
    made.push(copy);
    expect(createFromScratchTemplate(copy, (sql) => psql(sql))).toBe(true);
    const applied = (db: string, kind: string) =>
      psql(
        `select name, checksum from meta.schema_migrations where kind = ${literal(kind)} order by name`,
        { db },
      );
    // The databases the setup of this run migrated: one, or a platform and a tenant database.
    const split = process.env.ERP_TEST_ENV === 'split';
    expect(applied(copy, 'platform')).toBe(
      applied(split ? 'erp_test_platform' : 'erp_test', 'platform'),
    );
    expect(applied(copy, 'tenant')).toBe(applied(split ? 'erp_test_tenant' : 'erp_test', 'tenant'));
    expect(applied(copy, 'tenant').split('\n').length).toBeGreaterThan(20);
    const acl = (db: string) =>
      psql(`select datacl::text from pg_database where datname = ${literal(db)}`);
    expect(acl(copy)).toBe(acl(name));
    expect(acl(copy)).not.toBe('');
    expect(
      psql(`select pg_get_userbyid(datdba) from pg_database where datname = ${literal(copy)}`),
    ).toBe('erp_migrator');
    expect(psql(`select datallowconn from pg_database where datname = ${literal(copy)}`)).toBe('t');
  });

  it('answers false and creates nothing when the template does not exist', () => {
    const copy = `erp_t04_tplnone_${randomBytes(3).toString('hex')}`;
    made.push(copy);
    expect(createFromScratchTemplate(copy, (sql) => psql(sql), 'erp_tpl_ffffffffffffffff')).toBe(
      false,
    );
    expect(exists(copy)).toBe(false);
  });
});

// T11AS03: the flag `logs` of the shared test databases follows `LOGS_TEST_FLAG` (default
// `legacy`), as `storage.defaults` follows `RECORDS_TEST_LAYOUT`; tried on copies, never on the
// shared databases.
describe('the logs flag of the test databases', () => {
  const made: string[] = [];
  afterAll(() => {
    for (const db of made) psql(`drop database if exists "${db}" with (force)`);
  });
  const flagOf = (db: string) =>
    psql(`select value from lifecycle.settings where key = 'logs'`, { db });

  it('is LOGS_TEST_FLAG, legacy by default, and refuses any other value', () => {
    expect(logsTestFlag({})).toBe('legacy');
    expect(logsTestFlag({ LOGS_TEST_FLAG: '' })).toBe('legacy');
    expect(logsTestFlag({ LOGS_TEST_FLAG: 'legacy' })).toBe('legacy');
    expect(logsTestFlag({ LOGS_TEST_FLAG: 'v2' })).toBe('v2');
    expect(() => logsTestFlag({ LOGS_TEST_FLAG: 'V2' })).toThrow(/LOGS_TEST_FLAG/);
    // The setup of this run gave the shared database the run's flag.
    const shared = process.env.ERP_TEST_ENV === 'split' ? 'erp_test_tenant' : 'erp_test';
    expect(flagOf(shared)).toBe(logsTestFlag());
  });

  it('is the run flag in a copy of the scratch template, is set on a migrated database and left alone on one without lifecycle.settings', () => {
    const copy = `erp_t11a_logsflag_${randomBytes(3).toString('hex')}`;
    made.push(copy);
    expect(createFromScratchTemplate(copy, (sql) => psql(sql))).toBe(true);
    // A copy of the run's template writes as the shared databases do.
    expect(flagOf(copy)).toBe(logsTestFlag());
    for (const value of ['legacy', 'v2', 'v2', 'legacy']) {
      setLogsFlagOf(copy, value);
      expect(flagOf(copy)).toBe(value);
    }
    expect(psql(`select count(*) from lifecycle.settings`, { db: copy })).toBe('1');
    expect(() => setLogsFlagOf(copy, 'v3')).toThrow(/unknown logs flag/);
    const empty = `erp_t11a_logsnone_${randomBytes(3).toString('hex')}`;
    made.push(empty);
    psql(`create database "${empty}"`);
    setLogsFlagOf(empty, 'v2');
    expect(psql(`select to_regclass('lifecycle.settings') is null`, { db: empty })).toBe('t');
  });
});
