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
// `set` warns on standard error, and still succeeds, when it leaves an open region without a
// database that takes new tenants (Q31.42).
// The command line and the switch of sleeping: the writes of the registry and the gate are
// packages/db/src/registry-write.ts, whose names are exported here again. Exits 0 on success, 1 with one line on any refusal or error.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commandEnv, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { DATABASE_ID } from '../../packages/db/src/hosts/index.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { CONTROL_PLANE_REGION } from '../../packages/db/src/regions.ts';
import {
  addDatabase,
  credentialUrlProblem,
  DatabasesError,
  listDatabaseRows,
  openRegionsWithoutDatabase,
  replaceCredential,
  resealCredentials,
  resealDispatchCredentials,
  setDatabase,
} from '../../packages/db/src/registry-write.ts';
import { loadKeyRings, ringOf, ringSecrets, ringVariable } from '../../packages/db/src/seal.ts';
import { holdsCredentials, passwordsOf, scrubUrlText } from '../../packages/db/src/url-scrub.ts';
import {
  parseSleepNote,
  parseSleepSwitch,
  SLEEP_SWITCH_CURSOR,
  sleepAllowed,
  sleepCursor,
  sleepsNow,
} from '../../packages/jobs/src/sleep.ts';

export {
  addDatabase,
  DatabasesError,
  listDatabaseRows,
  openCredential,
  requireMigrated,
  requireSafeRoles,
  resealCredentials,
  resealDispatchCredentials,
  setCredential,
  setDatabase,
} from '../../packages/db/src/registry-write.ts';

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

const URL_GIVEN =
  'a database URL was given as an argument; set-credential reads it from standard input';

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
    throw new DatabasesError(URL_GIVEN);
  }
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    throw new DatabasesError(`the command line is not valid: ${e?.code ?? 'unknown'}; ${USAGE}`);
  }
  const { values, positionals } = parsed;
  // A note is stored in the registry and shown to staff.
  if (holdsCredentials(values.note ?? '')) throw new DatabasesError(URL_GIVEN);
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
    if (!DATABASE_ID.test(values.id)) {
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

/** The rows of `listDatabaseRows`, each with what `list` says about its sleep. */
async function listWithSleep(sql) {
  const allowed = parseSleepSwitch(await readCursor(sql, SLEEP_SWITCH_CURSOR));
  const now = Date.now();
  const read = await sql.unsafe(
    `select d.id, d.kind, d.touched_at,
            (select j.cursor from platform.job_cursors j where j.name = $1 || d.id) as note
       from platform.databases d`,
    [sleepCursor('worker', '')],
  );
  const sleeps = new Map(read.map((r) => [String(r.id), sleepOf(r, allowed, now)]));
  return (await listDatabaseRows(sql)).map((row) => ({ ...row, sleep: sleeps.get(row.id) }));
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
      ...(r.lostAt ? [`lost=${r.lostAt.toISOString()}`] : []),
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
 * name, whose user is `erp_<role>`, and which the driver reads as it stands (`credentialUrlProblem`).
 * Returns it; throws a fixed sentence (never the text).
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
  const problem = credentialUrlProblem(text);
  if (problem !== null) throw new DatabasesError(`the URL ${problem}`);
  return text;
}

/** The lines `reseal` prints for the ring of the queue's credential; none without one (null). */
export function formatDispatchReseal(result) {
  if (result === null) return [];
  const from = (counts, ring) =>
    Object.entries(counts)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([kid, n]) => `dispatch: resealed from key ${kid || '(none)'} of ${ring}: ${n} row(s)`);
  const own = ringVariable('dispatch');
  return [
    ...from(result.moved, ringVariable('client')),
    ...from(result.changed, own),
    `dispatch: already under key ${result.first} of ${own}: ${result.unchanged} row(s)`,
  ];
}

/** The lines `reseal` prints for the ring of every other role. */
export function formatReseal(result) {
  const lines = Object.entries(result.changed)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kid, n]) => `resealed from key ${kid || '(none)'}: ${n} row(s)`);
  lines.push(`already under key ${result.first}: ${result.unchanged} row(s)`);
  if (result.preparing.length > 0) {
    lines.push(
      `still being created: ${result.preparing.join(', ')}; a creation that is running stores its credentials under the key it began with, so run reseal again before the old key goes out`,
    );
  }
  return lines;
}

/**
 * The warning of `set` when its change left an open region without a database that takes new
 * tenants. Not a refusal: a full or faulty database must be closable. `eu` cannot be closed.
 */
function noDatabaseWarning(region) {
  const left = `db:databases: warning: region ${region} is open, but no shared database of it takes new tenants any more`;
  return region === CONTROL_PLANE_REGION
    ? `${left}: every sign-up there now ends in NO_DATABASE`
    : `${left}; close it with pnpm regions:set --id ${region} --open false`;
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
 * process environment: the target's URLs come from `--target` or from it, the keys of both rings
 * from it always.
 */
export async function main(argv, io = {}, env = process.env) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const secrets = [];
  let sql;
  try {
    const args = parseDatabasesArgs(argv);
    const vars = commandEnv(args.target, env);
    const rings = loadKeyRings(env);
    secrets.push(...ringSecrets(rings));
    // Everything that can fail on the input is checked before the database is opened.
    if (args.command === 'set-credential' && ringOf(args.role, rings).length === 0) {
      throw new DatabasesError(`${ringVariable(args.role)} is not set`);
    }
    if (args.command === 'reseal' && rings.keys.length === 0) {
      throw new DatabasesError(`${ringVariable('client')} is not set`);
    }
    let url;
    if (args.command === 'set-credential') {
      const text = await readStdin(io.stdin ?? process.stdin);
      secrets.push(...passwordsOf(text));
      url = checkCredentialUrl(text, args.role);
    }
    const platformUrl = loadDbEnv('migrator', vars).platformUrl;
    secrets.push(...passwordsOf(platformUrl));
    sql = connect(platformUrl);
    if (args.command === 'list') {
      for (const line of formatDatabaseList(await listWithSleep(sql))) writeTo(stdout, line);
    } else if (args.command === 'add') {
      await addDatabase(sql, args);
      writeTo(
        stdout,
        `database ${args.id} registered: state preparing, not accepting new tenants; migrate it, then open it with set`,
      );
    } else if (args.command === 'set') {
      const before = await openRegionsWithoutDatabase(sql);
      await setDatabase(sql, args, { vars, ...rings, secrets });
      writeTo(stdout, `database ${args.id} updated`);
      for (const region of await openRegionsWithoutDatabase(sql)) {
        if (!before.includes(region)) writeTo(stderr, noDatabaseWarning(region));
      }
    } else if (args.command === 'set-credential') {
      const kid = await replaceCredential(sql, args, url, { vars, ...rings, secrets });
      writeTo(stdout, `credential of ${args.id} for role ${args.role} sealed with key ${kid}`);
    } else if (args.command === 'sleep') {
      for (const line of formatSleep(args, await setSleep(sql, args))) writeTo(stdout, line);
    } else {
      // Each ring by itself: a leaked one never waits for what is wrong with the other.
      let code = 0;
      for (const ring of [
        async () => formatReseal(await resealCredentials(sql, rings)),
        async () => formatDispatchReseal(await resealDispatchCredentials(sql, rings)),
      ]) {
        try {
          for (const line of await ring()) writeTo(stdout, line);
        } catch (e) {
          if (!(e instanceof DatabasesError)) throw e;
          writeTo(stderr, `db:databases: ${e.message}`);
          code = 1;
        }
      }
      return code;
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
