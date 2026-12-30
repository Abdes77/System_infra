// pnpm jobs:rebuild [--target dev|test|split|e2e|perf] [--tenant <id>] [--staff] Writes the
// pointers of every unprocessed outbox row with `attempts < 10` again, tenant by tenant
// (docs/design/part-02.md section 2.12), as `erp_client`; `--staff` writes the pointers of the
// staff jobs (`job.staff.*`) instead, as the role each tenant database is reached by (`erp_ops` or
// `erp_admin`). Prints one line per tenant that got pointers and the totals; exits 1 on an invalid
// tenant id or any other error.
// Without `--tenant` it visits the active tenants of one region only, the one `APP_REGION` names
// (unset: `eu`), and the last line says which; after a lost queue run it once per region, with
// that project's variables. `--staff` visits every region (`region=all`). It goes on past a database
// another region serves that fails (it does not answer, its credential does not open, or this
// process does not reach it: `TENANT_REACH_OFF`), names it in one line and exits with
// `REGION_LEFT_OUT` once every other database is done; a failure of a database of the control
// plane's own region ends it at once, as without `--staff`.
import { fileURLToPath } from 'node:url';
import { setDbRole } from '../../packages/db/src/db-role.ts';
import { commandEnv, type Env, targetFromArgs } from '../../packages/db/src/env.ts';
import { platformApi } from '../../packages/db/src/platform-api.ts';
import {
  appRegion,
  appRegionProblem,
  CONTROL_PLANE_REGION,
  servingRegion,
} from '../../packages/db/src/regions.ts';
import { listDatabases } from '../../packages/db/src/registry.ts';
import { endTenantPools } from '../../packages/db/src/tenant-db.ts';
import { rebuildPointers } from '../../packages/jobs/src/rebuild.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RebuildArgs {
  target: string | undefined;
  tenantId: string | undefined;
  staff: boolean;
}

/** Reads the command line; throws on an unknown or incomplete option. */
export function parseRebuildArgs(argv: string[]): RebuildArgs {
  const target = targetFromArgs(argv);
  let tenantId: string | undefined;
  let staff = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === '--target') {
      i++;
    } else if (arg.startsWith('--target=')) {
      // read by targetFromArgs
    } else if (arg === '--tenant') {
      const value = argv[++i];
      if (!value) throw new Error('--tenant needs a value');
      tenantId = value;
    } else if (arg.startsWith('--tenant=')) {
      tenantId = arg.slice('--tenant='.length);
    } else if (arg === '--staff') {
      staff = true;
    } else {
      throw new Error(`unknown option "${arg}"`);
    }
  }
  if (tenantId !== undefined && !UUID.test(tenantId)) {
    throw new Error(`"${tenantId}" is not a tenant id`);
  }
  return { target, tenantId, staff };
}

/**
 * What the command adds to its environment: the connections of `target`, and no tenant
 * transaction limit unless `TENANT_TX_LIMIT_MS` is set. A tenant writes all its pointers in one
 * change, and after a lost queue a long backlog does not fit in the 5 seconds of a request.
 */
export function rebuildEnv(target: string | undefined, env: Env = process.env): Env {
  const out: Env = target !== undefined ? { ...commandEnv(target) } : {};
  if ((env.TENANT_TX_LIMIT_MS ?? '').trim() === '') out.TENANT_TX_LIMIT_MS = '0';
  return out;
}

/**
 * Whose pointers a run writes, for its last line: `region=<id>`, `region=all` (staff code is not
 * split by region) or, with `--tenant`, `tenant=<id>`. Throws when `APP_REGION` is unfit and the
 * run would walk its tenants: it would find none and look done.
 */
export function rebuildScope(args: RebuildArgs, env: Env = process.env): string {
  if (args.tenantId !== undefined) return `tenant=${args.tenantId}`;
  if (args.staff) return 'region=all';
  const problem = appRegionProblem(env);
  if (problem) throw new Error(problem);
  return `region=${appRegion(env)}`;
}

/**
 * The exit code of a `--staff` run that did everything but the databases of other regions that
 * failed (tools/standby/after-switch.mjs has the same number: a switch goes on after it).
 */
export const REGION_LEFT_OUT = 75;

/** The registry's row of the database of `tenantId` when another region serves it, else undefined. */
async function databaseElsewhere(tenantId: string) {
  const runtime = await platformApi('admin').tenant_runtime(tenantId);
  const databases = await listDatabases({ role: 'admin' });
  const row = databases.find((database) => database.id === runtime?.databaseId);
  return row && servingRegion(row.region) !== CONTROL_PLANE_REGION ? row : undefined;
}

/**
 * The `visit` of a run over every region: the first failure of a database another region serves is
 * said in one line, with its code and never its message, and its other tenants are passed over
 * without a new attempt. `leftOut` gets its id. Any other error is passed on.
 */
function pastOtherRegions(leftOut: Set<string>) {
  return async (tenantId: string, run: () => Promise<void>): Promise<void> => {
    if (leftOut.size > 0) {
      const database = await databaseElsewhere(tenantId);
      if (database && leftOut.has(database.id)) return;
    }
    try {
      await run();
    } catch (error) {
      const database = await databaseElsewhere(tenantId).catch(() => undefined);
      if (!database) throw error;
      leftOut.add(database.id);
      const { code, name } = error as { code?: unknown; name?: unknown };
      console.error(
        `jobs:rebuild: database ${database.id} (region ${database.region}) left out: ${String(code ?? name)}`,
      );
    }
  };
}

/** The command, and its exit code; `rebuild` is replaced by tests only. */
export async function main(argv: string[], rebuild = rebuildPointers): Promise<number> {
  const args = parseRebuildArgs(argv);
  // The connections of `@erp/db` read the process environment when they open: set it first.
  Object.assign(process.env, rebuildEnv(args.target));
  const role = args.staff ? 'admin' : 'client';
  // The role that lists and looks up the tenants on the platform.
  setDbRole(role);
  const scope = rebuildScope(args);
  const leftOut = new Set<string>();
  const result = await rebuild({
    role,
    ...(args.staff ? { tenantRole: 'reach', topics: 'staff' } : {}),
    ...(args.tenantId ? { tenantId: args.tenantId } : {}),
    ...(args.staff && !args.tenantId ? { visit: pastOtherRegions(leftOut) } : {}),
    onTenant(tenantId, pointers) {
      console.log(`jobs:rebuild tenant ${tenantId}: ${pointers} pointer(s)`);
    },
  });
  const outcome = leftOut.size > 0 ? `without ${[...leftOut].sort().join(', ')}` : 'ok';
  console.log(
    `jobs:rebuild ${outcome} ${scope} (${role}): ${result.tenants} tenant(s), ${result.pointers} pointer(s)`,
  );
  return leftOut.size > 0 ? REGION_LEFT_OUT : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const code = await main(process.argv.slice(2));
    // The pointers of a dedicated database wake its worker through the touch their writes started.
    await endTenantPools();
    process.exit(code);
  } catch (e) {
    console.error(`jobs:rebuild: ${(e as Error).message}`);
    await endTenantPools();
    process.exit(1);
  }
}
