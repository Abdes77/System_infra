// Shared by the tests of `createDatabase`, `removeDatabase` and `pnpm db:create` (TS6BS10): a
// platform database of the file's own with its variables and key ring, one Neon stand-in, hosts
// that answer something else, and logins. A file's ids are `ts6b_<unix seconds>_<hex>`, so its
// databases of the host `local` are `erp_db_ts6b_…`; those of the host `postgres` come from
// `createEmpty` (../migrate/databases.ts). `openScene` drops what a killed run left over an hour
// ago, `close` drops what the file made. No `erp_*` role is made, changed or dropped here.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import postgres from 'postgres';
import { expect } from 'vitest';
import { startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import {
  type CreateDatabaseOptions,
  createDatabase,
  type RemoveDatabaseOptions,
  removeDatabase,
} from '../../src/create.ts';
import { type Env, localDbEnv } from '../../src/env.ts';
import {
  type CreateInput,
  type HostAdapter,
  type HostDatabase,
  type HostOptions,
  hostFor,
} from '../../src/hosts/index.ts';
import { connect } from '../../src/migrate.ts';
import { openCredential, setDatabase } from '../../src/registry-write.ts';
import { loadKeyRings, type RingKey } from '../../src/seal.ts';
import { LOCAL_SUPERUSER } from '../../src/testing.ts';
import { createEmpty, dropAll, dropStale, newRing } from '../migrate/databases.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  superuserSql,
} from '../registry/scratch.ts';

export const NEON_KEY = 'neon-mock-key-SECRET';

const LOCAL_DATABASE = /^erp_db_ts6b_([0-9]{1,12})_[0-9a-f]+$/;

/** An id no other test uses: `ts6b_<unix seconds>_<hex>`. */
export const newDatabaseId = (): string =>
  `ts6b_${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;

const databaseNames = (): string[] =>
  superuserSql('select datname from pg_database').split('\n').filter(Boolean);

/** Drops the databases of the host `local` that a killed run left behind over an hour ago. */
function dropStaleLocal(): void {
  const before = Date.now() / 1000 - 3600;
  dropAll(
    databaseNames().filter((name) => {
      const at = LOCAL_DATABASE.exec(name)?.[1];
      return at !== undefined && Number(at) < before;
    }),
  );
}

/** A URL of the local superuser to the database `name`; `host` is another name of this server. */
export function superuserUrl(name: string, host?: string): string {
  const { name: user, password } = LOCAL_SUPERUSER;
  const url = platformUrlFor('migrator', name, { name: user, password });
  if (host !== undefined) url.hostname = host;
  return url.href;
}

/** Runs `fn` on a connection to `url` and closes it. */
export async function on<T>(url: string, fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Whom `url` logs in as and where, as `<user>@<database>`. */
export const login = (url: string): Promise<string> =>
  on(url, async (sql) => {
    const [row] = await sql`select current_user::text as name, current_database()::text as db`;
    return `${row?.name}@${row?.db}`;
  });

export interface Scene {
  /** The file's platform database; also its tenant database `main`. */
  platform: string;
  /** Its variables, with the key ring and the key and address of the stand-in. */
  env: Env;
  keys: RingKey[];
  /** The migrator's connection to it. */
  sql: postgres.Sql;
  neon: Awaited<ReturnType<typeof startNeonMock>>;
  /** A new id; its database of the host `local` is dropped by `close`. */
  id(): string;
  /** A new empty database for the host `postgres`; `close` drops it. */
  empty(): string;
  create(
    opts: Partial<CreateDatabaseOptions> & { id: string },
    deps?: Parameters<typeof createDatabase>[1],
  ): ReturnType<typeof createDatabase>;
  /** Takes `id` out of use: `disabled`, then `retired`. */
  retire(id: string): Promise<void>;
  /** `removeDatabase` with the confirmation given. */
  remove(
    opts: Partial<RemoveDatabaseOptions> & { id: string },
    deps?: Parameters<typeof removeDatabase>[1],
  ): ReturnType<typeof removeDatabase>;
  /** The registry row without its times; undefined without one. */
  row(id: string): Promise<Record<string, unknown> | undefined>;
  /** The opened credentials by role. */
  urls(id: string): Promise<Record<string, string>>;
  /** Expects no URL, password or key in any of `values` (texts and errors, whole). */
  expectClean(...values: unknown[]): void;
  close(): Promise<void>;
}

/** `prefix` as `createScratch` wants it: `erp_ts6a_<letters>_`. */
export async function openScene(prefix: string): Promise<Scene> {
  dropStale();
  dropStaleLocal();
  const platform = await createScratch(prefix);
  const neon = await startNeonMock({ port: 0, apiKey: NEON_KEY });
  const ring = newRing();
  // Its key has the same name as the other ring's, as an operator's will have.
  const queueRing = newRing();
  const env = envFor(platform);
  // One tenant database only, and nothing of the machine that would change a run.
  for (const name of Object.keys(env)) {
    if (/TENANT_DATABASE_URL_/.test(name) || name === 'STANDBY_URLS') delete env[name];
  }
  Object.assign(env, {
    DATABASE_SECRET_KEYS: ring.text,
    DATABASE_DISPATCH_SECRET_KEYS: queueRing.text,
    NEON_API_KEY: NEON_KEY,
    NEON_API_URL: neon.apiUrl,
  });
  const sql = connect(platformUrlFor('migrator', platform).href);
  const ids: string[] = [];
  const empties: string[] = [];
  const secrets = [
    ...Object.values(localDbEnv('dev')).map((url) => new URL(url ?? '').password),
    LOCAL_SUPERUSER.password,
    ring.text.slice(ring.text.indexOf(':') + 1),
    queueRing.text.slice(queueRing.text.indexOf(':') + 1),
    NEON_KEY,
  ];
  return {
    platform,
    env,
    keys: ring.keys,
    sql,
    neon,
    id() {
      const id = newDatabaseId();
      ids.push(id);
      return id;
    },
    empty() {
      const name = createEmpty();
      empties.push(name);
      return name;
    },
    create: (opts, deps) =>
      createDatabase({ kind: 'dedicated', region: 'eu', host: 'local', env, ...opts }, deps),
    async retire(id) {
      await setDatabase(sql, { id, state: 'disabled' });
      await setDatabase(sql, { id, state: 'retired' });
    },
    remove: (opts, deps) => removeDatabase({ confirm: opts.id, env, ...opts }, deps),
    async row(id) {
      const [row] = await sql.unsafe(
        `select kind, region, host, state, accepts_new, note, provider_ref
           from platform.databases where id = $1`,
        [id],
      );
      return row ? { ...row } : undefined;
    },
    async urls(id) {
      const rows = await sql.unsafe(
        'select role from platform.database_credentials where database_id = $1 order by role',
        [id],
      );
      const out: Record<string, string> = {};
      for (const { role } of rows) {
        out[role] = (await openCredential(sql, { id, role }, loadKeyRings(env))) ?? '';
      }
      return out;
    },
    expectClean(...values) {
      const text = values
        .map((v) => (typeof v === 'string' ? v : inspect(v, { depth: 6, showHidden: true })))
        .join('\n');
      // The secrets themselves are never the message of a failed assertion.
      expect(secrets.filter((secret) => text.includes(secret)).length).toBe(0);
      expect(text).not.toMatch(/postgres(ql)?:\/\//);
      expect(text).not.toMatch(/\bv1\.k\d\./);
    },
    async close() {
      try {
        await neon.close();
      } finally {
        await sql.end({ timeout: 5 });
        dropAll([...ids.map((id) => `erp_db_${id}`), ...empties]);
        dropScratch(platform);
      }
    },
  };
}

/** The databases on the server whose names `pattern` matches. */
export const databasesLike = (pattern: RegExp): string[] =>
  databaseNames().filter((name) => pattern.test(name));

/** `hostFor` whose adapter creates through `create`, which gets the real adapter's own. */
export function hostWith(
  create: (input: CreateInput, real: HostAdapter) => Promise<HostDatabase>,
  options: HostOptions = {},
): typeof hostFor {
  return (host, given) => {
    const real = hostFor(host, { ...given, ...options });
    return { ...real, create: (input) => create(input, real) };
  };
}

/** A host that answers `ownerUrl` and, like Neon, a pooler of another name. */
export const hostAnswering = (ownerUrl: string, poolerHost: string | null = null): typeof hostFor =>
  hostWith(async ({ saveRef }) => {
    const providerRef = { database: new URL(ownerUrl).pathname.slice(1) };
    await saveRef(providerRef);
    return { ownerUrl, poolerHost, providerRef };
  });
