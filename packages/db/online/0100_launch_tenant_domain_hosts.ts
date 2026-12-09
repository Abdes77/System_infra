// Workspaces under their own domain (item 1.11, docs/design/part-01.md section 3.3): every tenant
// gets the row `<subdomain>.<TENANT_DOMAIN>` in `platform.tenant_domains` and that host in its
// organization's metadata. The work is in tools/domains/backfill.ts. Without `TENANT_DOMAIN` the
// step throws on a hosted database (so it is not marked done) and does nothing on a local one;
// with `TENANT_DOMAIN` equal to `APP_DOMAIN` it does nothing. Repeating the step, or continuing it
// after a stop, changes nothing: the tenant cursor of `forEachTenant` resumes after the last
// finished tenant and a row that exists is left as it is.

import { backfillTenantDomainHosts } from '../../../tools/domains/backfill.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '0100_launch_tenant_domain_hosts';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await backfillTenantDomainHosts(ctx);
}

export const step: OnlineStep = { id, run };
