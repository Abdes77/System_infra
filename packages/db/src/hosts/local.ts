// Host `local`: a database `erp_db_<id>` on the local server, made and dropped as the local
// superuser of `pnpm db:setup`, for tests and development. Refused in production and when the
// migrator's platform URL names a server that is not this machine.
import postgres, { type Sql } from 'postgres';
import { commandEnv, type Env, loadDbEnv } from '../env.ts';
import { JSON_TYPES } from '../json-types.ts';
import { LOCAL_SUPERUSER } from '../local-superuser.ts';
import { quoteIdent } from '../migrate.ts';
import { isPostgresError } from '../pg-error.ts';
import {
  checkDatabaseId,
  type HostAdapter,
  HostError,
  type HostOptions,
  LOOPBACK_HOSTS,
  onConnection,
  type ProviderRef,
  plainHost,
} from './index.ts';

const OWNER = 'erp_migrator';
/** duplicate_database, and the unique_violation of two `create database` at the same moment. */
const EXISTS_ALREADY = new Set(['42P04', '23505']);

/** The server of the migrator's platform URL, as a URL without login, database or parameters. */
function localServer(env: Env): URL {
  if (env.APP_ENV === 'production' || env.VERCEL_ENV === 'production') {
    throw new HostError('config', 'the host "local" is refused in production');
  }
  let configured: URL;
  try {
    configured = new URL(loadDbEnv('migrator', commandEnv(undefined, env)).platformUrl);
  } catch {
    throw new HostError('config', "the migrator's platform database URL is missing or not a URL");
  }
  if (!LOOPBACK_HOSTS.has(plainHost(configured))) {
    throw new HostError(
      'config',
      'the host "local" works only with a database server on localhost',
    );
  }
  return new URL(`postgres://${configured.hostname}:${configured.port || '5432'}`);
}

function connectTo(server: URL): Sql {
  return postgres({
    host: plainHost(server),
    port: Number(server.port),
    database: 'postgres',
    username: LOCAL_SUPERUSER.name,
    password: LOCAL_SUPERUSER.password,
    max: 1,
    connect_timeout: 10,
    onnotice: () => {},
    types: JSON_TYPES,
  });
}

/** `erp_db_<id>`; throws when the id is bad or the stored reference names another database. */
function databaseOf(id: string, ref: ProviderRef): string {
  checkDatabaseId(id);
  const database = `erp_db_${id}`;
  if (ref.database !== undefined && ref.database !== database) {
    throw new HostError('mismatch', 'the stored reference of this id names another database');
  }
  return database;
}

async function ownerOf(sql: Sql, database: string): Promise<string | null> {
  const [row] = await sql.unsafe(
    `select r.rolname::text as owner from pg_catalog.pg_database d
       join pg_catalog.pg_roles r on r.oid = d.datdba where d.datname = $1`,
    [database],
  );
  return row ? String(row.owner) : null;
}

async function createIfMissing(sql: Sql, database: string): Promise<void> {
  if ((await ownerOf(sql, database)) === null) {
    try {
      // Not a copy of template1: that fails while anyone is connected to it.
      await sql.unsafe(
        `create database ${quoteIdent(database)} owner ${quoteIdent(OWNER)} template template0`,
      );
    } catch (error) {
      const code = isPostgresError(error) ? error.code : '';
      if (!EXISTS_ALREADY.has(code)) throw error;
    }
  }
  checkOwner(await ownerOf(sql, database));
}

function checkOwner(owner: string | null): void {
  if (owner !== OWNER) {
    throw new HostError('mismatch', `the database of this id exists and ${OWNER} does not own it`);
  }
}

/** The URL of the local superuser to `database` on `server`. */
function ownerUrlTo(server: URL, database: string): string {
  const url = new URL(server);
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  url.pathname = `/${database}`;
  return url.href;
}

export function localHost(options: HostOptions): HostAdapter {
  const env = options.env ?? process.env;
  return {
    host: 'local',
    checkRegion() {},
    async create({ id, providerRef, saveRef }) {
      const database = databaseOf(id, providerRef);
      const server = localServer(env);
      await onConnection(connectTo(server), (sql) => createIfMissing(sql, database));
      const ref = { database };
      await saveRef(ref);
      return { ownerUrl: ownerUrlTo(server, database), poolerHost: null, providerRef: ref };
    },
    async find({ id, providerRef }) {
      const database = databaseOf(id, providerRef);
      const server = localServer(env);
      const owner = await onConnection(connectTo(server), (sql) => ownerOf(sql, database));
      if (owner === null) return null;
      checkOwner(owner);
      return { ownerUrl: ownerUrlTo(server, database), providerRef: { database } };
    },
    async remove({ id, providerRef }) {
      const database = databaseOf(id, providerRef);
      await onConnection(connectTo(localServer(env)), (sql) =>
        sql.unsafe(`drop database if exists ${quoteIdent(database)} with (force)`),
      );
    },
  };
}
