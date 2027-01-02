// The pass a staff request starts for its own task (track T12H), so that it is answered where no worker
// runs and no cron call comes. Two ways, by how the process runs:
//   - in the process (`passHere`), the default of every one: `createAdminApp` needs nothing for it;
//   - by a call of the own cron route (`passByCall`), which only the hosted function sets when it loads
//     (`apps/admin/server/hosted.ts`): it may be frozen once its request is answered, and the call runs in
//     an invocation of its own. Whenever that is not possible, or fails, the pass runs in the process.
//
// Either way it is no part of the request: it runs in the async scope this module was loaded in, so no
// scope or guard of the request reaches it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { staffFallbackBaseUrl, staffPasskeyOrigin } from '../auth/instance.ts';
import { fleetErrorCode } from '../fleet/budget.ts';
import { lookAtDatabases } from '../ops/look.ts';
import type { AskedSeams } from './asked.ts';
import { runStaffTasks, STAFF_TASKS_BUDGET_MS } from './runner.ts';

/** Runs `fn` as if no request were there. */
export const outsideRequest: <T>(fn: () => T) => T = AsyncLocalStorage.snapshot();

/** The query of the cron route that runs a pass of the staff tasks and nothing else. */
export const ONLY_STAFF_TASKS = 'staff-tasks';
/** Longer than the route may take: a call given up early would run the pass twice. */
const CALL_MS = 25_000;
/** What an invocation of the hosted function has for its pass: it ends after 30 s (`tools/build/functions.mjs`). */
const INVOCATION_MS = 28_000;

const running = new Set<Promise<unknown>>();

function begin(work: () => Promise<unknown>): void {
  const one = outsideRequest(work)
    .catch((error: unknown) => console.error(`staff tasks: ${fleetErrorCode(error)}`))
    .finally(() => running.delete(one));
  running.add(one);
}

/** A pass, and beside it the look that keeps the evidence of this host fresh (once a minute at most). */
const pass = (budgetMs = STAFF_TASKS_BUDGET_MS, asked?: AskedSeams) =>
  Promise.all([runStaffTasks({ budgetMs, asked }), lookAtDatabases()]);

/** Starts a pass in this process. `asked`: a seam of the tests. */
export const passHere = (asked?: AskedSeams): void => begin(() => pass(undefined, asked));

/**
 * Asks the cron route of this deployment for a pass. The secret goes to the configured address of the
 * staff host only, over https, never to one the request named, and no redirect is followed.
 */
async function called(): Promise<boolean> {
  const secret = process.env.CRON_SECRET ?? '';
  try {
    const base = staffFallbackBaseUrl();
    // The two differ by the port `APP_DOMAIN` names: a local stack, where nothing listens at `base`.
    if (secret === '' || !base.startsWith('https://') || staffPasskeyOrigin() !== base) {
      return false;
    }
    const res = await fetch(`${base}/api/internal/cron?only=${ONLY_STAFF_TASKS}`, {
      method: 'POST',
      headers: { 'x-cron-secret': secret },
      redirect: 'manual',
      signal: AbortSignal.timeout(CALL_MS),
    });
    await res.body?.cancel();
    if (res.status === 200) return true;
    console.error(`staff tasks: the call for a pass answered ${res.status}`);
  } catch (error) {
    console.error(`staff tasks: the call for a pass failed: ${fleetErrorCode(error)}`);
  }
  return false;
}

/**
 * Starts a pass by a call of the own cron route, else in this process. After a call that took long the
 * pass has only what is left of this invocation, so that it begins no work that would be cut off.
 */
export const passByCall = (): void =>
  begin(async () => {
    const from = performance.now();
    if (await called()) return;
    const left = INVOCATION_MS - (performance.now() - from);
    await pass(Math.max(0, Math.min(STAFF_TASKS_BUDGET_MS, left)));
  });

let start = passHere;

/** Sets how the requests of this process start a pass; once, when the entry of the process loads. */
export function startPassesBy(way: () => void): void {
  start = way;
}

/** Starts the pass of a request; it is not waited for. */
export const startPass = (): void => start();

/** Resolves once every pass this process began has ended (tests). */
export async function passesEnded(): Promise<void> {
  while (running.size > 0) await Promise.allSettled([...running]);
}
