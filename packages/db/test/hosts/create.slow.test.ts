// `createDatabase` from nothing to `active` on the three hosts, stopped after every stage and
// started again, and its refusals (TS6BS10, docs/design/part-30.md 2.10). A slow test: collected
// only with ERP_SLOW_TESTS=1 (vitest.config.ts). The platform database, the ids, the databases and
// the Neon stand-in are the file's own (support.ts); roles that a case makes have scratch names
// (`ts6b_…`), because the `erp_*` roles belong to the server every other test uses.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CreateDatabaseError, type CreateStage } from '../../src/create.ts';
import { type Env, loadDbEnv, localDbEnv } from '../../src/env.ts';
import { HostError, hostFor } from '../../src/hosts/index.ts';
import {
  DATABASE_ROLES,
  type DatabaseRole,
  DatabaseRolesError,
  newRolePassword,
} from '../../src/hosts/roles.ts';
import { registryEnv } from '../../src/migrate-targets.ts';
import {
  addDatabase,
  DatabasesError,
  openCredential,
  setCredential,
  setDatabase,
} from '../../src/registry-write.ts';
import { loadKeyRings } from '../../src/seal.ts';
import { psql } from '../dated/scratch.ts';
import { holdMulti } from '../migrate/databases.ts';
import { superuserSql } from '../registry/scratch.ts';
import {
  databasesLike,
  hostAnswering,
  hostWith,
  login,
  on,
  openScene,
  type Scene,
  superuserUrl,
} from './support.ts';

const CASE_MS = 120_000;
const STAGES: CreateStage[] = [
  'registered',
  'host',
  'roles',
  'credentials',
  'migrated',
  'safe',
  'active',
];
const STANDBY_REFUSAL =
  'a standby is configured (STANDBY_URLS): a database without a standby of its own would stop ' +
  'every release until track TS7C; docs/RUNBOOK.md, "Create a dedicated database"';
const STANDBY_WARNING =
  'the platform database is the primary of a standby: if the GitHub secret STANDBY_URLS is set, ' +
  'every release stops once this database exists, until track TS7C; docs/RUNBOOK.md, ' +
  '"Create a dedicated database"';

let s: Scene;
/** The names of scratch roles of this file start with it. */
const ROLES = `ts6b_${Math.floor(Date.now() / 1000)}_${randomBytes(3).toString('hex')}`;
const extraDatabases: string[] = [];

const dropRoles = () => {
  for (const name of superuserSql(`select rolname from pg_roles where rolname ~ '^${ROLES}_'`)
    .split('\n')
    .filter(Boolean)) {
    superuserSql(`drop role "${name}"`);
  }
};
const localPasswordsStored = () =>
  superuserSql(`select rolname, rolpassword from pg_authid where rolname ~ '^erp_' order by 1`);
let passwordsBefore = '';

beforeAll(async () => {
  passwordsBefore = localPasswordsStored();
  s = await openScene('erp_ts6a_create_');
}, CASE_MS);
beforeEach(async () => {
  await fetch(`${s.neon.url}/_mock/reset`, { method: 'POST' });
}, CASE_MS);
afterAll(async () => {
  await s?.close();
  for (const name of extraDatabases) superuserSql(`drop database if exists "${name}" with (force)`);
  dropRoles();
}, CASE_MS);

class Stop extends Error {}
/** An `onStage` that throws after `stage`. */
const stopAfter = (stage: CreateStage) => ({
  onStage: (reached: CreateStage) => {
    if (reached === stage) throw new Stop(stage);
  },
});

/** The refusal of a run: an error with a fixed sentence, without a cause or a secret. */
async function refusal(run: Promise<unknown>): Promise<Error> {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  const kinds = [CreateDatabaseError, HostError, DatabaseRolesError, DatabasesError];
  if (!(error instanceof Error) || !kinds.some((kind) => error instanceof kind)) {
    throw new Error(`not refused with a fixed sentence: ${(error as Error | null)?.name}`);
  }
  expect(error.cause).toBeUndefined();
  s.expectClean(error, `${error.stack}`, JSON.stringify(error));
  return error;
}
const sentence = async (run: Promise<unknown>): Promise<string> => (await refusal(run)).message;

/** The run ended: one row, one credential per role, and each of them opens `database`. */
async function expectActive(id: string, database: string, host = 'local'): Promise<void> {
  expect(await s.row(id)).toMatchObject({ host, state: 'active', accepts_new: false });
  const urls = await s.urls(id);
  expect(Object.keys(urls)).toEqual(['admin', 'client', 'dispatch', 'migrator', 'ops']);
  for (const [role, url] of Object.entries(urls)) {
    expect(await login(url)).toBe(`erp_${role}@${database}`);
  }
  const [own] = await on(
    urls.migrator ?? '',
    (sql) => sql`select value from hosting.settings where key = 'database_id'`,
  );
  expect(own?.value).toBe(id);
}
const localName = (id: string) => `erp_db_${id}`;
const posts = () => s.neon.requests.filter((r) => r.method === 'POST');

describe('the host local', { timeout: CASE_MS }, () => {
  it('takes a database from nothing to active, and answers "already" afterwards', async () => {
    const id = s.id();
    const reached: CreateStage[] = [];
    const lines: string[] = [];
    const deps = {
      onStage: (stage: CreateStage) => void reached.push(stage),
      log: (line: string) => void lines.push(line),
    };
    expect(await s.create({ id, note: 'a note' }, deps)).toEqual({
      id,
      already: false,
      skippedRoles: ['erp_backup'],
    });
    expect([reached, lines]).toEqual([STAGES, []]);
    expect(await s.row(id)).toEqual({
      kind: 'dedicated',
      region: 'eu',
      host: 'local',
      state: 'active',
      accepts_new: false,
      note: 'a note',
      provider_ref: { database: localName(id) },
    });
    await expectActive(id, localName(id));
    const [version] = await s.sql`
      select applied > 0 as applied from platform.database_versions where database_id = ${id}`;
    expect(version?.applied).toBe(true);

    const state = async () => [
      await s.sql`select * from platform.databases where id = ${id}`,
      await s.sql`select * from platform.database_credentials where database_id = ${id}`,
    ];
    const before = await state();
    const already = { id, already: true, skippedRoles: [] };
    expect(await s.create({ id }, deps)).toEqual(already);
    // Also with a standby, which refuses every other run.
    expect(await s.create({ id, env: { ...s.env, STANDBY_URLS: 'x' } }, deps)).toEqual(already);
    expect([reached, lines]).toEqual([STAGES, []]);
    expect(await s.create({ id, kind: 'shared' }, deps)).toEqual(already);
    expect(lines).toEqual([`database ${id} is active with another kind, region or host`]);
    expect(await state()).toEqual(before);
  });

  it.each(STAGES)('stopped after "%s" and started again', async (stage) => {
    const id = s.id();
    await expect(s.create({ id }, stopAfter(stage))).rejects.toBeInstanceOf(Stop);
    const at = STAGES.indexOf(stage);
    expect(await s.row(id)).toMatchObject({
      state: stage === 'active' ? 'active' : 'preparing',
      accepts_new: false,
      provider_ref: at >= 1 ? { database: localName(id) } : {},
    });
    const stored = await s.urls(id);
    expect(Object.keys(stored)).toHaveLength(at >= 3 ? 5 : 0);

    const again = await s.create({ id });
    expect(again.already).toBe(stage === 'active');
    await expectActive(id, localName(id));
    if (at >= 3) expect(await s.urls(id)).toEqual(stored);
    expect(databasesLike(new RegExp(id))).toEqual([localName(id)]);
  });

  it('two runs at once with one id: the second waits and finds it active', async () => {
    const id = s.id();
    const lines: string[] = [];
    const deps = { log: (line: string) => void lines.push(line) };
    const results = await Promise.all([s.create({ id }, deps), s.create({ id }, deps)]);
    expect(results.map((r) => r.already).sort()).toEqual([false, true]);
    expect(lines).toEqual([`another run for database ${id} is under way; waiting for it`]);
    await expectActive(id, localName(id));
  });

  it("leaves another owner's database of that name alone", async () => {
    const id = s.id();
    superuserSql(`create database "${localName(id)}" owner local_superuser`);
    const error = await refusal(s.create({ id }));
    expect(error).toMatchObject({ code: 'mismatch' });
    expect(await s.row(id)).toMatchObject({ state: 'preparing', provider_ref: {} });
    expect(
      superuserSql(
        `select pg_get_userbyid(datdba) from pg_database where datname = '${localName(id)}'`,
      ),
    ).toBe('local_superuser');
  });

  it('a migration that fails ends the run with the row still preparing', async () => {
    const id = s.id();
    await expect(s.create({ id }, stopAfter('credentials'))).rejects.toBeInstanceOf(Stop);
    const inside = (text: string) => on(superuserUrl(localName(id)), (sql) => sql.unsafe(text));
    await inside('create schema tenant');
    const reached: CreateStage[] = [];
    const run = s.create({ id }, { onStage: (stage) => void reached.push(stage) });
    expect(await sentence(run)).toMatch(
      new RegExp(
        `^database ${id} could not be migrated: migration tenant/0001_[a-z_]+\\.sql failed \\(42P06\\)$`,
      ),
    );
    expect(reached.at(-1)).toBe('credentials');
    expect(await s.row(id)).toMatchObject({ state: 'preparing' });
    await inside('drop schema tenant');
    await s.create({ id });
    await expectActive(id, localName(id));
  });

  it('says to run pnpm db:setup when a required role is missing', async () => {
    const id = s.id();
    const name = `${ROLES}_none`;
    const roles = [{ ...(DATABASE_ROLES[1] as DatabaseRole), name }];
    expect(await sentence(s.create({ id }, { roles }))).toBe(
      `the login role ${name} is missing on the local server; run pnpm db:setup`,
    );
    expect(superuserSql(`select count(*) from pg_roles where rolname = '${name}'`)).toBe('0');
  });

  it('without the ring of the queue becomes active all the same, and its dispatch credential is stored later', async () => {
    const id = s.id();
    const env: Env = { ...s.env, DATABASE_DISPATCH_SECRET_KEYS: undefined };
    const lines: string[] = [];
    const log = (line: string) => void lines.push(line);
    expect(await s.create({ id, env }, { log })).toMatchObject({ already: false });
    expect(lines).toEqual([expect.stringMatching(/^no dispatch credential is stored/)]);
    // The passwords of this machine are those of `pnpm db:setup`: none is to be changed.
    expect(lines[0]).not.toContain('alter role');
    expect(Object.keys(await s.urls(id))).toEqual(['admin', 'client', 'migrator', 'ops']);
    // What the line says: the credential, then the gate. A second creation stores nothing.
    expect(await s.create({ id })).toMatchObject({ already: true });
    const url = new URL(String(s.env.DISPATCH_TENANT_DATABASE_URL));
    url.pathname = `/${localName(id)}`;
    const rings = loadKeyRings(s.env);
    await setCredential(s.sql, { id, role: 'dispatch' }, url.href, rings);
    const gate = { vars: s.env, ...rings, secrets: [] };
    await setDatabase(s.sql, { id, state: 'active' }, gate);
    await expectActive(id, localName(id));
  });

  it('refuses a malformed ring of the queue, and a key that stands in both, without a trace', async () => {
    const id = s.id();
    for (const [ring, message] of [
      ['k1:hidden', /^DATABASE_DISPATCH_SECRET_KEYS entry 1 /],
      [String(s.env.DATABASE_SECRET_KEYS), /^a key stands in both /],
    ] as const) {
      const env = { ...s.env, DATABASE_DISPATCH_SECRET_KEYS: ring };
      expect(await sentence(s.create({ id, env }))).toMatch(message);
      expect(await s.row(id)).toBeUndefined();
    }
  });

  it('takes the keys from the environment of the caller with a target', async () => {
    const multi = await holdMulti();
    try {
      extraDatabases.push(localName(multi.id));
      const env = registryEnv('multi', s.env);
      const options = { id: multi.id, env };
      expect(await s.create(options)).toMatchObject({ already: false });
      expect(await s.row(multi.id)).toBeUndefined();
      const url = await openCredential(multi.sql, { id: multi.id, role: 'client' }, s.keys);
      expect(await login(url ?? '')).toBe(`erp_client@${localName(multi.id)}`);
      expect(await sentence(s.create({ id: s.id(), env: registryEnv('multi', {}) }))).toBe(
        'DATABASE_SECRET_KEYS is not set',
      );
    } finally {
      await multi.release();
    }
  });
});

describe('the host neon, against the stand-in', { timeout: CASE_MS }, () => {
  it.each([
    ['shared', -1],
    ['dedicated', 300],
  ] as const)('takes a %s database from nothing to active', async (kind, suspend) => {
    const id = s.id();
    expect(await s.create({ id, kind, host: 'neon' })).toMatchObject({ already: false });
    const [project, second] = s.neon.projects();
    expect(second).toBeUndefined();
    expect(project).toMatchObject({
      name: `erp-${id}`,
      default_endpoint_settings: { suspend_timeout_seconds: suspend },
    });
    expect(await s.row(id)).toMatchObject({ kind, provider_ref: { projectId: project?.id } });
    await expectActive(id, project?.database ?? '', 'neon');
  });

  it('stopped after "registered" and after "host": one project', async () => {
    const id = s.id();
    const options = { id, host: 'neon' } as const;
    await expect(s.create(options, stopAfter('registered'))).rejects.toBeInstanceOf(Stop);
    expect(s.neon.projects()).toEqual([]);
    await expect(s.create(options, stopAfter('host'))).rejects.toBeInstanceOf(Stop);
    const [project] = s.neon.projects();
    expect(await s.row(id)).toMatchObject({ provider_ref: { projectId: project?.id } });
    await s.create(options);
    expect([posts().length, s.neon.projects().map((p) => p.id)]).toEqual([1, [project?.id]]);
    await expectActive(id, project?.database ?? '', 'neon');
  });

  it('adopts the project whose reference was lost before it was stored', async () => {
    const id = s.id();
    const lost = hostWith((input, real) =>
      real.create({ ...input, saveRef: () => Promise.reject(new Error('lost')) }),
    );
    expect(await sentence(s.create({ id, host: 'neon' }, { hostFor: lost }))).toBe(
      'the registry of the platform database could not be read or written',
    );
    expect(await s.row(id)).toMatchObject({ state: 'preparing', provider_ref: {} });
    expect(s.neon.projects()).toHaveLength(1);
    await expect(s.create({ id, host: 'neon' }, stopAfter('host'))).rejects.toBeInstanceOf(Stop);
    const [project, second] = s.neon.projects();
    expect([second, posts().length]).toEqual([undefined, 1]);
    expect(await s.row(id)).toMatchObject({ provider_ref: { projectId: project?.id } });
  });

  it('goes on with the same project after a 5xx while it waited for it', async () => {
    const id = s.id();
    const failing: typeof hostFor = (host, given) =>
      hostFor(host, {
        ...given,
        readyTimeoutMs: 0,
        fetch: async (input, init) => {
          const response = await fetch(input, init);
          if (init?.method === 'POST') s.neon.fail(503, 1);
          return response;
        },
      });
    const error = await refusal(s.create({ id, host: 'neon' }, { hostFor: failing }));
    expect(error).toMatchObject({ code: 'failed', status: 503 });
    const [project] = s.neon.projects();
    expect(await s.row(id)).toMatchObject({
      state: 'preparing',
      provider_ref: { projectId: project?.id },
    });
    await s.create({ id, host: 'neon' });
    expect([posts().length, s.neon.projects().length]).toEqual([1, 1]);
    await expectActive(id, project?.database ?? '', 'neon');
  });

  it('asks for no project once the connection that holds the lock is gone', async () => {
    const id = s.id();
    const cut: typeof hostFor = (host, given) =>
      hostFor(host, {
        ...given,
        fetch: async (input, init) => {
          const response = await fetch(input, init);
          if (`${input}`.includes('search=')) {
            // After the list that names no project. The only sessions there beside this file's own connection.
            const [own] = await s.sql`select pg_backend_pid()::int as pid`;
            superuserSql(
              `select pg_terminate_backend(pid, 5000) from pg_stat_activity
                where datname = '${s.platform}' and usename = 'erp_migrator' and pid <> ${own?.pid}`,
            );
          }
          return response;
        },
      });
    expect(await sentence(s.create({ id, host: 'neon' }, { hostFor: cut }))).toBe(
      `the run for database ${id} lost its lock and stopped; run it again`,
    );
    expect([posts(), s.neon.projects()]).toEqual([[], []]);
  });
});

describe('the host postgres', { timeout: CASE_MS }, () => {
  it('takes the owner URL of an empty database, and needs none once the credentials are stored', async () => {
    const id = s.id();
    const database = s.empty();
    const options = { id, host: 'postgres', region: 'ca' } as const;
    const withUrl = { ...options, ownerUrl: superuserUrl(database) };
    await expect(s.create(withUrl, stopAfter('roles'))).rejects.toBeInstanceOf(Stop);
    expect(await sentence(s.create(options))).toBe('the owner URL is missing');
    await expect(s.create(withUrl, stopAfter('credentials'))).rejects.toBeInstanceOf(Stop);
    expect(await s.create(options)).toMatchObject({ already: false });
    await expectActive(id, database, 'postgres');
    expect(await s.row(id)).toMatchObject({ region: 'ca', provider_ref: { database } });
  });
});

describe('credentials', { timeout: CASE_MS }, () => {
  it('names the pooler for client, admin and ops only, with the TLS parameters of the owner', async () => {
    const id = s.id();
    const pooler = 'ep-cool-salad-a1b2c3d4-pooler.eu-central-1.aws.neon.tech';
    const owner = new URL(superuserUrl(s.empty()));
    owner.searchParams.set('sslmode', 'prefer');
    const deps = { hostFor: hostAnswering(owner.href, pooler), ...stopAfter('credentials') };
    await expect(s.create({ id, host: 'neon' }, deps)).rejects.toBeInstanceOf(Stop);
    const urls = await s.urls(id);
    const parts = Object.entries(urls).map(([role, text]) => {
      const url = new URL(text);
      return [role, url.hostname, url.username, url.pathname, url.search];
    });
    const rest = [owner.pathname, '?sslmode=prefer'];
    expect(parts).toEqual([
      ['admin', pooler, 'erp_admin', ...rest],
      ['client', pooler, 'erp_client', ...rest],
      ['dispatch', owner.hostname, 'erp_dispatch', ...rest],
      ['migrator', owner.hostname, 'erp_migrator', ...rest],
      ['ops', pooler, 'erp_ops', ...rest],
    ]);
  });
});

describe('a server that is not this machine', { timeout: CASE_MS }, () => {
  // This server by another name than the environment's, with scratch roles: `isLoopback` is false.
  const ELSEWHERE = '127.0.0.1';
  let made = 0;
  const scratchRoles = (): DatabaseRole[] => {
    const tag = `${ROLES}_${++made}`;
    return DATABASE_ROLES.filter((r) =>
      ['migrator', 'client', 'backup'].includes(r.credential),
    ).map((r) => ({ ...r, name: `${tag}_${r.credential}` }));
  };
  const away = (roles: DatabaseRole[], ownerUrl: string) => ({
    roles,
    isLoopback: () => false,
    hostFor: hostAnswering(ownerUrl),
  });
  const passwordsOf = (roles: DatabaseRole[]) =>
    superuserSql(
      `select rolname, rolpassword from pg_authid
        where rolname in (${roles.map((r) => `'${r.name}'`).join(', ')}) order by 1`,
    );

  /** Deletes the credentials of `id`, which would name this server to the next case. */
  const forget = (id: string) =>
    s.sql`delete from platform.database_credentials where database_id = ${id}`;

  it('sets new passwords until they are stored, and keeps the stored ones after', async () => {
    const id = s.id();
    const roles = scratchRoles();
    const database = s.empty();
    const deps = away(roles, superuserUrl(database, ELSEWHERE));
    const until = (stage: CreateStage) =>
      expect(s.create({ id }, { ...deps, ...stopAfter(stage) })).rejects.toBeInstanceOf(Stop);
    const reach = async () => {
      const urls = await s.urls(id);
      const names = [];
      for (const role of roles) names.push(await login(urls[role.credential] ?? ''));
      expect(names).toEqual(roles.map((r) => `${r.name}@${database}`));
      return urls;
    };
    await until('roles');
    const first = passwordsOf(roles);
    expect(await s.urls(id)).toEqual({});
    await until('credentials');
    expect(passwordsOf(roles)).not.toBe(first);
    const stored = await reach();
    const secrets = Object.values(stored).map((url) => new URL(url).password);
    expect(new Set(secrets).size).toBe(3);
    for (const secret of secrets) expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // One credential is lost: its role gets a new password, the others keep theirs.
    const [, client] = roles;
    await s.sql`delete from platform.database_credentials
                 where database_id = ${id} and role = 'client'`;
    await until('credentials');
    const after = await reach();
    expect({ ...after, client: '' }).toEqual({ ...stored, client: '' });
    expect(after.client).not.toBe(stored.client);

    // A role is lost: it comes back with the password that is stored.
    superuserSql(`drop role "${client?.name}"`);
    await until('credentials');
    expect(await reach()).toEqual(after);

    // A run with scratch names does not end active.
    expect(await sentence(s.create({ id }, deps))).toMatch(/ could not be migrated: .* \(42501\)$/);
    expect(await s.row(id)).toMatchObject({ state: 'preparing' });
    await forget(id);
  });

  it('refuses a server the environment or another credential names, before a password changed', async () => {
    const roles = scratchRoles();
    const database = s.empty();
    const [migrator] = roles;
    superuserSql(`create role "${migrator?.name}" login password '${newRolePassword()}'`);
    const before = passwordsOf(roles);
    const refused = (id: string) =>
      `the server of database ${id} already serves another database, whose logins new passwords ` +
      'would lock out; each database needs a server of its own';

    const first = s.id();
    const environments = new URL(loadDbEnv('migrator', s.env).platformUrl).hostname;
    const named = away(roles, superuserUrl(database, environments));
    expect(await sentence(s.create({ id: first }, named))).toBe(refused(first));
    expect(await s.row(first)).toMatchObject({ state: 'preparing', provider_ref: { database } });

    const other = s.id();
    await addDatabase(s.sql, { id: other, kind: 'dedicated', region: 'eu', host: 'postgres' });
    const otherUrl = superuserUrl('postgres', ELSEWHERE);
    await setCredential(s.sql, { id: other, role: 'migrator' }, otherUrl, s.keys);
    const second = s.id();
    const deps = away(roles, superuserUrl(database, ELSEWHERE));
    expect(await sentence(s.create({ id: second }, deps))).toBe(refused(second));
    // The owner URL of the host `postgres` is known from the start: no row is made.
    const third = s.id();
    const ownerUrl = superuserUrl(database, ELSEWHERE);
    expect(await sentence(s.create({ id: third, host: 'postgres', ownerUrl }, deps))).toBe(
      refused(third),
    );
    expect(await s.row(third)).toBeUndefined();

    for (const id of [first, second]) expect(await s.urls(id)).toEqual({});
    expect(passwordsOf(roles)).toBe(before);
    await forget(other);
  });

  it('refuses a server whose roles own another database, and changes nothing there', async () => {
    const id = s.id();
    const roles = scratchRoles();
    const [migrator] = roles;
    superuserSql(`create role "${migrator?.name}" login password '${newRolePassword()}'`);
    superuserSql(`alter database "${s.empty()}" owner to "${migrator?.name}"`);
    const before = passwordsOf(roles);
    // A credential of another row that does not open does not stop the run by itself.
    const other = s.id();
    await addDatabase(s.sql, { id: other, kind: 'dedicated', region: 'eu', host: 'postgres' });
    await s.sql`insert into platform.database_credentials (database_id, role, sealed, key_id)
                values (${other}, 'migrator', 'v1.k9.a.b.c', 'k9')`;
    const database = s.empty();
    const deps = away(roles, superuserUrl(database, ELSEWHERE));
    const error = await refusal(s.create({ id }, deps));
    expect(error).toMatchObject({ code: 'server_in_use', role: migrator?.name });
    expect(await s.row(id)).toMatchObject({ state: 'preparing', provider_ref: { database } });
    expect(await s.urls(id)).toEqual({});
    expect(passwordsOf(roles)).toBe(before);
  });

  it('refuses a served server under another name, whoever owns the database it serves', async () => {
    const roles = scratchRoles();
    const served = s.empty();
    // Owned by the host's owner role, not by the migrator the new roles would name.
    await on(superuserUrl(served), (sql) => sql.unsafe('create schema hosting'));
    for (const role of roles) {
      const options = role.bypassRls ? 'bypassrls' : 'nobypassrls';
      superuserSql(`create role "${role.name}" login ${options} password '${newRolePassword()}'`);
    }
    const before = passwordsOf(roles);
    // Every URL the platform knows says localhost; the owner URL says 127.0.0.1.
    const database = s.empty();
    const deps = {
      ...away(roles, superuserUrl(database, ELSEWHERE)),
      inProject: (name: string) => [served, database].includes(name),
      ...stopAfter('roles'),
    };
    const id = s.id();
    expect(await sentence(s.create({ id }, deps))).toBe(
      `the server of database ${id} already holds another database in use, whose logins new ` +
        'passwords would lock out; each database needs a server of its own',
    );
    expect(passwordsOf(roles)).toBe(before);
    expect(await s.urls(id)).toEqual({});

    // One that the owner may connect to and that cannot be opened is no answer either.
    superuserSql(`create role "${ROLES}_owner" login createrole password 'owner-of-the-host'`);
    superuserSql(`alter database "${database}" owner to "${ROLES}_owner"`);
    superuserSql(`alter database "${served}" connection limit 0`);
    const limited = new URL(superuserUrl(database, ELSEWHERE));
    limited.username = `${ROLES}_owner`;
    limited.password = 'owner-of-the-host';
    expect(
      await sentence(s.create({ id }, { ...deps, hostFor: hostAnswering(limited.href) })),
    ).toBe(`the server of database ${id} could not be prepared (53300)`);
    expect(passwordsOf(roles)).toBe(before);

    // Without it the server is empty, and a run sets the passwords of the roles it finds.
    await on(superuserUrl(served), (sql) => sql.unsafe('drop schema hosting'));
    await expect(s.create({ id }, deps)).rejects.toBeInstanceOf(Stop);
    expect(passwordsOf(roles)).not.toBe(before);
    superuserSql(`alter database "${database}" owner to erp_migrator`);
  });

  it('refuses a second creation on the server while the first has not stored its credentials', async () => {
    const roles = scratchRoles();
    const ownerUrl = superuserUrl(s.empty(), ELSEWHERE);
    const [first, second] = [s.id(), s.id()];
    const deps = away(roles, ownerUrl);
    const create = (id: string, more: object) =>
      s.create({ id, host: 'postgres', ownerUrl }, { ...deps, ...more });
    const told: string[] = [];
    const run = create(first, {
      onStage: async (stage: CreateStage) => {
        if (stage === 'credentials') throw new Stop(stage);
        if (stage !== 'roles') return;
        const before = passwordsOf(roles);
        told.push(
          await sentence(create(second, stopAfter('credentials'))),
          passwordsOf(roles) === before ? 'unchanged' : 'changed',
        );
      },
    });
    await expect(run).rejects.toBeInstanceOf(Stop);
    expect(told).toEqual([
      `another creation is under way on the server of database ${second}; each database needs a ` +
        'server of its own, and no password was changed',
      'unchanged',
    ]);
    expect(await s.row(second)).toBeUndefined();
    // Every stored password of the first one opens.
    for (const url of Object.values(await s.urls(first))) await login(url);
    // Later the stored credential says that the server is taken.
    expect(await sentence(create(second, {}))).toMatch(/ already serves another database, /);
    await forget(first);
  });

  const withDispatch = (): DatabaseRole[] => {
    const roles = scratchRoles();
    const tag = roles[0]?.name.replace(/_migrator$/, '');
    return [
      ...roles,
      ...DATABASE_ROLES.filter((r) => r.credential === 'dispatch').map((r) => ({
        ...r,
        name: `${tag}_dispatch`,
      })),
    ];
  };

  const QUEUE = 'DATABASE_DISPATCH_SECRET_KEYS';
  /** The environment of an operator who has no ring for the credential of the queue yet. */
  const withoutRing = () => ({ ...s.env, [QUEUE]: undefined });

  it('stores the dispatch credential there like any other, under the ring of the queue', async () => {
    const id = s.id();
    const lines: string[] = [];
    const deps = {
      ...away(withDispatch(), superuserUrl(s.empty(), ELSEWHERE)),
      ...stopAfter('credentials'),
      log: (line: string) => void lines.push(line),
    };
    await expect(s.create({ id }, deps)).rejects.toBeInstanceOf(Stop);
    // `urls` opens each with the ring of its role.
    expect(Object.keys(await s.urls(id))).toEqual(['backup', 'client', 'dispatch', 'migrator']);
    expect(lines).toEqual([]);
    await forget(id);
  });

  it('without the ring of the queue: stores no dispatch credential, and says how background work reaches the database', async () => {
    const id = s.id();
    const roles = withDispatch();
    const lines: string[] = [];
    const deps = {
      ...away(roles, superuserUrl(s.empty(), ELSEWHERE)),
      ...stopAfter('credentials'),
      log: (line: string) => void lines.push(line),
    };
    const env = withoutRing();
    await expect(s.create({ id, env }, deps)).rejects.toBeInstanceOf(Stop);
    expect(Object.keys(await s.urls(id))).toEqual(['backup', 'client', 'migrator']);
    const role = roles.at(-1)?.name;
    expect(superuserSql(`select 1 from pg_roles where rolname = '${role}' and rolcanlogin`)).toBe(
      '1',
    );
    expect(lines).toHaveLength(1);
    const [line = ''] = lines;
    expect(line).toMatch(/no dispatch credential is stored.*no background work.*worker_down/);
    expect(line).toMatch(/before the database is opened to tenants/);
    // The order that works: the ring, the password, the credential, the gate.
    expect(line).toContain(`alter role ${role} password`);
    expect(line).toMatch(
      new RegExp(
        `${QUEUE} at both job workers.*set-credential --id ${id} --role dispatch.*set --id ${id} --state active;`,
      ),
    );
    expect(line).toContain(`DISPATCH_TENANT_DATABASE_URL_${id.toUpperCase()}`);
    expect(line).toMatch(/staff project.*workers.*client project/);
    expect(line).not.toContain('\n');

    // The owner gave the role a password since: a run that repeats the stage leaves it.
    superuserSql(`alter role "${role}" password 'given-by-the-owner'`);
    const given = passwordsOf(roles.slice(-1));
    await expect(s.create({ id, env }, deps)).rejects.toBeInstanceOf(Stop);
    expect(passwordsOf(roles.slice(-1))).toBe(given);

    // With the ring the next run stores one; without it again, the run is refused at its start.
    await expect(s.create({ id }, deps)).rejects.toBeInstanceOf(Stop);
    expect(Object.keys(await s.urls(id))).toContain('dispatch');
    const stored = passwordsOf(roles.slice(-1));
    expect(await sentence(s.create({ id, env }, deps))).toBe(
      `the dispatch credential of ${id} cannot be opened: ${QUEUE} is not set`,
    );
    expect(passwordsOf(roles.slice(-1))).toBe(stored);
    await forget(id);
  });

  it('goes on without the owner URL there, where the dispatch credential was left out', async () => {
    const id = s.id();
    const roles = withDispatch();
    const ownerUrl = superuserUrl(s.empty(), ELSEWHERE);
    const deps = away(roles, ownerUrl);
    const options = { id, host: 'postgres', region: 'ca' } as const;
    await expect(
      s.create(
        { ...options, ownerUrl, env: withoutRing() },
        { ...deps, ...stopAfter('credentials') },
      ),
    ).rejects.toBeInstanceOf(Stop);
    const reached: string[] = [];
    const onStage = (stage: CreateStage) => void reached.push(stage);
    // A run with scratch names ends at its migration. The ring may have come since.
    const lines: string[] = [];
    const log = (line: string) => void lines.push(line);
    for (const env of [withoutRing(), s.env]) {
      reached.length = 0;
      expect(await sentence(s.create({ ...options, env }, { ...deps, onStage, log }))).toMatch(
        / could not be migrated: .* \(42501\)$/,
      );
      expect(reached).toEqual(['registered', 'host', 'roles', 'credentials']);
    }
    expect(lines).toEqual([expect.stringMatching(/set-credential/), lines[0]]);
    // Any other credential that is missing still asks for the owner.
    await s.sql`delete from platform.database_credentials
                 where database_id = ${id} and role = 'client'`;
    expect(await sentence(s.create(options, deps))).toBe('the owner URL is missing');
    await forget(id);
  });

  it('sets no password on a database that is in use under this id elsewhere', async () => {
    // A Neon project is found by its name: it can be that of another platform with the same id.
    const id = s.id();
    const roles = scratchRoles();
    const [migrator] = roles;
    const database = s.empty();
    superuserSql(`create role "${migrator?.name}" login password '${newRolePassword()}'`);
    superuserSql(`alter database "${database}" owner to "${migrator?.name}"`);
    const inside = (text: string) => on(superuserUrl(database), (sql) => sql.unsafe(text));
    const before = passwordsOf(roles);
    const deps = away(roles, superuserUrl(database, ELSEWHERE));
    for (const schema of ['tenant', 'hosting']) {
      await inside(`create schema ${schema}`);
      // The second run finds the reference stored by the first.
      for (let run = 0; run < 2; run++) {
        expect(await sentence(s.create({ id, host: 'neon' }, deps))).toBe(
          `the database found for ${id} is in use already, and no credential of it is stored ` +
            'here: it can belong to another platform; no password was changed',
        );
      }
      await inside(`drop schema ${schema}`);
    }
    expect(passwordsOf(roles)).toBe(before);
    expect(await s.urls(id)).toEqual({});
    expect(await s.row(id)).toMatchObject({ state: 'preparing' });

    // Without them it is this run's own, stopped before its credentials were stored.
    await expect(
      s.create({ id, host: 'neon' }, { ...deps, ...stopAfter('credentials') }),
    ).rejects.toBeInstanceOf(Stop);
    await inside('create schema tenant');
    await expect(
      s.create({ id, host: 'neon' }, { ...deps, ...stopAfter('credentials') }),
    ).rejects.toBeInstanceOf(Stop);
    await forget(id);
  });
});

// Finding F4 of the security review: in one Neon organization a project is found by its name, so it
// can be that of another platform with the same id. Here one database plays the project.
describe('two platforms with one id in one Neon organization', { timeout: CASE_MS }, () => {
  let other: Scene;
  beforeAll(async () => {
    other = await openScene('erp_ts6a_creatb_');
  }, CASE_MS);
  afterAll(() => other?.close(), CASE_MS);

  let made = 0;
  function project() {
    const id = s.id();
    const database = s.empty();
    const tag = `${ROLES}_two${++made}`;
    const roles = DATABASE_ROLES.filter((r) => ['migrator', 'client'].includes(r.credential)).map(
      (r) => ({ ...r, name: `${tag}_${r.credential}` }),
    );
    const names = roles.map((r) => `'${r.name}'`).join(', ');
    const deps = {
      roles,
      isLoopback: () => false,
      hostFor: hostAnswering(superuserUrl(database, '127.0.0.1')),
      inProject: (name: string) => name === database,
    };
    return {
      id,
      database,
      deps,
      passwords: () =>
        superuserSql(`select rolpassword from pg_authid where rolname in (${names}) order by 1`),
      /** `more` last: a case may bring its own host. */
      create: (scene: Scene, stage: CreateStage, more: object = {}) =>
        scene.create({ id, host: 'neon' }, { ...deps, ...stopAfter(stage), ...more }),
      forget: (scene: Scene) =>
        scene.sql`delete from platform.database_credentials where database_id = ${id}`,
    };
  }
  const refused = (role: string) =>
    'the login roles were made for another platform, or for another row of a registry; no password ' +
    'was changed. Only when they are certainly yours: as the owner, comment on role erp_migrator is ' +
    `null, and run this again (role ${role})`;

  it.each(['roles', 'credentials'] as const)(
    'the second changes no password of a creation that stopped after "%s"',
    async (stage) => {
      const { id, deps, passwords, create, forget } = project();
      await expect(create(other, stage)).rejects.toBeInstanceOf(Stop);
      const before = passwords();
      // Also when it runs again, with the reference its first run stored.
      for (let run = 0; run < 2; run++) {
        expect(await sentence(create(s, 'credentials'))).toBe(refused(deps.roles[0]?.name ?? ''));
      }
      expect(passwords()).toBe(before);
      expect(await s.urls(id)).toEqual({});
      // The first one goes on as if nothing had been.
      await expect(create(other, 'credentials')).rejects.toBeInstanceOf(Stop);
      for (const url of Object.values(await other.urls(id))) await login(url);
      await forget(other);
    },
  );

  it('a creation that was given up leaves its mark: another id gets no password until the owner takes it away', async () => {
    const { id, deps, passwords, create } = project();
    await expect(create(s, 'roles')).rejects.toBeInstanceOf(Stop);
    await s.retire(id);
    const before = passwords();
    const next = s.id();
    const again = () =>
      s.create({ id: next, host: 'neon' }, { ...deps, ...stopAfter('credentials') });
    const owning = deps.roles[0]?.name ?? '';
    expect(await sentence(again())).toBe(refused(owning));
    expect(passwords()).toBe(before);
    superuserSql(`comment on role "${owning}" is null`);
    await expect(again()).rejects.toBeInstanceOf(Stop);
    for (const url of Object.values(await s.urls(next))) await login(url);
    await s.sql`delete from platform.database_credentials where database_id = ${next}`;
  });

  it('the second removes nothing of it either', async () => {
    const { id, database, deps, create, forget } = project();
    await expect(create(other, 'credentials')).rejects.toBeInstanceOf(Stop);
    await sentence(create(s, 'credentials'));
    await s.retire(id);
    const dropped: string[] = [];
    const host: typeof hostFor = (kind, given) => ({
      ...hostFor(kind, given),
      find: async () => ({
        ownerUrl: superuserUrl(database, '127.0.0.1'),
        providerRef: { database },
      }),
      remove: async () => void dropped.push(id),
    });
    const remove = (scene: Scene) =>
      scene.remove({ id }, { hostFor: host, inProject: deps.inProject, roles: deps.roles });
    expect(await sentence(remove(s))).toBe(
      `what the host neon holds for database ${id} carries the mark of another row: this may be another ` +
        "platform's database; nothing was dropped, remove it at the host neon by hand if it is not",
    );
    expect(dropped).toEqual([]);
    await forget(other);
    await other.retire(id);
    expect(await remove(other)).toEqual({ id, hostRemoved: true });
    expect(dropped).toEqual([id]);
  });

  it('looks again when it makes the roles: a database that came into use meanwhile is left alone', async () => {
    const { id, database, deps, passwords, create } = project();
    for (const { name } of deps.roles) {
      superuserSql(`create role "${name}" login password '${newRolePassword()}'`);
    }
    const before = passwords();
    // Asked between the first look and the passwords: there the other platform migrates it.
    let migrated = 0;
    const inProject = (name: string) => {
      if (name === database && migrated++ === 0) psql('create schema tenant', database);
      return name === database;
    };
    expect(await sentence(create(s, 'credentials', { inProject }))).toBe(
      `the database found for ${id} is in use already, and no credential of it is stored here: ` +
        'it can belong to another platform; no password was changed',
    );
    expect(migrated).toBeGreaterThan(0);
    expect(passwords()).toBe(before);
    expect(await s.urls(id)).toEqual({});
  });
});

describe('refused before the run leaves a trace', { timeout: CASE_MS }, () => {
  const NEW = 'ts6b_refused';
  const without = (name: string) => () => ({ env: { ...s.env, [name]: undefined } });
  const standby = () => ({ env: { ...s.env, STANDBY_URLS: 'postgres://u:hidden@h/d' } });
  it.each<[string, () => Partial<Parameters<Scene['create']>[0]>, string | RegExp]>([
    ['an id that is none', () => ({ id: 'Acme-1' }), /^a database id is 1 to 31 lower case/],
    ['platform', () => ({ id: 'platform' }), 'a tenant database cannot be named platform'],
    ['main', () => ({ id: 'main' }), /^database main is named by a URL of the environment/],
    [
      'an id of the environment',
      () => ({ env: { ...s.env, CLIENT_TENANT_DATABASE_URL_TS6B_REFUSED: 'x' } }),
      /^database ts6b_refused is named by a URL of the environment/,
    ],
    ['no key ring', without('DATABASE_SECRET_KEYS'), 'DATABASE_SECRET_KEYS is not set'],
    [
      'a malformed key ring',
      () => ({ env: { ...s.env, DATABASE_SECRET_KEYS: 'k1:hidden' } }),
      'DATABASE_SECRET_KEYS entry 1 is not the base64 of exactly 32 bytes',
    ],
    ['Neon in ca', () => ({ host: 'neon', region: 'ca' }), /^Neon has no region for ca/],
    [
      'Neon without a key',
      () => ({ host: 'neon', ...without('NEON_API_KEY')() }),
      'NEON_API_KEY is not set',
    ],
    ['postgres without a URL', () => ({ host: 'postgres' }), 'the owner URL is missing'],
    [
      'postgres with a pooler',
      () => ({ host: 'postgres', ownerUrl: 'postgres://u:hidden@a-pooler.example/d' }),
      /^the owner URL names a pooler/,
    ],
    ['a configured standby', standby, STANDBY_REFUSAL],
  ])('%s', async (_, options, expected) => {
    const opts = { id: NEW, ...options() };
    const error = await refusal(s.create(opts));
    if (typeof expected === 'string') expect(error.message).toBe(expected);
    else expect(error.message).toMatch(expected);
    expect(`${error.stack}`).not.toContain('hidden');
    if (opts.id !== 'main') expect(await s.row(opts.id)).toBeUndefined();
    expect(s.neon.requests).toEqual([]);
  });

  it('a platform database without migration 3010', async () => {
    await s.sql.unsafe('alter table platform.database_versions rename to versions_away');
    try {
      expect(await sentence(s.create({ id: NEW }))).toBe(
        'the platform database lacks migration 3010; run pnpm db:migrate first',
      );
      expect(await s.row(NEW)).toBeUndefined();
    } finally {
      await s.sql.unsafe('alter table platform.versions_away rename to database_versions');
    }
  });

  it('a platform database without migration 3016', async () => {
    await s.sql.unsafe('alter table platform.databases rename removed_ref to ref_away');
    try {
      for (const run of [() => s.create({ id: NEW }), () => s.remove({ id: NEW })]) {
        expect(await sentence(run())).toBe(
          'the platform database lacks migration 3016; run pnpm db:migrate first',
        );
      }
    } finally {
      await s.sql.unsafe('alter table platform.databases rename ref_away to removed_ref');
    }
  });

  it('another isLoopback without roles of other names', async () => {
    const isLoopback = () => false;
    for (const deps of [{ isLoopback }, { isLoopback, roles: DATABASE_ROLES }]) {
      expect(await sentence(s.create({ id: NEW }, deps))).toMatch(/^isLoopback is replaced only/);
    }
    expect(await s.row(NEW)).toBeUndefined();
  });

  it('a run that would go on: with a standby, with other values, or in a later state', async () => {
    const id = s.id();
    await expect(s.create({ id }, stopAfter('roles'))).rejects.toBeInstanceOf(Stop);
    const before = await s.row(id);
    expect(await sentence(s.create({ id, ...standby() }))).toBe(STANDBY_REFUSAL);
    for (const other of [
      { kind: 'shared' },
      { region: 'ca' },
      { host: 'postgres', ownerUrl: superuserUrl('postgres') },
    ] as const) {
      expect(await sentence(s.create({ id, ...other }))).toBe(
        `database ${id} was begun with another kind, region or host; go on with those`,
      );
    }
    expect(await s.row(id)).toEqual(before);
    for (const state of ['draining', 'disabled', 'retired'] as const) {
      // By SQL: the command takes a database that was never looked at to no state of use.
      await s.sql`update platform.databases set state = ${state} where id = ${id}`;
      expect(await sentence(s.create({ id }))).toBe(
        `database ${id} is ${state}; an id is never used for a second database`,
      );
      expect(await s.row(id)).toMatchObject({ state });
    }
    expect(await s.urls(id)).toEqual({});
  });
});

it(
  'warns first when the platform database is the primary of a standby, and goes on',
  async () => {
    const id = s.id();
    const told: string[] = [];
    await s.sql`update standby.state set role = 'primary' where id = 1`;
    try {
      const { already } = await s.create(
        { id },
        { log: (line) => void told.push(line), onStage: (stage) => void told.push(stage) },
      );
      expect(already).toBe(false);
    } finally {
      await s.sql`update standby.state set role = 'none' where id = 1`;
    }
    expect(told).toEqual([STANDBY_WARNING, ...STAGES]);
    await expectActive(id, localName(id));
  },
  CASE_MS,
);

it(
  'ends without opening a database whose state another session changes during its last look',
  async () => {
    const id = s.id();
    let held: Promise<unknown> = Promise.resolve();
    let commit = () => {};
    const committed = new Promise<void>((done) => {
      commit = done;
    });
    const run = refusal(
      s.create(
        { id },
        {
          onStage: async (stage) => {
            if (stage !== 'safe') return;
            // Not committed yet: the run reads `preparing`, looks once more, and then waits here.
            await new Promise<void>((written, failed) => {
              held = on(superuserUrl(s.platform), (sql) =>
                sql.begin(async (tx) => {
                  await tx`update platform.databases set state = 'disabled' where id = ${id}`;
                  written();
                  await expect
                    .poll(
                      async () => {
                        const [row] = await tx`select count(*)::int as n from pg_stat_activity
                          where pg_backend_pid() = any(pg_blocking_pids(pid))`;
                        return row?.n;
                      },
                      { timeout: 20_000 },
                    )
                    .toBe(1);
                  commit();
                }),
              );
              held.catch(failed);
            });
          },
        },
      ),
    );
    await committed;
    await held;
    expect((await run).message).toBe(`the state of database ${id} was changed during the run`);
    expect(await s.row(id)).toMatchObject({ state: 'disabled', accepts_new: false });
  },
  CASE_MS,
);

it(
  'ends without opening a database that was given up just before it is opened',
  async () => {
    const id = s.id();
    const run = refusal(
      s.create(
        { id },
        {
          onStage: async (stage) => {
            if (stage !== 'safe') return;
            await s.sql`update platform.databases set state = 'disabled' where id = ${id}`;
          },
        },
      ),
    );
    expect((await run).message).toBe(`the state of database ${id} was changed during the run`);
    expect(await s.row(id)).toMatchObject({ state: 'disabled', accepts_new: false });
    expect(await s.sql`select 1 from platform.database_checks where database_id = ${id}`).toEqual(
      [],
    );
  },
  CASE_MS,
);

it(
  'ends before "safe" in a checkout older than the databases of the platform',
  async () => {
    const [peer, id] = [s.id(), s.id()];
    await addDatabase(s.sql, { id: peer, kind: 'shared', region: 'eu', host: 'local' });
    await s.sql`insert into platform.database_versions (database_id, applied, latest, files_sha256)
                values (${peer}, 1000000, '9999_newer.sql', 'other')`;
    try {
      expect(await sentence(s.create({ id }))).toBe(
        `database ${peer} has more or other tenant migrations than this checkout; use the checkout of the running release`,
      );
      expect(await s.row(id)).toMatchObject({ state: 'preparing' });
    } finally {
      await s.sql`delete from platform.database_versions where database_id = ${peer}`;
      await s.sql`delete from platform.databases where id = ${peer}`;
    }
    expect(await s.create({ id })).toMatchObject({ already: false });
  },
  CASE_MS,
);

it('leaves the passwords of the local server and no database at the stand-in', async () => {
  expect(localPasswordsStored()).toBe(passwordsBefore);
  for (const url of Object.values(localDbEnv('dev'))) {
    expect(await login(url ?? '')).toBe(`${new URL(url ?? '').username}@erp_dev`);
  }
  await fetch(`${s.neon.url}/_mock/reset`, { method: 'POST' });
  expect(s.neon.projects()).toEqual([]);
});
