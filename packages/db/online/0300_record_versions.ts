// Gives the records that existed before `tenant.record_versions` their history, from the audit
// log (docs/design/part-03.md 3.2). Per tenant, pages of 1,000 record audit rows, ordered by id,
// each page one `commitChange`; the last audit id is saved after each page. The work is in
// tools/records/backfill-versions.ts, which may import the packages that `packages/db` may not.
// Repeating the step, or continuing it after a stop, changes nothing: the tenant cursor of
// `forEachTenant` and the saved audit id say where to go on, and a history row that exists is
// left as it is.

import { backfillRecordVersions } from '../../../tools/records/backfill-versions.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '0300_record_versions';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await backfillRecordVersions(ctx);
}

export const step: OnlineStep = { id, run };
