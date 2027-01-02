// What a pass does beside the staff tasks (track T12H): the work staff asked for that has a queue of its own.
//   - the due steps of the restore runs (`../restore/due.ts`), which are short;
//   - the due exports and deletions a staff member asked for (`runAskedOperations` of `../lifecycle/tick.ts`);
//   - the one-off upgrades of `upgrades.apply` (`runOneOffs` of `../fleet/rollouts/tick.ts`), and nothing of a
//     rollout in waves.
// They go beside each other: a request waits some seconds for a step, and a slice may take longer.
// Each keeps its own lease, its attempts and its rules; the pass only looks sooner than the tick does, and
// whatever `LIFECYCLE_TICKS` and `FLEET_TICKS` say: these stop the scheduled ticks, not work somebody asked for.
import type { runOneOffs } from '../fleet/rollouts/tick.ts';
import type { ReachOf } from '../fleet/unreached.ts';
import { restoreRuntimeSource } from '../jobs/tenant-restore.ts';
// The lifecycle imports nothing that leads back here: the fleet tick does, by its alert rules.
import {
  type AskedOperations,
  type LifecycleSeams,
  runAskedOperations,
} from '../lifecycle/tick.ts';
import { type DueSteps, takeDueSteps } from '../restore/due.ts';

/** Which operations and runs a pass takes, and with what; tests only. */
export type AskedSeams = Pick<LifecycleSeams, 'tenantIds' | 'runners'>;

export interface AskedOptions {
  left(): number;
  reachOf: ReachOf | undefined;
  leftOut(databaseId: string): void;
  seams?: AskedSeams | undefined;
}

export interface StepsOptions extends AskedOptions {
  /** A step of a run that failed; `requestId`: the run. */
  stepFailed(error: unknown, runId: string): void;
  /** None could be looked for. */
  failed(error: unknown): void;
}

export interface AskedWork {
  /** Absent: none was due. */
  restores?: DueSteps;
  operations?: Pick<AskedOperations, 'slices' | 'cleanup' | 'errors'>;
  /** The targets of one-off upgrades that ended, and the codes of what went wrong beside them. */
  upgrades?: { applied: number; failed: number; errors?: string[] };
}

const some = (counts: object): boolean => Object.values(counts).some((n) => Number(n) > 0);

/** Does the due steps of the restore runs; it never throws. */
export async function takeRestoreSteps(
  options: StepsOptions,
): Promise<Pick<AskedWork, 'restores'>> {
  try {
    const restores = await takeDueSteps({
      left: options.left,
      reachOf: options.reachOf,
      leftOut: options.leftOut,
      source: restoreRuntimeSource(),
      failed: options.stepFailed,
      tenantIds: options.seams?.tenantIds,
    });
    return some(restores) ? { restores } : {};
  } catch (error) {
    options.failed(error);
    return {};
  }
}

/**
 * What works on the one-off upgrades. `kinds/upgrades.ts` says it when it loads, as it does for the kinds: the
 * rollout tick, by its gate and its alert rules, leads back to this module, which so cannot import it.
 */
let upgrade: typeof runOneOffs | null = null;
export function upgradesBy(work: typeof runOneOffs): void {
  upgrade = work;
}

/** Works on the one-off upgrades; it never throws. */
export async function takeOneOffs({
  left,
  reachOf,
  leftOut,
  seams,
}: AskedOptions): Promise<Pick<AskedWork, 'upgrades'>> {
  if (!upgrade) return {};
  const { rollouts, errors, unreached } = await upgrade({
    budgetMs: left(),
    tenantIds: seams?.tenantIds,
    ...(reachOf ? { deps: { reachOf } } : {}),
  });
  for (const databaseId of unreached ?? []) leftOut(databaseId);
  const upgrades = { applied: 0, failed: 0 };
  for (const { applied, failed } of Object.values(rollouts)) {
    upgrades.applied += applied;
    upgrades.failed += failed;
  }
  if (!some(upgrades) && errors.length === 0) return {};
  return { upgrades: { ...upgrades, ...(errors.length > 0 ? { errors } : {}) } };
}

/** Works on the due exports and deletions staff asked for; it never throws. */
export async function takeOperations({
  left,
  reachOf,
  leftOut,
  seams,
}: AskedOptions): Promise<Pick<AskedWork, 'operations'>> {
  const { unreached, ...operations } = await runAskedOperations({
    budgetMs: left(),
    seams: { ...seams, ...(reachOf ? { reachOf } : {}) },
  });
  for (const databaseId of unreached ?? []) leftOut(databaseId);
  const { slices, cleanup, errors } = operations;
  return some(slices) || cleanup || some(errors) ? { operations } : {};
}
