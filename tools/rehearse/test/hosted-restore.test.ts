// `pnpm rehearse:hosted-restore`: the checks of a restored copy, the minutes and the verdict, the
// KPI row, and that no URL or password is ever printed. Runs against a scratch database of its
// own, created next to the migrator's platform database of the test environment.
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadDbEnv } from '../../../packages/db/src/env.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { migrate } from '../../../packages/db/src/migrate.ts';
import { createFromScratchTemplate } from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
// @ts-expect-error a plain module without types
import { checkRestored, logRestore, main, parseStarted, timing } from '../hosted-restore.mjs';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const PREFIX = 'erp_hosted_restore_';
const name = `${PREFIX}${randomBytes(4).toString('hex')}`;
const base = new URL(loadDbEnv('migrator', process.env).platformUrl);
const urlOf = (db: string, password?: string) => {
  const u = new URL(base);
  u.pathname = `/${db}`;
  if (password !== undefined) u.password = password;
  return u.toString();
};
const url = urlOf(name);
const dirs: string[] = [];
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'hosted-restore-'));
  dirs.push(dir);
  return dir;
};
const migrationsRoot = join(__dirname, '../../../packages/db/migrations');

function dropScratch(): void {
  const old = psql(`select datname from pg_database where datname like '${PREFIX}%'`)
    .split('\n')
    .filter(Boolean);
  for (const db of old) psql(`drop database if exists ${db} with (force)`);
}

beforeAll(async () => {
  dropScratch();
  // A copy of the run's migrated template (owned by erp_migrator), else a database migrated here.
  if (base.username !== 'erp_migrator' || !createFromScratchTemplate(name, (sql) => psql(sql))) {
    psql(`create database ${name} owner ${base.username}`);
    await migrate({
      env: { MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url },
      log: () => {},
    });
  }
  psql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing;
     insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing;
     insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
     values ('${newId()}', 'Scratch', 'scratch-co', 'eu', 'main', 'standard')`,
    { db: name },
  );
}, 120_000);

afterAll(() => {
  dropScratch();
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** Runs `main` and returns its exit code and everything it printed. */
async function run(argv: string[], options: Record<string, unknown> = {}) {
  const out: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((...a) => void out.push(a.join(' ')));
  const err = vi.spyOn(console, 'error').mockImplementation((...a) => void out.push(a.join(' ')));
  try {
    const code = (await main(argv, options)) as number;
    return { code, out };
  } finally {
    log.mockRestore();
    err.mockRestore();
  }
}

describe('checkRestored', () => {
  it('passes on a migrated database with an active tenant', async () => {
    const result = await checkRestored({ url });
    expect(result.tenants).toBe(1);
    expect(result.tables).toBeGreaterThan(10);
    expect(result.rows).toBeGreaterThan(0);
    expect(result.migrations).toBeGreaterThan(5);
  });

  it('names a migration file that has no row', async () => {
    const dir = tmp();
    cpSync(migrationsRoot, dir, { recursive: true });
    writeFileSync(join(dir, 'platform', '9999_not_applied_yet.sql'), 'select 1;\n');
    await expect(checkRestored({ url, migrationsDir: dir })).rejects.toThrow(
      /platform\/9999_not_applied_yet\.sql/,
    );
  });

  it('fails without an active tenant', async () => {
    psql(`update platform.tenants set status = 'closed', closed_at = now()`, { db: name });
    try {
      await expect(checkRestored({ url })).rejects.toThrow(/no active tenant/);
    } finally {
      psql(`update platform.tenants set status = 'active', closed_at = null`, { db: name });
    }
  });

  it('only reads: the database is the same after a check', async () => {
    const count = () => psql('select count(*) from meta.schema_migrations', { db: name });
    const before = count();
    await checkRestored({ url });
    expect(count()).toBe(before);
  });
});

describe('the time', () => {
  it('reads --started and refuses a missing, unreadable or future time', () => {
    const now = Date.parse('2026-03-01T12:00:00Z');
    expect(parseStarted('2026-03-01T10:00:00Z', now)?.toISOString()).toBe(
      '2026-03-01T10:00:00.000Z',
    );
    expect(parseStarted(undefined, now)).toBeNull();
    expect(parseStarted('yesterday', now)).toBeNull();
    expect(parseStarted('2026-03-01', now)).toBeNull();
    expect(parseStarted('2026-03-01T12:00:01Z', now)).toBeNull();
  });

  it('counts the minutes and gives the verdict against 240', () => {
    const now = Date.parse('2026-03-01T12:00:00Z');
    expect(timing(new Date('2026-03-01T11:30:00Z'), now)).toEqual({ minutes: 30, met: true });
    expect(timing(new Date('2026-03-01T08:00:00Z'), now)).toEqual({ minutes: 240, met: true });
    expect(timing(new Date('2026-03-01T07:59:00Z'), now)).toEqual({ minutes: 241, met: false });
  });
});

describe('the command', () => {
  const now = () => Date.parse('2026-03-01T12:00:00Z');

  it('prints the counts, the minutes and "met" on its last line and exits 0', async () => {
    const { code, out } = await run(['--url', url, '--started', '2026-03-01T10:30:00Z'], { now });
    expect(code).toBe(0);
    expect(out.at(-1)).toMatch(
      /^rehearse:hosted-restore: \d+ tables, \d+ rows, 1 tenants, \d+ migrations; 90 min since 2026-03-01T10:30:00\.000Z; target 240 min: met$/,
    );
  });

  it('says "missed" and still exits 0 after more than four hours', async () => {
    const { code, out } = await run(['--url', url, '--started', '2026-03-01T06:00:00Z'], { now });
    expect(code).toBe(0);
    expect(out.at(-1)).toMatch(/360 min since .*target 240 min: missed$/);
  });

  it('exits 2 with the usage line for a missing url, or a missing, unreadable or future time', async () => {
    for (const argv of [
      ['--started', '2026-03-01T10:30:00Z'],
      ['--url', url],
      ['--url', url, '--started', 'soon'],
      ['--url', url, '--started', '2026-03-01T12:30:00Z'],
    ]) {
      const { code, out } = await run(argv, { now });
      expect(code).toBe(2);
      expect(out.at(-1)).toMatch(/^usage: pnpm rehearse:hosted-restore --url/);
    }
  });

  it('exits 1 when a check fails', async () => {
    const { code, out } = await run(
      ['--url', urlOf('postgres'), '--started', '2026-03-01T10:30:00Z'],
      {
        now,
      },
    );
    expect(code).toBe(1);
    expect(out.join('\n')).toMatch(/check failed/);
  });

  it('--log writes one row into the KPI log of the given root', async () => {
    const logRoot = tmp();
    mkdirSync(join(logRoot, 'docs'));
    const { code } = await run(['--url', url, '--started', '2026-03-01T10:30:00Z', '--log'], {
      now,
      logRoot,
    });
    expect(code).toBe(0);
    const lines = readFileSync(join(logRoot, 'docs', 'KPI_LOG.md'), 'utf8')
      .trim()
      .split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatch(
      /^\| \d{4}-\d\d-\d\d \| (manual|\S+) \| restore-hosted \| 90 min since 2026-03-01T10:30:00\.000Z; \d+ tables, 1 tenants \| target 240 min: met; pnpm rehearse:hosted-restore \|$/,
    );
  });

  it('logRestore takes the root and the reading', () => {
    const logRoot = tmp();
    mkdirSync(join(logRoot, 'docs'));
    logRestore({
      root: logRoot,
      started: new Date('2026-03-01T06:00:00Z'),
      tables: 5,
      tenants: 2,
      minutes: 300,
      met: false,
      date: '2026-03-01',
      step: 'T9',
    });
    expect(readFileSync(join(logRoot, 'docs', 'KPI_LOG.md'), 'utf8')).toContain(
      '| 2026-03-01 | T9 | restore-hosted | 300 min since 2026-03-01T06:00:00.000Z; 5 tables, 2 tenants | target 240 min: missed; pnpm rehearse:hosted-restore |',
    );
  });
});

describe('secrets', () => {
  const password = 'Sup3r-secret-pw-9431';
  const started = '2026-03-01T10:30:00Z';
  const now = () => Date.parse('2026-03-01T12:00:00Z');
  const urls = [
    ['a wrong password', urlOf(name, password)],
    ['a closed port', `postgres://erp_migrator:${password}@127.0.0.1:1/${name}`],
    [
      'a host that does not exist',
      `postgres://erp_migrator:${password}@no-such-host.invalid/${name}`,
    ],
    ['something that is not a URL', `not a url with ${password}`],
  ] as const;

  for (const [label, bad] of urls) {
    it(`leaves neither URL nor password in what is printed or thrown: ${label}`, async () => {
      let thrown = '';
      await checkRestored({ url: bad }).catch((e: Error) => {
        thrown = String(e.message);
      });
      expect(thrown).not.toBe('');
      const { code, out } = await run(['--url', bad, '--started', started], { now });
      expect(code).toBe(1);
      for (const text of [thrown, out.join('\n')]) {
        expect(text).not.toContain(password);
        expect(text).not.toContain(bad);
        expect(text).not.toMatch(/postgres(ql)?:\/\//);
      }
    });
  }
});
