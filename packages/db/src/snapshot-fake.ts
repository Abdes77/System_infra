// The fake restore source's database work (docs/design/part-38.md §2.3 `fake`, §4.3; track
// TRST1), reachable only as `@erp/db/snapshot-fake`, never from `@erp/db`: the captures
// `erp_rstcap_<epoch ms>_<db tag>` (filled by tools/tenant-restore/capture.ts with pg_dump and
// pg_restore), the run copies `erp_rstrun_<12 hex of the run id>_<db tag>` made from them with
// `create database ... template`, and their removal with `drop database ... with (force)`, as
// the local superuser over the configured local server.
//
// Db tags: `p` for the platform database, `t_<id>` per tenant database id; when two ids name one
// database (the `test` target) one copy serves both and takes the first tag (`p` first). Every
// capture and copy carries a `comment on database` (JSON): the database it copied and the caller's
// tag. A caller sees only the captures and copies of its own tag and of the databases the
// configured URLs of the staff side name (`erp_admin`'s, and `erp_ops`'s for a database only that
// role has one of), so the captures of parallel test files never mix.
//
// Refused (`source_unavailable`) when `APP_ENV` is `production` or a configured URL's host is not
// `localhost`, `127.0.0.1` or `::1`. Every name is checked by a regular expression before it
// reaches SQL, and quoted. No URL is composed here: the superuser connects with options.
import postgres from 'postgres';
import { commandEnv, type Env, loadDbEnv } from './env.ts';
import { JSON_TYPES } from './json-types.ts';
import { LOCAL_SUPERUSER } from './local-superuser.ts';
import { opsAddressed } from './reach.ts';
import { scrubUrlText } from './url-scrub.ts';

export type FakeSnapshotErrorCode = 'source_unavailable' | 'source_failed';

/** A refusal or failure of the fake source; its message names no URL and no password. */
export class FakeSnapshotError extends Error {
  readonly code: FakeSnapshotErrorCode;
  constructor(code: FakeSnapshotErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'FakeSnapshotError';
    this.code = code;
  }
}

/** One database of the configured environment. */
export interface FakeDatabase {
  /** `p` (the platform database, possibly also tenant databases) or `t_<id>`. */
  dbTag: string;
  /** Its name on the local server. */
  source: string;
  /** The database ids it serves: `platform` and/or tenant database ids. */
  ids: string[];
}

export interface FakeCapture {
  name: string;
  dbTag: string;
  source: string;
  takenAt: Date;
}

export interface FakeRunCopy {
  name: string;
  dbTag: string;
  source: string;
  /** The capture it was made from. */
  from: string;
  /** The last 12 hex digits of the run id. */
  run: string;
  createdAt: Date;
}

/** The id of the platform database among the database ids. */
export const PLATFORM_DATABASE_ID = 'platform';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const SOURCE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;
const DATABASE_ID = /^[a-z0-9_]{1,24}$/;
const DB_TAG = /^(?:p|t_[a-z0-9_]{1,24})$/;
const CAPTURE_NAME = /^erp_rstcap_(\d{13})_(p|t_[a-z0-9_]{1,24})$/;
const RUN_NAME = /^erp_rstrun_([0-9a-f]{12})_(p|t_[a-z0-9_]{1,24})$/;
const CALLER_TAG = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$/;
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Marks a comment as one of this module's (`erp_restore`: `capture` or `run`). */
const MARK = 'erp_restore';

interface FakeConfig {
  host: string;
  port: number;
  databases: FakeDatabase[];
}

/** The longest text `describeFailure` answers. */
const FAILURE_TEXT_MAX = 500;

/**
 * A short text naming what went wrong in `error`, never empty: its message; else its code; else
 * the texts of its inner errors (`errors[]` of an `AggregateError`, which Node raises with an empty
 * message when a dual-stack connect fails on every address) and of its `cause`; else its name. Any
 * connection URL and the local superuser's password are replaced, so the text names neither.
 */
export function describeFailure(error: unknown): string {
  const scrub = (text: string): string => scrubUrlText(text, [LOCAL_SUPERUSER.password]);
  const seen = new Set<unknown>();
  const describe = (value: unknown, depth: number): string => {
    if (value === null || value === undefined) return '';
    if (typeof value !== 'object' && typeof value !== 'function') return String(value).trim();
    if (seen.has(value) || depth > 3) return '';
    seen.add(value);
    const v = value as { message?: unknown; code?: unknown; errors?: unknown; cause?: unknown };
    const message = typeof v.message === 'string' ? v.message.trim() : '';
    if (message) return message;
    const inner = [
      ...(Array.isArray(v.errors) ? v.errors : []).map((e) => describe(e, depth + 1)),
      describe(v.cause, depth + 1),
    ].filter((text) => text.length > 0);
    const code = typeof v.code === 'string' || typeof v.code === 'number' ? String(v.code) : '';
    const parts = [...new Set(inner)];
    if (code && !parts.some((text) => text.includes(code))) parts.unshift(code);
    return parts.join('; ');
  };
  let text = scrub(describe(error, 0));
  if (!text) {
    const name = error instanceof Error ? error.name : typeof error;
    text = `${name} without a message`;
  }
  return text.length > FAILURE_TEXT_MAX ? `${text.slice(0, FAILURE_TEXT_MAX - 1)}…` : text;
}

const unavailable = (message: string): FakeSnapshotError =>
  new FakeSnapshotError('source_unavailable', message);
const failed = (message: string, cause?: unknown): FakeSnapshotError =>
  new FakeSnapshotError('source_failed', message, cause === undefined ? undefined : { cause });

function checkTag(tag: unknown): string {
  if (typeof tag !== 'string' || !CALLER_TAG.test(tag)) {
    throw failed('the caller tag is not a short name of letters, digits, "_", "." and "-"');
  }
  return tag;
}

/** The configured environment, checked: local only, never in production. */
function fakeConfig(env: Env = process.env): FakeConfig {
  if (env.APP_ENV === 'production' || env.VERCEL_ENV === 'production') {
    throw unavailable('the fake restore source is refused in production');
  }
  const { platformUrl, tenantUrls } = loadDbEnv('admin', commandEnv(undefined, env));
  // The superuser makes the copies, so the two roles' URLs only say where the databases are; which
  // role reads a copy is asked of its own catalog (snapshot.ts).
  const opsUrls = opsAddressed(env) ? loadDbEnv('ops', commandEnv(undefined, env)).tenantUrls : {};
  const entries: [string, string][] = [
    [PLATFORM_DATABASE_ID, platformUrl],
    ...Object.entries({ ...opsUrls, ...tenantUrls }),
  ];
  let server: { host: string; port: number } | null = null;
  const byName = new Map<string, string[]>();
  for (const [id, url] of entries) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw unavailable(`the URL of database "${id}" is not a connection URL`);
    }
    const host = u.hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1');
    if (!LOCAL_HOSTS.has(host)) {
      throw unavailable('the fake restore source works only against a local database server');
    }
    const port = u.port === '' ? 5432 : Number(u.port);
    if (server && (server.host !== host || server.port !== port)) {
      throw unavailable('the fake restore source needs every database on one local server');
    }
    server = { host, port };
    const name = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (!SOURCE_NAME.test(name)) {
      throw unavailable(`the database of "${id}" has a name the fake source does not take`);
    }
    if (id !== PLATFORM_DATABASE_ID && !DATABASE_ID.test(id)) {
      throw unavailable(`the database id "${id}" is too long for the fake source`);
    }
    const ids = byName.get(name) ?? [];
    ids.push(id);
    byName.set(name, ids);
  }
  if (!server) throw unavailable('no database is configured');
  const databases = [...byName].map(([source, ids]) => ({
    dbTag: ids[0] === PLATFORM_DATABASE_ID ? 'p' : `t_${ids[0]}`,
    source,
    ids,
  }));
  return { ...server, databases };
}

/** The databases of the configured environment, after the checks of the fake source. */
export function fakeSnapshotDatabases(env?: Env): FakeDatabase[] {
  return fakeConfig(env).databases.map((d) => ({ ...d, ids: [...d.ids] }));
}

/** `name` quoted as an identifier; only after a regular expression accepted it. */
const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const literal = (text: string): string => `'${text.replaceAll("'", "''")}'`;

async function asSuperuser<T>(
  config: FakeConfig,
  fn: (sql: ReturnType<typeof postgres>) => Promise<T>,
): Promise<T> {
  const sql = postgres({
    host: config.host,
    port: config.port,
    database: 'postgres',
    username: LOCAL_SUPERUSER.name,
    password: LOCAL_SUPERUSER.password,
    max: 1,
    connect_timeout: 10,
    onnotice: () => {},
    types: JSON_TYPES,
  });
  try {
    return await fn(sql);
  } catch (error) {
    if (error instanceof FakeSnapshotError) throw error;
    throw failed(`the fake restore source failed: ${describeFailure(error)}`, error);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

interface Comment {
  kind: 'capture' | 'run';
  tag: string;
  source: string;
  at: number;
  ready?: boolean;
  from?: string;
  run?: string;
}

function parseComment(text: unknown): Comment | null {
  if (typeof text !== 'string') return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const kind = v[MARK];
  if (kind !== 'capture' && kind !== 'run') return null;
  if (typeof v.tag !== 'string' || typeof v.source !== 'string' || typeof v.at !== 'number') {
    return null;
  }
  return {
    kind,
    tag: v.tag,
    source: v.source,
    at: v.at,
    ready: v.ready === true,
    from: typeof v.from === 'string' ? v.from : undefined,
    run: typeof v.run === 'string' ? v.run : undefined,
  };
}

function commentText(c: Comment): string {
  const { kind, ...rest } = c;
  return JSON.stringify({ [MARK]: kind, ...rest });
}

interface Entry extends Comment {
  name: string;
  dbTag: string;
}

/** The captures and copies of `tag` whose source is a configured database. */
async function entriesOf(
  sql: ReturnType<typeof postgres>,
  config: FakeConfig,
  tag: string,
): Promise<Entry[]> {
  const rows = await sql.unsafe<{ name: string; comment: string | null }[]>(
    `select d.datname::text as name, shobj_description(d.oid, 'pg_database') as comment
       from pg_database d
      where d.datname like 'erp\\_rst%'
      order by d.datname`,
  );
  const sources = new Map(config.databases.map((d) => [d.source, d.dbTag]));
  const out: Entry[] = [];
  for (const row of rows) {
    const m = CAPTURE_NAME.exec(row.name) ?? RUN_NAME.exec(row.name);
    const comment = parseComment(row.comment);
    if (!m || !comment || comment.tag !== tag) continue;
    const dbTag = sources.get(comment.source);
    if (dbTag === undefined || dbTag !== m[2]) continue;
    const isCapture = row.name.startsWith('erp_rstcap_');
    if (isCapture !== (comment.kind === 'capture')) continue;
    out.push({ ...comment, name: row.name, dbTag });
  }
  return out;
}

const toCapture = (e: Entry): FakeCapture => ({
  name: e.name,
  dbTag: e.dbTag,
  source: e.source,
  takenAt: new Date(Number(CAPTURE_NAME.exec(e.name)?.[1])),
});

/** The finished captures of `tag`, oldest first. */
export async function listFakeCaptures(opts: { tag: string; env?: Env }): Promise<FakeCapture[]> {
  const tag = checkTag(opts.tag);
  const config = fakeConfig(opts.env);
  const entries = await asSuperuser(config, (sql) => entriesOf(sql, config, tag));
  return entries
    .filter((e) => e.kind === 'capture' && e.ready)
    .map(toCapture)
    .sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime() || a.name.localeCompare(b.name));
}

/** The run copies of `tag`. */
export async function listFakeRunCopies(opts: { tag: string; env?: Env }): Promise<FakeRunCopy[]> {
  const tag = checkTag(opts.tag);
  const config = fakeConfig(opts.env);
  const entries = await asSuperuser(config, (sql) => entriesOf(sql, config, tag));
  return entries
    .filter((e) => e.kind === 'run')
    .map((e) => ({
      name: e.name,
      dbTag: e.dbTag,
      source: e.source,
      from: e.from ?? '',
      run: e.run ?? '',
      createdAt: new Date(e.at),
    }));
}

/**
 * Everything `tag` left that is older than `olderThan`: run copies made before it, captures
 * taken before it (also unfinished ones). For the source's `sweep`.
 */
export async function listFakeLeftovers(opts: {
  tag: string;
  olderThan: Date;
  env?: Env;
}): Promise<string[]> {
  const tag = checkTag(opts.tag);
  const limit = opts.olderThan.getTime();
  if (!Number.isFinite(limit)) throw failed('olderThan is not a valid time');
  const config = fakeConfig(opts.env);
  const entries = await asSuperuser(config, (sql) => entriesOf(sql, config, tag));
  return entries
    .filter((e) => (e.kind === 'capture' ? toCapture(e).takenAt.getTime() < limit : e.at < limit))
    .map((e) => e.name);
}

/** The owner of a database (quoted later), or a failure. */
async function ownerOf(sql: ReturnType<typeof postgres>, database: string): Promise<string> {
  const [row] = await sql.unsafe<{ owner: string }[]>(
    'select pg_get_userbyid(datdba)::text as owner from pg_database where datname = $1',
    [database],
  );
  if (!row) throw failed(`database "${database}" does not exist`);
  if (!ROLE_NAME.test(row.owner)) throw failed('the owner of the database has an unusual name');
  return row.owner;
}

function captureName(takenAt: Date, dbTag: string): string {
  const ms = takenAt instanceof Date ? takenAt.getTime() : Number.NaN;
  if (!Number.isSafeInteger(ms) || ms < 1e12 || ms >= 1e13) {
    throw failed('takenAt is not a time this source can name');
  }
  const name = `erp_rstcap_${ms}_${dbTag}`;
  if (!CAPTURE_NAME.test(name)) throw failed('not a capture name');
  return name;
}

/**
 * `create database` of a copy, `owner` owning it, without the right to create temporary objects that
 * PostgreSQL gives PUBLIC on every new database (migration 0095 takes it away in the source, but a copy
 * has the rights of a new one): with it the staff roles are refused there (`may-create`).
 */
async function createCopy(
  sql: postgres.Sql,
  name: string,
  owner: string,
  template: string,
): Promise<void> {
  await sql.unsafe(`create database ${ident(name)} owner ${ident(owner)} template ${template}`);
  await sql.unsafe(`revoke temporary on database ${ident(name)} from public`);
}

/**
 * Creates the empty capture database of `dbTag` taken at `takenAt` (from `template0`, with the
 * owner of its source), marked unfinished: `finishFakeCapture` marks it done once it is filled.
 * Answers its name.
 */
export async function createFakeCapture(opts: {
  tag: string;
  dbTag: string;
  takenAt: Date;
  env?: Env;
}): Promise<string> {
  const tag = checkTag(opts.tag);
  if (typeof opts.dbTag !== 'string' || !DB_TAG.test(opts.dbTag)) throw failed('not a db tag');
  const name = captureName(opts.takenAt, opts.dbTag);
  const config = fakeConfig(opts.env);
  const db = config.databases.find((d) => d.dbTag === opts.dbTag);
  if (!db) throw unavailable(`no configured database has the tag "${opts.dbTag}"`);
  return asSuperuser(config, async (sql) => {
    const owner = await ownerOf(sql, db.source);
    await createCopy(sql, name, owner, 'template0');
    try {
      const comment: Comment = {
        kind: 'capture',
        tag,
        source: db.source,
        at: opts.takenAt.getTime(),
        ready: false,
      };
      await sql.unsafe(`comment on database ${ident(name)} is ${literal(commentText(comment))}`);
    } catch (error) {
      await sql.unsafe(`drop database if exists ${ident(name)} with (force)`);
      throw error;
    }
    return name;
  });
}

/** Marks a capture of `tag` that `createFakeCapture` made as filled; `open` takes only those. */
export async function finishFakeCapture(name: string, opts: { tag: string; env?: Env }) {
  const tag = checkTag(opts.tag);
  if (typeof name !== 'string' || !CAPTURE_NAME.test(name)) throw failed('not a capture name');
  const config = fakeConfig(opts.env);
  await asSuperuser(config, async (sql) => {
    const entry = (await entriesOf(sql, config, tag)).find((e) => e.name === name);
    if (!entry) throw failed(`no capture "${name}" of this tag`);
    const comment: Comment = { ...entry, ready: true };
    await sql.unsafe(`comment on database ${ident(name)} is ${literal(commentText(comment))}`);
  });
}

/**
 * A second capture of the same source made from a finished one with `create database ...
 * template` (no pg_dump), named and commented as taken at `takenAt`. For tests that need two
 * moments.
 */
export async function copyFakeCapture(opts: {
  tag: string;
  from: string;
  takenAt: Date;
  env?: Env;
}): Promise<string> {
  const tag = checkTag(opts.tag);
  const m = typeof opts.from === 'string' ? CAPTURE_NAME.exec(opts.from) : null;
  if (!m?.[2]) throw failed('not a capture name');
  const name = captureName(opts.takenAt, m[2]);
  const config = fakeConfig(opts.env);
  return asSuperuser(config, async (sql) => {
    const from = (await entriesOf(sql, config, tag)).find((e) => e.name === opts.from);
    if (!from?.ready) throw failed(`no finished capture "${opts.from}" of this tag`);
    const owner = await ownerOf(sql, from.name);
    await createCopy(sql, name, owner, ident(from.name));
    const comment: Comment = {
      kind: 'capture',
      tag,
      source: from.source,
      at: opts.takenAt.getTime(),
      ready: true,
    };
    await sql.unsafe(`comment on database ${ident(name)} is ${literal(commentText(comment))}`);
    return name;
  });
}

/**
 * Makes the run's copy of each capture: `erp_rstrun_<last 12 hex of runId>_<db tag>`, created
 * with `template <capture>`. A copy of this run and tag that already exists is kept (open is
 * repeatable). Answers, per capture, its db tag and the copy's name.
 */
export async function openFakeSnapshot(opts: {
  tag: string;
  runId: string;
  captures: readonly string[];
  env?: Env;
}): Promise<{ dbTag: string; capture: string; database: string }[]> {
  const tag = checkTag(opts.tag);
  if (typeof opts.runId !== 'string' || !UUID.test(opts.runId)) {
    throw failed('the run id must be a UUID');
  }
  const run = opts.runId.replaceAll('-', '').toLowerCase().slice(-12);
  const wanted = [...opts.captures].map((capture) => {
    const m = typeof capture === 'string' ? CAPTURE_NAME.exec(capture) : null;
    if (!m?.[2]) throw failed('not a capture name');
    const database = `erp_rstrun_${run}_${m[2]}`;
    if (!RUN_NAME.test(database)) throw failed('not a run copy name');
    return { dbTag: m[2], capture, database };
  });
  if (new Set(wanted.map((w) => w.dbTag)).size !== wanted.length) {
    throw failed('two captures of one database');
  }
  const config = fakeConfig(opts.env);
  return asSuperuser(config, async (sql) => {
    const entries = await entriesOf(sql, config, tag);
    const existing = await sql.unsafe<{ name: string }[]>(
      'select datname::text as name from pg_database where datname = any($1::text[])',
      [wanted.map((w) => w.database)],
    );
    const exists = new Set(existing.map((r) => r.name));
    for (const w of wanted) {
      const from = entries.find((e) => e.name === w.capture);
      if (from?.kind !== 'capture' || !from.ready) {
        throw unavailable(`no finished capture "${w.capture}" of this tag`);
      }
      if (exists.has(w.database)) {
        const mine = entries.find((e) => e.name === w.database);
        if (!mine || mine.run !== run || mine.from !== w.capture) {
          throw failed(`the copy "${w.database}" exists and is not this run's`);
        }
        continue;
      }
      const owner = await ownerOf(sql, from.name);
      await createCopy(sql, w.database, owner, ident(from.name));
      const comment: Comment = {
        kind: 'run',
        tag,
        source: from.source,
        at: Date.now(),
        from: from.name,
        run,
      };
      await sql.unsafe(
        `comment on database ${ident(w.database)} is ${literal(commentText(comment))}`,
      );
    }
    return wanted;
  });
}

/**
 * Drops captures and run copies of `tag` (`with (force)`); a name that does not exist is skipped.
 * Every name is checked before any connection; a name of another tag or source is refused.
 * Answers how many were dropped.
 */
export async function dropFakeDatabases(
  names: readonly string[],
  opts: { tag: string; env?: Env },
): Promise<number> {
  const tag = checkTag(opts.tag);
  if (!Array.isArray(names)) throw failed('names must be a list');
  for (const name of names) {
    if (typeof name !== 'string' || !(CAPTURE_NAME.test(name) || RUN_NAME.test(name))) {
      throw failed('not the name of a capture or a run copy');
    }
  }
  const config = fakeConfig(opts.env);
  if (names.length === 0) return 0;
  return asSuperuser(config, async (sql) => {
    const mine = new Set((await entriesOf(sql, config, tag)).map((e) => e.name));
    const existing = await sql.unsafe<{ name: string }[]>(
      'select datname::text as name from pg_database where datname = any($1::text[])',
      [[...names]],
    );
    let dropped = 0;
    for (const { name } of existing) {
      if (!mine.has(name)) throw failed(`"${name}" is not a database of this tag`);
    }
    for (const { name } of existing) {
      await sql.unsafe(`drop database if exists ${ident(name)} with (force)`);
      dropped += 1;
    }
    return dropped;
  });
}

/**
 * The PG* variables that connect a client program (pg_dump, pg_restore) as the local superuser
 * to a configured database or a capture: the connection never goes in an argument, and no URL
 * leaves this package.
 */
export function fakeServerPgEnv(database: string, env?: Env): Record<string, string> {
  const config = fakeConfig(env);
  const known =
    config.databases.some((d) => d.source === database) ||
    (typeof database === 'string' && CAPTURE_NAME.test(database));
  if (!known) throw failed('not a configured database or a capture');
  return {
    PGHOST: config.host,
    PGPORT: String(config.port),
    PGUSER: LOCAL_SUPERUSER.name,
    PGPASSWORD: LOCAL_SUPERUSER.password,
    PGDATABASE: database,
  };
}
