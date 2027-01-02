// The server's work on ONE upgrade in waves, from outside, for the browser tests: their stack runs
// no fleet work (`FLEET_TICKS=off` in `.env.e2e`), so nothing plans the waves or upgrades a customer.
//
//   node --env-file=.env.e2e --import tsx tools/e2e/rollout-tick.ts <rolloutId>
//   node --env-file=.env.e2e --import tsx tools/e2e/rollout-tick.ts -     reads the id from stdin
//
// With `-` the process loads its code first (some seconds) and then waits for the id, so that a
// browser test can start it before its upgrade is made. The 20 s begin with the id.
//
// Runs `runRolloutTick`, as the staff worker does, again and again for this one upgrade, with a
// cursor of its own, until the upgrade is no longer open (exit 0) or 20 s are over (exit 1). In
// between somebody starts it on its page. No other upgrade, rule, customer or job is touched. It
// refuses every database but `erp_e2e` before it opens a connection. The row its cursor leaves in
// `platform.job_cursors` goes with `removeRollouts` of `e2e/db.ts`.
import { realpathSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { commandEnv, type Env, loadDbEnv, opsConfigured } from '../../packages/db/src/env.ts';
import { isRegionalDeployment } from '../../packages/db/src/regions.ts';

/** The only database this may work on. */
export const DATABASE = 'erp_e2e';
const FOR_MS = 20_000;
/** The budget of one tick: more than the 5 s without which a tick begins nothing. */
const TICK_MS = 10_000;
const EVERY_MS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why this upgrade cannot be ticked with this environment, or null. Never names a URL. */
export function refusal(rolloutId: string | undefined, env: Env): string | null {
  if (!rolloutId || !UUID.test(rolloutId)) return 'give the id of one upgrade in waves';
  return databaseRefusal(env);
}

/** Every address the tick would connect to with this environment. */
function addressesOf(env: Env): string[] {
  // The tick reads the fleet as the staff role and upgrades a customer as the app's (`getTenantDb`
  // without a role). The check after a wave also asks the queue, when it has an address.
  const queue = Object.keys(env).some(
    (name) => name.startsWith('DISPATCH_TENANT_DATABASE_URL') && env[name],
  );
  // The tick opens a tenant database as `erp_ops` where the environment names its addresses.
  const ops = opsConfigured(env).ok;
  const roles = [
    'admin',
    'client',
    ...(ops ? (['ops'] as const) : []),
    ...(queue ? (['dispatch'] as const) : []),
  ] as const;
  return roles.flatMap((role) => {
    const { platformUrl, tenantUrls } = loadDbEnv(role, env);
    return [...(platformUrl ? [platformUrl] : []), ...Object.values(tenantUrls)];
  });
}

/** Whether `address` is the browser tests' database: on this machine, and no parameter says another. */
function isTestDatabase(address: string): boolean {
  const { hostname, pathname, search } = new URL(address);
  return (
    ['localhost', '127.0.0.1', '[::1]'].includes(hostname) &&
    pathname === `/${DATABASE}` &&
    search === ''
  );
}

/**
 * The part of `refusal` that is known before the id is. What is named has to be right, and so has
 * what the product makes of it: it reads `commandEnv`, which takes the `dev` databases instead where
 * only some of the addresses are named.
 */
function databaseRefusal(env: Env): string | null {
  try {
    const urls = [...addressesOf(env), ...addressesOf(commandEnv(undefined, env))];
    // A regional deployment finds its databases in a registry too, which nobody here has read.
    return !isRegionalDeployment(env) && urls.every(isTestDatabase)
      ? null
      : `this works on the database ${DATABASE} only`;
  } catch {
    return `the connections to the database ${DATABASE} are not set`;
  }
}

/** Works on the upgrade `given`, or with `-` on the one that `readId` names; the exit code. */
export async function main(
  given: string | undefined,
  env: Env = process.env,
  readId: () => Promise<string> = () => text(process.stdin),
): Promise<number> {
  const waits = given === '-';
  const early = waits ? databaseRefusal(env) : refusal(given, env);
  if (early !== null) {
    console.error(`rollout-tick: ${early}`);
    return 1;
  }
  // Loaded after the check, and only what the tick needs. It opens no connection yet.
  const { authDb } = await import('../../packages/db/src/index.ts');
  const { runRolloutTick } = await import('../../packages/server-admin/src/fleet/rollouts/tick.ts');
  const rolloutId = waits ? (await readId()).trim() : given;
  const refused = refusal(rolloutId, env);
  if (refused !== null || !rolloutId) {
    console.error(`rollout-tick: ${refused}`);
    return 1;
  }
  const started = performance.now();
  let state = 'unknown';
  for (let ticks = 1; ; ticks++) {
    const { errors } = await runRolloutTick({
      budgetMs: TICK_MS,
      rolloutIds: [rolloutId],
      cursorPrefix: `e2e.${rolloutId}`,
    });
    if (errors.length > 0) {
      console.error(`rollout-tick: ${errors.join(', ')}`);
      return 1;
    }
    const [row] = await authDb('admin').query<{ state: string }>(
      'select state from platform.rollouts where id = $1::uuid',
      [rolloutId],
    );
    if (!row) {
      console.error('rollout-tick: there is no such upgrade');
      return 1;
    }
    state = row.state;
    const spent = Math.round(performance.now() - started);
    if (['done', 'cancelled', 'empty'].includes(state)) {
      console.log(`rollout-tick: ${state} after ${ticks} ticks, ${spent} ms`);
      return 0;
    }
    if (spent >= FOR_MS) break;
    await sleep(EVERY_MS);
  }
  console.error(`rollout-tick: still ${state} after ${FOR_MS / 1000} s`);
  return 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv[2]));
}
