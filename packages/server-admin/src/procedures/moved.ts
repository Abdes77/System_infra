// What staff do in the workspace itself since T12HS11 (docs/design/part-12.md 2.30, Q12.95): change a tenant's
// configuration (`tenantConfig.*`) and read its audit log (`audit.list`), after a support sign-in
// (`support.start`) that the tenant sees in its own log. The seven procedures stay in the contract for the
// clients that still ask, and answer one thing: `CONFLICT` `use_support_signin`. The gate has checked the
// session and the permission and the contract the shape of the input; here nothing is looked up, no database
// is opened and no audit row is written. They go when the contract export is old enough (finding T12H-F5).
import { impl } from './base.ts';

interface Refusing {
  CONFLICT(options: { data: { reason: string } }): Error;
}

const moved = ({ errors }: { errors: Refusing }): never => {
  throw errors.CONFLICT({ data: { reason: 'use_support_signin' } });
};

export const movedTenantConfig = {
  draftGet: impl.tenantConfig.draftGet.handler(moved),
  draftApply: impl.tenantConfig.draftApply.handler(moved),
  draftDiscard: impl.tenantConfig.draftDiscard.handler(moved),
  publish: impl.tenantConfig.publish.handler(moved),
  versions: impl.tenantConfig.versions.handler(moved),
  rollback: impl.tenantConfig.rollback.handler(moved),
};
export const movedAudit = { list: impl.audit.list.handler(moved) };
