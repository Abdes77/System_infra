// pnpm db:versions [--gate] [--json] [--target <t>]
// Whether every database of a release has exactly the migrations of this build (docs/design/
// part-30.md 2.9, TS6BS08): the platform database, the tenant databases of the environment and
// those in use that only the registry knows, as the migrator (`migrationTargets`), read from each
// database itself (packages/db/src/versions.ts). One line per database, or with `--json` the
// array alone on standard output. It writes nothing.
// Exits 0; with `--gate` 1 when a database is behind, changed or unreachable, naming the ids: a
// release waits for the last database. One that is ahead of this build is a warning, so that a
// rollback stays possible. A bad option, or a platform database that cannot be read, exits 1 with
// one line. No line carries a URL, a password or a key.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { dbTargets } from '../../packages/db/src/env.ts';
import { registryEnv } from '../../packages/db/src/migrate-targets.ts';
import { DatabasesError } from '../../packages/db/src/registry-write.ts';
import { scrubUrlText } from '../../packages/db/src/url-scrub.ts';
import { databaseVersions } from '../../packages/db/src/versions.ts';

const USAGE = 'usage: pnpm db:versions [--gate] [--json] [--target <t>]';
const HOLDS_BACK = ['behind', 'changed', 'unreachable'];
const MAX_NAMES = 10;

const writeTo = (stream, line) => stream.write(`${line}\n`);

/** Reads the options; no message repeats what was given (it could be a URL). */
export function parseVersionsArgs(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        gate: { type: 'boolean' },
        json: { type: 'boolean' },
        target: { type: 'string' },
      },
      strict: true,
    }));
  } catch {
    throw new DatabasesError(`the command line is not valid; ${USAGE}`);
  }
  if (values.target !== undefined && !dbTargets.includes(values.target)) {
    throw new DatabasesError(`--target must be one of ${dbTargets.join(', ')}`);
  }
  return { gate: values.gate === true, json: values.json === true, target: values.target };
}

/** ` missing=12 (a, b, and 10 more)`: the count and at most ten names; '' without any. */
function namesPart(label, names) {
  if (names.length === 0) return '';
  const shown = names.slice(0, MAX_NAMES).join(', ');
  const more = names.length > MAX_NAMES ? `, and ${names.length - MAX_NAMES} more` : '';
  return ` ${label}=${names.length} (${shown}${more})`;
}

export function formatVersion(v) {
  return (
    `${v.id} kind=${v.kind} state=${v.state ?? '-'} status=${v.status}` +
    namesPart('missing', v.missing) +
    namesPart('unknown', v.unknown)
  );
}

export async function main(argv, io = {}, env = process.env) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  try {
    const args = parseVersionsArgs(argv);
    const versions = await databaseVersions(registryEnv(args.target, env));
    if (args.json) writeTo(stdout, JSON.stringify(versions, null, 2));
    else for (const v of versions) writeTo(stdout, formatVersion(v));
    if (!args.gate) return 0;
    const ahead = versions.filter((v) => v.status === 'ahead').map((v) => v.id);
    if (ahead.length > 0) {
      writeTo(stderr, `db:versions: warning: ahead of this build: ${ahead.join(', ')}`);
    }
    const held = versions.filter((v) => HOLDS_BACK.includes(v.status));
    if (held.length === 0) return 0;
    const named = held.map((v) => `${v.id} (${v.status})`).join(', ');
    writeTo(stderr, `db:versions: without the migrations of this build: ${named}`);
    return 1;
  } catch (e) {
    const message = scrubUrlText(e instanceof Error ? e.message : 'failed', []);
    writeTo(stderr, `db:versions: ${message.split('\n')[0]}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
