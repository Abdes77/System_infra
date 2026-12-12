// Snapshot reads (docs/design/part-38.md §2.3, §4.3; track TRST1): a copy of the databases as
// they were at a past moment, read through the admin role, read only. A restore source
// (`packages/server-admin/src/restore/source.ts`) names the copy by an override of the configured
// admin URL: another host (a Neon branch's endpoint) and/or another database (the fake source's
// local copy). The URL is composed here and never leaves this file: handles, errors and return
// values hold no URL and no password.
//
// Host rule: an override `host` is refused, before any connection, unless it is the host of the
// configured URL it replaces or ends with a suffix registered by `registerSnapshotHostSuffix`.
import postgres from 'postgres';
import type {
  RecordStorage,
  Row,
  SqlRunner,
  TenantDb,
  TenantReadTx,
  TenantStorage,
} from './contract.ts';
import { commandEnv, loadDbEnv } from './env.ts';
import { databaseIdOf, type Sql } from './tenant-db.ts';

/** How a snapshot differs from the configured admin URL: its host and/or its database name. */
export interface SnapshotOverride {
  host?: string;
  database?: string;
}

export type SnapshotErrorCode =
  | 'snapshot_invalid_override'
  | 'snapshot_host_refused'
  | 'snapshot_no_database';

/** A refusal of a snapshot handle; its message names no URL and no password. */
export class SnapshotError extends Error {
  readonly code: SnapshotErrorCode;
  constructor(code: SnapshotErrorCode, message: string) {
    super(message);
    this.name = 'SnapshotError';
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const HOST_NAME = new RegExp(`^(?=.{1,253}$)${LABEL}(?:\\.${LABEL})*$`);
const HOST_SUFFIX = new RegExp(`^(?=.{1,253}$)(?:\\.${LABEL}){2,}$`);
const DATABASE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,62}$/;
/** At most this many connections per override (design 4.3). */
const POOL_SIZE = 2;
/** What a snapshot connection names itself in `pg_stat_activity`. */
const APPLICATION_NAME = 'erp_snapshot';
const STATEMENT_TIMEOUT_MS = 30_000;
const IDLE_IN_TRANSACTION_MS = 60_000;

const asJsonText = (x: unknown): string => (typeof x === 'string' ? x : JSON.stringify(x));

const hostSuffixes = new Set<string>();

/**
 * Lets an override name a host that ends with `suffix` (a dot and at least two labels, such as
 * `.aws.neon.tech`). The Neon source registers its own; nothing else should.
 */
export function registerSnapshotHostSuffix(suffix: string): void {
  const s = typeof suffix === 'string' ? suffix.toLowerCase() : '';
  if (!HOST_SUFFIX.test(s)) {
    throw new TypeError(
      'registerSnapshotHostSuffix: a suffix starts with "." and has at least two labels',
    );
  }
  hostSuffixes.add(s);
}

/** The host of a URL as it is compared: lower case, without the brackets of an IPv6 address. */
const plainHost = (host: string): string => host.toLowerCase().replace(/^\[(.*)\]$/, '$1');

/** The override checked for its shape; the error never repeats a value it was given. */
function checkedOverride(override: unknown): SnapshotOverride {
  if (typeof override !== 'object' || override === null || Array.isArray(override)) {
    throw new SnapshotError('snapshot_invalid_override', 'a snapshot override is an object');
  }
  const o = override as Record<string, unknown>;
  for (const key of Object.keys(o)) {
    if (key !== 'host' && key !== 'database') {
      throw new SnapshotError(
        'snapshot_invalid_override',
        'a snapshot override has only "host" and "database"',
      );
    }
  }
  const out: SnapshotOverride = {};
  if (o.host !== undefined) {
    if (typeof o.host !== 'string' || o.host === '') {
      throw new SnapshotError('snapshot_invalid_override', 'the override host is not a host name');
    }
    out.host = o.host;
  }
  if (o.database !== undefined) {
    if (typeof o.database !== 'string' || !DATABASE_NAME.test(o.database)) {
      throw new SnapshotError(
        'snapshot_invalid_override',
        'the override database is not a database name',
      );
    }
    out.database = o.database;
  }
  return out;
}

/** Whether `host` may replace `configuredHost` (the host rule). */
function hostAllowed(host: string, configuredHost: string): boolean {
  const h = plainHost(host);
  if (h === plainHost(configuredHost)) return true;
  if (!HOST_NAME.test(h)) return false;
  for (const suffix of hostSuffixes) {
    if (h.length > suffix.length && h.endsWith(suffix)) return true;
  }
  return false;
}

const refusedHost = (): SnapshotError =>
  new SnapshotError(
    'snapshot_host_refused',
    'the snapshot host is neither the configured host nor under a registered suffix',
  );

/** The configured admin URLs: the platform's and each tenant database's, by database id. */
function adminUrls(): { platformUrl: string; tenantUrls: Record<string, string> } {
  return loadDbEnv('admin', commandEnv(undefined));
}

/** `url` with the override applied; refuses a host the rule does not allow. */
function withOverride(url: string, override: SnapshotOverride): string {
  const u = new URL(url);
  if (override.host !== undefined) {
    if (!hostAllowed(override.host, u.hostname)) throw refusedHost();
    if (plainHost(override.host) !== plainHost(u.hostname)) u.hostname = plainHost(override.host);
  }
  if (override.database !== undefined) u.pathname = `/${override.database}`;
  return u.toString();
}

/** A host that no configured admin URL could take is refused at once, before any lookup. */
function assertHostPossible(override: SnapshotOverride): void {
  if (override.host === undefined) return;
  const { platformUrl, tenantUrls } = adminUrls();
  const hosts = [platformUrl, ...Object.values(tenantUrls)].map((url) => new URL(url).hostname);
  if (!hosts.some((configured) => hostAllowed(override.host as string, configured))) {
    throw refusedHost();
  }
}

/** The key of an override's pools. */
const keyOf = (override: SnapshotOverride): string =>
  JSON.stringify([override.host ?? null, override.database ?? null]);

/** The pools of each override, by the composed URL; at most 2 connections each. */
const pools = new Map<string, Map<string, Sql>>();

function poolFor(override: SnapshotOverride, url: string): Sql {
  const key = keyOf(override);
  let byUrl = pools.get(key);
  if (!byUrl) {
    byUrl = new Map();
    pools.set(key, byUrl);
  }
  let sql = byUrl.get(url);
  if (!sql) {
    sql = postgres(url, {
      max: POOL_SIZE,
      idle_timeout: 20,
      onnotice: () => {},
      // Every transaction of the session is read only, whatever the statement.
      connection: { application_name: APPLICATION_NAME, default_transaction_read_only: true },
      types: {
        json: { to: 114, from: [114, 3802], serialize: asJsonText, parse: JSON.parse },
        jsonb: { to: 3802, from: [], serialize: asJsonText, parse: JSON.parse },
      },
    });
    byUrl.set(url, sql);
  }
  return sql;
}

/** `error` without the URL or its password in its message or stack. */
function scrubbed(error: unknown, url: string): unknown {
  const u = new URL(url);
  const secrets = [u.password, decodeURIComponent(u.password)].filter((s) => s.length > 0);
  const clean = (text: string): string => {
    let out = text.replace(/postgres(?:ql)?:\/\/[^\s'"`]*/gi, '<url>');
    for (const secret of secrets) out = out.split(secret).join('<secret>');
    return out;
  };
  if (error instanceof Error) {
    const message = clean(error.message);
    if (message !== error.message) error.message = message;
    if (error.stack) error.stack = clean(error.stack);
    return error;
  }
  return new Error(clean(String(error)));
}

/**
 * One read-only transaction on the pool: the settings first (they also take the transaction's
 * snapshot, so the transaction can no longer be switched to writing), then `fn`. Statements go one
 * at a time on the extended protocol, never several in one text.
 */
async function readTransaction<T>(
  sql: Sql,
  tenantId: string | null,
  fn: (query: SqlRunner['query']) => Promise<T>,
): Promise<T> {
  return (await sql.begin('read only', async (tx) => {
    await tx.unsafe(
      `select set_config('app.tenant_id', $1, true), set_config('statement_timeout', $2, true),
         set_config('idle_in_transaction_session_timeout', $3, true)`,
      [tenantId ?? '', `${STATEMENT_TIMEOUT_MS}ms`, `${IDLE_IN_TRANSACTION_MS}ms`],
      { simple: false },
    );
    const query = async <R extends Row = Row>(
      text: string,
      params: readonly unknown[] = [],
    ): Promise<R[]> => {
      const rows = await tx.unsafe(text, params as never[], { simple: false });
      return rows.map((row) => ({ ...row })) as unknown as R[];
    };
    return fn(query);
  })) as T;
}

const RECORD_STORAGES: readonly string[] = ['legacy', 'copying', 'split'] satisfies RecordStorage[];

/**
 * The tenant's record layout in a snapshot, as `getTenantDb` reads it live (design part-02 2.15):
 * its `tenant.storage_state` row with key `records`, else the row of `storage.defaults`. A
 * snapshot taken before either table existed (migration 0250) holds the old table only: `legacy`.
 */
async function snapshotStorage(
  query: SqlRunner['query'],
  tenantId: string,
): Promise<TenantStorage> {
  const [present] = await query<{ state: boolean; defaults: boolean }>(
    `select to_regclass('tenant.storage_state') is not null as state,
            to_regclass('storage.defaults') is not null as defaults`,
  );
  let value: unknown = null;
  if (present?.state === true) {
    const [row] = await query<{ value: string }>(
      `select s.value from tenant.storage_state s
        where s.tenant_id = $1::uuid and s.key = 'records'`,
      [tenantId],
    );
    value = row?.value ?? null;
  }
  if (value === null && present?.defaults === true) {
    const [row] = await query<{ value: string }>(
      `select d.value from storage.defaults d where d.key = 'records'`,
    );
    value = row?.value ?? null;
  }
  if (value === null) value = 'legacy';
  if (typeof value !== 'string' || !RECORD_STORAGES.includes(value)) {
    throw new Error(`unknown record storage state "${String(value)}" in the snapshot`);
  }
  return Object.freeze({ records: value as RecordStorage });
}

/**
 * The tenant's data in a snapshot: `read(fn)` runs one read-only transaction with
 * `app.tenant_id` set, as `getTenantDb` does, as `erp_admin`, on the admin URL of the tenant's
 * `database_id` (read from the live platform) with `override` applied. Its own pool, at most 2
 * connections per override; `closeSnapshot(override)` ends it.
 */
export function snapshotTenantDb(tenantId: string, override: SnapshotOverride): TenantDb {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('snapshotTenantDb: the tenant id must be a UUID');
  }
  const o = checkedOverride(override);
  assertHostPossible(o);
  return {
    tenantId,
    async read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T> {
      const databaseId = await databaseIdOf(tenantId, 'admin');
      const configured = adminUrls().tenantUrls[databaseId.toLowerCase()];
      if (!configured) {
        throw new SnapshotError(
          'snapshot_no_database',
          `no tenant database "${databaseId}" is configured`,
        );
      }
      const url = withOverride(configured, o);
      try {
        return await readTransaction(poolFor(o, url), tenantId, async (query) =>
          fn({ tenantId, query, storage: await snapshotStorage(query, tenantId) }),
        );
      } catch (error) {
        throw scrubbed(error, url);
      }
    },
  };
}

/**
 * The platform database in a snapshot, read only: each `query` is one read-only transaction as
 * `erp_admin` on the admin platform URL with `override` applied.
 */
export function snapshotPlatformDb(override: SnapshotOverride): SqlRunner {
  const o = checkedOverride(override);
  const url = withOverride(adminUrls().platformUrl, o);
  return {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      try {
        return await readTransaction(poolFor(o, url), null, (query) => query<R>(text, params));
      } catch (error) {
        throw scrubbed(error, url);
      }
    },
  };
}

/** Ends the pools of one override (before its snapshot is removed); safe to call twice. */
export async function closeSnapshot(override: SnapshotOverride): Promise<void> {
  const key = keyOf(checkedOverride(override));
  const byUrl = pools.get(key);
  if (!byUrl) return;
  pools.delete(key);
  await Promise.all([...byUrl.values()].map((sql) => sql.end({ timeout: 5 })));
}
