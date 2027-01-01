// pnpm db:typemoves status [--target dev|test|split|moved|e2e|perf]
// pnpm db:typemoves revert --tenant <uuid> --type <uuid> [--target dev|test|split|moved|e2e|perf]
// Where the generated tables of moved record types stand (docs/design/part-33.md 2.2 and 4.1):
// `status` reads only, as the migrator: per tenant database the phase visits (`generatedDatabases`:
// those of the environment, then those only the registry knows, whose sealed URLs need
// DATABASE_SECRET_KEYS) its `tenant.rt_m_%` tables (name, columns, size) and its
// `meta.generated_migrations` entries (count, the last name and time, the count per kind), then
// from the platform database the rows of `platform.record_type_moves` with `ddl_pending` (tenant,
// type, state); per database also how many types stand in which state, and each type that is
// `failed`, `switching` or `reverting` with its error code. `revert` moves one type back into the
// shared record table, as the migrator and with its direct URLs alone (`revertType` of
// packages/records/src/move/revert.ts), in a database of the registry too; run again, it goes on
// where it stopped. Exits 0 on success, 1 with the reason on a bad command line or any other error.
// The commands are a table (`commands`). No URL and no value of a record is ever printed, nor what a
// driver said: a fixed sentence and an error code at most.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { generatedDatabases } from '../../packages/db/src/generated/apply.ts';
import { assertDirectUrl, connect } from '../../packages/db/src/migrate.ts';
import {
  codeSuffix,
  migrationTarget,
  registryEnv,
  TARGET_PROBLEMS,
} from '../../packages/db/src/migrate-targets.ts';
import { DatabasesError } from '../../packages/db/src/registry-write.ts';
import { endTenantPools } from '../../packages/db/src/tenant-db.ts';
import { refuseTypedUrls } from '../../packages/db/src/url-scrub.ts';
import { revertType } from '../../packages/records/src/move/index.ts';
import { listTenants } from './storage.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USAGE =
  'usage: pnpm db:typemoves status [--target <t>] | pnpm db:typemoves revert --tenant <uuid> --type <uuid> [--target <t>]';

/**
 * The commands by name: the ids each needs, and what it runs. `run(args, env, out)` writes its lines
 * with `out`.
 */
const commands = {
  status: {
    ids: [],
    run: async (_args, env, out) => {
      for (const line of await statusLines(env)) out(line);
    },
  },
  revert: { ids: ['tenant', 'type'], run: revert },
};

/**
 * Reads the command line: `{ command, target }`, for `revert` with `tenantId` and `typeId`. Throws with
 * the reason on an unknown command or option, an extra argument, or an id that is missing or no UUID,
 * repeating what was typed only when it cannot be a database URL.
 */
export function parseTypemovesArgs(argv) {
  refuseTypedUrls(argv, USAGE);
  const { values, positionals } = parseArgs({
    args: argv,
    options: { target: { type: 'string' }, tenant: { type: 'string' }, type: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const target = targetFromArgs(argv);
  const [command, ...rest] = positionals;
  if (!command) throw new Error(USAGE);
  if (!Object.hasOwn(commands, command)) throw new Error(`unknown command "${command}"; ${USAGE}`);
  if (rest.length > 0) throw new Error(`unexpected argument "${rest[0]}"; ${USAGE}`);
  const args = { command, target };
  for (const name of ['tenant', 'type']) {
    const value = values[name];
    if (!commands[command].ids.includes(name)) {
      if (value !== undefined) throw new Error(`${command} takes no --${name}; ${USAGE}`);
      continue;
    }
    if (!value) throw new Error(`${command} needs --${name} <uuid>; ${USAGE}`);
    const id = value.toLowerCase();
    if (!UUID.test(id)) throw new Error(`"${value}" is not a ${name} id`);
    args[`${name}Id`] = id;
  }
  return args;
}

function bytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
}

/** The states of a placement, in the order of a move. */
const STATES = [
  'flagged',
  'planned',
  'created',
  'copying',
  'ready',
  'switching',
  'moved',
  'failed',
  'cancelled',
  'reverting',
  'reverted',
];
/** The states an operator looks at: the move stopped, or saves of the type are refused now. */
const IN_TROUBLE = ['failed', 'switching', 'reverting'];

/** The error code of `last_error`; anything else in that column is not printed. */
const codeOf = (code) =>
  typeof code === 'string' && /^[a-z][a-z_]{0,39}$/.test(code) ? code : 'no error code';

/** How many placements stand in which state, then a line per type in trouble. */
function placementLines(placements) {
  const counts = STATES.map((s) => [s, placements.filter((p) => p.state === s).length])
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `${s} ${n}`);
  return [
    `  placements: ${counts.join(', ') || 'none'}`,
    ...placements
      .filter((p) => IN_TROUBLE.includes(p.state))
      .map((p) => `  ${p.state} ${p.tenantId} ${p.typeId} ${codeOf(p.code)}`),
  ];
}

/**
 * The lines of `status`: per database one line `database <ids>: <n> generated table(s), ledger
 * <n> entr(y/ies)` (with the last entry and the entries per kind), then a line per table, the lines
 * of its placements (none when it has no table for them yet) and a line for a database that could
 * not be read; then `pending <n>` and a line per pending request.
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
    if (d.placements) lines.push(...placementLines(d.placements));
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

/** So many tenants are asked for at once, on one connection. */
const TENANTS_AT_ONCE = 200;

/**
 * The placements of `tenantIds` in the transaction `q`, null when the database has no table for them.
 * Row security binds the migrator too, so each tenant is set before its rows are read.
 */
async function readPlacements(q, tenantIds) {
  const [has] = await q.unsafe(
    `select to_regclass('tenant.record_type_placements') is not null as ok`,
  );
  if (!has?.ok) return null;
  const found = [];
  for (let i = 0; i < tenantIds.length; i += TENANTS_AT_ONCE) {
    // One connection answers in the order it was asked: each read has the tenant set before it.
    const answers = await Promise.all(
      tenantIds.slice(i, i + TENANTS_AT_ONCE).flatMap((id) => [
        q.unsafe(`select set_config('app.tenant_id', $1, true)`, [id]),
        q.unsafe(
          `select p.tenant_id::text as tenant_id, p.type_id::text as type_id, p.state,
                  p.last_error->>'code' as code
             from tenant.record_type_placements p
            where p.tenant_id = $1::uuid order by p.type_id`,
          [id],
        ),
      ]),
    );
    for (const row of answers.flat()) {
      if (row.state === undefined) continue;
      found.push({
        tenantId: String(row.tenant_id),
        typeId: String(row.type_id),
        state: String(row.state),
        code: row.code,
      });
    }
  }
  return found;
}

/** One tenant database, in a read-only transaction: its generated tables, ledger and placements. */
async function readDatabase(url, ids, tenantIds) {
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
      return { ids, tables, ledger, placements: await readPlacements(q, tenantIds) };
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

/** Every tenant with its database id; none on a platform database without the table of tenants yet. */
async function readTenants(platformUrl, env) {
  const sql = connect(platformUrl);
  try {
    const [has] = await sql.unsafe(`select to_regclass('platform.tenants') is not null as ok`);
    return has?.ok ? await listTenants(env) : [];
  } catch (e) {
    throw new DatabasesError(`the tenants could not be read${codeSuffix(e)}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function statusLines(env) {
  const { platformUrl } = loadDbEnv('migrator', env);
  const reached = await generatedDatabases(env);
  const tenants = await readTenants(platformUrl, env);
  const databases = [];
  for (const { ids, url, problem } of reached) {
    ids.sort();
    if (url === null) {
      databases.push({ ids, error: TARGET_PROBLEMS[problem] });
      continue;
    }
    const here = tenants.filter((t) => ids.includes(t.databaseId.toLowerCase())).map((t) => t.id);
    try {
      databases.push(await readDatabase(url, ids, here));
    } catch (e) {
      databases.push({ ids, error: `it could not be read as the migrator${codeSuffix(e)}` });
    }
  }
  return formatTypemovesStatus(databases, await readPending(platformUrl));
}

/** The codes of a connection refused or lost: such an error names the host, which can be a sealed one. */
const CONNECTION_CODE = /^(E[A-Z]+|CONNECT(ION)?_[A-Z_]+)$/;

/**
 * Throws with the reason when the tenant lives in a database the environment does not name and the
 * registry has no direct URL of it for the migrator. An unknown tenant is left to `revertType`.
 */
async function assertSealedHome(tenantId, { platformUrl, tenantUrls }, env) {
  const tenants = await readTenants(platformUrl, env);
  const id = tenants.find((t) => t.id === tenantId)?.databaseId.toLowerCase();
  if (id === undefined || Object.hasOwn(tenantUrls, id)) return;
  const target = await migrationTarget(id, env);
  let why = target ? TARGET_PROBLEMS[target.problem] : 'the registry does not hold it';
  try {
    if (target?.url) assertDirectUrl(target.url);
  } catch {
    why = 'its migrator URL is not a direct database URL';
  }
  if (why) throw new DatabasesError(`database ${id}: ${why}`);
}

/** `revert`: the store and the write path read the process environment only, so it is set first. */
async function revert({ tenantId, typeId }, env, out) {
  const urls = loadDbEnv('migrator', env);
  for (const url of [urls.platformUrl, ...Object.values(urls.tenantUrls)]) assertDirectUrl(url);
  await assertSealedHome(tenantId, urls, env);
  Object.assign(process.env, env);
  try {
    await revertType({ tenantId, typeId, log: out });
  } catch (e) {
    if (!CONNECTION_CODE.test(e?.code)) throw e;
    throw new DatabasesError(`a database does not answer${codeSuffix(e)}; run the command again`);
  } finally {
    await endTenantPools();
  }
}

/** Runs the command; resolves to its exit code. `io` takes the lines; `env` the process env. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const args = parseTypemovesArgs(argv);
    const vars = registryEnv(args.target, env);
    await commands[args.command].run(args, vars, out);
    return 0;
  } catch (e) {
    err(`db:typemoves: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
