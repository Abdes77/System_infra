// TS7BS11: `pnpm regions:set` (docs/design/part-31.md 2.15, Q31.42), in process on a scratch
// platform database of this file's own (`regionScratch`): it opens `na` and registers databases of
// it, rows only, nothing connects to them. Before each case `na` is closed and has no database.
// Every line the command prints is kept; the last case finds no URL and no password in any.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Env, platformApi } from '../../../packages/db/src/index.ts';
import { closeConnections, newTenantId, pollUntil } from '../../../packages/db/src/testing.ts';
import {
  type RegionScratch,
  regionScratch,
  SCRATCH_TIMEOUT_MS,
} from '../../../packages/db/test/regions/scratch.ts';
import { main } from '../set.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let db: RegionScratch;
/** The platform URL alone: the command needs no tenant URL and no key. */
let env: Env;
const printed: string[] = [];
/** A password no URL of this machine has, for the cases that cannot connect. */
const password = `pw${randomBytes(12).toString('hex')}`;

interface Ran {
  code: number;
  out: string[];
  err: string[];
}

async function run(argv: string[], vars: Env = env): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const into = (list: string[]) => ({
    write(text: string) {
      list.push(text.trimEnd());
      printed.push(text);
    },
  });
  const code = await main(argv, { stdout: into(out), stderr: into(err) }, vars);
  return { code, out, err };
}

const set = (id: string, open: boolean) => run(['--id', id, '--open', String(open)]);

/** A run that must be refused: exit code 1, nothing on standard output, one line of error. */
async function refused(argv: string[], vars?: Env): Promise<string> {
  const r = await run(argv, vars);
  expect({ code: r.code, out: r.out, lines: r.err.length }).toEqual({ code: 1, out: [], lines: 1 });
  expect(r.err[0]).not.toContain('\n');
  expect(r.err[0]).toMatch(/^regions:set: ./);
  return r.err[0] ?? '';
}

const NO_DATABASE_OF_NA =
  'no shared database of region na takes new tenants; create one with pnpm db:create, then open it with pnpm db:databases set';
const OPEN_NA = ['--id', 'na', '--open', 'true'];

/** Registers a database; without options one that takes new tenants of `na`. */
async function database(
  opts: { region?: string; kind?: string; state?: string; acceptsNew?: boolean } = {},
): Promise<string> {
  const id = `d${newTenantId().replaceAll('-', '').slice(-14)}`;
  await db.sql(
    `insert into platform.databases (id, region, kind, state, accepts_new)
     values ($1, $2, $3, $4, $5)`,
    [
      id,
      opts.region ?? 'na',
      opts.kind ?? 'shared',
      opts.state ?? 'active',
      opts.acceptsNew ?? true,
    ],
  );
  return id;
}

/** `platform.regions.open` of every region. */
const openInTable = async () =>
  Object.fromEntries(
    (await db.sql<{ id: string; open: boolean }>('select id, open from platform.regions')).map(
      (r) => [r.id, r.open],
    ),
  );
const PLAN = 'regions_set';
const CLOSED = { eu: true, na: false, ca: false };
const OPENED = { eu: true, na: true, ca: false };

/** What the applications read: `platform_api.regions_open()` as the client's role. */
const offered = () => platformApi('client', db.env).regions_open();

beforeAll(async () => {
  db = await regionScratch();
  env = { MIGRATOR_PLATFORM_DATABASE_URL: db.env.MIGRATOR_PLATFORM_DATABASE_URL };
  await db.sql('insert into platform.plans (key, name) values ($1, $1)', [PLAN]);
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await db.sql(`delete from platform.databases where id <> 'main'`);
  await db.sql(`update platform.regions set open = (id = 'eu')`);
});

describe('the command line', () => {
  it('without options prints the usage and exits 1 (child process)', () => {
    const child = spawnSync('node_modules/.bin/tsx', ['tools/regions/set.mjs'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    expect(child.status).toBe(1);
    expect(child.stdout).toBe('');
    expect(child.stderr).toBe(
      'regions:set: usage: pnpm regions:set --id <id> --open true|false [--target <t>] | --list [--target <t>]\n',
    );
  }, 60_000);

  it.each([
    ['an unknown option', [...OPEN_NA, '--force'], 'ERR_PARSE_ARGS_UNKNOWN_OPTION'],
    ['a positional argument', [...OPEN_NA, 'now'], 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL'],
    [
      'an option without its value',
      ['--id', 'na', '--open'],
      'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
    ],
    ['a repeated id', ['--id', 'eu', ...OPEN_NA], '--id is given more than once'],
    ['a repeated --open', [...OPEN_NA, '--open=false'], '--open is given more than once'],
    ['a repeated --list', ['--list', '--list'], '--list is given more than once'],
    ['no id', ['--open', 'true'], '--id is missing'],
    ['an empty id', ['--id', '', '--open', 'true'], '--id is missing'],
    ['no --open', ['--id', 'na'], '--open is missing'],
    ['a target only', ['--target', 'dev'], '--id is missing'],
    ['another word than true or false', ['--id', 'na', '--open', 'yes'], 'must be true or false'],
    ['--list with --id', ['--list', '--id', 'na'], '--list takes neither --id nor --open'],
    ['--list with --open', ['--list', '--open', 'true'], '--list takes neither'],
    ['an unknown target', [...OPEN_NA, '--target', 'nowhere'], 'unknown target "nowhere"'],
  ])('refuses %s', async (_name, argv, reason) => {
    await database();
    expect(await refused(argv)).toContain(reason);
    expect(await openInTable()).toEqual(CLOSED);
  });

  it('refuses a URL given as an argument without repeating it', async () => {
    const url = `postgres://erp_migrator:${password}@db.example.test/erp`;
    for (const argv of [
      ['--id', url, '--open', 'true'],
      ['--list', '--target', url],
      [`--${url}`],
    ]) {
      expect(await refused(argv)).toContain('a URL was given as an argument');
    }
  });
});

describe('what cannot be opened or closed', () => {
  it('refuses an unknown region and names the known ones', async () => {
    expect(await refused(['--id', 'mars', '--open', 'true'])).toBe(
      'regions:set: no region has that id; the regions are eu, ca, na',
    );
  });

  it('refuses a region another one serves, whatever databases it has', async () => {
    await database({ region: 'ca' });
    for (const open of ['true', 'false']) {
      expect(await refused(['--id', 'ca', '--open', open])).toContain(
        'is served by na; it has no signup of its own',
      );
    }
    expect(await openInTable()).toEqual(CLOSED);
  });

  it('refuses to close eu', async () => {
    expect(await refused(['--id', 'eu', '--open', 'false'])).toContain('every deployment needs it');
    expect(await openInTable()).toEqual(CLOSED);
  });

  it.each([
    ['has no database', undefined],
    ['has a database closed to new tenants', { acceptsNew: false }],
    ['has a draining database', { state: 'draining' }],
    ['has a database that is being prepared', { state: 'preparing' }],
    ['has a dedicated database', { kind: 'dedicated' }],
    ['has a restore database', { kind: 'restore' }],
    ['has databases of the regions beside it only', { region: 'ca' }],
  ])('refuses to open a region that %s', async (_name, opts) => {
    if (opts) await database(opts);
    expect(await refused(OPEN_NA)).toBe(`regions:set: ${NO_DATABASE_OF_NA}`);
    expect(await openInTable()).toEqual(CLOSED);
    expect(await offered()).toEqual(['eu']);
  });

  it('says so when a region that is open already has no database left', async () => {
    const id = await database();
    expect((await set('na', true)).code).toBe(0);
    await db.sql('update platform.databases set accepts_new = false where id = $1', [id]);
    expect(await refused(OPEN_NA)).toBe(
      `regions:set: ${NO_DATABASE_OF_NA} (it is open already, so every signup there fails)`,
    );
    expect(await openInTable()).toEqual(OPENED);
  });

  it('waits for a database that is being closed at the same moment, then refuses', async () => {
    const id = await database();
    await db.sql('begin');
    let answer: Promise<Ran>;
    try {
      await db.sql('update platform.databases set accepts_new = false where id = $1', [id]);
      answer = run(OPEN_NA);
      await pollUntil(async () => {
        // Within a transaction the list of sessions is read once, and the command's is new.
        await db.sql('select pg_stat_clear_snapshot()');
        const [row] = await db.sql(
          `select count(*)::int as n from pg_stat_activity a
            where a.datname = current_database() and pg_backend_pid() = any(pg_blocking_pids(a.pid))`,
        );
        return row?.n === 1;
      });
    } finally {
      await db.sql('commit');
    }
    const r = await answer;
    expect(r).toEqual({ code: 1, out: [], err: [`regions:set: ${NO_DATABASE_OF_NA}`] });
    expect(await openInTable()).toEqual(CLOSED);
  });
});

describe('opening, closing and the list', () => {
  it('opens a region, says what must be true first, and closes it again', async () => {
    await database();
    expect(await offered()).toEqual(['eu']);

    const opened = await set('na', true);
    expect({ code: opened.code, err: opened.err }).toEqual({ code: 0, err: [] });
    const text = opened.out.join('\n');
    expect(opened.out[0]).toContain('region na is open for new tenants');
    for (const part of [
      'jobs',
      'staff jobs',
      'nightly copies',
      'BACKUP_DATABASES=registry',
      'docs/RUNBOOK.md, "Open the North American region"',
      'APP_REGION=na',
      'HOSTING_PROJECT_ID_NA and HOSTING_API_TOKEN',
      'the EU client project and the admin project',
    ]) {
      expect(text).toContain(part);
    }
    expect(await openInTable()).toEqual(OPENED);
    expect(await offered()).toEqual(['eu', 'na']);

    expect(await set('na', true)).toEqual({
      code: 0,
      out: ['region na is already open'],
      err: [],
    });
    expect(await openInTable()).toEqual(OPENED);

    expect(await set('na', false)).toEqual({
      code: 0,
      out: ['region na is closed: tenants there go on working, only new ones are refused'],
      err: [],
    });
    expect(await openInTable()).toEqual(CLOSED);
    expect(await offered()).toEqual(['eu']);

    expect(await set('na', false)).toEqual({
      code: 0,
      out: ['region na is already closed'],
      err: [],
    });
    expect(await set('eu', true)).toEqual({ code: 0, out: ['region eu is already open'], err: [] });
  });

  it('closing a region names the signups that will still be provisioned there', async () => {
    await database();
    await set('na', true);
    const api = platformApi('client', db.env);
    const signup = async (region: 'eu' | 'na') => {
      const id = newTenantId();
      const name = `s${id.replaceAll('-', '').slice(-12)}`;
      await api.signup_create({
        id,
        email: `${name}@example.test`,
        userId: null,
        companyName: name,
        subdomain: name,
        planKey: PLAN,
        seats: 1,
      });
      if (region !== 'eu') await api.signup_set_region(id, region);
      return id;
    };
    const [paid, gone] = [await signup('na'), await signup('na'), await signup('eu')];
    await api.signup_mark_paid(paid);
    // One whose workspace exists waits for nothing.
    await db.sql(`update platform.signups set status = 'provisioned' where id = $1::uuid`, [gone]);
    await signup('na');

    const waiting =
      '- signups that chose it and have no workspace yet: 2; each still gets one there when its payment or its code arrives';
    expect(await set('na', false)).toEqual({
      code: 0,
      out: ['region na is closed: tenants there go on working, only new ones are refused', waiting],
      err: [],
    });
    // Asked again, the number is still there to read; so in the list.
    expect((await set('na', false)).out).toEqual(['region na is already closed', waiting]);
    expect((await run(['--list'])).out).toEqual([
      expect.stringMatching(/^eu .* waiting_signups=1$/),
      expect.stringMatching(/^ca .* waiting_signups=0$/),
      expect.stringMatching(/^na .* waiting_signups=2$/),
    ]);
    await db.sql('delete from platform.signups');
  });

  it('opens a region with one usable database among others, and closes it without any', async () => {
    await database({ acceptsNew: false });
    await database({ kind: 'dedicated' });
    const usable = await database();
    expect((await set('na', true)).code).toBe(0);
    await db.sql(`update platform.databases set state = 'draining' where id = $1`, [usable]);
    expect((await set('na', false)).code).toBe(0);
    expect(await openInTable()).toEqual(CLOSED);
  });

  it('lists every region with the databases that take new tenants', async () => {
    const [a, b] = [await database(), await database()].sort();
    await database({ acceptsNew: false });
    await database({ state: 'draining' });
    await database({ kind: 'dedicated' });
    await set('na', true);
    expect(await run(['--list'])).toEqual({
      code: 0,
      out: [
        'eu serving=eu open=yes hosting=fra1 accepting_databases=main waiting_signups=0',
        'ca serving=na open=no hosting=- accepting_databases=- waiting_signups=0',
        `na serving=na open=yes hosting=iad1 accepting_databases=${a},${b} waiting_signups=0`,
      ],
      err: [],
    });
  });
});

describe('the connection', () => {
  it('uses the plain name when the migrator has none of its own', async () => {
    const plain = { PLATFORM_DATABASE_URL: env.MIGRATOR_PLATFORM_DATABASE_URL };
    expect((await run(['--list'], plain)).code).toBe(0);
  });

  it('refuses a URL that is none, and one nothing answers, in one line without it', async () => {
    // Port 1 of this machine: nothing listens there, so the connection is refused at once.
    for (const url of [`not a url ${password}`, `postgres://u:${password}@127.0.0.1:1/erp`]) {
      const line = await refused(['--list'], { MIGRATOR_PLATFORM_DATABASE_URL: url });
      expect(line).not.toContain(password);
    }
  });

  it('is refused by the database for a role that is not the migrator', async () => {
    await database();
    const admin = { MIGRATOR_PLATFORM_DATABASE_URL: db.env.ADMIN_PLATFORM_DATABASE_URL };
    expect(await refused(OPEN_NA, admin)).toContain('permission denied');
    expect(await openInTable()).toEqual(CLOSED);
  });
});

describe('a hosted platform database, while other tracks must land first', () => {
  const HOST = 'db.example.test';
  const at = (url: string): Env => ({ MIGRATOR_PLATFORM_DATABASE_URL: url });
  const hosted = at(`postgres://erp_migrator:${password}@${HOST}/erp`);
  const LEFT = 'before these have landed: TS7B-F2, TS7B-F4, TS6B-F6, TS6B-F15, TS6B-F23, TS6B-F26;';
  const refusal = (region: string) =>
    `regions:set: ${region} is not opened on a hosted platform database ${LEFT} see docs/RUNBOOK.md, "Open the North American region"`;
  const openIt = (id: string) => ['--id', id, '--open', 'true'];
  /** Port 1 of an address that is not one of the names of this machine: it fails at once. */
  const away = at(`postgres://erp_migrator:${password}@0.0.0.0:1/erp`);

  it('opens no region but eu, in one line without the host, the URL or the password', async () => {
    for (const id of ['na', 'ca']) {
      const line = await refused(openIt(id), hosted);
      expect(line).toBe(refusal(`region ${id}`));
      for (const secret of [HOST, password, 'erp_migrator', '://']) {
        expect(line).not.toContain(secret);
      }
    }
    // By the plain name of the variable too.
    const plain = { PLATFORM_DATABASE_URL: hosted.MIGRATOR_PLATFORM_DATABASE_URL };
    expect(await refused(OPEN_NA, plain)).toBe(refusal('region na'));
  });

  it('repeats no id that is not one of the regions', async () => {
    for (const id of ['mars', 'NA', 'toString', password]) {
      expect(await refused(openIt(id), hosted)).toBe(refusal('a region'));
    }
  });

  it('counts no host, several hosts, a pooler and a host of the query as not this machine', async () => {
    for (const url of [
      'postgres:///erp',
      `postgres:///erp?password=${password}`,
      `postgres://u:${password}@${HOST},localhost/erp`,
      `postgres://u:${password}@localhost,${HOST}/erp`,
      `postgres://u:${password}@localhost,127.0.0.1:5432/erp`,
      `postgres://u:${password}@x-pooler.${HOST}/erp`,
      `postgres://u:${password}@localhost/erp?host=${HOST}`,
      `postgres://u:${password}@localhost/erp?host=localhost,${HOST}`,
      `postgres://u:${password}@localhost.${HOST}/erp`,
      // The driver reads the last @ as the end of the login, the URL standard the first #.
      `postgres://localhost:1#${password}@${HOST}/erp`,
    ]) {
      expect(await refused(OPEN_NA, at(url)), url.replace(password, '')).toBe(refusal('region na'));
    }
  });

  it('keeps the error of a URL that cannot be read', async () => {
    for (const url of [
      `not a url ${password}`,
      `postgres://u:${password}@/erp`,
      // The driver would read these two hosts; `connect` refuses the URL before it is asked.
      `postgres://u:${password}@localhost:5432,${HOST}:5432/erp`,
    ]) {
      const line = await refused(OPEN_NA, at(url));
      expect(line).toBe('regions:set: a database URL is not a valid URL');
      expect(line).toBe(await refused(['--list'], at(url)));
    }
  });

  it('lets closing, the list and eu get as far as the connection', async () => {
    for (const argv of [['--id', 'na', '--open', 'false'], ['--list'], openIt('eu')]) {
      expect(await refused(argv, away)).toContain('ECONNREFUSED');
    }
    expect(await refused(OPEN_NA, away)).toBe(refusal('region na'));
  });

  it('counts the three names of this machine as this machine', async () => {
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      const line = await refused(OPEN_NA, at(`postgres://u:${password}@${host}:1/erp`));
      expect(line, host).not.toContain('hosted');
    }
  });

  it('opens na on this machine as before, with a database', async () => {
    await database();
    expect((await set('na', true)).code).toBe(0);
    expect(await openInTable()).toEqual(OPENED);
  });
});

it('prints no URL and no password in any of these runs', () => {
  const text = printed.join('');
  expect(printed.length).toBeGreaterThan(30);
  expect(text).not.toContain('://');
  expect(text).not.toContain(password);
  const own = new URL(env.MIGRATOR_PLATFORM_DATABASE_URL ?? '').password;
  expect(own).not.toBe('');
  expect(text).not.toContain(own);
});
