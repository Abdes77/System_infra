// pnpm db:databases list [--target <t>]
// pnpm db:databases add --id <id> --kind <kind> --region <region> --host <host> [--note <text>]
// pnpm db:databases set --id <id> [--accepts-new true|false] [--state <state>] [--max-tenants <n>]
//                       [--max-bytes <n>] [--host <host>] [--provider-ref <json object>]
// pnpm db:databases set-credential --id <id> --role <role>      (the URL is read from standard input)
// pnpm db:databases reseal
// pnpm db:databases sleep on|off [--id <id>]                    (docs/design/part-30.md 2.15, TS6CS09b)
// The operator's view of the registry of tenant databases (docs/design/part-30.md 2.11, TS6AS08), as
// the migrator on the environment's platform database (or `--target <t>`, as `pnpm db:storage`).
// No command prints a URL, a password, a sealed value or a key: every error message here is fixed
// text (it names ids, roles and key ids only), and any other error is scrubbed before it is shown.
// The functions are exported for the tests and for TS6B's `db:create`. Exits 0 on success, 1 with
// one line on any refusal or error.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commandEnv, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect, readDatabaseIdentity } from '../../packages/db/src/migrate.ts';
import {
  credentialAad,
  loadSecretKeys,
  openSecret,
  sealSecret,
} from '../../packages/db/src/seal.ts';
import { passwordsOf, scrubUrlText } from '../../packages/db/src/url-scrub.ts';
import {
  parseSleepNote,
  parseSleepSwitch,
  SLEEP_SWITCH_CURSOR,
  sleepAllowed,
  sleepCursor,
  sleepsNow,
} from '../../packages/jobs/src/sleep.ts';

const ID = /^[a-z][a-z0-9_]{0,30}$/;
const ROLE = /^[a-z]{2,16}$/;
const REGION = /^[a-z][a-z0-9-]{1,15}$/;
const KINDS = ['shared', 'dedicated', 'restore'];
const HOSTS = ['neon', 'postgres', 'local'];
const STATES = ['preparing', 'active', 'draining', 'disabled', 'retired'];
const MAX_INT = 2147483647n;
const MAX_BIGINT = 9223372036854775807n;
const MAX_STDIN_BYTES = 8192;
const USAGE =
  'usage: pnpm db:databases list | add --id <id> --kind <kind> --region <region> --host <host> [--note <text>] | set --id <id> [--accepts-new true|false] [--state <state>] [--max-tenants <n>] [--max-bytes <n>] [--host <host>] [--provider-ref <json>] | set-credential --id <id> --role <role> (URL on standard input) | reseal | sleep on|off [--id <id>] [--target <t>]';

/** A refusal with a fixed sentence; never holds a value the operator typed. */
export class DatabasesError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DatabasesError';
  }
}

const OPTIONS = {
  target: { type: 'string' },
  id: { type: 'string' },
  kind: { type: 'string' },
  region: { type: 'string' },
  host: { type: 'string' },
  note: { type: 'string' },
  'accepts-new': { type: 'string' },
  state: { type: 'string' },
  'max-tenants': { type: 'string' },
  'max-bytes': { type: 'string' },
  'provider-ref': { type: 'string' },
  role: { type: 'string' },
};

// Per command: the options it requires and the further ones it accepts (besides --target), and the
// words of which it takes one.
const COMMANDS = {
  list: { required: [], optional: [] },
  add: { required: ['id', 'kind', 'region', 'host'], optional: ['note'] },
  set: {
    required: ['id'],
    optional: ['accepts-new', 'state', 'max-tenants', 'max-bytes', 'host', 'provider-ref'],
  },
  'set-credential': { required: ['id', 'role'], optional: [] },
  reseal: { required: [], optional: [] },
  sleep: { required: [], optional: ['id'], words: ['on', 'off'] },
};

/** A positive whole number up to `max`, as a decimal string, else a refusal naming `flag`. */
function wholeNumber(flag, text, max) {
  if (!/^[1-9][0-9]{0,18}$/.test(text) || BigInt(text) > max) {
    throw new DatabasesError(`--${flag} is not a whole number from 1 to ${max}`);
  }
  return text;
}

/**
 * Reads the command line. Returns `{ command, target, ...options }` (`id`, `kind`, `region`,
 * `host`, `note`, `role`, `state`, `acceptsNew` (boolean), `maxTenants` and `maxBytes` (decimal
 * strings), `providerRef` (an object), `word` (`on` or `off` of `sleep`)). Throws `DatabasesError` with a fixed sentence on an
 * unknown command or option, a missing or malformed value, or a database URL given as an
 * argument (the URL of `set-credential` is read from standard input only); no sentence repeats
 * what was typed.
 */
export function parseDatabasesArgs(argv) {
  if (argv.some((a) => /postgres(ql)?:\/\//i.test(a) || /:\/\/[^\s/@]*:[^\s/@]*@/.test(a))) {
    throw new DatabasesError(
      'a database URL was given as an argument; set-credential reads it from standard input',
    );
  }
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    throw new DatabasesError(`the command line is not valid: ${e?.code ?? 'unknown'}; ${USAGE}`);
  }
  const { values, positionals } = parsed;
  const target = targetFromArgs(argv);
  const [command, ...rest] = positionals;
  if (command === undefined) throw new DatabasesError(USAGE);
  const shape = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  if (!shape) throw new DatabasesError(`unknown command; ${USAGE}`);
  const word = shape.words ? rest.shift() : undefined;
  if (shape.words && !shape.words.includes(word)) {
    throw new DatabasesError(`${command} needs ${shape.words.join(' or ')}`);
  }
  if (rest.length > 0) throw new DatabasesError(`unexpected extra argument; ${USAGE}`);
  const allowed = new Set(['target', ...shape.required, ...shape.optional]);
  for (const name of Object.keys(values)) {
    if (!allowed.has(name)) throw new DatabasesError(`${command} does not take --${name}`);
  }
  for (const name of shape.required) {
    if (values[name] === undefined || values[name] === '') {
      throw new DatabasesError(`${command} needs --${name}`);
    }
  }
  const out = { command, target, ...(word && { word }) };
  if (values.id !== undefined) {
    if (!ID.test(values.id)) {
      throw new DatabasesError(
        '--id must be lower-case letters, digits and underscores, starting with a letter, at most 31 characters',
      );
    }
    out.id = values.id;
  }
  if (values.kind !== undefined) {
    if (!KINDS.includes(values.kind)) {
      throw new DatabasesError(`--kind must be one of ${KINDS.join(', ')}`);
    }
    out.kind = values.kind;
  }
  if (values.region !== undefined) {
    if (!REGION.test(values.region)) {
      throw new DatabasesError('--region must be lower-case letters, digits and hyphens');
    }
    out.region = values.region;
  }
  if (values.host !== undefined) {
    if (!HOSTS.includes(values.host)) {
      throw new DatabasesError(`--host must be one of ${HOSTS.join(', ')}`);
    }
    out.host = values.host;
  }
  if (values.note !== undefined) out.note = values.note;
  if (values.role !== undefined) {
    if (!ROLE.test(values.role)) {
      throw new DatabasesError('--role must be 2 to 16 lower-case letters');
    }
    out.role = values.role;
  }
  if (values.state !== undefined) {
    if (!STATES.includes(values.state)) {
      throw new DatabasesError(`--state must be one of ${STATES.join(', ')}`);
    }
    out.state = values.state;
  }
  if (values['accepts-new'] !== undefined) {
    if (values['accepts-new'] !== 'true' && values['accepts-new'] !== 'false') {
      throw new DatabasesError('--accepts-new must be true or false');
    }
    out.acceptsNew = values['accepts-new'] === 'true';
  }
  if (values['max-tenants'] !== undefined) {
    out.maxTenants = wholeNumber('max-tenants', values['max-tenants'], MAX_INT);
  }
  if (values['max-bytes'] !== undefined) {
    out.maxBytes = wholeNumber('max-bytes', values['max-bytes'], MAX_BIGINT);
  }
  if (values['provider-ref'] !== undefined) {
    let value;
    try {
      value = JSON.parse(values['provider-ref']);
    } catch {
      throw new DatabasesError('--provider-ref is not valid JSON');
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new DatabasesError('--provider-ref must be a JSON object');
    }
    out.providerRef = value;
  }
  if (command === 'set') {
    const changes = ['acceptsNew', 'state', 'maxTenants', 'maxBytes', 'host', 'providerRef'];
    if (!changes.some((name) => out[name] !== undefined)) {
      throw new DatabasesError('set needs at least one option besides --id');
    }
  }
  return out;
}

/** The cursor `name` of the platform, or null. */
async function readCursor(sql, name) {
  const [row] = await sql.unsafe('select platform_api.job_cursor_get($1) as cursor', [name]);
  return row?.cursor ?? null;
}

/**
 * What `list` says about the sleep of a row: `off`, `on`, or `asleep until <time>` by the note of
 * the client worker; undefined for a database that is not dedicated, which never sleeps.
 */
function sleepOf(row, allowed, now) {
  if (row.kind !== 'dedicated') return undefined;
  const database = { id: String(row.id), kind: row.kind, touchedAt: row.touched_at };
  if (!sleepAllowed(database, allowed)) return 'off';
  const note = parseSleepNote(row.note);
  if (!sleepsNow(database, allowed, note, now)) return 'on';
  return `asleep until ${new Date(note.until).toISOString()}`;
}

/** Every registry row, retired ones included, with the role names of its credentials. */
export async function listDatabaseRows(sql) {
  const allowed = parseSleepSwitch(await readCursor(sql, SLEEP_SWITCH_CURSOR));
  const now = Date.now();
  const rows = await sql.unsafe(
    `select d.id, d.kind, d.host, d.region, d.state, d.accepts_new, d.touched_at,
            (select j.cursor from platform.job_cursors j where j.name = $1 || d.id) as note,
            d.max_tenants::text as max_tenants, d.max_bytes::text as max_bytes,
            coalesce((select string_agg(c.role, ',' order by c.role)
                        from platform.database_credentials c where c.database_id = d.id), '') as roles
       from platform.databases d
      order by d.id`,
    [sleepCursor('worker', '')],
  );
  return rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    host: String(r.host),
    region: String(r.region),
    state: String(r.state),
    acceptsNew: r.accepts_new === true,
    maxTenants: String(r.max_tenants),
    maxBytes: String(r.max_bytes),
    roles: String(r.roles) === '' ? [] : String(r.roles).split(','),
    sleep: sleepOf(r, allowed, now),
  }));
}

/**
 * One line per row: id, kind, host, region, state, accepting, limits, credential role names, and
 * for a dedicated database its sleep.
 */
export function formatDatabaseList(rows) {
  return rows.map((r) => {
    const parts = [
      r.id,
      `kind=${r.kind}`,
      `host=${r.host}`,
      `region=${r.region}`,
      `state=${r.state}`,
      `accepting=${r.acceptsNew ? 'yes' : 'no'}`,
      `max_tenants=${r.maxTenants}`,
      `max_bytes=${r.maxBytes}`,
      `credentials=${r.roles.length > 0 ? r.roles.join(',') : '-'}`,
      ...(r.sleep === undefined ? [] : [`sleep=${r.sleep}`]),
    ];
    return r.state === 'retired' ? `${parts.join(' ')} (retired)` : parts.join(' ');
  });
}

/**
 * Registers a database: state `preparing`, not accepting new tenants (a database takes tenants
 * only after it has been migrated and `set` has opened it). Returns the id.
 */
export async function addDatabase(sql, args) {
  try {
    await sql.unsafe(
      `insert into platform.databases (id, region, note, kind, host, state, accepts_new)
       values ($1, $2, $3, $4, $5, 'preparing', false)`,
      [args.id, args.region, args.note ?? null, args.kind, args.host],
    );
  } catch (e) {
    if (e?.code === '23505') throw new DatabasesError(`database ${args.id} is already registered`);
    throw e;
  }
  return args.id;
}

/** The URL the environment names for `id` as the migrator, else undefined. */
function environmentUrlOf(id, vars) {
  const { tenantUrls } = loadDbEnv('migrator', vars);
  return Object.hasOwn(tenantUrls, id) ? tenantUrls[id] : undefined;
}

/**
 * The migrator's URL of `id`: the environment's, else the opened sealed `migrator` credential of
 * the registry (read directly: the migrator owns the table). Pushes the password onto `secrets`.
 */
async function migratorUrl(sql, id, vars, keys, secrets) {
  let url = environmentUrlOf(id, vars);
  if (url === undefined) {
    const [row] = await sql.unsafe(
      `select sealed from platform.database_credentials where database_id = $1 and role = 'migrator'`,
      [id],
    );
    if (!row) {
      throw new DatabasesError(
        `database ${id} has no environment URL and no migrator credential, so it cannot be checked`,
      );
    }
    if (keys.length === 0) throw new DatabasesError('DATABASE_SECRET_KEYS is not set');
    try {
      url = openSecret(String(row.sealed), credentialAad(id, 'migrator'), keys);
    } catch {
      throw new DatabasesError(`the migrator credential of ${id} does not open with the keys`);
    }
  }
  rememberPasswords(url, secrets);
  return url;
}

/** Adds the password of `url`, as written and decoded, to `secrets` (the rule of url-scrub.ts). */
function rememberPasswords(url, secrets) {
  secrets.push(...passwordsOf(url));
}

/**
 * The gate of `--state active` and `--accepts-new true` (design 2.11): the database, reached as
 * the migrator, must hold `hosting.settings.database_id` equal to `id` and no pending tenant
 * migration of this build. Throws `DatabasesError` with the reason otherwise.
 */
export async function requireMigrated(sql, id, vars, keys, secrets = []) {
  const url = await migratorUrl(sql, id, vars, keys, secrets);
  let identity;
  const tenantSql = connect(url);
  try {
    identity = await readDatabaseIdentity(tenantSql);
  } catch (e) {
    const code = typeof e?.code === 'string' ? ` (${e.code})` : '';
    throw new DatabasesError(`database ${id} cannot be read as the migrator${code}`);
  } finally {
    await tenantSql.end({ timeout: 5 });
  }
  if (identity.databaseId === null) {
    throw new DatabasesError(
      `database ${id} holds no id of its own yet; migrate it with its environment URL first`,
    );
  }
  if (identity.databaseId !== id) {
    throw new DatabasesError(
      `the database reached for ${id} says it is ${identity.databaseId}; migrate it under its own id first`,
    );
  }
  if (identity.pendingTenantMigrations.length > 0) {
    throw new DatabasesError(
      `database ${id} has ${identity.pendingTenantMigrations.length} pending tenant migration(s); migrate it with its environment URL first`,
    );
  }
}

/**
 * Changes the given columns of one row (`updated_at` set). `--state active` and `--accepts-new
 * true` first pass `requireMigrated`. `DATABASE_IN_USE` of the state guard is a plain sentence.
 * `ctx` is `{ vars, keys, secrets }` for the gate.
 */
export async function setDatabase(sql, args, ctx = { vars: {}, keys: [], secrets: [] }) {
  const [row] = await sql.unsafe(`select id from platform.databases where id = $1`, [args.id]);
  if (!row) throw new DatabasesError(`no database ${args.id} in the registry`);
  if (args.state === 'active' || args.acceptsNew === true) {
    await requireMigrated(sql, args.id, ctx.vars, ctx.keys, ctx.secrets);
  }
  const sets = [];
  const params = [args.id];
  const put = (column, value, cast = '') => {
    params.push(value);
    sets.push(`${column} = $${params.length}${cast}`);
  };
  if (args.acceptsNew !== undefined) put('accepts_new', args.acceptsNew);
  if (args.state !== undefined) put('state', args.state);
  if (args.maxTenants !== undefined) put('max_tenants', args.maxTenants, '::int');
  if (args.maxBytes !== undefined) put('max_bytes', args.maxBytes, '::bigint');
  if (args.host !== undefined) put('host', args.host);
  if (args.providerRef !== undefined) put('provider_ref', args.providerRef, '::jsonb');
  sets.push('updated_at = now()');
  try {
    await sql.unsafe(`update platform.databases set ${sets.join(', ')} where id = $1`, params);
  } catch (e) {
    if (e?.message === 'DATABASE_IN_USE') {
      throw new DatabasesError(
        `database ${args.id} still serves tenants, so it cannot be disabled or retired`,
      );
    }
    throw e;
  }
}

/**
 * Reads the text of a standard input (a readable stream or any async iterable of chunks) without
 * more than a few kilobytes; trailing line ends are dropped.
 */
export async function readStdin(stdin) {
  if (stdin?.isTTY) {
    throw new DatabasesError(
      'standard input is a terminal; pipe the URL in so that it is not echoed or kept in history',
    );
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    size += buffer.length;
    if (size > MAX_STDIN_BYTES) throw new DatabasesError('standard input is too long for a URL');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks)
    .toString('utf8')
    .replace(/[\r\n]+$/, '');
}

/**
 * Checks the text read from standard input: a `postgres(ql)://` URL with a host and a database
 * name, whose user is `erp_<role>`. Returns it; throws a fixed sentence (never the text).
 */
export function checkCredentialUrl(text, role) {
  if (text.trim() === '') throw new DatabasesError('standard input is empty; pipe the URL in');
  const notUrl = new DatabasesError(
    'standard input does not hold a postgres:// or postgresql:// URL',
  );
  if (/\s/.test(text)) throw notUrl;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw notUrl;
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') throw notUrl;
  if (url.hostname === '' || url.pathname.replace(/^\//, '') === '') throw notUrl;
  let user = url.username;
  try {
    user = decodeURIComponent(user);
  } catch {
    // A malformed escape cannot equal the expected name.
  }
  if (user !== `erp_${role}`) {
    throw new DatabasesError(`the user of the URL is not erp_${role}`);
  }
  return text;
}

/**
 * Seals `url` (already checked) under the first key and stores it for `(id, role)`. Returns the
 * key id used. The database must be in the registry.
 */
export async function setCredential(sql, { id, role }, url, keys) {
  if (keys.length === 0) throw new DatabasesError('DATABASE_SECRET_KEYS is not set');
  const [row] = await sql.unsafe(`select id from platform.databases where id = $1`, [id]);
  if (!row) throw new DatabasesError(`no database ${id} in the registry`);
  const sealed = sealSecret(url, credentialAad(id, role), keys);
  const kid = keys[0].kid;
  await sql.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, $2, $3, $4)
     on conflict (database_id, role)
     do update set sealed = excluded.sealed, key_id = excluded.key_id, updated_at = now()`,
    [id, role, sealed, kid],
  );
  return kid;
}

/** The key id a sealed value names (its second part), or '' when it has none. */
const kidOf = (sealed) => sealed.split('.')[1] ?? '';

/**
 * Re-encrypts every credential not sealed under the first key with the first key, in one
 * transaction: a value that opens with no key of the list stops the whole run with nothing
 * changed. Returns `{ first, changed: { <key id>: n }, unchanged }` (`changed` counts by the key
 * the value was sealed with before).
 */
export async function resealCredentials(sql, keys) {
  const first = keys[0];
  if (!first) throw new DatabasesError('DATABASE_SECRET_KEYS is not set');
  return await sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      `select database_id, role, sealed, key_id from platform.database_credentials
        order by database_id, role for update`,
    );
    const result = { first: first.kid, changed: {}, unchanged: 0 };
    for (const row of rows) {
      const id = String(row.database_id);
      const role = String(row.role);
      const sealed = String(row.sealed);
      const before = kidOf(sealed);
      if (before === first.kid && String(row.key_id) === first.kid) {
        result.unchanged += 1;
        continue;
      }
      let next = sealed;
      if (before !== first.kid) {
        let url;
        try {
          url = openSecret(sealed, credentialAad(id, role), keys);
        } catch {
          throw new DatabasesError(
            `the credential of ${id} for role ${role} does not open with the keys; nothing was changed`,
          );
        }
        next = sealSecret(url, credentialAad(id, role), keys);
      }
      await tx.unsafe(
        `update platform.database_credentials
            set sealed = $3, key_id = $4, updated_at = now()
          where database_id = $1 and role = $2`,
        [id, role, next, first.kid],
      );
      result.changed[before] = (result.changed[before] ?? 0) + 1;
    }
    return result;
  });
}

/** The lines `reseal` prints. */
export function formatReseal(result) {
  const lines = Object.entries(result.changed)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kid, n]) => `resealed from key ${kid || '(none)'}: ${n} row(s)`);
  lines.push(`already under key ${result.first}: ${result.unchanged} row(s)`);
  return lines;
}

/**
 * Lets idle dedicated databases sleep (`word` is `on`) or not (`off`): all of them, or with `id`
 * that one, which is taken from or added to the ids kept awake. The processes read the word within
 * 10 seconds. The platform's function overwrites, so the word is read and written under one lock.
 * Returns the switch as it stands afterwards. One that was unreadable counted as off for all.
 */
export async function setSleep(sql, { word, id }) {
  return await sql.begin(async (tx) => {
    await tx.unsafe('select pg_advisory_xact_lock(hashtextextended($1, 0))', [SLEEP_SWITCH_CURSOR]);
    if (id !== undefined) {
      const [row] = await tx.unsafe(`select id from platform.databases where id = $1`, [id]);
      if (!row) throw new DatabasesError(`no database ${id} in the registry`);
    }
    const before = parseSleepSwitch(await readCursor(tx, SLEEP_SWITCH_CURSOR));
    const others = before.off.filter((other) => other !== id);
    const next =
      id === undefined
        ? { all: word, off: before.off }
        : { all: before.all, off: word === 'off' ? [...others, id] : others };
    await tx.unsafe('select platform_api.job_cursor_set($1, $2)', [
      SLEEP_SWITCH_CURSOR,
      JSON.stringify(next),
    ]);
    return next;
  });
}

/** The lines `sleep` prints. */
export function formatSleep({ word, id }, now) {
  const kept = now.off.length > 0 ? `; kept awake: ${now.off.join(', ')}` : '';
  if (id === undefined) {
    if (word === 'off') return ['sleeping is off for all databases'];
    return [
      `sleeping is on for all dedicated databases${kept}`,
      'reminder: the alert rules must know sleep, or a sleeping database raises worker_down: the staff app and the staff worker must run TS6CS10',
    ];
  }
  const line = `sleeping is ${word} for database ${id}`;
  return [word === 'on' && now.all === 'off' ? `${line}, but still off for all` : line];
}

const writeTo = (stream, text) => {
  stream.write(`${text}\n`);
};

/**
 * Runs the command; resolves to its exit code. `io` has `stdin` (default `process.stdin`),
 * `stdout` and `stderr` (objects with `write(text)`; default the process streams). `env` is the
 * process environment: the target's URLs come from `--target` or from it, the keys of
 * DATABASE_SECRET_KEYS from it always.
 */
export async function main(argv, io = {}, env = process.env) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const secrets = [];
  let sql;
  try {
    const args = parseDatabasesArgs(argv);
    const vars = commandEnv(args.target, env);
    const keys = loadSecretKeys(env);
    for (const k of keys) secrets.push(k.key.toString('base64'), k.key.toString('hex'));
    // Everything that can fail on the input is checked before the database is opened.
    if (args.command === 'set-credential' && keys.length === 0) {
      throw new DatabasesError('DATABASE_SECRET_KEYS is not set');
    }
    if (args.command === 'reseal' && keys.length === 0) {
      throw new DatabasesError('DATABASE_SECRET_KEYS is not set');
    }
    let url;
    if (args.command === 'set-credential') {
      const text = await readStdin(io.stdin ?? process.stdin);
      rememberPasswords(text, secrets);
      url = checkCredentialUrl(text, args.role);
    }
    const platformUrl = loadDbEnv('migrator', vars).platformUrl;
    rememberPasswords(platformUrl, secrets);
    sql = connect(platformUrl);
    if (args.command === 'list') {
      for (const line of formatDatabaseList(await listDatabaseRows(sql))) writeTo(stdout, line);
    } else if (args.command === 'add') {
      await addDatabase(sql, args);
      writeTo(
        stdout,
        `database ${args.id} registered: state preparing, not accepting new tenants; migrate it, then open it with set`,
      );
    } else if (args.command === 'set') {
      await setDatabase(sql, args, { vars, keys, secrets });
      writeTo(stdout, `database ${args.id} updated`);
    } else if (args.command === 'set-credential') {
      const kid = await setCredential(sql, args, url, keys);
      writeTo(stdout, `credential of ${args.id} for role ${args.role} sealed with key ${kid}`);
    } else if (args.command === 'sleep') {
      for (const line of formatSleep(args, await setSleep(sql, args))) writeTo(stdout, line);
    } else {
      for (const line of formatReseal(await resealCredentials(sql, keys))) writeTo(stdout, line);
    }
    return 0;
  } catch (e) {
    const message = e instanceof Error ? e.message : 'failed';
    const line = e instanceof DatabasesError ? message : scrubUrlText(message, secrets);
    writeTo(stderr, `db:databases: ${line.split('\n')[0]}`);
    return 1;
  } finally {
    if (sql) await sql.end({ timeout: 5 }).catch(() => {});
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
