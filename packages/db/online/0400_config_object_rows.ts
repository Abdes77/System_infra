// Moves every tenant's configuration from storage 1 (whole documents in `config_versions.doc`)
// to storage 2 (rows per object in `tenant.config_object_revs`, docs/design/part-04.md 3.5).
// Per tenant one transaction that locks the state row, inserts the missing rows, proves that
// every version reads back equal and only then sets `storage = 2`; a tenant that fails is rolled
// back, recorded in the step's state and does not stop the others. The work is in
// tools/config/online.ts, which may import the packages that `packages/db` may not. Repeating
// the step, or continuing it after a stop, changes nothing: the tenant cursor of
// `forEachTenant` resumes after the last finished tenant and a tenant in storage 2 is left alone.
// The way back: `tsx tools/config/storage.ts --to-documents`.

import { moveToRows } from '../../../tools/config/online.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '0400_config_object_rows';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await moveToRows(ctx);
}

export const step: OnlineStep = { id, run };
