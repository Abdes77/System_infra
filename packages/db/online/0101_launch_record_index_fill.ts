// Fills the shared record index (`tenant.record_index`, docs/design/part-01.md §2.3, §3.3) for the
// records that existed before it: pass 1 gives every flagged, supported field a state row, then,
// once the newest row is 60 seconds old, pass 2 fills page by page until each field is ready. The
// work is in tools/records/index-fill.ts, which may import the packages that `packages/db` may
// not. Stopping and running again continues at the saved pass, the tenant cursor of
// `forEachTenant` and each field's `fill_after`; a second run changes nothing.

import { fillRecordIndexStep } from '../../../tools/records/index-fill.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '0101_launch_record_index_fill';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await fillRecordIndexStep(ctx);
}

export const step: OnlineStep = { id, run };
