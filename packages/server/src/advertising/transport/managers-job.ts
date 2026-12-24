// The care for our manager credentials (autobuild/SPEC.md Q41.411): one entry of the cron list,
// `ads-managers`, for the whole installation. At most once a minute per process it looks at the row
// of each platform and does what is due: opens a waiting inbox, runs an asked check, uses a
// refreshable credential once a week, seals again what an older master key sealed (`managers.ts`,
// `tendManager`). Without a row it reads and does nothing else; without the private key it does not
// even read.
//
// The cron route calls `run(tenantId, budget)` once per tenant, and once with an empty id when its
// region has none (`perDeployment`): the tenant id is ignored and reaches no query and no log line. Two processes at once are kept apart by the lease of the row.
import type { Budget, CronJob } from '../../cron.ts';
import { type ManagerOptions, managerContext, managerKeys, tendManager } from './managers.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';

export const ADS_MANAGERS_JOB = 'ads-managers';
/** The least time between two looks of one process. */
export const ADS_MANAGERS_EVERY_MS = 60_000;
/** Nothing is started with less budget left. */
export const ADS_MANAGERS_MIN_BUDGET_MS = 8_000;
/** A run that has not ended after this time no longer keeps others out. */
const CLAIM_MS = 10 * 60_000;

/** An error's code or kind: its text could quote what the call was given. */
function kindOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(code)) return code;
  return error instanceof Error ? error.name : 'error';
}

export function adsManagersJob(opts: ManagerOptions = {}): CronJob {
  return {
    name: ADS_MANAGERS_JOB,
    perDeployment: true,
    async run(_tenantId: string, budget: Budget) {
      const ctx = managerContext(opts);
      const { memory } = ctx;
      const now = ctx.now();
      if (memory.quietUntil !== null && now < memory.quietUntil) return;
      if (memory.claimedAt !== null && now - memory.claimedAt < CLAIM_MS) return;
      if (budget.remainingMs() < ADS_MANAGERS_MIN_BUDGET_MS) return;
      // Claimed before the first await, so an overlapping run of this process returns at once.
      memory.claimedAt = now;
      memory.quietUntil = now + ADS_MANAGERS_EVERY_MS;
      try {
        const keys = await managerKeys(ctx);
        if (keys === null) return;
        for (const platform of Object.keys(ADS_PLATFORMS) as BuiltAdsPlatform[]) {
          if (budget.remainingMs() < ADS_MANAGERS_MIN_BUDGET_MS) return;
          try {
            await tendManager(ctx, platform, keys);
          } catch (error) {
            ctx.log(`ads.manager_failed ${platform}: ${kindOf(error)}`);
          }
        }
      } finally {
        if (memory.claimedAt === now) memory.claimedAt = null;
      }
    },
  };
}
