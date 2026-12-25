// pnpm db:typemoves status [--target dev|test|split|moved|e2e|perf]
// Where the generated tables of moved record types stand (docs/design/part-33.md 2.2 and 4.1):
// `status` reads only, as the migrator: per tenant database the phase visits (`generatedDatabases`:
// those of the environment, then those only the registry knows, whose sealed URLs need
// DATABASE_SECRET_KEYS) its `tenant.rt_m_%` tables (name, columns, size) and its
// `meta.generated_migrations` entries (count, the last name and time, the count per kind), then
// from the platform database the rows of `platform.record_type_moves` with `ddl_pending` (tenant,
// type, state). Exits 0 on success, 1 with the reason on a bad command line
// or any other error. The commands are a table (`commands`): TS10B adds `revert` and placements.
// No URL is ever printed, nor what a driver said: a fixed sentence and an error code at most.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { generatedDatabases } from '../../packages/db/src/generated/apply.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { codeSuffix, registryEnv, TARGET_PROBLEMS } from '../../packages/db/src/migrate-targets.ts';
import { DatabasesError } from '../../packages/db/src/registry-write.ts';

const USAGE = 'usage: pnpm db:typemoves status [--target <t>]';

/** The commands by name: the options each takes and what it runs (`run(args, env)` gives lines). */
const commands = {
  status: { options: ['target'], run: (_args, env) => statusLines(env) },
};

/**
 * Reads the command line: `{ command, target }`. Throws with the reason on an unknown command or
 * option or an extra argument, repeating it only when it cannot be a database URL.
 */
export function parseTypemovesArgs(argv) {
  if (argv.some((arg) => /[:@]/.test(arg))) {
    throw new Error(`an argument holds ":" or "@", as a database URL does; ${USAGE}`);
  }
  const { positionals } = parseArgs({
    args: argv,
    options: { target: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const target = targetFromArgs(argv);
  const [command, ...rest] = positionals;
  if (!command) throw new Error(USAGE);
  if (!Object.hasOwn(commands, command)) throw new Error(`unknown command "${command}"; ${USAGE}`);
  if (rest.length > 0) throw new Error(`unexpected argument "${rest[0]}"; ${USAGE}`);
  return { command, target };
}

function bytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
}

/**
 * The lines of `status`: per database one line `database <ids>: <n> generated table(s), ledger
 * <n> entr(y/ies)` (with the last entry and the entries per kind), then a line per table and a
 * line for a database that could not be read; then `pending <n>` and a line per pending request.
 */
export function formatTypemovesStatus(databases, pending) {
  const lines = [];
  for (const d of databases) {
    const name = `database ${d.ids.join(', ')}`;
    if (d.error) {
      lines.push(`${name}: not read: ${d.error}`);
      continue;
    }
    const l = d.ledger;
    let ledger = 'ledger not created';
    if (l) {
      const kinds = Object.entries(l.kinds)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, n]) => `${k} ${n}`)
        .join(', ');
      ledger = `ledger ${l.count} ${l.count === 1 ? 'entry' : 'entries'}`;
      if (l.count > 0) ledger += ` (last ${l.lastName} at ${l.lastAt}; ${kinds})`;
    }
    lines.push(`${name}: ${d.tables.length} generated table(s), ${ledger}`);
    for (const t of d.tables) {
      lines.push(`  table ${t.name}: ${t.columns} columns, ${bytes(t.size)}`);
    }
  }
  lines.push(`pending ${pending.length}`);
  for (const p of pending) lines.push(`  pending ${p.tenantId} ${p.typeId} ${p.state}`);
  return lines;
}

const TABLES = `select c.relname as name,
       (select count(*)::int from pg_attribute a
         where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
       pg_total_relation_size(c.oid)::bigint as size
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'tenant' and c.relkind = 'r' and c.relname like 'rt\\_m\\_%'
 order by c.relname`;

/** One tenant database, in a read-only transaction: its generated tables and its ledger. */
async function readDatabase(url, ids) {
  const sql = connect(url);
  try {
    return await sql.begin('read only', async (q) => {
      const tables = (await q.unsafe(TABLES)).map((r) => ({
        name: String(r.name),
        columns: Number(r.columns),
        size: Number(r.size),
      }));
      const [has] = await q.unsafe(
        `select to_regclass('meta.generated_migrations') is not null as ok`,
      );
      let ledger = null;
      if (has?.ok) {
        const [sum] = await q.unsafe(
          `select count(*)::int as n,
                  (select name from meta.generated_migrations order by applied_at desc, name desc limit 1) as last_name,
                  (select to_char(max(applied_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
                     from meta.generated_migrations) as last_at
             from meta.generated_migrations`,
        );
        const kinds = await q.unsafe(
          `select kind, count(*)::int as n from meta.generated_migrations group by kind`,
        );
        ledger = {
          count: Number(sum?.n ?? 0),
          lastName: sum?.last_name ?? null,
          lastAt: sum?.last_at ?? null,
          kinds: Object.fromEntries(kinds.map((k) => [String(k.kind), Number(k.n)])),
        };
      }
      return { ids, tables, ledger };
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** The rows of `platform.record_type_moves` with `ddl_pending`, one read-only statement. */
async function readPending(platformUrl) {
  const sql = connect(platformUrl);
  try {
    return await sql.begin('read only', async (q) => {
      const [has] = await q.unsafe(
        `select to_regclass('platform.record_type_moves') is not null as ok`,
      );
      if (!has?.ok) return [];
      const rows = await q.unsafe(
        `select tenant_id::text as tenant_id, type_id::text as type_id, state
           from platform.record_type_moves where ddl_pending order by tenant_id, type_id`,
      );
      return rows.map((r) => ({
        tenantId: String(r.tenant_id),
        typeId: String(r.type_id),
        state: String(r.state),
      }));
    });
  } catch (e) {
    throw new DatabasesError(`the pending requests could not be read${codeSuffix(e)}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function statusLines(env) {
  const { platformUrl } = loadDbEnv('migrator', env);
  const databases = [];
  for (const { ids, url, problem } of await generatedDatabases(env)) {
    ids.sort();
    if (url === null) {
      databases.push({ ids, error: TARGET_PROBLEMS[problem] });
      continue;
    }
    try {
      databases.push(await readDatabase(url, ids));
    } catch (e) {
      databases.push({ ids, error: `it could not be read as the migrator${codeSuffix(e)}` });
    }
  }
  return formatTypemovesStatus(databases, await readPending(platformUrl));
}

/** Runs the command; resolves to its exit code. `io` takes the lines; `env` the process env. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const args = parseTypemovesArgs(argv);
    const vars = registryEnv(args.target, env);
    for (const line of await commands[args.command].run(args, vars)) out(line);
    return 0;
  } catch (e) {
    err(`db:typemoves: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
