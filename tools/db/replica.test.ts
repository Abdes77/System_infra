// TS9AS04 review: the pure parts of `pnpm db:replica` / `pnpm test:replica` that need no standby.
// Exit 3 is only for a refusal of the tool itself (runuser, pg_basebackup, pg_ctl start); the
// tool's own errors are failures. The standby's configuration and URL follow the brief.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { dropDatabase, psql } from './lib.mjs';
import {
  APPLICATION_NAME,
  assertLocalServer,
  commitsOn,
  finish,
  NOT_RUNNING,
  ownCommitSetting,
  PORT,
  passOn,
  RUNNING,
  refusalOf,
  run,
  runInOrder,
  standbyConf,
  standbyUrl,
  TEST_FILES,
  testDatabase,
} from './replica.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const result = (over: Record<string, unknown>) => ({
  code: 1,
  signal: null,
  stdout: '',
  stderr: '',
  error: null,
  ...over,
});

describe('refusalOf: exit 3 only for a denial of the tool itself', () => {
  it('is a refusal when the tool cannot be executed or is killed by the system call filter', () => {
    const eacces = Object.assign(new Error('spawn runuser EACCES'), { code: 'EACCES' });
    const eperm = Object.assign(new Error('spawn runuser EPERM'), { code: 'EPERM' });
    expect(refusalOf('pg_basebackup', result({ code: null, error: eacces }))).toBe(
      'pg_basebackup: spawn runuser EACCES',
    );
    expect(refusalOf('pg_basebackup', result({ code: null, error: eperm }))).toContain('EPERM');
    expect(refusalOf('pg_ctl start', result({ code: null, signal: 'SIGSYS' }))).toBe(
      'pg_ctl start: killed by SIGSYS',
    );
    const denied = 'runuser: cannot set groups: Operation not permitted';
    expect(refusalOf('pg_basebackup', result({ stderr: `${denied}\n` }))).toBe(denied);
  });

  it("is no refusal for the tool's own errors, a missing program or a timeout", () => {
    // pg_basebackup's own permission error on a folder is a configuration to repair.
    const own =
      'pg_basebackup: error: could not create directory "/x": Permission denied\nrunuser: exited';
    expect(refusalOf('pg_basebackup', result({ stderr: own }))).toBeNull();
    const enoent = Object.assign(new Error('spawn pg_ctl ENOENT'), { code: 'ENOENT' });
    expect(refusalOf('pg_ctl start', result({ code: null, error: enoent }))).toBeNull();
    expect(
      refusalOf('pg_ctl start', result({ stderr: 'pg_ctl: server did not start in time' })),
    ).toBeNull();
    expect(refusalOf('pg_basebackup', result({ code: null, signal: 'SIGINT' }))).toBeNull();
    expect(refusalOf('pg_basebackup', result({ code: 0 }))).toBeNull();
  });
});

describe('a signal passed on to a child process', () => {
  it('ends what the child started as well, as the log streamer of pg_basebackup', async () => {
    // The started one keeps the output open: left behind, it would hold up `run` for its 60 s.
    const child = run('sh', ['-c', 'sleep 60 & exec sleep 60'], { group: true });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const sent = Date.now();
    passOn('SIGTERM');
    expect((await child).signal).toBe('SIGTERM');
    expect(Date.now() - sent).toBeLessThan(5_000);
    passOn('SIGTERM'); // nothing runs: nothing happens
  });
});

describe('the files of pnpm test:replica', () => {
  const PROMOTES = 'packages/db/test/reporting.replica.test.ts';

  it('are there, the one that promotes the standby last', () => {
    expect(TEST_FILES).toContain('packages/server/test/reports/export.replica.test.ts');
    expect(TEST_FILES.at(-1)).toBe(PROMOTES);
    expect(TEST_FILES.filter((file) => file === PROMOTES)).toHaveLength(1);
    for (const file of TEST_FILES) expect(existsSync(file), file).toBe(true);
    expect(readFileSync(PROMOTES, 'utf8')).toContain('pg_promote(');
  });

  it('run one after the other, all of them, and fail when either fails', async () => {
    const runs = async (codes: Record<string, number>) => {
      const seen: string[] = [];
      let running = 0;
      const code = await runInOrder(['first', 'last'], async (file: string) => {
        expect(running++).toBe(0);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        seen.push(file);
        return codes[file] ?? 0;
      });
      expect(seen).toEqual(['first', 'last']);
      return code;
    };
    expect(await runs({})).toBe(0);
    expect(await runs({ first: 1 })).toBe(1);
    expect(await runs({ last: 2 })).toBe(2);
    expect(await runs({ first: 130, last: 1 })).toBe(130);
  });
});

describe('the standby', () => {
  it('prints exactly the two status lines of the brief', () => {
    expect(PORT).toBe(5434);
    expect(RUNNING).toBe('replica: running on port 5434 (in recovery)');
    expect(NOT_RUNNING).toBe('replica: not running');
  });

  it('gets its own postgresql.conf: port 5434, hot standby, the cluster hba and ident files', () => {
    const conf = standbyConf(
      {
        hba_file: '/etc/postgresql/16/main/pg_hba.conf',
        ident_file: "/etc/postgresql/16/main/pg_ident's.conf",
        max_connections: '200',
        max_worker_processes: '8',
        max_wal_senders: '10',
        max_prepared_transactions: '0',
        max_locks_per_transaction: '64',
      },
      '/repo/.tmp/replica',
    );
    const lines = conf.trim().split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'port = 5434',
        "listen_addresses = 'localhost'",
        "unix_socket_directories = '/repo/.tmp/replica'",
        'hot_standby = on',
        "hba_file = '/etc/postgresql/16/main/pg_hba.conf'",
        "ident_file = '/etc/postgresql/16/main/pg_ident''s.conf'",
        'max_connections = 200',
        'max_locks_per_transaction = 64',
        "log_directory = 'log'",
      ]),
    );
  });

  const dir = mkdtempSync(join(tmpdir(), 'replica-test-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("builds its URL from .env.test's erp_client URL: port 5434, application_name erp_reporting", () => {
    const env = join(dir, '.env.test');
    writeFileSync(
      env,
      'PLATFORM_DATABASE_URL=postgres://erp_admin:a@localhost:5432/erp_test_platform\n' +
        'CLIENT_TENANT_DATABASE_URL=postgres://erp_client:pw@localhost:5432/erp_test_tenant?sslmode=disable\n',
    );
    const url = new URL(standbyUrl(env));
    expect(url.username).toBe('erp_client');
    expect(url.hostname).toBe('localhost');
    expect(url.port).toBe('5434');
    expect(url.pathname).toBe('/erp_test_tenant');
    expect(url.searchParams.get('sslmode')).toBe('disable');
    expect(url.searchParams.get('application_name')).toBe(APPLICATION_NAME);
    expect(APPLICATION_NAME).toBe('erp_reporting');
  });

  it('fails when .env.test has no erp_client URL', () => {
    const env = join(dir, 'empty.env');
    writeFileSync(env, 'OTHER=1\n');
    expect(() => standbyUrl(env)).toThrow(/CLIENT_TENANT_DATABASE_URL/);
  });
});

describe('synchronous_commit of the test database (TS9C-M3)', () => {
  const database = `erp_replica_unit_${process.pid}`;
  const dir = mkdtempSync(join(tmpdir(), 'replica-commit-'));
  const file = join(dir, 'made', 'before.json');
  const newSession = () => psql('show synchronous_commit', { db: database });
  const setOwn = (value: string) =>
    psql(`alter database ${database} set synchronous_commit = '${value}'`);
  const resetOwn = () => psql(`alter database ${database} reset synchronous_commit`);

  beforeAll(() => {
    psql(`create database ${database}`);
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await dropDatabase(database);
  });

  it('is the one database every URL of .env.test names', () => {
    const urls = readFileSync('.env.test', 'utf8').match(/^\w+_DATABASE_URL=.+$/gm) ?? [];
    const names = urls.map((line) => new URL(line.slice(line.indexOf('=') + 1)).pathname.slice(1));
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names)).toEqual(new Set([testDatabase()]));
  });

  it('is on for new sessions and gone again after, the server setting untouched', () => {
    const server = psql('show synchronous_commit');
    const takeBack = commitsOn(database, file);
    expect(ownCommitSetting(database)).toBe('on');
    expect(newSession()).toBe('on');
    expect(psql('show synchronous_commit')).toBe(server);
    takeBack();
    expect(ownCommitSetting(database)).toBeNull();
    expect(newSession()).toBe(server);
    expect(existsSync(file)).toBe(false);
  });

  it('goes back to the value the database had itself, an own `on` too', () => {
    for (const own of ['local', 'on']) {
      setOwn(own);
      const takeBack = commitsOn(database, file);
      expect(newSession()).toBe('on');
      takeBack();
      expect(ownCommitSetting(database)).toBe(own);
    }
    resetOwn();
  });

  it('takes back what a killed run left, not the leftover itself', () => {
    commitsOn(database, file); // killed: never taken back
    commitsOn(database, file); // and once more
    commitsOn(database, file)();
    expect(ownCommitSetting(database)).toBeNull();

    // Changed by hand since the kill: that value counts, not the file.
    commitsOn(database, file);
    setOwn('local');
    commitsOn(database, file)();
    expect(ownCommitSetting(database)).toBe('local');
    resetOwn();
  });

  it('touches nothing when psql may reach a server other than the local one', async () => {
    const refused: [string, string, RegExp][] = [
      // The first host answers here: without the refusal the setting would be made.
      ['PGHOST', '/var/run/postgresql,db.example.test', /not a local host/],
      ['PGHOSTADDR', '192.0.2.7', /not a local host/],
      ['PGPORT', '5433', /not 5432/],
      ['PGSERVICE', 'other', /PGSERVICE is set/],
    ];
    for (const [name, value, why] of refused) {
      vi.stubEnv(name, value);
      try {
        expect(() => commitsOn(database, file), name).toThrow(why);
      } finally {
        vi.unstubAllEnvs();
      }
      expect(ownCommitSetting(database), name).toBeNull();
      expect(existsSync(file), name).toBe(false);
    }
  });

  it('is made on the local server as GitHub names it', () => {
    vi.stubEnv('PGHOST', process.env.PGHOST || '/var/run/postgresql');
    vi.stubEnv('PGPORT', '5432');
    try {
      commitsOn(database, file)();
    } finally {
      vi.unstubAllEnvs();
    }
    expect(() => assertLocalServer({ PGHOST: 'localhost', PGUSER: 'postgres' })).not.toThrow();
  });

  it('says so when it cannot be taken back, and keeps the file for the next run', () => {
    const other = `${database}_gone`;
    psql(`create database ${other}`);
    const takeBack = commitsOn(other, file);
    psql(`drop database ${other}`);
    expect(takeBack).toThrow(/does not exist/);
    expect(existsSync(file)).toBe(true);
    rmSync(file);
  });

  it('an error at the end is reported, fails a green run and does not keep the rest from ending', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const ended: string[] = [];
      const good = (name: string) => () => {
        ended.push(name);
      };
      const bad = () => {
        throw new Error('not taken back');
      };
      expect(await finish(0, [bad, good('stop'), good('lock')])).toBe(1);
      expect(ended).toEqual(['stop', 'lock']);
      expect(said).toHaveBeenCalledWith('replica: not taken back');
      expect(await finish(3, [bad])).toBe(3);
      expect(await finish(0, [good('all')])).toBe(0);
    } finally {
      said.mockRestore();
    }
  });
});
