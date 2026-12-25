// The registry form of the copy tools (BACKUP_DATABASES=registry): a platform database of this
// file's own (a copy of the run's migrated template) with two tenant databases, one address from a
// variable and one sealed, the rows that are not copied, the daily look of
// `backup:verify --registry` and a restore while the platform cannot be read.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../packages/db/src/migrate.ts';
import { credentialAad, sealSecret } from '../../../packages/db/src/seal.ts';
import { createFromScratchTemplate } from '../../../packages/db/src/testing.ts';
import { literal, psql, superuser } from '../../db/lib.mjs';
import { backupSecrets, backupSources, secretsOf } from '../databases.mjs';
import { runRestore } from '../restore.mjs';
import { runBackup } from '../run.mjs';
import { dailyKey, openStore, sidecarKey } from '../store.mjs';
import { verifyRegistry } from '../verify.mjs';
import {
  assertPgDumpMatchesServer,
  collector,
  liveCounts,
  migratorUrl,
  scratch,
  superUrl,
  tempFolder,
} from './support.ts';

const dbs = scratch('registry');
const platform = `${dbs.prefix}platform`;
const NOW = () => new Date('2026-12-07T02:00:00.000Z');
const later = (hours: number) => () => new Date(NOW().getTime() + hours * 3_600_000);
const HEARTBEAT = 'http://hb.example/ping/registry-token';
const KEY = randomBytes(32).toString('base64');
const KEYS = [{ kid: 'k1', key: Buffer.from(KEY, 'base64') }];

let one = '';
let two = '';
let target = '';
let folder: ReturnType<typeof tempFolder>;
/** Every line any command of this file logged, and every error text of a source. */
const seen: string[] = [];
const sealed: string[] = [];
/** The store of the first run, and what that run did. */
let first: { code: number; lines: string[]; pings: string[] };

function row(id: string, kind: string, state: string, database?: string): void {
  psql(
    `insert into platform.databases (id, region, kind, state)
     values (${literal(id)}, 'eu', ${literal(kind)}, ${literal(state)})`,
    { db: platform },
  );
  if (!database) return;
  const value = sealSecret(superUrl(database), credentialAad(id, 'backup'), KEYS);
  sealed.push(value);
  psql(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values (${literal(id)}, 'backup', ${literal(value)}, 'k1')`,
    { db: platform },
  );
}

/** The check of migration 3115 as it stands there. */
const ID_CHECK = `alter table platform.databases drop constraint if exists databases_id_check,
  add constraint databases_id_check check (id ~ '^[a-z][a-z0-9_]{0,30}$') not valid`;

const drop = (id: string) =>
  psql(`delete from platform.databases where id = ${literal(id)}`, { db: platform });

const env = (more: Record<string, string> = {}) => ({
  BACKUP_DATABASES: 'registry',
  BACKUP_PLATFORM_URL: superUrl(platform),
  BACKUP_DATABASE_URL_MAIN: superUrl(one),
  DATABASE_SECRET_KEYS: `k1:${KEY}`,
  BACKUP_STORE: `file:${join(folder.dir, 'store')}`,
  BACKUP_HEARTBEAT_URL: HEARTBEAT,
  ...more,
});

function recorder() {
  const out = collector();
  const pings: string[] = [];
  const fetch = async (url: string | URL | Request) => {
    pings.push(String(url));
    return new Response(null, { status: 200 });
  };
  const log = (line: string) => {
    seen.push(line);
    out.log(line);
  };
  return { lines: out.lines, pings, fetch: fetch as typeof globalThis.fetch, log };
}

async function run(more: Record<string, string> = {}) {
  const r = recorder();
  const code = await runBackup({ env: env(more), now: NOW, fetch: r.fetch, log: r.log });
  return { code, lines: r.lines, pings: r.pings };
}

async function look(more: Record<string, string> = {}, now = later(1)) {
  const r = recorder();
  const code = await verifyRegistry({ env: env(more), now, fetch: r.fetch, log: r.log });
  return { code, text: r.lines.join('\n'), pings: r.pings };
}

const keysOf = async (name: string) => (await openStore(env().BACKUP_STORE).list(name)).sort();

beforeAll(async () => {
  assertPgDumpMatchesServer();
  await dbs.dropLeftovers();
  one = await dbs.create('one');
  two = await dbs.create('two');
  target = await dbs.create('target', { empty: true });
  psql('create table public.only_in_two (id int primary key)', { db: two });
  if (!createFromScratchTemplate(platform, (sql) => psql(sql))) {
    psql(`create database ${platform} owner erp_migrator`);
    const url = migratorUrl(platform);
    await migrate({
      env: { MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url },
      log: () => {},
    });
  }
  folder = tempFolder('registry');
  row('ded_1', 'dedicated', 'draining', two);
  // Never copied, though each has an address that would work.
  row('rst_1', 'restore', 'active', one);
  row('prep_1', 'shared', 'preparing', one);
  row('off_1', 'dedicated', 'disabled', one);
  row('gone_1', 'shared', 'retired', one);
  first = await run();
}, 120_000);

afterAll(async () => {
  folder?.remove();
  await dbs.dropLeftovers();
}, 60_000);

describe('the registry form of the copy tools', () => {
  it('registry-copies: platform and two tenant databases get their dump and sidecar, one address from a variable, one sealed', async () => {
    expect(first.code).toBe(0);
    expect(first.pings).toEqual([HEARTBEAT]);
    for (const name of ['platform', 'main', 'ded-1']) {
      const key = dailyKey(name, NOW());
      expect(await keysOf(`${name}/daily/`)).toEqual([key, sidecarKey(key)]);
    }
    const tables = async (name: string) => {
      const file = join(folder.dir, 'tables.json');
      rmSync(file, { force: true });
      await openStore(env().BACKUP_STORE).get(sidecarKey(dailyKey(name, NOW())), file);
      return Object.keys(JSON.parse(readFileSync(file, 'utf8')).tables);
    };
    expect(await tables('platform')).toContain('platform.databases');
    expect(await tables('main')).not.toContain('public.only_in_two');
    expect(await tables('ded-1')).toContain('public.only_in_two');
  });

  it('registry-kinds: restore, preparing, disabled and retired databases are not copied', async () => {
    const names = new Set((await keysOf('')).map((k) => k.split('/')[0]));
    expect([...names].sort()).toEqual(['ded-1', 'main', 'platform']);
    const found = await backupSources(env());
    expect(found.databases.map((d) => d.name)).toEqual(['platform', 'ded-1', 'main']);
    // An id whose copies would share a name with the platform's, or with another id, is an error.
    try {
      row('platform', 'shared', 'active');
      // Only a row from before migration 3115 can hold such an id: its check is `not valid`.
      psql('alter table platform.databases drop constraint databases_id_check', { db: platform });
      row('ded-1', 'shared', 'active');
      const odd = (await backupSources(env())).databases.filter((d) => d.error !== undefined);
      expect(odd.map((d) => d.name).sort()).toEqual(['database "ded-1"', 'database "platform"']);
    } finally {
      drop('platform');
      drop('ded-1');
      psql(ID_CHECK, { db: platform });
    }
  });

  it('registry-env-wins: the variable of a database wins over its sealed credential', async () => {
    const found = await backupSources(env({ BACKUP_DATABASE_URL_DED_1: superUrl(one) }));
    expect(found.databases.find((d) => d.name === 'ded-1')).toEqual({
      name: 'ded-1',
      url: superUrl(one),
    });
    const sealedOnly = await backupSources(env());
    expect(sealedOnly.databases.find((d) => d.name === 'ded-1')).toEqual({
      name: 'ded-1',
      url: superUrl(two),
    });
  });

  it('registry-one-fails: no credential for one: the others are copied, exit 1, no heartbeat, the name in the output', async () => {
    row('nocred_1', 'dedicated', 'active');
    try {
      const store = `file:${join(folder.dir, 'partial')}`;
      const r = await run({ BACKUP_STORE: store });
      expect(r.code).toBe(1);
      expect(r.pings).toEqual([]);
      const text = r.lines.join('\n');
      expect(text).toContain('backup nocred-1: FAILED: it has no backup credential');
      expect(text).toContain('BACKUP_DATABASE_URL_NOCRED_1');
      expect(text).toContain('backup: FAILED for nocred-1;');
      for (const name of ['platform', 'main', 'ded-1']) {
        expect(await openStore(store).list(`${name}/daily/`)).toHaveLength(2);
      }
    } finally {
      drop('nocred_1');
    }
    // A sealed value that cannot be opened fails that database alone.
    const other = `k1:${randomBytes(32).toString('base64')}`;
    for (const ring of ['', other, 'broken']) {
      const found = await backupSources(env({ DATABASE_SECRET_KEYS: ring }));
      const failed = found.databases.filter((d) => d.error !== undefined);
      expect(failed.map((d) => d.name)).toEqual(['ded-1']);
      seen.push(...failed.map((d) => String(d.error)));
    }
  });

  it('registry-verify: all fresh is exit 0 and the heartbeat; an old, a missing and a broken copy are all named', async () => {
    // Whatever BACKUP_DATABASES holds, and without any database's credential.
    const fresh = await look({
      BACKUP_DATABASES: `other=${superUrl(one)}`,
      DATABASE_SECRET_KEYS: '',
      BACKUP_DATABASE_URL_MAIN: '',
    });
    expect(fresh.text).toContain('3 databases have a copy younger than 26 hours');
    expect(fresh.code).toBe(0);
    expect(fresh.pings).toEqual([HEARTBEAT]);

    const spec = `file:${join(folder.dir, 'ages')}`;
    const store = openStore(spec);
    const copy = async (name: string, at: Date, sidecar: string) => {
      await store.put(dailyKey(name, at), { body: 'dump' });
      await store.put(sidecarKey(dailyKey(name, at)), { body: sidecar });
    };
    const old = later(-26)();
    await copy('platform', NOW(), JSON.stringify({ takenAt: NOW().toISOString() }));
    await copy('main', old, JSON.stringify({ takenAt: old.toISOString() }));
    await copy('ded-1', NOW(), 'not json');
    row('never_1', 'shared', 'active');
    try {
      const stale = await look({ BACKUP_STORE: spec });
      expect(stale.code).toBe(1);
      expect(stale.pings).toEqual([]);
      expect(stale.text).toContain(
        `verify main: FAILED: no copy younger than 26 hours; the newest was taken ${old.toISOString()}`,
      );
      expect(stale.text).toContain(
        'verify never-1: FAILED: no copy younger than 26 hours; there is no complete copy',
      );
      expect(stale.text).toContain('verify ded-1: FAILED: its copy cannot be read');
      expect(stale.text).toContain('verify: FAILED for ded-1, main, never-1;');
      expect(stale.text).not.toContain('verify platform');
    } finally {
      drop('never_1');
    }
  });

  it('registry-missing-url: a clear message names the variable', async () => {
    const r = await run({ BACKUP_PLATFORM_URL: '' });
    expect(r.code).toBe(1);
    expect(r.pings).toEqual([]);
    expect(r.lines).toEqual([
      'backup: FAILED: BACKUP_PLATFORM_URL is not set; BACKUP_DATABASES=registry needs it',
    ]);
    const l = await look({ BACKUP_PLATFORM_URL: '' });
    expect(l.code).toBe(1);
    expect(l.text).toContain('BACKUP_PLATFORM_URL is not set');
  });

  it('registry-list-form: the list works without any new variable and loads no TypeScript, plain node opens a sealed credential', () => {
    const dir = join(folder.dir, 'hooks');
    mkdirSync(dir);
    // Refuses every TypeScript file and tsx: what the list form must never ask for.
    writeFileSync(
      join(dir, 'hooks.mjs'),
      `export async function resolve(specifier, context, next) {
         if (/(^|[/:])tsx([/]|$)|[.]ts([?]|$)/.test(specifier)) throw new Error('loads-typescript');
         return next(specifier, context);
       }`,
    );
    writeFileSync(
      join(dir, 'register.mjs'),
      `import { register } from 'node:module'; register('./hooks.mjs', import.meta.url);`,
    );
    const script = `
      const { backupSources } = await import(${JSON.stringify(pathToFileURL(resolve('tools/backup/databases.mjs')).href)});
      const found = await backupSources(process.env);
      console.log(found.databases.map((d) => d.name + (d.error ? ':' + d.error : '')).join('|'));`;
    const node = (more: Record<string, string>, hooked: boolean) =>
      spawnSync(
        process.execPath,
        [
          ...(hooked ? ['--import', pathToFileURL(join(dir, 'register.mjs')).href] : []),
          '--input-type=module',
          '-e',
          script,
        ],
        { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', ...more } },
      );
    const list = node({ BACKUP_DATABASES: `a=${superUrl(one)}` }, true);
    expect([list.status, list.stdout]).toEqual([0, 'a\n']);
    // The hook does bite: the registry form asks for TypeScript, which then cannot be loaded.
    const { BACKUP_STORE, BACKUP_HEARTBEAT_URL, ...registry } = env();
    expect(node(registry, true).stderr).toContain('loads-typescript');
    expect(node(registry, false).stdout).toBe('platform|ded-1|main\n');
    // Without its loader the platform is not lost: a restore refuses, it does not go on unchecked.
    const before = liveCounts(target);
    const restore = spawnSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(join(dir, 'register.mjs')).href,
        resolve('tools/backup/restore.mjs'),
        ...['--name', 'main', '--to', superUrl(target)],
      ],
      { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', ...env() } },
    );
    const text = restore.stdout + restore.stderr;
    seen.push(text);
    expect(restore.status).toBe(1);
    expect(text).toContain('the registry form needs tsx');
    expect(text).not.toContain('sources could not be checked');
    expect(liveCounts(target)).toEqual(before);
  });

  it('registry-restore-down: a restore by name works while the platform is unreachable', async () => {
    const down = env({
      BACKUP_PLATFORM_URL: `postgres://${superuser.name}:${superuser.password}@127.0.0.1:1/gone`,
    });
    const nameless = recorder();
    expect(
      await runRestore({ argv: ['--to', superUrl(target)], env: down, log: nameless.log }),
    ).toBe(1);
    expect(nameless.lines.join('\n')).toContain('--name <name> is needed');

    const onPlatform = recorder();
    expect(
      await runRestore({
        argv: ['--name', 'main', '--to', down.BACKUP_PLATFORM_URL],
        env: down,
        log: onPlatform.log,
      }),
    ).toBe(1);
    expect(onPlatform.lines.join('\n')).toContain('database "platform"');

    const r = recorder();
    const argv = ['--name', 'main', '--to', superUrl(target)];
    expect(await runRestore({ argv, env: down, log: r.log })).toBe(0);
    expect(r.lines.join('\n')).toContain('sources could not be checked');
    expect(liveCounts(target)).toEqual(liveCounts(one));

    // With the platform there, a database of the registry is still refused as a target.
    const source = recorder();
    expect(
      await runRestore({
        argv: ['--name', 'main', '--to', superUrl(two)],
        env: env(),
        log: source.log,
      }),
    ).toBe(1);
    expect(source.lines.join('\n')).toContain('database "ded-1"');
  });

  it('registry-no-leak: no address, password, sealed value or key is in any output', async () => {
    // Failures that carry an address: a wrong password, a closed port, addresses that are none.
    const wrong = superUrl(one).replace(superuser.password, 'wrong-Pw-5521');
    await run({ BACKUP_PLATFORM_URL: wrong });
    await run({
      BACKUP_DATABASE_URL_MAIN: wrong,
      BACKUP_DATABASE_URL_DED_1: 'postgres://u:half-Pw-7733@127.0.0.1:1/x',
      BACKUP_STORE: `file:${join(folder.dir, 'leak')}`,
    });
    await run({
      BACKUP_DATABASE_URL_MAIN: 'mysql://u:other-Pw-8844@h/x',
      BACKUP_STORE: `file:${join(folder.dir, 'leak2')}`,
    });
    // A password with an unencoded delimiter: the driver takes a piece of it for the host and names
    // it in its error. As the platform's address, a database's, one of the list and a target.
    for (const [i, password] of [
      'cut-Pw-1/x9',
      'cut-Pw-2?x9',
      'q1@cut-Pw-3/x9',
      'cut%2DPw-4/x9',
    ].entries()) {
      const url = `postgres://u:${password}@127.0.0.1:1/x`;
      const store = { BACKUP_STORE: `file:${join(folder.dir, `leak-cut-${i}`)}` };
      expect((await run({ BACKUP_PLATFORM_URL: url })).code).toBe(1);
      expect((await run({ BACKUP_DATABASES: `main=${url}`, ...store })).code).toBe(1);
      const r = recorder();
      const argv = ['--name', 'main', '--to', url];
      expect(await runRestore({ argv, env: env(), log: r.log })).toBe(1);
    }
    const cut = await run({
      BACKUP_DATABASE_URL_MAIN: 'postgres://u:cut-Pw-5/x9@127.0.0.1:1/x',
      BACKUP_STORE: `file:${join(folder.dir, 'leak3')}`,
    });
    expect(cut.lines.join('\n')).toContain('backup main: FAILED');
    // An address without such a character gives no further text, also with an `@` in its query.
    expect(secretsOf('postgres://u:pass@host.example/db?application_name=a@b')).toEqual([
      'postgres://u:pass@host.example/db?application_name=a@b',
      'pass',
      'pass',
    ]);

    const text = seen.join('\n');
    expect(text).toContain('backup main: FAILED');
    expect(text).not.toMatch(/cut-Pw/);
    for (const secret of [
      superuser.password,
      'wrong-Pw-5521',
      'half-Pw-7733',
      'other-Pw-8844',
      'registry-token',
      KEY,
      ...sealed,
    ]) {
      expect(text.includes(secret), secret.slice(0, 6)).toBe(false);
    }
    // No address at all; "is not a postgres:// URL" is fixed text.
    expect(text).not.toMatch(/postgres(ql)?:\/\/\S/);
    // And the cleaner of the commands knows them before anything is read.
    expect(backupSecrets(env())).toEqual(
      expect.arrayContaining([superUrl(platform), superUrl(one), superuser.password, KEY]),
    );
  });
});
