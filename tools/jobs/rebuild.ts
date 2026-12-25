// pnpm jobs:rebuild [--target dev|test|split|e2e|perf] [--tenant <id>] [--staff]
// Writes the pointers of every unprocessed outbox row with `attempts < 10` again, tenant by tenant
// (docs/design/part-02.md section 2.12), as `erp_client`; `--staff` writes the pointers of the
// staff jobs (`job.staff.*`) as `erp_admin` instead. Prints one line per tenant that got pointers
// and the totals; exits 1 on an invalid tenant id or any other error.
// Without `--tenant` it visits the active tenants of one region only, the one `APP_REGION` names
// (unset: `eu`), and the last line says which; after a lost queue run it once per region, with
// that project's variables. `--staff` visits every region (`region=all`).
import { fileURLToPath } from 'node:url';
import { commandEnv, type Env, targetFromArgs } from '../../packages/db/src/env.ts';
import { appRegion, appRegionProblem } from '../../packages/db/src/regions.ts';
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

/** The command; `rebuild` is replaced by tests only. */
export async function main(argv: string[], rebuild = rebuildPointers): Promise<void> {
  const args = parseRebuildArgs(argv);
  // The connections of `@erp/db` read the process environment when they open: set it first.
  Object.assign(process.env, rebuildEnv(args.target));
  const role = args.staff ? 'admin' : 'client';
  const scope = rebuildScope(args);
  const result = await rebuild({
    role,
    ...(args.tenantId ? { tenantId: args.tenantId } : {}),
    onTenant(tenantId, pointers) {
      console.log(`jobs:rebuild tenant ${tenantId}: ${pointers} pointer(s)`);
    },
  });
  console.log(
    `jobs:rebuild ok ${scope} (${role}): ${result.tenants} tenant(s), ${result.pointers} pointer(s)`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
    // The pointers of a dedicated database wake its worker through the touch their writes started.
    await endTenantPools();
    process.exit(0);
  } catch (e) {
    console.error(`jobs:rebuild: ${(e as Error).message}`);
    await endTenantPools();
    process.exit(1);
  }
}
