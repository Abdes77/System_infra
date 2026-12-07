// Puts the records that existed before `tenant.search_index` into it (extra `records.search`).
// New and changed records are indexed by the record store itself, in the write's transaction;
// this step reads each tenant's records through the record store, page by page, and adds the
// rows that are missing. The work is in tools/search/backfill.ts, which may import the packages
// that `packages/db` may not. Repeating the step, or continuing it after a stop, changes nothing:
// the tenant cursor of `forEachTenant` resumes after the last finished tenant and an index row
// that exists is left as it is.

import { backfillSearchIndex } from '../../../tools/search/backfill.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '0002_search_index';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await backfillSearchIndex(ctx);
}

export const step: OnlineStep = { id, run };
