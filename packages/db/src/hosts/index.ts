// Where a tenant database is made and removed (docs/design/part-30.md 2.10, stage 2): one adapter
// per kind of host, all with the same interface. Internal owner code: `pnpm db:create` calls it,
// and nothing here is exported from the package.
//
// No error of these files holds a URL, a password or a key: it is a fixed sentence with an
// SQLSTATE or HTTP status at most, and it has no `cause`. What the caller's own `saveRef` throws
// passes through unchanged.
import type { Sql } from 'postgres';
import type { DatabaseHost, DatabaseKind } from '../contract.ts';
import type { Env } from '../env.ts';
import { isPostgresError } from '../pg-error.ts';
import { localHost } from './local.ts';
import { neonHost } from './neon.ts';
import { postgresHost } from './postgres.ts';

/** A host's name, as the registry stores it. */
export type HostKind = DatabaseHost;

/** Ids and names at the host only, never a URL or a password. */
export type ProviderRef = Record<string, string>;

export interface CreateInput {
  id: string;
  kind: Exclude<DatabaseKind, 'restore'>;
  region: string;
  /** What an earlier run stored; empty at the first run. */
  providerRef: ProviderRef;
  /** Stores a reference the moment the host has answered, before anything else can fail. */
  saveRef(ref: ProviderRef): Promise<void>;
}

export interface HostDatabase {
  /** The direct URL of the owner role; a secret. */
  ownerUrl: string;
  poolerHost: string | null;
  providerRef: ProviderRef;
}

/** Not named `DatabaseHost`: that is the host's name in the registry (docs/DECISIONS.md). */
export interface HostAdapter {
  readonly host: HostKind;
  /** Throws before anything is made when the host cannot serve the region. */
  checkRegion(region: string): void;
  /** Safe to repeat: what exists is used. */
  create(input: CreateInput): Promise<HostDatabase>;
  /**
   * The database `remove` would drop, by the stored reference or its exact name, once its owner can
   * connect; null when the host shows none. Host `neon` shows a key of another account no project
   * either, so null for a stored `projectId` is no proof that it is gone. Makes and changes nothing.
   * A host that removes nothing has none.
   */
  find?(input: {
    id: string;
    providerRef: ProviderRef;
  }): Promise<Omit<HostDatabase, 'poolerHost'> | null>;
  /**
   * A database that is gone already counts as removed, so the caller asks `find` first. Host `neon`
   * awaits `beforeDelete` with the project's id directly before it asks for the deletion.
   */
  remove(input: {
    id: string;
    providerRef: ProviderRef;
    beforeDelete?: (projectId: string) => Promise<void>;
  }): Promise<void>;
}

export type HostErrorCode =
  | 'config'
  | 'region'
  | 'name'
  | 'owner_url'
  | 'not_empty'
  | 'mismatch'
  | 'not_removable'
  | 'failed';

export class HostError extends Error {
  readonly code: HostErrorCode;
  /** The HTTP status a host's API answered. */
  readonly status?: number;
  readonly sqlstate?: string;
  constructor(
    code: HostErrorCode,
    sentence: string,
    detail: { status?: number; sqlstate?: string } = {},
  ) {
    const { status, sqlstate } = detail;
    const notes = [
      status !== undefined && `HTTP status ${status}`,
      sqlstate !== undefined && `SQLSTATE ${sqlstate}`,
    ].filter(Boolean);
    super(sentence + (notes.length > 0 ? ` (${notes.join(', ')})` : ''));
    this.name = 'HostError';
    this.code = code;
    this.status = status;
    this.sqlstate = sqlstate;
  }
}

export interface HostOptions {
  /** Default: the process environment. */
  env?: Env;
  /** Host `postgres`: the owner URL of the database made by hand. */
  ownerUrl?: string;
  /** Host `neon`, for tests: `globalThis.fetch` by default. */
  fetch?: typeof fetch;
  /** Host `neon`: awaited before each call; what it throws passes through unchanged. */
  beforeCall?: () => Promise<void>;
  /** Host `neon`, for tests: the pause between two tries. */
  sleep?: (ms: number) => Promise<void>;
  /** Host `neon`: how long it waits for a project, a list or a delete (default 120 s). */
  readyTimeoutMs?: number;
  /** Host `neon`: the restore history of a new project (default 30 days). */
  historySeconds?: number;
}

/** The id of a tenant database: the one rule, also of `pnpm db:databases`. */
export const DATABASE_ID = /^[a-z][a-z0-9_]{0,30}$/;

/** Throws `name` for an id that must not reach a name; the sentence does not repeat the id. */
export function checkDatabaseId(id: string): void {
  if (!DATABASE_ID.test(id)) {
    throw new HostError(
      'name',
      'a database id is 1 to 31 lower case letters, digits and "_", and starts with a letter',
    );
  }
}

export const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1']);

/** The host of a URL in lower case, an IPv6 address without its brackets. */
export const plainHost = (url: URL): string =>
  url.hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');

/**
 * Runs `fn` on `sql` and closes it. An error of the driver, which may hold a statement or an
 * address, becomes `failed` with its SQLSTATE.
 */
export async function onConnection<T>(sql: Sql, fn: (sql: Sql) => Promise<T>): Promise<T> {
  try {
    return await fn(sql);
  } catch (error) {
    if (error instanceof HostError) throw error;
    if (isPostgresError(error)) {
      throw new HostError('failed', 'the database server refused a statement or the login', {
        sqlstate: error.code,
      });
    }
    throw new HostError(
      'failed',
      'the database server could not be reached, or its certificate was not accepted',
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** The adapter of one kind of host. Reads and checks its options at the first call, not here. */
export function hostFor(host: HostKind, options: HostOptions = {}): HostAdapter {
  switch (host) {
    case 'local':
      return localHost(options);
    case 'postgres':
      return postgresHost(options);
    case 'neon':
      return neonHost(options);
  }
}
