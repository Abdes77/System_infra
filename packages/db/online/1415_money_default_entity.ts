// Gives every active tenant its one default legal entity (docs/design/part-14.md D5 and 3.3):
// code `MAIN`, base currency `USD`, an empty name (shown as the workspace's name). Per tenant,
// with the tenant's own handle as the migrator, one read and only when it has no default entity
// one `commitChange` (a new row, or its `MAIN` row made default), so one tenant per transaction.
// A tenant that fails is recorded in the step's state as `{ tenantId, reason }`, listed in the
// last output lines and does not stop the others; a later run first retries those. Repeating
// the step, or continuing it after a stop, writes nothing more: the tenant cursor of
// `forEachTenant` resumes after the last finished tenant and a tenant with a default entity is
// left alone. The work is in tools/money/default-entities.ts, which may import the packages that
// `packages/db` may not; its repair command does one tenant by hand:
// `tsx tools/money/default-entities.ts --tenant <id>`.

import { ensureDefaultEntities } from '../../../tools/money/default-entities.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '1415_money_default_entity';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await ensureDefaultEntities(ctx);
}

export const step: OnlineStep = { id, run };
