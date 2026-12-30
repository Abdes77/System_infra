// node tools/ledger/verify-balances.mjs [--tenant <uuid>] [--target dev|test|split|e2e]
// Compares the stored monthly balances of the ledger with the posted lines, tenant after tenant,
// through `verifyBalances` (packages/server/src/ledger/balances.ts). It only reads. Without
// `--tenant` it takes every tenant of the platform database, closed ones too: their books are kept.
// Without `--target` the databases come from the environment (as `pnpm db:migrate`), so it runs
// against a restored copy. One line per difference:
//   tenant <id> entity <id> account <id> month <YYYY-MM> stored <debit>/<credit> lines <debit>/<credit>
// with amounts in minor units, then `verify-balances: <n> tenants, <m> differences`, n being the
// tenants that were checked. A tenant that cannot be checked is named on the error output and the
// others go on. Exit 0: nothing differs; 1: a difference, or something could not be checked; 2: a
// wrong command line. It prints ids and amounts only: of an error its name and code, never its
// message, which may hold an address.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { tsImport } from 'tsx/esm/api';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TARGETS = ['dev', 'test', 'split', 'e2e'];
export const USAGE =
  'usage: node tools/ledger/verify-balances.mjs [--tenant <uuid>] [--target dev|test|split|e2e]';

/** `{ tenantId, target }` of the command line; throws with the reason on anything else. */
export function parseVerifyArgs(argv) {
  const { values } = parseArgs({
    args: argv.filter((a) => a !== '--'),
    options: { tenant: { type: 'string' }, target: { type: 'string' } },
    allowPositionals: false,
    strict: true,
  });
  const { tenant, target } = values;
  if (tenant !== undefined && !UUID.test(tenant)) throw new Error('--tenant takes a tenant id');
  if (target !== undefined && !TARGETS.includes(target)) {
    throw new Error(`--target takes one of ${TARGETS.join(', ')}`);
  }
  return { tenantId: tenant?.toLowerCase(), target };
}

const load = (path) => tsImport(path, import.meta.url);

const kindOf = (e) =>
  [e?.name ?? 'Error', e?.code]
    .filter((part) => typeof part === 'string' && /^[\w.-]{1,60}$/.test(part))
    .join(' ');

/** The ids of every tenant of the platform database, in one read-only statement. */
async function tenantIds(env) {
  const { loadDbEnv } = await load('../../packages/db/src/env.ts');
  const { connect } = await load('../../packages/db/src/migrate.ts');
  const sql = connect(loadDbEnv('migrator', env).platformUrl);
  try {
    const rows = await sql.begin('read only', (q) =>
      q.unsafe('select t.id::text as id from platform.tenants t order by t.id'),
    );
    return rows.map((r) => String(r.id));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

const line = (tenantId, d) =>
  `tenant ${tenantId} entity ${d.legalEntityId} account ${d.accountId} month ${d.month.slice(0, 7)}` +
  ` stored ${d.stored.join('/')} lines ${d.lines.join('/')}`;

/** Runs the command and resolves to its exit code. `io` takes the lines. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((text) => console.log(text));
  const err = io.err ?? ((text) => console.error(text));
  let args;
  try {
    args = parseVerifyArgs(argv);
  } catch (e) {
    err(`verify-balances: ${e.message}`);
    err(USAGE);
    return 2;
  }
  let tenants;
  let db;
  let balances;
  try {
    const { commandEnv } = await load('../../packages/db/src/env.ts');
    Object.assign(env, commandEnv(args.target, env));
    db = await load('../../packages/db/src/index.ts');
    balances = await load('../../packages/server/src/ledger/balances.ts');
    tenants = args.tenantId ? [args.tenantId] : await tenantIds(env);
  } catch (e) {
    err(`verify-balances: could not start: ${kindOf(e)}`);
    return 1;
  }
  let checked = 0;
  let differences = 0;
  for (const id of tenants) {
    try {
      const found = await balances.verifyBalances(db.getTenantDb(id));
      for (const difference of found) out(line(id, difference));
      differences += found.length;
      checked += 1;
    } catch (e) {
      err(`tenant ${id}: not checked: ${kindOf(e)}`);
    }
  }
  const unchecked = tenants.length - checked;
  if (unchecked > 0) err(`verify-balances: ${unchecked} tenant(s) not checked`);
  out(`verify-balances: ${checked} tenants, ${differences} differences`);
  return differences > 0 || unchecked > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
