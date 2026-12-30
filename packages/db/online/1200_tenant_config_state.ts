// Reports once what every tenant has published to `platform.tenant_config_state` (track T12H,
// docs/design/part-12.md 3.3), which the staff pages read instead of the tenants' databases; from
// then on each publish, each change of the staff side and the health refresh keep it. Per tenant of
// every database, closed ones too, one read as the migrator and at most one row written: a row that
// says the same already, or that was reported since the tenant was read, is left alone, so
// repeating the step, or continuing it after a stop, writes nothing more. A tenant that cannot be
// read (its database has no migrator address here) is kept in the step's state as
// `{ tenantId, reason }`, listed in the last output lines and does not stop the others; the health
// refresh reports an active one later. The work is in tools/config/config-state.ts, which may
// import the packages that `packages/db` may not.

import { reportEveryTenant } from '../../../tools/config/config-state.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '1200_tenant_config_state';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await reportEveryTenant(ctx);
}

export const step: OnlineStep = { id, run };
