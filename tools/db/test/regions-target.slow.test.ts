// The local target `regions` end to end (track TS7B, step TS7BS10): `ensureRegionsTarget` from
// empty databases, run again, the command, its refusals, and `pnpm db:migrate --target regions`.
// Slow: it migrates three databases from nothing.
//
// It drops and creates the three databases of the target (`erp_reg_*`), as `pnpm rehearse:upgrade`
// does with its own: a stack started with `--regions` must not run beside it (the test of that stack
// waits its turn, regions-lock.ts). They are left ready.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DbRole } from '../../../packages/db/src/contract.ts';
import { connect, readDatabaseIdentity } from '../../../packages/db/src/migrate.ts';
import { platformApi } from '../../../packages/db/src/platform-api.ts';
import { databaseUrl, tenantDatabaseIds } from '../../../packages/db/src/registry.ts';
import { endTenantPools, openTenantPool } from '../../../packages/db/src/tenant-db.ts';
import { passwordsOf } from '../../../packages/db/src/url-scrub.ts';
import { psql, root } from '../lib.mjs';
import {
  ensureRegionsTarget,
  LOCAL_DATABASE_SECRET_KEYS,
  localUrl,
  regionsTargetEnv,
} from '../regions-target.mjs';
import { holdRegionsTarget } from './regions-lock.ts';

const DATABASES = ['erp_reg_platform', 'erp_reg_eu', 'erp_reg_na'];
const RUN_MS = 240_000;
const lines: string[] = [];
const log = (line: string): void => void lines.push(line);

/** Fails when `text` names a URL, a local password or the key. */
function expectClean(text: string): void {
  expect(text).not.toMatch(/postgre(?:s|sql):\/\//i);
  expect(text).not.toContain(LOCAL_DATABASE_SECRET_KEYS.split(':')[1]);
  for (const role of ['client', 'admin', 'ops', 'migrator', 'dispatch'] as const) {
    for (const password of passwordsOf(localUrl(role, 'x'))) expect(text).not.toContain(password);
  }
}

/** Runs a tool of the repository as a process of its own; a variable that is undefined is removed. */
function command(args: string[], env: Record<string, string | undefined> = {}) {
  const r = spawnSync(join(root, 'node_modules/.bin/tsx'), args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  expectClean(r.stdout + r.stderr);
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}

const registry = () =>
  JSON.parse(
    psql(
      `select json_build_object(
         'databases', (select json_agg(json_build_array(id, region, kind, host, state, accepts_new)
                                order by id) from platform.databases),
         'credentials', (select json_agg(json_build_array(database_id, role, key_id)
                                  order by database_id, role) from platform.database_credentials),
         'open', (select json_agg(id order by id) from platform.regions where open))`,
      { db: 'erp_reg_platform' },
    ),
  );
const READY = {
  databases: [
    ['main', 'eu', 'shared', 'postgres', 'active', true],
    ['na1', 'na', 'shared', 'local', 'active', true],
  ],
  credentials: [
    ['na1', 'admin', 'local'],
    ['na1', 'client', 'local'],
    ['na1', 'migrator', 'local'],
    ['na1', 'ops', 'local'],
  ],
  open: ['eu', 'na'],
};

async function identityOf(name: string) {
  const sql = connect(localUrl('migrator', name));
  try {
    return await readDatabaseIdentity(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}
async function expectMigrated(): Promise<void> {
  expect(await identityOf('erp_reg_eu')).toEqual({
    databaseId: 'main',
    pendingTenantMigrations: [],
  });
  expect(await identityOf('erp_reg_na')).toEqual({
    databaseId: 'na1',
    pendingTenantMigrations: [],
  });
}

const recreate = (): void => {
  for (const name of DATABASES) {
    psql(`drop database if exists ${name} with (force)`);
    psql(`create database ${name} owner erp_migrator`);
  }
};

let giveBack: (() => Promise<void>) | undefined;
beforeAll(async () => {
  giveBack = await holdRegionsTarget();
  recreate();
}, RUN_MS);
afterAll(async () => {
  await endTenantPools();
  await giveBack?.();
});

describe('the local target regions', () => {
  it('refuses production and another target, and leaves the databases empty', async () => {
    await expect(ensureRegionsTarget({ log, target: 'dev' })).rejects.toThrow(/regions only/);
    await expect(ensureRegionsTarget({ log, env: { APP_ENV: 'production' } })).rejects.toThrow(
      /APP_ENV is production/,
    );
    const tool = 'tools/db/regions-target.mjs';
    for (const [args, env, message] of [
      [['--target', 'dev'], {}, 'local target regions only'],
      [['--target=multi'], {}, 'local target regions only'],
      [['--target'], {}, 'needs a value'],
      [['--all'], {}, 'usage:'],
      [[], { APP_ENV: 'production' }, 'APP_ENV is production'],
    ] as const) {
      const ran = command([tool, ...args], env);
      expect(ran.code, args.join(' ')).toBe(1);
      expect(ran.err).toContain(message);
    }
    expect(lines).toEqual([]);
    for (const db of DATABASES) {
      expect(psql(`select to_regclass('meta.schema_migrations') is null`, { db })).toBe('t');
    }
  }, 60_000);

  it(
    'the first run migrates the three, registers na1 and opens na',
    async () => {
      await ensureRegionsTarget({ log });
      for (const db of DATABASES) expect(lines.join('\n')).toContain(` to ${db}`);
      expect(lines.at(-1)).toMatch(/^regions-target: ok/);
      expect(registry()).toEqual(READY);
      await expectMigrated();
    },
    RUN_MS,
  );

  it(
    'two first runs at once: the second waits for the first and finds the work done',
    async () => {
      recreate();
      const said: string[][] = [[], []];
      // Settled, not all: a run that failed must not leave the other one at work behind this case.
      const ended = await Promise.allSettled(
        said.map((own) => ensureRegionsTarget({ log: (line: string) => void own.push(line) })),
      );
      expect(ended.filter((run) => run.status === 'rejected')).toEqual([]);
      const applied = said.map((own) => own.find((line) => line.startsWith('migrate: ok')));
      expect(applied.filter((line) => line === 'migrate: ok, 0 file(s) applied')).toHaveLength(1);
      expect(registry()).toEqual(READY);
      await expectMigrated();
    },
    RUN_MS,
  );

  it(
    'a second run, as the command, applies nothing and puts a closed na1 and na back',
    async () => {
      psql(
        `update platform.databases set state = 'draining', accepts_new = false where id = 'na1';
       update platform.regions set open = false where id = 'na'`,
        { db: 'erp_reg_platform' },
      );
      const ran = command(['tools/db/regions-target.mjs', '--target', 'regions']);
      expect(ran).toMatchObject({ code: 0, err: '' });
      expect(ran.out).toContain('migrate: ok, 0 file(s) applied');
      expect(registry()).toEqual(READY);
      await expectMigrated();
      expectClean(lines.join('\n'));
    },
    RUN_MS,
  );

  it(
    'pnpm db:migrate --target regions takes the platform and main',
    () => {
      const ran = command(['packages/db/src/migrate.ts', '--target', 'regions']);
      expect(ran).toMatchObject({ code: 0, err: '' });
      expect(ran.out).toContain('migrate: ok, 0 file(s) applied');
    },
    RUN_MS,
  );

  it(
    'pnpm db:migrate --target regions --all takes na1 too, through its sealed credential',
    () => {
      const all = ['packages/db/src/migrate.ts', '--target', 'regions', '--all'];
      const withKey = { DATABASE_SECRET_KEYS: LOCAL_DATABASE_SECRET_KEYS, NEON_API_KEY: undefined };
      const ran = command(all, withKey);
      expect(ran).toMatchObject({ code: 0, err: '' });
      expect(ran.out).toContain('migrate: ok, 0 file(s) applied');

      const versions = command(['tools/db/versions.mjs', '--target', 'regions', '--gate'], withKey);
      expect(versions).toMatchObject({ code: 0, err: '' });
      expect(versions.out).toMatch(/^main .*status=ok$/m);
      expect(versions.out).toMatch(/^na1 .*status=ok$/m);

      // It does visit na1: without the key it cannot, and says so.
      const locked = command(all, { ...withKey, DATABASE_SECRET_KEYS: undefined });
      expect(locked.code).toBe(1);
      expect(locked.err).toMatch(/^migrate: database na1 failed: .*DATABASE_SECRET_KEYS/m);
    },
    RUN_MS,
  );

  it(
    'a run that fails at na1 alone says why and opens nothing; the next one makes it good',
    async () => {
      const set = (sql: string, db = 'erp_reg_platform') => psql(sql, { db });
      set(`update platform.databases set state = 'draining', accepts_new = false where id = 'na1';
           update platform.regions set open = false where id = 'na'`);
      const closed = {
        ...READY,
        databases: [READY.databases[0], ['na1', 'na', 'shared', 'local', 'draining', false]],
        open: ['eu'],
      };

      // The database behind the credential is another one.
      const ownId = (id: string) =>
        set(`update hosting.settings set value = '${id}' where key = 'database_id'`, 'erp_reg_na');
      ownId('na2');
      await expect(ensureRegionsTarget({ log })).rejects.toThrow(
        /^database na1 of target regions failed: .*holds the id of another database$/,
      );
      expect(registry()).toEqual(closed);
      ownId('na1');

      // It is missing: the sentence is that of the platform and main.
      psql('drop database erp_reg_na with (force)');
      const missing = 'a database of target regions does not exist; run pnpm db:setup';
      const ran = command(['tools/db/regions-target.mjs']);
      expect(ran).toMatchObject({ code: 1, err: `regions-target: ${missing}` });
      expect(registry()).toEqual(closed);

      psql('create database erp_reg_na owner erp_migrator');
      const said: string[] = [];
      await ensureRegionsTarget({ log: (line: string) => void said.push(line) });
      expect(registry()).toEqual(READY);
      await expectMigrated();
      // The phase of the generated tables ran after na1 had its files, and reached it.
      expect(said.filter((line) => line.startsWith('migrate: generated'))).toEqual([
        'migrate: generated ok, 0 applied, 0 failed',
      ]);
      expectClean(said.join('\n'));
    },
    RUN_MS,
  );

  it(
    'a missing platform or main is said in the same sentence',
    async () => {
      const missing = 'a database of target regions does not exist; run pnpm db:setup';
      for (const db of ['erp_reg_eu', 'erp_reg_platform']) {
        // Renamed, not dropped: the cases after this one use its rows.
        psql(`alter database ${db} rename to ${db}_away`);
        try {
          await expect(ensureRegionsTarget({ log })).rejects.toThrow(missing);
        } finally {
          psql(`alter database ${db}_away rename to ${db}`);
        }
      }
    },
    RUN_MS,
  );

  it('the process of each region reaches its database: na1 by the sealed credential only', async () => {
    try {
      for (const [region, id, name] of [
        ['eu', 'main', 'erp_reg_eu'],
        ['na', 'na1', 'erp_reg_na'],
      ] as const) {
        for (const [key, value] of Object.entries(regionsTargetEnv(region))) vi.stubEnv(key, value);
        const role: DbRole = 'client';
        expect(await tenantDatabaseIds({ role, region })).toEqual([id]);
        expect(await databaseUrl(id, role)).toBe(localUrl(role, name));
        const sql = await openTenantPool(id, role);
        const [row] = await sql.unsafe('select current_database() as name, session_user as login');
        expect(row).toEqual({ name, login: 'erp_client' });
        expect(await platformApi(role).regions_open()).toEqual(['eu', 'na']);
        vi.unstubAllEnvs();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
