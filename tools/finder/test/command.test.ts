// `pnpm finder:import` (TLFCS13): when it does nothing, what it refuses, import and clean-up at once,
// the variables it runs with, its report and its exit codes. The import itself is in import.test.ts,
// which files go in clean.test.ts. On a database and folders of its own; the bucket is a stand-in.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { psql } from '../../db/lib.mjs';
import datasets from '../datasets.json';
import { runImport } from '../import.mjs';
import { inventedRows } from '../invented/rows.mjs';
import { withFinderLock } from '../lock.mjs';
import { toPlace } from '../place.mjs';
import { checkRole, placesImport, USAGE } from '../places-import.mjs';
import { openRelease, parseReleaseList } from '../release.mjs';
import { DATABASE_FILE, openFinderStore } from '../store.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import {
  activate,
  COUNTRIES,
  filesIn,
  IN_USE,
  lockIsFree,
  openInvented,
  RELEASE,
  ROWS,
  rowOf,
  type Sql,
} from './import-support.ts';
import { writeParquet } from './parquet.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const fixtures = join(repoRoot, 'tools/finder/fixtures');
const dir = mkdtempSync(join(tmpdir(), 'finder-command-test-'));
const workDir = join(dir, 'work');
const reportFile = join(dir, 'report.md');
const open = openInvented();
const RULES = { countries: COUNTRIES, datasets };
const BUSY = 'another import or clean is running';
/** Older than `RELEASE` as well, by the number after the dot newer than `IN_USE`. */
const OLDER = '2000-01-01.1';

const BUCKET = {
  FINDER_S3_BUCKET: 'the-finder-bucket',
  FINDER_S3_REGION: 'eu-finder-1',
  FINDER_S3_ACCESS_KEY_ID: 'AKIAFINDERFINDER1234',
  FINDER_S3_SECRET_ACCESS_KEY: 'finder-secret',
};

let database: OwnDatabase | undefined;
let admin: Sql;
let url = '';
/** The same database as the role of a hosted import. */
let importUrl = '';
let localEnv: Record<string, string>;

type Options = Parameters<typeof placesImport>[0];

/** Nobody listens there. */
const CLOSED = 'postgres://erp:hidden@localhost:1/erp';
const never = (what: string) => () => {
  throw new Error(`a test asked for ${what}`);
};
/**
 * What the command gets unless a case says otherwise. Whatever check of it fails, it reaches no
 * database but the one of this file, no bucket and no network.
 */
const only = () => ({
  open,
  openCountries: COUNTRIES,
  workDir,
  get: never('the list of the real bucket'),
  client: { send: never('a bucket') },
  connect: (address: string) => {
    const sql = connect(address); // It refuses some, and opens nothing before the first statement.
    if (![url, importUrl, CLOSED].includes(address)) never('another database')();
    return sql;
  },
});

/** Runs the command and checks that nothing it says names an address, a key or the bucket. */
async function command(
  argv: string[],
  { env = localEnv, seams = {} }: Pick<Options, 'env' | 'seams'> = {},
) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await placesImport({
    argv,
    env,
    log: (line: string) => out.push(line),
    error: (line: string) => err.push(line),
    seams: { ...only(), ...seams },
  });
  const said = [...out, ...err].join('\n');
  expect(said).not.toMatch(/:\/\/|localhost|127\.0\.0\.1|_local\b|\.invalid/);
  for (const secret of [database?.name ?? '-', ...Object.values(BUCKET)])
    expect(said).not.toContain(secret);
  return { code, out, err, said };
}

beforeAll(async () => {
  database = await ownDatabase();
  url = database.url;
  importUrl = database.importUrl;
  localEnv = {
    MIGRATOR_PLATFORM_DATABASE_URL: url,
    MIGRATOR_TENANT_DATABASE_URL: url,
    FILES_DIR: dir,
  };
  admin = connect(url);
}, DATABASE_TIMEOUT_MS);
afterEach(async () => {
  await lockIsFree(admin);
  await admin.unsafe('delete from platform.finder_catalogues');
  rmSync(join(dir, 'p'), { recursive: true, force: true });
  rmSync(reportFile, { force: true });
  // Neither an import nor a dry run leaves anything there.
  if (existsSync(workDir)) expect(readdirSync(workDir)).toEqual([]);
});
afterAll(async () => {
  await admin?.end({ timeout: 0 });
  database?.drop();
  rmSync(dir, { recursive: true, force: true });
});

const importing = (...more: string[]) => ['--release', RELEASE, ...more];
const picture = async (release = RELEASE) => ({
  row: await rowOf(admin, release),
  files: filesIn(dir, release),
});
/** A whole release, put there without the command. */
const imported = (release = RELEASE, countries = COUNTRIES) =>
  runImport({
    release,
    countries,
    openCountries: COUNTRIES,
    store: openFinderStore({ FILES_DIR: dir }),
    sql: admin,
    workDir,
    open,
  });
/** An older release than `RELEASE`, `RELEASE` and the one in use, so that a clean-up has work. */
async function threeReleases() {
  await imported(IN_USE);
  await imported(OLDER);
  await imported();
  await activate(admin, RELEASE, null);
}

/** A promise and the call that fulfils it. */
function gate() {
  let pass = () => {};
  const passed = new Promise<void>((resolve) => {
    pass = resolve;
  });
  return { pass, passed };
}

/** The first table under a heading, by its first cell, figures as numbers. */
function tableOf(report: string, heading: string): Record<string, number[]> {
  const lines = report.slice(report.indexOf(`## ${heading}`)).split('\n');
  const from = lines.findIndex((line) => line.startsWith('| ---'));
  const rows = lines.slice(from + 1);
  const end = rows.findIndex((line) => !line.startsWith('|'));
  return Object.fromEntries(
    rows.slice(0, end < 0 ? undefined : end).map((line) => {
      const [name, ...cells] = line.slice(2, -2).split(' | ') as [string, ...string[]];
      return [name, cells.map((cell) => Number(cell.replaceAll(',', '')))];
    }),
  );
}

describe('--if-new', () => {
  it('imports a release that is unknown', async () => {
    expect(await picture()).toEqual({ row: null, files: {} });
    const { code, out } = await command(importing('--if-new'));
    expect(code).toBe(0);
    expect(out.join('\n')).toContain('ready: it can be put in use');
    const { row, files } = await picture();
    expect(row).toMatchObject({ state: 'ready', places: ROWS });
    expect(Object.keys(files).length).toBeGreaterThan(COUNTRIES.length * 4);
  });

  it('goes on with one that is importing', async () => {
    await imported(RELEASE, COUNTRIES.slice(0, 2));
    const before = await picture();
    expect(before.row?.state).toBe('importing');
    expect((await command(importing('--if-new'))).code).toBe(0);
    const after = await picture();
    expect(after.row?.state).toBe('ready');
    expect(after.files).toMatchObject(before.files);
    expect(Object.keys(after.files).length).toBeGreaterThan(Object.keys(before.files).length);
  });

  const inState = {
    ready: () => imported(),
    active: async () => {
      await imported();
      await activate(admin, RELEASE, null);
    },
    old: async () => {
      await imported();
      await activate(admin, RELEASE, null);
      await activate(admin, null as never, RELEASE);
    },
  };
  it.each(Object.entries(inState))(
    'does nothing with one that is %s: one line, no lock, no report',
    async (state, bring) => {
      await bring();
      const before = await picture();
      expect(before.row?.state).toBe(state);
      const args = importing('--if-new', '--report', reportFile);
      // Somebody else has the lock, and it does not mind.
      const answer = await withFinderLock(admin, () => command(args));
      expect(answer).toMatchObject({
        code: 0,
        out: [`${RELEASE} is not new: it is ${state}; nothing done`],
        err: [],
      });
      expect(await picture()).toEqual(before);
      expect(existsSync(reportFile)).toBe(false);
    },
  );

  it.each([
    ['ready', 0],
    ['old', 0],
    ['importing', 1],
  ])('says so of one that was %s and is cleaned', async (state, runs) => {
    await imported();
    await admin.unsafe(
      `update platform.finder_catalogues set state = $2, cleaned_at = now(),
         activated_at = case when $2 = 'old' then now() end where release = $1`,
      [RELEASE, state],
    );
    await openFinderStore({ FILES_DIR: dir }).removeRelease(RELEASE);
    const before = await picture();
    const { code, out } = await command(importing('--if-new'));
    expect(code).toBe(0);
    if (runs) {
      expect((await picture()).row?.state).toBe('ready');
      return;
    }
    expect(out).toEqual([
      `${RELEASE} is not new: it was imported before and its files were removed; nothing done`,
    ]);
    expect(await picture()).toEqual(before);
    // Whoever wants it back leaves the flag out.
    expect((await command(importing())).code).toBe(0);
    expect((await picture()).row?.state).toBe('ready');
  });
});

describe('without --if-new', () => {
  it('imports a ready release again, and refuses one in use and one that was', async () => {
    await imported();
    const { files } = await picture();
    const again = await command(importing());
    expect(again.code).toBe(0);
    expect(tableOf(again.said, 'Countries').All?.slice(-2)).toEqual([0, Object.keys(files).length]);
    expect((await picture()).files).toEqual(files);

    for (const release of [RELEASE, null]) {
      await activate(admin, release as string, release === null ? RELEASE : null);
      const before = await picture();
      const args = importing('--report', reportFile);
      for (const argv of [args, [...args, '--dry-run']])
        expect(await command(argv)).toMatchObject({
          code: 1,
          out: [],
          err: [
            'finder:import: the release is in use, or was and may be again; it is not imported anew',
          ],
        });
      expect(await picture()).toEqual(before);
      expect(existsSync(reportFile)).toBe(false);
    }
  });

  it('takes the newest release of the list of the bucket, by its day and then by its number', async () => {
    // In the order of the bucket, which is by name: `.10` comes before `.9`.
    const names = ['2026-01-21.11', '2026-02-16.0', '2026-02-16.10', '2026-02-16.9'];
    const own = `<ListBucketResult><IsTruncated>false</IsTruncated>${names
      .map((name) => `<CommonPrefixes><Prefix>release/${name}/</Prefix></CommonPrefixes>`)
      .join('')}</ListBucketResult>`;
    const stored = readFileSync(join(fixtures, 'release-list.xml'), 'utf8');
    for (const [xml, newest] of [
      [own, '2026-02-16.10'],
      [stored, parseReleaseList(stored)[0] as string],
    ] as const) {
      const get = async () => ({ ok: true, status: 200, text: async () => xml });
      expect((await command(['--release', 'latest'], { seams: { get } })).code).toBe(0);
      const rows = await admin.unsafe('select release, state from platform.finder_catalogues');
      expect([...rows]).toEqual([{ release: newest, state: 'ready' }]);
      await admin.unsafe('delete from platform.finder_catalogues');
    }
  });

  it('says why the list of the bucket could not be read, without its address', async () => {
    const unreachable = async () => {
      throw Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('getaddrinfo ENOTFOUND bucket.invalid'), {
          code: 'ENOTFOUND',
        }),
      });
    };
    expect(await command(['--release', 'latest'], { seams: { get: unreachable } })).toMatchObject({
      code: 1,
      err: ['finder:import: failed with ENOTFOUND'],
    });
  });
});

type Reach = (command: unknown) => unknown;
const s3Error = (name: string, httpStatusCode?: number) =>
  Object.assign(new Error('no'), { name, $metadata: { httpStatusCode } });

describe('import and clean-up at once', () => {
  it('a clean-up beside an import ends with 1 and removes nothing', async () => {
    await threeReleases();
    const [atWork, goOn] = [gate(), gate()];
    const running = command(['--release', '2000-03-01.0'], {
      seams: {
        onPoint: async (point: string) => {
          if (point !== 'square-before') return;
          atWork.pass();
          await goOn.passed;
        },
      },
    });
    await atWork.passed;
    const before = [await picture(OLDER), await picture(IN_USE), await picture()];
    expect(await command(['--clean'])).toMatchObject({ code: 1, out: [], err: [BUSY] });
    expect(await command(importing())).toMatchObject({ code: 1, out: [] });
    expect([await picture(OLDER), await picture(IN_USE), await picture()]).toEqual(before);
    goOn.pass();
    expect((await running).code).toBe(0);
    expect((await command(['--clean'])).code).toBe(0);
    expect((await picture(OLDER)).files).toEqual({});
  });

  it('an import beside a clean-up ends with 1 and writes nothing', async () => {
    await threeReleases();
    const [atWork, goOn] = [gate(), gate()];
    const real = openFinderStore({ FILES_DIR: dir });
    const running = command(['--clean'], {
      seams: {
        store: {
          ...real,
          removeRelease: async (release: string) => {
            atWork.pass();
            await goOn.passed;
            return real.removeRelease(release);
          },
        },
      },
    });
    await atWork.passed;
    // The very release whose files are being removed.
    const before = await picture(IN_USE);
    const args = ['--release', IN_USE, '--report', reportFile];
    expect(await command(args)).toMatchObject({ code: 1, out: [], err: [BUSY] });
    expect(await picture(IN_USE)).toEqual(before);
    expect(existsSync(reportFile)).toBe(false);
    goOn.pass();
    expect((await running).code).toBe(0);
    expect((await picture(IN_USE)).files).toEqual({});
  });
});

/**
 * The bucket in memory: every command is kept, and answered as S3 does to a key that is limited to the
 * catalogue's files. `reaches` says what of the tenants' the key can do besides.
 */
function memoryBucket(reaches: Reach = () => undefined) {
  const files = new Map<string, { bytes: Uint8Array; hash: string }>();
  const sent: { input: { Bucket?: string } }[] = [];
  return {
    files,
    sent,
    async send(command: unknown) {
      sent.push(command as (typeof sent)[number]);
      const { Key: key, Prefix: under } = (command as { input: { Key?: string; Prefix?: string } })
        .input;
      if (
        !(command instanceof DeleteObjectsCommand) &&
        !(key ?? under ?? '').startsWith('p/finder/')
      ) {
        const answer = await reaches(command);
        if (answer !== undefined) return answer;
        throw s3Error('AccessDenied', 403);
      }
      if (command instanceof PutObjectCommand) {
        const { Key, Body, ChecksumSHA256, IfNoneMatch } = command.input;
        if (IfNoneMatch === '*' && files.has(Key as string))
          throw s3Error('PreconditionFailed', 412);
        files.set(Key as string, { bytes: Body as Uint8Array, hash: ChecksumSHA256 as string });
        return {};
      }
      if (command instanceof HeadObjectCommand || command instanceof GetObjectCommand) {
        const file = files.get(command.input.Key as string);
        if (!file) throw s3Error('NotFound', 404);
        return {
          ContentLength: file.bytes.length,
          ChecksumSHA256: file.hash,
          Body: { transformToByteArray: async () => file.bytes },
        };
      }
      if (command instanceof ListObjectsV2Command) {
        const prefix = command.input.Prefix as string;
        return {
          Contents: [...files.keys()]
            .filter((key) => key.startsWith(prefix))
            .map((Key) => ({ Key })),
        };
      }
      const { Delete } = (command as DeleteObjectsCommand).input;
      for (const { Key } of Delete?.Objects ?? []) files.delete(Key as string);
      return {};
    },
  };
}

describe('the settings', () => {
  const workflow = () => ({
    APP_ENV: 'production',
    ...BUCKET,
    FINDER_IMPORT_DATABASE_URL: importUrl,
  });

  it('are those of the workflow and no others: import, nothing new, clean', async () => {
    const client = memoryBucket();
    const options = { env: workflow(), seams: { client } };
    const first = await command(['--release', IN_USE, '--if-new', '--report', reportFile], options);
    expect(first).toMatchObject({ code: 0, err: [] });
    // The marker is no file of a release.
    const files = client.files.size - 1;
    expect(tableOf(readFileSync(reportFile, 'utf8'), 'Countries').All?.at(-2)).toBe(files);
    expect((await rowOf(admin, IN_USE))?.state).toBe('ready');

    const calls = client.sent.length;
    expect((await command(['--release', IN_USE, '--if-new'], options)).code).toBe(0);
    expect(client.sent).toHaveLength(calls);

    expect((await command(importing('--if-new'), options)).code).toBe(0);
    await activate(admin, RELEASE, null);
    expect(await command(['--clean'], options)).toMatchObject({
      code: 0,
      out: [`${IN_USE}: ${files} files removed`],
    });
    const left = [...client.files.keys()].filter((key) => key !== DATABASE_FILE);
    expect(left.every((key) => key.includes(`/${RELEASE}/`))).toBe(true);
    expect(left).toHaveLength(files);
    expect(client.files.size).toBe(files + 1);
    expect(new Set(client.sent.map(({ input }) => input.Bucket))).toEqual(
      new Set([BUCKET.FINDER_S3_BUCKET]),
    );
    // Nothing of it went into the folder.
    expect(existsSync(join(dir, 'p'))).toBe(false);
  });

  it.each([
    ['FINDER_IMPORT_DATABASE_URL'],
    ['FINDER_S3_BUCKET'],
    ['FINDER_S3_ACCESS_KEY_ID'],
    ['FINDER_S3_SECRET_ACCESS_KEY'],
  ])('without %s it ends with 1 and a line that names it', async (name) => {
    const client = memoryBucket();
    const env: Record<string, string> = workflow();
    delete env[name];
    for (const argv of [importing('--if-new'), ['--clean']]) {
      const { code, out, err } = await command(argv, { env, seams: { client } });
      expect({ code, out }).toEqual({ code: 1, out: [] });
      expect(err).toHaveLength(1);
      expect(err[0]).toContain(name);
    }
    expect(client.sent).toEqual([]);
    expect((await picture()).row).toBeNull();
  });

  it('never join a local set and the bucket, or a hosted database and a folder', async () => {
    const client = memoryBucket();
    // The set of a measurement, which is there only while that runs.
    for (const argv of [importing('--target', 'feed'), ['--clean', '--target=feed']]) {
      const local = await command(argv, { env: workflow(), seams: { client } });
      expect(local.code).toBe(1);
      expect(local.err).toEqual([expect.stringContaining('FINDER_S3_BUCKET is set, but')]);
    }
    expect(client.sent).toEqual([]);

    const hosted = 'postgres://erp:hidden@db.invalid:5432/erp';
    const env = {
      ...localEnv,
      MIGRATOR_PLATFORM_DATABASE_URL: hosted,
      MIGRATOR_TENANT_DATABASE_URL: hosted,
    };
    for (const argv of [importing(), ['--clean']])
      expect(await command(argv, { env })).toMatchObject({
        code: 1,
        err: ['finder:import: FINDER_S3_BUCKET is missing, and the database is not a local one'],
      });
  });

  it('never join the real bucket and an address of this machine', async () => {
    const asked: string[] = [];
    const refused = (address: string) => {
      asked.push(address);
      throw new Error('a test asked for a database');
    };
    for (const address of [
      url,
      'postgres://erp:hidden@127.0.0.2/erp',
      'postgres://erp:hidden@[::1]:5432/erp',
      'postgres://erp:hidden@db.invalid/erp?host=localhost',
    ])
      for (const argv of [importing(), ['--clean'], ['--clean', '--dry-run']])
        expect(
          await command(argv, {
            env: { ...workflow(), FINDER_IMPORT_DATABASE_URL: address },
            seams: { client: undefined, connect: refused },
          }),
        ).toMatchObject({
          code: 1,
          out: [],
          err: [expect.stringMatching(/FINDER_S3_BUCKET is set, but FINDER_IMPORT_DATABASE_URL/)],
        });
    expect(asked).toEqual([]);
    // Nor a folder and a hosted database that only the driver's `?host=` names.
    const env = {
      ...localEnv,
      MIGRATOR_PLATFORM_DATABASE_URL: 'postgres://erp:hidden@localhost/erp?host=db.invalid',
    };
    expect(await command(['--clean'], { env, seams: { connect: refused } })).toMatchObject({
      code: 1,
      err: ['finder:import: FINDER_S3_BUCKET is missing, and the database is not a local one'],
    });
  });

  it('take the host from where the driver takes it, also from PGHOST, several hosts and a socket', async () => {
    const before = process.env.PGHOST;
    const never = (address: string) => {
      throw new Error(`a test asked for ${address.length} letters`);
    };
    const elsewhere = 'FINDER_S3_BUCKET is missing, and the database is not a local one';
    const here = 'FINDER_S3_BUCKET is set, but FINDER_IMPORT_DATABASE_URL is an address of this';
    const cases: [string | undefined, string, 'here' | 'elsewhere' | 'both'][] = [
      ['db.invalid', 'postgres:///erp', 'elsewhere'],
      ['localhost,db.invalid', 'postgres:///erp', 'both'],
      ['/var/run/postgresql', 'postgres:///erp', 'here'],
      [undefined, 'postgres:///erp', 'here'],
      // The address wins over the variable, and `?host=` over both.
      ['db.invalid', 'postgres://erp:hidden@localhost/erp', 'here'],
      ['localhost', 'postgres://erp:hidden@db.invalid/erp', 'elsewhere'],
      ['localhost', 'postgres://erp:hidden@localhost/erp?host=db.invalid', 'elsewhere'],
      ['db.invalid', 'postgres://erp:hidden@db.invalid/erp?host=/tmp', 'here'],
      [undefined, 'postgres://erp:hidden@localhost,db.invalid/erp', 'both'],
      [undefined, 'postgres://erp:hidden@db.invalid/erp?host=db.invalid,127.0.0.1', 'both'],
      [undefined, 'postgres://erp:hidden@%2Fvar%2Frun%2Fpostgresql/erp', 'here'],
      [undefined, 'postgres://erp:hidden@[::ffff:127.0.0.1]/erp', 'here'],
      [undefined, 'postgres://erp:hidden@localhost.db.invalid/erp', 'elsewhere'],
      // Other spellings of this machine, which the driver opens as readily.
      ...[
        ':5432',
        '0',
        '127.1',
        '2130706433',
        '0x7f000001',
        '0:0:0:0:0:0:0:1',
        '::ffff:7f00:1',
      ].map((host): [undefined, string, 'here'] => [
        undefined,
        `postgres://erp:hidden@db.invalid/erp?host=${host}`,
        'here',
      ]),
      [undefined, 'postgres://erp:hidden@localhost/erp?host=2001:db8::1', 'elsewhere'],
      [undefined, 'postgres://erp:hidden@localhost/erp?host=192.0.2.1', 'elsewhere'],
    ];
    try {
      for (const [variable, address, where] of cases) {
        if (variable === undefined) delete process.env.PGHOST;
        else process.env.PGHOST = variable;
        const at = `${variable} ${address}`;
        // Without a bucket: files on this machine go with a database of this machine only.
        const folder = await command(['--clean'], {
          env: { ...localEnv, MIGRATOR_PLATFORM_DATABASE_URL: address },
          seams: { connect: never },
        });
        expect(folder.code).toBe(1);
        if (where === 'here') expect(folder.said, at).toContain('a test asked for');
        else expect(folder.said, at).toContain(elsewhere);
        // With one: it goes with a database elsewhere only.
        const bucket = await command(['--clean'], {
          env: { ...workflow(), FINDER_IMPORT_DATABASE_URL: address },
          seams: { client: undefined, connect: never },
        });
        expect(bucket.code).toBe(1);
        if (where === 'elsewhere') expect(bucket.said, at).toContain('a test asked for');
        else expect(bucket.said, at).toContain(here);
      }
    } finally {
      if (before === undefined) delete process.env.PGHOST;
      else process.env.PGHOST = before;
    }
  });

  it('name no host when the database cannot be reached or is a pooler', async () => {
    const at = (address: string) => ({
      env: { ...workflow(), FINDER_IMPORT_DATABASE_URL: address },
      seams: { client: memoryBucket() },
    });
    const closed = at(CLOSED);
    for (const argv of [importing(), ['--clean'], ['--clean', '--dry-run']])
      expect(await command(argv, closed)).toMatchObject({
        code: 1,
        out: [],
        err: ['finder:import: failed with ECONNREFUSED'],
      });
    expect((await command(importing(), at('postgres//erp:hidden@db/erp'))).err).toEqual([
      'finder:import: FINDER_IMPORT_DATABASE_URL is not a valid address',
    ]);
    for (const pooler of [
      'postgres://erp:hidden@db-pooler.invalid/erp',
      'postgres://erp:hidden@db.invalid/erp?host=db-pooler.invalid',
    ])
      expect((await command(importing(), at(pooler))).err, pooler).toEqual([
        expect.stringMatching(/FINDER_IMPORT_DATABASE_URL is the address of a pooler/),
      ]);
  });
});

describe('who signs in on a hosted run', () => {
  const production = () => ({
    APP_ENV: 'production',
    ...BUCKET,
    FINDER_IMPORT_DATABASE_URL: importUrl,
  });

  it('is erp_finder_import; no address of the owner is read, nor asked for', async () => {
    const read = new Set<string>();
    const told = {
      ...production(),
      MIGRATOR_PLATFORM_DATABASE_URL: CLOSED,
      MIGRATOR_TENANT_DATABASE_URL: CLOSED,
      PLATFORM_DATABASE_URL: CLOSED,
      TENANT_DATABASE_URL: CLOSED,
    };
    const env = new Proxy<Record<string, string>>(told, {
      get(target, name: string) {
        read.add(name);
        return target[name];
      },
      ownKeys: never('all variables'),
    });
    const seams = { client: memoryBucket() };
    expect((await command(importing(), { env, seams })).code).toBe(0);
    expect((await command(['--clean'], { env, seams })).code).toBe(0);
    expect((await command(['--clean', '--dry-run'], { env, seams })).code).toBe(0);
    expect(read).toContain('FINDER_IMPORT_DATABASE_URL');
    expect([...read].filter((name) => /MIGRATOR|^PLATFORM|TENANT/.test(name))).toEqual([]);
    expect((await picture()).row?.state).toBe('ready');
  });

  it('is nobody else: the owner in the new variable is refused before anything is done', async () => {
    const client = memoryBucket();
    for (const argv of [importing(), ['--clean'], ['--clean', '--dry-run'], importing('--dry-run')])
      expect(
        await command(argv, {
          env: { ...production(), FINDER_IMPORT_DATABASE_URL: url },
          seams: { client },
        }),
      ).toMatchObject({
        code: 1,
        out: [],
        err: [expect.stringContaining('signs in as another role than erp_finder_import')],
      });
    expect(client.sent).toEqual([]);
    expect((await picture()).row).toBeNull();
  });

  it('is erp_finder_import with no more than the import needs, not one that reads the tenants', async () => {
    const client = memoryBucket();
    const refusal = 'can do more than import: it may read the list of tenants; nothing was done';
    // Of the whole table, of one column, and by way of everybody.
    for (const [what, to] of [
      ['select', 'erp_finder_import'],
      ['select (id)', 'erp_finder_import'],
      ['select (id)', 'public'],
    ]) {
      await admin.unsafe(`grant ${what} on platform.tenants to ${to}`);
      try {
        for (const argv of [importing(), ['--clean'], ['--clean', '--dry-run']])
          expect(await command(argv, { env: production(), seams: { client } })).toMatchObject({
            code: 1,
            out: [],
            err: [expect.stringContaining(refusal)],
          });
      } finally {
        await admin.unsafe(`revoke ${what} on platform.tenants from ${to}`);
      }
    }
    expect(client.sent).toEqual([]);
    expect((await picture()).row).toBeNull();
  });

  it.each([
    ['superuser', 'it is a superuser'],
    ['bypassrls', 'it has BYPASSRLS'],
    ['createrole', 'it has CREATEROLE'],
    ['createdb', 'it has CREATEDB'],
    ['replication', 'it has REPLICATION'],
    ['in role pg_monitor', 'it is a member of another role'],
    ['', null],
  ])('is refused as a role made with "%s"', async (attribute, why) => {
    // A role of this case alone: the real one is shared by every test of this machine.
    const role = `${database?.name}_role`;
    psql(`create role "${role}" login password 'x' ${attribute}`);
    const address = new URL(importUrl);
    address.username = role;
    address.password = 'x';
    const sql = connect(address.toString());
    try {
      const check = checkRole(sql, role);
      if (why === null) await check;
      else await expect(check).rejects.toThrow(why);
      // And never as another one than was meant.
      await expect(checkRole(sql)).rejects.toThrow('another role than erp_finder_import');
    } finally {
      await sql.end({ timeout: 0 });
      psql(`drop role "${role}"`);
    }
  });

  it('reads no address of the owner where none can be allowed', async () => {
    const owners = { MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url };
    const cases: Record<string, string>[] = [
      { APP_ENV: 'production', ...owners },
      { NODE_ENV: 'production', ...owners },
      { ...BUCKET, ...owners },
      { ...owners, FINDER_IMPORT_DATABASE_URL: 'postgres://erp:hidden@db.invalid/erp' },
    ];
    for (const told of cases) {
      const read: string[] = [];
      const env = new Proxy(told, {
        get(target, name: string) {
          read.push(name);
          return target[name];
        },
        ownKeys: never('all variables'),
      });
      const { code } = await command(['--clean'], { env, seams: { client: memoryBucket() } });
      expect(code).toBe(1);
      expect(read.filter((name) => /MIGRATOR|^PLATFORM|TENANT/.test(name))).toEqual([]);
    }
  });

  it('is not the owner because the variable is missing, whatever else is set', async () => {
    const owners = { MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url };
    const hosted = 'postgres://erp:hidden@db.invalid:5432/erp';
    const client = memoryBucket();
    const cases: [Record<string, string>, string[]][] = [];
    for (const argv of [importing(), ['--clean'], ['--clean', '--dry-run']])
      cases.push(
        [{ APP_ENV: 'production', ...BUCKET, ...owners }, argv],
        [{ APP_ENV: 'production', ...owners }, argv],
        [{ NODE_ENV: 'Production ', ...owners }, argv],
        // Without the word production a bucket, or a database elsewhere, is a hosted run as well.
        [{ ...BUCKET, ...owners }, argv],
      );
    cases.push([
      { MIGRATOR_PLATFORM_DATABASE_URL: hosted, MIGRATOR_TENANT_DATABASE_URL: hosted },
      ['--clean', '--dry-run'],
    ]);
    for (const [env, argv] of cases)
      expect(await command(argv, { env, seams: { client } })).toMatchObject({
        code: 1,
        out: [],
        err: [expect.stringContaining('FINDER_IMPORT_DATABASE_URL is missing')],
      });
    expect(
      await command(['--clean', '--target', 'feed'], {
        env: { APP_ENV: 'production', FINDER_IMPORT_DATABASE_URL: importUrl },
      }),
    ).toMatchObject({ code: 1, err: [expect.stringContaining('leave --target out')] });
    expect(client.sent).toEqual([]);
  });
});

describe('a key that reaches the files of tenants', () => {
  const env = () => ({
    APP_ENV: 'production',
    ...BUCKET,
    FINDER_IMPORT_DATABASE_URL: importUrl,
  });
  const body = { Body: { transformToByteArray: async () => new Uint8Array(1), destroy() {} } };
  const failing =
    (name: string, status?: number, code?: string): Reach =>
    () => {
      throw Object.assign(s3Error(name, status), { code });
    };
  const listing =
    (prefix: string | undefined, answer: object): Reach =>
    (command) =>
      command instanceof ListObjectsV2Command && command.input.Prefix === prefix
        ? answer
        : undefined;
  const reading =
    (answer: () => unknown): Reach =>
    (command) =>
      command instanceof GetObjectCommand ? answer() : undefined;
  const missing = () => {
    throw s3Error('NoSuchKey', 404);
  };
  const versions =
    (answer: object): Reach =>
    (command) =>
      command instanceof ListObjectVersionsCommand ? answer : undefined;
  /** To a write or a delete, which both carry a condition: without it nothing may be sent. */
  const changing =
    (Command: typeof PutObjectCommand | typeof DeleteObjectCommand, answer: () => unknown): Reach =>
    (command) => {
      if (!(command instanceof Command)) return undefined;
      const { IfMatch, IfNoneMatch } = command.input as { IfMatch?: string; IfNoneMatch?: string };
      expect(IfMatch ?? IfNoneMatch).toBe('*');
      return answer();
    };
  const condition = (status: number) => () => {
    throw s3Error(status === 404 ? 'NoSuchKey' : 'PreconditionFailed', status);
  };
  const said = () => ({});
  const cases: [string, Reach, string][] = [
    ['lists them', listing('t/', { Contents: [{ Key: 't/of-a-tenant/file' }] }), 'may list'],
    ['is answered with an empty list', listing('t/', {}), 'may list'],
    ['lists the bucket when it names no prefix', listing(undefined, {}), 'may list'],
    ['lists the bucket when the prefix is empty', listing('', {}), 'may list'],
    ['reads one', reading(() => body), "may read tenants' files"],
    ['hears that a file is not there', reading(missing), 'or list them'],
    ['lists old versions', versions({ Versions: [{ Key: 't/of-a-tenant/f' }] }), 'old versions'],
    ['is answered with no old version', versions({}), 'may list the old versions'],
    ['writes', changing(PutObjectCommand, said), 'may write among'],
    ['may write, but the file is there', changing(PutObjectCommand, condition(412)), 'may write'],
    ['may write, and somebody else does', changing(PutObjectCommand, condition(409)), 'may write'],
    ['deletes', changing(DeleteObjectCommand, said), 'may delete'],
    ['may delete what is there (412)', changing(DeleteObjectCommand, condition(412)), 'may delete'],
    ['may delete what is there (404)', changing(DeleteObjectCommand, condition(404)), 'may delete'],
    ['cannot reach the bucket', failing('Error', undefined, 'ECONNRESET'), 'could not be found'],
    ['is a wrong key', failing('InvalidAccessKeyId', 403), 'InvalidAccessKeyId (403)'],
    ['has a clock that is wrong', failing('RequestTimeTooSkewed', 403), 'could not be found'],
    ['is of another bucket', failing('NoSuchBucket', 404), 'could not be found'],
    ['meets a server in trouble', failing('InternalError', 500), 'InternalError (500)'],
  ];
  it.each(cases)('one that %s: neither an import nor a clean begins', async (_, reach, why) => {
    // A release to clean, so that a clean would have work.
    const good = memoryBucket();
    for (const release of [IN_USE, RELEASE])
      expect(
        (await command(['--release', release], { env: env(), seams: { client: good } })).code,
      ).toBe(0);
    await activate(admin, RELEASE, null);
    const before = [await picture(IN_USE), await picture()];
    const client = memoryBucket(reach);
    for (const [key, file] of good.files) client.files.set(key, file);
    for (const argv of [['--release', '2000-03-01.0', '--report', reportFile], ['--clean']]) {
      const { code, out, err, said } = await command(argv, { env: env(), seams: { client } });
      expect({ code, out }).toEqual({ code: 1, out: [] });
      expect(err).toEqual([expect.stringContaining(why)]);
      expect(said).not.toMatch(/canary|\bt\/|p\/finder|of-a-tenant/);
    }
    expect([await picture(IN_USE), await picture()]).toEqual(before);
    expect(await rowOf(admin, '2000-03-01.0')).toBeNull();
    expect(existsSync(reportFile)).toBe(false);
    expect(client.files).toEqual(good.files);
    // It asked and did nothing else; a write or a delete only with the condition that nothing changes.
    for (const sent of client.sent) {
      const isRead = [ListObjectsV2Command, ListObjectVersionsCommand, GetObjectCommand].some(
        (Command) => sent instanceof Command,
      );
      const { Key, IfMatch, IfNoneMatch } = sent.input as Record<string, unknown>;
      const isPut = sent instanceof PutObjectCommand && IfNoneMatch === '*';
      const isDelete = sent instanceof DeleteObjectCommand && IfMatch === '*';
      expect(isRead || isPut || isDelete, sent.constructor.name).toBe(true);
      if (isPut) expect(Key).toBe('t/finder-canary');
      if (isDelete) expect(Key).toBe('t/finder-never');
    }
    expect(JSON.stringify(client.sent.map(({ input }) => input))).not.toContain('p/finder');
  });

  it('one that is refused goes on: it asked before all else, for one name and one byte', async () => {
    const client = memoryBucket();
    expect((await command(importing(), { env: env(), seams: { client } })).code).toBe(0);
    const { FINDER_S3_BUCKET: Bucket } = BUCKET;
    expect(client.sent.slice(0, 7).map(({ input }) => input)).toEqual([
      { Bucket, Prefix: 't/', MaxKeys: 1 },
      { Bucket, MaxKeys: 1 },
      { Bucket, Prefix: '', MaxKeys: 1 },
      { Bucket, Key: 't/finder-canary', Range: 'bytes=0-0' },
      { Bucket, Prefix: 't/', MaxKeys: 1 },
      { Bucket, Key: 't/finder-canary', Body: 'x', IfNoneMatch: '*' },
      { Bucket, Key: 't/finder-never', IfMatch: '*' },
    ]);
    const outside = client.sent
      .slice(7)
      .map(({ input }) => input as { Key?: string; Prefix?: string })
      .filter(({ Key, Prefix }) => !(Key ?? Prefix)?.startsWith('p/finder/'));
    expect(outside).toEqual([]);
  });

  it('is not asked of a dry run, which opens no store', async () => {
    const client = memoryBucket(never('the bucket'));
    for (const argv of [importing('--dry-run'), ['--clean', '--dry-run']])
      expect((await command(argv, { env: env(), seams: { client } })).code).toBe(0);
    expect(client.sent).toEqual([]);
  });
});

describe('the report', () => {
  it('has the sums of runImport, printed and in the file', async () => {
    await imported();
    const { report } = await imported();
    const { code, out } = await command(importing('--report', reportFile));
    expect(code).toBe(0);
    const text = readFileSync(reportFile, 'utf8');
    expect(out.at(-1)).toBe(text.trimEnd());
    expect(text).toMatch(new RegExp(`^# Catalogue ${RELEASE}\n\nready: `));

    const countries = tableOf(text, 'Countries');
    const reasons = tableOf(text, 'Dropped, by reason');
    const add = (rows: number[][]) =>
      rows.reduce((sums, row) => sums.map((n, i) => n + (row[i] as number)));
    const expected = COUNTRIES.map((country) => {
      const { read, uploaded, skipped } = report.countries[country] as NonNullable<
        (typeof report.countries)[string]
      >;
      const dropped = Object.values(read.dropped);
      expect(reasons[country]).toEqual(dropped);
      const row = [read.rows, read.kept, add(dropped.map((n) => [n]))[0], uploaded, skipped];
      expect(countries[country]).toEqual(row);
      return row as number[];
    });
    expect(countries.All).toEqual(add(expected));
    expect(countries.All?.[1]).toBe(ROWS);
    expect(reasons.All).toEqual(add(COUNTRIES.map((country) => reasons[country] as number[])));
    expect(Object.keys(countries)).toEqual([...COUNTRIES, 'All']);
  });

  it('names unknown datasets with ATTENTION, and categories nothing maps, of a folder', async () => {
    const rows = [...inventedRows({ places: ROWS })];
    // biome-ignore lint/suspicious/noExplicitAny: a row of the release, as inventedRows gives it
    const [, , whole] = rows.filter((row: any) => 'place' in toPlace(row, RULES)) as any[];
    const country = whole.addresses[0].country as string;
    const added = [
      { id: 'added-1', sources: [{ property: '', dataset: 'new | data\nATTENTION: set' }] },
      { id: 'added-2', taxonomy: { primary: 'made | up', hierarchy: [], alternates: [] } },
      { id: 'added-3', taxonomy: { primary: 'made | up', hierarchy: [], alternates: [] } },
    ].map((change) => ({ ...whole, basic_category: null, ...change }));
    const source = await writeParquet(join(dir, 'parquet'), [...rows, ...added]);
    const { code, out } = await command(importing('--source', source, '--report', reportFile), {
      seams: {
        open: (options: Parameters<typeof openRelease>[0]) =>
          options.source === undefined ? never('the real release')() : openRelease(options),
      },
    });
    expect(code).toBe(0);
    const text = readFileSync(reportFile, 'utf8');
    expect(out.at(-1)).toBe(text.trimEnd());
    const attention = text.split('\n').filter((line) => line.startsWith('ATTENTION:'));
    expect(attention).toContain(
      `ATTENTION: ${country}: the dataset new data ATTENTION: set is unknown, rows left out: 1`,
    );
    // The invented rows have one of their own, once in three countries.
    const others = attention.filter((line) => line.includes('the dataset Never Heard Of is'));
    expect(attention).toHaveLength(1 + others.length);
    expect(others).toHaveLength(3);
    expect(text.slice(text.indexOf('## Categories not mapped'))).toContain(
      `| ${country} | made up | 2 |`,
    );
    expect(tableOf(text, 'Countries').All?.[1]).toBe(ROWS + 2);
  });

  it('says of a run for some countries what is missing, and ends with 0', async () => {
    const [some, others] = [COUNTRIES.slice(0, 2), COUNTRIES.slice(2)];
    const first = await command(importing('--countries', some.join(), '--report', reportFile));
    expect(first.code).toBe(0);
    const lines = readFileSync(reportFile, 'utf8').split('\n');
    expect(lines).toContain(`importing: ${others.join(', ')} missing; not ready`);
    for (const country of others) expect(lines).toContain(`ATTENTION: ${country} is not finished`);
    expect((await picture()).row?.state).toBe('importing');

    const second = await command(importing('--countries', others.join()));
    expect(second.code).toBe(0);
    expect(second.said).not.toContain('missing');
    expect((await picture()).row?.state).toBe('ready');
  });

  it.each([
    ['CATALOGUE_TOO_LARGE', 'larger than the database takes (CATALOGUE_TOO_LARGE)'],
    [
      'TOO_MANY_CATALOGUES',
      'as many releases as it takes, and this one is new (TOO_MANY_CATALOGUES)',
    ],
  ])('says in words what the database refuses as %s', async (name, words) => {
    await admin.unsafe(`
      create function platform.refuse_for_a_test() returns trigger language plpgsql
        as $$ begin raise exception '${name}'; end $$;
      create trigger refuse_for_a_test before insert on platform.finder_catalogues
        for each row execute function platform.refuse_for_a_test()`);
    try {
      const { code, err } = await command(importing());
      expect(code).toBe(1);
      expect(err).toEqual([expect.stringContaining(words)]);
    } finally {
      await admin.unsafe('drop function platform.refuse_for_a_test() cascade');
    }
  });

  it('names what did not finish when the import fails, and ends with 1', async () => {
    const real = openFinderStore({ FILES_DIR: dir });
    const [first, second, ...later] = COUNTRIES as [string, string, ...string[]];
    const store = {
      ...real,
      put: async (key: string, bytes: Uint8Array, hash: string) => {
        if (key.includes(`/${second}/`))
          throw new Error('finder store: put failed at https://db.invalid/x');
        await real.put(key, bytes, hash);
      },
    };
    const { code, err } = await command(importing('--report', reportFile), { seams: { store } });
    expect(code).toBe(1);
    expect(err).toEqual(['finder:import: finder store: put failed at (address)']);
    const lines = readFileSync(reportFile, 'utf8').split('\n');
    expect(lines.filter((line) => line.startsWith('ATTENTION:'))).toEqual([
      'ATTENTION: the import failed: finder store: put failed at (address)',
      ...[second, ...later].map((country) => `ATTENTION: ${country} did not finish`),
    ]);
    expect(lines).toContain(`Finished: ${first}.`);
    expect((await picture()).row?.state).toBe('importing');
  });

  it('ends with 1 when files are gone at the end, and names them', async () => {
    const onPoint = async (point: string) => {
      if (point === 'checking') rmSync(join(dir, `p/finder/places/${RELEASE}/SE/index.json.gz`));
    };
    const { code, out } = await command(importing(), { seams: { onPoint } });
    expect(code).toBe(1);
    expect(out.at(-1)).toContain('ATTENTION: SE: index.json.gz is missing');
    expect(out.at(-1)).not.toContain('\nready');
    expect((await picture()).row?.state).toBe('importing');
  });

  it('ends with 1 when the file cannot be written, although the release is ready', async () => {
    const onPoint = async (point: string) => {
      if (point === 'ready-before') mkdirSync(reportFile);
    };
    const { code, err } = await command(importing('--report', reportFile), { seams: { onPoint } });
    rmSync(reportFile, { recursive: true });
    expect(code).toBe(1);
    expect(err).toEqual(['finder:import: the report was not written: failed with EISDIR']);
    expect((await picture()).row?.state).toBe('ready');
  });
});

describe('--dry-run', () => {
  /** A store that must not be opened: whatever is asked of it is an error. */
  const seams = {
    store: new Proxy({} as never, {
      get: () => {
        throw new Error('the store was used');
      },
    }),
  };

  it('counts what an import would keep, writes nothing and needs no lock', async () => {
    await threeReleases();
    const before = [await picture(OLDER), await picture(IN_USE), await picture()];
    const args = ['--release', '2000-03-01.0', '--dry-run', '--report', reportFile];
    const { code, out } = await withFinderLock(admin, () => command(args, { seams }));
    expect(code).toBe(0);
    expect(out.at(-1)).toContain('dry run: nothing was written');
    const { All } = tableOf(out.at(-1) as string, 'Countries');
    expect(All).toHaveLength(3);
    expect(All?.[1]).toBe(ROWS);
    expect(existsSync(reportFile)).toBe(false);
    expect(await picture('2000-03-01.0')).toEqual({ row: null, files: {} });
    expect([await picture(OLDER), await picture(IN_USE), await picture()]).toEqual(before);
  });

  it('says what a clean-up would remove and removes nothing', async () => {
    expect(await command(['--clean', '--dry-run'], { seams })).toMatchObject({
      code: 0,
      out: ['no release to remove', 'dry run: nothing was removed'],
    });
    await threeReleases();
    const before = [await picture(OLDER), await picture(IN_USE), await picture()];
    const { code, out } = await withFinderLock(admin, () =>
      command(['--clean', '--dry-run'], { seams }),
    );
    expect(code).toBe(0);
    const line = (release: string, at: number) =>
      `${release} (ready): would remove its files, ` +
      `${Object.keys(before[at]?.files ?? {}).length} of them in complete countries`;
    expect(out).toEqual([line(IN_USE, 1), line(OLDER, 0), 'dry run: nothing was removed']);
    expect([await picture(OLDER), await picture(IN_USE), await picture()]).toEqual(before);
  });
});

describe('usage', () => {
  it.each([
    ['nothing', []],
    ['an unknown option', importing('--force')],
    ['a word too many', importing('now')],
    ['an option without its value', ['--release']],
    ['a wrong name of a release', ['--release', '2026-12-17']],
    ['a release and --clean', importing('--clean')],
    ['--clean with an option of the import', ['--clean', '--if-new']],
    ['--clean with countries', ['--clean', '--countries', 'SE']],
    ['a country that is not open', importing('--countries', 'SE,DE')],
    ['countries in small letters', importing('--countries', 'se')],
    ['no country', importing('--countries', '')],
    ['a country twice', importing('--countries', 'SE,SE')],
    ['a source that is not there', importing('--source', join(dir, 'nowhere'))],
    ['an empty source', importing('--source', '')],
    ['the newest release out of a folder', ['--release', 'latest', '--source', dir]],
    ['a report in a folder that is not there', importing('--report', join(dir, 'nowhere/r.md'))],
    ['a folder as the report', importing('--report', dir)],
    ['an unknown local set', importing('--target', 'production')],
  ])('%s ends with 2 and changes nothing', async (_name, argv) => {
    const { code, out, err } = await command(argv);
    expect(code).toBe(2);
    expect(out).toEqual([]);
    expect(err).toHaveLength(2);
    expect(err[1]).toBe(USAGE);
    expect(await admin.unsafe('select from platform.finder_catalogues')).toHaveLength(0);
  });
});

describe('pnpm finder:import', () => {
  it('is this command, with the heap the import counts on, and ends by itself', () => {
    const { scripts } = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    const line: string = scripts['finder:import'];
    expect(line).toBe('node --max-old-space-size=3072 --import tsx tools/finder/places-import.mjs');
    const [program, ...args] = line.split(' ') as [string, ...string[]];
    const { status, stdout, stderr } = spawnSync(program, [...args, '--clean', '--dry-run'], {
      cwd: repoRoot,
      env: { PATH: process.env.PATH, ...localEnv },
      encoding: 'utf8',
    });
    expect({ status, stdout, stderr }).toEqual({
      status: 0,
      stdout: 'no release to remove\ndry run: nothing was removed\n',
      stderr: '',
    });
  });
});
