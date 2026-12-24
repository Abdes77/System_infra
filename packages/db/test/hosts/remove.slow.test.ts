// `removeDatabase` on the three hosts (TS6BS10a, Q30.28): what it refuses, what it drops, and a run
// that stopped anywhere finished by the next. A slow test: collected only with ERP_SLOW_TESTS=1
// (vitest.config.ts). The platform database, the ids, the databases and the Neon stand-in are the
// file's own (support.ts); no role is made or changed.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../../../tools/db/databases.mjs';
import { CreateDatabaseError, type CreateStage } from '../../src/create.ts';
import { type HostAdapter, HostError, hostFor } from '../../src/hosts/index.ts';
import { DatabasesError, setCredential, setDatabase } from '../../src/registry-write.ts';
import { migratorUrlOf, wrongUrlOf } from '../migrate/databases.ts';
import { superuserSql } from '../registry/scratch.ts';
import { databasesLike, on, openScene, type Scene, superuserUrl } from './support.ts';

const CASE_MS = 120_000;
const localName = (id: string) => `erp_db_${id}`;
const anotherPlatforms = (host: string, id: string, why: string) =>
  `what the host ${host} holds for database ${id} ${why}: this may be another platform's ` +
  `database; nothing was dropped, remove it at the host ${host} by hand if it is not`;

let s: Scene;
/** A retired database of the host `local`; no case of the refusals drops it. */
let kept: string;

beforeAll(async () => {
  s = await openScene('erp_ts6a_remove_');
  kept = s.id();
  await s.create({ id: kept });
  await s.retire(kept);
}, CASE_MS);
beforeEach(() => fetch(`${s.neon.url}/_mock/reset`, { method: 'POST' }), CASE_MS);
afterAll(() => s?.close(), CASE_MS);

const exists = (name: string) => databasesLike(new RegExp(`^${name}$`)).length === 1;
const inside = (database: string, text: string) =>
  on(superuserUrl(database), (sql) => sql.unsafe(text));

/** The refusal of a run: an error with a fixed sentence, without a cause or a secret. */
async function refusal(run: Promise<unknown>): Promise<Error> {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  const kinds = [CreateDatabaseError, HostError, DatabasesError];
  if (!(error instanceof Error) || !kinds.some((kind) => error instanceof kind)) {
    throw new Error(`not refused with a fixed sentence: ${(error as Error | null)?.name}`);
  }
  expect(error.cause).toBeUndefined();
  s.expectClean(error, `${error.stack}`, JSON.stringify(error));
  return error;
}

/** Every row the registry holds about `id`. */
const rowsOf = async (id: string) => [
  await s.sql`select * from platform.databases where id = ${id}`,
  await s.sql`select * from platform.database_credentials where database_id = ${id} order by role`,
  await s.sql`select * from platform.database_versions where database_id = ${id}`,
];

/** Expects that the removal of `id` is refused with `sentence` and that `database` and the rows stay. */
async function expectKept(
  id: string,
  database: string,
  sentence: string,
  run: () => Promise<unknown> = () => s.remove({ id }),
): Promise<void> {
  const before = await rowsOf(id);
  expect((await refusal(run())).message).toBe(sentence);
  expect(exists(database)).toBe(true);
  expect(await rowsOf(id)).toEqual(before);
  expect(s.neon.requests.filter((r) => r.method !== 'GET')).toEqual([]);
}

/** Writes a reference past `setDatabase`, which refuses the mark `removing`. */
const writeRef = (id: string, ref: Record<string, string>) =>
  s.sql`update platform.databases set provider_ref = ${s.sql.json(ref)} where id = ${id}`;

/** Expects that nothing of `id` is left but its `retired` row. */
async function expectGone(id: string, database: string): Promise<void> {
  expect(exists(database)).toBe(false);
  expect(await s.row(id)).toMatchObject({ state: 'retired', provider_ref: {} });
  const [, credentials, versions] = await rowsOf(id);
  expect([credentials, versions]).toEqual([[], []]);
}

/** Writes the row of a tenant into `hosting.tenants` of `database`. */
const hosted = (database: string, state: string | null, tenantId: string = randomUUID()) =>
  inside(
    database,
    `select hosting.set_state('${tenantId}', ${state ? `'${state}'` : 'null'},
                              ${state === 'moved' ? `'main'` : 'null'})`,
  ).then(() => tenantId);

const isForced = async (database: string) => {
  const [row] = await inside(
    database,
    `select relforcerowsecurity as forced from pg_class where oid = 'hosting.tenants'::regclass`,
  );
  return row?.forced;
};

/** A tenant row on `databaseId`, past the triggers that would refuse it; answers its removal. */
async function customer(databaseId: string, tenantId: string): Promise<() => Promise<unknown>> {
  await inside(
    s.platform,
    `set session_replication_role = replica;
     insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
     values ('${tenantId}', 'Remove test', 't${tenantId.slice(0, 8)}', 'eu', '${databaseId}', 'x')`,
  );
  return () =>
    inside(
      s.platform,
      `set session_replication_role = replica; delete from platform.tenants where id = '${tenantId}'`,
    );
}

class Stop extends Error {}
/** A creation that stops after `stage` and is taken out of use. */
async function stopped(id: string, stage: CreateStage, host: 'local' | 'neon'): Promise<void> {
  const onStage = (reached: CreateStage) => {
    if (reached === stage) throw new Stop(stage);
  };
  await expect(s.create({ id, host }, { onStage })).rejects.toBeInstanceOf(Stop);
  await s.retire(id);
}

/** `hostFor` whose adapter removes through `remove`. */
const removing =
  (
    remove: (
      input: Parameters<HostAdapter['remove']>[0],
      real: HostAdapter,
    ) => ReturnType<HostAdapter['remove']>,
  ): typeof hostFor =>
  (host, options) => {
    const real = hostFor(host, options);
    return { ...real, remove: (input) => remove(input, real) };
  };

describe('refused, with nothing dropped', { timeout: CASE_MS }, () => {
  afterEach(async () => {
    expect(await isForced(localName(kept))).toBe(true);
    await inside(localName(kept), 'delete from hosting.tenants');
  });
  const holds = (what: string) =>
    `database ${kept} still holds tenants (${what}); nothing was dropped`;

  it('a wrong confirmation, an id that is none, and one the registry does not know', async () => {
    for (const confirm of ['', 'main', `${kept} `]) {
      await expectKept(
        kept,
        localName(kept),
        `the confirmation is not the id ${kept}; nothing was dropped`,
        () => s.remove({ id: kept, confirm }),
      );
    }
    expect((await refusal(s.remove({ id: 'Acme-1' }))).message).toMatch(/^a database id is 1 to/);
    expect((await refusal(s.remove({ id: 'ts6b_nobody' }))).message).toBe(
      'no database ts6b_nobody in the registry',
    );
  });

  it.each(['preparing', 'active', 'draining', 'disabled'] as const)(
    'a database that is %s',
    async (state) => {
      await s.sql`update platform.databases set state = ${state} where id = ${kept}`;
      try {
        await expectKept(
          kept,
          localName(kept),
          `database ${kept} is ${state}; only a retired database is removed`,
        );
      } finally {
        await setDatabase(s.sql, { id: kept, state: 'retired' });
      }
    },
  );

  it('a tenant row that names it, also with the mark of an earlier run', async () => {
    const leave = await customer(kept, randomUUID());
    const [row] = await s.sql`select provider_ref from platform.databases where id = ${kept}`;
    try {
      const sentence = `database ${kept} still serves tenants; nothing was dropped`;
      await expectKept(kept, localName(kept), sentence);
      await writeRef(kept, { ...row?.provider_ref, removing: 'true' });
      await expectKept(kept, localName(kept), sentence);
    } finally {
      await writeRef(kept, row?.provider_ref);
      await leave();
    }
  });

  it.each(['incoming', 'read_only', 'restored'])('a tenant that is %s there', async (state) => {
    const database = localName(kept);
    await hosted(database, state);
    await hosted(database, state);
    await hosted(database, 'moved');
    // The migrator, whom the forced policy binds, counts none of them.
    const [seen] = await on(
      migratorUrlOf(database),
      (sql) => sql`select count(*)::int as n from hosting.tenants`,
    );
    expect(seen?.n).toBe(0);
    await expectKept(kept, database, holds(`2 ${state}`));
  });

  it('an active tenant whose customer still exists, on whatever database', async () => {
    const leave = await customer('main', await hosted(localName(kept), 'active'));
    try {
      await hosted(localName(kept), 'incoming');
      const error = await refusal(s.remove({ id: kept }));
      expect(error.message).toMatch(/\((1 active, 1 incoming|1 incoming, 1 active)\)/);
      await inside(localName(kept), `delete from hosting.tenants where state = 'incoming'`);
      await expectKept(kept, localName(kept), holds('1 active'));
    } finally {
      await leave();
    }
  });

  it('an active tenant of a deleted customer with one row left in schema tenant', async () => {
    const database = localName(kept);
    const tenantId = await hosted(database, 'active');
    await inside(
      database,
      `insert into tenant.workflow_usage (tenant_id, day) values ('${tenantId}', '2026-01-05')`,
    );
    try {
      await expectKept(kept, database, holds('1 active (deleted, with rows left)'));
    } finally {
      await inside(database, `delete from tenant.workflow_usage where tenant_id = '${tenantId}'`);
    }
  });

  it('a database that cannot be reached, or a credential that does not open', async () => {
    const mine = migratorUrlOf(localName(kept));
    const role = { id: kept, role: 'migrator' };
    try {
      for (const [url, code] of [
        [wrongUrlOf(localName(kept)), '28P01'],
        [migratorUrlOf('erp_db_ts6b_nowhere'), '3D000'],
      ] as const) {
        await setCredential(s.sql, role, url, s.keys);
        await expectKept(
          kept,
          localName(kept),
          `database ${kept} could not be looked at, so nothing was dropped (${code})`,
        );
      }
    } finally {
      await setCredential(s.sql, role, mine, s.keys);
    }
    await expectKept(
      kept,
      localName(kept),
      `the migrator credential of ${kept} cannot be opened: DATABASE_SECRET_KEYS is not set`,
      () => s.remove({ id: kept, env: { ...s.env, DATABASE_SECRET_KEYS: undefined } }),
    );
  });

  it('a credential that points at another database, also at one that says the same id', async () => {
    const role = { id: kept, role: 'migrator' };
    const copy = s.empty();
    superuserSql(`drop database "${copy}"`);
    superuserSql(`create database "${copy}" owner erp_migrator template "${localName(kept)}"`);
    try {
      await setCredential(s.sql, role, migratorUrlOf(s.platform), s.keys);
      await expectKept(
        kept,
        localName(kept),
        `the database reached for ${kept} says it is another one; nothing was dropped`,
      );
      await setCredential(s.sql, role, migratorUrlOf(copy), s.keys);
      await expectKept(
        kept,
        localName(kept),
        `the database reached for ${kept} is not the one the host local would drop; nothing was dropped`,
      );
      expect(exists(copy)).toBe(true);
    } finally {
      await setCredential(s.sql, role, migratorUrlOf(localName(kept)), s.keys);
    }
  });

  it('the platform database, as the tenant database it is too', async () => {
    await s.retire('main');
    try {
      await expectKept(
        'main',
        s.platform,
        'the database reached for main is a platform database too; nothing was dropped',
      );
    } finally {
      await s.sql`update platform.databases set state = 'active' where id = 'main'`;
    }
  });
});

describe('the host local', { timeout: CASE_MS }, () => {
  it.each([
    ['a tenant that moved away', 'moved', 'dedicated'],
    ['the active row of a deleted customer', 'active', 'dedicated'],
    ['a restored copy', 'restored', 'restore'],
  ])('drops a database with %s, and again is done', async (_, state, kind) => {
    const id = s.id();
    await s.create({ id });
    await s.sql`update platform.databases set kind = ${kind} where id = ${id}`;
    await hosted(localName(id), state);
    await s.retire(id);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    await expectGone(id, localName(id));
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: false });
    await expectGone(id, localName(id));
    expect(exists(localName(kept))).toBe(true);
  });

  it('goes on after a stop before the drop, and after one before the rows were deleted', async () => {
    const id = s.id();
    await s.create({ id });
    await s.retire(id);
    const marked = {
      state: 'retired',
      provider_ref: { database: localName(id), removing: 'true' },
    };
    const failed = `database ${id} could not be removed at its host`;
    const given: unknown[] = [];
    const before = removing(async ({ providerRef }) => {
      given.push(providerRef, await s.row(id));
      throw new Error('stopped');
    });
    expect((await refusal(s.remove({ id }, { hostFor: before }))).message).toBe(failed);
    // The mark is committed before the host is called, which does not get it.
    expect(given).toEqual([{ database: localName(id) }, expect.objectContaining(marked)]);
    expect(exists(localName(id))).toBe(true);

    const after = removing(async (input, real) => {
      await real.remove(input);
      throw new Error('the answer was lost');
    });
    expect((await refusal(s.remove({ id }, { hostFor: after }))).message).toBe(failed);
    expect(exists(localName(id))).toBe(false);
    expect(await s.row(id)).toMatchObject(marked);
    expect(Object.keys(await s.urls(id))).toHaveLength(4);

    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    await expectGone(id, localName(id));
  });

  it('a begun removal lets no other state, host or reference in, and is finished', async () => {
    const id = s.id();
    const database = localName(id);
    await s.create({ id });
    await s.retire(id);
    const stop = removing(() => Promise.reject(new Error('stopped')));
    await refusal(s.remove({ id }, { hostFor: stop }));
    const marked = { database, removing: 'true' };
    expect(await s.row(id)).toMatchObject({ state: 'retired', provider_ref: marked });

    const begun = `the removal of database ${id} has begun, so its state, host and reference stay; finish the removal`;
    const ctx = { vars: s.env, keys: s.keys, secrets: [] };
    const states = ['preparing', 'active', 'draining', 'disabled'] as const;
    for (const change of [
      ...states.map((state) => ({ state })),
      { host: 'postgres' as const },
      { providerRef: { database } },
      { providerRef: {}, state: 'disabled' as const },
    ]) {
      await expectKept(id, database, begun, () => setDatabase(s.sql, { id, ...change }, ctx));
    }
    // The command line of the operator goes the same way.
    const before = await rowsOf(id);
    for (const options of [
      ['--state', 'active'],
      ['--host', 'neon'],
      ['--provider-ref', '{}'],
    ]) {
      const err: string[] = [];
      const io = {
        stdout: { write: () => {} },
        stderr: { write: (t: string) => void err.push(t) },
      };
      expect(await main(['set', '--id', id, ...options], io, s.env)).toBe(1);
      expect(err).toEqual([`db:databases: ${begun}\n`]);
    }
    expect(await rowsOf(id)).toEqual(before);
    await setDatabase(s.sql, { id, state: 'retired', maxTenants: '2' });
    expect(await s.row(id)).toMatchObject({ provider_ref: marked });

    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    await expectGone(id, database);
  });

  it('the mark cannot be written by hand, on a row of any state', async () => {
    const sentence = 'the mark removing is set only by the removal of a database';
    const active = s.id();
    await s.create({ id: active });
    for (const id of [active, kept]) {
      const providerRef = { database: localName(id), removing: 'true' };
      await expectKept(id, localName(id), sentence, () => setDatabase(s.sql, { id, providerRef }));
    }
  });

  it('a change of state that waits for the mark is refused once it is there', async () => {
    const id = s.id();
    await s.create({ id });
    await s.retire(id);
    const change = await on(superuserUrl(s.platform), (sql) =>
      sql.begin(async (tx) => {
        await tx`update platform.databases
                    set provider_ref = provider_ref || '{"removing": "true"}' where id = ${id}`;
        const waiting = refusal(setDatabase(s.sql, { id, state: 'disabled' }));
        // Until it stands behind the lock of this row.
        await expect
          .poll(async () => {
            const [row] = await tx`select count(*)::int as n from pg_stat_activity
              where pg_backend_pid() = any(pg_blocking_pids(pid))`;
            return row?.n;
          })
          .toBe(1);
        return { waiting };
      }),
    );
    expect((await change.waiting).message).toMatch(/^the removal of database \w+ has begun/);
    expect(await s.row(id)).toMatchObject({ state: 'retired' });
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
  });

  it('a host or a state changed during the looks stops the run before the mark', async () => {
    const id = s.id();
    await s.create({ id });
    await s.retire(id);
    for (const change of [{ host: 'postgres' }, { state: 'disabled' }] as const) {
      const during: typeof hostFor = (host, options) => {
        const real = hostFor(host, options);
        return {
          ...real,
          find: async (input) => {
            await setDatabase(s.sql, { id, ...change });
            return (await real.find?.(input)) ?? null;
          },
        };
      };
      expect((await refusal(s.remove({ id }, { hostFor: during }))).message).toBe(
        `the row of database ${id} was changed during the run; nothing was dropped`,
      );
      expect(exists(localName(id))).toBe(true);
      expect(await s.row(id)).toMatchObject({ provider_ref: { database: localName(id) } });
      await setDatabase(s.sql, { id, host: 'local', state: 'retired' });
    }
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    await expectGone(id, localName(id));
  });

  it('two runs at once take turns', async () => {
    const id = s.id();
    await stopped(id, 'credentials', 'local');
    const lines: string[] = [];
    const deps = { log: (line: string) => void lines.push(line) };
    const results = await Promise.all([s.remove({ id }, deps), s.remove({ id }, deps)]);
    expect(results.map((r) => r.hostRemoved).sort()).toEqual([false, true]);
    expect(lines).toEqual([`another run for database ${id} is under way; waiting for it`]);
    await expectGone(id, localName(id));
  });
});

describe('a creation that broke off, at the host local', { timeout: CASE_MS }, () => {
  it.each([
    ['registered', false],
    ['host', true],
    ['credentials', true],
  ] as const)('stopped after "%s" is removed', async (stage, hostRemoved) => {
    const id = s.id();
    await stopped(id, stage, 'local');
    expect(exists(localName(id))).toBe(hostRemoved);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved });
    await expectGone(id, localName(id));
  });

  it('stopped during its migrations is refused', async () => {
    const id = s.id();
    await stopped(id, 'credentials', 'local');
    for (const schema of ['tenant', 'hosting']) {
      await inside(localName(id), `create schema ${schema} authorization erp_migrator`);
      await expectKept(
        id,
        localName(id),
        `the creation of database ${id} stopped during its migrations; finish it first`,
      );
      await inside(localName(id), `drop schema ${schema}`);
    }
  });

  it("leaves another owner's database of that name alone", async () => {
    const id = s.id();
    superuserSql(`create database "${localName(id)}" owner local_superuser`);
    expect(await refusal(s.create({ id }))).toMatchObject({ code: 'mismatch' });
    await s.retire(id);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: false });
    expect(exists(localName(id))).toBe(true);
    // Also when somebody wrote the reference by hand.
    await setDatabase(s.sql, { id, providerRef: { database: localName(id) } });
    expect(await refusal(s.remove({ id }))).toMatchObject({ code: 'mismatch' });
    expect(exists(localName(id))).toBe(true);
  });

  it('is refused without a credential when it was migrated or the environment names it', async () => {
    const id = s.id();
    await stopped(id, 'host', 'local');
    const sentence = `database ${id} has no migrator credential, so it cannot be looked at; nothing was dropped`;
    const named = { ...s.env, [`CLIENT_TENANT_DATABASE_URL_${id.toUpperCase()}`]: 'x' };
    await expectKept(id, localName(id), sentence, () => s.remove({ id, env: named }));
    await s.sql`insert into platform.database_versions (database_id, applied, latest, files_sha256)
                values (${id}, 1, 'x', 'x')`;
    await expectKept(id, localName(id), sentence);
    await s.sql`delete from platform.database_versions where database_id = ${id}`;
    // With neither, a database that is in use says so itself.
    await inside(localName(id), 'create schema hosting');
    await expectKept(id, localName(id), anotherPlatforms('local', id, 'is in use'));
  });

  it('is not taken for one when the environment names it', async () => {
    const id = s.id();
    await stopped(id, 'host', 'local');
    const name = `MIGRATOR_TENANT_DATABASE_URL_${id.toUpperCase()}`;
    const env = { ...s.env, [name]: migratorUrlOf(localName(id)) };
    await expectKept(
      id,
      localName(id),
      `the database reached for ${id} holds no id of its own; nothing was dropped`,
      () => s.remove({ id, env }),
    );
  });
});

describe('the host postgres', { timeout: CASE_MS }, () => {
  it('deletes the rows and leaves the database to the operator, twice', async () => {
    const id = s.id();
    const database = s.empty();
    await s.create({ id, host: 'postgres', region: 'ca', ownerUrl: superuserUrl(database) });
    await s.retire(id);
    for (let run = 0; run < 2; run++) {
      expect(await s.remove({ id })).toEqual({ id, hostRemoved: false });
      expect(await s.row(id)).toMatchObject({ state: 'retired', provider_ref: {} });
      const [, credentials, versions] = await rowsOf(id);
      expect([credentials, versions]).toEqual([[], []]);
      expect(exists(database)).toBe(true);
    }
  });
});

describe('the host neon, against the stand-in', { timeout: CASE_MS }, () => {
  const methods = (method: string) => s.neon.requests.filter((r) => r.method === method);
  const statusOf = async (projectId: string) => {
    const headers = { authorization: `Bearer ${s.env.NEON_API_KEY}` };
    return (await fetch(`${s.neon.apiUrl}/projects/${projectId}`, { headers })).status;
  };
  /** The one project at the stand-in; the calls before this one are forgotten. */
  const theProject = () => {
    const [project, second] = s.neon.projects();
    if (!project || second) throw new Error('not one project');
    s.neon.requests.length = 0;
    return project;
  };
  /** A project that another program made at the stand-in. */
  const foreign = async (name: string) => {
    await fetch(`${s.neon.apiUrl}/projects`, {
      method: 'POST',
      headers: { authorization: `Bearer ${s.env.NEON_API_KEY}` },
      body: JSON.stringify({
        project: {
          name,
          region_id: 'aws-eu-central-1',
          pg_version: 16,
          branch: { database_name: 'erp', role_name: 'erp_owner' },
        },
      }),
    });
    return theProject();
  };
  /** The host without its patience, whose answers pass through `change`. */
  const answering =
    (change: (path: string, response: Response) => Response | Promise<Response>): typeof hostFor =>
    (host, options) =>
      hostFor(host, {
        ...options,
        readyTimeoutMs: 0,
        fetch: async (input, init) => await change(`${input}`, await fetch(input, init)),
      });

  it('drops the project and its database, and again is done', async () => {
    const id = s.id();
    await s.create({ id, host: 'neon' });
    const project = theProject();
    await hosted(project.database, 'moved');
    await s.retire(id);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    expect([s.neon.projects(), await statusOf(project.id)]).toEqual([[], 404]);
    await expectGone(id, project.database);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: false });
    await expectGone(id, project.database);
    expect([methods('DELETE').length, methods('POST')]).toEqual([1, []]);
  });

  it('keeps a project whose other database is in use, or that is not the one looked at', async () => {
    const id = s.id();
    await s.create({ id, host: 'neon' });
    const project = theProject();
    await s.retire(id);
    const other = s.empty();
    await inside(other, 'create schema tenant');
    const inProject = (name: string) => [project.database, other].includes(name);
    await expectKept(
      id,
      project.database,
      `the host neon would drop another database in use together with ${id}; nothing was dropped`,
      () => s.remove({ id }, { inProject }),
    );
    // Somebody moved the database by hand: the credential names the copy.
    superuserSql(`drop database "${other}"`);
    superuserSql(`create database "${other}" owner erp_migrator template "${project.database}"`);
    await setCredential(s.sql, { id, role: 'migrator' }, migratorUrlOf(other), s.keys);
    await expectKept(
      id,
      project.database,
      `the database reached for ${id} is not the one the host neon would drop; nothing was dropped`,
    );
    expect(s.neon.projects()).toHaveLength(1);
  });

  it('removes a creation stopped at "registered", with and without a project', async () => {
    const id = s.id();
    await stopped(id, 'registered', 'neon');
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: false });
    expect([methods('DELETE'), methods('POST')]).toEqual([[], []]);
    // The answer of the `POST` was lost: the project is there and nobody has its reference.
    const project = await foreign(`erp-${id}`);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    expect([s.neon.projects(), methods('POST')]).toEqual([[], []]);
    await expectGone(id, project.database);
  });

  it.each([
    ['with its reference', true],
    ['by its exact name, without a reference', false],
  ])('removes a creation stopped at "host" %s', async (_, referenced) => {
    const id = s.id();
    await stopped(id, 'host', 'neon');
    const project = theProject();
    if (!referenced) await setDatabase(s.sql, { id, providerRef: {} });
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    expect([s.neon.projects(), methods('POST')]).toEqual([[], []]);
    await expectGone(id, project.database);
  });

  it('never deletes a project of another name', async () => {
    const id = s.id();
    await stopped(id, 'registered', 'neon');
    const project = await foreign(`erp-${id}x`);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: false });
    await setDatabase(s.sql, { id, providerRef: { projectId: project.id } });
    await expectKept(id, project.database, `the stored project is not named erp-${id}`);
    expect(s.neon.projects()).toHaveLength(1);
  });

  it.each([
    ['by reference', true],
    ['by name', false],
  ])('keeps a project in use that may be another platform’s, found %s', async (_, referenced) => {
    const id = s.id();
    await stopped(id, 'host', 'neon');
    const project = theProject();
    if (!referenced) await setDatabase(s.sql, { id, providerRef: {} });
    const sentence = anotherPlatforms('neon', id, 'is in use');
    for (const schema of ['tenant', 'hosting']) {
      await inside(project.database, `create schema ${schema}`);
      await expectKept(id, project.database, sentence);
      await inside(project.database, `drop schema ${schema}`);
    }
    // In any database of the project.
    const other = s.empty();
    const inProject = (name: string) => [project.database, other].includes(name);
    await inside(other, 'create schema hosting');
    await expectKept(id, project.database, sentence, () => s.remove({ id }, { inProject }));
    expect(s.neon.projects().map((p) => p.id)).toEqual([project.id]);
    await inside(other, 'drop schema hosting');
    expect(await s.remove({ id }, { inProject })).toEqual({ id, hostRemoved: true });
    expect(exists(other)).toBe(true);
  });

  it('keeps a project that cannot be looked into', async () => {
    const id = s.id();
    await stopped(id, 'host', 'neon');
    const project = theProject();
    const uri = (change: (uri: string) => unknown) =>
      answering(async (path, response) =>
        path.includes('/connection_uri')
          ? Response.json({ uri: change(((await response.json()) as { uri: string }).uri) })
          : response,
      );
    const cases: [string, typeof hostFor][] = [
      [' (HTTP status 503)', answering(() => new Response('', { status: 503 }))],
      ['', answering(() => Promise.reject(new Error('no answer')))],
      ['', uri(() => null)],
      [' (28P01)', uri((given) => given.replace(/:[^:@/]+@/, ':wrong@'))],
    ];
    for (const [code, hosts] of cases) {
      await expectKept(
        id,
        project.database,
        anotherPlatforms('neon', id, `cannot be looked into${code}`),
        () => s.remove({ id }, { hostFor: hosts }),
      );
    }
    const keyless = { ...s.env, NEON_API_KEY: undefined };
    await expectKept(id, project.database, 'NEON_API_KEY is not set', () =>
      s.remove({ id, env: keyless }),
    );
    expect(s.neon.projects()).toHaveLength(1);
  });

  it('keeps a project that is not ready in time', async () => {
    const id = s.id();
    await stopped(id, 'registered', 'neon');
    const readyAfter = (reads: number) =>
      fetch(`${s.neon.url}/_mock/config`, {
        method: 'POST',
        body: JSON.stringify({ readyAfter: reads }),
      });
    await readyAfter(1000);
    try {
      const project = await foreign(`erp-${id}`);
      await expectKept(
        id,
        project.database,
        anotherPlatforms('neon', id, 'cannot be looked into'),
        () => s.remove({ id }, { hostFor: answering((_, response) => response) }),
      );
    } finally {
      await readyAfter(2);
    }
  });

  it('goes on after a stop when the project is gone, and takes no later one of its name', async () => {
    const id = s.id();
    await stopped(id, 'host', 'neon');
    const project = theProject();
    await setDatabase(s.sql, { id, providerRef: {} });
    const lost = removing(async (input, real) => {
      await real.remove(input);
      throw new Error('the answer was lost');
    });
    expect((await refusal(s.remove({ id }, { hostFor: lost }))).message).toBe(
      `database ${id} could not be removed at its host`,
    );
    // The project found by its name is stored with the mark.
    expect(await s.row(id)).toMatchObject({
      provider_ref: { projectId: project.id, removing: 'true' },
    });
    const later = await foreign(`erp-${id}`);
    expect(await s.remove({ id })).toEqual({ id, hostRemoved: true });
    await expectGone(id, project.database);
    expect(s.neon.projects().map((p) => p.id)).toEqual([later.id]);
  });

  it('deletes nothing once the connection that holds the lock is gone', async () => {
    const id = s.id();
    await stopped(id, 'host', 'neon');
    const project = theProject();
    const cut = answering(async (path, response) => {
      if (path.includes('/connection_uri')) {
        const [own] = await s.sql`select pg_backend_pid()::int as pid`;
        superuserSql(
          `select pg_terminate_backend(pid, 5000) from pg_stat_activity
            where datname = '${s.platform}' and usename = 'erp_migrator' and pid <> ${own?.pid}`,
        );
      }
      return response;
    });
    await expectKept(
      id,
      project.database,
      `the run for database ${id} lost its lock and stopped; run it again`,
      () => s.remove({ id }, { hostFor: cut }),
    );
  });
});
