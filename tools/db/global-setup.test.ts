// pruneFakeInbox removes the messages and the idempotency markers of earlier runs, and nothing
// a run in progress still needs.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createFromScratchTemplate, scratchTemplateName } from '../../packages/db/src/testing.ts';
import { emailProvider } from '../../packages/server/src/adapters/email-provider.ts';
import {
  buildScratchTemplate,
  deleteOldRows,
  deleteStaleTestTenants,
  logsTestFlag,
  onceForAllProjects,
  pruneFakeInbox,
  runTogether,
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

  it('ends what the work left for the end once, at the last teardown', async () => {
    const ended: string[] = [];
    const setup = onceForAllProjects(async (atEnd: (end: () => Promise<void>) => void) => {
      atEnd(async () => {
        ended.push('ended');
      });
      return {};
    }, Symbol('test-setup-end'));
    const project = { provide: () => {} };
    const ends = [await setup(project), await setup(project)];
    await ends[0]?.();
    expect(ended).toEqual([]);
    await ends[1]?.();
    expect(ended).toEqual(['ended']);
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
    expect(new Set([TEST_LOCKS.delete, TEST_LOCKS.prune, TEST_LOCKS.template]).size).toBe(3);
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

  // TS6BS06: made after 1120, the two databases of target `multi` said `v2` and kept it, and the
  // tests of TS6A that count rows of `tenant.outbox` and `tenant.audit_log` there failed.
  it('is the run flag in both tenant databases of target multi too', () => {
    expect([flagOf('erp_multi_a'), flagOf('erp_multi_b')]).toEqual([
      logsTestFlag(),
      logsTestFlag(),
    ]);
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
