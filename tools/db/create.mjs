// pnpm db:create --id <id> --kind dedicated|shared --region <region> --host neon|postgres|local
//                [--owner-url-stdin] [--note <text>] [--target <t>]
// pnpm db:create --remove <id> --confirm <id> [--project-gone <project id>] [--target <t>]
// Creates, resumes and removes a tenant database (TS6BS11, docs/design/part-30.md 2.10). The
// command line only: the stages and the removal are packages/db/src/create.ts. The URL of
// `--owner-url-stdin` (host `postgres`) is read from standard input, never from an argument. No
// line holds a URL, a password or a key. Nothing is asked on the terminal, and a creation never
// deletes, also not after a failure. Exits 0 on success, 1 with one line on any refusal or error.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createDatabase, removeDatabase } from '../../packages/db/src/create.ts';
import { loadDbEnv } from '../../packages/db/src/env.ts';
import {
  DATABASE_ID,
  HostError,
  hostFor,
  LOOPBACK_HOSTS,
  plainHost,
} from '../../packages/db/src/hosts/index.ts';
import { NEON_ID } from '../../packages/db/src/hosts/neon-api.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { registryEnv } from '../../packages/db/src/migrate-targets.ts';
import { loadSecretKeys } from '../../packages/db/src/seal.ts';
import {
  holdsCredentials,
  passwordsOf,
  scrubUrlText,
  URL_CREDENTIALS,
} from '../../packages/db/src/url-scrub.ts';
import { readStdin } from './databases.mjs';

const REGION = /^[a-z][a-z0-9-]{1,15}$/;
const KINDS = ['dedicated', 'shared'];
const HOSTS = ['neon', 'postgres', 'local'];
const USAGE =
  'usage: pnpm db:create --id <id> --kind dedicated|shared --region <region> --host neon|postgres|local [--owner-url-stdin] [--note <text>] [--target <t>] | --remove <id> --confirm <id> [--project-gone <project id>] [--target <t>]';

const OPTIONS = {
  id: { type: 'string' },
  kind: { type: 'string' },
  region: { type: 'string' },
  host: { type: 'string' },
  'owner-url-stdin': { type: 'boolean' },
  note: { type: 'string' },
  target: { type: 'string' },
  remove: { type: 'string' },
  confirm: { type: 'string' },
  'project-gone': { type: 'string' },
};

/** A refusal of the command line: a fixed sentence that repeats nothing that was typed. */
export class CreateArgsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CreateArgsError';
  }
}

const URL_GIVEN =
  'a database URL was given as an argument; --owner-url-stdin reads it from standard input';

const refused = (why) => new CreateArgsError(`${why}; ${USAGE}`);

function checkId(flag, value) {
  if (!DATABASE_ID.test(value)) {
    throw new CreateArgsError(
      `--${flag} must be lower-case letters, digits and underscores, starting with a letter, at most 31 characters`,
    );
  }
  return value;
}

/**
 * Reads the command line: `{ remove, confirm, projectGone, target }` for a removal, else `{ id,
 * kind, region, host, ownerUrlStdin, note, target }`. Throws `CreateArgsError`.
 */
export function parseCreateArgs(argv) {
  if (argv.some((a) => /postgres(ql)?:\/\//i.test(a) || a.search(URL_CREDENTIALS) >= 0)) {
    throw new CreateArgsError(URL_GIVEN);
  }
  if (argv.length === 0) throw new CreateArgsError(USAGE);
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, strict: true, tokens: true });
  } catch (e) {
    throw refused(`the command line is not valid: ${e?.code ?? 'unknown'}`);
  }
  const { values, tokens } = parsed;
  const seen = new Set();
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw refused(`--${token.name} is given twice`);
    seen.add(token.name);
    if (token.value === '') throw refused(`--${token.name} needs a value`);
  }
  const { target } = values;
  // The one value a later message repeats (`unknown target "…"`); a URL can come without its scheme.
  if (target !== undefined && /[:@]/.test(target)) throw new CreateArgsError(URL_GIVEN);
  // Stored in the registry and shown to staff.
  if (holdsCredentials(values.note ?? '')) throw new CreateArgsError(URL_GIVEN);
  const removing = values.remove !== undefined;
  const allowed = removing
    ? ['remove', 'confirm', 'project-gone', 'target']
    : ['id', 'kind', 'region', 'host', 'owner-url-stdin', 'note', 'target'];
  for (const name of seen) {
    if (!allowed.includes(name)) {
      throw refused(
        removing ? `--remove does not take --${name}` : `--${name} belongs to --remove only`,
      );
    }
  }
  for (const name of removing ? ['confirm'] : ['id', 'kind', 'region', 'host']) {
    if (values[name] === undefined) throw refused(`--${name} is missing`);
  }
  if (removing) {
    const projectGone = values['project-gone'];
    if (projectGone !== undefined && !NEON_ID.test(projectGone)) {
      throw new CreateArgsError('--project-gone must be the id of the project at the host');
    }
    return {
      remove: checkId('remove', values.remove),
      confirm: checkId('confirm', values.confirm),
      projectGone,
      target,
    };
  }
  const id = checkId('id', values.id);
  if (!KINDS.includes(values.kind)) throw refused(`--kind must be one of ${KINDS.join(', ')}`);
  if (!REGION.test(values.region)) {
    throw refused('--region must be lower-case letters, digits and hyphens');
  }
  if (!HOSTS.includes(values.host)) throw refused(`--host must be one of ${HOSTS.join(', ')}`);
  const ownerUrlStdin = values['owner-url-stdin'] === true;
  if (ownerUrlStdin && values.host !== 'postgres') {
    throw refused('--owner-url-stdin belongs to --host postgres only');
  }
  const { kind, region, host, note } = values;
  return { id, kind, region, host, ownerUrlStdin, note, target };
}

/** What the caller's environment has beside `registryEnv` that a run must see all the same. */
const ALSO_CARRIED = ['STANDBY_URLS', 'APP_ENV', 'VERCEL_ENV'];

function runEnv(target, env) {
  const out = registryEnv(target, env);
  for (const name of ALSO_CARRIED) if (env[name]) out[name] = env[name];
  return out;
}

/** The line after `<id>: ` of each stage but the last. */
const STAGE_LINES = {
  registered: () => 'registered',
  host: (host) => `empty database at ${host}`,
  roles: () => 'roles ready',
  credentials: () => 'credentials stored',
  migrated: () => 'migrated',
  safe: () => 'roles checked',
};

/** The line of an optional role that was not made; `local`: the owner's server is this machine. */
export const skippedLine = (role, local) =>
  local
    ? `role ${role} does not exist here`
    : `role ${role} was not made: this owner may not grant BYPASSRLS; the nightly copy needs it (docs/RUNBOOK.md)`;

/**
 * The host name a database made by hand was registered with, for a run that did not ask it. The
 * database is active by then, so a read that fails must not end the run: it answers ''.
 */
async function storedHostName(env, id) {
  const sql = connect(loadDbEnv('migrator', env).platformUrl);
  try {
    const [row] = await sql.unsafe(
      `select provider_ref->>'host' as host from platform.databases where id = $1`,
      [id],
    );
    return row?.host ?? '';
  } catch {
    return '';
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

async function create(args, { env, ownerUrl, say, started, progress }) {
  const { id, kind, region, host, note } = args;
  let local = host === 'local' ? true : undefined;
  const result = await createDatabase(
    { id, kind, region, host, note, env, ownerUrl },
    {
      // Only to learn whether the owner's server is the local one, for the line of a skipped role.
      hostFor: (which, options) => {
        const adapter = hostFor(which, options);
        return {
          ...adapter,
          create: async (input) => {
            const made = await adapter.create(input);
            local = LOOPBACK_HOSTS.has(plainHost(new URL(made.ownerUrl)));
            return made;
          },
        };
      },
      onStage(stage) {
        progress.registered = true;
        if (stage === 'active') {
          say(`${id}: active in ${((Date.now() - started) / 1000).toFixed(1)} s`);
        } else {
          say(`${id}: ${STAGE_LINES[stage](host)}`);
        }
      },
      log: (line) => say(`${id}: warning: ${line}`),
    },
  );
  if (result.already) {
    say(`${id} is active already`);
    return;
  }
  if (result.skippedRoles.length > 0) {
    local ??= LOOPBACK_HOSTS.has(await storedHostName(env, id));
    for (const role of result.skippedRoles) say(skippedLine(role, local));
  }
  say(
    'it takes no new tenant yet: jobs, the feed\'s expiry and the nightly copy reach it only with track TS6C (docs/RUNBOOK.md, "Create a dedicated database"); ' +
      `then: pnpm db:databases set --id ${id} --accepts-new true`,
  );
  if (kind === 'dedicated') say('place no tenant on it before that');
}

async function remove(args, { env, say }) {
  const id = args.remove;
  let host;
  const { hostRemoved } = await removeDatabase(
    { id, confirm: args.confirm, projectGone: args.projectGone, env },
    {
      hostFor: (which, options) => {
        host = which;
        return hostFor(which, options);
      },
      log: (line) => say(`${id}: warning: ${line}`),
    },
  );
  const rows = 'its credentials and its version record are deleted';
  // Of a removal that was finished before no adapter is made.
  if (host === undefined) say(`${id}: was removed before; its host was asked for nothing`);
  else if (hostRemoved) say(`${id}: the database at ${host} is removed; ${rows}`);
  else if (host === 'postgres') {
    say(`${id}: ${rows}; the database itself is to be removed at its host, where it was made`);
  } else say(`${id}: ${rows}; ${host} holds no database of it`);
  say(`${id}: its row stays retired; the id is not used again`);
}

/**
 * Runs the command; resolves to its exit code. `io` has `stdin` (default `process.stdin`),
 * `stdout` and `stderr` (objects with `write(text)`; default the process streams). `env` is the
 * process environment: the URLs come from `--target` or from it, the keys of
 * DATABASE_SECRET_KEYS and Neon's variables from it always.
 */
export async function main(argv, io = {}, env = process.env) {
  const started = Date.now();
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const say = (line) => void stdout.write(`${line}\n`);
  const secrets = [];
  const progress = { registered: false };
  try {
    const args = parseCreateArgs(argv);
    const vars = runEnv(args.target, env);
    for (const k of loadSecretKeys(vars)) {
      secrets.push(k.key.toString('base64'), k.key.toString('hex'));
    }
    if (vars.NEON_API_KEY) secrets.push(vars.NEON_API_KEY);
    secrets.push(...passwordsOf(loadDbEnv('migrator', vars).platformUrl));
    if (args.remove !== undefined) {
      await remove(args, { env: vars, say });
      return 0;
    }
    let ownerUrl;
    if (args.ownerUrlStdin) {
      ownerUrl = await readStdin(io.stdin ?? process.stdin);
      // An empty text would count as "no URL" and let a resumed run go on without one.
      if (ownerUrl.trim() === '') {
        throw new CreateArgsError('standard input is empty; pipe the URL in');
      }
      secrets.push(...passwordsOf(ownerUrl));
    }
    await create(args, { env: vars, ownerUrl, say, started, progress });
    return 0;
  } catch (e) {
    let line = scrubUrlText(e instanceof Error ? e.message : 'failed', secrets).split('\n')[0];
    if (e instanceof HostError && e.code === 'owner_url' && !argv.includes('--owner-url-stdin')) {
      line += '; give --owner-url-stdin and pipe the URL in';
    }
    if (progress.registered) line += '; run the same command again to continue';
    stderr.write(`db:create: ${line}\n`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
