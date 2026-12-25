// The job `advertising.business-profile.clean` (Q41.2304), daily per tenant: what was read of a profile
// 28 days ago or earlier is deleted, wherever it stands (`copies.ts`). Its key is `core`, so no
// switched-off key stops it, and it only deletes, so it runs in every billing stage. A closed tenant
// has no jobs: `forget.ts` is for those.
import type { JobContext } from '@erp/jobs';
import { forgetCopies, tooOldAt } from './copies.ts';

export const BUSINESS_PROFILE_CLEAN_JOB = 'advertising.business-profile.clean';

/** The handler. A second run finds nothing to do. */
export async function cleanBusinessProfile(
  ctx: JobContext,
  clock: () => Date = () => new Date(),
): Promise<void> {
  await forgetCopies({
    db: ctx.db,
    actor: ctx.actor,
    before: tooOldAt(clock()),
    commit: async (change) => {
      if (ctx.signal.aborted) throw new Error(`${BUSINESS_PROFILE_CLEAN_JOB}: cut off`);
      return ctx.commit(change);
    },
  });
}
