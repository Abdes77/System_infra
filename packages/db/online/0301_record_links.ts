// Gives the records that existed before `tenant.record_links` their link rows (docs/design/
// part-03.md 3.2): which values point at records is known only from the configuration, so this is
// not a migration. Per tenant, for each type with a `reference` or `multiReference` field, pages
// of 200 records listed through the record store, each page one `commitChange` that locks the
// rows, reads them again and inserts the missing links. The work is in
// tools/records/backfill-links.ts, which may import the packages that `packages/db` may not.
// Repeating the step, or continuing it after a stop, changes nothing: the tenant cursor of
// `forEachTenant` resumes after the last finished tenant and a link row that exists stays.

import { backfillRecordLinks } from '../../../tools/records/backfill-links.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '0301_record_links';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await backfillRecordLinks(ctx);
}

export const step: OnlineStep = { id, run };
