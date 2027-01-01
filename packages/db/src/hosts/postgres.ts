// Host `postgres`: a database an operator made by hand at any PostgreSQL host (the Canadian case,
// docs/design/part-30.md 2.10). Nothing is made here: `create` checks the owner URL it is given
// and that the database is new, and `remove` is always refused.
import postgres, { type Options, type Sql } from 'postgres';
import { quoteIdent } from '../ident.ts';
import { JSON_TYPES } from '../json-types.ts';
import { assertDirectUrl } from '../migrator.ts';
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

export interface OwnerTarget {
  /** The URL as the driver will read it everywhere: the checked parts, with the port written. */
  href: string;
  ref: { host: string; port: string; database: string };
  user: string;
  password: string;
  sslmode: string | undefined;
}

const HOST_NAME = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;
const IPV6 = /^[0-9a-f:.]*:[0-9a-f:.]*$/;
const OLDEST_SERVER = 160000;

const refused = (rule: string): HostError => new HostError('owner_url', `the owner URL ${rule}`);

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw refused('has a "%" that is not part of a percent-encoded character (write "%25")');
  }
}

/** Checks the owner URL; every sentence names the rule, never a part of the URL. */
export function parseOwnerUrl(given: string | undefined): OwnerTarget {
  if (!given) throw refused('is missing');
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw refused('is not a valid URL');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    // Without the slashes: the command takes a text with them for a URL and hides it.
    throw refused('must start with "postgres:" or "postgresql:"');
  }
  const user = decoded(url.username);
  if (!user) throw refused('names no user');
  const host = plainHost(url);
  if (!host) throw refused('names no host');
  // The driver reads "a,b" as two hosts and "%2F" as a socket's folder.
  if (!HOST_NAME.test(host) && !IPV6.test(host)) throw refused('must name one plain host');
  const database = decoded(url.pathname.replace(/^\//, ''));
  if (!database) throw refused('names no database');
  try {
    quoteIdent(database);
  } catch {
    // The roles and the migrations take no other name.
    throw refused(
      'names a database whose name is not lower case letters, digits and "_", starting with a letter or "_"',
    );
  }
  try {
    // In lower case, because a host name in capitals is the same host.
    assertDirectUrl(given.toLowerCase());
  } catch {
    throw refused('names a pooler; use the direct address of the database');
  }
  const parameters = [...url.searchParams.keys()];
  if (parameters.some((name) => name !== 'sslmode') || url.hash) {
    throw refused('may have no parameter but sslmode');
  }
  // Twice: `URL` reads the first one, the driver the last one.
  if (parameters.length > 1) throw refused('has sslmode more than once');
  const sslmode = url.searchParams.get('sslmode') || undefined;
  if (sslmode !== 'verify-full' && !LOOPBACK_HOSTS.has(host)) {
    throw refused(
      'must have sslmode=verify-full, because any other mode accepts the certificate of any server',
    );
  }
  // Without a port the driver would take PGPORT.
  if (!url.port) url.port = '5432';
  return {
    href: url.href,
    ref: { host, port: url.port, database },
    user,
    password: decoded(url.password),
    sslmode,
  };
}

export function checkServerVersion(version: number): void {
  if (!(version >= OLDEST_SERVER)) {
    throw new HostError('config', 'the database server must be PostgreSQL 16 or later');
  }
}

/** Compares the URL with what an earlier run stored. */
function checkSameDatabase(stored: ProviderRef, ref: OwnerTarget['ref']): void {
  const other = (['host', 'port', 'database'] as const).filter((k) => stored[k] !== ref[k]);
  if (other.length > 0) {
    throw new HostError(
      'mismatch',
      `the owner URL names another ${other.join(' and ')} than the one stored for this id`,
    );
  }
}

/**
 * Whether the database holds a table, view, sequence, function or schema that neither PostgreSQL
 * nor an extension brought: some hosts install extensions in every new database.
 */
async function holdsObjects(sql: Sql): Promise<boolean> {
  const [row] = await sql.unsafe(`
    with own as (
      select oid, nspname from pg_catalog.pg_namespace
       where nspname !~ '^pg_' and nspname <> 'information_schema'
    ), found as (
      select 'pg_catalog.pg_namespace'::regclass as classid, oid from own where nspname <> 'public'
      union all
      select 'pg_catalog.pg_class'::regclass, c.oid from pg_catalog.pg_class c
        join own on own.oid = c.relnamespace where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
      union all
      select 'pg_catalog.pg_proc'::regclass, p.oid from pg_catalog.pg_proc p
        join own on own.oid = p.pronamespace
    )
    select exists (
      select 1 from found where not exists (
        select 1 from pg_catalog.pg_depend d
         where d.classid = found.classid and d.objid = found.oid and d.deptype = 'e'
      )
    ) as holds`);
  return row?.holds !== false;
}

export function postgresHost(options: HostOptions): HostAdapter {
  return {
    host: 'postgres',
    checkRegion() {},
    async create({ id, providerRef, saveRef }) {
      checkDatabaseId(id);
      const target = parseOwnerUrl(options.ownerUrl);
      const { ref } = target;
      const firstRun = Object.keys(providerRef).length === 0;
      if (!firstRun) checkSameDatabase(providerRef, ref);
      const connection = postgres({
        host: ref.host,
        port: Number(ref.port),
        database: ref.database,
        username: target.user,
        password: target.password,
        ssl: target.sslmode as Options<Record<string, never>>['ssl'],
        max: 1,
        connect_timeout: 10,
        onnotice: () => {},
        types: JSON_TYPES,
      });
      await onConnection(connection, async (sql) => {
        const [row] = await sql.unsafe(
          `select pg_catalog.current_setting('server_version_num')::integer as version`,
        );
        checkServerVersion(Number(row?.version));
        if (firstRun && (await holdsObjects(sql))) {
          throw new HostError(
            'not_empty',
            'the database already holds a table, view, function or schema; an empty one is needed',
          );
        }
      });
      await saveRef(ref);
      return { ownerUrl: target.href, poolerHost: null, providerRef: ref };
    },
    async remove() {
      throw new HostError(
        'not_removable',
        'a database of the host "postgres" was made by hand and is removed by hand at its host',
      );
    },
  };
}
