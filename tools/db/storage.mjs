// pnpm db:storage status [--target dev|test|split|e2e|perf]
// pnpm db:storage revert --tenant <uuid> [--target dev|test|split|e2e|perf]
// Where the tenant databases stand in the records switch (docs/design/part-02.md section 3, "the
// online step"), and the way back for one tenant in an emergency. `status` reads only: per tenant
// database its `storage.defaults` row, then the tenants of `platform.tenants` (any status) by their
// effective state. `revert` puts one split tenant back on the old tables as the migrator, under the
// exclusive tenant lock (`revertTenantRecords` in packages/db/src/records-split.ts), and holds the
// tenant's lock against a move to another database meanwhile (packages/db/src/move-guard.ts). Exits 0
// on success, 1 with the reason on a bad command line, an unknown tenant, a tenant that is being
// moved, a lock lost with its connection (the revert may be done: run it again) or any other error.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { registryEnv } from '../../packages/db/src/migrate-targets.ts';
import { withToolLocks } from '../../packages/db/src/move-guard.ts';
import { recordStorageStatus, revertTenantRecords } from '../../packages/db/src/records-split.ts';
import { refuseTypedUrls } from '../../packages/db/src/url-scrub.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATES = ['legacy', 'copying', 'split'];
const USAGE =
  'usage: pnpm db:storage status [--target <t>] | pnpm db:storage revert --tenant <uuid> [--target <t>]';

/**
 * Reads the command line: `{ command, tenantId, target }`. Throws with the reason on an unknown
 * command or option, a missing or malformed tenant id.
 */
export function parseStorageArgs(argv) {
  refuseTypedUrls(argv, USAGE);
  const { values, positionals } = parseArgs({
    args: argv,
    options: { target: { type: 'string' }, tenant: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  const target = targetFromArgs(argv);
  const [command, ...rest] = positionals;
  if (command !== 'status' && command !== 'revert') {
    throw new Error(command ? `unknown command "${command}"; ${USAGE}` : USAGE);
  }
  if (rest.length > 0) throw new Error(`unexpected argument "${rest[0]}"; ${USAGE}`);
  if (command === 'status') {
    if (values.tenant !== undefined) throw new Error('status takes no --tenant');
    return { command, tenantId: undefined, target };
  }
  if (values.tenant === undefined || values.tenant === '') {
    throw new Error('revert needs --tenant <uuid>');
  }
  if (!UUID.test(values.tenant)) throw new Error(`"${values.tenant}" is not a tenant id`);
  return { command, tenantId: values.tenant.toLowerCase(), target };
}

/**
 * The lines of `status`: with one database reached, `default <value>` then `legacy <n>`, `copying <n>`,
 * `split <n>`; with several, the same per database under `database <id>: default <value>`.
 */
export function formatStatus(databases) {
  const lines = [];
  // One database reached by the target (the local targets): its lines carry no database id.
  const single = databases.filter((d) => d.default !== null).length === 1;
  for (const d of databases) {
    if (d.default === null) {
      lines.push(
        `database ${d.databaseId}: not reached by this target, ${d.unread} tenant(s) not read`,
      );
      continue;
    }
    lines.push(single ? `default ${d.default}` : `database ${d.databaseId}: default ${d.default}`);
    for (const s of STATES) lines.push(`${s} ${d.counts[s] ?? 0}`);
  }
  return lines;
}

/** The lines of `revert`. */
export function formatRevert(r) {
  if (r.previous === 'legacy') {
    return [`tenant ${r.tenantId} is already legacy: nothing to revert`];
  }
  return [
    `tenant ${r.tenantId}: reverted from ${r.previous} to legacy: ${r.records} record row(s) written, ${r.removed} removed, ${r.indexRows} index row(s), lock held ${Math.round(r.lockMs)} ms`,
    `the split tables keep their rows; this tenant stays legacy until the copy engine is run for it again (the online step 0250_records_split does not run again once done)`,
  ];
}

/**
 * Every tenant of `platform.tenants`, whatever its status, with its tenant database: one
 * read-only statement on the migrator's platform connection (no tenant rows).
 */
export async function listTenants(env) {
  const sql = connect(loadDbEnv('migrator', env).platformUrl);
  try {
    const rows = await sql.begin('read only', (q) =>
      q.unsafe(
        `select t.id::text as id, t.database_id as database_id from platform.tenants t order by t.id`,
      ),
    );
    return rows.map((r) => ({ id: String(r.id), databaseId: String(r.database_id) }));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** `revertTenantRecords`, refused while the tenant is being moved to another database. */
async function revert(tenantId, env, lockMs) {
  const { refused, result } = await withToolLocks(env, { lockMs }, (guarded) =>
    guarded(tenantId, () => revertTenantRecords(tenantId, env)),
  );
  if (refused) throw new Error(`tenant ${tenantId}: refused: ${refused.reason}`);
  return result;
}

/**
 * Runs the command; resolves to its exit code. `io` takes the lines, and in `lockMs` how long to try
 * for the tenant's lock (tests); `env` the process env.
 */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const args = parseStorageArgs(argv);
    const vars = registryEnv(args.target, env);
    const lines =
      args.command === 'status'
        ? formatStatus(await recordStorageStatus(await listTenants(vars), vars))
        : formatRevert(await revert(args.tenantId, vars, io.lockMs));
    for (const line of lines) out(line);
    return 0;
  } catch (e) {
    err(`db:storage: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
