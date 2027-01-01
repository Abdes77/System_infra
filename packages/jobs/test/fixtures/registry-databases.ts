// The two databases of packages/jobs/test/registry-databases.test.ts (TS6CS08), copies of the run's
// scratch template: the first holds the platform and the tenant database `main`, the second is the
// tenant database `y`. The process gets variables for the first only; `y` is reached through the
// registry, with credentials sealed under keys made here. A `trap` is a server that counts the
// connections it is asked for and answers none: a registry database behind one tells exactly
// whether anything connected to it. A `counter` stands before the real server instead and passes
// everything on: it counts the connections and bytes of the database registered through it.
//
// Call `createRegistryDatabases()` before anything of `@erp/db` is used, so that every connection
// of the file goes to these databases and never to the shared ones.
import { randomBytes } from 'node:crypto';
import { connect, createServer, type Socket } from 'node:net';
import type { DatabaseKind, DatabaseState } from '@erp/db';
import { vi } from 'vitest';

const PREFIX = 'erp_ts6c_registry_';
/** The registry id of the second database. */
export const Y = 'y';

type Role = 'client' | 'admin' | 'dispatch';

export interface Trap {
  url: string;
  /** The connections asked for so far. */
  count(): number;
  close(): Promise<void>;
}

export interface Counter {
  port: number;
  /** The connections asked for so far, and those open now. */
  opened(): number;
  live(): number;
  /** The bytes sent either way so far. */
  bytes(): number;
}

export interface RegistryDatabases {
  names: { main: string; y: string };
  /** Runs one statement as the local superuser. */
  psql(sql: string): string;
  /**
   * Runs SQL in `y` as the dispatcher, on a connection of its own that no counter sees. Unlike
   * `psql` it does not hold up this process.
   */
  inY<T>(sql: string): Promise<T[]>;
  /** Adds a database with its sealed credentials, or changes the one there is, in one transaction. */
  register(
    id: string,
    options?: { kind?: DatabaseKind; state?: DatabaseState; url?: string; through?: Counter },
  ): Promise<void>;
  /**
   * Sets the state of a database, past the trigger that keeps one with open tenants in service
   * (`DATABASE_IN_USE`): the tenants of the file stay for its next case.
   */
  setState(id: string, state: DatabaseState): Promise<void>;
  /** Takes the credentials of a database, and its row too unless tenants are in it. */
  forget(id: string): Promise<void>;
  /**
   * Names a database in the variables of the dispatcher, as an operator does: at an address, or `y`
   * through a counter; null takes it out.
   */
  nameInEnvironment(id: string, to: string | Counter | null): void;
  /** While `fn` runs the platform refuses the list of databases. */
  withoutList<T>(fn: () => Promise<T>): Promise<T>;
  /** While `fn` runs every answer about the databases of the registry is held back. */
  whileListHangs<T>(fn: () => Promise<T>): Promise<T>;
  trap(): Promise<Trap>;
  counter(): Promise<Counter>;
  drop(): Promise<void>;
}

const urlKey = (role: Role, id?: string): string =>
  [role.toUpperCase(), 'TENANT', 'DATABASE', 'URL', ...(id ? [id.toUpperCase()] : [])].join('_');

/**
 * `prefix` is the caller's own when it is another test file: what a broken run of the same file left
 * under it is dropped, and two files run at once.
 */
export async function createRegistryDatabases(prefix = PREFIX): Promise<RegistryDatabases> {
  const run = randomBytes(4).toString('hex');
  const names = { main: `${prefix}main_${run}`, y: `${prefix}y_${run}` };
  for (const [key, value] of Object.entries(process.env)) {
    if (!value || !/^postgres(ql)?:\/\//.test(value)) continue;
    // A further tenant database of the run (`pnpm test:split`) is not this file's.
    if (!key.endsWith('URL')) {
      vi.stubEnv(key, undefined);
      continue;
    }
    const url = new URL(value);
    url.pathname = `/${names.main}`;
    vi.stubEnv(key, url.toString());
  }
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  vi.stubEnv('DATABASE_SECRET_KEYS', ring);
  // The queue's credentials have a ring of their own, which this process holds as a worker does.
  vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', `k1:${randomBytes(32).toString('base64')}`);

  const { psql } = await import('../../../db/test/dated/scratch.ts');
  const testing = await import('@erp/db/testing');
  const { credentialAad, loadRoleKeys, sealSecret } = await import('../../../db/src/seal.ts');
  const like = `${prefix}%`.replaceAll('_', '\\_');
  const stale = psql(`select datname from pg_database where datname like '${like}'`);
  for (const name of [...stale.split('\n').filter(Boolean), names.main, names.y]) {
    psql(`drop database if exists "${name}" with (force)`);
  }
  for (const name of [names.main, names.y]) {
    if (!testing.createFromScratchTemplate(name, psql)) throw new Error('no scratch template');
  }
  // The template says it is `main`; a transaction routed to `y` is refused there until it says so.
  psql(`update hosting.settings set value = '${Y}' where key = 'database_id'`, names.y);

  const rings = { ...process.env };
  const urlOf = (role: Role, through?: Counter): string => {
    const url = new URL(String(process.env[urlKey(role)]));
    url.pathname = `/${names.y}`;
    if (through) url.host = `127.0.0.1:${through.port}`;
    return url.toString();
  };
  const onPlatform = (statements: readonly [string, unknown[]][]) =>
    testing.withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      for (const [text, args] of statements) await c.query(text, args);
      await c.query('commit');
    });
  const right = (verb: string) =>
    onPlatform([[verb.replace('$', 'execute on function platform_api.databases_list()'), []]]);
  /** Sets the state as the superuser, with no trigger. */
  const setState = (id: string, state: string): void => {
    psql(
      `set session_replication_role = replica;
       update platform.databases set state = '${state}' where id = '${id}'`,
      names.main,
    );
  };
  const traps: Trap[] = [];
  const closers: (() => Promise<void>)[] = [];

  return {
    names,
    psql,
    inY<T>(sql: string) {
      // The variable stands only until `withConn` has read it, in this very turn: nothing else of
      // the process ever sees `y` named by the environment.
      vi.stubEnv(urlKey('dispatch', Y), urlOf('dispatch'));
      const rows = testing.withConn('dispatch', `tenant:${Y}`, (c) => c.query(sql));
      vi.stubEnv(urlKey('dispatch', Y), undefined);
      return rows as Promise<T[]>;
    },
    register: (id, { kind = 'shared', state = 'active', url, through } = {}) =>
      onPlatform([
        [
          `insert into platform.databases (id, region, kind, host, state)
           values ($1, 'eu', $2, 'local', $3)
           on conflict (id) do update set kind = excluded.kind, state = excluded.state`,
          [id, kind, state],
        ],
        ...(['client', 'admin', 'dispatch'] as const).map((role): [string, unknown[]] => [
          `insert into platform.database_credentials (database_id, role, sealed, key_id)
           values ($1, $2, $3, 'k1')
           on conflict (database_id, role) do update set sealed = excluded.sealed`,
          [
            id,
            role,
            sealSecret(
              url ?? urlOf(role, through),
              credentialAad(id, role),
              loadRoleKeys(role, rings),
            ),
          ],
        ]),
      ]),
    async setState(id, state) {
      setState(id, state);
    },
    async forget(id) {
      // Out of service first, past the guard that refuses it while a tenant is there (3012).
      setState(id, 'preparing');
      await onPlatform([
        ['delete from platform.database_credentials where database_id = $1', [id]],
        [
          `delete from platform.databases d where id = $1
             and not exists (select 1 from platform.tenants t where t.database_id = d.id)`,
          [id],
        ],
      ]);
    },
    nameInEnvironment(id, to) {
      const url = to === null || typeof to === 'string' ? to : urlOf('dispatch', to);
      vi.stubEnv(urlKey('dispatch', id), url ?? undefined);
    },
    async withoutList(fn) {
      await right('revoke $ from erp_client');
      try {
        return await fn();
      } finally {
        await right('grant $ to erp_client');
      }
    },
    whileListHangs: (fn) =>
      testing.withConn('migrator', 'platform', async (c) => {
        await c.query('begin');
        await c.query('lock table platform.databases in access exclusive mode');
        try {
          return await fn();
        } finally {
          await c.query('rollback');
        }
      }),
    async trap() {
      let count = 0;
      const server = createServer((socket) => {
        count++;
        socket.destroy();
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as { port: number };
      const trap: Trap = {
        url: `postgres://erp_dispatch:trap@127.0.0.1:${port}/trap`,
        count: () => count,
        close: () => new Promise((resolve) => server.close(() => resolve())),
      };
      traps.push(trap);
      return trap;
    },
    async counter() {
      let [opened, bytes] = [0, 0];
      const live = new Set<Socket>();
      const { hostname, port: to } = new URL(urlOf('dispatch'));
      const server = createServer((from) => {
        opened++;
        live.add(from);
        const up = connect(Number(to || 5432), hostname);
        for (const socket of [from, up]) socket.setNoDelay(true);
        for (const [a, b] of [
          [from, up],
          [up, from],
        ] as const) {
          a.on('data', (chunk) => {
            bytes += chunk.length;
          });
          a.on('error', () => b.destroy());
          a.on('close', () => {
            live.delete(from);
            b.destroy();
          });
          a.pipe(b);
        }
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      closers.push(async () => {
        for (const socket of live) socket.destroy();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      });
      const { port } = server.address() as { port: number };
      return { port, opened: () => opened, live: () => live.size, bytes: () => bytes };
    },
    async drop() {
      for (const trap of traps) await trap.close();
      for (const close of closers) await close();
      vi.unstubAllEnvs();
      for (const name of [names.main, names.y]) {
        psql(`drop database if exists "${name}" with (force)`);
      }
    },
  };
}
